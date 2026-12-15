package id.gdap.woabsensi;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import org.json.JSONObject;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/** Keeps call reachability alive while the signed-in GDAP app is in the background. */
public final class VoicePresenceService extends Service {
    private static final String CHANNEL="gdap-call-presence";
    private static final int NOTIFICATION=7003;
    private static final long INTERVAL_MS=10000;
    private final Handler handler=new Handler(Looper.getMainLooper());
    private final ExecutorService network=Executors.newSingleThreadExecutor();
    private final AtomicBoolean sending=new AtomicBoolean(false);
    private SessionStore sessions;
    private volatile boolean stopped;
    private boolean started;
    private long lastAttempt=Long.MIN_VALUE/2;
    private final Runnable tick=new Runnable(){@Override public void run(){
        if(stopped)return;
        JSONObject session=sessions.read();
        if(session==null){stopSelf();return;}
        sendPresence(session);
        scheduleWatchdog();
        handler.postDelayed(this,INTERVAL_MS);
    }};
    private void scheduleWatchdog(){
        try{
            AlarmManager alarms=(AlarmManager)getSystemService(ALARM_SERVICE);
            Intent intent=new Intent(this,PresenceRestartReceiver.class).setAction(PresenceRestartReceiver.RESTART);
            PendingIntent pending=PendingIntent.getBroadcast(this,7004,intent,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
            alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,System.currentTimeMillis()+60000,pending);
        }catch(Exception ignored){}
    }

    public static void start(Context context){
        Intent intent=new Intent(context,VoicePresenceService.class);
        if(Build.VERSION.SDK_INT>=26)context.startForegroundService(intent);else context.startService(intent);
    }

    public static void stop(Context context){
        context.stopService(new Intent(context,VoicePresenceService.class));
    }

    @Override public void onCreate(){super.onCreate();sessions=new SessionStore(this);}

    @Override public int onStartCommand(Intent intent,int flags,int startId){
        if(intent!=null&&"STOP".equals(intent.getAction())){stopSelf();return START_NOT_STICKY;}
        if(sessions.read()==null){stopSelf();return START_NOT_STICKY;}
        NotificationManager manager=(NotificationManager)getSystemService(NOTIFICATION_SERVICE);
        if(Build.VERSION.SDK_INT>=26)manager.createNotificationChannel(new NotificationChannel(CHANNEL,"Kesiapan telepon GDAP",NotificationManager.IMPORTANCE_LOW));
        Notification notification=(Build.VERSION.SDK_INT>=26?new Notification.Builder(this,CHANNEL):new Notification.Builder(this).setPriority(Notification.PRIORITY_LOW)).setSmallIcon(R.drawable.ic_notification)
            .setContentTitle("GDAP siap menerima telepon").setContentText("Tetap online saat aplikasi di latar belakang")
            .setOngoing(true).setOnlyAlertOnce(true).build();
        if(Build.VERSION.SDK_INT>=34)startForeground(NOTIFICATION,notification,ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        else startForeground(NOTIFICATION,notification);
        stopped=false;
        if(!started){started=true;handler.post(tick);}
        return START_STICKY;
    }

    private void sendPresence(JSONObject session){
        long now=android.os.SystemClock.elapsedRealtime();
        if(now-lastAttempt<INTERVAL_MS||!sending.compareAndSet(false,true))return;
        lastAttempt=now;String token=session.optString("token");
        network.execute(()->{
            try{
                JSONObject current=sessions.read();
                if(!stopped&&current!=null&&token.equals(current.optString("token"))){
                    JSONObject poll=ApiClient.callWebMethod("pollVoiceCalls",token);
                    CallPush.reconcilePolled(this,poll.optJSONArray("calls"),current);
                }
            }catch(ApiClient.RejectedSession expired){
                handler.post(()->{if(!stopped){sessions.clear();stopSelf();}});
            }catch(Exception ignored){
                // The server's short presence lease expires if the app loses connectivity.
            }finally{sending.set(false);}
        });
    }

    @Override public void onTaskRemoved(Intent rootIntent){
        // The recents task can be dismissed while this call-availability service remains active.
        super.onTaskRemoved(rootIntent);
    }

    @Override public void onDestroy(){
        stopped=true;handler.removeCallbacksAndMessages(null);network.shutdownNow();
        stopForeground(STOP_FOREGROUND_REMOVE);super.onDestroy();
    }
    @Override public IBinder onBind(Intent intent){return null;}
}
