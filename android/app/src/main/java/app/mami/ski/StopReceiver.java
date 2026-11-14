package app.mami.ski;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** The Stop button of the recording notification. */
public class StopReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        MamiPowerPlugin.stopAt = System.currentTimeMillis();
        MamiPowerPlugin p = MamiPowerPlugin.instance;
        if (p != null) p.fireStop();
    }
}
