package id.gdap.woabsensi;

import android.app.*;
import android.content.*;
import android.net.Uri;
import android.os.Build;
import java.util.Map;
import org.json.JSONObject;

final class CallPush {
    static final String CHANNEL="gdap-calls-v3";
    static String sessionTag(JSONObject session){try{return session==null?"":GpsRuntime.fingerprint(GpsRuntime.fingerprint(session.optString("token")));}catch(Exception unavailable){return "";}}
    static void channel(Context context){
        if(Build.VERSION.SDK_INT<26)return;
        var manager=context.getSystemService(NotificationManager.class);if(manager.getNotificationChannel(CHANNEL)!=null)return;
        var channel=new NotificationChannel(CHANNEL,"Telepon dari rekan",NotificationManager.IMPORTANCE_HIGH);channel.setDescription("Panggilan suara masuk; menampilkan nama penelepon");channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        channel.setSound(Uri.parse("android.resource://"+context.getPackageName()+"/raw/gdap_connect"),new android.media.AudioAttributes.Builder().setUsage(android.media.AudioAttributes.USAGE_NOTIFICATION_RINGTONE).setContentType(android.media.AudioAttributes.CONTENT_TYPE_SONIFICATION).build());channel.enableVibration(true);manager.createNotificationChannel(channel);
    }
    static synchronized void receive(Context context,Map<String,String> data){
        JSONObject session=new SessionStore(context).read();String id=data.get("callId"),event=data.get("callEvent"),tag=data.get("sessionTag");long expires,now=System.currentTimeMillis();
        try{expires=Long.parseLong(data.getOrDefault("expiresAt","0"));}catch(Exception invalid){return;}
        if(!CallPushPolicy.accept(id,event,tag,sessionTag(session),expires,now,session!=null))return;
        var prefs=context.getSharedPreferences("voice_push",Context.MODE_PRIVATE);var editor=prefs.edit();
        for(var item:prefs.getAll().entrySet())if(item.getValue() instanceof Long&&((Long)item.getValue())<=now)editor.remove(item.getKey());editor.apply();
        String key=tag+"|"+id;
        if("clear".equals(event)){android.util.Log.i("GdapCallPush","server_clear");prefs.edit().putLong(key,expires+60000).apply();cancel(context,id);return;}
        // A clear may arrive before an older ring; never resurrect that call.
        if(prefs.getLong(key,0)>now||!GpsRuntime.notificationPermission(context))return;
        VoiceRoomService.callPriority("ring:"+id,true);
        new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(()->VoiceRoomService.callPriority("ring:"+id,false),Math.max(1,expires-now));
        channel(context);
        String caller=String.valueOf(data.getOrDefault("callerName","")).replaceAll("[\\\\p{Cntrl}]"," ").trim();if(caller.isEmpty())caller="Rekan GDAP";if(caller.length()>80)caller=caller.substring(0,80);
        Intent launch=new Intent(context,IncomingCallActivity.class).setAction("id.gdap.VIEW_CALL").setData(Uri.parse("gdapmigration://call/"+id)).putExtra("gdapCall",id).putExtra("gdapCallTag",tag).putExtra("gdapCallExpires",expires).putExtra("gdapCallerName",caller).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        Intent answer=new Intent(launch).setAction("id.gdap.ANSWER_CALL");
        Intent reject=new Intent(context,CallActionReceiver.class).setAction("id.gdap.DECLINE_CALL").setData(Uri.parse("gdapmigration://decline/"+id)).putExtra("gdapCall",id).putExtra("gdapCallTag",tag).putExtra("gdapCallExpires",expires);
        PendingIntent open=PendingIntent.getActivity(context,0,launch,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE),accept=PendingIntent.getActivity(context,0,answer,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE),decline=PendingIntent.getBroadcast(context,0,reject,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        var builder=(Build.VERSION.SDK_INT>=26?new Notification.Builder(context,CHANNEL):new Notification.Builder(context).setPriority(Notification.PRIORITY_MAX)).setSmallIcon(R.drawable.ic_notification).setContentTitle(caller).setContentText("Panggilan suara masuk").setContentIntent(open).setCategory(Notification.CATEGORY_CALL).setVisibility(Notification.VISIBILITY_PUBLIC).setOnlyAlertOnce(true).setOngoing(true).setAutoCancel(false);if(Build.VERSION.SDK_INT>=26)builder.setTimeoutAfter(Math.min(45000,expires-now));
        if(Build.VERSION.SDK_INT>=31)builder.setStyle(Notification.CallStyle.forIncomingCall(new Person.Builder().setName(caller).setImportant(true).build(),decline,accept));
        else builder.addAction(new Notification.Action.Builder(null,"Tolak",decline).build()).addAction(new Notification.Action.Builder(null,"Terima",accept).build());
        var manager=context.getSystemService(NotificationManager.class);
        if(Build.VERSION.SDK_INT<34||manager.canUseFullScreenIntent())builder.setFullScreenIntent(open,true);
        // Android presents the call UI; FCM never directly starts audio or an activity.
        Notification notification=builder.build();notification.flags|=Notification.FLAG_INSISTENT;
        manager.notify("gdap-call-"+id,2,notification);
        android.util.Log.i("GdapCallPush","ring_posted ttlMs="+Math.min(45000,expires-now));
    }
    static void cancel(Context context,String id){VoiceRoomService.callPriority("ring:"+id,false);context.getSystemService(NotificationManager.class).cancel("gdap-call-"+id,2);}
    static void dismiss(Context context,String id,String tag,long expires){android.util.Log.i("GdapCallPush","user_action_dismiss");context.getSharedPreferences("voice_push",Context.MODE_PRIVATE).edit().putLong(tag+"|"+id,expires+60000).apply();cancel(context,id);}
    static boolean pending(Context context,String id,String tag,long expires){return CallPushPolicy.mayOpen(id,tag,sessionTag(new SessionStore(context).read()),expires,System.currentTimeMillis())&&context.getSharedPreferences("voice_push",Context.MODE_PRIVATE).getLong(tag+"|"+id,0)<=System.currentTimeMillis();}
    static void clear(Context context){
        for(var item:context.getSystemService(NotificationManager.class).getActiveNotifications())if(Build.VERSION.SDK_INT>=26?CHANNEL.equals(item.getNotification().getChannelId()):item.getTag()!=null&&item.getTag().startsWith("gdap-call-"))context.getSystemService(NotificationManager.class).cancel(item.getTag(),item.getId());
        context.getSharedPreferences("voice_push",Context.MODE_PRIVATE).edit().clear().apply();
    }
}
