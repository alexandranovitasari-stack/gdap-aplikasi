package id.gdap.woabsensi;

// Plain JVM checks: no device, account, microphone or network access.
public final class NativeVoiceRoomPolicyTest {
    private static int checks;
    private static void check(boolean value) { checks++;if(!value)throw new AssertionError("Policy check "+checks); }
    public static void main(String[] args) {
        String endpoint="https://gdap-team-development.invalid/";
        String room="11111111-1111-4111-8111-111111111111";
        for(String action:new String[]{"request-seat","cancel-seat"}) {
            String uri="gdapmigration://voice-room/"+action+"?roomId="+room;
            check(NativeVoiceRoomPolicy.command(uri,endpoint,endpoint,true,true,true,true)!=null);
            check(NativeVoiceRoomPolicy.command(uri,endpoint,endpoint,true,false,true,true)==null);
            check(NativeVoiceRoomPolicy.command(uri,"https://evil.example/",endpoint,true,true,true,true)==null);
            check(NativeVoiceRoomPolicy.command(uri,endpoint,endpoint,true,true,false,true)==null);
            check(NativeVoiceRoomPolicy.command(uri,endpoint,endpoint,true,true,true,false)==null);
            check(NativeVoiceRoomPolicy.command(uri,endpoint,endpoint,false,true,true,true)==null);
            check(NativeVoiceRoomPolicy.command(uri+"&roomId="+room,endpoint,endpoint,true,true,true,true)==null);
        }
        check(NativeVoiceRoomPolicy.command("gdapmigration://voice-room/talk-off?roomId="+room,endpoint,endpoint,true,false,true,true)!=null);
        check(NativeVoiceRoomPolicy.command("gdapmigration://voice-room/talk-on?roomId="+room,endpoint,endpoint,true,false,true,true)!=null);
        check(NativeVoiceRoomPolicy.command("gdapmigration://voice-room/talk-on?roomId="+room,"https://evil.example/",endpoint,true,false,true,true)==null);
        check(NativeVoiceRoomPolicy.command("gdapmigration://voice-room/talk-on?roomId="+room,endpoint,endpoint,false,false,true,true)==null);
        check(NativeVoiceRoomPolicy.command("gdapmigration://voice-room/talk-on?roomId="+room,endpoint,endpoint,true,false,false,true)==null);
        check(NativeVoiceRoomPolicy.command("gdapmigration://voice-room/talk-on?roomId="+room,endpoint,endpoint,true,false,true,false)==null);
        check(NativeVoiceRoomPolicy.command("gdapmigration://voice-room/talk-on?roomId="+room+"&roomId="+room,endpoint,endpoint,true,false,true,true)==null);
        check(NativeVoiceRoomPolicy.command("gdapmigration://voice-room/pause-call?roomId="+room,endpoint,endpoint,true,false,true,true)!=null);
        check(NativeVoiceRoomPolicy.command("gdapmigration://voice-room/pause-call?roomId="+room,"https://evil.example/",endpoint,true,false,true,true)==null);
        check(NativeVoiceRoomPolicy.command("gdapmigration://voice-room/leave?roomId="+room,endpoint,endpoint,true,false,true,true)!=null);
        String permit=NativeVoiceRoomPermit.issue(room,"request","owner",1000);
        check(!NativeVoiceRoomPermit.consume(permit,room,"request","other-account",1001));
        check(!NativeVoiceRoomPermit.consume(permit,room,"request","owner",1001));
        permit=NativeVoiceRoomPermit.issue(room,"request","owner",1000);
        check(NativeVoiceRoomPermit.consume(permit,room,"request","owner",1001));
        check(!NativeVoiceRoomPermit.consume(permit,room,"request","owner",1002));
        permit=NativeVoiceRoomPermit.issue(room,"request","owner",1000);
        check(!NativeVoiceRoomPermit.consume(permit,room,"request","owner",31001));
        String next="22222222-2222-4222-8222-222222222222";
        for(String action:new String[]{"take-seat","drop-seat"}) {
            String uri="gdapmigration://voice-room/"+action+"?roomId="+room+"&requestId="+next+(action.equals("take-seat")?"&seat=2":"");
            NativeVoiceRoomPolicy.Command command=NativeVoiceRoomPolicy.command(uri,endpoint,endpoint,true,true,true,true);
            check(command!=null&&command.nextRequestId.equals(next)&&command.seat==(action.equals("take-seat")?2:0));
            check(NativeVoiceRoomPolicy.command(uri,endpoint,endpoint,true,false,true,true)==null);
            check(NativeVoiceRoomPolicy.command(uri,"https://evil.example/",endpoint,true,true,true,true)==null);
            check(NativeVoiceRoomPolicy.command(uri+"&subject=forged",endpoint,endpoint,true,true,true,true)==null);
        }
        String invalid="gdapmigration://voice-room/take-seat?roomId="+room+"&requestId="+next+"&seat=";
        for(String seat:new String[]{"0","21","01","2.5","abc"})check(NativeVoiceRoomPolicy.command(invalid+seat,endpoint,endpoint,true,true,true,true)==null);
        String video="gdapmigration://voice-room/video?roomId="+room;
        check(NativeVoiceRoomPolicy.command(video,endpoint,endpoint,true,true,true,true)!=null);
        check(NativeVoiceRoomPolicy.command(video,endpoint,endpoint,true,false,true,true)==null);
        check(NativeVoiceRoomPolicy.command(video,"https://evil.example/",endpoint,true,true,true,true)==null);
        check(NativeVoiceRoomPolicy.command(video,endpoint,endpoint,true,true,false,true)==null);
        check(NativeVoiceRoomPolicy.command(video+"&camera=true",endpoint,endpoint,true,true,true,true)==null);
        System.out.println("PASS: "+checks+" native room authorization checks");
    }
}
