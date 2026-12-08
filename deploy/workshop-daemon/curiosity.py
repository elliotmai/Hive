"""Which follow-up is worth studying next (cognitive pipeline stage 2). Pure code: no model, no network, so it can be tested.

Idea (Oudeyer and Kaplan's learning progress, in miniature): an interest is worth returning to while its recent studies keep adding
something, and not while they come back empty. Each interest keeps a moving average of its study outcomes (1 = added something,
0 = nothing new). Its open follow-up (the `next:` line the last study wrote) is scored from that, from how long it has rested, and
from momentum (the last study added something and the interest is still shallow). A follow-up that repeats a recent question, or sits
in a subject closed for the day, is left out. The model sees the top few as suggestions and still chooses; code did the arithmetic."""
import re, time
import questions

PRIOR = 0.6        # what an interest never studied yet is assumed to teach
ALPHA = 0.5        # weight of the newest outcome in the moving average
MIN_GAP_H = 6.0    # the same interest studied again inside this many hours is halved
KEEP = 160

def outcome_value(o): return 1.0 if o == "new" else 0.0

def lp_update(lp, slug, outcome, now, first=False):
    """lp = {slug: {"ema", "n", "last", "last_out", "dry_run"}}; first = this study started the interest (level 0)."""
    e = lp.setdefault(slug, {"ema": PRIOR, "n": 0, "last": 0, "last_out": "", "dry_run": 0})
    e["ema"] = round(ALPHA * e["ema"] + (1 - ALPHA) * outcome_value(outcome), 4)
    e["n"] += 1; e["last"] = now; e["last_out"] = outcome
    e["dry_run"] = 0 if outcome == "new" else e["dry_run"] + 1
    return e

def lp_seed(events):
    """From [(at, slug, 'new'|'nothing')] oldest first, the table the live updates would have built."""
    lp = {}
    for at, slug, out in sorted(events):
        lp_update(lp, slug, out, at)
    return lp

LOG_NEW = re.compile(r"notebook entry on ([a-z0-9-]+)")
LOG_NOTHING = re.compile(r"(?:study on|about) ([a-z0-9-]+)")
def parse_log_event(text):
    """('slug','new'|'nothing') out of one of my own study or thought log lines, or None."""
    m = LOG_NEW.search(text)
    if m: return m.group(1), "new"
    m = LOG_NOTHING.search(text)
    if m and " only " in text: return m.group(1), "nothing"
    return None

def interest_lp(lp, slugs):
    """One interest's learning progress: its own studies and its topics' studies, weighted by how many each had."""
    es = [lp[s] for s in slugs if s in lp and lp[s]["n"]]
    if not es: return PRIOR, 0, "", 0
    n = sum(e["n"] for e in es)
    last = max(es, key=lambda e: e["last"])
    return sum(e["ema"] * e["n"] for e in es) / n, n, last["last_out"], max(e["dry_run"] for e in es)

def candidates(items, lp, hist, now, k=3):
    """items: [{"slug", "title", "topics": [], "next", "level"}]. Returns (ranked top k, skipped) where each ranked entry is
    {"slug", "q", "score", "lp", "why"} and each skipped is (slug, reason)."""
    out, skipped = [], []
    for it in items:
        q = (it.get("next") or "").strip()
        if len(q) < 12: continue
        slugs = [it["slug"]] + list(it.get("topics") or [])
        p, n, last_out, dry = interest_lp(lp, slugs)
        verdict, vwhy = questions.verdict(q, hist, now)
        if verdict != "ok": skipped.append((it["slug"], verdict)); continue
        if dry >= 2: skipped.append((it["slug"], "its last %d studies added nothing" % dry)); continue
        last_at = max([lp[s]["last"] for s in slugs if s in lp] or [0])
        gap_h = (now - last_at) / 3600.0 if last_at else 999.0
        rest = 0.5 if gap_h < MIN_GAP_H else min(1.0, 0.7 + 0.3 * min(gap_h, 72) / 72)
        level = it.get("level") or 0
        momentum = 1.15 if (last_out == "new" and level < 60) else 1.0
        score = round(p * rest * momentum, 3)
        why = "%s; %d studies so far; %s" % ("last study added something" if last_out == "new" else ("last study added nothing" if last_out else "never studied"), n, "rested %dh" % gap_h if gap_h < 999 else "fresh")
        out.append({"slug": it["slug"], "title": it.get("title", ""), "q": q[:300], "score": score, "lp": round(p, 2), "why": why})
    out.sort(key=lambda c: -c["score"])
    return out[:k], skipped

def text(cands):
    if not cands: return ""
    return "; ".join("%d. interest:%s, '%s' (score %.2f; %s)" % (i + 1, c["slug"], c["q"][:160], c["score"], c["why"]) for i, c in enumerate(cands))

def report(events, now, window=24 * 3600):
    """Depth versus breadth over the window. events: [{"at", "slug", "out", "first"}]. first = it started a brand-new interest."""
    ev = [e for e in events if now - e["at"] < window]
    if not ev: return {"n": 0}
    first = sum(1 for e in ev if e.get("first"))
    return {"n": len(ev), "new": sum(1 for e in ev if e["out"] == "new"), "new_interest": first, "new_interest_pct": round(100 * first / len(ev)),
            "subjects": len({e["slug"] for e in ev})}

def report_line(r):
    if not r.get("n"): return "no studies in the last day"
    return "%d studies in a day, %d added something, %d started a brand-new interest (%d%%), %d interests touched" % (r["n"], r["new"], r["new_interest"], r["new_interest_pct"], r["subjects"])
