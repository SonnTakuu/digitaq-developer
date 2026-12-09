#!/usr/bin/env python3
"""T-434 程序检查（不调用模型）：页面源里不许有「选区一变就在选区旁摆一个浮层」的写法。

选中文字、长按这类系统已有的手势和菜单，动作要放进系统菜单（iOS 外壳的选中菜单 / 网页版的消息菜单或工具条），不另做悬浮控件
（设计规范 §0 第 12 条）。这里按源码查：
  1. 找出 `selectionchange` 监听里直接或间接（顺着函数名走 3 层）调用到的函数；
  2. 其中有函数同时 读选区矩形（getRangeAt / getClientRects / getBoundingClientRect）又 写位置（style.left / style.top / style.transform / setProperty('left'|'top'）
     —— 就是「定位在选区旁」；顺着也列出创建那块浮层的函数（createElement + appendChild），例如旧的 mkPill。
文本框自己的光标/选区（textarea.selectionStart）不算：只看 getSelection()/Range 系的矩形。

用法：python3 tools/selection-overlay-check.py [--root frontend] ；有发现退出码 1，没有 0。
      python3 tools/selection-overlay-check.py --self-test   跑内置样例（旧写法必须报、新写法不许报）。
"""
import argparse
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
SKIP_DIRS = {"out", "serve", "node_modules", "vendor", "kit", ".kit", "work", "test", "tests", "package", "lib", "pwa", "nview"}
FN_DEF = re.compile(r"(?<![\w$.])function\s+([A-Za-z_$][\w$]*)\s*\(")
SEL_LISTEN = re.compile(r"""addEventListener\(\s*["']selectionchange["']""")
RECT_READ = re.compile(r"getRangeAt|getClientRects|\.getBoundingClientRect\(\)")
POS_WRITE = re.compile(r"""\.style\.(?:left|top|transform|inset)\s*=|\.style\.setProperty\(\s*["'](?:left|top|transform|inset)|style\.cssText\s*=[^;]*(?:left|top)\s*:""")
MAKE_EL = re.compile(r"createElement\(")
ATTACH = re.compile(r"appendChild\(|insertAdjacentElement\(|\.append\(|\.prepend\(")


def match_brace(s, i):
    """s[i] == '{' → 配对的 '}' 位置（跳过字符串、正则字面量太复杂就不管，只跳引号串和注释）。"""
    depth, n = 0, len(s)
    j = i
    while j < n:
        c = s[j]
        if c in "\"'`":
            q = c
            j += 1
            while j < n and s[j] != q:
                j += 2 if s[j] == "\\" else 1
        elif c == "/" and s[j:j + 2] == "/*":
            j = s.find("*/", j + 2)
            if j < 0:
                return n - 1
            j += 1
        elif c == "/" and s[j:j + 2] == "//" and (j == 0 or s[j - 1] != ":"):
            j = s.find("\n", j)
            if j < 0:
                return n - 1
        elif c == "{":
            depth += 1
        elif c == "}":
            depth -= 1
            if depth == 0:
                return j
        j += 1
    return n - 1


def functions(src):
    out = {}
    for m in FN_DEF.finditer(src):
        k = src.find("{", m.end())
        if k < 0:
            continue
        out.setdefault(m.group(1), src[m.start():match_brace(src, k) + 1])
    return out


def handlers(src):
    """每个 selectionchange 监听的回调源码（函数体或整个调用括号里的文字）。"""
    out = []
    for m in SEL_LISTEN.finditer(src):
        depth, j = 1, src.find("(", m.start()) + 1
        start = j
        while j < len(src) and depth:
            c = src[j]
            if c in "\"'`":
                q = c
                j += 1
                while j < len(src) and src[j] != q:
                    j += 2 if src[j] == "\\" else 1
            elif c == "(":
                depth += 1
            elif c == ")":
                depth -= 1
            j += 1
        out.append((src.count("\n", 0, m.start()) + 1, src[start:j - 1]))
    return out


def reach(body, fns, depth=3):
    seen, edge = {}, [(None, body)]
    for _ in range(depth):
        nxt = []
        for parent, text in edge:
            for name in fns:
                e = re.escape(name)
                if name in seen or not re.search(r"(?<![\w$.])" + e + r"\s*\(|[(,]\s*" + e + r"\s*[,)]", text):
                    continue
                seen[name] = parent
                nxt.append((name, fns[name]))
        edge = nxt
    return seen


def check_source(path, src):
    fns = functions(src)
    found = []
    for line, h in handlers(src):
        seen = reach(h, fns)
        pos = [n for n in seen if RECT_READ.search(fns[n]) and POS_WRITE.search(fns[n])]
        if not pos:
            continue
        makers = [n for n in seen if MAKE_EL.search(fns[n]) and ATTACH.search(fns[n])
                  and any(n == q or re.search(r"(?<![\w$.])" + re.escape(n) + r"\s*\(", fns[q]) for q in pos)]
        found.append((line, pos, makers))
    return [(str(path), line, pos, mk) for line, pos, mk in found]


def sources(root):
    root = Path(root)
    for p in sorted(list(root.glob("*.html")) + list(root.glob("pages/*.js"))):
        yield p
    for p in sorted(root.glob("*.js")):
        yield p


SELF_OLD = """
function mkPill(){pill=document.createElement("div");pill.id="dqsel";document.body.appendChild(pill)}
function place(){var p=selOk();if(!p){return}if(!pill)mkPill();var q=p.range.getBoundingClientRect();pill.style.left=Math.round(q.left)+"px";pill.style.top=q.bottom+"px"}
document.addEventListener("selectionchange",function(){clearTimeout(place.t);place.t=setTimeout(place,120)});
"""
SELF_NEW = """
function selActSync(){var S=window.SELACT;var L=[];NWEB_NATIVE_CALL("selection.actions",{items:L})}
document.addEventListener("selectionchange",function(){clearTimeout(selActSync.t);selActSync.t=setTimeout(selActSync,120)});
function rulSel(){var b=$("rulSvBtn");var s=getSelection();b.disabled=!s.toString()}
document.addEventListener("selectionchange",function(){rulSel()});
function caret(el){var r=el.getBoundingClientRect();el.style.top=r.top+"px"}
"""


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", default=str(HERE.parent / "frontend"))
    ap.add_argument("--self-test", action="store_true")
    a = ap.parse_args(argv)
    if a.self_test:
        bad = check_source("old", SELF_OLD)
        good = check_source("new", SELF_NEW)
        assert bad and "mkPill" in bad[0][3], bad
        assert not good, good
        print("selection-overlay-check self-test ok (old pattern reported, new pattern clean)")
        return 0
    hits = []
    for p in sources(a.root):
        hits += check_source(p, p.read_text(encoding="utf-8", errors="replace"))
    for path, line, pos, mk in hits:
        print(f"{path}:{line}: selectionchange 驱动的选区旁浮层：定位函数 {', '.join(pos)}"
              + (f"；创建浮层的函数 {', '.join(mk)}" if mk else "")
              + " —— 选中文字的动作要放进系统选中菜单（iOS 外壳 selActReg）或网页的消息菜单/工具条，不另做悬浮控件（设计规范 §0 第 12 条）")
    if not hits:
        print("selection-overlay-check: 0 findings")
    return 1 if hits else 0


if __name__ == "__main__":
    sys.exit(main())
