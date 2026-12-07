package com.flyingdoublemranch.hivetv;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.widget.Toast;
import android.provider.Settings;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/**
 * Hive TV: Hive's TV page (hive.flyingdoublemranch.com/tv), full screen and
 * always on. Everything on screen is the web page, so it updates with every
 * Hive deploy; this app only keeps it open, awake and reconnecting.
 */
public class MainActivity extends Activity {
    private static final long RETRY_MS = 15_000;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private WebView web;
    private boolean failed;

    private final Runnable retry = () -> {
        if (web != null) { failed = false; web.loadUrl(BuildConfig.TV_URL); }
    };

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON | WindowManager.LayoutParams.FLAG_FULLSCREEN);

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#05050f"));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);          // the Hive sign-in lives in localStorage
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setUserAgentString(s.getUserAgentString() + " HiveTV/" + BuildConfig.VERSION_NAME);
        CookieManager.getInstance().setAcceptCookie(true);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                // Stay on Hive; anything else (a link out) is ignored on a TV.
                Uri u = req.getUrl();
                return u == null || !Uri.parse(BuildConfig.TV_URL).getHost().equals(u.getHost());
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
                if (req.isForMainFrame()) offline(view);
            }

            @Override
            @SuppressWarnings("deprecation")
            public void onReceivedError(WebView view, int code, String desc, String url) {
                if (Build.VERSION.SDK_INT < 23) offline(view);
            }
        });

        setContentView(web);
        hideBars();
        if (state != null) web.restoreState(state); else web.loadUrl(BuildConfig.TV_URL);
        startStrip();
    }

    /**
     * The notice strip over other apps. It needs the "display over other apps"
     * permission, which a Fire TV only grants over ADB (see tv-app/README.md);
     * without it the strip is simply off and nothing else changes.
     */
    private void startStrip() {
        if (!StripService.enabled(this)) return;   // Eli switched it off (Play/Pause on the remote)
        if (Build.VERSION.SDK_INT >= 23 && !Settings.canDrawOverlays(this)) return;
        try {
            Intent i = new Intent(this, StripService.class);
            if (Build.VERSION.SDK_INT >= 26) startForegroundService(i); else startService(i);
        } catch (RuntimeException ignored) { /* the system refused: no strip */ }
    }

    /** No network (or Hive is down): say so quietly and try again shortly. */
    private void offline(WebView view) {
        if (failed) return;
        failed = true;
        view.loadData("<html><body style='margin:0;background:#05050f;color:#a9a4d6;font:28px sans-serif;"
            + "display:flex;align-items:center;justify-content:center;height:100vh'>Hive TV is reconnecting…</body></html>",
            "text/html", "utf-8");
        handler.removeCallbacks(retry);
        handler.postDelayed(retry, RETRY_MS);
    }

    @SuppressWarnings("deprecation")
    private void hideBars() {
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN
            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
    }

    @Override
    public void onWindowFocusChanged(boolean focus) {
        super.onWindowFocusChanged(focus);
        if (focus) hideBars();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) { web.onResume(); web.resumeTimers(); }
        StripService.hide();   // the full dashboard is on screen: no strip over it
    }

    @Override
    protected void onPause() {
        if (web != null) web.onPause();
        StripService.show();   // left for a show or another app: show the strip
        super.onPause();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        if (web != null) web.saveState(out);
    }

    @Override
    public boolean onKeyDown(int code, KeyEvent e) {
        // Menu reloads the page (handy after a deploy); Back leaves the app.
        if (code == KeyEvent.KEYCODE_MENU && web != null) { web.reload(); return true; }
        if (code == KeyEvent.KEYCODE_BACK && web != null && web.canGoBack()) { web.goBack(); return true; }
        // Play/Pause switches the notice strip over other apps off and on (remembered).
        if (code == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE && e.getRepeatCount() == 0) { toggleStrip(); return true; }
        return super.onKeyDown(code, e);
    }

    private void toggleStrip() {
        boolean on = !StripService.enabled(this);
        StripService.setEnabled(this, on);
        if (on) startStrip(); else stopService(new Intent(this, StripService.class));
        Toast.makeText(this, on ? "Notice strip on. It shows when you leave Hive TV."
                : "Notice strip off. Press Play/Pause to turn it back on.", Toast.LENGTH_LONG).show();
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        if (web != null) { web.destroy(); web = null; }
        super.onDestroy();
    }
}
