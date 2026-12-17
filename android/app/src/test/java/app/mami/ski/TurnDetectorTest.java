package app.mami.ski;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import java.util.ArrayList;
import java.util.List;
import java.util.Random;

import org.junit.Test;

/** The same scenarios as src/lib/turns.test.ts, for the copy that runs in the background. */
public class TurnDetectorTest {
    /** A skier at v m/s turning at peak*sin(2πt/period) rad/s, phone tilted in the pocket, 25 Hz. */
    private static List<double[]> ski(double secs, double v, double period, double peak, long seed) {
        TurnDetector d = new TurnDetector();
        Random r = new Random(seed);
        double tilt = r.nextDouble() * 3;
        double uy = Math.sin(tilt), uz = Math.cos(tilt);
        List<double[]> out = new ArrayList<>();
        for (double t = 0; t < secs * 1000; t += 40) {
            double w = period > 0 ? Math.sin(2 * Math.PI * t / 1000 / period) * peak : 0;
            double lat = v * w; // sideways force, along x
            double[] turn = d.push(t, lat + n(r, 1.2), 9.81 * uy + n(r, 1.2), 9.81 * uz + n(r, 1.2), n(r, 0.3), w * uy + n(r, 0.3), w * uz + n(r, 0.3));
            if (turn != null) out.add(turn);
        }
        return out;
    }

    private static double n(Random r, double a) {
        return (r.nextDouble() - 0.5) * 2 * a;
    }

    @Test
    public void countsLinkedTurns() {
        for (long seed = 1; seed <= 10; seed++) {
            List<double[]> t = ski(30, 12, 2.4, 1.4, seed);
            assertTrue("seed " + seed + ": " + t.size(), t.size() >= 23 && t.size() <= 25);
            assertEquals(1, t.get(0)[1], 0);
            for (int i = 1; i < t.size(); i++) assertEquals(-t.get(i - 1)[1], t.get(i)[1], 0);
        }
    }

    @Test
    public void harderTurnsLeanFurther() {
        double soft = 0, hard = 0;
        for (double[] x : ski(30, 12, 2.4, 0.8, 3)) soft += x[4];
        for (double[] x : ski(30, 12, 2.4, 1.6, 3)) hard += x[4];
        assertTrue(hard / 24 > soft / 24 + 10);
    }

    @Test
    public void nothingWhenSchussing() {
        for (long seed = 1; seed <= 10; seed++) assertEquals(0, ski(60, 15, 0, 0, seed).size());
    }

    @Test
    public void leanFromLoad() {
        assertEquals(45, TurnDetector.leanOf(Math.sqrt(2)), 1e-9);
        assertEquals(60, TurnDetector.leanOf(2), 1e-9);
    }
}
