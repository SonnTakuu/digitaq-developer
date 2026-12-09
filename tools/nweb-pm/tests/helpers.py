import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest

from fake_backend import FakeBackend

HERE = os.path.dirname(os.path.abspath(__file__))
CLI = os.path.join(os.path.dirname(HERE), "nweb_pm.py")
FAKE_TOKEN = "nwcp_FAKEtestTOKEN0123456789abcdefXYZ"


class Result(object):
    def __init__(self, code, out, err):
        self.code, self.out, self.err = code, out, err

    def json(self):
        return json.loads(self.out)

    def err_json(self):
        return json.loads(self.err)


class CliTestCase(unittest.TestCase):
    token = FAKE_TOKEN

    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="nwebpm-test-")
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.token_file = os.path.join(self.tmp, "token")
        self.write_token(self.token)
        self.srv = FakeBackend(self.token).start()
        self.addCleanup(self.srv.stop)

    def write_token(self, tok, mode=0o600):
        with open(self.token_file, "w") as f:
            f.write(tok + "\n")
        os.chmod(self.token_file, mode)

    def env(self, **extra):
        env = {"PATH": os.environ.get("PATH", "/usr/bin:/bin"), "HOME": self.tmp,
               "NWEB_PM_URL": self.srv.url, "NWEB_PM_TOKEN_FILE": self.token_file,
               "NWEB_PM_BACKOFF_SCALE": "0.02", "NWEB_PM_CONSUMER": "test-consumer",
               "NWEB_PM_TIMEOUT": "5", "NWEB_PM_NO_VAULT_SYNC": "1",   # T-248: vault sync has its own tests
               "NWEB_PM_CARD_STYLE": "off",
               "NWEB_PM_RELEASE_REQUIRED": "off"}   # T-379: 收单必填随哪一版有自己的测试（test_release_required.py 打开）   # T-378: card style gate has its own tests (test_card_style_gate.py turns it on)
        for k, v in extra.items():
            if v is None:
                env.pop(k, None)
            else:
                env[k] = v
        return env

    def run_cli(self, *args, **kw):
        stdin = kw.pop("stdin", None)
        env = self.env(**kw.pop("env", {}))
        args = list(args)
        # T-379: 老测试发的选择卡默认带一个 --why-owner，免得 owner_why_gate 抢在它们要测的检查前面；新测试传 why_default=False
        if kw.pop("why_default", True) and args[:2] in (["card", "issue"], ["card", "revise"]) and "--why-owner" not in args:
            args += ["--why-owner", "手感口味"]
        p = subprocess.run([sys.executable, CLI] + args, input=stdin, env=env, cwd=self.tmp,
                           stdout=subprocess.PIPE, stderr=subprocess.PIPE, universal_newlines=True, timeout=60)
        return Result(p.returncode, p.stdout, p.stderr)

    def popen_cli(self, *args, **kw):
        env = self.env(**kw.pop("env", {}))
        return subprocess.Popen([sys.executable, CLI] + list(args), env=env, cwd=self.tmp,
                                stdout=subprocess.PIPE, stderr=subprocess.PIPE, universal_newlines=True)

    def tmpfile(self, name, content, binary=False):
        p = os.path.join(self.tmp, name)
        with open(p, "wb" if binary else "w") as f:
            f.write(content)
        return p

    def assertNoToken(self, *texts):
        for t in texts:
            self.assertNotIn(self.token, t)
