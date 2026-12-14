package id.gdap.woabsensi;
public class NativeVoicePolicyTest {
 public static void main(String[] args){String base="https://gdap-team-development.invalid/",id="11111111-1111-4111-8111-111111111111",join="gdapmigration://voice/join?call="+id,tag="a".repeat(64);int checks=0;
  if(!id.equals(NativeVoicePolicy.joinId(join,base,base,true,true,true,true)))throw new AssertionError("valid join");checks++;
  for(String invalid:new String[]{join+"&admin=true",join+"#x",join.replace("voice/join","other/join"),join.replace("gdapmigration","https"),join.replace(id,"invalid")}){if(NativeVoicePolicy.joinId(invalid,base,base,true,true,true,true)!=null)throw new AssertionError("malformed target");checks++;}
  for(boolean[] flags:new boolean[][]{{false,true,true,true},{true,false,true,true},{true,true,false,true},{true,true,true,false}}){if(NativeVoicePolicy.joinId(join,base,base,flags[0],flags[1],flags[2],flags[3])!=null)throw new AssertionError("missing foreground/session/gesture");checks++;}
  if(NativeVoicePolicy.joinId(join,"https://evil.example/",base,true,true,true,true)!=null)throw new AssertionError("untrusted page");checks++;
  if(!NativeVoicePolicy.controls("gdapmigration://voice/controls",base,base,true,true,true,true))throw new AssertionError("controls denied");checks++;
  if(NativeVoicePolicy.controls("gdapmigration://voice/controls?end=true",base,base,true,true,true,true))throw new AssertionError("extra controls query");checks++;
  if(!NativeVoicePolicy.healthy(tag,tag,25000,3599999))throw new AssertionError("valid health");checks++;
  for(long elapsed:new long[]{-1,25001,100000}){if(NativeVoicePolicy.healthy(tag,tag,elapsed,100))throw new AssertionError("expired/invalid lease");checks++;}
  if(NativeVoicePolicy.healthy(tag,"b".repeat(64),100,100))throw new AssertionError("account switch");checks++;
  if(NativeVoicePolicy.healthy(tag,tag,100,3600000))throw new AssertionError("duration limit");checks++;
  String proof=NativeVoicePermit.issue(id,tag,1000);if(!NativeVoicePermit.consume(proof,id,tag,1001))throw new AssertionError("permit denied");checks++;
  if(NativeVoicePermit.consume(proof,id,tag,1002))throw new AssertionError("permit replay");checks++;
  proof=NativeVoicePermit.issue(id,tag,1000);if(NativeVoicePermit.consume(proof,id,tag,31001))throw new AssertionError("expired permit");checks++;
  proof=NativeVoicePermit.issue(id,tag,1000);if(NativeVoicePermit.consume(proof,id,"b".repeat(64),1001))throw new AssertionError("permit account switch");checks++;
  proof=NativeVoicePermit.issue(id,tag,1000);NativeVoicePermit.clear();if(NativeVoicePermit.consume(proof,id,tag,1001))throw new AssertionError("logout permit");checks++;
  String req="22222222-2222-4222-8222-222222222222",roomJoin="gdapmigration://voice-room/join?roomId="+id+"&requestId="+req+"&title=Koordinasi%20NOC";
  NativeVoiceRoomPolicy.JoinRequest room=NativeVoiceRoomPolicy.join(roomJoin,base,base,true,true,true,true);
  if(room==null||!id.equals(room.roomId)||!req.equals(room.requestId)||!"Koordinasi NOC".equals(room.title))throw new AssertionError("valid room join");checks++;
  if(NativeVoiceRoomPolicy.join(roomJoin,base,base,true,false,true,true)!=null)throw new AssertionError("room join requires gesture");checks++;
  if(NativeVoiceRoomPolicy.join(roomJoin+"&admin=true",base,base,true,true,true,true)!=null)throw new AssertionError("room join rejects extra input");checks++;
  if(NativeVoiceRoomPolicy.join(roomJoin,"https://evil.example/",base,true,true,true,true)!=null)throw new AssertionError("room join rejects untrusted page");checks++;
  NativeVoiceRoomPolicy.Command talk=NativeVoiceRoomPolicy.command("gdapmigration://voice-room/talk-on?roomId="+id,base,base,true,true,true,true);
  if(talk==null||!"talk-on".equals(talk.action)||!id.equals(talk.roomId))throw new AssertionError("valid PTT start");checks++;
  if(NativeVoiceRoomPolicy.command("gdapmigration://voice-room/talk-on?roomId="+id,base,base,true,false,true,true)==null)throw new AssertionError("WebView PTT navigation may lack gesture flag");checks++;
  if(NativeVoiceRoomPolicy.command("gdapmigration://voice-room/talk-off?roomId="+id,base,base,true,false,true,true)==null)throw new AssertionError("safe PTT release");checks++;
  if(NativeVoiceRoomPolicy.command("gdapmigration://voice-room/talk-on?roomId="+id+"&enabled=false",base,base,true,true,true,true)!=null)throw new AssertionError("PTT rejects extra input");checks++;
  String roomProof=NativeVoiceRoomPermit.issue(id,req,tag,1000);
  if(!NativeVoiceRoomPermit.consume(roomProof,id,req,tag,1001)||NativeVoiceRoomPermit.consume(roomProof,id,req,tag,1002))throw new AssertionError("single-use room permit");checks++;
  System.out.println(checks+" native gesture, origin, lease, account and one-use permit checks passed");
 }
}
