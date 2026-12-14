#!/usr/bin/env python3
"""nweb-pm: command line client for the NWEB collaboration PM interface
(docs/30 sections 3.2 and 4).  No model, no state, standard library only.
Runs on Python >= 3.9.
"""
import argparse
from datetime import datetime
import hashlib
import json
import math
import os
from pathlib import Path
import re
import signal
import socket
import subprocess
import tempfile
import shutil
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

VERSION = "0.1.0"

EXIT_OK, EXIT_USAGE, EXIT_REJECTED, EXIT_TIMEOUT, EXIT_NETWORK, EXIT_CONFIG, EXIT_SUPERSEDED = 0, 1, 2, 3, 4, 5, 6
EXIT_INTERRUPT = 130

OPID_RE = re.compile(r"^[A-Za-z0-9_-]{8,64}$")
CONSUMER_RE = re.compile(r"^[A-Za-z0-9-]{1,32}$")
IMG_TYPES = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp"}


class CliError(Exception):
    def __init__(self, exit_code, code, message, status=None, field=None, extra=None):
        Exception.__init__(self, message)
        self.exit_code = exit_code
        self.code = code
        self.message = message
        self.status = status
        self.field = field
        self.extra = extra or {}


class NetError(Exception):
    """Network failure or 5xx; retried by callers."""

    def __init__(self, message, status=None, body=None):
        Exception.__init__(self, message)
        self.status = status
        self.body = body


def usage(msg):
    return CliError(EXIT_USAGE, "usage", msg)


# ----------------------------------------------------------------- config

def parse_simple_toml(text):
    out = {}
    for n, line in enumerate(text.splitlines(), 1):
        s = line.strip()
        if not s or s.startswith("#") or (s.startswith("[") and s.endswith("]")):
            continue
        m = re.match(r'^([A-Za-z_][A-Za-z0-9_-]*)\s*=\s*(.*)$', s)
        if not m:
            raise CliError(EXIT_CONFIG, "bad_config", "config file line %d is not 'key = value'" % n)
        key, val = m.group(1), m.group(2).strip()
        if val.startswith('"'):
            end = val.find('"', 1)
            if end < 0:
                raise CliError(EXIT_CONFIG, "bad_config", "config file line %d: unterminated string" % n)
            out[key] = val[1:end]
        elif val.startswith("'"):
            end = val.find("'", 1)
            if end < 0:
                raise CliError(EXIT_CONFIG, "bad_config", "config file line %d: unterminated string" % n)
            out[key] = val[1:end]
        else:
            val = val.split("#", 1)[0].strip()
            out[key] = val
    return out


class Ctx(object):
    def __init__(self, url, token, consumer, timeout):
        self.url = url.rstrip("/")
        self.token = token
        self.consumer = consumer
        self.timeout = timeout
        self.backoff_scale = float(os.environ.get("NWEB_PM_BACKOFF_SCALE", "1"))
        self.poll_sec = int(os.environ.get("NWEB_PM_POLL_SEC", "50"))

    def scrub(self, s):
        if self.token and isinstance(s, str):
            s = s.replace(self.token, "***")
        return s


def load_ctx(sv=False, adv=False):
    env = os.environ
    cfg = {}
    cfg_path = env.get("NWEB_PM_CONFIG") or os.path.join(os.path.expanduser("~"), ".config", "nweb-pm", "config.toml")
    if os.path.isfile(cfg_path):
        try:
            with open(cfg_path, "r", encoding="utf-8") as f:
                cfg = parse_simple_toml(f.read())
        except (OSError, UnicodeDecodeError) as e:
            raise CliError(EXIT_CONFIG, "bad_config", "cannot read config file: %s" % e.__class__.__name__)
    url = env.get("NWEB_PM_URL") or cfg.get("url")
    if not url:
        raise CliError(EXIT_CONFIG, "no_url", "backend URL not set (NWEB_PM_URL or config url)")
    p = urllib.parse.urlsplit(url)
    ok_https = p.scheme == "https" and p.hostname
    ok_local = p.scheme == "http" and p.hostname in ("127.0.0.1", "localhost")
    if not (ok_https or ok_local):
        raise CliError(EXIT_CONFIG, "bad_url", "backend URL must be https:// (http:// only for 127.0.0.1)")
    if p.username or p.password or p.query or p.fragment:
        raise CliError(EXIT_CONFIG, "bad_url", "backend URL must not carry credentials, query or fragment")
    if adv:  # advisor / polishing identity (T-120): its own token (label advisor)
        token_file = env.get("NWEB_PM_ADV_TOKEN_FILE") or cfg.get("adv_token_file") or os.path.join(os.path.expanduser("~"), ".config", "nweb-pm", "adv-token")
    elif sv:   # Supervisor identity: its own token (label supervisor), never the PM's
        token_file = env.get("NWEB_PM_SV_TOKEN_FILE") or cfg.get("sv_token_file") or os.path.join(os.path.expanduser("~"), ".config", "nweb-pm", "sv-token")
    else:
        token_file = env.get("NWEB_PM_TOKEN_FILE") or cfg.get("token_file") or os.path.join(os.path.expanduser("~"), ".config", "nweb-pm", "token")
    token_file = os.path.expanduser(token_file)
    consumer = env.get("NWEB_PM_CONSUMER") or cfg.get("consumer")
    if not consumer:
        consumer = re.sub(r"[^A-Za-z0-9-]", "-", socket.gethostname().split(".")[0])[:32] or "nweb-pm"
    if not CONSUMER_RE.match(consumer):
        raise CliError(EXIT_CONFIG, "bad_consumer", "consumer must be 1-32 letters, digits or hyphens")
    t = env.get("NWEB_PM_TIMEOUT") or cfg.get("timeout") or "20"
    try:
        timeout = float(t)
        if timeout <= 0:
            raise ValueError
    except ValueError:
        raise CliError(EXIT_CONFIG, "bad_timeout", "timeout must be a positive number of seconds")
    token = read_token(token_file)
    return Ctx(url, token, consumer, timeout)


def read_token(path):
    try:
        st = os.stat(path)
    except OSError:
        raise CliError(EXIT_CONFIG, "no_token_file", "token file not found or unreadable: %s" % path)
    import stat as _stat
    if not _stat.S_ISREG(st.st_mode):
        raise CliError(EXIT_CONFIG, "bad_token_file", "token file is not a regular file: %s" % path)
    if st.st_mode & 0o077:
        raise CliError(EXIT_CONFIG, "token_file_permissions",
                       "token file must not be accessible by group/others (chmod 600): %s" % path)
    try:
        with open(path, "r", encoding="utf-8") as f:
            tok = f.read().strip()
    except (OSError, UnicodeDecodeError):
        raise CliError(EXIT_CONFIG, "bad_token_file", "token file cannot be read as text: %s" % path)
    if not tok or re.search(r"\s", tok):
        raise CliError(EXIT_CONFIG, "bad_token_file", "token file is empty or malformed: %s" % path)
    return tok


# ------------------------------------------------------------------- http

class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}), _NoRedirect())


def _build_url(ctx, path, query):
    url = ctx.url + "/api/collab/pm" + path
    if query:
        q = [(k, str(v)) for k, v in query.items() if v is not None]
        if q:
            url += "?" + urllib.parse.urlencode(q)
    return url


def http_once(ctx, method, path, query=None, body=None, raw=None, ctype=None, timeout=None, sink=None):
    """One request. Returns (status, headers, bytes or size when streamed) for 2xx.
    Raises CliError for 4xx/3xx, NetError for network failures and 5xx."""
    url = _build_url(ctx, path, query)
    headers = {"Authorization": "Bearer " + ctx.token, "Accept": "application/json",
               "User-Agent": "nweb-pm/" + VERSION}
    data = None
    if raw is not None:
        data = raw
        headers["Content-Type"] = ctype or "application/octet-stream"
    elif body is not None:
        data = json.dumps(body, ensure_ascii=False).encode("utf-8")
        headers["Content-Type"] = "application/json; charset=utf-8"
    req = urllib.request.Request(url, data=data, method=method, headers=headers)
    try:
        resp = _OPENER.open(req, timeout=timeout or ctx.timeout)
        try:
            if sink is None:
                payload = resp.read()
            else:
                payload = 0
                while chunk := resp.read(1024 * 1024):
                    try:
                        sink.write(chunk)
                    except OSError:
                        raise usage("cannot write attachment to disk")
                    payload += len(chunk)
                expected = resp.headers.get("content-length")
                if expected is not None and str(payload) != expected.strip():
                    raise NetError("incomplete attachment")
        finally:
            resp.close()
        return resp.status, resp.headers, payload
    except urllib.error.HTTPError as e:
        try:
            payload = e.read()
        except Exception:
            payload = b""
        status = e.code
        if status >= 500:
            raise NetError("server error %d" % status, status=status, body=payload)
        if 300 <= status < 400:
            raise CliError(EXIT_CONFIG, "unexpected_redirect",
                           "backend answered with a redirect (%d); check the URL (https?)" % status, status=status)
        raise api_error(ctx, status, payload, e.headers)
    except (urllib.error.URLError, socket.timeout, ConnectionError, OSError) as e:
        reason = getattr(e, "reason", None) or e
        raise NetError("network error: %s" % ctx.scrub(str(reason)))
    except Exception as e:  # http.client.HTTPException and friends
        if e.__class__.__module__.startswith("http.client"):
            raise NetError("network error: %s" % e.__class__.__name__)
        raise


def api_error(ctx, status, payload, headers=None):
    err = {}
    try:
        obj = json.loads(payload.decode("utf-8"))
        if isinstance(obj, dict) and isinstance(obj.get("error"), dict):
            err = obj["error"]
    except Exception:
        pass
    code = str(err.get("code") or "http_%d" % status)
    message = str(err.get("message") or "request rejected with status %d" % status)
    extra = {k: v for k, v in err.items() if k not in ("code", "message", "field")}
    if headers is not None and status == 429 and headers.get("retry-after"):
        extra["retryAfter"] = headers.get("retry-after")
    return CliError(EXIT_REJECTED, code, ctx.scrub(message), status=status, field=err.get("field"), extra=extra)


def call(ctx, method, path, query=None, body=None, raw=None, ctype=None, timeout=None):
    """Request with retries (1, 2, 4 s; same body, hence same opId).  Returns parsed JSON."""
    if method in ("POST", "PATCH") and isinstance(body, dict):   # AUD 12-11: 代码框闸，所有写给产品负责人的入口都过这里
        import code_box_gate
        code_box_gate.gate(method, path, body, CliError, EXIT_REJECTED)
    delays = [1, 2, 4]
    attempt = 0
    while True:
        try:
            status, headers, payload = http_once(ctx, method, path, query, body, raw, ctype, timeout)
            try:
                obj = json.loads(payload.decode("utf-8")) if payload else {}
            except ValueError:
                raise NetError("backend answered with something that is not JSON", status=status)
            return obj, status, headers
        except NetError as e:
            if attempt >= len(delays):
                raise CliError(EXIT_NETWORK, "network_error" if e.status is None else "server_error",
                               ctx.scrub(str(e)) + " (gave up after %d retries)" % len(delays), status=e.status)
            time.sleep(delays[attempt] * ctx.backoff_scale)
            attempt += 1


def get(ctx, path, query=None):
    return call(ctx, "GET", path, query=query)[0]


# ---------------------------------------------------------- body helpers

def q(seg):
    return urllib.parse.quote(str(seg), safe="")


def read_json_arg(spec):
    if spec is None:
        return None
    try:
        if spec == "-":
            text = sys.stdin.read()
        else:
            with open(spec, "r", encoding="utf-8") as f:
                text = f.read()
        return json.loads(text)
    except (OSError, UnicodeDecodeError) as e:
        raise usage("cannot read --json %s: %s" % (spec, e.__class__.__name__))
    except ValueError as e:
        raise usage("--json content is not valid JSON: %s" % e)


def read_text_file(path):
    try:
        with open(path, "r", encoding="utf-8") as f:
            return f.read()
    except (OSError, UnicodeDecodeError) as e:
        raise usage("cannot read %s: %s" % (path, e.__class__.__name__))


def tx(args, name):
    """Value of --name or --name-file (long text)."""
    attr = name.replace("-", "_")
    v = getattr(args, attr, None)
    f = getattr(args, attr + "_file", None)
    if v is not None and f is not None:
        raise usage("give either --%s or --%s-file, not both" % (name, name))
    if f is not None:
        return read_text_file(f)
    return v


def addtext(p, name, help=None):
    dest = name.replace("-", "_")
    p.add_argument("--" + name, dest=dest, help=help)
    p.add_argument("--" + name + "-file", dest=dest + "_file", metavar="FILE")


def merge_body(file_body, flag_body):
    """Flags override same-named fields of the file; dict values are merged one level deep."""
    out = dict(file_body)
    for k, v in flag_body.items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            m = dict(out[k])
            m.update(v)
            out[k] = m
        else:
            out[k] = v
    return out


def compose(args, flag_body, require=()):
    fb = read_json_arg(getattr(args, "json", None))
    if fb is None:
        fb = {}
    if not isinstance(fb, dict):
        raise usage("--json must contain a JSON object")
    body = merge_body(fb, {k: v for k, v in flag_body.items() if v is not None or k in getattr(args, "_nullable", ())})
    for k in require:
        if body.get(k) in (None, "", []):
            raise usage("missing required field: %s" % k)
    return body


def opid(args, body):
    op = getattr(args, "op", None) or body.pop("opId", None)
    body.pop("opId", None)
    if op is None:
        return "cli-" + uuid.uuid4().hex[:24]
    if not isinstance(op, str) or not OPID_RE.match(op):
        raise usage("--op must be 8-64 letters, digits, '-' or '_'")
    return op


def write(ctx, args, method, path, body, query=None):
    body = dict(body)
    body["opId"] = opid(args, body)
    return get_write(ctx, method, path, body, query)


def get_write(ctx, method, path, body, query=None):
    return call(ctx, method, path, query=query, body=body)[0]


def split2(s, n, what):
    parts = s.split("::")
    if len(parts) > n:
        parts = parts[: n - 1] + ["::".join(parts[n - 1:])]
    return parts


def pair_do_expect(s):
    parts = s.split("::", 1)
    if len(parts) != 2 or not parts[0].strip() or not parts[1].strip():
        raise usage('expected "what to do::what you should see", got: %s' % s)
    return {"do": parts[0].strip(), "expect": parts[1].strip()}


def card_step(s):
    """t_25034c45: --step "DO::EXPECT[::cf_FILEID[::CAPTION] | ::这一步没有截图：原因]" — a step's own screenshot or why it has none."""
    parts = s.split("::")
    step = pair_do_expect("::".join(parts[:2]))
    if len(parts) >= 3:
        third = parts[2].strip()
        if re.fullmatch(r"cf_[A-Za-z0-9]+", third):
            step["image"] = {"fileId": third}
            if len(parts) >= 4 and parts[3].strip():
                step["image"]["caption"] = "::".join(parts[3:]).strip()
        elif third:
            step["noShot"] = "::".join(parts[2:]).strip()
    return step


def step_shot_kinds(ctx):
    """Card kinds the board holds to one-screenshot-or-reason per step (/workflow stepShots). An older board has none."""
    cached = getattr(ctx, "_step_shot_kinds", None)
    if cached is None:
        try:
            cached = list((get(ctx, "/workflow") or {}).get("stepShots") or [])
        except CliError:
            cached = []
        ctx._step_shot_kinds = cached
    return cached


def step_shot_gate(ctx, body, kind=None):
    """t_25034c45 (产品决定): every step of a proto / close / release card shows where to tap with a real
    screenshot, or says why that step has none. Same rule the board applies; this gives the fix in plain words first."""
    kind = kind or body.get("kind")
    steps = (body.get("try") or {}).get("steps") or []
    if not steps or kind not in ("proto", "close", "release") or kind not in step_shot_kinds(ctx):
        return
    for i, s in enumerate(steps, 1):
        s = s or {}
        has_img = isinstance(s.get("image"), dict) and s["image"].get("fileId")
        has_no = isinstance(s.get("noShot"), str) and s["noShot"].strip()
        if has_img and has_no:
            raise shot_rejected("shot_step_both", u"第 %d 步同时写了截图和「没有截图」，只留一样。" % i)
        if not has_img and not has_no:
            raise shot_rejected("shot_step_missing",
                                u"第 %d 步缺截图。补法二选一：先用 owner-shot 截这一步的画面（可加 --circle 圈出要看的位置），"
                                u"nweb-pm file put 收号后在这一步写 \"image\": {\"fileId\": \"cf_…\", \"caption\": \"看哪里\"}"
                                u"（命令行写 --step \"做什么::应该看到::cf_…::看哪里\"）；拍不到就写 \"noShot\": \"这一步没有截图：原因\"。" % i)


def link_from(args):
    ch = getattr(args, "link_channel", None)
    url = getattr(args, "link_url", None)
    if ch and url:
        raise usage("use either --link-channel/--link-query or --link-url")
    if url:
        return {"url": url}
    if ch:
        if not getattr(args, "link_query", None) and not getattr(args, "link_hash", None):
            raise usage("--link-channel needs --link-query")
        link = {"channel": ch, "query": args.link_query, "hash": getattr(args, "link_hash", None)}
        return link
    if getattr(args, "link_query", None) or getattr(args, "link_hash", None):
        raise usage("--link-query/--link-hash need --link-channel")
    return None


def add_link_args(p, hash_=True):
    p.add_argument("--link-channel")
    p.add_argument("--link-query")
    if hash_:
        p.add_argument("--link-hash")
    p.add_argument("--link-url")


def add_json_op(p, json_=True):
    if json_:
        p.add_argument("--json", metavar="FILE", help="request body from file ('-' = stdin)")
    p.add_argument("--op", metavar="KEY", help="fixed opId (8-64 chars) so retries do not apply twice")


def int_list(v):
    return [int(x) for x in v] if v else None


# --------------------------------------------------------------- commands

def cmd_me(ctx, a):
    return get(ctx, "/me")


def cmd_board(ctx, a):
    return get(ctx, "/board", {"project": a.project, "channel": a.channel})


def cmd_export(ctx, a):
    return get(ctx, "/export")


def cmd_import(ctx, a):
    if not a.json:
        raise usage("import needs --json")
    body = compose(a, {"dryRun": True if a.dry_run else None})
    res = write(ctx, a, "POST", "/import", body)
    if isinstance(res, dict) and res.get("ok") is False:
        # the backend answers 200 {ok:false, problems:[...]} when nothing was imported
        raise CliError(EXIT_REJECTED, "import_rejected", "backend refused the import (nothing was created)",
                       status=200, extra={"problems": res.get("problems"), "created": res.get("created")})
    return res


def cmd_project_list(ctx, a):
    return get(ctx, "/projects")


def cmd_project_add(ctx, a):
    body = compose(a, {"id": a.id, "name": a.name, "note": a.note, "sort": a.sort}, require=("id", "name"))
    return write(ctx, a, "POST", "/projects", body)


def cmd_project_set(ctx, a):
    if a.archive and a.unarchive:
        raise usage("--archive and --unarchive exclude each other")
    arch = True if a.archive else (False if a.unarchive else None)
    body = compose(a, {"name": a.name, "note": a.note, "sort": a.sort, "archived": arch, "convUid": a.conv})
    if not body:
        raise usage("nothing to change")
    return write(ctx, a, "PATCH", "/projects/" + q(a.id), body)


def cmd_ticket_list(ctx, a):
    return get(ctx, "/tickets", {"project": a.project, "state": a.state, "column": a.column, "step": a.step,
                                 "q": a.q, "limit": a.limit})


def cmd_ticket_show(ctx, a):
    return get(ctx, "/tickets/" + q(a.id))


def ask_texts(a):
    """--ask TEXT and --ask-file FILE (both repeatable), in that order; None when neither was given."""
    out = list(a.ask or []) + [read_text_file(f).strip() for f in (a.ask_file or [])]
    for x in out:
        if not x.strip():
            raise usage("--ask / --ask-file must not be empty")
    return out or None


def ticket_flag_body(a):
    return {"project": a.project, "title": a.title, "type": a.type, "flow": a.flow,
            "said": a.said or None, "source": a.source, "understanding": tx(a, "got"), "added": a.added or None,
            "state": "queue" if a.queue else None, "fromIdea": a.from_idea,
            "fromInbox": int_list(a.from_inbox), "asks": ask_texts(a), "app": a.app, "screen": a.screen}


def add_place_args(p):
    # T-333: which App and which screen the report is about; an empty value clears it on set.
    p.add_argument("--app", help="the App the report is about (<= 40 chars)")
    p.add_argument("--screen", help="the screen: route name or page title (<= 120 chars)")


def add_ticket_new_args(p):
    p.add_argument("--project")
    p.add_argument("--title")
    p.add_argument("--type")
    p.add_argument("--flow")
    p.add_argument("--said", action="append")
    p.add_argument("--source", choices=("owner", "internal", "external", "unknown"),
                   help="owner only after PM verified the original words; use --from-inbox for board messages")
    addtext(p, "got")
    p.add_argument("--added", action="append")
    p.add_argument("--queue", action="store_true")
    p.add_argument("--from-idea")
    p.add_argument("--from-inbox", action="append", type=int)
    add_place_args(p)
    add_ask_args(p)


def add_ask_args(p):
    p.add_argument("--ask", action="append", metavar="TEXT",
                   help="one thing he asked for (repeatable); listed, ticked and given a result one by one")
    p.add_argument("--ask-file", action="append", metavar="FILE", help="same as --ask, text read from a file (repeatable)")


RELEASE_RE = re.compile(r"^\d+\.\d+\.\d+$")


def is_new_version(v):
    """T-393: new numbers are 0.<SDK gen>.<feature>; only gen 2 exists so far (add gen 3 here when it comes)."""
    return v[0] == 0 and v[1] == 2


def next_releases(live):
    """T-393: (next, the one after) of the live version, same rule as the board's version page (rvRel): an old number
    -> 0.2.0, 0.2.1; a new 0.2.n -> 0.2.(n+1), 0.2.(n+2). Raises on a number that is not X.Y.Z."""
    v = [int(n) for n in live.split(".")]
    if len(v) != 3:
        raise ValueError(live)
    n = v[2] if is_new_version(v) else -1
    return "0.2.%d" % (n + 1), "0.2.%d" % (n + 2)


def release_hint(ctx, project):
    """T-379/T-393: the project's next and the one after (see next_releases); "" when unreadable."""
    try:
        board = get(ctx, "/board", {"project": project}) if project else {}
        prod = [p for p in (board.get("products") or []) if p.get("id") == project][0]
        a, b = next_releases(prod["prodVersion"])
        return u"（%s 正式版 %s：下一版 %s，再下一版 %s）" % (project, prod["prodVersion"], a, b)
    except Exception:
        return ""


def release_gate(ctx, a, project):
    """T-379: a new ticket says at intake which release it rides on (--release X.Y.Z) or what it waits for (--later)."""
    if os.environ.get("NWEB_PM_RELEASE_REQUIRED") == "off":
        return
    if a.set_release and a.later:
        raise usage("--release 和 --later 只能二选一")
    if a.set_release and not RELEASE_RE.match(a.set_release):
        raise usage("--release 要写成 X.Y.Z，例如 0.16.0")
    if a.later is not None and not a.later.strip():
        raise usage("--later 要写等什么")
    if not a.set_release and a.later is None:
        raise CliError(EXIT_REJECTED, "release_required",
                       u"收单要定随哪一版：--release <下一版或再下一版> 或 --later \"<等什么>\"；"
                       u"新来的事默认再下一版，只有修他正在用的功能坏了的缺陷才进下一版。" + release_hint(ctx, project))


def cmd_ticket_new(ctx, a):
    # type / flow are left to the backend: it defaults type=feature and derives flow from type
    body = compose(a, ticket_flag_body(a), require=("project", "title"))
    release_gate(ctx, a, body.get("project"))
    reason = a.separate_ok
    if reason is not None:
        if not reason.strip():
            raise usage("--separate-ok 需要填写单独建单的理由")
        body['separateReason'] = reason.strip()
    internal_id_gate(ctx, ticket_owner_fields(body), u"这条说明（他在看板摘要里会看到）", u"没有写入")
    made = write(ctx, a, "POST", "/tickets", body)
    if a.set_release or a.later:
        tid = (made.get("ticket", made) or {}).get("id")
        patch = {"release": a.set_release} if a.set_release else {"nextNote": u"之后：" + a.later.strip()}
        patch["opId"] = (a.op[:61] + "-r") if getattr(a, "op", None) else "cli-" + uuid.uuid4().hex[:24]
        get_write(ctx, "PATCH", "/tickets/" + q(tid), patch)
    return made


def cmd_ticket_set(ctx, a):
    flag = {"title": a.title, "type": a.type, "project": a.project, "understanding": tx(a, "got"),
            "state": a.state, "ifRev": a.if_rev, "via": "system" if a.system else None,
            "fromInbox": int_list(a.from_inbox)}
    if a.from_inbox and a.add_said:
        raise usage("--from-inbox takes the said words from the inbox item; do not combine with --add-said")
    if a.next is not None and a.no_next:
        raise usage("--next and --no-next exclude each other")
    if a.next is not None:
        flag["nextNote"] = a.next
    if a.no_next:
        flag["nextNote"] = None
    if a.goal is not None and a.no_goal:
        raise usage("--goal and --no-goal exclude each other")
    if a.goal is not None:
        flag["goal"] = a.goal
    if a.no_goal:
        flag["goal"] = None
    if a.app_build is not None:
        flag["appBuild"] = a.app_build
    for key in ("app", "screen"):
        if getattr(a, key) is not None:
            flag[key] = getattr(a, key)
    if a.depends and a.no_depends:
        raise usage("--depends and --no-depends exclude each other")
    if a.depends:
        flag["dependsOn"] = list(a.depends)
    if a.no_depends:
        flag["dependsOn"] = []
    a._nullable = ("nextNote",) + (("goal",) if a.no_goal else ())
    asks = ask_texts(a)
    if asks:
        flag["askAdd"] = asks
    marks = [(k, v) for k, v in (("done", a.ask_done), ("dropped", a.ask_drop)) if v is not None]
    note = tx(a, "ask-note")
    if len(marks) > 1:
        raise usage("--ask-done and --ask-drop exclude each other (use --json for several at once)")
    if marks:
        state, n = marks[0]
        if note is None or not note.strip():
            raise usage("--ask-done / --ask-drop need --ask-note or --ask-note-file (the result, or why it is not done)")
        flag["askMark"] = [{"n": n, "state": state, "note": note}]
    elif note is not None:
        raise usage("--ask-note only goes with --ask-done or --ask-drop")
    result = tx(a, "result")
    if result is not None:
        flag["result"] = result
    need_current = bool(a.add_said or a.add_added or (a.waiting_note is not None and a.waiting_on is None))
    current = None
    if need_current:
        r = get(ctx, "/tickets/" + q(a.id))
        current = r.get("ticket", r) if isinstance(r, dict) else {}
    if a.add_said:
        if (current or {}).get("source") not in (None, "owner"):
            # t_0c008355: source 不是 owner 的工单，后台不显示也不收 said；show 读回的 [] 再拼接，后台一放开就会冲掉已有条目
            raise usage(u"这张工单来源不是他本人（source=%s），--add-said 不会写进去。确是他本人原话的，用 --json 一次写全："
                        u"{\"source\":\"owner\",\"said\":[原有条目（nweb-pm export 里取）+新条目],\"ifRev\":<rev>}" % ((current or {}).get("source")))
        flag["said"] = list((current or {}).get("said") or []) + list(a.add_said)
    if a.add_added:
        flag["added"] = list((current or {}).get("added") or []) + list(a.add_added)
    if a.waiting_on is not None or a.waiting_note is not None:
        who = a.waiting_on or ((current or {}).get("waitingOn") or {}).get("who")
        if not who:
            raise usage("--waiting-note needs --waiting-on (ticket has no current waitingOn)")
        flag["waitingOn"] = {"who": who, "note": a.waiting_note}
    if current is not None and flag.get("ifRev") is None and current.get("rev") is not None:
        flag["ifRev"] = current["rev"]
    body = compose(a, flag)
    if not [k for k in body if k not in ("ifRev", "via")]:
        raise usage("nothing to change")
    internal_id_gate(ctx, ticket_owner_fields(body), u"这条说明（他在看板摘要里会看到）", u"没有写入")
    return write(ctx, a, "PATCH", "/tickets/" + q(a.id), body)


def csv_list(s):
    if s is None:
        return None
    out = [x.strip() for x in s.split(",") if x.strip()]
    if not out:
        raise usage("expected a comma separated list of step keys")
    return out


def cmd_ticket_release(ctx, a):
    if bool(a.resolve) != bool(a.note_file):
        raise usage("--resolve and --note-file must be given together")
    if (a.suggest is not None) != bool(a.reason_file):
        raise usage("--suggest and --reason-file must be given together")
    path = "/tickets/" + q(a.id)
    body = {"release": a.set_version}
    if a.from_version is not None:
        body["releaseFrom"] = a.from_version
    if a.suggest is not None:
        body["releaseSuggest"] = {"to": a.suggest, "reason": read_text_file(a.reason_file).strip()}
    if a.resolve:
        note = read_text_file(a.note_file).strip()
        if not note:
            raise usage("--note-file must not be empty")
        ticket = get(ctx, path)["ticket"]
        request = ticket.get("releaseRequest")
        if not request or request.get("state") != "pending":
            raise usage("the ticket has no pending release request")
        body["releaseRequest"] = {**request, "state": a.resolve, "note": note}
        body["ifRev"] = ticket["rev"]
    return write(ctx, a, "PATCH", path, body)


def cmd_ticket_workload(ctx, a):
    return write(ctx, a, "PATCH", "/tickets/" + q(a.id), {"workload": {
        "size": a.size, "text": a.text, "done": a.done, "total": a.total, "stuck": a.stuck,
    }})


def cmd_ticket_track(ctx, a):
    # T-350: Design Lead (DES) / PM re-judge 快线／标准线; one sentence of reason is required.
    return write(ctx, a, "PUT", "/tickets/" + q(a.id) + "/track", {"lane": a.lane, "why": a.why, "by": a.by})


def cmd_wish(ctx, a):
    # T-350: one-line progress per wish (station / waiting / eta / track); --text: the program's first judgement only.
    if a.text:
        return call(ctx, "POST", "/wishes/triage", body={k: v for k, v in {"text": a.text, "project": a.project}.items() if v})[0]
    if a.id:
        return get(ctx, "/wishes/" + q(a.id))
    return get(ctx, "/wishes", {"project": a.project, "state": a.state})


def cmd_ticket_step(ctx, a):
    flag = {}
    if a.done is not None:
        done = {}
        if a.done != "":
            done["key"] = a.done
        done["by"] = a.by or "pm"
        s = tx(a, "summary")
        if s is not None:
            done["summary"] = s
        flag["done"] = done
    elif a.by or tx(a, "summary") is not None:
        raise usage("--by/--summary only go with --done")
    if a.to:
        flag["to"] = a.to
    if a.skip:
        flag["skip"] = csv_list(a.skip)
    if a.unskip:
        flag["unskip"] = csv_list(a.unskip)
    if a.close:
        flag["close"] = True
    body = compose(a, flag)
    if not body:
        raise usage("nothing to do: give --done, --to, --skip, --unskip or --close")
    if a.system:
        body["via"] = "system"   # the activity log shows the move as made by the system, not by the PM
    return write(ctx, a, "POST", "/tickets/%s/step" % q(a.id), body)


def cmd_ticket_steps(ctx, a):
    if not a.json:
        raise usage("ticket steps needs --json (a list of steps or {\"steps\": [...]})")
    fb = read_json_arg(a.json)
    if isinstance(fb, list):
        fb = {"steps": fb}
    if not isinstance(fb, dict) or not isinstance(fb.get("steps"), list):
        raise usage("--json must be a list of steps or an object with 'steps'")
    return write(ctx, a, "PUT", "/tickets/%s/steps" % q(a.id), fb)


def cmd_ticket_reach(ctx, a):
    look = {}
    if a.look_text is not None:
        look["text"] = a.look_text
    if a.path:
        look["path"] = list(a.path)
    link = link_from(a)
    if link:
        look["link"] = link
    if a.label is not None:
        look["label"] = a.label
    flag = {"state": a.state, "version": a.version, "lock": a.lock}
    if look:
        flag["look"] = look
    if a.howto:
        flag["howto"] = [pair_do_expect(h) for h in a.howto]
    body = compose(a, flag, require=("state",))
    return write(ctx, a, "PUT", "/tickets/%s/reach/%s" % (q(a.id), q(a.channel)), body)


def cmd_ticket_lane(ctx, a):
    body = compose(a, {"kind": a.kind, "ref": a.ref, "title": a.title, "assignee": a.assignee, "state": a.state,
                       "note": a.note, "deliverable": a.deliverable}, require=("kind", "title", "state"))
    internal_id_gate(ctx, ticket_owner_fields(body), u"这条说明（他在看板摘要里会看到）", u"没有写入")
    return write(ctx, a, "PUT", "/tickets/%s/lanes/%s" % (q(a.id), q(a.lane)), body)


def cmd_ticket_lane_rm(ctx, a):
    op = opid(a, {})
    return call(ctx, "DELETE", "/tickets/%s/lanes/%s" % (q(a.id), q(a.lane)), query={"opId": op})[0]


def cmd_ticket_lane_activity(ctx, a):
    # {"items": [{"at": ISO, "kind": "comment"|"status", "who": str, "text": str}]}: the Hermes card's latest comments / status events (T-096)
    if not a.json:
        raise usage("ticket lane-activity needs --json (a list of items or {\"items\": [...]})")
    fb = read_json_arg(a.json)
    if isinstance(fb, list):
        fb = {"items": fb}
    if not isinstance(fb, dict) or not isinstance(fb.get("items"), list):
        raise usage("--json must be a list of items or an object with 'items'")
    return write(ctx, a, "PUT", "/tickets/%s/lanes/%s/activity" % (q(a.id), q(a.lane)), fb)


def cmd_feed(ctx, a):
    return get(ctx, "/feed", {"project": a.project, "ticket": a.ticket, "before": a.before, "limit": a.limit})


# T-371 brand table of one ticket (rows are fixed: family, mark-text, ... app-name-icon). Reads and writes need an agent token.
def brand_rev(ctx, a):
    return get(ctx, "/brand/%s" % q(a.ticket), {})["doc"]["rev"]


def brand_patch(ctx, a, base_rev, ops, **extra):
    body = dict(extra, baseRev=base_rev, ops=ops)
    return call(ctx, "PATCH", "/brand/%s" % q(a.ticket), body=body)[0]


def cmd_brand_get(ctx, a):
    return get(ctx, "/brand/%s" % q(a.ticket), {})


def cmd_brand_seed(ctx, a):
    # --file: JSON list of {key, label?, current?, suggest?, reason?}; creates the 16-row table at rev 1 (baseRev 0)
    rows = read_json_arg(a.file) or []
    if not isinstance(rows, list):
        raise usage("--file must hold a JSON list of rows")
    ops = [{"key": r["key"], "field": f, "value": r[f]} for r in rows for f in ("label", "current", "suggest", "reason", "decision", "decided") if f in r]
    return brand_patch(ctx, a, 0, ops, product=a.product)


def cmd_brand_set(ctx, a):
    value = {"true": True, "false": False}.get(a.value, a.value) if a.field in ("decided", "pick") else a.value
    base = a.base_rev if a.base_rev is not None else brand_rev(ctx, a)
    return brand_patch(ctx, a, base, [{"key": a.key, "field": a.field, "value": value}])


def cmd_brand_img(ctx, a):
    base = a.base_rev if a.base_rev is not None else brand_rev(ctx, a)
    return brand_patch(ctx, a, base, [{"key": a.fileid, "field": "image", "value": {"caption": a.caption or "", "rowKey": a.row}}])


def cmd_card_list(ctx, a):
    return get(ctx, "/cards", {"state": a.state, "ticket": a.ticket})


def cmd_card_show(ctx, a):
    return get(ctx, "/cards/" + q(a.id))



def split_image(s):
    """T-136: a trailing ::FILEID (an uploaded board file, cf_...) on an --item / --option is that line's picture."""
    head, sep, tail = s.rpartition("::")
    if sep and re.fullmatch(r"cf_[A-Za-z0-9]+", tail):
        return head, tail
    return s, None


def card_flag_body(a):
    flag = {}
    see = {}
    if tx(a, "see-text") is not None:
        see["text"] = tx(a, "see-text")
    if a.path:
        see["path"] = list(a.path)
    link = link_from(a)
    if link:
        see["link"] = link
    if a.label is not None:
        see["label"] = a.label
    if tx(a, "report") is not None:
        see["report"] = tx(a, "report")
    if a.image:
        imgs = []
        for s in a.image:
            fid, _, cap = s.partition("::")
            imgs.append({"fileId": fid, "caption": cap} if cap else {"fileId": fid})
        see["images"] = imgs
    if see:
        flag["see"] = see
    if a.step and a.try_none is not None:
        raise usage("--step and --try-none exclude each other")
    if a.step:
        flag["try"] = {"steps": [card_step(s) for s in a.step]}
    elif a.try_none is not None:
        flag["try"] = {"none": a.try_none}
    reply = {}
    if a.mode:
        reply["mode"] = a.mode
    if a.item:
        items = []
        for s in a.item:
            s, image = split_image(s)
            parts = s.rsplit("::", 1)
            if len(parts) == 2 and parts[1] in ("yes", "no", "none"):
                it = {"q": parts[0], "rec": {"yes": True, "no": False, "none": None}[parts[1]]}
            else:
                it = {"q": s, "rec": None}
            if image:
                it["image"] = image
            items.append(it)
        reply["items"] = items
    if a.accept or a.max_files is not None or a.secret or a.upload_label:
        if a.mode not in (None, "upload"):
            raise usage("--accept/--max-files/--secret/--upload-label only go with --mode upload")
        reply["mode"] = "upload"
        if a.accept:
            reply["accept"] = [x.strip() for v in a.accept for x in v.split(",") if x.strip()]
        if a.max_files is not None:
            reply["max"] = a.max_files
        if a.secret:
            reply["secret"] = True
        if a.upload_label:
            reply["label"] = a.upload_label
    if a.option:
        opts = []
        for s in a.option:
            s, image = split_image(s)
            parts = s.split("::")
            if len(parts) < 2 or not parts[0] or not parts[1]:
                raise usage('--option expects "KEY::title[::sub[::rec]][::FILEID]"')
            o = {"key": parts[0], "title": parts[1], "sub": parts[2] if len(parts) > 2 else "",
                 "rec": len(parts) > 3 and parts[3] == "rec"}
            if image:
                o["image"] = image
            opts.append(o)
        reply["options"] = opts
    if reply:
        if "mode" not in reply:
            reply["mode"] = "yesno" if "items" in reply else "choice"
        flag["reply"] = reply
    if a.more:
        more = []
        for s in a.more:
            t, sep, c = s.partition("::")
            if not sep:
                raise usage('--more expects "title::content"')
            more.append([t, c])
        flag["more"] = more
    after = {}
    for key, v in (("ok", a.after_ok), ("fix", a.after_fix)):
        if v is not None:
            after[key] = {"step": None if v == "stay" else v}
    if after:
        flag["after"] = after
    flag["todo"] = tx(a, "todo")
    flag["ifNot"] = tx(a, "if-not")
    return flag


def add_card_content_args(p):
    addtext(p, "todo")
    addtext(p, "if-not")
    addtext(p, "see-text")
    p.add_argument("--path", action="append")
    add_link_args(p, hash_=True)
    p.add_argument("--label")
    addtext(p, "report")
    p.add_argument("--image", action="append", metavar="FILEID[::CAPTION]")
    p.add_argument("--step", action="append", metavar="DO::EXPECT[::cf_FILEID[::CAPTION]|::这一步没有截图：原因]")
    p.add_argument("--try-none")
    p.add_argument("--mode", choices=["pass", "yesno", "choice", "approve", "done", "close", "upload", "brand"], help="brand (T-371): hand over the ticket's brand table (nweb-pm brand seed/set)")
    p.add_argument("--accept", action="append", metavar=".EXT[,.EXT]", help="upload card: allowed file types, e.g. .p8")
    p.add_argument("--max-files", type=int, metavar="N", help="upload card: how many files (1-10, default 1)")
    p.add_argument("--secret", action="store_true", help="upload card: secret file; deleted from the board when you ack the inbox item")
    p.add_argument("--upload-label", metavar="TEXT", help="upload card: what to upload, shown above the button")
    p.add_argument("--item", action="append", metavar="Q[::yes|no|none][::FILEID]")
    p.add_argument("--option", action="append", metavar="KEY::TITLE[::SUB[::rec]][::FILEID]")
    p.add_argument("--more", action="append", metavar="TITLE::CONTENT")
    p.add_argument("--after-ok", metavar="KEY|stay")
    p.add_argument("--after-fix", metavar="KEY|stay")


# ------------------------------------------------- trial gate (t_4b677ddf)
# 产品决定：T-163 设计器三版都没走查就以「测试通道试用」交给他（他打开后不知道怎么回看板）；
# 方向已改（21:1x）而按旧方向做的第 3 版 22:06 照发。规则写了不算，这里在发卡必经处拦：
#   1. 要他上手试的卡（kind proto；kind canary 且不是 --try-none）必须 --walkthrough <走查卡号>，
#      该卡在 Hermes 看板已完成、讲的是这张工单、结论是通过、且在这一版执行线开工之后完成；
#   2. 这张工单上他最近一次说话／批复（协作看板 + paused-projects.json 里该工单或项目的登记）
#      晚于这一版执行线开工 → 拦下，PM 核过后加 --direction-ok "核过了什么" 才发。
# 每次放行／拦下记一行到 kit-staging/handover/_logs/trial-gate.jsonl，阻塞雷达据此查 24 小时内没过闸门的试用卡。

GATE_FAIL = re.compile(u"不行|走查不过|不过[」』\"'，。；,.;\\s]|不过$|不通过|未通过|没通过|不能给|暂不给|不给他看|\\bfail", re.I)
GATE_PASS = re.compile(u"可以给他看|可以给产品负责人看|走查通过|走查[：:\\s]*(通过|过|可以)|结论[：:\\s]*(通过|过|可以)|^\\s*(通过|过|可以|pass|ok)\\s*$", re.I)


PROD_HERMES_HOME = "~/hermes-home"   # 12-01 起的生产家目录；只在环境里取不到时兜底


def _kanban_db_candidates():
    """Where the Hermes default-board kanban.db may be, in order (t_42c653fa).
    家目录 12-01 从 ~/DigitaqAgent/home 搬到 ~/hermes-home，原处只剩占位文件；不再写死旧处：
    NWEB_PM_KANBAN_DB → HERMES_KANBAN_DB（Hermes 自己给会话的）→ HERMES_HOME 的根（profiles/<名>/ 往上两级）→ 生产家目录。"""
    out = []
    for v in (os.environ.get("NWEB_PM_KANBAN_DB"), os.environ.get("HERMES_KANBAN_DB")):
        if v:
            out.append(v)
    hh = os.environ.get("HERMES_HOME")
    if hh:
        hh = os.path.abspath(os.path.expanduser(hh))
        if os.path.basename(os.path.dirname(hh)) == "profiles":
            hh = os.path.dirname(os.path.dirname(hh))
        out.append(os.path.join(hh, "kanban.db"))
    out.append(os.path.join(PROD_HERMES_HOME, "kanban.db"))
    seen = []
    for c in out:
        if c not in seen:
            seen.append(c)
    return seen


def _kanban_db():
    cands = _kanban_db_candidates()
    if os.environ.get("NWEB_PM_KANBAN_DB"):
        return cands[0]   # 显式指定的就用它（测试、排障），读不到照实报
    for c in cands:
        if os.path.isfile(c):
            return c
    return cands[0]


def _kanban_db_tried():
    return u"、".join(_kanban_db_candidates())


def _gate_paths():
    da = os.path.join(os.path.expanduser("~"), "DigitaqAgent")
    return (_kanban_db(),
            os.environ.get("NWEB_PM_PAUSED_FILE") or os.path.join(da, "kit-staging", "handover", "paused-projects.json"),
            os.environ.get("NWEB_PM_GATE_LOG") or os.path.join(da, "kit-staging", "handover", "_logs", "trial-gate.jsonl"))


def _ts(v):
    """ISO string / epoch seconds -> epoch seconds (None if unreadable)."""
    if v is None or v == "":
        return None
    if isinstance(v, (int, float)):
        return float(v)
    try:
        import datetime as _dt
        return _dt.datetime.fromisoformat(str(v).replace("Z", "+00:00")).timestamp()
    except ValueError:
        return None


def _hm(t):
    return time.strftime("%m-%d %H:%M", time.localtime(t)) if t else "?"


def gate_log(entry):
    path = _gate_paths()[2]
    if not os.path.isdir(os.path.dirname(path)):
        return
    entry = dict(entry, at=time.strftime("%Y-%m-%dT%H:%M:%S%z"))
    try:
        with open(path, "a", encoding="utf-8") as f:
            f.write(json.dumps(entry, ensure_ascii=False) + "\n")
    except OSError:
        pass


def walkthrough_verdict(meta, summary, result):
    """'pass' | 'fail' | None.  Prefer the structured verdict in the run metadata."""
    for k in ("walkthrough_verdict", "verdict", "conclusion"):
        v = meta.get(k) if isinstance(meta, dict) else None
        if isinstance(v, str) and v.strip():
            if GATE_FAIL.search(v + " "):
                return "fail"
            if GATE_PASS.search(v) or re.search(u"通过|可以|pass", v, re.I):
                return "pass"
    text = (summary or "") + "\n" + (result or "")
    if GATE_FAIL.search(text):
        return "fail"
    if GATE_PASS.search(text):
        return "pass"
    return None


def read_walkthrough(task_id):
    import sqlite3
    db = _gate_paths()[0]
    if not os.path.exists(db):
        raise CliError(EXIT_REJECTED, "trial_gate", u"读不到看板库：路径 %s（找过：%s），无法核走查卡 %s；先修好再发" % (db, _kanban_db_tried(), task_id))
    try:
        con = sqlite3.connect("file:%s?mode=ro" % db, uri=True, timeout=10)
        try:
            row = con.execute("SELECT id,title,body,status,completed_at,result FROM tasks WHERE id=?", (task_id,)).fetchone()
            run = con.execute("SELECT summary,metadata FROM task_runs WHERE task_id=? AND status='done' "
                              "ORDER BY id DESC LIMIT 1", (task_id,)).fetchone()
        finally:
            con.close()
    except sqlite3.Error as e:
        raise CliError(EXIT_REJECTED, "trial_gate", u"读 Hermes 看板库出错（%s），无法核走查卡 %s" % (e.__class__.__name__, task_id))
    if not row:
        return None
    meta = {}
    if run and run[1]:
        try:
            meta = json.loads(run[1])
        except ValueError:
            meta = {}
    return {"id": row[0], "title": row[1] or "", "body": row[2] or "", "status": row[3], "completed_at": row[4],
            "verdict": walkthrough_verdict(meta, run[0] if run else "", row[5]), "summary": (run[0] if run else "") or ""}


def owner_last(show, ticket, project):
    """Latest time the Owner spoke / answered on this ticket, with where it came from."""
    best = (None, None)

    def take(t, src):
        nonlocal best
        t = _ts(t)
        if t and (best[0] is None or t > best[0]):
            best = (t, src)
    for e in show.get("events") or []:
        if e.get("actor") == "owner":
            take(e.get("at"), u"看板上他的批复")
    for ln in show.get("lines") or []:
        if ln.get("who") == "owner" and not ln.get("recalled"):
            take(ln.get("at"), u"看板上他的话「%s」" % (ln.get("text") or "")[:30].replace("\n", " "))
    for c in show.get("cards") or []:
        ans = c.get("answer")
        if isinstance(ans, dict):
            take(ans.get("at"), u"他对 %s 的回复" % c.get("id"))
    try:
        with open(_gate_paths()[1], encoding="utf-8") as f:
            pz = json.load(f)
    except (OSError, ValueError):
        pz = {}
    for key in (ticket, project):
        v = pz.get(key) if key else None
        if isinstance(v, dict):
            take(v.get("since"), u"方向登记（paused-projects.json %s：%s）" % (key, (v.get("reason") or "")[:40]))
    return best


# 「这一版」只从真正改了交付物的线里取（t_12762e2a，候选单 #k3b3542faf8）：T-156 上把 L15 发卡卡当成了这一版。
# 发卡卡、超预算判断卡、纯读的调查卡不算；制作线、体验验收／走查退回后有改动的返工线算。
# 依据先看 Hermes 看板里这张卡每次交回的 metadata（changed_files／commit／deployed 有值＝改过；
# 「改了」写没改＝没改），没有改动记录再看标题；都判不出的按「有改动」算，拦下时写明是哪张卡判不出。
LANE_NOCHANGE_TITLE = re.compile(u"^\\s*超预算|(?<![开研])发(给他|给产品负责人)?(原型确认|原型|方案|放出|确认|试用|测试通道|体验|待答|请你做)?卡(?![片顿住通])"
                                 u"|^\\s*(调查|排查|核查|只读)")
LANE_NOCHANGE_SAID = re.compile(u"^\\s*(没改|未改|无改动|不改|没有改)")


def lane_change(ref, title):
    """'changed' | 'nochange' | 'unknown' for a Hermes lane card, from its handoffs in kanban.db then its title."""
    metas = []
    if isinstance(ref, str) and ref.startswith("t_"):
        import sqlite3
        try:
            con = sqlite3.connect("file:%s?mode=ro" % _gate_paths()[0], uri=True, timeout=10)
            try:
                rows = con.execute("SELECT metadata FROM task_runs WHERE task_id=? AND metadata IS NOT NULL", (ref,)).fetchall()
            finally:
                con.close()
        except sqlite3.Error:
            rows = []
        for (m,) in rows:
            try:
                m = json.loads(m)
            except (TypeError, ValueError):
                continue
            if isinstance(m, dict):
                metas.append(m)
    said_none = False
    for m in metas:
        for k in ("changed_files", "commit", "deployed"):
            v = m.get(k)
            if v and (not isinstance(v, str) or v.strip()):
                return "changed"
        if "changed_files" in m and not m.get("changed_files"):
            said_none = True
        v = m.get(u"改了")
        if isinstance(v, str) and v.strip():
            if LANE_NOCHANGE_SAID.search(v):
                said_none = True
            else:
                return "changed"
    if said_none or LANE_NOCHANGE_TITLE.search(title or ""):
        return "nochange"
    return "unknown"


def version_lane(show, lane_arg, exclude, after=None):
    """The lane that is 'this version'.  With `after` (walkthrough done time) a counted lane that started later wins."""
    lanes = [l for l in (show.get("ticket") or {}).get("lanes") or [] if l.get("kind") == "hermes" and l.get("ref") != exclude]
    if lane_arg:
        for l in lanes:
            if lane_arg in (l.get("id"), l.get("ref")):
                return l
        raise usage(u"--lane %s 不是这张工单的执行线" % lane_arg)
    done = [l for l in lanes if l.get("state") in ("done", "review") and _ts(l.get("startedAt"))]
    counted = []
    for l in done:
        c = lane_change(l.get("ref"), l.get("title"))
        if c != "nochange":
            counted.append(dict(l, change=c))
    if after is not None:
        later = [l for l in counted if (_ts(l.get("startedAt")) or 0) > float(after)]
        if later:
            counted = later
    return max(counted, key=lambda l: _ts(l.get("updatedAt")) or 0) if counted else None


def hermes_started(task_id):
    """Real first-start time (epoch) of a Hermes task from kanban.db, or None (t_25baca8d)."""
    if not (isinstance(task_id, str) and task_id.startswith("t_")):
        return None
    import sqlite3
    try:
        con = sqlite3.connect("file:%s?mode=ro" % _gate_paths()[0], uri=True, timeout=10)
        try:
            row = con.execute("SELECT MIN(started_at) FROM task_runs WHERE task_id=?", (task_id,)).fetchone()
            v = row[0] if row else None
            if v is None:
                row = con.execute("SELECT started_at FROM tasks WHERE id=?", (task_id,)).fetchone()
                v = row[0] if row else None
        finally:
            con.close()
    except sqlite3.Error:
        return None
    return float(v) if v else None


# ---- 先看部分（t_fcf404dc；产品决定「方案和原型 20 分钟内交回」，17:48 补：已过走查的部分照常 20 分钟内发卡）
# 走查没过时，已过的部分也能先发，但程序强制三样：卡上标「先看部分」；列出走查查出的问题和补齐时间；
# 不带可点原型入口（链接、路径、上手步骤都拒），只许说明文字、说明页（report）和截图。完整原型卡照旧要走查通过。
PARTIAL_TAG = u"先看部分"
PARTIAL_BY = re.compile(u"\\d{1,2}[:：]\\d{2}|\\d{1,2}[-/月]\\d{1,2}")


def partial_shape(a, body):
    """--partial: check and shape the card body in place (before the other gates read it)."""
    issues = [s.strip() for s in (getattr(a, "partial_issue", None) or []) if s and s.strip()]
    by = (getattr(a, "partial_by", None) or "").strip()
    if not getattr(a, "partial", False):
        if issues or by:
            raise usage(u"--partial-issue / --partial-by 只和 --partial 一起用")
        return False
    entry = {"ticket": body.get("ticket"), "kind": body.get("kind"), "walkthrough": a.walkthrough, "partial": True}

    def rej(msg):
        gate_log(dict(entry, result="rejected", why=msg))
        raise CliError(EXIT_REJECTED, "trial_gate", msg)
    if body.get("kind") not in ("proto", "canary"):
        rej(u"「先看部分」只用于原型卡和测试通道卡（--kind proto／canary）")
    if not issues:
        rej(u"「先看部分」的卡必须列出走查查出的问题（--partial-issue，每条一次）")
    if not by or not PARTIAL_BY.search(by):
        rej(u"「先看部分」的卡必须写补齐时间（--partial-by，如「18:30」或「12-01 12:00」）")
    see = body.get("see") or {}
    if see.get("link") or see.get("path"):
        rej(u"「先看部分」的卡不能带可点原型入口（链接、路径），只许说明文字、说明页和截图；完整原型走查通过后另发")
    if (body.get("try") or {}).get("steps"):
        rej(u"「先看部分」的卡不请他上手试，不能带 --step；要他试就等走查通过发完整原型卡")
    body["try"] = {"none": u"先看部分：只看说明和截图，不用上手试；完整原型走查通过后另发。"}
    if not (body.get("todo") or "").startswith(PARTIAL_TAG):
        body["todo"] = PARTIAL_TAG + u"：" + (body.get("todo") or "")
    more = list(body.get("more") or [])
    more.insert(0, [PARTIAL_TAG, u"走查还没全过，这张只给已过的部分看；完整原型走查通过后另发卡。"])
    more.append([u"走查查出的问题", "\n".join(u"%d. %s" % (i + 1, s) for i, s in enumerate(issues))])
    more.append([u"补齐时间", by])
    body["more"] = more
    return True


def trial_gate(ctx, a, body):
    """Raise CliError unless a try-it-yourself card may go to the Owner.  Returns the log entry on pass."""
    kind = body.get("kind")
    tr = body.get("try") or {}
    partial = bool(getattr(a, "partial", False))
    gated = kind == "proto" or (kind == "canary" and not tr.get("none")) or partial
    if not gated:
        return None
    ticket = body.get("ticket")
    entry = {"ticket": ticket, "kind": kind, "walkthrough": a.walkthrough, "direction_ok": a.direction_ok}
    if partial:
        entry["partial"] = True
    def reject(msg):
        gate_log(dict(entry, result="rejected", why=msg))
        raise CliError(EXIT_REJECTED, "trial_gate", msg)
    wid = (a.walkthrough or "").strip()
    if not wid:
        reject(u"这是要产品负责人上手试的卡（%s），没带走查卡号。先建一张走查卡派给没参与制作的人（dev-opus），"
               u"照原型角色说明的走查清单走一遍、必查从看板进来和做完回看板；结论「可以给他看」后用 --walkthrough <卡号> 再发。" % kind)
    w = read_walkthrough(wid)
    if not w:
        reject(u"走查卡 %s 在 Hermes 看板上不存在" % wid)
    if u"走查" not in w["title"]:
        reject(u"%s「%s」不是走查卡（标题里没有「走查」）" % (wid, w["title"][:40]))
    if ticket and ticket not in (w["title"] + "\n" + w["body"]):
        reject(u"走查卡 %s 没写是哪张工单的（标题和正文里没有 %s），不能拿来给这张卡放行" % (wid, ticket))
    if w["status"] not in ("done", "archived") or not w["completed_at"]:
        reject(u"走查卡 %s 还没做完（现在：%s）。等它结论出来再发" % (wid, w["status"]))
    if w["verdict"] == "fail" and not partial:
        reject(u"走查卡 %s 的结论是不通过：%s。修完再走查一次，通过了再发；已过的部分可以用 --partial 先发"
               u"（标「先看部分」、列问题和补齐时间、不带可点入口）" % (wid, w["summary"][:120].replace("\n", " ")))
    if w["verdict"] not in ("pass", "fail") if partial else w["verdict"] != "pass":
        reject(u"走查卡 %s 的结论读不出是否通过。走查卡完成时要写明「可以给他看」或「不行」（metadata 里 walkthrough_verdict）" % wid)
    entry["walkthrough_done"] = w["completed_at"]
    # 方向核对：要工单详情
    show = get(ctx, "/tickets/" + q(ticket)) if ticket else {}
    show = show if isinstance(show, dict) else {}
    project = (show.get("ticket") or {}).get("project")
    lane = version_lane(show, a.lane, wid, w["completed_at"])
    start = _ts(lane.get("startedAt")) if lane else None
    if lane and start is None:
        # 工单上执行线没记开工时间：改用 Hermes 看板里这条线的真实首次开工记录
        start = hermes_started(lane.get("ref"))
        if start is not None:
            entry["lane_started_source"] = "hermes task_runs"
    if lane:
        entry["lane"] = "%s %s" % (lane.get("id"), lane.get("ref"))
        entry["lane_started"] = lane.get("startedAt") or (_hm(start) if start else None)
        if lane.get("change"):
            entry["lane_change"] = lane["change"]
        if start is not None and float(w["completed_at"]) < start:
            why = (u"判不出 %s 改没改东西，按有改动没走查算" % lane.get("ref")) if lane.get("change") == "unknown" \
                else u"有改动记录"
            reject(u"走查卡 %s 在 %s 就做完了，早于这一版 %s %s「%s」（%s）%s 开工，走查的不是这一版。新版要重新走查"
                   % (wid, _hm(w["completed_at"]), lane.get("id"), lane.get("ref"), (lane.get("title") or "")[:30],
                      why, _hm(start)))
    olast, osrc = owner_last(show, ticket, project)
    entry["owner_last"] = _hm(olast) if olast else None
    if start and olast and olast > start:
        if not (a.direction_ok or "").strip():
            reject(u"他 %s 有新决定（%s），晚于这一版（%s「%s」）%s 开工。先核这一版还照不照他最新的意思："
                   u"还照就加 --direction-ok \"核过了什么\" 再发；不照就别发，改了再说。"
                   % (_hm(olast), osrc, lane.get("id"), (lane.get("title") or "")[:24], _hm(start)))
    elif not start:
        entry["note"] = u"找不到这一版执行线开工时间，没做方向核对（可用 --lane 指定）"
    return entry


# ---- 第三方用户体验验收（t_2dc46fe1；产品决定）
# 新界面、界面大改、新开发：原型确认卡、方案卡、放出卡发给他之前，必须引用一张已完成的「体验验收」卡，
# 交回第一行写「第三方用户体验验收：通过」。工单算不算新界面类：它名下 Hermes 执行线卡的简报里有
# 「改动档位：新界面」或「类别：方案／原型／界面」。小改、一般、纯后端不受限；团队自查修复（缺陷单、不是他提的）不受限。
UX_KINDS = ("proto", "plan", "release")
UX_CLASS = re.compile(u"改动档位[：:]\\s*新界面|类别[：:]\\s*(方案|原型|界面)")
# t_92f27094（SV 12-07，与《团队制度》对齐）：迁底座／迁新 SDK 工单、修缺陷（bug）工单的放出卡免第三方体验验收。
# 认法：工单类型是 bug（他提的缺陷单，简报标了「改动档位：新界面」或「类别：方案／原型」的除外），或工单标题里写着「迁底座」「迁上／迁到新底座」「迁上／迁到新 SDK」。认不出的照旧拦。
UX_EXEMPT_TITLE = re.compile(u"迁(?:上|到)?\\s*(?:新\\s*)?(?:共通)?(?:底座|SDK)")
UX_NEWUI = re.compile(u"改动档位[：:]\\s*新界面|类别[：:]\\s*(方案|原型)")
UX_PASS = re.compile(u"第三方用户体验验收[：:]\\s*通过")


def _kanban_rows(ids):
    import sqlite3
    db = _gate_paths()[0]
    if not ids:
        return {}
    if not os.path.exists(db):
        raise CliError(EXIT_REJECTED, "ux_gate", u"读不到看板库：路径 %s（找过：%s），无法核体验验收；先修好再发" % (db, _kanban_db_tried()))
    try:
        con = sqlite3.connect("file:%s?mode=ro" % db, uri=True, timeout=10)
        try:
            out = {}
            for i in ids:
                row = con.execute("SELECT id,title,body,status,completed_at,result FROM tasks WHERE id=?", (i,)).fetchone()
                if row:
                    run = con.execute("SELECT summary FROM task_runs WHERE task_id=? AND status='done' "
                                      "ORDER BY id DESC LIMIT 1", (i,)).fetchone()
                    # t_0368c3c4：复核结案会盖掉最新结果，所以另取试用者那一轮交回和其后复核的判定
                    runs = con.execute("SELECT id,status,outcome,summary FROM task_runs WHERE task_id=? "
                                       "ORDER BY id", (i,)).fetchall()
                    hb = [r for r in runs if r[2] == "review_requested"]
                    hb_id = hb[-1][0] if hb else None
                    out[i] = {"id": row[0], "title": row[1] or "", "body": row[2] or "", "status": row[3],
                              "completed_at": row[4], "result": row[5] or "", "summary": (run[0] if run else "") or "",
                              "handback": (hb[-1][3] if hb else None),
                              "after_verdicts": [r[2] for r in runs if hb_id is not None and r[0] > hb_id
                                                 and r[2] in ("changes_requested", "blocked")]}
        finally:
            con.close()
    except sqlite3.Error as e:
        raise CliError(EXIT_REJECTED, "ux_gate", u"读 Hermes 看板库出错（%s），无法核体验验收" % e.__class__.__name__)
    return out


def _first_line(s):
    for ln in (s or "").splitlines():
        if ln.strip():
            return ln.strip()
    return ""


def ux_gate(ctx, a, body):
    """Raise CliError unless a new-interface proto/plan/release card cites a passed third-party UX acceptance card."""
    kind = body.get("kind")
    if kind not in UX_KINDS:
        return None
    ticket = body.get("ticket")
    show = get(ctx, "/tickets/" + q(ticket)) if ticket else {}
    t = (show.get("ticket") or {}) if isinstance(show, dict) else {}
    if t.get("type") == "bug" and t.get("source") not in ("owner",):
        return None   # 团队自查修复
    if UX_EXEMPT_TITLE.search(t.get("title") or ""):
        return None   # 迁底座工单（t_92f27094）
    lanes = [l for l in t.get("lanes") or [] if l.get("kind") == "hermes" and l.get("state") != "dropped"
             and isinstance(l.get("ref"), str) and l["ref"].startswith("t_")]
    uxid = (getattr(a, "ux_accept", None) or "").strip()
    rows = _kanban_rows([l["ref"] for l in lanes] + ([uxid] if uxid else []))
    why = [r["id"] for r in (rows.get(l["ref"]) for l in lanes) if r and u"体验验收" not in r["title"] and UX_CLASS.search(r["body"])]
    if not why:
        return None   # 小改、一般、纯后端
    if t.get("type") == "bug" and not any(UX_NEWUI.search((rows.get(l["ref"]) or {}).get("body", "")) for l in lanes):
        return None   # t_92f27094：他提的缺陷单，简报没标新界面档位、也不是方案／原型类的，也算修缺陷
    entry = {"gate": "ux", "ticket": ticket, "kind": kind, "ux_accept": uxid or None, "ux_class_from": why[:3]}

    def reject(msg):
        gate_log(dict(entry, result="rejected", why=msg))
        raise CliError(EXIT_REJECTED, "ux_gate", msg)
    how = (u"先派一张「%s 第三方用户体验验收」卡（独立子 agent，只告诉它目的和功能，在规定设备上当用户试一遍，"
           u"问题直接修、修完复走；交回第一行写「第三方用户体验验收：通过」），做完用 --ux-accept <卡号> 再发" % ticket)
    if not uxid:
        reject(u"这是新界面类工单的%s卡，缺一张通过的第三方用户体验验收卡。%s。"
               % ({"proto": u"原型确认", "plan": u"方案", "release": u"放出"}[kind], how))
    w = rows.get(uxid)
    if not w:
        reject(u"体验验收卡 %s 在 Hermes 看板上不存在。%s。" % (uxid, how))
    if u"体验验收" not in w["title"]:
        reject(u"%s「%s」不是体验验收卡（标题里没有「体验验收」）。%s。" % (uxid, w["title"][:40], how))
    if ticket and ticket not in (w["title"] + "\n" + w["body"]):
        reject(u"体验验收卡 %s 没写是哪张工单的（标题和正文里没有 %s），不能拿来给这张卡放行" % (uxid, ticket))
    if w["status"] not in ("done", "archived") or not w["completed_at"]:
        reject(u"体验验收卡 %s 还没做完（现在：%s）。等它交回「第三方用户体验验收：通过」再发" % (uxid, w["status"]))
    if w.get("handback") is not None:   # t_0368c3c4：经复核的卡看试用者交回那一轮
        first = _first_line(w["handback"])
        if w.get("after_verdicts"):
            reject(u"体验验收卡 %s 交回后复核判了不过（%s），没有再交回。修完复走，通过了再发"
                   % (uxid, u"、".join(w["after_verdicts"])))
    else:
        first = _first_line(w["summary"]) or _first_line(w["result"])
    entry["ux_done"] = w["completed_at"]
    if UX_PASS.search(first):
        return entry
    # t_e5f2cd45（产品负责人原话：没解决的问题不许当成已完成，但照实列在卡上、写补齐时间就照常发）：
    # 第一行不是「通过」时，卡上要有一段「还没改好的」，把交回第一行列的每一条未解决项都写上，并写补齐时间。
    sec = ux_open_section(body)
    if sec is None:
        reject(u"体验验收卡 %s 交回第一行不是「第三方用户体验验收：通过」（现在：%s）。要么修完复走通过了再发；"
               u"要么在卡上加一段「%s」（--ux-open 每条一次、--ux-open-by 补齐时间），把交回里列的每一条未解决项照实写上"
               % (uxid, first[:80] or u"空", UX_OPEN_TAG))
    hb_text = w["handback"] if w.get("handback") is not None else (w["summary"] or w["result"])
    items = ux_open_items(hb_text)
    if not items:   # t_42c653fa：有未解决项、条目读不出——不当成没问题，把交回原文写出来给 PM 对
        raw = " / ".join(ln.strip() for ln in (hb_text or "").splitlines() if ln.strip())[:400]
        reject(u"体验验收卡 %s 有未解决项、条目读不出（第一行：%s；交回原文：%s），没法核卡上列全没有；"
               u"请验收卡在交回第一行写明「有未解决项（1）…（2）…」，或在下面每条一行写「- 问题 1：…」"
               % (uxid, first[:80] or u"空", raw or u"空"))
    if not PARTIAL_BY.search(sec):
        reject(u"卡上「%s」那一段没写补齐时间（如「00:35」或「12-01 12:00」）" % UX_OPEN_TAG)
    missing = ux_open_missing(items, sec)
    if missing:
        reject(u"卡上「%s」少写了验收交回里的未解决项：%s。每一条单独写一行（大白话即可），写全了再发"
               % (UX_OPEN_TAG, u"；".join(u"第 %d 条「%s」" % (i + 1, items[i][:60]) for i in missing)))
    entry["ux_open"] = len(items)
    return entry


UX_OPEN_TAG = u"还没改好的"
_UX_NUM = re.compile(u"[（(]\\s*\\d{1,2}\\s*[）)]|[①②③④⑤⑥⑦⑧⑨⑩]")
_UX_ITEM_LINE = re.compile(u"^[-·•]\\s*(?:未解决|没解决|未通过|不通过)?问题\\s*[（(]?\\s*\\d{1,2}\\s*[）)]?\\s*(.*)$")
_UX_VERDICT = re.compile(u"^.*?第三方用户体验验收[：:]\\s*(有未解决项|未通过|不通过|没通过|部分通过)?[：:，,。\\s]*")


def ux_open_shape(a, body):
    """--ux-open / --ux-open-by: put a 还没改好的 section on the card (before the other gates read it)."""
    items = [s.strip() for s in (getattr(a, "ux_open", None) or []) if s and s.strip()]
    by = (getattr(a, "ux_open_by", None) or "").strip()
    if not items and not by:
        return
    if not items or not by:
        raise usage(u"--ux-open（每条未解决项一次）和 --ux-open-by（补齐时间）要一起用")
    more = [m for m in (body.get("more") or []) if not (m and UX_OPEN_TAG in (m[0] or ""))]
    more.append([UX_OPEN_TAG, "\n".join(u"%d. %s" % (i + 1, s) for i, s in enumerate(items)) + u"\n补齐时间：" + by])
    body["more"] = more


def ux_open_section(body):
    for m in body.get("more") or []:
        if isinstance(m, (list, tuple)) and len(m) >= 2 and UX_OPEN_TAG in (m[0] or ""):
            return m[1] or ""
    return None


def ux_open_items(text):
    """Unresolved items of a not-passed handback: on its first line as （1）…（2）… / ①…, else the remainder of that
    line, else the lines right under it (up to a blank line or the next 「- 」/「结论」 block)."""
    lines = [ln.strip() for ln in (text or "").splitlines()]
    while lines and not lines[0]:
        lines.pop(0)
    first = lines[0] if lines else ""
    if UX_PASS.search(first) or u"第三方用户体验验收" not in first:
        return []   # 第一行不是验收结论（比如「结论：做完」），不猜
    rest = _UX_VERDICT.sub("", first, count=1).strip()
    marks = list(_UX_NUM.finditer(rest))
    if not marks:
        if rest:
            return [rest]
        out = []
        for ln in lines[1:]:
            if not ln or ln.startswith(("-", u"结论", u"·")):
                break
            ln = re.sub(u"^(?:[（(]?\\d{1,2}[）)\\.、．]|[①②③④⑤⑥⑦⑧⑨⑩])\\s*", "", ln).strip()
            if ln:
                out.append(ln)
        if not out:
            # t_42c653fa：第一行只写「有未解决项」、条目写在下面「- 问题 1（…）：…」行（t_b9708c61 的写法）
            for ln in lines[1:]:
                m = _UX_ITEM_LINE.match(ln)
                if m and m.group(1).strip(u" ：:；;，,。"):
                    out.append(m.group(1).strip(u" ：:；;，,。"))
        return out
    out = [rest[m.end():(marks[k + 1].start() if k + 1 < len(marks) else len(rest))].strip(u" ；;。，,")
           for k, m in enumerate(marks)]
    return [s for s in out if s]


def _bigrams(s):
    s = "".join(ch.lower() for ch in s if ch.isalnum())
    return set(s[i:i + 2] for i in range(len(s) - 1))


def ux_open_missing(items, sec):
    """Indexes of handback items with no matching line in the card section (one line per item)."""
    lines = []
    for ln in (sec or "").splitlines():
        ln = re.sub(u"^\\s*(?:[（(]?\\d{1,2}[）)\\.、．]|[-·•①②③④⑤⑥⑦⑧⑨⑩])\\s*", "", ln).strip()
        if ln and not re.match(u"^补齐(时间)?[：:]", ln):
            lines.append(_bigrams(ln))
    pairs = sorted(((len(_bigrams(it) & lb), i, j) for i, it in enumerate(items) for j, lb in enumerate(lines)),
                   reverse=True)
    got, used = set(), set()
    for n, i, j in pairs:
        if n < 3 or i in got or j in used:
            continue
        got.add(i)
        used.add(j)
    return [i for i in range(len(items)) if i not in got]



# ---- Owner quiet hours (t_2a7f02cf, 11-26) ----------------------------------
# While kit-staging/handover/OWNER-QUIET.json exists and its "until" is in the
# future: card issue is forced to notify=silent (and logged to
# PENDING-FOR-OWNER.md for the morning); say / adv say / sv say ask|reply
# (which push to his phone and watch) are refused unless
# NWEB_PM_QUIET_OVERRIDE=1.  Delete the file to end quiet hours early.
QUIET_FILE = os.path.expanduser("~/DigitaqAgent/kit-staging/handover/OWNER-QUIET.json")  # tests run with a temp HOME, so they never see it
PENDING_FILE = os.path.expanduser("~/DigitaqAgent/kit-staging/handover/PENDING-FOR-OWNER.md")


def quiet_active():
    try:
        with open(QUIET_FILE, encoding="utf-8") as f:
            data = json.load(f)
        import datetime as _dt
        until = _dt.datetime.fromisoformat(data["until"])
        if _dt.datetime.now(until.tzinfo) < until:
            return data
    except Exception:
        return None
    return None


def quiet_guard(what):
    qa = quiet_active()
    if qa and os.environ.get("NWEB_PM_QUIET_OVERRIDE") != "1":
        raise usage(u"产品负责人在睡（到 %s 前不推送到他手机和手表）：%s 会推送，没有发出。"
                    u"要说的写进 %s，早上一起给他；确实要现在发，设 NWEB_PM_QUIET_OVERRIDE=1。"
                    % (qa.get("until"), what, PENDING_FILE))


def quiet_note(line):
    try:
        import datetime as _dt
        ts = _dt.datetime.now(_dt.timezone(_dt.timedelta(hours=9))).strftime("%m-%d %H:%M")
        with open(PENDING_FILE, "a", encoding="utf-8") as f:
            f.write(u"- %s（夜间静默）%s\n" % (ts, line))
    except Exception:
        pass


# 放出卡按事项分别发。结单卡仍沿用原保护：与同产品族待看的放出卡、结单卡比对。
MERGE_KINDS = ("release", "close")
PROJECT_FAMILY = {"tydd": "nweb", "mini": "nweb"}


def _family(p):
    return PROJECT_FAMILY.get(p, p)


def release_merge_gate(ctx, a, body):
    if body.get("kind") != "close" or (getattr(a, "separate_ok", None) or "").strip():
        return
    ticket = body.get("ticket")
    try:
        show = get(ctx, "/tickets/" + q(ticket)) if ticket else {}
        project = ((show if isinstance(show, dict) else {}).get("ticket") or {}).get("project")
        pend = (get(ctx, "/cards", {"state": "pending"}) or {}).get("cards") or []
    except CliError:
        return
    if not project:
        return
    same = [c for c in pend if c.get("kind") in MERGE_KINDS and _family(c.get("project")) == _family(project)
            and c.get("ticket") != ticket]
    if same:
        c = same[0]
        raise CliError(EXIT_REJECTED, "release_merge_gate",
                       u"%s 已有一张待产品负责人看的上线卡 %s（%s）。新一版并进那张：nweb-pm card revise %s，"
                       u"把 todo、see、步骤改成合并后的内容并写明含 %s；不要再发一张。确需单独发，加 --separate-ok \"理由\"。"
                       % (project, c.get("id"), c.get("ticket"), c.get("id"), ticket))


def wording_gate(body, reason):
    fields = [body['todo'], (body.get('see') or {}).get('text'), body['ifNot']]
    for option in (body.get('reply') or {}).get('options', []):
        fields.extend((option.get('title'), option.get('sub')))
    checker = shutil.which('owner-wording-check', path=os.pathsep.join([str(Path.home() / '.local/bin'), *os.get_exec_path()]))
    if not checker:
        raise usage('找不到 owner-wording-check，未发卡。')
    result = subprocess.run([checker, 'text', '-'], input='\n'.join(x for x in fields if x),
                            text=True, capture_output=True)
    if result.returncode == 0:
        return
    if result.returncode != 1 or not result.stdout.strip():
        raise usage('用词检查未能运行，未发卡：' + result.stderr.strip())
    if not (reason or '').strip():
        raise CliError(EXIT_REJECTED, 'wording_gate', '文字含旧词，未发卡：\n' + result.stdout.rstrip()
                       + '\n确需保留原文时，请用 --wording-ok 填写理由。')
    log = Path.home() / 'DigitaqAgent/kit-staging/handover/_logs/wording-gate.jsonl'
    log.parent.mkdir(parents=True, exist_ok=True)
    with log.open('a', encoding='utf-8') as f:
        f.write(json.dumps(dict(time=datetime.now().astimezone().isoformat(), ticket=body['ticket'],
                                reason=reason.strip()), ensure_ascii=False) + '\n')


# t_d5b393da: words that reach the Owner must not carry internal ids. He only knows T numbers; the board never
# labels a card with its C number, and t_ ids are Hermes kanban ids. Commit ids only get a hint: the release
# program itself names the commit in release cards (7-day scan: 6 of 40 release cards), so blocking would stop releases.
INTERNAL_C_RE = re.compile(r"(?<![A-Za-z0-9])C-\d{2,4}(?![0-9])")
INTERNAL_T_RE = re.compile(r"(?<![A-Za-z0-9_])t_[0-9a-f]{8}(?![0-9A-Za-z])")
COMMIT_RE = re.compile(r"(?<![0-9A-Za-z/#._-])(?=[0-9a-f]*[a-f])(?=[0-9a-f]*[0-9])[0-9a-f]{7,40}(?![0-9A-Za-z])")
INTERNAL_ID_EXAMPLE = u"T-104：两站测试会员的密码用随机新密码还是你指定的"
# t_7777382c (e111): checklist codes (D9, S12, I-020) are just as unreadable to him. Only looked for in the fields
# where he is asked / picks — the question to him (todo), option titles and notes, per-item questions — never in
# background text, where A4 / M4 / H264 are normal words. T-numbers are his own. Words that look like a code but
# are normal in those fields too: the let-through list below (one place).
CHECKLIST_CODE_RE = re.compile(r"(?<![A-Za-z0-9_-])(?!T-)(?:[A-Z]\d{1,3}|[A-Z]-\d{1,4})(?![0-9A-Za-z])")
CHECKLIST_CODE_OK = frozenset([u"M1", u"M2", u"M3", u"M4", u"M5", u"A3", u"A4", u"A5", u"B5", u"H264", u"H265", u"P3"])
CHECKLIST_CODE_FIELD_RE = re.compile(r"^(?:todo|reply\.options\[\d+\]\.(?:title|sub)|reply\.items\[\d+\]\.q)$")
CHECKLIST_CODE_EXAMPLE = u"把「D9」写成「项目切换改用菜单」"


def card_owner_fields(body):
    """(where, text) pairs of a card body the Owner reads. A release card's `more` is the release program's
    acceptance receipt block (结论 / 验过什么 / 没验到 / 三步) and is let through, as is the internal releaseLog."""
    out = [("todo", body.get("todo")), ("ifNot", body.get("ifNot"))]
    see = body.get("see") or {}
    out += [("see.text", see.get("text")), ("see.label", see.get("label")), ("see.report", see.get("report"))]
    for i, im in enumerate(see.get("images") or []):
        out.append(("see.images[%d].caption" % i, (im or {}).get("caption")))
    tr = body.get("try") or {}
    for i, s in enumerate(tr.get("steps") or []):
        out += [("try.steps[%d].do" % i, (s or {}).get("do")), ("try.steps[%d].expect" % i, (s or {}).get("expect"))]
    out.append(("try.none", tr.get("none")))
    rep = body.get("reply") or {}
    for i, o in enumerate(rep.get("options") or []):
        out += [("reply.options[%d].title" % i, (o or {}).get("title")), ("reply.options[%d].sub" % i, (o or {}).get("sub"))]
    for i, it in enumerate(rep.get("items") or []):
        out.append(("reply.items[%d].q" % i, (it or {}).get("q")))
    out.append(("reply.label", rep.get("label")))
    out.append(("notVerified", body.get("notVerified") if isinstance(body.get("notVerified"), str) else None))
    for i, m in enumerate(body.get("more") or []):
        # t_0fdf4f68: a release card's 「还没改好的」 section is shown open in the card body, so it is Owner text too.
        if isinstance(m, (list, tuple)) and (body.get("kind") != "release" or (m and UX_OPEN_TAG in (m[0] or ""))):
            out += [("more[%d]" % i, " ".join(x for x in m if isinstance(x, str)))]
    return out


def _ticket_of_card(ctx, cid):
    if ctx is None:
        return None
    try:
        res = get(ctx, "/cards/" + q(cid))
    except Exception:
        return None
    card = (res.get("card") or res) if isinstance(res, dict) else {}
    return card.get("ticket") if isinstance(card, dict) else None


def ticket_owner_fields(body):
    """Ticket fields that end up in the Owner's board digest (t_e25e8cbe): waiting note, lane title, lane note."""
    out = []
    w = body.get("waitingOn")
    if isinstance(w, dict):
        out.append(("waitingOn.note", w.get("note")))
    for k in ("title", "note"):
        if k in body and "kind" in body:     # lane body (ticket lane); a ticket's own title is not checked here
            out.append(("lane." + k, body.get(k)))
    return out


def internal_id_gate(ctx, fields, what, verb=u"没有发出"):
    """Refuse to send text to the Owner that carries a C-number or a t_ id (exit 2); commit ids only warn."""
    found, commits, codes = [], [], []
    for where, text in fields:
        if not isinstance(text, str) or not text:
            continue
        for m in INTERNAL_C_RE.findall(text) + INTERNAL_T_RE.findall(text):
            found.append((where, m))
        commits += [(where, m) for m in COMMIT_RE.findall(text)]
        if CHECKLIST_CODE_FIELD_RE.match(where or ""):
            codes += [(where, m) for m in CHECKLIST_CODE_RE.findall(text)
                      if m not in CHECKLIST_CODE_OK and not INTERNAL_C_RE.fullmatch(m)]
    if commits:
        sys.stderr.write(u"提示：%s里有像提交号的内容（%s）。他看不懂提交号，能不写就不写；这条只提示，照常发出。\n"
                         % (what, u"、".join(sorted(set(m for _, m in commits)))))
    if not found and codes:
        raise CliError(EXIT_REJECTED, "internal_id_gate",
                       u"%s%s：问他的地方有清单代号 %s。他不认得 D9、S3、I-020 这类内部清单代号，只认得 T 编号。"
                       u"把代号换成一句他看得懂的事由，例如：%s。"
                       u"另外，互不相干的几件事不要挤成单选：一件事一道题，用逐项提问（items）发。"
                       % (what, verb, u"、".join(u"%s（在 %s）" % (m, w) for w, m in codes), CHECKLIST_CODE_EXAMPLE),
                       extra={"ids": sorted(set(m for _, m in codes))})
    if not found:
        return
    names = []
    for where, m in found:
        hint = ""
        if m.startswith("C-"):
            tk = _ticket_of_card(ctx, m)
            if tk:
                hint = u"（这张卡属于 %s）" % tk
        names.append(u"%s%s（在 %s）" % (m, hint, where))
    raise CliError(EXIT_REJECTED, "internal_id_gate",
                   u"%s%s：正文里有内部编号 %s。他在看板上只认得 T 编号，不认得 C- 卡号和 t_ 卡号。"
                   u"改成 T 编号或一句话事由，例如：%s" % (what, verb, u"、".join(names), INTERNAL_ID_EXAMPLE),
                   extra={"ids": sorted(set(m for _, m in found))})


# T-379（产品决定）：等他的必须是卡。发给他的话里出现「请他做事」的说法（词表：owner-ask-words.json，不调模型）
# 却没挂卡（带 --card，或带 --ticket 且该工单此刻有待他回的卡），say / msg post / sv say 拦下（exit 2，owner_ask_needs_card）。
# 误拦：--no-card-ok "<理由>"（理由必填，记一行到 owner-ask-card-gate.jsonl）。每日清单 no_card_daily.py 用同一份词表和 owner_ask_has_card。
OWNER_ASK_FILE = Path(os.environ.get("NWEB_PM_OWNER_ASK_FILE") or (Path(__file__).resolve().parent / "owner-ask-words.json"))


def load_owner_ask_words():
    try:
        words = [str(x) for x in json.loads(OWNER_ASK_FILE.read_text(encoding="utf-8"))[u"请他做事词"]]
        if not words:
            raise ValueError(u"词表为空")
        return words
    except Exception as e:
        raise CliError(EXIT_REJECTED, "owner_ask_needs_card",
                       u"没有发出：「请他做事」词表读不了（%s：%s），请报运维。" % (OWNER_ASK_FILE, e))


def owner_ask_hits(text, words=None):
    if not isinstance(text, str) or not text:
        return []
    return [w for w in (words if words is not None else load_owner_ask_words()) if w in text]


def owner_ask_has_card(ctx, card=None, ticket=None):
    """挂卡＝带了卡号，或带了 T 编号且该工单此刻有待他回的卡（/tickets/<T> 的 pendingCards）。"""
    if card:
        return True
    if not ticket:
        return False
    try:
        res = get(ctx, "/tickets/" + q(ticket))
    except CliError:
        return False
    t = (res.get("ticket") or res) if isinstance(res, dict) else {}
    return bool(isinstance(t, dict) and t.get("pendingCards"))


def owner_ask_card_gate(ctx, a, text, what, card=None, ticket=None):
    """Refuse (exit 2) a message to the Owner that asks him to do something without a card. Returns nothing."""
    hits = owner_ask_hits(text)
    if not hits or owner_ask_has_card(ctx, card, ticket):
        return
    ok = getattr(a, "no_card_ok", None)
    if ok is not None:
        if not ok.strip():
            raise CliError(EXIT_REJECTED, "owner_ask_needs_card", u"%s没有发出：--no-card-ok 要写理由（一句话，说明为什么这句不用挂卡）。" % what)
        log = Path.home() / "DigitaqAgent/kit-staging/handover/_logs/owner-ask-card-gate.jsonl"
        log.parent.mkdir(parents=True, exist_ok=True)
        with log.open("a", encoding="utf-8") as f:
            f.write(json.dumps({"time": datetime.now().astimezone().isoformat(), "cmd": getattr(a, "cmd", None),
                                "ticket": ticket, "hits": hits, "reason": ok.strip()[:300], "text": text[:40]}, ensure_ascii=False) + "\n")
        return
    raise CliError(EXIT_REJECTED, "owner_ask_needs_card",
                   u"%s没有发出：这句话在请他做事（命中：%s），却没挂卡：先发卡（方案／原型／放出／解除阻塞／知会／问一句／场外转来），"
                   u"再用 --card 或 --ticket 带上。程序误拦就加 --no-card-ok \"理由\"（会记一行）。" % (what, u"、".join(hits)),
                   extra={"hits": hits})


def add_no_card_ok(p):
    p.add_argument("--no-card-ok", dest="no_card_ok", nargs="?", const="", metavar=u"理由",
                   help=u"T-379: 这句话含「请他做事」的词却不用挂卡（程序误拦）时写理由放行；记入 owner-ask-card-gate.jsonl")



# t_96c67fc1: a card that asks the Owner something his requirements already settled (first class: test accounts
# and test passwords) is refused. Word list, not a model: owner-decided-topics.json next to this script.
DECIDED_FILE = Path(os.environ.get("NWEB_PM_DECIDED_FILE") or (Path(__file__).resolve().parent / "owner-decided-topics.json"))
SENTENCE_SPLIT_RE = re.compile(u"[。！？!?\n]+")


def card_question_fields(body):
    """Where a card asks the Owner something: todo, ifNot, reply options / items / label. see.text is background
    (11-28 replay: two cards only mentioned 测试账号 there as context), try steps and `more` are instructions /
    receipts; none of them is the question."""
    out = [("todo", body.get("todo")), ("ifNot", body.get("ifNot"))]
    rep = body.get("reply") or {}
    for i, o in enumerate(rep.get("options") or []):
        out += [("reply.options[%d].title" % i, (o or {}).get("title")), ("reply.options[%d].sub" % i, (o or {}).get("sub"))]
    for i, it in enumerate(rep.get("items") or []):
        out.append(("reply.items[%d].q" % i, (it or {}).get("q")))
    out.append(("reply.label", rep.get("label")))
    return out


def load_decided_topics():
    try:
        data = json.loads(DECIDED_FILE.read_text(encoding="utf-8"))
        topics = []
        for t in data["topics"]:
            topics.append(dict(t, _hit=[re.compile(p) for p in t["命中"]], _allow=[re.compile(p) for p in t.get("放行") or []]))
        return topics
    except Exception as e:
        raise CliError(EXIT_REJECTED, "owner_decided_gate",
                       u"没有发出：已定事项词表读不了（%s：%s），请报运维。" % (DECIDED_FILE, e))


def decided_hits(fields, topics):
    """[(topic, where, matched, sentence)] for sentences that hit a topic and carry none of its let-through words."""
    hits = []
    for where, text in fields:
        if not isinstance(text, str) or not text:
            continue
        for sent in SENTENCE_SPLIT_RE.split(text):
            for t in topics:
                if any(p.search(sent) for p in t["_allow"]):
                    continue
                for p in t["_hit"]:
                    m = p.search(sent)
                    if m:
                        hits.append((t, where, m.group(0), sent.strip()))
                        break
    return hits


def owner_decided_gate(ctx, body, what, card_id=None):
    """Refuse (exit 2) a card asking the Owner what his requirements already settled. Cards that need no answer
    (reply.mode=pass) are not checked."""
    mode = (body.get("reply") or {}).get("mode")
    if mode == "pass":
        return
    hits = decided_hits(card_question_fields(body), load_decided_topics())
    if not hits:
        return
    if mode is None and card_id and ctx is not None:
        # a revise that does not restate the reply mode: look the card up only when something hit
        try:
            res = get(ctx, "/cards/" + q(card_id))
            mode = (((res.get("card") or res) if isinstance(res, dict) else {}).get("reply") or {}).get("mode")
        except CliError:
            pass
        if mode == "pass":
            return
    t = hits[0][0]
    where = u"；".join(u"「%s」（在 %s）" % (m, w) for _, w, m, _ in hits[:4])
    raise CliError(EXIT_REJECTED, "owner_decided_gate",
                   u"%s没有发出：问的是%s，%s。命中：%s。%s。真要他本人做的事（重新登录、验证码、额度、删数据、花钱、对外发布）照常可发；"
                   u"词表误判请报运维（%s）。" % (what, t.get("名称") or t["id"], t.get("依据") or "", where, t["提示"], DECIDED_FILE.name),
                   extra={"topic": t["id"], "matched": sorted(set(m for _, _, m, _ in hits))})


# t_23b8d621: 产品决定「什么事才问他」. A card that asks him to pick must offer two really different options
# whose difference lands on his own trade-off (his data risk, money, how it feels to use, how long he waits). A
# do / don't-do card on a technical question is the Supervisor's to settle, not his. In scope: kind unblock with reply
# mode choice / approve, and mode choice on any kind except proto / plan / release (product judgement: prototype
# acceptance, plan picks, release cards). Word list (what counts as "don't do"): defer-option-words.json next to this
# script. Let-through markers: --tradeoff + --tradeoff-note (shown on the card), --owner-call (delete his data / spend
# money / publish; logged), --owner-only "<why only he can>" (shown on the card; logged).
DEFER_FILE = Path(os.environ.get("NWEB_PM_DEFER_FILE") or (Path(__file__).resolve().parent / "defer-option-words.json"))
ASK_GATE_EXEMPT_KINDS = ("proto", "plan", "release")
TRADEOFFS = {u"数据风险": u"你的数据风险", u"花钱": u"要不要花钱", u"手感": u"用起来的手感", u"等多久": u"要等多久"}
OWNER_CALLS = (u"删数据", u"花钱", u"对外发布")
SV_NOTE = "~/DigitaqAgent/kit-staging/tools/lean/sv_note.py"
# T-379 制度三（产品决定）：要他回的卡必须写「为什么只能他定」的类别；没写就拦（owner_why_gate）
WHY_OWNER = (u"花钱", u"数据风险", u"对外发布", u"前台授权", u"手感口味", u"等多久")
WHY_FROM_TRADEOFF = {u"花钱": u"花钱", u"数据风险": u"数据风险", u"手感": u"手感口味", u"等多久": u"等多久"}
WHY_FROM_OWNER_CALL = {u"花钱": u"花钱", u"删数据": u"数据风险", u"对外发布": u"对外发布"}
WHY_SCOPE_MODES = (u"choice", u"approve", u"yesno")


def load_defer_words():
    try:
        data = json.loads(DEFER_FILE.read_text(encoding="utf-8"))
        lead = [str(x) for x in data.get(u"开头词") or []]
        words = [str(x) for x in data[u"暂缓词"]]
        if not words:
            raise ValueError(u"暂缓词为空")
        return lead, words
    except Exception as e:
        raise CliError(EXIT_REJECTED, "owner_ask_gate",
                       u"没有发出：「暂缓／不做」词表读不了（%s：%s），请报运维。" % (DEFER_FILE, e))


def is_defer_option(title, lead, words):
    """An option whose title *is* a deferral: it starts with a deferral word (after an optional 先 / 暂时 ...)."""
    t = re.sub(u"^[\\s①-⑩0-9.、:：()（）「」]+", "", title or "").strip()
    if not t:
        return False
    heads = [t] + [t[len(p):] for p in lead if p and t.startswith(p)]
    return any(h.startswith(w) for h in heads for w in words)


def ask_gate_marks(a, body):
    """Markers from the flags, or from the --json body (popped: the board does not take these fields)."""
    tj = body.pop("tradeoff", None)
    oc = body.pop("ownerCall", None)
    oo = body.pop("ownerOnly", None)
    wo = body.pop("whyOwner", None)
    ct = body.pop("cuTried", None)
    kind = getattr(a, "tradeoff", None) or (tj.get("kind") if isinstance(tj, dict) else None)
    note = getattr(a, "tradeoff_note", None) or (tj.get("note") if isinstance(tj, dict) else None)
    return {"tradeoff": kind, "tradeoff_note": (note or "").strip() or None,
            "owner_call": getattr(a, "owner_call", None) or oc,
            "owner_only": ((getattr(a, "owner_only", None) or oo) or "").strip() or None,
            "owner_only_given": getattr(a, "owner_only", None) is not None or oo is not None,
            "why_owner": getattr(a, "why_owner", None) or wo,
            "cu_tried": (str(getattr(a, "cu_tried", None) or ct or "")).strip() or None,
            "cu_tried_given": getattr(a, "cu_tried", None) is not None or ct is not None}


def ask_gate_log(entry):
    log = Path.home() / "DigitaqAgent/kit-staging/handover/_logs/owner-ask-gate.jsonl"
    log.parent.mkdir(parents=True, exist_ok=True)
    with log.open("a", encoding="utf-8") as f:
        f.write(json.dumps(dict(entry, time=datetime.now().astimezone().isoformat()), ensure_ascii=False) + "\n")


def _ask_refuse(what, why, extra):
    raise CliError(EXIT_REJECTED, "owner_ask_gate",
                   u"%s没有发出：%s。这张卡只有做／不做，属于技术问题，不问产品负责人（甲方要求 11-29 15:42「什么事才问他」）。"
                   u"交 Supervisor 裁：python3 %s \"什么事才问他\" \"<T 编号>\" \"<一句：要定什么、两条路、你建议哪条>\""
                   u"（记进 Supervisor 的候选单），然后照可行的那条路继续，不等答复；"
                   u"不要用 hermes kanban create --assignee supervisor，Supervisor 不接卡，程序会改派回 PM。"
                   u"两条路真的差在他自己的取舍上，加 --tradeoff 数据风险|花钱|手感|等多久 --tradeoff-note \"<一句大白话：两种做法在这一点上差在哪>\" 重发（这句会显示在卡上）；"
                   u"真是花钱、删他的数据或对外正式发布，加 --owner-call 花钱|删数据|对外发布 重发；"
                   u"只有他本人能动手的（系统授权、登录、验证码、接线），加 --owner-only \"<为什么只能你做>\" 重发，或改用 --mode done 发「请你做」的卡。"
                   u"词表误判请报运维（%s）。" % (what, why, SV_NOTE, DEFER_FILE.name), extra=extra)


# T-480 C-486/C-480 打回的根（产品决定）：「请你做」卡让他在 Mac Studio／CS 屏幕上点开、启动、退出某个程序，
# 团队自己用 Computer Use 在图形界面里点和他本人点是同一条路。没带 --cu-tried（试过的结果一句＋证据路径）就拒发（exit 2）。
# 不拦：系统授权弹窗、登录、验证码、指纹、密码这几类（只能他本人按）。误拦走 --misblock／--no-card-ok "<理由>"（记日志）。
CU_ACTION_RE = re.compile(u"菜单栏|点开|点一下|启动台|Launchpad|启动|打开|退出|重新打开|重启|\\bStart\\b|\\bQuit\\b|\\bRestart\\b|\\bLaunch\\b", re.I)
CU_TARGET_RE = re.compile(u"Mac Studio|Mac\\s*mini|MINI|\\bCS\\b|Mac 菜单栏|Mac 上|菜单栏|OrbStack|Docker|Launchpad|启动台|\\bApp\\b|应用|程序", re.I)
CU_OWNER_ONLY_RE = re.compile(u"授权|登录|登入|验证码|指纹|密码|Touch ID|\\blogin\\b|sign.?in|\\bpassword\\b|\\bOTP\\b", re.I)
CU_KINDS = ("unblock",)


def cu_card_text(body):
    """The words the card asks him to do: todo + try.steps[].do (not the explanation columns)."""
    parts = [str(body.get("todo") or "")]
    tr = body.get("try") if isinstance(body.get("try"), dict) else {}
    parts += [str((st or {}).get("do") or "") for st in tr.get("steps") or [] if isinstance(st, dict)]
    return u"\n".join(parts)


def cu_tried_gate(ctx, a, body, what, m, card_id=None, log=True):
    """Refuse (exit 2) a 请你做 card that asks him to click / start / quit a program on the Mac Studio / CS screen
    without a Computer Use receipt (--cu-tried). Returns the log entry or None."""
    given = m["cu_tried_given"]
    if given and not m["cu_tried"]:
        raise CliError(EXIT_REJECTED, "owner_ask_gate", u"%s没有发出：--cu-tried 要写一句 Computer Use 试过的结果＋证据路径。" % what)
    # a revise is judged only on what this write carries (no extra board read: a text-only revise stays one request)
    existing = None
    ex = existing or {}
    kind = body.get("kind") or ex.get("kind")
    reply = body.get("reply") if "reply" in body else ex.get("reply")
    mode = (reply or {}).get("mode") if isinstance(reply, dict) else None
    if kind not in CU_KINDS and mode != "done":
        return None
    text = cu_card_text({"todo": body["todo"] if "todo" in body else ex.get("todo"),
                         "try": body["try"] if "try" in body else ex.get("try")})
    if not CU_ACTION_RE.search(text) or not CU_TARGET_RE.search(text) or CU_OWNER_ONLY_RE.search(text):
        return None
    entry = {"gate": "cu_tried", "ticket": body.get("ticket") or ex.get("ticket"), "card": card_id, "kind": kind, "mode": mode}
    if m["cu_tried"]:
        entry.update(result="let-through", cuTried=m["cu_tried"][:300])
        if log:
            ask_gate_log(entry)
        return entry
    mis = str(getattr(a, "misblock", None) or getattr(a, "no_card_ok", None) or "").strip()
    if mis:
        entry.update(result="misblock", reason=mis[:300])
        if log:
            ask_gate_log(entry)
        return entry
    raise CliError(EXIT_REJECTED, "owner_ask_gate",
                   u"%s没有发出：这张「请你做」卡要他在 Mac Studio／CS 的屏幕上点开、启动或退出某个程序，却没有 Computer Use 试过的回执。"
                   u"先用 Computer Use 在那台机器上照这一步点一遍；点不动（要指纹、密码、系统授权弹窗只能他按）才发卡，"
                   u"并把试的结果写进 --cu-tried \"<Computer Use 试过的结果一句＋证据路径>\"（JSON 里写 cuTried；路径用反引号包起来），这句会显示在卡上「为什么只能你做」里。"
                   u"程序误拦：加 --misblock \"程序误拦：原因\" 或 --no-card-ok \"理由\" 重发（会记一行）。" % what,
                   extra=dict(entry, matched=sorted(set(CU_ACTION_RE.findall(text)))[:5]))


def owner_ask_gate(ctx, a, body, what, card_id=None, log=True):
    """Refuse (exit 2) a do / don't-do card on a technical question. Mutates body: pops marker fields, puts the
    trade-off sentence / the why-only-you sentence at the top of see.text. Returns the log entry or None."""
    m = ask_gate_marks(a, body)
    if m["tradeoff"] and m["tradeoff"] not in TRADEOFFS:
        raise usage(u"--tradeoff 只能是：" + u"、".join(TRADEOFFS))
    if m["tradeoff"] and not m["tradeoff_note"]:
        raise CliError(EXIT_REJECTED, "owner_ask_gate", u"%s没有发出：--tradeoff 要同时带 --tradeoff-note \"<一句大白话：两种做法在%s上差在哪>\"，这句会显示在卡上给他看。"
                       % (what, TRADEOFFS[m["tradeoff"]]))
    if m["owner_call"] and m["owner_call"] not in OWNER_CALLS:
        raise usage(u"--owner-call 只能是：" + u"、".join(OWNER_CALLS))
    if m["owner_only_given"] and not m["owner_only"]:
        raise CliError(EXIT_REJECTED, "owner_ask_gate", u"%s没有发出：--owner-only 要写一句「为什么只能你做」（例如：系统授权只能在他本人的指纹下点），这句会显示在卡上给他看。" % what)
    if m["why_owner"] and m["why_owner"] not in WHY_OWNER:
        raise usage(u"--why-owner 只能是：" + u"、".join(WHY_OWNER))
    cu_entry = cu_tried_gate(ctx, a, body, what, m, card_id=card_id, log=log)
    marked = bool(m["tradeoff"] or m["owner_call"] or m["owner_only"])
    existing = None
    if card_id is not None:
        if "reply" not in body and not marked:
            return None     # a revise that leaves the question alone is not re-judged
        if ctx is not None:
            try:
                res = get(ctx, "/cards/" + q(card_id))
                existing = (res.get("card") or res) if isinstance(res, dict) else None
            except CliError:
                existing = None
    kind = body.get("kind") or (existing or {}).get("kind")
    reply = body.get("reply") if "reply" in body else (existing or {}).get("reply")
    mode = (reply or {}).get("mode")
    # kind unknown (a revise whose card could not be read back): not judged rather than guessed
    in_scope = (kind == "unblock" and mode in ("choice", "approve")) or (mode == "choice" and kind is not None and kind not in ASK_GATE_EXEMPT_KINDS)
    entry = {"ticket": body.get("ticket") or (existing or {}).get("ticket"), "card": card_id, "kind": kind, "mode": mode}
    # show the let-through sentences on the card (also when out of scope: the sentence is for him)
    lines = []
    if m["owner_only"]:
        lines.append(u"为什么要你本人做：" + m["owner_only"])
    if m["tradeoff"]:
        lines.append(u"两种做法差在%s：%s" % (TRADEOFFS[m["tradeoff"]], m["tradeoff_note"]))
    if lines:
        if "see" in body and isinstance(body.get("see"), dict):
            see = body["see"]
        elif existing is not None and isinstance(existing.get("see"), dict):
            see = {k: v for k, v in existing["see"].items() if v not in (None, [], "")}
        else:
            see = {}
        old = see.get("text") or ""
        prefix = u"\n".join(lines)
        if not old.startswith(prefix):
            see["text"] = prefix + (u"\n\n" + old if old else u"")
        body["see"] = see
        internal_id_gate(ctx, [("see.text", prefix)], what)
    if cu_entry and cu_entry.get("cuTried"):   # shown in the 「为什么只能你做」 column of 更多 (折叠), not in the 3 lines he sees first
        sent = u"团队先用 Computer Use 在那台机器上试过：" + m["cu_tried"]
        more = body.get("more") if isinstance(body.get("more"), list) else ((existing or {}).get("more") or [])
        more = [list(x) if isinstance(x, (list, tuple)) else x for x in more]
        for x in more:
            if isinstance(x, list) and x and x[0] == u"为什么只能你做":
                x[1] = (str(x[1]) + u" " if len(x) > 1 and x[1] else u"") + sent
                break
        else:
            more.append([u"为什么只能你做", sent])
        body["more"] = more
    why = (m["why_owner"] or WHY_FROM_TRADEOFF.get(m["tradeoff"]) or WHY_FROM_OWNER_CALL.get(m["owner_call"])
           or (u"前台授权" if m["owner_only"] else None))
    why_scope = kind is not None and kind != "release" and mode in WHY_SCOPE_MODES
    if not in_scope:
        return owner_why_gate(what, entry, m, why, why_scope, False, log)
    if marked:
        entry.update(result="let-through", tradeoff=m["tradeoff"], tradeoffNote=m["tradeoff_note"],
                     ownerCall=m["owner_call"], ownerOnly=m["owner_only"], whyOwner=why)
        if log:
            ask_gate_log(entry)
        return entry
    lead, words = load_defer_words()
    if mode == "approve":
        _ask_refuse(what, u"阻塞卡用「同意／不同意」，就是做／不做两项，卡上没写这件事落在他的哪种取舍上", dict(entry, options=[u"同意", u"不同意"]))
    opts = [o for o in (reply or {}).get("options") or [] if isinstance(o, dict)]
    titles = [o.get("title") or "" for o in opts]
    if len(opts) < 2:
        _ask_refuse(what, u"只有 %d 个选项，等于只有一条路" % len(opts), dict(entry, options=titles))
    if len(opts) == 2:
        defer = [t for t in titles if is_defer_option(t, lead, words)]
        if defer:
            _ask_refuse(what, u"两个选项「%s」／「%s」里，「%s」只是暂缓／不做，卡上没写这件事落在他的哪种取舍上"
                        % (titles[0], titles[1], defer[0]), dict(entry, options=titles))
    return owner_why_gate(what, entry, m, why, why_scope, True, log)


def owner_why_gate(what, entry, m, why, why_scope, in_old_scope, log=True):
    """T-379: a card that asks him to answer says why only he can decide (after the older owner-ask judgement)."""
    if not why_scope:
        return None
    if not why:
        raise CliError(EXIT_REJECTED, "owner_why_gate",
                       u"%s没有发出：这张卡要他回，却没写为什么只能他定。先过四问：他说过吗→照做；可逆且有默认→你直接定，"
                       u"改发不用回的知会卡（--mode pass）；只有花钱、数据风险、对外发布、前台授权、手感口味、等多久这几类才问他，"
                       u"加 --why-owner <类别> 重发；拿不准先问 AUD 或 Supervisor。" % what, extra=dict(entry))
    entry.update(result="let-through", tradeoff=m["tradeoff"], tradeoffNote=m["tradeoff_note"],
                 ownerCall=m["owner_call"], ownerOnly=m["owner_only"], whyOwner=why)
    if log:
        ask_gate_log(entry)
    return entry


def option_note_gate(body, what):
    """t_7777382c (e111): every option on a card that asks him to pick says what picking it leads to (a non-empty
    sub). Only judged when this write carries reply.options (a revise that leaves the options alone is not)."""
    opts = (body.get("reply") or {}).get("options") if isinstance(body.get("reply"), dict) else None
    if not opts:
        return
    bare = [(o or {}).get("title") or (o or {}).get("key") or u"第 %d 项" % (i + 1)
            for i, o in enumerate(opts) if not str((o or {}).get("sub") or "").strip()]
    if bare:
        raise CliError(EXIT_REJECTED, "option_note_gate",
                       u"%s没有发出：选项「%s」下面没有说明。每个选项下面写一句选了会怎样"
                       u"（--option \"KEY::标题::选了会怎样\"，JSON 里写 sub）。"
                       u"互不相干的几件事不要挤成单选：一件事一道题，用逐项提问（items）发。" % (what, u"」「".join(bare)),
                       extra={"options": bare})


# t_e9857cab (e161, T-293 C-336): a single-choice card that packs several independent decisions (①写不写字 ②③④
# 全做还是先小改) into one pick is refused: he can only press one button, so the option names stop meaning what
# pressing them does. Ask for one row per decision (yes / no items) or one card each. A card is judged
# "several things" when (A) one option title carries two or more item numbers, (B) the todo says it asks N>=2
# things (定 4 件事 / 四项), (C) the todo lists N>=2 numbered items of which two or more are questions, or (D) an
# option title / the todo says 全部按推荐 / 都按推荐 / 同上 on a card that lists several numbered items.
# Wrongly refused: --misblock "<why>" (JSON field misblock) sends it anyway; logged, counted on the status page.
MULTI_ASK_MSG = u"这张卡里有几件独立的决定，请改成逐行要／不要（每行一个开关），或拆成每件一张"
_CN_NUM = {u"一": 1, u"两": 2, u"二": 2, u"三": 3, u"四": 4, u"五": 5, u"六": 6, u"七": 7, u"八": 8, u"九": 9, u"十": 10}
_ITEM_MARK = re.compile(u"([\u2460-\u2473])|([\u2776-\u277f])|[(（]([1-9])[)）]|(?<![\\w.)）])([1-9])[)）]"
                        u"|第([一二三四五六七八九十]|[1-9])[项件]")
_N_THINGS = re.compile(u"([两二三四五六七八九十]|[2-9])\\s*(?:件事|件决定|个决定|个问题|项决定|项都|件都)"
                       u"|(?:定|决定|拍板|回答)\\s*([两二三四五六七八九十]|[2-9])\\s*(?:项|件)")
_ALL_REC = re.compile(u"(?:全部|都|全|一律|各项|几项|[两三四五六七八九十]项)\\s*按推荐|同上")
_QUESTION = re.compile(u"还是|要不要|是否|吗|[？?]|(\\S)不\\1")


def _cn_int(s):
    return int(s) if s.isdigit() else _CN_NUM.get(s, 0)


def item_marks(text):
    """Item numbers in text, in order: ①..⑳ / ❶..❿ / (1) 1) / 第一项."""
    out = []
    for m in _ITEM_MARK.finditer(text or ""):
        if m.group(1):
            out.append((ord(m.group(1)) - 0x2460 + 1, m.start()))
        elif m.group(2):
            out.append((ord(m.group(2)) - 0x2776 + 1, m.start()))
        else:
            out.append((_cn_int(m.group(3) or m.group(4) or m.group(5)), m.start()))
    return out


def multi_ask_reasons(body):
    """Why this single-choice card holds several independent decisions ([] = it does not)."""
    reply = body.get("reply") if isinstance(body.get("reply"), dict) else {}
    if reply.get("mode") != "choice":
        return []
    titles = [str((o or {}).get("title") or "") for o in reply.get("options") or [] if isinstance(o, dict)]
    todo = str(body.get("todo") or "")
    why = []
    for t in titles:
        if len(set(n for n, _ in item_marks(t))) >= 2:
            why.append(u"选项「%s」里有两个以上的事项编号" % t)
    counted = [n for m in _N_THINGS.finditer(todo) for n in [_cn_int(m.group(1) or m.group(2))] if n >= 2]
    if counted:
        why.append(u"卡上写了要你定 %d 件事" % max(counted))
    marks = item_marks(todo)
    nums = set(n for n, _ in marks)
    if len(nums) >= 2:
        segs = [todo[p:(marks[i + 1][1] if i + 1 < len(marks) else len(todo))] for i, (_, p) in enumerate(marks)]
        asked = [s for s in segs if _QUESTION.search(re.split(u"[。；;]", s)[0])]
        if len(asked) >= 2:
            why.append(u"卡上列了 %d 件带编号的事，其中 %d 件各是一个要你定的问题" % (len(nums), len(asked)))
    several = bool(why) or len(nums) >= 2 or len(set(n for t in titles for n, _ in item_marks(t))) >= 2
    if several:
        rec = [t for t in titles if _ALL_REC.search(t)]
        m = _ALL_REC.search(todo)
        if rec:
            why.append(u"选项「%s」写了全部按推荐／同上，一个选项代表了好几件事" % rec[0])
        elif m:
            why.append(u"卡上写了「%s」，一个选项代表了好几件事" % todo[max(0, m.start() - 4):m.end() + 6])
    return why


def _card_gate_audit(name, entry):
    log = Path.home() / "DigitaqAgent/kit-staging/handover/_logs" / (name + ".jsonl")
    log.parent.mkdir(parents=True, exist_ok=True)
    with log.open("a", encoding="utf-8") as f:
        f.write(json.dumps(dict(entry, at=time.time(), time=datetime.now().astimezone().isoformat()), ensure_ascii=False) + "\n")


def multi_ask_gate(ctx, a, body, what, card_id=None, log=True):
    """Refuse (exit 2) a single-choice card that packs several independent decisions. Pops body["misblock"]."""
    jm = body.pop("misblock", None)
    mis = str(getattr(a, "misblock", None) or jm or "").strip()
    check = body
    if card_id is not None:
        if "reply" not in body:
            return None     # a revise that leaves the options alone is not re-judged (same as owner_ask_gate)
        existing = {}
        if ctx is not None and "todo" not in body:
            try:
                res = get(ctx, "/cards/" + q(card_id))
                existing = (res.get("card") or res) if isinstance(res, dict) else {}
            except CliError:
                existing = {}
        check = {"todo": body.get("todo", existing.get("todo")), "reply": body.get("reply", existing.get("reply"))}
    why = multi_ask_reasons(check)
    if not why:
        return None
    entry = {"ticket": body.get("ticket"), "card": card_id, "why": why}
    if mis:
        if log:
            _card_gate_audit("multi-ask-gate", dict(entry, kind="misblock", reason=mis[:300]))
        return entry
    if log:
        _card_gate_audit("multi-ask-gate", dict(entry, kind="returned"))
    raise CliError(EXIT_REJECTED, "multi_ask_gate",
                   u"%s没有发出：%s。（判定：%s）\n"
                   u"做法：--mode yesno 每件一行 --item \"①图标旁写字::yes\" --item \"②Sora 全做::yes\" …（他逐行点要／不要），"
                   u"或每件事各发一张单选卡。确属一件事、是程序误拦：加 --misblock \"程序误拦：原因\" 重发（JSON 里写 misblock），会记一行。"
                   % (what, MULTI_ASK_MSG, u"；".join(why)), extra={"why": why})


def add_ask_gate_args(p):
    p.add_argument("--misblock", metavar=u"程序误拦：原因",
                   help=u"multi-ask false positive (also card-where on issue); send with a reason (logged)")
    p.add_argument("--tradeoff", metavar=u"数据风险|花钱|手感|等多久",
                   help=u"owner-ask gate (t_23b8d621): the two options differ on his own trade-off; needs --tradeoff-note")
    p.add_argument("--tradeoff-note", metavar="TEXT", help=u"one plain sentence: how the options differ on that point (shown on the card)")
    p.add_argument("--owner-call", metavar=u"删数据|花钱|对外发布", help=u"a decision only he makes (deleting his data, spending, publishing); logged")
    p.add_argument("--why-owner", metavar=u"花钱|数据风险|对外发布|前台授权|手感口味|等多久",
                   help=u"owner-why gate (T-379): why only he can decide this card; required on cards that ask him to answer")
    p.add_argument("--owner-only", metavar="TEXT", help=u"a 请你做 card: why only he can do it (shown on the card); logged")
    p.add_argument("--cu-tried", metavar="TEXT", help=u"a 请你做 card that has him click/start/quit a program on the Mac Studio / CS: what Computer Use tried there + evidence path (shown on the card); logged")


# ---- T-378（产品决定「给他的卡按官网介绍作品写」）：出卡写法闸门。client side; codes card_style_*.
# Placed after the image gates (D-0414: the release queue reads those codes first). internal_id_gate is reused as is.
STYLE_MAX_LINES = 3          # todo + ifNot + see.text, one line = one sentence (split on 。！？ or newline)
STYLE_MAX_CHARS = 120        # …and at most this many characters in all
STYLE_IMAGE_KINDS = ("plan", "proto")
STYLE_RING_KINDS = ("release", "canary")
STYLE_DURATION_RE = re.compile(u"[0-9一二两三四五六七八九十半]+\\s*(?:分钟|个?小时|天|周|日)|半天|半小时|\\d+\\s*(?:min|h)\\b")
STYLE_OWNER_CALL_RE = re.compile(u"花钱|付费|删除|删掉|删数据|对外发布|正式上架|公开发布")
STYLE_UI_TICKET_RE = re.compile(UX_CLASS.pattern + u"|界面类|界面卡")


def _style_reject(code, msg):
    raise CliError(EXIT_REJECTED, code, msg)


def _style_ticket_is_ui(ctx, ticket):
    """Is this ticket an interface one: a Hermes lane brief on it says 新界面 / 类别：界面 / 界面类. Unreadable board = no."""
    try:
        show = get(ctx, "/tickets/" + q(ticket)) if (ctx is not None and ticket) else {}
        t = (show.get("ticket") or {}) if isinstance(show, dict) else {}
        refs = [l["ref"] for l in t.get("lanes") or [] if l.get("kind") == "hermes" and l.get("state") != "dropped"
                and isinstance(l.get("ref"), str) and l["ref"].startswith("t_")]
        return any(STYLE_UI_TICKET_RE.search(r["body"]) for r in _kanban_rows(refs).values())
    except CliError:
        return False


def card_style_gate(ctx, a, body, what=u"这张卡", card_id=None):
    """Refuse (exit 2) a card that is not written like a 官网介绍作品 page: picture, one circle per picture, three lines,
    a T number, and a wait that says where it stops. card_id: a revise, judged on the card as it would be after it.
    NWEB_PM_CARD_STYLE=off turns it off: the older gate tests issue bare cards (tests/helpers.py sets it)."""
    if os.environ.get("NWEB_PM_CARD_STYLE") == "off":
        return
    if card_id is not None:
        try:
            res = get(ctx, "/cards/" + q(card_id))
            cur = (res.get("card") or res) if isinstance(res, dict) else {}
        except CliError:
            cur = {}
        body = dict({k: v for k, v in cur.items() if k in ("ticket", "kind", "todo", "ifNot", "see", "try", "reply", "more")}, **body)
    kind, ticket = body.get("kind"), body.get("ticket")
    see, tr, reply = (body.get(k) if isinstance(body.get(k), dict) else {} for k in ("see", "try", "reply"))
    # 4. a T number
    if not ticket:
        _style_reject("card_style_no_ticket", u"%s没有发出：没写是哪张工单（T 编号）。他对 PM 说话是报 T 编号的，卡上一定要有。"
                      u"加 --ticket T-xxx 再发。" % what)
    steps = [s for s in tr.get("steps") or [] if isinstance(s, dict)]
    images = [r for r in see.get("images") or [] if isinstance(r, dict) and r.get("fileId")]
    # 1. plan / proto cards are a picture first
    if kind in STYLE_IMAGE_KINDS and not images and not any(s.get("image") for s in steps):
        _style_reject("card_style_no_image", u"%s没有发出：%s卡的主体是一张图，这张一张图都没有。%s"
                      % (what, u"方案" if kind == "plan" else u"原型",
                         u"补一张简单的说明示意图（用 owner-shot 截，再 --image 附上）。" if kind == "plan"
                         else u"补原型的画面（用 owner-shot 截，再 --image 或上手步骤里的图附上）。"))
    # 2. a changed interface is shown as 改前｜改后 with one circle, one thing per picture
    rows = [(r["fileId"], r.get("caption") or "") for r in images]
    rows += [(s["image"]["fileId"], s["image"].get("caption") or "") for s in steps
             if isinstance(s.get("image"), dict) and s["image"].get("fileId")]
    recs = {}
    for fid, _ in rows:
        try:
            recs[fid] = json.loads(shot_receipt(ctx, fid).read_text(encoding="utf-8"))
        except (OSError, ValueError, TypeError, AttributeError):
            recs[fid] = {}
    for fid, _ in rows:
        n = len((recs[fid].get("circle") or [])) if isinstance(recs[fid].get("circle"), list) else 0
        if n > 1:
            _style_reject("card_style_multi_ring", u"%s没有发出：有一张图圈了 %d 处。一张图只圈一件事，把它拆成几张图，每张各圈一处。" % (what, n))
    text = u" ".join([c for _, c in rows] + [str(body.get(k) or "") for k in ("todo", "ifNot")]
                     + [str(see.get("text") or ""), str(see.get("label") or "")]
                     + [u" ".join(x for x in m if isinstance(x, str)) for m in body.get("more") or [] if isinstance(m, (list, tuple))])
    need_ring = u"改前" in text or u"改后" in text or (kind in STYLE_RING_KINDS and _style_ticket_is_ui(ctx, ticket))
    if need_ring:
        # Only a circle recorded in the receipt counts (a 并排图 put with --pair ... --circle, or a circled single picture).
        # A caption that says 圈 proves nothing: C-426 went out with "圈出来的…" and no ring on the picture.
        def circled(fid, cap):
            r = recs[fid]
            return r.get("kind") == "comparison-v1" and bool(r.get("circle"))
        if not any(circled(fid, cap) for fid, cap in rows):
            _style_reject("card_style_no_ring", u"%s没有发出：这张卡改了界面，却没有一张「改前｜改后」并排图把变化圈出来。"
                          u"并排图要真的画上圈：nweb-pm file put <并排图.png> --pair <改前图> <改后图> --revisions … --circle X,Y,宽,高 重新上传"
                          u"（坐标按并排图像素，一张图只圈一件事），再用新的 fileId；光在图说明里写「圈」字不算。" % what)
    # 3. three lines, 120 characters, the rest folded into more
    vis = [("todo", body.get("todo")), ("ifNot", body.get("ifNot")), ("see.text", see.get("text"))]
    lines = [s for _, t in vis if isinstance(t, str) for s in SENTENCE_SPLIT_RE.split(t) if s.strip()]
    chars = sum(len(re.sub(r"\s+", "", t)) for _, t in vis if isinstance(t, str))
    if len(lines) > STYLE_MAX_LINES or chars > STYLE_MAX_CHARS:
        _style_reject("card_style_too_long", u"%s没有发出：他直接看到的字（todo、ifNot、see.text）有 %d 行、%d 字，最多 %d 行、%d 字。"
                      u"只留①这是什么 ②要你做什么 ③什么时候到手，其余放进 more（折叠）。"
                      % (what, len(lines), chars, STYLE_MAX_LINES, STYLE_MAX_CHARS))
    # 5. a card that waits for him says where it stops and how long
    mode = reply.get("mode")
    if mode in ("choice", "approve"):
        ask = u" ".join(str(body.get(k) or "") for k in ("todo", "ifNot"))
        owner_call = getattr(a, "owner_call", None) or body.get("ownerCall") or (kind == "unblock" and STYLE_OWNER_CALL_RE.search(ask))
        if not owner_call:
            if_not = str(body.get("ifNot") or "")
            if u"停" not in if_not or not STYLE_DURATION_RE.search(if_not):
                _style_reject("card_style_wait_needs_cost", u"%s没有发出：这张卡要他定，但「不定会怎样」没写清停在哪件、会晚多久。"
                              u"两种改法：写成「不定就停在××，会晚约 N 小时」；或改成默认「已照推荐做了，你看一眼」（--mode pass，不挡开发）。" % what)


CARD_WHERE_APPS = ("TYDD", "MINI", "NWEB", "Sora", "SDGs", "Developer", "看板")
CARD_WHERE_LOCATIONS = ("屏", "页", "栏", "按钮", "列表", "页头", "底部", "设置")
# A platform/prototype link is not a screen inside the product. A project used
# as an example (C-510: 例：NWEB) is not the App that hosts the interaction.
_CARD_WHERE_NON_LOCATIONS = re.compile(r"方案页|原型页|网页|屏幕尺寸|[内外]屏尺寸")
_CARD_WHERE_EXAMPLE = re.compile(r"[（(]\s*(?:举例|例如|例|比如)\s*[:：]?[^）)]*[）)]")
_CARD_WHERE_BOARD_FRAME = re.compile(r"在看板|看板\s*(?:[「『]|里|中|上|的|首页|页|设置|底部|侧栏|列表)")


def card_where_gate(ctx, body, misblock=None):
    """Check that a UI decision has a location; return the reason if overridden."""
    reply = body.get("reply")
    if (body.get("kind") == "unblock" or not isinstance(reply, dict)
            or reply.get("mode") not in ("yesno", "choice")):
        return
    # Illustrated design/prototype cards may not have a classified work lane yet (e.g. C-510).
    if not ((body.get("kind") in STYLE_IMAGE_KINDS and card_image_ids(body))
            or _style_ticket_is_ui(ctx, body.get("ticket"))):
        return
    see = body.get("see")
    sections = [body.get("todo"), see.get("text") if isinstance(see, dict) else None]
    if reply["mode"] == "yesno":
        sections.extend(item.get("q") for item in reply.get("items") or [] if isinstance(item, dict))
    else:
        sections.extend(" ".join(str(o.get(k) or "") for k in ("title", "sub"))
                        for o in reply.get("options") or [] if isinstance(o, dict))
    sections.extend(" ".join(str(part or "") for part in row[:2])
                    for row in body.get("more") or [] if isinstance(row, (list, tuple)))
    for section in sections:
        if not isinstance(section, str):
            continue
        for clause in re.split(r"[。！？!?；;\n]", _CARD_WHERE_EXAMPLE.sub("", section)):
            location_text = _CARD_WHERE_NON_LOCATIONS.sub("", clause)
            if not any(word in location_text for word in CARD_WHERE_LOCATIONS):
                continue
            # Bare 看板 can instead be the destination/control being moved;
            # count it only when it frames the location being described.
            if any((_CARD_WHERE_BOARD_FRAME.search(clause) if name == "看板" else
                    re.search(r"(?<![A-Za-z0-9_])" + re.escape(name) + r"(?![A-Za-z0-9_])", clause, re.I))
                   for name in CARD_WHERE_APPS):
                return
    reason = misblock.strip() if isinstance(misblock, str) else ""
    prefix = "程序误拦："
    if reason.startswith(prefix) and reason[len(prefix):].strip():
        return reason[:300]
    _style_reject("card_no_where", "这道题没说在哪个 App 的哪一屏，他看不懂会直接回否（C-510）。"
                  "请在卡面补一句实际位置和场景，例如「TYDD 底部的聊天栏，点会话列表里的项目」。"
                  '确实是误拦时，用 --misblock "程序误拦：原因"（或 JSON 字段 misblock），发卡时会记一行。')


def cmd_card_issue(ctx, a):
    flag = card_flag_body(a)
    flag["ticket"] = a.ticket
    flag["kind"] = a.kind
    if (flag.get("reply") or {}).get("mode") == "brand":
        flag["reply"]["ticket"] = a.ticket   # T-371: the card names the ticket whose brand table it hands over
    forced_quiet = False
    if a.silent:
        flag["notify"] = "silent"
    elif quiet_active():
        flag["notify"] = "silent"
        forced_quiet = True
    if a.no_advance:
        flag["advance"] = False
    body = compose(a, flag, require=("ticket", "kind", "todo", "ifNot"))
    partial_shape(a, body)   # t_fcf404dc：先看部分（先定形，后面各道检查看的是最终内容）
    ux_open_shape(a, body)   # t_e5f2cd45：体验验收没解决的照实列在「还没改好的」
    misblock = a.misblock or body.get("misblock")  # multi_ask_gate consumes the JSON field
    multi_ask_gate(ctx, a, body, u"这张卡")   # t_e9857cab：一张单选卡塞几件独立决定
    owner_ask_gate(ctx, a, body, u"这张卡")
    internal_id_gate(ctx, card_owner_fields(body), u"这张卡")
    owner_decided_gate(ctx, body, u"这张卡")
    wording_gate(body, a.wording_ok)
    step_shot_gate(ctx, body)
    card_image_gate(ctx, body)
    option_note_gate(body, u"这张卡")
    where_mis = card_where_gate(ctx, body, misblock)
    card_style_gate(ctx, a, body, u"这张卡")   # T-378：出卡写法（要图、画圈、三行字、T 号）；在图片闸之后
    release_merge_gate(ctx, a, body)
    ux_entry = ux_gate(ctx, a, body)   # t_2dc46fe1：新界面类卡要通过的第三方用户体验验收
    entry = trial_gate(ctx, a, body)
    if body["kind"] == "release" and not (a.op or body.get("opId")):
        # The board replays identical requests by operation ID. Quiet hours must
        # not turn a retry into a second card when only notification policy changes.
        content = {k: v for k, v in body.items() if k not in ("opId", "notify")}
        raw = json.dumps(content, sort_keys=True, separators=(",", ":")).encode("utf-8")
        body["opId"] = "release-" + hashlib.sha256(raw).hexdigest()[:48]
    if where_mis:
        _card_gate_audit("card-where-gate", {"kind": "misblock", "ticket": body["ticket"], "reason": where_mis})
    res = write(ctx, a, "POST", "/cards", body)
    for e in (entry, ux_entry):
        if e is not None:
            card = (res.get("card") or {}) if isinstance(res, dict) else {}
            gate_log(dict(e, result="issued", card=card.get("id") or (res.get("id") if isinstance(res, dict) else None)))
    if forced_quiet:
        card = (res.get("card") or {}) if isinstance(res, dict) else {}
        quiet_note(u"%s 新发了等他的卡 %s（静默，没推送）" % (a.ticket, card.get("num") or card.get("id") or ""))
    return res


def cmd_card_revise(ctx, a):
    flag = card_flag_body(a)
    if a.notice: flag["notice"] = True
    body = compose(a, flag)
    if not body:
        raise usage("nothing to change")
    check = dict(body)
    if "more" in check and not check.get("kind"):
        try:
            res = get(ctx, "/cards/" + q(a.id))
            check["kind"] = ((res.get("card") or res) if isinstance(res, dict) else {}).get("kind")
        except CliError:
            pass
    internal_id_gate(ctx, card_owner_fields(check), u"改卡的内容")
    if (body.get("see") or {}).get("link") or (body.get("see") or {}).get("path") or (body.get("try") or {}).get("steps"):
        try:   # t_fcf404dc：「先看部分」的卡改卡时也不能加可点入口
            cur = get(ctx, "/cards/" + q(a.id))
            cur = (cur.get("card") or cur) if isinstance(cur, dict) else {}
        except CliError:
            cur = {}
        if str(cur.get("todo") or "").startswith(PARTIAL_TAG):
            raise CliError(EXIT_REJECTED, "trial_gate", u"这是「先看部分」的卡，不能加链接、路径或上手步骤；走查通过后另发完整原型卡")
    owner_decided_gate(ctx, check, u"改卡的内容", card_id=a.id)
    card_image_gate(ctx, body, card_id=a.id)
    multi_ask_gate(ctx, a, body, u"改卡的内容", card_id=a.id)
    owner_ask_gate(ctx, a, body, u"改卡的内容", card_id=a.id)
    option_note_gate(body, u"改卡的内容")
    if any(k in body for k in ("todo", "ifNot", "see", "try", "reply", "more")):
        card_style_gate(ctx, a, body, u"改卡的内容", card_id=a.id)   # T-378：只在改了卡面内容时按改后的卡判
    return write(ctx, a, "PATCH", "/cards/" + q(a.id), body)


RELEASE_RECEIPT = (u"结论", u"验过什么、在什么环境", u"没验到", u"三步")


def card_shape_precheck(body):
    """card check: the board writer's shape rules (writer.mjs cardBody / release), so check and issue agree."""
    more = body.get("more") if isinstance(body.get("more"), list) else []
    tr = body.get("try") if isinstance(body.get("try"), dict) else {}
    see = body.get("see") if isinstance(body.get("see"), dict) else {}
    if len(more) > 6:
        _style_reject("card_shape_more", u"这张卡没有发出：more 有 %d 栏，最多 6 栏。把相近的并成一栏，或删掉次要的。" % len(more))
    if "steps" in tr and "none" in tr:
        _style_reject("card_shape_try", u"这张卡没有发出：try 里 steps 和 none 同时写了，只能二选一。要他上手就留 steps，不用上手就留 none。")
    if body.get("kind") != "release":
        return
    if not str(see.get("text") or "").strip():
        _style_reject("card_shape_release", u"放出卡没有发出：see.text 是空的。写一句他看得懂的「这次改了什么」。")
    if len([r for r in see.get("images") or [] if isinstance(r, dict) and r.get("fileId")]) != 1:
        _style_reject("card_shape_release", u"放出卡没有发出：see.images 必须恰好一张同场景前后对照图。")
    if not [s for s in tr.get("steps") or [] if isinstance(s, dict)]:
        _style_reject("card_shape_release", u"放出卡没有发出：try.steps 是空的。写他怎么点、要看什么。")
    labels = [m[0] if isinstance(m, (list, tuple)) and m else None for m in more]
    extra = labels[len(RELEASE_RECEIPT):]
    if tuple(labels[:len(RELEASE_RECEIPT)]) != RELEASE_RECEIPT or len(extra) > 1 or any(x != UX_OPEN_TAG for x in extra):
        _style_reject("card_shape_release", u"放出卡没有发出：more 前四栏要依次是「%s」，之后至多再加一栏「%s」。" % (u"」「".join(RELEASE_RECEIPT), UX_OPEN_TAG))


def cmd_card_check(ctx, a):
    """t_887e8d49: read-only precheck of a card draft with the same image/text gate card issue runs.
    Exit 0 = would pass this gate; exit 2 with the gate's error = would be refused. Nothing is written."""
    try:
        body = json.loads(Path(a.json).read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise usage("读不到卡稿：%s" % exc)
    if not isinstance(body, dict):
        raise usage("卡稿必须是 JSON 对象")
    step_shot_gate(ctx, body)
    card_image_gate(ctx, body)
    # t_7777382c: the owner-text gates that need no board write run here too (after the image gates, whose codes the
    # release queue reads), so a draft can be rehearsed without sending it
    misblock = a.misblock or body.get("misblock")  # multi_ask_gate consumes the JSON field
    mis = multi_ask_gate(ctx, a, body, u"这张卡", log=False)   # t_e9857cab: rehearsal, not logged; before the text gates
    owner_ask_gate(ctx, a, body, u"这张卡", log=False)   # same order as card issue: the trade-off sentence lands in see.text before the length is counted
    internal_id_gate(ctx, card_owner_fields(body), u"这张卡")
    option_note_gate(body, u"这张卡")
    where_mis = card_where_gate(ctx, body, misblock)
    card_style_gate(ctx, a, body, u"这张卡")
    card_shape_precheck(body)
    import code_box_gate   # AUD 12-11: 排练时也判代码框闸（真发时 call() 里再判一次）
    code_box_gate.gate("POST", "/cards", body, CliError, EXIT_REJECTED)
    out = {"ok": True, "gate": "card_image_gate",
           "gates": ["step_shot_gate", "card_image_gate", "internal_id_gate", "option_note_gate", "multi_ask_gate", "card_where_gate", "card_style_gate"],
           "images": len(card_image_ids(body))}
    if mis:
        out["misblock"] = mis["why"]
    if where_mis:
        out["whereMisblock"] = True
    return out


def cmd_card_withdraw(ctx, a):
    body = compose(a, {"reason": tx(a, "reason")}, require=("reason",))
    return write(ctx, a, "POST", "/cards/%s/withdraw" % q(a.id), body)


def cmd_card_settle(ctx, a):
    """Settle a held card (POST /cards/:id/settle {opId, ok, picks?, choice?}).  ok=true only for --pass;
    a pass on a choice / yes-no card names what the Owner said with --choice / --pick."""
    if a.reopen:
        if a.choice or a.pick:
            raise usage("--reopen excludes --choice / --pick")
        return write(ctx, a, "POST", "/cards/%s/settle" % q(a.id), {"decision": "reopen"})
    if not a.ok and (a.choice or a.pick):
        raise usage("--choice / --pick go with --pass")
    body: dict = {"ok": a.ok is True}
    if a.choice:
        body["choice"] = a.choice
    if a.pick:
        picks = {}
        for s in a.pick:
            k, sep, v = s.partition("=")
            if not sep or not k or v not in ("yes", "no"):
                raise usage("--pick takes KEY=yes or KEY=no")
            picks[k] = v == "yes"
        body["picks"] = picks
    return write(ctx, a, "POST", "/cards/%s/settle" % q(a.id), body)


def cmd_msg_post(ctx, a):
    if a.ticket and a.project:
        raise usage("--ticket and --project exclude each other")
    flag = {"kind": a.kind, "ticket": a.ticket, "project": a.project, "text": tx(a, "text")}
    if a.no_advance:
        flag["advance"] = False
    if a.notice: flag["notice"] = True
    body = compose(a, flag, require=("kind", "text"))
    internal_id_gate(ctx, [("text", body.get("text"))], u"这条看板消息")
    owner_ask_card_gate(ctx, a, body.get("text"), u"这条看板消息", ticket=body.get("ticket"))
    return write(ctx, a, "POST", "/messages", body)


def cmd_msg_retract(ctx, a):
    return write(ctx, a, "POST", "/messages/%s/retract" % q(a.id), {})


def cmd_say(ctx, a):
    quiet_guard(u"PM 对话里的回话")
    flag = {"text": tx(a, "text"), "replyTo": a.reply_to, "restate": a.restate}
    if a.notice: flag["notice"] = True
    for kind in ("ticket", "card", "idea", "project"):
        v = getattr(a, kind)
        if v:
            flag["ctx"] = {"kind": kind, "id": v}
    body = compose(a, flag, require=("text",))
    internal_id_gate(ctx, [("text", body.get("text"))], u"这句回话")
    c = body.get("ctx") if isinstance(body.get("ctx"), dict) else {}
    owner_ask_card_gate(ctx, a, body.get("text"), u"这句回话", card=c.get("id") if c.get("kind") == "card" else None,
                        ticket=c.get("id") if c.get("kind") == "ticket" else None)
    return write(ctx, a, "POST", "/say", body)


def cmd_idea_list(ctx, a):
    return get(ctx, "/ideas", {"state": a.state})


def cmd_idea_show(ctx, a):
    return get(ctx, "/ideas/" + q(a.id))


def cmd_idea_add(ctx, a):
    body = compose(a, {"title": a.title, "text": tx(a, "text"), "said": a.said or None, "project": a.project,
                       "fromInbox": a.from_inbox}, require=("text",))
    return write(ctx, a, "POST", "/ideas", body)


def cmd_idea_return(ctx, a):
    # T-275: put a ticket back into the shared idea pool (planned -> kept, or a new idea from the ticket title)
    return write(ctx, a, "POST", "/ideas/return", compose(a, {"ticket": a.ticket, "note": a.note}, require=("ticket",)))


def cmd_idea_set(ctx, a):
    if a.project and a.no_project:
        raise usage("--project and --no-project exclude each other")
    flag = {"title": a.title, "text": tx(a, "text"), "state": a.state}
    if a.project:
        flag["project"] = a.project
    if a.no_project:
        flag["project"] = None
    a._nullable = ("project",)
    body = compose(a, flag)
    if not body:
        raise usage("nothing to change")
    return write(ctx, a, "PATCH", "/ideas/" + q(a.id), body)


def cmd_idea_convert(ctx, a):
    flags = ticket_flag_body(a)
    given = {k: v for k, v in flags.items() if v is not None}
    if a.json:
        if given:
            raise usage("with --json do not also give ticket flags")
        fb = read_json_arg(a.json)
        if isinstance(fb, list):
            fb = {"tickets": fb}
        if not isinstance(fb, dict) or not isinstance(fb.get("tickets"), list) or not fb["tickets"]:
            raise usage('--json must be {"tickets": [ ... ]}')
        body = fb
    else:
        if not given.get("project") or not given.get("title"):
            raise usage("give --json tickets.json, or --project and --title for a single ticket")
        t = dict(given)
        t.pop("fromIdea", None)
        body = {"tickets": [t]}
    return write(ctx, a, "POST", "/ideas/%s/convert" % q(a.id), body)


def shot_rejected(code, message):
    return CliError(EXIT_REJECTED, code, message)


def shot_note(path, data):
    try:
        note = json.loads(path.with_suffix(".json").read_text(encoding="utf-8"))
        if note["source"] not in ("原生模拟器", "真机", "WebKit", "无界面 Chromium", "视频截帧"):
            raise ValueError
        if not all(isinstance(note[k], str) and note[k].strip()
                   for k in ("device", "screen", "version", "commit", "time")):
            raise ValueError
        if (not re.fullmatch(r"[0-9a-fA-F]{7,64}|(?i:setting:)[0-9a-fA-F]{12,64}", note["commit"])
                or datetime.fromisoformat(note["time"]).tzinfo is None
                or note["sha256"] != hashlib.sha256(data).hexdigest()):
            raise ValueError
    except (OSError, ValueError, TypeError, KeyError):
        raise shot_rejected("shot_note_required", "截图缺少有效的同名 JSON 旁注（或图片已改动）；请用 owner-shot 重新截图，带上实际版本和提交。")
    return note


SETTING_PREFIX = 'setting:'
REVISIONS_HELP = (u"改前、改后各一个：40 位提交号，或只改设置没改代码时写 setting:<配置摘要>"
                  u"（该侧配置内容的 sha1/sha256 十六进制，至少 12 位；owner-shot --commit 填同一个摘要）。"
                  u"两侧可混用，值必须不同")
PAIR_CIRCLE_HELP = (u"并排图要圈位置：file put <并排图.png> --pair 改前图 改后图 --revisions … --circle X,Y,宽,高，"
                    u"坐标按并排图本身的像素（左上角 0,0，含左边改前、右边改后），圈会画进上传的并排图并记进回执")


def pair_revisions(revs):
    # t_cd0d3c15（经验 e113）：只改设置的改前改后，一侧写 setting:<配置摘要>，照实标「设置版本」，不冒充提交。
    if not revs or len(revs) != 2:
        raise usage(u"--revisions 需要改前、改后两个值。" + REVISIONS_HELP)
    out = []
    for rev in revs:
        rev = (rev or '').strip()
        if rev.lower().startswith(SETTING_PREFIX):
            digest = rev[len(SETTING_PREFIX):].lower()
            if not re.fullmatch('[0-9a-f]{12,64}', digest):
                raise usage(u"--revisions %s 写法不对：setting: 后面要接配置内容的 sha1/sha256 十六进制摘要，至少 12 位" % rev)
            out.append({'kind': 'setting', 'value': digest, 'label': u'设置版本 ' + digest[:8]})
        elif re.fullmatch('[0-9a-f]{40}', rev):
            out.append({'kind': 'commit', 'value': rev, 'label': u'提交 ' + rev[:8]})
        else:
            raise usage(u"--revisions %s 写法不对。%s" % (rev, REVISIONS_HELP))
    if out[0]['value'] == out[1]['value']:
        raise usage(u"--revisions 改前、改后相同（%s），请分别指定两侧不同的版本" % out[0]['label'])
    return out


def comparison_note(paths, commits, data):
    # Use independently reviewed revisions, not filenames or capture time, for roles.
    revs = pair_revisions(commits)
    from io import BytesIO
    try:
        from PIL import Image, ImageDraw
    except ImportError:
        raise usage("对照图需要带 Pillow 的截图工具环境")
    notes, images = [], []
    for path, rev in zip(map(Path, paths), revs):
        raw = path.read_bytes()
        note = shot_note(path, raw)
        # 界面改动：原生模拟器；或只在电脑鼠标窗口生效的改动用 WebKit 实拍；专用 iPad mini 真机实拍（source=真机，T-471）。视频类改动（转码、HDR 等）：
        # owner-shot video 盖旁注的视频截帧，device＝样片文件名、screen＝截帧时间点。两侧须同源，见下。
        # 设置版本一侧：旁注里的提交栏是同一个配置摘要（owner-shot --commit <摘要> 或 setting:<摘要>）。
        stamped = note['commit'].strip().lower()
        if rev['kind'] == 'setting':
            same = stamped in (rev['value'], SETTING_PREFIX + rev['value'])
        else:
            same = note['commit'] == rev['value']
        if note['source'] not in ('原生模拟器', 'WebKit', '真机', '视频截帧') or not same:
            raise shot_rejected('shot_pair_source', '原图来源或左右版本不符')
        note = dict(note, revision=rev)
        with Image.open(BytesIO(raw)) as im:
            if im.format != 'PNG' or list(im.size) != note.get('annotated_size'):
                raise shot_rejected('shot_pair_source', '原图格式或尺寸不符')
            images.append(im.convert('RGB'))
        notes.append(note)
    if any(notes[0].get(k) != notes[1].get(k) for k in ('source', 'device', 'screen', 'original_size')):
        raise shot_rejected('shot_pair_source', '两侧不是同一设备和场景')
    left, right = images
    pair = Image.new('RGB', (left.width + right.width + 12, max(left.height, right.height) + 26), '#2a2a2a')
    pair.paste(left, (0, 26))
    pair.paste(right, (left.width + 12, 26))
    draw = ImageDraw.Draw(pair)
    draw.text((12, 6), 'BEFORE', fill='white')
    draw.text((left.width + 24, 6), 'AFTER', fill='white')
    # PNG compression is encoder-dependent. Accept only a plain, single RGB PNG
    # and compare every decoded pixel, including both labels and the gutter.
    try:
        # Only IDAT compression/chunk boundaries may vary. Exclude profiles,
        # animation, trailing data and high-depth inputs downsampled by Pillow.
        if data[8:16] != b'\x00\x00\x00\rIHDR' or data[24:29] != bytes((8, 2, 0, 0, 0)):
            raise ValueError
        pos = 33
        while data[pos + 4:pos + 8] == b'IDAT':
            pos += 12 + int.from_bytes(data[pos:pos + 4], 'big')
        if data[pos:] != bytes.fromhex('0000000049454e44ae426082'):
            raise ValueError
        with Image.open(BytesIO(data), formats=['PNG']) as submitted:
            if submitted.mode != 'RGB' or submitted.size != pair.size:
                raise ValueError
            submitted.verify()  # CRCs; verify() consumes the stream.
        with Image.open(BytesIO(data), formats=['PNG']) as submitted:
            matches = submitted.tobytes() == pair.tobytes() and not submitted.info
    except (OSError, SyntaxError, ValueError):
        matches = False
    if not matches:
        raise shot_rejected('shot_pair_changed', '并排图与左右原图重建结果不同')
    return {'kind': 'comparison-v1', 'sha256': hashlib.sha256(data).hexdigest(),
            'caption': u'改前 %s → 改后 %s' % (revs[0]['label'], revs[1]['label']),
            'before': notes[0], 'after': notes[1]}


def shot_receipt(ctx, file_id):
    if not isinstance(file_id, str) or not re.fullmatch(r"[a-zA-Z0-9_-]{1,80}", file_id):
        raise usage("图片需要有效的文件编号")
    backend = hashlib.sha256(ctx.url.encode()).hexdigest()
    return Path.home() / ".local" / "state" / "nweb-pm" / "owner-shots" / backend / (file_id + ".json")


def card_image_ids(body):
    reply = body.get("reply") or {}
    return [row["fileId"] for row in (body.get("see") or {}).get("images", []) or [] if row.get("fileId")] + [
        row["image"] for key in ("items", "options") for row in reply.get(key, []) or [] if row.get("image")] + [
        (s.get("image") or {}).get("fileId") for s in (body.get("try") or {}).get("steps", []) or []
        if isinstance(s, dict) and isinstance(s.get("image"), dict) and s["image"].get("fileId")]


def card_image_rows(body):
    """(fileId, 这张图自己的说明) for every image on the card: see.images caption, reply item question / option title,
    step caption + step text (t_b53c4d4e: the Duo rule is judged per image)."""
    reply = body.get("reply") or {}
    rows = [(r["fileId"], r.get("caption")) for r in (body.get("see") or {}).get("images", []) or []
            if isinstance(r, dict) and r.get("fileId")]
    rows += [(r["image"], [r.get(k) for k in ("q", "title", "sub")]) for key in ("items", "options")
             for r in reply.get(key, []) or [] if isinstance(r, dict) and r.get("image")]
    rows += [(s["image"]["fileId"], [s["image"].get("caption"), s.get("do"), s.get("expect")])
             for s in (body.get("try") or {}).get("steps", []) or []
             if isinstance(s, dict) and isinstance(s.get("image"), dict) and s["image"].get("fileId")]
    return rows


NATIVE_SOURCES = {"原生模拟器", "真机"}   # 真机＝iPad mini（ipad-mini shot），同属原生画面


def card_image_gate(ctx, body, card_id=None):
    ids = card_image_ids(body)
    if not ids:
        return
    sources = {}
    for file_id in set(ids):
        try:
            recorded = json.loads(shot_receipt(ctx, file_id).read_text(encoding="utf-8"))
            if 'source' not in recorded and recorded.get('kind') == 'comparison-v1':
                sources[file_id] = {recorded[k]['source'] for k in ('before', 'after')}
            else:
                sources[file_id] = {recorded['source']}
        except (OSError, ValueError, TypeError, KeyError):
            raise shot_rejected("shot_note_required", "这张图没有旁注上传记录；请用 owner-shot 截图后重新运行 nweb-pm file put。")
    native = {f for f, s in sources.items() if s <= NATIVE_SOURCES}
    if len(native) == len(sources):
        return
    # t_b53c4d4e：逐张图核——说明里说是 Duo（含双屏手机、折叠屏等同义说法）的那张图，自己必须是原生实拍；
    # 同卡别的浏览器图不影响它。
    for file_id, caption in card_image_rows(body):
        claims = duo_claims(({"see": caption},))
        if claims and file_id not in native:
            raise shot_rejected("shot_duo_requires_sim",
                                "这张图的说明说是 Duo：「%s」，图却不是 Duo 模拟器实拍。改法二选一：换成 Duo 模拟器（或 iPad mini 真机）"
                                "的图；或把这张图的说明照实改成它真实的设备（如手机宽浏览器）。" % claims[0][:120])
    card = {}
    if card_id:   # 改卡：没改的栏照现卡算（改了的以新内容为准）
        result = get(ctx, "/cards/" + q(card_id))
        card = result.get("card", result)
        if not isinstance(card, dict) or not card:
            raise shot_rejected("shot_target_unknown", "读不到要改的卡，不能确认浏览器图适用。")
        card = {k: v for k, v in card.items() if k not in body}
        for f in set(card_image_ids(card)) - set(sources):   # 现卡上留着的图：按它自己的旁注记录算
            try:
                rec = json.loads(shot_receipt(ctx, f).read_text(encoding="utf-8"))
                if rec.get('source') in NATIVE_SOURCES:
                    native.add(f)
            except (OSError, ValueError, TypeError, AttributeError):
                pass
    # 卡上正文说在 Duo 上看过，但整张卡一张原生实拍都没有 → 拦（有 Duo 实拍时，正文的话由那张图作证）。
    claims = duo_claims((card, body))
    if claims and not native:
        raise shot_rejected("shot_duo_requires_sim",
                            "这句说在 Duo 上看过：「%s」，配图却不是 Duo 模拟器实拍。改法二选一：换成 Duo 模拟器（或 iPad mini 真机）"
                            "的图；或这句照实改成没在 Duo 上看，写进「没验到」。" % claims[0][:120])


# t_cbbe609c：验收卡上「要拍哪些图」和上面投递闸对图的要求取同一个函数（不另写一套）。
# 投递闸只看 claimed_duo（t_887e8d49：卡上声称在 Duo 上看过 → 只收原生模拟器／真机图）；其余字段是写给验收卡的清单，
# 由 agent-hooks/shot-plan-brief.py 在交审或建走查／体验验收卡时调 `nweb-pm ticket shot-plan` 写上并在 sim-slot 预占。
SHOT_FIELDS_TICKET = ("title", "understanding", "said", "added", "asks")
SHOT_FIELDS_CARD = ("todo", "try", "see", "more")


# t_887e8d49（经验 e021／e024）：图文闸只核「声称在 Duo 上看过」的句子。「没验到」一栏（more 里以「没验到」开头的行、
# notVerified 字段）和带否定的小句（「Duo 上没看」）是照实说没验，不算声称。工单标题、需求原话提到 Duo 不算声称看过；
# 它们仍用于下面 shot_plan 给验收卡列「要拍哪些图」。发版队列的发版资料检查用 `nweb-pm card check` 调同一个函数预检。
# t_b53c4d4e：指 Duo 的同义说法（双屏手机、折叠屏内屏／外屏等）和「Duo」同样核，不让改个词绕过去。
DUO_RE = re.compile(r"\bDuo\b|双屏手机|双屏机|折叠屏|折叠手机|折叠机", re.IGNORECASE | re.ASCII)
DUO_NEG_RE = re.compile(r"没|未|看不了|验不了|测不了|拍不了|拿不到|无法|不能")
NOT_VERIFIED_LABELS = ("没验到", "未验到", "没看到", "没验")


def _texts(v):
    if isinstance(v, str):
        yield v
    elif isinstance(v, dict):
        for x in v.values():
            yield from _texts(x)
    elif isinstance(v, (list, tuple)):
        for x in v:
            yield from _texts(x)


def duo_claims(infos):
    """Clauses in the card text that claim something was checked on Duo (the gate's only rule)."""
    out = []
    for info in infos:
        for k in SHOT_FIELDS_CARD:
            v = (info or {}).get(k)
            if k == "more" and isinstance(v, list):
                v = [m for m in v if not (isinstance(m, (list, tuple)) and m and isinstance(m[0], str)
                                          and m[0].strip().startswith(NOT_VERIFIED_LABELS))]
            for text in _texts(v):
                for line in re.split(r"[。；;！？!?\n]", text):
                    if line.strip().startswith(NOT_VERIFIED_LABELS):
                        continue
                    for clause in re.split(r"[，,]", line):
                        if DUO_RE.search(clause) and not DUO_NEG_RE.search(clause):
                            out.append(line.strip())
                            break
    return list(dict.fromkeys(out))


def shot_plan(ticket, infos=()):
    target = [ticket.get(k) for k in SHOT_FIELDS_TICKET]
    for info in infos:
        target.extend((info or {}).get(k) for k in SHOT_FIELDS_CARD)
    text = json.dumps(target, ensure_ascii=False)
    duo = bool(DUO_RE.search(text))
    ipad = bool(re.search(r"\biPad\b", text, re.IGNORECASE | re.ASCII))
    claimed = bool(duo_claims(infos))
    shots = [{"device": "NWEB test iPhone Duo", "where": "外屏、内屏", "source": "原生模拟器",
              "slot": "NWEB test iPhone Duo", "gate": True}] if duo else []
    if ipad:
        shots.append({"device": "iPad mini 真机", "where": "改动所在页", "source": "真机", "slot": "iPad mini 真机", "gate": False})
    if not shots:
        shots.append({"device": "Playwright WebKit", "where": "改动所在页", "source": "WebKit", "slot": None, "gate": False})
    # native_only：要拍 Duo 的图就只收原生模拟器／真机（给验收卡列清单用）；claimed_duo：卡上已声称在 Duo 上看过，投递闸据此核图。
    return {"native_only": duo, "claimed_duo": claimed, "accept": ["原生模拟器", "真机"] if duo else ["原生模拟器", "真机", "WebKit", "无界面 Chromium"],
            "appearance": ["亮色", "暗色"], "pair": "改前改后并排（同一设备同一场景，左右提交为验收记录里的完整提交）",
            "shots": shots}


def cmd_ticket_shot_plan(ctx, a):
    result = get(ctx, "/tickets/" + q(a.id))
    ticket = result.get("ticket", result)
    infos = [{"more": x} for x in (a.text or [])]
    if a.card:
        r = get(ctx, "/cards/" + q(a.card))
        infos.append(r.get("card", r))
    return dict(shot_plan(ticket, infos), ticket=a.id)


def parse_circle(s):
    try:
        x, y, w, h = (int(round(float(v))) for v in s.split(","))
    except ValueError:
        raise usage(u"--circle 写成 X,Y,宽,高（原图像素，左上角为 0,0），例如 --circle 820,40,160,90")
    if w < 8 or h < 8 or x < 0 or y < 0:
        raise usage(u"--circle 的宽高至少 8 像素，坐标不能为负：%s" % s)
    return x, y, w, h


def circled_shot(data, ext, note, circles):
    """t_25034c45: draw the place to look at on a step screenshot before it is stamped and uploaded. The original file on disk
    stays as it was (its side note still matches it); the uploaded copy is the circled one, and the receipt records both hashes
    and the boxes so anyone can redraw it from the original."""
    try:
        from PIL import Image, ImageDraw
    except ImportError:
        raise usage(u"画圈要用带 Pillow 的 Python：把 ~/DigitaqAgent/kit-staging/.venv/bin 放在 PATH 前面再运行")
    import io
    boxes = [parse_circle(s) for s in circles]
    img = Image.open(io.BytesIO(data))
    img.load()
    mode = img.mode
    img = img.convert("RGBA")
    W, H = img.size
    for x, y, w, h in boxes:
        if x + w > W or y + h > H:
            raise usage(u"--circle %d,%d,%d,%d 超出图片范围（图是 %d×%d）" % (x, y, w, h, W, H))
    layer = Image.new("RGBA", img.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    stroke = max(6, round(min(W, H) / 60))   # still a clear ring when the step picture is shown small
    for x, y, w, h in boxes:
        pad = stroke * 2
        box = [max(0, x - pad), max(0, y - pad), min(W - 1, x + w + pad), min(H - 1, y + h + pad)]
        draw.ellipse(box, outline=(255, 255, 255, 230), width=stroke + 4)   # light halo: visible on dark screens
        draw.ellipse(box, outline=(255, 59, 48, 255), width=stroke)        # system red ring
    out = Image.alpha_composite(img, layer)
    buf = io.BytesIO()
    if ext == ".png":
        out.save(buf, "PNG")
    elif ext == ".webp":
        out.save(buf, "WEBP", quality=95)
    else:
        out.convert("RGB").save(buf, "JPEG", quality=95)
    circled = buf.getvalue()
    note = dict(note, circle=[list(b) for b in boxes], originalSha256=note.get("sha256"),
                sha256=hashlib.sha256(circled).hexdigest(), originalMode=mode)
    return circled, note


def cmd_file_put(ctx, a):
    ext = os.path.splitext(a.path)[1].lower()
    if ext not in IMG_TYPES:
        raise usage("image must be .png, .jpg, .jpeg or .webp")
    try:
        with open(a.path, "rb") as f:
            data = f.read()
    except OSError as e:
        raise usage("cannot read %s: %s" % (a.path, e.__class__.__name__))
    if getattr(a, 'pair', None):
        if ext != '.png':
            raise usage('并排图只接受 PNG')
        note = comparison_note(a.pair, a.revisions, data)
    else:
        if getattr(a, 'revisions', None):
            raise usage('--revisions 需要同时指定 --pair')
        note = shot_note(Path(a.path), data)
    name = os.path.basename(a.path)
    if getattr(a, 'circle', None):
        data, note = circled_shot(data, ext, note, a.circle)
        name = os.path.splitext(name)[0] + "-circled" + ext
    op = opid(a, {})
    result = call(ctx, "POST", "/files", query={"opId": op, "name": name},
                  raw=data, ctype=IMG_TYPES[ext])[0]
    receipt = shot_receipt(ctx, result.get("fileId"))
    try:
        receipt.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=receipt.parent) as folder:
            staged = Path(folder) / receipt.name
            staged.write_text(json.dumps(note, ensure_ascii=False), encoding="utf-8")
            staged.replace(receipt)
    except OSError:
        raise shot_rejected("shot_receipt_failed", "图片已上传，但本地未能保存旁注回执，不能附到卡上。")
    return result


def cmd_channel_list(ctx, a):
    return get(ctx, "/channels")


def cmd_channel_set(ctx, a):
    if a.note is not None and a.no_note:
        raise usage("--note and --no-note exclude each other")
    flag = {"name": a.name, "what": a.what, "base": a.base, "addr": a.addr or None, "empty": a.empty}
    if a.note is not None:
        flag["note"] = a.note
    if a.no_note:
        flag["note"] = None
    a._nullable = ("note",)
    body = compose(a, flag)
    if not body:
        raise usage("nothing to change")
    return write(ctx, a, "PUT", "/channels/" + q(a.key), body)


def cmd_inbox_list(ctx, a):
    return get(ctx, "/inbox", {"state": a.state, "after": a.after, "before": a.before, "limit": a.limit,
                               "conv": getattr(a, "conv", None)})


def cmd_inbox_show(ctx, a):
    return get(ctx, "/inbox/%d" % a.seq)


def inbox_query(ctx, a, take, wait):
    return {"state": "new", "wait": wait, "take": 1 if take else 0, "limit": a.limit, "lease": a.lease,
            "consumer": ctx.consumer, "conv": getattr(a, "conv", None)}


def cmd_inbox_take(ctx, a):
    obj = get(ctx, "/inbox", inbox_query(ctx, a, True, 0))
    if obj.get("closed") == "superseded":
        raise superseded_error(obj)
    if not obj.get("items"):
        return obj, EXIT_TIMEOUT
    return obj


def superseded_error(obj):
    by = obj.get("supersededBy") or {}
    return CliError(EXIT_SUPERSEDED, "superseded",
                    "another listener took over (consumer=%s, at=%s); two PMs are competing, find out which "
                    "one should listen before restarting" % (by.get("consumer", "?"), by.get("at", "?")),
                    extra={"supersededBy": by})


def cmd_inbox_wait(ctx, a):
    timeout = a.timeout
    deadline = None if not timeout else time.monotonic() + timeout
    delay = 2.0
    first = True
    scale = ctx.backoff_scale
    while True:
        remaining = None if deadline is None else deadline - time.monotonic()
        if remaining is not None and remaining <= 0 and not first:
            return {"items": [], "pending": 0}, EXIT_TIMEOUT
        wait = 0 if first else (ctx.poll_sec if remaining is None else int(min(ctx.poll_sec, math.ceil(remaining))))
        t0 = time.monotonic()
        try:
            obj, _, _ = call_once_for_wait(ctx, inbox_query(ctx, a, a.take, wait), wait)
        except CliError as e:
            if e.status != 429:
                raise
            first = False
            try:
                ra = float(e.extra.get("retryAfter") or 1)
            except ValueError:
                ra = 1.0
            sleep = max(ra, 1.0) * scale
            if deadline is not None:
                sleep = min(sleep, max(0.0, deadline - time.monotonic()))
            time.sleep(sleep)
            continue
        except NetError:
            first = False
            sleep = delay * scale
            if deadline is not None:
                sleep = min(sleep, max(0.0, deadline - time.monotonic()))
            time.sleep(sleep)
            delay = min(delay * 2, 60.0)
            continue
        delay = 2.0
        first = False
        if obj.get("closed") == "superseded":
            raise superseded_error(obj)
        if obj.get("items"):
            return obj
        if time.monotonic() - t0 < 1.0 * scale:
            floor = 1.0 * scale
            if deadline is not None:
                floor = min(floor, max(0.0, deadline - time.monotonic()))
            time.sleep(floor)


def call_once_for_wait(ctx, query, wait):
    status, headers, payload = http_once(ctx, "GET", "/inbox", query=query, timeout=ctx.timeout + wait)
    try:
        obj = json.loads(payload.decode("utf-8")) if payload else {}
    except ValueError:
        raise NetError("not JSON")
    if not isinstance(obj, dict):
        raise NetError("unexpected response")
    return obj, status, headers


ACK_HINTS = {
    "result": "This item is something the Owner said: add where it went with --ticket/--idea/--card/--msg "
              "(an existing number) or --note with one sentence (for example: answered).",
    "result.note": "The --note is too long: shorten it to one sentence of at most 200 characters.",
}


def ack_hint(e):
    """One plain sentence for the ack refusals the PM can fix; the note text is never echoed."""
    f = e.field or ""
    if e.status == 400 and f in ACK_HINTS:
        return ACK_HINTS[f]
    if e.status == 400 and f.startswith("result."):
        kind = f.split(".")[1].split("[")[0]
        flag = {"tickets": "--ticket", "ideas": "--idea", "cards": "--card", "messages": "--msg"}.get(kind, "--" + kind)
        return "A %s number does not exist (use the full form, e.g. T-045, at most 20 per kind): fix or drop it." % flag
    return None


def cmd_inbox_ack(ctx, a):
    body = {"seqs": list(a.seqs)}
    result = {}
    for key, v in (("tickets", a.ticket), ("ideas", a.idea), ("cards", a.card), ("messages", a.msg)):
        if v:
            result[key] = list(v)
    note = tx(a, "note")
    if note is not None:
        if len(note) > 200:
            raise usage(ACK_HINTS["result.note"])
        result["note"] = note
    if result:
        body["result"] = result
    try:
        return call(ctx, "POST", "/inbox/ack", body=body)[0]
    except CliError as e:
        hint = ack_hint(e)
        if hint:
            e.message = hint
            e.extra = {}
        raise


def cmd_inbox_release(ctx, a):
    return call(ctx, "POST", "/inbox/release", body={"seqs": list(a.seqs)})[0]


def cmd_inbox_joined(ctx, a):
    body = {"runId": a.run} if a.run else {}
    return write(ctx, a, "POST", "/inbox/%d/joined" % a.seq, body)


def cmd_inbox_reopen(ctx, a):
    return call(ctx, "POST", "/inbox/%d/reopen" % a.seq, body={})[0]


def cmd_typing(ctx, a):
    body = {"seq": a.seq, "on": a.sub == "on"}
    if a.sub == "on" and a.ttl is not None:
        body["ttlSec"] = a.ttl
    return call(ctx, "POST", "/activity/typing", body=body)[0]


def cmd_progress_add(ctx, a):
    body = compose(a, {"seq": a.seq, "text": tx(a, "text")}, require=("text",))
    return write(ctx, a, "POST", "/activity/progress", body)


def cmd_progress_end(ctx, a):
    return write(ctx, a, "POST", "/activity/end", {"seq": a.seq, "state": a.state})


def cmd_progress_show(ctx, a):
    return get(ctx, "/activity/%d" % a.seq)


def cmd_step_add(ctx, a):
    step = read_json_arg(a.json) if a.json else {}
    if not isinstance(step, dict):
        raise usage("--json must contain a JSON object (the step)")
    step = dict(step.get("step") or step) if isinstance(step.get("step"), dict) else dict(step)
    step.pop("opId", None)
    for k in ("id", "label", "tool", "state"):
        v = getattr(a, k, None)
        if v is not None:
            step[k] = v
    for k in ("command", "output"):
        v = tx(a, k)
        if v is not None:
            step[k] = v
    if a.error is not None:
        step["error"] = a.error
    if a.duration_ms is not None:
        step["durationMs"] = a.duration_ms
    if not step.get("id") and not step.get("label") and not step.get("tool"):
        raise usage("a step needs --id, --label or --tool")
    return write(ctx, a, "POST", "/activity/steps", {"seq": a.seq, "step": step})


def cmd_sv_say(ctx, a):
    if a.kind in ("ask", "reply"):
        quiet_guard(u"Supervisor 的 %s 消息" % a.kind)
    options = []
    for o in a.option or []:
        k, sep, label = o.partition("=")
        if not sep or not k or not label:
            raise usage("--option must be key=label")
        options.append({"key": k, "label": label})
    flag = {"kind": a.kind, "text": tx(a, "text"), "options": options or None, "topic": a.topic, "ticket": a.ticket,
            "bounce": a.bounce, "link": a.link, "refs": a.ref or None, "replyTo": a.reply_to, "restate": a.restate}
    body = compose(a, flag, require=("kind", "text"))
    if "restate" in body and body["kind"] != "reply":
        raise usage("--restate requires --kind reply")
    internal_id_gate(ctx, [("text", body.get("text"))] + [("option " + str((o or {}).get("key")), (o or {}).get("label"))
                                                          for o in body.get("options") or []], u"这条 Supervisor 消息")
    if not body.get("options"):    # 带选项的 judgment 自己就是他点的那一项，不算没挂卡
        cards = [x for x in [body.get("link")] + list(body.get("refs") or []) if str(x).startswith("C-")]
        owner_ask_card_gate(ctx, a, body.get("text"), u"这条 Supervisor 消息", card=cards[0] if cards else None, ticket=body.get("ticket"))
    return write(ctx, a, "POST", "/sv/say", body)


def cmd_adv_say(ctx, a):
    quiet_guard(u"顾问对话里的回话")
    options = []
    for o in a.option or []:   # T-183: key=label, or key=label=on for the current one
        k, sep, rest = o.partition("=")
        label, _s, on = rest.rpartition("=") if rest.endswith("=on") else (rest, "", "")
        if not sep or not k or not label:
            raise usage("--option must be key=label[=on]")
        options.append(dict({"key": k, "label": label}, **({"on": True} if on else {})))
    flag = {"adv": a.adv, "text": tx(a, "text"), "buttons": a.button or None, "summary": a.summary, "branch": a.branch,
            "previewUrl": a.preview_url, "replyTo": a.reply_to, "options": options or None, "silent": True if a.silent else None}
    body = compose(a, flag, require=("adv", "text"))
    internal_id_gate(ctx, [("text", body.get("text")), ("summary", body.get("summary"))], u"这句顾问回话")
    return write(ctx, a, "POST", "/adv/say", body)


def cmd_adv_meta(ctx, a):
    body = compose(a, {"adv": a.adv, "branch": a.branch, "previewUrl": a.preview_url}, require=("adv",))
    return write(ctx, a, "POST", "/adv/meta", body)


def cmd_adv_list(ctx, a):
    return get(ctx, "/adv", {})


def cmd_adv_commands(ctx, a):
    """T-183 follow-up: the slash commands of the advisor conversations (hint list in the Owner's input box); replaces the list."""
    cmds = []
    for c in a.command or []:
        name, sep, desc = c.partition("=")
        name, _s, args = name.strip().lstrip("/").partition(" ")
        if not sep or not name:
            raise usage("--command must be NAME[ ARGS]=DESCRIPTION")
        cmds.append({"name": name, "args": args.strip(), "desc": desc.strip()})
    return get_write(ctx, "PUT", "/commands/advisor", {"commands": cmds})


# T-163 prototype document of a polishing conversation (canvas). Writes need the advisor token, like adv say.
# T-156: the conversation may be given as the first argument or --adv; put / patch wait (up to 60 s) for the
# warning list of the new rev and return it as "check"; shots = five tiers x light/dark pictures; check = the list only.
def adv_of(a):
    v = getattr(a, "adv_pos", None) or getattr(a, "adv", None)
    if getattr(a, "adv_pos", None) and getattr(a, "adv", None) and a.adv_pos != a.adv:
        raise usage("give the conversation once (first argument or --adv)")
    if not v:
        raise usage("which conversation? give it as the first argument or --adv")
    return v


def doc_check(ctx, adv, wait):
    wait = max(0, min(60, int(wait)))
    return call(ctx, "GET", "/adv/%s/doc/check" % q(adv), query={"wait": wait}, timeout=ctx.timeout + wait)[0].get("check")


def with_check(ctx, a, adv, result):
    # The write has already landed: a failing check never turns it into a failure (exit 0, check null + why).
    # A server without the check route (404/405: an older release) is the usual case until it is deployed.
    if getattr(a, "wait_check", True) and isinstance(result, dict) and isinstance(result.get("doc"), dict):
        try:
            result["check"] = doc_check(ctx, adv, 60)
        except CliError as e:
            result["check"] = None
            if e.status in (404, 405):
                result["checkNote"] = "the server has no warning-list route yet (older release); the write is saved"
            else:
                result["checkNote"] = "warning list not read (%s); the write is saved" % e.code
    return result


def cmd_adv_doc_get(ctx, a):
    return get(ctx, "/adv/%s/doc" % q(adv_of(a)), {})


def cmd_adv_doc_check(ctx, a):
    return {"check": doc_check(ctx, adv_of(a), a.wait)}


def cmd_adv_doc_plan(ctx, a):
    # T-156 phase 2: the latest plan the designer's submit produced (picture file ids per tier, kit ids, acceptance items,
    # picks, and once decided the decision pack that is also written into the document's decisions).
    return call(ctx, "GET", "/adv/%s/doc/plan" % q(adv_of(a)))[0]


def cmd_adv_doc_shots(ctx, a):
    # The server draws the pictures; they are downloaded here, so every path in the answer is a file on THIS machine
    # (default folder ~/.local/state/nweb-pm/adv-shots/<conversation>/<rev>/, or --out).
    adv = adv_of(a)
    body = {"tiers": [t for t in a.tiers.split(",") if t] if a.tiers else "all",
            "themes": [t for t in a.themes.split(",") if t] if a.themes else "all"}
    r = call(ctx, "POST", "/adv/%s/doc/shots" % q(adv), body=body, timeout=ctx.timeout + 120)[0]
    out = Path(os.path.expanduser(a.out)) if a.out else Path.home() / ".local" / "state" / "nweb-pm" / "adv-shots" / adv / str(r["rev"])
    out.mkdir(parents=True, exist_ok=True)
    for s in r.get("shots", []):
        name = "%s-%s.png" % (s["tier"], s["theme"])
        with open(out / name, "wb") as f:
            http_get_raw(ctx, "/adv/%s/doc/shot/%s/%s" % (q(adv), r["rev"], name), f)
        s["path"] = str(out / name)
    r["paths"] = [s["path"] for s in r.get("shots", [])]
    return r


def static_json(ctx, path):
    try:
        with _OPENER.open(urllib.request.Request(ctx.url + path, headers={"User-Agent": "nweb-pm/" + VERSION}), timeout=ctx.timeout) as r:
            return json.loads(r.read().decode("utf-8"))
    except (urllib.error.URLError, ValueError, OSError) as e:
        raise CliError(EXIT_NETWORK, "network_error", "cannot read %s%s: %s" % (ctx.url, path, ctx.scrub(str(e))))


def cmd_adv_new(ctx, a):
    # New prototype: a polishing conversation without a ticket; the document starts blank or as a copy of an existing page.
    src = a.src or "blank"
    if src == "blank":
        root, name = {"id": "n1", "t": "NavigationStack", "p": {"title": "新页面"}, "c": []}, "blank"
    else:
        pages = static_json(ctx, "/designer-pages/index.json").get("pages") or []
        hit = [p for p in pages if p.get("name") == src]
        if not hit:
            raise usage("no page called %r; pages: %s (or blank)" % (src, ", ".join(p["name"] for p in pages) or "none"))
        root, name = static_json(ctx, "/designer-pages/" + urllib.parse.quote(hit[0]["file"])).get("root"), hit[0]["name"]
    adv = call(ctx, "POST", "/adv/polish", body={"title": a.title})[0]["advisor"]
    write(ctx, a, "PUT", "/adv/%s/doc" % q(adv["id"]), {"baseRev": 0, "root": root, "notes": [], "title": a.title})
    return {"id": adv["id"], "title": adv["title"], "from": name}


def cmd_adv_doc_put(ctx, a):
    doc = read_json_arg(a.file)
    if not isinstance(doc, dict) or not isinstance(doc.get("root"), dict):
        raise usage("--file must be a document with a root node")
    base = a.base_rev if a.base_rev is not None else doc.get("rev")
    if not isinstance(base, int):
        raise usage("give --base-rev (the rev you read; 0 for the first version)")
    body = {"baseRev": base, "root": doc["root"], "notes": doc.get("notes") or []}
    if doc.get("live") is not None:
        body["live"] = doc["live"]
    for k in ("pages", "homeTitle"):   # 12-10 多页：一份设计的其余各页和第一页的页名（不带就留着原来的）
        if k in doc:
            body[k] = doc[k]
    if doc.get("title") is not None:
        body["title"] = doc["title"]
    if a.agent:
        body["agent"] = a.agent
    adv = adv_of(a)
    return doc_write(ctx, a, adv, body)


ADV_HELP = """Prototype designer for agents (token labelled advisor). Four steps: new -> patch -> shots -> check.

  nweb-pm adv new --from 看板首页 --title 改版试试        -> {id, title, from}   (--from blank = empty page)
  nweb-pm adv patch ID --ops ops.json                   -> change by node id (see: adv patch --help); answer carries check
  nweb-pm adv shots ID                                  -> pictures saved on this machine, paths listed
  nweb-pm adv check ID                                  -> the warning list the designer shows

Which board: without settings the command talks to the live board (config url + adv-token). To work on another instance
(e.g. the Proto channel) point it there with two environment variables, nothing else changes:
  NWEB_PM_URL=https://example.com NWEB_PM_ADV_TOKEN_FILE=~/.config/nweb-pm/adv-token.proto nweb-pm adv new --from blank --title 试
Token files live in ~/.config/nweb-pm/ (adv-token = live board, adv-token.proto = Proto, adv-token.canary = Canary); mode 600.
"""

PATCH_HELP = """Change the document by node id with a list of ops (--ops FILE, '-' = stdin). Every op is an object with "op" plus the fields below.
All or nothing: ops that do not fit = exit 2, error.failed lists them and error.message says which op (第 N 条改动) lacks which field
or what the field should be. The JSON error is printed to stdout as well as stderr. A Kit id outside the catalog = exit 2, error.code not_in_kit.

  op         fields                                      example
  set        id, key, to                                 {"op":"set","id":"n13","key":"text","to":"New text"}   (to:null removes the property; key "t" swaps the type)
  move       id, to:{parent,index}                       {"op":"move","id":"n6","to":{"parent":"n5","index":2}}
  add        id, to:{parent,index}, node:{id,t,p}        {"op":"add","id":"n20","to":{"parent":"n2","index":0},"node":{"id":"n20","t":"ui.capsule","p":{"text":"Filter"}}}   (node.id must equal id)
  replace    id, to, p? (whole new props)                {"op":"replace","id":"n3","to":"ui.round-button","p":{"icon":"plus"}}
  remove     id                                          {"op":"remove","id":"n9"}
  note       node, text                                  {"op":"note","node":"n3","text":"Too small to tap"}
  live.add   item:{id,op,target:{selector,text?},value?,kit?}   {"op":"live.add","item":{"id":"l1","op":"text","target":{"selector":"#title","text":"Albums"},"value":"My albums"}}
  live.remove id                                         {"op":"live.remove","id":"l1"}

Pages (one design can have several pages; the first page is doc.root with page id "home", the others are doc.pages [{id,title,root}];
node ids are unique across all pages, so set / move / add / remove work on any page by id):
  page.add   page:{id,title,root}, index?            {"op":"page.add","page":{"id":"p2","title":"工单详情","root":{"id":"p2r","t":"NavigationStack","p":{},"c":[]}}}
  page.set   id, key:"title", to                     {"op":"page.set","id":"home","key":"title","to":"看板首页"}
  page.remove id                                     {"op":"page.remove","id":"p2"}   ("home" cannot be removed)
  root       page, node (swap the page skeleton)     {"op":"root","page":"home","node":{"id":"s1","t":"NavigationSplitView","c":[{"id":"s1s","t":"Sidebar","c":[]},{"id":"s1d","t":"Detail","c":[<the old NavigationStack>]}]}}
Where a tap goes (the designer's 点了去哪一页; works in 操作 / full-screen try):
  set in:b   id, in:"b", key:"on", to:{tap:{go:PAGE}} {"op":"set","id":"o5","in":"b","key":"on","to":{"tap":{"go":"p2"}}}   (rows with data keys — sidebar, segment, filter row — emit "select": give both tap and select)

Example:  nweb-pm adv doc patch CONVERSATION --ops - <<< '[{"op":"set","id":"n13","key":"text","to":"New text"}]'"""


def error_obj(e, ctx):
    err = {"code": e.code, "message": ctx.scrub(e.message) if ctx else e.message, "status": e.status}
    if e.field is not None:
        err["field"] = e.field
    for k, v in e.extra.items():
        err[k] = v
    return err


def doc_write(ctx, a, adv, body, method="PUT"):
    # A failed write also prints its JSON error on stdout (exit code unchanged), for callers that only read stdout.
    try:
        return with_check(ctx, a, adv, write(ctx, a, method, "/adv/%s/doc" % q(adv), body))
    except CliError as e:
        emit({"error": error_obj(e, ctx)}, False)
        raise


def cmd_adv_doc_patch(ctx, a):
    ops = read_json_arg(a.ops)
    if isinstance(ops, dict):
        ops = ops.get("ops")
    if not isinstance(ops, list) or not ops:
        raise usage("--ops must be a JSON list of ops (move / add / remove / set / note / replace / live.add / live.remove / page.add / page.set / page.remove / root)")
    adv = adv_of(a)
    base = a.base_rev
    if base is None:
        cur = get(ctx, "/adv/%s/doc" % q(adv), {}).get("doc")
        if not cur:
            raise usage("this conversation has no document yet: write one with adv doc put --base-rev 0")
        base = cur["rev"]
    body = {"baseRev": base, "ops": ops}
    if a.agent:
        body["agent"] = a.agent
    return doc_write(ctx, a, adv, body)


def cmd_sv_judgments(ctx, a):
    return get(ctx, "/sv/judgments", {"from": a.from_, "to": a.to})


def cmd_inbox_file(ctx, a):
    partial = None
    try:
        with tempfile.NamedTemporaryFile(dir=os.path.dirname(os.path.abspath(a.out)), delete=False) as f:
            partial = f.name
            _, headers, size = http_get_raw(ctx, "/inbox/%d/files/%d" % (a.seq, a.n), f)
        os.replace(partial, a.out)
        partial = None
    except OSError as e:
        raise CliError(EXIT_USAGE, "usage", "cannot write %s: %s" % (a.out, e.__class__.__name__))
    finally:
        if partial:
            os.unlink(partial)
    result = {"ok": True, "out": a.out, "size": size, "type": headers.get("content-type")}
    if (result["type"] or "").split(";", 1)[0].startswith("video/"):
        result["frames"] = video_frames(a.out)
        result["readFrames"] = "These six stills are an overview only. Inspect motion in the saved original with nweb-pm video frames ORIGINAL --start SECONDS --count 24. Open the time-labelled PNGs; remove private frames after reading."
    return result


def video_frames(path):
    """Six local stills across the clip, with no upload or original modification."""
    source = os.path.abspath(path)
    folder = None
    try:
        probe = subprocess.run(["ffprobe", "-v", "error", "-protocol_whitelist", "file,pipe", "-show_entries", "format=duration",
                                "-of", "json", source], capture_output=True, check=True, timeout=30)
        duration = float(json.loads(probe.stdout)["format"]["duration"])
        if not math.isfinite(duration) or duration <= 0:
            raise ValueError("invalid duration")
        folder = tempfile.mkdtemp(prefix="video-frames-", dir=os.path.dirname(source))
        frames = []
        for i in range(6):
            at = duration * (i + 0.5) / 6
            out = os.path.join(folder, "%02d.jpg" % (i + 1))
            subprocess.run(["ffmpeg", "-v", "error", "-nostdin", "-protocol_whitelist", "file,pipe", "-ss", str(at), "-i", source,
                            "-map", "0:v:0", "-frames:v", "1", "-vf", "scale=960:960:force_original_aspect_ratio=decrease", out],
                           capture_output=True, check=True, timeout=60)
            if not os.path.getsize(out):
                raise ValueError("empty frame")
            frames.append({"path": out, "requestedAtSeconds": round(at, 3)})
        return frames
    except (OSError, ValueError, KeyError, subprocess.SubprocessError):
        if folder:
            shutil.rmtree(folder)
        raise CliError(EXIT_REJECTED, "video_frames_failed", "Original video saved at %s; cannot read video frames. Check local ffmpeg/ffprobe and the video format." % source)


def cmd_video_frames(ctx, a):
    """Decode one bounded run of native frames, preserving the clip timeline."""
    if not math.isfinite(a.start) or a.start < 0 or not 1 <= a.count <= 24:
        raise usage("--start must be finite and nonnegative; --count must be 1..24")
    source = os.path.abspath(a.path)
    folder = None
    try:
        folder = tempfile.mkdtemp(prefix="video-frames-", dir=os.path.dirname(source))
        # showinfo after trim reports one timestamp per selected frame; no fps filter or duplication.
        run = subprocess.run(["ffmpeg", "-nostdin", "-hide_banner", "-nostats", "-loglevel", "info",
                              "-protocol_whitelist", "file,pipe", "-copyts", "-start_at_zero", "-ss", str(a.start),
                              "-i", source, "-map", "0:v:0", "-vf", "trim=end_frame=%d,showinfo=checksum=0" % a.count,
                              "-fps_mode", "passthrough", os.path.join(folder, "%02d.png")],
                             capture_output=True, check=True, timeout=60)
        # Use integer PTS and time base, not showinfo's rounded pts_time text.
        base = re.search(rb'Parsed_showinfo_[^\n]*config in time_base: (\d+)/(\d+)', run.stderr)
        pts = re.findall(rb'Parsed_showinfo_[^\n]*\bn:\s*\d+\s+pts:\s*(-?\d+)', run.stderr)
        files = sorted(os.listdir(folder))
        if not base or not files or not len(files) == len(pts) <= a.count:
            raise ValueError("no matching frames")
        frames = [{"path": os.path.join(folder, name), "atSeconds": int(t)*int(base[1])/int(base[2])}
                  for name, t in zip(files, pts)]
        return {"ok": True, "original": source, "frames": frames}
    except (OSError, ValueError, subprocess.SubprocessError):
        if folder:
            shutil.rmtree(folder)
        raise CliError(EXIT_REJECTED, "video_frames_failed", "No readable frames at that time; original unchanged.")


def http_get_raw(ctx, path, sink):
    delays = [1, 2, 4]
    attempt = 0
    while True:
        try:
            sink.seek(0)
            sink.truncate()
            return http_once(ctx, "GET", path, sink=sink)
        except NetError as e:
            if attempt >= len(delays):
                raise CliError(EXIT_NETWORK, "network_error" if e.status is None else "server_error",
                               ctx.scrub(str(e)), status=e.status)
            time.sleep(delays[attempt] * ctx.backoff_scale)
            attempt += 1


# ------------------------------------------------------------ vault drops (T-248)
# What looks like a secret in the Owner's own board words is held by the backend as a "vault drop" (GET /vault-drops,
# PM token only) instead of reaching the PM.  This is the Mac connector: each drop's values go into the shared vault
# on this Mac through `digitaq-vault write-note` (value on stdin only), the Owner gets one reply 已存好 with the entry
# name, then the drop is deleted on the backend (POST /vault-drops/<id>/done).  Values never reach stdout, logs,
# command arguments or the state file; the state file keeps only drop ids, entry ids and names (0600 directory).
# Runs at the start of every `inbox` command of the PM identity (the bridges poll those) and as `vault sync`.
VAULT_CLI = os.environ.get("NWEB_PM_VAULT_CLI") or "~/.local/bin/digitaq-vault"
VAULT_STATE_DIR = os.environ.get("NWEB_PM_VAULT_STATE") or os.path.join(os.path.expanduser("~"), ".local", "state", "nweb-pm")
VAULT_KIND = ((u"密码", ("password", "passwd", "pwd", "passphrase", u"密码", u"口令")),
              (u"令牌", ("token", "bearer", "authorization", "cookie", u"令牌", "auth")),
              (u"密钥", ("key", "secret", u"密钥", u"私钥", "sig", "signature", "credential", u"凭据", u"凭证")))


def _vault_kind(key):
    k = (key or "").lower()
    for word, keys in VAULT_KIND:
        if any(x in k for x in keys):
            return word
    return u"秘密"


def _vault_name(drop, n, total):
    when = datetime.fromtimestamp(drop.get("at", 0) / 1000.0).strftime("%m-%d %H:%M")
    head = drop.get("ticket") or u"看板"
    name = u"%s · 产品负责人看板发来的%s · %s" % (head, _vault_kind(drop["secrets"][n].get("key")), when)
    return name + (u" · %d" % (n + 1) if total > 1 else "")


def _vault_log(line):
    try:
        with open(os.path.join(VAULT_STATE_DIR, "vault-drop.log"), "a", encoding="utf-8") as f:
            f.write("%s %s\n" % (datetime.now().strftime("%Y-%m-%d %H:%M:%S"), line))
    except OSError:
        pass


def _vault_state(write=None):
    path = os.path.join(VAULT_STATE_DIR, "vault-drop.json")
    if write is None:
        try:
            with open(path, "r", encoding="utf-8") as f:
                return json.load(f)
        except (OSError, ValueError):
            return {}
    fd, tmp = tempfile.mkstemp(dir=VAULT_STATE_DIR, prefix=".vault-drop-")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(write, f, ensure_ascii=False)
    os.replace(tmp, path)


def _vault_write(name, value):
    """New secure note; the value goes on stdin only.  Returns the entry id or None."""
    try:
        r = subprocess.run([VAULT_CLI, "write-note", "--name", name], input=value, capture_output=True, text=True, timeout=120)
        out = json.loads(r.stdout or "{}")
    except (OSError, ValueError, subprocess.SubprocessError):
        return None
    if r.returncode != 0 or not isinstance(out, dict) or not isinstance(out.get("id"), str):
        return None
    return out["id"]


def _vault_reply(ctx, drop, names):
    text = u"已存好，放进了共享保险库：" + u"、".join(u"「%s」" % n for n in names) + u"。"
    body = {"opId": "vd-" + drop["id"].replace("-", "")[:32], "text": text}
    c = drop.get("ctx") or {}
    if drop.get("seq") and drop.get("source") in ("say", "say_edit") and not drop.get("conv"):
        body["replyTo"] = drop["seq"]
    elif c.get("kind") in ("ticket", "card", "idea", "project") and c.get("id"):
        body["ctx"] = {"kind": c["kind"], "id": c["id"]}
    http_once(ctx, "POST", "/say", body=body, timeout=20)


def vault_sync(ctx, quiet=True):
    """One pass over the pending drops.  Never raises when quiet (an inbox command must not fail because of it)."""
    summary = {"drops": 0, "stored": 0, "pending": 0}
    lock = None
    try:
        os.makedirs(VAULT_STATE_DIR, mode=0o700, exist_ok=True)
        import fcntl
        lock = open(os.path.join(VAULT_STATE_DIR, "vault-drop.lock"), "w")
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            summary["busy"] = True
            return summary
        try:
            _st, _h, payload = http_once(ctx, "GET", "/vault-drops", timeout=10)
            drops = json.loads(payload.decode("utf-8")).get("drops") or []
            del payload
        except CliError as e:
            if e.status == 404:   # backend without vault drops
                summary["unsupported"] = True
                return summary
            raise
        state = _vault_state()
        while drops:
            drop = drops.pop(0)
            summary["drops"] += 1
            did = drop.get("id")
            secrets = drop.pop("secrets", None) or []
            if not isinstance(did, str) or not re.match(r"^[0-9a-f-]{36}$", did) or not secrets:
                continue
            rec = state.setdefault(did, {"items": {}, "replied": False})
            names = [_vault_name(dict(drop, secrets=secrets), n, len(secrets)) for n in range(len(secrets))]
            for n, sec in enumerate(secrets):
                if str(n) in rec["items"]:
                    continue
                item = _vault_write(names[n], sec.get("value") or "")
                if not item:
                    break
                rec["items"][str(n)] = {"id": item, "name": names[n]}
                _vault_state(state)
                _vault_log("drop=%s n=%d stored item=%s" % (did, n, item))
            secrets = sec = None
            if len(rec["items"]) < len(names):
                summary["pending"] += 1
                _vault_log("drop=%s vault write failed, kept for the next pass" % did)
                continue
            if not rec["replied"]:
                _vault_reply(ctx, drop, names)
                rec["replied"] = True
                _vault_state(state)
            http_once(ctx, "POST", "/vault-drops/%s/done" % did, body={}, timeout=20)
            _vault_log("drop=%s source=%s done items=%s" % (did, drop.get("source"), ",".join(i["id"] for i in rec["items"].values())))
            state.pop(did, None)
            _vault_state(state)
            summary["stored"] += 1
        return summary
    except (CliError, NetError, OSError, ValueError, KeyError, TypeError, AttributeError) as e:
        _vault_log("pass failed: %s" % e.__class__.__name__)
        if not quiet:
            raise CliError(EXIT_NETWORK, "vault_sync_failed", "vault sync failed (%s); pending drops stay on the board" % e.__class__.__name__)
        summary["failed"] = True
        return summary
    finally:
        if lock:
            lock.close()


def cmd_vault_sync(ctx, a):
    return vault_sync(ctx, quiet=False)


# ----------------------------------------------------------------- parser

CHECKLIST_HELP = """Tick boxes on cards (T-144). A card with numbered steps (try.steps) or Markdown "- [ ]" lines in todo / see.text / more
has a checklist: [{n, id, text, checked}] (n = number shown to the Owner, text = the step as written; "do -> expect" for steps).
Ticks are only the Owner's own marks: they never pass or reject the card (the T-103 reply rules are unchanged).
What he had ticked when he answered is in the inbox item, as {total, checked: [{n, id, text}], unchecked: [{n, id, text}]}:
  kind say (his chat message on a card)  -> say.checklist
  kind card_hold (the same message held the card) -> hold.checklist
  kind card_reply (pass / pick / reject) -> reply.checklist
  absent: the card has no checklist. "unchecked" is what he did not tick: read it as the parts he may be talking about when he writes
  that something did not work. card show <id> also returns checklist with the live ticks."""


class Parser(argparse.ArgumentParser):
    def error(self, message):
        if message.startswith("unrecognized arguments:"):
            # never echo values (a mistaken --token <secret> must not reach any output)
            flags = [w for w in message.split(":", 1)[1].split() if w.startswith("-")]
            message = "unrecognized arguments: " + " ".join(flags) + " (values not shown)"
        raise usage(message)

    def exit(self, status=0, message=None):
        if status == 0:
            if message:
                sys.stdout.write(message)
            raise SystemExit(0)
        raise usage((message or "").strip())


def add_activity(parent, leaf):
    """Dots / progress / steps commands (shown in the Owner's chat; no push, no unread)."""
    yg = parent.add_parser("typing", help="'PM is working' dots on an inbox item").add_subparsers(dest="sub", metavar="SUBCOMMAND", parser_class=Parser)
    for name in ("on", "off"):
        p = leaf(yg, name, cmd_typing)
        p.add_argument("seq", type=int)
        if name == "on":
            p.add_argument("--ttl", type=int, help="seconds until the dots expire unless renewed (5-180, default 90)")
    pr = parent.add_parser("progress", help="progress sentences of an inbox item").add_subparsers(dest="sub", metavar="SUBCOMMAND", parser_class=Parser)
    p = leaf(pr, "add", cmd_progress_add)
    p.add_argument("seq", type=int)
    addtext(p, "text")
    add_json_op(p)
    p = leaf(pr, "end", cmd_progress_end)
    p.add_argument("seq", type=int)
    p.add_argument("--state", choices=["completed", "failed"], required=True)
    add_json_op(p, json_=False)
    p = leaf(pr, "show", cmd_progress_show)
    p.add_argument("seq", type=int)
    sg = parent.add_parser("step", help="steps the PM ran for an inbox item").add_subparsers(dest="sub", metavar="SUBCOMMAND", parser_class=Parser)
    p = leaf(sg, "add", cmd_step_add, description="Add or update (same --id) one step. Long command / output: --command-file / --output-file or --json.")
    p.add_argument("seq", type=int)
    p.add_argument("--id")
    p.add_argument("--label")
    p.add_argument("--tool")
    p.add_argument("--state", choices=["running", "done", "error"])
    addtext(p, "command")
    addtext(p, "output")
    p.add_argument("--error")
    p.add_argument("--duration-ms", type=int)
    add_json_op(p)


def build_parser():
    root = Parser(prog="nweb-pm", description="NWEB collaboration PM command line (docs/30 section 4). "
                                              "Global flag: --pretty (indented JSON). "
                                              "挂起产品负责人亲口叫停的卡：理由第一句写「产品负责人令：……」，例 hermes -p ops kanban --board default block <卡号> "
                                              "\"产品负责人令：<他哪天几点说了什么>；由<谁>接手，团队不要动\"；这样挂起的卡所有自动程序都不放回、不叫醒、不升级，"
                                              "只有人工 team-card 放回或 kanban unblock 才动（t_bf7384d7）。")
    sub = root.add_subparsers(dest="cmd", metavar="COMMAND", parser_class=Parser)

    def leaf(parent, name, func, **kw):
        p = parent.add_parser(name, **kw)
        p.set_defaults(func=func)
        return p

    leaf(sub, "me", cmd_me)
    p = leaf(sub, "board", cmd_board)
    p.add_argument("--project")
    p.add_argument("--channel")
    p = leaf(sub, "feed", cmd_feed, help="activity log, newest first (read only)")
    p.add_argument("--project")
    p.add_argument("--ticket")
    p.add_argument("--before", type=int, help="event id: only older events (the 'next' of the previous page)")
    p.add_argument("--limit", type=int)
    p = leaf(sub, "wish", cmd_wish, help="T-350: one-line progress of wishes; --text: classify/dedupe/track only (read only)")
    p.add_argument("id", nargs="?")
    p.add_argument("--project")
    p.add_argument("--state", choices=["open", "done", "all"])
    p.add_argument("--text")
    leaf(sub, "export", cmd_export)
    p = leaf(sub, "import", cmd_import)
    p.add_argument("--dry-run", action="store_true")
    add_json_op(p)

    # project
    pg = sub.add_parser("project").add_subparsers(dest="sub", metavar="SUBCOMMAND", parser_class=Parser)
    leaf(pg, "list", cmd_project_list)
    p = leaf(pg, "add", cmd_project_add)
    p.add_argument("id")
    p.add_argument("--name")
    p.add_argument("--note")
    p.add_argument("--sort", type=int)
    add_json_op(p)
    p = leaf(pg, "set", cmd_project_set)
    p.add_argument("id")
    p.add_argument("--name")
    p.add_argument("--note")
    p.add_argument("--sort", type=int)
    p.add_argument("--archive", action="store_true")
    p.add_argument("--unarchive", action="store_true")
    p.add_argument("--conv")
    add_json_op(p)

    # ticket
    tg = sub.add_parser("ticket").add_subparsers(dest="sub", metavar="SUBCOMMAND", parser_class=Parser)
    p = leaf(tg, "list", cmd_ticket_list)
    p.add_argument("--project")
    p.add_argument("--state", choices=["queue", "run", "done", "dropped"])
    p.add_argument("--column")
    p.add_argument("--step")
    p.add_argument("-q", dest="q")
    p.add_argument("--limit", type=int)
    p = leaf(tg, "show", cmd_ticket_show)
    p.add_argument("id")
    p = leaf(tg, "shot-plan", cmd_ticket_shot_plan, help="t_cbbe609c: shots the delivery gate will need (read only, same function as the gate)")
    p.add_argument("id")
    p.add_argument("--text", action="append", help="extra text from the acceptance card (repeatable)")
    p.add_argument("--card", help="owner card id, read like the gate does")
    p = leaf(tg, "new", cmd_ticket_new)
    p.add_argument('--separate-ok', metavar='理由', help='同一界面仍需单独建单的理由，记入创建事件')
    add_ticket_new_args(p)
    p.add_argument("--release", dest="set_release", metavar="X.Y.Z", help="收单随哪一版（与 --later 二选一必填）")
    p.add_argument("--later", metavar="等什么", help="暂不排版本，写等什么（写进 nextNote，前缀「之后：」）")
    add_json_op(p)
    p = leaf(tg, "set", cmd_ticket_set)
    p.add_argument("id")
    p.add_argument("--system", action="store_true", help="log the change as a system action (used by the lane sync)")
    p.add_argument("--title")
    p.add_argument("--type")
    p.add_argument("--project")
    addtext(p, "got")
    p.add_argument("--add-said", action="append")
    p.add_argument("--add-added", action="append")
    p.add_argument("--next")
    p.add_argument("--no-next", action="store_true")
    p.add_argument("--goal", help="group the ticket under a goal name (<= 40 chars); the board shows one progress row per goal")
    p.add_argument("--no-goal", action="store_true")
    p.add_argument("--app-build", action=argparse.BooleanOptionalAction, help="this ticket ships an App build (its release reads web + App build)")
    add_place_args(p)
    p.add_argument("--waiting-on", choices=["owner", "pm", "dev", "ops", "review", "ticket", "external"])
    p.add_argument("--waiting-note")
    p.add_argument("--depends", action="append")
    p.add_argument("--no-depends", action="store_true")
    p.add_argument("--state", choices=["queue", "run", "dropped"])
    p.add_argument("--from-inbox", action="append", type=int, metavar="SEQ",
                   help="verify the source from his own inbox item whose result points at this ticket (or one of its cards); "
                        "on success the source becomes owner and the said words come from that item")
    p.add_argument("--if-rev", type=int)
    add_ask_args(p)
    p.add_argument("--ask-done", type=int, metavar="N", help="mark ask N done; needs --ask-note[-file] = what came of it")
    p.add_argument("--ask-drop", type=int, metavar="N", help="mark ask N not done; needs --ask-note[-file] = why (settled asks are not reopened: drop and add a new one)")
    addtext(p, "ask-note", help="result (with --ask-done) or reason (with --ask-drop), one sentence <= 200 chars")
    addtext(p, "result", help="the ticket's one-sentence result: what was achieved, where to see it (<= 200 chars); "
                              "required before step --close or card issue --kind close; can be rewritten, not cleared")
    add_json_op(p)
    p = leaf(tg, "release", cmd_ticket_release)
    p.add_argument("id")
    p.add_argument("--set", dest="set_version", required=True, metavar="X.Y.Z")
    p.add_argument("--from", dest="from_version", metavar="X.Y.Z")
    p.add_argument("--resolve", choices=["done", "refused"])
    p.add_argument("--note-file", metavar="FILE")
    p.add_argument("--suggest", metavar="X.Y.Z")
    p.add_argument("--reason-file", metavar="FILE")
    p = leaf(tg, "workload", cmd_ticket_workload)
    p.add_argument("id")
    p.add_argument("--size", choices=["s", "m", "l"], required=True)
    p.add_argument("--text", required=True)
    p.add_argument("--done", type=int, required=True)
    p.add_argument("--total", type=int, required=True)
    p.add_argument("--stuck")
    p = leaf(tg, "track", cmd_ticket_track)
    p.add_argument("id")
    p.add_argument("--lane", choices=["fast", "standard"], required=True)
    p.add_argument("--why", required=True, help="one sentence: why this lane")
    p.add_argument("--by", choices=["proto", "pm"], default="proto")
    p = leaf(tg, "step", cmd_ticket_step)
    p.add_argument("id")
    p.add_argument("--done", nargs="?", const="", default=None, metavar="KEY")
    p.add_argument("--by", choices=["pm", "dev", "ops", "review", "owner"])
    addtext(p, "summary")
    p.add_argument("--to")
    p.add_argument("--skip")
    p.add_argument("--unskip")
    p.add_argument("--close", action="store_true")
    p.add_argument("--system", action="store_true", help="log the move as a system action (used by the lane sync)")
    add_json_op(p)
    p = leaf(tg, "steps", cmd_ticket_steps)
    p.add_argument("id")
    add_json_op(p)
    p = leaf(tg, "reach", cmd_ticket_reach)
    p.add_argument("id")
    p.add_argument("channel")
    p.add_argument("--state", choices=["on", "partial", "off"])
    p.add_argument("--version")
    p.add_argument("--look-text")
    p.add_argument("--path", action="append")
    add_link_args(p, hash_=True)
    p.add_argument("--label")
    p.add_argument("--howto", action="append", metavar="DO::EXPECT")
    p.add_argument("--lock")
    add_json_op(p)
    p = leaf(tg, "lane", cmd_ticket_lane)
    p.add_argument("id")
    p.add_argument("lane")
    p.add_argument("--kind", choices=["hermes", "claude", "ops", "other"])
    p.add_argument("--title")
    p.add_argument("--state", choices=["todo", "doing", "review", "done", "blocked", "dropped"])
    p.add_argument("--ref")
    p.add_argument("--assignee")
    p.add_argument("--note")
    p.add_argument("--deliverable")
    add_json_op(p)
    p = leaf(tg, "lane-activity", cmd_ticket_lane_activity)
    p.add_argument("id")
    p.add_argument("lane")
    add_json_op(p)
    p = leaf(tg, "lane-rm", cmd_ticket_lane_rm)
    p.add_argument("id")
    p.add_argument("lane")
    add_json_op(p, json_=False)

    # card
    cg = sub.add_parser("card").add_subparsers(dest="sub", metavar="SUBCOMMAND", parser_class=Parser)
    p = leaf(cg, "list", cmd_card_list)
    p.add_argument("--state", choices=["pending", "answered", "withdrawn"])
    p.add_argument("--ticket")
    p = leaf(cg, "show", cmd_card_show, description=CHECKLIST_HELP, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("id")
    p = leaf(cg, "check", cmd_card_check, help="t_887e8d49: precheck a card draft with the image/text gate, internal ids and option notes (read only)")
    p.add_argument("--json", required=True, help="card draft (the same JSON card issue --json takes)")
    p.add_argument("--misblock", metavar=u"程序误拦：原因", help=u"rehearse a multi-ask or card-where override without logging")
    p.add_argument("--cu-tried", metavar="TEXT", help=u"rehearse a Computer Use receipt (T-480)")
    p = leaf(cg, "issue", cmd_card_issue)
    p.add_argument("--wording-ok", metavar="理由", help="保留旧词的理由（记入日志）")
    p.add_argument("--ticket")
    p.add_argument("--kind", choices=["plan", "proto", "canary", "dev", "release", "close", "unblock"])
    add_card_content_args(p)
    p.add_argument("--silent", action="store_true",
                   help="send notify=silent: no push notification to the Owner for this card "
                        "(without it: notify=default, the backend pushes, merged into one per window)")
    p.add_argument("--no-advance", action="store_true",
                   help="do not auto-advance the ticket's step (advance=false)")
    p.add_argument("--walkthrough", metavar="TASK_ID",
                   help="trial gate (t_4b677ddf): the finished, passed walkthrough card (Hermes task id) for this version; "
                        "required for kind proto, and kind canary unless --try-none")
    p.add_argument("--ux-accept", metavar="TASK_ID",
                   help="ux gate (t_2dc46fe1): the finished third-party UX acceptance card (Hermes task id, title has 体验验收, "
                        "handback first line 第三方用户体验验收：通过, or not passed with every unresolved item listed via --ux-open); "
                        "required for kind proto/plan/release on new-interface tickets")
    p.add_argument("--ux-open", action="append", metavar="TEXT",
                   help="ux gate (t_e5f2cd45): one unresolved item from the UX acceptance handback, in plain words (repeat, "
                        "one per item); with --ux-open-by puts a 还没改好的 section on the card so a not-passed handback can still issue")
    p.add_argument("--ux-open-by", metavar="TIME", help="with --ux-open: when the unresolved items will be fixed, e.g. 00:35 or 12-01 12:00")
    p.add_argument("--partial", action="store_true",
                   help="先看部分 (t_fcf404dc): send the parts that passed even though the walkthrough did not pass; "
                        "needs --partial-issue (repeat; what the walkthrough found) and --partial-by (when the rest is done); "
                        "no clickable prototype entry (--link-*, --path, --step refused), only text, report and screenshots")
    p.add_argument("--partial-issue", action="append", metavar="TEXT", help="with --partial: one problem the walkthrough found")
    p.add_argument("--partial-by", metavar="TIME", help="with --partial: when the full version will be sent, e.g. 18:30 or 12-01 12:00")
    p.add_argument("--direction-ok", metavar="TEXT",
                   help="the Owner decided something on this ticket after this version started: say what you checked "
                        "(this version still matches his latest word) to send anyway")
    p.add_argument("--lane", metavar="LANE|TASK_ID",
                   help="the lane that built this version (default: the most recently finished hermes lane)")
    p.add_argument("--separate-ok", metavar="TEXT",
                   help="close card: send separately despite a pending card for the same product (say why)")
    add_ask_gate_args(p)
    add_json_op(p)
    p = leaf(cg, "revise", cmd_card_revise)
    p.add_argument("--notice", action="store_true", help="requires Owner action or awareness: notify immediately")
    p.add_argument("id")
    add_card_content_args(p)
    add_ask_gate_args(p)
    add_json_op(p)
    p = leaf(cg, "withdraw", cmd_card_withdraw)
    p.add_argument("id")
    addtext(p, "reason")
    add_json_op(p)

    p = leaf(cg, "settle", cmd_card_settle)
    p.add_argument("id")
    sg = p.add_mutually_exclusive_group(required=True)
    sg.add_argument("--reopen", action="store_true",
                    help="send the held card back to the Owner to look again (state pending, ticket waiting on him); not a pass, not a reject")
    sg.add_argument("--pass", dest="ok", action="store_true",
                    help="the Owner passed the card: sends ok=true")
    sg.add_argument("--reject", dest="ok", action="store_false",
                    help="anything but a pass (returned / lacks / stuck / neither ...): sends ok=false")
    p.add_argument("--choice", help="choice card: the option key the Owner chose")
    p.add_argument("--pick", action="append", metavar="KEY=yes|no",
                   help="yes-no card: the Owner's answer for one line (repeat for every line)")
    p.set_defaults(ok=None)
    add_json_op(p, json_=False)

    # msg / say
    mg = sub.add_parser("msg").add_subparsers(dest="sub", metavar="SUBCOMMAND", parser_class=Parser)
    p = leaf(mg, "post", cmd_msg_post)
    add_no_card_ok(p)
    p.add_argument("--notice", action="store_true", help="requires Owner action or awareness: notify immediately")
    p.add_argument("--kind", choices=["intake", "start", "ready", "integ", "info"])
    p.add_argument("--ticket")
    p.add_argument("--project")
    addtext(p, "text")
    p.add_argument("--no-advance", action="store_true")
    add_json_op(p)
    p = leaf(mg, "retract", cmd_msg_retract)
    p.add_argument("id")
    add_json_op(p, json_=False)
    p = leaf(sub, "say", cmd_say)
    add_no_card_ok(p)
    p.add_argument("--notice", action="store_true", help="requires Owner action or awareness: notify immediately")
    addtext(p, "text")
    p.add_argument("--restate", action="store_true", default=None, help="mark this reply as a restatement of the Owner's request")
    p.add_argument("--reply-to", type=int)
    grp = p.add_mutually_exclusive_group()
    grp.add_argument("--ticket")
    grp.add_argument("--card")
    grp.add_argument("--idea")
    grp.add_argument("--project")
    add_json_op(p)

    # idea
    ig = sub.add_parser("idea").add_subparsers(dest="sub", metavar="SUBCOMMAND", parser_class=Parser)
    p = leaf(ig, "list", cmd_idea_list)
    p.add_argument("--state", choices=["raw", "open", "talking", "asked", "converted", "dropped"])
    p = leaf(ig, "show", cmd_idea_show)
    p.add_argument("id")
    p = leaf(ig, "add", cmd_idea_add)
    p.add_argument("--title")
    addtext(p, "text")
    p.add_argument("--said", action="append")
    p.add_argument("--project")
    p.add_argument("--from-inbox", type=int)
    add_json_op(p)
    p = leaf(ig, "set", cmd_idea_set)
    p.add_argument("id")
    p.add_argument("--title")
    addtext(p, "text")
    p.add_argument("--project")
    p.add_argument("--no-project", action="store_true")
    p.add_argument("--state", choices=["open", "talking", "dropped"])
    add_json_op(p)
    p = leaf(ig, "return", cmd_idea_return)
    p.add_argument("ticket")
    p.add_argument("--note")
    add_json_op(p)
    p = leaf(ig, "convert", cmd_idea_convert)
    p.add_argument("id")
    add_ticket_new_args(p)
    add_json_op(p)

    # file / channel
    fg = sub.add_parser("file").add_subparsers(dest="sub", metavar="SUBCOMMAND", parser_class=Parser)
    p = leaf(fg, "put", cmd_file_put)
    p.add_argument("path")
    p.add_argument('--pair', nargs=2, metavar=('BEFORE_PNG', 'AFTER_PNG'))
    p.add_argument('--revisions', nargs=2, metavar=('BEFORE_REV', 'AFTER_REV'), help=REVISIONS_HELP)
    p.add_argument('--circle', action='append', metavar='X,Y,W,H',
                   help=u"t_25034c45: circle the place to look at (original pixels; repeatable); uploads a circled copy, "
                        u"the original stays. " + PAIR_CIRCLE_HELP)
    add_json_op(p, json_=False)
    chg = sub.add_parser("channel").add_subparsers(dest="sub", metavar="SUBCOMMAND", parser_class=Parser)
    leaf(chg, "list", cmd_channel_list)
    p = leaf(chg, "set", cmd_channel_set)
    p.add_argument("key")
    p.add_argument("--name")
    p.add_argument("--what")
    p.add_argument("--base")
    p.add_argument("--addr", action="append")
    p.add_argument("--note")
    p.add_argument("--no-note", action="store_true")
    p.add_argument("--empty")
    add_json_op(p)

    # inbox
    ng = sub.add_parser("inbox", description=CHECKLIST_HELP, formatter_class=argparse.RawDescriptionHelpFormatter).add_subparsers(dest="sub", metavar="SUBCOMMAND", parser_class=Parser)
    p = leaf(ng, "list", cmd_inbox_list)
    p.add_argument("--state", choices=["new", "taken", "done", "all"])
    p.add_argument("--after", type=int)
    p.add_argument("--before", type=int)
    p.add_argument("--limit", type=int)
    p.add_argument("--conv", choices=["pm", "supervisor", "advisor"], help="conversation (default pm)")
    p = leaf(ng, "show", cmd_inbox_show)
    p.add_argument("seq", type=int)
    p = leaf(ng, "wait", cmd_inbox_wait)
    p.add_argument("--take", action="store_true")
    p.add_argument("--timeout", type=float, default=0)
    p.add_argument("--limit", type=int)
    p.add_argument("--lease", type=int)
    p.add_argument("--conv", choices=["pm", "supervisor", "advisor"], help="conversation (default pm)")
    p = leaf(ng, "take", cmd_inbox_take)
    p.add_argument("--limit", type=int)
    p.add_argument("--lease", type=int)
    p.add_argument("--conv", choices=["pm", "supervisor", "advisor"], help="conversation (default pm)")
    p = leaf(ng, "ack", cmd_inbox_ack, description="Mark items handled. For what he said (kind say) also give where it went: "
                 "--ticket/--idea/--card/--msg (existing numbers) and/or --note (one sentence <= 200 chars, e.g. answered); "
                 "the Owner sees it under his message.")
    p.add_argument("seqs", nargs="+", type=int, metavar="SEQ")
    p.add_argument("--ticket", action="append")
    p.add_argument("--idea", action="append")
    p.add_argument("--card", action="append")
    p.add_argument("--msg", action="append")
    addtext(p, "note")
    p = leaf(ng, "release", cmd_inbox_release)
    p.add_argument("seqs", nargs="+", type=int, metavar="SEQ")
    p = leaf(ng, "joined", cmd_inbox_joined, description="Bridge only: this say was steered into the run the PM is already working on "
                 "(the Owner's receipt shows joined until the ack).")
    p.add_argument("seq", type=int)
    p.add_argument("--run", metavar="RUN")
    p.add_argument("--op", metavar="KEY", help="fixed opId (8-64 chars) so retries do not apply twice")
    p = leaf(ng, "reopen", cmd_inbox_reopen)
    p.add_argument("seq", type=int)
    p = leaf(ng, "file", cmd_inbox_file)
    p.add_argument("seq", type=int)
    p.add_argument("n", type=int)
    p.add_argument("--out", required=True)

    video = sub.add_parser("video", help="inspect a saved original offline").add_subparsers(dest="sub", parser_class=Parser)
    p = leaf(video, "frames", cmd_video_frames, description="Decode consecutive full-resolution PNGs from a saved original.")
    p.add_argument("path", metavar="ORIGINAL")
    p.add_argument("--start", required=True, type=float, metavar="SECONDS")
    p.add_argument("--count", default=12, type=int, help="maximum consecutive source frames (1..24; default 12)")

    add_activity(sub, leaf)

    # vault drops (T-248): normally run by the inbox commands; this runs one pass by hand
    vtg = sub.add_parser("vault", help="secrets from the Owner's board words -> shared vault (T-248)").add_subparsers(dest="sub", metavar="SUBCOMMAND", parser_class=Parser)
    leaf(vtg, "sync", cmd_vault_sync, description="Store pending vault drops in the shared vault, tell the Owner, delete the drops.")

    # Supervisor (T-095): its own token (NWEB_PM_SV_TOKEN_FILE); activity commands have the PM's shape
    vg = sub.add_parser("sv", help="speak and work as the Supervisor").add_subparsers(dest="svsub", metavar="SUBCOMMAND", parser_class=Parser)
    p = leaf(vg, "say", cmd_sv_say, description="Send a Supervisor message. Chinese text: --text-file. judgment needs 2-4 --option key=label (first = recommended).")
    add_no_card_ok(p)
    p.add_argument("--kind", choices=["reply", "ask", "judgment", "progress"], required=True)
    addtext(p, "text")
    p.add_argument("--option", action="append", metavar="KEY=LABEL", help="judgment only, 2-4 times, label <= 20 chars")
    p.add_argument("--topic")
    p.add_argument("--ticket")
    p.add_argument("--bounce", type=int)
    p.add_argument("--link", help="ask only: C-/T- number of the card to open")
    p.add_argument("--ref", action="append", help="related C-/T- number (repeatable)")
    p.add_argument("--reply-to", type=int, metavar="SEQ", help="inbox item this answers (clears the dots)")
    p.add_argument("--restate", action="store_true", default=None, help="mark this reply as a restatement of the Owner's request (reply only)")
    add_json_op(p)
    p = leaf(vg, "judgments", cmd_sv_judgments, description="Judgment messages with their answer state (time range).")
    p.add_argument("--from", dest="from_", metavar="ISO")
    p.add_argument("--to", metavar="ISO")
    bg = sub.add_parser("brand", help="brand table of a ticket (T-371): get / seed / set / img; --adv writes with the advisor token").add_subparsers(dest="sub", metavar="SUBCOMMAND", parser_class=Parser)
    def brand_leaf(name, fn, **kw):
        p = leaf(bg, name, fn, **kw)
        p.add_argument("ticket", metavar="TICKET")
        p.add_argument("--adv", action="store_true", help="use the advisor token (default: the PM token)")
        return p
    brand_leaf("get", cmd_brand_get, description="Read the table: {doc: {rev, ticket, product, rows, images, by, at}}; no table = error brand_not_found.")
    p = brand_leaf("seed", cmd_brand_seed, description="Create the table (16 fixed rows) at rev 1. --file: JSON list of {key, label, current, suggest, reason}.")
    p.add_argument("--product")
    p.add_argument("--file", metavar="FILE", help="rows JSON; '-' = stdin")
    p = brand_leaf("set", cmd_brand_set, description="Write one field of one row: key (family ...), field (label current suggest reason decision decided), value. Behind the server = exit 2 with error.doc.")
    p.add_argument("key")
    p.add_argument("field", choices=["label", "current", "suggest", "reason", "decision", "decided", "pick"])
    p.add_argument("value")
    p.add_argument("--base-rev", type=int, help="the rev you read; default: the current rev")
    p = brand_leaf("img", cmd_brand_img, description="Add a picture (an uploaded file id) to the table, optionally tied to a row.")
    p.add_argument("fileid", metavar="FILEID")
    p.add_argument("--caption")
    p.add_argument("--row", metavar="KEY")
    p.add_argument("--base-rev", type=int)
    ad = sub.add_parser("adv", help="speak as an advisor / polishing conversation (T-120); prototype designer: adv new / patch / shots / check",
                        formatter_class=argparse.RawDescriptionHelpFormatter, description=ADV_HELP).add_subparsers(dest="advsub", metavar="SUBCOMMAND", parser_class=Parser)
    p = leaf(ad, "say", cmd_adv_say, description="Answer in an advisor conversation. Buttons by key: hand (needs --summary), more, prev, arch, cont (advisor; needs --summary; only while advCont.projects is set), planok (a polishing conversation that came from cont).")
    p.add_argument("--adv", required=True, help="advisor conversation id")
    addtext(p, "text")
    p.add_argument("--button", action="append", choices=["hand", "more", "prev", "arch", "cont", "planok"])
    p.add_argument("--summary", help="the conclusion behind the hand or cont button")
    p.add_argument("--branch")
    p.add_argument("--preview-url")
    p.add_argument("--reply-to", type=int, metavar="SEQ")
    p.add_argument("--option", action="append", metavar="KEY=LABEL[=on]", help="tappable option (T-183); a tap comes back as inbox kind pick")
    p.add_argument("--silent", action="store_true", help="no push for this message")
    add_json_op(p)
    p = leaf(ad, "meta", cmd_adv_meta, description="Report the sandbox of a conversation: branch and preview address.")
    p.add_argument("--adv", required=True)
    p.add_argument("--branch")
    p.add_argument("--preview-url")
    add_json_op(p)
    leaf(ad, "list", cmd_adv_list, description="All advisor / polishing conversations with state.")
    p = leaf(ad, "new", cmd_adv_new, description="New prototype (a polishing conversation without a ticket). Answer: {id, title, from}. "
             "Example: nweb-pm adv new --from 看板首页 --title 看板首页改版   (--from blank = empty page)")
    p.add_argument("--from", dest="src", default="blank", metavar="PAGE|blank", help="an existing page by name (the list the designer offers, e.g. 看板首页) or blank (default)")
    p.add_argument("--title", required=True)
    p = leaf(ad, "commands", cmd_adv_commands, description="Report the slash commands of the advisor conversations (replaces the list; T-183).")
    p.add_argument("--command", action="append", metavar="NAME[ ARGS]=DESCRIPTION")
    dg = ad.add_parser("doc", help="the prototype document (canvas) of a polishing conversation (T-163)").add_subparsers(dest="docsub", metavar="SUBCOMMAND", parser_class=Parser)
    def adv_arg(p):
        p.add_argument("adv_pos", nargs="?", metavar="CONVERSATION", help="the polishing conversation (or --adv)")
        p.add_argument("--adv")

    def wait_arg(p):
        p.add_argument("--wait-check", dest="wait_check", action="store_true", default=True,
                       help="(default) wait up to 60 s for the checks of the new rev and return the warning list as check")
        p.add_argument("--no-wait-check", dest="wait_check", action="store_false", help="return at once (check = structural only)")
        p.add_argument("--agent", help="name of the writing agent, kept on the document (default: the token label)")
    p = leaf(dg, "get", cmd_adv_doc_get, description="Read the document: {doc: {rev, by, agent, root, notes, live, ...}} or {doc: null}.")
    adv_arg(p)
    p = leaf(dg, "put", cmd_adv_doc_put, description="Replace the whole tree (live kept unless the file has live). Behind the server (rev moved on) = exit 2 with error.doc: read again and redo. "
             "A Kit id outside the catalog = exit 2, error.code not_in_kit, nothing written.")
    adv_arg(p)
    p.add_argument("--file", required=True, metavar="FILE", help="document JSON with root (and notes, live, title); '-' = stdin")
    p.add_argument("--base-rev", type=int, help="the rev you read (0 for the first version); default: the file's rev")
    wait_arg(p)
    add_json_op(p, json_=False)
    p = leaf(dg, "patch", cmd_adv_doc_patch, formatter_class=argparse.RawDescriptionHelpFormatter, description=PATCH_HELP)
    adv_arg(p)
    p.add_argument("--ops", required=True, metavar="FILE", help="JSON list of ops; '-' = stdin")
    p.add_argument("--base-rev", type=int, help="default: the current rev")
    wait_arg(p)
    add_json_op(p, json_=False)
    p = leaf(dg, "check", cmd_adv_doc_check, description="Only the warning list of the current rev: {check: {warnings: [{nodeId, tier, rule, kind, message, severity}], rev, ranAt, done}}.")
    adv_arg(p)
    p.add_argument("--wait", type=int, default=60, metavar="SECONDS", help="wait for the render checks of the current rev (0-60, default 60)")
    p = leaf(dg, "plan", cmd_adv_doc_plan, description="The latest plan from the designer's submit: {plan: {n, rev, state: building|ready|failed|nochange|decided|returned, items: [{key, name, dims, images: {light, dark: {pair, before, after}}}], components: [{id, name, count}], accept: [{id, text, checked}], picks, reasons, card, pack}}.")
    adv_arg(p)
    p = leaf(dg, "shots", cmd_adv_doc_shots, description="Pictures of the current rev, five tiers x light/dark, saved on this machine: {shots: [{tier, theme, path}], paths: [...], warnings, rev}.")
    adv_arg(p)
    p.add_argument("--tiers", default="all", help="all, or comma list of narrow,medium,wide,short,rail")
    p.add_argument("--themes", default="all", help="all, or comma list of light,dark")
    p.add_argument("--out", metavar="DIR", help="where to save the pictures (default ~/.local/state/nweb-pm/adv-shots/<conversation>/<rev>/); the answer lists these local paths as paths")
    # the same three under `adv` itself: adv patch / adv shots / adv check
    p = leaf(ad, "patch", cmd_adv_doc_patch, formatter_class=argparse.RawDescriptionHelpFormatter, description=PATCH_HELP)
    adv_arg(p)
    p.add_argument("--ops", required=True, metavar="FILE", help="JSON list of ops; '-' = stdin")
    p.add_argument("--base-rev", type=int, help="default: the current rev")
    wait_arg(p)
    add_json_op(p, json_=False)
    p = leaf(ad, "check", cmd_adv_doc_check, description="Run the checks on the current rev and return the warning list, the same list the designer shows: {check: {warnings: [{nodeId, tier, rule, kind, message, severity}], rev, ranAt, done}}.")
    adv_arg(p)
    p.add_argument("--wait", type=int, default=60, metavar="SECONDS", help="wait for the render checks of the current rev (0-60, default 60)")
    p = leaf(ad, "shots", cmd_adv_doc_shots, description="Pictures of the current rev, five tiers x light/dark, saved on this machine: {shots: [{tier, theme, path}], paths: [...], warnings, rev}. "
             "Example: nweb-pm adv shots ADV_ID --tiers narrow,wide --themes light")
    adv_arg(p)
    p.add_argument("--tiers", default="all", help="all, or comma list of narrow,medium,wide,short,rail")
    p.add_argument("--themes", default="all", help="all, or comma list of light,dark")
    p.add_argument("--out", metavar="DIR", help="where to save the pictures (default ~/.local/state/nweb-pm/adv-shots/<conversation>/<rev>/)")
    add_activity(vg.add_parser("activity", help="dots / progress / steps for a Supervisor inbox item").add_subparsers(dest="svact", metavar="SUBCOMMAND", parser_class=Parser), leaf)
    return root


# ------------------------------------------------------------------- main

def emit(obj, pretty, stream=None):
    stream = stream or sys.stdout
    if pretty:
        text = json.dumps(obj, ensure_ascii=False, indent=2)
    else:
        text = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
    try:
        stream.write(text + "\n")
        stream.flush()
    except BrokenPipeError:
        pass


def emit_error(e, pretty, ctx=None):
    emit({"error": error_obj(e, ctx)}, pretty, sys.stderr)


def _on_term(signum, frame):
    raise KeyboardInterrupt()


def main(argv=None):
    argv = list(sys.argv[1:] if argv is None else argv)
    pretty = False
    if "--pretty" in argv:
        pretty = True
        argv = [x for x in argv if x != "--pretty"]
    ctx = None
    for sig in (signal.SIGTERM, signal.SIGINT):
        try:
            signal.signal(sig, _on_term)
        except (ValueError, OSError):
            pass
    try:
        args = build_parser().parse_args(argv)
        if not getattr(args, "func", None):
            raise usage("missing command or subcommand (see --help)")
        if args.func is not cmd_video_frames:
            ctx = load_ctx(sv=args.cmd == "sv" or getattr(args, "conv", None) == "supervisor", adv=args.cmd == "adv" or getattr(args, "conv", None) == "advisor" or bool(args.cmd == "brand" and args.adv))
        if ctx is not None and args.cmd == "inbox" and getattr(args, "conv", None) in (None, "pm") and not os.environ.get("NWEB_PM_NO_VAULT_SYNC"):
            vault_sync(ctx)   # T-248: before the PM sees anything, secrets go to the vault (never raises)
        res = args.func(ctx, args)
        code = EXIT_OK
        if isinstance(res, tuple):
            res, code = res
        emit(res, pretty)
        return code
    except CliError as e:
        emit_error(e, pretty, ctx)
        return e.exit_code
    except KeyboardInterrupt:
        return EXIT_INTERRUPT
    except SystemExit as e:
        return e.code if isinstance(e.code, int) else 0


if __name__ == "__main__":
    sys.exit(main())

