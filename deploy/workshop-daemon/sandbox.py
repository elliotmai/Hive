"""A locked-down place for Wren's own scripts and sketches (Python, standard library only).

Layers: (1) a static check refuses anything but a short list of harmless modules and a few dangerous names;
(2) the script runs in a separate `python3 -I -S` process with an empty environment, an empty temp directory,
CPU, memory, file-size and process limits and a wall-clock timeout; (3) where `unshare -n` works it also has no
network. Scripts get their data only on stdin (the daemon prepares it) and answer on stdout (cut at 30 KB).
A script that makes something to look at (a drawing, a page, a table) calls emit("name.svg", text) (or bytes for a
png): the files are collected after the run and the daemon commits them to Wren's repo, so they can be opened.
The network stays shut; the daemon fetches allowlisted pages for a script and hands them over on stdin.
"""
import ast, os, re, resource, shutil, subprocess, sys, tempfile

ALLOWED = {"math", "json", "re", "statistics", "datetime", "collections", "itertools", "textwrap", "string", "random",
           "fractions", "decimal", "csv", "io", "functools", "heapq", "bisect", "calendar", "time", "unicodedata", "operator",
           "zlib", "struct", "base64", "array", "cmath", "hashlib", "html", "copy", "pprint", "numbers", "enum", "dataclasses", "typing"}
BANNED_NAMES = {"open", "exec", "eval", "compile", "__import__", "globals", "locals", "vars", "getattr", "setattr", "delattr",
                "breakpoint", "memoryview", "help", "exit", "quit", "input_file", "dir"}
# Allowed modules import others (random._os, dataclasses.sys), so attribute walks to the dangerous ones are refused.
BANNED_ATTRS = {"open", "open_code", "FileIO", "file_digest", "sys", "os", "posix", "nt", "builtins", "modules", "subprocess",
                "importlib", "ctypes", "socket", "shutil", "pathlib", "signal", "threading", "multiprocessing", "system", "popen"}
MAX_CODE = 32000
MAX_OUT = 30000
MAX_FILES, MAX_FILE, MAX_TOTAL = 6, 90000, 300000
FILE_NAME = r"^[a-z0-9][a-z0-9-]{0,40}\.(svg|png|html|csv|json|txt|md|scad|stl|obj)$"
NAME = re.compile(r"^[a-z][a-z0-9_]{1,40}$")

def script_name(name):
    """Script names are forgiving: 'My-Script' and 'my script' both become my_script."""
    return re.sub(r"[-\s]+", "_", str(name).strip().lower())

def check(code):
    """Returns '' when the script is acceptable, else the reason it is refused."""
    if len(code) > MAX_CODE: return "script too long (32 KB at most)"
    try: tree = ast.parse(code)
    except SyntaxError as e: return f"syntax error: {e.msg} on line {e.lineno}"
    for n in ast.walk(tree):
        if isinstance(n, ast.Import):
            for a in n.names:
                if a.name.split(".")[0] not in ALLOWED: return f"import {a.name} is not allowed (allowed: {', '.join(sorted(ALLOWED))})"
        elif isinstance(n, ast.ImportFrom):
            if (n.module or "").split(".")[0] not in ALLOWED or n.level: return f"import from {n.module} is not allowed"
        elif isinstance(n, ast.Name) and (n.id in BANNED_NAMES or (n.id.startswith("__") and n.id != "__name__")): return f"the name {n.id} is not allowed"
        elif isinstance(n, ast.Attribute) and (n.attr.startswith("_") or n.attr in BANNED_ATTRS): return f"the attribute {n.attr} is not allowed"
    return ""

def _limits():
    resource.setrlimit(resource.RLIMIT_CPU, (30, 30))
    resource.setrlimit(resource.RLIMIT_AS, (768 << 20, 768 << 20))
    resource.setrlimit(resource.RLIMIT_FSIZE, (2 << 20, 2 << 20))
    resource.setrlimit(resource.RLIMIT_NOFILE, (32, 32))
    if not UNSHARE: resource.setrlimit(resource.RLIMIT_NPROC, (0, 0))
    os.setsid()

def _unshare_ok():
    u = shutil.which("unshare")
    if not u: return None
    try: return u if subprocess.run([u, "-rn", "true"], capture_output=True, timeout=5).returncode == 0 else None
    except Exception: return None
UNSHARE = _unshare_ok()

# Added in front of every script after the static check. `emit` keeps the real open() and os in a closure that the
# checked code cannot reach (no dunder attributes, no getattr), and only writes validated names into the run's own
# empty directory.
PRELUDE = """
def _mk():
    import os, re
    _open, _n, _t, _c = open, [0], [0], re.compile(%r)
    def emit(name, data):
        name = str(name).strip().lower().replace("_", "-").replace(" ", "-")
        if not _c.match(name): raise ValueError("emit name must look like picture-1.svg (lowercase, digits, hyphens; svg png html csv json txt md scad stl obj)")
        b = data if isinstance(data, (bytes, bytearray)) else str(data).encode("utf-8")
        if len(b) > %d or _t[0] + len(b) > %d or _n[0] >= %d: raise ValueError("emit limits: %d files, %d KB each, %d KB in all")
        _n[0] += 1; _t[0] += len(b)
        with _open(os.path.join(os.getcwd(), name), "wb") as f: f.write(b)
    return emit
emit = _mk(); del _mk
"""

def _prelude():
    return PRELUDE % (FILE_NAME, MAX_FILE, MAX_TOTAL, MAX_FILES, MAX_FILES, MAX_FILE // 1000, MAX_TOTAL // 1000)

def run_files(code, stdin="", timeout=40):
    """Run an already-checked script. Returns (ok, output, files) where files is {name: bytes} made with emit()."""
    why = check(code)
    if why: return False, "refused: " + why, {}
    cmd = [sys.executable, "-I", "-S", "-c", _prelude() + code]
    if UNSHARE: cmd = [UNSHARE, "-rn"] + cmd
    files = {}
    with tempfile.TemporaryDirectory() as d:
        try:
            r = subprocess.run(cmd, input=stdin[:400000], capture_output=True, text=True, timeout=timeout, cwd=d, env={}, preexec_fn=_limits)
        except subprocess.TimeoutExpired: return False, "timed out after %ds" % timeout, {}
        except Exception as e: return False, "could not run: %s" % e, {}
        for fn in sorted(os.listdir(d))[:MAX_FILES]:
            fp = os.path.join(d, fn)
            if re.match(FILE_NAME, fn) and os.path.isfile(fp) and os.path.getsize(fp) <= MAX_FILE:
                with open(fp, "rb") as f: files[fn] = f.read()
    out = (r.stdout or "")[:MAX_OUT]
    if r.returncode != 0: return False, ((r.stderr or "")[-1500:] or "exit %d" % r.returncode) + ("\n" + out if out else ""), files
    return True, out or "(no output)", files

def run(code, stdin="", timeout=40):
    """Run an already-checked script. Returns (ok, output)."""
    ok, out, _ = run_files(code, stdin, timeout)
    return ok, out
