package app.mami.ski;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Battery optimisation stops the GPS after a few minutes in a pocket. This tells the app
 * whether Mami is exempt and opens the system's own "allow in background" question.
 */
@CapacitorPlugin(name = "MamiPower")
public class MamiPowerPlugin extends Plugin {

    @PluginMethod
    public void status(PluginCall call) {
        PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
        JSObject out = new JSObject();
        boolean exempt = Build.VERSION.SDK_INT < Build.VERSION_CODES.M
                || (pm != null && pm.isIgnoringBatteryOptimizations(getContext().getPackageName()));
        out.put("exempt", exempt);
        out.put("saver", pm != null && pm.isPowerSaveMode());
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
