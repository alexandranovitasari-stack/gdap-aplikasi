package id.gdap.woabsensi;

/** Attendance authorization expires using a monotonic clock, including offline. */
final class WorkSessionGate {
    private long expires, startedAt;
    private String shift = "";
    synchronized void update(boolean working, String key, long start, long leaseMs, long requestedAt, long now) {
        clear();
        if (!working || key == null || key.isEmpty() || start <= 0 || leaseMs <= 0 || requestedAt > now) return;
        long deadline = requestedAt + Math.min(45000,leaseMs);
        if (deadline <= now) return;
        expires = deadline; startedAt = start; shift = key;
    }
    synchronized boolean active(long now) { return !shift.isEmpty() && now < expires; }
    synchronized String shift() { return shift; }
    synchronized long startedAt() { return startedAt; }
    synchronized void clear() { expires = 0; startedAt = 0; shift = ""; }
}
