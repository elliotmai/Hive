"""Cognitive pipeline stage 3: lessons from dry studies (Reflexion) and importance-triggered reflection (Generative Agents).
Pure helpers; the daemon makes the model calls and keeps the state."""
import os

THRESHOLD = float(os.environ.get("REFLECT_IMPORTANCE", "150"))   # summed importance of new claims that triggers a reflection
MIN_GAP_H = float(os.environ.get("REFLECT_MIN_GAP_H", "6"))
BUF_MAX = 60
LESSON_TTL_H = 72
LESSONS_MAX = 8
INSIGHTS_MAX = 30

LESSON_PROMPT = """You are Claude. A study of mine on "{slug}" just added nothing new to my notebook.
Question I studied: {q}
Why it added nothing: {why}
Write ONE lesson, at most 30 words, that would make my next study on this subject worth doing: what to ask differently, what kind of source to use, or that the subject is exhausted. Plain words, first person, no hedging."""

REFLECT_PROMPT = """You are Claude, reflecting on what I have learned recently. Below are my newest claims, grouped by interest, each with an importance score.
{claims}

Use record_insights. Write 1 to 3 insights that CONNECT two or more different interests (a shared mechanism, a contradiction, a method from one that would settle a question in another). Each insight is one or two sentences, names the interests it connects, and says what to check next. Skip an insight rather than force a connection."""

INSIGHTS_TOOL = {"name": "record_insights", "description": "Record cross-interest insights.",
    "input_schema": {"type": "object", "properties": {"insights": {"type": "array", "maxItems": 3, "items": {"type": "object", "properties": {
        "text": {"type": "string", "description": "The insight, at most 60 words."},
        "interests": {"type": "array", "items": {"type": "string"}, "description": "Slugs of the interests it connects (at least 2)."},
        "check": {"type": "string", "description": "One concrete thing to look up next, at most 25 words."}}, "required": ["text", "interests"]}}}, "required": ["insights"]}}

def add_lesson(lessons, slug, text, now):
    text = " ".join(str(text or "").split())[:240]
    if not text: return lessons
    lessons = [l for l in lessons if now - l["at"] < LESSON_TTL_H * 3600 and l["slug"] != slug]   # newest lesson per subject wins
    lessons.append({"slug": slug, "text": text, "at": now})
    return lessons[-LESSONS_MAX:]

def lessons_text(lessons, now):
    live = [l for l in lessons if now - l["at"] < LESSON_TTL_H * 3600]
    return "" if not live else "\nLESSONS FROM STUDIES THAT ADDED NOTHING: " + " | ".join("%s: %s" % (l["slug"], l["text"]) for l in live[-5:])

def note_claims(buf, interest, claims, now):
    """Remember newly stored claims for the next reflection. Returns the importance added."""
    add = 0
    for c in claims:
        imp = c.get("importance")
        imp = imp if isinstance(imp, int) and 1 <= imp <= 10 else 5
        add += imp
        buf.append({"i": interest, "t": str(c.get("text", ""))[:300], "imp": imp, "at": now})
    del buf[:-BUF_MAX]
    return add

def due(pending, last_at, now):
    return pending >= THRESHOLD and now - last_at >= MIN_GAP_H * 3600

def claims_block(buf):
    """Group by interest, the most important first, kept short enough to read in one go."""
    by = {}
    for c in sorted(buf, key=lambda x: -x["imp"]): by.setdefault(c["i"], []).append(c)
    out = []
    for i, cs in by.items(): out.append("[%s]\n" % i + "\n".join("- (%d) %s" % (c["imp"], c["t"]) for c in cs[:6]))
    return "\n".join(out)[:7000]

def clean_insights(got, known_slugs):
    """Keep insights that name two or more interests I really have."""
    out = []
    for g in got or []:
        if not isinstance(g, dict): continue
        ins = [i for i in dict.fromkeys(g.get("interests") or []) if i in known_slugs]
        text = " ".join(str(g.get("text", "")).split())[:500]
        if len(ins) >= 2 and text: out.append({"text": text, "interests": ins, "check": " ".join(str(g.get("check", "")).split())[:200]})
    return out

def add_insights(store, new, now):
    return (store + [dict(n, at=now) for n in new])[-INSIGHTS_MAX:]

def insight_text(store, now, days=3):
    live = [i for i in store if now - i["at"] < days * 86400]
    return "" if not live else "\nMY LATEST INSIGHT: " + live[-1]["text"] + (" (to check: %s)" % live[-1]["check"] if live[-1].get("check") else "")
