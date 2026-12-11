# -*- coding: utf-8 -*-
"""代码框闸（AUD 12-11，产品决定 07:5x：命令要用代码框写，不然手机上没法复制）。不调模型，只用标准库。

发给产品负责人的卡／消息／回话里，凡「要他照着输入或复制的东西」不在代码里，就拒发（exit 2）。
「在代码里」＝被反引号包住（行内代码，卡上点一下就复制）或在 ``` 围栏里。网址不算：网址会自动成可点链接。

判定规则（保守，每条都能向他解释；先把代码、网址剥掉，再逐行看剩下的裸文字）：
  1. 命令开头：整行（可带「$ 」或列表号）以常见命令词开头，后面跟英文/数字参数。
  2. 管道或重定向：英文词之间的 |、>、>>、2>&1。
  3. 路径：以 ~ 或 / 开头（前面不是字母数字），后面跟路径字符。
  4. 变量赋值：KEY=VALUE（含 --flag=value）。
  5. 「输入／填入／填写／粘贴／运行／执行／键入／敲」后面紧跟的英文数字串（带数字或符号，或本身是命令词）。

误拦：环境变量 NWEB_PM_CODE_OK="理由" 放行并记一行日志；NWEB_PM_CODE_GATE=off 整道关掉（只给自测）。
"""
import json
import os
import re
import time

CMD_WORDS = (
    "sudo ssh scp rsync cd ls cat echo export source docker brew defaults launchctl xcrun xcodebuild git curl wget open "
    "tailscale hermes python python3 pip pip3 npm npx node pnpm yarn chmod chown mkdir rm mv cp ln kill killall pkill "
    "systemctl service nginx nweb-pm dispatch codex claude security osascript diskutil tmutil mount umount sqlite3 "
    "jq grep sed awk tar unzip make go cargo swift kubectl"
).split()

FENCE_RE = re.compile(r"(```|~~~)[\s\S]*?(\1|$)")
INLINE_CODE_RE = re.compile(r"(`+)(?:[^`]|[^`][\s\S]*?[^`])\1(?!`)")
URL_RE = re.compile(r"(?:https?://|www\.|mailto:)[^\s<>\"　-〿㐀-鿿＀-￯]+", re.I)

CMD_LINE_RE = re.compile(r"^\s*(?:[-*+]\s+|\d{1,2}[.)、]\s*|[①-⑨]\s*|\$\s+)?(" + "|".join(re.escape(w) for w in CMD_WORDS) +
                         r")\s+(?=[A-Za-z0-9_./~\-\"'$@])")
ARG = r"[A-Za-z0-9_./~@=:-]+"
CMD_MID_RE = re.compile(r"(?:^|[\s：:，,。；;（(])(?:" + "|".join(re.escape(w) for w in CMD_WORDS) + r")\s+(?:-\S+|" + ARG + r"\s+" + ARG + r"|[A-Za-z0-9_@=:-]*[./~][A-Za-z0-9_./~@=:-]*)")
PIPE_RE = re.compile(r"[A-Za-z0-9_./~\"')\]-]\s*\|{1,2}\s*[A-Za-z0-9_./~\"'(\[-]|[A-Za-z0-9_./\"')]\s*(?:>>?|2>&1|2>)\s*[~/.A-Za-z0-9_&]")
PATH_RE = re.compile(r"(?<![\w.:/\\~$\-])(~(?:/[\w.@+\-]*)*|/(?:[A-Za-z0-9_.@+\-]+)(?:/[\w.@+\-]*)*)(?![\w])")
KV_RE = re.compile(r"(?<![\w])(?:--?[A-Za-z][\w-]*|[A-Za-z_][A-Za-z0-9_.]*)=[^\s=，。；、）)」㐀-鿿]+")
VERB_RE = re.compile(r"(?:输入|填入|填写|粘贴|运行|执行|键入|敲入?)[：:\s「『\"“'‘]*([A-Za-z0-9][A-Za-z0-9_.@:/+\-=]*)")


def _strip(text):
    """去掉代码（围栏、行内）和网址，留下他看到的裸文字。"""
    t = FENCE_RE.sub(" ", text)
    t = INLINE_CODE_RE.sub(" ", t)
    t = URL_RE.sub(" ", t)
    return t


COPY_RE = re.compile(r"(?:(?:复制|拷贝|粘贴|贴到|贴进|贴给|原样发|照发)|(?:下面|以下|这段|这句|这条)[^：:\n]{0,14}(?:发到|发给|转给|转发给|发送给))[^：:\n]{0,30}[：:]\s*(.*)$")


def _copy_hits(lines):
    """「复制／粘贴／发给某处：」后面跟着的整段话（如给 Codex、Claude Code 的提示词）也必须在代码里。"""
    hits = []
    for i, line in enumerate(lines):
        m = COPY_RE.search(line)
        if not m:
            continue
        rest = m.group(1).strip()
        if not rest:
            for nxt in lines[i + 1:i + 3]:
                if nxt.strip():
                    rest = nxt.strip()
                    break
        if len(rest) >= 4:
            hits.append(("要复制去别处的整段话", rest[:80]))
    return hits


def find_naked(text):
    """裸露在代码外、该放进代码的片段列表：[(规则, 片段)]。"""
    if not isinstance(text, str) or not text.strip():
        return []
    hits = _copy_hits(_strip(text).splitlines())
    for line in _strip(text).splitlines():
        s = line.strip()
        if not s:
            continue
        m = CMD_LINE_RE.match(line)
        if m:
            hits.append(("命令开头", s[:80]))
            continue
        m = CMD_MID_RE.search(line)
        if m:
            hits.append(("句中的命令", m.group(0).strip()[:80]))
            continue
        m = PIPE_RE.search(line)
        if m:
            hits.append(("管道或重定向", s[:80]))
            continue
        m = PATH_RE.search(line)
        if m:
            hits.append(("路径", m.group(0)[:80]))
            continue
        m = KV_RE.search(line)
        if m:
            hits.append(("变量赋值", m.group(0)[:80]))
            continue
        m = VERB_RE.search(line)
        if m:
            tok = m.group(1)
            if re.search(r"[0-9_.@:/+=\-]", tok) or tok.lower() in CMD_WORDS:
                hits.append(("要输入的字串", tok[:80]))
    return hits


def check_fields(fields, what=u"这条内容"):
    """fields: [(位置, 文字)]。返回 [(位置, 规则, 片段)]。"""
    out = []
    for where, text in fields:
        for rule, frag in find_naked(text):
            out.append((where, rule, frag))
    return out


def card_fields(body):
    """卡里他会读到的字（和 nweb_pm.card_owner_fields 同范围，独立写一份，闸不依赖主程序）。"""
    body = body or {}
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
    for i, m in enumerate(body.get("more") or []):
        if isinstance(m, (list, tuple)):
            out.append(("more[%d]" % i, " \n".join(x for x in m if isinstance(x, str))))
    return out


def fields_for(method, path, body):
    """哪些写请求是发给产品负责人的，取出他会读到的字。不是返回 None。"""
    if not isinstance(body, dict):
        return None
    p = path.split("?")[0]
    if (method == "POST" and p == "/cards") or (method == "PATCH" and re.fullmatch(r"/cards/[^/]+", p)):
        return card_fields(body)
    if method == "POST" and p in ("/messages", "/say", "/sv/say", "/adv/say"):
        out = [("text", body.get("text")), ("summary", body.get("summary"))]
        for i, o in enumerate(body.get("options") or []):
            if isinstance(o, dict):
                out.append(("option %d" % i, o.get("label")))
        return out
    return None


HINT = (u"改法：要他照着输入或复制的命令、路径、要填的值，用反引号包起来（`命令`，卡上点一下就复制；"
        u"多行命令每条各用一对反引号，或放进 ``` 围栏）；网址直接写，不用包。其余文字不动。"
        u"确属误拦：设环境变量 NWEB_PM_CODE_OK=\"理由\" 再发（会记一行）。")


def _log(entry):
    base = os.environ.get("NWEB_PM_CODE_LOG") or "~/DigitaqAgent/kit-staging/handover/_logs/code-box-gate.jsonl"
    try:
        if not os.path.isdir(os.path.dirname(base)):
            return
        with open(base, "a", encoding="utf-8") as f:
            f.write(json.dumps(dict(entry, at=time.strftime("%Y-%m-%dT%H:%M:%S%z")), ensure_ascii=False) + "\n")
    except OSError:
        pass


def gate(method, path, body, raise_cls=None, exit_rejected=2):
    """发出前检查。有问题就抛 raise_cls(exit, code, 中文提示)。"""
    if os.environ.get("NWEB_PM_CODE_GATE") == "off":
        return
    fields = fields_for(method, path, body)
    if fields is None:
        return
    hits = check_fields(fields)
    if not hits:
        return
    ok = os.environ.get("NWEB_PM_CODE_OK")
    if ok:
        _log({"result": "let-through", "why": ok[:200], "path": path, "hits": [h[2] for h in hits][:8]})
        return
    _log({"result": "refused", "path": path, "hits": [h[2] for h in hits][:8]})
    shown = u"；".join(u"%s里的「%s」（%s）" % (w, f, r) for w, r, f in hits[:6])
    msg = u"没有发出：有要他输入或复制的内容没放进代码里，手机上没法点一下复制。%s。%s" % (shown, HINT)
    if raise_cls is None:
        raise ValueError(msg)
    raise raise_cls(exit_rejected, "code_box_gate", msg, extra={"hits": [{"where": w, "rule": r, "text": f} for w, r, f in hits]})
