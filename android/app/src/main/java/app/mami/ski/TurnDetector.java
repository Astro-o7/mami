package app.mami.ski;

/**
 * The turn detector, line for line the same as src/lib/turns.ts (see the comments there):
 * rotation around "up" (the accelerometer averaged over 3 s) from the gyroscope, the load from
 * the strength of the acceleration. Pure Java, no Android, so it is unit-tested on its own.
 */
public final class TurnDetector {
    static final double G = 9.81;
    static final double GRAVITY_TAU = 3000;
    static final double SMOOTH_TAU = 250;
    static final double ON = 0.5;
    static final double OFF = 0.25;
    static final double MIN_MS = 350;
    static final double MAX_MS = 4000;
    static final double MIN_DEG = 20;
    static final double MAX_DEG = 300;

    private double last = -1;
    private double gx, gy, gz;
    private double w = 0;
    private double load = 1;
    private double dir = 0;
    private double t0 = 0;
    private double heading = 0;
    private double sumLoad = 0;
    private double n = 0;
    private double peak = 0;

    static double leanOf(double load) {
        return Math.atan(Math.sqrt(Math.max(0, load * load - 1))) * 180 / Math.PI;
    }

    private static double round(double x) {
        return Math.floor(x + 0.5); // JavaScript's Math.round
    }

    private double[] end(double now) {
        double ms = now - t0;
        double deg = Math.abs(heading) * 180 / Math.PI;
        double d = dir;
        double mean = n > 0 ? sumLoad / n : 1;
        double top = peak;
        dir = 0;
        if (ms < MIN_MS || ms > MAX_MS || deg < MIN_DEG || deg > MAX_DEG) return null;
        return new double[] {now, d > 0 ? 1 : -1, round(ms), round(deg), round(leanOf(mean) * 10) / 10, round(top * 100) / 100};
    }

    /**
     * One reading: time (ms), acceleration including gravity (m/s²) and rotation rate (rad/s).
     * Returns {end time, dir (1 left, -1 right), ms, degrees, lean, peak load} when a turn ends.
     */
    public double[] push(double t, double ax, double ay, double az, double wx, double wy, double wz) {
        if (last < 0) {
            last = t;
            gx = ax;
            gy = ay;
            gz = az;
            return null;
        }
        double dt = Math.min(200, Math.max(0, t - last));
        last = t;
        if (dt == 0) return null;
        double kg = dt / (GRAVITY_TAU + dt);
        gx += (ax - gx) * kg;
        gy += (ay - gy) * kg;
        gz += (az - gz) * kg;
        double gn = Math.sqrt(gx * gx + gy * gy + gz * gz);
        if (gn < 1) return null;
        double ks = dt / (SMOOTH_TAU + dt);
        w += ((wx * gx + wy * gy + wz * gz) / gn - w) * ks;
        load += (Math.sqrt(ax * ax + ay * ay + az * az) / G - load) * ks;

        double[] out = null;
        if (dir != 0 && (Math.abs(w) < OFF || Math.signum(w) != dir)) out = end(t);
        if (dir == 0 && Math.abs(w) >= ON) {
            dir = Math.signum(w);
            t0 = t;
            heading = 0;
            sumLoad = 0;
            n = 0;
            peak = 0;
        }
        if (dir != 0) {
            heading += w * dt / 1000;
            sumLoad += load;
            n++;
            if (load > peak) peak = load;
            if (t - t0 > MAX_MS + 1000) dir = 0;
        }
        return out;
    }
}
