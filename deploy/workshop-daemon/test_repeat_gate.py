"""The study path end to end with the network faked: a reworded question is stopped, a handoff is not progress, an empty study fades and parks the want,
a finding moves it, and the repeat measure is written."""
import os, sys, tempfile, time, unittest, json
os.environ.update(ANTHROPIC_API_KEY="x", MUSTER_BRAIN_KEY="y", FACT_DIR=tempfile.mkdtemp(), ACTIVITY_FILE=os.path.join(tempfile.mkdtemp(), "a.jsonl"))
sys.path.insert(0, os.path.dirname(__file__))
import daemon as d, mind, questions

Q1 = "Which published periodical-cicada emergence records have been compared against a prime-cycle overlap model using field counts?"
Q2 = "Which field-count papers for periodical cicada emergence records compare a prime-cycle overlap model against counts?"
Q3 = "How did anglerfish evolve their glowing lures in the deep sea?"

class Gate(unittest.TestCase):
    def setUp(self):
        self.logs, self.facts, self.subs = [], {}, []
        d.log_entry = lambda kind, text, cost=None, ref=None: self.logs.append((kind, text))
        d.t_write = lambda subj, title, body: self.facts.__setitem__(subj, body)
        d.save = lambda s: None
        d.mind_pull = None
        d.known_digest = lambda: ""; d.cooling_text = lambda s, now: ""; d.cooling_left = lambda s, root, now: 0
        d.topic_of_question = lambda q: ""; d.already_covered = lambda q: False
        d.speak = lambda *a, **k: None; d.origin_of = lambda m, c: "want:w1"
        d.submit_study = lambda s, q, origin=None, why="": (d.record_question(s, q, "b%d" % len(self.subs), "w1"), self.subs.append(q))
        self.now = time.time()
        self.s = {"mind": mind.ensure(mind.fresh(self.now), self.now), "spend": 0.0, "batches": [], "questions": [], "graph": None}
        self.w = mind.add_want(self.s["mind"], "Find whether cicada prime-cycle models were checked against field counts", "study", self.now, p=60)
        self.s["mind"]["needs"]["curiosity"] = 0

    def run_cycle(self, proposals):
        it = iter(proposals)
        d.decide = lambda *a, **k: {"move": "study", "focus": next(it), "why": "w", "want_id": "w1"}
        d.G = lambda s: None
        return d.cycle(self.s, "", self.now)

    def test_reworded_question_is_stopped_and_new_one_goes_through(self):
        self.s["questions"].append({"at": self.now - 3600, "q": Q1, "out": "nothing", "id": "b0", "want": "w1"})
        move, _ = self.run_cycle([Q2, Q3])
        self.assertEqual(move, "study"); self.assertEqual(self.subs, [Q3])
        self.assertTrue(any("did not ask it again" in t for k, t in self.logs))

    def test_all_repeats_means_rest(self):
        self.s["questions"].append({"at": self.now - 3600, "q": Q1, "out": "nothing", "id": "b0", "want": "w1"})
        move, _ = self.run_cycle([Q2, Q2, Q2])
        self.assertEqual(move, "rest"); self.assertEqual(self.subs, [])

    def test_handoff_does_not_raise_want_but_empty_study_parks_it(self):
        move, _ = self.run_cycle([Q1]); self.assertEqual(move, "study")
        self.assertEqual(self.w["p"], 60)
        for i in range(3): d.study_outcome(self.s, {"q": Q1, "from": "want:w1"}, False)
        self.assertTrue(self.w["parked"])
        self.assertTrue(any("parked" in t for k, t in self.logs))

    def test_finding_moves_want_and_report_is_written(self):
        d.study_outcome(self.s, {"q": Q1, "from": "want:w1"}, True, "found a Brood X count")
        self.assertGreater(self.w["p"], 60)
        self.s["questions"] = [{"at": self.now - 100, "q": Q1, "out": "new", "id": "b1", "want": "w1"}]
        d.write_repeats(self.s, self.now, True)
        r = json.loads(self.facts["claude.repeats"]); self.assertEqual(r["asked"], 1); self.assertIn("line", r)

if __name__ == "__main__": unittest.main()
