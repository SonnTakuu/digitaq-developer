"""t_7777382c (e111): checklist codes (D9, S3, I-020) in the places he is asked / picks are refused with how to
rewrite them; every option says what picking it leads to. Background text is not checked (A4, M4, H264)."""
import json

from helpers import CliTestCase

GOOD = {
    "todo": "T-293：NWEB 页头的项目切换，选一种做法",
    "ifNot": "不回就照推荐的做",
    "see": {"text": "背景：打印用 A4 纸；新机器是 M4；视频是 H264 编码。"},
    "reply": {"mode": "choice", "options": [
        {"key": "a", "title": "项目切换改用菜单", "sub": "顶上少一排按钮，切换要多点一下", "rec": True},
        {"key": "b", "title": "保留一排横向按钮", "sub": "一眼能看到全部项目，但窄屏要左右滑"}]},
    "try": {"none": "只选一项"},
}


class ChecklistCodeGateTests(CliTestCase):
    def setUp(self):
        CliTestCase.setUp(self)
        self.srv.route("POST", "/cards", (200, {"version": 1, "card": {"id": "C-901"}}))
        self.srv.route("GET", "/cards/C-901", (200, {"card": {"id": "C-901", "ticket": "T-293", "kind": "plan"}}))
        self.srv.route("PATCH", "/cards/C-901", (200, {"version": 2, "card": {"id": "C-901"}}))

    def issue(self, body, kind="plan"):
        p = self.tmpfile("card.json", json.dumps(body, ensure_ascii=False))
        return self.run_cli("card", "issue", "--ticket", "T-293", "--kind", kind, "--json", p)

    def check(self, body):
        return self.run_cli("card", "check", "--json", self.tmpfile("draft.json", json.dumps(body, ensure_ascii=False)))

    def err(self, r, code):
        self.assertEqual(r.code, 2, r.err)
        e = r.err_json()["error"]
        self.assertEqual(e["code"], code, r.err)
        return e

    def with_option(self, i, **kw):
        body = json.loads(json.dumps(GOOD))
        body["reply"]["options"][i].update(kw)
        return body

    # ---- checklist codes refused
    def test_code_in_option_sub_refused_with_how_to_fix(self):
        e = self.err(self.issue(self.with_option(1, sub="另一种做法见 D9")), "internal_id_gate")
        self.assertIn("D9（在 reply.options[1].sub）", e["message"])
        self.assertIn("把「D9」写成「项目切换改用菜单」", e["message"])
        self.assertIn("一件事一道题，用逐项提问（items）发", e["message"])
        self.assertEqual(e["ids"], ["D9"])
        self.assertEqual(self.srv.reqs("POST", "/cards"), [])

    def test_dash_code_in_option_title_and_item_and_todo_refused(self):
        body = self.with_option(0, title="I-020 改用菜单")
        e = self.err(self.issue(body), "internal_id_gate")
        self.assertIn("I-020", e["message"])
        body = dict(GOOD, reply={"mode": "yesno", "items": [{"key": "x", "q": "S12 要不要做"}]})
        self.assertIn("S12", self.err(self.issue(body), "internal_id_gate")["message"])
        self.assertIn("S3", self.err(self.issue(dict(GOOD, todo="请定 S3 怎么做")), "internal_id_gate")["message"])

    def test_revise_with_code_refused(self):
        r = self.run_cli("card", "revise", "C-901", "--todo", "改成按 D9 做")
        self.assertIn("D9", self.err(r, "internal_id_gate")["message"])
        self.assertEqual(self.srv.reqs("PATCH", "/cards/C-901"), [])

    # ---- let through
    def test_t_number_and_notes_pass(self):
        r = self.issue(GOOD)
        self.assertEqual(r.code, 0, r.err)
        self.assertEqual(len(self.srv.reqs("POST", "/cards")), 1)

    def test_background_and_let_through_words_pass(self):
        body = self.with_option(0, sub="M4 机器上打开更快，H264 视频照常放")
        body["see"]["text"] = "背景里写 D9、S3 也不查：A4 纸、M4。"
        r = self.issue(body)
        self.assertEqual(r.code, 0, r.err)

    def test_lookalikes_pass(self):
        # USB-C, HDR10, 1080P, lower-case, codes glued to a word: not checklist codes
        r = self.issue(self.with_option(0, sub="USB-C 口、HDR10、1080P、iPhone15、ABC-123 都不算"))
        self.assertEqual(r.code, 0, r.err)

    # ---- option notes
    def test_option_without_note_refused(self):
        e = self.err(self.issue(self.with_option(1, sub="  ")), "option_note_gate")
        self.assertIn("「保留一排横向按钮」下面没有说明", e["message"])
        self.assertIn("每个选项下面写一句选了会怎样", e["message"])
        self.assertEqual(self.srv.reqs("POST", "/cards"), [])

    def test_flag_option_without_sub_refused(self):
        r = self.run_cli("card", "issue", "--ticket", "T-293", "--kind", "plan", "--todo", "选一种", "--if-not", "照推荐",
                         "--try-none", "只选一项", "--option", "a::菜单::少一排按钮", "--option", "b::横排")
        self.assertIn("横排", self.err(r, "option_note_gate")["message"])

    def test_revise_options_without_note_refused(self):
        p = self.tmpfile("r.json", json.dumps({"reply": {"mode": "choice", "options": [
            {"key": "a", "title": "菜单", "sub": "少一排按钮"}, {"key": "b", "title": "横排"}]}}, ensure_ascii=False))
        self.err(self.run_cli("card", "revise", "C-901", "--json", p), "option_note_gate")
        self.assertEqual(self.srv.reqs("PATCH", "/cards/C-901"), [])

    # ---- rehearsal (card check writes nothing)
    def test_card_check_rehearses_both_rules(self):
        self.err(self.check(self.with_option(1, sub="见 D9")), "internal_id_gate")
        self.err(self.check(self.with_option(1, sub="")), "option_note_gate")
        r = self.check(GOOD)
        self.assertEqual(r.code, 0, r.err)
        self.assertEqual(self.srv.reqs("POST", "/cards"), [])
