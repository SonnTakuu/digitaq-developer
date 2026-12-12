"""T-379 制度三：要他回的卡必须写「为什么只能他定」的类别（owner_why_gate）。"""
import json
import os

from helpers import CliTestCase

TWO = {"mode": "choice", "options": [
    {"key": "a", "title": "开公开链接", "sub": "谁拿到链接都能装"},
    {"key": "b", "title": "只发给指定家人", "sub": "只有这几个人能装"}]}


class OwnerWhyGateTests(CliTestCase):
    def setUp(self):
        CliTestCase.setUp(self)
        self.srv.route("POST", "/cards", (200, {"version": 1, "card": {"id": "C-901"}}))
        self.srv.route("GET", "/cards/C-901", (200, {"card": {"id": "C-901", "ticket": "T-236", "kind": "canary",
                                                             "see": {"text": "原背景"}, "reply": TWO}}))
        self.srv.route("PATCH", "/cards/C-901", (200, {"version": 2, "card": {"id": "C-901"}}))

    def card(self, reply=TWO, kind="canary", *extra):
        body = {"todo": "Developer 的发布页，选一种发布方式", "ifNot": "不回就先不发", "see": {"text": "背景"},
                "reply": reply, "try": {"none": "只选一项"}}
        p = self.tmpfile("card.json", json.dumps(body, ensure_ascii=False))
        return self.run_cli("card", "issue", "--ticket", "T-236", "--kind", kind, "--json", p, *extra, why_default=False)

    def log_lines(self):
        p = os.path.join(self.tmp, "DigitaqAgent/kit-staging/handover/_logs/owner-ask-gate.jsonl")
        if not os.path.exists(p):
            return []
        with open(p, encoding="utf-8") as f:
            return [json.loads(l) for l in f if l.strip()]

    def test_choice_without_category_refused(self):
        r = self.card()
        self.assertEqual(r.code, 2, r.err)
        self.assertEqual(r.err_json()["error"]["code"], "owner_why_gate")
        self.assertIn("--why-owner", r.err)
        self.assertEqual(self.srv.reqs("POST", "/cards"), [])

    def test_plan_choice_without_category_refused(self):
        r = self.card(TWO, "plan")
        self.assertEqual(r.err_json()["error"]["code"], "owner_why_gate")

    def test_why_owner_passes_and_logs(self):
        r = self.card(TWO, "canary", "--why-owner", "前台授权")
        self.assertEqual(r.code, 0, r.err)
        sent = json.loads(self.srv.reqs("POST", "/cards")[0].raw)
        self.assertNotIn("whyOwner", sent)
        log = self.log_lines()
        self.assertEqual(len(log), 1)
        self.assertEqual(log[0]["whyOwner"], "前台授权")
        self.assertEqual(log[0]["result"], "let-through")

    def test_why_owner_in_json_popped(self):
        body = {"todo": "Developer 的发布页，选一种发布方式", "ifNot": "不回就先不发", "see": {"text": "背景"}, "reply": TWO,
                "try": {"none": "只选一项"}, "whyOwner": "等多久"}
        p = self.tmpfile("card.json", json.dumps(body, ensure_ascii=False))
        r = self.run_cli("card", "issue", "--ticket", "T-236", "--kind", "canary", "--json", p, why_default=False)
        self.assertEqual(r.code, 0, r.err)
        self.assertNotIn("whyOwner", json.loads(self.srv.reqs("POST", "/cards")[0].raw))
        self.assertEqual(self.log_lines()[0]["whyOwner"], "等多久")

    def test_tradeoff_feel_counts_as_taste(self):
        r = self.card(TWO, "canary", "--tradeoff", "手感", "--tradeoff-note", "一个更跟手，一个更稳")
        self.assertEqual(r.code, 0, r.err)
        self.assertEqual(self.log_lines()[0]["whyOwner"], "手感口味")

    def test_owner_call_delete_data_counts_as_data_risk(self):
        r = self.card(TWO, "canary", "--owner-call", "删数据")
        self.assertEqual(r.code, 0, r.err)
        self.assertEqual(self.log_lines()[0]["whyOwner"], "数据风险")

    def test_owner_only_counts_as_given(self):
        r = self.card({"mode": "approve"}, "unblock", "--owner-only", "系统授权只能在他本人的指纹下点")
        self.assertEqual(r.code, 0, r.err)
        self.assertEqual(self.log_lines()[0]["whyOwner"], "前台授权")

    def test_unknown_category_is_usage_error(self):
        r = self.card(TWO, "canary", "--why-owner", "我觉得好")
        self.assertEqual(r.code, 1, r.err)
        self.assertIn("--why-owner 只能是", r.err)

    def test_pass_notice_card_not_judged(self):
        r = self.run_cli("card", "issue", "--ticket", "T-236", "--kind", "canary", "--todo", "已经定了，知会一下",
                         "--if-not", "无需回复", "--try-none", "不用做什么", "--mode", "pass", why_default=False)
        self.assertEqual(r.code, 0, r.err)

    def test_release_card_not_judged(self):
        r = self.card(TWO, "release")
        self.assertNotIn("owner_why_gate", r.err)

    def test_revise_without_reply_not_judged(self):
        r = self.run_cli("card", "revise", "C-901", "--todo", "改一句说明", why_default=False)
        self.assertEqual(r.code, 0, r.err)

    def test_revise_with_reply_without_category_refused(self):
        p = self.tmpfile("r.json", json.dumps({"reply": TWO}, ensure_ascii=False))
        r = self.run_cli("card", "revise", "C-901", "--json", p, why_default=False)
        self.assertEqual(r.err_json()["error"]["code"], "owner_why_gate")
        self.assertEqual(self.srv.reqs("PATCH", "/cards/C-901"), [])
