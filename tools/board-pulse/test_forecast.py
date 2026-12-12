"""T-486: unit tests for the 往后七天 data (snapshot.forecast / abbrs). Run: python3 tools/board-pulse/test_forecast.py"""
import importlib.util, json, os, sys, tempfile, time, unittest

spec = importlib.util.spec_from_file_location("snapshot", os.path.join(os.path.dirname(os.path.abspath(__file__)), "snapshot.py"))
S = importlib.util.module_from_spec(spec)
spec.loader.exec_module(S)


def feed(at, **kw):
    start = at
    cl = [100.0] * 5 + [0.0] * 4 + [60.0] * 3
    f = {"at": at, "t": [start + 3600 * i for i in range(12)], "horizon_h": 11,
         "providers": [
             {"id": "claude", "name": "Claude", "capacity": 200.0, "now_remaining": 100.0, "status": "unverified", "verdict": {"kind": "unknown", "text": "x"},
              "accounts": [{"prov": "c1", "name": "tom@team.example"}, {"prov": "c2", "name": "sora@gmail.example"}],
              "resets": [{"prov": "c1", "at": start + 3600 * 9}],
              "candidates": {"a": {"label": "近 1 小时", "enabled": False, "remaining": [v * 2 for v in cl]}}},
             {"id": "gpt", "name": "GPT", "capacity": 100.0, "now_remaining": 50.0, "status": "no_data", "span_h": 14.2, "reset_at": start + 3600 * 5, "forecast": None}]}
    f.update(kw)
    return f


class T(unittest.TestCase):
    def run_with(self, data, age=0):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        p = os.path.join(d.name, "f.json")
        with open(p, "w") as fh:
            json.dump(data, fh)
        S.FORECAST = p
        return S.forecast("GPT 20x")

    def test_per_vendor_series_and_verdict(self):
        now = S.NOW
        r = self.run_with(feed(now - 60))
        self.assertEqual([p["id"] for p in r["providers"]], ["claude", "gpt"])
        a = r["providers"][0]["lines"]["a"]
        self.assertFalse(a["enabled"])                       # not replayed yet -> the page says 估法还在校准
        self.assertEqual(a["values"][:6], [100.0] * 5 + [0.0])      # % of that vendor's own capacity (200)
        self.assertEqual(a["verdict"], {"ok": False, "at": 5, "gap": 4, "who": "TT", "whoFull": "tom@team.example"})
        self.assertEqual(r["providers"][1]["lines"], {})     # no readings -> no numbers made up
        self.assertEqual({m["p"]: m["text"] for m in r["marks"]}, {"claude": "TT", "gpt": "GPT"})
        self.assertEqual(sorted(m["p"] for m in r["marks"]), ["claude", "gpt"])

    def test_selected_forecast_list_and_legacy_wrapper(self):
        for raw in ([50, None, 0], {"remaining": [50, None, 0]}):
            with self.subTest(raw=raw):
                data = feed(S.NOW - 60)
                data["providers"][1].update(forecast=raw, capacity=200)
                line = self.run_with(data)["providers"][1]["lines"]["*"]
                self.assertEqual(line["values"], [25.0, None, 0.0])
                self.assertEqual(line["verdict"]["at"], 2)

    def test_malformed_forecast_preserves_other_provider(self):
        for raw in (["bad"], {"remaining": "45"}, 0, [float("inf")]):
            with self.subTest(raw=raw):
                data = feed(S.NOW - 60)
                data["providers"][1]["forecast"] = raw
                S.unavailable.clear()
                result = self.run_with(data)
                self.assertEqual([p["id"] for p in result["providers"]], ["claude"])
                self.assertEqual([m["p"] for m in result["marks"]], ["claude"])
                self.assertEqual([m["block"] for m in S.unavailable], ["quota.forecast"])
                self.assertIn("gpt", S.unavailable[0]["why"])

    def test_stale_or_missing_gives_none(self):
        self.assertIsNone(self.run_with(feed(S.NOW - 3600)))
        S.FORECAST = "/nonexistent/x.json"
        self.assertIsNone(S.forecast())

    def test_abbrs(self):
        self.assertEqual(S.abbrs(["sora@gmail.example", "tom@team.example"]), {"sora@gmail.example": "SG", "tom@team.example": "TT"})
        ab = S.abbrs(["sora@gmail.example", "sam@gmail.com"])
        self.assertEqual(ab, {"sora@gmail.example": "SOG", "sam@gmail.com": "SAG"})
        ab = S.abbrs(["s@gmail.com", "s@gmx.de"])
        self.assertEqual(len(set(ab.values())), 2)
        self.assertEqual(S.abbrs(["GPT 20x 账户"]), {"GPT 20x 账户": "GPT"})


if __name__ == "__main__":
    unittest.main()
