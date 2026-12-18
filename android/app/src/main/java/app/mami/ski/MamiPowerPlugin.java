package app.mami.ski;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.Manifest;
import android.location.Location;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import android.speech.tts.TextToSpeech;

import androidx.core.content.ContextCompat;
import androidx.localbroadcastmanager.content.LocalBroadcastManager;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileReader;
import java.io.FileWriter;
import java.util.Locale;

/**
 * What the web layer cannot do for itself on Android:
 *  - a journal of every GPS fix, written here, so nothing is lost when the phone throttles the
 *    web view with the screen off (the app replays it when it wakes up);
 *  - the "recording" notification with a Stop button (it replaces the location service's own);
 *  - the battery optimisation checks and the notification permission.
 */
@CapacitorPlugin(
        name = "MamiPower",
        permissions = {
                @Permission(strings = {"android.permission.POST_NOTIFICATIONS"}, alias = "notifications")
        }
)
public class MamiPowerPlugin extends Plugin {
    // the location service's notification channel and id: same id means we replace its notification
    static final String CHANNEL = "com.equimaps.capacitor_background_geolocation";
    static final int NOTIFICATION_ID = 28351;
    static final int SAVER_ID = 28352;
    static final String TIPS_CHANNEL = "mami-tips";
    static final String ACTION_STOP = "app.mami.ski.STOP";
    private static final String FIXES = "com.equimaps.capacitor_background_geolocation.broadcast";
    private static final Object LOCK = new Object();
    private static boolean receiving = false;

    static volatile MamiPowerPlugin instance;
    /** when the Stop button was pressed, 0 when it was not (epoch ms) */
    static volatile long stopAt = 0;

    private static File journal(Context ctx) {
        return new File(ctx.getApplicationContext().getFilesDir(), "fixes.jsonl");
    }

    private static File batteryJournal(Context ctx) {
        return new File(ctx.getApplicationContext().getFilesDir(), "battery.jsonl");
    }

    private static int lastLevel = -1;
    private static boolean lastCharging = false;
    private static long lastBatteryCheck = 0;

    /**
     * The battery level while Mami measures, so the day can say how much tracking really cost.
     * Checked at most once a minute, written only when the percentage or charging changes
     * (about one line per percent: some 40 a day).
     */
    private static void sampleBattery(Context app, long t) {
        if (t - lastBatteryCheck < 60_000) return;
        lastBatteryCheck = t;
        BatteryManager bm = (BatteryManager) app.getSystemService(Context.BATTERY_SERVICE);
        if (bm == null) return;
        int level = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY);
        boolean charging = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && bm.isCharging();
        if (level <= 0 || level > 100 || (level == lastLevel && charging == lastCharging)) return;
        lastLevel = level;
        lastCharging = charging;
        synchronized (LOCK) {
            try (FileWriter w = new FileWriter(batteryJournal(app), true)) {
                w.write("[" + t + "," + level + "," + (charging ? 1 : 0) + "]\n");
            } catch (Exception ignored) {
            }
        }
    }

    /** Battery levels written since the last call: [[time (epoch ms), percent, charging 0/1], …]. */
    @PluginMethod
    public void drainBattery(PluginCall call) {
        JSArray out = new JSArray();
        File f = batteryJournal(getContext());
        synchronized (LOCK) {
            if (f.exists()) {
                try (BufferedReader r = new BufferedReader(new FileReader(f))) {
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
        }
        JSObject res = new JSObject();
        res.put("samples", out);
        call.resolve(res);
    }

    @Override
    public void load() {
        instance = this;
        final Context app = getContext().getApplicationContext();
        if (receiving) return;
        receiving = true;
        LocalBroadcastManager.getInstance(app).registerReceiver(new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                Location l = intent.getParcelableExtra("location");
                if (l != null) append(app, l);
            }
        }, new IntentFilter(FIXES));
    }

    private static void append(Context app, Location l) {
        try {
            JSONArray a = new JSONArray();
            a.put(l.getTime());
            a.put(l.getLatitude());
            a.put(l.getLongitude());
            a.put(l.hasAccuracy() ? (Object) Double.valueOf(l.getAccuracy()) : JSONObject.NULL);
            a.put(l.hasAltitude() ? (Object) Double.valueOf(l.getAltitude()) : JSONObject.NULL);
            a.put(l.hasSpeed() ? (Object) Double.valueOf(l.getSpeed()) : JSONObject.NULL);
            a.put(l.hasBearing() ? (Object) Double.valueOf(l.getBearing()) : JSONObject.NULL);
            // how far the speed may be off (Android 8+): a top speed only from fixes the phone trusts
            a.put(Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && l.hasSpeed() && l.hasSpeedAccuracy() ? (Object) Double.valueOf(l.getSpeedAccuracyMetersPerSecond()) : JSONObject.NULL);
            File f = journal(app);
            synchronized (LOCK) {
                if (f.length() > 8_000_000) f.delete(); // about two days of fixes: something is wrong, start over
                try (FileWriter w = new FileWriter(f, true)) {
                    w.write(a.toString());
                    w.write('\n');
                }
            }
            sampleBattery(app, l.getTime());
        } catch (Exception ignored) {
        }
    }

    /** Every fix since the last call (oldest first) and when Stop was pressed. Empties the journal. */
    @PluginMethod
    public void drain(PluginCall call) {
        JSArray out = new JSArray();
        File f = journal(getContext());
        synchronized (LOCK) {
            if (f.exists()) {
                try (BufferedReader r = new BufferedReader(new FileReader(f))) {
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
        }
        JSObject res = new JSObject();
        res.put("fixes", out);
        res.put("stopAt", stopAt);
        stopAt = 0;
        call.resolve(res);
    }

    /** All-day jump detection, while a ski day is recorded. */
    @PluginMethod
    public void startJumps(PluginCall call) {
        JSObject res = new JSObject();
        res.put("ok", JumpSensor.start(getContext()));
        call.resolve(res);
    }

    @PluginMethod
    public void stopJumps(PluginCall call) {
        JumpSensor.stop();
        call.resolve();
    }

    /** Every jump since the last call: [[landing time (epoch ms), airtime (ms)], …]. */
    @PluginMethod
    public void drainJumps(PluginCall call) {
        if (Boolean.TRUE.equals(call.getBoolean("flush", false)) && JumpSensor.isRunning()) {
            // the end of the day: first the readings still in the sensor's 10 s batch
            JumpSensor.flush();
            try {
                Thread.sleep(400);
            } catch (InterruptedException ignored) {
            }
        }
        JSObject res = new JSObject();
        res.put("jumps", JumpSensor.drain(getContext()));
        res.put("running", JumpSensor.isRunning());
        call.resolve(res);
    }

    // ---- the voice coach: Android's own text-to-speech, also with the screen off ----
    private TextToSpeech tts;
    private boolean ttsReady;
    private String[] ttsPending;

    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text", "");
        String lang = call.getString("lang", "nl");
        if (tts == null) {
            ttsPending = new String[] {text, lang};
            tts = new TextToSpeech(getContext().getApplicationContext(), status -> {
                ttsReady = status == TextToSpeech.SUCCESS;
                if (ttsReady && ttsPending != null) say(ttsPending[0], ttsPending[1]);
                ttsPending = null;
            });
        } else if (ttsReady) say(text, lang);
        else ttsPending = new String[] {text, lang};
        call.resolve();
    }

    private void say(String text, String lang) {
        tts.setLanguage(new Locale(lang));
        tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "mami");
    }

    /** Turn analysis through the recorded ski day (accelerometer and gyroscope, 25 Hz). */
    @PluginMethod
    public void startTurns(PluginCall call) {
        JSObject res = new JSObject();
        res.put("ok", TurnSensor.start(getContext()));
        call.resolve(res);
    }

    @PluginMethod
    public void stopTurns(PluginCall call) {
        TurnSensor.stop();
        call.resolve();
    }

    /** Every turn since the last call: [[end (epoch ms), dir, ms, degrees, lean, peak], …]. */
    @PluginMethod
    public void drainTurns(PluginCall call) {
        if (Boolean.TRUE.equals(call.getBoolean("flush", false)) && TurnSensor.isRunning()) {
            TurnSensor.flush();
            try {
                Thread.sleep(400);
            } catch (InterruptedException ignored) {
            }
        }
        JSObject res = new JSObject();
        res.put("turns", TurnSensor.drain(getContext()));
        res.put("impacts", TurnSensor.drainImpacts(getContext()));
        res.put("running", TurnSensor.isRunning());
        call.resolve(res);
    }

    void fireStop() {
        notifyListeners("stop", new JSObject());
    }

    /** Shows (or updates) the recording notification: a running clock, a line of text and Stop. */
    @PluginMethod
    public void track(PluginCall call) {
        Context ctx = getContext();
        String title = call.getString("title", "Mami");
        String text = call.getString("text", "");
        String stop = call.getString("stop", "Stop");
        long since = call.getLong("since", System.currentTimeMillis());

        Intent launch = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
        PendingIntent open = launch == null ? null
                : PendingIntent.getActivity(ctx, 0, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Intent stopIntent = new Intent(ctx, StopReceiver.class).setAction(ACTION_STOP);
        PendingIntent stopPending = PendingIntent.getBroadcast(ctx, 1, stopIntent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        Notification.Builder b = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(ctx, CHANNEL)
                : new Notification.Builder(ctx);
        b.setSmallIcon(R.drawable.ic_stat_mami)
                .setContentTitle(title)
                .setContentText(text)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setWhen(since)
                .setUsesChronometer(true)
                .setColor(0xFF2F7DF6)
                .setCategory(Notification.CATEGORY_SERVICE)
                .addAction(0, stop, stopPending);
        if (open != null) b.setContentIntent(open);
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.notify(NOTIFICATION_ID, b.build());
        call.resolve();
    }

    @PluginMethod
    public void untrack(PluginCall call) {
        NotificationManager nm = (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.cancel(NOTIFICATION_ID);
        call.resolve();
    }

    /**
     * A notification that takes you straight to the battery saver switch: apps can't turn battery
     * saver on or off themselves, so Mami asks at the start of the ski day and again at the end.
     */
    @PluginMethod
    public void saverNudge(PluginCall call) {
        Context ctx = getContext();
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) {
            call.resolve();
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm.getNotificationChannel(TIPS_CHANNEL) == null) {
            nm.createNotificationChannel(new android.app.NotificationChannel(TIPS_CHANNEL, call.getString("channel", "Tips"), NotificationManager.IMPORTANCE_DEFAULT));
        }
        Intent saver = new Intent(Settings.ACTION_BATTERY_SAVER_SETTINGS);
        PendingIntent open = PendingIntent.getActivity(ctx, 2, saver, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(ctx, TIPS_CHANNEL)
                : new Notification.Builder(ctx);
        b.setSmallIcon(R.drawable.ic_stat_mami)
                .setContentTitle(call.getString("title", "Mami"))
                .setContentText(call.getString("text", ""))
                .setStyle(new Notification.BigTextStyle().bigText(call.getString("text", "")))
                .setColor(0xFF2F7DF6)
                .setAutoCancel(true)
                .setContentIntent(open)
                .addAction(0, call.getString("button", "Open"), open);
        nm.notify(SAVER_ID, b.build());
        call.resolve();
    }

    /** A plain notification (meetups, lift alerts, the evening summary): a page in an app has no Notification API. */
    @PluginMethod
    public void notifyUser(PluginCall call) {
        Context ctx = getContext();
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) {
            call.resolve();
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm.getNotificationChannel(TIPS_CHANNEL) == null) {
            nm.createNotificationChannel(new android.app.NotificationChannel(TIPS_CHANNEL, "Mami", NotificationManager.IMPORTANCE_DEFAULT));
        }
        Intent launch = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
        PendingIntent open = launch == null ? null
                : PendingIntent.getActivity(ctx, 3, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        String body = call.getString("body", "");
        Notification.Builder b = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(ctx, TIPS_CHANNEL)
                : new Notification.Builder(ctx);
        b.setSmallIcon(R.drawable.ic_stat_mami)
                .setContentTitle(call.getString("title", "Mami"))
                .setContentText(body)
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setColor(0xFF2F7DF6)
                .setAutoCancel(true);
        if (open != null) b.setContentIntent(open);
        // one per subject (a meetup, a lift): a newer one replaces it
        nm.notify(29000 + (call.getString("id", "").hashCode() & 0xfff), b.build());
        call.resolve();
    }

    @PluginMethod
    public void cancelSaverNudge(PluginCall call) {
        NotificationManager nm = (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.cancel(SAVER_ID);
        call.resolve();
    }

    private boolean notificationsOn() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return true;
        NotificationManager nm = (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
        return nm == null || nm.areNotificationsEnabled();
    }

    @PluginMethod
    public void requestNotifications(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED) {
            JSObject res = new JSObject();
            res.put("granted", notificationsOn());
            call.resolve(res);
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationsResult");
    }

    @PermissionCallback
    private void notificationsResult(PluginCall call) {
        JSObject res = new JSObject();
        res.put("granted", getPermissionState("notifications") == PermissionState.GRANTED && notificationsOn());
        call.resolve(res);
    }

    @PluginMethod
    public void status(PluginCall call) {
        PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
        JSObject out = new JSObject();
        boolean exempt = Build.VERSION.SDK_INT < Build.VERSION_CODES.M
                || (pm != null && pm.isIgnoringBatteryOptimizations(getContext().getPackageName()));
        out.put("exempt", exempt);
        out.put("saver", pm != null && pm.isPowerSaveMode());
        out.put("notifications", notificationsOn());
        BatteryManager bm = (BatteryManager) getContext().getSystemService(Context.BATTERY_SERVICE);
        if (bm != null) {
            int level = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY);
            if (level > 0 && level <= 100) out.put("level", level);
            out.put("charging", Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && bm.isCharging());
        }
        // what the WebView can't tell: the app's own location permission, precise and in the background
        Context ctx = getContext();
        boolean precise = ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        boolean any = precise || ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        boolean always = any && (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q
                || ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED);
        out.put("location", any);
        out.put("precise", precise);
        out.put("always", always);
        call.resolve(out);
    }

    @PluginMethod
    public void request(PluginCall call) {
        Context ctx = getContext();
        try {
            Intent ask = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + ctx.getPackageName()));
            ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(ask);
        } catch (Exception e) {
            try {
                // some phones don't offer the direct question: open the list instead
                Intent list = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                list.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(list);
            } catch (Exception ignored) {
                call.reject("unavailable");
                return;
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void saverSettings(PluginCall call) {
        try {
            Intent i = new Intent(Settings.ACTION_BATTERY_SAVER_SETTINGS);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("unavailable");
        }
    }
}
