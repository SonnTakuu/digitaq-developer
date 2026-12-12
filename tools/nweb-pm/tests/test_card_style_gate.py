"""Card style gate (T-378): a card for the Owner is written like a 官网介绍作品 page — a picture, one circle per picture,
three lines, a T number, and a wait that says where it stops. Run through `card check` (read-only) and `card issue`."""
import hashlib
import json
import os
import sqlite3

from helpers import CliTestCase

PAIR_REC = {"kind": "comparison-v1", "sha256": "0" * 64, "caption": "改前 a → 改后 b",
            "before": {"source": "WebKit"}, "after": {"source": "WebKit"}}
SINGLE_REC = {"source": "WebKit", "device": "x", "screen": "y", "version": "v", "commit": "abcdef1", "time": "t"}
GOOD = {"ticket": "T-378", "kind": "plan", "todo": "看一眼这张示意图。", "ifNot": "已照推荐做了，明天中午前到手。",
        "see": {"text": "新增一个按钮。", "images": [{"fileId": "cf_single", "caption": "示意图"}]},
        "reply": {"mode": "pass"}}


class CardStyleGateTests(CliTestCase):
    def setUp(self):
        CliTestCase.setUp(self)
        self.srv.route("POST", "/cards", (200, {"version": 1, "card": {"id": "C-901"}}))
        backend = hashlib.sha256(self.srv.url.encode()).hexdigest()
        self.shots = os.path.join(self.tmp, ".local", "state", "nweb-pm", "owner-shots", backend)
        os.makedirs(self.shots)
        self.rec("cf_single", SINGLE_REC)
        self.rec("cf_pair", PAIR_REC)
        self.rec("cf_pair_ringed", dict(PAIR_REC, circle=[[1, 2, 30, 30]]))
        self.rec("cf_ringed", dict(SINGLE_REC, circle=[[1, 2, 30, 30]]))
        self.rec("cf_two_rings", dict(SINGLE_REC, circle=[[1, 2, 30, 30], [50, 60, 30, 30]]))

    def rec(self, fid, rec):
        with open(os.path.join(self.shots, fid + ".json"), "w") as f:
            json.dump(rec, f)

    def check(self, card, **env):
        card = dict(card, whyOwner="手感口味")   # T-379: card check has no flags; the why-owner category rides in the JSON
        p = self.tmpfile("card.json", json.dumps(card, ensure_ascii=False))
        return self.run_cli("card", "check", "--json", p, env=dict({"NWEB_PM_CARD_STYLE": None}, **env))

    def with_(self, **kw):
        c = json.loads(json.dumps(GOOD))
        for k, v in kw.items():
            if v is None:
                c.pop(k, None)
            else:
                c[k] = v
        return c

    def refused(self, r, code):
        self.assertEqual(r.code, 2, r.err)
        err = r.err_json()["error"]
        self.assertEqual(err["code"], code, err)
        return err["message"]

    def test_good_card_passes(self):
        r = self.check(GOOD)
        self.assertEqual(r.code, 0, r.err)
        self.assertIn("card_style_gate", r.json()["gates"])

    # 1. picture
    def test_plan_without_image_refused(self):
        msg = self.refused(self.check(self.with_(see={"text": "新增一个按钮。"})), "card_style_no_image")
        self.assertIn("示意图", msg)

    def test_proto_without_image_refused(self):
        msg = self.refused(self.check(self.with_(kind="proto", see={"text": "x"})), "card_style_no_image")
        self.assertIn("原型的画面", msg)

    def test_proto_step_image_counts(self):
        c = self.with_(kind="proto", see={"text": "x"})
        c["try"] = {"steps": [{"do": "点它", "expect": "变了", "image": {"fileId": "cf_single", "caption": "看这里"}}]}
        self.assertEqual(self.check(c).code, 0)

    def test_dev_card_needs_no_image(self):
        self.assertEqual(self.check(self.with_(kind="dev", see=None)).code, 0)

    # 2. ring
    def test_before_after_without_ring_refused(self):
        c = self.with_(see={"text": "改前改后对比。", "images": [{"fileId": "cf_pair", "caption": "改前 → 改后"}]})
        self.assertIn("圈", self.refused(self.check(c), "card_style_no_ring"))

    def test_before_after_in_body_needs_ring_even_with_single_image(self):
        c = self.with_(todo="看改后的按钮。")
        self.refused(self.check(c), "card_style_no_ring")

    def test_pair_with_ring_caption_but_no_ring_in_receipt_refused(self):
        # C-426: the caption said 圈出来的… but the picture had no ring (receipt has no circle) -> refused
        c = self.with_(see={"text": "改前改后对比。", "images": [{"fileId": "cf_pair", "caption": "圈出来的这里变了：按钮变大"}]})
        self.assertIn("--circle", self.refused(self.check(c), "card_style_no_ring"))

    def test_pair_with_ring_in_receipt_passes(self):
        c = self.with_(see={"text": "改前改后对比。", "images": [{"fileId": "cf_pair_ringed", "caption": "新加的按钮"}]})
        self.assertEqual(self.check(c).code, 0)

    def test_ring_caption_on_single_picture_is_not_a_comparison(self):
        c = self.with_(see={"text": "对比。", "images": [{"fileId": "cf_single", "caption": "改后：圈出来的是新加的按钮"}]})
        self.refused(self.check(c), "card_style_no_ring")

    def test_two_rings_on_one_picture_refused(self):
        c = self.with_(see={"text": "x", "images": [{"fileId": "cf_two_rings", "caption": "圈了两处"}]})
        self.assertIn("只圈一件事", self.refused(self.check(c), "card_style_multi_ring"))

    def test_release_card_of_interface_ticket_needs_ring(self):
        db = os.path.join(self.tmp, "kanban.db")
        con = sqlite3.connect(db)
        con.execute("CREATE TABLE tasks (id TEXT PRIMARY KEY, title TEXT, body TEXT, status TEXT, completed_at INTEGER, result TEXT)")
        con.execute("CREATE TABLE task_runs (id INTEGER PRIMARY KEY, task_id TEXT, status TEXT, summary TEXT, metadata TEXT, "
                    "started_at INTEGER, outcome TEXT)")
        con.execute("INSERT INTO tasks VALUES ('t_ui1','T-378 改界面','x\n工单：T-378　类别：界面\n改动档位：一般','done',1,'')")
        con.commit()
        con.close()
        self.srv.route("GET", "/tickets/T-378", (200, {"ticket": {"id": "T-378", "lanes": [
            {"id": "L0", "kind": "hermes", "ref": "t_ui1", "state": "done"}]}}))
        rel = self.with_(kind="release", **{"try": {"steps": [{"do": "点", "expect": "看"}]}},
                         more=[[u"结论", "a"], [u"验过什么、在什么环境", "a"], [u"没验到", "a"], [u"三步", "a"]])
        self.refused(self.check(rel, NWEB_PM_KANBAN_DB=db), "card_style_no_ring")
        rel["see"]["images"] = [{"fileId": "cf_pair", "caption": "圈出来的是新加的按钮"}]
        self.refused(self.check(rel, NWEB_PM_KANBAN_DB=db), "card_style_no_ring")
        rel["see"]["images"] = [{"fileId": "cf_pair_ringed", "caption": "新加的按钮"}]
        self.assertEqual(self.check(rel, NWEB_PM_KANBAN_DB=db).code, 0)

    # 3. three lines
    def test_four_lines_refused(self):
        c = self.with_(todo="第一行。第二行。", ifNot="第三行。", see={"text": "第四行。", "images": GOOD["see"]["images"]})
        self.assertIn("more", self.refused(self.check(c), "card_style_too_long"))

    def test_too_many_characters_refused(self):
        c = self.with_(todo="长" * 130)
        self.refused(self.check(c), "card_style_too_long")

    def test_tradeoff_sentence_counts_in_check_like_issue(self):
        # the trade-off sentence is put at the top of see.text before the length is counted, in check as in issue
        c = self.with_(kind="unblock", todo="定不定。", ifNot="不定就停在发布，会晚约 2 小时。", see={"text": "字" * 60},
                       reply={"mode": "choice", "options": [{"key": "a", "title": "甲", "sub": "x"}, {"key": "b", "title": "乙", "sub": "y"}]},
                       tradeoff={"kind": "手感", "note": "一个点一下就换，一个要进二级页面，差在每次多点几下的手感上，所以要你来选。"})
        self.refused(self.check(c), "card_style_too_long")

    def test_release_more_seven_columns_refused(self):
        rel = self.with_(kind="release", **{"try": {"steps": [{"do": "点", "expect": "看"}]}},
                         more=[[u"结论", "a"], [u"验过什么、在什么环境", "a"], [u"没验到", "a"], [u"三步", "a"], [u"还没改好的", "a"], ["x", "a"], ["y", "a"]])
        self.assertIn("6", self.refused(self.check(rel), "card_shape_more"))

    def test_try_steps_and_none_together_refused(self):
        c = self.with_(**{"try": {"steps": [{"do": "点", "expect": "看"}], "none": "无需试"}})
        self.refused(self.check(c), "card_shape_try")

    def test_overflow_in_more_is_fine(self):
        c = self.with_(more=[["背景", "很长很长。" * 50]])
        self.assertEqual(self.check(c).code, 0)

    # 4. ticket
    def test_no_ticket_refused(self):
        self.refused(self.check(self.with_(ticket=None)), "card_style_no_ticket")

    def test_c_number_in_body_still_internal_id_gate(self):
        r = self.check(self.with_(todo="接着 C-270 的事。"))
        self.refused(r, "internal_id_gate")

    # 5. waiting for him
    def test_choice_without_cost_refused(self):
        c = self.with_(reply={"mode": "choice", "options": [{"key": "a", "title": "甲", "sub": "选了会快"}, {"key": "b", "title": "乙", "sub": "选了会稳"}]},
                       todo="Developer 额度页选哪一种。", ifNot="不定也行。")
        self.assertIn("--mode pass", self.refused(self.check(c), "card_style_wait_needs_cost"))

    def test_approve_with_where_it_stops_and_how_long_passes(self):
        c = self.with_(reply={"mode": "approve"}, ifNot="不定就停在发版这一步，会晚约 2 小时。")
        self.assertEqual(self.check(c).code, 0)

    def test_unblock_about_money_exempt(self):
        c = self.with_(kind="unblock", see=None, todo="要不要花钱买一年额度？", ifNot="不定也行。",
                       reply={"mode": "choice", "options": [{"key": "a", "title": "买", "sub": "花钱"}, {"key": "b", "title": "不买", "sub": "不花"}]})
        self.assertEqual(self.check(c).code, 0)

    # card issue / revise run it too
    def test_card_issue_refused_and_nothing_written(self):
        p = self.tmpfile("card.json", json.dumps(self.with_(see={"text": "x"}), ensure_ascii=False))
        r = self.run_cli("card", "issue", "--ticket", "T-378", "--kind", "plan", "--todo", "看一眼。", "--if-not", "已照推荐做了。",
                         "--json", p, "--try-none", "看图就行", env={"NWEB_PM_CARD_STYLE": None})
        self.refused(r, "card_style_no_image")
        self.assertEqual(self.srv.reqs("POST", "/cards"), [])

    def test_card_revise_judged_on_card_after_change(self):
        self.srv.route("GET", "/cards/C-77", (200, {"card": dict(GOOD, id="C-77", see={"text": "x"})}))
        self.srv.route("PATCH", "/cards/C-77", (200, {"version": 2}))
        r = self.run_cli("card", "revise", "C-77", "--todo", "看一眼，换个说法。", env={"NWEB_PM_CARD_STYLE": None})
        self.refused(r, "card_style_no_image")
        self.assertEqual(self.srv.reqs("PATCH", "/cards/C-77"), [])
