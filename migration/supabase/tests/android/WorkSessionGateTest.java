package id.gdap.woabsensi;

/** Offline/reconnect authorization boundaries without Android framework dependencies. */
public final class WorkSessionGateTest {
    private static int checks;
    private static void check(boolean ok) {
        if (!ok) throw new AssertionError("Work lease check " + (checks + 1));
        checks++;
    }
    public static void main(String[] args) {
        WorkSessionGate gate = new WorkSessionGate();
        check(!gate.active(1000));
        gate.update(true, "shift-1", 1700000000000L, 45000, 1000, 1100);
        check(gate.active(45999));
        check(!gate.active(46000)); // No indefinite authorization while offline.
        gate.update(true, "shift-1", 1700000000000L, 45000, 1000, 46000);
        check(!gate.active(46000)); // A delayed response cannot restart an expired lease.
        gate.update(true, "shift-1", 1700000000000L, 45000, 70000, 70100);
        check(gate.active(70100)); // Fresh server status restores the same open shift.
        check(gate.startedAt() == 1700000000000L);
        gate.update(false, "shift-1", 1700000000000L, 45000, 71000, 71100);
        check(!gate.active(71100)); // Checkout never resumes sensors.
        check(gate.shift().isEmpty());
        gate.update(true, "shift-2", 1700000100000L, 90000, 80000, 80100);
        check(gate.active(124999));
        check(!gate.active(125000)); // Clamp overlong server lease to 45 seconds.
        gate.clear();
        check(gate.startedAt() == 0 && gate.shift().isEmpty());
        gate.update(true, "shift-2", 1700000100000L, 45000, 100000, 99999);
        check(!gate.active(99999)); // Inconsistent monotonic timestamps fail closed.
        gate.update(true, "shift-2", 1700000100000L, 5000, 100000, 100100);
        check(gate.active(104999) && !gate.active(105000));
        System.out.println("PASS: " + checks + " offline/reconnect work lease checks");
    }
}
