"""T-480 C-486/C-480：「请你做」卡要他在 Mac Studio／CS 上点开、启动、退出程序，要先有 Computer Use 试过的回执（--cu-tried）。"""
import json
import os

from helpers import CliTestCase

DONE = {"mode": "done"}
OBS = {"todo": "请你点一下 Mac 菜单栏的 OrbStack 图标，把它启动起来", "ifNot": "不处理就一直停", "see": {"text": "它停了"},
       "reply": DONE, "try": {"steps": [{"do": "点 Mac 菜单栏右上角的 OrbStack 图标，选「Start」", "expect": "变亮", "noShot": "不能截"}]}}
LOGIN = {"todo": "请你在 Mac Studio 终端重新登录 Claude 账号", "ifNot": "不处理就一直停", "see": {"text": "掉线了"},
         "reply": DONE, "try": {"steps": [{"do": "在 Mac Studio 打开终端，用账号登录并点同意", "expect": "登录成功", "noShot": "不能截"}]}}


class CuTriedGateTests(CliTestCase):
    def setUp(self):
        CliTestCase.setUp(self)
        self.srv.route("POST", "/cards", (200, {"version": 1, "card": {"id": "C-901"}}))

    def issue(self, body, *extra):
        p = self.tmpfile("card.json", json.dumps(body, ensure_ascii=False))
        return self.run_cli("card", "issue", "--ticket", "T-480", "--kind", "unblock", "--json", p, *extra, why_default=False)

    def log_lines(self):
        p = os.path.join(self.tmp, "DigitaqAgent/kit-staging/handover/_logs/owner-ask-gate.jsonl")
        if not os.path.exists(p):
            return []
        with open(p, encoding="utf-8") as f:
            return [json.loads(l) for l in f if l.strip()]

    def test_start_program_without_receipt_refused(self):
        r = self.issue(OBS)
        self.assertEqual(r.code, 2, r.err)
        self.assertEqual(r.err_json()["error"]["code"], "owner_ask_gate")
        self.assertIn("--cu-tried", r.err)
        self.assertEqual(self.srv.reqs("POST", "/cards"), [])

    def test_login_card_not_refused(self):
        r = self.issue(LOGIN)
        self.assertEqual(r.code, 0, r.err)

    def test_cu_tried_passes_logs_and_shows(self):
        body = dict(OBS)
        r = self.issue(body, "--cu-tried", "CU 点开菜单要指纹，点不动，图 `/tmp/cu.png`")
        self.assertEqual(r.code, 0, r.err)
        sent = json.loads(self.srv.reqs("POST", "/cards")[0].raw)
        self.assertNotIn("cuTried", sent)
        self.assertIn("Computer Use", json.dumps(sent["more"], ensure_ascii=False))
        self.assertEqual(sent["more"][-1][0], "为什么只能你做")
        self.assertEqual(self.log_lines()[0]["result"], "let-through")

    def test_misblock_passes_and_logs(self):
        r = self.issue(OBS, "--misblock", "程序误拦：这是别的机器")
        self.assertEqual(r.code, 0, r.err)
        self.assertEqual(self.log_lines()[0]["result"], "misblock")
