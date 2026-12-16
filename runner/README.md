# Job Search portal runner

A headless browser on a box you own that signs in to your company application portals with the logins saved in Job Search and tells Hive what the pages say, so Hive can move your applications and ping you. It reads only. It never solves a captcha or a verification-code prompt: it stops and Hive pings you to look yourself.

## How the key works

The runner's key never leaves the box. Hive only stores its hash, and the key lets the runner act only for the one person named in `JOBS_RUNNER_UID`.

1. On the box, make the key and print only its hash:
   ```sh
   mkdir -p /opt/hive-runner && cd /opt/hive-runner
   umask 077; head -c 32 /dev/urandom | base64 | tr -d '=+/\n' > key
   printf '%s' "$(cat key)" | sha256sum | cut -d' ' -f1
   ```
2. Give that hash (not the key) to Claude, who sets `JOBS_RUNNER_KEY_HASH` and `JOBS_RUNNER_UID` on the Hive site.

## Install on the box

```sh
cd /opt/hive-runner
cp /path/to/hive/runner/jobs-portal-runner.mjs .
npm init -y >/dev/null && npm i playwright && npx playwright install --with-deps chromium
```

Run once by hand to try it:

```sh
JOBS_RUNNER_KEY="$(cat key)" node jobs-portal-runner.mjs
```

Then every 6 hours with systemd (`/etc/systemd/system/hive-runner.service` and `.timer`):

```ini
[Service]
Type=oneshot
WorkingDirectory=/opt/hive-runner
ExecStart=/bin/sh -c 'JOBS_RUNNER_KEY="$(cat key)" node jobs-portal-runner.mjs'
[Timer]
OnCalendar=*-*-* 00/6:15:00
Persistent=true
[Install]
WantedBy=timers.target
```

## What it does and does not do

- Visits a portal at most every 12 hours, only for companies where you have a sent application and have saved a portal link and login.
- Signs in, hops to "My applications" when the portal has that link, copies the page text and sends it to Hive.
- Does not click Apply, submit forms, solve captchas or enter codes. Applying through the runner is a separate step.

## PDF maker (resumes)

`jobs-pdf-runner.mjs` turns each tailored resume into a PDF. Hive keeps the `.tex` or `.docx` and queues a PDF row; this script compiles it on your box and sends the PDF back. It needs `latexmk`, a TeX Live install with the usual packages (`texlive-latex-extra`, `texlive-fonts-recommended`, `texlive-fonts-extra`) and `libreoffice-writer`. Run it every two minutes with a timer next to the portal runner, using the same key:

```
HIVE_URL=https://hive.flyingdoublemranch.com JOBS_RUNNER_KEY=$(cat /opt/hive-runner/key) node jobs-pdf-runner.mjs
```
