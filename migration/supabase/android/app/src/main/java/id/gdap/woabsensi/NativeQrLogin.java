package id.gdap.woabsensi;

import android.app.AlertDialog;
import android.os.Handler;
import android.os.Looper;
import android.widget.Toast;
import com.google.mlkit.vision.barcode.common.Barcode;
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions;
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning;
import org.json.JSONObject;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** QR only supplies an opaque challenge; it never selects a URL or API destination. */
final class NativeQrLogin {
    private final MainActivity host;
    private final SessionStore sessions;
    private final Handler ui=new Handler(Looper.getMainLooper());
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private boolean busy;
    private volatile boolean dead;
    NativeQrLogin(MainActivity host,SessionStore sessions){this.host=host;this.sessions=sessions;}
    private boolean current(String token){JSONObject s=sessions.read();return !dead&&!host.isFinishing()&&!host.isDestroyed()&&s!=null&&token.equals(s.optString("token"));}
    private void message(String text){if(!dead&&!host.isFinishing()&&!host.isDestroyed())Toast.makeText(host,text,Toast.LENGTH_LONG).show();}
    void scan(){
        if(busy||dead)return;
        JSONObject session=sessions.read();if(session==null){message("Silakan login terlebih dahulu.");return;}
        String token=session.optString("token");busy=true;
        GmsBarcodeScannerOptions options=new GmsBarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).enableAutoZoom().build();
        try { GmsBarcodeScanning.getClient(host,options).startScan()
            .addOnSuccessListener(barcode->{if(!current(token)){busy=false;return;}String qr=barcode.getRawValue();
                if(!QrLoginPolicy.valid(qr)){busy=false;message("Gunakan QR Login Web dari halaman kandidat GDAP.");return;}
                preview(token,qr);
            })
            .addOnCanceledListener(()->{busy=false;if(current(token))message("Pemindaian dibatalkan.");})
            .addOnFailureListener(error->{busy=false;int code=error instanceof com.google.android.gms.common.api.ApiException?((com.google.android.gms.common.api.ApiException)error).getStatusCode():-1;android.util.Log.w("GdapQr","Scanner failure status="+code);if(current(token))message("Pemindai belum siap (kode "+code+"). Pastikan Google Play services aktif dan internet tersambung, lalu coba Scan Web kembali.");});
        }catch(Exception unavailable){busy=false;message("Pemindai belum tersedia. Periksa Google Play services dan coba kembali.");}
    }
    private void preview(String token,String qr){
        worker.execute(()->{try{
            JSONObject result=ApiClient.call(new JSONObject().put("action","qr_preview").put("token",token).put("qr",qr));
            ui.post(()->{
                if(!current(token)||!host.attendanceVisible()){busy=false;return;}
                String code=result.optString("matchCode");long expiry=result.optLong("expiresAt");
                if(!QrLoginPolicy.previewValid(code,expiry,System.currentTimeMillis())){busy=false;message("QR sudah kedaluwarsa. Buat QR baru di laptop.");return;}
                new AlertDialog.Builder(host).setTitle("Setujui Login Web?")
                    .setMessage("Pastikan Anda membuka halaman GDAP sendiri di laptop.\n\nKode konfirmasi: "+code+"\n\nPerangkat: "+result.optString("device","Browser web")+"\n\nSetujui hanya jika kode di laptop sama.")
                    .setNegativeButton("Batal",(dialog,which)->busy=false)
                    .setOnCancelListener(dialog->busy=false)
                    .setPositiveButton("Kode sama, setujui",(dialog,which)->approve(token,qr,code,expiry)).show();
            });
        }catch(Exception error){ui.post(()->{busy=false;if(current(token))message("QR belum dapat diperiksa. QR mungkin kedaluwarsa atau sudah digunakan. Buat QR baru dan coba kembali.");});}});
    }
    private void approve(String token,String qr,String code,long expiry){
        if(!current(token)||!host.attendanceVisible()||!QrLoginPolicy.previewValid(code,expiry,System.currentTimeMillis())){busy=false;message("Konfirmasi kedaluwarsa atau akun berubah. Pindai QR baru.");return;}
        worker.execute(()->{try{
            if(!current(token))return;
            JSONObject result=ApiClient.call(new JSONObject().put("action","qr_approve").put("token",token).put("qr",qr).put("matchCode",code));
            ui.post(()->{if(current(token))message(result.optBoolean("approved")?"Login web disetujui. Periksa halaman laptop.":"Login web belum disetujui.");});
        }catch(Exception error){ui.post(()->{if(current(token))message("Persetujuan belum berhasil. Periksa koneksi dan buat QR baru bila sudah kedaluwarsa.");});}
        finally{ui.post(()->busy=false);}});
    }
    void destroy(){dead=true;ui.removeCallbacksAndMessages(null);worker.shutdown();}
}
