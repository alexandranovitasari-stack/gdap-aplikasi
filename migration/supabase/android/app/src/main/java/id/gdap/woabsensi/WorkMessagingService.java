package id.gdap.woabsensi;

import android.app.*;
import android.content.Intent;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

public final class WorkMessagingService extends FirebaseMessagingService {
    @Override public void onCreate(){super.onCreate();CallDiagnostics.install(this);}
    @Override public void onNewToken(String token){WorkPush.register(this,token);}
    @Override public void onMessageReceived(RemoteMessage message){
        CallDiagnostics.log(this,"fcm entry gdapCall="+message.getData().get("gdapCall")+" keys="+message.getData().keySet());
        try{if(new SessionStore(this).read()!=null)VoicePresenceService.start(this);}catch(Exception ignored){}
        if("1".equals(message.getData().get("gdapCall"))){try{CallPush.receive(this,message.getData());}catch(Exception ignored){}return;}
        if(new SessionStore(this).read()==null||!GpsRuntime.notificationPermission(this))return;
        String id=message.getData().get("eventId");
        if(!"1".equals(message.getData().get("gdapInbox"))||id==null||!id.matches("[a-fA-F0-9-]{36}"))return;
        WorkPush.channel(this);
        Intent intent=new Intent(this,MainActivity.class).putExtra("gdapInbox","1").addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent open=PendingIntent.getActivity(this,0,intent,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        Notification notification=(android.os.Build.VERSION.SDK_INT>=26?new Notification.Builder(this,WorkPush.CHANNEL):new Notification.Builder(this).setPriority(Notification.PRIORITY_HIGH))
            .setSmallIcon(R.drawable.ic_notification).setContentTitle("GDAP Workspace")
            .setContentText("Ada pembaruan pekerjaan. Buka GDAP untuk melihat detail.")
            .setContentIntent(open).setAutoCancel(true).setVisibility(Notification.VISIBILITY_PRIVATE).build();
        getSystemService(NotificationManager.class).notify("gdap-work-"+id,1,notification);
    }
}
