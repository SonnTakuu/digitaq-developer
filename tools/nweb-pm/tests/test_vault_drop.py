"""T-248: inbox commands first move the Owner's secrets (vault drops) into the shared vault and reply 已存好."""
import hashlib
import json
import os
import stat
import unittest

from helpers import CliTestCase

DROP = "0f8a3c2e-1b2d-4e5f-8a9b-0c1d2e3f4a5b"
FAKE = "Fake-T248-unit-0000"
VAULT = """#!/bin/sh
# fake digitaq-vault: records the name argument and the stdin value, answers metadata only
[ "$1" = write-note ] || exit 9
cat > "$FAKE_VAULT_DIR/value-$$"
echo "$3" > "$FAKE_VAULT_DIR/name-$$"
[ -f "$FAKE_VAULT_DIR/fail" ] && { echo '{"success": false}'; exit 1; }
echo '{"id": "11111111-2222-3333-4444-555555555555", "name": "x", "revisionDate": "r"}'
"""


class VaultDropTests(CliTestCase):
    def setUp(self):
        CliTestCase.setUp(self)
        self.vdir = os.path.join(self.tmp, "vault")
        os.mkdir(self.vdir)
        self.cli = self.tmpfile("fake-vault", VAULT)
        os.chmod(self.cli, stat.S_IRWXU)
        drop = {"id": DROP, "at": 1795948800000, "ticket": "T-248", "ctx": {"kind": "none"}, "conv": None,
                "seq": 41, "msgUid": "m-1", "source": "say", "secrets": [{"key": u"密钥", "value": FAKE}]}
        self.srv.route("GET", "/vault-drops", (200, {"drops": [drop]}), (200, {"drops": []}))
        self.srv.route("POST", "/vault-drops/%s/done" % DROP, (200, {"ok": True, "deleted": True}))

    def venv(self):
        return {"NWEB_PM_NO_VAULT_SYNC": None, "NWEB_PM_VAULT_CLI": self.cli, "FAKE_VAULT_DIR": self.vdir}

    def files(self, prefix):
        return [open(os.path.join(self.vdir, f), encoding="utf-8").read() for f in os.listdir(self.vdir) if f.startswith(prefix)]

    def test_inbox_list_stores_replies_and_clears_before_the_pm_reads(self):
        r = self.run_cli("inbox", "list", env=self.venv())
        self.assertEqual(r.code, 0, r.err)
        self.assertEqual(self.files("value-"), [FAKE])                      # value reached the vault on stdin
        self.assertEqual([n.strip() for n in self.files("name-")], [u"T-248 · 产品负责人看板发来的密钥 · " + __import__("datetime").datetime.fromtimestamp(1795948800).strftime("%m-%d %H:%M")])
        paths = [(q.method, q.path) for q in self.srv.reqs()]
        self.assertEqual(paths, [("GET", "/vault-drops"), ("POST", "/say"), ("POST", "/vault-drops/%s/done" % DROP), ("GET", "/inbox")])
        say = self.srv.reqs("POST", "/say")[0].json
        self.assertEqual(say["replyTo"], 41)
        self.assertTrue(say["text"].startswith(u"已存好"))
        self.assertNotIn(FAKE, json.dumps(say, ensure_ascii=False))
        state_dir = os.path.join(self.tmp, ".local", "state", "nweb-pm")
        for name in os.listdir(state_dir):
            with open(os.path.join(state_dir, name), "rb") as f:
                self.assertNotIn(FAKE.encode(), f.read(), name)
        self.assertNotIn(FAKE, r.out + r.err)
        self.assertEqual(json.load(open(os.path.join(state_dir, "vault-drop.json"))), {})

    def test_vault_failure_keeps_the_drop_and_the_inbox_command_still_works(self):
        open(os.path.join(self.vdir, "fail"), "w").close()
        r = self.run_cli("inbox", "list", env=self.venv())
        self.assertEqual(r.code, 0, r.err)
        paths = [(q.method, q.path) for q in self.srv.reqs()]
        self.assertEqual(paths, [("GET", "/vault-drops"), ("GET", "/inbox")])   # no reply, no done
        self.assertNotIn(FAKE, r.out + r.err)

    def test_supervisor_and_advisor_inbox_do_not_sync(self):
        for conv in ("supervisor", "advisor"):
            self.srv.requests[:] = []
            env = dict(self.venv(), NWEB_PM_SV_TOKEN_FILE=self.token_file, NWEB_PM_ADV_TOKEN_FILE=self.token_file)
            r = self.run_cli("inbox", "list", "--conv", conv, env=env)
            self.assertEqual(r.code, 0, r.err)
            self.assertEqual([q.path for q in self.srv.reqs()], ["/inbox"])

    def test_old_backend_without_drops_is_ignored(self):
        self.srv.route("GET", "/vault-drops", (404, {"error": {"code": "not_found", "message": "x"}}))
        r = self.run_cli("inbox", "list", env=self.venv())
        self.assertEqual(r.code, 0, r.err)
        self.assertEqual([q.path for q in self.srv.reqs()], ["/vault-drops", "/inbox"])

    def test_vault_sync_command(self):
        r = self.run_cli("vault", "sync", env=self.venv())
        self.assertEqual(r.code, 0, r.err)
        self.assertEqual(json.loads(r.out)["stored"], 1)


if __name__ == "__main__":
    unittest.main()
