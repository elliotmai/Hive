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

    def test_wants_persist_then_fade_instead_of_a_hard_drop(self):
        D = 86400
        m = mind.fresh(0); w = mind.add_want(m, "learn how swifts sleep in flight", "study", 0, p=40)
        self.assertEqual(w["p"], 40)
        self.assertIsNone(mind.add_want(m, "learn how swifts sleep in flight now", "study", 0))
        self.assertEqual(mind.prune_wants(m, 11 * D), [])        # no hard 10-day drop any more
        for day in range(1, 40): mind.rescore_daily(m, day * D)  # left alone it fades toward zero, slowly at first
        self.assertEqual(w["p"], 0); self.assertEqual(len(mind.prune_wants(m, 40 * D)), 1)
        for i in range(6): mind.add_want(m, " ".join(x + "z" * i for x in ("aaa", "bbb", "ccc")), "make", 41 * D, p=60)
        self.assertLessEqual(len(mind.acted(m)), mind.MAX_WANTS)

    def test_longing_progress_setback_fulfilled(self):
        D = 86400
        m = mind.fresh(0); w = mind.add_want(m, "build a bee hive camera", "make", 0, p=50)
        mind.rescore_daily(m, D); self.assertEqual(w["p"], 50 + mind.LONGING_PER_DAY)       # unmet: longing grows
        a = w["p"]; mind.touch_want(m, w["id"], D, "wired the sensor"); self.assertEqual(w["p"], a + mind.PROGRESS)
        b = w["p"]; mind.touch_want(m, w["id"], D, "", setback=True)
        self.assertAlmostEqual(b - w["p"], mind.PROGRESS * mind.SETBACK_WEIGHT)             # a setback weighs 1.6x
        mind.touch_want(m, w["id"], D, "it works", "done"); self.assertEqual((w["p"], w["status"]), (0, "done"))
        self.assertEqual(mind.snapshot(m, mind.mood(m, D), [], D)["wants"][0]["status"], "done")
        self.assertEqual(len(w["trail"]), 5)   # start, longing, progress, setback, got it
        self.assertEqual(w["trail"][-1]["why"], "got it")

    def test_someday_tier_and_pull_is_a_nudge(self):
        m = mind.fresh(0); lo = mind.add_want(m, "learn about moss growth in cold shade", "study", 0, p=10)
        self.assertEqual(mind.tier(lo), "someday"); self.assertEqual(mind.acted(m), [])
        base = mind.pulls(m, mind.mood(m, 0), {"study": True}, 0)["study"]
        hi = mind.add_want(m, "make a tide chart for the creek", "make", 0, p=90)
        self.assertIs(mind.strongest(m), hi)
        g = {"make": True, "study": True}
        p0 = mind.pulls(mind.fresh(0), mind.mood(mind.fresh(0), 0), g, 0)["make"]
        self.assertAlmostEqual(mind.pulls(m, mind.mood(m, 0), g, 0)["make"] - p0, 4 + 90 * 0.14, delta=1.5)
        self.assertEqual(mind.pulls(m, mind.mood(m, 0), {"study": True}, 0)["study"], base)   # a someday want adds nothing

    def test_nightly_rescore_is_clamped_and_logged_in_the_trail(self):
        m = mind.fresh(0); w = mind.add_want(m, "learn bee waggle dance", "study", 0, p=50)
        ch = mind.apply_rescore(m, [{"id": w["id"], "p": 99, "why": "it keeps coming back"}, {"id": "w99", "p": 5}], 100)
        self.assertEqual(w["p"], 50 + mind.MAX_NIGHT_MOVE); self.assertEqual(len(ch), 1)
        self.assertEqual(w["trail"][-1]["why"], "it keeps coming back")

    def test_conflicts_are_noted_only_between_real_wants(self):
        m = mind.fresh(0); a = mind.add_want(m, "learn bee waggle dance", "study", 0); b = mind.add_want(m, "build a tide chart", "make", 0)
        self.assertIsNotNone(mind.note_conflict(m, a["id"], b["id"], b["id"], "tides are due", 5))
        self.assertIsNone(mind.note_conflict(m, a["id"], "w9", a["id"], "x", 5)); self.assertEqual(len(m["conflicts"]), 1)

    def test_asks_never_repeat_and_follow_the_reply(self):
        m = mind.fresh(0)
        w = mind.add_ask(m, "a soil moisture probe for the garden", "do", "Could you buy a probe for me to read?", "a physical probe", 0, p=85)
        self.assertEqual(w["kind"], "ask"); self.assertEqual(mind.acted(m), [])           # an ask pulls no move
        self.assertIsNone(mind.add_ask(m, "a soil moisture probe for garden beds", "do", "again", "x", 0))
        self.assertIsNone(mind.add_ask(m, "x y z", "approve", "bad type", "", 0))
        self.assertIs(mind.alert_due(m, "", "2026-12-06"), w); self.assertIsNone(mind.alert_due(m, "2026-12-06", "2026-12-06"))
        mind.receive_reply(m, w["id"], "Ordered one, arrives Friday", False, 10)
        self.assertEqual((w["ask"]["status"], w["status"]), ("answered", "active")); self.assertEqual(mind.open_asks(m), [])
        self.assertIsNone(mind.add_ask(m, "a soil moisture probe for the garden", "do", "again", "x", 20))   # even after answered
        w2 = mind.add_ask(m, "run the notebook on the new laptop", "curious", "Can I try it on your laptop?", "your yes", 0)
        mind.receive_reply(m, w2["id"], "I did it.", True, 11)
        self.assertEqual((w2["status"], w2["ask"]["did"]), ("done", True)); self.assertIsNone(mind.receive_reply(m, w2["id"], "again", True, 12))

    def test_ask_rules_no_secrets_and_one_alert_a_day_above_80(self):
        m = mind.fresh(0)
        w = mind.add_ask(m, "an api key for the weather service", "do", "Please send me the API key", "a key", 0, p=70)
        self.assertIn("secure route", w["ask"]["ask"])
        self.assertIsNone(mind.alert_due(m, "", "d"))                                       # 70 is casual: no phone alert
        self.assertIs(mind.casual_ask(m), w)
        v = mind.add_ask(m, "console click for the domain", "do", "Click verify in the console", "a console click", 0, p=95)
        self.assertIs(mind.alert_due(m, "", "d"), v); v["ask"]["alerted"] = 1; self.assertIsNone(mind.alert_due(m, "", "d"))
        self.assertEqual(len(mind.open_asks(m)), 2); self.assertIs(mind.open_asks(m)[0], v)  # strongest on top

    def test_snapshot_shows_percent_trail_shelf_and_asks(self):
        m = mind.fresh(0); w = mind.add_want(m, "build a bee hive camera", "make", 0, p=70); mind.add_ask(m, "a probe for soil", "do", "a probe?", "a probe", 0, p=60)
        g = mind.add_want(m, "learn the tide tables", "study", 0, p=30); mind.touch_want(m, g["id"], 5, "learned them", "done")
        sn = mind.snapshot(m, mind.mood(m, 10), [], 10)
        self.assertEqual([x["p"] for x in sn["wants"] if x["status"] == "active"], [70, 60])
        self.assertTrue(any(x["status"] == "done" and x["closed"] == 5 for x in sn["wants"]))
        self.assertEqual(next(x for x in sn["wants"] if x["kind"] == "ask")["ask"]["status"], "open")
        self.assertTrue(sn["wants"][0]["trail"])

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

    def test_module_walks_are_refused(self):
        for bad in ("import random\nrandom._os", "import io\nio.open('/etc/passwd')", "import dataclasses\ndataclasses.sys.modules", "import json\njson.decoder.re.enum.sys"):
            self.assertFalse(sandbox.run(bad)[0], bad)
    def test_emit_collects_files_and_refuses_bad_names(self):
        ok, out, files = sandbox.run_files('import struct, zlib\nemit("a-1.svg", "<svg/>")\nemit("b.png", b"\\x89PNG")\nprint("hi")')
        self.assertTrue(ok); self.assertEqual(out, "hi\n"); self.assertEqual(files, {"a-1.svg": b"<svg/>", "b.png": b"\x89PNG"})
        for bad in ('emit("../x.svg","a")', 'emit("a.exe","a")', 'emit("a.svg","x"*100000)'):
            self.assertFalse(sandbox.run_files(bad)[0], bad)
        ok, out, files = sandbox.run_files('emit("NN_spacing.csv", "a,b")')
        self.assertTrue(ok, out); self.assertEqual(list(files), ["nn-spacing.csv"])
        self.assertEqual(sandbox.script_name("BCF-cabrera spacing"), "bcf_cabrera_spacing")
        self.assertFalse(sandbox.run_files("for i in range(7): emit('f%d.txt' % i, 'x')")[0])
        self.assertFalse(sandbox.run_files("emit.__closure__")[0])
    def test_bigger_limits(self):
        self.assertTrue(sandbox.run("s = 0\nfor i in range(3000000): s += i\nprint(s)")[0])
        self.assertTrue(sandbox.run("x = [0] * 20000000\nprint(len(x))")[0])

class Eyes(unittest.TestCase):
    def test_data_hosts(self):
        self.assertTrue(senses.data_host_ok("https://en.wikipedia.org/w/api.php?x=1"))
        for bad in ("http://en.wikipedia.org/", "https://evil.example.com/", "https://en.wikipedia.org.evil.com/", "https://127.0.0.1/", "https://en.wikipedia.org:8443/"):
            self.assertFalse(senses.data_host_ok(bad), bad)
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
            if tc == "rescore": return {"content": [{"type": "tool_use", "id": "6", "name": "rescore", "input": {"wants": [{"id": "w1", "p": 80, "why": "it keeps pulling me"}], "conflicts": [{"a": "w1", "b": "w2", "chose": "w1", "why": "the page is nearly done"}]}}], "usage": u}
            if tc == "sort_day": return {"content": [{"type": "tool_use", "id": "5", "name": "sort_day", "input": {"summary": "A calm day.", "keep": [{"text": "Swifts can sleep in flight", "kind": "fact", "weight": 2}], "wants": []}}], "usage": u}
            msgs = body["messages"]
            if len(msgs) == 1: return {"content": [{"type": "tool_use", "id": "2", "name": "save_file", "input": {"path": "notes/swift.md", "content": "swifts", "message": "swifts"}}], "usage": u, "stop_reason": "tool_use"}
            return {"content": [{"type": "text", "text": "done"}], "usage": u, "stop_reason": "end_turn"}
        d.post = fake_post
        def fake_brain(name, args=None):
            self.brainlog.append((name, args)); return "Saved notes/swift.md" if name == "wren_commit" else "ok"
        d.brain = fake_brain; self.replies = "[]"
        def fake_brain2(name, args=None):
            if name == "wren_replies": self.brainlog.append((name, args)); return self.replies
            return fake_brain(name, args)
        d.brain = fake_brain2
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

    def test_new_want_with_percent_and_ask_then_alert_once_a_day(self):
        now = 1_800_000_000.0; m = mind.ensure(self.s["mind"], now)
        d.new_want_and_ask(m, {"text": "learn how swifts sleep on the wing", "kind": "study", "p": 72},
                           {"text": "a garden soil probe", "type": "do", "ask": "Could you plug the probe in?", "blocked_on": "a physical probe", "p": 91}, now)
        self.assertEqual(sorted(w["p"] for w in m["wants"]), [72, 91])
        d.send_alerts(self.s, m, now)
        al = [a for n, a in self.brainlog if n == "wren_alert"]
        self.assertEqual(len(al), 1); self.assertIn("91%", al[0]["title"]); self.assertIn("plug the probe in", al[0]["body"])
        d.new_want_and_ask(m, None, {"text": "open the console and verify the domain", "type": "do", "ask": "Click verify.", "blocked_on": "a console click", "p": 95}, now)
        d.send_alerts(self.s, m, now + 60)
        self.assertEqual(len([1 for n, _ in self.brainlog if n == "wren_alert"]), 1)       # at most one a day
        kinds = [json.loads(l)["kind"] for l in open(os.environ["ACTIVITY_FILE"])]
        self.assertIn("ask", kinds)

    def test_replies_close_the_ask_and_are_read_once(self):
        now = 1_800_000_000.0; m = mind.ensure(self.s["mind"], now)
        d.new_want_and_ask(m, None, {"text": "a garden soil probe", "type": "do", "ask": "Could you plug the probe in?", "blocked_on": "a probe", "p": 60}, now)
        wid = m["wants"][0]["id"]
        self.replies = json.dumps([{"at": "2027-01-16T08:00:00Z", "ref": wid, "text": "I did it.", "did": True}])
        d.poll_replies(self.s, m, now)
        self.assertEqual(m["wants"][0]["status"], "done"); self.assertTrue(m["wants"][0]["ask"]["did"])
        self.assertGreater(self.s["replies_seen"], 1_800_000_000)
        self.assertEqual(d.mind.open_asks(m), [])
        n = len([1 for k, _ in self.brainlog if k == "wren_replies"]); d.poll_replies(self.s, m, now + 10)
        self.assertEqual(len([1 for k, _ in self.brainlog if k == "wren_replies"]), n)  # at most every five minutes

    def test_sleep_rescores_wants_with_reasons_and_conflicts(self):
        now = 1_800_000_000.0; m = mind.ensure(self.s["mind"], now)
        a = mind.add_want(m, "learn how swifts sleep on the wing", "study", now, p=50); b = mind.add_want(m, "build a tide chart for the creek", "make", now, p=40)
        d.do_sleep(self.s, now)
        self.assertEqual(a["p"], 70)                                   # clamped to 20 from 50
        self.assertEqual(a["trail"][-1]["why"], "it keeps pulling me"); self.assertEqual(m["conflicts"][-1]["chose"], "w1")
        self.assertTrue(any((c.get("tool_choice") or {}).get("name") == "rescore" and "opus" in c["model"] for c in self.calls))
        lines = [json.loads(l) for l in open(os.environ["ACTIVITY_FILE"])]
        self.assertTrue(any(e["kind"] == "want" and "50% to 70%" in e["text"] for e in lines))

if __name__ == "__main__": unittest.main()

class StalledWants(unittest.TestCase):
    def setUp(self):
        self.now = 1_000_000.0; self.m = mind.ensure(mind.fresh(self.now), self.now)
        self.w = mind.add_want(self.m, "Find whether any cicada prime cycle model was checked against field data", "study", self.now, p=60)

    def test_handoff_is_not_progress(self):
        mind.touch_want(self.m, self.w["id"], self.now, "handed off", progress=0)
        self.assertEqual(self.w["p"], 60)

    def test_dry_studies_fade_then_park(self):
        for i in range(3): mind.study_result(self.m, self.w["id"], False, self.now + i)
        self.assertTrue(self.w["parked"]); self.assertLess(self.w["p"], 60 - 2 * mind.DRY_FADE)
        self.assertEqual(mind.acted(self.m), [])
        self.assertEqual(mind.pulls(self.m, mind.mood(self.m, self.now), {"study": True}, self.now)["study"] <= 100, True)
        self.assertEqual(mind.snapshot(self.m, mind.mood(self.m, self.now), [], self.now)["wants"][0]["tier"], "parked")

    def test_parked_want_returns_after_rest(self):
        for i in range(3): mind.study_result(self.m, self.w["id"], False, self.now)
        mind.tick(self.m, self.now + 10 * 3600); self.assertTrue(self.w["parked"])
        mind.tick(self.m, self.now + 49 * 3600); self.assertFalse(self.w["parked"]); self.assertEqual(self.w["dry"], 2)
        mind.study_result(self.m, self.w["id"], False, self.now + 50 * 3600); self.assertTrue(self.w["parked"])   # one more empty study parks it again

    def test_new_finding_resets(self):
        mind.study_result(self.m, self.w["id"], False, self.now); mind.study_result(self.m, self.w["id"], True, self.now + 1, "found it")
        self.assertEqual(self.w["dry"], 0); self.assertGreater(self.w["p"], 60 - mind.DRY_FADE)

    def test_dry_want_does_not_grow_overnight(self):
        mind.study_result(self.m, self.w["id"], False, self.now); p = self.w["p"]
        self.w["touched"] = self.now; self.w["scored"] = self.now - 86400
        mind.rescore_daily(self.m, self.now + 3600)
        self.assertLessEqual(self.w["p"], p)

    def test_want_for(self):
        self.assertIs(mind.want_for(self.m, "x", "want:" + self.w["id"]), self.w)
        self.assertIs(mind.want_for(self.m, "Was any cicada prime cycle model checked against field data?"), self.w)
        self.assertIsNone(mind.want_for(self.m, "How do anglerfish glow?"))

    def test_calm_wants(self):
        self.w["p"] = 100.0
        self.assertEqual(mind.calm_wants(self.m, self.now), [self.w]); self.assertEqual(self.w["p"], 70.0)
