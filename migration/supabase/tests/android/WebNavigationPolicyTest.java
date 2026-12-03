package id.gdap.woabsensi;
public final class WebNavigationPolicyTest {
    private static int checks;
    private static void check(boolean condition){if(!condition)throw new AssertionError("Navigation policy check "+(checks+1));checks++;}
    public static void main(String[] args){
        String base="https://gdap-team-development.invalid/";
        check(WebNavigationPolicy.notificationSettings("gdapmigration://notifications",base,base,true,true));
        check(!WebNavigationPolicy.notificationSettings("gdapmigration://notifications",base,base,false,true));
        check(!WebNavigationPolicy.notificationSettings("gdapmigration://notifications",base,base,true,false));
        check(!WebNavigationPolicy.notificationSettings("gdapmigration://notifications","https://evil.example/",base,true,true));
        check(!WebNavigationPolicy.notificationSettings("gdapmigration://notifications?channel=gps_tracking",base,base,true,true));
        check(WebNavigationPolicy.trusted(base,base));
        check(WebNavigationPolicy.trusted(base+"#gdap_android_login=proof&embedded=1",base));
        check(WebNavigationPolicy.trusted(base+"index.html#gdap_android=ticket",base));
        check(WebNavigationPolicy.trusted(base+"daftar-psb.html#t=fixture",base));
        check(WebNavigationPolicy.trusted(base+"lapor-proyek.html?id=fixture",base));
        check(WebNavigationPolicy.trusted(base+"daftar-psb#t=fixture",base));
        check(WebNavigationPolicy.trusted(base+"lapor-proyek?id=fixture",base));
        check(!WebNavigationPolicy.trusted(base+"daftar-psb.html/other",base));
        check(!WebNavigationPolicy.trusted(base.replace("https:","http:"),base));
        check(!WebNavigationPolicy.trusted("https://evil.example/",base));
        check(!WebNavigationPolicy.trusted("https://gdap-team-development.invalid.evil.example/",base));
        check(!WebNavigationPolicy.trusted("https://evil@gdap-workspace-migrasi-20261121.movingdrum16.chatgpt.site/",base));
        check(!WebNavigationPolicy.trusted(base+"unapproved-path",base));
        check(!WebNavigationPolicy.trusted(base.replace(".site/",".site:8443/"),base));
        check(!WebNavigationPolicy.trusted("javascript:alert(1)",base));
        check(WebNavigationPolicy.geolocationOrigin(base,base));
        check(!WebNavigationPolicy.geolocationOrigin("https://evil.example/",base));
        check(!WebNavigationPolicy.geolocationOrigin(base+"?different-origin",base));
        check(!WebNavigationPolicy.geolocationOrigin(base.replace("https:","http:"),base));
        System.out.println("PASS: "+checks+" Android origin/navigation checks");
    }
}
