#!/usr/bin/env python3
"""Fill a local preview instance with synthetic demo data.

Only talks to a loopback address. Creates the first administrator when the
instance is fresh, mints a PM token, then uses tools/nweb-pm to create
projects, tickets, cards, ideas and chat lines. Generated credentials are kept
under .local/ (ignored by git) and never printed.

    python3 tools/dev-seed/seed.py            # http://127.0.0.1:18746
"""
import datetime
import http.cookiejar
import json
import os
import secrets
import sqlite3
import struct
import subprocess
import sys
import urllib.error
import urllib.request
import zlib
from urllib.parse import urlparse

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
LOCAL = os.path.join(ROOT, ".local")
BASE = os.environ.get("DEV_SEED_URL", "http://127.0.0.1:18746").rstrip("/")
ADMIN_FILE = os.path.join(LOCAL, "dev-admin.json")
TOKEN_FILE = os.environ.get("DEV_SEED_TOKEN_FILE") or os.path.join(LOCAL, "dev-pm.token")
CLI = os.path.join(ROOT, "tools", "nweb-pm", "nweb_pm.py")

if urlparse(BASE).hostname not in ("127.0.0.1", "localhost", "::1"):
    sys.exit("dev-seed only runs against a loopback address")

jar = http.cookiejar.CookieJar()
opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))


def call(method, path, body=None):
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(BASE + path, data=data, method=method)
    req.add_header("origin", BASE)
    if data is not None:
        req.add_header("content-type", "application/json")
    try:
        with opener.open(req) as res:
            raw = res.read()
            return res.status, (json.loads(raw) if raw else {})
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            return e.code, json.loads(raw)
        except ValueError:
            return e.code, {}


def write_private(path, text):
    os.makedirs(LOCAL, exist_ok=True)
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        f.write(text)


def sign_in():
    if os.path.exists(ADMIN_FILE):
        with open(ADMIN_FILE) as f:
            admin = json.load(f)
        status, _ = call("POST", "/api/auth/signin", {"username": admin["username"], "password": admin["password"]})
        if status >= 300:
            sys.exit("sign-in with .local/dev-admin.json failed (%d)" % status)
        return
    admin = {"username": "owner", "displayName": "Owner", "password": secrets.token_urlsafe(18)}
    status, body = call("POST", "/api/setup", dict(admin, lang="zh"))
    if status >= 300:
        sys.exit("setup failed (%d %s); instance already initialised without .local/dev-admin.json?" % (status, body.get("error", "")))
    write_private(ADMIN_FILE, json.dumps(admin))


def ensure_token():
    if os.path.exists(TOKEN_FILE):
        return
    status, body = call("POST", "/api/admin/collab/tokens", {"label": "dev-seed"})
    token = body.get("token") or body.get("secret") or body.get("value")
    if status >= 300 or not token:
        sys.exit("token mint failed (%d, keys=%s)" % (status, sorted(body)))
    write_private(TOKEN_FILE, token)


def pm(*args, ok=True):
    # 0.133.0 起：收单必须定随哪一版；对「请他做事」的话不挂卡要写理由（种子数据是合成的）
    if args[:2] == ("ticket", "new") and "--release" not in args:
        args = args + ("--release", os.environ.get("DEV_SEED_RELEASE", "0.134.0"))
    if args[:1] == ("say",) and "--no-card-ok" not in args:
        args = args + ("--no-card-ok", "种子数据")
    env = dict(os.environ, NWEB_PM_URL=BASE, NWEB_PM_TOKEN_FILE=TOKEN_FILE, NWEB_PM_CONFIG=os.devnull)
    r = subprocess.run([sys.executable, CLI, *args], env=env, capture_output=True, text=True)
    if r.returncode != 0:
        if ok:
            print("! %s -> exit %d %s" % (" ".join(args[:3]), r.returncode, (r.stderr or r.stdout).strip()[:300]))
        return None
    try:
        return json.loads(r.stdout)
    except ValueError:
        return {}


def lane(ticket, lane_id, minutes_ago=None, beat_ago=None, **body):
    """Write one execution line with the T-091 fields (startedAt / heartbeatAt / queueAhead / phase)."""
    now = datetime.datetime.now(datetime.timezone.utc)
    iso = lambda m: (now - datetime.timedelta(minutes=m)).isoformat().replace("+00:00", "Z")
    if minutes_ago is not None:
        body["startedAt"] = iso(minutes_ago)
    if beat_ago is not None:
        body["heartbeatAt"] = iso(beat_ago)
    env = dict(os.environ, NWEB_PM_URL=BASE, NWEB_PM_TOKEN_FILE=TOKEN_FILE, NWEB_PM_CONFIG=os.devnull)
    r = subprocess.run([sys.executable, CLI, "ticket", "lane", ticket, lane_id, "--json", "-"], env=env,
                       input=json.dumps(body), capture_output=True, text=True)
    if r.returncode != 0:
        print("! lane %s %s -> exit %d %s" % (ticket, lane_id, r.returncode, (r.stderr or r.stdout).strip()[:300]))


def backdate_messages(ticket, hours):
    """Make the ticket's messages look old (needs DEV_SEED_DB = the instance's SQLite file; skipped otherwise)."""
    path = os.environ.get("DEV_SEED_DB")
    if not path or not ticket:
        return
    db = sqlite3.connect(path)
    db.execute("UPDATE nweb_collab_message SET created_ms = created_ms - ? WHERE ticket_id = ?", (int(hours * 3600 * 1000), ticket))
    db.commit()
    db.close()


def phone_png(path, accent):
    """A 402x874 portrait PNG that looks like a phone screenshot (header bar, four cards); stdlib only."""
    w, h = 402, 874
    rows = []
    for y in range(h):
        if y < 96:
            px = accent
        elif any(120 + i * 150 <= y < 120 + i * 150 + 126 for i in range(4)):
            px = (236, 236, 240)
        else:
            px = (255, 255, 255)
        row = bytes(px) * w
        if any(140 + i * 150 <= y < 152 + i * 150 for i in range(4)):
            row = bytes(px) * 24 + bytes((60, 60, 67)) * 200 + bytes(px) * (w - 224)
        rows.append(b"\0" + row)
    def chunk(k, d):
        return struct.pack(">I", len(d)) + k + d + struct.pack(">I", zlib.crc32(k + d) & 0xffffffff)
    data = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(b"".join(rows), 9)) + chunk(b"IEND", b"")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(data)
def lane_activity(ticket, lane_id, items):
    """T-096: the execution line's latest comments / status changes (items: [(minutes_ago, kind, who, text)], what the sync program writes)."""
    now = datetime.datetime.now(datetime.timezone.utc)
    iso = lambda m: (now - datetime.timedelta(minutes=m)).isoformat().replace("+00:00", "Z")
    env = dict(os.environ, NWEB_PM_URL=BASE, NWEB_PM_TOKEN_FILE=TOKEN_FILE, NWEB_PM_CONFIG=os.devnull)
    body = {"items": [{"at": iso(m), "kind": k, "who": w, "text": x} for m, k, w, x in items]}
    r = subprocess.run([sys.executable, CLI, "ticket", "lane-activity", ticket, lane_id, "--json", "-"], env=env,
                       input=json.dumps(body), capture_output=True, text=True)
    if r.returncode != 0:
        print("! lane-activity %s %s -> exit %d %s" % (ticket, lane_id, r.returncode, (r.stderr or r.stdout).strip()[:300]))


def spread_events(day1_max_id, day2_max_id):
    """Make the log span three days: events up to day2_max_id look 2 days old, up to day1_max_id 1 day old (needs DEV_SEED_DB)."""
    path = os.environ.get("DEV_SEED_DB")
    if not path:
        return
    db = sqlite3.connect(path)
    day = 86400 * 1000
    db.execute("UPDATE nweb_collab_event SET at_ms = at_ms - ? WHERE id <= ?", (2 * day, day2_max_id))
    db.execute("UPDATE nweb_collab_event SET at_ms = at_ms - ? WHERE id > ? AND id <= ?", (day, day2_max_id, day1_max_id))
    db.commit()
    db.close()


def tid(body):
    if not body:
        return None
    t = body.get("ticket", body)
    return t.get("id")


def main():
    if not os.environ.get("DEV_SEED_TOKEN_FILE"):
        sign_in()
        ensure_token()
    board = pm("board") or {}
    if any(t for t in (board.get("tickets") or board.get("items") or [])):
        print("already seeded")
        return

    pm("project", "add", "app", "--name", "家庭相册 App", "--note", "照片、视频、动态")
    pm("project", "add", "board", "--name", "协作看板", "--note", "工单、卡片、聊天")
    pm("project", "add", "developer", "--name", "Developer", "--note", "看板自己的改进")
    pm("project", "add", "hermes", "--name", "Hermes 团队", "--note", "助手团队自己的事（演示：这里没有工单，用来看空项目）")

    t1 = tid(pm("ticket", "new", "--project", "app", "--title", "照片详情页：左右滑动切换时不要闪白",
                "--type", "bug", "--flow", "full",
                "--said", "翻照片的时候中间会白一下，很晃眼",
                "--got", "相邻两张切换时先清空再加载，出现一帧空白",
                "--added", "顺带预加载前后各一张",
                "--ask", "切换不闪白", "--ask", "快速连翻十张不卡"))
    t2 = tid(pm("ticket", "new", "--project", "app", "--title", "视频播放：横屏后控制条挡住字幕",
                "--type", "bug", "--said", "横过来看字幕被进度条盖住了",
                "--got", "横屏时字幕没有给控制条让位", "--ask", "控制条出现时字幕上移"))
    t3 = tid(pm("ticket", "new", "--project", "board", "--title", "卡片可以直接用语音回复",
                "--type", "feature", "--flow", "full",
                "--said", "我在外面走路的时候想直接说话回卡",
                "--got", "卡片底部加长按说话，松手出文字，可改后发送",
                "--ask", "长按说话", "--ask", "发送前能改字", "--ask", "嘈杂环境给出重录"))
    t4 = tid(pm("ticket", "new", "--project", "board", "--title", "工单列表按「在等谁」分组",
                "--type", "feature", "--said", "我想一眼看出哪些在等我",
                "--got", "列表顶部固定一组「等你」，其余按进行中、排队", "--queue"))
    t5 = tid(pm("ticket", "new", "--project", "app", "--title", "动态里长图自动折叠",
                "--type", "feature", "--said", "长截图把整屏都占了", "--got", "超过两屏高的图默认折叠，点开看全图"))

    for t, text in ((t1, "收到，按「切换不闪白＋连翻不卡」两项做，今天下午出原型。"),
                    (t2, "收到，先在模拟器上复现横屏字幕遮挡。"),
                    (t3, "收到，三项诉求都记下了，先出一版给你试手感。")):
        if t:
            pm("msg", "post", "--kind", "intake", "--ticket", t, "--text", text)

    if t1:
        pm("ticket", "set", t1, "--state", "run", "--waiting-on", "owner", "--waiting-note", "等你在手机上试一下", "--next", "你确认后上线")
        pm("ticket", "lane", t1, "L1", "--kind", "claude", "--title", "预加载前后各一张", "--state", "done", "--deliverable", "原型已更新")
        lane(t1, "L2", minutes_ago=41, beat_ago=0, kind="hermes", title="回归测试", state="doing", assignee="运维", phase="merge")
        pm("card", "issue", "--ticket", t1, "--kind", "proto",
           "--todo", "在手机上连续左右翻十张照片，看还有没有闪白",
           "--if-not", "不确认的话这项先不上线，停在原型",
           "--see-text", "原型已更新：切换时保留上一张直到新图就绪",
           "--step", "打开任意相册，点开一张照片::进入详情页",
           "--step", "快速左右滑动十次::中间不出现白屏",
           "--mode", "yesno", "--item", "切换不闪白", "--item", "连翻十张不卡")
    if t2:
        pm("ticket", "set", t2, "--state", "run", "--waiting-on", "dev", "--waiting-note", "正在改横屏布局")
        lane(t2, "L1", minutes_ago=23, beat_ago=3, kind="hermes", title="字幕让位", state="doing", assignee="开发", phase="build", note="改完横屏布局，正在跑检查", synced=True)
        lane(t2, "L2", minutes_ago=5, beat_ago=1, kind="hermes", title="字幕样式", state="doing", assignee="开发", phase="build")
        lane(t2, "L3", kind="hermes", title="控制条自动隐藏", state="done", assignee="开发", phase="build")
    if t3:
        pm("ticket", "set", t3, "--state", "run", "--waiting-on", "owner", "--waiting-note", "等你选方案")
        lane(t3, "L1", kind="hermes", title="语音回复方案", state="review", assignee="PM", phase="review")
        pm("card", "issue", "--ticket", t3, "--kind", "plan",
           "--todo", "选一个语音回复的做法",
           "--if-not", "不选的话按推荐方案做",
           "--try-none", "方案阶段，暂时没有可试的",
           "--mode", "choice",
           "--option", "hold::长按说话，松手出文字::和聊天里一样，最顺手::rec",
           "--option", "tap::点一下开始，再点一下结束::适合说很长的话",
           "--more", "为什么推荐长按::和聊天输入框的习惯一致，不用再学一遍")
    if t5:
        pm("ticket", "set", t5, "--state", "run", "--waiting-on", "pm", "--waiting-note", "排在照片详情页之后")
        lane(t5, "L1", kind="hermes", title="长图折叠", state="todo", assignee="开发", queueAhead=2)
        # T-099: a card with three portrait screenshots (card pictures in a row, the framed viewer, side by side)
        imgs = []
        for n, (name, accent) in enumerate((("动态 · 折叠前", (10, 132, 255)), ("动态 · 折叠后", (48, 164, 108)), ("点开看全图", (94, 92, 230)))):
            path = os.path.join(LOCAL, "seed-img", "long%d.png" % n)
            phone_png(path, accent)
            f = pm("file", "put", path) or {}
            if f.get("fileId"):
                imgs += ["--image", "%s::%s" % (f["fileId"], name)]
        pm("card", "issue", "--ticket", t5, "--kind", "proto", "--silent",
           "--todo", "看三张手机截图，确认长图折叠后的样子",
           "--if-not", "不确认就先按现在的样子做",
           "--see-text", "iPhone 17 Pro 上的三个画面：折叠前、折叠后、点开看全图。", *imgs,
           "--step", "点开第一张图::查看窗居中弹出，左右滑动换图", "--mode", "pass")
    if t4:
        lane(t4, "L1", kind="hermes", title="分组列表", state="blocked", assignee="开发", note="等后端新字段先上线")

    t6 = tid(pm("ticket", "new", "--project", "app", "--title", "分享链接可以设有效期",
                "--type", "feature", "--said", "分享出去的链接想设个过期时间", "--got", "分享时可选 1 天／7 天／永久"))
    if t6:
        card = (pm("card", "issue", "--ticket", t6, "--kind", "proto", "--todo", "试一下分享时选有效期",
                   "--if-not", "不确认就不上线", "--see-text", "原型已更新", "--try-none", "没有要试的", "--mode", "pass") or {}).get("card") or {}
        if card.get("id"):
            call("POST", "/api/collab/cards/%s/reply" % card["id"], {"clientId": "seed-answer-1", "rev": card.get("rev"), "ok": True})
        pm("ticket", "set", t6, "--result", "分享时可选有效期，已在原型确认")
        pm("ticket", "step", t6, "--close")

    # T-092: a long-titled waiting ticket and one closed in the fixed "developer" project (for the progress brief)
    t7 = tid(pm("ticket", "new", "--project", "developer", "--title", "进度简报卡：这一条的标题故意写得很长很长很长很长很长很长很长很长很长，用来检查省略号不会撑出卡片",
                "--type", "feature", "--flow", "full", "--said", "你不在的时候发生了什么，一进看板就能看到，而且这句话也故意写得很长很长很长很长很长很长",
                "--got", "看板顶部加一张可收起的简报卡"))
    if t7:
        pm("ticket", "set", t7, "--state", "run", "--waiting-on", "owner", "--waiting-note", "等你看一眼手感")
        pm("card", "issue", "--ticket", t7, "--kind", "proto", "--todo", "打开看板，看顶部的简报卡好不好读",
           "--if-not", "不确认就不上线", "--see-text", "简报卡已出原型", "--try-none", "没有要试的", "--mode", "pass")
    t8 = tid(pm("ticket", "new", "--project", "developer", "--title", "设置页字号调整", "--type", "change",
                "--said", "设置里的字有点小", "--got", "字号提高一档"))
    if t8:
        pm("ticket", "set", t8, "--result", "字号已调大一档")
        pm("ticket", "step", t8, "--close")

    # old last message + an execution line with a fresh heartbeat (T-062 case: "25 hours ago" must not look like a stall)
    t9 = tid(pm("ticket", "new", "--project", "app", "--title", "字幕多语言回归：补验日文与英文字幕换行",
                "--type", "bug", "--said", "日文字幕换行位置不对", "--got", "已修，等补验确认日文和英文都不再错行"))
    if t9:
        pm("msg", "post", "--kind", "info", "--ticket", t9, "--text", "修复已经提交，补验卡排上了，验完回你。日文、英文两种字幕都会各跑一遍，确认换行位置和断词都正常。")
        backdate_messages(t9, 25)
        pm("ticket", "set", t9, "--state", "run", "--waiting-on", "dev", "--waiting-note", "补验在跑")
        lane(t9, "L1", minutes_ago=14, beat_ago=2, kind="hermes", title="补验日文英文字幕", state="doing", assignee="开发", phase="build")

    pm("idea", "add", "--title", "看板首页放一个「今天要我做的」", "--text", "早上打开就知道今天要回哪几张卡", "--said", "早上打开就知道今天要回哪几张卡", "--project", "board")
    pm("idea", "add", "--title", "照片按人物自动成册", "--text", "想把孩子的照片自动归到一起", "--said", "想把孩子的照片自动归到一起", "--project", "app")

    pm("say", "--text", "早。昨晚把照片详情页的闪白修了，原型已更新，卡在看板上等你试。")
    pm("say", "--text", "另外语音回卡有两种做法，我发了一张选择卡，你有空看一眼。")
    if t2:
        pm("say", "--ticket", t2, "--text", "横屏遮挡已复现，今天内给你一版。")
    seed_supervisor(t7)
    # T-096: run activity under a ticket's line, and a card he sent back (the log shows the card and his answer)
    if t2:
        lane_activity(t2, "L1", [
            (95, "status", "开发", "开工"),
            (80, "comment", "开发", "先在模拟器上复现横屏遮挡，控制条出现时字幕没有上移。"),
            (52, "comment", "开发", "找到原因：字幕容器按竖屏的安全区算底边距，横屏时没有加控制条高度。改成取两者较大值。"),
            (31, "comment", "开发", "改完了，iPhone 17 Pro 和 Duo 外屏横屏各跑一遍，字幕都在控制条上方；还在补日文长句的换行情况，长句在窄屏会折成三行，需要确认不会再被截断。"),
            (12, "status", "开发", "交回待审：横屏字幕让位已改，附横屏前后对比图"),
            (4, "status", "开发", "要求返工：日文长句折行后第三行被控制条盖住"),
            (1, "status", "开发", "开工"),
        ])
    t8 = tid(pm("ticket", "new", "--project", "board", "--title", "结单：把答过的卡留在动态里",
                "--type", "feature", "--said", "我刚打回一张结单卡，想再看一遍它写了什么、我回了什么", "--got", "动态页里能点开每一张答过的卡"))
    if t8:
        card = (pm("card", "issue", "--ticket", t8, "--kind", "release", "--todo", "确认这张工单可以结单",
                   "--if-not", "不确认就继续留在进行中", "--see-text", "动态页已做好：按天分组，点开能看到卡片原文和你的回答。\n\n验过的画面：iPhone 17 Pro、Duo 外屏、iPad、桌面。",
                   "--try-none", "不用试，看一眼就行", "--mode", "close") or {}).get("card") or {}
        if card.get("id"):
            call("POST", "/api/collab/cards/%s/reply" % card["id"], {"clientId": "seed-answer-2", "rev": card.get("rev"), "ok": False,
                                                                       "text": "不能结。点开答过的卡看不到我当时写的回答，只看到「已回复」三个字。"})
    # T-136: a five-item yesno card and a three-option choice card where every line carries its own picture
    pics = []
    for n, accent in enumerate(((10, 132, 255), (48, 164, 108), (255, 149, 0), (175, 82, 222), (60, 60, 67))):
        path = os.path.join(LOCAL, "seed-img", "item%d.png" % n)
        phone_png(path, accent)
        f = pm("file", "put", path) or {}
        pics.append(f.get("fileId"))
    if all(pics):
        names = ("视频离线", "实况照片", "动态长图", "设置页字号", "深色模式")
        ta = tid(pm("ticket", "new", "--project", "board", "--title", "逐项配图：五项要不要做", "--type", "feature", "--said", "每项配自己的图", "--got", "五项逐项答"))
        tb = tid(pm("ticket", "new", "--project", "board", "--title", "逐项配图：三选一", "--type", "feature", "--said", "每个选项配自己的图", "--got", "三选一"))
        for t in (ta, tb):
            pm("ticket", "set", t, "--state", "run", "--waiting-on", "owner", "--waiting-note", "等你逐项选")
        pm("card", "issue", "--ticket", ta, "--kind", "proto", "--silent", "--todo", "五项逐项选：要做的点要，不做的点不要",
           "--if-not", "不选就都不做", "--see-text", "每一项的画面见各项左边的图。", "--try-none", "看图即可", "--mode", "yesno",
           *sum((["--item", "%s：按图做::%s%s" % (n, "yes::" if i < 4 else "", f)] for i, (n, f) in enumerate(zip(names, pics))), []))
        pm("card", "issue", "--ticket", tb, "--kind", "plan", "--silent", "--todo", "三选一：选一个做法", "--if-not", "不选按推荐做",
           "--see-text", "每个选项左边是它的图。", "--try-none", "看图即可", "--mode", "choice",
           "--option", "A::方案 A 紧凑::第一张图::%s" % pics[0], "--option", "B::方案 B 宽松::第二张图::%s" % pics[1],
           "--option", "C::方案 C 大字::第三张图::rec::%s" % pics[2])
    spread_events(60, 30)
    print("seeded")


SV_TOKEN_FILE = os.environ.get("DEV_SEED_SV_TOKEN_FILE") or os.path.join(LOCAL, "dev-sv.token")


def sv(kind, text, *extra):
    """One Supervisor message through the CLI (its own token, label \"supervisor\"). Text goes through a file (Chinese)."""
    env = dict(os.environ, NWEB_PM_URL=BASE, NWEB_PM_SV_TOKEN_FILE=SV_TOKEN_FILE, NWEB_PM_CONFIG=os.devnull)
    path = os.path.join(LOCAL, "sv-text.tmp")
    write_private(path, text)
    r = subprocess.run([sys.executable, CLI, "sv", "say", "--kind", kind, "--text-file", path, "--no-card-ok", "种子数据", *extra], env=env, capture_output=True, text=True)
    os.remove(path)
    if r.returncode != 0:
        print("! sv say %s -> exit %d %s" % (kind, r.returncode, (r.stderr or r.stdout).strip()[:300]))
        return None
    try:
        return json.loads(r.stdout).get("msgUid")
    except ValueError:
        return None


def seed_supervisor(ticket):
    """T-095 demo: a Supervisor conversation with every message kind (reply / ask / judgment with 3 / 4 / long options / answered / progress)."""
    if not os.path.exists(SV_TOKEN_FILE):
        status, body = call("POST", "/api/admin/collab/tokens", {"label": "supervisor"})
        token = body.get("token") or body.get("secret") or body.get("value")
        if status >= 300 or not token:
            print("! supervisor token mint failed (%d)" % status)
            return
        write_private(SV_TOKEN_FILE, token)
    sv("reply", "目前**没有影响使用的问题**。网关正常，看板和各环境都健康，昨晚的备份成功。")
    sv("progress", "正在复查测试通道的健康检查，约 2 分钟。")
    sv("ask", "**要你定一件事**\n预览环境的证书 3 天后到期。续期已备好，需要你本人到电脑前授权一次，约 1 分钟。", "--link", ticket or "T-001")
    a = sv("judgment", "**团队做的判断**\n" + (ticket or "T-001") + " 拖动兜底被审查打回了一次：兜底只在松手后才生效，拖动过程中还会闪一下。已退给执行者改，复审通过再放行。",
           "--option", "keep=照旧严格审查", "--option", "loosen=不必这么严，放行", "--option", "later=先放着，明天再看",
           "--topic", "review-strictness", "--ticket", ticket or "T-001", "--bounce", "1")
    sv("judgment", "**团队做的判断**\n预览环境和测试通道的发布顺序要不要调换：先发测试通道能早一点发现问题，但会多占一次验收。",
       "--option", "a=先发测试通道再发预览，两边同时验收不拖延", "--option", "b=先发预览再发测试通道",
       "--option", "c=只发测试通道，预览之后再跟", "--option", "d=全部暂停，等我回来再说",
       "--topic", "scope-cut", "--bounce", "0")
    if a:
        call("POST", "/api/collab/sv/%s/pick" % a, {"optionKey": "keep"})
    sv("judgment", "**团队做的判断**\n简报文字层失败时回退事实清单，不让大白话改写丢事实。",
       "--option", "ok=可以，就这样", "--option", "no=不要，保留改写", "--topic", "reassign")


if __name__ == "__main__":
    main()
