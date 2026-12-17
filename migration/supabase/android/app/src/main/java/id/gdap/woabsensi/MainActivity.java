package id.gdap.woabsensi;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.net.Uri;
import android.os.*;
import android.provider.MediaStore;
import android.view.KeyEvent;
import android.view.View;
import android.webkit.*;
import android.widget.*;
import androidx.core.content.FileProvider;
import org.json.JSONObject;
import java.io.File;
import java.util.ArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends Activity {
    private final ExecutorService network=Executors.newSingleThreadExecutor();
    private final Handler handler=new Handler(Looper.getMainLooper());
    private SessionStore sessions;
    private StartWorkFlow startWork;
    private NativeQrLogin qrLogin;
    private LinearLayout page;
    private TextView status;
    private WorkspaceTheme.StatusRow deviceRow,permissionRow,serviceRow;
    private Button gateAction;
    private TextView gateFooter;
    private WebView web;
    private boolean visible,claimingLogin,openingWork,promptShown,autoConsentShown,inboxRequested,workPermissionPrompted,callNotificationWarningShown,fullscreenWarningShown;
    private String screen="";
    private String incomingCall="",incomingCallTag="";
    private long incomingCallExpires;
    private long lastStart,nextWorkAttempt;
    private int generation;
    private ValueCallback<Uri[]> chooser;
    private Uri captureUri;
    private PermissionRequest microphoneRequest;
    private String microphoneSession="";
    private PermissionRequest webCameraRequest;
    private String webCameraSession="";
    private static final int MICROPHONE_REQUEST=14;
    private static final int NATIVE_AUDIO_REQUEST=15;
    private String nativeAudioCall="",nativeAudioTag="";
    private final BroadcastReceiver voiceStateReceiver=new BroadcastReceiver(){@Override public void onReceive(Context context,Intent intent){publishNativeVoice();}};
    private final BroadcastReceiver voiceRoomStateReceiver=new BroadcastReceiver(){@Override public void onReceive(Context context,Intent intent){publishNativeVoiceRoom();}};
    private static final int NATIVE_ROOM_REQUEST=16;
    private static final int PHOTO_CAMERA_REQUEST=17;
    private Runnable pendingPhotoCamera,deniedPhotoCamera;
    private String photoCameraSession="";
    private String nativeRoomId="",nativeRoomRequest="",nativeRoomTitle="",nativeRoomTag="";
    private boolean nativeRoomWalkie;
    private static final int LOCATION_REQUEST=10,NOTIFICATION_REQUEST=11,FILE_REQUEST=12,WORK_NOTIFICATION_REQUEST=13;
    private final Runnable guard=new Runnable(){@Override public void run(){if(visible){checkAccess();handler.postDelayed(this,1000);}}};

    @Override public void onCreate(Bundle state){
        super.onCreate(state);CallDiagnostics.install(this);sessions=new SessionStore(this);startWork=new StartWorkFlow(this,sessions);qrLogin=new NativeQrLogin(this,sessions);
        startWork.restore(state);inboxRequested="1".equals(getIntent().getStringExtra("gdapInbox"));WorkPush.channel(this);
        androidx.core.content.ContextCompat.registerReceiver(this,voiceStateReceiver,new IntentFilter(VoiceCallService.STATE_EVENT),androidx.core.content.ContextCompat.RECEIVER_NOT_EXPORTED);
        androidx.core.content.ContextCompat.registerReceiver(this,voiceRoomStateReceiver,new IntentFilter(VoiceRoomService.STATE_EVENT),androidx.core.content.ContextCompat.RECEIVER_NOT_EXPORTED);
        captureCall(getIntent());
        if(getIntent().getData()!=null&&"login".equals(getIntent().getData().getHost())){showGate("Menghubungkan akun…");handleLoginLink(getIntent());}
        else if(sessions.read()==null)openWebLogin();else showGate("Memeriksa GPS…");
    }
    @Override public void onStart(){super.onStart();visible=true;if(sessions.read()!=null)startVoicePresence();handler.post(guard);WorkPush.sync(this);requestWorkNotificationPermission();handler.postDelayed(this::checkCallNotificationSettings,1200);publishNativeVoice();publishNativeVoiceRoom();if(getIntent().getBooleanExtra("gdapCallAudioFailure",false)){getIntent().removeExtra("gdapCallAudioFailure");new AlertDialog.Builder(this).setTitle("Telepon belum tersambung").setMessage("Layanan audio gagal dimulai. Pastikan izin mikrofon dan notifikasi GDAP aktif, lalu atur baterai aplikasi ke Tidak dibatasi dan coba telepon kembali.").setPositiveButton("OK",null).show();}if(getIntent().getBooleanExtra("gdapVoiceControls",false)){getIntent().removeExtra("gdapVoiceControls");showNativeControls();}if(getIntent().getBooleanExtra("gdapVoiceRoomControls",false)){getIntent().removeExtra("gdapVoiceRoomControls");showNativeVoiceRoomControls();}}
    private void startVoicePresence(){try{VoicePresenceService.start(this);}catch(Exception ignored){}}
    private void showCallDiagnostics(){
        String text=CallDiagnostics.text(this);
        new AlertDialog.Builder(this).setTitle("Diagnostik panggilan")
            .setMessage(text)
            .setNegativeButton("Tutup",null)
            .setNeutralButton("Salin",(dialog,which)->{try{android.content.ClipboardManager clipboard=(android.content.ClipboardManager)getSystemService(CLIPBOARD_SERVICE);if(clipboard!=null)clipboard.setPrimaryClip(android.content.ClipData.newPlainText("diagnostik panggilan",text));}catch(Exception ignored){}})
            .setPositiveButton("Bersihkan",(dialog,which)->{getSharedPreferences("call_diagnostics",MODE_PRIVATE).edit().clear().commit();showCallDiagnostics();}).show();
    }
    private void requestWorkNotificationPermission(){
        JSONObject current=sessions.read();
        if(!visible||current==null||workPermissionPrompted||GpsRuntime.notificationPermission(this))return;
        workPermissionPrompted=true;requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},WORK_NOTIFICATION_REQUEST);
    }
    private void checkCallNotificationSettings(){
        if(!visible||sessions==null||sessions.read()==null)return;
        if(!CallPush.notificationsAllowed(this)){
            if(callNotificationWarningShown)return;
            callNotificationWarningShown=true;
            new AlertDialog.Builder(this).setTitle("Notifikasi panggilan dimatikan")
                .setMessage("GDAP tidak dapat menampilkan panggilan masuk karena izin atau kanal notifikasi telepon dimatikan. Aktifkan notifikasi GDAP agar tombol Terima dan Tolak muncul.")
                .setNegativeButton("Nanti",null).setPositiveButton("Buka pengaturan",(dialog,which)->CallNotificationSettings.open(this)).show();
            return;
        }
        if(Build.VERSION.SDK_INT>=34&&!fullscreenWarningShown){
            android.app.NotificationManager manager=getSystemService(android.app.NotificationManager.class);
            if(manager!=null&&!manager.canUseFullScreenIntent()){
                fullscreenWarningShown=true;
                new AlertDialog.Builder(this).setTitle("Panggilan saat layar terkunci")
                    .setMessage("Izin tampilan layar penuh GDAP masih mati, sehingga panggilan masuk saat layar terkunci hanya muncul sebagai notifikasi biasa. Izinkan agar layar panggilan langsung tampil.")
                    .setNegativeButton("Nanti",null).setPositiveButton("Izinkan layar penuh",(dialog,which)->CallNotificationSettings.openFullscreen(this)).show();
            }
        }
    }
    @Override public boolean dispatchKeyEvent(KeyEvent event){
        JSONObject room=VoiceRoomService.snapshot();
        if(visible&&"WORK".equals(screen)&&event.getKeyCode()==KeyEvent.KEYCODE_VOLUME_UP&&room.optBoolean("walkie")&&"active".equals(room.optString("state"))){
            JSONObject session=sessions.read();
            if(session!=null){
                if(event.getAction()==KeyEvent.ACTION_DOWN){VoiceRoomService.setTalk(room.optString("id"),CallPush.sessionTag(session),true);return true;}
                if(event.getAction()==KeyEvent.ACTION_UP){VoiceRoomService.setTalk(room.optString("id"),CallPush.sessionTag(session),false);return true;}
            }
        }
        return super.dispatchKeyEvent(event);
    }
    @Override public void onStop(){JSONObject session=sessions.read();JSONObject voiceRoom=VoiceRoomService.snapshot();if(session!=null)VoiceRoomService.setTalk(voiceRoom.optString("id"),CallPush.sessionTag(session),false);visible=false;denyMicrophone();nativeAudioCall="";NativeVoicePermit.clear();NativeVoiceRoomPermit.clear();if(web!=null)web.evaluateJavascript("if(window.GDAP_VOICE)window.GDAP_VOICE.suspend();if(window.GDAP_VOICE_ROOMS)window.GDAP_VOICE_ROOMS.suspend();if(window.GDAP_WALKIE_ROOMS)window.GDAP_WALKIE_ROOMS.suspend();",null);handler.removeCallbacks(guard);startWork.background();super.onStop();}
    @Override protected void onNewIntent(Intent intent){super.onNewIntent(intent);setIntent(intent);
        if(intent.getBooleanExtra("gdapCallAudioFailure",false)){intent.removeExtra("gdapCallAudioFailure");new AlertDialog.Builder(this).setTitle("Telepon belum tersambung").setMessage("Layanan audio gagal dimulai. Pastikan izin mikrofon dan notifikasi GDAP aktif, lalu atur baterai aplikasi ke Tidak dibatasi dan coba telepon kembali.").setPositiveButton("OK",null).show();return;}
        if(intent.getBooleanExtra("gdapVoiceControls",false)){intent.removeExtra("gdapVoiceControls");showNativeControls();return;}
        if(intent.getBooleanExtra("gdapVoiceRoomControls",false)){intent.removeExtra("gdapVoiceRoomControls");showNativeVoiceRoomControls();return;}
        if(captureCall(intent)){openIncomingCall(0);if(visible)checkAccess();return;}
        if("1".equals(intent.getStringExtra("gdapInbox"))){inboxRequested=true;
            if(web!=null&&"WORK".equals(screen)&&sessions.read()!=null&&WebNavigationPolicy.trusted(web.getUrl(),BuildConfig.WEB_URL)){
                web.evaluateJavascript("if(window.GDAP_INBOX)window.GDAP_INBOX.open();",null);inboxRequested=false;
            }else if(visible)checkAccess();
        }else handleLoginLink(intent);
    }
    private void disposeWeb(){
        denyMicrophone();
        if(chooser!=null){chooser.onReceiveValue(null);chooser=null;}
        if(web!=null){web.stopLoading();web.destroy();web=null;}
    }
    private LinearLayout root(){
        LinearLayout root=new LinearLayout(this);root.setOrientation(LinearLayout.VERTICAL);root.setBackgroundColor(WorkspaceTheme.BACKGROUND);
        root.setOnApplyWindowInsetsListener((view,insets)->{view.setPadding(insets.getSystemWindowInsetLeft(),insets.getSystemWindowInsetTop(),insets.getSystemWindowInsetRight(),insets.getSystemWindowInsetBottom());return insets;});
        setContentView(root);return root;
    }
    private void button(String label,View.OnClickListener action){
        if(gateFooter!=null&&gateFooter.getParent()==page)page.removeView(gateFooter);
        WorkspaceTheme.add(page,WorkspaceTheme.action(this,label,true,action),12);
        if(gateFooter!=null)WorkspaceTheme.add(page,gateFooter,24);
    }
    private void showGate(String message){
        screen="GATE";disposeWeb();LinearLayout outer=root();
        outer.addView(WorkspaceTheme.header(this,sessions.read()!=null,v->qrLogin.scan(),v->showCallDiagnostics(),v->confirmLogout()));
        ScrollView scroll=new ScrollView(this);scroll.setFillViewport(true);page=WorkspaceTheme.column(this);
        int pad=WorkspaceTheme.dp(this,20);page.setPadding(pad,pad,pad,pad);scroll.addView(page);outer.addView(scroll,new LinearLayout.LayoutParams(-1,0,1));
        TextView eyebrow=WorkspaceTheme.label(this,"PERSIAPAN RUANG KERJA",11,WorkspaceTheme.CYAN,true);eyebrow.setLetterSpacing(.12f);WorkspaceTheme.add(page,eyebrow,0);
        WorkspaceTheme.add(page,WorkspaceTheme.label(this,"Aktifkan lokasi kerja",27,WorkspaceTheme.TEXT,true),12);
        WorkspaceTheme.add(page,WorkspaceTheme.label(this,"Siapkan lokasi untuk melanjutkan pekerjaan Anda.",14,WorkspaceTheme.MUTED,false),8);
        status=WorkspaceTheme.notice(this,message);WorkspaceTheme.add(page,status,18);
        LinearLayout readiness=WorkspaceTheme.card(this);readiness.addView(WorkspaceTheme.label(this,"Kesiapan lokasi",16,WorkspaceTheme.TEXT,true));
        deviceRow=new WorkspaceTheme.StatusRow(this,"phone","GPS perangkat");readiness.addView(deviceRow.view);WorkspaceTheme.divider(readiness);
        permissionRow=new WorkspaceTheme.StatusRow(this,"shield","Izin aplikasi");readiness.addView(permissionRow.view);WorkspaceTheme.divider(readiness);
        serviceRow=new WorkspaceTheme.StatusRow(this,"location","Layanan GPS");readiness.addView(serviceRow.view);WorkspaceTheme.add(page,readiness,16);
        LinearLayout privacy=WorkspaceTheme.card(this);privacy.addView(WorkspaceTheme.label(this,"Lokasi kerja Anda",14,WorkspaceTheme.CYAN,true));
        WorkspaceTheme.add(privacy,WorkspaceTheme.label(this,"Lokasi dikirim selama absensi MASUK, termasuk saat layar terkunci, dan berhenti setelah tercatat PULANG. Hanya petugas berwenang yang dapat melihat lokasi kerja.",13,WorkspaceTheme.MUTED,false),8);WorkspaceTheme.add(page,privacy,12);
        gateAction=WorkspaceTheme.action(this,"Setujui dan aktifkan",true,v->{
            JSONObject current=sessions.read();if(current==null||claimingLogin)return;
            if(!current.optBoolean("gpsConsent")||!GpsRuntime.locationPermission(this)||!GpsRuntime.canStartLocationService(this))requestTrackingConsent();
            else if(!GpsRuntime.locationEnabled(this))startActivity(new Intent(android.provider.Settings.ACTION_LOCATION_SOURCE_SETTINGS));
            else{startTracking();checkAccess();}
        });WorkspaceTheme.add(page,gateAction,20);
        WorkspaceTheme.add(page,WorkspaceTheme.setting(this,"Pengaturan lokasi HP",v->startActivity(new Intent(android.provider.Settings.ACTION_LOCATION_SOURCE_SETTINGS))),12);
        WorkspaceTheme.add(page,WorkspaceTheme.setting(this,"Izin aplikasi",v->startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.parse("package:"+getPackageName())))),10);
        WorkspaceTheme.add(page,WorkspaceTheme.setting(this,"Diagnostik panggilan",v->showCallDiagnostics()),10);
        gateFooter=WorkspaceTheme.label(this,"GDAP Workspace · PT. Global Data Akses Persada",11,WorkspaceTheme.MUTED,false);gateFooter.setGravity(android.view.Gravity.CENTER);WorkspaceTheme.add(page,gateFooter,24);
        updateGate(sessions.read());
    }
    private void updateGate(JSONObject session){
        if(!"GATE".equals(screen)||deviceRow==null)return;
        boolean enabled=GpsRuntime.locationEnabled(this),location=GpsRuntime.locationPermission(this),ready=GpsRuntime.ready(this,session);
        deviceRow.update(enabled,enabled?"Lokasi HP aktif":"Aktifkan lokasi HP");
        permissionRow.update(location,location?"Izin lokasi diizinkan":"Izin lokasi diperlukan");
        serviceRow.update(ready,ready?"Layanan siap digunakan":"Menunggu layanan siap");
        boolean consent=session!=null&&session.optBoolean("gpsConsent");
        String label=!consent?"Setujui dan aktifkan":!location?"Izinkan akses lokasi":(Build.VERSION.SDK_INT>=34&&!GpsRuntime.backgroundLocationPermission(this))?"Izinkan lokasi sepanjang waktu":!enabled?"Aktifkan lokasi HP":"Siapkan layanan GPS";
        if(!label.contentEquals(gateAction.getText()))gateAction.setText(label);
        gateAction.setVisibility(ready?View.GONE:View.VISIBLE);gateAction.setEnabled(session!=null&&!claimingLogin);
        gateAction.setAlpha(session!=null&&!claimingLogin?1f:.5f);
    }
    private void checkAccess(){
        if(claimingLogin)return;
        JSONObject session=sessions.read();
        updateGate(session);
        if(session==null){if(!"LOGIN".equals(screen))openWebLogin();return;}
        boolean required=SessionStore.canTrack(session);
        if(!required){if(!"WORK".equals(screen)&&!openingWork&&SystemClock.elapsedRealtime()>=nextWorkAttempt)openWork();return;}
        if(!GpsRuntime.ready(this,session)){
            if("WORK".equals(screen))showGate("GPS belum siap. Halaman kerja ditutup sementara.");
            if(!session.optBoolean("gpsConsent")){
                if(!autoConsentShown){autoConsentShown=true;requestTrackingConsent();}
                return;
            }
            if(GpsRuntime.deviceReady(this,session)&&SystemClock.elapsedRealtime()-lastStart>5000){startTracking();}
            return;
        }
        if(!promptShown&&!startWork.completed(session)){startWork.ensure();return;}
        if(!"WORK".equals(screen)&&!openingWork&&!promptShown&&SystemClock.elapsedRealtime()>=nextWorkAttempt)openWork();
    }
    private void openWebLogin(){
        if(claimingLogin){return;}
        generation++;
        try{
            byte[] random=new byte[32];new java.security.SecureRandom().nextBytes(random);StringBuilder proof=new StringBuilder();
            for(byte value:random)proof.append(String.format(java.util.Locale.ROOT,"%02x",value&255));String verifier=proof.toString();
            if(!getSharedPreferences("web_login",MODE_PRIVATE).edit().putString("verifier",verifier).putLong("created",System.currentTimeMillis()).commit())throw new Exception("Sesi masuk belum siap.");
            showWeb(BuildConfig.WEB_URL+"#gdap_android_login="+GpsRuntime.fingerprint(verifier)+"&embedded=1&start_work=1","LOGIN");
        }catch(Exception e){showGate("Halaman masuk belum dapat dibuka. Silakan coba kembali.");button("Muat ulang login",v->openWebLogin());}
    }
    private void handleLoginLink(Intent intent){
        Uri uri=intent==null?null:intent.getData();
        if(uri==null||!"gdapmigration".equals(uri.getScheme())||!"login".equals(uri.getHost())||claimingLogin)return;
        try{
            var pending=getSharedPreferences("web_login",MODE_PRIVATE);String verifier=pending.getString("verifier","");String code=uri.getQueryParameter("code");
            long age=System.currentTimeMillis()-pending.getLong("created",0);
            if(!verifier.matches("[a-f0-9]{64}")||code==null||!code.matches("[a-f0-9]{64}")||age<0||age>600000||!GpsRuntime.fingerprint(verifier).equals(uri.getQueryParameter("state")))throw new Exception("Tautan masuk sudah tidak berlaku. Buka login kembali.");
            claimingLogin=true;showGate("Login berhasil. Menyiapkan GPS…");
            int flow=generation;
            network.execute(()->{
                try{
                    JSONObject response=ApiClient.call(new JSONObject().put("action","web_claim").put("code",code).put("verifier",verifier));
                    runOnUiThread(()->{
                        if(flow!=generation||isFinishing()||isDestroyed())return;
                        claimingLogin=false;
                        try{stopService(new Intent(this,TrackingService.class));GpsRuntime.stop(this,false);response.put("startRequestedDay",StartWorkFlow.today());sessions.save(response);startVoicePresence();pending.edit().clear().commit();intent.setData(null);}
                        catch(Exception e){showGate("Sesi belum dapat disimpan. Login kembali dari APK.");return;}
                        autoConsentShown=false;showGate("Login berhasil. Aktifkan GPS untuk membuka halaman kerja.");if(visible)checkAccess();
                    });
                }catch(Exception e){runOnUiThread(()->{if(flow!=generation||isFinishing()||isDestroyed())return;claimingLogin=false;showGate(e.getMessage());button("Login kembali",v->openWebLogin());});}
            });
        }catch(Exception e){showGate(e.getMessage());button("Login kembali",v->openWebLogin());}
    }
    private void maybeRequestBatteryExemption(){
        if(Build.VERSION.SDK_INT<23||!visible||isFinishing()||isDestroyed())return;
        PowerManager power=(PowerManager)getSystemService(POWER_SERVICE);
        if(power==null||power.isIgnoringBatteryOptimizations(getPackageName()))return;
        var prefs=getSharedPreferences("battery_prompt",MODE_PRIVATE);
        if(prefs.getBoolean("asked",false))return;
        prefs.edit().putBoolean("asked",true).apply();
        new AlertDialog.Builder(this).setTitle("Tetap online di latar belakang")
            .setMessage("GDAP perlu berjalan di latar belakang untuk GPS, panggilan, dan Walkie Talkie. Izinkan pengecualian baterai agar layanan tidak dihentikan sistem HP. Di sebagian HP (OPPO, Vivo, Xiaomi, Realme, Samsung), aktifkan juga autostart GDAP dan setel baterai ke Tidak dibatasi.")
            .setPositiveButton("Izinkan",(dialog,which)->{try{startActivity(new Intent(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,Uri.parse("package:"+getPackageName())));}catch(Exception ignored){}})
            .setNegativeButton("Nanti",null).show();
    }
    private void openWork(){
        JSONObject current=sessions.read();if(current==null){openWebLogin();return;}
        if(SessionStore.canTrack(current)&&!GpsRuntime.ready(this,current))return;
        openingWork=true;
        int flow=generation;
        network.execute(()->{
            try{
                JSONObject result=ApiClient.call(new JSONObject().put("action","web_ticket").put("token",current.optString("token")));
                String ticket=result.optString("ticket");if(!ticket.matches("[a-fA-F0-9]{64}"))throw new Exception("Tautan masuk belum siap.");
                runOnUiThread(()->{
                    if(flow!=generation||isFinishing()||isDestroyed())return;
                    openingWork=false;if(!visible)return;
                    JSONObject latest=sessions.read();if(latest==null||!latest.optString("token").equals(current.optString("token")))return;
                    if(SessionStore.canTrack(latest)&&!GpsRuntime.ready(this,latest)){showGate("GPS belum siap. Aktifkan kembali untuk melanjutkan.");return;}
                    WorkPush.sync(this);requestWorkNotificationPermission();maybeRequestBatteryExemption();showWeb(BuildConfig.WEB_URL+(inboxRequested?"?gdap_inbox=1":"")+"#gdap_android="+ticket+"&embedded=1","WORK");inboxRequested=false;
                });
            }catch(Exception e){runOnUiThread(()->{if(flow!=generation||isFinishing()||isDestroyed())return;openingWork=false;nextWorkAttempt=SystemClock.elapsedRealtime()+5000;
                if(e instanceof ApiClient.RejectedSession){stopService(new Intent(this,TrackingService.class));sessions.clear();GpsRuntime.stop(this,false);openWebLogin();}
                else{showGate(e.getMessage());button("Coba buka kembali",v->checkAccess());}
            });}
        });
    }
    private void showWeb(String url,String mode){
        disposeWeb();screen=mode;LinearLayout outer=root();outer.addView(WorkspaceTheme.header(this,"WORK".equals(mode)&&sessions.read()!=null,v->qrLogin.scan(),v->showCallDiagnostics(),v->confirmLogout()));
        status=WorkspaceTheme.notice(this,"Memuat ruang kerja…");outer.addView(status);
        ProgressBar progress=new ProgressBar(this,null,android.R.attr.progressBarStyleHorizontal);progress.setProgressTintList(android.content.res.ColorStateList.valueOf(WorkspaceTheme.CYAN));outer.addView(progress,new LinearLayout.LayoutParams(-1,WorkspaceTheme.dp(this,2)));
        if(Build.VERSION.SDK_INT>=29&&WebView.getCurrentWebViewPackage()==null){status.setText("Android System WebView tidak tersedia atau dinonaktifkan pada perangkat ini. Perbarui atau aktifkan WebView/Chrome di Play Store, lalu coba lagi.");return;}
        try{web=new WebView(this);}catch(Exception unavailable){status.setText("WebView tidak dapat dibuka pada perangkat ini. Perbarui Android System WebView atau Chrome, lalu coba lagi.");return;}
        outer.addView(web,new LinearLayout.LayoutParams(-1,0,1));
        WebSettings settings=web.getSettings();settings.setJavaScriptEnabled(true);settings.setDomStorageEnabled(true);settings.setGeolocationEnabled(true);
        settings.setAllowFileAccess(false);settings.setAllowContentAccess(false);settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);settings.setSafeBrowsingEnabled(true);
        settings.setSupportMultipleWindows(false);settings.setJavaScriptCanOpenWindowsAutomatically(false);
        CookieManager.getInstance().setAcceptCookie(true);CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){
                Uri target=request.getUrl();String scheme=target.getScheme();
                if("gdapmigration".equals(scheme)){
                    if("voice".equals(target.getHost())){
                        String id=NativeVoicePolicy.joinId(target.toString(),view.getUrl(),BuildConfig.WEB_URL,request.isForMainFrame(),request.hasGesture(),visible,sessions.read()!=null&&"WORK".equals(screen));
                        if(id!=null)requestNativeVoice(id);
                        else if(NativeVoicePolicy.controls(target.toString(),view.getUrl(),BuildConfig.WEB_URL,request.isForMainFrame(),request.hasGesture(),visible,sessions.read()!=null&&"WORK".equals(screen)))showNativeControls();
                        return true;
                    }
                    if("voice-room".equals(target.getHost())){
                        NativeVoiceRoomPolicy.JoinRequest room=NativeVoiceRoomPolicy.join(target.toString(),view.getUrl(),BuildConfig.WEB_URL,request.isForMainFrame(),request.hasGesture(),visible,sessions.read()!=null&&"WORK".equals(screen));
                        if(room!=null)requestNativeVoiceRoom(room);
                        else {
                            NativeVoiceRoomPolicy.Command command=NativeVoiceRoomPolicy.command(target.toString(),view.getUrl(),BuildConfig.WEB_URL,request.isForMainFrame(),request.hasGesture(),visible,sessions.read()!=null&&"WORK".equals(screen));
                            if(command!=null)nativeVoiceRoomCommand(command);
                        }
                        return true;
                    }
                    if("notifications".equals(target.getHost())){
                        if(sessions.read()!=null&&"WORK".equals(screen)&&WebNavigationPolicy.notificationSettings(target.toString(),view.getUrl(),BuildConfig.WEB_URL,request.isForMainFrame(),request.hasGesture()))WorkPush.settings(MainActivity.this);
                        return true;
                    }
                    if("call-test".equals(target.getHost())){
                        if(sessions.read()!=null&&"WORK".equals(screen)&&WebNavigationPolicy.callTest(target.toString(),view.getUrl(),BuildConfig.WEB_URL,request.isForMainFrame(),request.hasGesture())){
                            boolean posted=CallPush.postTestNotification(MainActivity.this);
                            try{android.widget.Toast.makeText(MainActivity.this,posted?"Tes notifikasi dikirim. Periksa panel notifikasi dan nada deringnya.":"Notifikasi panggilan masih dimatikan. Ketuk Atur suara & notifikasi HP lalu aktifkan kanal Telepon dari rekan.",android.widget.Toast.LENGTH_LONG).show();}catch(Exception ignored){}
                        }
                        return true;
                    }
                    if("call-fullscreen-settings".equals(target.getHost())){
                        if(sessions.read()!=null&&"WORK".equals(screen)&&WebNavigationPolicy.fullscreenSettings(target.toString(),view.getUrl(),BuildConfig.WEB_URL,request.isForMainFrame(),request.hasGesture()))CallNotificationSettings.openFullscreen(MainActivity.this);
                        return true;
                    }
                    if("call-diagnostics".equals(target.getHost())){
                        if(sessions.read()!=null&&"WORK".equals(screen)&&WebNavigationPolicy.callDiagnostics(target.toString(),view.getUrl(),BuildConfig.WEB_URL,request.isForMainFrame(),request.hasGesture()))showCallDiagnostics();
                        return true;
                    }
                    if("login".equals(target.getHost()))handleLoginLink(new Intent(Intent.ACTION_VIEW,target));
                    else if("logout".equals(target.getHost()))performLogout();
                    return true;
                }
                if(WebNavigationPolicy.trusted(target.toString(),BuildConfig.WEB_URL))return false;
                if(request.hasGesture()&&("https".equals(scheme)||"tel".equals(scheme)||"mailto".equals(scheme)||"whatsapp".equals(scheme)||"geo".equals(scheme))){
                    try{startActivity(new Intent(Intent.ACTION_VIEW,target));}catch(Exception unavailable){status.setText("Aplikasi pembuka tautan tidak tersedia.");}
                }
                return true;
            }
            @Override public void onPageFinished(WebView view,String value){
                if(web!=view)return;
                if("LOGIN".equals(screen)&&WebNavigationPolicy.trusted(value,BuildConfig.WEB_URL))WorkspaceTheme.loginSkin(view);
                progress.setVisibility(View.GONE);status.setText("");status.setVisibility(View.GONE);
                if("WORK".equals(screen))openIncomingCall(0);
                if("WORK".equals(screen))publishNativeVoice();
                if("WORK".equals(screen))publishNativeVoiceRoom();
            }
            @Override public void onReceivedError(WebView view,WebResourceRequest request,WebResourceError error){if(request.isForMainFrame()){status.setVisibility(View.VISIBLE);status.setText("Halaman belum dapat dimuat. Periksa koneksi internet.");}}
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public void onPermissionRequest(PermissionRequest request){
                runOnUiThread(()->{
                    if(allowWebCamera(request)){
                        webCameraRequest=request;JSONObject current=sessions.read();webCameraSession=current.optString("token");
                        cameraForPhoto(()->finishWebCamera(),()->denyWebCamera());return;
                    }
                    denyMicrophone();
                    if(!allowMicrophone(request)){request.deny();return;}
                    microphoneRequest=request;microphoneSession=sessions.read().optString("token");
                    if(checkSelfPermission(Manifest.permission.RECORD_AUDIO)==android.content.pm.PackageManager.PERMISSION_GRANTED)finishMicrophone();
                    else requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},MICROPHONE_REQUEST);
                });
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest request){runOnUiThread(()->{if(microphoneRequest==request){microphoneRequest=null;microphoneSession="";}if(webCameraRequest==request){webCameraRequest=null;webCameraSession="";}});}
            @Override public void onProgressChanged(WebView view,int value){progress.setProgress(value);progress.setVisibility(value<100?View.VISIBLE:View.GONE);}
            @Override public void onGeolocationPermissionsShowPrompt(String origin,GeolocationPermissions.Callback callback){
                callback.invoke(origin,visible&&GpsRuntime.locationPermission(MainActivity.this)&&GpsRuntime.locationEnabled(MainActivity.this)&&WebNavigationPolicy.geolocationOrigin(origin,BuildConfig.WEB_URL)&&sessions.read()!=null&&"WORK".equals(screen),false);
            }
            @Override public boolean onShowFileChooser(WebView view,ValueCallback<Uri[]> result,FileChooserParams params){
                if(!"WORK".equals(screen)||!GpsRuntime.ready(MainActivity.this,sessions.read())){result.onReceiveValue(null);return true;}
                if(chooser!=null)chooser.onReceiveValue(null);chooser=result;captureUri=null;
                Runnable openPhoto=()->{if(chooser!=result)return;try{
                    Intent pick=params.createIntent();
                    if(params.isCaptureEnabled()){
                        Intent camera=new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                        if(camera.resolveActivity(getPackageManager())!=null){
                            File dir=new File(getCacheDir(),"captures");if(!dir.exists()&&!dir.mkdirs())throw new Exception("Kamera belum siap");
                            captureUri=FileProvider.getUriForFile(MainActivity.this,getPackageName()+".capture",File.createTempFile("absen-",".jpg",dir));
                            camera.putExtra(MediaStore.EXTRA_OUTPUT,captureUri);camera.setClipData(ClipData.newRawUri("Foto absensi",captureUri));
                            camera.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION);pick=camera;
                        }
                    }
                    startActivityForResult(pick,FILE_REQUEST);
                }catch(Exception unavailable){chooser.onReceiveValue(null);chooser=null;status.setVisibility(View.VISIBLE);status.setText("Pemilih foto atau kamera tidak tersedia.");}};
                if(params.isCaptureEnabled())cameraForPhoto(openPhoto,()->{if(chooser==result){chooser.onReceiveValue(null);chooser=null;}});else openPhoto.run();
                return true;
            }
        });
        web.loadUrl(url);
    }
    private boolean captureCall(Intent intent){
        String id=intent.getStringExtra("gdapCall"),tag=intent.getStringExtra("gdapCallTag");long expires=intent.getLongExtra("gdapCallExpires",0);JSONObject session=sessions.read();
        if(session==null||!CallPushPolicy.mayOpen(id,tag,CallPush.sessionTag(session),expires,System.currentTimeMillis()))return false;
        incomingCall=id;incomingCallTag=tag;incomingCallExpires=expires;CallPush.dismiss(this,id,tag,expires);return true;
    }
    private void openIncomingCall(int attempt){
        if(incomingCall.isEmpty()||web==null||!visible||!"WORK".equals(screen)||!WebNavigationPolicy.trusted(web.getUrl(),BuildConfig.WEB_URL))return;
        if(!CallPushPolicy.mayOpen(incomingCall,incomingCallTag,CallPush.sessionTag(sessions.read()),incomingCallExpires,System.currentTimeMillis())){incomingCall="";return;}
        final WebView target=web;final String id=incomingCall;
        target.evaluateJavascript("(function(){var app=document.getElementById('mainApp');if(!window.GDAP_VOICE||!app||getComputedStyle(app).display==='none')return false;window.GDAP_VOICE.openIncoming('"+id+"');return true;})()",result->{
            if(web!=target||!id.equals(incomingCall))return;
            if("true".equals(result))incomingCall="";
            else if(attempt<20)handler.postDelayed(()->openIncomingCall(attempt+1),500);
        });
    }
    private void publishNativeVoice(){
        publishInstalledVersion();
        if(web==null||!visible||!"WORK".equals(screen)||sessions.read()==null||!WebNavigationPolicy.trusted(web.getUrl(),BuildConfig.WEB_URL))return;
        String state=VoiceCallService.snapshot().toString();
        web.evaluateJavascript("window.GDAP_NATIVE_VOICE=true;if(window.GDAP_VOICE&&typeof window.GDAP_VOICE.nativeState==='function')window.GDAP_VOICE.nativeState("+state+");",null);
    }
    private void publishNativeVoiceRoom(){
        publishInstalledVersion();
        if(web==null||!visible||!"WORK".equals(screen)||sessions.read()==null||!WebNavigationPolicy.trusted(web.getUrl(),BuildConfig.WEB_URL))return;
        JSONObject state=VoiceRoomService.snapshotForSession(CallPush.sessionTag(sessions.read()));
        web.evaluateJavascript("(function(s){window.GDAP_NATIVE_ROOM=true;if(s.walkie){if(window.GDAP_WALKIE_ROOMS&&typeof window.GDAP_WALKIE_ROOMS.nativeState==='function')window.GDAP_WALKIE_ROOMS.nativeState(s);}else if(window.GDAP_VOICE_ROOMS&&typeof window.GDAP_VOICE_ROOMS.nativeState==='function')window.GDAP_VOICE_ROOMS.nativeState(s);})("+state+");",null);
    }
    private void publishInstalledVersion(){
        if(web==null||!visible||!"WORK".equals(screen)||sessions.read()==null||!WebNavigationPolicy.trusted(web.getUrl(),BuildConfig.WEB_URL))return;
        try{JSONObject info=new JSONObject().put("applicationId",BuildConfig.APPLICATION_ID).put("versionName",BuildConfig.VERSION_NAME).put("versionCode",BuildConfig.VERSION_CODE).put("capabilities",new JSONObject().put("voiceRoomSessionOwner",1).put("directRoomChairs",1).put("roomVideo",1).put("walkieRoomSessionOwner",2).put("walkieCallPriority",1)).put("abis",new org.json.JSONArray(java.util.Arrays.asList(Build.SUPPORTED_ABIS)));
            web.evaluateJavascript("window.GDAP_ANDROID_APP=Object.freeze("+info+");if(window.GDAP_APK_UPDATE)window.GDAP_APK_UPDATE.deviceChanged();",null);
        }catch(Exception ignored){}
    }
    private void requestNativeVoice(String id){
        JSONObject snapshot=VoiceCallService.snapshot();
        if(!"idle".equals(snapshot.optString("state"))&&!"ended".equals(snapshot.optString("state"))){showNativeControls();return;}
        nativeAudioCall=id;nativeAudioTag=CallPush.sessionTag(sessions.read());
        ArrayList<String> permissions=new ArrayList<>();
        if(checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=android.content.pm.PackageManager.PERMISSION_GRANTED)permissions.add(Manifest.permission.RECORD_AUDIO);
        if(!GpsRuntime.notificationPermission(this)&&Build.VERSION.SDK_INT>=33)permissions.add(Manifest.permission.POST_NOTIFICATIONS);
        if(permissions.isEmpty())startNativeVoice();else requestPermissions(permissions.toArray(new String[0]),NATIVE_AUDIO_REQUEST);
    }
    private void startAudioService(Intent intent){if(Build.VERSION.SDK_INT>=26)startForegroundService(intent);else startService(intent);}
    private void startNativeVoice(){
        String id=nativeAudioCall;nativeAudioCall="";
        if(!visible||sessions.read()==null||!CallPushPolicy.validId(id)||!nativeAudioTag.equals(CallPush.sessionTag(sessions.read()))||checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=android.content.pm.PackageManager.PERMISSION_GRANTED||!GpsRuntime.notificationPermission(this)){
            publishNativeVoice();if(visible)new AlertDialog.Builder(this).setMessage("Izinkan mikrofon dan notifikasi untuk menyambungkan audio. Mikrofon belum aktif.").setPositiveButton("OK",null).show();return;
        }
        String permit=NativeVoicePermit.issue(id,nativeAudioTag,SystemClock.elapsedRealtime());
        try{startAudioService(new Intent(this,VoiceCallService.class).setAction("JOIN").putExtra("callId",id).putExtra("permit",permit));}
        catch(Exception unavailable){NativeVoicePermit.clear();publishNativeVoice();new AlertDialog.Builder(this).setMessage("Layanan audio belum dapat dimulai. Buka ulang Pusat Komando dan coba lagi.").setPositiveButton("OK",null).show();}
    }
    private void nativeVoiceCommand(String action){
        JSONObject snapshot=VoiceCallService.snapshot();String id=snapshot.optString("id");if(!CallPushPolicy.validId(id)||sessions.read()==null)return;
        startService(new Intent(this,VoiceCallService.class).setAction(action).putExtra("callId",id).putExtra("sessionTag",CallPush.sessionTag(sessions.read())));
    }
    private void showNativeControls(){
        if(!visible||sessions.read()==null)return;JSONObject snapshot=VoiceCallService.snapshot();String state=snapshot.optString("state");
        if("idle".equals(state)||"ended".equals(state)){new AlertDialog.Builder(this).setTitle("Telepon GDAP").setMessage("Tidak ada audio panggilan aktif. Buka Pusat Komando untuk menyambungkan audio.").setPositiveButton("OK",null).show();return;}
        var dialog=new AlertDialog.Builder(this).setTitle("Telepon GDAP").setMessage("active".equals(state)?snapshot.optBoolean("muted")?"Mikrofon disenyapkan.":"Mikrofon aktif. Audio tetap berjalan saat layar dikunci.":"Menyiapkan atau memulihkan sambungan audio…").setNegativeButton("Kembali",null).setPositiveButton("Tutup panggilan",(d,w)->nativeVoiceCommand("END"));
        if("active".equals(state))dialog.setNeutralButton(snapshot.optBoolean("muted")?"Aktifkan mikrofon":"Senyapkan",(d,w)->nativeVoiceCommand("MUTE"));dialog.show();
    }
    private void requestNativeVoiceRoom(NativeVoiceRoomPolicy.JoinRequest request){
        JSONObject session=sessions.read();if(session==null||!visible||!"WORK".equals(screen))return;
        String callState=VoiceCallService.snapshot().optString("state");
        if(!"idle".equals(callState)&&!"ended".equals(callState)){nativeVoiceRoomError(request.roomId,"Akhiri panggilan pribadi sebelum masuk ke ruang.",request.walkie);return;}
        JSONObject current=VoiceRoomService.snapshot();String state=current.optString("state");
        if(!"idle".equals(state)&&!"ended".equals(state)){
            if(current.optString("id").equals(request.roomId)&&current.optBoolean("walkie")==request.walkie)publishNativeVoiceRoom();
            else nativeVoiceRoomError(request.roomId,"Keluar dari sesi audio yang sedang aktif sebelum bergabung ke ruang lain.",request.walkie);
            return;
        }
        nativeRoomId=request.roomId;nativeRoomRequest=request.requestId;nativeRoomTitle=request.title;nativeRoomTag=CallPush.sessionTag(session);nativeRoomWalkie=request.walkie;
        ArrayList<String> permissions=new ArrayList<>();
        if(checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=android.content.pm.PackageManager.PERMISSION_GRANTED)permissions.add(Manifest.permission.RECORD_AUDIO);
        if(!GpsRuntime.notificationPermission(this)&&Build.VERSION.SDK_INT>=33)permissions.add(Manifest.permission.POST_NOTIFICATIONS);
        if(permissions.isEmpty())startNativeVoiceRoom();else requestPermissions(permissions.toArray(new String[0]),NATIVE_ROOM_REQUEST);
    }
    private void startNativeVoiceRoom(){
        String id=nativeRoomId,request=nativeRoomRequest,title=nativeRoomTitle,tag=nativeRoomTag;boolean walkie=nativeRoomWalkie;
        JSONObject session=sessions.read();nativeRoomId="";nativeRoomRequest="";nativeRoomTitle="";nativeRoomTag="";nativeRoomWalkie=false;
        if(!visible||session==null||!id.matches("(?i)[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}")||
            !request.matches("(?i)[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}")||title.trim().isEmpty()||title.length()>80||
            !tag.equals(CallPush.sessionTag(session))||checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=android.content.pm.PackageManager.PERMISSION_GRANTED||!GpsRuntime.notificationPermission(this)){
            NativeVoiceRoomPermit.clear();nativeVoiceRoomError(id,"Izinkan mikrofon dan notifikasi agar audio dapat tersambung.",walkie);
            if(visible)new AlertDialog.Builder(this).setMessage("Izinkan mikrofon dan notifikasi untuk menyambungkan Walkie Talkie.").setPositiveButton("OK",null).show();
            return;
        }
        String permit=NativeVoiceRoomPermit.issue(id,request,tag,SystemClock.elapsedRealtime());
        try{startAudioService(new Intent(this,VoiceRoomService.class).setAction("JOIN").putExtra("roomId",id).putExtra("requestId",request).putExtra("title",title).putExtra("walkie",walkie).putExtra("permit",permit));}
        catch(Exception unavailable){NativeVoiceRoomPermit.clear();nativeVoiceRoomError(id,"Layanan audio belum dapat dimulai. Coba kembali.",walkie);}
    }
    private void nativeVoiceRoomCommand(NativeVoiceRoomPolicy.Command command){
        JSONObject session=sessions.read();if(session==null||!"WORK".equals(screen))return;
        String id=command.roomId,action=command.action,tag=CallPush.sessionTag(session);
        if(!id.equals(VoiceRoomService.snapshot().optString("id")))return;
        if("video".equals(action))startActivity(new Intent(this,RoomVideoActivity.class).putExtra("roomId",id));
        else if("talk-on".equals(action))VoiceRoomService.setTalk(id,tag,true);
        else if("talk-off".equals(action))VoiceRoomService.setTalk(id,tag,false);
        else if("pause-call".equals(action))VoiceRoomService.pauseCallFromActivity(id,tag);
        else if("reseat".equals(action))VoiceRoomService.reseatFromActivity(id,tag);
        else if("take-seat".equals(action)||"drop-seat".equals(action))VoiceRoomService.changeSeatFromActivity(id,tag,command.seat,command.nextRequestId);
        else if("request-seat".equals(action))VoiceRoomService.requestSeatFromActivity(id,tag,true);
        else if("cancel-seat".equals(action))VoiceRoomService.requestSeatFromActivity(id,tag,false);
        else if("leave".equals(action))VoiceRoomService.endFromActivity(id,tag);
    }
    private void nativeVoiceRoomError(String id,String message){nativeVoiceRoomError(id,message,nativeRoomWalkie);}
    private void nativeVoiceRoomError(String id,String message,boolean walkie){
        if(web==null||!visible||!"WORK".equals(screen)||!WebNavigationPolicy.trusted(web.getUrl(),BuildConfig.WEB_URL))return;
        String target=walkie?"GDAP_WALKIE_ROOMS":"GDAP_VOICE_ROOMS";
        web.evaluateJavascript("window."+target+"&&window."+target+".nativeError("+JSONObject.quote(id)+","+JSONObject.quote(message)+");",null);
    }
    private void showNativeVoiceRoomControls(){
        if(!visible||sessions.read()==null)return;JSONObject snapshot=VoiceRoomService.snapshot();String state=snapshot.optString("state");
        boolean walkie=snapshot.optBoolean("walkie");
        String title=walkie?"Walkie Talkie GDAP":"Voice Room GDAP";
        if("idle".equals(state)||"ended".equals(state)){new AlertDialog.Builder(this).setTitle(title).setMessage("Tidak ada sesi audio yang aktif.").setPositiveButton("OK",null).show();return;}
        String control=walkie?"Saat GDAP terbuka, tahan Volume Up. Di latar belakang, gunakan Bicara/Senyapkan pada notifikasi Walkie.":snapshot.optBoolean("canPublish")?"Gunakan tombol mikrofon untuk berbicara, atau Turun untuk menjadi pendengar.":"Anda masuk sebagai pendengar; tekan kursi kosong di Voice Room untuk naik.";
        new AlertDialog.Builder(this).setTitle(title)
            .setMessage(("active".equals(state)?"Mendengarkan: ":"Menyambungkan: ")+snapshot.optString("title")+". "+control+" Audio diterima saat layar terkunci.")
            .setNegativeButton("Kembali",null).setPositiveButton(walkie?"Keluar dari kanal":"Keluar ruang",(dialog,which)->VoiceRoomService.endFromActivity(snapshot.optString("id"),CallPush.sessionTag(sessions.read()))).show();
    }
    private void requestTrackingConsent(){
        JSONObject current=sessions.read();if(current==null||!visible||!SessionStore.canTrack(current)||promptShown)return;
        promptShown=true;
        new AlertDialog.Builder(this).setTitle("Aktifkan GPS")
            .setMessage("Lokasi kerja dapat dilihat petugas berwenang selama status absensi MASUK, termasuk saat layar terkunci. GPS berhenti setelah absen pulang. Izinkan akses lokasi untuk membuka halaman kerja melalui APK.")
            .setNegativeButton("Batal",null).setPositiveButton("Setuju dan aktifkan",(dialog,which)->{
                try{JSONObject value=sessions.read();if(value==null)return;value.put("gpsConsent",true);sessions.save(value);GpsRuntime.allowStart(this);}
                catch(Exception e){status.setText("Persetujuan belum dapat disimpan.");return;}
                if(!GpsRuntime.locationPermission(this))requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION,Manifest.permission.ACCESS_COARSE_LOCATION},LOCATION_REQUEST);
                else if(!GpsRuntime.canStartLocationService(this))requestPermissions(new String[]{Manifest.permission.ACCESS_BACKGROUND_LOCATION},LOCATION_REQUEST);
                else startTracking();
            }).setOnDismissListener(dialog->promptShown=false).show();
    }
    private void requestNotificationThenStart(){
        startTracking();
    }
    private void startTracking(){
        JSONObject current=sessions.read();if(!visible||current==null||!SessionStore.canTrack(current))return;
        if(!GpsRuntime.locationPermission(this)){status.setText("Izinkan akses lokasi untuk membuka halaman kerja.");return;}
        if(!GpsRuntime.canStartLocationService(this)){status.setText("Izinkan lokasi Sepanjang waktu agar GPS berjalan di Android 14 ke atas.");return;}
        if(!GpsRuntime.locationEnabled(this)){status.setText("Lokasi HP belum aktif. Aktifkan melalui Pengaturan lokasi HP.");return;}
        if(!GpsRuntime.deviceReady(this,current))return;
        try{lastStart=SystemClock.elapsedRealtime();startAudioService(new Intent(this,TrackingService.class));status.setText("Menyiapkan layanan GPS…");}
        catch(Exception e){status.setText("Layanan GPS belum dapat dimulai. Silakan coba kembali.");}
    }
    @Override public void onRequestPermissionsResult(int code,String[] permissions,int[] results){
        super.onRequestPermissionsResult(code,permissions,results);
        if(code==PHOTO_CAMERA_REQUEST){Runnable allowed=pendingPhotoCamera,denied=deniedPhotoCamera;String previous=photoCameraSession;pendingPhotoCamera=null;deniedPhotoCamera=null;photoCameraSession="";JSONObject current=sessions.read();if(visible&&current!=null&&previous.equals(current.optString("token"))&&checkSelfPermission(Manifest.permission.CAMERA)==android.content.pm.PackageManager.PERMISSION_GRANTED){if(allowed!=null)allowed.run();}else if(denied!=null)denied.run();return;}
        if(code==MICROPHONE_REQUEST)finishMicrophone();
        if(code==NATIVE_AUDIO_REQUEST)startNativeVoice();
        if(code==NATIVE_ROOM_REQUEST){
            if(GpsRuntime.notificationPermission(this)&&checkSelfPermission(Manifest.permission.RECORD_AUDIO)==android.content.pm.PackageManager.PERMISSION_GRANTED)startNativeVoiceRoom();
            else {String id=nativeRoomId;boolean walkie=nativeRoomWalkie;nativeRoomId="";nativeRoomRequest="";nativeRoomTitle="";nativeRoomTag="";nativeRoomWalkie=false;NativeVoiceRoomPermit.clear();nativeVoiceRoomError(id,"Izin mikrofon atau notifikasi belum diberikan.",walkie);}
        }
        if(code==LOCATION_REQUEST){if(!GpsRuntime.locationPermission(this))status.setText("Izin lokasi belum diberikan. Halaman kerja masih terkunci.");else if(!GpsRuntime.canStartLocationService(this))status.setText("Izinkan lokasi Sepanjang waktu agar GPS berjalan di Android 14 ke atas.");else startTracking();}
        if(code==NOTIFICATION_REQUEST)startTracking();
        if(code==WORK_NOTIFICATION_REQUEST){WorkPush.sync(this);handler.post(this::checkCallNotificationSettings);}
    }
    private boolean allowMicrophone(PermissionRequest request){
        return web!=null&&WebNavigationPolicy.microphoneRequest(request.getOrigin().toString(),web.getUrl(),BuildConfig.WEB_URL,request.getResources(),visible,sessions.read()!=null,"WORK".equals(screen));
    }
    private boolean allowWebCamera(PermissionRequest request){
        return web!=null&&WebNavigationPolicy.cameraRequest(request.getOrigin().toString(),web.getUrl(),BuildConfig.WEB_URL,request.getResources(),visible,sessions.read()!=null,"WORK".equals(screen));
    }
    private void denyWebCamera(){PermissionRequest request=webCameraRequest;webCameraRequest=null;webCameraSession="";if(request!=null)request.deny();}
    private void finishWebCamera(){
        PermissionRequest request=webCameraRequest;if(request==null)return;JSONObject current=sessions.read();boolean grant=current!=null&&visible&&"WORK".equals(screen)&&webCameraSession.equals(current.optString("token"))&&checkSelfPermission(Manifest.permission.CAMERA)==android.content.pm.PackageManager.PERMISSION_GRANTED&&allowWebCamera(request);webCameraRequest=null;webCameraSession="";if(grant)request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});else request.deny();
    }
    private void denyMicrophone(){if(microphoneRequest!=null){microphoneRequest.deny();microphoneRequest=null;}microphoneSession="";}
    private void finishMicrophone(){
        PermissionRequest request=microphoneRequest;if(request==null)return;
        boolean grant=allowMicrophone(request)&&sessions.read()!=null&&microphoneSession.equals(sessions.read().optString("token"))&&checkSelfPermission(Manifest.permission.RECORD_AUDIO)==android.content.pm.PackageManager.PERMISSION_GRANTED;
        microphoneRequest=null;microphoneSession="";
        if(grant)request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});else request.deny();
    }
    private void confirmLogout(){JSONObject room=VoiceRoomService.snapshot();String message=room.optBoolean("walkie")&&!"idle".equals(room.optString("state"))&&!"ended".equals(room.optString("state"))?"Walkie Talkie akan dihentikan dan sesi Anda keluar dari kanal. GPS kerja juga akan dihentikan.":"GPS kerja akan dihentikan.";new AlertDialog.Builder(this).setTitle("Keluar dari akun?").setMessage(message).setNegativeButton("Batal",null).setPositiveButton("Keluar",(d,w)->performLogout()).show();}
    private void performLogout(){
        NativeVoicePermit.clear();NativeVoiceRoomPermit.clear();stopService(new Intent(this,VoiceCallService.class));stopService(new Intent(this,VoiceRoomService.class));
        startWork.cancel();
        generation++;claimingLogin=false;openingWork=false;
        JSONObject previous=sessions.read();stopService(new Intent(this,TrackingService.class));VoicePresenceService.stop(this);GpsRuntime.stop(this,true);sessions.clear();WorkPush.clear(this);getSharedPreferences("web_login",MODE_PRIVATE).edit().clear().apply();
        autoConsentShown=false;openWebLogin();
        if(previous!=null)network.execute(()->{try{ApiClient.call(new JSONObject().put("action","voice_presence").put("token",previous.optString("token")).put("online",false));}catch(Exception ignored){}try{ApiClient.call(new JSONObject().put("action","logout").put("token",previous.optString("token")));}catch(Exception ignored){}});
    }
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);if(startWork.cameraResult(request,result))return;if(request!=FILE_REQUEST||chooser==null)return;
        ArrayList<Uri> selected=new ArrayList<>();
        if(result==RESULT_OK){
            if(captureUri!=null)selected.add(captureUri);
            else if(data!=null){
                if(data.getClipData()!=null){for(int i=0;i<Math.min(10,data.getClipData().getItemCount());i++)addPicked(selected,data.getClipData().getItemAt(i).getUri());}
                else addPicked(selected,data.getData());
            }
        }
        chooser.onReceiveValue(selected.isEmpty()?null:selected.toArray(new Uri[0]));chooser=null;captureUri=null;
    }
    private void addPicked(ArrayList<Uri> result,Uri uri){if(uri!=null&&"content".equals(uri.getScheme())&&!(getPackageName()+".capture").equals(uri.getAuthority()))result.add(uri);}
    void cameraForPhoto(Runnable allowed,Runnable denied){
        JSONObject current=sessions.read();if(!visible||current==null||pendingPhotoCamera!=null){denied.run();return;}
        if(checkSelfPermission(Manifest.permission.CAMERA)==android.content.pm.PackageManager.PERMISSION_GRANTED){allowed.run();return;}
        pendingPhotoCamera=allowed;deniedPhotoCamera=denied;photoCameraSession=current.optString("token");requestPermissions(new String[]{Manifest.permission.CAMERA},PHOTO_CAMERA_REQUEST);
    }
    void attendanceMessage(String message,Runnable retry){showGate(message);if(retry!=null)button("Mulai Kerja & Masuk",v->retry.run());}
    void attendanceReady(){if(visible)checkAccess();}
    boolean attendanceVisible(){return visible&&!isFinishing()&&!isDestroyed();}
    @Override protected void onSaveInstanceState(Bundle state){startWork.save(state);super.onSaveInstanceState(state);}
    @Override public void onDestroy(){unregisterReceiver(voiceStateReceiver);qrLogin.destroy();startWork.destroy();handler.removeCallbacksAndMessages(null);disposeWeb();network.shutdown();super.onDestroy();}
}
