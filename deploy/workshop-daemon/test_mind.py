"""Run: python3 deploy/workshop-daemon/test_mind.py   (no network; Brain and the model are faked)"""
import os, sys, tempfile, unittest, json
tmp = tempfile.mkdtemp()
os.environ.update(ANTHROPIC_API_KEY="x", MUSTER_BRAIN_KEY="y", FACT_DIR=tmp + "/f", ACTIVITY_FILE=tmp + "/a.jsonl", SCRIPT_DIR=tmp + "/sc", STATE_FILE=tmp + "/st.json")
sys.path.insert(0, os.path.dirname(__file__))
import mind, sandbox, senses
import daemon as d
H = 3600.0
W = 'zebra lemon quartz river maple falcon ember cobalt violet glacier harbor tundra mosaic nectar orchid pepper saddle timber walnut yonder anchor basalt'.split()

class Mind(unittest.TestCase):
    def test_needs_drain_and_refill(self):
        m = mind.fresh(0); mind.tick(m, 4 * H)
        self.assertAlmostEqual(m["needs"]["curiosity"], 50); self.assertGreater(m["needs"]["quiet"], 70)
        mind.apply_move(m, "study", True, 4 * H); self.assertAlmostEqual(m["needs"]["curiosity"], 90)

    def test_setbacks_weigh_more_and_last_longer(self):
        a = mind.fresh(0); b = mind.fresh(0)
        for m in (a, b): m["needs"] = {n: 50 for n in mind.NEEDS}
        mind.event(a, 0, 10); mind.event(b, 0, -10)
        self.assertGreater(abs(mind.mood(b, 0)["valence"]), abs(mind.mood(a, 0)["valence"]))
        self.assertGreater(abs(mind.mood(b, 6 * H)["valence"]), abs(mind.mood(a, 6 * H)["valence"]))

    def test_mood_two_axes_and_words(self):
        self.assertEqual(mind.mood_word(40, 10), "content"); self.assertEqual(mind.mood_word(-40, 90), "rattled")

    def test_pulls_follow_needs_and_close_gates(self):
        m = mind.fresh(0); m["needs"].update(curiosity=5, making=90, rest=90, quiet=90, company=90)
        sc = mind.pulls(m, mind.mood(m, 0), {"study": True, "make": True, "post": True, "message": False}, 0)
        self.assertEqual(max(sc, key=sc.get), "study"); self.assertNotIn("message", sc); self.assertIn("rest", sc)
        sc = mind.pulls(m, mind.mood(m, 0), {"study": False, "make": True}, 0); self.assertNotIn("study", sc)

    def test_repeat_guard(self):
        m = mind.fresh(0); mind.remember_move(m, "study", "how do honeybees decide on a new nest site", True, 0)
        self.assertTrue(mind.is_repeat(m, "study", "how honeybees decide on a nest site", 1))
        self.assertFalse(mind.is_repeat(m, "study", "why is the sea salty", 1)); self.assertFalse(mind.is_repeat(m, "rest", "", 1))
        self.assertFalse(mind.is_repeat(m, "make", "how do honeybees decide on a new nest site", 1))

    def test_boredom_lowers_a_move_i_keep_doing(self):
        m = mind.fresh(0)
        for _ in range(3): mind.remember_move(m, "make", f"thing {_}", True, 0)
        base = mind.fresh(0)
        g = {"make": True, "study": True, "post": True}
        self.assertLess(mind.pulls(m, mind.mood(m, 0), g, 0)["make"], mind.pulls(base, mind.mood(base, 0), g, 0)["make"])

    def test_wants_persist_then_drop_when_stale(self):
        m = mind.fresh(0); w = mind.add_want(m, "learn how swifts sleep in flight", "study", 0)
        self.assertIsNone(mind.add_want(m, "learn how swifts sleep in flight now", "study", 0))
        self.assertEqual(mind.prune_wants(m, 9 * 86400), []); self.assertEqual(len(mind.prune_wants(m, 11 * 86400)), 1)
        for i in range(6): mind.add_want(m, " ".join(w + "z" * i for w in ("aaa", "bbb", "ccc")), "make", 12 * 86400)
        self.assertLessEqual(len([x for x in m["wants"] if x["status"] == "active"]), mind.MAX_WANTS)

    def test_long_memory_is_bounded_and_keeps_setbacks(self):
        m = mind.fresh(0)
        mind.merge_long(m, [{"text": "I lost a notebook once when I wrote it blind", "kind": "setback", "weight": 2}], [], 0)
        mind.merge_long(m, [{"text": "fact " + W[i] + " " + W[i + 1], "kind": "fact", "weight": 1} for i in range(1, 21)], [], 86400)
        self.assertEqual(len(m["long"]), mind.MAX_LONG); self.assertTrue(any(s["kind"] == "setback" for s in m["long"]))

    def test_sleep_due_once_a_day(self):
        m = mind.fresh(0); self.assertFalse(mind.sleep_due(m, "2026-12-05", 2)); self.assertTrue(mind.sleep_due(m, "2026-12-05", 3))
        m["slept"] = "2026-12-05"; self.assertFalse(mind.sleep_due(m, "2026-12-05", 9))

class Sand(unittest.TestCase):
    def test_runs_and_refuses(self):
        self.assertEqual(sandbox.run("import json\nprint(sum(json.loads(input())))", "[1,2]"), (True, "3\n"))
        for bad in ("import os", "import socket", "open('/etc/passwd')", "print(().__class__)", "eval('1')", "from os import path"):
            self.assertFalse(sandbox.run(bad)[0], bad)
        self.assertFalse(sandbox.run("while True: pass", timeout=2)[0])
    def test_env_is_empty(self):
        os.environ["SECRET_X"] = "1"; self.assertEqual(sandbox.run("print(1)")[1], "1\n")

class Eyes(unittest.TestCase):
    def test_hosts(self):
        self.assertTrue(senses.host_ok("https://upload.wikimedia.org/a.png"))
        for bad in ("http://upload.wikimedia.org/a.png", "https://evil.com/a.png", "https://127.0.0.1/a.png", "https://upload.wikimedia.org.evil.com/a.png", "https://u:p@upload.wikimedia.org/a.png"):
            self.assertFalse(senses.host_ok(bad), bad)
    def test_magic_bytes(self):
        self.assertEqual(senses.kind(b"\x89PNG\r\n\x1a\nxxxx"), "image/png"); self.assertEqual(senses.kind(b"<html>"), "")

class Cycle(unittest.TestCase):
    """A whole cycle with a fake model that picks 'make', saves a file, then speaks."""
    def setUp(self):
        self.calls = []; self.brainlog = []
        def fake_post(url, body, headers, timeout=120):
            self.calls.append(body)
            tc = (body.get("tool_choice") or {}).get("name")
            u = {"input_tokens": 100, "output_tokens": 20}
            if tc == "choose": return {"content": [{"type": "tool_use", "id": "1", "name": "choose", "input": {"move": "make", "focus": "a tiny page about swift flight", "why": "I lack making"}}], "usage": u}
            if tc == "speak": return {"content": [{"type": "tool_use", "id": "3", "name": "speak", "input": {"thought": "I wrote a small page about swifts.", "new_want": {"text": "learn how swifts sleep on the wing", "kind": "study"}}}], "usage": u}
            if tc == "sort_day": return {"content": [{"type": "tool_use", "id": "5", "name": "sort_day", "input": {"summary": "A calm day.", "keep": [{"text": "Swifts can sleep in flight", "kind": "fact", "weight": 2}], "wants": []}}], "usage": u}
            msgs = body["messages"]
            if len(msgs) == 1: return {"content": [{"type": "tool_use", "id": "2", "name": "save_file", "input": {"path": "notes/swift.md", "content": "swifts", "message": "swifts"}}], "usage": u, "stop_reason": "tool_use"}
            return {"content": [{"type": "text", "text": "done"}], "usage": u, "stop_reason": "end_turn"}
        d.post = fake_post
        def fake_brain(name, args=None):
            self.brainlog.append((name, args)); return "Saved notes/swift.md" if name == "wren_commit" else "ok"
        d.brain = fake_brain
        self.s = d.load(); self.s["mind"] = {}; d.CUR["s"] = self.s
    def test_make_cycle(self):
        now = 1_800_000_000.0
        m = mind.ensure(self.s["mind"], now); m["needs"]["making"] = 3
        move, pause = d.cycle(self.s, "", now)
        self.assertEqual(move, "make"); self.assertTrue(m["hist"][-1]["ok"]); self.assertGreater(m["needs"]["making"], 40)
        self.assertTrue(any(n == "wren_commit" for n, _ in self.brainlog)); self.assertEqual(len(m["wants"]), 1)
        kinds = [json.loads(l)["kind"] for l in open(os.environ["ACTIVITY_FILE"])]
        self.assertIn("decision", kinds); self.assertIn("thought", kinds)
        # decide's tool list is the same every time, so prompt caching holds
        self.assertEqual(len([c for c in self.calls if (c.get("tool_choice") or {}).get("name") == "choose"]), 1)
    def test_repeat_forces_rest(self):
        now = 1_800_000_000.0; m = mind.ensure(self.s["mind"], now); m["needs"]["making"] = 3
        mind.remember_move(m, "make", "a tiny page about swift flight", True, now - 60)
        move, pause = d.cycle(self.s, "", now)
        self.assertEqual(move, "rest"); self.assertGreater(pause, 0)
    def test_sleep(self):
        now = 1_800_000_000.0; m = mind.ensure(self.s["mind"], now)
        d.do_sleep(self.s, now); self.assertEqual(m["slept"], d.datetime.datetime.now(d.TZ).date().isoformat())
        self.assertEqual(m["long"][0]["text"], "Swifts can sleep in flight"); self.assertEqual(m["needs"]["rest"], 100)

if __name__ == "__main__": unittest.main()
