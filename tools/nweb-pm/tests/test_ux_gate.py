"""UX gate (t_2dc46fe1): new-interface proto/plan/release cards need a passed third-party UX acceptance card."""
import json
import os
import sqlite3

from helpers import CliTestCase

T0 = 1795600000


def iso(t):
    import datetime
    return datetime.datetime.fromtimestamp(t, datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")


ROWS = [
    # lane cards (briefs carry the tier / class)
    ("t_ui", "T-950 第五版原型", "做原型\n---\n工单：T-950　类别：方案\n改动档位：新界面（型号 x）", "done", T0, ""),
    ("t_small", "T-951 改文案", "改一个字\n---\n工单：T-951　类别：小改\n改动档位：小改（型号 x）", "done", T0, ""),
    ("t_mid", "T-952 后端接口", "加接口\n---\n工单：T-952　类别：功能\n改动档位：一般（型号 x）", "done", T0, ""),
    ("t_bugui", "T-953 修按钮", "修\n---\n工单：T-953　类别：界面\n改动档位：新界面（型号 x）", "done", T0, ""),
    ("t_bugfix", "T-954 修黑边", "修\n---\n工单：T-954　类别：界面\n改动档位：小改（型号 x）", "done", T0, ""),
    ("t_walk", "T-950 第五版原型 用户视角走查", "", "done", T0 + 600, "可以给他看"),
    # UX acceptance cards
    ("t_uxpass", "T-950 第五版原型 第三方用户体验验收", "工单：T-950　类别：体验验收", "done", T0 + 700,
     "第三方用户体验验收：通过\n电脑、手机都试过；修了 2 处后复走通过"),
    ("t_uxfail", "T-950 第五版原型 第三方用户体验验收（另一张）", "工单：T-950", "done", T0 + 700,
     "第三方用户体验验收：不通过\n找不到回看板的路"),
    ("t_uxlate", "T-950 第三方用户体验验收（通过写在第二行）", "工单：T-950", "done", T0 + 700,
     "结论：做完\n第三方用户体验验收：通过"),
    ("t_uxrun", "T-950 第五版原型 第三方用户体验验收（还在走）", "工单：T-950　类别：体验验收", "running", None, ""),
    ("t_uxother", "T-960 第三方用户体验验收", "工单：T-960", "done", T0 + 700, "第三方用户体验验收：通过"),
]

HB_PASS = ("review", "review_requested", "第三方用户体验验收：通过（4 条要求都达到）\n1. 试了什么")
CLOSE = ("done", "completed", "复审通过（第 1 轮，冷读证据）。截图齐全")
REVIEWED = [
    ("t_uxrev", "T-950 第三方用户体验验收（复核结案）", [HB_PASS, CLOSE], "done", T0 + 800),
    ("t_uxrevopen", "T-950 第三方用户体验验收（有未解决项）",
     [("review", "review_requested", "第三方用户体验验收：有未解决项\n回看板按钮找不到"), CLOSE], "done", T0 + 800),
    ("t_uxrevwait", "T-950 第三方用户体验验收（待复核）", [HB_PASS], "review", None),
    ("t_uxrevback", "T-950 第三方用户体验验收（复核退回后改好）",
     [("review", "review_requested", "第三方用户体验验收：有未解决项"),
      ("ready", "changes_requested", "退回：截图缺暗色"), HB_PASS, CLOSE], "done", T0 + 800),
    # t_e5f2cd45：t_69595fc9 当时第 2 次交回第一行原文
    ("t_uxopen2", "T-950 第三方用户体验验收（两条未解决）",
     [("review", "review_requested",
       "第三方用户体验验收：有未解决项（1）handover/T-156 里 Duo 外屏的两张并排图（亮、暗）没重截。它们「改后：看板」那一格"
       "还是旧画面，摘要最后一个字「览」单独掉在第二行。这两张是别人拼的四格对比图，我手上没有拼图的做法，也没在时限内重拼。"
       "（2）角标 6、摘要写共 4 项，数字对不上，这处没改，见下文。\n- 结论：PM 退回的三处都做完了"), CLOSE], "done", T0 + 800),
    # t_42c653fa：t_b9708c61 的写法——第一行只写「有未解决项」，条目在下面「- 问题 1（…）：…」
    ("t_uxdash", "T-950 第三方用户体验验收（条目在下面）",
     [("done", "completed", "第三方用户体验验收：有未解决项\n- 结论：三项都走了，打勾撤销都通过\n"
       "- 问题 1（看不懂）：手机周视图里半小时的任务块只显示两个字，认不出是哪件事\n"
       "- 问题 2（请 PM 定）：准备期还没到的任务在只看现在能做的里没有藏起来\n- 改了：无\n- 没验到：手机拖到明天")],
     "done", T0 + 800),
    ("t_uxdash0", "T-950 第三方用户体验验收（有未解决项但没写条目）",
     [("done", "completed", "第三方用户体验验收：有未解决项\n- 结论：走了一遍\n- 改了：无")], "done", T0 + 800),
    ("t_uxrevrej", "T-950 第三方用户体验验收（复核判不过）",
     [HB_PASS, ("ready", "changes_requested", "退回：截图是示意图"), CLOSE], "done", T0 + 800),
]


class UxGateTests(CliTestCase):
    def setUp(self):
        CliTestCase.setUp(self)
        self.db = os.path.join(self.tmp, "kanban.db")
        con = sqlite3.connect(self.db)
        con.execute("CREATE TABLE tasks (id TEXT PRIMARY KEY, title TEXT, body TEXT, status TEXT, completed_at INTEGER, result TEXT)")
        con.execute("CREATE TABLE task_runs (id INTEGER PRIMARY KEY, task_id TEXT, status TEXT, summary TEXT, metadata TEXT, "
                    "started_at INTEGER, outcome TEXT)")
        for i, (tid, title, body, st, done, summ) in enumerate(ROWS):
            con.execute("INSERT INTO tasks VALUES (?,?,?,?,?,?)", (tid, title, body, st, done, None))
            if st == "done":
                meta = {"walkthrough_verdict": "可以给他看"} if tid == "t_walk" else {}
                con.execute("INSERT INTO task_runs VALUES (?,?,?,?,?,?,?)",
                            (i + 1, tid, "done", summ, json.dumps(meta), T0, "completed"))
        # t_0368c3c4: reviewed UX cards — tester hands back (review_requested), reviewer closes and overwrites
        n = 100
        for tid, title, runs, st, done in REVIEWED:
            con.execute("INSERT INTO tasks VALUES (?,?,?,?,?,?)", (tid, title, "工单：T-950　类别：体验验收", st, done, None))
            for status, outcome, summ in runs:
                n += 1
                con.execute("INSERT INTO task_runs VALUES (?,?,?,?,?,?,?)", (n, tid, status, summ, "{}", T0, outcome))
        con.commit()
        con.close()
        self.paused = os.path.join(self.tmp, "paused.json")
        with open(self.paused, "w") as f:
            json.dump({}, f)
        self.log = os.path.join(self.tmp, "gate.jsonl")
        self.ticket("T-950", ["t_ui", "t_walk", "t_uxrun"])
        self.ticket("T-951", ["t_small"])
        self.ticket("T-952", ["t_mid"])
        self.ticket("T-953", ["t_bugui"], typ="bug", source="internal")
        self.ticket("T-954", ["t_bugfix"], typ="bug", source="owner")
        self.ticket("T-956", ["t_bugui"], typ="bug", source="owner")
        self.ticket("T-957", ["t_ui"], typ="bug", source="owner")   # 方案类简报（T-156 那种错标成 bug 的大改）
        self.ticket("T-408", ["t_ui"], title="第7步 Developer 其余页面逐页迁上新底座，16 张积压界面卡随页做完")
        self.ticket("T-409", ["t_ui"], title="第8步 SDGs 迁上新 SDK（一页一张卡）")
        self.ticket("T-955", ["t_ui"], title="新做一个迁移向导界面")
        self.srv.route("POST", "/cards", (200, {"version": 1, "card": {"id": "C-950"}}))

    def ticket(self, tid, refs, typ="feature", source="owner", title=None):
        lanes = [{"id": "L%d" % i, "kind": "hermes", "ref": r, "title": r, "state": "done",
                  "startedAt": iso(T0 - 60), "updatedAt": iso(T0 + 500)} for i, r in enumerate(refs)]
        self.srv.route("GET", "/tickets/" + tid, (200, {"ticket": {"id": tid, "project": "mini", "type": typ, "title": title or tid,
                                                                    "source": source, "lanes": lanes},
                                                         "cards": [], "lines": [], "events": []}))

    def issue(self, ticket, kind, *extra):
        env = {"NWEB_PM_KANBAN_DB": self.db, "NWEB_PM_PAUSED_FILE": self.paused, "NWEB_PM_GATE_LOG": self.log}
        try_args = ("--step", "打开::看到书架") if kind == "proto" else ("--try-none", "看说明就行")
        return self.run_cli("card", "issue", "--ticket", ticket, "--kind", kind, "--todo", "请看第五版",
                            "--if-not", "不看就停在这", *try_args, *extra, env=env)

    def posted(self):
        return len(self.srv.reqs("POST", "/cards"))

    def assertRejected(self, r, words):
        self.assertEqual(r.code, 2, r.err)
        err = r.err_json()["error"]
        self.assertEqual(err["code"], "ux_gate")
        self.assertIn(words, err["message"])

    def test_new_interface_proto_without_ux_rejected(self):
        r = self.issue("T-950", "proto", "--walkthrough", "t_walk")
        self.assertRejected(r, "体验验收")
        self.assertIn("派一张", r.err_json()["error"]["message"])
        self.assertEqual(self.posted(), 0)
        last = [json.loads(x) for x in open(self.log)][-1]
        self.assertEqual((last["gate"], last["result"]), ("ux", "rejected"))

    def test_new_interface_plan_and_release_without_ux_rejected(self):
        self.assertRejected(self.issue("T-950", "plan"), "体验验收")
        self.assertRejected(self.issue("T-950", "release"), "体验验收")
        self.assertEqual(self.posted(), 0)

    def test_bad_ux_cards_rejected(self):
        self.assertRejected(self.issue("T-950", "plan", "--ux-accept", "t_uxrun"), "还没做完")
        self.assertRejected(self.issue("T-950", "plan", "--ux-accept", "t_uxfail"), "第三方用户体验验收：通过")
        self.assertRejected(self.issue("T-950", "plan", "--ux-accept", "t_uxlate"), "交回第一行")
        self.assertRejected(self.issue("T-950", "plan", "--ux-accept", "t_uxother"), "没写是哪张工单")
        self.assertRejected(self.issue("T-950", "plan", "--ux-accept", "t_walk"), "不是体验验收卡")
        self.assertRejected(self.issue("T-950", "plan", "--ux-accept", "t_nosuch"), "不存在")
        self.assertEqual(self.posted(), 0)

    def test_passed_ux_card_issues(self):
        r = self.issue("T-950", "proto", "--walkthrough", "t_walk", "--ux-accept", "t_uxpass")
        self.assertEqual(r.code, 0, r.err)
        r = self.issue("T-950", "release", "--ux-accept", "t_uxpass")
        self.assertEqual(r.code, 0, r.err)
        self.assertEqual(self.posted(), 2)
        self.assertNotIn("uxAccept", self.srv.reqs("POST", "/cards")[0].json)
        issued = [json.loads(x) for x in open(self.log) if '"ux"' in x and '"issued"' in x]
        self.assertEqual(issued[-1]["ux_accept"], "t_uxpass")

    def test_walkthrough_gate_unchanged(self):
        # passed UX card does not replace the walkthrough on a try-it-yourself card
        r = self.issue("T-950", "proto", "--ux-accept", "t_uxpass")
        self.assertEqual(r.code, 2, r.err)
        self.assertEqual(r.err_json()["error"]["code"], "trial_gate")
        self.assertIn("没带走查卡号", r.err_json()["error"]["message"])

    def test_small_general_bugfix_not_gated(self):
        for t in ("T-951", "T-952", "T-953"):
            r = self.issue(t, "release")
            self.assertEqual(r.code, 0, "%s %s" % (t, r.err))
            r = self.issue(t, "plan")
            self.assertEqual(r.code, 0, "%s %s" % (t, r.err))
        self.assertEqual(self.posted(), 6)

    def test_owner_bug_and_migration_release_not_gated(self):   # t_92f27094
        for t in ("T-954", "T-408", "T-409"):
            r = self.issue(t, "release")
            self.assertEqual(r.code, 0, "%s %s" % (t, r.err))

    def test_owner_bug_marked_new_interface_still_gated(self):   # t_92f27094
        self.assertRejected(self.issue("T-956", "release"), "体验验收")
        self.assertRejected(self.issue("T-957", "release"), "体验验收")

    def test_new_interface_with_migration_word_still_gated(self):   # t_92f27094
        self.assertRejected(self.issue("T-955", "release"), "体验验收")

    def test_other_kinds_not_gated(self):
        r = self.issue("T-950", "dev")
        self.assertEqual(r.code, 0, r.err)

    def test_reviewed_ux_card_passes_though_latest_result_overwritten(self):
        r = self.issue("T-950", "plan", "--ux-accept", "t_uxrev")
        self.assertEqual(r.code, 0, r.err)
        r = self.issue("T-950", "plan", "--ux-accept", "t_uxrevback")
        self.assertEqual(r.code, 0, r.err)
        self.assertEqual(self.posted(), 2)

    def test_reviewed_ux_card_with_open_items_rejected(self):
        self.assertRejected(self.issue("T-950", "plan", "--ux-accept", "t_uxrevopen"), "有未解决项")

    def test_reviewed_ux_card_not_closed_rejected(self):
        self.assertRejected(self.issue("T-950", "plan", "--ux-accept", "t_uxrevwait"), "还没做完")

    # t_e5f2cd45：没通过时，卡上「还没改好的」照实列全每条未解决项、写补齐时间就放行
    OPEN1 = "Duo 外屏那两张改前改后并排图没重新截，改后那格里摘要末尾的「览」还单独掉在第二行"
    OPEN2 = "看板角标写 6、摘要写共 4 项，数字对不上，要先定角标该数什么"

    def test_open_items_listed_issues(self):
        r = self.issue("T-950", "plan", "--ux-accept", "t_uxopen2", "--ux-open", self.OPEN1, "--ux-open", self.OPEN2,
                       "--ux-open-by", "12-01 12:00")
        self.assertEqual(r.code, 0, r.err)
        more = self.srv.reqs("POST", "/cards")[0].json["more"]
        sec = [m for m in more if m[0] == "还没改好的"][0][1]
        self.assertIn("1. Duo 外屏", sec)
        self.assertIn("补齐时间：12-01 12:00", sec)
        issued = [json.loads(x) for x in open(self.log) if '"ux"' in x and '"issued"' in x]
        self.assertEqual(issued[-1]["ux_open"], 2)

    def test_open_items_via_more_issues(self):
        r = self.issue("T-950", "plan", "--ux-accept", "t_uxopen2",
                       "--more", "还没改好的::1. %s\n2. %s\n补齐时间：00:35" % (self.OPEN1, self.OPEN2))
        self.assertEqual(r.code, 0, r.err)

    def test_open_item_missing_rejected_names_it(self):
        r = self.issue("T-950", "plan", "--ux-accept", "t_uxopen2", "--ux-open", self.OPEN1, "--ux-open-by", "00:35")
        self.assertRejected(r, "少写了")
        self.assertIn("第 2 条「角标 6", r.err_json()["error"]["message"])
        self.assertNotIn("第 1 条", r.err_json()["error"]["message"])
        self.assertEqual(self.posted(), 0)

    def test_open_items_one_line_for_two_rejected(self):
        r = self.issue("T-950", "plan", "--ux-accept", "t_uxopen2", "--ux-open", self.OPEN1 + "；" + self.OPEN2,
                       "--ux-open-by", "00:35")
        self.assertRejected(r, "少写了")

    def test_open_items_need_time(self):
        r = self.issue("T-950", "plan", "--ux-accept", "t_uxopen2",
                       "--more", "还没改好的::1. %s\n2. %s" % (self.OPEN1, self.OPEN2))
        self.assertRejected(r, "补齐时间")
        r = self.issue("T-950", "plan", "--ux-accept", "t_uxopen2", "--ux-open", self.OPEN1)
        self.assertEqual(r.code, 1, r.err)

    def test_open_section_on_reviewed_and_plain_cards(self):
        # 复核结案的卡（第一行有未解决项）、一般交回「不通过」各照此判
        r = self.issue("T-950", "plan", "--ux-accept", "t_uxrevopen", "--ux-open", "回看板的按钮找不到", "--ux-open-by", "00:35")
        self.assertEqual(r.code, 0, r.err)
        r = self.issue("T-950", "plan", "--ux-accept", "t_uxfail", "--ux-open", "回看板的路找不到", "--ux-open-by", "00:35")
        self.assertEqual(r.code, 0, r.err)
        r = self.issue("T-950", "plan", "--ux-accept", "t_uxlate", "--ux-open", "回看板的路找不到", "--ux-open-by", "00:35")
        self.assertRejected(r, "条目读不出")

    def test_open_section_does_not_rescue_unfinished_or_reverted(self):
        args = ("--ux-open", "回看板按钮找不到", "--ux-open-by", "00:35")
        self.assertRejected(self.issue("T-950", "plan", "--ux-accept", "t_uxrun", *args), "还没做完")
        self.assertRejected(self.issue("T-950", "plan", "--ux-accept", "t_uxrevrej", *args), "复核判了不过")
        self.assertRejected(self.issue("T-950", "plan", *args), "缺一张")
        self.assertEqual(self.posted(), 0)

    def test_reviewer_changes_requested_after_handback_rejected(self):
        self.assertRejected(self.issue("T-950", "plan", "--ux-accept", "t_uxrevrej"), "复核判了不过")
        self.assertEqual(self.posted(), 0)


    # t_42c653fa
    def test_open_items_read_from_dash_problem_lines(self):
        r = self.issue("T-950", "release", "--ux-accept", "t_uxdash", "--ux-open", "手机周视图半小时任务块只显示两个字认不出",
                       "--ux-open-by", "12-01 18:00")
        self.assertRejected(r, "少写了")
        self.assertIn("第 2 条「（请 PM 定）：准备期还没到", r.err_json()["error"]["message"])
        r = self.issue("T-950", "release", "--ux-accept", "t_uxdash", "--ux-open", "手机周视图半小时任务块只显示两个字认不出",
                       "--ux-open", "准备期还没到的任务在只看现在能做的里没有藏起来", "--ux-open-by", "12-01 18:00")
        self.assertEqual(r.code, 0, r.err)

    def test_open_items_unreadable_quotes_handback(self):
        r = self.issue("T-950", "release", "--ux-accept", "t_uxdash0", "--ux-open", "随便一条", "--ux-open-by", "00:35")
        self.assertRejected(r, "有未解决项、条目读不出")
        self.assertIn("- 结论：走了一遍", r.err_json()["error"]["message"])
        self.assertEqual(self.posted(), 0)

    def test_kanban_db_follows_hermes_home_without_override(self):
        env = {"NWEB_PM_PAUSED_FILE": self.paused, "NWEB_PM_GATE_LOG": self.log,
               "HERMES_HOME": os.path.join(self.tmp, "profiles", "pm")}
        r = self.run_cli("card", "issue", "--ticket", "T-950", "--kind", "release", "--todo", "请看第五版",
                         "--if-not", "不看就停在这", "--try-none", "看说明就行", "--ux-accept", "t_uxpass", env=env)
        self.assertEqual(r.code, 0, r.err)
        env["HERMES_KANBAN_DB"] = self.db
        env["HERMES_HOME"] = "/nonexistent/profiles/pm"
        r = self.run_cli("card", "issue", "--ticket", "T-950", "--kind", "release", "--todo", "请看第五版",
                         "--if-not", "不看就停在这", "--try-none", "看说明就行", "--ux-accept", "t_uxpass", env=env)
        self.assertEqual(r.code, 0, r.err)
