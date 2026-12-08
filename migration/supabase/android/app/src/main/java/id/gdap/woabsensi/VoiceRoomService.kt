package id.gdap.woabsensi

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.provider.Settings
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.TextView
import io.livekit.android.LiveKit
import io.livekit.android.LiveKitOverrides
import io.livekit.android.AudioOptions
import io.livekit.android.audio.AudioHandler
import io.livekit.android.audio.AudioSwitchHandler
import io.livekit.android.events.RoomEvent
import io.livekit.android.events.collect
import io.livekit.android.room.Room
import io.livekit.android.room.track.VideoTrack
import io.livekit.android.room.track.Track
import io.livekit.android.room.track.RemoteTrackPublication
import io.livekit.android.room.track.LocalVideoTrackOptions
import io.livekit.android.room.track.VideoCaptureParameter
import io.livekit.android.renderer.TextureViewRenderer
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineExceptionHandler
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.Executors

class VoiceRoomService : Service() {
    data class VideoEntry(val key: String,val name: String,val track: VideoTrack,val local: Boolean)
    companion object {
        const val CHANNEL = "gdap-room-active-v1"
        private const val WALKIE_CHANNEL = "gdap-walkie-active-v1"
        const val STATE_EVENT = "id.gdap.NATIVE_VOICE_ROOM_STATE"
        private const val NOTIFICATION = 7003
        @Volatile private var activeService: VoiceRoomService? = null
        @Volatile private var liveId = ""
        @Volatile private var liveRequestId = ""
        @Volatile private var liveTitle = ""
        @Volatile private var liveState = "idle"
        @Volatile private var liveMuted = true
        @Volatile private var liveCanPublish = false
        @Volatile private var liveSpeakerSeat = 0
        @Volatile private var liveCamera = false
        @Volatile private var liveWalkie = false
        @Volatile private var liveWalkieOverlay = false
        @Volatile private var liveMessage = ""
        @Volatile private var liveSessionTag = ""

        @JvmStatic fun snapshot(): JSONObject = JSONObject()
            .put("id",liveId).put("requestId",liveRequestId).put("title",liveTitle)
            .put("state",liveState).put("muted",liveMuted).put("canPublish",liveCanPublish)
            .put("walkie",liveWalkie).put("walkieOverlay",liveWalkieOverlay).put("message",liveMessage).put("camera",liveCamera).put("speakerSeat",if(liveSpeakerSeat>0)liveSpeakerSeat else JSONObject.NULL)

        @JvmStatic fun videoVisible(id: String,tag: String,visible: Boolean) {
            activeService?.let { service -> service.handler.post { if(service.owned(id,tag))service.setVideoVisible(visible) } }
        }
        @JvmStatic fun camera(id: String,tag: String,enabled: Boolean) {
            activeService?.let { service -> service.handler.post { if(service.owned(id,tag))service.changeCamera(enabled) } }
        }
        @JvmStatic fun videoEntries(id: String,tag: String): List<VideoEntry> = activeService?.takeIf { it.owned(id,tag)&&it.videoVisible }?.entries().orEmpty()
        @JvmStatic fun initRenderer(id: String,tag: String,renderer: TextureViewRenderer): Boolean {
            val service=activeService?:return false
            if(!service.owned(id,tag)||!service.videoVisible)return false
            service.room?.initVideoRenderer(renderer)?:return false
            return true
        }

        @JvmStatic fun snapshotForSession(tag: String): JSONObject =
            if(tag.isNotEmpty()&&tag==liveSessionTag)snapshot() else JSONObject().put("state","idle").put("walkie",false)

        @JvmStatic fun setTalk(id: String,tag: String,enabled: Boolean) {
            activeService?.let { service -> service.handler.post { service.changeTalk(id,tag,enabled) } }
        }

        @JvmStatic fun setWalkieOverlay(id: String,tag: String,enabled: Boolean) {
            activeService?.let { service -> service.handler.post { service.changeWalkieOverlay(id,tag,enabled) } }
        }

        @JvmStatic fun callPriority(id: String,active: Boolean) {
            activeService?.let { service -> service.handler.post {
                if(service.walkieMode&&!service.closing) {
                    service.interruptions.call(id,active)
                    if(service.interruptions.paused())service.pauseForCall()
                    // Resume only after a fresh server heartbeat also clears its blocker.
                }
            } }
        }
        @JvmStatic fun pauseCallFromActivity(id: String,tag: String) {
            activeService?.let { service -> service.handler.post {
                if(service.walkieMode&&service.owned(id,tag)) {
                    service.interruptions.server(true);service.pauseForCall()
                }
            } }
        }

        @JvmStatic fun endFromActivity(id: String,tag: String) {
            activeService?.let { service -> service.handler.post { service.endIfOwned(id,tag) } }
        }

        @JvmStatic fun reseatFromActivity(id: String,tag: String) {
            activeService?.let { service -> service.handler.post { service.reseatIfOwned(id,tag) } }
        }

        @JvmStatic fun changeSeatFromActivity(id: String,tag: String,seat: Int,next: String) {
            activeService?.let { service -> service.handler.post { service.changeSeat(id,tag,seat,next) } }
        }

        @JvmStatic fun requestSeatFromActivity(id: String,tag: String,request: Boolean) {
            activeService?.let { service -> service.handler.post { service.updateSeatRequest(id,tag,request) } }
        }
    }

    private val handler = Handler(Looper.getMainLooper())
    private val micMutex = Mutex()
    private val seatMutex = Mutex()
    private var transitioning = false
    private var videoVisible = false
    private var participantNames = emptyMap<String,String>()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate + CoroutineExceptionHandler { _,_ ->
        finishRoom(if(walkieMode)"Sambungan Walkie Talkie dihentikan karena terjadi gangguan." else "Sambungan Voice Room dihentikan karena terjadi gangguan.")
    })
    private var room: Room? = null
    private var roomId = ""
    private var requestId = ""
    private var roomTitle = ""
    private var walkieMode = false
    private var sessionToken = ""
    private var sessionTag = ""
    private var startedAt = 0L
    private var lastServer = 0L
    private var ownsSeat = false
    private var ownsFloor = false
    private var walkiePublisher: Room? = null
    private var walkieBurstId = ""
    private var walkiePressVersion = 0L
    private var floorConfirmedAt = 0L
    private var floorHeartbeatJob: Job? = null
    private var closing = false
    private var desiredTalk = false
    private val interruptions = WalkieInterruptionPolicy()
    private var wake: PowerManager.WakeLock? = null
    private var wakeRenewedAt = 0L
    private var walkieOverlay: TextView? = null
    private var walkieOverlayWindow: WindowManager? = null
    private var overlayPressed = false
    private val watchdog = object : Runnable {
        override fun run() {
            if(closing)return
            val currentTag=SessionStore(this@VoiceRoomService).read()?.let { CallPush.sessionTag(it) }.orEmpty()
            val now=SystemClock.elapsedRealtime()
            if(!WalkieInterruptionPolicy.healthy(walkieMode,sessionTag.isNotEmpty()&&sessionTag==currentTag,now-lastServer,now-startedAt)) {
                finishRoom(if(walkieMode)"Walkie Talkie dihentikan karena sesi atau koneksi berakhir." else "Voice Room dihentikan karena sesi atau koneksi berakhir.")
                return
            }
            if(walkieMode&&now-wakeRenewedAt>=3600000L) {
                try{wake?.acquire(7200000);wakeRenewedAt=now}catch(_: Exception){finishRoom("Mode siaga belum dapat dipertahankan.");return}
            }
            if(liveWalkieOverlay&&!Settings.canDrawOverlays(this@VoiceRoomService)) {
                removeWalkieOverlay();liveMessage="Izin tombol HT dicabut. Tombol mengambang dimatikan.";publish()
            }
            if(walkieMode&&ownsFloor&&now-floorConfirmedAt>4500L)changeTalk(roomId,sessionTag,false)
            handler.postDelayed(this,1000)
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        activeService=this
    }

    override fun onStartCommand(intent: Intent?,flags: Int,startId: Int): Int {
        if(intent==null) {
            if(roomId.isEmpty())stopSelf()
            return START_NOT_STICKY
        }
        when(intent.action.orEmpty()) {
            "JOIN" -> startRoom(intent)
            "END" -> endIfOwned(intent.getStringExtra("roomId").orEmpty(),intent.getStringExtra("sessionTag").orEmpty())
            "OVERLAY_ON" -> changeWalkieOverlay(intent.getStringExtra("roomId").orEmpty(),intent.getStringExtra("sessionTag").orEmpty(),true)
            "OVERLAY_OFF" -> changeWalkieOverlay(intent.getStringExtra("roomId").orEmpty(),intent.getStringExtra("sessionTag").orEmpty(),false)
            else -> if(roomId.isEmpty())stopSelf()
        }
        return START_NOT_STICKY
    }

    private fun startRoom(intent: Intent) {
        if(roomId.isNotEmpty()) { publish();return }
        val id=intent.getStringExtra("roomId").orEmpty()
        val request=intent.getStringExtra("requestId").orEmpty()
        val title=intent.getStringExtra("title").orEmpty()
        val walkie=intent.getBooleanExtra("walkie",false)
        val current=SessionStore(this).read()
        val tag=current?.let { CallPush.sessionTag(it) }.orEmpty()
        val permit=intent.getStringExtra("permit").orEmpty()
        if(current==null||!uuid(id)||!uuid(request)||title.isBlank()||title.length>80||tag.isEmpty()||
            !NativeVoiceRoomPermit.consume(permit,id,request,tag,SystemClock.elapsedRealtime())||
            checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED||
            !GpsRuntime.notificationPermission(this)) {
            stopSelf()
            return
        }
        roomId=id;requestId=request;roomTitle=title;walkieMode=walkie;sessionToken=current.optString("token");sessionTag=tag
        liveSessionTag=tag
        startedAt=SystemClock.elapsedRealtime();lastServer=startedAt
        liveId=id;liveRequestId=request;liveTitle=title;liveState="connecting";liveMuted=true;liveCanPublish=false;liveWalkie=walkie;liveWalkieOverlay=false;liveMessage="Menghubungkan audio ruang…"
        try {
            val manager=getSystemService(NotificationManager::class.java)
            val channel=NotificationChannel(
                if(walkie)WALKIE_CHANNEL else CHANNEL,
                if(walkie)"Walkie Talkie aktif" else "GDAP audio aktif",
                if(walkie)NotificationManager.IMPORTANCE_DEFAULT else NotificationManager.IMPORTANCE_LOW
            )
            if(!walkie)channel.setSound(null,null)
            channel.description=if(walkie)"Pemberitahuan saat bergabung ke kanal Walkie Talkie dan status sesi audio." else "Status sesi audio GDAP."
            channel.lockscreenVisibility=Notification.VISIBILITY_PRIVATE
            manager.createNotificationChannel(channel)
            if(Build.VERSION.SDK_INT>=30)startForeground(NOTIFICATION,notification(),ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
            else startForeground(NOTIFICATION,notification())
            wake=getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"GDAP:VoiceRoom").apply { setReferenceCounted(false);acquire(7200000) }
            wakeRenewedAt=SystemClock.elapsedRealtime()
        } catch(_: Exception) {
            finishRoom("Layanan audio latar belum dapat dimulai.")
            return
        }
        publish()
        handler.post(watchdog)
        scope.launch {
            try {
                try { seatMutex.withLock { connectRoom() } }
                catch(error: Exception) { if(!walkieMode||!interruptions.paused()||!ownsSeat)throw error }
                heartbeatLoop()
            } catch(_: CancellationException) {
                if(!closing)finishRoom("Sambungan Voice Room dibatalkan.")
            } catch(error: Exception) {
                if(!closing)finishRoom(error.message?.takeIf { it.isNotBlank() }?: "Audio belum dapat tersambung. Periksa izin dan koneksi internet.")
            }
        }
    }

    private suspend fun connectRoom() {
                val ticket=interruptions.ticket()
                val grant=api("join",JSONObject().put("roomId",roomId).put("requestId",requestId))
                if(grant.optString("serverUrl")!="wss://gdap-team-dev-enwiygsx.livekit.cloud"||
                    grant.optString("token").length !in 20..8192)throw IllegalStateException("Token audio belum tersedia.")
                if(walkieMode&&(grant.optInt("protocol")!=2||grant.optBoolean("canPublish")||!grant.optBoolean("canTalk")))throw IllegalStateException("Protokol Walkie Talkie belum sesuai.")
                ownsSeat=true;lastServer=SystemClock.elapsedRealtime()
                if(walkieMode&&!interruptions.canRecover(ticket))return
                val connected=LiveKit.create(applicationContext);room=connected
                if(walkieMode)(connected.audioHandler as? AudioSwitchHandler)?.registerOnAudioFocusChangeListener { change ->
                    handler.post {
                        if(!closing&&room===connected) {
                            if(change==AudioManager.AUDIOFOCUS_GAIN)interruptions.call("audio-focus",false)
                            else if(change==AudioManager.AUDIOFOCUS_LOSS||change==AudioManager.AUDIOFOCUS_LOSS_TRANSIENT||change==AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) {
                                interruptions.call("audio-focus",true);pauseForCall()
                            }
                        }
                    }
                }
                scope.launch {
                    connected.events.collect { event ->
                        when(event) {
                            is RoomEvent.Disconnected -> if(!closing&&!transitioning&&room===connected)finishRoom("Sambungan audio terputus. Gabung kembali untuk melanjutkan.")
                            is RoomEvent.Reconnecting -> if(!closing&&!transitioning&&room===connected) {
                                if(walkieMode) {
                                    changeTalk(roomId,sessionTag,false)
                                    liveState="reconnecting";liveMuted=true;liveMessage="Jaringan terputus sementara. Tetap tergabung; menyambungkan kembali."
                                    publish()
                                } else finishRoom("Jaringan tidak stabil. Audio dihentikan; gabung kembali untuk melanjutkan.")
                            }
                            is RoomEvent.Reconnected -> if(!closing&&!transitioning&&room===connected) {
                                desiredTalk=false;liveState="active";liveMuted=true;liveMessage="Terhubung kembali. Mikrofon senyap.";publish()
                            }
                            is RoomEvent.TrackPublished -> if(room===connected&&event.publication.kind==Track.Kind.VIDEO)(event.publication as? RemoteTrackPublication)?.setSubscribed(videoVisible)
                            is RoomEvent.TrackSubscribed -> if(room===connected&&(event.track.kind==Track.Kind.VIDEO&&!videoVisible||walkieMode&&interruptions.paused()&&event.track.kind==Track.Kind.AUDIO))(event.publication as? RemoteTrackPublication)?.setSubscribed(false)
                            else -> Unit
                        }
                    }
                }
                withTimeout(20000){connected.connect(grant.getString("serverUrl"),grant.getString("token"))}
                currentCoroutineContext().ensureActive()
                connected.localParticipant.setMicrophoneEnabled(false)
                if(closing||room!==connected||walkieMode&&!interruptions.canRecover(ticket)) {
                    if(room===connected)room=null
                    connected.disconnect();connected.release();return
                }
                desiredTalk=false;liveState="active";liveMuted=true;liveCanPublish=if(walkieMode)grant.optBoolean("canTalk") else grant.optBoolean("canPublish");liveSpeakerSeat=grant.optInt("speakerSeat",0);liveMessage=if(liveCanPublish)"Terhubung. Mikrofon senyap; gunakan tombol mikrofon untuk berbicara." else "Terhubung sebagai pendengar. Tekan kursi kosong untuk naik.";publish()
    }

    private suspend fun api(operation: String,input: JSONObject): JSONObject = withContext(Dispatchers.IO) {
        val current=SessionStore(this@VoiceRoomService).read()
        if(current==null||current.optString("token")!=sessionToken)throw IllegalStateException("Sesi berakhir. Silakan login kembali.")
        val backendOperation=if(walkieMode)when(operation) {
            "join" -> "walkieJoin"
            "pulse" -> "walkiePulse"
            "talk" -> "walkieTalk"
            else -> operation
        }else operation
        ApiClient.callVoiceRoom(backendOperation,input,sessionToken)
    }

    private suspend fun heartbeatLoop() {
        try {
            while(currentCoroutineContext().isActive&&!closing) {
                try {
                    seatMutex.withLock {
                        val pulse=JSONObject().put("roomId",roomId).put("requestId",requestId)
                        if(walkieMode)pulse.put("talking",desiredTalk&&ownsFloor).put("burstId",walkieBurstId)
                        val data=api("pulse",pulse)
                        if(!hasSeat(data))throw IllegalStateException("Sesi ruang sudah berakhir.")
                        lastServer=SystemClock.elapsedRealtime()
                        if(walkieMode) {
                            interruptions.server(data.optBoolean("pausedForCall"))
                            if(interruptions.paused())pauseForCall()
                            else if(liveState=="paused") {
                                val previous=room;room=null;previous?.disconnect();previous?.release()
                                liveState="connecting";liveMessage="Panggilan selesai. Menyambungkan kembali sebagai pendengar.";publish()
                                try { connectRoom() }
                                catch(error: Exception) { if(!interruptions.paused())throw error }
                            }
                        }
                        if(walkieMode&&ownsFloor&&pulse.optString("burstId")==walkieBurstId){if(data.optBoolean("floorHeld"))floorConfirmedAt=SystemClock.elapsedRealtime() else changeTalk(roomId,sessionTag,false)}
                        val list=data.optJSONArray("rooms")?:JSONArray()
                        for(i in 0 until list.length()){
                            val item=list.optJSONObject(i)?:continue
                            if(item.optString("id")==roomId){val participants=item.optJSONArray("participants")?:JSONArray();val names=mutableMapOf<String,String>();for(j in 0 until participants.length()){val person=participants.optJSONObject(j)?:continue;names[person.optString("identity")]=person.optString("name")};participantNames=names}
                        }
                        lastServer=SystemClock.elapsedRealtime()
                    }
                    delay(if(walkieMode&&liveState=="paused")2500 else 8000)
                } catch(error: CancellationException) {
                    throw error
                } catch(error: Exception) {
                    if(!walkieMode||!transientNetworkError(error))throw error
                    if(closing)return
                    changeTalk(roomId,sessionTag,false)
                    liveMuted=true;liveMessage="Koneksi server terputus sementara. Tetap tergabung; mencoba kembali."
                    publish();delay(2000)
                }
            }
        } catch(_: CancellationException) {
        } catch(error: Exception) {
            if(!closing)finishRoom(error.message?.takeIf { it.isNotBlank() }?: "Status ruang belum dapat dikonfirmasi.")
        }
    }

    private fun transientNetworkError(error: Throwable): Boolean {
        var cause: Throwable? = error
        while(cause!=null) {
            if(cause is java.io.IOException)return true
            cause=cause.cause
        }
        return false
    }

    private fun hasSeat(data: JSONObject): Boolean {
        val rooms=data.optJSONArray("rooms")?:JSONArray()
        for(index in 0 until rooms.length()) {
            val item=rooms.optJSONObject(index)?:continue
            if(item.optString("id")!=roomId)continue
            val seat=item.optJSONObject("mySeat")?:return false
            return seat.optBoolean("mine")&&seat.optString("requestId")==requestId
        }
        return false
    }

    private fun pauseForCall() {
        if(closing||!walkieMode)return
        if(liveState=="paused") {
            if(!interruptions.onlyAudioFocus()) { val previous=room;room=null;try{previous?.disconnect();previous?.release()}catch(_: Exception){} }
            return
        }
        desiredTalk=false;walkiePressVersion++
        val burst=walkieBurstId;walkieBurstId="";stopWalkiePublisher()
        if(interruptions.onlyAudioFocus()) {
            // Keep the SDK's focus observer alive to receive a later GAIN.
            room?.remoteParticipants?.values?.forEach { person -> person.trackPublications.values.forEach { publication -> if(publication.kind==Track.Kind.AUDIO)(publication as? RemoteTrackPublication)?.setSubscribed(false) } }
        } else { val previous=room;room=null;try{previous?.disconnect();previous?.release()}catch(_: Exception){} }
        liveMuted=true;liveCanPublish=false;liveState="paused"
        liveMessage=if(interruptions.onlyAudioFocus())"Audio dipakai aplikasi lain. Walkie dijeda sampai fokus audio kembali." else "Telepon mendapat prioritas. Walkie dijeda; akan kembali sebagai pendengar."
        publish()
        if(burst.isNotEmpty())scope.launch{releaseWalkieBurst(burst)}
    }

    private fun changeSeat(id: String,tag: String,seat: Int,next: String) {
        if(closing||transitioning||walkieMode||liveState!="active"||id!=roomId||tag!=sessionTag||seat !in 0..20||!uuid(next)||next==requestId||sessionTag!=SessionStore(this).read()?.let { CallPush.sessionTag(it) }.orEmpty())return
        transitioning=true;desiredTalk=false;liveState="connecting";liveMessage=if(seat>0)"Naik ke kursi $seat…" else "Turun menjadi pendengar…";publish()
        scope.launch {
            try {
                seatMutex.withLock {
                    micMutex.withLock { withTimeout(5000){room?.localParticipant?.setCameraEnabled(false);room?.localParticipant?.setMicrophoneEnabled(false)};liveCamera=false;liveMuted=true }
                    val input=JSONObject().put("roomId",roomId).put("requestId",requestId)
                    if(seat>0)input.put("seat",seat)
                    api(if(seat>0)"claimSeat" else "dropSeat",input)
                    lastServer=SystemClock.elapsedRealtime()
                    val previous=room;room=null;previous?.disconnect();previous?.release()
                    requestId=next;liveRequestId=next;liveCanPublish=false;liveSpeakerSeat=0;publish()
                    connectRoom()
                }
            } catch(_: CancellationException) { }
              catch(_: Exception) { if(!closing)finishRoom("Perubahan kursi belum selesai. Audio dihentikan; gabung kembali untuk melanjutkan.") }
            finally { transitioning=false }
        }
    }

    private fun owned(id: String,tag: String): Boolean = !closing&&id==roomId&&tag.isNotEmpty()&&tag==sessionTag&&tag==SessionStore(this).read()?.let { CallPush.sessionTag(it) }.orEmpty()

    private fun setVideoVisible(visible: Boolean) {
        videoVisible=visible
        room?.remoteParticipants?.values?.forEach { person -> person.trackPublications.values.forEach { publication -> if(publication.kind==Track.Kind.VIDEO)(publication as? RemoteTrackPublication)?.setSubscribed(visible) } }
        if(!visible)changeCamera(false)
    }

    private fun changeCamera(enabled: Boolean) {
        if(enabled&&(!videoVisible||closing||transitioning||liveState!="active"||!liveCanPublish||checkSelfPermission(Manifest.permission.CAMERA)!=PackageManager.PERMISSION_GRANTED))return
        scope.launch {
            try {
                micMutex.withLock {
                    if(enabled&&(!videoVisible||closing||transitioning||!liveCanPublish))return@withLock
                    if(Build.VERSION.SDK_INT>=30&&enabled)startForeground(NOTIFICATION,notification(),ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE or ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA)
                    room?.localParticipant?.videoTrackCaptureDefaults=LocalVideoTrackOptions(captureParams=VideoCaptureParameter(640,360,15))
                    val changed=withTimeout(10000){room?.localParticipant?.setCameraEnabled(enabled)}
                    if(enabled&&changed!=true)throw IllegalStateException("Camera unavailable")
                    if(enabled&&(!videoVisible||closing||transitioning)){room?.localParticipant?.setCameraEnabled(false);liveCamera=false}else liveCamera=enabled&&room!=null
                    if(Build.VERSION.SDK_INT>=30&&!liveCamera&&!closing)startForeground(NOTIFICATION,notification(),ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
                    publish()
                }
            }catch(_: Exception){
                try{withTimeout(3000){room?.localParticipant?.setCameraEnabled(false)}}catch(_: Exception){finishRoom("Kamera dihentikan karena terjadi gangguan.");return@launch}
                liveCamera=false;liveMessage="Kamera belum dapat digunakan. Periksa izin kamera.";publish()
            }
        }
    }

    private fun entries(): List<VideoEntry> {
        val connected=room?:return emptyList();val result=mutableListOf<VideoEntry>()
        for(person in connected.remoteParticipants.values)for(publication in person.trackPublications.values){
            val track=publication.track as? VideoTrack?:continue
            if(publication.source==Track.Source.CAMERA&&!publication.muted)result.add(VideoEntry(publication.sid,participantNames[person.identity?.value].orEmpty().ifEmpty { "Peserta" },track,false))
        }
        if(liveCamera)for(publication in connected.localParticipant.trackPublications.values){val track=publication.track as? VideoTrack?:continue;if(publication.source==Track.Source.CAMERA&&!publication.muted)result.add(VideoEntry(publication.sid,"Anda",track,true))}
        return result.take(20)
    }

    private fun updateSeatRequest(id: String,tag: String,request: Boolean) {
        if(closing||walkieMode||liveState!="active"||id!=roomId||tag!=sessionTag||sessionTag!=SessionStore(this).read()?.let { CallPush.sessionTag(it) }.orEmpty())return
        scope.launch {
            try {
                api(if(request)"requestSeat" else "cancelSeat",JSONObject().put("roomId",roomId).put("requestId",requestId))
                liveMessage=if(request)"Permintaan kursi dikirim. Tunggu persetujuan pemilik ruang." else "Permintaan kursi dibatalkan."
            } catch(_: Exception) { liveMessage="Permintaan kursi belum dapat diperbarui. Coba kembali." }
            publish()
        }
    }

    private fun changeTalk(id: String,tag: String,enabled: Boolean) {
        if(closing||id!=roomId||tag!=sessionTag||sessionTag!=SessionStore(this).read()?.let { CallPush.sessionTag(it) }.orEmpty())return
        if(enabled&&(!liveCanPublish||liveState!="active"||transitioning))return
        if(desiredTalk==enabled)return
        desiredTalk=enabled
        if(walkieMode){
            val version=++walkiePressVersion
            if(!enabled){val previous=walkieBurstId;walkieBurstId="";stopWalkiePublisher();liveMessage="Mikrofon senyap.";scope.launch{releaseWalkieBurst(previous)};publish()}
            else {liveMessage="Menyiapkan giliran bicara…";publish();scope.launch{startWalkieBurst(version)}}
            return
        }
        scope.launch {
            micMutex.withLock {
                val connected=room?:return@withLock
                while(!closing&&room===connected) {
                    val target=desiredTalk&&liveState=="active"
                    if(liveMuted==!target)break
                    try {
                        connected.localParticipant.setMicrophoneEnabled(target)
                        liveMuted=!target
                        liveMessage=if(target)"Mikrofon aktif. Lepaskan tombol untuk senyap." else "Mikrofon senyap."
                        publish()
                    }catch(_: Exception){desiredTalk=false;liveMuted=true;liveMessage="Mikrofon belum dapat diaktifkan. Periksa izin mikrofon.";publish();return@withLock}
                    if(desiredTalk==target)break
                }
            }
        }
    }

    private fun stopWalkiePublisher() {
        floorHeartbeatJob?.cancel();floorHeartbeatJob=null
        val previous=walkiePublisher;walkiePublisher=null;ownsFloor=false;liveMuted=true
        try{previous?.disconnect()}catch(_: Exception){}
        try{previous?.release()}catch(_: Exception){}
    }

    private suspend fun releaseWalkieBurst(burst: String) {
        if(burst.isEmpty())return
        try{api("talk",JSONObject().put("roomId",roomId).put("requestId",requestId).put("enabled",false).put("burstId",burst))}catch(_: Exception){}
    }

    private suspend fun startWalkieBurst(version: Long) {
        if(closing||!walkieMode||!desiredTalk||version!=walkiePressVersion)return
        val burst=UUID.randomUUID().toString();walkieBurstId=burst
        fun current()=!closing&&walkieMode&&desiredTalk&&version==walkiePressVersion&&sessionTag==SessionStore(this).read()?.let{CallPush.sessionTag(it)}.orEmpty()
        var candidate: Room? = null
        try {
            var cleanupRetries=0
            var grant: JSONObject
            while(true) {
                grant=api("talk",JSONObject().put("roomId",roomId).put("requestId",requestId).put("enabled",true).put("burstId",burst))
                if(!current()){releaseWalkieBurst(burst);return}
                if(grant.optBoolean("granted")||!grant.optBoolean("releasing")||cleanupRetries>=2)break
                cleanupRetries++
                liveMessage="Menunggu giliran sebelumnya dilepas…";publish()
                delay(2000)
                if(!current()){releaseWalkieBurst(burst);return}
            }
            if(!grant.optBoolean("granted")){desiredTalk=false;liveMuted=true;walkieBurstId="";liveMessage=if(grant.optBoolean("releasing"))"Giliran sebelumnya belum dapat dilepas. Coba kembali." else "Kanal sedang digunakan. Tunggu giliran, lalu coba kembali.";publish();return}
            val keys=grant.optJSONObject("publisher")?:throw IllegalStateException("Izin bicara belum tersedia.")
            if(keys.optString("burstId")!=burst||keys.optString("serverUrl")!="wss://gdap-team-dev-enwiygsx.livekit.cloud"||!keys.optBoolean("canPublish")||keys.optBoolean("canPublishCamera",true)||keys.optString("token").length !in 20..8192||keys.optLong("expiresAt")<=System.currentTimeMillis())throw IllegalStateException("Izin bicara tidak valid.")
            ownsFloor=true;floorConfirmedAt=SystemClock.elapsedRealtime()
            floorHeartbeatJob=scope.launch {
                try {
                    while(current()&&ownsFloor&&walkieBurstId==burst){
                        delay(2000)
                        seatMutex.withLock {
                            if(current()&&ownsFloor&&walkieBurstId==burst){
                                val pulse=api("pulse",JSONObject().put("roomId",roomId).put("requestId",requestId).put("talking",true).put("burstId",burst))
                                if(current()&&walkieBurstId==burst){if(!pulse.optBoolean("floorHeld"))changeTalk(roomId,sessionTag,false) else {floorConfirmedAt=SystemClock.elapsedRealtime();lastServer=floorConfirmedAt}}
                            }
                        }
                    }
                }catch(_: CancellationException){}catch(_: Exception){if(current())changeTalk(roomId,sessionTag,false)}
            }
            // The listener owns audio focus/routing. A per-burst publisher must
            // not steal focus from that same listener and pause its own PTT.
            val publisher=LiveKit.create(applicationContext,overrides=LiveKitOverrides(audioOptions=AudioOptions(audioHandler=object: AudioHandler {
                override fun start() {}
                override fun stop() {}
            })));candidate=publisher;walkiePublisher=publisher
            scope.launch{publisher.events.collect{event->if(current()&&walkiePublisher===publisher&&(event is RoomEvent.Disconnected||event is RoomEvent.Reconnecting))changeTalk(roomId,sessionTag,false)}}
            withTimeout(5000){publisher.connect(keys.getString("serverUrl"),keys.getString("token"))}
            if(!current()||walkiePublisher!==publisher){publisher.disconnect();publisher.release();releaseWalkieBurst(burst);return}
            withTimeout(4000){publisher.localParticipant.setMicrophoneEnabled(true)}
            if(!current()||walkiePublisher!==publisher){publisher.disconnect();publisher.release();releaseWalkieBurst(burst);return}
            liveMuted=false;liveMessage="Walkie Talkie aktif. Lepaskan tombol untuk senyap.";publish()
        }catch(error: Exception){
            if(version==walkiePressVersion){desiredTalk=false;walkieBurstId="";stopWalkiePublisher();liveMessage="Giliran bicara belum dapat digunakan. Coba kembali.";publish()}
            if(candidate!==walkiePublisher){try{candidate?.disconnect();candidate?.release()}catch(_: Exception){}}
            releaseWalkieBurst(burst)
        }
    }

    private fun endIfOwned(id: String,tag: String) {
        if(id==roomId&&tag==sessionTag)finishRoom(if(walkieMode)"Anda telah keluar dari kanal Walkie Talkie." else "Anda telah keluar dari Voice Room.")
    }

    private fun reseatIfOwned(id: String,tag: String) {
        if(closing||walkieMode||id!=roomId||tag!=sessionTag||sessionTag!=SessionStore(this).read()?.let { CallPush.sessionTag(it) }.orEmpty())return
        scope.launch {
            try {
                api("reseat",JSONObject().put("roomId",roomId).put("requestId",requestId))
                ownsSeat=false
                finishRoom("Kursi disetujui. Gabung kembali untuk mengaktifkan mikrofon.")
            } catch(error: Exception) {
                liveMessage=error.message?.takeIf { it.isNotBlank() }?: "Kursi belum dapat diaktifkan. Coba kembali."
                publish()
            }
        }
    }

    private fun actionIntent(action: String): PendingIntent = PendingIntent.getService(this,action.hashCode(),
        Intent(this,VoiceRoomService::class.java).setAction(action).putExtra("roomId",roomId).putExtra("sessionTag",sessionTag),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

    private fun changeWalkieOverlay(id: String,tag: String,enabled: Boolean) {
        if(!walkieMode||!owned(id,tag))return
        if(!enabled) {
            removeWalkieOverlay()
            liveMessage="Tombol HT mengambang dimatikan."
            publish()
            return
        }
        if(!Settings.canDrawOverlays(this)) {
            liveMessage="Izinkan tombol HT tampil di atas aplikasi lain."
            publish()
            return
        }
        if(walkieOverlay!=null)return
        val manager=getSystemService(WindowManager::class.java)
        if(manager==null) {
            liveMessage="Tombol HT mengambang belum dapat ditampilkan."
            publish()
            return
        }
        val control=TextView(this).apply {
            gravity=Gravity.CENTER
            setTextColor(Color.WHITE)
            textSize=12f
            setTypeface(android.graphics.Typeface.DEFAULT,android.graphics.Typeface.BOLD)
            setPadding(overlayDp(12),overlayDp(10),overlayDp(12),overlayDp(10))
            background=GradientDrawable().apply {
                shape=GradientDrawable.RECTANGLE
                cornerRadius=overlayDp(18).toFloat()
                setColor(Color.rgb(13,148,136))
            }
            contentDescription="Walkie Talkie, tahan tombol mengambang untuk bicara"
            isClickable=true
            setOnTouchListener { view,event ->
                when(event.actionMasked) {
                    MotionEvent.ACTION_DOWN -> {
                        if(!overlayPressed&&liveState=="active"&&liveCanPublish&&!transitioning&&!interruptions.paused()) {
                            overlayPressed=true
                            view.isPressed=true
                            changeTalk(roomId,sessionTag,true)
                        }
                        true
                    }
                    MotionEvent.ACTION_UP,MotionEvent.ACTION_CANCEL -> {
                        val release=overlayPressed
                        overlayPressed=false
                        view.isPressed=false
                        if(release)changeTalk(roomId,sessionTag,false)
                        true
                    }
                    else -> true
                }
            }
        }
        val params=WindowManager.LayoutParams(
            overlayDp(144),overlayDp(64),WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity=Gravity.END or Gravity.CENTER_VERTICAL
            x=overlayDp(12)
        }
        try {
            manager.addView(control,params)
        } catch(error: SecurityException) {
            liveMessage="Izin tombol HT mengambang tidak tersedia."
            publish()
            return
        } catch(error: WindowManager.BadTokenException) {
            liveMessage="Tombol HT mengambang belum dapat ditampilkan."
            publish()
            return
        }
        walkieOverlayWindow=manager
        walkieOverlay=control
        liveWalkieOverlay=true
        liveMessage="Tombol HT mengambang aktif. Tahan untuk bicara."
        updateWalkieOverlay()
        publish()
    }

    private fun updateWalkieOverlay() {
        val control=walkieOverlay?:return
        val canTalk=liveState=="active"&&liveCanPublish&&!transitioning&&!interruptions.paused()
        control.text=when {
            liveState=="paused" -> "DIJEDA\nUNTUK TELEPON"
            liveState=="reconnecting" -> "TERGABUNG\nMENYAMBUNG…"
            liveState!="active" -> "WALKIE\nMENUNGGU"
            desiredTalk&&liveMuted -> "TERGABUNG\nMENYIAPKAN MIC…"
            !liveMuted -> "TERGABUNG\nON MIC · LEPAS"
            else -> "TERGABUNG\nMENDENGARKAN"
        }
        control.contentDescription=when {
            liveState=="paused" -> "Walkie Talkie dijeda untuk telepon."
            liveState=="reconnecting" -> "Masih tergabung di Walkie Talkie; menyambungkan kembali."
            liveState!="active" -> "Walkie Talkie sedang menyambungkan."
            desiredTalk&&liveMuted -> "Masih tergabung di Walkie Talkie; sedang menyiapkan mikrofon."
            !liveMuted -> "Masih tergabung; sedang ON MIC. Lepaskan tombol untuk mute."
            !canTalk -> "Masih tergabung di Walkie Talkie dan sedang mendengarkan; tombol bicara belum tersedia."
            else -> "Masih tergabung di Walkie Talkie dan sedang mendengarkan. Tahan tombol untuk bicara."
        }
        (control.background as? GradientDrawable)?.setColor(if(!liveMuted)Color.rgb(190,24,44) else if(canTalk)Color.rgb(13,148,136) else Color.DKGRAY)
        control.alpha=if(canTalk)1f else .68f
    }

    private fun removeWalkieOverlay() {
        val wasPressed=overlayPressed
        overlayPressed=false
        val control=walkieOverlay
        val manager=walkieOverlayWindow
        walkieOverlay=null
        walkieOverlayWindow=null
        liveWalkieOverlay=false
        if(control?.isAttachedToWindow==true)manager?.removeView(control)
        if(wasPressed&&!closing)changeTalk(roomId,sessionTag,false)
    }

    private fun overlayDp(value: Int): Int = (value*resources.displayMetrics.density+0.5f).toInt()

    private fun notification(): Notification {
        val channelId=if(walkieMode)WALKIE_CHANNEL else CHANNEL
        val open=PendingIntent.getActivity(this,NOTIFICATION,
            Intent(this,MainActivity::class.java).putExtra("gdapVoiceRoomControls",true).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val text=when(liveState) {
            "paused" -> "Walkie dijeda untuk telepon: $roomTitle"
            "active" -> if(walkieMode) {
                if(liveMuted)"Masih tergabung · $roomTitle · Mendengarkan · mikrofon senyap"
                else "Masih tergabung · $roomTitle · Sedang ON MIC"
            } else if(liveMuted)"Mendengarkan: $roomTitle · mikrofon senyap" else "Mikrofon aktif: $roomTitle"
            "reconnecting" -> if(walkieMode)"Masih tergabung · $roomTitle · jaringan berubah, menyambungkan kembali…" else "Menyambungkan kembali audio ruang…"
            else -> "Menyambungkan ke $roomTitle…"
        }
        val publicText=when(liveState) {
            "paused" -> "Walkie Talkie dijeda untuk telepon"
            "active" -> if(walkieMode) {
                if(liveMuted)"Walkie Talkie · Masih tergabung · Mendengarkan"
                else "Walkie Talkie · Masih tergabung · Sedang ON MIC"
            } else "Sambungan audio aktif"
            "reconnecting" -> if(walkieMode)"Walkie Talkie · Masih tergabung · Menyambungkan kembali" else "Menyambungkan kembali audio"
            else -> "Menyambungkan audio"
        }
        val publicVersion=Notification.Builder(this,channelId)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(if(walkieMode)"GDAP · Walkie Talkie" else "GDAP · Voice Room")
            .setContentText(publicText)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setCategory(Notification.CATEGORY_SERVICE)
            .build()
        val builder=Notification.Builder(this,channelId)
            .setSmallIcon(R.drawable.ic_notification).setContentTitle(if(walkieMode)"GDAP · Walkie Talkie" else "GDAP · Voice Room")
            .setContentText(text).setContentIntent(open).setVisibility(Notification.VISIBILITY_PRIVATE)
            .setPublicVersion(publicVersion).setOngoing(true).setOnlyAlertOnce(true).setCategory(Notification.CATEGORY_SERVICE)
        if(walkieMode&&liveState=="active"&&liveCanPublish) {
            val label=when {
                liveWalkieOverlay -> "Sembunyikan tombol HT"
                Settings.canDrawOverlays(this) -> "Tampilkan tombol HT"
                else -> "Atur tombol HT"
            }
            val control=when {
                liveWalkieOverlay -> actionIntent("OVERLAY_OFF")
                Settings.canDrawOverlays(this) -> actionIntent("OVERLAY_ON")
                else -> open
            }
            builder.addAction(Notification.Action.Builder(null,label,control).build())
        }
        builder.addAction(Notification.Action.Builder(null,"Keluar ruang",actionIntent("END")).build())
        return builder.build()
    }

    private fun publish() {
        if(closing&&liveState!="ended")return
        if(liveState!="ended"){updateWalkieOverlay();getSystemService(NotificationManager::class.java).notify(NOTIFICATION,notification())}
        sendBroadcast(Intent(STATE_EVENT).setPackage(packageName).putExtra("state",snapshot().toString()))
    }

    private fun finishRoom(message: String) {
        if(closing)return
        closing=true;interruptions.end();handler.removeCallbacks(watchdog);desiredTalk=false;walkiePressVersion++;removeWalkieOverlay();stopWalkiePublisher()
        val connected=room;room=null
        connected?.disconnect();connected?.release()
        videoVisible=false;liveCamera=false;participantNames=emptyMap();liveState="ended";liveMuted=true;liveCanPublish=false;liveMessage=message;publish()
        val walkie=walkieMode
        walkieMode=false;ownsFloor=false
        if(wake?.isHeld==true)wake?.release();wake=null
        val token=sessionToken;val id=roomId;val request=requestId;val leave=ownsSeat
        sessionToken="";sessionTag="";scope.cancel()
        stopForeground(STOP_FOREGROUND_REMOVE);stopSelf()
        if(leave&&token.isNotEmpty()) {
            val worker=Executors.newSingleThreadExecutor()
            worker.execute {
                try { ApiClient.callVoiceRoom(if(walkie)"walkieLeave" else "leave",JSONObject().put("roomId",id).put("requestId",request),token) }
                catch(_: Exception) { }
                finally { worker.shutdown() }
            }
        }
    }

    private fun uuid(value: String): Boolean {
        return try { UUID.fromString(value).toString().equals(value,true) }
        catch(_: IllegalArgumentException) { false }
    }

    override fun onDestroy() {
        if(!closing&&roomId.isNotEmpty())finishRoom("Layanan audio ruang dihentikan.")
        removeWalkieOverlay()
        if(activeService===this)activeService=null
        scope.cancel();handler.removeCallbacksAndMessages(null)
        if(wake?.isHeld==true)wake?.release();wake=null
        super.onDestroy()
    }
}
