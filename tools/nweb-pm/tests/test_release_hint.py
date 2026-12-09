"""T-393: next / the one after are recognised across the old/new number boundary (same rule as the board's version page)."""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import nweb_pm  # noqa: E402


class ReleaseHintTests(unittest.TestCase):
    def test_old_live_number_starts_the_new_line(self):
        for live in ("0.138.0", "0.15.0", "0.14.0", "0.6.3", "0.1.7"):
            self.assertEqual(nweb_pm.next_releases(live), ("0.2.0", "0.2.1"), live)

    def test_new_live_number_counts_on(self):
        self.assertEqual(nweb_pm.next_releases("0.2.0"), ("0.2.1", "0.2.2"))
        self.assertEqual(nweb_pm.next_releases("0.2.9"), ("0.2.10", "0.2.11"))

    def test_three_part_check_unchanged(self):
        self.assertTrue(nweb_pm.RELEASE_RE.match("0.2.0"))
        self.assertFalse(nweb_pm.RELEASE_RE.match("0.2.0.1"))
        with self.assertRaises(ValueError):
            nweb_pm.next_releases("0.2.0.1")


if __name__ == "__main__":
    unittest.main()
