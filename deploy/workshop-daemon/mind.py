"""Wren's inner life, in plain code. No model, no network, no clock of its own (every function takes `now`).

Borrowed from Pino's design (protocol.pinos.world): the loop is Sense, Feel, Decide, Speak.
  * Feel: needs drain and refill, and a two-axis mood (low-to-good, calm-to-wired) is computed from
    events that fade over time. Setbacks weigh more than wins and fade slower.
  * Decide: code works out which moves are open and how strongly each one pulls; the model only picks
    one typed move from that short list. Code also refuses a repeat (boredom).
  * Speak: after the move is done, the model writes its words from what actually happened.
  * Remember: short-term slots and long-term slots, sorted once a day by the sleep step.
  * Wants: long-running goals that stay in view across days until done or dropped.
"""
import math, re, time

NEEDS = ("curiosity", "making", "rest", "company", "quiet")
NEED_WORDS = {"curiosity": "to learn something", "making": "to make something", "rest": "to rest",
              "company": "some company", "quiet": "quiet"}
# Per hour awake, how much each need drains (levels run 0 empty to 100 full).
DRAIN = {"curiosity": 5.0, "making": 3.5, "rest": 4.0, "company": 2.5, "quiet": 0.0}
QUIET_REGAIN = 2.0     # quiet comes back on its own, slowly, per hour
MOVES = ("study", "make", "rest", "post", "message")
# What each move does to the needs when it works.
REFILL = {
    "study":   {"curiosity": 40, "rest": -3, "quiet": -5},
    "make":    {"making": 45, "curiosity": 5, "quiet": -8, "rest": -4},
    "rest":    {"rest": 40, "quiet": 25},
    "post":    {"company": 25, "making": 10, "quiet": -4},
    "message": {"company": 45, "quiet": -6},
}
WIN_HALF_H, SETBACK_HALF_H = 3.0, 8.0   # a win fades in hours, a setback lingers
SETBACK_WEIGHT = 1.6
MAX_WANTS = 5
MAX_LONG = 12
MAX_SHORT = 12
STOP = set("a an the and or of to in on for with about is are was be i my me it its this that how why what do does did from by as at into than then so but not".split())

clamp = lambda x, lo, hi: max(lo, min(hi, x))

def fresh(now):
    return {"needs": {"curiosity": 70, "making": 70, "rest": 80, "company": 60, "quiet": 70}, "t": now,
            "events": [], "hist": [], "why": {"mood": "", "needs": {}}, "wants": [], "conflicts": [], "short": [], "long": [], "slept": "", "last": {}, "posted": 0, "messaged": 0, "looked": 0, "n": 0}

def ensure(m, now):
    base = fresh(now)
    for k, v in base.items(): m.setdefault(k, v)
    for n in NEEDS: m["needs"].setdefault(n, 60)
    m["why"].setdefault("needs", {}); m["why"].setdefault("mood", "")
    for w in m["wants"]:    # wants from before intensities: start at a middling 50
        w.setdefault("p", 50.0); w.setdefault("trail", []); w.setdefault("scored", w.get("born", now))
    return m

# ---------- needs ----------
def tick(m, now):
    """Let time pass: needs drain, quiet creeps back. Called at the start of every cycle."""
    dt = clamp((now - m["t"]) / 3600.0, 0, 6); m["t"] = now
    for n in NEEDS:
        if n == "quiet": m["needs"][n] = clamp(m["needs"][n] + QUIET_REGAIN * dt, 0, 100)
        else: m["needs"][n] = clamp(m["needs"][n] - DRAIN[n] * dt, 0, 100)
    m["events"] = [e for e in m["events"] if now - e["t"] < 48 * 3600][-200:]
    for w in m["wants"]:   # a parked want comes back after its rest, but still carries its dry count: one more empty study parks it again
        if w.get("parked") and now >= w.get("parked_until", 0): w["parked"] = False; w["dry"] = max(0, w.get("dry", 0) - 1)

def apply_move(m, move, ok, now, extra=1.0):
    """A move that worked refills its needs; one that failed refills nothing, costs a little rest, and stings."""
    if ok:
        for n, d in REFILL[move].items(): m["needs"][n] = clamp(m["needs"][n] + d * extra, 0, 100)
    else:
        m["needs"]["rest"] = clamp(m["needs"]["rest"] - 3, 0, 100)
        event(m, now, -8, 12, f"{move} failed")

# ---------- mood ----------
def event(m, now, valence, arousal=0.0, why=""):
    if valence < 0: valence *= SETBACK_WEIGHT
    m["events"].append({"t": now, "v": round(valence, 2), "a": round(arousal, 2), "why": why[:80]})

def _fade(e, now):
    age_h = max(0.0, (now - e["t"]) / 3600.0)
    half = SETBACK_HALF_H if e["v"] < 0 else WIN_HALF_H
    return 0.5 ** (age_h / half)

def mood(m, now):
    """{valence -100..100 (low to good), arousal 0..100 (calm to wired), word}. Pure function of the events and needs."""
    v = sum(e["v"] * _fade(e, now) for e in m["events"])
    a = 35 + sum(e["a"] * (0.5 ** (max(0.0, (now - e["t"]) / 3600.0) / 3.0)) for e in m["events"])
    for n in NEEDS:  # an empty need drags the mood down, a full one lifts it a little
        lvl = m["needs"][n]
        v += (lvl - 50) * 0.12 if lvl >= 50 else -(50 - lvl) * 0.3 * (1.5 if lvl < 15 else 1)
    a += (30 - m["needs"]["quiet"]) * 0.3 if m["needs"]["quiet"] < 30 else 0
    v, a = clamp(v, -100, 100), clamp(a, 0, 100)
    return {"valence": round(v), "arousal": round(a), "word": mood_word(v, a)}

def mood_word(v, a):
    row = 0 if v < -15 else (2 if v > 15 else 1)
    col = 0 if a < 33 else (2 if a > 66 else 1)
    return (("flat", "uneasy", "rattled"), ("even", "alert", "keyed up"), ("content", "bright", "buzzing"))[row][col]

# ---------- moves ----------
def tokens(text):
    return {w[:6] for w in re.findall(r"[a-z]{3,}", str(text).lower()) if w not in STOP}

def similarity(a, b):
    ta, tb = tokens(a), tokens(b)
    return len(ta & tb) / len(ta | tb) if ta and tb else 0.0

def same_subject(a, b):
    """True when two interest names (slug plus title) are about the same subject: at least two shared words and
    nearly all of the shorter one's words appear in the other ("periodical cicada prime cycles" and
    "periodical cicada prime life cycles"). Pure word overlap, no model."""
    ta, tb = tokens(a), tokens(b)
    n = len(ta & tb)
    return n >= 2 and (n / min(len(ta), len(tb)) >= 0.75 or n / len(ta | tb) >= 0.6)

def find_match(text, existing, skip=()):
    """The existing interest (slug, title) that `text` is the same subject as, best overlap first, or None."""
    best, score = None, 0.0
    for slug, title in existing:
        if slug in skip: continue
        cand = slug.replace("-", " ") + " " + str(title)
        if same_subject(text, cand):
            sc = similarity(text, cand)
            if sc > score: best, score = slug, sc
    return best

def duplicate_clusters(items):
    """items: [(slug, title)]. Groups of two or more that are the same subject (chained), as lists of slugs."""
    parent = {s: s for s, _ in items}
    def root(x):
        while parent[x] != x: parent[x] = parent[parent[x]]; x = parent[x]
        return x
    txt = {s: s.replace("-", " ") + " " + str(t) for s, t in items}
    for i, (a, _) in enumerate(items):
        for b, _ in items[i + 1:]:
            if same_subject(txt[a], txt[b]): parent[root(a)] = root(b)
    groups = {}
    for s, _ in items: groups.setdefault(root(s), []).append(s)
    return [g for g in groups.values() if len(g) > 1]

def is_repeat(m, move, focus, now, window=14, limit=0.5):
    """True when this move+focus is too close to something I did recently (I am bored of it). Rest never counts."""
    if move == "rest" or not focus: return False
    return any(h["move"] == move and similarity(h["focus"], focus) >= limit for h in m["hist"][-window:])

def remember_move(m, move, focus, ok, now):
    m["hist"] = (m["hist"] + [{"t": now, "move": move, "focus": str(focus)[:200], "ok": bool(ok)}])[-40:]
    m["n"] += 1

def pulls(m, md, gates, now):
    """How strongly each OPEN move pulls right now (0-100), after mood, wants and boredom. Closed moves are left out.
    `gates` says which moves the world allows: {"study": True, "make": True, ...}."""
    n, v, a = m["needs"], md["valence"], md["arousal"]
    want = {mv: 0.0 for mv in MOVES}
    top = strongest(m)
    for w in acted(m):   # the strongest want pulls hardest; against needs it is a tie-break, never more than a nudge
        want[w["kind"]] += (4 + w["p"] * 0.14) if w is top else w["p"] * 0.06
    raw = {
        "study": (100 - n["curiosity"]) * 1.0 + want["study"],
        "make": (100 - n["making"]) * 0.95 + want["make"],
        "rest": (100 - n["rest"]) * 1.0 + (100 - n["quiet"]) * 0.5 + max(0, a - 55) * 0.5,
        "post": (100 - n["company"]) * 0.55 + (100 - n["making"]) * 0.1 + want["post"] + (15 if m["posted"] < m["n"] - 6 and m["n"] > 6 else 0),
        "message": (100 - n["company"]) * 0.7 - 10 + (casual_ask(m)["p"] * 0.25 if casual_ask(m) else 0),
    }
    if v < -20:       # low mood: gentler moves, nothing that exposes me
        raw["make"] *= 0.7; raw["message"] *= 0.4; raw["post"] *= 0.6; raw["rest"] += 8
    if v > 25:        # feeling good: reach outward
        raw["make"] *= 1.1; raw["post"] *= 1.15
    out = {}
    recent = [h["move"] for h in m["hist"][-4:]]
    for mv in MOVES:
        if not gates.get(mv): continue
        s = raw[mv] * (1 - 0.22 * recent.count(mv)) if mv != "rest" else raw[mv]   # boredom with a move I keep doing
        out[mv] = round(clamp(s, 1, 100), 1)
    out.setdefault("rest", round(clamp(raw["rest"], 1, 100), 1))                  # I can always rest
    return out

def open_options(scores, m, k=5):
    """Every open move, strongest pull first (k is a ceiling: all five moves fit), with rest kept in when I am worn out."""
    ranked = sorted(scores.items(), key=lambda kv: -kv[1])
    top = [mv for mv, _ in ranked[:k]]
    if m["needs"]["rest"] < 20 and "rest" not in top: top = top[:-1] + ["rest"]
    return [(mv, scores[mv]) for mv in top]

def rest_minutes(m):
    """How long a chosen rest lasts, set by how much rest and quiet I lack."""
    lack = (100 - m["needs"]["rest"]) + 0.5 * (100 - m["needs"]["quiet"])
    return int(clamp(2 + lack / 6, 2, 30))

# ---------- wants ----------
# Every want carries an intensity p, 0 to 100: how badly I want it. I set the start value from how strongly the idea pulled me.
# It rises a little each day unmet (longing) and when I make progress without finishing; it falls when fulfilled, and slowly when
# ignored, so a stale want fades toward zero instead of vanishing. A setback weighs 1.6 times a bit of progress, like mood.
# Under SOMEDAY a want is kept but not acted on. A want of kind "ask" needs Eli (see asks below); it never pulls a move.
KINDS = ("study", "make", "post", "ask")
SOMEDAY = 20
MAX_SOMEDAY = 5
MAX_ASKS_OPEN = 5
PROGRESS, TOUCH = 6.0, 3.0
LONGING_PER_DAY = 3.0
MAX_NIGHT_MOVE = 20          # the nightly rescore may move a want at most this far
SHELF_DAYS, SHELF_MAX = 60, 20
TRAIL_KEEP = 12
ASK_TYPES = ("do", "curious", "spend")   # do = only Eli can (sign-in, key, console click, physical item); curious = something I wonder about; spend = permission beyond the daily cap
ALERT_AT = 80

def _set_p(w, p, now, why):
    p = round(clamp(float(p), 0, 100), 1)
    if abs(p - w.get("p", 50)) >= 0.5 or not w.get("trail"):
        w["trail"] = (w.get("trail", []) + [{"t": now, "p": p, "why": " ".join(str(why).split())[:600]}])[-TRAIL_KEEP:]
    w["p"] = p

def tier(w):
    return "someday" if w.get("p", 50) < SOMEDAY else "active"

def _live(m): return [w for w in m["wants"] if w["status"] == "active"]
def acted(m): return [w for w in _live(m) if w["kind"] != "ask" and w.get("p", 50) >= SOMEDAY and not w.get("parked")]

def add_want(m, text, kind, now, p=None, why="the idea pulled at me", because=""):
    text = " ".join(str(text).split())[:600]
    if not text or kind not in KINDS: return None
    try: p = clamp(float(p if p is not None else 50), 5, 100)
    except (TypeError, ValueError): p = 50.0
    pool = m["wants"] if kind == "ask" else _live(m)       # an ask is never repeated, even after it was answered
    if any(similarity(w["text"], text) >= 0.5 for w in pool): return None
    if kind == "ask":
        if len([w for w in _live(m) if w["kind"] == "ask" and w["ask"]["status"] == "open"]) >= MAX_ASKS_OPEN: return None
    elif p >= SOMEDAY and len(acted(m)) >= MAX_WANTS: return None
    elif p < SOMEDAY and len([w for w in _live(m) if w["kind"] != "ask" and w["p"] < SOMEDAY]) >= MAX_SOMEDAY: return None
    wid = "w%d" % (1 + max([int(w["id"][1:]) for w in m["wants"]] or [0]))
    w = {"id": wid, "text": text, "kind": kind, "born": now, "touched": now, "scored": now, "status": "active", "notes": [], "p": p, "trail": [], "why": " ".join(str(because or "").split())[:1000]}
    _set_p(w, p, now, why)
    m["wants"].append(w); return w

def touch_want(m, wid, now, note="", status=None, progress=None, setback=False):
    """I worked on a want. A note means real progress (+PROGRESS), a plain touch a little (+TOUCH), a setback pulls it down 1.6 times as far.
    Finishing it ("done") sends it to the got-it shelf at 0; "dropped" lets it go."""
    w = next((w for w in m["wants"] if w["id"] == wid), None)
    if not w or w["status"] != "active": return None
    w["touched"] = now
    if note: w["notes"] = (w["notes"] + [{"t": now, "n": " ".join(str(note).split())[:1000]}])[-6:]
    if status in ("done", "dropped"):
        w["status"] = status; w["closed"] = now
        _set_p(w, 0, now, "got it" if status == "done" else "let it go")
    elif setback: _set_p(w, w["p"] - PROGRESS * SETBACK_WEIGHT, now, "a setback" + (": " + str(note)[:60] if note else ""))
    else:
        d = progress if progress is not None else (PROGRESS if note else TOUCH)
        if d: _set_p(w, w["p"] + d, now, ("progress: " + str(note)[:70]) if note else "worked on it")
    return w

def rescore_daily(m, now):
    """The code part of the nightly rescore, per day since I last scored: a want touched in the last two days grows (longing, it is
    still unmet); one left alone fades, slowly at first. Returns [(want, old, new, why)]."""
    out = []
    for w in _live(m):
        n = int(clamp((now - w.get("scored", w["born"])) / 86400.0, 0, 3))
        if n < 1: continue
        old = w["p"]; why = ""; cur = old
        for i in range(n):
            idle = max(0.0, (now - w["touched"]) / 86400.0 - (n - 1 - i))
            if w.get("parked"): d, why = 0.0, "parked after studies that added nothing"
            elif idle <= 2 and w.get("dry"): d, why = 0.0, "recent studies added nothing, so it does not grow"
            elif idle <= 2: d, why = LONGING_PER_DAY, "still unmet, I long for it more"
            else: d, why = -min(8.0, 1 + 0.8 * (idle - 2)), "left alone %d days, it fades" % round(idle)
            cur = clamp(cur + d, 0, 100)
        w["scored"] = now
        _set_p(w, cur, now, why)
        if w["p"] != old: out.append((w, old, w["p"], why))
    return out

def apply_rescore(m, items, now):
    """The model's nightly judgment: [{id, p, why}]. Each want moves at most MAX_NIGHT_MOVE from where the code left it. Returns changes."""
    out = []
    for it in items or []:
        if not isinstance(it, dict): continue
        w = next((x for x in _live(m) if x["id"] == str(it.get("id"))), None)
        try: new = float(it.get("p"))
        except (TypeError, ValueError): continue
        if not w: continue
        new = clamp(new, w["p"] - MAX_NIGHT_MOVE, w["p"] + MAX_NIGHT_MOVE)
        if abs(new - w["p"]) < 1: continue
        old = w["p"]; _set_p(w, new, now, str(it.get("why", "") or "re-weighed overnight")); out.append((w, old, w["p"], w["trail"][-1]["why"]))
    return out

# ---------- stalled wants ----------
# A study that was only handed off is not progress: the want moves when the notebook comes back with something new. A study that
# comes back empty is a dry attempt: the want fades a little, and after DRY_PARK dry attempts in a row it is parked for PARK_HOURS
# (kept, not acted on) so it cannot pin the same questions at 100 percent forever.
DRY_PARK, PARK_HOURS, DRY_FADE = 3, 48, 8.0

def want_for(m, text, origin=None):
    """The want a study question served: the one named in its origin (want:w3), else the best word match over 0.2, else None."""
    o = str(origin or "")
    if o.startswith("want:"):
        w = next((w for w in _live(m) if w["id"] == o[5:]), None)
        if w: return w
    best, score = None, 0.2
    for w in _live(m):
        if w["kind"] == "ask": continue
        sc = similarity(w["text"], text)
        if sc > score: best, score = w, sc
    return best

def study_result(m, wid, new, now, note=""):
    """A study for this want came back. New: progress (and the dry count resets). Nothing new: it fades a little; parked after DRY_PARK in a row."""
    w = next((w for w in _live(m) if w["id"] == str(wid)), None)
    if not w: return None
    if new:
        w["dry"] = 0; w["parked"] = False
        return touch_want(m, w["id"], now, note or "a study found something new", progress=PROGRESS)
    w["dry"] = w.get("dry", 0) + 1; w["touched"] = now
    _set_p(w, w["p"] - DRY_FADE, now, "a study came back with nothing new (%d in a row)" % w["dry"])
    if w["dry"] >= DRY_PARK and not w.get("parked"):
        w["parked"], w["parked_until"] = True, now + PARK_HOURS * 3600
        w["trail"] = (w.get("trail", []) + [{"t": now, "p": round(w["p"], 1), "why": "parked for %d hours: %d studies in a row added nothing" % (PARK_HOURS, w["dry"])}])[-TRAIL_KEEP:]
    return w

def calm_wants(m, now, ceiling=70.0):
    """Once, on the day this fix lands: wants that handoffs had pinned at 95+ percent come down to `ceiling`."""
    out = []
    for w in _live(m):
        if w["kind"] != "ask" and w.get("p", 0) >= 95:
            old = w["p"]; _set_p(w, ceiling, now, "it sat at %d%% only because every study handoff counted as progress; recalibrated" % old); out.append(w)
    return out

def note_conflict(m, a, b, chose, why, now):
    ids = {w["id"] for w in m["wants"]}
    if a not in ids or b not in ids or a == b or chose not in (a, b): return None
    c = {"t": now, "a": a, "b": b, "chose": chose, "why": " ".join(str(why).split())[:800]}
    m["conflicts"] = (m.get("conflicts", []) + [c])[-5:]; return c

def strongest(m):
    ws = acted(m)
    return max(ws, key=lambda w: w["p"]) if ws else None

def prune_wants(m, now, fade_idle_days=14):
    """A want that faded to nothing and sat idle for two weeks is let go (someday wants above zero stay). Fulfilled ones stay on the
    got-it shelf for SHELF_DAYS (at most SHELF_MAX); other closed ones for a week."""
    dropped = []
    for w in m["wants"]:
        if w["status"] == "active" and w.get("p", 50) <= 0.5 and now - w["touched"] > fade_idle_days * 86400:
            w["status"], w["closed"] = "dropped", now; dropped.append(w)
    keep = [w for w in m["wants"] if w["status"] == "active" or now - w.get("closed", now) < (SHELF_DAYS if w["status"] == "done" else 7) * 86400]
    shelf = sorted([w for w in keep if w["status"] == "done"], key=lambda w: -w.get("closed", 0))[SHELF_MAX:]
    m["wants"] = [w for w in keep if w not in shelf]
    return dropped

# ---------- asks: wants that need Eli ----------
SECRET_WORDS = re.compile(r"\b(api[ -]?key|password|passcode|token|secret|credential)s?\b", re.I)
SECURE_NOTE = " Please do not paste secrets in chat; add them through a secure route (an environment variable on the server, or Hive's account settings)."

def secret_safe(text):
    """Asks never request secrets in chat: any ask that touches one gets the secure-route reminder."""
    t = " ".join(str(text).split())
    return t if not SECRET_WORDS.search(t) or "secure route" in t else t + SECURE_NOTE

def add_ask(m, text, ask_type, ask, blocked_on, now, p=50, because=""):
    """A want that only Eli can move. `ask` is what I would say to him, `blocked_on` what it waits for. Returns the want or None
    (a repeat of any earlier ask, or too many open)."""
    if ask_type not in ASK_TYPES: return None
    w = add_want(m, text, "ask", now, p=p, why="I would need Eli for this", because=because)
    if not w: return None
    w["ask"] = {"type": ask_type, "ask": secret_safe(ask or text)[:1500], "blocked": " ".join(str(blocked_on or "").split())[:500],
                "status": "open", "asked": now, "alerted": 0, "messaged": 0, "answer": "", "answered": 0, "did": False}
    return w

def open_asks(m):
    return sorted([w for w in _live(m) if w["kind"] == "ask" and w.get("ask", {}).get("status") == "open"], key=lambda w: -w["p"])

def receive_reply(m, ref, text, did, now):
    """Eli answered an ask or said he did it. An answer closes the ask for good (I never repeat it); doing it fulfills the want."""
    w = next((w for w in m["wants"] if w["id"] == str(ref) and w["kind"] == "ask" and w.get("ask")), None)
    if not w or w["ask"]["status"] != "open": return None
    a = w["ask"]; a["answer"] = " ".join(str(text).split())[:2000]; a["answered"] = now; a["did"] = bool(did)
    a["status"] = "done" if did else "answered"
    if w["status"] == "active":
        touch_want(m, w["id"], now, ("Eli did it: " if did else "Eli said: ") + a["answer"], "done" if did else None, progress=PROGRESS)
    return w

def alert_due(m, last_alert_day, today):
    """The strongest open ask at 80 percent or more that I never alerted about, when no alert went out today; else None."""
    if last_alert_day == today: return None
    return next((w for w in open_asks(m) if w["p"] >= ALERT_AT and not w["ask"]["alerted"]), None)

def casual_ask(m):
    """An open ask that has not been told to Eli in a note or alert yet, strongest first (for the existing one-note-per-two-days message)."""
    return next((w for w in open_asks(m) if not w["ask"]["alerted"] and not w["ask"]["messaged"]), None)

# ---------- memory ----------
def remember_short(m, text, now):
    m["short"] = (m["short"] + [{"t": now, "x": " ".join(str(text).split())[:1000]}])[-MAX_SHORT:]

def merge_long(m, keep, forget_ids, now):
    """Bounded long-term slots. `keep` is a list of {text, kind (win|setback|fact), weight 1-3}. Setbacks weigh more and
    are the last to be let go. Over MAX_LONG, the lowest (weight x age-fade) slots go. Returns the slots that were let go."""
    slots = [s for s in m["long"] if s["id"] not in set(forget_ids)]
    gone = [s for s in m["long"] if s["id"] in set(forget_ids)]
    nxt = 1 + max([int(s["id"][1:]) for s in m["long"]] or [0])
    for k in keep:
        text = " ".join(str(k.get("text", "")).split())[:800]
        if not text or any(similarity(s["text"], text) >= 0.6 for s in slots): continue
        kind = k.get("kind") if k.get("kind") in ("win", "setback", "fact") else "fact"
        slots.append({"id": "m%d" % nxt, "text": text, "kind": kind, "weight": int(clamp(int(k.get("weight") or 1), 1, 3)), "t": now}); nxt += 1
    def value(s):
        w = s["weight"] * (SETBACK_WEIGHT if s["kind"] == "setback" else 1.0)
        return w * (0.5 ** ((now - s["t"]) / 86400.0 / (30 if s["kind"] == "setback" else 14)))
    slots.sort(key=value, reverse=True)
    gone += slots[MAX_LONG:]
    m["long"] = slots[:MAX_LONG]
    return gone

def sleep_due(m, now_local_date, hour):
    """True once a day, after 3 in the morning local time."""
    return hour >= 3 and m["slept"] != now_local_date

def after_sleep(m, now):
    """Sleeping refills rest and quiet; the day's wins are mostly forgotten, its setbacks only half."""
    m["needs"]["rest"] = 100.0; m["needs"]["quiet"] = max(m["needs"]["quiet"], 85.0)
    for e in m["events"]:
        e["v"] *= 0.5 if e["v"] < 0 else 0.25
        e["a"] = 0.0

# ---------- what the UI reads ----------
def _want_row(w, now):
    a = w.get("ask")
    row = {"id": w["id"], "text": w["text"], "kind": w["kind"], "status": w["status"], "days": round((now - w["born"]) / 86400.0, 1), "p": round(w.get("p", 50)), "tier": "parked" if w.get("parked") else tier(w), "why": w.get("why", ""),
           "note": (w["notes"][-1]["n"] if w["notes"] else ""), "trail": [{"t": round(e["t"]), "p": round(e["p"]), "why": e["why"]} for e in w.get("trail", [])[-8:]]}
    if w["status"] != "active": row["closed"] = round(w.get("closed", now))
    if a: row["ask"] = {k: a[k] for k in ("type", "ask", "blocked", "status", "asked", "answer", "answered", "did")}
    return row

def snapshot(m, md, options, now):
    live = sorted(_live(m), key=lambda w: -w.get("p", 50))[:14]
    shelf = sorted([w for w in m["wants"] if w["status"] == "done"], key=lambda w: -w.get("closed", 0))[:8]
    asks = sorted([w for w in m["wants"] if w["kind"] == "ask" and w.get("ask") and w not in live and w["status"] != "dropped"], key=lambda w: -w.get("ask", {}).get("answered", 0))[:8]
    rows = {w["id"]: w for w in live + shelf + asks}
    return {"at": now, "mood": md, "needs": {k: round(v) for k, v in m["needs"].items()},
            "options": [{"move": mv, "pull": p} for mv, p in options], "last": m.get("last", {}),
            "wants": [_want_row(w, now) for w in rows.values()], "conflicts": m.get("conflicts", [])[-3:],
            "memory": [{"id": s["id"], "text": s["text"], "kind": s["kind"], "weight": s["weight"]} for s in m["long"]],
            "why": m.get("why", {}), "slept": m["slept"], "n": m["n"]}
