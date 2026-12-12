# -*- coding: utf-8 -*-
"""代码框闸自测：python3 -m unittest nweb-pm/tests-code/test_code_box_gate.py"""
import os, sys, unittest
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
os.environ.pop("NWEB_PM_CODE_GATE", None); os.environ.pop("NWEB_PM_CODE_OK", None)
os.environ["NWEB_PM_CODE_LOG"] = "/nonexistent/x.jsonl"
import code_box_gate as g

BAD = [
    ("裸命令行", u"点一下复制下面整行回车\nsudo launchctl kickstart -k system/foo"),
    ("带 $ 的命令", u"在终端运行：\n$ docker ps -a"),
    ("路径含 ~", u"文件在 ~/.local/bin/claude 里"),
    ("中文句子里夹绝对路径", u"请打开 ~/DigitaqAgent/rules 看一下"),
    ("环境变量赋值", u"先设 CLAUDE_CONFIG_DIR=/Volumes/x/y 再登录"),
    ("管道", u"hermes kanban list | grep blocked"),
    ("重定向", u"echo hi > out.txt"),
    ("输入后跟字串", u"登录时输入 admin2026 即可"),
    ("填入密钥样字串", u"在框里填入 sk_test_abc123"),
    ("命令在列表里", u"1. brew install jq"),
    ("--flag=value", u"加参数 --port=8080 再启动"),
    ("只放在 more 的路径", None),
]
GOOD = [
    ("已在行内代码里", u"点一下复制：`CLAUDE_CONFIG_DIR=/Volumes/x/y ~/.local/bin/claude auth login --claudeai`"),
    ("已在围栏里", u"运行：\n```\nsudo launchctl kickstart -k system/foo\n```\n然后等一分钟"),
    ("网址不算", u"打开 https://board.example.com/a/b?x=1 看一下"),
    ("纯中文", u"我先替你定了推荐方案，不定会停在原型，晚约 2 小时"),
    ("日期与分数", u"11/19 之前，完成 3/4，和/或 两种都行"),
    ("普通英文名词", u"打开 Docker 的设置页，再看 Open WebUI 的状态"),
    ("运行后跟中文", u"运行完成后告诉我结果"),
    ("邮箱", u"用 sora@gmail.example 这一户登录"),
]

class T(unittest.TestCase):
    def test_bad(self):
        for name, text in BAD:
            if text is None:
                continue
            self.assertTrue(g.find_naked(text), name)
    def test_good(self):
        for name, text in GOOD:
            self.assertEqual(g.find_naked(text), [], name + " " + str(g.find_naked(text)))
    def test_more_field_and_gate(self):
        body = {"todo": u"请做一件事", "ifNot": u"不做就停", "more": [[u"原因", u"路径是 ~/hermes-home/x"]]}
        with self.assertRaises(ValueError):
            g.gate("POST", "/cards", body)
        body["more"] = [[u"原因", u"路径是 `~/hermes-home/x`"]]
        g.gate("POST", "/cards", body)
    def test_other_entries(self):
        for path in ("/say", "/messages", "/sv/say", "/adv/say"):
            with self.assertRaises(ValueError):
                g.gate("POST", path, {"text": u"跑 git pull origin main"})
        with self.assertRaises(ValueError):
            g.gate("PATCH", "/cards/C-1", {"todo": u"~/x/y"})
        g.gate("GET", "/cards", {"todo": u"~/x/y"})       # 读不拦
        g.gate("POST", "/inbox/ack", {"text": u"~/x/y"})  # 不是发给他的
    def test_ok_env(self):
        os.environ["NWEB_PM_CODE_OK"] = u"测试放行"
        try:
            g.gate("POST", "/say", {"text": u"~/x/y"})
        finally:
            del os.environ["NWEB_PM_CODE_OK"]

if __name__ == "__main__":
    unittest.main()


def test_copy_prompt_must_be_in_code():
    import code_box_gate as g
    assert g.find_naked("请把下面这段复制后发到 Codex 里：\n请读取说明并接手合并工作")
    assert g.find_naked("在 Claude Code 里粘贴：继续上一次的任务，先读交接说明")
    assert not g.find_naked("在 Claude Code 里粘贴：`继续上一次的任务，先读交接说明`")
    assert not g.find_naked("我已经把结果发给总监：它会在今晚处理。")
