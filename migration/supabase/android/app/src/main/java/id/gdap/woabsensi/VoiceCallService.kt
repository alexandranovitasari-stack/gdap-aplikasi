package id.gdap.woabsensi

import android.Manifest
import android.app.*
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.*
import io.livekit.android.LiveKit
import io.livekit.android.events.RoomEvent
import io.livekit.android.events.collect
import io.livekit.android.room.Room
import kotlinx.coroutines.*
import org.json.JSONObject
import java.util.concurrent.Executors

/** User-started microphone-only audio, independent of WebView and GPS. */
class VoiceCallService : Service() {
    companion object {
        const val CHANNEL = "gdap-call-active-v2"
        const val STATE_EVENT = "id.gdap.NATIVE_VOICE_STATE"
        private const val NOTIFICATION = 7002
        @Volatile private var liveId = ""
        @Volatile private var liveState = "idle"
        @Volatile private var liveMuted = false
        @JvmStatic fun snapshot(): JSONObject = JSONObject().put("id",liveId).put("state",liveState).put("muted",liveMuted)
    }
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate + CoroutineExceptionHandler { _,_ -> finishCall("Koneksi audio belum dapat dipertahankan.") })
    private val handler = Handler(Looper.getMainLooper())
    private var room: Room? = null
    private var callId = ""
    private var peerName = ""
    private var terminalMessage = ""
    private var sessionToken = ""
    private var sessionTag = ""
    private var startedAt = 0L
    private var lastServer = 0L
    private var closing = false
    private var ownsLeg = false
    private var everConnected = false
    private var mediaReconnecting = false
    private var serverReconnecting = false
    private var muteBusy = false
    private var wake: PowerManager.WakeLock? = null
    private val watchdog = object: Runnable {
        override fun run() {
            if(closing)return
            val currentTag = CallPush.sessionTag(SessionStore(this@VoiceCallService).read())
            val now = SystemClock.elapsedRealtime()
            if(!NativeVoicePolicy.healthy(sessionTag,currentTag,now-lastServer,now-startedAt)) {
                finishCall("Audio dihentikan karena sesi atau koneksi belum terkonfirmasi.")
                return
            }
            handler.postDelayed(this,1000)
        }
    }
    override fun onBind(intent: Intent?) = null
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if(intent==null){if(callId.isEmpty())stopSelf();return START_NOT_STICKY}
        val action=intent.action.orEmpty()
        val id=intent.getStringExtra("callId").orEmpty()
        val current=SessionStore(this).read()
        val tag=CallPush.sessionTag(current)
        if(action=="END"||action=="MUTE") {
            if(callId==id&&sessionTag==tag&&tag==intent.getStringExtra("sessionTag")) {
                if(action=="END")finishCall("Panggilan ditutup.") else toggleMute()
            }
            return START_NOT_STICKY
        }
        if(action!="JOIN"){if(callId.isEmpty())stopSelf();return START_NOT_STICKY}
        if(callId.isNotEmpty()) {publish();return START_NOT_STICKY}
        if(current==null||!CallPushPolicy.validId(id)||tag.isEmpty()||
            !NativeVoicePermit.consume(intent.getStringExtra("permit"),id,tag,SystemClock.elapsedRealtime())||
            checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED||!GpsRuntime.notificationPermission(this)) {
            stopSelf();return START_NOT_STICKY
        }
        callId=id;peerName=sanitizePeerName(intent.getStringExtra("gdapCallerName").orEmpty());sessionToken=current.optString("token");sessionTag=tag
        VoiceRoomService.callPriority("call:"+id,true)
        CallEndTone.stop()
        startedAt=SystemClock.elapsedRealtime();lastServer=startedAt
        liveId=id;liveState="connecting";liveMuted=false
        val manager=getSystemService(NotificationManager::class.java)
        if(Build.VERSION.SDK_INT>=26){
            val channel=NotificationChannel(CHANNEL,"Audio panggilan aktif",NotificationManager.IMPORTANCE_HIGH)
            channel.setSound(null,null);channel.enableVibration(false);channel.lockscreenVisibility=Notification.VISIBILITY_PRIVATE
            manager.createNotificationChannel(channel)
        }
        try {
            if(Build.VERSION.SDK_INT>=30)startForeground(NOTIFICATION,notification(),ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
            else startForeground(NOTIFICATION,notification())
            wake=getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"GDAP:VoiceCall").apply { acquire(3600000) }
        } catch(error: Exception){
            android.util.Log.e("GdapVoiceCall","Could not start microphone foreground service (${error.javaClass.simpleName}).",error)
            finishCall("Layanan mikrofon belum dapat dimulai.");return START_NOT_STICKY
        }
        publish();handler.post(watchdog)
        scope.launch {
            try {
                val attached=api("voice_attach")
                if(attached.optString("state")!="accepted"||!attached.optBoolean("canControl"))throw IllegalStateException()
                val attachedPeer=sanitizePeerName(attached.optJSONObject("peer")?.optString("name").orEmpty())
                if(attachedPeer.isNotEmpty()){peerName=attachedPeer;publish()}
                ownsLeg=true;lastServer=SystemClock.elapsedRealtime()
                launch {heartbeatLoop()}
                val grant=callGrant()
                val serverUrl=grant.optString("serverUrl");if(!serverUrl.startsWith("wss://")||!serverUrl.endsWith(".livekit.cloud")||grant.optString("token").length !in 20..8192)throw IllegalStateException()
                ensureActive()
                val connectedRoom=LiveKit.create(applicationContext);room=connectedRoom
                launch {
                    connectedRoom.events.collect { event ->
                        when(event) {
                            is RoomEvent.Disconnected -> if(!closing)finishCall("Sambungan audio terputus.")
                            is RoomEvent.Reconnecting -> {mediaReconnecting=true;liveState="reconnecting";publish()}
                            is RoomEvent.Reconnected -> {mediaReconnecting=false;liveState=if(serverReconnecting)"reconnecting" else "active";publish()}
                            else -> {}
                        }
                    }
                }
                withTimeout(20000){connectedRoom.connect(grant.getString("serverUrl"),grant.getString("token"))}
                ensureActive()
                connectedRoom.localParticipant.setMicrophoneEnabled(true)
                ensureActive();everConnected=true;liveState="active";publish()
            }catch(_: CancellationException){if(!closing)finishCall("Sambungan audio dibatalkan.")}
            catch(error: Exception){
                android.util.Log.e("GdapVoiceCall","Call audio setup failed (${error.javaClass.simpleName}).",error)
                finishCall("Audio belum dapat tersambung. Periksa izin mikrofon, notifikasi, dan koneksi internet.")
            }
        }
        return START_NOT_STICKY
    }
    private suspend fun api(action: String): JSONObject = withContext(Dispatchers.IO) {
        val current=SessionStore(this@VoiceCallService).read()
        if(current==null||current.optString("token")!=sessionToken)throw IllegalStateException()
        ApiClient.call(JSONObject().put("action",action).put("token",sessionToken).put("callId",callId)).getJSONObject("data")
    }
    private suspend fun callGrant(): JSONObject {
        repeat(4) { attempt ->
            try { return api("voice_token") }
            catch(error: ApiClient.AudioBusy) { if(attempt==3)throw error;delay(750) }
        }
        throw IllegalStateException("Audio belum tersedia.")
    }
    private suspend fun heartbeatLoop() {
        while(currentCoroutineContext().isActive&&!closing) {
            try {
                val state=api("voice_heartbeat")
                if(state.optString("state")!="accepted"||!state.optBoolean("canControl")){finishCall("Panggilan sudah berakhir.");return}
                lastServer=SystemClock.elapsedRealtime()
                serverReconnecting=false
                if(everConnected)liveState=if(mediaReconnecting)"reconnecting" else "active"
                publish()
                delay(10000)
            } catch(_: CancellationException) {
                return
            } catch(_: Exception) {
                if(closing)return
                // Keep the foreground notification and audio service alive through
                // brief mobile network handoffs. The watchdog ends the call if the
                // server remains unreachable for its full grace period.
                serverReconnecting=true
                if(everConnected)liveState="reconnecting"
                publish()
                delay(2000)
            }
        }
    }
    private fun toggleMute() {
        val current=room?:return
        if(closing||muteBusy||!everConnected||mediaReconnecting||liveState!="active"&&liveState!="reconnecting")return
        muteBusy=true
        scope.launch {
            try{current.localParticipant.setMicrophoneEnabled(liveMuted);liveMuted=!liveMuted;publish()}
            catch(_: Exception){finishCall("Mikrofon belum dapat diatur.")}
            finally{muteBusy=false}
        }
    }
    private fun actionIntent(action: String): PendingIntent = PendingIntent.getService(this,action.hashCode(),
        Intent(this,VoiceCallService::class.java).setAction(action).putExtra("callId",callId).putExtra("sessionTag",sessionTag),PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    private fun sanitizePeerName(raw: String): String = raw.replace(Regex("[\\p{Cntrl}]")," ").trim().take(80)
    private fun notification(): Notification {
        val ended=liveState=="ended"
        val open=PendingIntent.getActivity(this,7002,Intent(this,MainActivity::class.java).putExtra(if(ended)"gdapCallAudioFailure" else "gdapVoiceControls",true).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP),PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val text=if(ended)terminalMessage else when(liveState){"active"->if(liveMuted)"Mikrofon disenyapkan." else "Mikrofon aktif. Audio panggilan berjalan.";"reconnecting"->"Menyambungkan kembali audio…";else->"Menyiapkan sambungan audio…"}
        val builder=(if(Build.VERSION.SDK_INT>=26)Notification.Builder(this,CHANNEL)else Notification.Builder(this).setPriority(Notification.PRIORITY_LOW)).setSmallIcon(R.drawable.ic_notification).setContentTitle(if(peerName.isNotEmpty())peerName else "GDAP · Panggilan aktif").setContentText(text).setContentIntent(open).setVisibility(Notification.VISIBILITY_PRIVATE).setOngoing(!ended).setAutoCancel(ended).setOnlyAlertOnce(true).setCategory(Notification.CATEGORY_CALL)
        if(!ended&&Build.VERSION.SDK_INT>=31){
            val person=Person.Builder().setName(if(peerName.isNotEmpty())peerName else "Panggilan GDAP").setImportant(true).build()
            builder.setStyle(Notification.CallStyle.forOngoingCall(person,actionIntent("END")))
        }else if(!ended)builder.addAction(Notification.Action.Builder(null,"Tutup panggilan",actionIntent("END")).build())
        if(!ended&&everConnected&&!mediaReconnecting&&(liveState=="active"||liveState=="reconnecting"))builder.addAction(Notification.Action.Builder(null,if(liveMuted)"Aktifkan mikrofon" else "Senyapkan",actionIntent("MUTE")).build())
        return builder.build()
    }
    private fun publish(message: String="") {
        if(!closing)getSystemService(NotificationManager::class.java).notify(NOTIFICATION,notification())
        sendBroadcast(Intent(STATE_EVENT).setPackage(packageName).putExtra("state",snapshot().put("message",message).toString()))
    }
    private fun finishCall(message: String) {
        if(closing)return
        closing=true;handler.removeCallbacks(watchdog)
        val playEnd=everConnected&&sessionTag.isNotEmpty()&&sessionTag==CallPush.sessionTag(SessionStore(this).read())
        android.util.Log.i("GdapCallTone","finish connected=$everConnected cue=$playEnd")
        val output=if(playEnd)CallEndTone.output(this) else null
        room?.disconnect();room?.release();room=null
        VoiceRoomService.callPriority("call:"+callId,false)
        // Capture the call route first; microphone/room are closed before local playback.
        if(playEnd)CallEndTone.play(applicationContext,output)
        liveState="ended";liveMuted=false;terminalMessage=message
        getSystemService(NotificationManager::class.java).notify(NOTIFICATION,notification())
        sendBroadcast(Intent(STATE_EVENT).setPackage(packageName).putExtra("state",snapshot().put("message",message).toString()))
        if(wake?.isHeld==true)wake?.release();wake=null
        val token=sessionToken;val id=callId;val endLeg=ownsLeg
        sessionToken="";sessionTag="";peerName="";scope.cancel()
        val endedNormally=message=="Panggilan ditutup."||message=="Panggilan sudah berakhir."
        stopForeground(if(endedNormally)STOP_FOREGROUND_REMOVE else STOP_FOREGROUND_DETACH);stopSelf()
        if(endLeg&&token.isNotEmpty()) {
            val worker=Executors.newSingleThreadExecutor()
            worker.execute{try{ApiClient.call(JSONObject().put("action","voice_end").put("token",token).put("callId",id))}catch(_: Exception){}finally{worker.shutdown()}}
        }
    }
    override fun onDestroy() {if(!closing&&callId.isNotEmpty())finishCall("Layanan audio dihentikan.");scope.cancel();handler.removeCallbacksAndMessages(null);if(wake?.isHeld==true)wake?.release();super.onDestroy()}
}
