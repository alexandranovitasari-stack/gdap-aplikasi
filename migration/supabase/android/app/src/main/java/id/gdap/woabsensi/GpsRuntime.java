package id.gdap.woabsensi;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.location.LocationManager;
import android.os.Build;
import android.os.SystemClock;
import org.json.JSONObject;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;

final class GpsRuntime {
    static String fingerprint(String token) throws Exception {
        StringBuilder out = new StringBuilder();
        for (byte item : MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8)))
            out.append(String.format(Locale.ROOT,"%02x",item & 255));
        return out.toString();
    }
    static boolean locationPermission(Context context) {
        return context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            || context.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }
    static boolean notificationPermission(Context context) {
        return Build.VERSION.SDK_INT < 33 || context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
    }
    static boolean backgroundLocationPermission(Context context) {
        return Build.VERSION.SDK_INT < 29 || context.checkSelfPermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }
    static boolean canStartLocationService(Context context) {
        return Build.VERSION.SDK_INT < 34 || backgroundLocationPermission(context);
    }
    static boolean locationEnabled(Context context) {
        LocationManager manager=(LocationManager)context.getSystemService(Context.LOCATION_SERVICE);
        return Build.VERSION.SDK_INT >= 28 ? manager.isLocationEnabled() : manager.isProviderEnabled(LocationManager.GPS_PROVIDER) || manager.isProviderEnabled(LocationManager.NETWORK_PROVIDER);
    }
    static boolean stoppedByUser(Context context) { return context.getSharedPreferences("gps_runtime",Context.MODE_PRIVATE).getBoolean("userStopped",false); }
    static void allowStart(Context context) { context.getSharedPreferences("gps_runtime",Context.MODE_PRIVATE).edit().putBoolean("userStopped",false).apply(); }
    static void stop(Context context,boolean byUser) {
        var edit=context.getSharedPreferences("gps_runtime",Context.MODE_PRIVATE).edit().putLong("readyAt",0).remove("session");
        if(byUser)edit.putBoolean("userStopped",true); edit.apply();
    }
    static boolean deviceReady(Context context,JSONObject session) {
        return SessionStore.canTrack(session) && session.optBoolean("gpsConsent") && !stoppedByUser(context)
            && locationPermission(context) && locationEnabled(context) && canStartLocationService(context);
    }
    static void publish(Context context,JSONObject session) {
        try {
            if(!deviceReady(context,session)){stop(context,false);return;}
            context.getSharedPreferences("gps_runtime",Context.MODE_PRIVATE).edit().putString("session",fingerprint(session.optString("token")))
                .putLong("readyAt",SystemClock.elapsedRealtime()).apply();
        } catch(Exception invalid){stop(context,false);}
    }
    static boolean ready(Context context,JSONObject session) {
        if(session==null)return false;
        if(AndroidRolePolicy.trackingExempt(session.optString("role")))return true;
        try {
            var state=context.getSharedPreferences("gps_runtime",Context.MODE_PRIVATE);
            return GpsAccessGate.allowed(!SessionStore.canTrack(session),session.optBoolean("gpsConsent"),locationPermission(context),
                locationEnabled(context),stoppedByUser(context),fingerprint(session.optString("token")).equals(state.getString("session","")),state.getLong("readyAt",0),SystemClock.elapsedRealtime());
        }catch(Exception invalid){return false;}
    }
}
