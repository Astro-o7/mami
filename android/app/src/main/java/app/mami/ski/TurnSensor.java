package app.mami.ski;

import android.content.Context;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.SystemClock;

import org.json.JSONArray;

import java.io.File;
import java.io.FileWriter;
import java.util.ArrayDeque;

/**
 * Turn analysis through the ski day: accelerometer and gyroscope at 25 Hz, handed over in 10 s
 * batches (turns are slow next to jumps, so a low rate is enough and cheap). The two sensors'
 * batches arrive separately, so readings are lined up by their own timestamps before they go
 * into the detector. Each turn goes into a journal the app reads, like the jumps:
 * [end time (epoch ms), dir, ms, degrees, lean, peak load].
 */
final class TurnSensor implements SensorEventListener {
    private static TurnSensor running;
    private static final Object LOCK = new Object();
    private static final int MAX_QUEUE = 2000;

    private final Context app;
    private final SensorManager sm;
    private final HandlerThread thread = new HandlerThread("mami-turns");
    private final TurnDetector detector = new TurnDetector();
    /** readings waiting for the other sensor: {t, x, y, z} */
    private final ArrayDeque<double[]> acc = new ArrayDeque<>();
    private final ArrayDeque<double[]> gyro = new ArrayDeque<>();

    private TurnSensor(Context app) {
        this.app = app;
        this.sm = (SensorManager) app.getSystemService(Context.SENSOR_SERVICE);
    }

    static File journal(Context ctx) {
        return new File(ctx.getApplicationContext().getFilesDir(), "turns.jsonl");
    }

    /** Starts listening; false when the phone lacks an accelerometer or a gyroscope. */
    static boolean start(Context ctx) {
        synchronized (LOCK) {
            if (running != null) return true;
            TurnSensor s = new TurnSensor(ctx.getApplicationContext());
            Sensor a = s.sm == null ? null : s.sm.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
            Sensor g = s.sm == null ? null : s.sm.getDefaultSensor(Sensor.TYPE_GYROSCOPE);
            if (a == null || g == null) return false;
            s.thread.start();
            Handler h = new Handler(s.thread.getLooper());
            s.sm.registerListener(s, a, 40_000, 10_000_000, h);
            s.sm.registerListener(s, g, 40_000, 10_000_000, h);
            running = s;
            return true;
        }
    }

    static void flush() {
        synchronized (LOCK) {
            if (running != null) running.sm.flush(running);
        }
    }

    static void stop() {
        synchronized (LOCK) {
            if (running == null) return;
            running.sm.unregisterListener(running);
            running.thread.quitSafely();
            running = null;
        }
    }

    static boolean isRunning() {
        synchronized (LOCK) {
            return running != null;
        }
    }

    @Override
    public void onSensorChanged(SensorEvent e) {
        double[] r = {e.timestamp / 1e6, e.values[0], e.values[1], e.values[2]};
        ArrayDeque<double[]> q = e.sensor.getType() == Sensor.TYPE_GYROSCOPE ? gyro : acc;
        q.addLast(r);
        if (q.size() > MAX_QUEUE) q.removeFirst(); // the other sensor went quiet
        drainQueues();
    }

    /** Feeds every accelerometer reading the gyroscope has caught up with, rotation interpolated. */
    private void drainQueues() {
        while (!acc.isEmpty() && gyro.size() >= 2 && gyro.peekLast()[0] >= acc.peekFirst()[0]) {
            double[] a = acc.removeFirst();
            // the gyroscope readings just before and just after this moment
            double[] p = gyro.pollFirst();
            while (!gyro.isEmpty() && gyro.peekFirst()[0] <= a[0]) p = gyro.pollFirst();
            double[] q = gyro.isEmpty() ? p : gyro.peekFirst();
            gyro.addFirst(p); // still needed for the next accelerometer reading
            double k = q[0] > p[0] ? Math.max(0, Math.min(1, (a[0] - p[0]) / (q[0] - p[0]))) : 0;
            double[] turn = detector.push(a[0], a[1], a[2], a[3], p[1] + (q[1] - p[1]) * k, p[2] + (q[2] - p[2]) * k, p[3] + (q[3] - p[3]) * k);
            if (turn != null) write(turn);
        }
    }

    private void write(double[] turn) {
        // from the sensor clock to wall-clock time, for lining up with the GPS track
        long end = System.currentTimeMillis() - Math.round(SystemClock.elapsedRealtimeNanos() / 1e6 - turn[0]);
        try {
            JSONArray j = new JSONArray();
            j.put(end);
            for (int i = 1; i < turn.length; i++) j.put(turn[i]);
            synchronized (LOCK) {
                try (FileWriter w = new FileWriter(journal(app), true)) {
                    w.write(j.toString());
                    w.write('\n');
                }
            }
        } catch (Exception ignored) {
        }
    }

    @Override
    public void onAccuracyChanged(Sensor sensor, int accuracy) {
    }

    /** Every turn since the last call, oldest first; empties the journal. */
    static JSONArray drain(Context ctx) {
        JSONArray out = new JSONArray();
        File f = journal(ctx);
        synchronized (LOCK) {
            if (!f.exists()) return out;
            try (java.io.BufferedReader r = new java.io.BufferedReader(new java.io.FileReader(f))) {
                String line;
                while ((line = r.readLine()) != null) {
                    try {
                        out.put(new JSONArray(line));
                    } catch (Exception ignored) {
                    }
                }
            } catch (Exception ignored) {
            }
            f.delete();
        }
        return out;
    }
}
