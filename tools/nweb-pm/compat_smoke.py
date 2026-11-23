#!/usr/bin/env python3
"""Repeatable compatibility probe for an explicitly started new service.

The probe does not start a fixture or discover a deployment. Set
``NWEB_PM_TEST_URL`` and ``NWEB_PM_TEST_TOKEN_FILE`` to a disposable service
and a synthetic PM token file, then run this script. The token is passed only
to the CLI child process and is never printed.
"""

import json
import os
import subprocess
import sys
import tempfile


HERE = os.path.dirname(os.path.abspath(__file__))


def run(cli, args, env):
    return subprocess.run(
        [sys.executable, cli] + list(args),
        cwd=tempfile.gettempdir(),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        timeout=30,
    )


def json_output(proc):
    try:
        return json.loads(proc.stdout) if proc.stdout else {}
    except ValueError:
        return {}


def main():
    url = os.environ.get("NWEB_PM_TEST_URL")
    token_file = os.environ.get("NWEB_PM_TEST_TOKEN_FILE")
    if not url or not token_file:
        print(json.dumps({"service": "new-service", "passed": False,
                          "reason": "set NWEB_PM_TEST_URL and NWEB_PM_TEST_TOKEN_FILE"}, sort_keys=True))
        return 2

    cli = os.path.join(HERE, "nweb_pm.py")
    # Keep the child environment narrow. In particular, do not forward a
    # general token variable or a proxy setting from the invoking shell.
    env = {
        "PATH": os.environ.get("PATH", "/usr/bin:/bin"),
        "NWEB_PM_URL": url,
        "NWEB_PM_TOKEN_FILE": token_file,
        "NWEB_PM_CONSUMER": "compat-probe",
        "NWEB_PM_TIMEOUT": "5",
        "NWEB_PM_BACKOFF_SCALE": "0.01",
    }
    checks = []

    proc = run(cli, ["me"], env)
    body = json_output(proc)
    checks.append({"command": "me", "exit": proc.returncode,
                   "ok": proc.returncode == 0 and body.get("ok") is True})

    proc = run(cli, ["board"], env)
    body = json_output(proc)
    checks.append({"command": "board", "exit": proc.returncode,
                   "shape": proc.returncode == 0 and isinstance(body.get("tickets"), list)
                   and isinstance(body.get("cards"), list)})

    proc = run(cli, ["channel", "list"], env)
    body = json_output(proc)
    checks.append({"command": "channel list", "exit": proc.returncode,
                   "shape": proc.returncode == 0 and isinstance(body.get("channels"), list)})

    # A fresh disposable service has no inbox item. This still exercises the
    # listener route, timeout exit code, and JSON envelope without creating
    # persistent test data.
    proc = run(cli, ["inbox", "wait", "--timeout", "0.2"], env)
    body = json_output(proc)
    checks.append({"command": "inbox wait --timeout", "exit": proc.returncode,
                   "empty": proc.returncode == 3 and body.get("items") == []})

    proc = run(cli, ["inbox", "take"], env)
    body = json_output(proc)
    checks.append({"command": "inbox take", "exit": proc.returncode,
                   "empty": proc.returncode == 3 and body.get("items") == []})

    result = {"service": "new-service", "checks": checks,
              "passed": all(c.get("exit") in (0, 3) and all(
                  value for key, value in c.items() if key not in ("command", "exit"))
                  for c in checks)}
    print(json.dumps(result, ensure_ascii=False, sort_keys=True))
    return 0 if result["passed"] else 1


if __name__ == "__main__":
    sys.exit(main())
