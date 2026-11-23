import unittest

from helpers import CliTestCase


class ListenerContractTests(CliTestCase):
    """The small surface used by coordinator-style inbox listeners."""

    def test_plain_pass_card_reply_can_be_taken_and_acked(self):
        item = self.srv.inbox.add(
            kind="card_reply",
            ctx={"kind": "card", "id": "C-001", "ticket": "T-001", "title": "Fixture card"},
            reply={"mode": "pass", "text": ""},
        )
        taken = self.run_cli("inbox", "wait", "--take")
        self.assertEqual(taken.code, 0, taken.err)
        payload = taken.json()
        self.assertEqual(payload["items"][0]["seq"], item["seq"])
        self.assertEqual(payload["items"][0]["kind"], "card_reply")
        self.assertEqual(payload["items"][0]["reply"], {"mode": "pass", "text": ""})

        acked = self.run_cli("inbox", "ack", str(item["seq"]))
        self.assertEqual(acked.code, 0, acked.err)
        self.assertEqual(acked.json()["acked"], [item["seq"]])

    def test_context_card_can_be_read_after_listener_wakes(self):
        shown = self.run_cli("card", "show", "C-001")
        self.assertEqual(shown.code, 0, shown.err)
        self.assertEqual(shown.json()["path"], "/cards/C-001")


if __name__ == "__main__":
    unittest.main()
