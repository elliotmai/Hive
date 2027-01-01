# The dev Hive

Open **https://dev--fridge-board-7u23.netlify.app** (Netlify's free branch deploy of Hive's `dev` branch). It is the same Hive, but every app opens its own `dev` branch deploy (`https://dev--<site>.netlify.app`) instead of production. Use it to try everything that has landed on `dev` together before releasing `dev` into `main`. `sandbox--fridge-board-7u23.netlify.app` does the same with every `sandbox` branch.

## How it knows

`src/config/channel.js` reads the address the page is on: `dev--fridge-board-7u23.netlify.app` is the dev Hive, `sandbox--…` the sandbox one, anything else (hive.flyingdoublemranch.com, localhost) is the real Hive. No env var, no build flag, so a release is just merging `dev` into `main` and nothing changes on the real Hive. `APP_SITES` there maps each app to its Netlify site name; the catalog and `appLink` swap the address from it. To try it on a laptop: `npm run dev`, then open `http://localhost:5173/?channel=dev` (sticks for the tab).

**Hive's own twelve apps** (Tasks, Calendar, Notes, Folks and the rest, each in its own `hive-*` repo on Vercel) open their `dev` branch address on both preview Hives (`APP_PREVIEWS`). Push to an app's `dev` branch to try it there; its `main` is what the real Hive opens.

**Live Canvas** is on Vercel: both preview Hives open its `dev` address (`APP_PREVIEWS`), which uses the same dev database. It isn't under flyingdoublemranch.com, so on every Hive, the real one too, it gets the sign-in through its frame (`session: true` in the catalog, `hive:session` in `bridge.js`).

An app with no branch deploy keeps its production address and says so: **AeroLogger** (GitHub Pages, one version) and **StimulTrack**.

## What you see

- A small purple **DEV** tab at the top edge (teal **SANDBOX**). With an app open it adds `app: dev`, or `app: prod` for an app with no branch version. Tap it for the list of every app and its version, and the warning below.
- The browser tab says `Hive (dev)`.
- Do not install the dev Hive as an app on a phone or the fridge tablet.

## The data (Hive's database is a separate dev branch)

The dev and sandbox Hive use a **Supabase branch** of Hive's project (`develop`, ref `qhnpylohyxtxlcmzxtss`): the same schema, built from `supabase/migrations`, with fake data and its own sign-ins. Nothing done on the dev Hive touches real Hive data. `src/config/supabase.js` picks the project from the address (`projectFor`, `projectForHost`), so it needs no env var. It costs about $10 a month while it exists.

- Keep it in step: apply each new migration to the branch too (`apply_migration` on the branch ref), or the dev Hive will miss the new tables.
- The branch has no real accounts. Sign in with the dev test account (see Signing in), or sign up on the dev Hive.
- Still real: **apps with their own databases** (GalaxyFarm, cattle-graph, the Firebase apps) and the Netlify functions that use the service-role key (`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` now have branch-deploy values for the Supabase dev branch, so these functions use dev data on dev/sandbox; production keeps its own). Anything saved through those, including phone notifications through Hive notify, is real.
- **Usage tracking is off** on dev, and **crons only run on production deploys**.
- Run migrations on the usual rules (backup first, CI green) against production; the branch is where to try them first.

## Signing in

- The shared `hive-auth` cookie only exists on `*.flyingdoublemranch.com`, so the dev Hive has its own sign-in: **email and password** on the dev Hive (Google sign-in and email links go back to the real address unless `https://dev--fridge-board-7u23.netlify.app/**` is added to the Supabase project's redirect URLs: Authentication, URL configuration).
- Apps that sign in with a Hive pass (GalaxyFarm, LearnLeaf, Property Care) accept the dev and sandbox Hive as a parent, so they sign in through the frame as usual.
- Apps that read the shared cookie (KitchenHub, Wander, Journal, Drinks, Side Quest, House Sensors, Property/pool, Our Den) can't see it from a `netlify.app` address. So the dev Hive hands its session to each framed dev app: `public/hive-chrome.js` in the app asks (`hive:session?`), `src/hive/bridge.js` answers only the frame it opened, only a `dev--`/`sandbox--` address, with a copy of the session cookie **without its refresh token** (`src/hive/sessionShare.js`; two places refreshing one token would trip Supabase's reuse detection). The app writes it as its own cookie and reloads once. The copy lasts the access token's hour; Hive pushes a fresh one whenever it refreshes. A full sign-in made inside the app is never overwritten. ZNT and Cattle Graph don't load `hive-chrome.js` yet, so they still ask once.
- Linking a Google account (Settings, Linked Google accounts) goes through the real Hive. Link accounts there; the dev Hive reads the same links.

## Frames, keys, origins

- Each app's `frame-ancestors` (Our Den, Cattle Graph; the others send none) lists both preview Hive addresses.
- Apps that trust the parent's address for the pass (GalaxyFarm `hive-sign-in.tsx`, Property Care `src/hive.js`, LearnLeaf `src/config/hive.js`) list both preview Hives next to the real one. A new app that trusts Hive's origin should do the same.
- Hive's sign-in endpoints (`isAppOrigin` in `netlify/lib/shared.mjs`) accept any `dev--`/`sandbox--` site of an app, and the hop only returns to an app's own address or its branch deploys.
- `public/hive-chrome.js` and `hive-track.js` are served by the real Hive. On a dev frame, `hive-chrome.js` talks to the preview Hive that framed it. Until a release has put that version on the real Hive, a dev app's own Hive button does not appear and Hive shows its own bar instead.
- Service workers are per address, so the dev Hive has its own and never touches production's.
- Pass apps (GalaxyFarm, LearnLeaf, Property Care) on the dev Hive: production's `HIVE_SIGNING_KEY` is production-only (a secret can't be copied to branch deploys), so branch deploys sign passes with a separate **`HIVE_DEV_SIGNING_KEY`** (`passSigningKey()` in `netlify/lib/shared.mjs`), set in the Hive site's Branch deploys context only. The matching public key is each app's `HIVE_PUBLIC_KEY` in its Branch deploys context (the apps read that env var before their built-in key). Make the pair with `node scripts/hive-keys.mjs` (the current pair was made 2026-12-07). Without it `/api/hive/pass` answers 503 on the dev Hive.
- Env vars set in Netlify with no branch scope (HIVE_SIGNING_KEY, HIVE_NOTIFY_KEYS, Supabase keys) apply to branch deploys too, which is why signing in and notifications work there.

## Checking a release

1. Open the dev Hive, tap the DEV tab, and check each app shows `dev`.
2. Open the apps the batch touched and use them the way you would on the phone.
3. Merge `dev` into `main` (one batch, once or twice a day).
