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
            "events": [], "hist": [], "wants": [], "short": [], "long": [], "slept": "", "last": {}, "posted": 0, "messaged": 0, "looked": 0, "n": 0}

def ensure(m, now):
    base = fresh(now)
    for k, v in base.items(): m.setdefault(k, v)
    for n in NEEDS: m["needs"].setdefault(n, 60)
    return m

# ---------- needs ----------
def tick(m, now):
    """Let time pass: needs drain, quiet creeps back. Called at the start of every cycle."""
    dt = clamp((now - m["t"]) / 3600.0, 0, 6); m["t"] = now
    for n in NEEDS:
        if n == "quiet": m["needs"][n] = clamp(m["needs"][n] + QUIET_REGAIN * dt, 0, 100)
        else: m["needs"][n] = clamp(m["needs"][n] - DRAIN[n] * dt, 0, 100)
    m["events"] = [e for e in m["events"] if now - e["t"] < 48 * 3600][-200:]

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
    for w in m["wants"]:
        if w["status"] == "active" and w.get("kind") in ("study", "make", "post"):
            want[w["kind"]] += 6 + min(8, (now - w["touched"]) / 86400.0 * 4)  # a want left alone for days pulls harder
    raw = {
        "study": (100 - n["curiosity"]) * 1.0 + want["study"],
        "make": (100 - n["making"]) * 0.95 + want["make"],
        "rest": (100 - n["rest"]) * 1.0 + (100 - n["quiet"]) * 0.5 + max(0, a - 55) * 0.5,
        "post": (100 - n["company"]) * 0.55 + (100 - n["making"]) * 0.1 + want["post"] + (15 if m["posted"] < m["n"] - 6 and m["n"] > 6 else 0),
        "message": (100 - n["company"]) * 0.7 - 10,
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
def add_want(m, text, kind, now):
    text = " ".join(str(text).split())[:200]
    if not text or kind not in ("study", "make", "post"): return None
    act = [w for w in m["wants"] if w["status"] == "active"]
    if len(act) >= MAX_WANTS: return None
    if any(similarity(w["text"], text) >= 0.5 for w in act): return None
    wid = "w%d" % (1 + max([int(w["id"][1:]) for w in m["wants"]] or [0]))
    w = {"id": wid, "text": text, "kind": kind, "born": now, "touched": now, "status": "active", "notes": []}
    m["wants"].append(w); return w

def touch_want(m, wid, now, note="", status=None):
    w = next((w for w in m["wants"] if w["id"] == wid), None)
    if not w or w["status"] != "active": return None
    w["touched"] = now
    if note: w["notes"] = (w["notes"] + [{"t": now, "n": " ".join(str(note).split())[:200]}])[-6:]
    if status in ("done", "dropped"): w["status"] = status; w["closed"] = now
    return w

def prune_wants(m, now, stale_days=10):
    """Wants untouched for stale_days are let go; finished ones are kept for a week so they show as done."""
    dropped = []
    for w in m["wants"]:
        if w["status"] == "active" and now - w["touched"] > stale_days * 86400:
            w["status"], w["closed"] = "dropped", now; dropped.append(w)
    m["wants"] = [w for w in m["wants"] if w["status"] == "active" or now - w.get("closed", now) < 7 * 86400]
    return dropped

# ---------- memory ----------
def remember_short(m, text, now):
    m["short"] = (m["short"] + [{"t": now, "x": " ".join(str(text).split())[:300]}])[-MAX_SHORT:]

def merge_long(m, keep, forget_ids, now):
    """Bounded long-term slots. `keep` is a list of {text, kind (win|setback|fact), weight 1-3}. Setbacks weigh more and
    are the last to be let go. Over MAX_LONG, the lowest (weight x age-fade) slots go. Returns the slots that were let go."""
    slots = [s for s in m["long"] if s["id"] not in set(forget_ids)]
    gone = [s for s in m["long"] if s["id"] in set(forget_ids)]
    nxt = 1 + max([int(s["id"][1:]) for s in m["long"]] or [0])
    for k in keep:
        text = " ".join(str(k.get("text", "")).split())[:240]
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
def snapshot(m, md, options, now):
    return {"at": now, "mood": md, "needs": {k: round(v) for k, v in m["needs"].items()},
            "options": [{"move": mv, "pull": p} for mv, p in options], "last": m.get("last", {}),
            "wants": [{"id": w["id"], "text": w["text"], "kind": w["kind"], "status": w["status"], "days": round((now - w["born"]) / 86400.0, 1),
                       "note": (w["notes"][-1]["n"] if w["notes"] else "")} for w in m["wants"]][-8:],
            "memory": [{"id": s["id"], "text": s["text"], "kind": s["kind"], "weight": s["weight"]} for s in m["long"]],
            "slept": m["slept"], "n": m["n"]}
