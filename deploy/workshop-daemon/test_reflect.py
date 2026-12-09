import unittest, reflect as R
NOW = 1_000_000.0
H = 3600.0
class T(unittest.TestCase):
    def test_lessons_replace_per_subject_and_expire(self):
        ls = R.add_lesson([], "bees", "ask about water flights", NOW)
        ls = R.add_lesson(ls, "bees", "use field datasets", NOW + H)
        self.assertEqual(len(ls), 1); self.assertIn("field", ls[0]["text"])
        self.assertEqual(R.lessons_text(ls, NOW + 100 * H), "")
        self.assertIn("bees:", R.lessons_text(ls, NOW + 2 * H))
    def test_empty_lesson_ignored(self):
        self.assertEqual(R.add_lesson([], "x", "  ", NOW), [])
    def test_importance_sums_with_default(self):
        buf = []
        add = R.note_claims(buf, "a", [{"text": "x", "importance": 8}, {"text": "y"}, {"text": "z", "importance": 99}], NOW)
        self.assertEqual(add, 8 + 5 + 5); self.assertEqual(len(buf), 3)
    def test_due_needs_threshold_and_gap(self):
        self.assertFalse(R.due(R.THRESHOLD - 1, 0, NOW)); self.assertTrue(R.due(R.THRESHOLD, 0, NOW))
        self.assertFalse(R.due(R.THRESHOLD, NOW - H, NOW))
    def test_insights_need_two_real_interests(self):
        got = [{"text": "a link", "interests": ["a", "b"]}, {"text": "solo", "interests": ["a"]}, {"text": "fake", "interests": ["a", "zzz"]}]
        out = R.clean_insights(got, {"a", "b"}); self.assertEqual(len(out), 1); self.assertEqual(out[0]["interests"], ["a", "b"])
    def test_insight_text_expires(self):
        st = R.add_insights([], [{"text": "t", "interests": ["a", "b"], "check": "c"}], NOW)
        self.assertIn("MY LATEST INSIGHT", R.insight_text(st, NOW + H)); self.assertEqual(R.insight_text(st, NOW + 5 * 86400), "")
if __name__ == "__main__": unittest.main()
