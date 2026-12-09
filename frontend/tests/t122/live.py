"""T-122 front half on an isolated real backend (loopback only, test account): the four presses go through the real endpoints and the
ticket fields are read back from GET /api/collab/tickets/<id>; the PM's answer comes from nweb-pm (another process) and shows up on the open board.
Usage: python live.py <base url> <test owner json> <nweb-pm> <pm token file> <out dir> [desk|phone]
The test owner file holds {username, password} of a test account; it is read into memory only, never printed."""
import json, os, subprocess, sys, tempfile
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

BASE, OWNER, CLI, TOKEN, OUT = sys.argv[1].rstrip('/'), sys.argv[2], sys.argv[3], sys.argv[4], Path(sys.argv[5])
assert urlparse(BASE).hostname in ('127.0.0.1', 'localhost'), 'loopback only'
OUT.mkdir(parents=True, exist_ok=True)
SIZE = {'desk': (1440, 900), 'phone': (393, 852)}[sys.argv[6] if len(sys.argv) > 6 else 'desk']
ENV = dict(os.environ, NWEB_PM_URL=BASE, NWEB_PM_TOKEN_FILE=TOKEN, NWEB_PM_CONFIG=os.devnull)
log = []


def pm(*a):
    r = subprocess.run([CLI, *a], env=ENV, capture_output=True, text=True)
    assert r.returncode == 0, r.stdout + r.stderr
    return json.loads(r.stdout or '{}')


def note(k, v):
    log.append({k: v}); print(k, json.dumps(v, ensure_ascii=False))


with sync_playwright() as p:
    b = p.chromium.launch(executable_path=str(Path.home() / '.local/bin/headless-chrome'))
    w, h = SIZE
    ctx = b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=2, service_workers='block', has_touch=w < 900, locale='zh-CN')
    page = ctx.new_page(); errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    a = json.load(open(OWNER))
    r = ctx.request.post(BASE + '/api/auth/signin', data={'username': a['username'], 'password': a['password']}, headers={'origin': BASE}); del a
    assert r.ok, r.status
    tk = lambda i: ctx.request.get(BASE + '/api/collab/tickets/' + i).json()['ticket']
    fields = lambda i: {k: tk(i).get(k) for k in ('release', 'releaseFrom', 'workload', 'releaseRequest', 'releaseSuggest')}
    shot = lambda k: page.screenshot(path=str(OUT / f'live-{w}__{k}.png'))
    note('products', ctx.request.get(BASE + '/api/collab/board?project=all').json().get('products'))
    page.goto(BASE + '/?lang=zh'); page.wait_for_selector('#cbk', timeout=30000); page.wait_for_function("CFS.loaded&&document.querySelector('.rvtop .rvrow')", timeout=30000); page.wait_for_timeout(800)
    rows = page.evaluate("[...document.querySelectorAll('.rvtop .rvrow')].map(e=>e.innerText.replace(/\\s+/g,' '))"); note('rows', rows)
    assert any('Developer 0.13.0' in x for x in rows), rows
    shot('1-board')
    vis = lambda s: page.evaluate("s=>[...document.querySelectorAll(s)].findIndex(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.left>=0&&r.left<innerWidth})", s)
    def card(i):
        sel = '.cbk1[data-cbtix="%s"]' % i
        if page.evaluate("document.getElementById('cbk').classList.contains('one')"): page.locator('#cbt-run').click(); page.wait_for_timeout(500)
        loc = page.locator(sel).nth(max(0, vis(sel))); loc.scroll_into_view_if_needed(); return loc
    # 1. the PM's suggestion on T-002: in effect at once (accept), then undone (undo) — on the card
    c = card('T-002'); t = c.inner_text(); note('T-002 card', t.replace('\n', ' | '))
    assert '延到下一版' in t and '在拖这一版' in t, t
    c.locator('[data-rvdefer="T-002"]').click(); page.wait_for_function("CBD.tk(cbS(),'T-002').release==='0.14.0'", timeout=8000); page.wait_for_timeout(600)
    f = fields('T-002'); note('T-002 after accept', f); assert f['release'] == '0.14.0' and f['releaseFrom'] == '0.13.0', f
    shot('2-accepted')
    page.locator('#rvNt button').click(); page.wait_for_function("CBD.tk(cbS(),'T-002').release==='0.13.0'", timeout=8000); page.wait_for_timeout(400)
    f = fields('T-002'); note('T-002 after undo', f); assert f['release'] == '0.13.0' and f['releaseFrom'] is None, f
    # 2. his request on T-001: defer from the ticket window -> "requested, waiting for PM"; release unchanged; then take it back
    card('T-001').click(); page.wait_for_function("CB.det==='T-001'"); page.wait_for_timeout(800)
    win = page.inner_text('#cbW'); assert '排在哪一版' in win and '0.13.0 · 下一版' in win, win
    page.locator('#cbW [data-rva="defer:T-001"]').click(); page.wait_for_function("(CBD.tk(cbS(),'T-001').releaseRequest||{}).state==='pending'", timeout=8000); page.wait_for_timeout(500)
    f = fields('T-001'); note('T-001 after defer', f); assert f['releaseRequest']['action'] == 'defer' and f['releaseRequest']['state'] == 'pending' and f['release'] == '0.13.0', f
    win = page.inner_text('#cbW'); assert '已请求缓发到 0.14.0 · 等 PM 排好才生效' in win, win
    shot('3-defer-asked')
    page.locator('#cbW [data-rva="cancel:T-001"]').click(); page.wait_for_function("!CBD.tk(cbS(),'T-001').releaseRequest", timeout=8000)
    f = fields('T-001'); note('T-001 after cancel', f); assert f['releaseRequest'] is None and f['release'] == '0.13.0', f
    page.locator('#cbwx').click(); page.wait_for_timeout(400)
    # 3. expedite T-004 (in 0.14.0) from its window, then the PM answers from another process; the board shows his result and his words
    card('T-004').click(); page.wait_for_function("CB.det==='T-004'"); page.wait_for_timeout(600)
    page.locator('#cbW [data-rva="urgent:T-004"]').click(); page.wait_for_function("(CBD.tk(cbS(),'T-004').releaseRequest||{}).state==='pending'", timeout=8000)
    f = fields('T-004'); note('T-004 after urgent', f); assert f['releaseRequest']['action'] == 'urgent' and f['release'] == '0.14.0', f
    page.locator('#cbwx').click(); page.wait_for_timeout(300)
    fd, nf = tempfile.mkstemp(suffix='.txt'); os.write(fd, '好，排进 0.13.0。'.encode()); os.close(fd)
    pm('ticket', 'release', 'T-004', '--set', '0.13.0', '--from', '0.14.0', '--resolve', 'done', '--note-file', nf); os.unlink(nf)
    page.wait_for_function("CBD.tk(cbS(),'T-004').release==='0.13.0'", timeout=15000); page.wait_for_timeout(700)
    flash = page.inner_text('#cbF'); note('flash', flash); assert 'T-004 已排到 0.13.0' in flash, flash
    t = card('T-004').inner_text(); note('T-004 card after PM', t.replace('\n', ' | '))
    assert '已加急 · 原定 0.14.0 · PM：好，排进 0.13.0。' in t, t
    f = fields('T-004'); note('T-004 after PM', f); assert f['releaseRequest']['state'] == 'done' and f['releaseFrom'] == '0.14.0'
    shot('4-pm-answered')
    page.evaluate("cbPageGo('rel')"); page.wait_for_selector('#rvV'); page.wait_for_timeout(700); shot('5-releases')
    note('errors', errors); assert not errors, errors
    b.close()
(OUT / f'live-{SIZE[0]}.json').write_text(json.dumps(log, ensure_ascii=False, indent=1))
