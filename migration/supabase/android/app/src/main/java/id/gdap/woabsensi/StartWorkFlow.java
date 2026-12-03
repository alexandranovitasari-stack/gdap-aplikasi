package id.gdap.woabsensi;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.*;
import android.graphics.*;
import android.location.*;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.*;
import android.provider.MediaStore;
import android.util.Base64;
import androidx.core.content.FileProvider;
import org.json.JSONObject;
import java.io.*;
import java.text.SimpleDateFormat;
import java.util.*;
import java.util.concurrent.*;

/** One explicit login intent: authoritative attendance check, evidence, then check-in. */
final class StartWorkFlow {
    private static final int CAMERA=13;
    private final MainActivity host;
    private final SessionStore sessions;
    private final Handler ui=new Handler(Looper.getMainLooper());
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private boolean busy,paused,dead;
    private int generation;
    private Uri photoUri;
    private String cameraToken="";
    private LocationListener listener;
    StartWorkFlow(MainActivity host,SessionStore sessions){this.host=host;this.sessions=sessions;}
    static String today(){SimpleDateFormat format=new SimpleDateFormat("yyyy-MM-dd",Locale.ROOT);format.setTimeZone(TimeZone.getTimeZone("GMT+07:00"));return format.format(new Date());}
    boolean completed(JSONObject session){return today().equals(session.optString("startCompletedDay"));}
    private boolean current(String token,int run){JSONObject s=sessions.read();return !dead&&run==generation&&s!=null&&token.equals(s.optString("token"));}
    void ensure(){
        if(busy||paused||dead||!host.attendanceVisible())return;
        JSONObject session=sessions.read();if(session==null)return;
        busy=true;String token=session.optString("token");int run=generation;
        host.attendanceMessage("Memeriksa absensi kerja…",null);
        worker.execute(()->{try{
            JSONObject result=ApiClient.call(new JSONObject().put("action","work_status").put("token",token));
            ui.post(()->{if(!current(token,run))return;
                String state=result.optString("attendanceStatus");
                if(result.optBoolean("working")||"PULANG".equals(state)){finish(token,run);return;}
                if(!"BELUM".equals(state)){fail("Status absensi belum dapat dipastikan. Periksa akun atau coba kembali.");return;}
                JSONObject latest=sessions.read();
                if(!today().equals(latest.optString("startRequestedDay"))){fail("Belum absen masuk hari ini. Tekan Mulai Kerja & Masuk untuk mencatat absensi.");return;}
                if(!host.attendanceVisible()){fail("Lanjutkan untuk memulai kerja.");return;}
                if(result.optBoolean("startRequiresPhoto",true))camera(token);else locate(token,run,"");
            });
        }catch(Exception error){ui.post(()->{if(current(token,run))fail(error.getMessage());});}});
    }
    private void camera(String token){
        host.cameraForPhoto(()->cameraWithPermission(token),()->fail("Izinkan kamera untuk mengambil foto absensi."));
    }
    private void cameraWithPermission(String token){
        try{
            host.attendanceMessage("Ambil foto absensi untuk menyelesaikan Masuk & Mulai Kerja.",null);
            File directory=new File(host.getCacheDir(),"captures");if(!directory.exists()&&!directory.mkdirs())throw new IOException("Folder kamera belum siap.");
            photoUri=FileProvider.getUriForFile(host,host.getPackageName()+".capture",File.createTempFile("mulai-kerja-",".jpg",directory));cameraToken=token;
            Intent intent=new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT,photoUri);
            intent.setClipData(ClipData.newRawUri("Foto absensi",photoUri));intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            host.startActivityForResult(intent,CAMERA);
        }catch(Exception error){clearPhoto();fail("Kamera belum dapat dibuka. Coba kembali untuk mengambil foto absensi.");}
    }
    boolean cameraResult(int request,int result){
        if(request!=CAMERA)return false;
        Uri photo=photoUri;String token=cameraToken;int run=generation;
        if(result!=Activity.RESULT_OK||photo==null||!current(token,run)){clearPhoto();fail("Foto belum diambil. Absensi masuk belum dicatat.");return true;}
        busy=true;worker.execute(()->{try{
            String encoded=encodePhoto(photo);
            ui.post(()->{clearPhoto();if(current(token,run))locate(token,run,encoded);});
        }catch(Exception error){ui.post(()->{clearPhoto();if(current(token,run))fail("Foto belum dapat diproses. Silakan ambil kembali.");});}});
        return true;
    }
    private String encodePhoto(Uri uri)throws Exception{
        BitmapFactory.Options options=new BitmapFactory.Options();options.inJustDecodeBounds=true;
        try(InputStream input=host.getContentResolver().openInputStream(uri)){BitmapFactory.decodeStream(input,null,options);}
        if(options.outWidth<=0||options.outHeight<=0)throw new IOException("Foto kosong");
        options.inSampleSize=1;while(Math.max(options.outWidth,options.outHeight)/options.inSampleSize>1024)options.inSampleSize*=2;options.inJustDecodeBounds=false;
        Bitmap bitmap;try(InputStream input=host.getContentResolver().openInputStream(uri)){bitmap=BitmapFactory.decodeStream(input,null,options);}
        if(bitmap==null)throw new IOException("Foto tidak valid");
        try{
            int orientation;try(InputStream input=host.getContentResolver().openInputStream(uri)){orientation=new ExifInterface(input).getAttributeInt(ExifInterface.TAG_ORIENTATION,ExifInterface.ORIENTATION_NORMAL);}
            Matrix matrix=new Matrix();
            if(orientation==ExifInterface.ORIENTATION_ROTATE_90)matrix.postRotate(90);
            if(orientation==ExifInterface.ORIENTATION_ROTATE_180)matrix.postRotate(180);
            if(orientation==ExifInterface.ORIENTATION_ROTATE_270)matrix.postRotate(270);
            float scale=Math.min(1f,640f/Math.max(bitmap.getWidth(),bitmap.getHeight()));matrix.postScale(scale,scale);
            Bitmap adjusted=Bitmap.createBitmap(bitmap,0,0,bitmap.getWidth(),bitmap.getHeight(),matrix,true);
            if(adjusted!=bitmap){bitmap.recycle();bitmap=adjusted;}
            ByteArrayOutputStream output=new ByteArrayOutputStream();bitmap.compress(Bitmap.CompressFormat.JPEG,60,output);
            if(output.size()>220000){output.reset();bitmap.compress(Bitmap.CompressFormat.JPEG,35,output);}
            if(output.size()>220000)throw new IOException("Foto terlalu besar");
            return "data:image/jpeg;base64,"+Base64.encodeToString(output.toByteArray(),Base64.NO_WRAP);
        }finally{bitmap.recycle();}
    }
    @SuppressLint("MissingPermission") // Fresh permissions and device readiness checked before requesting this one-time attendance fix.
    private void locate(String token,int run,String photo){
        JSONObject session=sessions.read();
        if(!current(token,run)||!host.attendanceVisible()||!GpsRuntime.ready(host,session)){fail("GPS belum siap. Aktifkan lokasi dan coba kembali.");return;}
        host.attendanceMessage("Mengambil lokasi absensi…",null);
        LocationManager manager=(LocationManager)host.getSystemService(Context.LOCATION_SERVICE);
        listener=new LocationListener(){@Override public void onLocationChanged(Location location){
            if(!current(token,run)||listener!=this)return;
            long age=(SystemClock.elapsedRealtimeNanos()-location.getElapsedRealtimeNanos())/1000000;
            if(age<0||age>30000||!location.hasAccuracy()||location.getAccuracy()>200)return;
            stopLocation();if(!host.attendanceVisible()){fail("Buka aplikasi kembali untuk menyelesaikan absensi.");return;}
            submit(token,run,photo,location);
        }@Override public void onProviderEnabled(String p){}@Override public void onProviderDisabled(String p){}@Override public void onStatusChanged(String p,int status,Bundle extras){}};
        try{
            boolean requested=false;
            for(String provider:new String[]{LocationManager.GPS_PROVIDER,LocationManager.NETWORK_PROVIDER})if(manager.isProviderEnabled(provider)){manager.requestLocationUpdates(provider,0,0,listener,Looper.getMainLooper());requested=true;}
            if(!requested)throw new IOException("Lokasi HP belum aktif.");
            LocationListener pending=listener;
            ui.postDelayed(()->{if(current(token,run)&&listener==pending){stopLocation();fail("Lokasi akurat belum didapat. Coba kembali di area terbuka.");}},30000);
        }catch(Exception error){stopLocation();fail("Lokasi belum dapat diperoleh. Periksa izin GPS lalu coba kembali.");}
    }
    private void submit(String token,int run,String photo,Location location){
        if(!GpsRuntime.ready(host,sessions.read())){fail("GPS belum siap. Coba kembali.");return;}
        host.attendanceMessage("Mencatat absensi masuk…",null);
        worker.execute(()->{try{
            ApiClient.call(new JSONObject().put("action","start_shift").put("token",token).put("lat",location.getLatitude()).put("lon",location.getLongitude()).put("capturedAt",location.getTime()).put("fotoBase64",photo));
            ui.post(()->{if(current(token,run))finish(token,run);});
        }catch(Exception error){ui.post(()->{if(current(token,run))fail(error.getMessage()+" Periksa kembali; aplikasi akan melanjutkan absensi yang sudah tercatat.");});}});
    }
    private void finish(String token,int run){
        if(!current(token,run))return;
        try{JSONObject session=sessions.read();session.put("startCompletedDay",today());session.remove("startRequestedDay");sessions.save(session);busy=false;paused=false;host.attendanceReady();}
        catch(Exception error){fail("Sesi belum dapat disimpan. Coba kembali.");}
    }
    private void fail(String message){busy=false;paused=true;if(dead)return;
        host.attendanceMessage(message,()->{try{JSONObject session=sessions.read();if(session==null)return;session.put("startRequestedDay",today());sessions.save(session);paused=false;ensure();}catch(Exception e){fail("Sesi belum dapat disimpan.");}});
    }
    private void stopLocation(){if(listener!=null){((LocationManager)host.getSystemService(Context.LOCATION_SERVICE)).removeUpdates(listener);listener=null;}}
    private void clearPhoto(){if(photoUri!=null){try{host.getContentResolver().delete(photoUri,null,null);}catch(Exception ignored){}photoUri=null;}cameraToken="";}
    void save(Bundle state){if(photoUri!=null){state.putString("startPhoto",photoUri.toString());state.putString("startToken",cameraToken);}}
    void restore(Bundle state){if(state!=null&&state.getString("startPhoto")!=null){photoUri=Uri.parse(state.getString("startPhoto"));cameraToken=state.getString("startToken","");busy=true;}}
    void background(){if(listener!=null){stopLocation();fail("Lanjutkan di aplikasi untuk menyelesaikan absensi masuk.");}}
    void cancel(){generation++;busy=false;paused=false;stopLocation();ui.removeCallbacksAndMessages(null);clearPhoto();}
    void destroy(){generation++;dead=true;stopLocation();ui.removeCallbacksAndMessages(null);worker.shutdown();}
}
