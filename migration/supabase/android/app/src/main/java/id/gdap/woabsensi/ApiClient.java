package id.gdap.woabsensi;

import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.URI;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

final class ApiClient {
    static class AudioBusy extends Exception { AudioBusy() { super("Menunggu audio Walkie berhenti."); } }
    static class RejectedSession extends Exception { RejectedSession() { super("Sesi berakhir. Silakan login kembali."); } }
    static class NotWorking extends Exception { NotWorking() { super("GPS berhenti karena sesi absensi tidak aktif."); } }
    static JSONObject call(JSONObject body) throws Exception {
        boolean decline="voice_decline".equals(body.optString("action"));
        int responseTimeout = decline ? 5000 : "start_shift".equals(body.optString("action")) ? 60000 : 20000;
        URI uri = URI.create(BuildConfig.API_URL);
        if (!"https".equals(uri.getScheme()) || !"ynfqolxzidbjvrujkbda.supabase.co".equals(uri.getHost()) || !"/functions/v1/gdap-compatible".equals(uri.getPath()) || uri.getRawQuery()!=null || uri.getFragment()!=null || uri.getUserInfo()!=null || (uri.getPort()!=-1&&uri.getPort()!=443))
            throw new Exception("Koneksi server aplikasi belum disiapkan oleh admin.");
        HttpURLConnection connection = (HttpURLConnection) uri.toURL().openConnection();
        try {
            connection.setRequestMethod("POST"); connection.setConnectTimeout(decline?3000:15000); connection.setReadTimeout(responseTimeout);
            connection.setInstanceFollowRedirects(false); connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
            byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8); connection.setFixedLengthStreamingMode(bytes.length);
            try (var out = connection.getOutputStream()) { out.write(bytes); }
            int code = connection.getResponseCode();
            if (code>=300&&code<400)throw new Exception("Server meminta pengalihan yang tidak didukung.");
            JSONObject result;
            try (InputStream input = code>=400?connection.getErrorStream():connection.getInputStream(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                if(input==null)throw new Exception("Server belum dapat dihubungi ("+code+").");
                byte[] buffer = new byte[4096]; int count;
                while ((count = input.read(buffer)) != -1) { if (output.size() + count > 65536) throw new Exception("Respons server terlalu besar."); output.write(buffer, 0, count); }
                result = new JSONObject(new String(output.toByteArray(), StandardCharsets.UTF_8));
            }
            if (!result.optBoolean("ok")) {
                if ("voice_token".equals(body.optString("action"))&&"AUDIO_BUSY".equals(result.optString("code"))) throw new AudioBusy();
                if ("SESSION_EXPIRED".equals(result.optString("code"))) throw new RejectedSession();
                if ("NOT_WORKING".equals(result.optString("code"))) throw new NotWorking();
                throw new Exception(result.optString("message", "Permintaan ditolak server."));
            }
            if(code!=200)throw new Exception("Server belum dapat dihubungi ("+code+").");
            return result;
        } finally { connection.disconnect(); }
    }

    static JSONObject callWebMethod(String method,String token) throws Exception {
        URI uri = URI.create(BuildConfig.API_URL);
        if (!"https".equals(uri.getScheme()) || !"ynfqolxzidbjvrujkbda.supabase.co".equals(uri.getHost()) || !"/functions/v1/gdap-compatible".equals(uri.getPath()) || uri.getRawQuery()!=null || uri.getFragment()!=null || uri.getUserInfo()!=null || (uri.getPort()!=-1&&uri.getPort()!=443))
            throw new Exception("Koneksi server aplikasi belum disiapkan oleh admin.");
        HttpURLConnection connection = (HttpURLConnection) uri.toURL().openConnection();
        try {
            connection.setRequestMethod("POST"); connection.setConnectTimeout(10000); connection.setReadTimeout(15000);
            connection.setInstanceFollowRedirects(false); connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
            connection.setRequestProperty("Authorization","Bearer "+token);
            byte[] bytes = new JSONObject().put("method",method).put("args",new org.json.JSONArray()).toString().getBytes(StandardCharsets.UTF_8); connection.setFixedLengthStreamingMode(bytes.length);
            try (var out = connection.getOutputStream()) { out.write(bytes); }
            int code = connection.getResponseCode();
            if (code>=300&&code<400)throw new Exception("Server meminta pengalihan yang tidak didukung.");
            JSONObject result;
            try (InputStream input = code>=400?connection.getErrorStream():connection.getInputStream(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                if(input==null)throw new Exception("Server belum dapat dihubungi ("+code+").");
                byte[] buffer = new byte[4096]; int count;
                while ((count = input.read(buffer)) != -1) { if (output.size() + count > 65536) throw new Exception("Respons server terlalu besar."); output.write(buffer, 0, count); }
                result = new JSONObject(new String(output.toByteArray(), StandardCharsets.UTF_8));
            }
            if (!result.optBoolean("ok")) {
                JSONObject error=result.optJSONObject("error");
                String codeText=error==null?result.optString("code"):error.optString("code");
                if ("SESSION_EXPIRED".equals(codeText)) throw new RejectedSession();
                throw new Exception(error==null?result.optString("message", "Permintaan ditolak server."):error.optString("message","Permintaan ditolak server."));
            }
            if(code!=200)throw new Exception("Server belum dapat dihubungi ("+code+").");
            JSONObject data=result.optJSONObject("data");
            return data==null?result:data;
        } finally { connection.disconnect(); }
    }
    static JSONObject callVoiceRoom(String operation,JSONObject input,String token) throws Exception {
        URI configured=URI.create(BuildConfig.API_URL);
        if(!"https".equals(configured.getScheme())||!"ynfqolxzidbjvrujkbda.supabase.co".equals(configured.getHost())||!"/functions/v1/gdap-compatible".equals(configured.getPath())||configured.getRawQuery()!=null||configured.getFragment()!=null||configured.getUserInfo()!=null||(configured.getPort()!=-1&&configured.getPort()!=443))
            throw new Exception("Koneksi Voice Room belum disiapkan oleh admin.");
        if(token==null||token.length()<20||token.length()>512)throw new RejectedSession();
        URI uri=URI.create(BuildConfig.API_URL.replace("/gdap-compatible","/gdap-voice-rooms"));
        HttpURLConnection connection=(HttpURLConnection)uri.toURL().openConnection();
        try {
            connection.setRequestMethod("POST");connection.setConnectTimeout(5000);connection.setReadTimeout(12000);
            connection.setInstanceFollowRedirects(false);connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type","application/json; charset=UTF-8");
            connection.setRequestProperty("Authorization","Bearer "+token);
            byte[] bytes=new JSONObject().put("operation",operation).put("input",input).toString().getBytes(StandardCharsets.UTF_8);
            connection.setFixedLengthStreamingMode(bytes.length);
            try(var out=connection.getOutputStream()){out.write(bytes);}
            int code=connection.getResponseCode();
            if(code>=300&&code<400)throw new Exception("Server meminta pengalihan yang tidak didukung.");
            JSONObject result;
            try(InputStream stream=code>=400?connection.getErrorStream():connection.getInputStream();ByteArrayOutputStream output=new ByteArrayOutputStream()){
                if(stream==null)throw new Exception("Voice Room belum dapat dihubungi ("+code+").");
                byte[] buffer=new byte[4096];int count;
                while((count=stream.read(buffer))!=-1){if(output.size()+count>65536)throw new Exception("Respons Voice Room terlalu besar.");output.write(buffer,0,count);}
                result=new JSONObject(new String(output.toByteArray(),StandardCharsets.UTF_8));
            }
            if(code!=200||!result.optBoolean("ok")){
                JSONObject error=result.optJSONObject("error");
                throw new Exception(error==null?"Voice Room belum dapat diproses ("+code+").":error.optString("message","Voice Room belum dapat diproses."));
            }
            JSONObject data=result.optJSONObject("data");
            if(data==null)throw new Exception("Respons Voice Room tidak lengkap.");
            return data;
        } finally {connection.disconnect();}
    }
}

