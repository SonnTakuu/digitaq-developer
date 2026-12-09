"""Internal id gate (t_d5b393da): text to the Owner must not carry C-numbers or t_ ids; commit ids only warn."""
import json
import os

from helpers import CliTestCase

OK_TEXT = "T-104：两站测试会员的密码用随机新密码还是你指定的"


class InternalIdGateTests(CliTestCase):
    def setUp(self):
        CliTestCase.setUp(self)
        self.sv_token = os.path.join(self.tmp, "sv-token")
        with open(self.sv_token, "w") as f:
            f.write(self.token + "\n")
        os.chmod(self.sv_token, 0o600)
        self.srv.route("GET", "/cards/C-270", (200, {"card": {"id": "C-270", "ticket": "T-104", "kind": "plan"}}))
        self.srv.route("POST", "/cards", (200, {"version": 1, "card": {"id": "C-901"}}))

    def refused(self, r, *ids):
        self.assertEqual(r.code, 2, r.err)
        err = r.err_json()["error"]
        self.assertEqual(err["code"], "internal_id_gate")
        self.assertIn("改成 T 编号或一句话事由，例如：T-104：", err["message"])
        for i in ids:
            self.assertIn(i, err["message"])

    # ---- refused
    def test_say_with_c_number_refused(self):
        r = self.run_cli("say", "--text", "日报「在等你的」：C-270 还在等你答")
        self.refused(r, "C-270", "这张卡属于 T-104")
        self.assertEqual(self.srv.reqs("POST", "/say"), [])

    def test_say_with_hermes_task_id_refused(self):
        r = self.run_cli("say", "--text", "已派开发 t_ee907fc1 在做")
        self.refused(r, "t_ee907fc1")
        self.assertEqual(self.srv.reqs("POST", "/say"), [])

    def test_sv_say_refused(self):
        r = self.run_cli("sv", "say", "--kind", "reply", "--text", "C-176、C-178 在等你试一下",
                         env={"NWEB_PM_SV_TOKEN_FILE": self.sv_token})
        self.refused(r, "C-176", "C-178")
        self.assertEqual(self.srv.reqs("POST", "/sv/say"), [])

    def test_card_issue_refused_in_any_owner_field(self):
        r = self.run_cli("card", "issue", "--ticket", "T-104", "--kind", "plan", "--todo", "定一件事",
                         "--if-not", "不回就停", "--try-none", "看图就行", "--see-text", "其余图在上一张卡 C-103 里")
        self.refused(r, "C-103", "see.text")
        self.assertEqual(self.srv.reqs("POST", "/cards"), [])

    def test_card_issue_json_more_refused_for_non_release(self):
        p = os.path.join(self.tmp, "card.json")
        with open(p, "w") as f:
            json.dump({"more": [["还要知道的", "子卡 t_936fdf33 不放行"]]}, f, ensure_ascii=False)
        r = self.run_cli("card", "issue", "--ticket", "T-104", "--kind", "plan", "--todo", "定一件事",
                         "--if-not", "不回就停", "--try-none", "看图就行", "--json", p)
        self.refused(r, "t_936fdf33")

    def test_card_revise_refused(self):
        r = self.run_cli("card", "revise", "C-270", "--todo", "回 C-260 上问的事")
        self.refused(r, "C-260")
        self.assertEqual(self.srv.reqs("PATCH", "/cards/C-270"), [])

    def test_msg_post_refused(self):
        r = self.run_cli("msg", "post", "--kind", "info", "--ticket", "T-104", "--text", "PM 还没处理你对 C-079 的批复")
        self.refused(r, "C-079")

    # ---- let through
    def test_say_with_t_number_passes(self):
        r = self.run_cli("say", "--text", OK_TEXT)
        self.assertEqual(r.code, 0, r.err)
        self.assertEqual(self.srv.reqs("POST", "/say")[0].json["text"], OK_TEXT)

    def test_lookalikes_pass(self):
        # USB-C, C-3 (one digit), ids with prefixes, t_ with too few hex chars: none is an internal card id
        txt = "USB-C 口；3 号区 C-3；ABC-123 型号；t_abc 不是卡号；变量 my_t_1234abcd"
        r = self.run_cli("say", "--text", txt)
        self.assertEqual(r.code, 0, r.err)

    def test_commit_id_only_hints(self):
        r = self.run_cli("say", "--text", "正式站已读回 0.31.0（提交 1f969b9e155a）")
        self.assertEqual(r.code, 0, r.err)
        self.assertIn("像提交号", r.err)
        self.assertEqual(len(self.srv.reqs("POST", "/say")), 1)

    def test_release_card_receipt_block_passes(self):
        # The release program puts the PM acceptance receipts into `more`; that block is let through.
        p = os.path.join(self.tmp, "release.json")
        with open(p, "w") as f:
            json.dump({"todo": "照片编辑上线了", "ifNot": "不看也不影响使用；有问题直接在这张卡上说。",
                       "see": {"text": "改了这些"}, "try": {"steps": [{"do": "打开相册", "expect": "能编辑"}]},
                       "reply": {"mode": "pass"},
                       "more": [["验过什么、在什么环境", "验收卡 t_12faaaad，原卡 C-270"]]}, f, ensure_ascii=False)
        r = self.run_cli("card", "issue", "--ticket", "T-104", "--kind", "release", "--json", p)
        self.assertNotIn("internal_id_gate", r.err)
        self.assertEqual(len(self.srv.reqs("POST", "/cards")), 1, r.err)

    # ---- internal commands are not affected
    def test_inbox_ack_note_not_affected(self):
        r = self.run_cli("inbox", "ack", "7", "--note", "已转 t_ee907fc1，C-270 照旧等")
        self.assertNotIn("internal_id_gate", r.err)
        self.assertEqual(len(self.srv.reqs("POST", "/inbox/ack")), 1)

    def test_ticket_fields_not_affected(self):
        r = self.run_cli("ticket", "set", "T-104", "--next", "等 C-270 的答复；子卡 t_936fdf33")
        self.assertEqual(r.code, 0, r.err)
        self.assertEqual(len(self.srv.reqs("PATCH", "/tickets/T-104")), 1)

    def test_sv_say_structured_link_not_affected(self):
        r = self.run_cli("sv", "say", "--kind", "ask", "--text", OK_TEXT, "--link", "C-270", "--ref", "C-270",
                         env={"NWEB_PM_SV_TOKEN_FILE": self.sv_token})
        self.assertEqual(r.code, 0, r.err)
        self.assertEqual(self.srv.reqs("POST", "/sv/say")[0].json["link"], "C-270")


class TicketDigestFieldsTests(CliTestCase):
    """t_e25e8cbe: waiting note and lane title/note show in the Owner's board digest."""
    def setUp(self):
        CliTestCase.setUp(self)
        self.srv.route("GET", "/cards/C-217", (200, {"card": {"id": "C-217", "ticket": "T-088", "kind": "trial"}}))

    def test_waiting_note_with_c_number_refused(self):
        r = self.run_cli("ticket", "set", "T-122", "--waiting-on", "owner", "--waiting-note", "T-088 的 C-217 第 6、7 步试回复条")
        self.assertEqual(r.code, 2, r.err)
        err = r.err_json()["error"]
        self.assertEqual(err["code"], "internal_id_gate")
        self.assertIn("没有写入", err["message"])
        self.assertIn("C-217", err["message"])
        self.assertIn("这张卡属于 T-088", err["message"])
        self.assertEqual(self.srv.reqs("PATCH", "/tickets/T-122"), [])

    def test_waiting_note_with_t_number_passes(self):
        r = self.run_cli("ticket", "set", "T-122", "--waiting-on", "owner", "--waiting-note", "T-088 试用卡第 6、7 步试回复条")
        self.assertEqual(r.code, 0, r.err)
        self.assertEqual(self.srv.reqs("PATCH", "/tickets/T-122")[0].json["waitingOn"]["note"], "T-088 试用卡第 6、7 步试回复条")

    def test_lane_title_with_task_id_refused(self):
        r = self.run_cli("ticket", "lane", "T-104", "L7", "--kind", "hermes", "--state", "todo",
                         "--title", "两站测试会员换密码（等 t_e9acacbe 交回后换）")
        self.assertEqual(r.code, 2, r.err)
        self.assertIn("t_e9acacbe", r.err_json()["error"]["message"])
        self.assertEqual(self.srv.reqs("PUT", "/tickets/T-104/lanes/L7"), [])

    def test_lane_note_json_refused_and_clean_lane_passes(self):
        p = os.path.join(self.tmp, "lane.json")
        with open(p, "w") as f:
            json.dump({"kind": "hermes", "title": "合车", "state": "blocked", "note": "等 C-217 答复"}, f, ensure_ascii=False)
        r = self.run_cli("ticket", "lane", "T-104", "L8", "--json", p)
        self.assertEqual(r.code, 2, r.err)
        self.assertIn("lane.note", r.err_json()["error"]["message"])
        r = self.run_cli("ticket", "lane", "T-104", "L8", "--kind", "hermes", "--state", "doing", "--title", "合车")
        self.assertEqual(r.code, 0, r.err)
        self.assertEqual(len(self.srv.reqs("PUT", "/tickets/T-104/lanes/L8")), 1)

    def test_next_note_still_not_affected(self):
        r = self.run_cli("ticket", "set", "T-104", "--next", "等 C-270 的答复；子卡 t_936fdf33")
        self.assertEqual(r.code, 0, r.err)
