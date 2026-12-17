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

/**
 * Jump detection: the accelerometer at 100 Hz (an airtime to about a hundredth of a second),
 * delivered in batches, through the same detector the app uses. Runs only on the Speeltuin
 * during a recorded ski day, so the faster rate costs next to nothing. Each jump goes into a small journal file the
 * app reads when it wakes up, like the GPS fixes: [landing time (epoch ms), airtime (ms)].
 */
final class JumpSensor implements SensorEventListener {
    private static JumpSensor running;
    private static final Object LOCK = new Object();

    private final Context app;
    private final SensorManager sm;
    private final HandlerThread thread = new HandlerThread("mami-jumps");
    private final JumpDetector detector = new JumpDetector();

    private JumpSensor(Context app) {
        this.app = app;
        this.sm = (SensorManager) app.getSystemService(Context.SENSOR_SERVICE);
    }

    static File journal(Context ctx) {
        return new File(ctx.getApplicationContext().getFilesDir(), "jumps.jsonl");
    }

    /** Starts listening; false when the phone has no accelerometer. */
    static boolean start(Context ctx) {
        synchronized (LOCK) {
            if (running != null) return true;
            JumpSensor s = new JumpSensor(ctx.getApplicationContext());
            Sensor acc = s.sm == null ? null : s.sm.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
            if (acc == null) return false;
            s.thread.start();
            // 100 Hz with readings handed over in 10 s batches: every reading keeps its own timestamp, so the
            // airtime is just as exact, but the processor wakes far less often (below 200 Hz, so no extra permission)
            s.sm.registerListener(s, acc, 10_000, 10_000_000, new Handler(s.thread.getLooper()));
            running = s;
            return true;
        }
    }

    /** Hands over the readings still waiting in the sensor's batch (before the last drain of the day). */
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
        float x = e.values[0], y = e.values[1], z = e.values[2];
        double g = Math.sqrt(x * x + y * y + z * z);
        double t = e.timestamp / 1e6; // ms on the sensor clock (elapsed realtime)
        double air = detector.push(g, t);
        if (air < 0) return;
        // from the sensor clock to wall-clock time, for lining up with the GPS track
        long landed = System.currentTimeMillis() - Math.round(SystemClock.elapsedRealtimeNanos() / 1e6 - detector.landedAt);
        try {
            JSONArray a = new JSONArray();
            a.put(landed);
            a.put((long) air);
            synchronized (LOCK) {
                try (FileWriter w = new FileWriter(journal(app), true)) {
                    w.write(a.toString());
                    w.write('\n');
                }
            }
        } catch (Exception ignored) {
        }
    }

    @Override
    public void onAccuracyChanged(Sensor sensor, int accuracy) {
    }

    /** Every jump since the last call, oldest first; empties the journal. */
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
