"""Trial gate (t_4b677ddf): a try-it-yourself card to the Owner needs a passed walkthrough and a current direction."""
import json
import os
import sqlite3

from helpers import CliTestCase

T0 = 1795600000  # epoch seconds; lane starts at T0


def iso(t):
    import datetime
    return datetime.datetime.fromtimestamp(t, datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")


class TrialGateTests(CliTestCase):
    def setUp(self):
        CliTestCase.setUp(self)
        self.db = os.path.join(self.tmp, "kanban.db")
        con = sqlite3.connect(self.db)
        con.execute("CREATE TABLE tasks (id TEXT PRIMARY KEY, title TEXT, body TEXT, status TEXT, completed_at INTEGER, result TEXT)")
        con.execute("CREATE TABLE task_runs (id INTEGER PRIMARY KEY, task_id TEXT, status TEXT, summary TEXT, metadata TEXT)")
        rows = [
            ("t_wpass", "T-900 用户视角走查：第 2 版", "原型地址……", "done", T0 + 600,
             "可以给他看：每种设备都切过，从看板进、做完回看板都通", {"walkthrough_verdict": "可以给他看"}),
            ("t_wfail", "T-900 用户视角走查：第 2 版（另一张）", "", "done", T0 + 600,
             "走查不过，要改 2 处：打开后找不到回看板的路", {"walkthrough_verdict": "不行"}),
            ("t_wrun", "T-900 用户视角走查：第 2 版（还在走）", "", "running", None, "", {}),
            ("t_wold", "T-900 用户视角走查：第 1 版", "", "done", T0 - 3600, "可以给他看", {"walkthrough_verdict": "可以给他看"}),
            ("t_wother", "T-901 用户视角走查", "", "done", T0 + 600, "可以给他看", {"walkthrough_verdict": "可以给他看"}),
            ("t_notwalk", "T-900 第 2 版实现", "", "done", T0 + 600, "做完了", {}),
        ]
        for i, (tid, title, body, st, done, summ, meta) in enumerate(rows):
            con.execute("INSERT INTO tasks VALUES (?,?,?,?,?,?)", (tid, title, body, st, done, None))
            if st == "done":
                con.execute("INSERT INTO task_runs VALUES (?,?,?,?,?)", (i + 1, tid, "done", summ, json.dumps(meta, ensure_ascii=False)))
        con.commit()
        con.close()
        self.paused = os.path.join(self.tmp, "paused.json")
        self.log = os.path.join(self.tmp, "gate.jsonl")
        self.set_ticket(owner_at=T0 - 300)
        self.srv.route("POST", "/cards", (200, {"version": 1, "card": {"id": "C-900"}}))

    def set_ticket(self, owner_at, paused=None):
        show = {"ticket": {"id": "T-900", "project": "developer", "lanes": [
            {"id": "L1", "kind": "hermes", "ref": "t_v1", "title": "第 1 版", "state": "done",
             "startedAt": iso(T0 - 7200), "updatedAt": iso(T0 - 3700)},
            {"id": "L2", "kind": "hermes", "ref": "t_v2", "title": "第 2 版", "state": "done",
             "startedAt": iso(T0), "updatedAt": iso(T0 + 500)}]},
            "cards": [], "lines": [{"who": "owner", "at": iso(owner_at), "text": "按这个方向改", "recalled": False}],
            "events": [{"actor": "owner", "action": "held", "at": iso(owner_at)}]}
        self.srv.route("GET", "/tickets/T-900", (200, show))
        with open(self.paused, "w") as f:
            json.dump(paused or {}, f)

    def issue(self, *extra):
        env = {"NWEB_PM_KANBAN_DB": self.db, "NWEB_PM_PAUSED_FILE": self.paused, "NWEB_PM_GATE_LOG": self.log}
        return self.run_cli("card", "issue", "--ticket", "T-900", "--kind", "proto", "--todo", "请试第 2 版",
                            "--if-not", "不试就停在这", "--step", "打开::看到画布", *extra, env=env)

    def posted(self):
        return len(self.srv.reqs("POST", "/cards"))

    def assertRejected(self, r, words):
        self.assertEqual(r.code, 2, r.err)
        err = r.err_json()["error"]
        self.assertEqual(err["code"], "trial_gate")
        self.assertIn(words, err["message"])

    def test_no_walkthrough_rejected(self):
        self.assertRejected(self.issue(), "没带走查卡号")
        self.assertEqual(self.posted(), 0)

    def test_failed_running_wrong_walkthroughs_rejected(self):
        self.assertRejected(self.issue("--walkthrough", "t_wfail"), "不通过")
        self.assertRejected(self.issue("--walkthrough", "t_wrun"), "还没做完")
        self.assertRejected(self.issue("--walkthrough", "t_wold"), "走查的不是这一版")
        self.assertRejected(self.issue("--walkthrough", "t_wother"), "没写是哪张工单")
        self.assertRejected(self.issue("--walkthrough", "t_notwalk"), "不是走查卡")
        self.assertRejected(self.issue("--walkthrough", "t_nosuch"), "不存在")
        self.assertEqual(self.posted(), 0)

    def test_passed_walkthrough_issues(self):
        r = self.issue("--walkthrough", "t_wpass")
        self.assertEqual(r.code, 0, r.err)
        self.assertEqual(self.posted(), 1)
        self.assertNotIn("walkthrough", self.srv.reqs("POST", "/cards")[0].json)
        last = [json.loads(x) for x in open(self.log)][-1]
        self.assertEqual((last["result"], last["card"], last["walkthrough"]), ("issued", "C-900", "t_wpass"))

    def test_later_owner_decision_blocks_until_confirmed(self):
        self.set_ticket(owner_at=T0 + 60)  # he spoke after version 2 started
        self.assertRejected(self.issue("--walkthrough", "t_wpass"), "有新决定")
        self.assertEqual(self.posted(), 0)
        r = self.issue("--walkthrough", "t_wpass", "--direction-ok", "核过：第 2 版已照他 xx:xx 的话改")
        self.assertEqual(r.code, 0, r.err)
        self.assertEqual(self.posted(), 1)

    def test_direction_registry_counts(self):
        # a direction change made outside the board (local Claude) is registered in paused-projects.json
        self.set_ticket(owner_at=T0 - 300, paused={"T-900": {"since": iso(T0 + 120), "reason": "并入 T-156"}})
        self.assertRejected(self.issue("--walkthrough", "t_wpass"), "paused-projects.json")

    def test_not_gated(self):
        env = {"NWEB_PM_KANBAN_DB": self.db, "NWEB_PM_PAUSED_FILE": self.paused, "NWEB_PM_GATE_LOG": self.log}
        r = self.run_cli("card", "issue", "--ticket", "T-900", "--kind", "plan", "--todo", "定方案", "--if-not", "n",
                         "--try-none", "看文字就行", env=env)
        self.assertEqual(r.code, 0, r.err)
        r = self.run_cli("card", "issue", "--ticket", "T-900", "--kind", "canary", "--todo", "后台改动已上测试通道",
                         "--if-not", "n", "--try-none", "不用动手", env=env)
        self.assertEqual(r.code, 0, r.err)
        r = self.run_cli("card", "issue", "--ticket", "T-900", "--kind", "canary", "--todo", "请在测试通道试",
                         "--if-not", "n", "--step", "打开::看到", env=env)
        self.assertRejected(r, "没带走查卡号")


class PartialCardTests(TrialGateTests):
    """先看部分（t_fcf404dc）：走查没过也能先发已过的部分，但要标明、列问题和补齐时间、不带可点入口。"""

    def partial(self, *extra):
        env = {"NWEB_PM_KANBAN_DB": self.db, "NWEB_PM_PAUSED_FILE": self.paused, "NWEB_PM_GATE_LOG": self.log}
        return self.run_cli("card", "issue", "--ticket", "T-900", "--kind", "proto", "--todo", "请看第 2 版已过走查的部分",
                            "--if-not", "不看就等完整版", "--see-text", "书架和续读已过走查，截图见下", *extra, env=env)

    def test_failed_walkthrough_plain_proto_still_rejected(self):
        self.assertRejected(self.issue("--walkthrough", "t_wfail"), "不通过")
        self.assertEqual(self.posted(), 0)

    def test_partial_card_issues_with_failed_walkthrough(self):
        r = self.partial("--walkthrough", "t_wfail", "--partial", "--partial-issue", "打开后找不到回看板的路",
                         "--partial-issue", "召见弹窗没居中", "--partial-by", "18:30")
        self.assertEqual(r.code, 0, r.err)
        self.assertEqual(self.posted(), 1)
        sent = self.srv.reqs("POST", "/cards")[0].json
        self.assertTrue(sent["todo"].startswith("先看部分："))
        self.assertEqual(sent["try"], {"none": "先看部分：只看说明和截图，不用上手试；完整原型走查通过后另发。"})
        titles = [m[0] for m in sent["more"]]
        self.assertEqual(titles[0], "先看部分")
        self.assertIn("走查查出的问题", titles)
        self.assertIn("补齐时间", titles)
        self.assertIn("2. 召见弹窗没居中", dict(sent["more"])["走查查出的问题"])
        self.assertEqual(dict(sent["more"])["补齐时间"], "18:30")
        last = [json.loads(x) for x in open(self.log)][-1]
        self.assertEqual((last["result"], last.get("partial")), ("issued", True))

    def test_partial_missing_issues_or_time_rejected(self):
        self.assertRejected(self.partial("--walkthrough", "t_wfail", "--partial", "--partial-by", "18:30"), "走查查出的问题")
        self.assertRejected(self.partial("--walkthrough", "t_wfail", "--partial", "--partial-issue", "x"), "补齐时间")
        self.assertRejected(self.partial("--walkthrough", "t_wfail", "--partial", "--partial-issue", "x",
                                         "--partial-by", "稍后"), "补齐时间")
        self.assertEqual(self.posted(), 0)

    def test_partial_no_clickable_entry(self):
        base = ("--walkthrough", "t_wfail", "--partial", "--partial-issue", "x", "--partial-by", "18:30")
        self.assertRejected(self.partial(*base, "--link-url", "https://example.invalid/proto/"), "可点原型入口")
        self.assertRejected(self.partial(*base, "--path", "/proto"), "可点原型入口")
        self.assertRejected(self.partial(*base, "--step", "打开::看到"), "不请他上手试")
        self.assertEqual(self.posted(), 0)

    def test_partial_still_needs_walkthrough_done(self):
        self.assertRejected(self.partial("--partial", "--partial-issue", "x", "--partial-by", "18:30"), "没带走查卡号")
        self.assertRejected(self.partial("--walkthrough", "t_wrun", "--partial", "--partial-issue", "x",
                                         "--partial-by", "18:30"), "还没做完")

    def test_partial_flags_without_partial_refused(self):
        r = self.issue("--walkthrough", "t_wpass", "--partial-by", "18:30")
        self.assertEqual(r.code, 1, r.err)
        self.assertIn("只和 --partial 一起用", r.err)
        self.assertEqual(self.posted(), 0)


class VersionLaneTests(TrialGateTests):
    """「这一版」只认改了交付物的线（t_12762e2a）：发卡卡、超预算判断卡不算；返工线算；判不出的按有改动算。"""

    def add_runs(self, rows):
        con = sqlite3.connect(self.db)
        if "outcome" not in [c[1] for c in con.execute("PRAGMA table_info(task_runs)")]:
            con.execute("ALTER TABLE task_runs ADD COLUMN outcome TEXT")  # the UX gate reads it once lanes exist in the db
        for tid, title, meta in rows:
            con.execute("INSERT INTO tasks VALUES (?,?,?,?,?,?)", (tid, title, "", "done", T0 + 1000, None))
            if meta is not None:
                con.execute("INSERT INTO task_runs (task_id,status,summary,metadata) VALUES (?,?,?,?)",
                            (tid, "done", "", json.dumps(meta, ensure_ascii=False)))
        con.commit()
        con.close()

    def set_lanes(self, extra):
        show = {"ticket": {"id": "T-900", "project": "developer", "lanes": [
            {"id": "L2", "kind": "hermes", "ref": "t_v2", "title": "第 2 版", "state": "done",
             "startedAt": iso(T0), "updatedAt": iso(T0 + 500)}] + [
            {"id": lid, "kind": "hermes", "ref": ref, "title": title, "state": "done",
             "startedAt": iso(T0 + off), "updatedAt": iso(T0 + off + 50)} for lid, ref, title, off in extra]},
            "cards": [], "lines": [], "events": []}
        self.srv.route("GET", "/tickets/T-900", (200, show))
        self.add_runs([("t_v2", "第 2 版", {"changed_files": ["a.js"]})])

    def test_issue_and_budget_cards_after_walkthrough_pass(self):
        self.add_runs([("t_issue", "第 2 版：PM 已亲验，给产品负责人发原型确认卡", {"改了": "没改代码。做了 10 张标注图"}),
                       ("t_budget", "超预算：请写一句判断（接着做／换方案／问他降目标）", {"decision": "接着做"})])
        self.set_lanes([("L3", "t_budget", "超预算：请写一句判断（接着做／换方案／问他降目标）", 700),
                        ("L4", "t_issue", "第 2 版：PM 已亲验，给产品负责人发原型确认卡", 800)])
        r = self.issue("--walkthrough", "t_wpass")
        self.assertEqual(r.code, 0, r.err)
        last = [json.loads(x) for x in open(self.log)][-1]
        self.assertEqual((last["result"], last["lane"], last["lane_change"]), ("issued", "L2 t_v2", "changed"))

    def test_rework_after_walkthrough_rejected_and_named(self):
        self.add_runs([("t_issue", "第 2 版：给产品负责人发原型确认卡", {"改了": "没改代码"}),
                       ("t_rework", "第 2 版 第三方用户体验验收（独立试用）", {"changed_files": ["t156p.js"]})])
        self.set_lanes([("L3", "t_rework", "第 2 版 第三方用户体验验收（独立试用）", 700),
                        ("L4", "t_issue", "第 2 版：给产品负责人发原型确认卡", 900)])
        r = self.issue("--walkthrough", "t_wpass")
        self.assertRejected(r, "L3 t_rework")
        self.assertIn("有改动记录", r.err_json()["error"]["message"])
        self.assertNotIn("t_issue", r.err_json()["error"]["message"])
        self.assertEqual(self.posted(), 0)

    def test_unknown_lane_after_walkthrough_counts_as_change(self):
        self.set_lanes([("L3", "t_mystery", "第 2 版补一处", 700)])
        r = self.issue("--walkthrough", "t_wpass")
        self.assertRejected(r, "判不出 t_mystery 改没改东西")

    def test_lane_change_titles(self):
        import importlib.util
        from helpers import CLI
        spec = importlib.util.spec_from_file_location("nweb_pm_lane", CLI)
        m = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(m)
        os.environ["NWEB_PM_KANBAN_DB"] = self.db
        try:
            self.assertEqual(m.lane_change("t_none", "第 3＋4 版：闸门修好上线后，照存好的参数发原型确认卡"), "nochange")
            self.assertEqual(m.lane_change("t_none", "超预算：请写一句判断"), "nochange")
            self.assertEqual(m.lane_change("t_none", "卡片组件开发卡片列表"), "unknown")
            self.assertEqual(m.lane_change("t_none", "修：发现卡顿"), "unknown")
        finally:
            del os.environ["NWEB_PM_KANBAN_DB"]


class WalkthroughVerdictTextTests(__import__("unittest").TestCase):
    """走查卡正文要求交回第一行写「走查：通过／不行」，闸门要认带冒号的写法（t_b576438a）。"""

    def setUp(self):
        import importlib.util
        from helpers import CLI
        spec = importlib.util.spec_from_file_location("nweb_pm_verdict", CLI)
        self.m = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.m)

    def test_colon_pass(self):
        v = self.m.walkthrough_verdict
        self.assertEqual(v({}, "复核通过（第 1 轮）。走查：通过。两条都过了。", ""), "pass")
        self.assertEqual(v({}, "走查: 可以", ""), "pass")

    def test_colon_fail(self):
        v = self.m.walkthrough_verdict
        self.assertEqual(v({}, "走查：不行。1. 面板被截", ""), "fail")
        self.assertEqual(v({}, "走查：不过，要改 2 处", ""), "fail")
