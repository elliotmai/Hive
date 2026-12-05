"""Wren's eyes: fetch one public image and hand it to the model as an image block.

Only https, only a short list of hosts (WREN_IMAGE_HOSTS, comma separated; hive and Wikimedia by default),
no IP-literal hosts, no redirects off the list, 4 MB at most, and the bytes must really be png, jpeg, gif or webp.
"""
import base64, os, re, urllib.parse, urllib.request

HOSTS = [h.strip().lower() for h in os.environ.get("WREN_IMAGE_HOSTS", "hive.flyingdoublemranch.com,upload.wikimedia.org,commons.wikimedia.org,raw.githubusercontent.com").split(",") if h.strip()]
MAX_BYTES = 4 * 1024 * 1024

def host_ok(url):
    p = urllib.parse.urlparse(url)
    h = (p.hostname or "").lower()
    return p.scheme == "https" and not p.port and not p.username and bool(h) and not re.fullmatch(r"[\d.:]+", h) and any(h == x or h.endswith("." + x) for x in HOSTS)

def kind(b):
    if b.startswith(b"\x89PNG\r\n\x1a\n"): return "image/png"
    if b.startswith(b"\xff\xd8\xff"): return "image/jpeg"
    if b[:6] in (b"GIF87a", b"GIF89a"): return "image/gif"
    if b[:4] == b"RIFF" and b[8:12] == b"WEBP": return "image/webp"
    return ""

class _Guard(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not host_ok(newurl): raise ValueError("redirect to a host I may not open")
        return super().redirect_request(req, fp, code, msg, headers, newurl)

def fetch(url):
    """Returns (image content block, '') or (None, reason)."""
    if not host_ok(url): return None, "I may only look at pictures from: " + ", ".join(HOSTS)
    try:
        op = urllib.request.build_opener(_Guard)
        with op.open(urllib.request.Request(url, headers={"user-agent": "wren-workshop/1"}), timeout=30) as r:
            b = r.read(MAX_BYTES + 1)
    except Exception as e: return None, "could not fetch it: %s" % e
    if len(b) > MAX_BYTES: return None, "that picture is over 4 MB"
    mt = kind(b)
    if not mt: return None, "that is not a png, jpeg, gif or webp picture"
    return {"type": "image", "source": {"type": "base64", "media_type": mt, "data": base64.b64encode(b).decode()}}, ""
