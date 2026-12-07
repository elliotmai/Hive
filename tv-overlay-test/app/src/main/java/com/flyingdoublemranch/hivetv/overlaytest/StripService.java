package com.flyingdoublemranch.hivetv.overlaytest;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.os.Build;
import android.os.IBinder;
import android.view.Gravity;
import android.view.WindowManager;
import android.widget.TextView;

/** Draws a thin always-on-top strip, like the notice ticker would be. */
public class StripService extends Service {
    private WindowManager wm;
    private TextView strip;

    @Override public int onStartCommand(Intent i, int flags, int id) {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel c = new NotificationChannel("strip", "Overlay test", NotificationManager.IMPORTANCE_LOW);
            ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).createNotificationChannel(c);
            startForeground(1, new Notification.Builder(this, "strip").setContentTitle("Overlay test running")
                    .setSmallIcon(R.mipmap.ic_launcher).build());
        }
        if (strip == null) {
            wm = (WindowManager) getSystemService(WINDOW_SERVICE);
            strip = new TextView(this);
            strip.setText("  HIVE NOTICE (test strip)   Dinner prep at 5:30   Claude finished: Calendar fix  ");
            strip.setTextSize(22);
            strip.setTextColor(Color.WHITE);
            strip.setBackgroundColor(Color.argb(220, 20, 20, 40));
            strip.setGravity(Gravity.CENTER_VERTICAL);
            int type = Build.VERSION.SDK_INT >= 26 ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                    : WindowManager.LayoutParams.TYPE_PHONE;
            WindowManager.LayoutParams p = new WindowManager.LayoutParams(
                    WindowManager.LayoutParams.MATCH_PARENT, 90, type,
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
                            | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN, PixelFormat.TRANSLUCENT);
            p.gravity = Gravity.TOP;
            wm.addView(strip, p);
        }
        return START_STICKY;
    }

    @Override public void onDestroy() {
        if (strip != null) { wm.removeView(strip); strip = null; }
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent i) { return null; }
}
