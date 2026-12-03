package id.gdap.woabsensi;
import java.util.UUID;
// Single-use process-local permission to start an audio service from a visible
// user gesture. No bearer or media token is placed in an Intent or preferences.
final class NativeVoicePermit {
 private static String proof="",call="",session="";private static long expiry;
 static synchronized String issue(String id,String tag,long now){proof=UUID.randomUUID().toString();call=id;session=tag;expiry=now+30000;return proof;}
 static synchronized boolean consume(String candidate,String id,String tag,long now){boolean valid=proof.equals(candidate)&&!proof.isEmpty()&&call.equals(id)&&session.equals(tag)&&now>=expiry-30000&&now<=expiry;proof="";return valid;}
 static synchronized void clear(){proof="";call="";session="";expiry=0;}
}
