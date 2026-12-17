package id.gdap.woabsensi;

import java.net.URI;
final class WebNavigationPolicy {
    static boolean microphoneRequest(String origin,String current,String endpoint,String[] resources,boolean visible,boolean loggedIn,boolean working){
        return visible&&loggedIn&&working&&trusted(current,endpoint)&&geolocationOrigin(origin,endpoint)&&resources!=null&&resources.length==1&&"android.webkit.resource.AUDIO_CAPTURE".equals(resources[0]);
    }
    static boolean cameraRequest(String origin,String current,String endpoint,String[] resources,boolean visible,boolean loggedIn,boolean working){
        return visible&&loggedIn&&working&&trusted(current,endpoint)&&geolocationOrigin(origin,endpoint)&&resources!=null&&resources.length==1&&"android.webkit.resource.VIDEO_CAPTURE".equals(resources[0]);
    }
    static boolean notificationSettings(String target,String current,String endpoint,boolean mainFrame,boolean gesture){
        return exactNavigation(target,"gdapmigration://notifications",current,endpoint,mainFrame,gesture);
    }
    static boolean callTest(String target,String current,String endpoint,boolean mainFrame,boolean gesture){
        return exactNavigation(target,"gdapmigration://call-test",current,endpoint,mainFrame,gesture);
    }
    static boolean fullscreenSettings(String target,String current,String endpoint,boolean mainFrame,boolean gesture){
        return exactNavigation(target,"gdapmigration://call-fullscreen-settings",current,endpoint,mainFrame,gesture);
    }
    static boolean callDiagnostics(String target,String current,String endpoint,boolean mainFrame,boolean gesture){
        return exactNavigation(target,"gdapmigration://call-diagnostics",current,endpoint,mainFrame,gesture);
    }
    private static boolean exactNavigation(String target,String expected,String current,String endpoint,boolean mainFrame,boolean gesture){
        return mainFrame&&gesture&&expected.equals(target)&&trusted(current,endpoint);
    }
    static boolean trusted(String value,String endpoint) {
        try {
            URI uri=URI.create(value),base=URI.create(endpoint);String host=uri.getHost(),path=uri.getPath();
            if(!"https".equals(uri.getScheme()) || uri.getUserInfo()!=null || (uri.getPort()!=-1 && uri.getPort()!=443) || host==null)return false;
            if(!"https".equals(base.getScheme())||base.getHost()==null||!base.getHost().equals(host)||base.getUserInfo()!=null||(base.getPort()!=-1&&base.getPort()!=443)||base.getQuery()!=null||base.getFragment()!=null)return false;
            String basePath=base.getPath().isEmpty()?"/":base.getPath();
            return path.equals(basePath)||("/".equals(basePath)&&("/index.html".equals(path)||"/daftar-psb.html".equals(path)||"/lapor-proyek.html".equals(path)||"/daftar-psb".equals(path)||"/lapor-proyek".equals(path)));
        }catch(Exception invalid){return false;}
    }
    static boolean geolocationOrigin(String value,String endpoint) {
        try{URI uri=URI.create(value),base=URI.create(endpoint);return "https".equals(uri.getScheme())&&"https".equals(base.getScheme())&&uri.getUserInfo()==null&&base.getUserInfo()==null&&(uri.getPort()==-1||uri.getPort()==443)&&(base.getPort()==-1||base.getPort()==443)&&uri.getHost()!=null&&uri.getHost().equals(base.getHost())&&(uri.getPath().isEmpty()||"/".equals(uri.getPath()))&&uri.getQuery()==null&&uri.getFragment()==null;}
        catch(Exception invalid){return false;}
    }
}
