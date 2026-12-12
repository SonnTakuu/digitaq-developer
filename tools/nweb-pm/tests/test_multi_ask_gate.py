"""Multi-ask gate (t_e9857cab, e161): a single-choice card that packs several independent decisions is refused and
told to use one yes / no row per decision or one card each; one-thing choice cards and yes / no cards go out;
--misblock lets a wrong refusal through and is logged."""
import json
import os

from helpers import CliTestCase

MSG = "这张卡里有几件独立的决定，请改成逐行要／不要（每行一个开关），或拆成每件一张"

# C-336 (T-293) as issued 11-29 22:29, todo and options verbatim (subs shortened, D-codes left out)
C336 = {
    "todo": "三个产品换组件方案第 2 版（小修后），请你定 4 件事：①动态卡片「谁能看」图标旁写不写字；②Sora、③Developer、④NWEB 各自按推荐全做还是先做小改。四项都按推荐就点第一个；想改哪项，在卡上说编号就行，比如「①只放图标，④先做小改」。",
    "ifNot": "不回的话方案停在这一步。",
    "reply": {"mode": "choice", "options": [
        {"key": "x1", "title": "① 图标旁写字（推荐）", "sub": "另一种是只放图标、按住看字", "rec": True},
        {"key": "s", "title": "② Sora 按推荐全做", "sub": "先做小改则 7 处排到下一轮"},
        {"key": "d", "title": "③ Developer 按推荐全做", "sub": "先做小改则两处排到下一轮"},
        {"key": "w", "title": "④ NWEB 按推荐全做", "sub": "先做小改则「我的手记」先留着"}]},
    "try": {"none": "只选一项"},
    "see": {"text": "位置：Sora 动态页。"},
}
# C-346 (T-327) verbatim: one thing, two alternatives
C346 = {
    "todo": "看 NWEB 内屏竖屏的界面方案（浏览器按尺寸做的示意），定一件事：标签栏留在上面（A）还是挪到下面（B）。点选一个就行。",
    "ifNot": "不回就保持现在的样子。",
    "reply": {"mode": "choice", "options": [
        {"key": "a", "title": "A 标签栏留上面，边栏按钮并进最左", "sub": "只改顶上一行"},
        {"key": "b", "title": "B 标签栏挪到下面", "sub": "拇指更好够"}]},
    "try": {"none": "只选一项"},
}
# C-276 (T-252): numbered alternatives of one question must still go out
C276 = {
    "todo": "看 Developer 额度页方案第 2 版，只定一件事：五种排法用哪一种。推荐①「按账号看」",
    "ifNot": "不选的话，额度页保持现状。",
    "reply": {"mode": "choice", "options": [
        {"key": "a", "title": "① 按账号看", "sub": "账号位置固定", "rec": True},
        {"key": "b", "title": "② 并排比周余量", "sub": "同一列比条的长短"},
        {"key": "c", "title": "③ 先挑能用的账号", "sub": "能用的排在一起"}]},
    "try": {"none": "只选一项"},
}
YESNO = {
    "todo": "三个产品换组件方案第 2 版，请逐行点要／不要",
    "ifNot": "不回的话方案停在这一步。",
    "reply": {"mode": "yesno", "items": [
        {"q": "① Sora 动态页「谁能看」图标旁写字", "rec": True}, {"q": "②Sora 按推荐全做", "rec": True},
        {"q": "③Developer 按推荐全做", "rec": True}, {"q": "④NWEB 按推荐全做", "rec": True}]},
    "try": {"none": "逐行点"},
}


class MultiAskGateTests(CliTestCase):
    def setUp(self):
        CliTestCase.setUp(self)
        self.srv.route("POST", "/cards", (200, {"version": 1, "card": {"id": "C-901"}}))
        self.srv.route("GET", "/cards/C-901", (200, {"card": dict(C336, id="C-901", ticket="T-293", kind="plan")}))
        self.srv.route("PATCH", "/cards/C-901", (200, {"version": 2, "card": {"id": "C-901"}}))

    def issue(self, body, *extra):
        p = self.tmpfile("card.json", json.dumps(body, ensure_ascii=False))
        return self.run_cli("card", "issue", "--ticket", "T-293", "--kind", "plan", "--json", p, *extra)

    def check(self, body, *extra):
        p = self.tmpfile("draft.json", json.dumps(body, ensure_ascii=False))
        return self.run_cli("card", "check", "--json", p, *extra)

    def log_lines(self):
        p = os.path.join(self.tmp, "DigitaqAgent/kit-staging/handover/_logs/multi-ask-gate.jsonl")
        if not os.path.exists(p):
            return []
        with open(p, encoding="utf-8") as f:
            return [json.loads(l) for l in f if l.strip()]

    def refused(self, r):
        self.assertEqual(r.code, 2, r.err)
        err = r.err_json()["error"]
        self.assertEqual(err["code"], "multi_ask_gate")
        self.assertIn(MSG, err["message"])
        return err

    def test_c336_issue_refused_and_logged(self):
        err = self.refused(self.issue(C336))
        self.assertIn("定 4 件事", err["message"])
        self.assertEqual(self.srv.reqs("POST", "/cards"), [])
        self.assertEqual([l["kind"] for l in self.log_lines()], ["returned"])

    def test_c336_check_refused_not_logged(self):
        self.refused(self.check(C336))
        self.assertEqual(self.log_lines(), [])

    def test_option_with_two_numbers_refused(self):
        body = dict(C346, todo="请选下一步", reply={"mode": "choice", "options": [
            {"key": "a", "title": "①②都按推荐", "sub": "两项都做"}, {"key": "b", "title": "只做①", "sub": "②不做"}]})
        err = self.refused(self.check(body))
        self.assertIn("两个以上的事项编号", err["message"])

    def test_all_recommended_in_title_refused(self):
        body = dict(C346, todo="请定：第一项要不要写字；第二项要不要全做", reply={"mode": "choice", "options": [
            {"key": "a", "title": "全部按推荐", "sub": "两项都按推荐"}, {"key": "b", "title": "第一项不写字", "sub": "其余照推荐"}]})
        err = self.refused(self.check(body))
        self.assertIn("全部按推荐", err["message"])

    def test_one_thing_cards_pass(self):
        for body in (C346, C276):
            r = self.check(body)
            self.assertEqual(r.code, 0, r.err)

    def test_yesno_rows_pass(self):
        r = self.issue(YESNO)
        self.assertEqual(r.code, 0, r.err)
        self.assertEqual(len(self.srv.reqs("POST", "/cards")), 1)

    def test_misblock_lets_through_and_logs(self):
        r = self.issue(C336, "--misblock", "程序误拦：测试")
        self.assertEqual(r.code, 0, r.err)
        sent = json.loads(self.srv.reqs("POST", "/cards")[0].raw)
        self.assertNotIn("misblock", sent)
        lines = self.log_lines()
        self.assertEqual([l["kind"] for l in lines], ["misblock"])
        self.assertEqual(lines[0]["reason"], "程序误拦：测试")

    def test_misblock_in_json_body(self):
        r = self.issue(dict(C336, misblock="程序误拦：JSON 里写"))
        self.assertEqual(r.code, 0, r.err)
        self.assertNotIn("misblock", json.loads(self.srv.reqs("POST", "/cards")[0].raw))

    def test_revise_options_judged_with_existing_todo(self):
        p = self.tmpfile("r.json", json.dumps({"reply": C336["reply"]}, ensure_ascii=False))
        r = self.run_cli("card", "revise", "C-901", "--json", p)
        self.refused(r)
        self.assertEqual(self.srv.reqs("PATCH", "/cards/C-901"), [])

    def test_revise_leaving_question_alone_not_judged(self):
        p = self.tmpfile("r.json", json.dumps({"ifNot": "不回就停着"}, ensure_ascii=False))
        r = self.run_cli("card", "revise", "C-901", "--json", p)
        self.assertEqual(r.code, 0, r.err)
