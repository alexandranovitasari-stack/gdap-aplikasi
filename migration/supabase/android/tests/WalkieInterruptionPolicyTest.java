package id.gdap.woabsensi;

public final class WalkieInterruptionPolicyTest {
    private static void check(boolean ok){if(!ok)throw new AssertionError("Unexpected interruption transition");}
    public static void main(String[] args){
        check(WalkieInterruptionPolicy.healthy(true,true,1000,9000000));
        check(!WalkieInterruptionPolicy.healthy(false,true,1000,9000000));
        check(!WalkieInterruptionPolicy.healthy(true,true,25001,1000));
        check(!WalkieInterruptionPolicy.healthy(true,false,1000,1000));
        check(!WalkieInterruptionPolicy.healthy(true,true,-1,1000));
        WalkieInterruptionPolicy state=new WalkieInterruptionPolicy();
        long before=state.ticket();check(state.canRecover(before));
        state.call("ring:A",true);check(state.paused());check(!state.canRecover(before));
        state.server(true);state.call("call:A",true);state.call("ring:A",false);
        check(state.paused());state.call("call:A",false);check(state.paused());
        state.server(false);check(!state.paused());long resumed=state.ticket();check(state.canRecover(resumed));
        state.call("ring:B",true);check(!state.canRecover(resumed));
        state.call("call:B",true);state.call("ring:B",false);check(state.paused());
        state.call("unrelated",false);check(state.paused());state.call("call:B",false);check(!state.paused());
        state.call("audio-focus",true);check(state.onlyAudioFocus());state.server(true);check(!state.onlyAudioFocus());
        state.call("audio-focus",false);check(state.paused());state.server(false);check(!state.paused());
        long connected=state.ticket();state.end();check(!state.canRecover(connected));check(!state.canRecover(state.ticket()));
        state.server(false);state.call("ring:C",false);check(!state.canRecover(state.ticket()));
        System.out.println("Walkie interruption race checks passed");
    }
}
