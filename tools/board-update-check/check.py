#!/usr/bin/env python3
"""T-097 regression check: the board updates by block, not by repainting the whole window.

Runs a headless Chromium against a local preview instance that has synthetic board data (tools/dev-seed),
lets the PM API change tickets in the background, and checks in the real page:

  1. one ticket changes  -> only a handful of DOM nodes are added (no whole-board rebuild), the board fetch is a delta (?since=)
  2. a ticket window with an image is open while another ticket changes -> the image element is not recreated
  3. typing in the window, also in the middle of an IME composition, while 5 tickets change -> text, caret and the field stay
  4. a scrolled column keeps its scroll position (and the same scroll node) across 5 changes
  5. a visible card that changes still flashes (T-073 board motion)

Only talks to loopback. Credentials are read from files and never printed.

    python3 tools/board-update-check/check.py --url http://127.0.0.1:18746 \\
        --admin .local/dev-admin.json --pm-token .local/dev-pm.token [--width 393] [--width 1440]

Exit code 0 = all checks passed, 1 = a check failed, 2 = setup failed.
"""
import argparse, glob, json, os, secrets, sys, time, urllib.request
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

ap = argparse.ArgumentParser()
ap.add_argument("--url", default="http://127.0.0.1:18746")
ap.add_argument("--admin", required=True, help="JSON file with username / password of a test administrator")
ap.add_argument("--pm-token", required=True, help="file with a PM token of the same instance")
ap.add_argument("--width", type=int, action="append")
args = ap.parse_args()
BASE = args.url.rstrip("/")
if urlparse(BASE).hostname not in ("127.0.0.1", "localhost", "::1"):
    sys.exit("only a loopback preview instance")
cred = json.load(open(args.admin))
token = open(args.pm_token).read().strip()

def pm(method, path, body):
    r = urllib.request.Request(BASE + "/api/collab/pm" + path, data=json.dumps({"opId": "chk-" + secrets.token_hex(6), **body}).encode(),
                               method=method, headers={"authorization": "Bearer " + token, "content-type": "application/json"})
    with urllib.request.urlopen(r) as f:
        return json.loads(f.read() or b"{}")

OBS = r"""(()=>{window.__m={add:0,img:0,fl:0};var cnt=function(n){return n.nodeType===1?1+n.querySelectorAll('*').length:1};
 new MutationObserver(function(L){L.forEach(function(r){if(r.type==='childList')r.addedNodes.forEach(function(n){__m.add+=cnt(n);if(n.nodeType===1)__m.img+=(n.tagName==='IMG'?1:0)+n.querySelectorAll('img').length});
  else if(r.attributeName==='class'&&r.target.classList.contains('cbm-f'))__m.fl++})}).observe(document.documentElement,{childList:true,subtree:true,attributes:true})})()"""

fails = []
def check(name, ok, detail):
    print(("PASS " if ok else "FAIL ") + name + " " + json.dumps(detail, ensure_ascii=False))
    if not ok: fails.append(name)

exe = (sorted(glob.glob(os.path.expanduser("~/Library/Caches/ms-playwright/chromium_headless_shell-*/chrome-*/chrome-headless-shell"))) or [None])[-1]
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=exe)
    for w in args.width or [393, 1440]:
        mobile = w < 600
        c = b.new_context(viewport={"width": w, "height": 852 if mobile else 900}, is_mobile=mobile, has_touch=mobile)
        if c.request.post(BASE + "/api/auth/signin", data={"username": cred["username"], "password": cred["password"]}, headers={"origin": BASE}).status != 200:
            sys.exit(2)
        pg = c.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        deltas = []; pg.on("request", lambda r: deltas.append("since=" in r.url) if "/api/collab/board" in r.url else None)
        pg.goto(BASE + "/"); pg.wait_for_selector("#cbk .cbk1[data-cbtix^='T-']", timeout=20000); pg.wait_for_timeout(2000)
        if mobile: pg.evaluate("cbGoCol('run',false)"); pg.wait_for_timeout(600)
        ids = pg.evaluate("[].map.call(document.querySelectorAll('#cbk [data-cbg=\"run\"] .cbk1[data-cbtix^=\"T-\"]'),function(e){return e.dataset.cbtix})")
        vis = pg.evaluate("[].filter.call(document.querySelectorAll('#cbk [data-cbg=\"run\"] .cbk1[data-cbtix^=\"T-\"]'),function(e){var r=e.getBoundingClientRect();return r.top>0&&r.bottom<innerHeight&&r.width>0}).map(function(e){return e.dataset.cbtix})")
        if len(ids) < 6 or not vis:
            print("need at least 6 tickets in the running column (tools/dev-seed)"); sys.exit(2)
        pg.evaluate(OBS)
        # 1 + 5: one visible ticket changes
        deltas.clear(); pg.evaluate("__m.add=0;__m.fl=0")
        pm("PATCH", f"/tickets/{vis[0]}", {"title": f"检查 {time.time():.0f}"}); pg.wait_for_timeout(2500)
        m = pg.evaluate("__m"); total = pg.evaluate("document.querySelectorAll('#cbB *,#cbT *').length")
        check(f"{w}: one ticket change adds few nodes", m["add"] < max(60, total // 10), {"added": m["add"], "boardNodes": total})
        check(f"{w}: board fetch is a delta", bool(deltas) and all(deltas), {"fetches": len(deltas)})
        check(f"{w}: the changed card flashes", m["fl"] > 0, {"flash": m["fl"]})
        # 4: scrolled column keeps its place
        pg.evaluate("(()=>{var c=document.querySelector('#cbk [data-cbg=\"run\"] .cbkcs');c.scrollTop=Math.min(300,c.scrollHeight-c.clientHeight);window.__c=c})()")
        pg.wait_for_timeout(300); y0 = pg.evaluate("__c.scrollTop")
        for i, t in enumerate(ids[1:6]):
            pm("PATCH", f"/tickets/{t}", {"title": f"检查 {i} {time.time():.0f}"}); pg.wait_for_timeout(500)
        pg.wait_for_timeout(1500)
        y1 = pg.evaluate("(()=>{var c=document.querySelector('#cbk [data-cbg=\"run\"] .cbkcs');return c===__c?c.scrollTop:-1})()")
        check(f"{w}: column scroll stays", y1 == y0, {"before": y0, "after": y1})
        # 2 + 3: window open, image kept, typing with IME kept
        img = pg.evaluate("(()=>{var S=CFS.cards.filter(function(c){return!c.ans&&c.see&&c.see.imgs&&c.see.imgs.length})[0];return S&&S.ticket})()")
        target = img or ids[0]
        pg.evaluate(f"cbOpen('{target}')"); pg.wait_for_timeout(2000)
        pg.evaluate("window.__img=document.querySelector('#cbW img');window.__ta=document.getElementById('cbsy')")
        pg.click("#cbsy"); pg.keyboard.type("先打字")
        cdp = c.new_cdp_session(pg); cdp.send("Input.imeSetComposition", {"text": "zhong", "selectionStart": 5, "selectionEnd": 5})
        for i, t in enumerate([ids[1], target, ids[2], target, ids[3]]):
            pm("PATCH", f"/tickets/{t}", {"title": f"打字时改 {i} {time.time():.0f}"}); pg.wait_for_timeout(600)
        pg.wait_for_timeout(1200)
        st = pg.evaluate("(()=>{var a=document.getElementById('cbsy');return{same:a===__ta,focus:document.activeElement===a,val:a.value,sel:[a.selectionStart,a.selectionEnd]}})()")
        check(f"{w}: typing during IME composition is kept", st["same"] and st["focus"] and st["val"] == "先打字zhong" and st["sel"] == [8, 8], st)
        cdp.send("Input.insertText", {"text": "中"}); pg.wait_for_timeout(1500)
        st = pg.evaluate("(()=>{var a=document.getElementById('cbsy');return{same:a===__ta,focus:document.activeElement===a,val:a.value}})()")
        check(f"{w}: committed text is kept", st["same"] and st["focus"] and st["val"] == "先打字中", st)
        if img:
            check(f"{w}: the window image is not recreated", pg.evaluate("!!__img&&__img.isConnected"), {"ticket": target})
        check(f"{w}: no script errors", not errs, errs[:3])
        c.close()
    b.close()
sys.exit(1 if fails else 0)
