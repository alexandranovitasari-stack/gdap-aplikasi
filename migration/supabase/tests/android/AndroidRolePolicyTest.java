package id.gdap.woabsensi;

public final class AndroidRolePolicyTest {
    private static int checks;
    private static void check(boolean ok){if(!ok)throw new AssertionError("Role tracking check "+(checks+1));checks++;}
    public static void main(String[] args){
        // Administrator status from the server must not enter the BELUM/MASUK workflow.
        for(String role:new String[]{"Administrator"," administrator ","NOC","noc"}){
            check(AndroidRolePolicy.trackingExempt(role));check(!AndroidRolePolicy.canTrack(role));
            check(GpsAccessGate.allowed(AndroidRolePolicy.trackingExempt(role),false,false,false,true,false,0,100));
        }
        for(String role:new String[]{"Teknisi","Admin","Super Admin","Sales Utama","unknown"}){
            check(!AndroidRolePolicy.trackingExempt(role));check(AndroidRolePolicy.canTrack(role));
            check(!GpsAccessGate.allowed(AndroidRolePolicy.trackingExempt(role),false,false,false,false,false,0,100));
        }
        for(String role:new String[]{null,""," "}){check(!AndroidRolePolicy.trackingExempt(role));check(!AndroidRolePolicy.canTrack(role));}
        check(GpsAccessGate.allowed(false,true,true,true,false,true,100,101));
        check(GpsAccessGate.allowed(false,true,true,true,false,true,100,10099));
        check(!GpsAccessGate.allowed(false,true,true,true,false,true,100,30100));
        System.out.println("PASS: "+checks+" Android attendance role and GPS boundary checks");
    }
}
