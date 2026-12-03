package id.gdap.woabsensi;

import java.util.Locale;

/** Matches server exclusion from employee attendance tracking; grants no API permissions. */
final class AndroidRolePolicy {
    static boolean trackingExempt(String role) {
        String normalized=role==null?"":role.trim().toUpperCase(Locale.ROOT);
        return "ADMINISTRATOR".equals(normalized)||"NOC".equals(normalized);
    }
    static boolean canTrack(String role) {
        return role!=null&&!role.trim().isEmpty()&&!trackingExempt(role);
    }
}
