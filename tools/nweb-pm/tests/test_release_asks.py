"""T-466 release_asks.py：按版本取各工单逐条要求和结果，渲染成发版说明一段。"""
import importlib.util, os, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("release_asks", os.path.join(HERE, "..", "release_asks.py"))
ra = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ra)

T = [
    {"id": "T-2", "title": "B", "release": "0.2.5", "asks": [{"n": 1, "text": "a1", "state": "done", "note": "ok"}, {"n": 2, "text": "a2", "state": "dropped", "note": "why"}]},
    {"id": "T-1", "title": "A", "release": "0.2.5", "asks": [{"n": 1, "text": "x", "state": "open", "note": None}]},
    {"id": "T-3", "title": "ver", "release": "0.2.5", "asks": []},
    {"id": "T-4", "title": "other", "release": "0.2.6", "asks": [{"n": 1, "text": "z", "state": "done", "note": "n"}]},
]


class ReleaseAsksTests(unittest.TestCase):
    def setUp(self):
        def pm(*args):
            if args[1] == "list":
                return {"tickets": T if args[args.index("--state") + 1] == "run" else [], "more": False}
            return {"ticket": next(t for t in T if t["id"] == args[2])}
        ra.pm = pm

    def test_collect_only_this_release_and_with_asks(self):
        rows = ra.collect("0.2.5", "p")
        self.assertEqual([r["ticket"] for r in rows], ["T-1", "T-2"])

    def test_extra_ticket_added(self):
        self.assertEqual([r["ticket"] for r in ra.collect("0.2.5", "p", ["T-4"])], ["T-1", "T-2", "T-4"])

    def test_render_marks_each_state(self):
        text = ra.render(ra.collect("0.2.5", "p"), "0.2.5")
        self.assertIn("共 3 条，已做 1 条", text)
        self.assertIn("a1——已做：ok", text); self.assertIn("a2——没做：why", text); self.assertIn("x——未了结", text)
        self.assertEqual(ra.render([], "0.2.5"), "")


if __name__ == "__main__":
    unittest.main()
