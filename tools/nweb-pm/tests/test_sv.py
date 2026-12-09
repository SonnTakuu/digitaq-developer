"""T-095: `nweb-pm sv ...` (Supervisor identity, its own token) and `inbox --conv`."""
import os
import unittest

from helpers import CliTestCase, FAKE_TOKEN


class SvTests(CliTestCase):
    def sv_env(self, token=None):
        f = os.path.join(self.tmp, "sv-token")
        with open(f, "w") as h:
            h.write((token or FAKE_TOKEN) + "\n")
        os.chmod(f, 0o600)
        return {"NWEB_PM_SV_TOKEN_FILE": f}

    def one(self, argv, env=None):
        self.srv.requests[:] = []
        r = self.run_cli(*argv, env=env or self.sv_env())
        self.assertEqual(r.code, 0, "%s -> %s" % (argv, r.err))
        rs = self.srv.reqs()
        self.assertEqual(len(rs), 1, argv)
        return rs[0]

    def test_say_judgment_maps_options_and_text_file(self):
        text = self.tmpfile("t.txt", "这张卡第二次被打回，要放宽吗？\n")
        rq = self.one(["sv", "say", "--kind", "judgment", "--text-file", text, "--option", "keep=照旧严格",
                       "--option", "loosen=放宽一档", "--option", "drop=这张直接过", "--topic", "review-strictness",
                       "--ticket", "T-095", "--bounce", "2", "--ref", "C-012", "--op", "sv-op-0001"])
        self.assertEqual((rq.method, rq.path), ("POST", "/sv/say"))
        self.assertEqual(rq.json, {"kind": "judgment", "text": "这张卡第二次被打回，要放宽吗？\n", "opId": "sv-op-0001",
                                   "options": [{"key": "keep", "label": "照旧严格"}, {"key": "loosen", "label": "放宽一档"},
                                               {"key": "drop", "label": "这张直接过"}],
                                   "topic": "review-strictness", "ticket": "T-095", "bounce": 2, "refs": ["C-012"]})

    def test_say_ask_link_and_reply_to(self):
        rq = self.one(["sv", "say", "--kind", "ask", "--text", "请看", "--link", "T-095", "--reply-to", "7", "--op", "sv-op-0002"])
        self.assertEqual(rq.json, {"kind": "ask", "text": "请看", "link": "T-095", "replyTo": 7, "opId": "sv-op-0002"})

    def test_bad_option_and_kind_are_usage_errors(self):
        for argv in (["sv", "say", "--kind", "judgment", "--text", "x", "--option", "nokeylabel"],
                     ["sv", "say", "--kind", "bogus", "--text", "x"], ["sv", "say", "--kind", "reply"]):
            r = self.run_cli(*argv, env=self.sv_env())
            self.assertEqual(r.code, 1, argv)

    def test_restate_reply_opt_in(self):
        argv = ["sv", "say", "--kind", "reply", "--text", "My understanding"]
        self.assertNotIn("restate", self.one(argv).json)
        self.assertIs(self.one(argv + ["--restate"]).json["restate"], True)

    def test_restate_requires_reply(self):
        for kind in ("ask", "judgment", "progress"):
            r = self.run_cli("sv", "say", "--kind", kind, "--text", "x", "--restate", env=self.sv_env())
            self.assertEqual(r.code, 1, kind)
            self.assertIn("reply", r.err)
        f = self.tmpfile("msg.json", '{"text":"x","restate":true}')
        r = self.run_cli("sv", "say", "--kind", "ask", "--json", f, env=self.sv_env())
        self.assertEqual(r.code, 1)
        self.assertIn("reply", r.err)
        self.assertEqual(self.srv.reqs(), [])

    def test_activity_has_the_pm_shape(self):
        rq = self.one(["sv", "activity", "typing", "on", "61", "--ttl", "90"])
        self.assertEqual((rq.method, rq.path, rq.json), ("POST", "/activity/typing", {"seq": 61, "on": True, "ttlSec": 90}))
        rq = self.one(["sv", "activity", "progress", "add", "61", "--text", "我先看看板", "--op", "act-61-p1-xx"])
        self.assertEqual((rq.path, rq.json), ("/activity/progress", {"seq": 61, "text": "我先看看板", "opId": "act-61-p1-xx"}))
        rq = self.one(["sv", "activity", "progress", "end", "61", "--state", "completed", "--op", "act-61-end-xx"])
        self.assertEqual(rq.json, {"seq": 61, "state": "completed", "opId": "act-61-end-xx"})

    def test_judgments_reader(self):
        rq = self.one(["sv", "judgments", "--from", "2026-11-22T00:00:00Z"])
        self.assertEqual((rq.method, rq.path, rq.query), ("GET", "/sv/judgments", {"from": "2026-11-22T00:00:00Z"}))

    def test_inbox_conv_is_sent_and_default_has_none(self):
        rq = self.one(["inbox", "list", "--conv", "supervisor"])
        self.assertEqual(rq.query.get("conv"), "supervisor")
        self.srv.inbox.add(text="hi")
        rq = self.one(["inbox", "wait", "--take", "--conv", "supervisor"], env=self.sv_env())
        self.assertEqual((rq.query["conv"], rq.query["take"]), ("supervisor", "1"))
        self.srv.requests[:] = []
        self.assertEqual(self.run_cli("inbox", "list").code, 0)
        self.assertNotIn("conv", self.srv.reqs()[0].query)

    def test_sv_commands_use_the_sv_token_not_the_pm_token(self):
        # wrong sv token -> the backend (which knows only the PM-file token here) refuses; the PM token is never used for sv
        r = self.run_cli("sv", "say", "--kind", "reply", "--text", "x", env=self.sv_env("nwcp_" + "z" * 30))
        self.assertEqual(r.code, 2)
        self.assertNoToken(r.err, r.out)
        r = self.run_cli("sv", "say", "--kind", "reply", "--text", "x")   # no sv token file at all
        self.assertEqual(r.code, 5)
        r = self.run_cli("inbox", "list", "--conv", "supervisor")         # conv=supervisor also needs the sv token
        self.assertEqual(r.code, 5)
        self.assertEqual(self.run_cli("inbox", "list").code, 0)           # PM side keeps using the PM token


if __name__ == "__main__":
    unittest.main()
