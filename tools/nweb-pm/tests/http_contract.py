#!/usr/bin/env python3
"""Run the nweb-pm command family against the real board HTTP routes.

The companion Node process mounts the production board module on a temporary
SQLite database, creates a dynamic synthetic PM token in a temporary file,
and listens on a temporary loopback port. No deployed service is contacted.
This is deliberately separate from the old fake backend tests: those remain
useful for deterministic retries, drops, malformed responses, and superseded
listeners; this file checks the actual HTTP route and storage integration.
"""

import json
import os
import re
import secrets
import selectors
import signal
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request


HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
CLI = os.path.join(ROOT, "tools", "nweb-pm", "nweb_pm.py")
SERVER = os.path.join(HERE, "http_contract_server.mjs")
FULL_SERVER = os.path.join(HERE, "full_service_server.mjs")


class ContractError(AssertionError):
    pass


class Service:
    def __init__(self, temp, full_service=False):
        self.temp = temp
        self.full_service = full_service
        self.token_file = os.path.join(temp, "pm-token")
        self.data_dir = os.path.join(temp, "service-data")
        self.root_dir = os.path.join(temp, "full-root")
        self.process = None
        self.port = None

    def start(self):
        env = {
            "PATH": os.environ.get("PATH", "/usr/bin:/bin"),
            "NWEB_TEST_TOKEN_FILE": self.token_file,
            "NWEB_TEST_DATA_DIR": self.data_dir,
        }
        if self.full_service:
            env["NWEB_TEST_ROOT"] = self.root_dir
            env["NWEB_TEST_DB_PATH"] = os.path.join(self.root_dir, "service.db")
        self.process = subprocess.Popen(
            ["node", FULL_SERVER if self.full_service else SERVER],
            cwd=ROOT,
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            bufsize=1,
        )
        selector = selectors.DefaultSelector()
        selector.register(self.process.stdout, selectors.EVENT_READ)
        deadline = time.monotonic() + 15
        line = None
        while time.monotonic() < deadline:
            if self.process.poll() is not None:
                error = self.process.stderr.read() if self.process.stderr else ""
                raise ContractError("isolated service exited before READY: " + error[-500:])
            events = selector.select(0.25)
            if events:
                line = self.process.stdout.readline().strip()
                if line.startswith("READY "):
                    break
        selector.close()
        if not line or not line.startswith("READY "):
            raise ContractError("isolated service did not become ready")
        self.port = int(line.split(" ", 1)[1])
        if self.full_service:
            self.setup_full_service()
        return self

    def http_json(self, method, path, body=None, cookie=None):
        data = None if body is None else json.dumps(body, ensure_ascii=False).encode("utf-8")
        headers = {}
        if body is not None:
            headers["Content-Type"] = "application/json"
        if cookie:
            headers["Cookie"] = cookie
        request = urllib.request.Request(
            "http://127.0.0.1:%d%s" % (self.port, path),
            data=data,
            method=method,
            headers=headers,
        )
        try:
            response = urllib.request.urlopen(request, timeout=10)
            raw = response.read()
            return response.status, response.headers, json.loads(raw.decode("utf-8")) if raw else None
        except urllib.error.HTTPError as error:
            raw = error.read()
            try:
                body_value = json.loads(raw.decode("utf-8")) if raw else None
            except ValueError:
                body_value = None
            return error.code, error.headers, body_value

    def setup_full_service(self):
        synthetic_password = "Synthetic-" + secrets.token_urlsafe(16) + "A1!"
        status, headers, body = self.http_json("POST", "/api/setup", {
            "username": "fixture-owner",
            "displayName": "Fixture Owner",
            "password": synthetic_password,
            "lang": "zh",
        })
        if status != 201:
            raise ContractError("full service setup failed with status %s" % status)
        cookie = headers.get("set-cookie", "").split(";", 1)[0]
        if not cookie:
            raise ContractError("full service setup did not return a session cookie")
        status, _, bootstrap = self.http_json("GET", "/api/collab", cookie=cookie)
        if status != 200 or not bootstrap.get("homeConvUid"):
            raise ContractError("full service collab bootstrap failed")
        self.owner_cookie = cookie
        conversation = bootstrap["homeConvUid"]
        for index in range(1, 5):
            status, _, _ = self.http_json(
                "POST",
                "/api/chat/conversations/%s/messages" % urllib.parse.quote(conversation, safe=""),
                {
                    "clientId": "full-contract-%03d" % index,
                    "kind": "text",
                    "text": "synthetic inbox item",
                },
                cookie=cookie,
            )
            if status not in (200, 201):
                raise ContractError("full service inbox seed failed with status %s" % status)

    def stop(self):
        if not self.process:
            return
        if self.process.poll() is None:
            self.process.send_signal(signal.SIGTERM)
            try:
                self.process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait(timeout=5)
        self.process = None

    def env(self):
        return {
            "PATH": os.environ.get("PATH", "/usr/bin:/bin"),
            "HOME": self.temp,
            "NWEB_PM_URL": "http://127.0.0.1:%d" % self.port,
            "NWEB_PM_TOKEN_FILE": self.token_file,
            "NWEB_PM_CONSUMER": "http-contract",
            "NWEB_PM_TIMEOUT": "5",
            "NWEB_PM_BACKOFF_SCALE": "0.01",
        }

    def run(self, *args, expect=0, stdin=None, label=None):
        proc = subprocess.run(
            [sys.executable, CLI] + list(args),
            cwd=self.temp,
            env=self.env(),
            input=stdin,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            timeout=45,
        )
        if proc.returncode != expect:
            name = label or " ".join(args)
            raise ContractError("%s returned %s, expected %s; stderr=%s" %
                                (name, proc.returncode, expect, proc.stderr[-600:]))
        if expect != 0 and not proc.stdout.strip():
            return None, proc
        try:
            body = json.loads(proc.stdout) if proc.stdout else None
        except ValueError as error:
            raise ContractError("%s did not return JSON: %s" % (label or " ".join(args), error))
        return body, proc


class Contract:
    def __init__(self, temp, full_service=False):
        self.temp = temp
        self.full_service = full_service
        self.service = None
        self.op_number = 0
        self.checks = []
        self.ids = {}

    def op(self, label):
        self.op_number += 1
        return "hc-%03d-%s" % (self.op_number, re.sub("[^A-Za-z0-9_-]", "-", label)[:20])

    def record(self, label, detail=None):
        row = {"check": label, "ok": True}
        if detail:
            row.update(detail)
        self.checks.append(row)

    def run(self, label, *args, expect=0, stdin=None):
        body, proc = self.service.run(*args, expect=expect, stdin=stdin, label=label)
        self.record(label, {"exit": proc.returncode})
        return body

    def write_json(self, name, body):
        path = os.path.join(self.temp, name)
        with open(path, "w", encoding="utf-8") as stream:
            json.dump(body, stream, ensure_ascii=False)
        return path

    @staticmethod
    def ticket(body):
        return body.get("ticket", body)

    @staticmethod
    def card(body):
        return body.get("card", body)

    @staticmethod
    def idea(body):
        return body.get("idea", body)

    @staticmethod
    def message(body):
        return body.get("message", body)

    def run_first_service(self):
        self.service = Service(self.temp, self.full_service).start()

        me = self.run("me", "me")
        assert me.get("ok") is True
        self.record("me readback", {"ownerId": me.get("owner", {}).get("id")})

        projects = self.run("project list (empty)", "project", "list")
        assert projects.get("projects") == []

        added = self.run("project add", "project", "add", "fixture", "--name", "Fixture Project",
                         "--note", "synthetic", "--sort", "1", "--op", self.op("project-add"))
        assert self.project_id(added) == "fixture"
        self.run("project set", "project", "set", "fixture", "--name", "Fixture Updated",
                 "--note", "updated", "--sort", "2", "--op", self.op("project-set"))
        self.run("project archive", "project", "set", "fixture", "--archive", "--op", self.op("project-archive"))
        self.run("project unarchive", "project", "set", "fixture", "--unarchive", "--op", self.op("project-unarchive"))
        projects = self.run("project list", "project", "list")
        assert any(p.get("id") == "fixture" and not p.get("archived") for p in projects.get("projects", []))

        channels = self.run("channel list", "channel", "list")
        assert isinstance(channels.get("channels"), list)
        self.run("channel set", "channel", "set", "proto", "--name", "Fixture Proto",
                 "--what", "synthetic channel", "--base", "https://example.test",
                 "--addr", "example.test", "--note", "fixture note", "--empty", "none",
                 "--op", self.op("channel-set"))
        channels = self.run("channel list readback", "channel", "list")
        assert any(c.get("key") == "proto" and c.get("name") == "Fixture Proto" for c in channels.get("channels", []))

        core_body = self.run(
            "ticket new",
            "ticket", "new", "--project", "fixture", "--title", "Core HTTP ticket",
            "--type", "feature", "--flow", "full", "--said", "synthetic request",
            "--got", "PM understanding", "--added", "PM addition", "--ask", "first ask",
            "--op", self.op("ticket-new"),
        )
        core = self.ticket(core_body)
        self.ids["core"] = core["id"]
        self.run("ticket show", "ticket", "show", self.ids["core"])
        tickets = self.run("ticket list", "ticket", "list", "--project", "fixture", "--state", "run",
                           "--step", "intake", "--limit", "50")
        assert any(t.get("id") == self.ids["core"] for t in tickets.get("tickets", []))
        if self.full_service:
            self.check_release(self.ids["core"])

        changed = self.run(
            "ticket set and append",
            "ticket", "set", self.ids["core"], "--title", "Core HTTP ticket updated",
            "--got", "Updated understanding", "--add-said", "follow-up request",
            "--add-added", "follow-up addition", "--next", "next action",
            "--waiting-on", "dev", "--waiting-note", "synthetic worker", "--ask", "second ask",
            "--result", "tracking result", "--op", self.op("ticket-set"),
        )
        assert self.ticket(changed).get("title") == "Core HTTP ticket updated"
        self.run("ticket ask done", "ticket", "set", self.ids["core"], "--ask-done", "1",
                 "--ask-note", "completed first ask", "--op", self.op("ask-done"))
        self.run("ticket ask drop", "ticket", "set", self.ids["core"], "--ask-drop", "2",
                 "--ask-note", "not needed", "--op", self.op("ask-drop"))

        after_done = self.run("ticket step done", "ticket", "step", self.ids["core"], "--done",
                              "--by", "pm", "--summary", "intake checked", "--op", self.op("step-done"))
        assert self.ticket(after_done).get("step") == "research"
        custom_steps = [{"key": s["key"], "name": s["name"], "owners": s["owners"]}
                        for s in self.ticket(self.run("ticket show for steps", "ticket", "show", self.ids["core"])).get("steps", [])]
        custom_steps.append({"key": "x-http", "name": "HTTP contract", "owners": ["pm"]})
        steps_file = self.write_json("steps.json", custom_steps)
        self.run("ticket steps replace", "ticket", "steps", self.ids["core"], "--json", steps_file,
                 "--op", self.op("ticket-steps"))
        self.run("ticket step to", "ticket", "step", self.ids["core"], "--to", "plan",
                 "--op", self.op("step-to"))
        self.run("ticket step skip", "ticket", "step", self.ids["core"], "--skip", "proto,trial",
                 "--op", self.op("step-skip"))
        self.run("ticket step unskip", "ticket", "step", self.ids["core"], "--unskip", "proto",
                 "--op", self.op("step-unskip"))

        self.run(
            "ticket reach",
            "ticket", "reach", self.ids["core"], "proto", "--state", "on", "--version", "fixture-v1",
            "--look-text", "fixture board", "--path", "Board", "--path", "Fixture",
            "--link-channel", "proto", "--link-query", "go=fixture", "--label", "Open fixture",
            "--howto", "Open board::See fixture", "--op", self.op("ticket-reach"),
        )
        self.run("ticket lane", "ticket", "lane", self.ids["core"], "L1", "--kind", "other",
                 "--title", "HTTP lane", "--state", "doing", "--ref", "fixture-ref",
                 "--assignee", "fixture", "--note", "synthetic", "--deliverable", "HTTP evidence",
                 "--op", self.op("ticket-lane"))
        import datetime
        now_iso = datetime.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%S.000Z")
        act_file = self.write_json("lane-activity.json", [{"at": now_iso, "kind": "comment", "who": "dev", "text": "fixture comment"}])
        act = self.run("ticket lane-activity", "ticket", "lane-activity", self.ids["core"], "L1", "--json", act_file,
                       "--op", self.op("ticket-lane-activity"))
        assert act.get("items") == 1
        shown = self.ticket(self.run("ticket show lane activity", "ticket", "show", self.ids["core"]))
        assert shown["lanes"][0]["activity"][0]["text"] == "fixture comment"
        feed = self.run("feed", "feed", "--ticket", self.ids["core"], "--limit", "5")
        assert feed["items"] and all(i["ticket"] == self.ids["core"] for i in feed["items"])
        self.run("ticket lane remove", "ticket", "lane-rm", self.ids["core"], "L1",
                 "--op", self.op("ticket-lane-rm"))
        self.run("ticket step close", "ticket", "step", self.ids["core"], "--to", "build",
                 "--close", "--op", self.op("ticket-close"))
        closed = self.ticket(self.run("ticket closed readback", "ticket", "show", self.ids["core"]))
        assert closed.get("state") == "done"

        # Each reply mode is accepted by the real card writer. Separate
        # tickets avoid the live replacement rule for pending cards.
        modes = ["pass", "yesno", "choice", "approve", "done", "close", "upload"]
        for mode in modes:
            ticket_body = self.run("mode ticket new " + mode, "ticket", "new", "--project", "fixture",
                                   "--title", "Mode " + mode, "--op", self.op("mode-ticket-" + mode))
            mode_ticket = self.ticket(ticket_body)["id"]
            self.run("mode intake " + mode, "msg", "post", "--kind", "intake", "--ticket", mode_ticket,
                     "--text", "synthetic intake", "--op", self.op("mode-intake-" + mode))
            args = ["card", "issue", "--ticket", mode_ticket, "--kind", "plan", "--todo", "Confirm mode",
                    "--if-not", "Mode not confirmed", "--try-none", "No manual trial", "--mode", mode,
                    "--no-advance", "--op", self.op("card-" + mode)]
            if mode == "yesno":
                args.extend(["--item", "Question::yes"])
            if mode == "choice":
                args.extend(["--option", "A::Option A::Recommended::rec"])
            if mode == "upload":
                args.extend(["--accept", ".p8", "--max-files", "2", "--secret"])
            card_body = self.run("card issue " + mode, *args)
            card = self.card(card_body)
            self.ids["card_" + mode] = card["id"]
            shown = self.card(self.run("card show " + mode, "card", "show", card["id"]))
            assert shown.get("reply", {}).get("mode") == mode

        cards = self.run("card list", "card", "list", "--state", "pending")
        assert len(cards.get("cards", [])) >= len(modes)
        revised = self.run("card revise", "card", "revise", self.ids["card_pass"], "--todo", "Revised",
                           "--try-none", "No trial", "--op", self.op("card-revise"))
        assert self.card(revised).get("todo") == "Revised"
        withdrawn = self.run("card withdraw", "card", "withdraw", self.ids["card_choice"], "--reason",
                             "synthetic withdrawal", "--op", self.op("card-withdraw"))
        assert self.card(withdrawn).get("state") == "withdrawn"

        idea_body = self.run("idea add", "idea", "add", "--title", "Synthetic idea", "--text",
                             "A synthetic idea", "--said", "Owner idea", "--project", "fixture",
                             "--op", self.op("idea-add"))
        idea = self.idea(idea_body)
        self.ids["idea"] = idea["id"]
        self.run("idea set", "idea", "set", self.ids["idea"], "--title", "Updated idea", "--text",
                 "Updated synthetic idea", "--project", "fixture", "--state", "open",
                 "--op", self.op("idea-set"))
        self.run("idea show", "idea", "show", self.ids["idea"])
        self.run("idea list", "idea", "list", "--state", "open")
        convert_file = self.write_json("convert.json", {"tickets": [{"project": "fixture", "title": "Converted ticket"}]})
        converted = self.run("idea convert", "idea", "convert", self.ids["idea"], "--json", convert_file,
                             "--op", self.op("idea-convert"))
        assert self.idea(converted).get("state") == "converted"

        msg = self.message(self.run("msg post ticket", "msg", "post", "--kind", "info", "--ticket",
                                    self.ids["core"], "--text", "Synthetic message", "--op", self.op("msg-post")))
        self.ids["message"] = msg["id"]
        self.run("msg post project", "msg", "post", "--kind", "info", "--project", "fixture",
                 "--text", "Synthetic project message", "--no-advance", "--op", self.op("msg-project"))
        self.run("msg retract", "msg", "retract", self.ids["message"], "--op", self.op("msg-retract"))
        say = self.run("say", "say", "--text", "PM synthetic reply", "--ticket", self.ids["core"],
                       "--op", self.op("say"))
        assert say.get("line", {}).get("who") == "pm"

        # The export snapshot is taken before attachment-only records so the
        # second service can import it without separately copying files.
        exported = self.run("export", "export")
        assert isinstance(exported.get("projects"), list) and isinstance(exported.get("tickets"), list)
        self.exported = exported
        self.record("export readback", {"projects": len(exported["projects"]), "tickets": len(exported["tickets"]),
                                         "cards": len(exported["cards"]), "ideas": len(exported["ideas"])})

        png = os.path.join(self.temp, "fixture.png")
        with open(png, "wb") as stream:
            stream.write(b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR")
        file_body = self.run("file put", "file", "put", png, "--op", self.op("file-put"))
        file_id = file_body.get("fileId")
        assert isinstance(file_id, str) and file_id.startswith("cf_")
        attachment_ticket = self.ticket(self.run("attachment ticket", "ticket", "new", "--project", "fixture",
                                                  "--title", "Attachment ticket", "--op", self.op("attachment-ticket")))
        attachment_card = self.card(self.run(
            "card issue image", "card", "issue", "--ticket", attachment_ticket["id"], "--kind", "plan",
            "--todo", "Review image", "--if-not", "Image not reviewed", "--see-text", "Synthetic image",
            "--image", file_id + "::fixture image", "--try-none", "No trial", "--op", self.op("card-image")))
        assert attachment_card.get("see", {}).get("images", [])[0].get("fileId") == file_id

        # Exercise all inbox management commands against the seeded Owner-say
        # rows. The first item is taken/released/taken/reopened/taken; the rest
        # are acked normally.
        inbox = self.run("inbox list", "inbox", "list", "--state", "new", "--limit", "20")
        assert len(inbox.get("items", [])) >= 4
        first_seq = inbox["items"][0]["seq"]
        self.run("inbox show", "inbox", "show", str(first_seq))
        self.run("inbox joined", "inbox", "joined", str(first_seq), "--run", "run_contract", "--op", self.op("inbox-joined"))
        self.run("inbox wait take", "inbox", "wait", "--take", "--timeout", "0", "--limit", "1")
        self.run("say reply-to", "say", "--text", "Reply to inbox item", "--reply-to", str(first_seq),
                 "--ticket", self.ids["core"], "--op", self.op("say-reply"))
        self.run("inbox release", "inbox", "release", str(first_seq))
        self.run("inbox take", "inbox", "take", "--limit", "1")
        self.run("inbox release again", "inbox", "release", str(first_seq))
        self.run("inbox take for reopen", "inbox", "take", "--limit", "1")
        self.run("inbox ack first", "inbox", "ack", str(first_seq), "--note", "synthetic handled")
        self.run("inbox reopen", "inbox", "reopen", str(first_seq))
        self.run("inbox take reopened", "inbox", "take", "--limit", "1")
        self.run("inbox ack reopened", "inbox", "ack", str(first_seq), "--note", "synthetic handled again")
        after_first = self.run("inbox list after first", "inbox", "list", "--state", "all", "--limit", "20")
        assert len(after_first.get("items", [])) >= 4
        for item in inbox["items"][1:]:
            seq = str(item["seq"])
            self.run("inbox take remaining", "inbox", "take", "--limit", "1")
            self.run("inbox ack remaining", "inbox", "ack", seq, "--note", "synthetic handled")
        missing_file = os.path.join(self.temp, "missing.bin")
        self.run("inbox file missing attachment", "inbox", "file", str(first_seq), "0", "--out", missing_file,
                 expect=2)
        self.run("inbox wait timeout", "inbox", "wait", "--timeout", "0.2", expect=3)
        self.service.stop()

    def check_release(self, ticket_id):
        service = self.service
        assert service is not None
        path = "/api/tickets/" + ticket_id
        def owner(method, suffix, body=None):
            status, _, data = service.http_json(method, path + suffix, body, cookie=service.owner_cookie)
            assert status == 200 and isinstance(data, dict), (suffix, status, data)
            return data
        def show(label):
            return self.ticket(self.run(label, "ticket", "show", ticket_id))
        def request(action, label):
            result = owner("POST", "/release-request", {"action": action})
            event = self.run("inbox release request: " + action, "inbox", "show", str(result["inboxSeq"]))
            assert isinstance(event, dict)
            item = event["item"]
            assert item["kind"] == "say" and item["ctx"]["id"] == ticket_id
            assert item["say"]["text"] == ticket_id + "：" + label
            assert show("unchanged release: " + action)["release"] == "0.13.0"
            return result

        note = os.path.join(self.temp, "release-note.txt")
        with open(note, "w", encoding="utf-8") as stream:
            stream.write("已排进下一版\n")
        reason = os.path.join(self.temp, "release-reason.txt")
        with open(reason, "w", encoding="utf-8") as stream:
            stream.write("错开发版\n")
        self.run("ticket release set", "ticket", "release", ticket_id, "--set", "0.13.0", "--from", "0.12.0")
        self.run("ticket workload", "ticket", "workload", ticket_id, "--size", "m", "--text", "约 1 小时",
                 "--done", "2", "--total", "3", "--stuck", "等验收")
        ticket = show("ticket workload readback")
        assert ticket["workload"] == {"size": "m", "text": "约 1 小时", "done": 2, "total": 3, "stuck": "等验收"}
        assert (ticket["release"], ticket["releaseFrom"]) == ("0.13.0", "0.12.0")
        urgent = request("urgent", "加急，下一版就发")
        defer = request("defer", "缓发")
        cancel = request("cancel", "撤回缓发")
        assert len({urgent["inboxSeq"], defer["inboxSeq"], cancel["inboxSeq"]}) == 3
        assert cancel["ticket"]["releaseRequest"] is None
        reply = self.run("PM replies to release request", "say", "--text", "已看到发版请求", "--reply-to", str(cancel["inboxSeq"]))
        assert isinstance(reply, dict) and reply["line"]["ctx"] == {"kind": "ticket", "id": ticket_id}
        pending = request("urgent", "加急，下一版就发")["ticket"]["releaseRequest"]
        self.run("ticket release resolve and suggest", "ticket", "release", ticket_id, "--set", "0.13.0",
                 "--resolve", "done", "--note-file", note, "--suggest", "0.14.0", "--reason-file", reason)
        ticket = show("ticket release resolve and suggest readback")
        assert ticket["releaseRequest"] == {**pending, "state": "done", "note": "已排进下一版"}
        assert ticket["releaseSuggest"] == {"to": "0.14.0", "reason": "错开发版"}
        owner("POST", "/release-suggest/accept")
        ticket = show("ticket accept readback")
        assert (ticket["release"], ticket["releaseFrom"]) == ("0.14.0", "0.13.0")
        owner("POST", "/release-suggest/undo")
        ticket = show("ticket undo readback")
        assert (ticket["release"], ticket["releaseFrom"]) == ("0.13.0", "0.12.0")

    def project_id(self, body):
        project = body.get("project", body)
        return project.get("id")

    def run_import_service(self):
        assert isinstance(self.exported, dict)
        seed_file = self.write_json("seed.json", self.exported)
        self.service = Service(self.temp, self.full_service).start()
        # The snapshot exports unread counts but no chat. The restore reports
        # those known skips instead of inventing unread lines at the destination.
        expected_skips = [("tickets", i, "newLines", "skipped") for i, ticket in enumerate(self.exported["tickets"]) if ticket.get("newLines")]
        def check_import(receipt):
            assert receipt.get("ok") is True, receipt
            skips = [(p["kind"], p["index"], p["field"], p["code"]) for p in receipt.get("problems", [])]
            assert skips == expected_skips, receipt
        dry = self.run("import dry-run", "import", "--json", seed_file, "--dry-run", "--op", self.op("import-dry"))
        check_import(dry)
        imported = self.run("import", "import", "--json", seed_file, "--op", self.op("import"))
        check_import(imported)
        roundtrip = self.run("export after import", "export")
        assert isinstance(roundtrip, dict)
        assert len(roundtrip.get("projects", [])) == len(self.exported.get("projects", []))
        assert len(roundtrip.get("tickets", [])) == len(self.exported.get("tickets", []))
        if self.full_service:
            before = next(t for t in self.exported["tickets"] if t["id"] == self.ids["core"])
            after = next(t for t in roundtrip["tickets"] if t["id"] == self.ids["core"])
            for key in ("release", "releaseFrom", "workload", "releaseRequest", "releaseSuggest"):
                assert before[key] == after[key], key
        self.record("import/export roundtrip", {"projects": len(roundtrip["projects"]),
                                                 "tickets": len(roundtrip["tickets"]),
                                                 "cards": len(roundtrip["cards"])})
        self.run("post-import board", "board", "--project", "fixture")
        self.run("post-import ticket list", "ticket", "list", "--project", "fixture", "--limit", "50")
        self.run("post-import card list", "card", "list", "--state", "pending")
        self.run("post-import idea list", "idea", "list", "--state", "converted")
        self.service.stop()

    def run_all(self):
        try:
            self.run_first_service()
            self.run_import_service()
        finally:
            if self.service:
                self.service.stop()


def main():
    full_service = "--service" in sys.argv[1:]
    with tempfile.TemporaryDirectory(prefix="nweb-pm-http-contract-") as temp:
        contract = Contract(temp, full_service=full_service)
        contract.run_all()
        print(json.dumps({"service": "complete-app-http" if full_service else "production-board-http",
                          "passed": True,
                          "checks": contract.checks, "checkCount": len(contract.checks)},
                         ensure_ascii=False, sort_keys=True))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as error:
        service_name = "complete-app-http" if "--service" in sys.argv[1:] else "production-board-http"
        print(json.dumps({"service": service_name, "passed": False,
                          "error": str(error)[-600:]}, ensure_ascii=False, sort_keys=True))
        sys.exit(1)
