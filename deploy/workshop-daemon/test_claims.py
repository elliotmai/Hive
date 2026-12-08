import unittest, claims as C

class T(unittest.TestCase):
    def test_parse_keeps_good_items_and_limits_urls(self):
        a = 'Sure:\n[{"text":"Magicicada broods emerge every 13 or 17 years.","importance":8,"urls":["https://a.org/x","https://evil.example/y"]},{"text":"short"},"A bare string claim that is long enough."]'
        r = C.parse_claims(a, ["https://a.org/x"])
        self.assertEqual(len(r), 2)
        self.assertEqual(r[0]["urls"], ["https://a.org/x"]); self.assertEqual(r[0]["importance"], 8)
        self.assertEqual(r[1]["importance"], 5)
    def test_parse_garbage(self):
        self.assertEqual(C.parse_claims("no json here"), [])
        self.assertEqual(C.parse_claims("[not json]"), [])
    def test_zone_lines(self):
        self.assertEqual(C.zone(0.95, 0.93, 0.85), "known"); self.assertEqual(C.zone(0.9, 0.93, 0.85), "band"); self.assertEqual(C.zone(0.7, 0.93, 0.85), "new")
    def test_grade_and_novelty(self):
        g = C.grade([{"text": "a", "near": [{"cos": 0.96, "text": "same", "id": "1"}, {"cos": 0.5}]}, {"text": "b", "near": [{"cos": 0.88}]}, {"text": "c", "near": []}], 0.93, 0.85)
        self.assertEqual([x["zone"] for x in g], ["known", "band", "new"])
        self.assertEqual(C.novelty(g), round((0 + 0.5 + 1) / 3, 3))
        self.assertEqual(C.novelty([]), 0.0)
    def test_record_and_report(self):
        g = C.grade([{"text": "a", "near": [{"cos": 0.99}]}, {"text": "b", "near": [{"cos": 0.6}]}], 0.93, 0.85)
        r = C.record("cicadas", "nothing", g, 1.0)
        self.assertEqual((r["known"], r["new"], r["vec"]), (1, 1, "new"))
        rep = C.shadow_report([r, dict(r, old="new")])
        self.assertEqual(rep["agree_pct"], 50); self.assertEqual(rep["old_nothing_vec_new"], 1)
        self.assertIn("2 studies", C.report_line(rep)); self.assertIn("no shadow", C.report_line({"n": 0}))
    def test_pick_lines(self):
        pairs = [(0.72, False)] * 5 + [(0.80, False)] * 5 + [(0.84, False), (0.84, True)] + [(0.90, True)] * 4 + [(0.90, False)] + [(0.96, True)] * 6
        p = C.pick_lines(pairs, 0.95)
        self.assertEqual(p["high"], 0.96); self.assertTrue(p["low"] is not None and p["low"] <= 0.84)
if __name__ == "__main__": unittest.main()
