package id.gdap.woabsensi;

final class QrLoginPolicy {
    static boolean valid(String qr){return qr!=null&&qr.matches("gdap-login:v1:[0-9a-f]{64}");}
    static boolean previewValid(String code,long expiry,long now){return code!=null&&code.matches("[0-9]{6}")&&expiry>now;}
}
