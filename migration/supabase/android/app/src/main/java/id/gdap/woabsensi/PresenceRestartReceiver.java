package id.gdap.woabsensi;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import org.json.JSONObject;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Restarts call-presence polling after boot, app update, FCM wake, or watchdog alarm. */
public final class PresenceRestartReceiver extends BroadcastReceiver {
    static final String RESTART="id.gdap.RESTART_PRESENCE";
    private static final ExecutorService NETWORK=Executors.newSingleThreadExecutor();
    @Override public void onReceive(Context context,Intent intent){
        if(context==null||intent==null)return;
        String action=intent.getAction();
        if(!Intent.ACTION_BOOT_COMPLETED.equals(action)&&!Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)&&!RESTART.equals(action))return;
        JSONObject session=null;
        try{session=new SessionStore(context).read();}catch(Exception ignored){}
        if(session==null)return;
        try{VoicePresenceService.start(context);}catch(Exception unavailable){CallDiagnostics.log(context,"presence restart start failed="+unavailable.getClass().getSimpleName());}
        if(!RESTART.equals(action))return;
        VoicePresenceService.scheduleWatchdog(context);
        String token=session.optString("token");
        if(token.isEmpty())return;
        PendingResult pending=goAsync();
        NETWORK.execute(()->{
            try{
                JSONObject poll=ApiClient.callWebMethod("pollVoiceCalls",token);
                JSONObject current=new SessionStore(context).read();
                if(current!=null&&token.equals(current.optString("token"))){
                    CallDiagnostics.log(context,"watchdog poll ok calls="+(poll.optJSONArray("calls")==null?0:poll.optJSONArray("calls").length()));
                    CallPush.reconcilePolled(context,poll.optJSONArray("calls"),current);
                }else CallDiagnostics.log(context,"watchdog poll skipped session changed");
            }catch(ApiClient.RejectedSession expired){
                CallDiagnostics.log(context,"watchdog session rejected, session cleared");
                try{new SessionStore(context).clear();}catch(Exception ignored){}
            }catch(Exception unavailable){
                String failure=unavailable.getClass().getSimpleName()+":"+(unavailable.getMessage()==null?"":unavailable.getMessage().replace('\n',' '));
                if(failure.length()>90)failure=failure.substring(0,90);
                CallDiagnostics.log(context,"watchdog poll failed="+failure);
            }finally{pending.finish();}
        });
    }
}
