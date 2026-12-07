package com.flyingdoublemranch.hivetv;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/**
 * Hive's notice strip, drawn over whatever is on the TV (a show, say) while
 * the full Hive TV app is in the background. The strip is Hive's own page,
 * /tv?strip, in a see-through WebView, so it shows the same notices and counts
 * as the dashboard and changes with normal Hive deploys.
 *
 * The page is laid out 1920 px wide and 72 px tall, so the window is 72/1920
 * of the screen width tall. It never takes focus or touches: the remote keeps
 * working on the show underneath.
 */
public class StripService extends Service {
    private static final String STRIP_URL = BuildConfig.TV_URL + "?strip=1";
    private static final long SETTLE_MS = 2500;   // let the page load its data before showing
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static final String PREFS = "hivetv";
    private static final String KEY_ON = "strip_on";
    private static StripService live;

    /** Is the strip switched on? Default yes; Play/Pause in Hive TV flips it. */
    public static boolean enabled(Context c) { return c.getSharedPreferences(PREFS, MODE_PRIVATE).getBoolean(KEY_ON, true); }

    public static void setEnabled(Context c, boolean on) { c.getSharedPreferences(PREFS, MODE_PRIVATE).edit().putBoolean(KEY_ON, on).apply(); }

    private WindowManager wm;
    private WebView web;
    private boolean wanted;                        // the app is in the background: strip should show

    /** Hive TV left the screen: show the strip (reloading it first, so a newly paired TV picks up its sign-in). */
    public static void show() { MAIN.post(() -> { if (live != null) live.setWanted(true); }); }

    /** Hive TV is back on screen: hide the strip. */
    public static void hide() { MAIN.post(() -> { if (live != null) live.setWanted(false); }); }

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        startAsForeground();
        if (web == null) {
            live = this;
            wm = (WindowManager) getSystemService(WINDOW_SERVICE);
            web = new WebView(this);
            web.setBackgroundColor(Color.TRANSPARENT);
            web.setVisibility(View.INVISIBLE);
            web.setVerticalScrollBarEnabled(false);
            web.setHorizontalScrollBarEnabled(false);
            WebSettings s = web.getSettings();
            s.setJavaScriptEnabled(true);
            s.setDomStorageEnabled(true);          // the screen's Hive sign-in is shared with the app's own WebView
            s.setUserAgentString(s.getUserAgentString() + " HiveTV/" + BuildConfig.VERSION_NAME + " strip");
            web.setWebViewClient(new WebViewClient() {
                @Override public void onPageFinished(WebView v, String url) {
                    MAIN.removeCallbacks(reveal);
                    MAIN.postDelayed(reveal, SETTLE_MS);
                }
            });

            DisplayMetrics m = new DisplayMetrics();
            wm.getDefaultDisplay().getRealMetrics(m);
            int h = Math.max(36, Math.round(72f * m.widthPixels / 1920f));
            int type = Build.VERSION.SDK_INT >= 26 ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                    : WindowManager.LayoutParams.TYPE_PHONE;
            WindowManager.LayoutParams p = new WindowManager.LayoutParams(
                    WindowManager.LayoutParams.MATCH_PARENT, h, type,
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
                            | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN | WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
                    PixelFormat.TRANSLUCENT);
            p.gravity = Gravity.BOTTOM;
            try {
                wm.addView(web, p);
            } catch (RuntimeException e) {         // overlay not allowed (yet): no strip
                web.destroy(); web = null; live = null;
                stopSelf();
                return START_NOT_STICKY;
            }
            web.loadUrl(STRIP_URL);
        }
        return START_STICKY;
    }

    private final Runnable reveal = () -> {
        if (web != null) web.setVisibility(wanted ? View.VISIBLE : View.INVISIBLE);
    };

    private void setWanted(boolean on) {
        if (web == null || on == wanted) return;
        wanted = on;
        MAIN.removeCallbacks(reveal);
        if (on) web.reload();                      // onPageFinished reveals it once the data is in
        else web.setVisibility(View.INVISIBLE);
    }

    private void startAsForeground() {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationChannel c = new NotificationChannel("strip", "Hive notice strip", NotificationManager.IMPORTANCE_MIN);
        ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).createNotificationChannel(c);
        Notification n = new Notification.Builder(this, "strip").setContentTitle("Hive notice strip")
                .setSmallIcon(R.mipmap.ic_launcher).build();
        if (Build.VERSION.SDK_INT >= 34) startForeground(1, n, 0x40000000 /* FOREGROUND_SERVICE_TYPE_SPECIAL_USE */);
        else startForeground(1, n);
    }

    @Override
    public void onDestroy() {
        MAIN.removeCallbacks(reveal);
        if (web != null) { try { wm.removeView(web); } catch (RuntimeException ignored) { } web.destroy(); web = null; }
        live = null;
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent i) { return null; }
}
