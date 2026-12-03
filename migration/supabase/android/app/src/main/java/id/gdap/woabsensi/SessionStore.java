package id.gdap.woabsensi;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import org.json.JSONObject;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Locale;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

final class SessionStore {
    private static final String ALIAS = "gdap-session-v1";
    private final Context context;
    SessionStore(Context context) { this.context = context.getApplicationContext(); }
    private SecretKey key() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore"); store.load(null);
        if (store.containsAlias(ALIAS)) return ((KeyStore.SecretKeyEntry) store.getEntry(ALIAS, null)).getSecretKey();
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return generator.generateKey();
    }
    void save(JSONObject session) throws Exception {
        if (session.optString("token").isEmpty() || session.optString("role").trim().isEmpty() || session.optString("nama").trim().isEmpty()
            || session.optLong("expiresAt") <= System.currentTimeMillis()) throw new Exception("Respons sesi server tidak valid.");
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding"); cipher.init(Cipher.ENCRYPT_MODE, key());
        byte[] data = cipher.doFinal(session.toString().getBytes(StandardCharsets.UTF_8));
        boolean saved = context.getSharedPreferences("session", Context.MODE_PRIVATE).edit()
            .putString("iv", Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP))
            .putString("data", Base64.encodeToString(data, Base64.NO_WRAP)).commit();
        if (!saved) throw new Exception("Sesi tidak dapat disimpan.");
    }
    JSONObject read() {
        try {
            var prefs = context.getSharedPreferences("session", Context.MODE_PRIVATE);
            String data = prefs.getString("data", ""); if (data.isEmpty()) return null;
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(prefs.getString("iv", ""), Base64.NO_WRAP)));
            JSONObject value = new JSONObject(new String(cipher.doFinal(Base64.decode(data, Base64.NO_WRAP)), StandardCharsets.UTF_8));
            if (value.optLong("expiresAt") <= System.currentTimeMillis()) { clear(); return null; }
            return value;
        } catch (Exception e) { clear(); return null; }
    }
    static boolean canTrack(JSONObject session) {
        return session != null && AndroidRolePolicy.canTrack(session.optString("role"));
    }
    void clear() { context.getSharedPreferences("session", Context.MODE_PRIVATE).edit().clear().commit(); }
}

