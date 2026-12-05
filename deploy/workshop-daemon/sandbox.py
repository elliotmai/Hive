"""A small, locked-down place for Wren's own chore scripts (Python, standard library only).

Layers: (1) a static check refuses anything but a short list of harmless modules and a few dangerous names;
(2) the script runs in a separate `python3 -I -S` process with an empty environment, an empty temp directory,
CPU, memory, file-size and process limits and a wall-clock timeout; (3) where `unshare -n` works it also has no
network. Scripts get their data only on stdin (the daemon prepares it) and answer on stdout (cut at 6 KB).
"""
import ast, os, re, resource, shutil, subprocess, sys, tempfile

ALLOWED = {"math", "json", "re", "statistics", "datetime", "collections", "itertools", "textwrap", "string", "random",
           "fractions", "decimal", "csv", "io", "functools", "heapq", "bisect", "calendar", "time", "unicodedata", "operator"}
BANNED_NAMES = {"open", "exec", "eval", "compile", "__import__", "globals", "locals", "vars", "getattr", "setattr", "delattr",
                "breakpoint", "memoryview", "help", "exit", "quit", "input_file", "dir"}
MAX_CODE = 8000
NAME = re.compile(r"^[a-z][a-z0-9_]{1,40}$")

def check(code):
    """Returns '' when the script is acceptable, else the reason it is refused."""
    if len(code) > MAX_CODE: return "script too long (8 KB at most)"
    try: tree = ast.parse(code)
    except SyntaxError as e: return f"syntax error: {e.msg} on line {e.lineno}"
    for n in ast.walk(tree):
        if isinstance(n, ast.Import):
            for a in n.names:
                if a.name.split(".")[0] not in ALLOWED: return f"import {a.name} is not allowed (allowed: {', '.join(sorted(ALLOWED))})"
        elif isinstance(n, ast.ImportFrom):
            if (n.module or "").split(".")[0] not in ALLOWED or n.level: return f"import from {n.module} is not allowed"
        elif isinstance(n, ast.Name) and (n.id in BANNED_NAMES or (n.id.startswith("__") and n.id != "__name__")): return f"the name {n.id} is not allowed"
        elif isinstance(n, ast.Attribute) and n.attr.startswith("__"): return f"the attribute {n.attr} is not allowed"
    return ""

def _limits():
    resource.setrlimit(resource.RLIMIT_CPU, (5, 5))
    resource.setrlimit(resource.RLIMIT_AS, (256 << 20, 256 << 20))
    resource.setrlimit(resource.RLIMIT_FSIZE, (1 << 20, 1 << 20))
    resource.setrlimit(resource.RLIMIT_NOFILE, (16, 16))
    if not UNSHARE: resource.setrlimit(resource.RLIMIT_NPROC, (0, 0))
    os.setsid()

def _unshare_ok():
    u = shutil.which("unshare")
    if not u: return None
    try: return u if subprocess.run([u, "-rn", "true"], capture_output=True, timeout=5).returncode == 0 else None
    except Exception: return None
UNSHARE = _unshare_ok()

def run(code, stdin="", timeout=8):
    """Run an already-checked script. Returns (ok, output)."""
    why = check(code)
    if why: return False, "refused: " + why
    cmd = [sys.executable, "-I", "-S", "-c", code]
    if UNSHARE: cmd = [UNSHARE, "-rn"] + cmd
    with tempfile.TemporaryDirectory() as d:
        try:
            r = subprocess.run(cmd, input=stdin[:200000], capture_output=True, text=True, timeout=timeout, cwd=d, env={}, preexec_fn=_limits)
        except subprocess.TimeoutExpired: return False, "timed out after %ds" % timeout
        except Exception as e: return False, "could not run: %s" % e
    out = (r.stdout or "")[:6000]
    if r.returncode != 0: return False, ((r.stderr or "")[-800:] or "exit %d" % r.returncode) + ("\n" + out if out else "")
    return True, out or "(no output)"
