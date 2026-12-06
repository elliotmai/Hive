# Hive

Every app in one home screen. It looks and works like a phone's home screen:
app icons, folders, a dock and widgets, all rearrangeable. Fridge Board is one
of its apps, and still runs the kitchen tablet exactly as before.

**Stack:** Vite + React, built from `app-template` (What's New, PWA auto-update,
offline toast, pull-to-refresh on phones, Ticketbooth feedback link).

## The home screen

It behaves like a phone's home screen, and almost everything about it can be
changed.

| | |
| --- | --- |
| **Pages** | Icons and widgets fill the screen exactly: no scrolling. Pages follow your finger and a flick glides to the next (`src/hive/pager.js`); Page Up/Down and the mouse wheel work too. Press and hold an item for **Start a new page here**: that page break holds on every screen. The grid fits whatever screen it's on (columns and rows from its size), so one layout works on a phone, a tablet, or a turned tablet (`pack` in `src/hive/layout.js`). The last page is the **App Library**: every app, grouped, with search. |
| **Open** | Tap. The home screen fades into a cover showing the app's tile; the app loads under it and the cover fades off once it's ready (instant the second time); going home is the reverse (`src/hive/Launch.jsx`). Fridge Board runs inside Hive; other apps open full screen with **Home**, **Reload**, **Open in its own tab**, and a home bar at the bottom: swipe it up (the app shrinks with your finger) or tap it. |
| **Long press** | An icon's menu: its shortcuts (KitchenHub → Shopping list, GalaxyFarm → Chores…), Edit icon, Remove, Edit home screen. Keep dragging from there and you're rearranging. A widget's menu changes its size (small, medium, large). Press and hold empty space to start editing. |
| **Rearrange** | Drag; neighbors slide aside, and hold at the screen edge to change page. Rest on an icon to make a folder; folders open with a bloom from their icon. Minus badges remove. Arrow keys move the focused icon. |
| **Stacks** | Rest a widget on another to stack them. Swipe up or down (or tap the dots) to turn; a stack can turn by itself to what matters now: chores in the morning, dinner from mid-afternoon, an event about to start (`src/hive/smart.js`). Long press → Edit stack. |
| **Clock screen** | For the fridge: the time, big, beside (landscape) or above (portrait) two widget stacks that still work. Dim red from 9 pm. Tap the clock on a tablet, or Settings → When left alone → Show the clock screen. Choose what it shows in Wallpaper & home screen. |
| **Search** | Swipe down, or tap the dots. Finds apps and what's in them: tasks (LearnLeaf and Google), calendar events, trips, shopping, meals, chores. Each result opens the app it comes from, at the right page (Google Calendar and Google Tasks in a new tab). With nothing typed: recent apps and today. |
| **Inside or in a tab** | Apps open inside Hive by default. In a frame a browser gives an app separate storage, so it asks you to sign in again unless it supports Sign in with Hive. Settings → Open apps inside Hive turns that off for all apps; an app's long-press menu does it for one. |
| **One header** | An app that includes Hive's `public/hive-chrome.js` and puts `<span data-hive-slot></span>` at the left of its own header gets a Hive button there inside Hive, and Hive's bar steps aside, so there is one header, not two. Tap it for home; right-click or hold it for the app's pages, Reload, Open in its own tab and Open beside. Apps without it keep Hive's bar. |
| **Badges** | Live counts: chores left (Fridge Board), things to buy (KitchenHub), tasks due (LearnLeaf). |
| **Customize** | Settings (an app on the home screen) → Wallpaper & home screen: wallpapers or your own photo (labels turn white on dark ones), color from the wallpaper, dimming, icon style (color, dark, tinted), icon size, columns, compact rows, names on or off, badges (numbers, dot, off), the line under the clock, dock, search, App Library, light or dark, the clock screen. **Edit icon** renames any app and changes its color and symbol. |

### On a laptop or desktop

A wide screen with a mouse or trackpad (1100px or wider; phones and the fridge
tablet never match) gets a workspace instead of a phone home screen blown up
(`src/hive/Desk.jsx`, rules in `deskModel.js`):

| | |
| --- | --- |
| **Sidebar** | Every app: your dock first (Alt 1–9), then the rest by group, with live badges and a dot on apps kept running. `[` or the button at the bottom collapses it to icons. It replaces the dock. |
| **Side by side** | Hover an app in the sidebar and choose Open beside (or Shift-click it), or use the split button in an app's bar. Drag the divider (or arrow keys on it, double-click for half and half); its button swaps sides. `\` opens or closes the second app. Hive's own Fridge Board, Brain, Insights and Finances can take either side too (Settings opens as a sheet, so it can't); in a pane, Fridge Board lays out for the pane's width, and a tool's Hive button closes its side. |
| **App bar** | The app's own pages (its shortcuts) open in place from the bar; no Home button, since the sidebar is always there. |
| **Search** | Ctrl/⌘ K from anywhere, as a palette over whatever is open. `?` lists every shortcut. |

Sidebar width and the divider are saved on each device (`hive.desk`).

Layout and looks are saved on each device (`hive.layout`, `hive.look`); the
layout format (version 3 adds stacks and page breaks; older layouts load as
they are) and page packing are tested in `layout.test.js`. Why these features:
`docs/hive-research.md`.

### The fridge tablet

A tablet that already had the board key is treated as the fridge tablet. A
tablet is a screen 760px wide, or at least 500px both ways, so the fridge's
Fire HD 8 counts sideways (about 854x534) and upright (about 534x854) and a phone
never does (`src/hive/device.js`, tested in `device.test.js`). The fridge tablet: it opens straight to Fridge Board and drifts back to it when left alone
(2 minutes on the home screen, 15 in another app). The grid button in the board's
header goes to the home screen. Both are switchable in Hive settings ("Open
to" and "When left alone" can also be the clock screen). Local
storage keys still start with `fridge-board.`, so the tablet keeps its key and
settings through the rename.

### Board layouts

| Where | What happens |
| --- | --- |
| **Fridge tablet** (any tablet, either way up) | Everything on one screen. Upright, the kitchen goes across the top with chores and coming up side by side below; turning the tablet re-lays it out. Tick chores and shopping items, cook from step cards with timers, all in place. Returns to the top of the board after 2 minutes untouched. |
| **Phone** | Sections stack. Each section, trip and recipe links through to the app that owns it. |

## Apps

Every app is listed once in `src/config/catalog.js`: name, address, icon,
color, and `audience` (who can add it once Hive has accounts: anyone,
household, only you, or by invite). Board deep links stay in `src/config/apps.js`.

| App | Address | Who | Notes |
| --- | --- | --- | --- |
| Fridge Board | built in | Household | |
| GalaxyFarm | galaxyfarm.netlify.app | Household | Uses NextAuth, not Firebase |
| ZNT | zntmanager.netlify.app | Household | |
| Cattle Graph | cattle-registrations.netlify.app | Household | Opens in its own tab (`X-Frame-Options: DENY`) |
| KitchenHub | mykitchenhub.netlify.app | Anyone | |
| Let's Eat | lets-go-eat.netlify.app | Anyone | |
| House Sensors | sensors.flyingdoublemranch.com | Household | |
| Property Care | landlord-property-maintenance.netlify.app | Anyone | |
| Our Den | ourden.netlify.app | By invite | Opens in its own tab (`X-Frame-Options: DENY`) |
| Wander | wander-tripplanner.netlify.app | Anyone | |
| AeroLogger | aero-logger.com | Anyone | |
| LearnLeaf | learnleaf-organizer.netlify.app | Anyone | |
| Journal Together | journaltogether.netlify.app | Anyone | |
| StimulTrack | stimultrack.netlify.app | Anyone | |
| Drink Tracker | alcoholtracker.netlify.app | Anyone | |
| Side Quest | side-quest-games.netlify.app | Anyone | |
| Muster | muster-dashboard.netlify.app | Only you | |
| Feedback | tickets.flyingdoublemranch.com | Only you | Ticket Booth's form; each ticket then shows in Brain as a session |

## Hive sign-in

Sign in to Hive once (email and password, or Google), and apps that support
it sign you in by themselves when you open them inside Hive. LearnLeaf is the first; the
template (`app-template`, "Sign in with Hive") carries it to the rest.

1. An app in a frame says hello to Hive (`postMessage`).
2. Hive's `/api/hive/pass` checks your Hive sign-in and issues a **pass**: a
   JWT signed with Ed25519 by `HIVE_SIGNING_KEY`, made for that one app,
   good for two minutes, carrying your Google-verified email. Hive sends it
   only to that app's own address (`src/hive/bridge.js`).
3. The app's `/api/hive/exchange` checks the pass with `HIVE_PUBLIC_KEY`, finds
   the account with your email (or makes one), and returns a Firebase custom
   token. The app signs in with it.

Apps find you by email, so Hive only vouches for an email it has confirmed:
a new email-and-password account gets a confirmation link, and until it's
clicked, apps are told nobody is signed in (`signedIn` in `src/hive/Hive.jsx`;
`/api/hive/pass` refuses unconfirmed emails too). Use the same email as your
apps. Your app passwords don't matter: Hive proves you own the email.

Each app keeps its own users and data. Apps that don't support it yet ask for
their own sign-in, as before. Sign-in is off until it's set up, and Hive works
the same without it.

**Setup**

Hive's Firebase project is `hive-aa9c0` (Email/Password and Google on,
`fridge-board-7u23.netlify.app` authorized). Its web config, Hive's address and
the public half of the pass key are in `src/config/hive.js`: public by design,
so nothing about them goes in Netlify. The only Netlify setting is the secret
half, `HIVE_SIGNING_KEY`.

An app that supports Hive keeps a copy of the public key and Hive's address in
its code, and needs only its own `FIREBASE_SERVICE_ACCOUNT` (LearnLeaf already
has it). To replace the key pair: `node scripts/hive-keys.mjs`, then update
`HIVE_SIGNING_KEY` here and the public key in `src/config/hive.js` and in each app.

Household-only apps can set `HIVE_NEW_ACCOUNTS=off`, so only people who already
have an account get in.

## Household screens

The fridge tablet can be signed in as the household instead of as a person
(`supabase/migrations/20261127000000_household_screens.sql`,
`netlify/lib/screens.mjs`).

1. An owner, in their own Hive: Account → **Add a household screen**, names
   it, and gets an 8-character code (10 minutes, one use).
2. On the tablet: Account → **Set up this device as a household screen**,
   and the code. `POST /api/hive/screens/claim` claims it, makes the screen's
   own Supabase account (no password; `app_metadata.hive_screen` = the
   household, which only the server can set) with role `screen` in
   `core.household_members`, and signs the tablet in.
3. Owners see the household's screens in Account and can remove one
   (`DELETE /api/hive/screens/:id`): its account is deleted and the board
   refuses it on its next request.

What a screen sees: everything the household shares (KitchenHub, ZNT, Pool,
timers: anything behind `core.is_member`), and nothing personal (every
`auth.uid()` table). It can't own, invite, start or join a household
(`core.screen_guard`). Passes: KitchenHub gets one for the screen account
(KitchenHub finds the household from it); GalaxyFarm gets a **household
pass** (`kind: 'household'`, no email, the household's people's confirmed
emails in `members`), which GalaxyFarm maps to the farm an owner among them
owns; every other app is refused, so no app ever makes an account for a
screen. Drinks lists everyone in the household, as it does for anyone.

### Both view

Calendars, Google Tasks, LearnLeaf tasks and trips come to a screen per
person, and only from people who turn them on in their own Hive (Account →
**On the household screen**, saved as `user_metadata.hive_screen_share`
`{ google, learnleaf, wander }`, off by default). For a screen, `/api/board`
loads the household's people (`screenPeople`: confirmed email and shares, via
the admin API) and asks each app once per sharing person, with that person's
own pass and never the site-wide tokens (`bothView`). The results merge
(`mergeGoogle`, `mergeLearnleaf`, `mergeWander`): an event or trip both of you
are on shows once, with both initials, and every row carries `who` / `whoName`,
shown as an initial badge on the board. Ids are tagged `<uid>~<id>`, so a tick
on the fridge goes back (`/api/todos/...`) as the person it belongs to, and
only for something they share. `viewer.screen.people` lists the household's
people for the board and face switching.

### Face switching

On a household screen, the board can show one person's view while they're
the one looking at it (`src/lib/faceSwitch.js` decides; `src/hive/faces.js`
and `useFaceSwitch.js` run the camera). Board settings → **Face switching**:
each person teaches it their face (6 good looks), then **Switch to whoever is
looking** turns it on.

- On the tablet only. face-api (MIT, `@vladmandic/face-api`) and its three
  weights are served by Hive itself from `/face-models`
  (`scripts/face-models.mjs` copies them at `predev`/`prebuild`; not
  committed, not precached), loaded only on a screen that uses it. Frames are
  looked at and dropped; the only thing kept is each taught person's face
  signatures (128 numbers each) in this tablet's IndexedDB, until they're
  forgotten. Turning it off forgets every face.
- Sure or Both. One face, recognized in 3 of the last 4 looks (about one a
  second, distance under 0.5 and clearly closer than anyone else), switches
  to that person. Two faces is Both at once; nobody or unsure is Both 20
  seconds after they were last recognized.
- One person's view (`viewFor`) keeps their rows (`who`) and everything
  shared; Drinks starts on them.
- A light in the corner shows whenever the camera is on, with **Off for an
  hour**. The camera stops when the board is hidden.

## Phone notifications

Every app sends phone notifications through Hive, never to ntfy directly
(`netlify/lib/notify.mjs`, `netlify/functions/notify.mjs`). Hive publishes to
the public ntfy.sh server, one topic per person; a household notification goes
to everyone in the household (never its screens), a personal one to that
person only.

- **Topics are secrets.** Anyone who knows one can read it, so topics are
  never stored or logged: each is an HMAC of the person's Hive id under
  `NTFY_TOPIC_SECRET` (falling back to `HIVE_SIGNING_KEY` with its own label).
  Each person sees only their own, under Account, Phone notifications, with
  an Open in ntfy link and a test button. Changing the secret changes every
  topic, so everyone subscribes again.
- **Hive itself** calls `notify(to, note)`: `to` is `{ user }` or
  `{ household, except? }`; `note` is `{ message, title?, click?, tags?, priority? }`.
  Brain messages tell the recipient's phone who wrote, not what.
- **Other apps** POST `/api/notify` from their server with their key in
  `x-hive-notify-key` (`HIVE_NOTIFY_KEYS` on Hive is `app=key,…`; the app keeps
  its own as `HIVE_NOTIFY_KEY`), naming the person by Hive id or confirmed
  email: `{ to: { email, household?: true }, title, message, click }`. With
  `household: true` it goes to everyone else in that person's household.
  Apps that can't hold a Netlify variable (Ticket Booth, in Apps Script) get a
  key Hive makes from its topic secret (`MADE_KEYS`): the household owner
  copies it from Settings > Phone notifications > App keys into the app, so
  the secret is never typed into Netlify or a chat.
- Keep notification text short and free of private details: the public
  server holds messages for a few hours.

## Finances

A personal app built into Hive (`src/hive/Finances.jsx`): each person sees only
their own, a household screen can't open it, nothing from it goes to Hive
Brain, and usage tracking never names anything on its screens (the view is
`[data-private]`). Sections are tabs, so more can join later. The first one
finds what you pay for again and again, and where you could pay less.

1. **Email accounts → Connect a Gmail account**, as many as you like. Each goes
   through Google's consent screen asking only for read-only Gmail. Google's
   callback (`/api/finances/google/callback`) saves nothing: it hands the code
   back to the page, which posts it to `/api/finances/finish` with the person's
   own session, and the account is kept only if that session is who started
   it. The refresh token is kept in `money.accounts`, encrypted (AES-256-GCM,
   a key derived from `HIVE_SIGNING_KEY`; rotating that key means reconnecting).
2. **Scan** (`netlify/functions/finances-scan.mjs`, background): 13 months of
   receipts, renewals, bills, trials and price changes; the headers of up to
   400 matches per account and the text of the newest three per sender. Claude
   reads that once and records recurring charges and ways to save (a forced
   tool call, no other tools; emails are untrusted text). Only the findings are
   kept (`money.scans.result`), never an email. A scan runs after each new
   account, on **Scan now**, and every Monday (`finances-weekly.mjs`).
3. **Recurring**: what leaves a month and a year, the next 30 days as a strip,
   and every charge with its next date, trial ends and price rises. **I canceled
   it** and **Not a recurring charge** are kept across scans (`money.marks`); a
   charge after "I canceled it" comes back with a warning. **Save money**: ideas
   with an estimated monthly saving; Hide keeps one hidden.

Everything runs as the person (`hive_actor` with their claims), so row security
decides. Migration: `supabase/migrations/20261202040000_finances.sql` (schema
`money`, not exposed to the Data API).

**Google's secret stays in Our Den.** The OAuth client (the same one as Our
Den's Google link) has its secret only on Our Den's site, so trading Google's
code and refreshing tokens go through Our Den (`/api/board/google/finances`,
with a Hive pass for the person; it stores nothing). Setting
`GOOGLE_CLIENT_SECRET` on Hive would make Hive do those itself.

**Setup:** `https://hive.flyingdoublemranch.com/api/finances/google/callback`
as an authorized redirect URI on that client in Google Cloud. While the OAuth
consent screen is in Testing, each Gmail account has to be listed as a test
user. `ANTHROPIC_API_KEY` and `HIVE_ACTOR_DATABASE_URL` are already set.

## Roadmap

1. **Home screen** with folders, dock, widgets and the board as an app. *(done)*
2. **One Hive sign-in.** *(built: Hive, app-template, LearnLeaf; needs the
   setup above)* Next: the other Firebase apps from the template module, and
   a NextAuth version for GalaxyFarm.
3. **Manifests.** Each app publishes its widgets, actions and events, so Hive
   stops hard-coding them.
4. **Event hub.** Apps react to each other: a Wander trip turns on GalaxyFarm
   sitter mode, ZNT dates warn Wander, meal plans skip nights away.
5. **New-user app picker**, filtered by `audience`.

One custom domain with a subdomain per app (hive.example.com,
kitchen.example.com…) makes framed sign-ins far more reliable, because
browsers treat `*.netlify.app` sites as unrelated and limit their storage
inside frames.

## Where the data comes from

`netlify/functions/board.mjs` serves `GET /api/board`, and
`netlify/functions/act.mjs` passes ticks and adds back to the owning app. Both
run on Netlify, so tokens stay in its environment and never reach the tablet.
Signed in to Hive, a section shows your data and nothing else: an empty list
says so ("No chores today"), an app that can't be reached says **Couldn't
reach** with Retry (or keeps your last good copy, labeled **Not updating**),
and one that can't be shown yet says why (Google: **Connect Google**, which
opens Hive → Account). Sample data, labeled **Sample**, only shows to someone
signed out, or with `?demo` in the address (`src/lib/feed.js`, tested).

The API takes the board key, or a signed-in Hive user who is in a household
(`boardGate` in `netlify/lib/household.mjs`), so hive.flyingdoublemranch.com
works on any device you're signed in on, without typing the key there. Each
`/api/board` call logs one line saying what every source returned.

### Drinks on the fridge

The board's **Drinks** tile (shown when someone is signed in) asks who you
are, from the household's people, then adds a drink to that person's Drink
Tracker in one tap: their favorites and recent drinks first, then the drink
types at the app's usual amounts. Who you are is remembered in that tab for
20 minutes untouched; **Not you?** switches. `POST /api/drinks/:member`
(`netlify/functions/drinks.mjs`, rules in `netlify/lib/drinks.mjs`) checks the
caller is signed in and in a household, and the person is in the same one,
then inserts one row in `drinks.tree` with the service role, exactly as Drink
Tracker's own addDrink() writes it (`users/<uid>/drinks/<push id>`: type,
name, quantity, unit, local date and time). Drink Tracker's RLS is unchanged;
its stats and BAC are worked out from the drinks, so the new one counts.

| Section | App | Read | Write |
| --- | --- | --- | --- |
| Chores, housesitter guide, home location | GalaxyFarm | `GET /api/board/v1` | `POST /api/board/v1/chores/:id` |
| Meals, recipe cards, shopping, use soon | KitchenHub | `board` function `GET /` | `POST /shopping`, `POST /shopping/:id` |
| To do (with Google Tasks) | LearnLeaf | `/api/summary`, `/api/subjects` | `PATCH /api/tasks/:id` (`taskStatus`) |
| Calendar, To do | Our Den (each person's Google link there), as the signed-in Hive user | `GET /api/board/google` | `POST /api/board/google/tasks/:list/:id` |
| Trips | Wander | `appTrips`, `appTripTravel` | none |
| Next breeding group | ZNT | Firestore `sessions` (public read) | none |
| Weather | Open-Meteo | forecast at the GalaxyFarm location | none |

**The egg round.** GalaxyFarm marks the egg-collection chore `eggs: true` in
`/api/board/v1`. Ticking it off, on the board or in the Chores widget, opens the
egg count at once as a popup over Hive (`src/components/board/EggsSheet.jsx`),
alongside the tick rather than after it. The popup reads the coops and today's
count from `GET /api/eggs` and logs one collection with `POST /api/eggs`
(`{ count, flockId? }`), both passed by `netlify/functions/act.mjs` to
GalaxyFarm's `/api/board/v1/eggs`: the same count-only row its barn screen
writes. The count buttons work before the coops arrive; with one coop GalaxyFarm
picks it. If GalaxyFarm can't be reached that way, the popup offers its Egg
Quick-Entry page in a frame at `/kiosk/eggs?from=hive` (`src/lib/eggs.js`),
which posts `{ type: 'hive:close', v: 1 }` once logged, and Hive goes back to
where the tick was (`listenForClose` in `src/hive/bridge.js`). Sample-mode
ticks never open it.

### What goes in Netlify, and what doesn't

Netlify's settings belong to the site: every deploy, and everyone who uses
Hive, gets them. So they hold only the app's own setup, never anything about a
person. Personal things come from **who is signed in to Hive**: the board sends
the Hive user's sign-in with each request, and the server asks other apps for
that person with a Hive pass (`netlify/lib/hiveUser.mjs`). Calendar and Google
Tasks work this way already: sign in to Hive on the fridge with your email,
and it shows your Google, through the link you made in Our Den.

LearnLeaf, GalaxyFarm, KitchenHub and Wander all take passes now: signed in,
the board reads them as you. The old tokens (`LEARNLEAF_TOKEN`,
`GALAXYFARM_TOKEN`, `KITCHENHUB_TOKEN`, `WANDER_TOKEN`) are only fallbacks: for
when nobody is signed in, or when an app refuses the pass because its pass
support isn't deployed yet (`asUser` in `netlify/lib/hiveUser.mjs`; the function
log says "refused a pass" when that happens). Delete each once it isn't needed.

### Environment (Netlify → Project configuration → Environment variables)

| Variable | What it is |
| --- | --- |
| `BOARD_ACCESS_KEY` | **Required.** Any long random string. Every device enters it once (or opens the board once with `?key=...`). Without it the API refuses, so nobody else can read your data or tick your chores. |
| `GALAXYFARM_TOKEN` | Fridge Board token minted in GalaxyFarm |
| `KITCHENHUB_TOKEN` | Token from KitchenHub's `scripts/make-api-token.mjs` |
| `LEARNLEAF_TOKEN` | Token from LearnLeaf's `scripts/make-api-token.mjs` (add its hash to `apiTokenHashes`) |
| `WANDER_TOKEN` | Wander → Account → Connected apps |
| `HOME_LAT`, `HOME_LON`, `HOME_TZ` | Optional. Only used if GalaxyFarm has no location set. |
| `HIVE_ACTOR_DATABASE_URL` | The chatbot's tools (below): Supabase's transaction pooler as `hive_actor` (`postgres://hive_actor.<ref>:<password>@<pooler host>:6543/postgres`). Unset, the tools say so and nothing else changes. |
| `ANTHROPIC_API_KEY` | Email to drafts (below): the Claude API key Hive reads order and booking emails with. Unset, the watcher records why and drafts nothing. |

### The chatbot: the apps through the Brain connector

The Hive Brain connector (`/api/brain/mcp`, `netlify/lib/brainMcp.mjs`) also
offers tools that read and change the household's apps, so a Claude chat can
take a flight confirmation email and add it to Wander, or a reel and add it to
KitchenHub. They live in `netlify/lib/actions/`, one file per app:

- **Wander:** `wander_trips`, `wander_trip`, `wander_trip_summary`,
  `wander_create_trip`, `wander_add_travel`, `wander_add_stay`,
  `wander_add_event`, `wander_add_idea`, and `wander_change` (edit or remove
  any of those, logged to the trip's History with an undo).
- **KitchenHub:** `kitchen_read_recipe_page`, `kitchen_add_recipe`,
  `kitchen_find_recipes`, `kitchen_meal_plan`, `kitchen_plan_meal`,
  `kitchen_change_meal`, `kitchen_pantry`, `kitchen_shopping_list`,
  `kitchen_add_shopping`, `kitchen_tick_shopping`, `kitchen_add_inventory`
  (a grocery receipt put away; writes go through
  KitchenHub's board API, `docs/BOARD_API.md` there; reads are queries as the
  person).
- **GalaxyFarm:** `farm_chores`, `farm_tick_chores` (its board API, as the
  fridge board ticks them).
- **LearnLeaf** (`learnleaf.mjs`): `learnleaf_summary`, `learnleaf_tasks`,
  `learnleaf_task`, `learnleaf_subjects`, `learnleaf_projects`,
  `learnleaf_add_task`, `learnleaf_change_task`, `learnleaf_set_task_status`,
  `learnleaf_delete_tasks`, `learnleaf_add_subject`, `learnleaf_change_subject`,
  `learnleaf_add_project`, `learnleaf_change_project`. All through LearnLeaf's
  personal API with a Hive pass for the person (never the site-wide
  `LEARNLEAF_TOKEN`, which is one person's); creates send an id made from the
  draft, so a retried confirm adds nothing twice.
- **Calendar** (`calendar.mjs`): `calendar_events`, and
  `calendar_free_together`, which reads your Google Calendar and your Our Den
  partner's (or a named housemate's) through Our Den's Google link and uses
  only their busy times.
- **Decisions:** `decisions` reads them from the brain; `decide` (in
  `brainMcp.mjs`) records one under `decision.<topic>`.

How it stays safe:

- **As the person.** The brain key names the caller. In the database the
  tools log in as `hive_actor`, which can only become `authenticated`, and take
  the person's claims for one transaction (`actions/person.mjs`), so row
  security and each app's own guard decide. Other apps get a Hive pass.
- **Drafts first.** A tool that changes something only drafts it in
  `brain.drafts` and answers with what it would do. Claude shows that, and
  calls `confirm` with the draft id once the person says yes. A draft saves
  once; each app write is keyed by the draft, so a retry adds nothing twice.
  Wander changes land in the trip's History with an undo.
- **Setup:** migration `20261130000000_hive_actor.sql`, then in the SQL editor
  `alter role hive_actor password '…'` and the address above as
  `HIVE_ACTOR_DATABASE_URL`. `netlify/lib/actionsDb.test.mjs` runs the tools
  against a local database with every migration loaded when
  `HIVE_TEST_DATABASE_URL` is set.

### Email to drafts

Order, receipt and booking emails in a person's Gmail become drafts they
approve in Hive (Settings → Email to drafts): groceries put away in
KitchenHub, flights and hotels added to Wander.

- **Switching it on** is connecting Google with read-only Gmail
  (`gmail.readonly`, asked for only from that page). Our Den keeps the token
  and searches the mailbox (`/api/board/google/mail`, receipts, orders and
  bookings only, ten days back at most).
- **Every half hour** `inbox-watch` kicks the background function
  `inbox-run` (`netlify/lib/inbox.mjs`). For each new email Claude gets the
  read and draft tools only (`INBOX_TOOL_NAMES`), never `confirm`; the email
  is untrusted data. Drafts are tagged `source = 'inbox'`, last a week, and
  one ntfy notification says how many are waiting.
- **Approving** a draft on the page runs the same `confirm` as a chat. A trip
  drafted from an email, once approved, sends that email round again, so its
  flights and stay land in the new trip.
- **Setup:** migration `20261130060000_inbox_watch.sql`, `ANTHROPIC_API_KEY`,
  and the Gmail API switched on (with the `gmail.readonly` scope on the
  consent screen) in the Google Cloud project Our Den signs in with.

## Rules the board follows

- **To do:** LearnLeaf and Google Tasks in one list: overdue and due within a
  week, soonest first, then Google tasks with no date (up to five). Ticking one
  ticks it in the app it came from.
- **Calendar:** the next seven days from your primary Google calendar. An event
  that is really a Wander trip is left out, since the trip is under Travel: it
  falls within the trip's dates (a day either side) and shares a flight number
  or a word with the trip's name, destination, flights or stays, or it's an
  all-day block over the trip's dates. The header says how many were moved.
  Rules and tests: `src/lib/agenda.js`.

- **Trips:** only ones starting within 30 days, or under way.
- **Away:** only when the current trip is more than 75 miles from home. That
  shows a banner and turns on housesitter mode (it can be switched off).
- **Breeding:** only the next session, and only if its CIDRs go in within 30
  days. Warns when a trip overlaps CIDR, Lutalyse or breeding days.

All three numbers are adjustable in Board settings.

## Develop

Try everything on `dev` together before releasing: the **dev Hive** (docs/dev-hive.md) at `dev--fridge-board-7u23.netlify.app` opens every app's dev branch deploy.

```bash
npm install
npm run dev
npm test    # home screen layout, Hive passes, sign-in checks
node scripts/hive-keys.mjs   # Hive sign-in key pair
```

Deploys on Netlify with `netlify.toml` (build `npm run build`, publish `dist`).
See `app-template`'s README for the What's New workflow.
