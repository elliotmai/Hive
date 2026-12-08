import unittest, curiosity as C

H = 3600.0
NOW = 1_000_000.0
IT = lambda slug, nxt, level=20, topics=(): {"slug": slug, "title": slug, "topics": list(topics), "next": nxt, "level": level}

class T(unittest.TestCase):
    def test_lp_moves_with_outcomes(self):
        lp = {}
        for _ in range(3): C.lp_update(lp, "a", "nothing", NOW)
        self.assertLess(lp["a"]["ema"], 0.1); self.assertEqual(lp["a"]["dry_run"], 3)
        C.lp_update(lp, "a", "new", NOW); self.assertEqual(lp["a"]["dry_run"], 0); self.assertGreater(lp["a"]["ema"], 0.4)
    def test_parse_log_event(self):
        self.assertEqual(C.parse_log_event("my study job finished: I wrote a notebook entry on turing-patterns (level 30 to 38); read it"), ("turing-patterns", "new"))
        self.assertEqual(C.parse_log_event("my study job finished, but it only repeated what I already wrote about bees, so I added nothing"), ("bees", "nothing"))
        self.assertEqual(C.parse_log_event("My study on periodical-cicadas only repeated what my notebook already says, so I wrote nothing"), ("periodical-cicadas", "nothing"))
        self.assertIsNone(C.parse_log_event("Handed this question to my study job: How do bees dance"))
    def test_dry_interest_is_skipped_and_productive_wins(self):
        lp = C.lp_seed([(NOW - 50 * H, "cicadas", "nothing"), (NOW - 40 * H, "cicadas", "nothing"), (NOW - 30 * H, "turing", "new"), (NOW - 20 * H, "turing", "new")])
        items = [IT("cicadas", "Which dated county records show brood emergence in Ohio against the prime model?"), IT("turing", "Which measured wavelengths in zebrafish stripes fit the reaction-diffusion prediction?"),
                 IT("fresh", "How do mantis shrimp photoreceptors encode color without opponent channels?")]
        top, skipped = C.candidates(items, lp, [], NOW)
        self.assertEqual(top[0]["slug"], "turing"); self.assertIn("cicadas", [s for s, _ in skipped])
        self.assertEqual(top[1]["slug"], "fresh")
    def test_recent_question_is_left_out(self):
        hist = [{"at": NOW - 2 * H, "q": "Which dated county records show brood emergence in Ohio against the prime model?", "out": "new"}]
        top, skipped = C.candidates([IT("cicadas", "Which dated Ohio county records show brood emergence against the prime model?")], {}, hist, NOW)
        self.assertEqual(top, []); self.assertEqual(skipped[0][1], "repeat")
    def test_same_day_return_is_halved(self):
        lp = {"a": {"ema": 0.8, "n": 3, "last": NOW - 1 * H, "last_out": "new", "dry_run": 0}, "b": {"ema": 0.8, "n": 3, "last": NOW - 30 * H, "last_out": "new", "dry_run": 0}}
        top, _ = C.candidates([IT("a", "Where does the gradient of auxin flow reverse in a growing shoot tip?"), IT("b", "How does the lattice spacing of a quasicrystal differ between phases?")], lp, [], NOW, k=2)
        self.assertEqual(top[0]["slug"], "b")
    def test_topics_pool_with_their_interest(self):
        lp = C.lp_seed([(NOW - 9 * H, "periodical-cicada-prime-cycles", "new"), (NOW - 8 * H, "periodical-cicadas", "nothing")])
        p, n, _, _ = C.interest_lp(lp, ["periodical-cicadas", "periodical-cicada-prime-cycles"]); self.assertEqual(n, 2); self.assertTrue(0.2 < p < 0.8)
    def test_report(self):
        ev = [{"at": NOW - H, "slug": "a", "out": "new", "first": True}, {"at": NOW - 2 * H, "slug": "b", "out": "nothing", "first": False}, {"at": NOW - 50 * H, "slug": "c", "out": "new", "first": True}]
        r = C.report(ev, NOW); self.assertEqual((r["n"], r["new_interest_pct"], r["subjects"]), (2, 50, 2)); self.assertIn("2 studies", C.report_line(r))
if __name__ == "__main__": unittest.main()
