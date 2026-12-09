"""Tap a board row -> the window shows that row's number (WebKit, Duo outer screen 466x678 with the native right column).

Runs against a local instance with live board data (at least one waiting card and one closed ticket):
    NWEB_TEST_URL=http://127.0.0.1:18795 NWEB_TEST_ADMIN=/path/admin.json python open_right_ticket.py [evidence-dir]
admin.json = {"username": ..., "password": ...} of a local test owner (never a real account).
11-26: a deep link moved the one-column board to "done" under the ticket window; the screen kept "waiting", so tapping T-155 opened
T-115. Checks: every visible row opens its own number, also after that deep-link sequence; an unknown number shows "not there".
"""
import json, os, sys
from playwright.sync_api import sync_playwright

BASE = os.environ["NWEB_TEST_URL"].rstrip("/")
ADMIN = json.load(open(os.environ["NWEB_TEST_ADMIN"]))
OUT = sys.argv[1] if len(sys.argv) > 1 else None
NATIVE = """(function(){window.NWEB_NATIVE={platform:'ios',shell:'test',offline:false,online:true,caps:{push:{},chrome:{version:1,minor:1,placement:'verticalBar',edge:'right',menuOnHold:true}},idiom:'phone',screen:{w:466,h:678},window:{w:466,h:678},view:{w:466,h:678},safe:{top:0,right:93,bottom:0,left:0},scale:3,column:{side:'right',width:93},winctl:{w:0,h:0}};
window.NWEB_NATIVE_CALL=function(n,p){if(n==='chrome.set')return Promise.resolve({rendered:(p.items||[]).map(function(i){return i.id}),placement:'verticalBar'});return Promise.resolve({})};
document.addEventListener('DOMContentLoaded',function(){document.documentElement.style.setProperty('--sim-r','93px')})})()"""
STATE = "()=>{const k=document.getElementById('cbk');return {col:CB.col,det:CB.det,sl:k&&k.scrollLeft,cw:k&&k.clientWidth}}"
HEAD = "()=>{const h=document.querySelector('#cbW .cbwh .cbid');return {det:CB.det,head:h&&h.textContent,gone:!!document.querySelector('#cbW .cbempty')}}"
# rows whose centre is on screen and actually receives the tap there
ROWS = """()=>[...document.querySelectorAll('#cbB .cbc1[data-cbtix],#cbB .cbk1[data-cbtix^="T-"]')].map(e=>{const r=e.getBoundingClientRect(),x=r.left+r.width*.4,y=r.top+Math.min(r.height/2,40);
 if(x<0||y<0||x>innerWidth||y>innerHeight)return null;const h=document.elementFromPoint(x,y),c=h&&h.closest('[data-cbtix]');return c===e?{tix:e.dataset.cbtix,shown:(e.querySelector('.cbid')||{}).textContent||'',x,y}:null}).filter(Boolean)"""

fails = []
def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok: fails.append(what)

def close(pg):
    pg.evaluate("()=>{const x=document.getElementById('cbwx');x&&x.click()}"); pg.wait_for_timeout(700)

def tap_rows(pg, label):
    rows = pg.evaluate(ROWS)
    check(bool(rows), f"{label}: rows on screen")
    for r in rows:
        pg.touchscreen.tap(r["x"], r["y"]); pg.wait_for_timeout(900)
        h = pg.evaluate(HEAD)
        check(h["det"] == r["tix"] and h["head"] == r["tix"] and (not r["shown"] or r["shown"] == r["tix"]),
              f"{label}: row {r['tix']} (shows {r['shown'] or '-'}) opened {h['head']}")
        close(pg)

with sync_playwright() as p:
    b = p.webkit.launch()
    ctx = b.new_context(viewport={"width": 466, "height": 678}, device_scale_factor=3, has_touch=True, is_mobile=True, locale="zh-CN")
    ctx.add_init_script(NATIVE)
    pg = ctx.new_page()
    pg.goto(BASE + "/")
    st = pg.evaluate("async a=>(await fetch('/api/auth/signin',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(a)})).status",
                     {"username": ADMIN["username"], "password": ADMIN["password"]})
    check(st < 300, "sign in")
    pg.goto(BASE + "/?collab=cards")
    pg.wait_for_selector("#cbB .cbc1[data-cbtix]", timeout=30000); pg.wait_for_timeout(1200)
    check("dqcb" in pg.evaluate("()=>document.documentElement.className"), "Duo right column layout is on")
    tap_rows(pg, "waiting")
    done = pg.evaluate("()=>(cbS().tickets.filter(t=>t.g==='done')[0]||{}).id||null")
    check(bool(done), "a closed ticket exists")
    # the deep-link sequence: column set to the ticket's own, window opened over the board
    pg.evaluate("id=>{CB.col='done';cbOpen(id)}", done); pg.wait_for_timeout(900)
    s = pg.evaluate(STATE)
    check(s["sl"] == 2 * s["cw"], f"board stays on the waiting column under the window (scrollLeft {s['sl']})")
    close(pg)
    s = pg.evaluate(STATE)
    check(s["col"] == "done" and s["sl"] == 3 * s["cw"], f"after closing, the board moves to the closed column in view (scrollLeft {s['sl']})")
    if OUT: pg.screenshot(path=os.path.join(OUT, "check-after-deeplink.png"))
    tap_rows(pg, "after deep link")
    pg.evaluate("()=>cbOpen('T-999')"); pg.wait_for_timeout(900)
    h = pg.evaluate(HEAD)
    check(h["head"] == "T-999" and h["gone"], "unknown number T-999 shows 'not there', no other ticket")
    if OUT: pg.screenshot(path=os.path.join(OUT, "check-unknown.png"))
    b.close()
print("FAILED: %d" % len(fails) if fails else "all passed")
sys.exit(1 if fails else 0)
