import unittest, questions as Q

H = 3600.0
# Real study questions Wren handed off 2026-12-07/08 (hours since 12-07 06:00, text cut to ~110 chars).
REAL = [
 (0.1, "Where do real sunflower heads depart from the Vogel model, using published apex measurements of primordium size and divergence angle rather than my own script output?"),
 (0.1, "Which periodical-cicada emergence records come from a brood whose prime cycle was tested against field counts, such as the 13-year Magicicada broods in Illinois or Ohio"),
 (0.15, "Which published phyllotaxis studies report the decreasing growth ratio G in the Douady-Couder model from apex measurements, and does any of them distinguish repulsion timing from a hand-set G?"),
 (0.17, "Which published measurements of phyllotaxis apex size or primordium spacing in real plants (not sunflowers alone) test the Douady-Couder decreasing-G assumption"),
 (0.22, "Which non-sunflower plants with spiral phyllotaxis show parastichy numbers that break the golden-angle prediction, and what primordium-size or timing measurements explain the break?"),
 (0.28, "Which published measurements of phyllotaxis apex size or primordium timing are not sunflower or the golden-angle family at all, for example in Arabidopsis, tomato or cactus apices"),
 (0.37, "Which published measurements of phyllotaxis apex size or primordium timing in Arabidopsis or tomato show a divergence angle that drifts over development"),
 (0.48, "Which published field records of periodical-cicada emergence (dated Illinois or Ohio counts) have been compared against any prime-cycle overlap model, and what did those comparisons find?"),
 (0.93, "Which published measurements of Arabidopsis or tomato shoot apices report primordium size and plastochron timing directly, so the Douady-Couder decreasing growth ratio can be checked"),
 (1.3, "Which non-Fibonacci parastichy pairs (Lucas, bijugate, multijugate) have been measured directly on real plant heads, and do those measurements show primordium size or plastochron timing changing"),
 (1.7, "Which published measurements of primordium size or plastochron timing in sunflower or other composite heads (not Arabidopsis or tomato) show a parastichy switch"),
 (1.9, "Which periodical-cicada field datasets (dated county or state emergence records, Illinois, Ohio or elsewhere) are public enough to reuse, and has any prime-cycle overlap model been fit to them"),
 (3.4, "Which periodical-cicada prime-cycle models have been compared against field emergence counts (not simulations), using a source other than my notebook"),
 (4.9, "Which field-count papers for periodical cicadas (Magnum or Karban emergence-density studies, or Lloyd and Dybas brood records) report counts from named sites by year"),
 (7.7, "Is there any field-checked model of periodical-cicada prime cycles, where predicted emergence years were compared with named-site emergence records from the same years?"),
 (10.2, "Has any periodical-cicada prime-cycle prediction (the 13-vs-17 overlap or the 1- and 4-year straggler shifts) been tested against an emergence record from a named field site"),
 (12.3, "Which living-apex measurement papers report primordium divergence angles for a conifer cone or Selaginella, with apex sizes"),
 (21.3, "Has any periodical-cicada emergence model been validated against multi-decade site records from the Cincinnati or Brood X/XIII counts, using a different source than my earlier notebook"),
 (24.0, "Has any periodical-cicada prime-cycle emergence model been checked against single-site field records, using a source other than my own notebook? Specifically: look for multi-decade emergence"),
 (48.7, "Has any periodical-cicada prime-cycle model been checked against field emergence counts from long-running monitoring plots, rather than only simulated against itself?"),
 (57.7, "Which primary field-count papers on periodical cicada emergence (for example long-running Magicicada counts at a fixed site) compare the timing of emergence with a model"),
]
NEW = [
 "How Ramanujan's partition congruence proofs for mod 11 were eventually completed",
 "How did the 1965 Ohio soil-warmth study for periodical cicada emergence get measured, and has a later soil-temperature test been done?",
 "How does the stripe-to-spot transition in Turing reaction-diffusion patterns depend on domain size?",
 "How did Kouvel and Fisher's 1964 reanalysis of the Weiss and Forrer nickel data get its gamma of about 1.35?",
 "How did deep-sea bioluminescence evolve in anglerfish lineages?",
]

def hist(upto, out="nothing", base=0.0):
    return [{"at": base + t * H, "q": q, "out": out} for t, q in REAL[:upto]]

class Replay(unittest.TestCase):
    def test_real_repeats_are_caught(self):
        """Replay the real questions through the gate in order, accepting what it accepts. Far fewer get through."""
        kept, blocked = [], 0
        for t, q in REAL:
            v, _ = Q.verdict(q, kept, t * H)
            if v == "ok": kept.append({"at": t * H, "q": q, "out": "nothing"})
            else: blocked += 1
        self.assertGreaterEqual(blocked, 9, "of %d real questions, only %d were stopped" % (len(REAL), blocked))
        self.assertLessEqual(len(kept), 11)

    def test_obvious_rewordings_are_repeats(self):
        h = [{"at": 0, "q": REAL[7][1], "out": "nothing"}]
        self.assertEqual(Q.verdict(REAL[12][1], h, 5 * H)[0], "repeat")   # prime-cycle models vs field counts, said again
        self.assertEqual(Q.verdict(REAL[7][1], h, 5 * H)[0], "repeat")

    def test_new_subjects_pass_even_after_a_busy_day(self):
        h = hist(len(REAL), out="nothing", base=0)
        now = 59 * H
        for q in NEW:
            v, why = Q.verdict(q, h, now)
            if v != "ok": self.assertIn("soil", q, "wrongly blocked: %s (%s)" % (q, why))   # the soil-warmth question is a cicada angle, may be crowded

    def test_crowded_subject_closes_for_the_day(self):
        h = [{"at": 0, "q": "Which tree-ring records check periodical cicada emergence intervals?", "out": "nothing"},
             {"at": 1 * H, "q": "Do soil temperature thresholds trigger periodical cicada emergence?", "out": "nothing"}]
        q = "Does rainfall change when periodical cicada nymphs emerge from burrows?"
        v, why = Q.verdict(q, h, 2 * H)
        self.assertEqual(v, "crowded", why)
        self.assertEqual(Q.verdict(q, h, 30 * H)[0], "ok")  # a day later

    def test_empty_history_is_ok(self):
        self.assertEqual(Q.verdict("anything about bees and dances", [], 0)[0], "ok")

class Measure(unittest.TestCase):
    def test_report_counts_repeats_and_dry(self):
        h = hist(len(REAL), out="nothing")
        r = Q.report(h, 30 * H, window=48 * H)
        self.assertEqual(r["asked"], len(REAL))
        self.assertGreaterEqual(r["repeat_pct"], 30)
        self.assertEqual(r["nothing_pct"], 100)
        self.assertLessEqual(r["subjects"], 6)
        self.assertGreaterEqual(r["top_share_pct"], 30)
        self.assertIn("repeated an earlier question", Q.report_line(r))

    def test_report_empty(self):
        self.assertEqual(Q.report([], 0)["asked"], 0)
        self.assertIn("No studies", Q.report_line(Q.report([], 0)))

    def test_texts(self):
        h = hist(5, out="new")
        self.assertIn("[new]", Q.recent_text(h, 5 * H))
        self.assertTrue(Q.crowded_subjects(hist(len(REAL), base=0), 40 * H) is not None)

if __name__ == "__main__": unittest.main()
