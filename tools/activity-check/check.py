#!/usr/bin/env python3
"""T-096 regression check: the activity log page and the ticket's run-activity strip update without disturbing him.

Runs a headless Chromium against a local preview instance with synthetic data (tools/dev-seed, which gives T-002 run activity and a
sent-back card C-004) and, in the real page:

  1. the log lists days newest first, a sent-back card opens to the card text and his answer, the project filter narrows the list,
     a chip opens the ticket and closing it comes back to the log
  2. a row that arrives while the log is open is added without recreating the rows already there, the scroll position stays, it fades in once
  3. the ticket strip shows 3 rows folded and all (at most 30) unfolded; a line written while he types (also mid IME composition) keeps the
     text, the caret and the old rows' nodes; the new row fades in once

Only talks to loopback. Credentials are read from files and never printed.

    python3 tools/activity-check/check.py --url http://127.0.0.1:18931 --admin .local/dev-admin.json --pm-token .local/dev-pm.token

Exit code 0 = all checks passed, 1 = a check failed, 2 = setup failed.
"""
import argparse, datetime, glob, json, os, secrets, sys, time, urllib.request
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

ap = argparse.ArgumentParser()
ap.add_argument("--url", default="http://127.0.0.1:18746")
ap.add_argument("--admin", required=True)
ap.add_argument("--pm-token", required=True)
ap.add_argument("--width", type=int, action="append")
args = ap.parse_args()
BASE = args.url.rstrip("/")
if urlparse(BASE).hostname not in ("127.0.0.1", "localhost", "::1"):
    sys.exit("only a loopback preview instance")
cred = json.load(open(args.admin))
token = open(args.pm_token).read().strip()


def pm(method, path, body):
    r = urllib.request.Request(BASE + "/api/collab/pm" + path, data=json.dumps({"opId": "act-" + secrets.token_hex(6), **body}).encode(),
                               method=method, headers={"authorization": "Bearer " + token, "content-type": "application/json"})
    with urllib.request.urlopen(r) as f:
        return json.loads(f.read() or b"{}")


NOW0 = datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0)   # fixed for the run: the sync program keeps an item's time


def iso(minutes_ago):
    return (NOW0 - datetime.timedelta(minutes=minutes_ago)).isoformat().replace("+00:00", "Z")


def activity(n_new):
    """T-002 L1's activity: 7 older rows plus n_new newer ones (what the sync program writes: the whole list each time)."""
    old = [{"at": iso(120 - i * 10), "kind": "comment", "who": "开发", "text": f"检查用的第 {i} 条"} for i in range(7)]
    new = [{"at": iso(4 - i * 0.5), "kind": "comment", "who": "开发", "text": f"新来的第 {i} 条 {time.time():.0f}"} for i in range(n_new)]
    return old + new


def put_activity(n_new):
    pm("PUT", "/tickets/T-002/lanes/L1/activity", {"items": activity(n_new)})


OBS = r"""(()=>{window.__m={add:0,fin:0};var cnt=function(n){return n.nodeType===1?1+n.querySelectorAll('*').length:1};
 new MutationObserver(function(L){L.forEach(function(r){if(r.type==='childList')r.addedNodes.forEach(function(n){window.__m.add+=cnt(n);if(n.nodeType===1&&(n.classList.contains('cbfe-in')||n.querySelector('.cbfe-in')))window.__m.fin++})})}).observe(document.getElementById('cbW'),{childList:true,subtree:true})})()"""

fails = []


def check(name, ok, detail):
    print(("PASS " if ok else "FAIL ") + name + " " + json.dumps(detail, ensure_ascii=False))
    if not ok:
        fails.append(name)


exe = (sorted(glob.glob(os.path.expanduser("~/Library/Caches/ms-playwright/chromium_headless_shell-*/chrome-*/chrome-headless-shell"))) or [None])[-1]
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=exe)
    for w in args.width or [393, 1440]:
        mobile = w < 600
        c = b.new_context(viewport={"width": w, "height": 852 if mobile else 900}, is_mobile=mobile, has_touch=mobile)
        if c.request.post(BASE + "/api/auth/signin", data={"username": cred["username"], "password": cred["password"]}, headers={"origin": BASE}).status != 200:
            sys.exit(2)
        pg = c.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        put_activity(0)
        pg.goto(BASE + "/"); pg.wait_for_selector("#cbB .cbk1", timeout=20000); pg.wait_for_timeout(1500)

        # 1 the log
        pg.evaluate("cbFeedOpen()"); pg.wait_for_selector(".cbfe", timeout=10000); pg.wait_for_timeout(500)
        days = pg.evaluate("[].map.call(document.querySelectorAll('.cbfeed h4'),function(h){return h.textContent})")
        ids = pg.evaluate("[].map.call(document.querySelectorAll('.cbfe[data-cbfe]'),function(e){return+e.dataset.cbfe})")
        check(f"{w}: log newest first, grouped by day", len(days) >= 2 and ids == sorted(ids, reverse=True), {"days": days, "rows": len(ids)})
        pg.evaluate("(()=>{var d=[].filter.call(document.querySelectorAll('details.cbfe'),function(x){return/C-\\d+/.test(x.textContent)&&x.querySelector('.cbfe-b h5')&&/\\u6253\\u56de|\\u4e0d\\u80fd/.test(x.textContent)})[0];if(d)d.open=true})()")
        pg.wait_for_timeout(300)
        body = pg.evaluate("(()=>{var d=document.querySelector('details.cbfe[open] .cbfe-b');return d?d.textContent:''})()")
        check(f"{w}: a sent-back card opens to its text and his answer", "确认这张工单可以结单" in body and "不能结" in body, {"len": len(body)})
        n_all = len(ids)
        pg.click('[data-cbfpj="board"]'); pg.wait_for_timeout(1200)
        n_pj = pg.evaluate("document.querySelectorAll('.cbfe[data-cbfe]').length")
        check(f"{w}: the project filter narrows the list", 0 < n_pj < n_all, {"all": n_all, "board": n_pj})
        pg.click('[data-cbfpj="all"]'); pg.wait_for_timeout(1200)
        pg.evaluate("(()=>{var v=document.getElementById('cbwv');v.scrollTop=40})()"); pg.wait_for_timeout(300)
        pg.click(".cbfe-id >> nth=0"); pg.wait_for_timeout(1500)
        opened = pg.evaluate("CB.det")
        pg.evaluate("cbClose()"); pg.wait_for_timeout(500)
        check(f"{w}: a chip opens the ticket; closing returns to the log", opened != "feed" and pg.evaluate("CB.det") == "feed" and pg.evaluate("!!document.querySelector('.cbfe')"), {"opened": opened})

        # 2 a row arrives while the log is open
        pg.evaluate("(()=>{window.__rows=[].slice.call(document.querySelectorAll('.cbfe[data-cbfe]'));window.__y=document.getElementById('cbwv').scrollTop})()")
        pg.evaluate(OBS)
        pm("PATCH", "/tickets/T-003", {"title": f"卡片可以直接用语音回复 {time.time():.0f}"[:30]}); pg.wait_for_timeout(8000)   # a window he scrolled in the last 6 s is not repainted until he stops (cbWinBg)
        st = pg.evaluate("(()=>{var cur=[].slice.call(document.querySelectorAll('.cbfe[data-cbfe]'));var kept=__rows.every(function(r){return r.isConnected});return{kept:kept,more:cur.length-__rows.length,add:__m.add,fin:__m.fin,y:document.getElementById('cbwv').scrollTop,y0:__y}})()")
        check(f"{w}: a new row is added, the old rows stay", st["kept"] and st["more"] >= 1 and st["add"] < 40, st)
        check(f"{w}: the new row fades in once and the scroll stays", st["fin"] >= 1 and abs(st["y"] - st["y0"]) <= 2, st)
        if w == (args.width or [393, 1440])[0]:   # what no board event announces (a PM line) comes with the 30 s refresh
            n1 = pg.evaluate("document.querySelectorAll('.cbfe[data-cbfe]').length")
            pm("POST", "/say", {"text": f"日志检查 {time.time():.0f}"}); pg.wait_for_timeout(33000)
            n2 = pg.evaluate("document.querySelectorAll('.cbfe[data-cbfe]').length")
            check(f"{w}: a PM line shows up within the 30 s refresh", n2 > n1, {"before": n1, "after": n2})
        pg.evaluate("cbClose()"); pg.wait_for_timeout(400)

        # 3 the strip
        pg.evaluate("cbOpen('T-002')"); pg.wait_for_selector(".cbact li", timeout=10000); pg.wait_for_timeout(800)
        n_fold = pg.evaluate("document.querySelectorAll('.cbact li').length")
        pg.click('[data-cbexp^="act:"]'); pg.wait_for_timeout(500)
        n_open = pg.evaluate("document.querySelectorAll('.cbact li').length")
        check(f"{w}: the strip shows 3 folded and all unfolded", n_fold == 3 and 3 < n_open <= 30, {"folded": n_fold, "unfolded": n_open})
        pg.click('[data-cbexp^="act:"]'); pg.wait_for_timeout(300)
        pg.evaluate("window.__li=[].slice.call(document.querySelectorAll('.cbact li'));window.__ta=document.getElementById('cbsy')")
        pg.click("#cbsy"); pg.keyboard.type("先打字")
        cdp = c.new_cdp_session(pg); cdp.send("Input.imeSetComposition", {"text": "zhong", "selectionStart": 5, "selectionEnd": 5})
        pg.evaluate(OBS)
        put_activity(2); pg.wait_for_timeout(2500)
        st = pg.evaluate("(()=>{var a=document.getElementById('cbsy');return{same:a===__ta,focus:document.activeElement===a,val:a.value,sel:[a.selectionStart,a.selectionEnd],fin:__m.fin,add:__m.add,"
                         "newTop:(document.querySelector('.cbact li .cbfe-x')||{}).textContent}})()")
        check(f"{w}: typing (IME mid-composition) is kept while a line arrives", st["same"] and st["focus"] and st["val"] == "先打字zhong" and st["sel"] == [8, 8], st)
        cdp.send("Input.insertText", {"text": "中"}); pg.wait_for_timeout(8000)
        st = pg.evaluate("(()=>{var a=document.getElementById('cbsy');var t=document.querySelector('.cbact li .cbfe-x');return{same:a===__ta,val:a.value,top:t?t.textContent:'',n:document.querySelectorAll('.cbact li').length}})()")
        st["fin"] = pg.evaluate("__m.fin"); st["oldKept"] = pg.evaluate("__li[0].isConnected")
        check(f"{w}: after the composition the new line shows (fading in once), the text is kept", st["same"] and st["val"] == "先打字中" and "新来的第" in st["top"] and st["n"] == 3 and st["fin"] >= 1 and st["oldKept"], st)
        check(f"{w}: no script errors", not errs, errs[:3])
        c.close()
    b.close()
put_activity(0)
sys.exit(1 if fails else 0)
