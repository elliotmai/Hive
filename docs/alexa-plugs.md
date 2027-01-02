# Plugs and temperatures by voice

"Alexa, ask ranch hive how warm the living room is" and "turn off the laundry room light".

## Temperatures

`house_temps` (netlify/lib/actions/house.mjs) reads the latest raw rows of
`pool.readings` as the speaker's household. Sensors report °C and are spoken in
°F; each reading says how old it is, and one older than 30 minutes is flagged.
Sensors with `alive: false` are skipped. Some rows hold only weather, so the
latest value is taken per sensor across the last three hours.

## Plugs

Only three plugs, only on or off: Living Room Light 1, Living Room Light 2,
Laundry Room Light. Anyone in the room can switch them (same as Alexa today).
No cameras, no Blink.

Hive never reaches into the house. `plug_set` puts a request in
`brain.plug_requests` and waits up to 2.5 seconds for the answer. Home Assistant
at home calls out to Hive to collect it:

```
GET  https://<hive>/api/plugs?wait=8        Authorization: Bearer <key>
  -> { "requests": [ { "id", "plug", "action": "on"|"off", "created", "expires" } ] }

POST https://<hive>/api/plugs/report        Authorization: Bearer <key>
  { "id": "<request id>", "ok": true|false, "changed": true|false, "detail": "short note" }
  -> 200 { ok: true }   409 if that request is not waiting for a report
```

- `wait` (1 to 8 seconds) holds the call until a request arrives, so Alexa gets
  an answer fast. Poll again right away. Without `wait` it answers at once.
- Each request is handed out once. It expires 30 seconds after it was made and is
  never run late. A newer ask for the same plug replaces one still waiting.
- `changed: false` means the plug was already in that state ("already off").
- The key can do nothing but these two calls, for one household
  (`PLUG_HOUSEHOLD_ID`). Dev: https://dev--fridge-board-7u23.netlify.app.

Environment (Hive site, branch-deploy context on dev): `PLUG_QUEUE_KEY_HASH` (SHA-256 hex of the key; the key itself
stays in Home Assistant),
`PLUG_HOUSEHOLD_ID`. Migration: `20270102010000_plug_queue.sql`.
