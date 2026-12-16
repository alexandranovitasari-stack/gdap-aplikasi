package id.gdap.woabsensi;

import android.content.Context;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** On-device call diagnostics: event outcomes only, never credentials or personal data. */
final class CallDiagnostics {
    private static final String PREFS="call_diagnostics";
    private static final int MAX_CHARS=6000;
    private static volatile boolean installed;
    private CallDiagnostics(){}
    static synchronized void log(Context context,String event){
        try{
            String time=new SimpleDateFormat("HH:mm:ss",Locale.ROOT).format(new Date());
            String previous=context.getSharedPreferences(PREFS,Context.MODE_PRIVATE).getString("lines","");
            String next=(previous+"\n"+time+" "+event).trim();
            if(next.length()>MAX_CHARS)next=next.substring(next.length()-MAX_CHARS);
            context.getSharedPreferences(PREFS,Context.MODE_PRIVATE).edit().putString("lines",next).commit();
        }catch(Exception ignored){}
    }
    static String text(Context context){
        try{
            String lines=context.getSharedPreferences(PREFS,Context.MODE_PRIVATE).getString("lines","");
            return lines==null||lines.isEmpty()?"Belum ada catatan. Telepon masuk dulu, lalu buka diagnostik ini lagi.":lines;
        }catch(Exception unavailable){return "Diagnostik tidak dapat dibaca di perangkat ini.";}
    }
    static void install(Context context){
        if(installed)return;installed=true;
        Thread.UncaughtExceptionHandler previous=Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((thread,error)->{
            String message=error==null?"":String.valueOf(error.getMessage());
            if(message.length()>120)message=message.substring(0,120);
            log(context,"crash "+(error==null?"unknown":error.getClass().getSimpleName())+": "+message.replace('\n',' '));
            if(previous!=null)previous.uncaughtException(thread,error);
        });
    }
}
