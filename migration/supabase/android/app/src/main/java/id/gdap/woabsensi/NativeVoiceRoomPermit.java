package id.gdap.woabsensi;

import java.util.UUID;

final class NativeVoiceRoomPermit {
    private static String proof="",room="",request="",session="";
    private static long expiry;

    static synchronized String issue(String roomId,String requestId,String tag,long now) {
        proof=UUID.randomUUID().toString();room=roomId;request=requestId;session=tag;expiry=now+30000;return proof;
    }

    static synchronized boolean consume(String candidate,String roomId,String requestId,String tag,long now) {
        boolean valid=proof.equals(candidate)&&!proof.isEmpty()&&room.equals(roomId)&&request.equals(requestId)&&session.equals(tag)&&now>=expiry-30000&&now<=expiry;
        clear();return valid;
    }

    static synchronized void clear() {proof="";room="";request="";session="";expiry=0;}
}
