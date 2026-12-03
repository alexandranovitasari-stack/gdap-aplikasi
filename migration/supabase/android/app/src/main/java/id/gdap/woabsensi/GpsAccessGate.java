package id.gdap.woabsensi;

final class GpsAccessGate {
    static boolean allowed(boolean noc, boolean consent, boolean locationPermission, boolean notificationPermission,
                           boolean locationEnabled, boolean stoppedByUser, boolean sameSession, long readyAt, long now) {
        return noc || (consent && locationPermission && notificationPermission && locationEnabled && !stoppedByUser
            && sameSession && readyAt > 0 && now >= readyAt && now - readyAt < 5000);
    }
}
