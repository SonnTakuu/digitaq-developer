"""Owner-ask gate (t_23b8d621): a card that only offers do / don't-do on a technical question is refused and told to
go to the Supervisor; product judgement cards (proto / plan / release), cards with a stated trade-off, and the three
irreversible kinds (delete his data, spend, publish) and 请你做 cards with a why-only-you sentence go out."""
import json
import os

from helpers import CliTestCase

HERE = os.path.dirname(os.path.abspath(__file__))
WORDS = os.path.join(os.path.dirname(HERE), "defer-option-words.json")

# C-268 as issued on 11-29 03:20 (T-236), verbatim
C268 = {
    "todo": "请选择：补齐外置盘快照后继续验混选发帖，还是先暂缓这项验收。",
    "ifNot": "不回就保留成果，暂停写入测试。",
    "see": {"text": "情况有变：CS（10.0.0.1）内置盘空间已经够了（今天 14:30 我实测剩约 67 GB，要求 50 GB）。现在只差一项：动态和附件所在的外置盘「SSD ExtData」还没有能读回的整盘快照，所以测试发帖前没有可靠的退路。这块盘被系统备份排除在外，拍快照需要额外的系统权限，团队不绕过。"},
    "reply": {"mode": "choice", "options": [
        {"key": "resume", "title": "补齐快照后继续验", "sub": "只差外置盘一次性快照的授权入口；快照建好并能读回才测试。不删数据。", "rec": False},
        {"key": "pause", "title": "先暂缓", "sub": "保留成果和备份，不安装、不上传、不发帖、不发布。", "rec": False}]},
    "try": {"steps": [], "none": "不用安装或测试，只选下一步；不要发送密码。"},
}

# C-276 (T-252, plan, five options) and C-267 (T-262, proto, approve): must still go out
C276 = {
    "todo": "看 AI 额度显示方案第 2 版，只定一件事：五种排法用哪一种。推荐①「按账号看」",
    "ifNot": "不选的话，额度页保持现状，这件事停在方案这一步，不开始做。",
    "see": {"text": "这是 AI 额度怎么显示的方案第 2 版。", "link": {"url": "https://example.com/t252-quota-v2/index.html"}, "label": "打开方案第 2 版"},
    "reply": {"mode": "choice", "options": [
        {"key": "a", "title": "① 按账号看", "sub": "账号位置固定", "rec": True},
        {"key": "b", "title": "② 并排比周余量", "sub": "同一列比条的长短", "rec": False},
        {"key": "c", "title": "③ 先挑能用的账号", "sub": "能用的排在一起", "rec": False},
        {"key": "d", "title": "④ 先查用不了的原因", "sub": "用不了的排前面", "rec": False},
        {"key": "e", "title": "⑤ 看什么时候恢复", "sub": "按预计恢复时间分组", "rec": False}]},
    "try": {"steps": [], "none": "不用装东西，手机打开页面看图即可。"},
}
C267 = {
    "todo": "请试 MINI Island 第三版，决定书架、续读和给阿青发令的玩法是否按这版定下来。",
    "ifNot": "不回就保留第三版，不定稿，不开始正式开发。",
    "see": {"text": "只试网页玩法：故事、顾问和语音均为演示，不会录音，也不是真实账号同步。"},
    "reply": {"mode": "approve"},
    "try": {"steps": [{"do": "点「新建一本书」，改约定后请顾问拟稿，再确认", "expect": "原文不会被挤掉，书架多一册。"}]},
}
SPEND = {
    "todo": "额度今天上午用完：选「先不加购」还是「给 Ultra 额外用量充值」",
    "ifNot": "不回就先不加购，等明天额度恢复。",
    "reply": {"mode": "choice", "options": [
        {"key": "no", "title": "先不加购", "sub": "等明天恢复，今天下午停约 4 小时"},
        {"key": "buy", "title": "给 Ultra 额外用量充值", "sub": "约 20 美元，马上接着做"}]},
    "try": {"none": "只选一项"},
}


class OwnerAskGateTests(CliTestCase):
    def setUp(self):
        CliTestCase.setUp(self)
        self.srv.route("POST", "/cards", (200, {"version": 1, "card": {"id": "C-901"}}))
        self.srv.route("GET", "/cards/C-901", (200, {"card": {"id": "C-901", "ticket": "T-236", "kind": "unblock",
                                                             "see": {"text": "原背景", "link": None, "images": []},
                                                             "reply": {"mode": "choice", "options": [
                                                                 {"key": "a", "title": "补快照后继续"}, {"key": "b", "title": "改用测试库"}]}}}))
        self.srv.route("PATCH", "/cards/C-901", (200, {"version": 2, "card": {"id": "C-901"}}))

    def issue_json(self, body, kind="unblock", *extra, **kw):
        p = self.tmpfile("card.json", json.dumps(body, ensure_ascii=False))
        return self.run_cli("card", "issue", "--ticket", "T-236", "--kind", kind, "--json", p, *extra, **kw)

    def refused(self, r):
        self.assertEqual(r.code, 2, r.err)
        err = r.err_json()["error"]
        self.assertEqual(err["code"], "owner_ask_gate")
        self.assertIn("交 Supervisor 裁", err["message"])
        self.assertIn("sv_note.py", err["message"])
        self.assertEqual(self.srv.reqs("POST", "/cards"), [])
        return err

    def sent(self, r):
        self.assertEqual(r.code, 0, r.err)
        reqs = self.srv.reqs("POST", "/cards")
        self.assertEqual(len(reqs), 1, r.err)
        return json.loads(reqs[0].raw)

    def log_lines(self):
        p = os.path.join(self.tmp, "DigitaqAgent/kit-staging/handover/_logs/owner-ask-gate.jsonl")
        if not os.path.exists(p):
            return []
        with open(p, encoding="utf-8") as f:
            return [json.loads(l) for l in f if l.strip()]

    # ---- refused
    def test_c268_verbatim_refused(self):
        err = self.refused(self.issue_json(C268))
        self.assertIn("「先暂缓」只是暂缓／不做", err["message"])
        self.assertEqual(err["options"], ["补齐快照后继续验", "先暂缓"])

    def test_single_option_refused(self):
        body = dict(C268, reply={"mode": "choice", "options": [{"key": "a", "title": "补快照后继续"}]})
        err = self.refused(self.issue_json(body))
        self.assertIn("只有 1 个选项", err["message"])

    def test_unblock_approve_refused(self):
        body = dict(C268, reply={"mode": "approve"})
        err = self.refused(self.issue_json(body))
        self.assertIn("同意／不同意", err["message"])

    def test_canary_choice_in_scope(self):
        body = dict(C268, reply={"mode": "choice", "options": [{"key": "a", "title": "现在重开"}, {"key": "b", "title": "不动它"}]})
        self.refused(self.issue_json(body, "canary"))

    def test_flags_build_the_same_card(self):
        r = self.run_cli("card", "issue", "--ticket", "T-236", "--kind", "unblock", "--todo", "请选择下一步",
                         "--if-not", "不回就停着", "--try-none", "只选一项",
                         "--option", "a::同意，凌晨做", "--option", "b::不做")
        self.refused(r)

    def test_revise_to_do_or_not_refused(self):
        p = self.tmpfile("r.json", json.dumps({"reply": {"mode": "choice", "options": [
            {"key": "a", "title": "补快照后继续"}, {"key": "b", "title": "暂缓"}]}}, ensure_ascii=False))
        r = self.run_cli("card", "revise", "C-901", "--json", p)
        self.assertEqual(r.code, 2, r.err)
        self.assertIn("owner_ask_gate", r.err)
        self.assertEqual(self.srv.reqs("PATCH", "/cards/C-901"), [])

    def test_owner_only_without_reason_refused(self):
        r = self.issue_json(dict(C268, reply={"mode": "approve"}), "unblock", "--owner-only", "  ")
        self.assertEqual(r.code, 2, r.err)
        self.assertIn("为什么只能你做", r.err)

    def test_tradeoff_without_note_refused(self):
        r = self.issue_json(C268, "unblock", "--tradeoff", "等多久")
        self.assertEqual(r.code, 2, r.err)
        self.assertIn("--tradeoff-note", r.err)

    def test_broken_word_list_refuses(self):
        bad = self.tmpfile("bad.json", "{not json")
        r = self.issue_json(C268, env={"NWEB_PM_DEFER_FILE": bad})
        self.assertEqual(r.code, 2, r.err)
        self.assertIn("词表读不了", r.err)

    # ---- let through
    def test_c276_five_options_passes(self):
        self.sent(self.issue_json(dict(C276, todo="Developer 的额度页，选一种排法。"), "plan"))

    def test_c267_proto_approve_passes(self):
        # proto cards then meet the trial gate (walkthrough card id); this gate must not be the one that stops it
        r = self.issue_json(C267, "proto")
        self.assertNotIn("owner_ask_gate", r.err)
        self.assertIn("trial_gate", r.err)

    def test_release_and_plan_two_options_exempt(self):
        body = dict(C268, todo="NWEB 的发帖页，照这版做吗？",
                    reply={"mode": "choice", "options": [{"key": "a", "title": "照这版做", "sub": "按这版开工"}, {"key": "b", "title": "先不做", "sub": "停在方案这一步"}]})
        self.sent(self.issue_json(body, "plan"))

    def test_spending_marker_passes_and_logs(self):
        sent = self.sent(self.issue_json(SPEND, "unblock", "--owner-call", "花钱"))
        self.assertNotIn("ownerCall", sent)
        log = self.log_lines()
        self.assertEqual(len(log), 1)
        self.assertEqual(log[0]["ownerCall"], "花钱")
        self.assertEqual(log[0]["result"], "let-through")

    def test_tradeoff_sentence_shown_on_card(self):
        sent = self.sent(self.issue_json(C268, "unblock", "--tradeoff", "数据风险",
                                         "--tradeoff-note", "不补快照就能马上测，但万一出错你的动态没法退回"))
        self.assertTrue(sent["see"]["text"].startswith("两种做法差在你的数据风险：不补快照就能马上测"))
        self.assertIn("情况有变", sent["see"]["text"])
        self.assertEqual(self.log_lines()[0]["tradeoff"], "数据风险")

    def test_tradeoff_in_json_popped(self):
        body = dict(C268, tradeoff={"kind": "等多久", "note": "补快照要多等十分钟"})
        sent = self.sent(self.issue_json(body))
        self.assertNotIn("tradeoff", sent)
        self.assertTrue(sent["see"]["text"].startswith("两种做法差在要等多久：补快照要多等十分钟"))

    def test_owner_only_shown_on_card(self):
        sent = self.sent(self.issue_json(dict(C268, reply={"mode": "approve"}), "unblock",
                                         "--owner-only", "外置盘快照要在 CS 上用你的指纹点一次系统授权，团队点不了"))
        self.assertTrue(sent["see"]["text"].startswith("为什么要你本人做：外置盘快照要在 CS 上用你的指纹点一次"))
        self.assertEqual(self.log_lines()[0]["ownerOnly"], "外置盘快照要在 CS 上用你的指纹点一次系统授权，团队点不了")

    def test_two_real_options_pass(self):
        body = dict(C268, reply={"mode": "choice", "options": [
            {"key": "a", "title": "开公开链接，我自己发给家人", "sub": "谁拿到链接都能装"}, {"key": "b", "title": "我给你家人的 Apple ID 邮箱", "sub": "只有这几个人能装"}]})
        self.sent(self.issue_json(body))

    def test_three_options_with_defer_pass(self):
        body = dict(C268, reply={"mode": "choice", "options": [
            {"key": "a", "title": "三项已连好", "sub": "接着往下测"}, {"key": "b", "title": "没找到对应项", "sub": "团队再发图指给你"}, {"key": "c", "title": "暂时不改", "sub": "保持现在的样子"}]})
        self.sent(self.issue_json(body))

    def test_done_card_not_in_scope(self):
        r = self.run_cli("card", "issue", "--ticket", "T-236", "--kind", "unblock", "--todo", "请你在 CS 上重新登录",
                         "--if-not", "不登录就先用另外两个账户", "--try-none", "登录完点「做好了」", "--mode", "done")
        self.sent(r)

    def test_revise_text_only_not_judged(self):
        r = self.run_cli("card", "revise", "C-901", "--todo", "改一句说明")
        self.assertEqual(r.code, 0, r.err)
        self.assertEqual(len(self.srv.reqs("PATCH", "/cards/C-901")), 1)
        self.assertEqual(self.srv.reqs("GET", "/cards/C-901"), [])

    def test_revise_marker_puts_sentence_on_existing_see(self):
        p = self.tmpfile("r.json", json.dumps({"reply": {"mode": "choice", "options": [
            {"key": "a", "title": "补快照后继续", "sub": "多等十分钟"}, {"key": "b", "title": "暂缓", "sub": "先停着"}]}}, ensure_ascii=False))
        r = self.run_cli("card", "revise", "C-901", "--json", p, "--tradeoff", "等多久", "--tradeoff-note", "补快照多等十分钟")
        self.assertEqual(r.code, 0, r.err)
        sent = json.loads(self.srv.reqs("PATCH", "/cards/C-901")[0].raw)
        self.assertEqual(sent["see"], {"text": "两种做法差在要等多久：补快照多等十分钟\n\n原背景"})

    def test_word_list_is_valid(self):
        with open(WORDS, encoding="utf-8") as f:
            data = json.load(f)
        for w in ("暂缓", "先不", "不做", "暂停", "搁置", "取消", "保持现状"):
            self.assertTrue(any(w.startswith(x) or x == w for x in data["暂缓词"]), w)
