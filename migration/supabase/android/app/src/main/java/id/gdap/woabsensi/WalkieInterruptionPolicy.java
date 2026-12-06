package id.gdap.woabsensi;

import java.util.HashSet;
import java.util.Set;

/** Session-local blockers. Clearing one call must not clear another blocker. */
final class WalkieInterruptionPolicy {
    static boolean healthy(boolean walkie,boolean sameSession,long sinceServer,long duration){
        return sameSession&&sinceServer>=0&&sinceServer<=25000&&duration>=0&&(walkie||duration<=7200000);
    }
    private final Set<String> calls=new HashSet<>();
    private boolean server,ended;
    private long generation;
    void call(String id,boolean active){
        if(id==null||id.isEmpty()||ended)return;
        if(active?calls.add(id):calls.remove(id))generation++;
    }
    void server(boolean active){if(!ended&&server!=active){server=active;generation++;}}
    boolean paused(){return server||!calls.isEmpty();}
    boolean onlyAudioFocus(){return !server&&calls.size()==1&&calls.contains("audio-focus");}
    long ticket(){return generation;}
    boolean canRecover(long ticket){return !ended&&!paused()&&ticket==generation;}
    void end(){ended=true;generation++;calls.clear();}
}
