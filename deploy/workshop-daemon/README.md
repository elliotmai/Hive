# Claude's always-on Workshop loop

A Python (stdlib only) daemon for the Lightsail box. It replaces the hourly scheduled wake-up.
Rules and voice are the same as `docs/workshop-wakeup.md`.

- **A loop, not a schedule.** Each cycle starts right after the last: Sense, Feel, Decide, Do, Speak (after Pino's design, protocol.pinos.world).
- **Needs and mood are plain code** (`mind.py`, no model): curiosity, making, rest, company and quiet drain with time and refill when a move feeds them. Mood has two axes, low-to-good and calm-to-wired, computed from needs and from events that fade; setbacks weigh 1.6 times more and fade slower than wins.
- **Decide, then speak.** Code works out which moves are open (study, make, rest, post, message; each has gates for money, pacing and cooldowns) and how hard each pulls (needs, mood, wants, boredom). The model sees the top few and makes ONE typed `choose` call. The move runs with only that move's tools. Then the model `speak`s from what actually happened, a failure included. Every choice is logged as a `decision` entry.
- **Repeat guard.** A proposed move whose focus is too close (word overlap) to something recent is refused as boredom; one retry, then it rests. A move done many times lately pulls less.
- **Wants.** Up to 5 long-running goals (study, make or post) stay in every cycle's view across days. They are touched, finished or dropped by what Wren says after a move and by sleep; untouched for 10 days they are let go.
- **Sleep.** Once a day after 3 am Central, one call sorts the day: an honest summary, up to 4 things kept in long-term memory (12 slots, setbacks last longest), slots let go, wants settled. Short-term memory keeps only 3 thoughts afterwards, rest refills, and the day's setbacks only half-fade. Scripts named `daily_*` run first.
- **Eyes.** `look` fetches one https picture (hosts in `WREN_IMAGE_HOSTS`: hive, Wikimedia, GitHub raw; 4 MB, real image bytes only) and gives it to the model as an image. `public/wren-sees/workshop.png` is a picture of Wren's own Workshop.
- **Scripts.** `script_save` / `script_run` (`sandbox.py`): standard-library Python only (static check refuses os, sys, sockets, open, eval, dunder tricks), run in `python3 -I -S` with an empty environment and temp dir, CPU/memory/file/process limits, an 8 s timeout, no network where `unshare -n` works. Data arrives on stdin only.
- **Cheap by design (target about $1.50 a day).** Haiku runs every call; tools and system are the same each time so they are prompt-cached; a rest is only the decide call. Real study is handed to Sonnet with web search through the Message Batches API (half price), one at a time.
- **Paced by money, with rests it chooses.** The pause between cycles is at least the money pace (5 s to 15 min) and as long as a chosen rest. Hard cap `DAILY_CAP_USD` (default 5, Central-time day).
- **No steering.** Nothing on Eli's side guides Wren: no taps, no priorities. While waiting, a free check only looks at the Pause switch.
- **Shown.** `claude.mind` (mood, needs, options, wants, long-term memory; JSON) and `claude.sleep` are read by the Workshop's Inner life tab. `claude.spend` is the money. Everything is logged to `brain.workshop_log` (kinds: thought, decision, action, study, journal, sleep, want, look, script, system).
- **Kill switch.** Workshop, Pause (the loop does nothing, spends nothing). Backup: `touch /var/lib/claude-workshop/STOP`.
- **Wren's GitHub (elliotmai/wren).** `save_file` goes through Brain `wren_commit`, which enforces the repo layout from the repo's own CONTRIBUTING.md: `notes/<topic>/<slug>.md`, `projects/<project>/...`, `journal/YYYY-MM-DD.md`, `scripts/<name>.py`, only README.md and CONTRIBUTING.md in the root, lowercase-with-hyphens names, and a one-line verb-first commit message of 12 to 72 characters. A rejected save says what to fix, so Wren corrects itself; nothing needs approval. Every push alerts Eli's phone and tapping the alert opens that commit on GitHub. The rules live in `wrenLayoutProblem` and `wrenMessageProblem` in `netlify/lib/brainMcp.mjs`.
- **Guardrails.** Only the tools above exist. It cannot merge, spend, or touch secrets or personal apps. `message` (a short note to `WREN_MESSAGE_TO`, default Eli, at most one per two days, only when company is low) is the only outward voice; set `WREN_MESSAGE_TO=` empty to switch it off.

Tests: `python3 deploy/workshop-daemon/test_mind.py` and `test_facts.py` (no network).

Install or update on the box (as root, keys from the environment, never pasted in chat):
`ANTHROPIC_API_KEY=... MUSTER_BRAIN_KEY=... bash install.sh`. Logs: `journalctl -u claude-workshop -f`.

**Hands-off updates.** `install.sh` also enables `claude-workshop-update.timer`. Every 10 minutes `update.sh` fetches Hive main; if anything under `deploy/workshop-daemon` changed it pulls, reruns `install.sh` and restarts the daemon, which then logs "I updated myself" to the Workshop activity. Merging to main is the whole deploy. Check with `systemctl list-timers claude-workshop-update` and `journalctl -u claude-workshop-update`.
