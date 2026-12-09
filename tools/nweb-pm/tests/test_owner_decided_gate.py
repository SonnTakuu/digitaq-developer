"""Owner-decided gate (t_96c67fc1): a card asking the Owner about test accounts / test passwords is refused;
things only he can do (re-login, codes, quota, deleting data, spending, publishing) still go out."""
import json
import os

from helpers import CliTestCase

HERE = os.path.dirname(os.path.abspath(__file__))
TOPICS = os.path.join(os.path.dirname(HERE), "owner-decided-topics.json")

# C-270 as it was issued on 11-29 08:50 (T-104), verbatim
C270 = {
    "todo": "请选一下：T-104 两个新测试站的普通测试会员，用随机生成的新密码，还是用你之前说的“指定测试密码”。",
    "ifNot": "不回就继续卡着，两个新测试站的网页对照做不了；其他工作不受影响。",
    "see": {"text": "你 02:18 定过：测试号由团队自建，用你指定的测试密码，不问你要密码。但团队共用保险库和规则里都找不到这个指定密码存在哪，运维因此不敢改用随机密码，两站会员登录一直卡着。两种做法都只动团队自建的这两台测试站，权限不变，只能写测试视频库。"},
    "reply": {"mode": "choice", "options": [
        {"key": "random", "title": "用随机新密码", "sub": "运维现生成、直接存进团队共用保险库，一站一条，谁都不经手明文；以后测试号都这样办。缺点：你自己要登录测试站时得从保险库里取。", "rec": True},
        {"key": "yours", "title": "用我指定的那个", "sub": "请在回复里只写它存在哪（例如哪个保险库条目名）；不要把密码本身发在卡上。我们从那里取用。", "rec": False}]},
    "try": {"steps": [], "none": "不用打开测试站，只在卡上选一项。"},
}


class OwnerDecidedGateTests(CliTestCase):
    def setUp(self):
        CliTestCase.setUp(self)
        self.srv.route("POST", "/cards", (200, {"version": 1, "card": {"id": "C-901"}}))
        self.srv.route("GET", "/cards/C-901", (200, {"card": {"id": "C-901", "ticket": "T-104", "kind": "unblock",
                                                             "reply": {"mode": "choice"}}}))
        self.srv.route("GET", "/cards/C-902", (200, {"card": {"id": "C-902", "ticket": "T-104", "kind": "release",
                                                             "reply": {"mode": "pass"}}}))
        self.srv.route("PATCH", "/cards/C-901", (200, {"version": 2, "card": {"id": "C-901"}}))
        self.srv.route("PATCH", "/cards/C-902", (200, {"version": 2, "card": {"id": "C-902"}}))

    def issue_json(self, body, kind="unblock", **kw):
        p = self.tmpfile("card.json", json.dumps(body, ensure_ascii=False))
        return self.run_cli("card", "issue", "--ticket", "T-104", "--kind", kind, "--json", p, **kw)

    def refused(self, r):
        self.assertEqual(r.code, 2, r.err)
        err = r.err_json()["error"]
        self.assertEqual(err["code"], "owner_decided_gate")
        self.assertIn("甲方要求已定：用指定测试密码、不问他；取不到时照 PM 说明办", err["message"])
        return err

    # ---- refused
    def test_c270_verbatim_refused(self):
        r = self.issue_json(C270)
        err = self.refused(r)
        self.assertIn("todo", err["message"])
        self.assertEqual(self.srv.reqs("POST", "/cards"), [])

    def test_agent_account_password_refused(self):
        r = self.run_cli("card", "issue", "--ticket", "T-104", "--kind", "unblock",
                         "--todo", "请定一下：Developer 上给 agent 建的登录账号用什么密码", "--if-not", "不回就先停着",
                         "--try-none", "只选一项", "--option", "a::随机生成", "--option", "b::你来给一个")
        self.refused(r)
        self.assertEqual(self.srv.reqs("POST", "/cards"), [])

    def test_test_login_in_option_refused(self):
        body = {"todo": "请选下一步怎么办", "ifNot": "不回就先停着",
                "reply": {"mode": "choice", "options": [{"key": "a", "title": "先等等", "sub": ""},
                                                        {"key": "b", "title": "把测试站的登录密码发给我们", "sub": ""}]},
                "try": {"none": "只选一项"}}
        err = self.refused(self.issue_json(body))
        self.assertIn("reply.options[1].title", err["message"])

    def test_revise_adding_question_refused(self):
        r = self.run_cli("card", "revise", "C-901", "--todo", "请告诉我们测试账号的密码放在哪")
        self.refused(r)
        self.assertEqual(self.srv.reqs("PATCH", "/cards/C-901"), [])

    # ---- let through
    def test_relogin_on_cs_passes(self):
        r = self.run_cli("card", "issue", "--ticket", "T-104", "--kind", "unblock",
                         "--todo", "请你在 CS 上重新登录 Claude 账户，登录页已经打开", "--if-not", "不登录就继续用另外两个账户",
                         "--try-none", "登录完点「做好了」", "--mode", "done")
        self.assertNotIn("owner_decided_gate", r.err)
        self.assertEqual(len(self.srv.reqs("POST", "/cards")), 1, r.err)

    def test_owner_only_things_pass(self):
        for todo in ("请你重新登录测试站管理后台，验证码发到你手机上了",
                     "这周额度快用完了，要不要买一个月 GPT 套餐",
                     "要不要删除你的旧测试账号里的照片"):
            p = self.tmpfile("c.json", json.dumps({"todo": todo, "ifNot": "不回就不动", "try": {"none": "只选一项"},
                                                   "reply": {"mode": "yesno", "items": [{"q": "同意吗"}]}}, ensure_ascii=False))
            r = self.run_cli("card", "issue", "--ticket", "T-104", "--kind", "unblock", "--json", p)
            self.assertNotIn("owner_decided_gate", r.err, todo)

    def test_no_answer_release_card_not_checked(self):
        r = self.issue_json({"todo": "测试会员登录页上线了", "ifNot": "不看也不影响使用；有问题直接在这张卡上说。",
                             "see": {"text": "用测试账号登录就能看到"}, "reply": {"mode": "pass"},
                             "try": {"steps": [{"do": "打开会员页", "expect": "能看到"}]}}, kind="release")
        self.assertNotIn("owner_decided_gate", r.err)
        self.assertEqual(len(self.srv.reqs("POST", "/cards")), 1, r.err)

    def test_revise_pass_card_not_checked(self):
        r = self.run_cli("card", "revise", "C-902", "--see-text", "用测试账号登录就能看到")
        self.assertNotIn("owner_decided_gate", r.err)
        self.assertEqual(len(self.srv.reqs("PATCH", "/cards/C-902")), 1, r.err)

    def test_try_steps_and_unrelated_password_word_pass(self):
        # "不要发送密码" alone, and a test step mentioning a test account, are not a question about test passwords
        r = self.issue_json({"todo": "请选择：先补快照再继续，还是先暂缓", "ifNot": "不回就暂停写入测试",
                             "see": {"text": "外置盘还没有能读回的快照"},
                             "reply": {"mode": "choice", "options": [{"key": "a", "title": "补快照后继续", "sub": "多等约十分钟再测"},
                                                                     {"key": "b", "title": "先暂缓", "sub": "保留成果，先不测"}]},
                             "try": {"none": "不用安装或测试，只选下一步；不要发送密码。"},
                             # t_23b8d621: a do / don't-do card now needs a stated trade-off to go out at all
                             "tradeoff": {"kind": "等多久", "note": "补快照要多等约十分钟"}})
        self.assertNotIn("owner_decided_gate", r.err)
        self.assertEqual(len(self.srv.reqs("POST", "/cards")), 1, r.err)

    def test_background_mention_passes(self):
        # C-241 (11-28): the question is about a separate board; 测试账号 only shows up in the background text
        r = self.issue_json({"todo": "是否另设一个与私人聊天分开的测试看板？", "ifNot": "不回就先放下",
                             "see": {"text": "另设看板超出只建测试账号和对话的范围。"},
                             "reply": {"mode": "choice", "options": [{"key": "a", "title": "另设测试看板", "sub": "只用测试数据"},
                                                                     {"key": "b", "title": "先放下", "sub": "不搭建"}]},
                             "try": {"none": "只选一项"},
                             "tradeoff": {"kind": "手感", "note": "另设看板要多认一个入口"}})
        self.assertNotIn("owner_decided_gate", r.err)
        self.assertEqual(len(self.srv.reqs("POST", "/cards")), 1, r.err)

    def test_make_up_a_password_refused(self):
        # C-266 (11-28): asked him to make up the test sites' admin password himself
        r = self.issue_json({"todo": "在 CS 桌面双击「T-104 设管理员密码」，自定一个密码输两次（约 30 秒）",
                             "ifNot": "不做就继续卡着", "reply": {"mode": "done"}, "try": {"none": "双击就行"}})
        self.refused(r)

    def test_broken_word_list_refuses_with_hint(self):
        bad = self.tmpfile("bad.json", "{not json")
        r = self.issue_json({"todo": "请选一项", "ifNot": "不回就停", "try": {"none": "只选"}},
                            env={"NWEB_PM_DECIDED_FILE": bad})
        self.assertEqual(r.code, 2, r.err)
        self.assertIn("词表读不了", r.err)

    def test_word_list_is_valid(self):
        with open(TOPICS, encoding="utf-8") as f:
            data = json.load(f)
        self.assertEqual([t["id"] for t in data["topics"]], ["test-credentials"])
