"""Run: python3 deploy/workshop-daemon/test_facts.py   (no network; Brain is faked)"""
import os, sys, tempfile, unittest
os.environ.update(ANTHROPIC_API_KEY="x", MUSTER_BRAIN_KEY="y", FACT_DIR=tempfile.mkdtemp(), ACTIVITY_FILE=os.path.join(tempfile.mkdtemp(), "a.jsonl"))
sys.path.insert(0, os.path.dirname(__file__))
import daemon as d

SUBJ = "claude.notebook.matiyasevich-fibonacci-diophantine-exponential.2026-12-05"
SEARCH = f"1 facts:\n- Matiyasevich (%s), from Updated, verified 2026-12-05 20:01Z\n  id 26e832b1-9883-4b85-8e74-d3e6c597ccaa\n  snippet" % SUBJ
READ = "Title\n\nThe whole notebook body\nline two\n\nIt replaced: old"

class T(unittest.TestCase):
    def test_queries_use_subject_words(self):
        q = d._queries(SUBJ)
        self.assertIn("matiyasevich fibonacci diophantine exponential", q)
        self.assertEqual(q[-1], "matiyasevich")
        self.assertFalse(any("2026" in x for x in q))

    def test_reads_notebook_when_only_word_search_finds_it(self):
        calls = []
        def fake(name, args=None):
            calls.append((name, args))
            if name == "search": return SEARCH if "matiyasevich" in args["query"] and "." not in args["query"] else 'Hive Brain knows nothing matching "x".'
            if name == "read": return READ
        d.brain = fake
        self.assertEqual(d.read_full(SUBJ), "The whole notebook body\nline two")
        n = len(calls)
        self.assertEqual(d.read_full(SUBJ), "The whole notebook body\nline two")  # second time: the local copy, no Brain call
        self.assertEqual(len(calls), n)

    def test_written_facts_are_kept_whole_locally(self):
        d.brain = lambda name, args=None: "ok"
        d.t_write_fact({"subject": "claude.interest.bees", "title": "Bees", "body": "level: 5\nwhy: x"})
        self.assertEqual(d.read_full("claude.interest.bees"), "level: 5\nwhy: x")

    def test_list_facts_merges_local_and_brain(self):
        d.brain = lambda name, args=None: SEARCH
        d.save_local("claude.notebook.bees.2026-12-04", "x")
        self.assertEqual(d.list_facts("claude.notebook."), ["claude.notebook.bees.2026-12-04", SUBJ])

    def test_join_group_adds_a_topic_and_keeps_the_others(self):
        sent = []
        def fake(name, args=None):
            sent.append((name, args)); return "ok"
        d.brain = fake
        d.save_local("claude.interest.bees", "level: 20\nwhy: tiny brains\ntopics: a, b", "Bees")
        self.assertTrue(d.join_group("bees", "c"))
        body = d.read_full("claude.interest.bees")
        self.assertIn("topics: a, b, c", body)
        self.assertIn("why: tiny brains", body)
        self.assertEqual(body.count("topics:"), 1)
        self.assertEqual(sent[-1][1]["knowledge"][0]["title"], "Bees") if sent and sent[-1][0] == "report" else None
        self.assertTrue(d.join_group("bees", "c"))                     # again: nothing doubled
        self.assertEqual(d.read_full("claude.interest.bees").count("c"), body.count("c"))

    def test_join_group_for_a_missing_interest_does_nothing(self):
        d.brain = lambda name, args=None: 'Hive Brain knows nothing matching "x".'
        self.assertFalse(d.join_group("no-such-thing", "c"))

    def test_index_hides_topics_under_their_interest_and_pick_group_checks_the_list(self):
        d.brain = lambda name, args=None: ""   # no Brain: local copies only
        for subj, body, title in [("claude.interest.bees", "level: 15\ntopics: honeybee-waggle-dance", "Bees"),
                                  ("claude.interest.honeybee-waggle-dance", "level: 15", "Waggle dance"),
                                  ("claude.interest.octopus", "level: 12", "Octopus arms")]:
            d.save_local(subj, body, title)
        idx = d.interest_index()
        slugs = [s for s, _, _ in idx]
        self.assertIn("bees", slugs); self.assertIn("octopus", slugs); self.assertNotIn("honeybee-waggle-dance", slugs)
        self.assertIn("- bees: Bees [topics: honeybee-waggle-dance]", d.index_text(idx))
        answers = iter(["bees", "Bees.", "NONE", "made-up-slug"])
        d.post = lambda url, body, headers, timeout=120: {"content": [{"type": "text", "text": next(answers)}], "usage": {}}
        d.CUR["s"] = {"spend": 0.0}
        self.assertEqual(d.pick_group(idx, "bee-number-sense", "Bee number sense", ""), "bees")
        self.assertEqual(d.pick_group(idx, "bee-number-sense", "Bee number sense", ""), "bees")
        self.assertEqual(d.pick_group(idx, "x", "X", ""), "")                  # NONE
        self.assertEqual(d.pick_group(idx, "x", "X", ""), "")                  # an answer that is not on the list is ignored

if __name__ == "__main__": unittest.main()
