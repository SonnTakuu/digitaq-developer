"""页面文件内联：nweb.tpl.html 里的 /*{{PAGE:文件}}*/ 占位原样换回 pages/ 下的内容（构建和读模板源码的检查共用，产物逐字节不变）。"""
import re
from pathlib import Path

PAGES = Path(__file__).resolve().parent / "pages"


TW_FILES = ("ticket-window.js", "ticket-viewer.js", "ticket-window.css", "ticket-viewer.css", "release-page.js", "release-page.css", "feed-digest.js", "feed-digest.css", "rules-page.js", "rules-page.css")


def inline_tw(html):
    """工单窗口、看图、版本页、动态与总结、规则库：/*{{TW|RL|FD|RU:文件#段}}*/ 占位在整份产物里原位换回 pages/ 同名段。"""
    segs = {}
    for f in TW_FILES:
        p = PAGES / f
        if p.exists():
            for key, body in re.findall(r"/\*@@seg:(\w+)\*/\n(.*?)(?=/\*@@seg:|\Z)", p.read_text(encoding="utf-8"), flags=re.S):
                segs[f + "#" + key] = body.removesuffix("\n")
    return re.sub(r"/\*\{\{(?:TW|RL|FD|RU):([\w.\-]+#\w+)\}\}\*/", lambda m: segs[m[1]], html)


KP_FILES = ("kit-page.js", "kit-page.css")


def inline_kp(html):
    """素材库页：/*{{KP:文件#段}}*/ 占位原位换回 pages/kit-page.js|css 的同名段。"""
    segs = {}
    for f in KP_FILES:
        p = PAGES / f
        if p.exists():
            for key, body in re.findall(r"/\*@@seg:(\w+)\*/\n(.*?)(?=/\*@@seg:|\Z)", p.read_text(encoding="utf-8"), flags=re.S):
                segs[f + "#" + key] = body.removesuffix("\n")
    return re.sub(r"/\*\{\{KP:([\w.\-]+#\w+)\}\}\*/", lambda m: segs[m[1]], html)


BPQ_FILES = ("brief.js", "brief.css", "pulse.js", "pulse.css", "quota.js", "quota.css")


def inline_bpq(html):
    """简报、运行状况、额度面板（T-408）：/*{{BPQ:文件#段}}*/ 占位在整份产物里原位换回 pages/brief|pulse|quota.js|css 的同名段。"""
    segs = {}
    for f in BPQ_FILES:
        p = PAGES / f
        if p.exists():
            for key, body in re.findall(r"/\*@@seg:(\w+)\*/\n(.*?)(?=/\*@@seg:|\Z)", p.read_text(encoding="utf-8"), flags=re.S):
                segs[f + "#" + key] = body.removesuffix("\n")
    return re.sub(r"/\*\{\{BPQ:([\w.\-]+#\w+)\}\}\*/", lambda m: segs[m[1]], html)


CHAT_FILES = ("chat.js", "chat.css")


def inline_chat(html):
    """对话页（T-408 t_27e0edb0）：/*{{CHAT:文件#段}}*/ 占位原位换回 pages/chat.js|css 的同名段。"""
    segs = {}
    for f in CHAT_FILES:
        p = PAGES / f
        if p.exists():
            for key, body in re.findall(r"/\*@@seg:(\w+)\*/\n(.*?)(?=/\*@@seg:|\Z)", p.read_text(encoding="utf-8"), flags=re.S):
                segs[f + "#" + key] = body.removesuffix("\n")
    return re.sub(r"/\*\{\{CHAT:([\w.\-]+#\w+)\}\}\*/", lambda m: segs[m[1]], html)


POP_FILES = ("popups.js", "popups.css")


def inline_pop(html):
    """弹层组（T-408 t_8618439f）：/*{{POP:文件#段}}*/ 占位原位换回 pages/popups.js|css 的同名段。"""
    segs = {}
    for f in POP_FILES:
        p = PAGES / f
        if p.exists():
            for key, body in re.findall(r"/\*@@seg:(\w+)\*/\n(.*?)(?=/\*@@seg:|\Z)", p.read_text(encoding="utf-8"), flags=re.S):
                segs[f + "#" + key] = body.removesuffix("\n")
    return re.sub(r"/\*\{\{POP:([\w.\-]+#\w+)\}\}\*/", lambda m: segs[m[1]], html)


ST_FILES = ("settings.js", "settings.css")


def inline_st(html):
    """登录与设置（T-408）：/*{{ST:文件#段}}*/ 占位在整份产物里原位换回 pages/settings.js|css 的同名段。"""
    segs = {}
    for f in ST_FILES:
        p = PAGES / f
        if p.exists():
            for key, body in re.findall(r"/\*@@seg:(\w+)\*/\n(.*?)(?=/\*@@seg:|\Z)", p.read_text(encoding="utf-8"), flags=re.S):
                segs[f + "#" + key] = body.removesuffix("\n")
    return re.sub(r"/\*\{\{ST:([\w.\-]+#\w+)\}\}\*/", lambda m: segs[m[1]], html)


def inline_pages(html):
    js = (PAGES / "board-home.js").read_text(encoding="utf-8").removesuffix("\n")
    # 旧代码（工单窗口、动态、规则库、原生控件桥等）搬在 board-legacy.js：/*{{LEGACY:名}}*/ 原位换回，tail 段接在最后；同一个 <script>，顺序不变
    leg = (PAGES / "board-legacy.js").read_text(encoding="utf-8")
    for key, body in re.findall(r"/\*@@seg:(\w+)\*/\n(.*?)(?=/\*@@seg:|\Z)", leg, flags=re.S):
        if key == "tail": js += "\n" + body.removesuffix("\n")
        else: js = js.replace("/*{{LEGACY:%s}}*/" % key, body.removesuffix("\n"), 1)
    html = html.replace("/*{{PAGE:board-home.js}}*/", js, 1)
    css = (PAGES / "board-home.css").read_text(encoding="utf-8")
    lcss = (PAGES / "board-legacy.css").read_text(encoding="utf-8")
    for key, body in re.findall(r"/\*@@seg:(\w+)\*/\n(.*?)(?=/\*@@seg:|\Z)", lcss, flags=re.S):
        css = css.replace("/*{{LEGACY:%s}}*/" % key, body.removesuffix("\n"), 1)
    for key, body in re.findall(r"/\*@@seg:(\w+)\*/\n(.*?)(?=/\*@@seg:|\Z)", css, flags=re.S):
        html = html.replace("/*{{PAGE:board-home.css#%s}}*/" % key, body.removesuffix("\n"), 1)
    return inline_st(inline_pop(inline_chat(inline_bpq(inline_kp(inline_tw(html))))))


def read_template(path):
    return inline_pages(Path(path).read_text(encoding="utf-8"))
