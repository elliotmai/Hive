"""What I have already read, and how a topic is doing. Pure code (no network), so it can be tested.

A source I have opened once is never opened again; a topic whose last studies added nothing is left alone for a while."""
import re
from urllib.parse import urlsplit

HOUR = 3600.0
URL = re.compile(r"https?://[^\s)>\]\"'<]+", re.I)

def norm_url(u):
    """One form per paper: no scheme, no www, no query or fragment, no trailing slash; arXiv and DOI links by their id."""
    u = str(u).strip().rstrip(".,;")
    p = urlsplit(u if "//" in u else "//" + u)
    host, path = (p.hostname or "").lower().removeprefix("www."), p.path.rstrip("/")
    m = re.match(r"^/(?:abs|pdf|html)/(.+?)(?:v\d+)?(?:\.pdf)?$", path)
    if host in ("arxiv.org", "export.arxiv.org") and m: return "arxiv:" + m.group(1).lower()
    if host in ("doi.org", "dx.doi.org") and path: return "doi:" + path.lstrip("/").lower()
    pm = re.search(r"/(PMC\d+)", path, re.I)
    if "ncbi.nlm.nih.gov" in host and pm: return "pmc:" + pm.group(1).upper()
    path = re.sub(r"/(?:index|default)\.(?:html?|php)$", "", path)
    return (host + path).lower() if host else ""

def sources(note):
    """Normalized addresses of the 'Source: https://...' lines of a notebook note."""
    out = []
    for line in str(note).splitlines():
        if not re.match(r"^\W*sources?\b", line, re.I): continue
        out += [norm_url(x) for x in URL.findall(line)]
    return [x for x in dict.fromkeys(out) if x]

def split_new(urls, read):
    """(fresh, seen): which of these sources are new to me and which I have read before."""
    return [u for u in urls if u not in read], [u for u in urls if u in read]

def cooling(hist, now, repeats=2, hold=12 * HOUR, burst=3, burst_window=6 * HOUR):
    """Seconds a topic should be left alone, or 0. hist: [{"at", "new"}] of its studies, oldest first.
    The last `repeats` studies all added nothing: hold for `hold` after the last one. Or `burst` studies in `burst_window`: wait it out."""
    h = sorted(hist, key=lambda x: x["at"])
    if len(h) >= repeats and not any(x["new"] for x in h[-repeats:]):
        left = h[-1]["at"] + hold - now
        if left > 0: return left
    recent = [x for x in h if now - x["at"] < burst_window]
    if len(recent) >= burst:
        left = recent[-burst]["at"] + burst_window - now
        if left > 0: return left
    return 0

def trim_hist(hist, now, keep=48 * HOUR):
    return [x for x in hist if now - x["at"] < keep][-20:]
