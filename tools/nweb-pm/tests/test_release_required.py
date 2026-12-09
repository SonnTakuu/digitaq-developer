"""T-379 制度一：ticket new 必须定随哪一版（--release X.Y.Z）或 --later 等什么。"""
from helpers import CliTestCase

NEW = ["ticket", "new", "--project", "nweb", "--title", "x"]
ON = {"env": {"NWEB_PM_RELEASE_REQUIRED": None}}


class ReleaseRequiredTests(CliTestCase):
    def test_neither_is_blocked(self):
        self.srv.requests[:] = []
        r = self.run_cli(*NEW, **ON)
        self.assertEqual(r.code, 2)
        self.assertEqual(r.err_json()["error"]["code"], "release_required")
        self.assertEqual(self.srv.reqs() and [q for q in self.srv.reqs() if q.method == "POST"], [])

    def test_release_is_written_after_create(self):
        self.srv.requests[:] = []
        r = self.run_cli(*NEW, "--release", "0.16.0", **ON)
        self.assertEqual(r.code, 0, r.err)
        rs = self.srv.reqs()
        self.assertEqual([(q.method, q.path) for q in rs][0], ("POST", "/tickets"))
        patch = [q for q in rs if q.method == "PATCH"]
        self.assertEqual(len(patch), 1)
        self.assertEqual(patch[0].json["release"], "0.16.0")

    def test_later_goes_to_next_note(self):
        self.srv.requests[:] = []
        r = self.run_cli(*NEW, "--later", "等 T-300 出方案", **ON)
        self.assertEqual(r.code, 0, r.err)
        patch = [q for q in self.srv.reqs() if q.method == "PATCH"]
        self.assertEqual(len(patch), 1)
        self.assertTrue(patch[0].json["nextNote"].startswith(u"之后："))
        self.assertIn(u"等 T-300 出方案", patch[0].json["nextNote"])

    def test_both_is_usage(self):
        r = self.run_cli(*NEW, "--release", "0.16.0", "--later", "x", **ON)
        self.assertEqual(r.code, 1)
        self.assertEqual(r.err_json()["error"]["code"], "usage")

    def test_bad_version_is_usage(self):
        r = self.run_cli(*NEW, "--release", "0.16", **ON)
        self.assertEqual(r.code, 1)
        self.assertEqual(r.err_json()["error"]["code"], "usage")
