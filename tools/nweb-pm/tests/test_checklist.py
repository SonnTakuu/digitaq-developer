"""T-144: the PM reads which steps of a card the Owner had ticked from the inbox item (and the card), and the help says so."""
import unittest

from helpers import CliTestCase

SNAP = {"total": 5, "checked": [{"n": n, "id": "step:%d" % (n - 1), "text": "步骤%d → 看到%d" % (n, n)} for n in (1, 2, 3)],
        "unchecked": [{"n": n, "id": "step:%d" % (n - 1), "text": "步骤%d → 看到%d" % (n, n)} for n in (4, 5)]}


class ChecklistTests(CliTestCase):
    def test_inbox_show_returns_the_ticked_and_unticked_steps(self):
        for kind, key in (("say", "say"), ("card_hold", "hold"), ("card_reply", "reply")):
            self.srv.inbox.add(seq=500, kind=kind, ctx={"kind": "card", "id": "C-001"}, **{key: {"text": "没勾的有问题", "checklist": SNAP}})
            self.srv.route("GET", "/inbox/500", (200, {"item": self.srv.inbox.items[-1]}))
            out = self.run_cli("inbox", "show", "500").json()["item"]
            c = out[key]["checklist"]
            self.assertEqual([i["n"] for i in c["unchecked"]], [4, 5], kind)
            self.assertEqual(c["unchecked"][0]["text"], "步骤4 → 看到4")
            self.assertEqual([i["n"] for i in c["checked"]], [1, 2, 3])

    def test_card_show_returns_the_live_checklist(self):
        card = {"id": "C-001", "state": "pending", "checklist": [{"n": 1, "id": "step:0", "text": "A", "checked": True}, {"n": 2, "id": "step:1", "text": "B", "checked": False}]}
        self.srv.route("GET", "/cards/C-001", (200, {"card": card}))
        out = self.run_cli("card", "show", "C-001").json()["card"]
        self.assertEqual([(i["n"], i["checked"]) for i in out["checklist"]], [(1, True), (2, False)])

    def test_help_names_the_fields(self):
        for argv in (("inbox", "--help"), ("card", "show", "--help")):
            r = self.run_cli(*argv)
            self.assertEqual(r.code, 0, r.err)
            for word in ("say.checklist", "hold.checklist", "reply.checklist", "unchecked", "checked", "n, id, text"):
                self.assertIn(word, r.out, argv)


if __name__ == "__main__":
    unittest.main()
