package id.gdap.woabsensi;

import android.Manifest;
import android.app.*;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.*;
import android.os.*;
import org.json.JSONObject;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

public class TrackingService extends Service implements LocationListener {
    private static final String CHANNEL = "gps_tracking";
    private static final int NOTIFICATION = 7001;
    private static final long VOICE_PRESENCE_INTERVAL_MS = 15000;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final ExecutorService network = Executors.newSingleThreadExecutor();
    private final ExecutorService voicePresenceNetwork = Executors.newSingleThreadExecutor();
    private final AtomicBoolean sending = new AtomicBoolean(false);
    private final AtomicBoolean checkingWork = new AtomicBoolean(false);
    private final AtomicBoolean sendingVoicePresence = new AtomicBoolean(false);
    private final WorkSessionGate workGate = new WorkSessionGate();
    private LocationManager locations;
    private Location latest;
    private SessionStore sessions;
    private boolean started;
    private volatile boolean stopped;
    private long lastSuccessElapsed = Long.MIN_VALUE / 2;
    private long lastWorkCheck = Long.MIN_VALUE / 2;
    private long lastVoicePresenceAttemptElapsed = Long.MIN_VALUE / 2;
    private boolean sensorsActive;
    private String lastStatus = "";
    private final Runnable tick = new Runnable() { @Override public void run() {
        if (stopped) return;
        JSONObject current = sessions.read();
        if (!SessionStore.canTrack(current)) { stopSelf(); return; }
        GpsRuntime.publish(TrackingService.this,current);
        sendVoicePresence(current);
        if (!GpsRuntime.deviceReady(TrackingService.this,current)) {
            if (sensorsActive) pauseSensors("GPS belum siap. Periksa izin dan lokasi HP.");
            handler.postDelayed(this,1000); return;
        }
        if (!workGate.active(SystemClock.elapsedRealtime()) && sensorsActive) pauseSensors("Status kerja belum terverifikasi. GPS dijeda.");
        if (SystemClock.elapsedRealtime() - lastWorkCheck >= 30000) checkWork();
        sendLatest(); handler.postDelayed(this,1000);
    } };
    @Override public void onCreate() { super.onCreate(); sessions = new SessionStore(this); locations = (LocationManager)getSystemService(LOCATION_SERVICE); }
    @Override public int onStartCommand(Intent intent, int flags, int id) {
        if (intent != null && "STOP".equals(intent.getAction())) { GpsRuntime.stop(this,true); stopSelf(); return START_NOT_STICKY; }
        boolean permitted = checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        if (!permitted || !GpsRuntime.deviceReady(this,sessions.read())) { stopSelf(); return START_NOT_STICKY; }
        NotificationManager manager = (NotificationManager)getSystemService(NOTIFICATION_SERVICE);
        manager.createNotificationChannel(new NotificationChannel(CHANNEL,"Pelacakan lokasi",NotificationManager.IMPORTANCE_LOW));
        Notification initial = notification("Memeriksa status absensi. Sensor GPS belum aktif.");
        if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIFICATION,initial,ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION); else startForeground(NOTIFICATION,initial);
        if (!started) {
            started = true;
            handler.post(tick);
        }
        // No silent restart after force-stop/reboot. Resume from the visible activity.
        return START_NOT_STICKY;
    }
    private void pauseSensors(String message) {
        workGate.clear();
        if (sensorsActive) locations.removeUpdates(this);
        sensorsActive = false; latest = null; status(message);
    }
    private void enableSensors() {
        if (sensorsActive || !workGate.active(SystemClock.elapsedRealtime())) return;
        try {
            sensorsActive = true; boolean provider = false;
            for (String name : new String[]{LocationManager.GPS_PROVIDER,LocationManager.NETWORK_PROVIDER}) {
                if (locations.getAllProviders().contains(name)) {
                    // Time-based fixes must continue while a technician is stationary.
                    locations.requestLocationUpdates(name,10000,0,this,Looper.getMainLooper());
                    if (locations.isProviderEnabled(name)) provider = true;
                }
            }
            status(provider ? "Sesi kerja aktif. Menunggu lokasi GPS terbaru…" : "GPS perangkat mati. Aktifkan lokasi di pengaturan HP.");
        } catch (SecurityException error) { pauseSensors("Izin lokasi dicabut. GPS berhenti."); stopSelf(); }
    }
    private void checkWork() {
        JSONObject session = sessions.read();
        if (!SessionStore.canTrack(session)) { stopSelf(); return; }
        if (!checkingWork.compareAndSet(false,true)) return;
        long requestedAt = SystemClock.elapsedRealtime(); lastWorkCheck = requestedAt;
        network.execute(() -> {
            try {
                if (stopped) return;
                JSONObject result = ApiClient.call(new JSONObject().put("action","work_status").put("token",session.optString("token")));
                handler.post(() -> {
                    if (stopped) return;
                    String nextShift = result.optString("shiftKey");
                    if (!nextShift.equals(workGate.shift())) pauseSensors("Menyesuaikan sesi kerja…");
                    workGate.update(result.optBoolean("working"),nextShift,result.optLong("startedAt"),result.optLong("leaseMs"),requestedAt,SystemClock.elapsedRealtime());
                    if (workGate.active(SystemClock.elapsedRealtime())) enableSensors();
                    else pauseSensors("Di luar sesi kerja · GPS berhenti. Menunggu absen masuk.");
                });
            } catch (ApiClient.RejectedSession e) { handler.post(() -> { if(stopped)return;JSONObject active=sessions.read();if(active!=null&&!active.optString("token").equals(session.optString("token")))return;sessions.clear(); pauseSensors(e.getMessage()); stopSelf(); }); }
            catch (Exception e) { handler.post(() -> { if (!stopped) pauseSensors("Status absensi belum dapat diperiksa. GPS dijeda."); }); }
            finally { checkingWork.set(false); }
        });
    }
    private void sendVoicePresence(JSONObject session) {
        long now = SystemClock.elapsedRealtime();
        if (now - lastVoicePresenceAttemptElapsed < VOICE_PRESENCE_INTERVAL_MS || !sendingVoicePresence.compareAndSet(false,true)) return;
        lastVoicePresenceAttemptElapsed = now;
        String token = session.optString("token");
        voicePresenceNetwork.execute(() -> {
            try {
                JSONObject current = sessions.read();
                if (!stopped && current != null && token.equals(current.optString("token"))) {
                    ApiClient.call(new JSONObject().put("action","voice_presence").put("token",token).put("online",true));
                }
            } catch (Exception ignored) {
                // Presence expires naturally if this background heartbeat cannot reach DEV.
            } finally { sendingVoicePresence.set(false); }
        });
    }
    private Notification notification(String message) {
        PendingIntent open = PendingIntent.getActivity(this,1,new Intent(this,MainActivity.class),PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Builder(this,CHANNEL).setSmallIcon(R.drawable.ic_notification)
            .setContentTitle("GDAP Workspace · GPS").setContentText("Lokasi Maps").setStyle(new Notification.BigTextStyle().bigText("Lokasi Maps\n" + message))
            .setContentIntent(open).setOngoing(true).setOnlyAlertOnce(true).addAction(new Notification.Action.Builder(null,"Buka GDAP",open).build()).build();
    }
    private void status(String message) { if (!stopped && !message.equals(lastStatus)) { lastStatus = message; ((NotificationManager)getSystemService(NOTIFICATION_SERVICE)).notify(NOTIFICATION,notification(message)); } }
    @Override public void onLocationChanged(Location location) {
        if (stopped || !GpsRuntime.deviceReady(this,sessions.read()) || !workGate.active(SystemClock.elapsedRealtime()) || location.getTime() < workGate.startedAt()) return;
        if (latest == null || location.getElapsedRealtimeNanos() >= latest.getElapsedRealtimeNanos()) latest = new Location(location);
        sendLatest();
    }
    private void sendLatest() {
        JSONObject session = sessions.read();
        if (!SessionStore.canTrack(session)) { stopSelf(); return; }
        if (!GpsRuntime.deviceReady(this,session)) return;
        if (!workGate.active(SystemClock.elapsedRealtime())) return;
        if (latest == null || (SystemClock.elapsedRealtimeNanos() - latest.getElapsedRealtimeNanos()) > 120000000000L) {
            status("Menunggu lokasi GPS terbaru. Periksa izin dan GPS perangkat."); return;
        }
        if (SystemClock.elapsedRealtime() - lastSuccessElapsed < 30000 || !sending.compareAndSet(false,true)) return;
        Location fix = new Location(latest); String token = session.optString("token");
        network.execute(() -> {
            try {
                if (stopped || !GpsRuntime.deviceReady(this,session) || !workGate.active(SystemClock.elapsedRealtime()) || fix.getTime() < workGate.startedAt()) return;
                JSONObject data = new JSONObject().put("action","location").put("token",token).put("lat",fix.getLatitude())
                    .put("lon",fix.getLongitude()).put("accuracy",fix.getAccuracy()).put("capturedAt",fix.getTime());
                ApiClient.call(data);
                handler.post(() -> { if (!stopped) { lastSuccessElapsed = SystemClock.elapsedRealtime(); status("Lokasi terkirim ke Radar. Pelacakan tetap aktif."); } });
            } catch (ApiClient.NotWorking e) { handler.post(() -> pauseSensors("Absen pulang tercatat · GPS berhenti.")); }
            catch (ApiClient.RejectedSession e) { handler.post(() -> { if(stopped)return;JSONObject active=sessions.read();if(active!=null&&!active.optString("token").equals(token))return;sessions.clear(); status(e.getMessage()); stopSelf(); }); }
            catch (Exception e) { handler.post(() -> status("Lokasi belum terkirim. Akan dicoba lagi saat koneksi tersedia.")); }
            finally { sending.set(false); }
        });
    }
    @Override public void onProviderDisabled(String provider) { status("Sebagian sumber lokasi mati. Periksa GPS perangkat."); }
    @Override public void onProviderEnabled(String provider) { status("GPS aktif. Menunggu lokasi terbaru…"); }
    @Override public void onStatusChanged(String provider,int status,Bundle extras) {}
    @Override public IBinder onBind(Intent intent) { return null; }
    @Override public void onDestroy() {
        GpsRuntime.stop(this,false);
        stopped = true; handler.removeCallbacksAndMessages(null);
        if (locations != null) locations.removeUpdates(this);
        network.shutdownNow(); voicePresenceNetwork.shutdownNow(); stopForeground(STOP_FOREGROUND_REMOVE); super.onDestroy();
    }
}
