package id.gdap.woabsensi;

import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

final class NativeVoiceRoomPolicy {
    static final class JoinRequest {
        final String roomId,requestId,title;
        final boolean walkie;
        JoinRequest(String roomId,String requestId,String title,boolean walkie){this.roomId=roomId;this.requestId=requestId;this.title=title;this.walkie=walkie;}
    }
    static final class Command {
        final String action,roomId,nextRequestId;
        final int seat;
        Command(String action,String roomId){this(action,roomId,"",0);}
        Command(String action,String roomId,String nextRequestId,int seat){this.action=action;this.roomId=roomId;this.nextRequestId=nextRequestId;this.seat=seat;}
    }

    private static boolean allowed(String target,String current,String endpoint,boolean mainFrame,boolean visible,boolean loggedIn) {
        return mainFrame&&visible&&loggedIn&&WebNavigationPolicy.trusted(current,endpoint);
    }

    static JoinRequest join(String target,String current,String endpoint,boolean mainFrame,boolean gesture,boolean visible,boolean loggedIn) {
        if(!gesture||!allowed(target,current,endpoint,mainFrame,visible,loggedIn))return null;
        try {
            URI uri=URI.create(target);
            if(!"gdapmigration".equals(uri.getScheme())||!"voice-room".equals(uri.getHost())||!"/join".equals(uri.getPath())||uri.getPort()!=-1||uri.getUserInfo()!=null||uri.getFragment()!=null)return null;
            Map<String,String> query=query(uri.getRawQuery());
            if(query==null||!query.containsKey("roomId")||!query.containsKey("requestId")||!query.containsKey("title")||query.size()!=(query.containsKey("mode")?4:3))return null;
            String mode=query.getOrDefault("mode","voice");
            if(!"voice".equals(mode)&&!"walkie".equals(mode))return null;
            String room=query.get("roomId"),request=query.get("requestId"),title=query.get("title");
            if(!uuid(room)||!uuid(request)||title==null||title.trim().isEmpty()||title.length()>80)return null;
            for(int i=0;i<title.length();i++)if(Character.isISOControl(title.charAt(i)))return null;
            return new JoinRequest(room,request,title,"walkie".equals(mode));
        }catch(Exception invalid){return null;}
    }

    static Command command(String target,String current,String endpoint,boolean mainFrame,boolean gesture,boolean visible,boolean loggedIn) {
        if(!allowed(target,current,endpoint,mainFrame,visible,loggedIn))return null;
        try {
            URI uri=URI.create(target);
            if(!"gdapmigration".equals(uri.getScheme())||!"voice-room".equals(uri.getHost())||uri.getPort()!=-1||uri.getUserInfo()!=null||uri.getFragment()!=null)return null;
            String action=uri.getPath();
            if("/take-seat".equals(action)||"/drop-seat".equals(action)){
                if(!gesture)return null;
                Map<String,String> values=query(uri.getRawQuery());
                boolean take="/take-seat".equals(action);
                if(values==null||values.size()!=(take?3:2)||!uuid(values.get("roomId"))||!uuid(values.get("requestId")))return null;
                int seat=take?Integer.parseInt(values.get("seat")):0;
                if(take&&(seat<1||seat>20||!Integer.toString(seat).equals(values.get("seat"))))return null;
                return new Command(action.substring(1),values.get("roomId"),values.get("requestId"),seat);
            }
            if(!"/pause-call".equals(action)&&!"/video".equals(action)&&!"/talk-on".equals(action)&&!"/talk-off".equals(action)&&!"/reseat".equals(action)&&!"/leave".equals(action)&&!"/request-seat".equals(action)&&!"/cancel-seat".equals(action))return null;
            if(("/video".equals(action)||"/talk-on".equals(action)||"/reseat".equals(action)||"/request-seat".equals(action)||"/cancel-seat".equals(action))&&!gesture)return null;
            Map<String,String> query=query(uri.getRawQuery());
            if(query==null||query.size()!=1||!query.containsKey("roomId")||!uuid(query.get("roomId")))return null;
            return new Command(action.substring(1),query.get("roomId"));
        }catch(Exception invalid){return null;}
    }

    private static Map<String,String> query(String raw) throws Exception {
        if(raw==null||raw.isEmpty())return null;
        Map<String,String> values=new HashMap<>();
        for(String part:raw.split("&",-1)){
            int equals=part.indexOf('=');
            if(equals<1)return null;
            String key=URLDecoder.decode(part.substring(0,equals),StandardCharsets.UTF_8.name());
            String value=URLDecoder.decode(part.substring(equals+1),StandardCharsets.UTF_8.name());
            if(key.isEmpty()||values.putIfAbsent(key,value)!=null)return null;
        }
        return values;
    }

    private static boolean uuid(String value) {
        try{return value!=null&&UUID.fromString(value).toString().equalsIgnoreCase(value);}
        catch(IllegalArgumentException invalid){return false;}
    }
}
