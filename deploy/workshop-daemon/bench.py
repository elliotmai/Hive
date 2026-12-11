"""Tidying the bench (the Workshop's idea cards) while I sleep. Pure code, no network: parse the bench, read the model's verdicts,
and turn them into a safe plan. Nothing is ever deleted: a card I let go of becomes `retired`, keeps its text, and gets the reason
(and the card it was folded into). The daemon (do_sleep -> tidy_bench) asks the model and applies the plan.

Rules in code, so a bad answer cannot hurt the bench:
- only `brainstorming` cards are ever judged; prototyping, parked, shipped and already retired cards are left alone;
- a card is folded only into a card that is itself kept; unknown keys are ignored; a card the model forgot is kept;
- the kept cards are ranked and at most CAP of them stay active, the rest are retired with a reason;
- at least one card always stays; every retirement carries a reason."""
import re

CAP = 8
LINE = re.compile(r"^- (.+?) \[([a-z]+)\] \(([a-z0-9][a-z0-9._-]*)\)([^\n]*)\n\s+([^\n]*)((?:\n\s+(?:Retired[^\n]*|https://[^\n]*))*)", re.M)
ADDED = re.compile(r"added (\d{4}-\d{2}-\d{2})")

def parse(text):
    """The cards in workshop_list's text: [{key, title, status, pitch, added}]."""
    out = []
    for ti, st, key, tail, pitch, _extra in LINE.findall(str(text or "")):
        m = ADDED.search(tail)
        out.append({"key": key, "title": ti, "status": st, "pitch": pitch.strip(), "added": m.group(1) if m else ""})
    return out

def active(cards):
    """The cards that are up for tidying."""
    return [c for c in cards if c["status"] == "brainstorming"]

def prompt(cards, known, today, cap=CAP):
    lines = "\n".join(f"- {c['key']} | added {c['added'] or '?'} | {c['title']} | {c['pitch'][:300]}" for c in cards)
    return (f"Today is {today}. These are the ideas on my bench that I am still shaping ({len(cards)} cards, key | added | title | pitch):\n{lines}\n\n"
            f"What I already know from my notebooks (slug: title | known):\n{known[:3500] or '(nothing yet)'}\n\n"
            f"I am sleeping and tidying my bench. It should hold at most {cap} cards, each a different question or project. Judge by meaning, not by words. For EVERY card choose one:\n"
            "- keep: a distinct idea still worth shaping. Give each kept card a rank (1 = most worth my next effort).\n"
            "- merge: the same question or project as a kept card, in different words (give `into`, the key of that kept card). "
            "If the merged cards add something the kept card lacks, give the kept card a better `pitch` (one plain line, under 380 characters).\n"
            "- retire: stale (nothing in it is still open, or a newer card says it better), finished (my notebooks already answer it), or too thin to act on.\n"
            "Every card needs a one-line `why`, written in first person, plain words, no dashes. Several cards on one subject usually mean one keeper and the rest merged. "
            "Do not keep a card only because it is new. Answer ONLY JSON: "
            '{"cards": [{"key": "...", "do": "keep", "rank": 1, "why": "..."}, {"key": "...", "do": "merge", "into": "...", "why": "..."}, {"key": "...", "do": "retire", "why": "..."}]}')

def decisions(txt):
    """The model's JSON answer as a list of dicts (empty when it cannot be read)."""
    m = re.search(r"\{.*\}", str(txt or ""), re.S)
    if not m: return []
    try:
        import json
        rows = json.loads(m.group(0)).get("cards") or []
    except (ValueError, AttributeError): return []
    return [r for r in rows if isinstance(r, dict) and r.get("key")]

def _why(x, fallback):
    w = " ".join(str(x or "").split())[:500]
    return w or fallback

def plan(cards, rows, cap=CAP):
    """Turn verdicts into actions. Returns {"retire": [{key, why, into}], "pitch": [{key, pitch}], "keep": [keys]}."""
    act = {c["key"]: c for c in active(cards)}
    verdict = {}
    for r in rows:
        k = str(r.get("key"))
        if k in act and k not in verdict: verdict[k] = r
    keepers = [k for k in act if verdict.get(k, {}).get("do", "keep") not in ("merge", "retire")]
    if not keepers and act: keepers = [max(act, key=lambda k: act[k]["added"])]   # never empty the bench
    def rank(k):
        try: return (float(verdict.get(k, {}).get("rank")), 0)
        except (TypeError, ValueError): return (1e9, 0)
    keepers.sort(key=lambda k: (rank(k)[0], -int(act[k]["added"].replace("-", "") or 0)))
    kept, over = keepers[:max(1, cap)], keepers[max(1, cap):]
    retire, pitch = [], []
    for k in act:
        v = verdict.get(k, {})
        if k in kept:
            p = " ".join(str(v.get("pitch") or "").split())[:400]
            if p and v.get("do", "keep") == "keep": pitch.append({"key": k, "pitch": p})
            continue
        if k in over:
            retire.append({"key": k, "why": _why(v.get("why"), "") + (" " if v.get("why") else "") + "Set aside to keep my bench small; the cards I kept are the ones I want to shape first.", "into": ""})
        elif v.get("do") == "merge":
            into = str(v.get("into") or "").strip().lower()
            if into in kept and into != k: retire.append({"key": k, "why": _why(v.get("why"), "Same idea as %s." % into), "into": into})
            else: retire.append({"key": k, "why": _why(v.get("why"), "Folded into another card."), "into": ""})
        else:
            retire.append({"key": k, "why": _why(v.get("why"), "Stale or finished."), "into": ""})
    # a keeper that absorbed cards takes the better pitch the model wrote for it
    return {"retire": retire, "pitch": pitch, "keep": kept}

def summary(before, after_plan):
    r = after_plan["retire"]
    merged = [x for x in r if x["into"]]
    return "Bench: %d active before, %d after. %d merged into another card, %d retired." % (before, len(after_plan["keep"]), len(merged), len(r) - len(merged))
