"""Wren's claim store, daemon side (cognitive pipeline stage 1, shadow mode). Pure code, so it can be tested.

A study's notebook note is cut into atomic claims (one Haiku call). Each claim is looked up by meaning among the stored claims
(Brain tool wren_claims_check, cosine on gte-small embeddings) and graded known / band / new. The share of claims that are not
known is the study's novelty, a number instead of the old yes/no. In shadow mode this is only recorded next to what the old
path decided, so thresholds can be calibrated on real data before anything depends on it."""
import json, os, re

HIGH = float(os.environ.get("CLAIM_HIGH", "0.93"))   # at or above: the same statement, already known (provisional until calibrated)
LOW = float(os.environ.get("CLAIM_LOW", "0.85"))     # below: new; between LOW and HIGH is the band a Sonnet judge would settle
NEW_STUDY = 0.34                                      # a study is "new" when at least this share of its claims is new (band counts half)
KEEP = 300                                            # shadow records kept in state

EXTRACT = """Cut this notebook note into atomic claims: one self-contained factual statement each (who or what, what is true, a number or date if given), at most 40 words, no pronouns that need the rest of the note, no opinions of mine, nothing the note does not say.
Interest: {interest}
Sources cited in the note: {urls}
NOTE:
{note}

Answer ONLY with a JSON array, at most 12 items, each {{"text": "...", "importance": 1-10, "urls": ["only urls from the list above that support it"]}}. Importance: 1 is trivia, 10 is a central finding."""

def parse_claims(text, allowed_urls=()):
    """The JSON array out of a model answer; bad items dropped, urls limited to the ones the note cited."""
    m = re.search(r"\[.*\]", str(text), re.S)
    if not m: return []
    try: raw = json.loads(m.group(0))
    except ValueError: return []
    ok = set(allowed_urls); out = []
    for c in raw if isinstance(raw, list) else []:
        t = c.get("text") if isinstance(c, dict) else (c if isinstance(c, str) else "")
        t = re.sub(r"\s+", " ", str(t or "")).strip()
        if len(t) < 8: continue
        imp = c.get("importance") if isinstance(c, dict) else None
        urls = [u for u in (c.get("urls") or []) if u in ok] if isinstance(c, dict) and isinstance(c.get("urls"), list) else []
        out.append({"text": t[:600], "importance": imp if isinstance(imp, int) and 1 <= imp <= 10 else 5, "urls": urls[:5]})
        if len(out) >= 12: break
    return out

def zone(cos, high=None, low=None):
    high = HIGH if high is None else high; low = LOW if low is None else low
    return "known" if cos >= high else ("band" if cos >= low else "new")

def grade(checked, high=None, low=None):
    """From wren_claims_check's answer ([{text, near:[{cos, text, id}]}]) to [{text, cos, zone, near_text, near_id}]."""
    out = []
    for item in checked or []:
        near = item.get("near") or []
        best = max(near, key=lambda n: n.get("cos", 0)) if near else None
        cos = float(best["cos"]) if best else 0.0
        out.append({"text": item.get("text", ""), "cos": round(cos, 3), "zone": zone(cos, high, low),
                    "near_text": (best or {}).get("text", "")[:160], "near_id": (best or {}).get("id", "")})
    return out

def novelty(graded):
    """Share of a study's claims that are new, a band claim counting half. 1.0 when the store knew nothing near any of them."""
    if not graded: return 0.0
    return round(sum(1.0 if g["zone"] == "new" else 0.5 if g["zone"] == "band" else 0.0 for g in graded) / len(graded), 3)

def record(slug, old_verdict, graded, now):
    """One shadow row: what the old path decided ('new' or 'nothing') and what the vectors say."""
    nv = novelty(graded)
    return {"slug": slug, "at": now, "old": old_verdict, "novelty": nv, "claims": len(graded),
            "known": sum(g["zone"] == "known" for g in graded), "band": sum(g["zone"] == "band" for g in graded),
            "new": sum(g["zone"] == "new" for g in graded), "vec": "new" if nv >= NEW_STUDY else "nothing"}

def shadow_report(rows):
    """Agreement between the old yes/no and the vectors, and where they disagree (for calibration)."""
    rows = [r for r in rows if r.get("claims")]
    if not rows: return {"n": 0}
    agree = sum(r["old"] == r["vec"] for r in rows)
    return {"n": len(rows), "agree_pct": round(100 * agree / len(rows)),
            "old_nothing_vec_new": sum(r["old"] == "nothing" and r["vec"] == "new" for r in rows),
            "old_new_vec_nothing": sum(r["old"] == "new" and r["vec"] == "nothing" for r in rows),
            "mean_novelty": round(sum(r["novelty"] for r in rows) / len(rows), 3)}

def report_line(rep):
    if not rep.get("n"): return "no shadow studies yet"
    return ("%d studies: vectors agree with the old yes/no on %d%%; old said nothing but vectors say new %d, old said new but vectors say nothing %d; mean novelty %.2f"
            % (rep["n"], rep["agree_pct"], rep["old_nothing_vec_new"], rep["old_new_vec_nothing"], rep["mean_novelty"]))

def buckets(pairs, step=0.02, lo=0.70):
    """Calibration helper. pairs = [(cos, same_bool)]. Returns [(bucket_start, n, share_same)] so a line can be picked where 'same' is 95% or more."""
    out = {}
    for cos, same in pairs:
        b = round(max(lo, int((cos - lo) / step) * step + lo), 3)
        n, s = out.get(b, (0, 0)); out[b] = (n + 1, s + (1 if same else 0))
    return [(b, n, round(s / n, 2)) for b, (n, s) in sorted(out.items())]

def pick_lines(pairs, want=0.95, step=0.02):
    """From labelled pairs: HIGH = lowest bucket start from which every bucket is at least `want` the same statement;
    LOW = highest bucket start below which no pair was the same statement (so under it a claim is safely new)."""
    bk = buckets(pairs, step)
    if not bk: return None
    high = None
    for i, (b, n, share) in enumerate(bk):
        if all(s >= want for _, _, s in bk[i:]): high = b; break
    low = None
    for b, n, share in bk:
        if share == 0: low = round(b + step, 3)
        else: break
    return {"high": high, "low": low, "buckets": bk}
