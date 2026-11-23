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
import subprocess
import sys
import urllib.error
import urllib.request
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
    pm("project", "add", "gamma", "--name", "Gamma 团队", "--note", "助手团队自己的事（演示：这里没有工单，用来看空项目）")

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
    print("seeded")


if __name__ == "__main__":
    main()
