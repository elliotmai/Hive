# Ask Hive

One assistant behind every app's Ask bar. Plan: project thread "Plan better
chatbots for every app".

- **Server**: `netlify/functions/ask.mjs` (`POST /api/ask`, `/api/ask/confirm`,
  `GET|DELETE /api/ask/facts`) and `netlify/lib/ask.mjs`. Wander's old routes
  (`/api/wander/chat`) run on the same code with `app: 'wander'`.
- **Per-app tools**: `APPS` in `ask.mjs`. Each app lists the action tools
  (`netlify/lib/actions`) Claude may call and a short `focus` text. Nothing can
  call `confirm`; Claude only drafts, the person taps Confirm in the panel.
  To add an app: add an entry, add its id to `EXAMPLES` in
  `src/hive/shell/askApi.js`, pass `assist: true` in its `ask` prop.
- **Streaming**: send `accept: application/x-ndjson` and read `{status}` lines,
  then `{reply, drafts}` (or `{error}`).
- **Facts**: `brain.ask_facts`, saved only when the person asks (`ask_remember`
  is a draft like every write), listed and deletable in the panel (brain icon).
- **Cap and measuring**: `brain.ask_log` (app, tool names, draft count, ok, ms;
  never the text). 150 asks per person per day.
- **Client**: `src/hive/shell/AskPanel.jsx` + `src/styles/ask.css` are
  self-contained (React + Phosphor only) so they can move to a shared kit;
  `askApi.js` is Hive's adapter. `AskBar` takes `assist` (open the panel) and
  `onAsk` may return `false` to hand a question over after the app's instant
  add path declined it (`askIntent.js`).
- Apps in other repos (KitchenHub, GalaxyFarm) call Hive's `/api/ask` the way
  Wander does (see tripplan `src/lib/chat.js`).
- Not in the bar: Wren (no tools by design), personal apps (journal, drinks).

## Voice (Apple Shortcut)

`POST /api/brain/voice` (`netlify/functions/brain-voice.mjs`,
`netlify/lib/voice.mjs`): an iPhone Shortcut sends dictated words with the
person's brain key (`Authorization: Bearer hb_…`, never in a URL) and speaks
the plain-text reply. Claude's own Siri chat can't show approval screens, so
writes from there are refused. This route uses the `voice` app in `ask.mjs`
(`autoSave: true`, never offered on `/api/ask`): a task, note or shopping
item is saved at once (the same draft-then-commit code, confirmed in the same
call); everything else is read-only. 20 asks per 10 minutes plus the daily cap.
