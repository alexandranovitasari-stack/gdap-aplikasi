package id.gdap.woabsensi;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.os.*;
import android.view.*;
import android.widget.*;
import org.json.JSONObject;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Private call surface. A push may show it, but only an explicit answer opens audio. */
public final class IncomingCallActivity extends Activity {
    private final Handler handler=new Handler(Looper.getMainLooper());
    private final ExecutorService network=Executors.newSingleThreadExecutor();
    private String id="",tag="";
    private long expires,openedAt;
    private boolean visible,busy,answering,verified,answerRequested,joined,closed,audioFailureNotified;
    private TextView caller,notice,countdown;
    private Button accept,reject,open;
    private static final int MICROPHONE=31;
    private final BroadcastReceiver audioState=new BroadcastReceiver(){@Override public void onReceive(Context context,Intent intent){refreshAudio();}};
    private final Runnable tick=new Runnable(){@Override public void run(){
        if(closed)return;
        if(joined){refreshAudio();}
        else if(!openable()&&!busy){CallDiagnostics.log(IncomingCallActivity.this,"activity finish not-openable");finish();return;}
        else if(SystemClock.elapsedRealtime()-openedAt>180000){CallDiagnostics.log(IncomingCallActivity.this,"activity finish 180s cap");finish();return;}
        else if(!verified&&expires<=System.currentTimeMillis()&&SystemClock.elapsedRealtime()-openedAt>30000){CallDiagnostics.log(IncomingCallActivity.this,"activity finish unverified-expired");finish();return;}
        else if(countdown!=null)countdown.setText("Menunggu jawaban Â· "+Math.max(0,(expires-System.currentTimeMillis()+999)/1000)+" detik");
        handler.postDelayed(this,1000);
    }};
    private final Runnable poll=new Runnable(){@Override public void run(){if(visible&&!closed&&!joined){inspect();handler.postDelayed(this,4000);}}};

    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        id=getIntent().getStringExtra("gdapCall");tag=getIntent().getStringExtra("gdapCallTag");expires=getIntent().getLongExtra("gdapCallExpires",0);
        openedAt=SystemClock.elapsedRealtime();
        CallDiagnostics.install(this);
        CallDiagnostics.log(this,"activity open validId="+CallPushPolicy.validId(id)+" sameSession="+sameSession()+" hasSession="+(new SessionStore(this).read()!=null)+" dismissed="+CallPush.dismissed(this,id,tag)+" expiresInMs="+(expires-System.currentTimeMillis()));
        if(!openable()){CallDiagnostics.log(this,"activity finish at create not-openable");finish();return;}
        if(Build.VERSION.SDK_INT>=27){setShowWhenLocked(true);setTurnScreenOn(true);}
        else getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED|WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        androidx.core.content.ContextCompat.registerReceiver(this,audioState,new IntentFilter(VoiceCallService.STATE_EVENT),androidx.core.content.ContextCompat.RECEIVER_NOT_EXPORTED);
        answerRequested="id.gdap.ANSWER_CALL".equals(getIntent().getAction());
        render();handler.post(tick);
    }
    private boolean openable(){return CallPushPolicy.validId(id)&&new SessionStore(this).read()!=null&&!CallPush.dismissed(this,id,tag);}
    private boolean sameSession(){return tag!=null&&tag.equals(CallPush.sessionTag(new SessionStore(this).read()));}
    private boolean sameToken(JSONObject expected){if(expected==null||expected.optString("token").isEmpty())return false;JSONObject current=new SessionStore(this).read();return current!=null&&expected.optString("token").equals(current.optString("token"));}
    private void render(){
        ScrollView scroll=new ScrollView(this);scroll.setFillViewport(true);scroll.setBackgroundColor(WorkspaceTheme.BACKGROUND);
        LinearLayout content=WorkspaceTheme.column(this);int p=WorkspaceTheme.dp(this,24);content.setPadding(p,p,p,p);content.setGravity(Gravity.CENTER);
        content.setOnApplyWindowInsetsListener((view,insets)->{view.setPadding(p+insets.getSystemWindowInsetLeft(),p+insets.getSystemWindowInsetTop(),p+insets.getSystemWindowInsetRight(),p+insets.getSystemWindowInsetBottom());return insets;});
        ImageView logo=new ImageView(this);logo.setImageResource(R.drawable.logo_company);logo.setContentDescription("Logo perusahaan");content.addView(logo,new LinearLayout.LayoutParams(WorkspaceTheme.dp(this,88),WorkspaceTheme.dp(this,88)));
        TextView heading=WorkspaceTheme.label(this,"PANGGILAN MASUK",13,WorkspaceTheme.CYAN,true);heading.setGravity(Gravity.CENTER);WorkspaceTheme.add(content,heading,24);
        caller=WorkspaceTheme.label(this,"Panggilan suara masuk",28,WorkspaceTheme.TEXT,true);caller.setGravity(Gravity.CENTER);WorkspaceTheme.add(content,caller,16);
        String hinted=getIntent()==null?null:getIntent().getStringExtra("gdapCallerName");
        if(hinted!=null&&sameSession()){hinted=hinted.replaceAll("[\\\\p{Cntrl}]"," ").trim();if(!hinted.isEmpty()&&!"null".equals(hinted))caller.setText(hinted);}
        notice=WorkspaceTheme.notice(this,"Memeriksa panggilanâ€¦");notice.setGravity(Gravity.CENTER);WorkspaceTheme.add(content,notice,20);
        countdown=WorkspaceTheme.label(this,"",14,WorkspaceTheme.MUTED,false);countdown.setGravity(Gravity.CENTER);WorkspaceTheme.add(content,countdown,16);
        accept=WorkspaceTheme.action(this,"Terima",true,v->answer());accept.setEnabled(false);WorkspaceTheme.add(content,accept,32);
        reject=WorkspaceTheme.action(this,"Tolak",false,v->decline());reject.setTextColor(WorkspaceTheme.MAGENTA);WorkspaceTheme.add(content,reject,12);
        open=WorkspaceTheme.action(this,"Buka GDAP",false,v->{startActivity(new Intent(this,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP).putExtra("gdapVoiceControls",joined));finish();});WorkspaceTheme.add(content,open,12);
        TextView privacy=WorkspaceTheme.label(this,"Mikrofon hanya digunakan setelah Anda menerima panggilan dan mengizinkan akses mikrofon.",12,WorkspaceTheme.MUTED,false);privacy.setGravity(Gravity.CENTER);WorkspaceTheme.add(content,privacy,24);
        scroll.addView(content);setContentView(scroll);
    }
    @Override protected void onStart(){super.onStart();visible=true;if(!closed&&notice!=null){handler.post(poll);if(joined)refreshAudio();}}
    @Override protected void onStop(){visible=false;handler.removeCallbacks(poll);super.onStop();}
    @Override protected void onNewIntent(Intent intent){super.onNewIntent(intent);
        if(!id.equals(intent.getStringExtra("gdapCall"))||!tag.equals(intent.getStringExtra("gdapCallTag")))return;
        setIntent(intent);
        String hinted=intent.getStringExtra("gdapCallerName");
        if(caller!=null&&!joined&&hinted!=null&&sameSession()){hinted=hinted.replaceAll("[\\p{Cntrl}]"," ").trim();if(!hinted.isEmpty()&&!"null".equals(hinted))caller.setText(hinted);}
        if("id.gdap.ANSWER_CALL".equals(intent.getAction())&&!joined){answerRequested=true;if(verified)answer();}
    }
    private void inspect(){
        if(busy||joined||!visible||!openable())return;
        busy=true;final JSONObject session=new SessionStore(this).read();
        network.execute(()->{try{
            JSONObject result=ApiClient.call(new JSONObject().put("action","voice_inspect").put("token",session.optString("token")).put("callId",id)).getJSONObject("data");
            handler.post(()->{busy=false;if(closed||joined||!visible)return;
                String state=result.optString("state"),direction=result.optString("direction"),resultId=result.optString("id");
                boolean terminal="ended".equals(state)||"declined".equals(state)||"cancelled".equals(state)||"missed".equals(state)||"completed".equals(state)||"expired".equals(state);
                CallDiagnostics.log(this,"inspect state="+state+" dir="+direction+" canControl="+result.optBoolean("canControl")+" idMatch="+resultId.equals(id)+" terminal="+terminal);
                if(terminal||"outgoing".equals(direction)||(!resultId.isEmpty()&&!resultId.equals(id))){CallDiagnostics.log(this,"activity finish terminal-or-mismatch");finish();return;}
                if(!openable()||!sameToken(session)||!"ringing".equals(state)||(!direction.isEmpty()&&!"incoming".equals(direction))||!result.optBoolean("canControl")){notice.setText("Panggilan masih diperiksa. Tunggu sebentar…");return;}
                tag=CallPush.sessionTag(session);verified=true;JSONObject peer=result.optJSONObject("peer");if(peer!=null)caller.setText(peer.optString("name","Rekan GDAP"));notice.setText("Panggilan suara masuk. Pilih Terima atau Tolak.");accept.setEnabled(true);if(answerRequested)answer();});
        }catch(Exception unavailable){handler.post(()->{busy=false;verified=false;if(!closed){accept.setEnabled(false);notice.setText("Status panggilan belum dapat diperiksa. Periksa internet.");}});}});
    }
    private void answer(){
        answerRequested=false;if(busy||joined||!visible||!verified||!openable())return;
        if(checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED){requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},MICROPHONE);return;}
        if(!GpsRuntime.notificationPermission(this)){notice.setText("Izinkan notifikasi GDAP sebelum menyambungkan audio.");return;}
        busy=true;answering=true;accept.setEnabled(false);reject.setEnabled(false);notice.setText("Menyambungkan panggilanâ€¦");final JSONObject session=new SessionStore(this).read();
        network.execute(()->{try{
            JSONObject result=ApiClient.call(new JSONObject().put("action","voice_accept").put("token",session.optString("token")).put("callId",id)).getJSONObject("data");
            handler.post(()->completeAnswer(result,session));
        }catch(Exception unavailable){
            // Acceptance may have committed before its response was lost. Inspect the
            // same native session rather than accepting again or issuing a second token.
            try{JSONObject result=ApiClient.call(new JSONObject().put("action","voice_inspect").put("token",session.optString("token")).put("callId",id)).getJSONObject("data");
                if("accepted".equals(result.optString("state"))&&result.optBoolean("canControl")){handler.post(()->completeAnswer(result,session));return;}
            }catch(Exception unknown){}
            handler.post(()->{busy=false;answering=false;if(closed)return;reject.setEnabled(true);accept.setEnabled(false);verified=false;notice.setText("Jawaban belum terkonfirmasi. Memeriksa status kembaliâ€¦");inspect();});
        }});
    }
    private void completeAnswer(JSONObject result,JSONObject session){
        busy=false;answering=false;
        String resultId=result.optString("id");if((!resultId.isEmpty()&&!resultId.equals(id))||(!result.optString("direction").isEmpty()&&!"incoming".equals(result.optString("direction")))||!"accepted".equals(result.optString("state"))||!result.optBoolean("canControl")){if(!closed)finish();return;}
        if(closed||!visible||!sameToken(session)){endAbandoned(session);return;}
        String currentTag=CallPush.sessionTag(session);String permit=NativeVoicePermit.issue(id,currentTag,SystemClock.elapsedRealtime());tag=currentTag;
        String peerLabel=caller==null?"":caller.getText().toString();
        try{Intent joinIntent=new Intent(this,VoiceCallService.class).setAction("JOIN").putExtra("callId",id).putExtra("permit",permit).putExtra("gdapCallerName","Panggilan suara masuk".equals(peerLabel)?"":peerLabel);if(android.os.Build.VERSION.SDK_INT>=26)startForegroundService(joinIntent);else startService(joinIntent);joined=true;CallPush.dismiss(this,id,tag,expires);reject.setEnabled(true);notice.setText("Menyiapkan audioâ€¦");refreshAudio();}
        catch(Exception unavailable){NativeVoicePermit.clear();endAbandoned(session);CallPush.dismiss(this,id,tag,expires);joined=true;accept.setEnabled(false);reject.setEnabled(true);reject.setText("Tutup");reject.setOnClickListener(v->finish());notice.setText("Audio gagal dimulai. Periksa izin mikrofon, notifikasi panggilan, dan pengaturan baterai GDAP. Layar ini tetap terbuka agar kendalanya terlihat.");countdown.setText("Panggilan belum tersambung");showAudioFailureNotification(peerLabel);}
    }
    private void showAudioFailureNotification(String peerLabel){
        if(audioFailureNotified||!CallPush.notificationsAllowed(this))return;
        audioFailureNotified=true;
        CallPush.channel(this);
        Intent open=new Intent(this,MainActivity.class).putExtra("gdapCallAudioFailure",true);
        PendingIntent content=PendingIntent.getActivity(this,3,open,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder builder=Build.VERSION.SDK_INT>=26?new Notification.Builder(this,CallPush.CHANNEL):new Notification.Builder(this).setPriority(Notification.PRIORITY_HIGH);
        Notification notification=builder.setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(peerLabel.isEmpty()?"Telepon GDAP":peerLabel).setContentText("Audio gagal dimulai. Ketuk untuk melihat kendala.")
            .setContentIntent(content).setCategory(Notification.CATEGORY_CALL).setAutoCancel(true).setOnlyAlertOnce(true).build();
        getSystemService(NotificationManager.class).notify("gdap-call-failed-"+id,3,notification);
    }
    private void endAbandoned(JSONObject session){
        // The user left during acceptance; release only the session that accepted this leg.
        var worker=Executors.newSingleThreadExecutor();worker.execute(()->{try{ApiClient.call(new JSONObject().put("action","voice_end").put("token",session.optString("token")).put("callId",id));}catch(Exception unavailable){}finally{worker.shutdown();}});
    }
    private void decline(){
        if(answering||new SessionStore(this).read()==null)return;
        if(joined){control("END");finish();return;}
        if(!openable()){finish();return;}
        sendBroadcast(new Intent(this,CallActionReceiver.class).setAction("id.gdap.DECLINE_CALL").putExtra("gdapCall",id).putExtra("gdapCallTag",tag).putExtra("gdapCallExpires",expires));finish();
    }
    private void control(String action){if(sameSession())startService(new Intent(this,VoiceCallService.class).setAction(action).putExtra("callId",id).putExtra("sessionTag",tag));}
    private void refreshAudio(){
        if(!joined||closed)return;if(!sameSession()){finish();return;}
        JSONObject state=VoiceCallService.snapshot();if(!id.equals(state.optString("id")))return;
        String value=state.optString("state");
        if("ended".equals(value)){
            String message=state.optString("message","Audio panggilan tidak dapat dimulai. Periksa izin mikrofon dan notifikasi.");notice.setText(message);
            if(!"Panggilan ditutup.".equals(message)&&!"Panggilan sudah berakhir.".equals(message))showAudioFailureNotification(caller==null?"":caller.getText().toString());
            countdown.setText("Panggilan belum tersambung");accept.setEnabled(false);reject.setText("Tutup");
            reject.setOnClickListener(v->finish());return;
        }
        if("idle".equals(value)){finish();return;}
        boolean active="active".equals(value),muted=state.optBoolean("muted");
        countdown.setText(active?"Audio tersambung":"Menyiapkan sambungan audioâ€¦");notice.setText(active?(muted?"Mikrofon disenyapkan.":"Mikrofon aktif. Anda dapat berbicara."):"Menyambungkan audioâ€¦");
        accept.setText(muted?"Aktifkan mikrofon":"Senyapkan mikrofon");accept.setEnabled(active);accept.setOnClickListener(v->control("MUTE"));reject.setText("Tutup panggilan");
    }
    @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] grants){super.onRequestPermissionsResult(request,permissions,grants);
        if(request==MICROPHONE&&!closed){if(visible&&grants.length>0&&grants[0]==PackageManager.PERMISSION_GRANTED)answer();else notice.setText("Mikrofon belum diizinkan. Tekan Terima untuk mencoba lagi.");}
    }
    @Override protected void onDestroy(){closed=true;handler.removeCallbacksAndMessages(null);network.shutdown();try{unregisterReceiver(audioState);}catch(IllegalArgumentException ignored){}super.onDestroy();}
}
