package id.gdap.woabsensi;

import android.app.*;
import android.content.*;
import com.google.firebase.messaging.FirebaseMessaging;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;
import org.json.JSONObject;

final class WorkPush {
    static final String CHANNEL="gdap-work-connect-v2";
    private static final String LEGACY_CHANNEL="gdap-work-v1";
    private static final ExecutorService network=Executors.newSingleThreadExecutor();
    private static boolean pending;
    private static boolean firebaseMissingLogged;
    private static long nextAttempt;
    static void channel(Context context){
        if(android.os.Build.VERSION.SDK_INT<26)return;
        var manager=context.getSystemService(NotificationManager.class);
        if(manager.getNotificationChannel(CHANNEL)!=null)return;
        NotificationChannel previous=manager.getNotificationChannel(LEGACY_CHANNEL);
        NotificationChannel channel=new NotificationChannel(CHANNEL,"Pembaruan pekerjaan",previous==null?NotificationManager.IMPORTANCE_HIGH:previous.getImportance());
        channel.setDescription("Penugasan dan pembaruan laporan GDAP");channel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        var audio=new android.media.AudioAttributes.Builder().setUsage(android.media.AudioAttributes.USAGE_NOTIFICATION).setContentType(android.media.AudioAttributes.CONTENT_TYPE_SONIFICATION).build();
        channel.setSound(android.net.Uri.parse("android.resource://"+context.getPackageName()+"/raw/gdap_connect"),audio);
        // Preserve explicit sound/mute choices. Older Android cannot distinguish a
        // user choice from the original default, so conservatively keep its sound.
        if(previous!=null){
            if(previous.getSound()==null||android.os.Build.VERSION.SDK_INT<30||previous.hasUserSetSound())channel.setSound(previous.getSound(),previous.getAudioAttributes());
            channel.enableVibration(previous.shouldVibrate());
            if(previous.getVibrationPattern()!=null)channel.setVibrationPattern(previous.getVibrationPattern());
            channel.enableLights(previous.shouldShowLights());channel.setLightColor(previous.getLightColor());channel.setShowBadge(previous.canShowBadge());
            channel.setLockscreenVisibility(previous.getLockscreenVisibility());
        }
        manager.createNotificationChannel(channel);
    }
    static void settings(android.app.Activity activity){
        channel(activity);
        try{activity.startActivity(new Intent(android.provider.Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
            .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE,activity.getPackageName()).putExtra(android.provider.Settings.EXTRA_CHANNEL_ID,CHANNEL));}
        catch(android.content.ActivityNotFoundException unavailable){activity.startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,android.net.Uri.parse("package:"+activity.getPackageName())));}
    }
    static synchronized void sync(Context context){
        Context app=context.getApplicationContext();
        if(com.google.firebase.FirebaseApp.getApps(app).isEmpty()){android.util.Log.w("GdapPush","Firebase Android configuration is missing; call polling fallback remains active.");if(!firebaseMissingLogged){firebaseMissingLogged=true;CallDiagnostics.log(app,"push sync skipped firebase not initialized");}return;}
        if(pending||System.currentTimeMillis()<nextAttempt||new SessionStore(app).read()==null||!GpsRuntime.notificationPermission(app))return;
        pending=true;nextAttempt=System.currentTimeMillis()+60000;channel(app);
        FirebaseMessaging.getInstance().setAutoInitEnabled(true);
        FirebaseMessaging.getInstance().getToken().addOnCompleteListener(result->{
            synchronized(WorkPush.class){pending=false;}
            if(result.isSuccessful())register(app,result.getResult());
            else CallDiagnostics.log(app,"push token fetch failed");
        });
    }
    static void register(Context context,String deviceToken){
        Context app=context.getApplicationContext();JSONObject session=new SessionStore(app).read();
        if(session==null||deviceToken==null||!GpsRuntime.notificationPermission(app))return;
        String token=session.optString("token"),fingerprint;
        try{fingerprint=GpsRuntime.fingerprint(token+"|"+deviceToken+"|voice-v1");}catch(Exception unavailable){return;}
        var prefs=app.getSharedPreferences("work_push",Context.MODE_PRIVATE);
        if(fingerprint.equals(prefs.getString("registered",""))&&prefs.getLong("registeredAt",0)>System.currentTimeMillis()-21600000)return;
        String installation=prefs.getString("installation","");
        if(installation.isEmpty()){installation=UUID.randomUUID().toString();prefs.edit().putString("installation",installation).commit();}
        String identity=installation;
        network.execute(()->{
            try{
                JSONObject current=new SessionStore(app).read();if(current==null||!token.equals(current.optString("token")))return;
                ApiClient.call(new JSONObject().put("action","register_push").put("token",token).put("installation",identity).put("platform","android").put("deviceToken",deviceToken));
                ApiClient.call(new JSONObject().put("action","register_voice_push").put("token",token).put("installation",identity).put("enabled",true));
                current=new SessionStore(app).read();if(current!=null&&token.equals(current.optString("token"))){prefs.edit().putString("registered",fingerprint).putLong("registeredAt",System.currentTimeMillis()).apply();CallDiagnostics.log(app,"push registered voice enabled");}
            }catch(Exception unavailable){CallDiagnostics.log(app,"push registration failed="+unavailable.getClass().getSimpleName()+":"+(unavailable.getMessage()==null?"":unavailable.getMessage().replace('\n',' ')));}
        });
    }
    static void clear(Context context){
        CallPush.clear(context);
        context.getSharedPreferences("work_push",Context.MODE_PRIVATE).edit().remove("registered").remove("registeredAt").apply();
        var manager=context.getSystemService(NotificationManager.class);
        for(var item:manager.getActiveNotifications())if(android.os.Build.VERSION.SDK_INT>=26?(CHANNEL.equals(item.getNotification().getChannelId())||LEGACY_CHANNEL.equals(item.getNotification().getChannelId())):item.getTag()!=null&&item.getTag().startsWith("gdap-work-"))manager.cancel(item.getTag(),item.getId());
        synchronized(WorkPush.class){nextAttempt=0;}
    }
}
