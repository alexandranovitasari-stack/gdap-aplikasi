package id.gdap.woabsensi;
public class CallPushPolicyTest{
 public static void main(String[] args){String id="11111111-1111-4111-8111-111111111111",tag="a".repeat(64);long now=1795915200000L;int checks=0;
  for(String event:new String[]{"ring","clear"}){if(!CallPushPolicy.accept(id,event,tag,tag,now+45000,now,true))throw new AssertionError("Valid call rejected");checks++;}
  for(long expiry:new long[]{0,now-1,now,now+90001}){if(CallPushPolicy.accept(id,"ring",tag,tag,expiry,now,true))throw new AssertionError("Invalid expiry accepted");checks++;}
  if(CallPushPolicy.accept(id,"ring",tag,"b".repeat(64),now+45000,now,true))throw new AssertionError("Account switch accepted");checks++;
  if(CallPushPolicy.accept(id,"ring",tag,tag,now+45000,now,false))throw new AssertionError("Logout accepted");checks++;
  for(String wrong:new String[]{"","bad","javascript:alert(1)"}){if(CallPushPolicy.mayOpen(wrong,tag,tag,now+45000,now))throw new AssertionError("Bad id accepted");checks++;}
  if(CallPushPolicy.accept(id,"accept",tag,tag,now+45000,now,true))throw new AssertionError("Arbitrary push command accepted");checks++;
  if(CallPushPolicy.accept(id,"ring","wrong","wrong",now+45000,now,true))throw new AssertionError("Bad session tag accepted");checks++;
  System.out.println(checks+" incoming-call deadline/account/intent policy checks passed");
 }
}
