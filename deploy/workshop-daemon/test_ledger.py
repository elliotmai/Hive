"""Run: python3 deploy/workshop-daemon/test_ledger.py"""
import os, sys, unittest
sys.path.insert(0, os.path.dirname(__file__))
import ledger as L
H = 3600.0

class Ledger(unittest.TestCase):
    def test_same_paper_one_form(self):
        a = ["https://arxiv.org/pdf/1212.3377", "http://www.arxiv.org/abs/1212.3377v2", "https://arxiv.org/abs/1212.3377v1/"]
        self.assertEqual(len({L.norm_url(x) for x in a}), 1)
        self.assertEqual(L.norm_url("https://doi.org/10.1000/ABC"), L.norm_url("http://dx.doi.org/10.1000/abc"))
        self.assertEqual(L.norm_url("https://www.ncbi.nlm.nih.gov/pmc/articles/PMC6553687/"), L.norm_url("https://ncbi.nlm.nih.gov/pmc/articles/PMC6553687/?x=1#a"))
        self.assertEqual(L.norm_url("https://www.Example.com/a/b/?q=1#f"), "example.com/a/b")
        self.assertNotEqual(L.norm_url("https://example.com/a"), L.norm_url("https://example.com/b"))

    def test_sources_from_note(self):
        note = "I read things.\nSource: https://arxiv.org/pdf/1512.03660 Hotton\nSource: https://example.com/x/ label\nhttps://nosource.example/skip"
        self.assertEqual(L.sources(note), ["arxiv:1512.03660", "example.com/x"])

    def test_split_new(self):
        self.assertEqual(L.split_new(["a", "b"], {"a": 1}), (["b"], ["a"]))

    def test_cooling(self):
        t = 100 * H
        new, old = lambda at: {"at": at, "new": True}, lambda at: {"at": at, "new": False}
        self.assertEqual(L.cooling([], t), 0)
        self.assertEqual(L.cooling([old(t - H)], t), 0)                        # one repeat is not yet a pattern
        self.assertGreater(L.cooling([new(t - 3 * H), old(t - 2 * H), old(t - H)], t), 0)   # two repeats in a row
        self.assertEqual(L.cooling([old(t - 20 * H), old(t - 19 * H)], t), 0)  # long ago: free again
        self.assertEqual(L.cooling([old(t - 3 * H), new(t - H)], t), 0)        # the last one added something
        self.assertGreater(L.cooling([new(t - 5 * H), new(t - 3 * H), new(t - H)], t), 0)  # three in six hours: a rest
        self.assertEqual(L.cooling([new(t - 9 * H), new(t - 8 * H), new(t - 7 * H)], t), 0)


class Daemon(unittest.TestCase):
    """The daemon's use of the ledger, with Brain and the model faked."""
    def setUp(self):
        import tempfile
        tmp = tempfile.mkdtemp()
        os.environ.update(ANTHROPIC_API_KEY="x", MUSTER_BRAIN_KEY="y", FACT_DIR=tmp + "/f", ACTIVITY_FILE=tmp + "/a.jsonl", SCRIPT_DIR=tmp + "/sc", STATE_FILE=tmp + "/st.json")
        import daemon; self.d = daemon
        self.logs = []; daemon.log_entry = lambda *a, **k: self.logs.append(a)

    def test_bench_twin_updates_instead_of_duplicating(self):
        d = self.d
        d.brain = lambda name, args=None: ("- Periodical cicadas: field test of the 13 and 17 year prime cycle [brainstorming] (cicada-field-test)\n  Prime cycle emergence counts against dated records.\n"
                                           "- Bees count [brainstorming] (bee-count)\n  Do bees grasp zero?")
        asked = []
        d.ask_fast = lambda prompt, n=60, model=None: (asked.append(prompt), "cicada-field-test")[1]
        new = {"key": "cicada-prime-cycle-census", "title": "Prime cycle cicadas: field test against emergence counts", "pitch": "Compare the 13 and 17 year prime cycle with dated emergence counts."}
        self.assertEqual(d.bench_twin(new), "cicada-field-test")
        self.assertNotIn("bee-count", asked[0])   # an unrelated card never reaches the model
        d.ask_fast = lambda *a, **k: "NONE"
        self.assertEqual(d.bench_twin(new), "")
        self.assertEqual(d.bench_twin(dict(new, key="cicada-field-test")), "")   # same key is a normal update

    def test_topic_cooling_and_read_list(self):
        d = self.d; s = {"read": {"a": {"slug": "x", "at": 1}, "b": {"slug": "y", "at": 2}}}; now = 1000 * H
        d.root_of = lambda slug: {"x": "p", "y": "q"}.get(slug, slug)
        self.assertEqual(d.read_list_for(s, "p"), ["a"]); self.assertEqual(d.read_list_for(s, ""), ["a", "b"])
        d.record_topic(s, "p", False, now - 2 * H); d.record_topic(s, "p", False, now - H)
        self.assertGreater(d.cooling_left(s, "p", now), 0); self.assertEqual(d.cooling_left(s, "q", now), 0)
        d._TITLES["t"] = {"p": "Phyllotaxis"}
        self.assertIn("Phyllotaxis", d.cooling_text(s, now))
        s["topics"]["p"] = []; d.record_topic(s, "p", False, now - 20 * H); d.record_topic(s, "p", True, now - H)
        self.assertEqual(d.cooling_left(s, "p", now), 0)   # the last one added something

if __name__ == "__main__": unittest.main()
