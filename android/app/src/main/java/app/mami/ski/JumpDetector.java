package app.mami.ski;

/**
 * The jump detector, line for line the same as src/lib/airtime.ts (see the comments there):
 * a median of three, two thresholds, a flight that must read weightless on average, mid-air
 * knocks ignored, take-off and landing timed between readings. Pure Java, no Android, so it
 * is unit-tested on its own (JumpDetectorTest) with the same scenarios as the TypeScript one.
 */
public final class JumpDetector {
    public static final double FREE_FALL = 4.5;
    static final double GROUND = 6.5;
    static final double IMPACT = 13;
    static final double KNOCK_MS = 70;
    static final double UNSURE_MS = 220;
    static final double MAX_MEAN = 3.8;
    static final double MIN_MS = 160;
    static final double MAX_MS = 3000;
    static final double REFRACTORY_MS = 1000;

    private final double[] bt = new double[3];
    private final double[] bg = new double[3];
    private int bn = 0;
    private boolean hasPrev = false;
    private double prevT, prevG;
    private boolean flying = false;
    private double t0;
    private boolean hasEnd = false;
    private double tEnd;
    private double sum, cnt, pSum, pCnt;
    private double dt = 17;
    private double lastRaw = 0;
    private boolean hasImpact = false;
    private double impact;
    private double lastLanding = Double.NEGATIVE_INFINITY;
    /** sensor time of the last landing */
    public double landedAt = 0;

    private static double cross(double at, double ag, double bt, double bg, double level) {
        if (Math.abs(bg - ag) > 6) return (at + bt) / 2;
        return ag == bg ? bt : at + ((level - ag) / (bg - ag)) * (bt - at);
    }

    private double finish(double median) {
        double end = hasImpact && impact >= median - 1 && impact - median <= 120 ? impact : median;
        hasImpact = false;
        double ms = end - t0;
        double mean = sum / cnt;
        flying = false;
        hasEnd = false;
        if (ms >= Math.max(MIN_MS - dt / 2, 120) && ms <= MAX_MS && mean <= MAX_MEAN && end - lastLanding > REFRACTORY_MS) {
            lastLanding = end;
            landedAt = end;
            return Math.round(ms);
        }
        return -1;
    }

    /**
     * Feed one reading: the strength of the acceleration (m/s²) and its time (ms).
     * Returns the airtime in ms when a jump has just landed, otherwise -1.
     */
    public double push(double gRaw, double now) {
        if (bn < 3) {
            bt[bn] = now;
            bg[bn] = gRaw;
            bn++;
        } else {
            bt[0] = bt[1]; bg[0] = bg[1];
            bt[1] = bt[2]; bg[1] = bg[2];
            bt[2] = now; bg[2] = gRaw;
        }
        if (lastRaw != 0 && now > lastRaw) dt = Math.min(100, dt * 0.9 + (now - lastRaw) * 0.1);
        lastRaw = now;
        if (flying && !hasImpact && gRaw >= GROUND && bn >= 2 && bg[bn - 2] < GROUND) {
            hasImpact = true;
            impact = (bt[bn - 2] + now) / 2;
        }
        if (bn < 3) return -1;
        double a = bg[0], b = bg[1], c = bg[2];
        double g = Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));
        double curT = bt[1];
        if (!hasPrev) {
            hasPrev = true;
            prevT = curT;
            prevG = g;
            return -1;
        }
        double lastT = prevT, lastG = prevG;
        prevT = curT;
        prevG = g;

        if (!flying) {
            if (g < FREE_FALL) {
                flying = true;
                t0 = lastG >= FREE_FALL ? cross(lastT, lastG, curT, g, FREE_FALL) : curT;
                hasEnd = false;
                sum = g;
                cnt = 1;
                pSum = 0;
                pCnt = 0;
                hasImpact = false;
            }
            return -1;
        }
        if (g < FREE_FALL) {
            sum += pSum + g;
            cnt += pCnt + 1;
            pSum = 0;
            pCnt = 0;
            hasEnd = false;
            hasImpact = false;
            if (curT - t0 > MAX_MS + 500) flying = false;
            return -1;
        }
        if (!hasEnd) {
            hasEnd = true;
            tEnd = lastG < FREE_FALL ? cross(lastT, lastG, curT, g, FREE_FALL) : curT;
        }
        pSum += g;
        pCnt++;
        boolean landed = g >= IMPACT || (g >= GROUND && curT - tEnd >= KNOCK_MS) || curT - tEnd >= UNSURE_MS;
        if (!landed) return -1;
        return finish(tEnd);
    }
}
