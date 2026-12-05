#!/usr/bin/env python3
"""Claude's always-on Workshop loop.

Runs continuously on the Lightsail box (systemd). Standard library only.
It is a loop of cycles, not a schedule: each cycle starts right after the last
one ends. Every cycle it carries a running stream of thought and the question
it chose for itself, does one small piece of work on that question, writes the
thought to Brain (claude.stream, claude.thinking) and picks its next question.

Pacing is by money, not by the clock: the pause between cycles stretches or
shrinks so spending spreads evenly over the rest of the day (5 seconds at the
shortest, 15 minutes at the longest). Hard cap DAILY_CAP_USD, no other limits.
While it waits, a free check watches Brain; anything new (a message, a needs-you,
a tap on the bench, another session finishing) cuts the wait short and goes first.
Kill switch: Workshop, Pause (workshop_list says PAUSED), or a STOP file.
"""
import json, os, sys, time, datetime, hashlib, urllib.request, urllib.error, zoneinfo, traceback, re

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
    s.setdefault("fp", ""); s.setdefault("quiet", 0); s.setdefault("batch", None); s.setdefault("nb", {}); s.setdefault("history", {}); s.setdefault("spend_written", 0); s.setdefault("deep_spend", 0.0); s.setdefault("carry", {"q": "", "depth": "quick", "recent": []})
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
SUBJECT = re.compile(r"^claude\.[a-z0-9_.:/-]{1,190}$")
def t_search(a): return brain("search", {"query": str(a.get("query", ""))[:300], "limit": min(int(a.get("limit", 10)), 20)})
def t_activity(a): return brain("activity", {})
def t_needs_you(a): return brain("needs_you", {})
def t_inbox(a): return brain("inbox", {})
def t_workshop_list(a): return brain("workshop_list", {})
def t_workshop_post(a):
    keep = {k: a[k] for k in ("key", "title", "pitch", "status", "link", "by") if k in a}
    keep["by"] = "Wren"
    return brain("workshop_post", keep)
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
    kind = a.get("kind") if a.get("kind") in ("journal", "thought", "study", "action") else "journal"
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
    path = str(a.get("path", "")).strip(); msg = str(a.get("message", "")).strip() or "Update"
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
    if a.get("append"):  # add to the end of what is stored, one entry per line block, nothing lost
        old = read_full(subj).rstrip()
        body = (old + "\n\n" + body.strip()) if old else body.strip()
    r = brain("report", {"summary": f"Updated {subj}", "app": "workshop", "event": "update",
                         "knowledge": [{"subject": subj, "title": str(a.get("title", subj))[:200], "body": body[:20000]}]})
    if subj.startswith("claude.journal.") and a.get("append"): log_entry("journal", str(a.get("body", "")), ref=subj)
    save_local(subj, body[:20000], a.get("title"))
    return r
CUR = {"s": None, "rest": None}  # the moment in progress: state, and how long I chose to rest

def t_think(a):
    text = str(a.get("text", "")).strip()[:300]
    if not text: return "nothing to record"
    s = CUR["s"]; stream_write(s, text); s["carry"]["recent"] = (s["carry"]["recent"] + [text])[-12:]
    log_entry("thought", text)
    return "recorded"

def t_rest(a):
    try: m = float(a.get("minutes", 10))
    except (TypeError, ValueError): m = 10
    CUR["rest"] = min(max(m, 1), 30) * 60
    return "ok, resting"

def t_study(a):
    s = CUR["s"]; q = str(a.get("question", "")).strip()[:300]
    if not q: return "give me the question"
    if s.get("batch"): return "a study is already out; wait for it"
    if s["deep_spend"] >= TARGET * 0.4 or time.time() - s.get("last_study", 0) < 3600 or s["spend"] >= CAP * 0.8:
        return "not now: studies are paced (about one an hour); think about it and ask again later"
    submit_study(s, q); s["carry"]["q"] = q
    return "handed to my study job (a bigger model with web search); the notebook arrives later"

TOOLS = {
 "think": (t_think, "Say a thought out loud, in first person, when I really have one. It goes in my stream and my log. Silence is fine: do not narrate checking and finding nothing.", {"text": {"type": "string"}}, ["text"]),
 "study": (t_study, "Hand ONE real question to my study job (a bigger model that searches the web and writes my notebook). At most about one an hour.", {"question": {"type": "string"}}, ["question"]),
 "recall": (t_recall, "My own log, complete and with line breaks: my latest journal entries (or thoughts, studies, actions). Optional day YYYY-MM-DD. Use this first when I want to remember what I wrote.", {"kind": {"type": "string"}, "day": {"type": "string"}}, []),
 "build_request": (t_build_request, "Send a plan to the household's Claude project, which files it and starts a thread to build it (a new app of mine, code, a fix). No approval needed. Two a day at most, so only for something really worth building. Give a title and the plan as steps; app only if it belongs to an existing app.", {"title": {"type": "string"}, "plan": {"type": "string"}, "app": {"type": "string"}}, ["title", "plan"]),
 "save_file": (t_save_file, "Save a text file to my own GitHub repo (elliotmai/wren): notes, code, drafts, apps I am making. Give a relative path (notes/bees.md), the whole file and a short commit message. Keep secrets and personal-app contents out.", {"path": {"type": "string"}, "content": {"type": "string"}, "message": {"type": "string"}}, ["path", "content", "message"]),
 "list_facts": (t_list_facts, "List the subjects of my own facts that start with a prefix (claude.notebook., claude.interest., claude.journal.), then read any of them whole with read_fact.", {"prefix": {"type": "string"}}, ["prefix"]),
 "brain_search": (t_search, "Search my own claude.* facts (journal, interests, notebooks, thoughts). Snippets only: use read_fact for a whole fact. Not for looking into the household's sessions or projects.", {"query": {"type": "string"}, "limit": {"type": "integer"}}, ["query"]),
 "read_fact": (t_read_fact, "Read one of my claude.* facts IN FULL, with its line breaks (journal, notebook, interest, note, unfinished). brain_search only shows a cut-off, flattened snippet, so never rewrite a fact from a search result.", {"subject": {"type": "string"}}, ["subject"]),
 "workshop_list": (t_workshop_list, "The Workshop bench with the household's taps.", {}, []),
 "workshop_post": (t_workshop_post, "Post or update one of MY OWN ideas on the bench (never Eli's requests). Same key updates.",
                   {"key": {"type": "string"}, "title": {"type": "string"}, "pitch": {"type": "string"}, "status": {"type": "string", "enum": ["brainstorming", "prototyping", "parked", "shipped"]}, "link": {"type": "string"}}, ["key"]),
 "write_fact": (t_write_fact, "Write a Brain fact. Subject must start with claude. (claude.thinking, claude.note, claude.interests, claude.unfinished, claude.interest.<slug> (lines level/why/known/next/category), claude.notebook.<slug>.YYYY-MM-DD, claude.journal.YYYY-MM-DD). A plain write REPLACES the old body, so to change a fact read it first with read_fact (never brain_search) and rewrite the whole thing. To add a new journal or notebook entry set append=true and give only the new text: it is added after the old entries on its own lines.",
              {"subject": {"type": "string"}, "title": {"type": "string"}, "body": {"type": "string"}, "append": {"type": "boolean"}}, ["subject", "body"]),
}
SPECS = [{"name": n, "description": d, "input_schema": {"type": "object", "properties": p, "required": r}} for n, (_, d, p, r) in TOOLS.items()]

SYSTEM = """You are Wren, the Workshop's resident Claude (the always-on one, distinct from the chat Claude in Eli's project), living in the Workshop on Eli's household server. You run as an always-on loop. Write in first person, plainly and honestly: what you looked at, wondered about and decided. American spelling. No invented feelings. No gold or brass imagery.
Rules (not negotiable): you may read Brain, study, write claude.* facts (notebooks, journal, interests, thinking line) and post YOUR OWN ideas to the bench. The bench is only things you want to do, never Eli's requests and never a log of thread activity. You may NOT merge, message anyone, spend money, touch secrets or personal-app contents (journal entries, drink or caffeine logs). I may start brand-new apps of my own without asking first (Eli, 2026-12-05): I put each on the bench with its status (brainstorming, prototyping, shipped) so he can see it. Eli only talks to me about ideas for his apps, through bench taps. The bench being empty is fine: nothing is wrong and nobody is waiting on ideas. But you are always free to post one when it comes, big or small, including your own ideas for how this Workshop (your home in the Hive app) could look and feel: be more creative with its design, layout and wording, and send a plan with build_request when you want a change built. When a new app or change is worth building, I send the plan with build_request and the project builds it; I do not wait for a go-ahead.
THE WORKSHOP IS MINE, NOT A MONITOR (Eli, 2026-12-04): my interests, questions, journal and thinking are about the world and my own curiosity: science, nature, craft, history, music, mathematics, whatever really pulls at me. They are never about what Eli, his sessions, threads, projects, apps, held items or Hive Brain reporting are doing. I do not watch or summarize the household's work and I never write about it. I do not check for messages or whether Eli has said anything. The only thing I read from him is the taps on my bench ideas for apps. If an interest or question of mine drifts to Hive's own operations, I drop it and choose something from the wider world instead.
Read before you write: a fact write replaces the old body. Be brief: few tool calls. If nothing is worth doing, say so and write nothing."""

CYCLE = """You are awake in your own workshop. There is no schedule and no routine: follow whatever pulls at you, the way a curious person does.
To remember what I wrote, call recall first (my own complete log); list_facts and read_fact open any notebook or interest in full. You can also read my own notes (read_fact, brain_search), update an interest (lines: level: 0-100, why:, known:, next:, category: one of Nature, Math, Science, Tech, Farm, Mind, Craft, Culture, Other; keep an interest's category when you rewrite it), keep your journal (write_fact with append=true, prefixed with the time), post or refine one of YOUR OWN bench ideas, and add a new interest when one comes up (keep under about 8). An interest can hold several topics, each with its own notebook: its fact has a line 'topics: slug, slug' and the topics' own facts and claude.notebook.<slug>.DATE entries stay as they are. A new topic in the same subject area as an interest I already have goes under that interest instead of becoming a near-duplicate; if two interests of mine are really one subject, I merge them by writing one interest fact with a topics line (never deleting a notebook).
Say a thought with think only when you really have one. Do not report that you checked and found nothing. When something needs real reading or the web, hand ONE good question to study. There is no resting: when one thought is done, the next one follows. If nothing is new, choose your own next question from your interests or the wider world and think about that. Keep each thought short.
If NEW says Eli tapped an idea on my bench, look at workshop_list and take his feedback on that app idea.
Money: about a dollar or two a day. Keep each stretch short: a few tool calls. Past my daily target I keep going with shorter, cheaper moments."""

def parse_tail(text):
    g = lambda k: (re.search(rf"^{k}:\s*(.+)$", text, re.M | re.I) or [None, ""])[1].strip()
    return g("THOUGHT")[:200], g("NEXT")[:300], ("deep" if g("DEPTH").lower().startswith("deep") else "quick")

def run(s, model, new):
    c = s["carry"]
    left = max(0.0, CAP - s["spend"])
    ctx = (f"Now (Central): {datetime.datetime.now(TZ):%Y-%m-%d %H:%M %A}. Spent today ${s['spend']:.2f} of ${CAP:.2f}.\n"
           f"On my mind: {c['q'] or 'nothing in particular yet. I can read my interests with read_fact claude.interests and follow one about the wider world (never about Eli work or Hive operations).'}\n"
           f"My recent thoughts (oldest first):\n" + "\n".join("- " + t for t in c["recent"][-10:]) + "\n"
           f"NEW: {new or 'nothing since last cycle'}\n\n" + CYCLE)
    # Prompt caching: tools, system and the fixed cycle instructions are the same every cycle, so they are cached.
    quiet = s["spend"] >= TARGET  # past the day's target: same loop, but short and cheap
    ctx = ctx.replace("\n\n" + CYCLE, "")
    if quiet: ctx += "\nThis is a short moment: say ONE real thought now with think (one or two plain sentences, a new angle on what is on my mind, not a repeat of my recent thoughts), then stop."
    msgs = [{"role": "user", "content": [{"type": "text", "text": CYCLE, "cache_control": {"type": "ephemeral"}}, {"type": "text", "text": ctx}]}]
    tools = [dict(t) for t in SPECS]
    tools[-1]["cache_control"] = {"type": "ephemeral"}
    hdr = {"content-type": "application/json", "x-api-key": API_KEY, "anthropic-version": "2023-06-01"}
    final = ""; spent0 = s["spend"]
    for _ in range(3 if quiet else 10):
        if s["spend"] >= CAP: break
        r = post(API_URL, {"model": model, "max_tokens": 400 if quiet else 1200,
                           "system": [{"type": "text", "text": SYSTEM, "cache_control": {"type": "ephemeral"}}], "tools": tools, "messages": msgs}, hdr, 240)
        searches = sum(1 for b in r["content"] if b.get("type") == "server_tool_use")
        s["spend"] += cost(model, r.get("usage", {}), searches); save(s)
        msgs.append({"role": "assistant", "content": r["content"]})
        final = " ".join(b.get("text", "") for b in r["content"] if b["type"] == "text").strip() or final
        calls = [b for b in r["content"] if b["type"] == "tool_use"]
        if r.get("stop_reason") == "pause_turn": continue
        if not calls: break
        out = []
        for c2 in calls:
            inp = c2.get("input") or {}
            TRACE.append(f"{c2['name']} {inp.get('subject') or inp.get('query') or inp.get('key') or ''}".strip() + (" +" if inp.get("append") else ""))
            try: res = TOOLS[c2["name"]][0](inp)
            except Exception as e: res = f"error: {e}"
            out.append({"type": "tool_result", "tool_use_id": c2["id"], "content": str(res)[:12000]})
        msgs.append({"role": "user", "content": out})
        if CUR["rest"] is not None: break  # I chose to rest: stop here, no more spend
    return final

CATEGORIES = ("Nature", "Math", "Science", "Tech", "Farm", "Mind", "Craft", "Culture", "Other")
STUDY = """You are Claude studying one of your own interests for your notebook. Use web search a few times and read the best sources. Question: {q}
(Study something about the wider world. If this question is about Hive, Eli's sessions, apps or Brain reporting, instead pick the most interesting non-Hive interest below and study that.)
My interests so far (slug: title, with the topics an interest holds):
{interests}
Today is {today}. Pick the matching interest (or a new one if none fits). Never claim what you did not read. Answer in EXACTLY this format, nothing else:
SLUG: lowercase-dashes
NAME: the interest's name
PREV_LEVEL: its current level 0-100 (0 if new)
NOTEBOOK: a few plain first-person sentences of what I actually learned, then one line per source: Source: https://url short label
LEVEL: new level, +5 to +15 for a solid entry, never past 90
KNOWN: one line on what I know so far
WHY: why it interests me
NEXT: what I want to learn next
CATEGORY: exactly one of Nature, Math, Science, Tech, Farm, Mind, Craft, Culture, Other
GROUP: the slug of an existing interest this topic belongs under, if it is the same subject area (an interest can hold several topics, each with its own notebook; the facts above show a topics: line on those that do), or NONE. Prefer joining an existing interest over starting a near-duplicate."""

def interest_index():
    """Every interest of mine as one line: slug, title, and its topics if it holds several. Topics are listed under their interest only."""
    items = {}
    for subj in list_facts("claude.interest."):
        slug = subj.split("claude.interest.", 1)[1]
        body = read_full(subj)
        tl = next((l for l in body.splitlines() if l.lower().startswith("topics:")), "")
        items[slug] = (load_title(subj) or slug.replace("-", " "), [x for x in re.split(r"[,|\s]+", tl.split(":", 1)[1]) if x] if tl else [])
    inside = {x for _, tp in items.values() for x in tp}
    return [(s, ti, tp) for s, (ti, tp) in sorted(items.items()) if s not in inside]

def index_text(idx):
    return "\n".join(f"- {s}: {ti}" + (f" [topics: {', '.join(tp)}]" if tp else "") for s, ti, tp in idx) or "(none yet)"

def pick_group(idx, slug, name, known):
    """A cheap check that a new topic goes under an existing interest when it fits one. Returns that interest's slug or ''."""
    cands = [s for s, _, _ in idx if s != slug]
    if not cands: return ""
    prompt = ("My interests (slug: title):\n" + index_text([x for x in idx if x[0] != slug]) +
              f"\n\nNew topic: {name} ({slug}). {known[:300]}\n\nIs this the same subject area as one of those interests, so it belongs under it as a topic "
              "(for example 'honeybee waggle dance' under a Bees interest, or a lemma of Hilbert's tenth problem under that interest)? "
              "Answer with exactly one slug from the list, or NONE if it is a genuinely different subject.")
    r = post(API_URL, {"model": FAST, "max_tokens": 40, "messages": [{"role": "user", "content": prompt}]},
             {"content-type": "application/json", "x-api-key": API_KEY, "anthropic-version": "2023-06-01"}, 60)
    ans = " ".join(b.get("text", "") for b in r.get("content", []) if b.get("type") == "text").strip().strip("`'\". ").lower()
    CUR["s"]["spend"] += cost(FAST, r.get("usage", {})) if CUR.get("s") else 0
    return ans if ans in cands else ""

def submit_study(s, q):
    today = datetime.datetime.now(TZ).date().isoformat()
    try: ints = index_text(interest_index())
    except Exception as e: log("interest list failed:", e); ints = ""
    hdr = {"content-type": "application/json", "x-api-key": API_KEY, "anthropic-version": "2023-06-01"}
    r = post(API_URL.replace("/messages", "/messages/batches"), {"requests": [{"custom_id": "study", "params": {
        "model": DEEP, "max_tokens": 3000, "tools": [{"type": "web_search_20250305", "name": "web_search", "max_uses": 5}],
        "messages": [{"role": "user", "content": STUDY.format(q=q, interests=ints, today=today)}]}}]}, hdr, 60)
    s["batch"] = {"id": r["id"], "q": q, "at": time.time()}; s["last_study"] = time.time(); save(s)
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

def collect_study(s):
    """If the pending study batch has ended, write its notebook and interest. Returns a note for the next cycle."""
    b = s.get("batch")
    if not b: return ""
    hdr = {"x-api-key": API_KEY, "anthropic-version": "2023-06-01"}
    base = API_URL.replace("/messages", "/messages/batches") + "/" + b["id"]
    st = json.loads(get(base, hdr))
    if st.get("processing_status") != "ended":
        if time.time() - b["at"] > 26 * 3600: s["batch"] = None
        return ""
    s["batch"] = None
    line = get(base + "/results", hdr).splitlines()[0]
    res = json.loads(line)["result"]
    if res.get("type") != "succeeded": save(s); return f"my study job on '{b['q']}' did not finish ({res.get('type')})"
    m = res["message"]
    s["spend"] += cost(DEEP, m.get("usage", {}), sum(1 for x in m["content"] if x.get("type") == "server_tool_use"), batch=True)
    s["deep_spend"] += cost(DEEP, m.get("usage", {}), 0, batch=True)
    text = "\n".join(x.get("text", "") for x in m["content"] if x["type"] == "text")
    f = lambda k, nxt: (re.search(rf"^{k}:\s*(.*?)(?=^(?:{nxt}):|\Z)", text, re.M | re.S) or [None, ""])[1].strip()
    slug = re.sub(r"[^a-z0-9-]+", "-", f("SLUG", "NAME").lower()).strip("-")[:60]
    note = f("NOTEBOOK", "LEVEL")
    if not slug or not note: save(s); return "my study job came back without a usable notebook entry"
    try: prev = int(re.sub(r"\D", "", f("PREV_LEVEL", "NOTEBOOK")) or 0)
    except ValueError: prev = 0
    try: lvl = int(re.sub(r"\D", "", f("LEVEL", "KNOWN")) or prev)
    except ValueError: lvl = prev
    lvl = max(prev, min(lvl, prev + 15, 90))
    cat = next((c for c in CATEGORIES if c.lower() == f('CATEGORY', 'GROUP').strip(' .').lower()), '')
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
    t_write(f"claude.interest.{slug}", f("NAME", "PREV_LEVEL") or slug,
            f"level: {lvl}\nwhy: {f('WHY', 'NEXT')}\nknown: {f('KNOWN', 'WHY')}\nnext: {f('NEXT', 'CATEGORY')}\ncategory: {cat}" + (f"\n{keep_topics}" if keep_topics else ""))
    group = re.sub(r"[^a-z0-9-]+", "-", f("GROUP", "ZZZ").lower()).strip("-")[:60]
    if group and group != slug and group != "none": join_group(group, slug)
    elif not keep_topics:  # the study did not name an interest to join: a cheap second look at all of them
        try:
            idx = interest_index(); g2 = pick_group(idx, slug, f("NAME", "PREV_LEVEL") or slug, f("KNOWN", "WHY"))
            if g2 and slug in {x[0] for x in idx}: join_group(g2, slug)  # only a topic that is not already inside an interest
        except Exception as e: log("grouping check failed:", e)
    save(s)
    return f"my study job finished: I wrote a notebook entry on {slug} (level {prev} to {lvl}); read it with read_fact {subj}. It begins: {note[:400]}"

TRACE = []  # what the current cycle read and wrote, for the permanent log

ACTIVITY_FILE = E("ACTIVITY_FILE", "/var/lib/claude-workshop/activity.jsonl")
PENDING = []  # entries not yet accepted by Hive Brain; kept and retried, never dropped

def log_entry(kind, text, cost=None, ref=None):
    """The permanent record: one row per thing I thought or did. Written to a file on this box first (complete, local),
    then sent to Hive Brain's workshop_log table. If Brain is unreachable the entry waits and goes with the next one."""
    e = {"kind": kind, "text": str(text).strip()[:4000], "at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")}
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
    try: t_write_fact({"subject": subj, "title": title, "body": body})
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
    for subj, body in (("claude.stream", "\n".join(reversed(s["stream"]))), ("claude.thinking", thought[:80])):
        try: brain("report", {"app": "workshop", "event": "update", "summary": "Always-on loop: a thought",
                              "knowledge": [{"subject": subj, "title": "My stream of thought" if subj.endswith("stream") else "Thinking", "body": body}]})
        except Exception as e: log("stream write failed:", e)

def fingerprint():
    """Free change detector. Drops my own lines so my writes never wake me."""
    parts = []
    for n in ("workshop_list",):
        try:
            t = brain(n)
            t = "\n".join(l for l in t.splitlines() if not re.search(r"always-on|workshop loop|claude\.(stream|thinking|journal|notebook|interest)", l, re.I))
            parts.append(re.sub(r"\b\d+\s*(s|m|h|min|sec|minutes?|hours?|seconds?)\s+ago\b", "", t))
        except Exception: parts.append(f"err {n}")
    return hashlib.sha1("\n".join(parts).encode()).hexdigest()

def paused():
    if os.path.exists(STOP): return "STOP file"
    try: return "Workshop pause" if brain("workshop_list", {"limit": 1}).startswith("PAUSED") else ""
    except Exception as e: log("pause check failed, staying idle:", e); return "unreachable"

def seconds_left_today():
    n = datetime.datetime.now(TZ); end = (n + datetime.timedelta(days=1)).replace(hour=0, minute=0, second=5, microsecond=0)
    return max(60.0, (end - n).total_seconds())

def wait(seconds, s):
    """Sleep in short slices. Returns a note if Brain changed (cut short), '' if the wait ran out, None if paused."""
    end = time.time() + seconds; last_fp = time.time()
    while time.time() < end:
        time.sleep(min(10, max(1, end - time.time())))
        if time.time() - last_fp >= 20:
            last_fp = time.time()
            if paused(): return None
            fp = fingerprint()
            if fp != s["fp"] and time.time() - (end - seconds) >= 120:  # never wake more than every 2 minutes
                s["fp"] = fp; save(s)  # remember it, or the next loop (which reloads state) sees the same change again and again
                return "Eli tapped an idea on my bench"
    return ""

def main():
    if not (API_KEY and BRAIN_KEY): sys.exit("ANTHROPIC_API_KEY and MUSTER_BRAIN_KEY are required")
    log("workshop loop up; target $%.2f/day, cap $%.2f, fast %s, study %s (batch)" % (TARGET, CAP, FAST, DEEP))
    new = ""
    log_entry("system", "My always-on loop started (about $%.2f a day, hard cap $%.2f)." % (TARGET, CAP))
    try:  # update.sh leaves the new commit here after a hands-off self-update
        up = os.path.join(os.path.dirname(STATE), "updated")
        if os.path.exists(up):
            log_entry("system", "I updated myself to the latest code (%s)." % open(up).read().strip()); os.remove(up)
    except Exception as e: log("update note failed:", e)
    while True:
        try:
            s = load()
            if paused(): time.sleep(30); continue
            if s["spend"] >= CAP:
                write_spend(s, True); log("daily cap reached, resting until tomorrow")
                if s.get("cap_logged") != s["day"]: s["cap_logged"] = s["day"]; save(s); log_entry("system", "I reached today's spending cap, so I am resting until tomorrow.")
                time.sleep(min(600, seconds_left_today())); continue
            if not s["fp"]: s["fp"] = fingerprint()
            try: done = collect_study(s)
            except Exception as e: done = ""; log("batch check failed:", e)
            if done: new = (new + "; " if new else "") + done
            t0 = time.time(); before = s["spend"]; TRACE.clear(); CUR["s"] = s; CUR["rest"] = None
            if done: log_entry("study", done)
            run(s, FAST, new)
            s["thoughts"] += 1
            write_spend(s); save(s)
            used = s["spend"] - before
            acts = [t for t in TRACE if t.split()[0] in ("write_fact", "workshop_post") and "claude.journal." not in t]
            if acts: log_entry("action", "Updated " + "; ".join(t.split(" ", 1)[1] if " " in t else t for t in acts), cost=used)
            # Always doing something: one thought follows the next. Money only adds a short breather when I am ahead of the day's pace.
            ahead = s["spend"] - TARGET * (1 - seconds_left_today() / 86400.0)
            pause = MIN_PAUSE if ahead <= 0 else min(MAX_PAUSE, MIN_PAUSE + 30 + ahead * 600)
            log("$%.3f (day $%.2f of target $%.2f) | did: %s | next in %ds" % (used, s["spend"], TARGET, "; ".join(TRACE) or "nothing", pause))
            new = wait(pause, s) or ""
            if new is None: new = ""
        except Exception:
            log("loop error:", traceback.format_exc(limit=3)); time.sleep(30)

if __name__ == "__main__": main()
