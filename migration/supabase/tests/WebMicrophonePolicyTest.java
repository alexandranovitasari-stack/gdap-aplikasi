package id.gdap.woabsensi;
public class WebMicrophonePolicyTest {
    public static void main(String[] args){
        String endpoint="https://gdap-team-development.invalid/",audio="android.webkit.resource.AUDIO_CAPTURE";int checks=0;
        if(!WebNavigationPolicy.microphoneRequest(endpoint,endpoint,endpoint,new String[]{audio},true,true,true))throw new AssertionError("Trusted microphone denied");checks++;
        for(String origin:new String[]{"http://gdap-workspace.movingdrum16.chatgpt.site/","https://evil.example/","https://gdap-team-development.invalid.evil.example/","https://gdap-team-development.invalid:444/","https://user@gdap-workspace.movingdrum16.chatgpt.site/","https://gdap-team-development.invalid/path"}){if(WebNavigationPolicy.microphoneRequest(origin,endpoint,endpoint,new String[]{audio},true,true,true))throw new AssertionError("Origin accepted");checks++;}
        for(String[] resources:new String[][]{null,new String[]{},new String[]{"android.webkit.resource.VIDEO_CAPTURE"},new String[]{audio,"android.webkit.resource.VIDEO_CAPTURE"},new String[]{"future-resource"}}){if(WebNavigationPolicy.microphoneRequest(endpoint,endpoint,endpoint,resources,true,true,true))throw new AssertionError("Resource accepted");checks++;}
        for(boolean[] flags:new boolean[][]{{false,true,true},{true,false,true},{true,true,false}}){if(WebNavigationPolicy.microphoneRequest(endpoint,endpoint,endpoint,new String[]{audio},flags[0],flags[1],flags[2]))throw new AssertionError("Inactive permission accepted");checks++;}
        if(WebNavigationPolicy.microphoneRequest(endpoint,"https://evil.example/",endpoint,new String[]{audio},true,true,true))throw new AssertionError("Untrusted top frame accepted");checks++;
        System.out.println(checks+" microphone origin, resources and foreground/session policy checks passed");
    }
}
