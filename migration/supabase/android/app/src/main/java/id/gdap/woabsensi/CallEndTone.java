package id.gdap.woabsensi;

import android.content.Context;
import android.media.*;
import android.os.*;

/** Short local playback only. Never records, changes volume/mode, or starts a service. */
final class CallEndTone {
    private static MediaPlayer player;
    private static final Handler handler=new Handler(Looper.getMainLooper());
    private static Runnable timeout;
    private static Runnable start;
    static AudioDeviceInfo output(Context context){
        try{return Build.VERSION.SDK_INT>=31?context.getSystemService(AudioManager.class).getCommunicationDevice():null;}
        catch(Exception unavailable){return null;}
    }
    static void stop(){
        if(timeout!=null)handler.removeCallbacks(timeout);timeout=null;
        if(start!=null)handler.removeCallbacks(start);start=null;
        MediaPlayer old=player;player=null;if(old!=null)try{old.release();}catch(Exception ignored){}
    }
    static void play(Context context,AudioDeviceInfo preferred){
        stop();
        // LiveKit restores communication mode when its room is released. Do not
        // pin post-call playback to an earpiece/SCO route that no longer exists.
        Context app=context.getApplicationContext();
        start=()->{start=null;prepare(app,preferred);};handler.postDelayed(start,180);
    }
    private static void prepare(Context context,AudioDeviceInfo preferred){
        try{
            MediaPlayer candidate=new MediaPlayer();player=candidate;
            candidate.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
            try(var data=context.getResources().openRawResourceFd(R.raw.gdap_call_end)){candidate.setDataSource(data.getFileDescriptor(),data.getStartOffset(),data.getLength());}
            if(Build.VERSION.SDK_INT>=28&&externalAvailable(context,preferred))candidate.setPreferredDevice(preferred);
            candidate.setLooping(false);candidate.setVolume(.65f,.65f);
            candidate.setOnCompletionListener(done->{android.util.Log.i("GdapCallTone","completed");if(player==done)stop();});
            candidate.setOnErrorListener((failed,what,extra)->{android.util.Log.w("GdapCallTone","player_error code="+what+" detail="+extra);if(player==failed)stop();return true;});
            candidate.setOnPreparedListener(ready->{if(player!=ready)return;try{ready.start();android.util.Log.i("GdapCallTone","started media_output");}catch(Exception unavailable){android.util.Log.w("GdapCallTone","start_failed");stop();}});
            timeout=()->{if(player==candidate){android.util.Log.w("GdapCallTone","timeout");stop();}};handler.postDelayed(timeout,1800);
            candidate.prepareAsync();
        }catch(Exception unavailable){android.util.Log.w("GdapCallTone","prepare_failed");stop();}
    }
    private static boolean externalAvailable(Context context,AudioDeviceInfo preferred){
        if(preferred==null)return false;
        int type=preferred.getType();
        if(type!=AudioDeviceInfo.TYPE_WIRED_HEADSET&&type!=AudioDeviceInfo.TYPE_WIRED_HEADPHONES&&type!=AudioDeviceInfo.TYPE_USB_HEADSET&&type!=AudioDeviceInfo.TYPE_USB_DEVICE&&type!=AudioDeviceInfo.TYPE_BLUETOOTH_A2DP&&type!=AudioDeviceInfo.TYPE_BLE_HEADSET&&type!=AudioDeviceInfo.TYPE_HEARING_AID)return false;
        for(AudioDeviceInfo item:context.getSystemService(AudioManager.class).getDevices(AudioManager.GET_DEVICES_OUTPUTS))if(item.getId()==preferred.getId())return true;
        return false;
    }
}
