# Hive TV (Android TV app)

A tiny app (one Activity, no libraries) that opens Hive's TV page,
`https://hive.flyingdoublemranch.com/tv`, full screen on a Google TV,
Chromecast with Google TV, Fire TV or Android TV, keeps the screen awake,
reconnects when the network drops, and opens itself when the TV starts
(where the TV allows it). Everything on screen is the web page
(`src/hive/TV.jsx`), so it changes with normal Hive deploys; this app rarely
needs a new build.

## Install

- **Fire TV:** install *Downloader* from the Amazon store, allow it to install
  unknown apps (Settings, My Fire TV, Developer options), and enter
  `hive.flyingdoublemranch.com/tv/app.apk`.
- **Google TV / Chromecast:** turn on Developer options (Settings, System,
  About, click *Android TV OS build* seven times), allow unknown apps for a
  file manager or *Downloader*, and open the same address. Or from a computer:
  `adb connect <tv-ip> && adb install hive-tv.apk`.

Then open **Hive TV**. It asks for a screen code: on your phone, open Hive,
Settings, Household screen, *Add a household screen*, and type the code with
the remote. The TV signs in as the household, so it never shows anyone's
private work.

## Notice strip over a show

While Hive TV is in the background (you left it to watch something), the app
draws a thin strip along the bottom of the screen with Hive's notices, how many
asks need you and how many Claudes are working. It is Hive's own page
`/tv?strip` in a see-through WebView, so it changes with normal Hive deploys.
It hides when Hive TV is on screen and never takes the remote. Press **Play/Pause**
on the remote while Hive TV is on screen to switch the strip off or back on
(remembered; a message on screen says which).

It needs Android's "display over other apps" permission. A Fire TV has no
screen for it, so grant it once from a computer with ADB:

    adb shell appops set com.flyingdoublemranch.hivetv SYSTEM_ALERT_WINDOW allow

Then open Hive TV once, and press Home. Without the permission the strip is
simply off. Not on Vega OS sticks (they don't run Android apps).

Testing before a release: `./gradlew assembleRelease -PtvUrl=https://dev--fridge-board-7u23.netlify.app/tv`
builds an app that opens the dev deploy (`public/tv/hive-tv-dev.apk`, served at
`/tv/hive-tv-dev.apk`). It signs in on its own (pair it again from Hive's
Household screen settings) and uses versionCode 3; the app on `main` must be
rebuilt with a higher `GITHUB_RUN_NUMBER` than any test build you installed.

Remote: **Menu** reloads the page, **Back** leaves the app.

## Build

`./gradlew assembleRelease` (needs the Android SDK; set `sdk.dir` in
`local.properties`). The APK people install is `public/tv/hive-tv.apk`,
served at `/tv/app.apk`. To ship a new build, sign it with the household's
key (kept privately in the Hive project's files, `hive-tv/signing/`, never in
this repository) and copy it there:

    HIVE_TV_KEYSTORE=…/hive-tv.keystore HIVE_TV_KEYSTORE_PASSWORD=… ./gradlew assembleRelease
    cp app/build/outputs/apk/release/app-release.apk ../public/tv/hive-tv.apk

Every build must use that same key, or it won't install over the old one.
The workflow `.github/workflows/tv-app.yml` only checks that it still builds.
