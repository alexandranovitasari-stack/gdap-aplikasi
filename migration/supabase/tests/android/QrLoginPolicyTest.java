package id.gdap.woabsensi;
public final class QrLoginPolicyTest {
    private static int checks;
    private static void check(boolean ok){if(!ok)throw new AssertionError("QR check "+(checks+1));checks++;}
    public static void main(String[] args){
        String id="a".repeat(64);
        check(QrLoginPolicy.valid("gdap-login:v1:"+id));
        check(!QrLoginPolicy.valid(null));
        check(!QrLoginPolicy.valid("https://example.com/"+id));
        check(!QrLoginPolicy.valid("gdap-login:v1:"+id+"\n"));
        check(!QrLoginPolicy.valid("gdap-login:v1:"+id.toUpperCase()));
        check(!QrLoginPolicy.valid("gdap-login:v1:"+id.substring(1)));
        check(!QrLoginPolicy.valid("gdap-login:v2:"+id));
        check(QrLoginPolicy.previewValid("001234",2000,1000));
        check(!QrLoginPolicy.previewValid("001234",1000,1000));
        check(!QrLoginPolicy.previewValid("001234",999,1000));
        check(!QrLoginPolicy.previewValid("12345",2000,1000));
        check(!QrLoginPolicy.previewValid(null,2000,1000));
        check(!QrLoginPolicy.previewValid("12345x",2000,1000));
        System.out.println("PASS: "+checks+" QR validation/expiry checks");
    }
}
