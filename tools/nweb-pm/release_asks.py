#!/usr/bin/python3 -I
"""T-466 发版说明里「这一版回应了他哪几条要求」那一段，由程序从 nweb-pm 工单生成，不靠人手写。不调用模型。

  release_asks.py --release 0.2.5 [--project sdgs] [--ticket T-1,T-2] [--json]

取这一版名下（工单的 release 字段＝该版本号，再加 --ticket 点名的）各工单里逐条的要求（ask）和它的结果：
  已做（done）＋结果一句；没做（dropped）＋原因；还开着（open）＝这一版没回应到，照实写「未了结」，不美化。
没有任何要求的工单（版本工单本身、纯内部活）不列。取数只读：nweb-pm ticket list／show。
被 queue_adapter.py（发版队列 settle 段）引用，写进放出卡草稿；也可单独跑来读回。
开关：lean-1127/live/release-asks.off 存在即停（输出空）。
"""
import argparse, json, os, subprocess, sys

SWITCH = "~/DigitaqAgent/kit-staging/handover/hermes-governance/lean-1127/live/release-asks.off"
NWEB_PM = os.environ.get("NWEB_PM_BIN") or os.path.expanduser("~/.local/bin/nweb-pm")
MARK = {"done": "已做", "dropped": "没做", "open": "未了结"}


def pm(*args):
    r = subprocess.run([NWEB_PM, *args], capture_output=True, text=True, timeout=60)
    d = json.loads(r.stdout or "{}")
    if "error" in d:
        raise RuntimeError("nweb-pm %s：%s" % (" ".join(args[:3]), d["error"].get("message")))
    return d


def tickets_of(release, project=None, extra=()):
    """这一版名下的工单：release 字段等于版本号（按项目、按状态分别列，一次最多 50 条，列满会报错而不是漏）。"""
    found, projects = {}, ([project] if project else [None])
    for proj in projects:
        for st in ("queue", "run", "done", "dropped"):
            args = ["ticket", "list", "--limit", "50", "--state", st] + (["--project", proj] if proj else [])
            d = pm(*args)
            if d.get("more"):
                raise RuntimeError("工单列表一次装不下（--project %s --state %s 超过 50 条），请带 --project 缩小" % (proj, st))
            for t in d.get("tickets", []):
                if t.get("release") == release:
                    found[t["id"]] = t
    for tid in extra:
        if tid and tid not in found:
            found[tid] = pm("ticket", "show", tid)["ticket"]
    return sorted(found.values(), key=lambda t: int(t["id"].split("-")[1]))


def collect(release, project=None, extra=()):
    out = []
    for t in tickets_of(release, project, extra):
        asks = [{"n": a["n"], "text": a["text"], "state": a["state"], "note": a.get("note") or ""} for a in t.get("asks") or []]
        if asks:
            out.append({"ticket": t["id"], "title": t.get("title") or "", "asks": asks})
    return out


def render(rows, release):
    if not rows:
        return ""
    n = sum(len(r["asks"]) for r in rows)
    done = sum(1 for r in rows for a in r["asks"] if a["state"] == "done")
    lines = ["这一版（%s）回应了他的这几条要求：共 %d 条，已做 %d 条。" % (release, n, done)]
    for r in rows:
        lines.append("%s %s" % (r["ticket"], r["title"]))
        for a in r["asks"]:
            tail = ("：" + a["note"]) if a["note"] else ""
            lines.append("  %d. %s——%s%s" % (a["n"], a["text"], MARK.get(a["state"], a["state"]), tail))
    return "\n".join(lines)


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--release", required=True)
    ap.add_argument("--project")
    ap.add_argument("--ticket", default="", help="另外点名的工单，逗号分隔（如本轮实际发出的几张）")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)
    if os.path.exists(SWITCH):
        return 0
    rows = collect(a.release, a.project, [x.strip() for x in a.ticket.split(",") if x.strip()])
    print(json.dumps(rows, ensure_ascii=False, indent=1) if a.json else render(rows, a.release))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
