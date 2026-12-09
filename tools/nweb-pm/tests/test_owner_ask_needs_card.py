"""T-379: a message to the Owner that asks him to do something (word list owner-ask-words.json) without a card is
refused (exit 2, owner_ask_needs_card); --card, or --ticket with a pending card, lets it through; --no-card-ok "<why>"
lets a wrong refusal through and writes one log line."""
import json
import os

from helpers import CliTestCase, FAKE_TOKEN

ASK = "请你看一下这个方案，等你回"
PLAIN = "已经做完了，下一步我来接"


class OwnerAskNeedsCardTests(CliTestCase):
    def setUp(self):
        CliTestCase.setUp(self)
        self.srv.route("GET", "/tickets/T-1", (200, {"ticket": {"id": "T-1", "pendingCards": ["C-9"]}}))
        self.srv.route("GET", "/tickets/T-2", (200, {"ticket": {"id": "T-2", "pendingCards": []}}))

    def log_lines(self):
        p = os.path.join(self.tmp, "DigitaqAgent/kit-staging/handover/_logs/owner-ask-card-gate.jsonl")
        if not os.path.exists(p):
            return []
        with open(p, encoding="utf-8") as f:
            return [json.loads(l) for l in f if l.strip()]

    def refused(self, r):
        self.assertEqual(r.code, 2, r.err)
        err = r.err_json()["error"]
        self.assertEqual(err["code"], "owner_ask_needs_card")
        return err

    def test_say_without_card_refused(self):
        err = self.refused(self.run_cli("say", "--text", ASK))
        self.assertIn("没挂卡", err["message"])
        self.assertEqual(self.srv.reqs("POST", "/say"), [])

    def test_say_with_card_passes(self):
        r = self.run_cli("say", "--text", ASK, "--card", "C-9")
        self.assertEqual(r.code, 0, r.err)
        self.assertEqual(len(self.srv.reqs("POST", "/say")), 1)

    def test_say_ticket_with_pending_card_passes(self):
        r = self.run_cli("say", "--text", ASK, "--ticket", "T-1")
        self.assertEqual(r.code, 0, r.err)

    def test_say_ticket_without_pending_card_refused(self):
        self.refused(self.run_cli("say", "--text", ASK, "--ticket", "T-2"))
        self.assertEqual(self.srv.reqs("POST", "/say"), [])

    def test_say_without_words_passes(self):
        r = self.run_cli("say", "--text", PLAIN)
        self.assertEqual(r.code, 0, r.err)

    def test_msg_post_refused_and_ticket_pending_passes(self):
        self.refused(self.run_cli("msg", "post", "--kind", "info", "--text", ASK))
        self.refused(self.run_cli("msg", "post", "--kind", "info", "--ticket", "T-2", "--text", ASK))
        self.assertEqual(self.srv.reqs("POST", "/messages"), [])
        r = self.run_cli("msg", "post", "--kind", "info", "--ticket", "T-1", "--text", ASK)
        self.assertEqual(r.code, 0, r.err)

    def test_sv_say_refused_and_card_link_passes(self):
        f = self.tmpfile("sv-token", FAKE_TOKEN + "\n")
        os.chmod(f, 0o600)
        env = {"NWEB_PM_SV_TOKEN_FILE": f}
        self.refused(self.run_cli("sv", "say", "--kind", "reply", "--text", ASK, env=env))
        r = self.run_cli("sv", "say", "--kind", "ask", "--text", ASK, "--link", "C-9", env=env)
        self.assertEqual(r.code, 0, r.err)

    def test_no_card_ok_with_reason_passes_and_logs(self):
        r = self.run_cli("say", "--text", ASK, "--no-card-ok", "程序误拦：只是引用别人的话")
        self.assertEqual(r.code, 0, r.err)
        self.assertEqual(len(self.srv.reqs("POST", "/say")), 1)
        lines = self.log_lines()
        self.assertEqual(len(lines), 1)
        self.assertEqual(lines[0]["reason"], "程序误拦：只是引用别人的话")
        self.assertIn("请你看一下", lines[0]["hits"])

    def test_no_card_ok_without_reason_refused(self):
        for extra in (["--no-card-ok"], ["--no-card-ok", " "]):
            err = self.refused(self.run_cli("say", "--text", ASK, *extra))
            self.assertIn("理由", err["message"])
        self.assertEqual(self.srv.reqs("POST", "/say"), [])
        self.assertEqual(self.log_lines(), [])
