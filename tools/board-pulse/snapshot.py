#!/usr/bin/python3 -I
"""Board pulse v2: the "运行状况" snapshot (docs: kit-staging/handover/design-board-pulse/DESIGN.md sections 2 and 4).

Runs on the Mac that hosts the Hermes kanban. Calls no model, changes nothing: it only reads
  - the Hermes kanban (`hermes kanban list --json`, `show --json` for blocked cards tied to a T- ticket),
  - the static lane limits in <HERMES_HOME>/config.yaml (kanban.max_in_progress / max_in_progress_per_profile),
  - the dynamic lane program's state (<HERMES_HOME>/state/lane-governor.json),
  - the quota snapshot (<HERMES_HOME>/state/ai-usage/codex-pool-data.php) and the quota guard (state/quota-guard/state.json),
  - the quota budget system's output (T-276: lean-1127/live/budget-plan.json and budget-quota.json) -> quota.budget,
  - gateway / board / radar state files (gateway_state.json, alive-state.json, drain-hold.json, blocker-radar.md),
and writes one JSON snapshot. Anything it cannot read becomes null plus an entry in "unavailable"; nothing is guessed.
"Your recent instructions" are not computed here: the Developer server joins its own inbox with this snapshot's
per-ticket state at read time (reading the inbox from here would mark the PM as online).

Usage:
  snapshot.py --out FILE                 write the snapshot (default: stdout)
  snapshot.py --push                     also PUT it to <url>/api/collab/pm/pulse
      url and token file: env BOARD_PULSE_URL / BOARD_PULSE_TOKEN_FILE, else ~/.config/board-pulse/config.json
      {"url": "https://…", "token_file": "~/.config/board-pulse/token"}; the token file must be mode 600 and hold a
      collab token labelled "pulse" (or "supervisor"). http:// is accepted only for 127.0.0.1 / localhost.
  launchd: see ai.digitaq.board-pulse.plist next to this file (every 90 s; not installed by this script).
Exit codes: 0 ok, 2 push refused / failed, 5 config or token file problem.
"""
import argparse, datetime, json, math, os, re, statistics, subprocess, sys, time, urllib.request
from zoneinfo import ZoneInfo

TZ = ZoneInfo("Asia/Tokyo")
HH = os.environ.get("HERMES_HOME") or "~/hermes-home"
DA = "~/DigitaqAgent"   # t_705a1e6a: home moved to ~/hermes-home 12-01, so DA is no longer dirname(HH)
HERMES = DA + "/hermes-agent/.hermes/bin/hermes"
CONFIG = HH + "/config.yaml"
LANE = HH + "/state/lane-governor.json"
QUOTA_PHP = HH + "/state/ai-usage/codex-pool-data.php"
QUOTA_GUARD = HH + "/state/quota-guard/state.json"
FORECAST = DA + "/kit-staging/handover/hermes-governance/lean-1127/live/quota-forecast.json"   # T-486: quota_forecast.py output, one providers[] entry per model vendor
ROUTE = HH + "/state/quota-guard/orchestrator-route.json"   # t_6d0e0b86: who (PM / Supervisor) is on which account
BUDGET_LIVE = os.environ.get("BOARD_PULSE_BUDGET_DIR") or DA + "/kit-staging/handover/hermes-governance/lean-1127/live"
BUDGET_PLAN = BUDGET_LIVE + "/budget-plan.json"      # T-276 budget_plan.py (read only)
BUDGET_QUOTA = BUDGET_LIVE + "/budget-quota.json"    # T-276 budget.py (read only)
GATEWAY = HH + "/gateway_state.json"
DRAIN = HH + "/state/drain-hold.json"
ALIVE = DA + "/alive-state.json"
RADAR = DA + "/kit-staging/handover/_logs/blocker-radar.md"
TRAINS = [7, 13, 19]                 # Developer web release trains (Tokyo hours)
HISTORY_DAYS, HISTORY_MAX, HISTORY_MIN = 14, 40, 3
PAUSED = DA + "/kit-staging/handover/paused-projects.json"
PERSONAL = {"sora"}                  # the personal assistant shares the board: counted, never listed
TICKET = re.compile(r"\bT-(\d{1,4})\b")
APP_BUILD = re.compile(u"App 包|App 正式包|TestFlight|出包")
NOW = float(os.environ.get("BOARD_PULSE_NOW") or time.time())
unavailable = []


def iso(t):
    return None if t is None else datetime.datetime.fromtimestamp(t, datetime.timezone.utc).isoformat().replace("+00:00", "Z")


def miss(block, why):
    unavailable.append({"block": block, "why": why})
    return None


def load_json(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def hermes(*args):
    env = {"HOME": os.path.expanduser("~"), "PATH": "/usr/bin:/bin:/usr/sbin:/sbin", "HERMES_HOME": HH}
    r = subprocess.run([HERMES, "kanban", *args], capture_output=True, text=True, timeout=60, env=env, stdin=subprocess.DEVNULL)
    if r.returncode != 0:
        raise RuntimeError("hermes kanban %s exited %d" % (args[0], r.returncode))
    return json.loads(r.stdout)


def role_of(assignee):
    a = assignee or ""
    if a in PERSONAL:
        return "other"
    for key in ("dev", "proto", "ops"):
        if a == key or a.startswith(key + "-"):
            return key
    if a == "default" or a.startswith("pm"):
        return "pm"
    return "other"


def static_limits():
    out = {"max": None, "maxPerRole": None}
    try:
        block, on = {}, False
        for line in open(CONFIG, encoding="utf-8"):
            if re.match(r"^kanban:\s*$", line):
                on = True
                continue
            if on and re.match(r"^\S", line):
                break
            m = on and re.match(r"^\s+(max_in_progress(?:_per_profile)?):\s*(\d+)\s*$", line)
            if m:
                block[m.group(1)] = int(m.group(2))
        out["max"] = block.get("max_in_progress")
        out["maxPerRole"] = block.get("max_in_progress_per_profile")
    except OSError as e:
        miss("lanes.max", "config.yaml unreadable: %s" % e.__class__.__name__)
    if out["max"] is None:
        miss("lanes.max", "kanban.max_in_progress not found in config.yaml")
    return out


KINDS = [("train", u"合车|随车|发车|上正式|出包|正式包|TestFlight|上测试通道"), ("review", u"走查|审查|复查|验收"),
         ("proto", u"原型|方案"), ("ops", u"部署|重启|清理|迁|备份")]


def kind_of(t):
    """'Same kind of card' = same assignee + the same coarse kind read from the title."""
    title = t.get("title") or ""
    return "%s/%s" % (t.get("assignee"), next((k for k, rx in KINDS if re.search(rx, title)), "work"))


def medians(tasks):
    """Median minutes from start to done per kind of card, over recent finished cards (the basis of every estimate)."""
    by = {}
    since = NOW - HISTORY_DAYS * 86400
    done = sorted((t for t in tasks if t.get("status") == "done" and t.get("started_at") and t.get("completed_at")
                   and t["completed_at"] >= since and t["completed_at"] - t["started_at"] >= 60), key=lambda t: t["completed_at"])
    for t in done:
        by.setdefault(kind_of(t), []).append((t["completed_at"] - t["started_at"]) / 60)
    return {a: {"medianMin": round(statistics.median(v[-HISTORY_MAX:])), "samples": len(v[-HISTORY_MAX:])}
            for a, v in by.items() if len(v) >= HISTORY_MIN}


def next_train(t):
    d = datetime.datetime.fromtimestamp(t, TZ)
    for day in range(0, 3):
        base = (d + datetime.timedelta(days=day)).replace(minute=0, second=0, microsecond=0)
        for h in TRAINS:
            c = base.replace(hour=h)
            if c.timestamp() >= t:
                return c.timestamp()
    return None


def block_reason(task_id):
    """(first clause of the reason, when it was blocked, the whole reason): the whole text is only used to sort the hold (block_kind)."""
    try:
        ev = [e for e in hermes("show", task_id, "--json").get("events", []) if e.get("kind") == "blocked"]
    except Exception:
        return None, None, ""
    if not ev:
        return None, None, ""
    p = ev[-1].get("payload") or {}
    full = (p.get("reason") or "").strip()
    text = re.split(u"[。；;\n]", full)[0][:80] or None
    return text, ev[-1].get("created_at"), full


# What a hold is, for the Owner (11-26: "这个阻塞什么意思？要我干嘛？"). Keyword rules, no model; the board page runs the same rules
# (frontend cbPuKind) on the lane note when a snapshot has no class for the ticket. Shared cases: block-kind-cases.json next to this file.
#   shipped  the reason says it is already out (已上线 / 已发布 / 已随 0.17.0 上线 …): not listed
#   park     it names another ticket and is merged into it (并入 / 合入 / 合并到 / 合进)        -> to=merged, dep=<that ticket>
#            it names another ticket and waits for it (等 / 先 / 依赖 / 之后 / 完成后 / 待)      -> to=dep,    dep=<that ticket>
#   you      one clause names him (产品负责人 / Owner / owner), a wait word (等 / 待 / 经 / 请 / 需) and what he does
#            (定稿 / 回复 / 答复 / 回话 / 试用 / 试一下 / 试试 / 真机验 / 确认 / 拍板 / 批复 / 批准 / 选定 / 挑选 / 决定)
#            -> act = finalize (定稿) / reply (回复 答复 回话) / try (试 真机验) / decide; obj = design (图 设计) / proto (原型) / plan (方案)
#   park     someone took it over or it is held on plan (接手 / 交给 / 转给 / 转交 / 改由 / 改为 / 移交 / 暂放 / 暂缓 / 按计划 / 搁置 / 排在)
#            -> to=handed, who = sup (本地 Claude / Supervisor / Fable / Opus) / dev (开发, dev) / ops (运维, ops)
#   stuck    anything else: real trouble, nobody named on it (the only kind the board calls 阻塞)
# Checked in this order; the first match wins.
BK_SHIP = re.compile(u"已(?:随\\s*v?\\d+(?:\\.\\d+){1,2}\\s*)?(?:上线|发布|发版|出正式版)|已在正式版")
BK_MERGE = re.compile(u"并入|合入|合并到|合进")
BK_DEP = re.compile(u"等|先|依赖|之后|完成后|待")
BK_OWN = re.compile(u"产品负责人|Owner|owner")
BK_ACT = re.compile(u"定稿|回复|答复|回话|试用|试一下|试试|真机验|确认|拍板|批复|批准|选定|挑选|决定")
BK_WAIT = re.compile(u"等|待|经|请|需")
BK_HAND = re.compile(u"接手|交给|转给|转交|改由|改为|移交|暂放|暂缓|按计划|搁置|排在")


def block_kind(ticket, why):
    s = why or ""
    dep = next((x for x in re.findall(r"T-\d{1,4}", s) if x != ticket), None)
    if BK_SHIP.search(s):
        return {"k": "shipped"}
    if dep and BK_MERGE.search(s):
        return {"k": "park", "to": "merged", "dep": dep}
    if dep and BK_DEP.search(s):
        return {"k": "park", "to": "dep", "dep": dep}
    c = next((x for x in re.split(u"[，,。；;\n]", s) if BK_OWN.search(x) and BK_ACT.search(x) and BK_WAIT.search(x)), None)
    if c is not None:
        act = "finalize" if u"定稿" in c else "reply" if re.search(u"回复|答复|回话", c) else "try" if re.search(u"试|真机验", c) else "decide"
        obj = "design" if re.search(u"图|设计", c) else "proto" if u"原型" in c else "plan" if u"方案" in c else ""
        return {"k": "you", "act": act, "obj": obj}
    if BK_HAND.search(s):
        who = "sup" if re.search(u"本地\\s*Claude|Supervisor|Fable|Opus", s, re.I) else "dev" if re.search(u"开发|\\bdev\\b", s, re.I) else "ops" if re.search(u"运维|\\bops\\b", s, re.I) else ""
        return {"k": "park", "to": "handed", "who": who}
    return {"k": "stuck"}


def lanes_and_tickets(tasks, limits, lane_state):
    open_tasks = [t for t in tasks if t.get("status") not in ("done", "archived")]
    count = lambda s: sum(1 for t in open_tasks if t["status"] == s)
    roles = {}
    for t in open_tasks:
        r = roles.setdefault(role_of(t["assignee"]), {"role": role_of(t["assignee"]), "running": 0, "ready": 0, "assignees": set()})
        if t["status"] == "running":
            r["running"] += 1
            r["assignees"].add(t["assignee"])
        elif t["status"] == "ready":
            r["ready"] += 1
    role_list = sorted(({"role": r["role"], "running": r["running"], "ready": r["ready"], "assignees": sorted(r["assignees"])}
                        for r in roles.values() if r["running"] or r["ready"]), key=lambda r: (-r["running"], r["role"]))
    target = lane_state.get("target") if lane_state else None
    running, ready = count("running"), count("ready")
    lanes = {
        "max": limits["max"], "maxPerRole": limits["maxPerRole"],
        "target": target if isinstance(target, int) else None,
        "targetWhy": [w for w in (lane_state or {}).get("why", []) if isinstance(w, str)][:4] or None,
        "targetAt": iso((lane_state or {}).get("checked_at")),
        "running": running, "ready": ready, "waitingOnParents": count("todo"), "blocked": count("blocked"),
        "scheduled": count("scheduled"), "triage": count("triage"),
        "doneLastHour": sum(1 for t in tasks if t.get("status") == "done" and (t.get("completed_at") or 0) >= NOW - 3600 and t["assignee"] not in PERSONAL),
        "roles": role_list,
        "notFull": None,
    }
    width = lanes["target"] or lanes["max"]
    if width and running < width:
        if ready == 0:
            lanes["notFull"] = {"reason": "no_ready_work"}
        elif lane_state and lane_state.get("allow"):
            lanes["notFull"] = {"reason": "dispatch_limited", "allow": [a for a in lane_state["allow"] if isinstance(a, str)]}
    if lane_state is None:
        miss("lanes.target", "lane-governor state unreadable")
    elif NOW - (lane_state.get("checked_at") or 0) > 300:
        lanes["target"] = None
        miss("lanes.target", "lane-governor state older than 5 minutes")

    med = medians(tasks)
    per_role_slots = max(1, min(x for x in (limits["maxPerRole"], width, 99) if x))
    ready_by = {}
    for t in sorted((t for t in open_tasks if t["status"] == "ready"), key=lambda t: (-(t.get("priority") or 0), t.get("created_at") or 0)):
        ready_by.setdefault(t["assignee"], []).append(t["id"])
    running_by = {}
    for t in open_tasks:
        if t["status"] == "running":
            running_by[t["assignee"]] = running_by.get(t["assignee"], 0) + 1

    def card_eta(t):
        m = med.get(kind_of(t))
        c = {"id": t["id"], "role": role_of(t["assignee"]), "assignee": t["assignee"], "kind": kind_of(t).split("/")[1], "status": t["status"], "priority": t.get("priority")}
        if t["status"] == "running":
            c["startedAt"] = iso(t.get("started_at"))
            if not m or not t.get("started_at"):
                c["noEta"] = "no_history"
                return c
            c["basis"] = {"medianMin": m["medianMin"], "samples": m["samples"]}
            end = t["started_at"] + m["medianMin"] * 60
            if end < NOW:
                c["late"] = {"byMin": int((NOW - end) // 60), "reason": "over_median"}
                c["noEta"] = "over_median"
            else:
                c["eta"] = end
        elif t["status"] == "ready":
            pos = ready_by[t["assignee"]].index(t["id"]) + 1
            c["queuePos"] = pos
            if not m:
                c["noEta"] = "no_history"
                return c
            rounds = math.ceil((running_by.get(t["assignee"], 0) + pos) / per_role_slots) - 1
            c["basis"] = {"medianMin": m["medianMin"], "samples": m["samples"], "queuePos": pos, "slots": per_role_slots}
            c["eta"] = NOW + (rounds + 1) * m["medianMin"] * 60
        elif t["status"] == "blocked":
            why, since, full = block_reason(t["id"])
            c["noEta"] = "blocked"
            c["blockedSince"] = iso(since)
            c["blockedWhy"] = why
            c["blockedFull"] = full
        else:
            c["noEta"] = {"todo": "waiting_on_parent", "scheduled": "scheduled", "triage": "not_triaged"}.get(t["status"], t["status"])
        return c

    tickets = {}
    for t in open_tasks:
        if t["assignee"] in PERSONAL:
            continue
        ids = sorted(set("T-%03d" % int(n) for n in TICKET.findall(t.get("title") or "")))
        if not ids:
            continue
        c = card_eta(t)
        app = bool(APP_BUILD.search(t.get("title") or ""))
        for tid in ids:
            tk = tickets.setdefault(tid, {"ticket": tid, "cards": [], "app": False})
            tk["cards"].append(dict(c))
            tk["app"] = tk["app"] or app
    out = []
    for tk in tickets.values():
        cards = tk["cards"]
        states = [c["status"] for c in cards]
        state = next((s for s in ("blocked", "running", "ready", "todo", "scheduled", "triage") if s in states), states[0])
        via = "app" if tk["app"] else ("direct" if all(c["role"] == "proto" for c in cards) else "train")
        row = {"ticket": tk["ticket"], "state": state, "via": via, "cards": [], "eta": None, "ownerAt": None, "late": None, "noEta": None}
        for c in cards:
            row["cards"].append({k: (iso(v) if k == "eta" else v) for k, v in c.items() if k != "blockedFull"})
        blockers = [c for c in cards if c["status"] == "blocked"]
        lates = [c["late"] for c in cards if c.get("late")]
        if lates:
            row["late"] = max(lates, key=lambda l: l["byMin"])
        nos = [c["noEta"] for c in cards if c.get("noEta")]
        if blockers:
            b = blockers[0]
            row["noEta"] = "blocked"
            row["blockedWhy"] = b.get("blockedWhy")
            row["blockedSince"] = b.get("blockedSince")
            row["blockedClass"] = block_kind(tk["ticket"], b.get("blockedFull") or b.get("blockedWhy"))
        elif nos:
            row["noEta"] = nos[0]
        else:
            eta = max(c["eta"] for c in cards)
            row["eta"] = iso(eta)
            row["ownerAt"] = iso(next_train(eta) if via == "train" else eta)
        _sched_overlay(row)   # T-415：预计完成时间改用排程程序按 T-395 同一套算出的数（state/sched-eta.json）；删这一行即退回
        out.append(row)
    out.sort(key=lambda r: (r["ownerAt"] is None, r["ownerAt"] or "", r["ticket"]))
    return lanes, out


def quota():
    q = {"accounts": [], "verdict": None, "gptBalance": None, "plans": None, "updatedAt": None}
    try:
        raw = open(QUOTA_PHP, encoding="utf-8").read()
        m = re.match(r"^<\?php return json_decode\(base64_decode\('([A-Za-z0-9+/=]+)'\), true\);\s*$", raw)
        import base64
        data = json.loads(base64.b64decode(m.group(1)).decode("utf-8")) if m else None
    except (OSError, ValueError):
        data = None
    if not isinstance(data, dict):
        miss("quota.accounts", "quota snapshot unreadable")
    else:
        stamp = data.get("updated_at")
        q["updatedAt"] = iso(stamp)
        fresh = isinstance(stamp, (int, float)) and NOW - stamp <= 600
        for i, a in enumerate(data.get("accounts") or []):
            if not isinstance(a, dict):
                continue
            w = None
            if fresh and not a.get("error"):
                w = [{"key": {604800: "weekly", 18000: "5h"}.get(x.get("seconds")), "leftPct": round(100 - x["used"], 1), "resetAt": iso(x.get("reset_at"))}
                     for x in a.get("windows") or [] if isinstance(x.get("used"), (int, float))]
            q["accounts"].append({"provider": "openai", "id": "gpt%d" % (i + 1), "name": a.get("username") if isinstance(a.get("username"), str) and a.get("username") else {"71bfc4": u"GPT 主（hi）", "6bbe6a": u"GPT 副（Gmail）"}.get(a.get("id"), "GPT %d" % (i + 1)), "windows": w,   # T-329 (t_91c4d099): login email, same source as the quota strip; falls back to the old name
                                  "autoReset": {"enabled": True, "disabled": False}.get(a.get("auto_reset")), "fetchedAt": iso(stamp)})
        for a in (data.get("claude") or {}).get("accounts") or []:
            if not isinstance(a, dict):
                continue
            f = a.get("fetched_at")
            ok = isinstance(f, (int, float)) and NOW - f <= 900 and not a.get("error")
            w = [{"key": x.get("key"), "leftPct": round(100 - x["used"], 1), "resetAt": iso(x.get("reset_at"))}
                 for x in a.get("windows") or [] if isinstance(x.get("used"), (int, float))] if ok else None
            q["accounts"].append({"provider": "claude", "id": a.get("id"), "name": a.get("name") or a.get("id"), "windows": w, "fetchedAt": iso(f)})
        if not fresh:
            miss("quota.accounts.openai", "quota snapshot older than 10 minutes")
    mark_route(q["accounts"])
    try:
        lane = load_json(LANE)
        v = lane.get("quota") or {}
        q["verdict"] = {k: {"level": v[k][0], "text": v[k][1]} for k in ("claude", "gpt") if isinstance(v.get(k), list) and len(v[k]) == 2}
        b = lane.get("gpt_balance")
        if isinstance(b, list) and len(b) == 2 and NOW - b[1] <= 7200:
            q["gptBalance"] = {"credits": b[0], "at": iso(b[1])}
    except (OSError, ValueError):
        miss("quota.verdict", "lane-governor state unreadable")
    try:
        g = load_json(QUOTA_GUARD)
        if NOW - (g.get("checked_at") or 0) <= 1800:
            q["plans"] = {k: {"state": p.get("state"), "recoverAt": iso(p.get("recover_at"))} for k, p in (g.get("plans") or {}).items() if isinstance(p, dict)}
        else:
            miss("quota.plans", "quota guard state older than 30 minutes")
    except (OSError, ValueError):
        miss("quota.plans", "quota guard state unreadable")
    gn = next((a["name"] for a in q["accounts"] if a.get("provider") == "openai" and isinstance(a.get("name"), str)), None)
    # Isolate forecast failures in the build -> quota path, not the whole quota block.
    try:
        q["forecast"] = forecast(gn)
    except Exception as e:
        q["forecast"] = miss("quota.forecast", "quota forecast failed: %s" % type(e).__name__)
    q["budget"] = budget()
    q["budgetAt"] = budget_at()   # T-252 r2: 读数停更时 budget 为 null，但读数停在几点仍要给，面板才能写「停在几点」
    q["now"] = usable_now(q["accounts"])
    return q


# t_1bbdf186 (e088, inbox seq=721): "can this account be used right now" and "earliest recovery", taken from the
# dispatch program's own judgment (kit-staging/tools/lean/quota_gate.py: claude_usable / gpt_ok, read from its cache
# live/quota-gate.json; nothing is re-computed with other rules and no usage endpoint is called from here).
QUOTA_GATE = DA + "/kit-staging/tools/lean/quota_gate.py"
QG_ID = {"claude-oauth-account-4": "claude-oauth-account-4", "claude-oauth-account-2": "pro",
         "claude-oauth-account-3": "max3", "claude-subscription-directsdk-experimental": "ultra"}   # same map as claude_usage_snapshot.py
QG_STALE = 600


def _qg():
    import importlib.util
    spec = importlib.util.spec_from_file_location("quota_gate", QUOTA_GATE)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def usable_now(accounts):
    """Adds to every account row usableNow (true / false / "unknown" = 读不到), usableWhy and recoverAt; returns the pool
    summary quota.now. A Claude account whose 5-hour window cannot be read is "unknown", never true."""
    out = {"at": None, "usableNow": "unknown", "usable": [], "recoverAt": None, "fiveHourCapPct": None,
           "dispatchUsable": None, "source": "quota_gate"}
    for a in accounts:
        a["usableNow"], a["usableWhy"], a["recoverAt"] = "unknown", "unread", None
    try:
        qg = _qg()
        c = load_json(qg.CACHE)
        cap5 = qg.five_hour_cap()
    except Exception as e:
        miss("quota.now", "quota_gate unreadable: %s" % e.__class__.__name__)
        return out
    at = c.get("at")
    out["at"], out["fiveHourCapPct"] = iso(at), cap5
    if not isinstance(at, (int, float)) or NOW - at > QG_STALE:
        miss("quota.now", "quota_gate reading older than 10 minutes")
        return out
    unread = set(c.get("unread") or [])
    raw = c.get("claude_raw") or {}
    out["dispatchUsable"] = (["gpt"] if c.get("gpt_ok") else []) + [QG_ID.get(x, x) for x in c.get("claude_ok") or []]
    rows = {a.get("id"): a for a in accounts}
    for name, rid in QG_ID.items():
        a = rows.get(rid)
        if a is None:
            continue
        ws = [tuple(x) for x in raw.get(name) or []]
        reset = {w.get("key"): w.get("resetAt") for w in a.get("windows") or []}
        if name in unread or not ws:
            continue
        weekly = [u for l, u in ws if "week" in l.lower() and "fable" not in l.lower()]
        sess = [u for l, u in ws if qg.is_session(l)]
        if qg.claude_usable(ws, 100.0):
            if cap5 is not None and not sess:
                a["usableWhy"] = "no_5h_reading"          # dispatch would use it; the ring must not count it as usable
            else:
                a["usableNow"], a["usableWhy"] = True, "ok"
            continue
        a["usableNow"] = False
        why, when = [], []
        if weekly and max(weekly) >= 100.0:
            why.append("weekly_full")
            when.append(reset.get("weekly"))
        if cap5 is not None and sess and max(sess) >= cap5:
            why.append("5h_full")
            when.append(reset.get("5h"))
        a["usableWhy"] = "+".join(why) or "other_window_full"
        a["recoverAt"] = None if (not when or None in when) else max(when)
    gpt_rows = [a for a in accounts if a.get("provider") == "openai"]
    for a in gpt_rows:
        if not c.get("gpt_read") or a.get("windows") is None:
            continue
        full = [w for w in a["windows"] if w.get("leftPct") is not None and w["leftPct"] <= 0]
        ok = bool(c.get("gpt_ok")) and not full
        a["usableNow"], a["usableWhy"] = (True, "ok") if ok else (False, "+".join((w.get("key") or "?") + "_full" for w in full) or "full")
        if not ok:
            ts = [w.get("resetAt") for w in full]
            a["recoverAt"] = None if (not ts or None in ts) else max(ts)
    vals = [a["usableNow"] for a in accounts if a.get("provider") in ("claude", "openai")]
    out["usable"] = [a.get("id") for a in accounts if a.get("usableNow") is True]
    if True in vals:
        out["usableNow"] = True
    elif "unknown" in vals or not vals:
        out["usableNow"] = "unknown"
    else:
        out["usableNow"] = False
    if out["usableNow"] is not True:
        ts = [a["recoverAt"] for a in accounts if a.get("usableNow") is False and a.get("recoverAt")]
        out["recoverAt"] = min(ts) if ts else None
    return out



def budget_at():
    """T-252 r2: when the budget plan was last written, even when it is too old to pass through (then quota.budget is null)."""
    try:
        at = load_json(BUDGET_PLAN).get("at")
    except (OSError, ValueError):
        return None
    return iso(at) if isinstance(at, (int, float)) else None


def _budget_title(s):
    """Card titles as the Owner reads them: internal card ids (t_xxxxxxxx) dropped, at most 60 characters."""
    s = re.sub(u"[（(][^（()）]*\\bt_[0-9a-f]{6,}\\b[^（()）]*[）)]", "", s or "")
    s = re.sub(u"\\s*[（(][^（()）]*\\bt_[0-9a-f]{6,}\\b.*$", "", s)      # cut off mid-bracket
    s = re.sub(u"\\s*\\bt_[0-9a-f]{6,}\\b", "", s).strip()
    return s[:59] + u"…" if len(s) > 60 else s


def budget():
    """T-252 v4: the quota budget system's own reading (T-276: kit-staging/tools/lean/budget_plan.py -> live/budget-plan.json,
    budget.py -> live/budget-quota.json), passed through as is. Nothing is estimated here; older than 30 minutes = null."""
    try:
        pl = load_json(BUDGET_PLAN)
    except (OSError, ValueError):
        return miss("quota.budget", "budget plan unreadable")
    at = pl.get("at")
    if not isinstance(at, (int, float)) or NOW - at > 1800:
        return miss("quota.budget", "budget plan older than 30 minutes")
    cards = []
    for grp in ("committed", "admitted", "held"):
        for c in pl.get(grp) or []:
            if isinstance(c, dict):
                cards.append({"title": _budget_title(c.get("title")), "status": c.get("status"), "level": c.get("level"),
                              "ops": (c.get("level_name") or "").startswith(u"运维"), "needPct": c.get("need_pct"),
                              "needMin": c.get("need_min"), "held": grp == "held", "started": grp == "committed"})
    pools = {k: {"name": v.get("name"), "capacity": v.get("capacity"), "remaining": v.get("remaining"),
                 "accounts": len(v.get("accounts") or [])} for k, v in (pl.get("pools") or {}).items() if isinstance(v, dict)}
    pace = None
    try:
        bq = load_json(BUDGET_QUOTA)
        pace = {k: {"burnPerHour": v.get("burn_pct_per_hour"), "runsOutAt": iso(v.get("runs_out_at")), "runsOut": v.get("runs_out"),
                    "nextReset": iso(v.get("next_reset"))} for k, v in (bq.get("pools") or {}).items() if isinstance(v, dict)}
    except (OSError, ValueError):
        miss("quota.budget.pace", "budget quota unreadable")
    est = pl.get("_est") or {}
    tk = {u"小改": "small", u"一般": "normal", u"新界面": "newui"}       # tier names as plain keys for the web page
    tiers = lambda d: {tk.get(k, k): v for k, v in (d or {}).items()} if isinstance(d, dict) else None
    return {"at": iso(at), "capacity": pl.get("capacity"), "remaining": pl.get("remaining"), "remainingPct": pl.get("remaining_pct"),
            "reserve": pl.get("reserve"), "available": pl.get("available"), "need": pl.get("need"), "needMin": pl.get("need_min"),
            "enough": pl.get("enough"), "stop": pl.get("stop"), "enforce": pl.get("enforce"), "pctPerMin": pl.get("pct_per_min"),
            "factorNote": pl.get("factor_note") or None, "est": {"tier": tiers(est.get("tier")), "lane": est.get("lane"), "samples": tiers(est.get("samples"))},
            "pools": pools, "pace": pace, "cards": cards}


def mark_route(accounts):
    """t_6d0e0b86 (产品决定): the quota rows say which account the PM and the Supervisor are on right now and which
    account is under 15%. Data from the ops program orchestrator_route_watch.py (every 2 min); stale (>10 min) = no marks."""
    try:
        r = load_json(ROUTE)
    except (OSError, ValueError):
        miss("quota.route", "orchestrator route state unreadable")
        return
    if NOW - (r.get("checked_at") or 0) > 600:
        miss("quota.route", "orchestrator route state older than 10 minutes")
        return
    rows, low = r.get("rows") or {}, set(r.get("low") or [])
    for a in accounts:
        tags = []
        if rows.get(a.get("id")):
            tags.append(u"、".join(rows[a["id"]]) + u" 在用")
        if a.get("id") in low:
            tags.append(u"低于 15%")
        if tags:
            a["name"] = u"%s · %s" % (a.get("name") or a.get("id"), u" · ".join(tags))

FORECAST_NAMES = {"claude": "Claude", "gpt": "OpenAI"}


def abbrs(names):
    """T-486 account short names: first letter of the mailbox + first letter after @, upper case (sora@gmail.example -> SG).
    Two that collide get one more letter before the @ (SOG/SAG); same name before the @ get one more after it. Not a mailbox: first word."""
    st = {n: [1, 1] for n in names}

    def mk(n):
        if "@" not in n:
            return (n.split() or ["?"])[0][:4].upper()
        x, y = n.split("@", 1)
        k, j = st[n]
        return (x[:k] + y[:j]).upper()
    for _ in range(64):
        grp = {}
        for n in names:
            grp.setdefault(mk(n), []).append(n)
        bad = [g for g in grp.values() if len(g) > 1]
        if not bad:
            break
        for g in bad:
            mails = [n for n in g if "@" in n]
            same = len({n.split("@", 1)[0] for n in mails}) == 1
            for n in mails:
                x = n.split("@", 1)[0]
                if not same and st[n][0] < len(x):
                    st[n][0] += 1
                else:
                    st[n][1] += 1
    return {n: mk(n) for n in names}


def _fc_pct(v, cap):
    if v is None:
        return None
    value = float(v)
    pct = max(0.0, value) / cap * 100
    if not math.isfinite(value) or not math.isfinite(pct):
        raise ValueError("non-finite forecast value")
    return round(pct, 1)


def _fc_values(values, cap):
    if not isinstance(values, list):
        raise ValueError("forecast values must be a list")
    return [_fc_pct(v, cap) for v in values]


def _fc_verdict(vals, resets):
    """One line -> reaches the next reset / hits the bottom at hour N and how many hours before which account comes back. Only for drawing."""
    for h, v in enumerate(vals):
        if v is not None and v <= 0:
            nxt = next((r for r in resets if r["h"] >= h), None)
            return {"ok": False, "at": h, "gap": (round(nxt["h"] - h) if nxt else None), "who": (nxt["full"] if nxt else None)}
    ok = [(v, h) for h, v in enumerate(vals) if v is not None]
    if not ok:
        return None
    v, h = min(ok)
    return {"ok": True, "min": v, "at": h}


def _fc_provider(p, start, horizon, gpt_name):
    if not isinstance(p, dict) or not isinstance(p.get("id"), str) or not p["id"]:
        raise ValueError("invalid forecast provider")
    cap = float(p.get("capacity") or 100)
    if not math.isfinite(cap) or cap <= 0:
        raise ValueError("invalid forecast capacity")
    accs = p.get("accounts") or []
    if p["id"] == "claude":
        names = {a.get("prov"): a.get("name") or a.get("prov") or "?" for a in accs}
        resets = [{"h": (r["at"] - start) / 3600, "full": names.get(r.get("prov"), "?")} for r in p.get("resets") or [] if isinstance(r.get("at"), (int, float))]
    else:
        resets = [{"h": (p["reset_at"] - start) / 3600, "full": gpt_name or "GPT"}] if isinstance(p.get("reset_at"), (int, float)) else []
    resets = sorted([r for r in resets if 0 <= r["h"] <= horizon], key=lambda r: r["h"])
    if any(not isinstance(r["full"], str) for r in resets):
        raise ValueError("invalid forecast reset name")
    lines = {}
    for k, c in (p.get("candidates") or {}).items():
        remaining = c.get("remaining")
        vals = _fc_values([] if remaining is None else remaining, cap)
        lines[k] = {"label": c.get("label"), "enabled": bool(c.get("enabled")), "values": vals, "verdict": _fc_verdict(vals, resets)}
    raw = p.get("forecast")
    if raw is not None and not lines:   # selected forecast: current list or legacy wrapper
        vals = _fc_values(raw.get("remaining") if isinstance(raw, dict) else raw, cap)
        if vals:
            lines["*"] = {"label": "", "enabled": True, "values": vals, "verdict": _fc_verdict(vals, resets)}
    return {"id": p["id"], "name": FORECAST_NAMES.get(p["id"], p.get("name") or p["id"]), "status": p.get("status"), "nowPct": _fc_pct(p.get("now_remaining"), cap),
            "verdict": p.get("verdict"), "spanH": p.get("span_h"), "lines": lines}, resets


def forecast(gpt_name=None):
    """T-486 quota.forecast for the 往后七天 chart: live/quota-forecast.json providers[] -> one series per vendor (values in % of that vendor's capacity).
    Older than 30 minutes or unreadable = None (the page then draws nothing, never an old curve). A line whose method failed the replay has enabled=false."""
    try:
        F = load_json(FORECAST)
    except (OSError, ValueError):
        return miss("quota.forecast", "quota-forecast.json unreadable")
    at = F.get("at")
    if not isinstance(at, (int, float)) or NOW - at > 1800:
        return miss("quota.forecast", "quota-forecast.json older than 30 minutes")
    start = (F.get("t") or [at])[0]
    horizon = F.get("horizon_h") or 168
    prov, marks, full_names = [], [], []
    providers = F.get("providers")
    if not isinstance(providers, list) or not providers:
        return miss("quota.forecast", "quota-forecast.json has no providers")
    for i, p in enumerate(providers, 1):
        try:
            provider, resets = _fc_provider(p, start, horizon, gpt_name)
        except (AttributeError, KeyError, TypeError, ValueError, ArithmeticError) as e:
            vendor = p.get("id") if isinstance(p, dict) else None
            label = vendor if vendor in ("claude", "gpt") else "provider #%d" % i
            miss("quota.forecast", "%s forecast invalid: %s" % (label, type(e).__name__))
            continue
        prov.append(provider)
        for r in resets:
            marks.append({"at": round(r["h"], 2), "full": r["full"], "p": provider["id"]})
            full_names.append(r["full"])
    if not prov:
        return None  # all malformed providers already recorded misses
    ab = abbrs(sorted(set(full_names)))
    for m in marks:
        m["text"] = ab.get(m["full"], m["full"])
    for pv in prov:
        for L in pv["lines"].values():
            v = L.get("verdict")
            if v and v.get("who"):
                v["whoFull"] = v["who"]
                v["who"] = ab.get(v["who"], v["who"])
    return {"at": iso(at), "start": int(start * 1000), "horizon": horizon, "providers": prov, "marks": marks, "abbr": ab}


def system(lane_state):
    s = {}
    try:
        g = load_json(GATEWAY)
        try:
            os.kill(int(g["pid"]), 0)
            alive = True
        except (OSError, ValueError, KeyError, TypeError):
            alive = False
        state = g.get("gateway_state") if alive else "down"
        s["gateway"] = {"state": state if state in ("running", "draining", "down") else "unknown", "activeAgents": g.get("active_agents"),
                        "restartRequested": bool(g.get("restart_requested")),
                        "platformsNeedingAttention": sorted(k for k, p in (g.get("platforms") or {}).items() if isinstance(p, dict) and p.get("needs_attention"))}
    except (OSError, ValueError):
        s["gateway"] = None
        miss("system.gateway", "gateway_state.json unreadable")
    try:
        a = load_json(ALIVE)
        last = (a.get("board") or {}).get("last_ok")
        s["board"] = {"state": "ok" if last and NOW - last <= 180 else "down", "lastOkAt": iso(last)}
    except (OSError, ValueError):
        s["board"] = None
        miss("system.board", "alive-check state unreadable")
    try:
        d = load_json(DRAIN)
        s["drain"] = {"active": bool(d)}
    except (OSError, ValueError):
        s["drain"] = None
    if lane_state:
        pr = lane_state.get("prerestart") or {}
        s["laneGovernor"] = {"state": "ok" if NOW - (lane_state.get("checked_at") or 0) <= 120 else "stale", "checkedAt": iso(lane_state.get("checked_at")),
                             "restartPending": bool(pr) and not pr.get("released_at")}
    else:
        s["laneGovernor"] = None
    try:
        st = os.stat(RADAR)
        head = open(RADAR, encoding="utf-8").readline()
        m = re.search(u"有 (\\d+) 处要处理", head)
        s["blockerRadar"] = {"state": "ok" if NOW - st.st_mtime <= 1500 else "stale", "at": iso(st.st_mtime), "signals": int(m.group(1)) if m else 0}
    except OSError:
        s["blockerRadar"] = None
        miss("system.blockerRadar", "blocker-radar report unreadable")
    bad = [k for k, v in s.items() if v and v.get("state") in ("down", "stale", "draining")]
    s["ok"] = not bad and all(s.get(k) for k in ("gateway", "board"))
    s["problems"] = bad
    return s


HOSTS = [("CS", None), ("DXP", "dxp"), ("DS", "ds920")]   # T-491: the three machines on the watch face; None = this Mac (CS 10.0.0.1), else the ssh alias


def _load_pct(load5, cpus):
    return max(0, min(100, int(round(load5 / cpus * 100))))


def hosts(probe=None):
    """T-491: load of the three machines for the watch face: 5-minute load average over CPU count, in percent, capped at 100.
    A machine that cannot be reached in 3 seconds is load null (the watch draws a broken ring), never an old number.
    probe(alias) -> (load5, cpus) lets tests run without ssh."""
    out = []
    for name, alias in HOSTS:
        try:
            if probe:
                load5, cpus = probe(alias)
            elif alias is None:
                load5, cpus = os.getloadavg()[1], os.cpu_count() or 1
            else:
                r = subprocess.run(["/usr/bin/ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=3", alias, "cat /proc/loadavg; nproc"],
                                   capture_output=True, text=True, timeout=8, stdin=subprocess.DEVNULL)
                if r.returncode != 0:
                    raise RuntimeError("ssh %s exited %d" % (alias, r.returncode))
                first, cpus = r.stdout.splitlines()[:2]
                load5, cpus = float(first.split()[1]), int(cpus)
            out.append({"name": name, "load": _load_pct(load5, cpus)})
        except Exception as e:
            out.append({"name": name, "load": None})
            miss("hosts.%s" % name, "cannot read load: %s" % e.__class__.__name__)
    return out


def closed_hourly(tasks, n=15):
    """T-491: cards closed in each of the last n hours, oldest first (same filter as lanes.doneLastHour)."""
    out = [0] * n
    for t in tasks:
        c = t.get("completed_at") or 0
        if t.get("status") == "done" and t.get("assignee") not in PERSONAL and NOW - n * 3600 <= c <= NOW:
            out[n - 1 - int((NOW - c) // 3600)] += 1
    return out


def paused():
    """Projects / tickets the Owner paused on purpose (kit-staging/handover/paused-projects.json): not shown as alerts."""
    try:
        keys = [k for k in load_json(PAUSED) if isinstance(k, str)]
    except (OSError, ValueError):
        return miss("paused", "paused-projects.json unreadable")
    return {"tickets": [k for k in keys if TICKET.fullmatch(k)], "projects": [k for k in keys if not TICKET.fullmatch(k)]}


def alerts(sys_state, tickets):
    out = []
    gw = sys_state.get("gateway")
    if gw and gw["state"] != "running":
        out.append({"kind": "gateway", "state": gw["state"]})
    b = sys_state.get("board")
    if b and b["state"] == "down":
        out.append({"kind": "board", "since": b.get("lastOkAt")})
    for t in tickets:
        if t["state"] == "blocked" and (t.get("blockedClass") or {}).get("k", "stuck") == "stuck":   # only real trouble is an alert
            out.append({"kind": "blocked", "ticket": t["ticket"], "since": t.get("blockedSince"), "why": t.get("blockedWhy")})
        elif t.get("late"):
            out.append({"kind": "late", "ticket": t["ticket"], "byMin": t["late"]["byMin"]})
    return out


def _sched_overlay(row):
    try:
        with open(HH + "/state/sched-eta.json", encoding="utf-8") as f:
            doc = json.load(f)
        if NOW - datetime.datetime.fromisoformat(doc["updated"]).timestamp() > 1800:
            return
        e = doc["tickets"].get(row["ticket"])
        if not e:
            return
        ts = lambda s: datetime.datetime.strptime(s, "%Y-%m-%d %H:%M").replace(tzinfo=TZ).timestamp()
        if e.get("kind") == "eta" and e.get("at"):
            row["eta"] = iso(ts(e["at"])); row["ownerAt"] = row["eta"]; row["noEta"] = None; row["etaSource"] = "sched"
            row["late"] = {"byMin": e["late"]["byMin"], "reason": "over_promised"} if e.get("late") else None
        else:
            row["eta"] = None; row["ownerAt"] = None; row["noEta"] = e.get("kind") or "noest"; row["noEtaWhy"] = e.get("why"); row["late"] = None
    except Exception:
        pass


def build():
    limits = static_limits()
    try:
        lane_state = load_json(LANE)
    except (OSError, ValueError):
        lane_state = None
    try:
        tasks = hermes("list", "--json")
    except Exception as e:
        tasks = None
        miss("lanes", "hermes kanban list failed: %s" % e.__class__.__name__)
    lanes, tickets = lanes_and_tickets(tasks, limits, lane_state) if tasks is not None else (None, None)
    sysst = system(lane_state)
    nt = next_train(NOW)
    return {
        "v": 1,
        "generatedAt": iso(NOW),
        "source": "hermes-kanban",
        "lanes": lanes,
        "tickets": tickets,
        "trains": {"hours": TRAINS, "next": iso(nt)},
        "paused": paused(),
        "quota": quota(),
        "system": sysst,
        "alerts": alerts(sysst, tickets or []),
        "hosts": hosts(),
        "closedHourly": closed_hourly(tasks) if tasks is not None else None,
        "unavailable": unavailable,
    }


def push(snap):
    cfg = {}
    p = os.path.expanduser("~/.config/board-pulse/config.json")
    if os.path.exists(p):
        cfg = load_json(p)
    url = os.environ.get("BOARD_PULSE_URL") or cfg.get("url")
    tf = os.path.expanduser(os.environ.get("BOARD_PULSE_TOKEN_FILE") or cfg.get("token_file") or "~/.config/board-pulse/token")
    if not url or not (url.startswith("https://") or re.match(r"^http://(127\.0\.0\.1|localhost)(:\d+)?(/|$)", url)):
        print("board-pulse: no usable url (https only, or http on loopback)", file=sys.stderr)
        return 5
    try:
        st = os.stat(tf)
        if st.st_mode & 0o077:
            print("board-pulse: token file must be mode 600", file=sys.stderr)
            return 5
        token = open(tf, encoding="utf-8").read().strip()
    except OSError:
        print("board-pulse: token file unreadable", file=sys.stderr)
        return 5
    req = urllib.request.Request(url.rstrip("/") + "/api/collab/pm/pulse", method="PUT", data=json.dumps(snap, ensure_ascii=False).encode("utf-8"),
                                 headers={"authorization": "Bearer " + token, "content-type": "application/json", "user-agent": "board-pulse"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return 0 if r.status == 200 else 2
    except urllib.error.HTTPError as e:
        print("board-pulse: push refused, HTTP %d" % e.code, file=sys.stderr)
        return 2
    except OSError as e:
        print("board-pulse: push failed: %s" % e.__class__.__name__, file=sys.stderr)
        return 2


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--out")
    ap.add_argument("--push", action="store_true")
    a = ap.parse_args()
    snap = build()
    text = json.dumps(snap, ensure_ascii=False, indent=1)
    if a.out:
        tmp = a.out + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            f.write(text + "\n")
        os.replace(tmp, a.out)
    elif not a.push:
        print(text)
    return push(snap) if a.push else 0


if __name__ == "__main__":
    sys.exit(main())
