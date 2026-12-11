import unittest, bench

TEXT = ("- Alpha idea [brainstorming] (alpha) · Wren · added 2026-12-08\n  First pitch.\n"
        "- Alpha again [brainstorming] (alpha-2) · Wren · added 2026-12-10\n  Same thing reworded.\n"
        "- Old news [brainstorming] (old) · Wren · added 2026-12-06\n  Already answered.\n"
        "- Built [prototyping] (built) · Wren · added 2026-12-09\n  In progress.\n"
        "- Gone [retired] (gone) · Wren · added 2026-12-01\n  x\n  Retired into alpha: same idea.\n  https://example.com/a\n")

class T(unittest.TestCase):
    def test_parse_and_active(self):
        c = bench.parse(TEXT)
        self.assertEqual([x["key"] for x in c], ["alpha", "alpha-2", "old", "built", "gone"])
        self.assertEqual(c[0]["added"], "2026-12-08")
        self.assertEqual([x["key"] for x in bench.active(c)], ["alpha", "alpha-2", "old"])

    def test_plan_merges_retires_and_keeps_reasons(self):
        c = bench.parse(TEXT)
        rows = bench.decisions('x {"cards": [{"key":"alpha","do":"keep","rank":1,"why":"w","pitch":"Better pitch."},'
                               '{"key":"alpha-2","do":"merge","into":"alpha","why":"same question"},{"key":"old","do":"retire","why":"my notebook answers it"},'
                               '{"key":"built","do":"retire","why":"must be ignored"},{"key":"nope","do":"retire"}]} y')
        p = bench.plan(c, rows)
        self.assertEqual(p["keep"], ["alpha"])
        self.assertEqual({x["key"]: x["into"] for x in p["retire"]}, {"alpha-2": "alpha", "old": ""})
        self.assertTrue(all(x["why"] for x in p["retire"]))
        self.assertEqual(p["pitch"], [{"key": "alpha", "pitch": "Better pitch."}])

    def test_merge_into_a_retired_card_becomes_plain_retire(self):
        c = bench.parse(TEXT)
        p = bench.plan(c, [{"key": "alpha", "do": "retire", "why": "a"}, {"key": "alpha-2", "do": "merge", "into": "alpha", "why": "b"}, {"key": "old", "do": "keep", "rank": 1}])
        self.assertEqual(p["keep"], ["old"])
        self.assertTrue(all(x["into"] == "" for x in p["retire"]))

    def test_cap_and_never_empty(self):
        text = "".join("- C%d [brainstorming] (c%d) · Wren · added 2026-12-%02d\n  p\n" % (i, i, i + 1) for i in range(12))
        c = bench.parse(text)
        rows = [{"key": "c%d" % i, "do": "keep", "rank": 12 - i} for i in range(12)]
        p = bench.plan(c, rows, cap=8)
        self.assertEqual(len(p["keep"]), 8); self.assertEqual(len(p["retire"]), 4)
        self.assertEqual(p["keep"][0], "c11")
        p2 = bench.plan(c, [{"key": "c%d" % i, "do": "retire", "why": "x"} for i in range(12)])
        self.assertEqual(len(p2["keep"]), 1)
        self.assertEqual(len(bench.plan(c, [])["retire"]), 4)   # an unanswered bench is still capped

    def test_bad_json(self):
        self.assertEqual(bench.decisions("no json here"), [])
        self.assertEqual(bench.decisions("{bad"), [])

if __name__ == "__main__": unittest.main()
