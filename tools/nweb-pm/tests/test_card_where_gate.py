"""Selection cards need an App and a screen, not just a project example."""
import json
import sqlite3
from pathlib import Path

from helpers import CliTestCase


class CardWhereTests(CliTestCase):
    def setUp(self):
        super().setUp()
        self.srv.route("POST", "/cards", (200, {"version": 1, "card": {"id": "C-901"}}))
        self.db = str(Path(self.tmp) / "kanban.db")
        con = sqlite3.connect(self.db)
        try:
            con.execute("CREATE TABLE tasks (id, title, body, status, completed_at, result)")
            con.execute("CREATE TABLE task_runs (id, task_id, status, summary, outcome)")
            con.execute("INSERT INTO tasks VALUES ('t_ui1', '改界面', '类别：界面', 'done', 1, '')")
            con.commit()
        finally:
            con.close()
        self.srv.route("GET", "/tickets/T-453", (200, {"ticket": {"lanes": [
            {"kind": "hermes", "ref": "t_ui1", "state": "done"}]}}))
        self.srv.route("GET", "/tickets/T-900", (200, {"ticket": {"lanes": []}}))

    def exercise(self, body, *, kind="dev", ticket="T-453", blocked=False, style=False):
        draft = {"ifNot": "先照旧。", "whyOwner": "手感口味", **body, "kind": kind, "ticket": ticket}
        path = self.tmpfile("draft.json", json.dumps(draft, ensure_ascii=False))
        before = len(self.srv.reqs("POST", "/cards"))
        for args in (("check",), ("issue", "--ticket", ticket, "--kind", kind)):
            with self.subTest(command=args[0]):
                env: dict[str, str | None] = {"NWEB_PM_KANBAN_DB": self.db}
                if style:
                    env["NWEB_PM_CARD_STYLE"] = None
                r = self.run_cli("card", *args, "--json", path, why_default=False, env=env)
                self.assertEqual(r.code, 2 if blocked else 0, r.err or r.out)
                if blocked:
                    self.assertEqual(r.err_json()["error"]["code"], "card_no_where")
                    self.assertIn("C-510", r.err)
        self.assertEqual(len(self.srv.reqs("POST", "/cards")), before + (0 if blocked else 1))

    def test_project_example_and_prototype_page_do_not_locate_the_question(self):
        self.exercise({"todo": "看一眼 TYDD、MINI 里和助手聊天的新样子；方案页里点一下。",
                       "reply": {"mode": "yesno", "items": [
                           {"key": "1", "q": "点会话列表里项目那一行（例：NWEB），看板挪到页头一颗圆钮？"}]},
                       "more": [["图从哪来", "左边是 TYDD 0.2.3 网页的演示模式；按折叠屏外屏尺寸拍的。"]]},
                      blocked=True)

    def test_shared_where_section_locates_the_choice(self):
        self.exercise({"todo": "先到哪里，点一个。",
                       "reply": {"mode": "choice", "options": [
                           {"key": "talk", "title": "先到对话", "sub": "少点一下"},
                           {"key": "board", "title": "先到看板", "sub": "对话还是手动打开"}]},
                       "more": [["在哪、什么场景", "TYDD 底部「聊天」那一栏。"]]})

    def test_only_app_or_only_screen_is_not_enough(self):
        for q in ("在 Developer 里照旧？", "从设置页开始？"):
            self.exercise({"todo": "请定一下。", "reply": {"mode": "yesno", "items": [{"key": "1", "q": q}]}},
                          blocked=True)

    def test_question_or_see_text_can_locate_yesno(self):
        self.exercise({"todo": "请定一下。", "reply": {"mode": "yesno", "items": [
            {"key": "1", "q": "sora 设置页要不要保留？"}]}})
        self.exercise({"todo": "请定一下。", "reply": {"mode": "yesno", "items": [
            {"key": "1", "q": "照旧？"}]}, "see": {"text": "在看板的待办列表里。"}})

    def test_option_title_and_sub_are_one_section(self):
        self.exercise({"todo": "请选一个。", "reply": {"mode": "choice", "options": [
            {"key": "a", "title": "在 Developer", "sub": "从设置页开始"},
            {"key": "b", "title": "从工具列表开始", "sub": "常用工具放在前面"}]}})

    def test_other_modes_and_unblock_do_not_need_a_screen(self):
        for mode in ("pass", "approve", "done"):
            self.exercise({"todo": "请看结果。", "reply": {"mode": mode}})
        self.exercise({"todo": "请定一下。", "reply": {"mode": "yesno", "items": [
            {"key": "1", "q": "照旧？"}]}}, kind="unblock")

    def test_non_interface_choice_without_screen_passes(self):
        self.exercise({"todo": "额度用尽那几小时管理岗退不退 GPT？",
                       "ifNot": "不定就停在模型切换，会晚约 2 小时。",
                       "whyOwner": "等多久",
                       "reply": {"mode": "choice", "options": [
                           {"key": "a", "title": "临时切换", "sub": "不等额度恢复"},
                           {"key": "b", "title": "等额度恢复", "sub": "保留原安排"}]}},
                      kind="dev", ticket="T-900", style=True)

    def test_interface_misblock_from_flag_or_json_is_logged_only_on_issue(self):
        draft = {"ticket": "T-453", "kind": "dev", "todo": "请定一下。", "ifNot": "先照旧。",
                 "whyOwner": "手感口味", "reply": {"mode": "yesno", "items": [{"key": "1", "q": "照旧？"}]}}
        log = Path(self.tmp) / "DigitaqAgent/kit-staging/handover/_logs/card-where-gate.jsonl"

        def lines():
            return [json.loads(s) for s in log.read_text().splitlines()] if log.exists() else []

        for i, source in enumerate(("flag", "json")):
            with self.subTest(source=source):
                reason = "程序误拦：这张只问制度，不改界面（%s）" % source
                body = dict(draft, misblock=reason) if source == "json" else draft
                args = ("--misblock", reason) if source == "flag" else ()
                path = self.tmpfile("override.json", json.dumps(body, ensure_ascii=False))
                opts = {"env": {"NWEB_PM_KANBAN_DB": self.db}, "why_default": False}
                check = self.run_cli("card", "check", "--json", path, *args, **opts)
                self.assertEqual(check.code, 0, check.err)
                self.assertTrue(check.json()["whereMisblock"])
                self.assertEqual(len(lines()), i)
                self.assertEqual(len(self.srv.reqs("POST", "/cards")), i)
                issue = self.run_cli("card", "issue", "--json", path, "--ticket", "T-453", "--kind", "dev", *args, **opts)
                self.assertEqual(issue.code, 0, issue.err)
                self.assertEqual(len(lines()), i + 1)
                self.assertEqual(lines()[-1]["kind"], "misblock")
                self.assertEqual(lines()[-1]["reason"], reason)
                self.assertEqual(lines()[-1]["ticket"], "T-453")
                posts = self.srv.reqs("POST", "/cards")
                self.assertEqual(len(posts), i + 1)
                self.assertNotIn("misblock", json.loads(posts[-1].raw))

    def test_reasonless_misblock_does_not_override_location(self):
        self.exercise({"todo": "请定一下。", "misblock": "程序误拦：  ",
                       "reply": {"mode": "yesno", "items": [{"key": "1", "q": "照旧？"}]}}, blocked=True)
