package com.flyingdoublemranch.hivetv.overlaytest;

import android.app.Activity;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.KeyEvent;
import android.widget.TextView;

/** Tests whether a thin strip can be drawn over another app on this TV. */
public class MainActivity extends Activity {
    static final String PKG = "com.flyingdoublemranch.hivetv.overlaytest";
    private TextView text;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        text = new TextView(this);
        text.setTextSize(26);
        text.setPadding(80, 60, 80, 60);
        setContentView(text);
    }

    @Override protected void onResume() {
        super.onResume();
        boolean can = Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(this);
        StringBuilder s = new StringBuilder("Hive overlay test\n\nDevice: " + Build.MANUFACTURER + " " + Build.MODEL
                + ", Android " + Build.VERSION.RELEASE + " (API " + Build.VERSION.SDK_INT + ")\n");
        if (can) {
            Intent i = new Intent(this, StripService.class);
            if (Build.VERSION.SDK_INT >= 26) startForegroundService(i); else startService(i);
            s.append("\nOverlay permission: GRANTED.\nA strip should now show at the top of the screen.\n"
                    + "Press Home, open a show, and check it stays on top.\n\n"
                    + "Press the center button here to remove the strip.");
        } else {
            s.append("\nOverlay permission: NOT GRANTED.\n\nOn a computer with ADB, run:\n\n"
                    + "adb shell appops set " + PKG + " SYSTEM_ALERT_WINDOW allow\n\n"
                    + "then open this app again. Tell Claude what happened either way.");
        }
        text.setText(s);
    }

    @Override public boolean onKeyDown(int k, KeyEvent e) {
        if (k == KeyEvent.KEYCODE_DPAD_CENTER || k == KeyEvent.KEYCODE_ENTER) {
            stopService(new Intent(this, StripService.class));
            text.setText("Strip removed. Close and reopen the app to show it again.");
            return true;
        }
        return super.onKeyDown(k, e);
    }
}
