package id.gdap.woabsensi;

import android.content.*;
import org.json.JSONObject;
import java.util.concurrent.Executors;

public final class CallActionReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context,Intent intent){
        JSONObject session=new SessionStore(context).read();String id=intent.getStringExtra("gdapCall"),tag=intent.getStringExtra("gdapCallTag");long expires=intent.getLongExtra("gdapCallExpires",0);
        if(session==null||!"id.gdap.DECLINE_CALL".equals(intent.getAction())||!CallPushPolicy.mayOpen(id,tag,CallPush.sessionTag(session),expires,System.currentTimeMillis()))return;
        CallPush.dismiss(context,id,tag,expires);PendingResult pending=goAsync();
        var worker=Executors.newSingleThreadExecutor();worker.execute(()->{try{JSONObject current=new SessionStore(context).read();if(current!=null&&session.optString("token").equals(current.optString("token")))ApiClient.call(new JSONObject().put("action","voice_decline").put("token",session.optString("token")).put("callId",id));}catch(Exception unavailable){/* Server timeout still closes a missed call; no microphone was opened. */}finally{pending.finish();worker.shutdown();}});
    }
}
