package id.gdap.woabsensi;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Restarts call-presence polling after boot, app update, FCM wake, or watchdog alarm. */
public final class PresenceRestartReceiver extends BroadcastReceiver {
    static final String RESTART="id.gdap.RESTART_PRESENCE";
    @Override public void onReceive(Context context,Intent intent){
        if(context==null||intent==null)return;
        String action=intent.getAction();
        if(!Intent.ACTION_BOOT_COMPLETED.equals(action)&&!Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)&&!RESTART.equals(action))return;
        try{
            if(new SessionStore(context).read()!=null)VoicePresenceService.start(context);
        }catch(Exception ignored){}
    }
}
