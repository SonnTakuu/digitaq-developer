import json

from helpers import CliTestCase

ADV = "advTEST01"
DOC = {"doc": {"rev": 4, "by": "agent", "root": {"id": "r", "kit": "layout.page", "children": []}, "notes": [], "live": []}}
CHECK = {"check": {"warnings": [], "rev": 4, "ranAt": "2026-12-01T13:00:00Z", "done": True}}
OPS = [{"op": "set", "id": "t1", "p": {"text": "x"}}]


class AdvDocTests(CliTestCase):
    def env(self, **extra):   # adv doc writes use the advisor token file
        env = CliTestCase.env(self, **extra)
        env.setdefault("NWEB_PM_ADV_TOKEN_FILE", self.token_file)
        return env

    def ops(self):
        return self.tmpfile("ops.json", json.dumps(OPS))

    def test_patch_returns_the_warning_list_of_the_new_rev(self):
        self.srv.route("GET", "/adv/%s/doc" % ADV, (200, {"doc": dict(DOC["doc"], rev=3)}))
        self.srv.route("PUT", "/adv/%s/doc" % ADV, (200, DOC))
        self.srv.route("GET", "/adv/%s/doc/check" % ADV, (200, CHECK))
        r = self.run_cli("adv", "doc", "patch", ADV, "--ops", self.ops(), "--agent", "des")
        self.assertEqual(r.code, 0, r.err)
        out = r.json()
        self.assertEqual(out["check"], CHECK["check"])
        put = self.srv.reqs("PUT", "/adv/%s/doc" % ADV)[0].json
        self.assertEqual((put["baseRev"], put["agent"], put["ops"]), (3, "des", OPS))
        self.assertEqual(self.srv.reqs("GET", "/adv/%s/doc/check" % ADV)[0].query.get("wait"), "60")

    def test_older_server_without_check_route_keeps_the_saved_write_a_success(self):
        # The released server (before T-156) has no /doc/check: 404. The write already landed, so exit 0,
        # check null and a note — never a failure that would make an agent retry into stale_rev.
        self.srv.route("PUT", "/adv/%s/doc" % ADV, (200, DOC))
        self.srv.route("GET", "/adv/%s/doc/check" % ADV,
                       (404, {"error": {"code": "not_found", "message": "no such route"}}))
        for args in (("patch", ADV, "--ops", self.ops(), "--base-rev", "3"),
                     ("put", "--adv", ADV, "--file", self.tmpfile("doc.json", json.dumps(DOC["doc"])), "--base-rev", "3")):
            r = self.run_cli("adv", "doc", *args)
            self.assertEqual(r.code, 0, r.err)
            out = r.json()
            self.assertIsNone(out["check"])
            self.assertIn("older release", out["checkNote"])
            self.assertEqual(out["doc"]["rev"], 4)
        self.assertEqual(len(self.srv.reqs("PUT", "/adv/%s/doc" % ADV)), 2)   # written once each, no retry

    def test_no_wait_check_skips_the_check_and_not_in_kit_is_exit_2(self):
        self.srv.route("PUT", "/adv/%s/doc" % ADV, (200, DOC),
                       (422, {"error": {"code": "not_in_kit", "message": "库外组件"}}))
        r = self.run_cli("adv", "doc", "patch", ADV, "--ops", self.ops(), "--base-rev", "3", "--no-wait-check")
        self.assertEqual(r.code, 0, r.err)
        self.assertNotIn("check", r.json())
        self.assertEqual(self.srv.reqs("GET", "/adv/%s/doc/check" % ADV), [])
        bad = self.run_cli("adv", "doc", "patch", ADV, "--ops", self.ops(), "--base-rev", "4")
        self.assertEqual(bad.code, 2, bad.err)
        self.assertEqual(bad.err_json()["error"]["code"], "not_in_kit")
        self.assertEqual(self.srv.reqs("GET", "/adv/%s/doc/check" % ADV), [])

    def test_check_command_only_reads_the_list(self):
        self.srv.route("GET", "/adv/%s/doc/check" % ADV, (200, CHECK))
        r = self.run_cli("adv", "doc", "check", ADV, "--wait", "5")
        self.assertEqual(r.code, 0, r.err)
        self.assertEqual(r.json()["check"]["rev"], 4)
        self.assertEqual([x.method for x in self.srv.reqs()], ["GET"])

    def test_failed_patch_prints_its_json_on_stdout_too_and_help_lists_every_op(self):
        # T-156 返工：写失败时 JSON 回包也打到标准输出（退出码照旧 2），读标准输出的 agent 不会解析一个空串
        msg = "第 1 条改动缺字段 to"
        self.srv.route("PUT", "/adv/%s/doc" % ADV, (422, {"error": {"code": "ops_failed", "message": msg}}))
        bad = self.run_cli("adv", "doc", "patch", ADV, "--ops", self.ops(), "--base-rev", "3", "--no-wait-check")
        self.assertEqual(bad.code, 2, bad.err)
        self.assertEqual(bad.json()["error"]["message"], msg)
        self.assertEqual(bad.err_json()["error"]["message"], msg)
        h = self.run_cli("adv", "doc", "patch", "--help")
        for needle in ('"op":"set"', '"op":"move"', '"op":"add"', '"op":"replace"', '"op":"remove"', '"op":"note"', '"op":"live.add"', '"op":"live.remove"',
                       "id, key, to", "id, to:{parent,index}", "node:{id,t,p}", "第 N 条改动"):
            self.assertIn(needle, h.out, needle)
