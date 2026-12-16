package id.gdap.woabsensi;

import android.app.*;
import android.content.*;
import android.net.Uri;
import android.os.Build;
import android.text.TextUtils;
import org.json.JSONArray;
import java.util.Map;
import java.util.HashSet;
import java.util.Set;
import java.util.Locale;
import java.text.SimpleDateFormat;
import java.text.ParsePosition;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONObject;

final class CallPush {
    static final String CHANNEL="gdap-calls-v3";
    private static final Pattern SERVER_TIME=Pattern.compile("^(\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2})(?:\\.(\\d+))?(Z|[+-]\\d{2}:\\d{2})$");
    static String sessionTag(JSONObject session){try{return session==null?"":GpsRuntime.fingerprint(GpsRuntime.fingerprint(session.optString("token")));}catch(Exception unavailable){return "";}}
    static boolean notificationsAllowed(Context context){
        if(!GpsRuntime.notificationPermission(context))return false;
        NotificationManager manager=context.getSystemService(NotificationManager.class);
        if(manager==null||!manager.areNotificationsEnabled())return false;
        if(Build.VERSION.SDK_INT>=26){channel(context);NotificationChannel current=manager.getNotificationChannel(CHANNEL);return current!=null&&current.getImportance()!=NotificationManager.IMPORTANCE_NONE;}
        return true;
    }
    static void reconcilePolled(Context context,JSONArray calls,JSONObject session){
        String tag=sessionTag(session);if(tag.isEmpty())return;
        var prefs=context.getSharedPreferences("voice_push",Context.MODE_PRIVATE);String key="polledRings|"+tag;
        Set<String> previous=new HashSet<>(prefs.getStringSet(key,java.util.Collections.emptySet())),active=new HashSet<>();
        long now=System.currentTimeMillis();boolean allowed=notificationsAllowed(context);
        if(allowed&&calls!=null)for(int i=0;i<calls.length();i++){
            JSONObject call=calls.optJSONObject(i);if(call==null||!"incoming".equals(call.optString("direction"))||!"ringing".equals(call.optString("state"))||!call.optBoolean("canControl"))continue;
            String id=call.optString("id"),name=call.optJSONObject("peer")==null?"":call.optJSONObject("peer").optString("name");long expires=parseServerTime(call.optString("ringUntil"));
            if(!CallPushPolicy.validId(id)||expires<=now||expires>now+150000)continue;
            active.add(id);
            if(!previous.contains(id)){Map<String,String> ring=new java.util.HashMap<>();ring.put("callId",id);ring.put("callEvent","ring");ring.put("sessionTag",tag);ring.put("expiresAt",Long.toString(expires));ring.put("callerName",name);receive(context,ring);}
        }
        for(String id:previous)if(!active.contains(id)){Map<String,String> clear=new java.util.HashMap<>();clear.put("callId",id);clear.put("callEvent","clear");clear.put("sessionTag",tag);clear.put("expiresAt",Long.toString(now+60000));receive(context,clear);}
        prefs.edit().putStringSet(key,active).apply();
    }
    private static long parseServerTime(String raw){
        Matcher match=SERVER_TIME.matcher(raw);if(!match.matches())return 0;
        try{
            String value=match.group(1)+match.group(3);SimpleDateFormat format=new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssXXX",Locale.ROOT);format.setLenient(false);ParsePosition position=new ParsePosition(0);java.util.Date parsed=format.parse(value,position);
            if(parsed==null||position.getIndex()!=value.length())return 0;
            String fraction=match.group(2);int millis=0;if(!TextUtils.isEmpty(fraction)){String digits=(fraction+"000").substring(0,3);millis=Integer.parseInt(digits);}
            return parsed.getTime()+millis;
        }catch(Exception invalid){return 0;}
    }
    static void channel(Context context){
        if(Build.VERSION.SDK_INT<26)return;
        var manager=context.getSystemService(NotificationManager.class);if(manager.getNotificationChannel(CHANNEL)!=null)return;
        var channel=new NotificationChannel(CHANNEL,"Telepon dari rekan",NotificationManager.IMPORTANCE_HIGH);channel.setDescription("Panggilan suara masuk; menampilkan nama penelepon");channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        channel.setSound(Uri.parse("android.resource://"+context.getPackageName()+"/raw/gdap_connect"),new android.media.AudioAttributes.Builder().setUsage(android.media.AudioAttributes.USAGE_NOTIFICATION_RINGTONE).setContentType(android.media.AudioAttributes.CONTENT_TYPE_SONIFICATION).build());channel.enableVibration(true);manager.createNotificationChannel(channel);
    }
    static synchronized void receive(Context context,Map<String,String> data){
        JSONObject session=new SessionStore(context).read();String id=data.get("callId"),event=data.get("callEvent"),tag=data.get("sessionTag");long expires,now=System.currentTimeMillis();
        try{expires=Long.parseLong(data.getOrDefault("expiresAt","0"));}catch(Exception invalid){CallDiagnostics.log(context,"receive dropped unparseable expiresAt");return;}
        CallDiagnostics.log(context,"receive event="+event+" validId="+CallPushPolicy.validId(id)+" expiresInMs="+(expires-now)+" tagMatch="+(tag!=null&&tag.equals(sessionTag(session)))+" session="+(session!=null)+" notifAllowed="+notificationsAllowed(context));
        if(!CallPushPolicy.accept(id,event,tag,sessionTag(session),expires,now,session!=null)){CallDiagnostics.log(context,"receive dropped by accept policy event="+event);return;}
        var prefs=context.getSharedPreferences("voice_push",Context.MODE_PRIVATE);var editor=prefs.edit();
        for(var item:prefs.getAll().entrySet())if(item.getValue() instanceof Long&&((Long)item.getValue())<=now)editor.remove(item.getKey());editor.apply();
        String key=tag+"|"+id;
        if("clear".equals(event)){android.util.Log.i("GdapCallPush","server_clear");CallDiagnostics.log(context,"receive clear");prefs.edit().putLong(key,expires+60000).apply();cancel(context,id);return;}
        // A clear may arrive before an older ring; never resurrect that call.
        if(prefs.getLong(key,0)>now||!notificationsAllowed(context)){CallDiagnostics.log(context,"receive dropped dismissed="+(prefs.getLong(key,0)>now)+" notifAllowed="+notificationsAllowed(context));return;}
        VoiceRoomService.callPriority("ring:"+id,true);
        new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(()->VoiceRoomService.callPriority("ring:"+id,false),Math.max(1,expires-now));
        channel(context);
        String caller=String.valueOf(data.getOrDefault("callerName","")).replaceAll("[\\\\p{Cntrl}]"," ").trim();if(caller.isEmpty())caller="Rekan GDAP";if(caller.length()>80)caller=caller.substring(0,80);
        Intent launch=new Intent(context,IncomingCallActivity.class).setAction("id.gdap.VIEW_CALL").setData(Uri.parse("gdapmigration://call/"+id)).putExtra("gdapCall",id).putExtra("gdapCallTag",tag).putExtra("gdapCallExpires",expires).putExtra("gdapCallerName",caller).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        Intent answer=new Intent(launch).setAction("id.gdap.ANSWER_CALL");
        Intent reject=new Intent(context,CallActionReceiver.class).setAction("id.gdap.DECLINE_CALL").setData(Uri.parse("gdapmigration://decline/"+id)).putExtra("gdapCall",id).putExtra("gdapCallTag",tag).putExtra("gdapCallExpires",expires);
        PendingIntent open=PendingIntent.getActivity(context,0,launch,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE),accept=PendingIntent.getActivity(context,0,answer,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE),decline=PendingIntent.getBroadcast(context,0,reject,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        postRingNotification(context,caller,open,accept,decline,expires,now,id);
    }
    private static Notification.Builder ringBuilder(Context context,String caller,PendingIntent open,long expires,long now){
        var builder=(Build.VERSION.SDK_INT>=26?new Notification.Builder(context,CHANNEL):new Notification.Builder(context).setPriority(Notification.PRIORITY_MAX)).setSmallIcon(R.drawable.ic_notification).setContentTitle(caller).setContentText("Panggilan suara masuk").setContentIntent(open).setCategory(Notification.CATEGORY_CALL).setVisibility(Notification.VISIBILITY_PUBLIC).setOnlyAlertOnce(true).setOngoing(true).setAutoCancel(false);
        if(Build.VERSION.SDK_INT>=26)builder.setTimeoutAfter(Math.max(1000,Math.min(90000,expires-now)));
        return builder;
    }
    private static void postRingNotification(Context context,String caller,PendingIntent open,PendingIntent accept,PendingIntent decline,long expires,long now,String id){
        var manager=context.getSystemService(NotificationManager.class);
        if(manager==null){CallDiagnostics.log(context,"ring dropped no notification manager");return;}
        boolean fullScreen=Build.VERSION.SDK_INT<34||manager.canUseFullScreenIntent();
        Notification notification;
        try{
            var builder=ringBuilder(context,caller,open,expires,now);
            if(Build.VERSION.SDK_INT>=31)builder.setStyle(Notification.CallStyle.forIncomingCall(new Person.Builder().setName(caller).setImportant(true).build(),decline,accept));
            else builder.addAction(new Notification.Action.Builder(null,"Tolak",decline).build()).addAction(new Notification.Action.Builder(null,"Terima",accept).build());
            if(fullScreen)builder.setFullScreenIntent(open,true);
            notification=builder.build();
        }catch(Throwable failure){
            CallDiagnostics.log(context,"ring fallback plain notification="+failure.getClass().getSimpleName());
            try{
                var builder=ringBuilder(context,caller,open,expires,now);
                builder.addAction(new Notification.Action.Builder(null,"Tolak",decline).build()).addAction(new Notification.Action.Builder(null,"Terima",accept).build());
                if(fullScreen)builder.setFullScreenIntent(open,true);
                notification=builder.build();
            }catch(Throwable fallbackFailure){CallDiagnostics.log(context,"ring fallback failed="+fallbackFailure.getClass().getSimpleName());return;}
        }
        notification.flags|=Notification.FLAG_INSISTENT;
        try{
            manager.notify("gdap-call-"+id,2,notification);
            android.util.Log.i("GdapCallPush","ring_posted ttlMs="+Math.max(1000,Math.min(90000,expires-now)));
            CallDiagnostics.log(context,"ring posted fsi="+fullScreen);
        }catch(Throwable failure){CallDiagnostics.log(context,"ring notify failed="+failure.getClass().getSimpleName());}
    }
    static boolean postTestNotification(Context context){
        if(!notificationsAllowed(context))return false;
        channel(context);
        Intent open=new Intent(context,MainActivity.class).setAction("id.gdap.TEST_NOTIFICATION").addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP|Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent content=PendingIntent.getActivity(context,7101,open,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        var builder=(Build.VERSION.SDK_INT>=26?new Notification.Builder(context,CHANNEL):new Notification.Builder(context).setPriority(Notification.PRIORITY_MAX)).setSmallIcon(R.drawable.ic_notification).setContentTitle("Tes notifikasi GDAP").setContentText("Notifikasi panggilan masuk berfungsi di perangkat ini.").setContentIntent(content).setCategory(Notification.CATEGORY_CALL).setVisibility(Notification.VISIBILITY_PUBLIC).setAutoCancel(true);
        if(Build.VERSION.SDK_INT>=26)builder.setTimeoutAfter(30000);
        var manager=context.getSystemService(NotificationManager.class);
        if(Build.VERSION.SDK_INT>=34&&manager.canUseFullScreenIntent())builder.setFullScreenIntent(content,true);
        manager.notify("gdap-call-test",7102,builder.build());
        android.util.Log.i("GdapCallPush","test_notification_posted fsi="+(Build.VERSION.SDK_INT<34||manager.canUseFullScreenIntent()));
        return true;
    }
    static void cancel(Context context,String id){VoiceRoomService.callPriority("ring:"+id,false);context.getSystemService(NotificationManager.class).cancel("gdap-call-"+id,2);}
    static void dismiss(Context context,String id,String tag,long expires){android.util.Log.i("GdapCallPush","user_action_dismiss");context.getSharedPreferences("voice_push",Context.MODE_PRIVATE).edit().putLong(tag+"|"+id,expires+60000).apply();cancel(context,id);}
    static boolean pending(Context context,String id,String tag,long expires){return CallPushPolicy.mayOpen(id,tag,sessionTag(new SessionStore(context).read()),expires,System.currentTimeMillis())&&context.getSharedPreferences("voice_push",Context.MODE_PRIVATE).getLong(tag+"|"+id,0)<=System.currentTimeMillis();}
    static boolean dismissed(Context context,String id,String tag){return tag!=null&&id!=null&&context.getSharedPreferences("voice_push",Context.MODE_PRIVATE).getLong(tag+"|"+id,0)>System.currentTimeMillis();}
    static void clear(Context context){
        for(var item:context.getSystemService(NotificationManager.class).getActiveNotifications())if(Build.VERSION.SDK_INT>=26?CHANNEL.equals(item.getNotification().getChannelId()):item.getTag()!=null&&item.getTag().startsWith("gdap-call-"))context.getSystemService(NotificationManager.class).cancel(item.getTag(),item.getId());
        context.getSharedPreferences("voice_push",Context.MODE_PRIVATE).edit().clear().apply();
    }
}
