package id.gdap.woabsensi;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.os.Build;
import android.provider.Settings;

final class CallNotificationSettings {
    private CallNotificationSettings() {}
    static void open(Activity activity){
        CallPush.channel(activity);
        try{
            Intent intent;
            if(Build.VERSION.SDK_INT>=26)intent=new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE,activity.getPackageName()).putExtra(Settings.EXTRA_CHANNEL_ID,CallPush.CHANNEL);
            else intent=new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra("app_package",activity.getPackageName()).putExtra("app_uid",activity.getApplicationInfo().uid);
            activity.startActivity(intent);
        }catch(ActivityNotFoundException unavailable){
            activity.startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,android.net.Uri.parse("package:"+activity.getPackageName())));
        }
    }
    static void openFullscreen(Activity activity){
        try{
            if(Build.VERSION.SDK_INT>=34)activity.startActivity(new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT,android.net.Uri.parse("package:"+activity.getPackageName())));
            else activity.startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,android.net.Uri.parse("package:"+activity.getPackageName())));
        }catch(Exception unavailable){
            activity.startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,android.net.Uri.parse("package:"+activity.getPackageName())));
        }
    }
}
