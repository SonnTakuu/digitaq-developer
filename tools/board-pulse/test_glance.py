# T-491: the two new pulse blocks for the watch face. Run: python3 tools/board-pulse/test_glance.py
import importlib.util, os, sys, unittest
os.environ["BOARD_PULSE_NOW"] = "1800000000"
spec = importlib.util.spec_from_file_location("snapshot", os.path.join(os.path.dirname(__file__), "snapshot.py"))
snap = importlib.util.module_from_spec(spec); spec.loader.exec_module(snap)
NOW = 1800000000


class Glance(unittest.TestCase):
    def test_closed_hourly_buckets_oldest_first(self):
        t = lambda ago, status="done", who="dev": {"status": status, "assignee": who, "completed_at": NOW - ago}
        got = snap.closed_hourly([t(10), t(3599), t(3600), t(7300), t(14 * 3600 + 5), t(15 * 3600 + 1), t(10, "ready"), t(10, who="sora")])
        self.assertEqual(len(got), 15)
        self.assertEqual(got[-1], 2)       # the last hour: 10 s and 3599 s ago
        self.assertEqual(got[-2], 1)       # 3600 s ago
        self.assertEqual(got[-3], 1)       # 7300 s ago
        self.assertEqual(got[0], 1)        # 14 h + 5 s ago
        self.assertEqual(sum(got), 5)      # older than 15 h, not done, and the personal assistant's are left out

    def test_hosts_percent_and_cannot_reach(self):
        def probe(alias):
            if alias == "dxp": raise OSError("no route")
            return {None: (2.0, 16), "ds920": (9.0, 4)}[alias]
        snap.unavailable.clear()
        got = snap.hosts(probe)
        self.assertEqual(got, [{"name": "CS", "load": 12}, {"name": "DXP", "load": None}, {"name": "DS", "load": 100}])
        self.assertEqual([u["block"] for u in snap.unavailable], ["hosts.DXP"])


if __name__ == "__main__":
    unittest.main()
