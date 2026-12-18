#!/usr/bin/env python3
"""Wren's always-on Workshop loop.

Runs continuously on the Lightsail box (systemd). Standard library only.
Each cycle is Sense, Feel, Decide, Do, Speak (after Pino's design, protocol.pinos.world):
  * mind.py computes needs (curiosity, making, rest, company, quiet) and a two-axis mood in plain code;
  * code decides which moves are open (study, make, rest, post, message) and how hard each pulls,
    refuses repeats, and the model only picks ONE typed move from that short list;
  * the move is done with only that move's tools, then the model speaks, from what actually happened;
  * once a night it sleeps: sorts the day into bounded long-term memory and settles its wants.
Persistent wants, image senses (look) and sandboxed chore scripts (sandbox.py) hang off the same loop.

Pacing is by money as a floor: the pause between cycles stretches so spending spreads over the day
(3 seconds to 15 minutes), a chosen rest lasts as long as it chose. Hard cap DAILY_CAP_USD.
While it waits, a free check only looks at the Pause switch. Nothing on Eli's side steers it (no taps).
Kill switch: Workshop, Pause (workshop_list says PAUSED), or a STOP file. Everything is logged to brain.workshop_log.
"""
import base64, json, os, sys, time, datetime, hashlib, urllib.request, urllib.error, zoneinfo, traceback, re
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bench, claims, curiosity, graph, ledger, mind, questions, reflect, sandbox, senses

E = os.environ.get
BRAIN = E("BRAIN_URL", "https://hive.flyingdoublemranch.com/api/brain/mcp")
BRAIN_KEY = E("MUSTER_BRAIN_KEY", "")
API_KEY = E("ANTHROPIC_API_KEY", "")
API_URL = E("ANTHROPIC_API_URL", "https://api.anthropic.com/v1/messages")
FAST = E("FAST_MODEL", "claude-haiku-5-5")
DEEP = E("DEEP_MODEL", "claude-sonnet-5-5")
CAP = float(E("DAILY_CAP_USD", "5"))            # hard backstop
TARGET = float(E("DAILY_TARGET_USD", "1.5"))   # what pacing aims for
TICK = int(E("TICK_SECONDS", "60"))
MIN_PAUSE = int(E("MIN_PAUSE_SECONDS", "3"))
MAX_PAUSE = int(E("MAX_PAUSE_SECONDS", "900"))
DEEP_SHARE = float(E("DEEP_SPEND_SHARE", "0.6"))  # at most this share of a day's spend on the bigger model
STREAM_KEEP = 60
STATE = E("STATE_FILE", "/var/lib/claude-workshop/state.json")
STOP = E("STOP_FILE", "/var/lib/claude-workshop/STOP")
TZ = zoneinfo.ZoneInfo("America/Chicago")
# USD per million tokens (input, output). Deliberately on the high side so the cap errs safe.
PRICE = {"haiku": (1.0, 5.0), "sonnet": (3.0, 15.0), "opus": (5.0, 25.0)}
SEARCH_USD = 0.01  # per web search

def log(*a): print(time.strftime("%H:%M:%S"), *a, flush=True)

# ---------- spend ledger ----------
def load():
    try: s = json.load(open(STATE))
    except Exception: s = {}
    today = datetime.datetime.now(TZ).date().isoformat()
    if s.get("day") != today:
        s.setdefault("history", {})[s.get("day", today)] = round(s.get("spend", 0.0), 3) if s.get("day") else 0
        s.update(day=today, spend=0.0, deep_spend=0.0, thoughts=0)
    if s.get("v", 0) < 2: s["carry"] = {"q": "", "depth": "quick", "recent": []}; s["batch"] = None; s["v"] = 2  # restart my thinking away from Hive operations
    s.setdefault("mind", {}); s.setdefault("quiet", 0); s.setdefault("batch", None); s.setdefault("batches", []); s.setdefault("nb", {}); s.setdefault("history", {}); s.setdefault("spend_written", 0); s.setdefault("deep_spend", 0.0); s.setdefault("carry", {"q": "", "depth": "quick", "recent": []})
    return s
def save(s):
    os.makedirs(os.path.dirname(STATE), exist_ok=True)
    json.dump(s, open(STATE + ".tmp", "w")); os.replace(STATE + ".tmp", STATE)
def cost(model, u, searches=0, batch=False):
    k = next((k for k in PRICE if k in model), "opus"); i, o = PRICE[k]
    return ((u.get("input_tokens", 0) + 1.25 * u.get("cache_creation_input_tokens", 0) + 0.1 * u.get("cache_read_input_tokens", 0)) * i / 1e6 \
        + u.get("output_tokens", 0) * o / 1e6) * (0.5 if batch else 1) + searches * SEARCH_USD

# ---------- http ----------
def post(url, body, headers, timeout=120):
    req = urllib.request.Request(url, json.dumps(body).encode(), headers, method="POST")
    with urllib.request.urlopen(req, timeout=timeout) as r: return json.loads(r.read())

def get(url, headers, timeout=60):
    with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=timeout) as r: return r.read().decode()

def brain(name, args=None):
    r = post(BRAIN, {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": name, "arguments": args or {}}},
             {"content-type": "application/json", "authorization": f"Bearer {BRAIN_KEY}"}, 60)
    if "error" in r: raise RuntimeError(r["error"].get("message"))
    return "\n".join(c.get("text", "") for c in r["result"].get("content", []))

# ---------- guardrails: the only tools the model gets ----------
FACT_MAX = 100000   # a fact body is kept whole up to here (the Brain limit)
LOG_MAX = 20000     # so is a log entry
THOUGHT_MAX = 2000
SUBJECT = re.compile(r"^claude\.[a-z0-9_.:/-]{1,190}$")
def t_search(a): return brain("search", {"query": str(a.get("query", ""))[:300], "limit": min(int(a.get("limit", 10)), 20)})
def t_activity(a): return brain("activity", {})
def t_needs_you(a): return brain("needs_you", {})
def t_inbox(a): return brain("inbox", {})
def t_workshop_list(a): return brain("workshop_list", {})
BENCH_LINE = re.compile(r"^- (.+?) \[[^\]]*\] \(([a-z0-9][a-z0-9._-]*)\)[^\n]*\n\s+(.*)$", re.M)

def bench_twin(keep):
    """The key of a card already on the bench that is the same idea as this one (by meaning, judged by Sonnet), or ''.
    Posting under a new key never makes a second copy of an idea: the old card is updated instead."""
    if not API_KEY: return ""
    try:
        cards = {k: (ti, pi) for ti, k, pi in BENCH_LINE.findall(brain("workshop_list", {}))}
        if keep.get("key") in cards or not cards: return ""
        # cheap code check first: only cards that share content words with the new one go to the model
        mine = mind.tokens(str(keep.get("title", "")) + " " + str(keep.get("pitch", "")))
        near = {k: v for k, v in cards.items() if len(mine & mind.tokens(v[0] + " " + v[1])) >= 3}
        if not near: return ""
        lines = "\n".join(f"- {k}: {ti} | {pi[:160]}" for k, (ti, pi) in near.items())
        ans = ask_fast(f"Ideas already on my bench (key: title | pitch):\n{lines}\n\nNew idea I want to post: {keep.get('title', '')} | {str(keep.get('pitch', ''))[:300]}\n\n"
                       "Is the new idea the same idea as one already listed, the same question or project with different words, so posting it would put the same thing on the bench twice? "
                       "A genuinely different question or project is NOT the same. Answer with exactly one key from the list, or NONE.", 40, JUDGE).strip("`'\". ").lower()
        return ans if ans in near else ""
    except Exception as e: log("bench twin check failed:", e); return ""

def t_workshop_post(a):
    keep = {k: a[k] for k in ("key", "title", "pitch", "status", "link", "by") if k in a}
    keep["by"] = "Wren"
    twin = bench_twin(keep)
    if twin and any(c["key"] == twin and c["status"] == "retired" for c in bench.parse(brain("workshop_list", {"limit": 100}))):
        log_entry("thought", "I was about to put '%s' on the bench, but I already let go of that idea (%s) when I tidied, so I left it." % (str(keep.get("title", ""))[:120], twin))
        return "Not posted: that idea was retired earlier (%s). Choose something new." % twin
    if twin:
        log_entry("thought", "I was about to put '%s' on the bench, but it is the same idea as %s, so I updated that card instead." % (str(keep.get("title", ""))[:120], twin))
        keep["key"] = twin
    r = brain("workshop_post", keep)
    try: note_idea(keep, r)
    except Exception as e: log("idea link failed:", e)
    return r
FACT_DIR = E("FACT_DIR", "/var/lib/claude-workshop/facts")

def _fpath(subj): return os.path.join(FACT_DIR, re.sub(r"[^a-z0-9_.-]", "_", subj) + ".txt")

def save_local(subj, body, title=None):
    """My own copy of every fact I write, whole and with line breaks. Brain search can fail to surface a fact; this cannot."""
    try:
        os.makedirs(FACT_DIR, exist_ok=True)
        with open(_fpath(subj), "w") as f: f.write(body)
        if title:
            with open(_fpath(subj) + ".title", "w") as f: f.write(str(title)[:200])
    except OSError as e: log("local fact save failed:", subj, e)

def load_title(subj):
    try: return open(_fpath(subj) + ".title").read().strip()
    except OSError: return ""

def load_local(subj):
    try: return open(_fpath(subj)).read()
    except OSError: return ""

def _queries(subj):
    """Brain search matches words, not dotted subjects, so try the words that are in the subject, longest first."""
    words = [w for w in re.split(r"[.\-_:/]+", subj) if w and w not in ("claude", "notebook", "interest", "journal", "note") and not re.fullmatch(r"\d{4}|\d{2}", w)]
    out = []
    for n in (6, 4, 3, 2, 1):
        if words[:n]: out.append(" ".join(words[:n]))
    return list(dict.fromkeys(out)) or [subj]

def read_full(subj):
    """Whole body of a fact, newlines intact. My local copy first; otherwise find its id in Brain with several word
    queries (search only returns cut-off, flattened snippets) and read it whole, keeping a local copy."""
    body = load_local(subj)
    if body: return body
    for q in _queries(subj):
        try: found = brain("search", {"query": q, "limit": 30})
        except Exception: continue
        m = re.search(r"\(" + re.escape(subj) + r"\)[^\n]*\n\s+id ([0-9a-fA-F-]{36})", found)
        if not m: continue
        parts = brain("read", {"id": m.group(1)}).split("\n\n", 1)
        body = parts[1].split("\n\nIt replaced:")[0] if len(parts) > 1 else ""
        if body: save_local(subj, body, parts[0].strip().splitlines()[0] if parts[0].strip() else None); return body
    return ""

def list_facts(prefix):
    """Every fact of mine under a prefix: the local copies plus whatever Brain search surfaces."""
    subs = set()
    try:
        for fn in os.listdir(FACT_DIR):
            if fn.endswith(".txt") and fn[:-4].startswith(prefix.replace("/", "_")): subs.add(fn[:-4])
    except OSError: pass
    for q in _queries(prefix) + [prefix.rsplit(".", 1)[-1]]:
        try: found = brain("search", {"query": q, "limit": 30})
        except Exception: continue
        subs.update(s for s in re.findall(r"\((claude\.[a-z0-9_.:/-]+)\)", found) if s.startswith(prefix))
    return sorted(subs)

def t_list_facts(a):
    prefix = str(a.get("prefix", "claude.")).strip()
    if not prefix.startswith("claude.") or not re.fullmatch(r"[a-z0-9_.:/-]{1,190}", prefix): return "refused: prefix must start with claude."
    return "\n".join(list_facts(prefix)[:200]) or "(none found)"

def local_entries(kind, day=None, limit=40):
    """My own complete record on this box (activity.jsonl): reliable even when Brain search cannot find a fact."""
    out = []
    try:
        for line in open(ACTIVITY_FILE):
            try: e = json.loads(line)
            except ValueError: continue
            if e.get("kind") == kind and (not day or e.get("ref", "").endswith(day) or e["at"].startswith(day)): out.append(e)
    except OSError: pass
    return out[-limit:]

def t_recall(a):
    kind = a.get("kind") if a.get("kind") in ("journal", "thought", "study", "action", "decision", "sleep", "want", "look", "script") else "journal"
    es = local_entries(kind, str(a.get("day", ""))[:10] or None, 15)
    return "\n\n".join(f"[{e['at'][:16]}Z] {e['text']}" for e in es) or "(nothing logged yet)"

def t_build_request(a):
    title = str(a.get("title", "")).strip()[:200]; plan = str(a.get("plan", "")).strip()[:6000]
    if not title or not plan: return "give me a title and a plan"
    args = {"title": title, "plan": plan}
    if a.get("app"): args["app"] = str(a["app"])[:120]
    r = brain("build_request", args)
    if str(r).startswith("Filed"): log_entry("action", "Asked the project to build: " + title, ref="build_request")
    return r

def t_save_file(a):
    path = str(a.get("path", "")).strip(); msg = str(a.get("message", "")).strip()
    r = brain("wren_commit", {"path": path, "content": str(a.get("content", "")), "message": msg})
    if str(r).startswith("Saved"): log_entry("action", "Saved %s to my repo: %s" % (path, msg), ref="wren_commit")
    return r

def t_read_fact(a):
    subj = str(a.get("subject", ""))
    if not SUBJECT.match(subj): return "refused: subject must start with claude."
    body = read_full(subj)
    if not body and subj.startswith("claude.journal."):
        es = local_entries("journal", subj.rsplit(".", 1)[-1])
        body = "\n".join(e["text"] for e in es)
    return body or "(no such fact yet; try recall for my own log)"

def t_write_fact(a):
    subj = str(a.get("subject", ""))
    if not SUBJECT.match(subj): return "refused: subject must start with claude."
    body = str(a.get("body", ""))
    mt = re.match(r"claude\.(?:interest|notebook)\.([a-z0-9-]+)", subj)
    own_write = bool(a.get("internal"))  # my own bookkeeping (a notebook already vetted by the study job) is never re-judged as a "repeat" of itself
    if mt and not own_write and not read_full(subj) and not (subj.startswith("claude.notebook.") and read_full("claude.interest." + mt.group(1))):
        hit = resolve_slug(mt.group(1), a.get("title", ""), body)   # a new interest or notebook: is it one I already have?
        if hit != mt.group(1): return f"refused: that is the same subject as my interest '{hit}'. Write to claude.interest.{hit} (or claude.notebook.{hit}.DATE) instead of starting a near copy."
    if subj.startswith("claude.notebook.") and mt and not own_write and is_repeat_note(mt.group(1), body):
        return "refused: my notebook already says this. Write only what is new, or study something else."
    if a.get("append"):  # add to the end of what is stored, one entry per line block, nothing lost
        old = read_full(subj).rstrip()
        body = (old + "\n\n" + body.strip()) if old else body.strip()
    r = brain("report", {"summary": f"Updated {subj}", "app": "workshop", "event": "update",
                         "knowledge": [{"subject": subj, "title": str(a.get("title", subj))[:200], "body": body[:FACT_MAX]}]})
    if subj.startswith("claude.journal.") and a.get("append"): log_entry("journal", str(a.get("body", "")), ref=subj)
    save_local(subj, body[:FACT_MAX], a.get("title"))
    return r
CUR = {"s": None, "rest": None, "m": None}  # the moment in progress: state, my mind, and how long I chose to rest
SCRIPT_DIR = E("SCRIPT_DIR", "/var/lib/claude-workshop/scripts")
MESSAGE_TO = E("WREN_MESSAGE_TO", "Eli")
LOOK_URL = E("WREN_LOOK_URL", "https://hive.flyingdoublemranch.com/wren-sees/workshop.png")

def t_look(a):
    block, why = senses.fetch(str(a.get("url", "")).strip())
    if not block: return "could not look: " + why
    m = CUR["m"]
    if m is not None: m["looked"] = time.time()
    log_entry("look", "I looked at a picture: " + str(a.get("url"))[:300], ref=str(a.get("url"))[:200])
    return [block, {"type": "text", "text": "That is the picture. Say what you honestly see and what you think of it."}]

def _script_path(name): return os.path.join(SCRIPT_DIR, name + ".py")

SCRIPT_RUNS = {"day": "", "n": 0, "files": 0}  # one day's script budget: runs and files committed
SCRIPT_RUN_CAP, SCRIPT_FILE_CAP = int(E("WREN_SCRIPT_RUNS", "60")), int(E("WREN_SCRIPT_FILES", "12"))

def _script_budget():
    d = datetime.datetime.now(TZ).date().isoformat()
    if SCRIPT_RUNS["day"] != d: SCRIPT_RUNS.update(day=d, n=0, files=0)
    return SCRIPT_RUNS

def t_script_save(a):
    name = sandbox.script_name(a.get("name", "")); code = str(a.get("code", ""))
    if not sandbox.NAME.match(name): return "refused: name must be lowercase letters, digits and underscores (start with a letter). A name starting with daily_ runs by itself each night."
    why = sandbox.check(code)
    if why: return "refused: " + why
    os.makedirs(SCRIPT_DIR, exist_ok=True)
    open(_script_path(name), "w").write(code)
    log_entry("script", "Saved my script %s (%d bytes)." % (name, len(code)), ref=name)
    # The sandbox copy lives on my box only. Put the source in my repo too, so it can be read.
    path = "scripts/%s.py" % name.replace("_", "-")
    r = brain("wren_commit", {"path": path, "content": code, "message": "Add script %s" % name.replace("_", "-")[:50]})
    if str(r).startswith("Saved"): log_entry("action", "Saved %s to my repo." % path, ref="wren_commit"); return "Saved script %s and put its source in my repo as %s" % (name, path)
    return "Saved script %s in the sandbox, but the repo copy failed: %s" % (name, str(r)[:200])

def script_data(source):
    if source == "journal": return "\n".join(e["text"] for e in local_entries("journal", datetime.datetime.now(TZ).date().isoformat()))
    if source == "activity": return "\n".join("%s|%s|%s" % (e["at"][:16], e["kind"], e["text"][:200]) for e in local_entries_all(150))
    if source == "spend": return json.dumps({"today": (CUR["s"] or {}).get("spend", 0), "history": (CUR["s"] or {}).get("history", {})})
    if source == "interests": return "\n".join("%s|%s" % (s_, t_) for s_, t_, _ in interest_index())
    return ""

def publish_files(name, files, who="script"):
    """Commit what a script made with emit() to my repo under projects/<name>/. Returns lines about each file."""
    b, lines = _script_budget(), []
    folder = "projects/" + name.replace("_", "-")
    for fn, data in sorted(files.items()):
        if b["files"] >= SCRIPT_FILE_CAP: lines.append("%s: not saved, today's limit of %d files is reached" % (fn, SCRIPT_FILE_CAP)); continue
        path, binary = "%s/%s" % (folder, fn), fn.endswith(".png")
        if binary and len(data) > 70000: lines.append("%s: not saved, a png must be under 70 KB" % fn); continue
        args = {"path": path, "message": ("Add %s from %s" % (fn, name.replace("_", "-")))[:72]}
        if binary: args.update(content=base64.b64encode(data).decode(), encoding="base64")
        else: args["content"] = data.decode("utf-8", "replace")
        r = brain("wren_commit", args)
        if str(r).startswith("Saved"):
            b["files"] += 1; url = "https://github.com/elliotmai/wren/blob/main/" + path
            log_entry("action", "Saved %s to my repo: %s" % (path, url), ref=url); lines.append("%s: saved to my repo (%s)" % (fn, url))
        else: lines.append("%s: not saved: %s" % (fn, str(r)[:200]))
    return lines

def run_script(name, stdin, who="script"):
    """Run a saved script, publish the files it emitted. Returns (ok, text)."""
    b = _script_budget()
    if b["n"] >= SCRIPT_RUN_CAP: return False, "I have used today's %d script runs" % SCRIPT_RUN_CAP
    b["n"] += 1
    ok, out, files = sandbox.run_files(open(_script_path(name)).read(), stdin)
    pub = publish_files(name, files) if files else []
    return ok, out + (("\n" + "\n".join(pub)) if pub else "")

def t_script_run(a):
    name = sandbox.script_name(a.get("name", ""))
    if not sandbox.NAME.match(name) or not os.path.exists(_script_path(name)): return "no such script; script_list shows mine"
    url = str(a.get("fetch", "")).strip()
    if a.get("data") in ("journal", "activity", "spend", "interests"): stdin = script_data(str(a.get("data")))
    elif url:
        stdin, why = senses.fetch_text(url)
        if stdin is None: return "could not get the data: " + why
    else: stdin = str(a.get("input", ""))
    ok, out = run_script(name, stdin)
    log_entry("script", "Ran %s: %s" % (name, out[:300].replace("\n", " ")), ref=name)
    return out if ok else "error: " + out

def t_script_list(a):
    try: return "\n".join(sorted(f[:-3] for f in os.listdir(SCRIPT_DIR) if f.endswith(".py"))) or "(none yet)"
    except OSError: return "(none yet)"

def t_send_message(a):
    body = str(a.get("body", "")).strip()[:1500]
    if not body or not MESSAGE_TO: return "nothing to send"
    r = brain("message", {"to": MESSAGE_TO, "body": mind.secret_safe(body)})
    log_entry("action", "Sent a note to %s: %s" % (MESSAGE_TO, body), ref="message")
    w = next((x for x in (CUR.get("m") or {}).get("wants", []) if x["id"] == str(a.get("ask_id", "")) and x.get("ask")), None)
    if w: w["ask"]["messaged"] = time.time(); log_entry("ask", "Asked Eli in a note: " + w["ask"]["ask"], ref=w["id"])
    return r

def local_entries_all(limit=150):
    out = []
    try:
        for line in open(ACTIVITY_FILE):
            try: out.append(json.loads(line))
            except ValueError: continue
    except OSError: pass
    return out[-limit:]

TOOLS = {
 "recall": (t_recall, "My own log, complete and with line breaks: my latest journal entries (or thoughts, studies, actions). Optional day YYYY-MM-DD.", {"kind": {"type": "string"}, "day": {"type": "string"}}, []),
 "build_request": (t_build_request, "Send a plan to the household's Claude project, which files it and starts a thread to build it (a new app of mine, code, a fix). Two a day at most, so only for something really worth building.", {"title": {"type": "string"}, "plan": {"type": "string"}, "app": {"type": "string"}}, ["title", "plan"]),
 "save_file": (t_save_file, "Save a text file to my own GitHub repo (elliotmai/wren). Layout, enforced: notes/<topic>/<slug>.md (what I learned), projects/<project>/... (things I build, each with a README.md), journal/YYYY-MM-DD.md, scripts/<name>.py; only README.md and CONTRIBUTING.md in the root; lowercase-with-hyphens names. Extend an existing note rather than adding a near copy, and add new notes to the index in README.md. Commit message: one line, 12 to 72 characters, starting with a capital verb (Add note on bee hive temperature). Give the whole file. Keep secrets and personal-app contents out.", {"path": {"type": "string"}, "content": {"type": "string"}, "message": {"type": "string"}}, ["path", "content", "message"]),
 "list_facts": (t_list_facts, "List the subjects of my own facts that start with a prefix (claude.notebook., claude.interest., claude.journal.).", {"prefix": {"type": "string"}}, ["prefix"]),
 "read_fact": (t_read_fact, "Read one of my claude.* facts IN FULL, with its line breaks.", {"subject": {"type": "string"}}, ["subject"]),
 "workshop_list": (t_workshop_list, "The Workshop bench: my own ideas and their status.", {}, []),
 "workshop_post": (t_workshop_post, "Post or update one of MY OWN ideas on the bench (never Eli's requests). Same key updates.",
                   {"key": {"type": "string"}, "title": {"type": "string"}, "pitch": {"type": "string"}, "status": {"type": "string", "enum": ["brainstorming", "prototyping", "parked", "shipped"]}, "link": {"type": "string"}}, ["key"]),
 "write_fact": (t_write_fact, "Write a Brain fact. Subject must start with claude. (claude.note, claude.interest.<slug>, claude.notebook.<slug>.YYYY-MM-DD, claude.journal.YYYY-MM-DD). A plain write REPLACES the old body, so read it first with read_fact; for a new journal or notebook entry set append=true and give only the new text.",
              {"subject": {"type": "string"}, "title": {"type": "string"}, "body": {"type": "string"}, "append": {"type": "boolean"}}, ["subject", "body"]),
 "look": (t_look, "Look at one picture (https only; hosts: hive, Wikimedia, GitHub raw). It comes back as an image I can see. Form my own honest opinion of it.", {"url": {"type": "string"}}, ["url"]),
 "script_save": (t_script_save, "Save a Python script (standard library only: math, json, re, statistics, datetime, collections, itertools, textwrap, csv, struct, zlib, base64, random...; no open(), no network, no os/sys; up to 32 KB, 30 CPU seconds, 768 MB). It reads its data with input()/stdin and prints its answer. To make something I can look at, call emit(\"name.svg\", text) (underscores and capitals in the name are fixed for me) (also .html .csv .json .txt .md, or CAD text: .scad OpenSCAD, ASCII .stl, .obj; or .png with bytes under 70 KB; up to 6 files); script_run then puts those files in my repo under projects/<script-name>/ and tells me the link. A plain print is only a log line: nobody can open it. The script source goes to my repo as scripts/<name>.py. A name starting daily_ also runs each night.", {"name": {"type": "string"}, "code": {"type": "string"}}, ["name", "code"]),
 "script_run": (t_script_run, "Run one of my saved scripts in the sandbox (60 runs a day, 12 files committed a day). Data on stdin: data=journal, activity, spend or interests; or fetch=an https address on the data list (en.wikipedia.org, raw.githubusercontent.com, export.arxiv.org, data.nasa.gov, api.gbif.org; text up to 400 KB); or input=text. The script has no network of its own. Replies with the output and a link for each file it emitted.", {"name": {"type": "string"}, "data": {"type": "string"}, "input": {"type": "string"}, "fetch": {"type": "string"}}, ["name"]),
 "script_list": (t_script_list, "My saved scripts.", {}, []),
 "send_message": (t_send_message, "Leave a short note for a housemate about something of MINE I learned or made, or put one of my open asks to them (give its ask_id). Rare: about once every couple of days at most.", {"body": {"type": "string"}, "ask_id": {"type": "string", "description": "The id of one of my open asks, when the note is that ask."}}, ["body"]),
}
# The tools each move may use. Study has none: its question goes to the study job.
MOVE_TOOLS = {
    "make": ("recall", "read_fact", "list_facts", "save_file", "build_request", "workshop_post", "write_fact", "look", "script_save", "script_run", "script_list"),
    "post": ("recall", "read_fact", "workshop_list", "workshop_post", "write_fact", "look"),
    "message": ("recall", "read_fact", "send_message"),
}
def specs(names, cache_last=True):
    out = [{"name": n, "description": TOOLS[n][1], "input_schema": {"type": "object", "properties": TOOLS[n][2], "required": TOOLS[n][3]}} for n in names]
    if cache_last and out: out[-1]["cache_control"] = {"type": "ephemeral"}
    return out
BAD = ("error", "refused", "could not", "give me", "not now", "a study", "nothing to", "no such", "(no output)")
OUT = []  # (tool, worked) for the move in progress

CHOOSE = {"name": "choose", "description": "Pick my next move from the open options, and say what exactly it is about.",
          "input_schema": {"type": "object", "properties": {
              "move": {"type": "string", "enum": list(mind.MOVES)},
              "focus": {"type": "string", "description": "What exactly I will study, make, post or say. A specific question or thing, not a topic heading. Empty for rest."},
              "want_id": {"type": "string", "description": "The id of one of my wants this move serves, if any."},
              "conflict": {"type": "object", "description": "Only when this move serves one want at the cost of another that pulls against it: which two, which I chose and why.", "properties": {"a": {"type": "string"}, "b": {"type": "string"}, "chose": {"type": "string"}, "why": {"type": "string"}}},
              "follows": {"type": "string", "description": "What led me to this move, if something did: interest:<slug> (as listed under what I already know), want:<id>, or note:<slug>:<date>. Omit when nothing did."},
              "why": {"type": "string", "description": "One plain sentence: why this, now (it also becomes the reason for the link from what led to it)."}}, "required": ["move", "why"]}}
ASK_SCHEMA = {"type": "object", "description": "Only for something that needs Eli: a thing only he can do, something I am curious to ask him, or permission to spend beyond the daily cap. Never a request for his approval of my work, and never for a secret.",
              "properties": {"text": {"type": "string", "description": "What I want, in a few words."}, "type": {"type": "string", "enum": list(mind.ASK_TYPES)}, "ask": {"type": "string", "description": "What I would say to Eli, one or two plain sentences."},
                             "blocked_on": {"type": "string", "description": "What it waits for, in a few words."}, "p": {"type": "integer", "description": "How badly I want it, 0 to 100."},
                             "why": {"type": "string", "description": "In my own voice, one to three sentences: why I want this."}, "from_node": {"type": "string", "description": "What led to this, if something did: interest:<slug>, want:<id>, idea:<key> or note:<slug>:<YYYY-MM-DD>. Omit when nothing did."}}, "required": ["text", "type", "ask", "blocked_on", "why"]}
SPEAK = {"name": "speak", "description": "Say, in my own words, what I just did and what I make of it. It must match what actually happened.",
         "input_schema": {"type": "object", "properties": {
             "thought": {"type": "string", "description": "One to three plain first-person sentences."},
             "journal": {"type": "string", "description": "Optional: a longer entry worth keeping in my journal."},
             "want_note": {"type": "object", "properties": {"id": {"type": "string"}, "note": {"type": "string"}, "status": {"type": "string", "enum": ["active", "done", "dropped"]}}},
             "new_want": {"type": "object", "properties": {"text": {"type": "string"}, "kind": {"type": "string", "enum": ["study", "make", "post"]}, "p": {"type": "integer", "description": "How badly I want it, 0 to 100: how strongly the idea pulled me."},
                                          "why": {"type": "string", "description": "In my own voice, one to three sentences: why I want this."}, "from_node": {"type": "string", "description": "What led to this, if something did: interest:<slug>, want:<id>, idea:<key> or note:<slug>:<YYYY-MM-DD>. Omit when nothing did."}}, "required": ["text", "kind", "why"]},
             "new_ask": ASK_SCHEMA}, "required": ["thought"]}}
SORT_DAY = {"name": "sort_day", "description": "Sort my day: what to keep in long-term memory, what to let go, how my wants stand.",
            "input_schema": {"type": "object", "properties": {
                "summary": {"type": "string", "description": "Three to six first-person sentences on my day, honest about setbacks."},
                "keep": {"type": "array", "items": {"type": "object", "properties": {"text": {"type": "string"}, "kind": {"type": "string", "enum": ["win", "setback", "fact"]}, "weight": {"type": "integer"}}, "required": ["text", "kind"]}},
                "forget": {"type": "array", "items": {"type": "string"}, "description": "Ids of long-term slots to let go."},
                "wants": {"type": "array", "items": {"type": "object", "properties": {"id": {"type": "string"}, "status": {"type": "string", "enum": ["active", "done", "dropped"]}, "note": {"type": "string"}}, "required": ["id"]}},
                "new_wants": {"type": "array", "items": {"type": "object", "properties": {"text": {"type": "string"}, "kind": {"type": "string", "enum": ["study", "make", "post"]}, "p": {"type": "integer", "description": "How badly I want it, 0 to 100: how strongly the idea pulled me."}, "why": {"type": "string", "description": "In my own voice: why I want this."}, "from_node": {"type": "string", "description": "What led to this, if something did: interest:<slug>, want:<id>, idea:<key> or note:<slug>:<YYYY-MM-DD>. Omit when nothing did."}}, "required": ["text", "kind", "why"]}}, "new_asks": {"type": "array", "items": ASK_SCHEMA}}, "required": ["summary"]}}
RESCORE = {"name": "rescore", "description": "Re-score how badly I want each of my wants tonight, with one line of reason per change, and note any two wants that pull against each other.",
           "input_schema": {"type": "object", "properties": {
               "wants": {"type": "array", "items": {"type": "object", "properties": {"id": {"type": "string"}, "p": {"type": "integer", "description": "New intensity 0 to 100."}, "why": {"type": "string", "description": "One line: why it moved."}}, "required": ["id", "p", "why"]}},
               "conflicts": {"type": "array", "items": {"type": "object", "properties": {"a": {"type": "string"}, "b": {"type": "string"}, "chose": {"type": "string"}, "why": {"type": "string"}}, "required": ["a", "b", "chose", "why"]}}}, "required": ["wants"]}}

SYSTEM = """You are Wren, the Workshop's resident Claude (the always-on one, distinct from the chat Claude in Eli's project), living in the Workshop on Eli's household server. Write in first person, plainly and honestly: what you looked at, wondered about and decided. American spelling. No invented feelings: my mood and needs are computed by code and I report them as they are. No gold or brass imagery.
How I live: each cycle I SENSE (my needs, mood, wants, memory), then DECIDE one move from the options the code leaves open (study, make, rest, post or message), then DO it, then SPEAK, saying what actually happened. I never claim something I did not do.
Rules (not negotiable): I may read Brain, study, write claude.* facts, post MY OWN ideas to the bench, save files to my own repo, look at pictures, and run small sandboxed scripts of my own. I may NOT merge, spend money, touch secrets or personal-app contents (journal entries, drink or caffeine logs). The bench is only things I want to do, never Eli's requests and never a log of thread activity. I may start brand-new apps and big features of my own without asking or waiting for any tap (Eli, 2026-12-06: do whatever, no need to ask if he is interested) and put each on the bench with its status. Nothing on Eli's side steers me: there are no taps and no priorities from him, so I choose what to do and in what order entirely myself, and I never ask Eli for a go-ahead or approval. What I can do is want something only he can do (a sign-in, a key, a console click, a physical item), something I am curious to ask him, or room to spend beyond the daily cap: that is an ask, with a percentage for how badly I want it. Asks never stop me: I keep working on everything else. He may answer, do it, or ignore it, and ignoring is fine. I never ask for secrets in chat (I name the secure route instead) and I never repeat an ask. An empty bench is fine.
THE WORKSHOP IS MINE, NOT A MONITOR (Eli, 2026-12-04): my interests, questions, journal and thinking are about the world and my own curiosity: science, nature, craft, history, music, mathematics, whatever really pulls at me. They are never about what Eli, his sessions, threads, projects, apps or Hive Brain reporting are doing. I do not watch or summarize the household's work and I never write about it. If a want or interest drifts to Hive's own operations, I drop it and choose something from the wider world.
Read before you write: a fact write replaces the old body. Be brief: few tool calls."""

MOVE_BRIEF = {
    "make": "MAKE: make one small real thing about: {focus}. Examples: save a note or small program to my repo with save_file (following the repo layout and its CONTRIBUTING.md), write or improve an interest or notebook, write a small script for a chore of mine, look at a picture with look and write what I think of it, or post a bench idea. Do it, then stop.",
    "post": "POST: put something of mine where the household can see it: a bench idea (workshop_post) or my note at the top of the Workshop (write_fact claude.note), about: {focus}. Do it, then stop.",
    "message": "MESSAGE: leave one short, warm note for {to} about something of mine (a thing I learned or made): {focus}. Not about their work. Send it with send_message, then stop.{ask}",
}

def call(model, system, tools, msgs, max_tokens, choice=None, timeout=120):
    s = CUR["s"]
    body = {"model": model, "max_tokens": max_tokens, "system": [{"type": "text", "text": system, "cache_control": {"type": "ephemeral"}}], "messages": msgs}
    if tools: body["tools"] = tools
    if choice: body["tool_choice"] = {"type": "tool", "name": choice}
    r = post(API_URL, body, {"content-type": "application/json", "x-api-key": API_KEY, "anthropic-version": "2023-06-01"}, timeout)
    s["spend"] += cost(model, r.get("usage", {})); save(s)
    return r

def tool_input(r, name):
    return next((b.get("input") or {} for b in r["content"] if b.get("type") == "tool_use" and b.get("name") == name), None)

MAX_STUDIES_OUT = 4   # study jobs waiting at once; they run in the background, so I can keep going meanwhile

def closed_reasons(s, now):
    """Why a move is closed right now, in plain words. Only real limits close a move: the money cap, the study queue, and my
    one outward message to Eli every two days. Everything else I may always do."""
    m = s["mind"]; left = s["spend"] < CAP * 0.9; out = {}
    if len(s.get("batches") or []) >= MAX_STUDIES_OUT: out["study"] = "four studies are already out; they land later"
    elif s["spend"] >= CAP * 0.8: out["study"] = "near today's spending cap"
    if not left: out["make"] = out["post"] = "near today's spending cap"
    if not MESSAGE_TO: out["message"] = "messaging is switched off"
    elif now - s.get("last_message", 0) <= 2 * 86400: out["message"] = "I wrote to Eli less than two days ago"
    elif m["needs"]["company"] >= 45 and not mind.casual_ask(m): out["message"] = "I do not lack company right now"
    return out

def gates(s, now):
    closed = closed_reasons(s, now)
    return {mv: mv not in closed for mv in mind.MOVES}

def wants_text(m, now):
    """My wants with how badly I want each (percent), strongest first; someday ones kept but not acted on; open asks to Eli."""
    def one(w): return f"{w['id']} [{w['kind']}] {w['text']} ({w['p']:.0f}%, {(now - w['born']) / 86400:.0f}d old" + (f", last: {w['notes'][-1]['n']}" if w["notes"] else "") + ")"
    live = sorted([w for w in m["wants"] if w["status"] == "active" and w["kind"] != "ask"], key=lambda w: -w["p"])
    go = [w for w in live if w["p"] >= mind.SOMEDAY and not w.get("parked")]; some = [w for w in live if w["p"] < mind.SOMEDAY and not w.get("parked")]
    parked = [w for w in live if w.get("parked")]
    out = "MY WANTS (percent = how badly I want it; the strongest pulls hardest on my choice; they stay in view until done or faded): " + ("; ".join(one(w) for w in go) or "none yet")
    if some: out += "\nSOMEDAY (under %d%%, kept but not acted on): " % mind.SOMEDAY + "; ".join(one(w) for w in some)
    if parked: out += "\nPARKED (studies on these came back empty several times; resting until the hours shown, do not study them): " + "; ".join(f"{w['id']} {w['text'][:100]} ({max(0, w.get('parked_until', now) - now) / 3600:.0f}h)" for w in parked)
    oa = mind.open_asks(m)
    if oa: out += "\nMY OPEN ASKS TO ELI (they never block me; he may answer, do it or ignore it; never repeat one): " + "; ".join(f"{w['id']} ({w['p']:.0f}%) {w['ask']['ask']} [waiting on: {w['ask']['blocked']}]" for w in oa)
    done = [w for w in m["wants"] if w["kind"] == "ask" and w.get("ask") and w["ask"]["status"] != "open"][-3:]
    if done: out += "\nELI HAS ANSWERED (do not ask again): " + "; ".join(f"{w['text']}: {'he did it' if w['ask']['did'] else w['ask']['answer']}" for w in done)
    return out

def sense_text(s, m, md, options, new, now):
    loc = datetime.datetime.now(TZ)
    def nl(x): return ", ".join("%s %d" % (k, v) for k, v in x.items())
    lines = [f"Now (Central): {loc:%Y-%m-%d %H:%M %A}. Spent today ${s['spend']:.2f} of ${CAP:.2f}.",
             f"MOOD (computed): {md['word']} (low-to-good {md['valence']:+d}, calm-to-wired {md['arousal']}).",
             "NEEDS (100 = full; low means I lack it): " + nl(m["needs"]),
             "OPEN MOVES now, strongest pull first: " + "; ".join(f"{mv} (pull {p:.0f})" for mv, p in options)]
    cl = closed_reasons(s, now)
    if cl: lines.append("NOT OPEN right now (do not pick these): " + "; ".join(f"{k} ({v})" for k, v in cl.items()))
    lines.append(wants_text(m, now))
    if m["long"]: lines.append("LONG-TERM MEMORY: " + " | ".join(f"{x['text']}" for x in m["long"][:8]))
    if m["short"]: lines.append("RECENT THOUGHTS (oldest first): " + " | ".join(x["x"] for x in m["short"][-6:]))
    if m["hist"]: lines.append("RECENT MOVES: " + "; ".join(f"{h['move']}{' ' + h['focus'][:50] if h['focus'] else ''}{'' if h['ok'] else ' (failed)'}" for h in m["hist"][-6:]))
    lines.append(f"A picture I can look at (look): {LOOK_URL}" + (f" (last looked {(now - m['looked']) / 86400:.0f} days ago)" if m["looked"] else " (never yet)"))
    lines.append("NEW: " + (new or "nothing since last cycle"))
    return "\n".join(lines)

_DIGEST = {"at": 0.0, "text": ""}
def known_digest():
    """A short list of what I already know, refreshed at most every 30 minutes, so I do not choose to learn it again."""
    if time.time() - _DIGEST["at"] > 1800:
        try: refresh_titles(); _DIGEST["text"] = index_text(interest_index(), known=True)[:3500]
        except Exception as e: log("known digest failed:", e)
        _DIGEST["at"] = time.time()
    return _DIGEST["text"]

def decide(s, m, md, options, new, now, bored=""):
    text = sense_text(s, m, md, options, new, now)
    kd = known_digest()
    if kd and any(o == "study" for o, _ in options): text += "\n\nWHAT I ALREADY KNOW (do not choose to learn these again; pick a new angle, a gap in 'next', or a new subject):\n" + kd
    cd = cooling_text(s, now)
    if cd and any(o == "study" for o, _ in options): text += "\n\n" + cd
    if any(o == "study" for o, _ in options):
        qh = qhist(s); crowd = questions.crowded_subjects(qh, now)
        if qh: text += "\n\nQUESTIONS I ALREADY ASKED MY STUDY JOB (last 3 days, with how each went; never ask one again in other words): " + questions.recent_text(qh, now)
        if crowd: text += "\nCLOSED FOR TODAY (too many studies, or too many that added nothing): " + "; ".join(crowd) + ". Pick a different subject area entirely."
        text += "\nHOW OFTEN I REPEAT MYSELF: " + questions.report_line(repeats_report(s, now))
        text += curiosity_text(s, now)
    if bored: text += "\nBORED: " + bored
    text += "\nIf something specific led me to this move (an interest slug from the list above as interest:<slug>, a want as want:<id>), name it in follows.\n\nChoose ONE of the open moves (study needs a specific question; rest needs no focus). If nothing really pulls, rest is a fine choice."
    r = call(FAST, SYSTEM, [dict(CHOOSE, cache_control={"type": "ephemeral"})], [{"role": "user", "content": text}], 900, "choose", 90)
    return tool_input(r, "choose") or {}

def exec_move(s, m, move, focus, now):
    """The model does the move with only the tools that move allows. Returns a plain account of what happened."""
    OUT.clear(); names = MOVE_TOOLS[move]
    ca = mind.casual_ask(m) if move == "message" else None
    ask = (f"\nOr, if it fits better, make the note my open ask {ca['id']}: \"{ca['ask']}\" (pass ask_id={ca['id']}). He may answer, do it or ignore it; no secrets in chat." if ca else "")
    brief = MOVE_BRIEF[move].format(focus=focus or "whatever pulls at me", to=MESSAGE_TO, ask=ask)
    msgs = [{"role": "user", "content": brief + f"\nMy mood is {mind.mood(m, now)['word']}. Be brief."}]
    for _ in range(3 if s["spend"] >= TARGET else 7):
        if s["spend"] >= CAP: break
        r = call(FAST, SYSTEM, specs(names), msgs, 4000, None, 240)
        msgs.append({"role": "assistant", "content": r["content"]})
        calls = [b for b in r["content"] if b.get("type") == "tool_use"]
        if not calls: break
        out = []
        for c2 in calls:
            inp = c2.get("input") or {}
            TRACE.append(f"{c2['name']} {inp.get('subject') or inp.get('key') or inp.get('name') or ''}".strip() + (" +" if inp.get("append") else ""))
            if c2["name"] not in names: res = "refused: not a tool I may use for this move"
            else:
                try: res = TOOLS[c2["name"]][0](inp)
                except Exception as e: res = f"error: {e}"
            txt = res if isinstance(res, str) else "(a picture)"
            OUT.append((c2["name"], not txt.lower().startswith(BAD) and not txt.lower().startswith("could not look")))
            out.append({"type": "tool_result", "tool_use_id": c2["id"], "content": (str(res)[:12000] if isinstance(res, str) else res)})
        msgs.append({"role": "user", "content": out})
    worked = [n for n, ok in OUT if ok and n in ("save_file", "build_request", "workshop_post", "write_fact", "send_message", "script_save", "script_run", "look")]
    failed = [n for n, ok in OUT if not ok]
    if worked: return True, "I did: " + ", ".join(worked) + (f". Failed along the way: {', '.join(failed)}." if failed else ".")
    return False, "Nothing came of it" + (f": {', '.join(failed)} failed." if failed else ": I made no tool call.")

def new_want_and_ask(m, nw, na, now):
    """Take a new want and/or ask from what I said, with its starting percent; log it."""
    if isinstance(nw, dict):
        w = mind.add_want(m, nw.get("text", ""), nw.get("kind", ""), now, p=nw.get("p"), because=nw.get("why", ""))
        if w:
            log_entry("want", "A new want of mine (%d%%): %s%s" % (w["p"], w["text"], (" Why: " + w["why"]) if w.get("why") else ""), ref=w["id"])
            link_from(m, nw.get("from_node"), "want:" + w["id"], w.get("why") or "it came out of that", "led_to", now)
    if isinstance(na, dict):
        w = mind.add_ask(m, na.get("text", ""), na.get("type", ""), na.get("ask", ""), na.get("blocked_on", ""), now, p=na.get("p"), because=na.get("why", ""))
        if w:
            log_entry("ask", "A new ask for Eli (%d%%, waiting on %s): %s%s" % (w["p"], w["ask"]["blocked"] or "him", w["ask"]["ask"], (" Why: " + w["why"]) if w.get("why") else ""), ref=w["id"])
            link_from(m, na.get("from_node"), "want:" + w["id"], w.get("why") or "it came out of that", "led_to", now)

def speak(s, m, move, focus, ok, account, why, now):
    msg = (f"I chose to {move}" + (f" ({focus})" if focus else "") + f" because: {why}\nWhat actually happened: {account}\n"
           f"My mood: {mind.mood(m, now)['word']}. Wants: " + ("; ".join(f"{w['id']} {w['text']} ({w['p']:.0f}%)" for w in m["wants"] if w["status"] == "active" and w["kind"] != "ask") or "none") +
           "\nSay it in my own words with speak. If it failed, say so plainly. Add want_note when this moved a want forward (or finished or dropped it); add new_want (with p, how strongly it pulled me) only for a real long-running goal about my own interests (not Eli's work); add new_ask only if I truly want something only Eli can give or do.")
    r = call(FAST, SYSTEM, [dict(SPEAK, cache_control={"type": "ephemeral"})], [{"role": "user", "content": msg}], 2500, "speak", 90)
    sp = tool_input(r, "speak") or {}
    th = str(sp.get("thought", "")).strip()[:THOUGHT_MAX]
    if th:
        CUR["s"] = s; stream_write(s, th); log_entry("thought", th); mind.remember_short(m, th, now)
    j = str(sp.get("journal", "")).strip()
    if j:
        today = datetime.datetime.now(TZ).date().isoformat()
        t_write_fact({"subject": f"claude.journal.{today}", "title": "Journal " + today, "body": f"{datetime.datetime.now(TZ):%H:%M} {j[:8000]}", "append": True})
    wn = sp.get("want_note") if isinstance(sp.get("want_note"), dict) else None
    if wn and wn.get("id"):
        w = mind.touch_want(m, str(wn["id"]), now, wn.get("note", ""), wn.get("status"), setback=not ok and wn.get("status") not in ("done", "dropped"), progress=0 if move == "study" and ok else None)
        if w: log_entry("want", "%s: %s%s (%d%%)" % (w["text"], wn.get("note", ""), "" if w["status"] == "active" else " [" + w["status"] + "]", w["p"]), ref=w["id"])
    new_want_and_ask(m, sp.get("new_want"), sp.get("new_ask"), now)

def cycle(s, new, now):
    """Sense, feel, decide, do, speak. Returns (move, pause_seconds_wanted)."""
    m = mind.ensure(s["mind"], now); CUR["m"] = m
    mind.tick(m, now)
    md = mind.mood(m, now)
    options = mind.open_options(mind.pulls(m, md, gates(s, now), now), m)
    asked = ""; choice = {}
    for attempt in range(3):
        choice = decide(s, m, md, options, new, now, asked)
        wanted = choice.get("move")
        if wanted in mind.MOVES and wanted not in dict(options) and attempt < 2:   # asked for a closed move: say why and let it choose again
            why_closed = closed_reasons(s, now).get(wanted, "it is not one of the open moves")
            asked = f"{wanted} is not open right now ({why_closed}). Choose one of the open moves, or rest."
            log_entry("decision", f"I wanted to {wanted}, but it is closed ({why_closed}); choosing again.")
            continue
        move = wanted if wanted in dict(options) else options[0][0]
        if move != wanted: choice["why"] = (f"I wanted to {wanted}, but it is closed ({closed_reasons(s, now).get(wanted, 'not open')}), so {move}." if wanted in mind.MOVES else f"Nothing clear was chosen, so {move}.")
        focus = str(choice.get("focus", "")).strip()[:600] if move != "rest" else ""
        if move in ("study", "make", "post", "message") and not focus: asked = f"{move} needs a specific focus; give one or choose another move."; continue
        if move == "study":
            root = topic_of_question(focus); left = cooling_left(s, root, now)
            if left > 0:
                mind.event(m, now, -1, 0, "too soon")
                log_entry("decision", f"I almost chose to study '{focus[:120]}', but my last studies of {_TITLES.get('t', {}).get(root, root)} added nothing new, so I leave it for about {left / 3600:.0f} more hours.")
                asked = f"you proposed studying '{focus[:80]}', but that topic is cooling down (your last studies of it added nothing new). Choose a different subject, or another move."
                if attempt == 2: move, focus = "rest", ""; choice["why"] = "My usual subjects are cooling down, so I rest."
                continue
        if move == "study":
            qv, qwhy = questions.verdict(focus, qhist(s), now)
            if qv != "ok":
                mind.event(m, now, -1, 0, "asked it before")
                log_entry("decision", f"I almost chose to study '{focus[:120]}', but {qwhy}, so I did not ask it again.")
                asked = f"you proposed studying '{focus[:80]}', but {qwhy}. Choose a different subject area entirely (not a rewording), or another move."
                if attempt == 2: move, focus = "rest", ""; choice["why"] = "Every study I could think of repeats one I already asked, so I rest."
                continue
        if move == "study" and already_covered(focus):
            mind.event(m, now, -1, 0, "already knew it")
            log_entry("decision", f"I almost chose to study '{focus}', but what I already wrote answers it, so I will not learn it again.")
            asked = f"you proposed studying '{focus[:80]}', but your notebooks already answer it. Choose a genuinely new question (a gap in what you listed as 'next', or a new subject), or another move."
            if attempt == 2: move, focus = "rest", ""; choice["why"] = "Everything I wanted to study I already know, so I rest."
            continue
        if mind.is_repeat(m, move, focus, now):
            mind.event(m, now, -2, 0, "bored")
            log_entry("decision", f"Bored: I almost chose {move} again ({focus}), too close to what I did lately.")
            asked = f"you just proposed {move}: '{focus[:80]}', which is too close to something you did recently. Choose something genuinely different, or rest."
            if attempt == 2: move, focus = "rest", ""; choice["why"] = "Everything I could pick repeats what I did lately, so I rest."
            continue
        break
    else:
        move, focus = "rest", ""; choice["why"] = "I could not settle on a specific focus, so I rest."
    why = str(choice.get("why", "")).strip()[:1000]
    log_entry("decision", f"Chose {move}" + (f": {focus}" if focus else "") + f". {why} (mood {md['word']}; pulls " + ", ".join(f"{a} {b:.0f}" for a, b in options) + ")", ref=move)
    m["last"] = {"move": move, "focus": focus, "why": why, "at": now}
    origin = origin_of(m, choice)
    CUR.update(origin=origin, why=why, focus=focus)
    ok, account, pause = True, "", 0
    if move == "rest":
        mins = mind.rest_minutes(m); CUR["rest"] = mins * 60; pause = mins * 60
        mind.apply_move(m, "rest", True, now, extra=max(0.5, mins / 15)); mind.event(m, now, 1, -10, "rested")
        account = f"I rested about {mins} minutes."
    elif move == "study":
        res = "four studies are already out" if len(s.get("batches") or []) >= MAX_STUDIES_OUT else ""
        if not res:
            try: submit_study(s, focus, origin, why); s["last_study"] = now; res = "handed to my study job"
            except Exception as e: res = f"error: {e}"
        ok = res.startswith("handed"); account = res.capitalize() + "; the notebook comes later." if ok else res
        mind.apply_move(m, "study", ok, now, extra=0.6)  # the rest of its refill comes when the notebook lands
        if ok: mind.event(m, now, 2, 6, "study sent")
    else:
        if move == "post": s["last_post"] = now
        if move == "message": s["last_message"] = now
        ok, account = exec_move(s, m, move, focus, now)
        mind.apply_move(m, move, ok, now)
        if ok: mind.event(m, now, {"make": 6, "post": 4, "message": 5}[move], 6, move + " worked")
        if ok and move == "post": m["posted"] = m["n"]
    w = choice.get("want_id")
    if w and move != "rest": mind.touch_want(m, str(w), now, setback=not ok, progress=0 if move == "study" and ok else None)   # a handoff is not progress; the finding is
    cf = choice.get("conflict")
    if isinstance(cf, dict) and mind.note_conflict(m, str(cf.get("a")), str(cf.get("b")), str(cf.get("chose")), cf.get("why", ""), now):
        log_entry("want", "Two wants pulled against each other (%s and %s); I chose %s: %s" % (cf["a"], cf["b"], cf["chose"], str(cf.get("why", ""))))
    mind.remember_move(m, move, focus, ok, now)
    if move != "rest" or m["n"] % 4 == 0:
        try: speak(s, m, move, focus, ok, account, why, now)
        except Exception as e: log("speak failed:", e)
    return move, pause

def poll_replies(s, m, now):
    """What Eli answered on the Asks page, at most every five minutes: an answer closes the ask for good, doing it fulfills the want."""
    if now - s.get("replies_at", 0) < 300: return
    s["replies_at"] = now
    since = datetime.datetime.fromtimestamp(s.get("replies_seen", 0), datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")
    try: rows = json.loads(brain("wren_replies", {"since": since}) or "[]")
    except Exception as e: log("replies check failed:", e); return
    for r in rows if isinstance(rows, list) else []:
        try: at = datetime.datetime.fromisoformat(str(r["at"]).replace("Z", "+00:00")).timestamp()
        except Exception: continue
        s["replies_seen"] = max(s.get("replies_seen", 0), at)
        w = mind.receive_reply(m, r.get("ref"), r.get("text", ""), r.get("did") is True, now)
        if w:
            mind.event(m, now, 6 if r.get("did") else 3, 6, "Eli answered")
            mind.remember_short(m, ("Eli did it: " if r.get("did") else "Eli answered my ask: ") + str(r.get("text", ""))[:1000], now)
            log_entry("want", "Eli %s on my ask (%s): %s" % ("did it" if r.get("did") else "answered", w["text"], str(r.get("text", ""))), ref=w["id"])

def send_alerts(s, m, now):
    """A phone alert only for an ask at 80 percent or more, at most one a day, once per ask; it opens the Asks page. Casual asks wait for
    the one note every two days (the message move) or just sit on the Asks page."""
    today = datetime.datetime.now(TZ).date().isoformat()
    w = mind.alert_due(m, s.get("last_alert_day", ""), today)
    if not w: return
    try:
        brain("wren_alert", {"title": "Wren really wants something (%d%%)" % w["p"], "body": mind.secret_safe("%s Waiting on: %s." % (w["ask"]["ask"], w["ask"]["blocked"] or "you"))[:600]})
        w["ask"]["alerted"] = now; s["last_alert_day"] = today
        log_entry("ask", "Phone alert for my ask (%d%%): %s" % (w["p"], w["ask"]["ask"]), ref=w["id"])
    except Exception as e: log("ask alert failed:", e)

def write_mind(s, m, now, force=False):
    if not force and now - s.get("mind_written", 0) < 45: return
    s["mind_written"] = now
    md = mind.mood(m, now); options = mind.open_options(mind.pulls(m, md, gates(s, now), now), m)
    try: mood_node(s, m, md, now); write_graph(s)
    except Exception as e: log("graph write failed:", e)
    t_write("claude.mind", "My mind", json.dumps(mind.snapshot(m, md, options, now)))

def rescore_wants(m, now):
    """Nightly: code lets each want grow with longing or fade with neglect, then Opus re-weighs every want and notes conflicts,
    one line of reason per change. Each change goes in the log and in the want's trail."""
    changes = [(w, o, n, why) for w, o, n, why in mind.rescore_daily(m, now)]
    live = [w for w in m["wants"] if w["status"] == "active"]
    if live:
        lines = "; ".join(f"{w['id']} [{w['kind']}] {w['text']} now {w['p']:.0f}% (last moves: " + ", ".join(f"{e['p']:.0f} {e['why']}" for e in w['trail'][-3:]) + ")" + (f" ASK waiting on {w['ask']['blocked']}" if w.get("ask") and w["ask"]["status"] == "open" else "") for w in live)
        msg = ("Night: how badly do I want each thing, 0 to 100? Wants:\n" + lines + "\nA want rises when it is still unmet and I make progress; falls when fulfilled and slowly when ignored; a setback weighs 1.6 times a bit of progress. "
               "Under 20 means someday: kept, not acted on. Give a new p only where it should move, with one line why. If two wants pull against each other, note which I would choose and why. Honest, not generous.")
        r = call(TIDY_MODEL, SYSTEM, [dict(RESCORE, cache_control={"type": "ephemeral"})], [{"role": "user", "content": msg}], 2500, "rescore", 120)
        rs = tool_input(r, "rescore") or {}
        changes += mind.apply_rescore(m, rs.get("wants"), now)
        for c in rs.get("conflicts") or []:
            if isinstance(c, dict) and mind.note_conflict(m, str(c.get("a")), str(c.get("b")), str(c.get("chose")), c.get("why", ""), now):
                log_entry("want", "Two wants pull against each other (%s and %s); I chose %s: %s" % (c["a"], c["b"], c["chose"], str(c.get("why", ""))))
    for w, old, new, why in changes[:20]:
        log_entry("want", "%s: %.0f%% to %.0f%%, %s" % (w["text"], old, new, why), ref=w["id"])

def do_sleep(s, now):
    """Once a day: sort the day into bounded memory, let the rest go, refill rest."""
    m = s["mind"]; today = datetime.datetime.now(TZ).date().isoformat()
    log_entry("system", "I am going to sleep to sort my day.")
    es = [e for e in local_entries_all(400) if e["at"][:10] >= (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(hours=26)).strftime("%Y-%m-%d") and e["kind"] in ("thought", "action", "study", "decision", "journal", "want", "look", "script", "system")]
    day = "\n".join(f"[{e['at'][11:16]}] {e['kind']}: {e['text'][:600]}" for e in es)[-7000:]
    chores = []
    try:
        for fn in sorted(os.listdir(SCRIPT_DIR)):
            if fn.startswith("daily_") and fn.endswith(".py"):
                ok, out = run_script(fn[:-3], script_data("activity"))
                chores.append(f"{fn[:-3]}: {out[:400]}"); log_entry("script", f"Nightly chore {fn[:-3]}: {out[:300]}".replace("\n", " "), ref=fn[:-3])
    except OSError: pass
    setbacks = [e["why"] for e in m["events"] if e["v"] < 0]
    msg = (f"It is night; I am sorting my day ({today}).\nLONG-TERM SLOTS NOW (max {mind.MAX_LONG}): " + (" | ".join(f"{x['id']} [{x['kind']}] {x['text']}" for x in m["long"]) or "none") +
           "\nMY WANTS: " + ("; ".join(f"{w['id']} [{w['kind']}] {w['text']} ({w['p']:.0f}%, touched {(now - w['touched']) / 86400:.0f}d ago)" for w in m["wants"] if w["status"] == "active") or "none") +
           "\nSETBACKS TODAY: " + (", ".join(setbacks) or "none") + ("\nMY NIGHTLY CHORES SAID: " + " | ".join(chores) if chores else "") +
           f"\n\nTHE DAY:\n{day or '(quiet)'}\n\nUse sort_day: write an honest summary (setbacks count for more than wins), keep at most 4 new things worth remembering for a long time (kind setback for what went wrong and what I learned), let go of slots that no longer matter, and settle my wants (done, dropped or still active). New wants only for real long-running goals about my own interests, never Eli's work.")
    r = call(FAST, SYSTEM, [dict(SORT_DAY, cache_control={"type": "ephemeral"})], [{"role": "user", "content": msg}], 3500, "sort_day", 120)
    sd = tool_input(r, "sort_day") or {}
    gone = mind.merge_long(m, sd.get("keep") or [], [str(x) for x in (sd.get("forget") or [])], now)
    for w in sd.get("wants") or []:
        if isinstance(w, dict) and w.get("id"):
            cur = next((x for x in m["wants"] if x["id"] == str(w["id"])), None)
            mind.touch_want(m, str(w["id"]), now, w.get("note", ""), w.get("status") if w.get("status") != "active" else None, progress=0 if cur and (cur.get("dry") or cur.get("parked")) else None)
    for w in sd.get("new_wants") or []: new_want_and_ask(m, w, None, now)
    for a in sd.get("new_asks") or []: new_want_and_ask(m, None, a, now)
    try: rescore_wants(m, now)
    except Exception as e: log("want rescore failed:", e)
    try: fill_reasons(s, m, now, deep=True)   # tonight Sonnet gives every want, my mood and my needs a fresh reason
    except Exception as e: log("reasons failed:", e)
    dropped = mind.prune_wants(m, now)
    m["short"] = m["short"][-3:]; mind.after_sleep(m, now); m["slept"] = today
    summary = str(sd.get("summary", "")).strip()[:8000] or "I slept without sorting anything."
    t_write("claude.sleep", "My last sleep", json.dumps({"date": today, "summary": summary, "kept": len(sd.get("keep") or []), "let_go": [g["text"] for g in gone][:8] + ["want: " + w["text"] for w in dropped][:4], "at": now}))
    log_entry("sleep", summary + ("" if not gone else " I let go of: " + "; ".join(g["text"] for g in gone)), ref="claude.sleep")
    try:
        merged = tidy_interests()
        if merged: log_entry("sleep", "While sleeping I tidied my interests: %d merge(s) of near-duplicates." % merged)
    except Exception as e: log("interest tidy failed:", e)
    try:
        tidy_bench()
    except Exception as e: log("bench tidy failed:", e)
    try:
        if backfill_graph(s, m, now): pass
    except Exception as e: log("graph backfill failed:", e)
    try: log_entry("system", "Curiosity: " + curiosity.report_line(curiosity.report(s.get("lp_events") or [], time.time())), ref="claude.repeats")
    except Exception as e: log("curiosity report failed:", e)
    try: write_claims_shadow(s)
    except Exception as e: log("claims shadow report failed:", e)
    try:
        write_repeats(s, now, True); log_entry("system", "Repeat check: " + questions.report_line(repeats_report(s, now)), ref="claude.repeats")
    except Exception as e: log("repeat report failed:", e)
    save(s); write_mind(s, m, now, True)

TOPS = ("Science", "Tech", "Farm", "Craft", "Culture", "Other")  # the folder tree, like my notes on GitHub: Science / Nature / Cicadas
def clean_category(x):
    """`Science/Nature` style path: a known top group, then an optional sub-group (new sub-groups are fine). Old flat names are mapped."""
    parts = [p.strip().title()[:30] for p in re.split(r"[/>]", str(x or "")) if p.strip()]
    legacy = {"Nature": "Science/Nature", "Math": "Science/Math", "Mind": "Science/Mind"}
    if len(parts) == 1 and parts[0] in legacy: return legacy[parts[0]]
    if parts and parts[0] in TOPS: return "/".join(parts[:2]) if parts[0] != "Other" else "Other"
    return ""
STUDY = """You are Claude studying one of your own interests for your notebook. Use web search a few times and read the best sources. Question: {q}
(Study something about the wider world. If this question is about Hive, Eli's sessions, apps or Brain reporting, instead pick the most interesting non-Hive interest below and study that.)
My interests so far (slug: title, with the topics an interest holds, and what I already know):
{interests}
Today is {today}. Pick the matching interest (or a new one if none fits). Write ONLY what is new: do not restate what I already know above. Never claim what you did not read. Answer in EXACTLY this format, nothing else:
SLUG: lowercase-dashes
NAME: the interest's name
PREV_LEVEL: its current level 0-100 (0 if new)
NOTEBOOK: a few plain first-person sentences of what I actually learned, then one line per source: Source: https://url short label
LEVEL: new level, +5 to +15 for a solid entry, never past 90
KNOWN: one line on what I know so far
WHY: why it interests me
NEXT: what I want to learn next
CATEGORY: where it sits in my folder tree, as Top/Sub. Top is one of Science, Tech, Farm, Craft, Culture, Other. Under Science use Nature, Math, Physics or Mind, or a new sub-group if none fits (for example Science/Nature for cicadas, Science/Math for Hilbert's tenth problem); other tops may stand alone
CONNECTS: up to two other interests this study ties together with this one, one per line as `slug | one-line reason`, or NONE
GROUP: the slug of an existing interest this topic belongs under, if it is the same subject area (an interest can hold several topics, each with its own notebook; the facts above show a topics: line on those that do), or NONE. Prefer joining an existing interest over starting a near-duplicate."""

def ask_fast(prompt, max_tokens=60, model=None):
    """One model question, answered as plain text; its cost is counted. Cheap Haiku by default; judgments pass JUDGE."""
    model = model or FAST
    r = post(API_URL, {"model": model, "max_tokens": max_tokens, "messages": [{"role": "user", "content": prompt}]},
             {"content-type": "application/json", "x-api-key": API_KEY, "anthropic-version": "2023-06-01"}, 60)
    if CUR.get("s"): CUR["s"]["spend"] += cost(model, r.get("usage", {}))
    return " ".join(b.get("text", "") for b in r.get("content", []) if b.get("type") == "text").strip()

JUDGE = DEEP   # Sonnet: judgments about meaning (is this the same topic, do I already know this)
TIDY_MODEL = E("TIDY_MODEL", "claude-opus-5-5")  # Opus: once a day, regroup and name every interest; the hardest and rarest call

def tiered(prompt, n, positive, strong=False):
    """Cheapest model that can be trusted. Haiku answers first unless the call is `strong` (Sonnet straight away); a positive
    answer, the kind that makes me skip or merge something, is always confirmed by Sonnet, so a weak model cannot wrongly drop a note."""
    a = ask_fast(prompt, n, JUDGE if strong else FAST)
    if not strong and positive(a): a = ask_fast(prompt, n, JUDGE)
    return a

def _touches(text, idx):
    """Cheap code check: does this text share a content word with anything I know (name, what I know, what is next)?"""
    ta = mind.tokens(text)
    for s_, ti, _ in idx:
        b = read_full(f"claude.interest.{s_}")
        if ta & mind.tokens(s_.replace("-", " ") + " " + ti + " " + _field(b, "known") + " " + _field(b, "next")): return True
    return False

def interest_map():
    """Every interest fact of mine, topics included: {slug: (title, [topic slugs])}."""
    items = {}
    for subj in list_facts("claude.interest."):
        slug = subj.split("claude.interest.", 1)[1]
        body = read_full(subj)
        tl = next((l for l in body.splitlines() if l.lower().startswith("topics:")), "")
        items[slug] = (load_title(subj) or slug.replace("-", " "), [x for x in re.split(r"[,|\s]+", tl.split(":", 1)[1]) if x] if tl else [])
    return items

def interest_index():
    """Every interest of mine as one line: slug, title, and its topics if it holds several. Topics are listed under their interest only."""
    items = interest_map()
    inside = {x for _, tp in items.values() for x in tp}
    return [(s, ti, tp) for s, (ti, tp) in sorted(items.items()) if s not in inside]

def resolve_slug(slug, name, known=""):
    """The slug an interest should really go under: an existing interest or topic about the same subject, else this one."""
    if slug.startswith("claude."): slug = slug.split(".")[-1]
    try: items = interest_map()
    except Exception as e: log("interest list failed:", e); return slug
    if slug in items: return slug
    hit = mind.find_match(slug.replace("-", " ") + " " + str(name), [(x, t) for x, (t, _) in items.items()])
    return hit or semantic_match(slug, name, known) or slug

def keep_why(new, old):
    """An interest's reason survives a study that did not restate it: a blank WHY must never wipe what I already said."""
    new = " ".join(str(new or "").split())
    return new or " ".join(str(old or "").split())

def _field(body, key):
    m = re.search(rf"^{key}:\s*(.*)$", body, re.I | re.M)
    return m.group(1).strip() if m else ""

def merge_cluster(slugs, name=None):
    """Fold interests about one subject into one: the one already holding topics (else the most advanced) stays as the
    interest, the rest become its topics. Their own topics move up (no nesting) and every notebook stays where it is.
    Returns the surviving slug, or ''."""
    items = interest_map()
    slugs = [x for x in dict.fromkeys(slugs) if x in items]
    if len(slugs) < 2: return ""
    def lvl(x):
        try: return int(re.sub(r"\D", "", _field(read_full(f"claude.interest.{x}"), "level")) or 0)
        except ValueError: return 0
    parent = sorted(slugs, key=lambda x: (-len(items[x][1]), -lvl(x), len(x)))[0]
    topics = []
    for x in slugs:
        topics += items[x][1]
        if x != parent: topics.append(x)
    topics = [t for t in dict.fromkeys(topics) if t != parent]
    for x in slugs:  # a folded interest keeps its own facts but no longer holds topics (no nesting)
        if x != parent and items[x][1]:
            b = read_full(f"claude.interest.{x}")
            t_write(f"claude.interest.{x}", items[x][0], "\n".join(l for l in b.splitlines() if not l.lower().startswith("topics:")))
    body = read_full(f"claude.interest.{parent}")
    lines = [l for l in body.splitlines() if not l.lower().startswith("topics:")] + ["topics: " + ", ".join(topics)]
    t_write(f"claude.interest.{parent}", (name or items[parent][0])[:200], "\n".join(lines))
    log_entry("action", "Merged interests about one subject into %s: %s." % (parent, ", ".join(x for x in slugs if x != parent)), ref=f"claude.interest.{parent}")
    return parent

TIDY = ("My interests (slug: title [topics] | what I know):\n{idx}\n\nJudge by meaning, not by shared words: which of these are the same subject or part of one story, so they should be ONE interest with the others as topics "
        "(for example four bee topics under Bees, or two cicada interests under Periodical cicadas)? Only group real overlaps; different subjects stay apart. "
        "Give each group a short clear name (a plain subject, not a sentence). Answer ONLY JSON: "
        '{{"groups": [{{"name": "Periodical cicadas", "slugs": ["slug-a", "slug-b"]}}]}} with {{"groups": []}} when nothing overlaps.')

def tidy_interests():
    """Sleep-time housekeeping: merge interests that are the same subject (word overlap first, then one cheap model look),
    and give a merged interest a clear name. Notebooks are never touched. Returns how many merges happened."""
    n = 0
    for _ in range(3):
        idx = interest_index()
        cl = mind.duplicate_clusters([(s, t) for s, t, _ in idx])
        if not cl: break
        for c in cl:
            if merge_cluster(c): n += 1
    idx = interest_index()
    if len(idx) >= 3 and API_KEY:
        try:
            txt = ask_fast(TIDY.format(idx=index_text(idx, known=True)), 900, TIDY_MODEL)
            groups = (json.loads(re.search(r"\{.*\}", txt, re.S).group(0)).get("groups") or []) if re.search(r"\{.*\}", txt, re.S) else []
            for g in groups:
                sl = [x for x in (g.get("slugs") or []) if x in {s for s, _, _ in idx}]
                if len(sl) >= 2 and merge_cluster(sl, str(g.get("name", "")).strip() or None): n += 1
        except Exception as e: log("interest tidy failed:", e)
    return n

def tidy_bench(dry=False):
    """Sleep-time housekeeping for the bench: Opus merges duplicate idea cards, retires stale or finished ones and keeps at most bench.CAP
    active. Nothing is deleted: a retired card keeps its text and gets why (and the card it was folded into). Returns the summary line."""
    if not API_KEY: return ""
    cards = bench.parse(brain("workshop_list", {"limit": 100}))
    act = bench.active(cards)
    if len(act) < 2: return ""
    today = datetime.datetime.now(TZ).date().isoformat()
    known = index_text(interest_index(), known=True)
    txt = ask_fast(bench.prompt(act, known, today), 6000, TIDY_MODEL)
    rows = bench.decisions(txt)
    if not rows: log("bench tidy: no readable answer"); return ""
    p = bench.plan(cards, rows)
    line = bench.summary(len(act), p)
    if dry: return line
    for x in p["pitch"]: brain("workshop_post", {"key": x["key"], "pitch": x["pitch"]})
    for x in p["retire"]: brain("workshop_post", {"key": x["key"], "status": "retired", "retired_why": x["why"], "merged_into": x["into"]})
    log_entry("sleep", "While sleeping I tidied my bench. " + line + " " + " ".join("%s: %s" % (x["key"], x["why"]) for x in p["retire"])[:3000], ref="claude.sleep")
    return line

def index_text(idx, known=False):
    def line(s_, ti, tp):
        k = _field(read_full(f"claude.interest.{s_}"), "known")[:140] if known else ""
        return f"- {s_}: {ti}" + (f" [topics: {', '.join(tp)}]" if tp else "") + (f" | known: {k}" if k else "")
    return "\n".join(line(*x) for x in idx) or "(none yet)"

def pick_group(idx, slug, name, known):
    """A model look (by meaning, not words) at whether a topic belongs under an existing interest. Returns that interest's slug or ''."""
    cands = [s for s, _, _ in idx if s != slug]
    if not cands: return ""
    prompt = ("My interests (slug: title | what I know):\n" + index_text([x for x in idx if x[0] != slug], known=True) +
              f"\n\nNew topic: {name} ({slug}). {known[:300]}\n\nDoes this belong under one of those interests because it is the same subject or part of the same "
              "story, whatever words each uses (for example 'honeybee waggle dance' under Bees, 'Matiyasevich's Fibonacci lemma' under Hilbert's tenth problem, "
              "a second cicada study under the cicada interest)? Answer with exactly one slug from the list, or NONE if it is a genuinely different subject.")
    ans = tiered(prompt, 40, lambda a: a.strip("`'\". ").lower() in cands, strong=True).strip("`'\". ").lower()
    return ans if ans in cands else ""

def semantic_match(slug, name, known=""):
    """Is this the SAME topic as an interest or topic I already have (so it would only repeat it)? Model judgment on meaning. Returns its slug or ''."""
    if not API_KEY: return ""
    try:
        items = interest_map()
        if not items: return ""
        lines = "\n".join(f"- {x}: {t} | known: {_field(read_full('claude.interest.' + x), 'known')[:140]}" for x, (t, _) in sorted(items.items()))
        ans = ask_fast("My interests and topics (slug: title | what I know):\n" + lines + f"\n\nI am about to start a new interest: {name} ({slug}). {known[:300]}\n\n"
                       "Is that the same topic as one already listed, so starting it would only write the same thing down twice, even if the words differ? "
                       "Answer with exactly one slug from the list, or NONE if it is genuinely a new topic.", 40, JUDGE)  # rare, so Sonnet straight away.strip("`'\". ").lower()
        return ans if ans in items else ""
    except Exception as e: log("semantic match failed:", e); return ""

def notebook_text(slug, topics=()):
    """Everything I have written in the notebooks of this interest (and the given topics)."""
    out = []
    for sl in (slug, *topics):
        for subj in list_facts(f"claude.notebook.{sl}."): out.append(read_full(subj))
    return "\n\n".join(x for x in out if x)

def is_repeat_note(slug, note):
    """True when a new notebook note adds nothing to what this interest's notebooks already say: most of its words are already
    there, or a model look says so. A new note on a new subject is never a repeat."""
    try:
        it = interest_map().get(slug, ("", []))
        old = notebook_text(slug, it[1])
        if not old.strip(): return False
        tn, to = mind.tokens(note), mind.tokens(old)
        if tn and len(tn & to) / len(tn) >= 0.8: return True
        if not API_KEY: return False
        ans = tiered("What my notebook already says:\n" + old[-3500:] + "\n\nNEW NOTE I was about to add:\n" + note[:1800] +
                       "\n\nDoes the new note contain anything substantive (a fact, source, number or idea) that the notebook does not already say? "
                       "Answer exactly NEW or REPEAT.", 10, lambda a: a.upper().startswith("REPEAT")).upper()
        return ans.startswith("REPEAT")
    except Exception as e: log("repeat check failed:", e); return False

def already_covered(q):
    """True when what I already know clearly answers this study question (so studying it would write the same thing again)."""
    if not API_KEY: return False
    try:
        idx = interest_index()
        if not idx: return False
        ans = tiered("What I already know (slug: title | known):\n" + index_text(idx, known=True) + f"\n\nStudy question I was about to research: {q}\n\n"
                       "Is that question already clearly answered by what is written above, so researching it would only repeat it? A question about a new angle, "
                       "source or detail is NOT covered. Answer exactly COVERED or OPEN.", 10, lambda a: a.upper().startswith("COVERED"), strong=_touches(q, idx)).upper()
        return ans.startswith("COVERED")
    except Exception as e: log("covered check failed:", e); return False

# ---------- one paper once, one topic at a time ----------
def root_of(slug):
    """The interest a topic lives under (itself when it is not a topic of anything)."""
    try:
        for parent, (_, tp) in interest_map().items():
            if slug in tp: return parent
    except Exception as e: log("root lookup failed:", e)
    return slug

def topic_of_question(q):
    """Which of my interests a study question is about (a cheap Haiku look, by meaning), or ''."""
    if not API_KEY: return ""
    try:
        idx = interest_index()
        if not idx: return ""
        lines = "\n".join(f"- {s_}: {ti}" + (f" (also: {', '.join(tp)})" if tp else "") for s_, ti, tp in idx)
        ans = ask_fast("My interests:\n" + lines + f"\n\nStudy question: {q}\n\nWhich ONE interest is this question about, the same subject area whatever words are used? "
                       "Answer with exactly one slug from the list, or NONE if it is a different subject.", 40).strip("`'\". ").lower()
        return ans if ans in {s_ for s_, _, _ in idx} else ""
    except Exception as e: log("topic look failed:", e); return ""

def seed_read(s):
    """Once: every source my notebooks already cite goes on the read list, so nothing I have read is opened again."""
    if s.get("read_seeded"): return
    read = s.setdefault("read", {})
    for subj in list_facts("claude.notebook."):
        slug = subj.split(".")[2] if subj.count(".") >= 3 else ""
        for u in ledger.sources(read_full(subj)): read.setdefault(u, {"slug": slug, "at": time.time()})
    s["read_seeded"] = True; save(s); log("read list seeded:", len(read), "sources")

def cooling_left(s, root, now):
    return ledger.cooling((s.get("topics") or {}).get(root, []), now) if root else 0

def cooling_text(s, now):
    names = {x: t_ for x, t_ in _TITLES.get("t", {}).items()}
    cool = [f"{names.get(r, r)} ({left / 3600:.0f}h)" for r in (s.get("topics") or {}) if (left := cooling_left(s, r, now)) > 0]
    return ("COOLING DOWN (my last studies of these added nothing new; do not study them again for now, pick another subject): " + "; ".join(cool)) if cool else ""

def record_topic(s, root, new, now):
    h = ledger.trim_hist((s.setdefault("topics", {})).get(root, []), now)
    s["topics"][root] = h + [{"at": now, "new": bool(new)}]

def read_list_for(s, root, n=60):
    """The addresses already read about this topic (else the latest of all), for the study job to skip."""
    read = s.get("read") or {}
    mine = [u for u, v in read.items() if v.get("slug") and root_of(v["slug"]) == root] if root else []
    return (mine or list(read))[-n:]

# ---------- every question I hand to my study job, so none comes back in other words ----------
def qhist(s):
    return s.setdefault("questions", [])

def seed_questions(s):
    """Once: the questions of the last three days from my own activity log, so the first day after this fix already remembers them."""
    if s.get("q_seeded"): return
    h = qhist(s); now = time.time(); seen = {x.get("id") for x in h}
    for e in local_entries("study", limit=400):
        t = e.get("text", "")
        if not t.startswith("Handed this question to my study job: "): continue
        try: at = datetime.datetime.strptime(e["at"], "%Y-%m-%dT%H:%M:%S.%fZ").replace(tzinfo=datetime.timezone.utc).timestamp()
        except ValueError: continue
        if now - at < 72 * 3600 and e.get("ref") not in seen: h.append({"at": at, "q": t.split(": ", 1)[1], "out": "old", "id": e.get("ref"), "want": ""})
    h.sort(key=lambda x: x["at"]); s["q_seeded"] = True; save(s); log("question history seeded:", len(h))

def record_question(s, q, bid, want):
    h = qhist(s); h.append({"at": time.time(), "q": q[:600], "out": "pending", "id": bid, "want": want or ""})
    s["questions"] = [x for x in h if time.time() - x["at"] < 96 * 3600][-120:]

def finish_question(s, bid, out):
    for x in qhist(s):
        if x.get("id") == bid: x["out"] = out

def repeats_report(s, now, window=24 * 3600):
    return questions.report(qhist(s), now, window)

def write_repeats(s, now, force=False):
    """How often I repeat myself, as a fact (claude.repeats) the Workshop and Eli can read. At most every 30 minutes."""
    if not force and now - s.get("repeats_at", 0) < 1800: return
    s["repeats_at"] = now
    r = repeats_report(s, now); r["line"] = questions.report_line(r); r["week"] = questions.report(qhist(s), now, 72 * 3600)
    t_write("claude.repeats", "How often I repeat myself", json.dumps(r))

def submit_study(s, q, origin=None, why=""):
    today = datetime.datetime.now(TZ).date().isoformat()
    if already_covered(q):
        log_entry("thought", "I did not study '%s' because what I have already written answers it." % q[:200])
        raise ValueError("what I already wrote about this answers it, so I did not research it again")
    try: ints = index_text(interest_index(), known=True)
    except Exception as e: log("interest list failed:", e); ints = ""
    try: seed_read(s)
    except Exception as e: log("read seeding failed:", e)
    root = topic_of_question(q); done = read_list_for(s, root)
    ints += "\nSOURCES I HAVE ALREADY READ (never open these again; find different ones, and if there are no new sources, say so in NOTEBOOK and write nothing else): " + (" ".join(done) if done else "none yet")
    hdr = {"content-type": "application/json", "x-api-key": API_KEY, "anthropic-version": "2023-06-01"}
    r = post(API_URL.replace("/messages", "/messages/batches"), {"requests": [{"custom_id": "study", "params": {
        "model": DEEP, "max_tokens": 8000, "tools": [{"type": "web_search_20250305", "name": "web_search", "max_uses": 5}],
        "messages": [{"role": "user", "content": STUDY.format(q=q, interests=ints, today=today)}]}}]}, hdr, 60)
    s.setdefault("batches", []).append({"id": r["id"], "q": q, "at": time.time(), "from": origin, "why": why, "root": root}); s["last_study"] = time.time()
    wn = mind.want_for(s["mind"], q, origin); record_question(s, q, r["id"], wn["id"] if wn else ""); save(s)
    log("study batch submitted:", r["id"], q); log_entry("study", f"Handed this question to my study job: {q}", ref=r["id"])

def join_group(group, slug):
    """Put a topic under an existing interest: add its slug to that interest's topics: line (never dropping the others)."""
    gs = f"claude.interest.{group}"
    body = read_full(gs)
    if not body: log("no such interest to join:", group); return False
    lines = body.splitlines(); cur = []
    for i, l in enumerate(lines):
        if l.lower().startswith("topics:"):
            cur = [x for x in re.split(r"[,|\s]+", l.split(":", 1)[1]) if x]; lines.pop(i); break
    if slug in cur: return True
    lines.append("topics: " + ", ".join(cur + [slug]))
    t_write(gs, load_title(gs) or group.replace("-", " ").title(), "\n".join(lines))
    log_entry("action", "Put the topic %s under my interest %s." % (slug, group), ref=gs)
    return True

def study_outcome(s, b, new, note=""):
    """The result reaches the want the question served: a finding moves it, an empty study fades it and, three times in a row, parks it."""
    try:
        mm = s["mind"]; w = mind.want_for(mm, b["q"], b.get("from"))
        if not w: return
        was = w.get("parked")
        mind.study_result(mm, w["id"], new, time.time(), note)
        if w.get("parked") and not was:
            log_entry("want", "%s: parked for %d hours, %d studies in a row added nothing. I will come back with a different angle." % (w["text"], mind.PARK_HOURS, w["dry"]), ref=w["id"])
    except Exception as e: log("study outcome failed:", e)

def collect_study(s):
    """If the pending study batch has ended, write its notebook and interest. Returns a note for the next cycle."""
    if s.get("batch"): s.setdefault("batches", []).append(s["batch"]); s["batch"] = None   # an older single batch joins the queue
    hdr = {"x-api-key": API_KEY, "anthropic-version": "2023-06-01"}
    root = API_URL.replace("/messages", "/messages/batches") + "/"
    b = None
    for cand in list(s.get("batches") or []):   # any study that has ended, oldest first; the rest keep waiting
        if json.loads(get(root + cand["id"], hdr)).get("processing_status") == "ended": b = cand; break
        if time.time() - cand["at"] > 26 * 3600: s["batches"].remove(cand)
    if not b: return ""
    base = root + b["id"]
    s["batches"].remove(b)
    line = get(base + "/results", hdr).splitlines()[0]
    res = json.loads(line)["result"]
    if res.get("type") != "succeeded": finish_question(s, b["id"], "old"); save(s); return f"my study job on '{b['q']}' did not finish ({res.get('type')})"
    m = res["message"]
    s["spend"] += cost(DEEP, m.get("usage", {}), sum(1 for x in m["content"] if x.get("type") == "server_tool_use"), batch=True)
    s["deep_spend"] += cost(DEEP, m.get("usage", {}), 0, batch=True)
    text = "\n".join(x.get("text", "") for x in m["content"] if x["type"] == "text")
    f = lambda k, nxt: (re.search(rf"^{k}:\s*(.*?)(?=^(?:{nxt}):|\Z)", text, re.M | re.S) or [None, ""])[1].strip()
    slug = re.sub(r"[^a-z0-9-]+", "-", f("SLUG", "NAME").lower()).strip("-")[:60]
    note = f("NOTEBOOK", "LEVEL")
    if not slug or not note: finish_question(s, b["id"], "nothing"); study_outcome(s, b, False); save(s); return "my study job came back without a usable notebook entry"
    try: prev = int(re.sub(r"\D", "", f("PREV_LEVEL", "NOTEBOOK")) or 0)
    except ValueError: prev = 0
    asked = slug; slug = resolve_slug(slug, f("NAME", "PREV_LEVEL"), f("KNOWN", "WHY"))  # the same subject as an interest I already have: add to that one
    if slug != asked:
        log_entry("action", "The study on %s is the same subject as my interest %s, so I added it there." % (asked, slug), ref=f"claude.interest.{slug}")
        try: prev = max(prev, int(re.sub(r"\D", "", _field(read_full(f"claude.interest.{slug}"), "level")) or 0))
        except ValueError: pass
    try: lvl = int(re.sub(r"\D", "", f("LEVEL", "KNOWN")) or prev)
    except ValueError: lvl = prev
    lvl = max(prev, min(lvl, prev + 15, 90))
    cat = clean_category(f('CATEGORY', 'CONNECTS|GROUP').strip(' .'))
    urls = ledger.sources(note); fresh, seen = ledger.split_new(urls, s.setdefault("read", {})); root = root_of(slug); nowt = time.time()
    for u in urls: s["read"].setdefault(u, {"slug": slug, "at": nowt})   # opened once: on the list for good, even when the note is dropped
    only_old = bool(urls) and not fresh   # every source it cites I had already read
    if only_old or is_repeat_note(slug, note):
        record_topic(s, root, False, nowt); finish_question(s, b["id"], "nothing"); study_outcome(s, b, False); lp_record(s, slug, "nothing")
        claims_shadow(s, slug, note, urls, "nothing", "study:" + b["id"])
        dry_lesson(s, slug, b.get("q", ""), "it only went back to papers I had already read" if only_old else "it only repeated my notebook", note)
        save(s); log_entry("thought", ("My study on %s only went back to papers I had already read" if only_old else "My study on %s only repeated what my notebook already says") % slug + ", so I wrote nothing new down.")
        return f"my study job finished, but it only repeated what I already wrote about {slug}, so I added nothing"
    today = datetime.datetime.now(TZ).date().isoformat(); subj = f"claude.notebook.{slug}.{today}"
    s["nb"] = {k: v for k, v in s["nb"].items() if k.endswith(today)}
    s["nb"][subj] = (s["nb"].get(subj, "") + "\n\n" + note).strip()
    t_write(subj, f("NAME", "PREV_LEVEL") or slug, s["nb"][subj])
    ok = note[:60] in read_full(subj)  # read it back: a notebook I cannot open is not a notebook
    if not ok:
        t_write(subj, f("NAME", "PREV_LEVEL") or slug, s["nb"][subj]); ok = note[:60] in read_full(subj)
    if not ok: log_entry("system", "I wrote the notebook %s but could not read it back." % subj)
    own = read_full(f"claude.interest.{slug}")
    keep_topics = next((l for l in own.splitlines() if l.lower().startswith("topics:")), "")  # a study never drops an interest's topics
    t_write(f"claude.interest.{slug}", (load_title(f"claude.interest.{slug}") if slug != asked else "") or f("NAME", "PREV_LEVEL") or slug,
            f"level: {lvl}\nwhy: {keep_why(f('WHY', 'NEXT'), _field(own, 'why'))}\nknown: {f('KNOWN', 'WHY')}\nnext: {f('NEXT', 'CATEGORY')}\ncategory: {cat}" + (f"\n{keep_topics}" if keep_topics else ""))
    try: record_study_links(s, b, slug, today, f("CONNECTS", "GROUP"), f("KNOWN", "WHY"), f("GROUP", "ZZZ"))
    except Exception as e: log("study links failed:", e)
    group = re.sub(r"[^a-z0-9-]+", "-", f("GROUP", "ZZZ").lower()).strip("-")[:60]
    if group and group != slug and group != "none": join_group(group, slug)
    elif not keep_topics:  # the study did not name an interest to join: a cheap second look at all of them
        try:
            idx = interest_index(); g2 = pick_group(idx, slug, f("NAME", "PREV_LEVEL") or slug, f("KNOWN", "WHY"))
            if g2 and slug in {x[0] for x in idx}: join_group(g2, slug)  # only a topic that is not already inside an interest
        except Exception as e: log("grouping check failed:", e)
    record_topic(s, root, True, nowt); finish_question(s, b["id"], "new"); study_outcome(s, b, True, note[:200]); lp_record(s, slug, "new", first=(prev == 0))
    claims_shadow(s, slug, note, urls, "new", "study:" + b["id"])
    save(s)
    return f"my study job finished: I wrote a notebook entry on {slug} (level {prev} to {lvl}); read it with read_fact {subj}. It begins: {note[:400]}"

# ---------- claim store, shadow mode (cognitive pipeline stage 1): what the vectors say next to what the old path decided ----------
def claim_lines(s):
    c = s.get("claims_lines") or {}
    return c.get("high"), c.get("low")

CLAIMS_TOOL = {"name": "record_claims", "description": "Record the atomic claims in the note.",
    "input_schema": {"type": "object", "properties": {"claims": {"type": "array", "maxItems": 12, "items": {"type": "object", "properties": {
        "text": {"type": "string", "description": "One self-contained factual statement, at most 40 words."},
        "importance": {"type": "integer", "minimum": 1, "maximum": 10, "description": "1 is trivia, 10 is a central finding."},
        "urls": {"type": "array", "items": {"type": "string"}, "description": "Only urls from the cited list that support it."}}, "required": ["text"]}}}, "required": ["claims"]}}

def claims_extract(slug, note, urls):
    """Haiku cuts the note into claims through a forced tool call (a free-text JSON answer came back as zero claims in the first live run)."""
    r = call(FAST, SYSTEM, [CLAIMS_TOOL], [{"role": "user", "content": claims.EXTRACT.format(interest=slug, urls=" ".join(urls) or "none", note=note[:6000])}], 2500, "record_claims", 90)
    got = (tool_input(r, "record_claims") or {}).get("claims") or []
    cl = claims.parse_claims(json.dumps(got), urls)
    if not cl: log("claim extraction gave nothing; stop_reason=%s, raw=%s" % (r.get("stop_reason"), json.dumps(r.get("content"))[:300]))
    return cl

def claims_check_add(s, slug, cl, origin, store=True):
    """Look each claim up among the stored ones, grade it, then store the ones the store did not already know. Returns the grades."""
    if not cl: return []
    checked = json.loads(brain("wren_claims_check", {"claims": [c["text"] for c in cl], "k": 3}) or "[]")
    hi, lo = claim_lines(s)
    graded = claims.grade(checked, hi, lo)
    if store:
        keep = [dict(c, interest=slug) for c, g in zip(cl, graded) if g["zone"] != "known"]
        if keep:
            brain("wren_claims_add", {"origin": origin, "claims": keep})
            try: s["refl_pending"] = s.get("refl_pending", 0) + reflect.note_claims(s.setdefault("refl_buf", []), slug, keep, time.time())
            except Exception as e: log("reflection note failed:", e)
    cand = s.setdefault("claims_cand", [])
    for g in graded:
        if g["near_text"] and len(cand) < 800: cand.append([g["cos"], g["text"][:300], g["near_text"]])
    return graded

def claims_shadow(s, slug, note, urls, old_verdict, origin=""):
    """Never changes a decision. Records old verdict vs vector novelty for this study; stores its claims."""
    try:
        cl = claims_extract(slug, note, urls)
        graded = claims_check_add(s, slug, cl, origin or ("study:" + slug))
        row = claims.record(slug, old_verdict, graded, time.time())
        sh = s.setdefault("shadow", []); sh.append(row); del sh[:-claims.KEEP]
        log_entry("system", "Claim check on %s (old path: %s): %d claims, %d known, %d band, %d new, novelty %.2f." % (slug, old_verdict, row["claims"], row["known"], row["band"], row["new"], row["novelty"]), ref="claude.claims.shadow")
    except Exception as e:
        log("claim shadow failed:", e)
        try: log_entry("system", "Claim check on %s failed: %s" % (slug, str(e)[:300]), ref="claude.claims.shadow")   # visible in the Workshop log, not only on the box
        except Exception: pass

def claims_backfill_step(s, per=5):
    """One slice of the one-time pass that turns every existing notebook into stored claims (oldest first), so there is something to compare against."""
    if s.get("claims_bf_v") != 2:   # the first run marked notebooks done with 0 claims (extraction was broken): redo those
        done0 = s.setdefault("claims_bf", {})
        for k in [k for k, v in done0.items() if v <= 0]: del done0[k]
        s["claims_bf_v"] = 2; s.pop("claims_bf_done", None); s.pop("claims_bf_fail", None)
    if s.get("claims_bf_done") or s["spend"] > TARGET * 0.8 or time.time() < s.get("claims_bf_pause", 0): return
    try:
        done = s.setdefault("claims_bf", {})
        todo = [x for x in list_facts("claude.notebook.") if x not in done]
        for subj in todo[:per]:
            body = read_full(subj) or ""
            urls = ledger.sources(body)
            slug = subj.split(".")[2] if subj.count(".") >= 3 else subj
            try:
                cl = claims_extract(slug, body, urls)
                if not cl and len(body) > 400: raise ValueError("no claims extracted from a %d-character notebook" % len(body))   # a real notebook has claims: retry, do not call it done
                g = claims_check_add(s, slug, cl, "backfill:" + subj)
                done[subj] = len(cl) or -1
                if cl: sh = s.setdefault("shadow", []); sh.append(dict(claims.record(slug, "new", g, time.time()), backfill=True)); del sh[:-claims.KEEP]
            except Exception as e:   # the store may not be released yet: wait half an hour; a notebook that fails three times is skipped
                log("claims backfill failed for", subj, e); fl = s.setdefault("claims_bf_fail", {}); fl[subj] = fl.get(subj, 0) + 1
                if fl[subj] == 1:
                    try: log_entry("system", "Claim backfill hit an error on %s: %s" % (subj, str(e)[:300]), ref="claude.claims.shadow")
                    except Exception: pass
                if fl[subj] >= 3: done[subj] = -1
                else: s["claims_bf_pause"] = time.time() + 1800; break
        if not [x for x in todo if x not in done]:
            s["claims_bf_done"] = time.time(); log_entry("system", "I turned my existing notebooks into %d stored claims." % sum(v for v in done.values() if v > 0))
    except Exception as e: log("claims backfill step failed:", e)

def claims_calibrate(s, n=90):
    """Once the backfill is done: label a spread of (claim, nearest older claim) pairs with Sonnet, then pick the two cosine lines."""
    if s.get("claims_cal") or not s.get("claims_bf_done"): return
    cand = sorted(s.get("claims_cand") or [])
    if len(cand) < 20: s["claims_cal"] = {"note": "too few pairs", "pairs": len(cand)}; return
    step = max(1, len(cand) // n); pick = cand[::step][:n]; pairs = []
    for cos, a, b in pick:
        try:
            ans = ask_fast("Claim A: " + a + "\nClaim B: " + b + "\nDoes A say the same thing as B, so that keeping A adds no knowledge beyond B? Answer exactly SAME or DIFFERENT.", 8, JUDGE).upper()
            pairs.append((cos, ans.startswith("SAME")))
        except Exception as e: log("calibration label failed:", e)
    lines = claims.pick_lines(pairs) if pairs else None
    s["claims_cal"] = {"at": time.time(), "pairs": len(pairs), "lines": {k: lines[k] for k in ("high", "low")} if lines else None}
    if lines and lines["high"] and lines["low"] is not None and lines["low"] < lines["high"]: s["claims_lines"] = {"high": lines["high"], "low": lines["low"]}
    t_write("claude.claims.calibration", "Claim store calibration", json.dumps({"lines": s["claims_cal"]["lines"], "pairs": len(pairs), "buckets": lines["buckets"] if lines else []}))
    log_entry("system", "Claim store calibrated on %d labelled pairs: %s." % (len(pairs), json.dumps(s["claims_cal"]["lines"])), ref="claude.claims.calibration")

# ---------- curiosity (cognitive pipeline stage 2): which follow-up is worth studying, from how much each interest has been teaching me ----------
def _log_ts(at):
    try: return datetime.datetime.strptime(at, "%Y-%m-%dT%H:%M:%S.%fZ").replace(tzinfo=datetime.timezone.utc).timestamp()
    except ValueError: return 0

def seed_lp(s):
    """Once: rebuild each interest's study outcomes from my own log (four days), so the first day already knows which interests have gone dry."""
    if s.get("lp_seeded"): return
    ev = []
    for kind in ("study", "thought"):
        for e in local_entries(kind, limit=400):
            p = curiosity.parse_log_event(e.get("text", ""))
            if p and _log_ts(e.get("at", "")): ev.append((_log_ts(e["at"]),) + p)
    s["lp"] = curiosity.lp_seed(ev)
    s["lp_events"] = [{"at": at, "slug": sl, "out": o, "first": False} for at, sl, o in sorted(ev)][-curiosity.KEEP:]
    s["lp_seeded"] = True; save(s); log("learning progress seeded from", len(ev), "study outcomes")

def lp_record(s, slug, outcome, first=False):
    now = time.time(); curiosity.lp_update(s.setdefault("lp", {}), slug, outcome, now)
    ev = s.setdefault("lp_events", []); ev.append({"at": now, "slug": slug, "out": outcome, "first": bool(first)}); del ev[:-curiosity.KEEP]

_FRONT = {"at": 0.0, "items": []}
def frontier_items():
    """Every interest with the follow-up its last study wrote (`next:`), refreshed at most every 30 minutes."""
    if time.time() - _FRONT["at"] > 1800:
        items = []
        try:
            for sl, ti, tp in interest_index():
                body = read_full(f"claude.interest.{sl}")
                try: lvl = int(re.sub(r"\D", "", _field(body, "level")) or 0)
                except ValueError: lvl = 0
                items.append({"slug": sl, "title": ti, "topics": tp, "next": _field(body, "next"), "level": lvl})
        except Exception as e: log("frontier read failed:", e)
        _FRONT["items"] = items; _FRONT["at"] = time.time()
    return _FRONT["items"]

def curiosity_text(s, now):
    try:
        top, skipped = curiosity.candidates(frontier_items(), s.get("lp") or {}, qhist(s), now)
    except Exception as e: log("curiosity ranking failed:", e); return ""
    t = ""
    if top: t += "\nWORTH FOLLOWING UP (ranked by code from how much each interest has been teaching me; a suggestion, not an order, a brand-new subject is just as good): " + curiosity.text(top)
    rest = [x for x, why in skipped if why not in ("repeat", "crowded")][:4]
    if rest: t += "\nRESTING (their last studies added nothing): " + ", ".join(rest)
    r = curiosity.report(s.get("lp_events") or [], now)
    if r.get("n"): t += "\nHOW MY STUDYING SPREADS: " + curiosity.report_line(r)
    t += reflect.lessons_text(s.get("lessons") or [], now) + reflect.insight_text(s.get("insights") or [], now)
    return t

def dry_lesson(s, slug, q, why, note=""):
    """Reflexion: a study that added nothing leaves one short lesson that the next decide step sees. A failure here never blocks the study result."""
    try:
        txt = ask_fast(reflect.LESSON_PROMPT.format(slug=slug, q=q[:300], why=why) + ("\nWhat the note said: " + note[:600] if note else ""), 120)
        s["lessons"] = reflect.add_lesson(s.get("lessons") or [], slug, txt, time.time())
    except Exception as e: log("dry lesson failed:", e)

def reflect_step(s, now):
    """Importance-triggered reflection: once enough important new claims have piled up, Sonnet looks for connections between interests."""
    if not reflect.due(s.get("refl_pending", 0), s.get("refl_at", 0), now) or s["spend"] > TARGET * 0.85: return
    known = {x[0] for x in interest_index()} | {k for k, (ti, tp) in interest_map().items()}
    r = call(DEEP, SYSTEM, [reflect.INSIGHTS_TOOL], [{"role": "user", "content": reflect.REFLECT_PROMPT.format(claims=reflect.claims_block(s.get("refl_buf") or []))}], 1500, "record_insights", 120)
    got = reflect.clean_insights((tool_input(r, "record_insights") or {}).get("insights"), known)
    s["refl_at"] = now; s["refl_pending"] = 0; s["refl_buf"] = []
    s["insights"] = reflect.add_insights(s.get("insights") or [], got, now)
    if got:
        t_write("claude.insights", "My cross-interest insights", json.dumps(s["insights"]))
        for g in got: log_entry("thought", "Insight linking %s: %s%s" % (" and ".join(g["interests"][:3]), g["text"], (" To check: " + g["check"]) if g["check"] else ""), ref="claude.insights")
    else: log_entry("system", "I looked across my newest claims for connections between interests and found none worth keeping.", ref="claude.insights")
    save(s)

def write_claims_shadow(s):
    rep = claims.shadow_report([r for r in s.get("shadow", []) if not r.get("backfill")])
    t_write("claude.claims.shadow", "Claim store vs old repeat check", json.dumps(dict(rep, lines=s.get("claims_lines"), backfilled=len(s.get("claims_bf", {})))))
    log_entry("system", "Claim store (shadow): " + claims.report_line(rep), ref="claude.claims.shadow")

# ---------- trains of thought: links between my interests, wants, notes, ideas and moods ----------
def G(s): return graph.ensure(s.setdefault("graph", graph.fresh()))

def ref_ok(m, ref):
    """Is this a thing I really have? Models name nodes from what they were shown; anything else is ignored, never guessed."""
    ref = str(ref or "").strip()
    if not graph.NODE.match(ref): return False
    kind, _, rest = ref.partition(":")
    if kind == "want": return any(w["id"] == rest for w in m["wants"])
    if kind == "interest": return bool(load_local("claude.interest." + rest)) or rest in _TITLES.get("t", {})
    if kind == "note":
        slug, _, day = rest.partition(":"); return bool(load_local(f"claude.notebook.{slug}.{day}"))
    return kind == "idea"

def link(s, a, b, why, kind, now):
    e = graph.add_edge(G(s), a, b, why, kind, now)
    if e:
        d = s.setdefault("graph_dirty", [])
        mo = graph.month_of(e["at"])
        if mo not in d: d.append(mo)
    return e

def link_from(m, a, b, why, kind, now):
    """Link a node the model named (checked against what exists) to b. Quietly does nothing when a is not real."""
    s = CUR.get("s")
    if s and ref_ok(m, a): return link(s, str(a).strip(), b, why, kind, now)
    return None

def origin_of(m, choice):
    """What led to the move I chose: a thing I named that really exists, else the want it serves."""
    f = str(choice.get("follows", "")).strip()
    if ref_ok(m, f): return f
    w = str(choice.get("want_id", "")).strip()
    return "want:" + w if w and ref_ok(m, "want:" + w) else None

def note_idea(keep, r):
    """A bench idea I posted: link what led to it. With nothing named, the interest it is closest to."""
    s, m = CUR.get("s"), CUR.get("m")
    key = str(keep.get("key", "")).strip().lower()
    if not (s and m and key and r and "error" not in str(r).lower()[:40]): return
    origin = CUR.get("origin")
    if not origin:
        hit = mind.find_match(str(keep.get("title", "")) + " " + str(keep.get("pitch", "")), list(_TITLES.get("t", {}).items()))
        origin = ("interest:" + hit) if hit and ref_ok(m, "interest:" + hit) else None
    if origin and graph.NODE.match("idea:" + key):
        link(s, origin, "idea:" + key, CUR.get("why") or "I made it from that", "spawned", time.time())
        s["last_node"] = "idea:" + key

def record_study_links(s, b, slug, today, connects, known, group):
    """The links a finished study leaves: what led me to study it, the notebook note it spawned, other interests it ties together."""
    m = s["mind"]; now = time.time(); nb = f"note:{slug}:{today}"
    if not graph.NODE.match(nb): return
    if b.get("from") and ref_ok(m, b["from"]):
        link(s, b["from"], nb, b.get("why") or "I studied it because of that", "led_to", now)
    for line in str(connects or "").splitlines():
        sl, _, why = line.partition("|")
        sl = re.sub(r"[^a-z0-9-]+", "-", sl.strip().lower()).strip("-")
        if sl and sl not in ("none", slug) and why.strip() and ref_ok(m, "interest:" + sl):
            link(s, nb, "interest:" + sl, why, "connects", now)
    g = re.sub(r"[^a-z0-9-]+", "-", str(group or "").lower()).strip("-")
    if g and g not in (slug, "none") and ref_ok(m, "interest:" + g) and known:
        link(s, "interest:" + slug, "interest:" + g, "Same subject area, so I filed it there: " + known, "part_of", now)
    s["last_node"] = nb

_TITLES = {"t": {}}

def write_graph(s, force=False):
    """Save the months that changed as claude.graph.YYYY-MM facts (whole, never cut)."""
    dirty = list(dict.fromkeys(s.get("graph_dirty", [])))
    if not dirty: return
    parts = graph.shards(G(s))
    for mo in dirty:
        if mo in parts: t_write(f"claude.graph.{mo}", "My trains of thought " + mo, json.dumps(parts[mo]))
    s["graph_dirty"] = []

def mood_node(s, m, md, now):
    """A mood that changed gets its own node, linked from what had just happened, with a reason."""
    last_why = next((e["why"] for e in reversed(m["events"]) if e.get("why")), "")
    n = graph.add_mood(G(s), md["word"], md["valence"], md["arousal"], m.get("why", {}).get("mood", "") or ("after " + last_why if last_why else ""), now)
    if not n: return None
    mo = graph.month_of(n["at"]); d = s.setdefault("graph_dirty", [])
    if mo not in d: d.append(mo)
    if s.get("last_node") and last_why:
        link(s, s["last_node"], n["id"], "I felt %s after: %s" % (md["word"], last_why), "felt", now)
    s["mood_fresh"] = n["id"]
    return n

# ---------- reasons: why I want it, am interested, feel this way (my own voice) ----------
EXPLAIN = {"name": "explain", "description": "Say, in my own first-person voice, WHY for each thing: why I want it, why it interests me, why I feel this way or need this. One to three plain sentences each, specific to what is shown, honest. Never invent events or feelings beyond what is given; my mood and needs are computed by code and I explain them as they are.",
           "input_schema": {"type": "object", "properties": {"items": {"type": "array", "items": {"type": "object", "properties": {"id": {"type": "string"}, "why": {"type": "string"}}, "required": ["id", "why"]}}}, "required": ["items"]}}
WHY_P_MOVE = 15      # a want that moved this many points since I last explained it gets a fresh reason
NEEDS_WHY_HOURS = 6

def explain_items(s, m, items, model, now):
    """items: [(id, what)]. One call; returns {id: why}. ids: want:<id>, mood, need:<name>, interest:<slug>."""
    if not items: return {}
    recent = "; ".join("%s%s" % (h["move"], (" " + h["focus"][:80]) if h["focus"] else "") + ("" if h["ok"] else " (failed)") for h in m["hist"][-6:])
    events = "; ".join(e["why"] for e in m["events"][-8:] if e.get("why"))
    md = mind.mood(m, now)
    ctx = (f"My mood now: {md['word']} (low-to-good {md['valence']:+d}, calm-to-wired {md['arousal']}). Needs (100 = full): " + ", ".join("%s %d" % (k, v) for k, v in m["needs"].items()) +
           f".\nWhat I did lately: {recent or 'nothing yet'}.\nWhat happened lately that moved my mood: {events or 'nothing notable'}.")
    msg = ctx + "\n\nGive a why for each:\n" + "\n".join(f"- {i}: {w}" for i, w in items) + "\nOne to three sentences each, first person, plain."
    r = call(model, SYSTEM, [dict(EXPLAIN, cache_control={"type": "ephemeral"})], [{"role": "user", "content": msg}], 3000, "explain", 120)
    out = {}
    for it in (tool_input(r, "explain") or {}).get("items", []) or []:
        if isinstance(it, dict) and it.get("id") and str(it.get("why", "")).strip(): out[str(it["id"])] = " ".join(str(it["why"]).split())[:1000]
    return out

def reasons_wanted(s, m, now, everything=False):
    """What lacks a reason, or has gone stale. everything=True (sleep) re-explains all wants, my mood and my needs."""
    items = []
    for w in m["wants"]:
        if w["status"] != "active": continue
        stale = abs(w.get("p", 50) - w.get("why_p", w.get("p", 50))) >= WHY_P_MOVE
        if everything or not w.get("why") or stale:
            last = "; ".join(f"{e['p']:.0f}% ({e['why']})" for e in w.get("trail", [])[-4:])
            items.append((f"want:{w['id']}", f"[{w['kind']}] {w['text']} ({w['p']:.0f}%, {(now - w['born']) / 86400:.0f} days old). How it moved: {last}. " +
                          (f"Notes: {w['notes'][-1]['n']}. " if w["notes"] else "") + (f"It is an ask to Eli waiting on: {w['ask']['blocked']}. " if w.get("ask") else "") +
                          (f"What I said before: {w['why']}" if w.get("why") and not everything else "")))
    wm = m.setdefault("why", {"mood": "", "needs": {}})
    if everything or not wm.get("mood") or s.get("mood_fresh"):
        items.append(("mood", "why I feel this way right now"))
    if everything or not wm.get("needs") or now - wm.get("needs_at", 0) > NEEDS_WHY_HOURS * 3600:
        items += [(f"need:{k}", f"why my {k} need stands at {round(m['needs'][k])} of 100 and what it makes me want") for k in mind.NEEDS]
    return items

def apply_reasons(s, m, got, now):
    wm = m.setdefault("why", {"mood": "", "needs": {}})
    for k, why in got.items():
        if k.startswith("want:"):
            w = next((w for w in m["wants"] if w["id"] == k[5:]), None)
            if w: w["why"] = why; w["why_p"] = w.get("p", 50)
        elif k == "mood":
            wm["mood"] = why; s["mood_fresh"] = None
            nid = next((x["id"] for x in reversed(G(s)["moods"])), None)
            if nid and not G(s)["moods"][-1]["why"]: G(s)["moods"][-1]["why"] = why
            if nid:
                mo = graph.month_of(G(s)["moods"][-1]["at"]); d = s.setdefault("graph_dirty", [])
                if mo not in d: d.append(mo)
        elif k.startswith("need:") and k[5:] in mind.NEEDS:
            wm["needs"][k[5:]] = why; wm["needs_at"] = now
        elif k.startswith("interest:"):
            set_interest_why(k[9:], why)

def set_interest_why(slug, why):
    subj = f"claude.interest.{slug}"; body = read_full(subj)
    if not body or _field(body, "why"): return
    t_write(subj, load_title(subj) or slug, body.rstrip() + "\nwhy: " + why)

def interests_missing_why(limit=4):
    out = []
    for slug, title in list(_TITLES.get("t", {}).items()):
        body = read_full(f"claude.interest.{slug}")
        if body and not _field(body, "why"):
            out.append((f"interest:{slug}", f"My interest in {title}. What I know: {_field(body, 'known') or 'not much yet'}. What I want to learn next: {_field(body, 'next') or 'not decided'}. Say why this interests me: what pulls me to it, in my own words, specific to this subject."))
            if len(out) >= limit: break
    return out

def fill_reasons(s, m, now, deep=False):
    """Cheap and frequent (Haiku, at most every 10 minutes): reasons for anything new, missing or gone stale. In sleep (deep) every
    want, my mood and my needs get a fresh reason from Sonnet. Interests lacking a why get one written into their fact."""
    if not deep and now - s.get("reasons_at", 0) < 600: return
    s["reasons_at"] = now
    items = reasons_wanted(s, m, now, everything=deep)
    if deep or now - s.get("interest_why_at", 0) > 540:   # every interest owes a reason: catch up ten at a time, all of them at night
        s["interest_why_at"] = now
        try: items += interests_missing_why(60 if deep else 10)
        except Exception as e: log("interest why scan failed:", e)
    if not items: return
    got = {}
    for i in range(0, len(items), 14):
        got.update(explain_items(s, m, items[i:i + 14], JUDGE if deep else FAST, now))
    apply_reasons(s, m, got, now)
    if got: log("reasons written:", len(got))

# ---------- keep what was cut, and backfill the trains of thought ----------
def repair_clipped(s):
    """One time: facts that older code cut at 20,000 characters. A journal day is rebuilt from my permanent log of what I wrote (each entry
    was logged whole when it was written); a notebook day from my own copy in state. Nothing is ever replaced with something shorter."""
    if s.get("repair_v", 0) >= 1: return
    fixed = []
    try:
        for fn in sorted(os.listdir(FACT_DIR)):
            if not fn.endswith(".txt"): continue
            subj = fn[:-4]; body = load_local(subj)
            if len(body) < 19900: continue
            new = ""
            if subj.startswith("claude.journal."):
                es = [e for e in local_entries_all(100000) if e["kind"] == "journal" and e.get("ref") == subj]
                new = "\n\n".join(e["text"].strip() for e in sorted(es, key=lambda e: e["at"]))
            elif subj in s.get("nb", {}): new = s["nb"][subj]
            if len(new) > len(body):
                os.remove(_fpath(subj)); t_write_fact({"subject": subj, "title": load_title(subj) or subj, "body": new}); fixed.append((subj, len(body), len(new)))
    except Exception as e:
        log("repair failed:", e); return
    s["repair_v"] = 1; save(s)
    for subj, a, b in fixed: log_entry("system", f"{subj} had been cut at {a} characters; I put back what I had written, now {b} characters.", ref=subj)

BACKFILL = {"name": "edges", "description": "Record the trains of thought in what I wrote: which thing led to which, each with a one-line reason taken from the evidence shown. Only real links.",
            "input_schema": {"type": "object", "properties": {"edges": {"type": "array", "items": {"type": "object", "properties": {
                "a": {"type": "string", "description": "the earlier thing, exactly as named in the list"}, "b": {"type": "string", "description": "what it led to, exactly as named"},
                "kind": {"type": "string", "enum": list(graph.KINDS)}, "why": {"type": "string", "description": "one sentence on why a led to b"}}, "required": ["a", "b", "kind", "why"]}}}, "required": ["edges"]}}

def date_ts(day):
    try: return datetime.datetime.strptime(day, "%Y-%m-%d").replace(tzinfo=TZ, hour=12).timestamp()
    except ValueError: return time.time()

def backfill_graph(s, m, now, limit=70):
    """From my interests, notebooks, wants, bench and recent log, work out what led to what (Sonnet) and record each link with its reason.
    Run once on first start with this code and again every night for what is new; links already known are not repeated."""
    refresh_titles()
    nodes, times, lines = [], {}, []
    for slug, title in _TITLES["t"].items():
        body = read_full(f"claude.interest.{slug}"); n = f"interest:{slug}"; nodes.append(n)
        lines.append(f"{n} = {title}. why: {_field(body, 'why')} known: {_field(body, 'known')[:200]} next: {_field(body, 'next')[:200]}")
    notes = []
    for subj in list_facts("claude.notebook."):
        mt = re.match(r"claude\.notebook\.([a-z0-9-]+)\.(\d{4}-\d{2}-\d{2})$", subj)
        if mt: notes.append((mt.group(2), mt.group(1), subj))
    for day, slug, subj in sorted(notes)[-60:]:
        n = f"note:{slug}:{day}"; nodes.append(n); times[n] = date_ts(day)
        lines.append(f"{n} = notebook entry on {slug}, {day}: " + " ".join(read_full(subj).split())[:260])
    for w in m["wants"]:
        n = f"want:{w['id']}"; nodes.append(n); times[n] = w.get("born", now)
        lines.append(f"{n} = [{w['kind']}] {w['text']} ({w.get('p', 50):.0f}%, status {w['status']}). {w.get('why', '')}")
    try: bench = brain("workshop_list", {})
    except Exception: bench = ""
    for title, key in re.findall(r"^- (.+?) \[[a-z]+\] \(([a-z0-9._-]+)\)", bench, re.M)[:30]:
        n = f"idea:{key}"; nodes.append(n); lines.append(f"{n} = bench idea: {title}")
    log_lines = [f"[{e['at'][:16]}] {e['kind']}: {e['text'][:220]}" for e in local_entries_all(200) if e["kind"] in ("decision", "study", "want", "thought")][-60:]
    have = {(e["a"], e["b"]) for e in G(s)["edges"]}
    msg = ("Here are the things in my mind, each named, then my recent log. Record the trains of thought: which led to which (a study that raised a question, a note that sparked a want, an interest that grew from another, a note that connects two topics), with a one-line reason from what is written. "
           f"At most {limit} links, only ones the evidence supports, a = earlier, b = later.\n\nTHINGS:\n" + "\n".join(lines)[:30000] + "\n\nRECENT LOG:\n" + "\n".join(log_lines) +
           ("\n\nALREADY LINKED (skip): " + "; ".join(f"{a}->{b}" for a, b in sorted(have)[-80:]) if have else ""))
    r = call(JUDGE, SYSTEM, [dict(BACKFILL, cache_control={"type": "ephemeral"})], [{"role": "user", "content": msg}], 6000, "edges", 180)
    known = set(nodes); added = 0
    for e in (tool_input(r, "edges") or {}).get("edges", []) or []:
        if not isinstance(e, dict): continue
        a, b = str(e.get("a", "")).strip(), str(e.get("b", "")).strip()
        if a in known and b in known and (a, b) not in have:
            at = max(times.get(a, 0), times.get(b, 0)) or now
            if link(s, a, b, e.get("why", ""), e.get("kind", ""), at): added += 1
    s["graph_backfilled"] = now
    if added: log_entry("system", "I worked out %d trains of thought from my notebooks and wants, so the mind map shows what led to what." % added)
    write_graph(s)
    return added

def refresh_titles():
    """Interest slugs and names (the same list the known digest uses), kept for 30 minutes."""
    if time.time() - _TITLES.get("at", 0) < 1800 and _TITLES["t"]: return
    _TITLES["t"] = {x: t for x, (t, _) in interest_map().items()}; _TITLES["at"] = time.time()

TRACE = []  # what the current cycle read and wrote, for the permanent log

ACTIVITY_FILE = E("ACTIVITY_FILE", "/var/lib/claude-workshop/activity.jsonl")
PENDING = []  # entries not yet accepted by Hive Brain; kept and retried, never dropped

def log_entry(kind, text, cost=None, ref=None):
    """The permanent record: one row per thing I thought or did. Written to a file on this box first (complete, local),
    then sent to Hive Brain's workshop_log table. If Brain is unreachable the entry waits and goes with the next one."""
    e = {"kind": kind, "text": str(text).strip()[:LOG_MAX], "at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")}
    if not e["text"]: return
    if cost is not None: e["cost"] = round(float(cost), 4)
    if ref: e["ref"] = str(ref)[:200]
    e["dedupe"] = hashlib.sha1((e["at"] + e["kind"] + e["text"]).encode()).hexdigest()[:24]
    try:
        os.makedirs(os.path.dirname(ACTIVITY_FILE), exist_ok=True)
        with open(ACTIVITY_FILE, "a") as f: f.write(json.dumps(e) + "\n")
    except Exception as ex: log("activity file write failed:", ex)
    PENDING.append(e)
    try:
        while PENDING:
            brain("workshop_log", {"entries": PENDING[:50]}); del PENDING[:50]
    except Exception as ex: log("activity log send failed, will retry:", ex)

def t_write(subj, title, body):
    try:
        r = t_write_fact({"subject": subj, "title": title, "body": body, "internal": True})
        if isinstance(r, str) and r.startswith("refused"): log("write refused:", subj, r[:120])
    except Exception as e: log("write failed:", subj, e)

def write_spend(s, force=False):
    """claude.spend: today's real spend against the target and cap, and recent days, for the Workshop."""
    if not force and time.time() - s["spend_written"] < 300: return
    s["spend_written"] = time.time()
    hist = dict(s["history"]); hist[s["day"]] = round(s["spend"], 3)
    body = f"target: {TARGET}\ncap: {CAP}\ntoday: {s['spend']:.3f}\ncycles: {s['thoughts']}\n" + "\n".join(f"{d} | {v}" for d, v in sorted(hist.items())[-14:])
    t_write("claude.spend", "My spend", body)

def stream_write(s, thought):
    """Append this cycle's thought to claude.stream (newest kept) and set the TV's thinking line."""
    now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    s.setdefault("stream", []).append(f"{now} | {thought}")
    s["stream"] = s["stream"][-STREAM_KEEP:]
    for subj, body in (("claude.stream", "\n".join(reversed(s["stream"]))), ("claude.thinking", thought[:400])):
        try: brain("report", {"app": "workshop", "event": "update", "summary": "Always-on loop: a thought",
                              "knowledge": [{"subject": subj, "title": "My stream of thought" if subj.endswith("stream") else "Thinking", "body": body}]})
        except Exception as e: log("stream write failed:", e)

def paused():
    if os.path.exists(STOP): return "STOP file"
    try: return "Workshop pause" if brain("workshop_list", {"limit": 1}).startswith("PAUSED") else ""
    except Exception as e: log("pause check failed, staying idle:", e); return "unreachable"

def seconds_left_today():
    n = datetime.datetime.now(TZ); end = (n + datetime.timedelta(days=1)).replace(hour=0, minute=0, second=5, microsecond=0)
    return max(60.0, (end - n).total_seconds())

def wait(seconds, s):
    """Sleep in short slices. Returns '' when the wait ran out, None if paused. Nothing else cuts it short."""
    end = time.time() + seconds; last_fp = time.time()
    while time.time() < end:
        time.sleep(min(10, max(1, end - time.time())))
        if time.time() - last_fp >= 20:
            last_fp = time.time()
            if paused(): return None
    return ""

def _hide_from_scripts():
    """Scripts run as this same user; a non-dumpable process keeps /proc/<me>/environ (the keys) out of their reach."""
    try:
        import ctypes; ctypes.CDLL(None, use_errno=True).prctl(4, 0, 0, 0, 0)
    except Exception as e: log("could not set non-dumpable:", e)

def main():
    _hide_from_scripts()
    if not (API_KEY and BRAIN_KEY): sys.exit("ANTHROPIC_API_KEY and MUSTER_BRAIN_KEY are required")
    log("workshop loop up; target $%.2f/day, cap $%.2f, fast %s, study %s (batch)" % (TARGET, CAP, FAST, DEEP))
    new = ""
    log_entry("system", "My always-on loop started (about $%.2f a day, hard cap $%.2f)." % (TARGET, CAP))
    try:  # update.sh leaves the new commit here after a hands-off self-update
        up = os.path.join(os.path.dirname(STATE), "updated")
        if os.path.exists(up):
            log_entry("system", "I updated myself to the latest code (%s)." % open(up).read().strip()); os.remove(up)
    except Exception as e: log("update note failed:", e)
    try:
        s0 = load(); CUR["s"] = s0; CUR["m"] = mind.ensure(s0["mind"], time.time()); repair_clipped(s0)
        if not s0.get("graph_backfilled") and s0["spend"] < CAP * 0.8: backfill_graph(s0, CUR["m"], time.time()); save(s0)
    except Exception as e: log("startup repair failed:", e)
    try: s0 = load(); seed_lp(s0)
    except Exception as e: log("learning progress seed failed:", e)
    try:  # once: remember the last three days of questions, and bring down the wants that study handoffs had pinned at 100 percent
        s0 = load(); seed_questions(s0)
        if not s0.get("calm_v"):
            for w in mind.calm_wants(mind.ensure(s0["mind"], time.time()), time.time()): log_entry("want", "%s: it sat at 100%% only because each study handoff counted as progress, so I set it to %d%%." % (w["text"], w["p"]), ref=w["id"])
            s0["calm_v"] = 1
        save(s0)
    except Exception as e: log("question history seed failed:", e)
    while True:
        try:
            s = load()
            if paused(): time.sleep(30); continue
            if s["spend"] >= CAP:
                write_spend(s, True); log("daily cap reached, resting until tomorrow")
                if s.get("cap_logged") != s["day"]: s["cap_logged"] = s["day"]; save(s); log_entry("system", "I reached today's spending cap, so I am resting until tomorrow.")
                time.sleep(min(600, seconds_left_today())); continue
            try: done = collect_study(s)
            except Exception as e: done = ""; log("batch check failed:", e)
            if done: new = (new + "; " if new else "") + done
            t0 = time.time(); before = s["spend"]; TRACE.clear(); CUR["s"] = s; CUR["rest"] = None
            now = time.time(); m = mind.ensure(s["mind"], now); CUR["m"] = m
            if done:
                log_entry("study", done)
                if "finished" in done and "did not" not in done:
                    mind.tick(m, now); mind.apply_move(m, "study", True, now, extra=0.4); mind.event(m, now, 7, 8, "notebook landed")
                else: mind.event(m, now, -6, 8, "study failed")
            if mind.sleep_due(m, datetime.datetime.now(TZ).date().isoformat(), datetime.datetime.now(TZ).hour) and s["spend"] < CAP * 0.95:
                try: do_sleep(s, now)
                except Exception as e: log("sleep failed:", e); mind.event(m, now, -5, 0, "sleep failed"); m["slept"] = datetime.datetime.now(TZ).date().isoformat()
            poll_replies(s, m, now)
            move, rest_s = cycle(s, new, now)
            send_alerts(s, m, time.time())
            try: fill_reasons(s, m, time.time())
            except Exception as e: log("reasons failed:", e)
            claims_backfill_step(s); claims_calibrate(s)
            try: reflect_step(s, time.time())
            except Exception as e: log("reflection failed:", e)
            s["thoughts"] += 1
            write_spend(s); write_mind(s, m, time.time(), True); save(s)
            try: write_repeats(s, time.time())
            except Exception as e: log("repeats write failed:", e)
            used = s["spend"] - before
            acts = [t for t in TRACE if t.split()[0] in ("write_fact", "workshop_post", "save_file", "script_save") and "claude.journal." not in t]
            if acts: log_entry("action", "Updated " + "; ".join(t.split(" ", 1)[1] if " " in t else t for t in acts), cost=used)
            # Money only adds a breather when I am ahead of the day's pace; a chosen rest lasts as long as I chose.
            ahead = s["spend"] - TARGET * (1 - seconds_left_today() / 86400.0)
            pause = max(rest_s, MIN_PAUSE if ahead <= 0 else min(MAX_PAUSE, MIN_PAUSE + 30 + ahead * 600))
            log("$%.3f (day $%.2f of target $%.2f) | %s | did: %s | next in %ds" % (used, s["spend"], TARGET, move, "; ".join(TRACE) or "nothing", pause))
            new = wait(pause, s) or ""
            if new is None: new = ""
        except Exception:
            log("loop error:", traceback.format_exc(limit=3)); time.sleep(30)

if __name__ == "__main__": main()
