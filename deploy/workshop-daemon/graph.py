"""Wren's trains of thought: a small list of links between things in my mind, each with a one-line reason. Plain code, no network.

A node is named `<kind>:<id>`: interest:<slug>, want:<id> (asks are wants too), idea:<bench key>, note:<slug>:<YYYY-MM-DD>, mood:<id>.
An edge says what led to what and why: { id, a, b, kind, why, at }. Kinds:
  led_to     one thing made me do or want the next (a study that raised a question, a note that sparked a want)
  spawned    a want or study produced a notebook entry, interest or idea
  connects   a note or study ties two topics together
  felt       what I felt after something happened
  part_of    a topic that belongs inside another interest
Moods are the only nodes kept here (they exist nowhere else): { id, at, word, valence, arousal, why }.
Stored by month in the Brain fact claude.graph.YYYY-MM, so no single fact grows without limit and nothing is ever cut.
"""
import hashlib, re

KINDS = ("led_to", "spawned", "connects", "felt", "part_of")
NODE = re.compile(r"^(interest|want|idea|note|mood):[a-z0-9][a-z0-9._:-]{0,120}$")
WHY_MAX = 2000


def fresh():
    return {"edges": [], "moods": []}


def ensure(g):
    for k, v in fresh().items(): g.setdefault(k, v)
    return g


def edge_id(a, b, kind):
    return hashlib.sha1(f"{a}|{b}|{kind}".encode()).hexdigest()[:12]


def add_edge(g, a, b, why, kind, now):
    """Record that a led to b, with a one-line reason. Returns the edge, or None when it is a loop, a bad name, a duplicate,
    or has no reason (a link with no reason is not worth keeping). A repeat of the same link keeps the longer reason."""
    ensure(g)
    a, b, why = str(a or "").strip(), str(b or "").strip(), " ".join(str(why or "").split())[:WHY_MAX]
    if kind not in KINDS or a == b or not NODE.match(a) or not NODE.match(b) or not why: return None
    eid = edge_id(a, b, kind)
    old = next((e for e in g["edges"] if e["id"] == eid), None)
    if old:
        if len(why) > len(old["why"]): old["why"] = why
        return None
    e = {"id": eid, "a": a, "b": b, "kind": kind, "why": why, "at": round(now)}
    g["edges"].append(e)
    return e


def add_mood(g, word, valence, arousal, why, now, min_gap=3 * 3600):
    """A new mood node when the mood word changed (or it has been a while). Returns the node or None."""
    ensure(g)
    last = g["moods"][-1] if g["moods"] else None
    if last and last["word"] == word and now - last["at"] < min_gap: return None
    node = {"id": "mood:%d" % round(now), "at": round(now), "word": str(word), "valence": round(valence), "arousal": round(arousal),
            "why": " ".join(str(why or "").split())[:WHY_MAX]}
    g["moods"].append(node)
    return node


def month_of(ts):
    import time
    return time.strftime("%Y-%m", time.gmtime(ts))


def shards(g):
    """{ 'YYYY-MM': {edges, moods} } by when each was made."""
    out = {}
    for e in g["edges"]: out.setdefault(month_of(e["at"]), fresh())["edges"].append(e)
    for x in g["moods"]: out.setdefault(month_of(x["at"]), fresh())["moods"].append(x)
    return out


def merge(g, shard):
    """Fold one stored month back in (ids make it safe to do twice)."""
    ensure(g)
    have = {e["id"] for e in g["edges"]}
    for e in (shard or {}).get("edges", []):
        if isinstance(e, dict) and e.get("id") not in have and e.get("a") and e.get("b"): g["edges"].append(e); have.add(e["id"])
    seen = {x["id"] for x in g["moods"]}
    for x in (shard or {}).get("moods", []):
        if isinstance(x, dict) and x.get("id") not in seen: g["moods"].append(x); seen.add(x["id"])
    g["edges"].sort(key=lambda e: e["at"]); g["moods"].sort(key=lambda x: x["at"])
    return g


def known_refs(interests, wants, ideas, notes):
    """The names a link may use right now: interest slugs, want ids, bench keys, (slug, date) notes."""
    out = {f"interest:{s}" for s in interests} | {f"want:{w}" for w in wants} | {f"idea:{k}" for k in ideas} | {f"note:{s}:{d}" for s, d in notes}
    return out


def valid_ref(ref, known):
    return isinstance(ref, str) and ref in known


def trail(g, upto=None):
    """Edges in the order they happened, oldest first: the trail to follow."""
    ensure(g)
    return sorted([e for e in g["edges"] if upto is None or e["at"] <= upto], key=lambda e: e["at"])
