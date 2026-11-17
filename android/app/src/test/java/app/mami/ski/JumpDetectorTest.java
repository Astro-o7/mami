package app.mami.ski;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import java.util.ArrayList;
import java.util.List;
import java.util.Random;

import org.junit.Test;

/** The same scenarios as src/lib/airtime.test.ts, for the copy that runs in the background. */
public class JumpDetectorTest {
    /** Readings at `hz` with uniform noise: pieces of [m/s², ms]. */
    private static List<Double> run(double[][] pieces, double hz, double noise, long seed) {
        JumpDetector d = new JumpDetector();
        Random r = new Random(seed);
        List<Double> out = new ArrayList<>();
        double t = 3.7, end = 0;
        for (double[] p : pieces) {
            end += p[1];
            for (; t < end; t += 1000 / hz) {
                double j = d.push(Math.max(0, p[0] + (r.nextDouble() - 0.5) * 2 * noise), t);
                if (j >= 0) out.add(j);
            }
        }
        return out;
    }

    @Test
    public void timesAJump() {
        List<Double> j = run(new double[][] {{9.8, 1000}, {0.6, 500}, {25, 50}, {9.8, 500}}, 60, 0, 1);
        assertEquals(1, j.size());
        assertTrue(Math.abs(j.get(0) - 500) < 20);
    }

    @Test
    public void timesNoisyPocketJumpsAtAnyRate() {
        for (double hz : new double[] {30, 50, 60, 100}) {
            for (double air : new double[] {250, 400, 650, 1100}) {
                for (long seed = 1; seed <= 5; seed++) {
                    List<Double> j = run(new double[][] {{9.8, 600}, {16, 120}, {2, air}, {28, 60}, {9.8, 600}}, hz, 1.2, seed);
                    assertEquals(hz + " Hz " + air + " ms", 1, j.size());
                    assertTrue(Math.abs(j.get(0) - air) <= 1000 / hz + 2);
                }
            }
        }
    }

    @Test
    public void ignoresBumpsTurnsAndRunning() {
        List<double[]> bumpy = new ArrayList<>();
        for (int i = 0; i < 100; i++) bumpy.add(new double[] {i % 2 == 1 ? 4 : 18, 40});
        assertEquals(0, run(bumpy.toArray(new double[0][]), 60, 0, 1).size());
        assertEquals(0, run(new double[][] {{14, 600}, {4.8, 260}, {15, 600}, {5, 240}, {14, 600}}, 60, 0.8, 2).size());
        List<double[]> running = new ArrayList<>();
        for (int i = 0; i < 60; i++) {
            running.add(new double[] {28, 200});
            running.add(new double[] {3, 110});
        }
        assertEquals(0, run(running.toArray(new double[0][]), 60, 1.5, 3).size());
    }

    @Test
    public void keepsOneFlightThroughAKnock() {
        List<Double> j = run(new double[][] {{9.8, 500}, {1.5, 250}, {9, 35}, {1.5, 250}, {26, 60}, {9.8, 500}}, 60, 0, 1);
        assertEquals(1, j.size());
        assertTrue(Math.abs(j.get(0) - 535) < 20);
    }
}
