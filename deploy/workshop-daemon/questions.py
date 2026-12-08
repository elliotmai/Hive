"""What I have already asked my study job, and whether a new question is only an old one in other words. Pure code, so it can be tested.

Wren's repeats were never the same sentence: "Which published cicada emergence records..." became "Which field-count papers
for periodical cicadas...". So a question is compared by its subject words (the generic research words are thrown away), against
every question of the last few days, and a subject that already took several studies today is closed for the day."""
import re

HOUR = 3600.0
# Words every research question uses; they say nothing about the subject, so they never count as overlap.
GENERIC = set("""which what where when who whom does did has have had having been being are were was is the and for with about from into than then that this
these those not but any all some such other another new old same different genuinely rather instead only also again still even just very much more less
published publication paper papers study studies source sources record records data dataset datasets measured measure measures measurement measurements
measuring find found finding looking look want need needs using use used uses check checked checking test tested tests testing compare compared comparing
comparison against whether show shows showed report reports reported does model models real actual actually primary literature field fit fits fitted
how why whose one two three first outside inside beyond notebook notebooks cooling subject subjects angle angles specifically exist exists exist ever
something anything nothing subject genuinely there their they them its his her our out off per via over under between within without during after before
could would should might may can will say says said did done make makes made give gives gave get gets got take takes took see sees saw way ways kind kinds
similar close closer closest known unknown unlike like likely least most many few both either neither each every more""".split())

def tokens(text):
    """The subject words of a question: lowercase, six-letter stems, the generic words removed."""
    return {w[:6] for w in re.findall(r"[a-z]{3,}", str(text).lower()) if w not in GENERIC and w[:6] not in GENERIC}

def overlap(a, b):
    """(shared words, jaccard, containment) of two questions' subject words."""
    ta, tb = tokens(a), tokens(b)
    if not ta or not tb: return 0, 0.0, 0.0
    n = len(ta & tb)
    return n, n / len(ta | tb), n / min(len(ta), len(tb))

def same_question(a, b):
    """True when two questions are the same question in other words: at least three shared subject words and either a
    third of all their words in common or most of the shorter one's."""
    n, j, c = overlap(a, b)
    return n >= 3 and (j >= 0.34 or c >= 0.6)

def same_subject(a, b):
    """True when two questions are about the same subject (looser): two shared subject words and a fifth of all of them."""
    n, j, c = overlap(a, b)
    return n >= 2 and (j >= 0.2 or c >= 0.4)

def recent(hist, now, window):
    return [h for h in hist if now - h["at"] < window]

def verdict(q, hist, now, repeat_window=72 * HOUR, day=24 * HOUR, per_day=3):
    """('ok'|'repeat'|'crowded', plain reason). hist: [{"at", "q", "out"}] of every question I handed to my study job, out being
    new | nothing | pending | old. A repeat is the same question in other words as any of the last three days. A subject is crowded
    once it has taken `per_day` studies in 24 hours, or two that came back with nothing."""
    for h in sorted(recent(hist, now, repeat_window), key=lambda x: -x["at"]):
        if same_question(q, h["q"]):
            return "repeat", "it is the same question as '%s' (%s ago, %s)" % (h["q"][:90], _ago(now - h["at"]), _outcome(h))
    cluster = [h for h in recent(hist, now, day) if same_subject(q, h["q"])]
    dry = [h for h in cluster if h.get("out") == "nothing"]
    if len(cluster) >= per_day or len(dry) >= 2:
        return "crowded", "this subject already took %d studies in the last day (%d came back with nothing new)" % (len(cluster), len(dry))
    return "ok", ""

def _ago(sec):
    h = sec / HOUR
    return "%dm" % round(sec / 60) if h < 1 else "%dh" % round(h)

def _outcome(h):
    return {"new": "it added something", "nothing": "it added nothing", "pending": "still out", "old": "outcome not recorded"}.get(h.get("out"), "")

def clusters(hist, now, window=72 * HOUR):
    """Greedy groups of questions about one subject, biggest first: [{"n", "dry", "example"}]."""
    groups = []
    for h in sorted(recent(hist, now, window), key=lambda x: x["at"]):
        for g in groups:
            if same_subject(h["q"], g["example"]) or any(same_subject(h["q"], x["q"]) for x in g["items"][-3:]):
                g["items"].append(h); break
        else: groups.append({"example": h["q"], "items": [h]})
    out = [{"n": len(g["items"]), "dry": sum(1 for x in g["items"] if x.get("out") == "nothing"), "example": g["example"][:110]} for g in groups]
    return sorted(out, key=lambda g: -g["n"])

def report(hist, now, window=24 * HOUR):
    """The repeat measure: of the questions handed off in the window, how many were the same question as an earlier one
    (any time in the 72 hours before it), how many came back with nothing new, and which subjects took the most."""
    hist = sorted(hist, key=lambda x: x["at"])
    inwin = [h for h in hist if now - h["at"] < window]
    reps = 0
    for h in inwin:
        before = [x for x in hist if x["at"] < h["at"] and h["at"] - x["at"] < 72 * HOUR]
        if any(same_question(h["q"], x["q"]) for x in before): reps += 1
    n = len(inwin)
    known = [h for h in inwin if h.get("out") in ("new", "nothing")]
    dry = sum(1 for h in known if h["out"] == "nothing")
    cl = clusters(hist, now, window)
    return {"at": round(now), "window_h": round(window / HOUR), "asked": n, "repeats": reps, "repeat_pct": round(100 * reps / n) if n else 0,
            "finished": len(known), "nothing_new": dry, "nothing_pct": round(100 * dry / len(known)) if known else 0,
            "subjects": len(cl), "top_share_pct": round(100 * cl[0]["n"] / n) if n and cl else 0, "top": cl[:5]}

def report_line(r):
    """One plain sentence for the log and for my own decide step."""
    if not r["asked"]: return "No studies in the last %dh." % r["window_h"]
    top = r["top"][0] if r["top"] else None
    return ("Last %dh: %d studies, %d (%d%%) repeated an earlier question, %d of %d finished ones added nothing (%d%%), %d subjects" % (
        r["window_h"], r["asked"], r["repeats"], r["repeat_pct"], r["nothing_new"], r["finished"], r["nothing_pct"], r["subjects"]) +
        ("; the busiest took %d%% ('%s')." % (r["top_share_pct"], top["example"][:60]) if top else "."))

def recent_text(hist, now, n=14):
    """The last questions with their outcome, for the decide step, so it does not ask them again in other words."""
    rows = sorted(recent(hist, now, 72 * HOUR), key=lambda x: x["at"])[-n:]
    return "; ".join("%s ago [%s] %s" % (_ago(now - h["at"]), h.get("out", "?"), h["q"][:90]) for h in rows)

def crowded_subjects(hist, now, per_day=3):
    """Examples of subjects that are closed for the day right now (so the decide step names them)."""
    out = []
    for g in clusters(hist, now, 24 * HOUR):
        if g["n"] >= per_day or g["dry"] >= 2: out.append("%s (%d studies, %d added nothing)" % (g["example"][:70], g["n"], g["dry"]))
    return out
