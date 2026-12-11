"""T-462 check_reserved_tickets.py：只查新增行；带 T 编号／reserved-ok 放行；开关停检。"""
import os, subprocess, sys, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPT = os.path.join(HERE, "..", "check_reserved_tickets.py")


def run(repo, *a):
    return subprocess.run([sys.executable, "-I", SCRIPT, "--repo", repo, *a], capture_output=True, text=True)


class ReservedTicketTests(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp()
        g = lambda *a: subprocess.run(["git", "-C", self.d, "-c", "user.email=a@b", "-c", "user.name=x", *a], check=True, capture_output=True)
        g("init", "-q")
        open(os.path.join(self.d, "old.swift"), "w", encoding="utf-8").write("// \u9884\u7559\uff1a\u65e7\u8d26\nlet a = 1\n")
        g("add", "."); g("commit", "-qm", "base")

    def test_old_lines_not_blocked_but_listed(self):
        self.assertEqual(run(self.d, "--base", "HEAD").returncode, 0)
        r = run(self.d, "--all")
        self.assertEqual(r.returncode, 0)
        self.assertIn("old.swift:1", r.stdout)

    def test_new_line_without_ticket_fails_with_ticket_passes(self):
        p = os.path.join(self.d, "new.js")
        open(p, "w", encoding="utf-8").write("// \u9884\u7559\uff1a\u751f\u65e5\u732b\u6761\nlet x = 0;\n// TODO later\n")
        r = run(self.d, "--base", "HEAD")
        self.assertEqual(r.returncode, 1)
        self.assertIn("new.js:1", r.stdout); self.assertIn("new.js:3", r.stdout)
        open(p, "w", encoding="utf-8").write("// \u9884\u7559\uff1a\u751f\u65e5\u732b\u6761 T-471\nlet x = 0;\n// TODO later\n// see T-9999\n")
        self.assertEqual(run(self.d, "--base", "HEAD").returncode, 0)
        open(p, "w", encoding="utf-8").write("let x = 0; // \u9884\u7559\u6eda\u52a8\u6761\u4f4d\u7f6e reserved-ok: \u7248\u5f0f\u7528\u8bcd\n")
        self.assertEqual(run(self.d, "--base", "HEAD").returncode, 0)

    def test_ticket_right_after_cjk(self):
        p = os.path.join(self.d, "cjk.js")
        open(p, "w", encoding="utf-8").write("// \u9884\u7559\uff0c\u89c1T-462\nlet y = 1;\n")
        self.assertEqual(run(self.d, "--base", "HEAD").returncode, 0)
        open(p, "w", encoding="utf-8").write("// \u9884\u7559 xT-462\nlet y = 1;\n")
        self.assertEqual(run(self.d, "--base", "HEAD").returncode, 1)

    def test_ui_string_and_docs_not_flagged(self):
        open(os.path.join(self.d, "ui.swift"), "w", encoding="utf-8").write('Button("\u4ee5\u540e\u518d\u8bf4")\nlet todo = 1\n')
        open(os.path.join(self.d, "notes.md"), "w", encoding="utf-8").write("TODO \u9884\u7559\n")
        self.assertEqual(run(self.d, "--base", "HEAD").returncode, 0)


if __name__ == "__main__":
    unittest.main()
