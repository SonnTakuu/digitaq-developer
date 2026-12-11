#!/usr/bin/python3 -I
"""T-462 收尾检查：代码里写「预留／暂不触发／以后再做／TODO」的地方，旁边必须有 T 编号。不调用模型。

三个仓库（Developer、Sora、NWEB 系）共用这一份，各仓库的发版预检／上传前检查只调它，不各抄。

  check_reserved_tickets.py --repo DIR [--base REF]   只查「这次改动新增的行」（工作区对 REF 的差；REF 缺省取 main 的合并基点）；
                                                      有一处没带 T 编号就退出 1，逐行点名
  check_reserved_tickets.py --repo DIR --all          查整个仓库已有的（旧账），出清单（--json 出 JSON）；永远退出 0，交 PM 逐条补单号或删

判定：命中字样的那一行，本行或紧接的下一行（注释折行）里有 `T-数字` 就算带了；确实是别的意思（如「预留滚动条位置」的版式用词）
在那一行写 `reserved-ok: 原因` 放行。只看代码和样式文件（不看文档、测试、生成物、.bak、vendor）。
开关：lean-1127/live/reserved-ticket.off 存在即整个停（退出 0，只打一行说明）。
"""
import argparse, json, os, re, subprocess, sys

SWITCH = "~/DigitaqAgent/kit-staging/handover/hermes-governance/lean-1127/live/reserved-ticket.off"
WORDS = re.compile(r"预留|暂不触发|暂不做|暂不接|以后(?:再做|补做|补上|实现|接上)|之后再做|日后(?:再做|补做)|后续再做|\bTODO\b|\bFIXME\b")
TICKET = re.compile(r"(?<![A-Za-z0-9_])T-\d{2,5}(?!\d)")
OK = re.compile(r"reserved-ok\s*[:：]")
EXT = {".swift", ".js", ".mjs", ".cjs", ".ts", ".tsx", ".py", ".css", ".html", ".sh", ".kt", ".java", ".m", ".h"}
SKIP_PARTS = ("node_modules/", "/vendor/", "vendor/", "frontend/out/", "frontend/serve/", "frontend/kit/", "/dist/", "/.worktrees/",
              "/tests/", "/test/", "/__pycache__/", "/mrg/", "/rev408", "rev408", "sora-wt/", "/Pods/", "/DerivedData/", "/build/")


def wanted(path):
    p = "/" + path
    if ".bak" in path or path.endswith((".min.js", ".min.css")):
        return False
    if os.path.splitext(path)[1].lower() not in EXT:
        return False
    if re.search(r"(^|/)(test_[^/]*|[^/]*\.test\.[a-z]+|[^/]*_test\.py)$", path):
        return False
    return not any(s in p for s in SKIP_PARTS)


def git(repo, *a):
    return subprocess.run(["git", "-C", repo, *a], capture_output=True, text=True, errors="replace")


def judge(lines, i):
    """lines[i] 是否违规：命中字样、本行及下一行都没有 T 编号、也没写 reserved-ok。"""
    cur = lines[i]
    if not WORDS.search(cur):
        return False
    near = " ".join(lines[i:i + 2])
    return not (TICKET.search(near) or OK.search(near))


def default_base(repo):
    for ref in ("main", "origin/main", "master"):
        r = git(repo, "merge-base", "HEAD", ref)
        if r.returncode == 0 and r.stdout.strip():
            return r.stdout.strip()
    return "HEAD~1"


def added_lines(repo, base):
    """{文件: {新文件行号}}；工作区（含已暂存）对 base 的差，加上未跟踪文件的全部行。"""
    out = {}
    d = git(repo, "diff", "-U0", "--no-color", "--diff-filter=AM", base)
    if d.returncode:
        raise SystemExit("git diff 失败：" + d.stderr.strip()[:200])
    cur = None
    for ln in d.stdout.splitlines():
        if ln.startswith("+++ "):
            cur = ln[6:] if ln.startswith("+++ b/") else None
        elif ln.startswith("@@") and cur:
            m = re.match(r"@@ -\S+ \+(\d+)(?:,(\d+))? @@", ln)
            if m:
                s, n = int(m.group(1)), int(m.group(2) or 1)
                out.setdefault(cur, set()).update(range(s, s + n))
    u = git(repo, "ls-files", "--others", "--exclude-standard").stdout.splitlines()
    for f in u:
        out.setdefault(f, None)   # None＝整个文件都是新增
    return out


def read_lines(repo, f):
    try:
        with open(os.path.join(repo, f), encoding="utf-8", errors="replace") as fh:
            return fh.read().splitlines()
    except OSError:
        return None


def scan_new(repo, base):
    hits = []
    for f, nums in added_lines(repo, base).items():
        if not wanted(f):
            continue
        lines = read_lines(repo, f)
        if lines is None:
            continue
        for i, text in enumerate(lines):
            if (nums is None or (i + 1) in nums) and judge(lines, i):
                hits.append((f, i + 1, text.strip()[:160]))
    return hits


def scan_all(repo):
    hits = []
    for f in git(repo, "ls-files").stdout.splitlines():
        if not wanted(f):
            continue
        lines = read_lines(repo, f)
        if lines is None:
            continue
        for i, text in enumerate(lines):
            if judge(lines, i):
                hits.append((f, i + 1, text.strip()[:160]))
    return hits


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--repo", default=".")
    ap.add_argument("--base")
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)
    if os.path.exists(SWITCH):
        print("预留须带工单号检查：开关 reserved-ticket.off 在，已停（不检查）")
        return 0
    repo = os.path.abspath(a.repo)
    if a.all:
        hits = scan_all(repo)
        if a.json:
            print(json.dumps([{"file": f, "line": n, "text": t} for f, n, t in hits], ensure_ascii=False, indent=1))
        else:
            for f, n, t in hits:
                print("%s:%d  %s" % (f, n, t))
            print("旧账共 %d 处（仓库 %s）" % (len(hits), repo))
        return 0
    base = a.base or default_base(repo)
    hits = scan_new(repo, base)
    for f, n, t in hits:
        print("FAIL %s:%d 写了「预留／以后／TODO」类字样却没有 T 编号：%s" % (f, n, t))
    if hits:
        print("共 %d 处新增行没带工单号（对 %s）。补上 T 编号，或删掉字样；确属别的意思就在那行写 `reserved-ok: 原因`。" % (len(hits), base[:12]))
        return 1
    print("PASS 新增行里没有不带工单号的「预留／以后／TODO」（对 %s）" % base[:12])
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
