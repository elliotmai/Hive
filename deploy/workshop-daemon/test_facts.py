"""Run: python3 deploy/workshop-daemon/test_facts.py   (no network; Brain is faked)"""
import os, sys, tempfile, unittest
os.environ.update(ANTHROPIC_API_KEY="x", MUSTER_BRAIN_KEY="y", FACT_DIR=tempfile.mkdtemp(), ACTIVITY_FILE=os.path.join(tempfile.mkdtemp(), "a.jsonl"))
sys.path.insert(0, os.path.dirname(__file__))
import daemon as d

SUBJ = "claude.notebook.matiyasevich-fibonacci-diophantine-exponential.2026-12-05"
SEARCH = f"1 facts:\n- Matiyasevich (%s), from Updated, verified 2026-12-05 20:01Z\n  id 26e832b1-9883-4b85-8e74-d3e6c597ccaa\n  snippet" % SUBJ
READ = "Title\n\nThe whole notebook body\nline two\n\nIt replaced: old"

class T(unittest.TestCase):
    def test_a_study_never_wipes_an_interests_reason(self):
        self.assertEqual(d.keep_why("", "Because bees count."), "Because bees count.")
        self.assertEqual(d.keep_why("  New   reason ", "old"), "New reason")
        self.assertEqual(d.keep_why(None, ""), "")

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

    def _interests(self, rows):
        import shutil
        shutil.rmtree(d.FACT_DIR, ignore_errors=True)
        d.brain = lambda name, args=None: ""
        for subj, body, title in rows: d.save_local(subj, body, title)

    def test_same_subject_catches_the_cicada_pair_but_not_neighbors(self):
        self.assertTrue(d.mind.same_subject("periodical cicada prime cycles Periodical cicadas and their prime-number life cycles",
                                            "periodical cicada prime life cycles Periodical cicadas and their prime-number life cycles"))
        self.assertTrue(d.mind.same_subject("hilberts tenth problem Hilbert's tenth problem", "hilberts tenth problem and undecidability Hilbert's tenth problem and undecidability"))
        self.assertFalse(d.mind.same_subject("honeybee sun compass clock", "honeybee waggle dance"))
        self.assertFalse(d.mind.same_subject("bees", "bee number sense"))
        self.assertFalse(d.mind.same_subject("octopus arm autonomy", "mantis shrimp color vision"))

    def test_resolve_slug_attaches_to_an_existing_interest_or_topic(self):
        self._interests([("claude.interest.periodical-cicadas", "level: 12\ntopics: periodical-cicada-prime-cycles", "Periodical cicadas"),
                         ("claude.interest.periodical-cicada-prime-cycles", "level: 12", "Periodical cicadas and their prime-number life cycles"),
                         ("claude.interest.octopus-arm-autonomy", "level: 12", "Octopus arms")])
        self.assertEqual(d.resolve_slug("periodical-cicada-prime-life-cycles", "Periodical cicadas and their prime life cycles"), "periodical-cicada-prime-cycles")
        self.assertEqual(d.resolve_slug("octopus-arm-autonomy", "x"), "octopus-arm-autonomy")   # it already exists: kept
        self.assertEqual(d.resolve_slug("mantis-shrimp-vision", "Mantis shrimp vision"), "mantis-shrimp-vision")

    def test_write_fact_refuses_a_near_copy_of_an_interest(self):
        self._interests([("claude.interest.periodical-cicada-prime-cycles", "level: 12", "Periodical cicadas and their prime-number life cycles")])
        r = d.t_write_fact({"subject": "claude.interest.periodical-cicada-prime-life-cycles", "title": "Periodical cicadas and their prime life cycles", "body": "level: 5"})
        self.assertTrue(r.startswith("refused") and "periodical-cicada-prime-cycles" in r)
        self.assertEqual(d.read_full("claude.interest.periodical-cicada-prime-life-cycles"), "")
        ok = d.t_write_fact({"subject": "claude.interest.mantis-shrimp-vision", "title": "Mantis shrimp vision", "body": "level: 5"})
        self.assertFalse(str(ok).startswith("refused"))

    def test_merge_cluster_keeps_every_topic_and_flattens_nesting(self):
        self._interests([("claude.interest.bees", "level: 15\ncategory: Nature\ntopics: waggle, clock", "Bees"),
                         ("claude.interest.waggle", "level: 15", "Waggle"), ("claude.interest.clock", "level: 15", "Clock"),
                         ("claude.interest.honeybees", "level: 9\ntopics: nectar", "Honeybees"), ("claude.interest.nectar", "level: 5", "Nectar")])
        self.assertEqual(d.merge_cluster(["honeybees", "bees"], "Bees"), "bees")
        body = d.read_full("claude.interest.bees")
        self.assertEqual(body.count("topics:"), 1)
        for t in ("waggle", "clock", "nectar", "honeybees"): self.assertIn(t, body)
        self.assertNotIn("topics:", d.read_full("claude.interest.honeybees"))
        self.assertIn("level: 15", body)

    def test_tidy_merges_duplicates_without_a_model(self):
        self._interests([("claude.interest.cicada-prime-cycles", "level: 12", "Cicadas and prime cycles"),
                         ("claude.interest.cicada-prime-life-cycles", "level: 12", "Cicadas and prime life cycles"),
                         ("claude.interest.phyllotaxis", "level: 12", "Phyllotaxis and the golden angle")])
        d.API_KEY = ""
        self.assertEqual(d.tidy_interests(), 1)
        self.assertEqual([s for s, _, _ in d.interest_index()], ["cicada-prime-cycles", "phyllotaxis"])

    def test_judgments_use_the_better_model_and_a_covered_question_is_caught(self):
        self._interests([("claude.interest.periodical-cicadas", "level: 12\nknown: 13 and 17 year cycles are prime", "Periodical cicadas")])
        seen = []
        def fake(url, body, headers, timeout=120):
            seen.append(body["model"]); return {"content": [{"type": "text", "text": "COVERED"}], "usage": {"input_tokens": 1000, "output_tokens": 5}}
        d.post = fake; d.API_KEY = "x"; d.CUR["s"] = {"spend": 0.0}
        self.assertTrue(d.already_covered("Why are cicada cycles prime?"))   # shares words with what I know: Sonnet at once
        self.assertEqual(seen, [d.JUDGE])
        del seen[:]
        self.assertTrue(d.already_covered("Zebra stripes at dawn"))           # no shared words: Haiku first, its YES confirmed by Sonnet
        self.assertEqual(seen, [d.FAST, d.JUDGE])
        self.assertGreater(d.CUR["s"]["spend"], 0)
        self.assertEqual(d.JUDGE, d.DEEP)
        d.post = lambda url, body, headers, timeout=120: {"content": [{"type": "text", "text": "OPEN"}], "usage": {}}
        self.assertFalse(d.already_covered("Zebra stripes at dawn"))          # Haiku says OPEN: accepted, nothing more spent
        self.assertEqual(d.TIDY_MODEL, "claude-opus-5-5")

    def test_semantic_match_finds_a_same_topic_with_different_words(self):
        self._interests([("claude.interest.periodical-cicadas", "level: 12\nknown: prime cycles", "Periodical cicadas")])
        d.API_KEY = "x"; d.CUR["s"] = {"spend": 0.0}
        d.post = lambda url, body, headers, timeout=120: {"content": [{"type": "text", "text": "periodical-cicadas"}], "usage": {}}
        self.assertEqual(d.resolve_slug("magicicada-brood-lifecycles", "Magicicada brood life cycles", "17-year insects"), "periodical-cicadas")
        d.post = lambda url, body, headers, timeout=120: {"content": [{"type": "text", "text": "NONE"}], "usage": {}}
        self.assertEqual(d.resolve_slug("octopus-arms", "Octopus arms"), "octopus-arms")

    def test_a_repeat_note_is_caught_by_words_and_by_the_model(self):
        self._interests([("claude.interest.cicadas", "level: 12", "Cicadas"),
                         ("claude.notebook.cicadas.2026-12-05", "Periodical cicadas emerge every thirteen or seventeen years in synchronized broods across the eastern United States", "Cicadas")])
        d.API_KEY = "x"; d.CUR["s"] = {"spend": 0.0}
        d.post = lambda url, body, headers, timeout=120: {"content": [{"type": "text", "text": "NEW"}], "usage": {}}
        self.assertTrue(d.is_repeat_note("cicadas", "Periodical cicadas emerge every thirteen or seventeen years in synchronized broods"))   # by words
        self.assertFalse(d.is_repeat_note("cicadas", "Nymphs feed on xylem fluid from tree roots for most of their lives, 2025 study"))
        d.post = lambda url, body, headers, timeout=120: {"content": [{"type": "text", "text": "REPEAT"}], "usage": {}}
        self.assertTrue(d.is_repeat_note("cicadas", "Nymphs feed on xylem fluid from tree roots for most of their lives, 2025 study"))  # by the model

    def test_category_is_a_folder_path(self):
        self.assertEqual(d.clean_category("science/nature"), "Science/Nature")
        self.assertEqual(d.clean_category("Science > Insects"), "Science/Insects")
        self.assertEqual(d.clean_category("Nature"), "Science/Nature")
        self.assertEqual(d.clean_category("Farm"), "Farm")
        self.assertEqual(d.clean_category("gibberish"), "")

    def test_only_real_limits_close_a_move(self):
        m = d.mind.fresh(0); m["needs"]["company"] = 10
        s = {"mind": m, "spend": 0.5, "batches": [{"id": "a"}], "last_study": 1e12, "last_post": 1e12, "deep_spend": 99.0}
        d.MESSAGE_TO = "Eli"
        self.assertNotIn("study", d.closed_reasons(s, 1e12))      # a study already out, a recent study, heavy Sonnet use: none of these close study
        self.assertNotIn("post", d.closed_reasons(s, 1e12))       # no cooldown on posting either
        s["batches"] = [{"id": str(i)} for i in range(d.MAX_STUDIES_OUT)]
        self.assertIn("study", d.closed_reasons(s, 1e12))
        s["last_message"] = 1e12
        self.assertIn("message", d.closed_reasons(s, 1e12))
        s["spend"] = d.CAP * 0.95
        self.assertTrue({"study", "make", "post"} <= set(d.closed_reasons(s, 1e12)))
        sc = d.mind.pulls(m, d.mind.mood(m, 0), {mv: True for mv in d.mind.MOVES}, 0)
        self.assertEqual(len(d.mind.open_options(sc, m)), 5)      # all open moves are offered, not just the top three

if __name__ == "__main__": unittest.main()
