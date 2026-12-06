"""Run: python3 deploy/workshop-daemon/test_graph.py   (no network; Brain and the model are faked)"""
import os, sys, tempfile, unittest, json
tmp = tempfile.mkdtemp()
os.environ.update(ANTHROPIC_API_KEY="x", MUSTER_BRAIN_KEY="y", FACT_DIR=tmp + "/f", ACTIVITY_FILE=tmp + "/a.jsonl", SCRIPT_DIR=tmp + "/sc", STATE_FILE=tmp + "/st.json")
sys.path.insert(0, os.path.dirname(__file__))
import graph, mind
import daemon as d
NOW = 1_800_000_000.0


class Graph(unittest.TestCase):
    def test_an_edge_needs_real_names_a_reason_and_is_never_a_loop(self):
        g = graph.fresh()
        self.assertIsNotNone(graph.add_edge(g, "interest:bees", "want:w1", "Watching them made me want to build a camera.", "led_to", NOW))
        self.assertIsNone(graph.add_edge(g, "interest:bees", "interest:bees", "x", "led_to", NOW))
        self.assertIsNone(graph.add_edge(g, "bees", "want:w1", "x", "led_to", NOW))          # not a node name
        self.assertIsNone(graph.add_edge(g, "interest:bees", "want:w2", "", "led_to", NOW))   # no reason
        self.assertIsNone(graph.add_edge(g, "interest:bees", "want:w2", "x", "bogus", NOW))   # unknown kind
        self.assertEqual(len(g["edges"]), 1)

    def test_a_repeat_keeps_the_longer_reason_and_a_long_reason_is_not_cut_short(self):
        g = graph.fresh(); why = "Because " + "it mattered. " * 40
        graph.add_edge(g, "interest:a", "note:a:2026-12-05", "short", "led_to", NOW)
        graph.add_edge(g, "interest:a", "note:a:2026-12-05", why, "led_to", NOW + 5)
        self.assertEqual(len(g["edges"]), 1); self.assertEqual(g["edges"][0]["why"], " ".join(why.split()))

    def test_moods_only_on_change_or_after_a_while_and_shards_round_trip(self):
        g = graph.fresh()
        self.assertIsNotNone(graph.add_mood(g, "even", 3, 40, "quiet day", NOW))
        self.assertIsNone(graph.add_mood(g, "even", 4, 41, "", NOW + 60))
        self.assertIsNotNone(graph.add_mood(g, "bright", 40, 30, "a study landed", NOW + 120))
        graph.add_edge(g, "mood:%d" % round(NOW), "want:w1", "mood led here", "led_to", NOW + 200)
        parts = graph.shards(g); back = graph.fresh()
        for sh in parts.values(): graph.merge(back, json.loads(json.dumps(sh)))
        graph.merge(back, parts[graph.month_of(NOW)])   # twice is harmless
        self.assertEqual((len(back["edges"]), len(back["moods"])), (1, 2))


class Daemon(unittest.TestCase):
    def setUp(self):
        self.sent = []
        d.brain = lambda name, args=None: (self.sent.append((name, args)) or "ok")
        self.s = d.load(); self.s["graph"] = graph.fresh(); d.CUR.update(s=self.s, m=mind.ensure(self.s["mind"], NOW))
        self.m = d.CUR["m"]

    def test_only_things_i_really_have_can_be_linked(self):
        mind.add_want(self.m, "learn how swifts sleep", "study", NOW, p=60)
        d.save_local("claude.interest.swifts", "level: 10", "Swifts")
        self.assertTrue(d.ref_ok(self.m, "want:w1")); self.assertTrue(d.ref_ok(self.m, "interest:swifts"))
        self.assertFalse(d.ref_ok(self.m, "want:w9")); self.assertFalse(d.ref_ok(self.m, "interest:nope")); self.assertFalse(d.ref_ok(self.m, "garbage"))
        self.assertIsNone(d.link_from(self.m, "want:w9", "want:w1", "x", "led_to", NOW))
        self.assertIsNotNone(d.link_from(self.m, "interest:swifts", "want:w1", "Reading about swifts raised it.", "led_to", NOW))

    def test_a_new_want_keeps_its_reason_and_its_link(self):
        d.save_local("claude.interest.swifts", "level: 10", "Swifts")
        d.new_want_and_ask(self.m, {"text": "learn how swifts sleep in flight", "kind": "study", "p": 70, "why": "I read they can stay up for months and I cannot picture it.", "from_node": "interest:swifts"}, None, NOW)
        w = self.m["wants"][0]
        self.assertIn("cannot picture it", w["why"])
        self.assertEqual([(e["a"], e["b"]) for e in self.s["graph"]["edges"]], [("interest:swifts", "want:w1")])
        self.assertEqual(mind.snapshot(self.m, mind.mood(self.m, NOW), [], NOW)["wants"][0]["why"], w["why"])

    def test_a_finished_study_links_what_led_to_it_and_what_it_connects(self):
        d.save_local("claude.interest.cicadas", "level: 40", "Cicadas"); d.save_local("claude.interest.primes", "level: 20", "Primes")
        mind.add_want(self.m, "check prime cycles", "study", NOW)
        b = {"from": "want:w1", "why": "I wanted to know if primes protect them."}
        d.record_study_links(self.s, b, "cicadas", "2026-12-05", "primes | the 13 and 17 year cycles are prime\nnone | x", "Prime cycles may avoid predators.", "NONE")
        got = {(e["a"], e["b"], e["kind"]) for e in self.s["graph"]["edges"]}
        self.assertIn(("want:w1", "note:cicadas:2026-12-05", "led_to"), got)
        self.assertIn(("note:cicadas:2026-12-05", "interest:primes", "connects"), got)
        self.assertEqual(self.s["last_node"], "note:cicadas:2026-12-05")

    def test_graph_months_are_saved_whole(self):
        d.link(self.s, "interest:a", "interest:b", "x" * 1500, "connects", NOW)
        d.write_graph(self.s)
        name, args = self.sent[-1]
        sub = args["knowledge"][0]
        self.assertTrue(sub["subject"].startswith("claude.graph.")); self.assertGreater(len(sub["body"]), 1500)
        self.assertEqual(self.s["graph_dirty"], [])

    def test_reasons_wanted_for_missing_stale_and_sleep(self):
        w = mind.add_want(self.m, "build a bee camera", "make", NOW, p=50)
        ids = [i for i, _ in d.reasons_wanted(self.s, self.m, NOW)]
        self.assertIn("want:w1", ids); self.assertIn("mood", ids); self.assertIn("need:curiosity", ids)
        d.apply_reasons(self.s, self.m, {"want:w1": "I want to see inside the hive.", "mood": "Steady after a calm day.", "need:rest": "I am rested."}, NOW)
        self.assertEqual(w["why"], "I want to see inside the hive."); self.assertEqual(self.m["why"]["needs"]["rest"], "I am rested.")
        ids = [i for i, _ in d.reasons_wanted(self.s, self.m, NOW + 60)]
        self.assertNotIn("want:w1", ids); self.assertNotIn("mood", ids)
        w["p"] = 90   # moved a lot: a fresh reason
        self.assertIn("want:w1", [i for i, _ in d.reasons_wanted(self.s, self.m, NOW + 60)])
        self.assertIn("want:w1", [i for i, _ in d.reasons_wanted(self.s, self.m, NOW + 60, everything=True)])

    def test_nothing_is_cut_at_the_old_limits(self):
        long = "A whole sentence that stays. " * 1500   # about 43,000 characters
        d.t_write_fact({"subject": "claude.journal.2026-12-05", "title": "J", "body": long})
        self.assertEqual(d.sent_len(self.sent) if hasattr(d, "sent_len") else len(self.sent[-1][1]["knowledge"][0]["body"]), len(long))
        d.log_entry("thought", "x" * 6000)
        self.assertEqual(len(d.PENDING[-1]["text"]) if d.PENDING else 6000, 6000)
        w = mind.add_want(self.m, "w " * 200, "study", NOW)
        self.assertGreater(len(w["text"]), 300)
        mind.touch_want(self.m, w["id"], NOW, "n" * 900)
        self.assertEqual(len(w["notes"][-1]["n"]), 900)

    def test_repair_rebuilds_a_cut_journal_from_the_log(self):
        subj = "claude.journal.2026-12-05"
        d.save_local(subj, "x" * 20000)
        with open(os.environ["ACTIVITY_FILE"], "w") as f:
            for i in range(3): f.write(json.dumps({"kind": "journal", "ref": subj, "at": "2026-12-05T1%d:00:00.000000Z" % i, "text": "0%d:00 entry %d " % (i, i) + "word " * 3000}) + "\n")
        self.s.pop("repair_v", None); d.repair_clipped(self.s)
        body = d.read_full(subj)
        self.assertGreater(len(body), 20000); self.assertIn("entry 2", body); self.assertEqual(self.s["repair_v"], 1)


if __name__ == "__main__": unittest.main()
