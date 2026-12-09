"""T-122 follow-up on an isolated real backend (loopback only, synthetic test account): the PM writes goal / appBuild with nweb-pm,
the server keeps progressMax when the live percentage drops; each field is read back from GET /api/collab/tickets/<id> (and progress_max
from the test database), then the board in a real browser shows the goal row, "web + App build" and the purple rework pill.
Usage: python live_gaps.py <base url> <test owner json> <nweb-pm> <pm token file> <test db> <out dir>
The test owner file holds {username, password} of a test account; it is read into memory only, never printed."""
import json, os, sqlite3, subprocess, sys
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

BASE, OWNER, CLI, TOKEN, DB, OUT = sys.argv[1].rstrip('/'), sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5], Path(sys.argv[6])
assert urlparse(BASE).hostname in ('127.0.0.1', 'localhost'), 'loopback only'
OUT.mkdir(parents=True, exist_ok=True)
ENV = dict(os.environ, NWEB_PM_URL=BASE, NWEB_PM_TOKEN_FILE=TOKEN, NWEB_PM_CONFIG=os.devnull)
GOAL = '素材库与原型设计器'
log = []


def pm(*a):
    r = subprocess.run([CLI, *a], env=ENV, capture_output=True, text=True)
    assert r.returncode == 0, r.stdout + r.stderr
    return json.loads(r.stdout or '{}')


def note(k, v):
    log.append({k: v}); print(k, json.dumps(v, ensure_ascii=False))


def stored(i):
    with sqlite3.connect('file:%s?mode=ro' % DB, uri=True) as c:
        return c.execute('SELECT progress_max FROM nweb_collab_ticket WHERE id=?', (i,)).fetchone()[0]


with sync_playwright() as p:
    b = p.chromium.launch(executable_path=str(Path.home() / '.local/bin/headless-chrome'))
    ctx = b.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=2, service_workers='block', locale='zh-CN')
    page = ctx.new_page(); errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    a = json.load(open(OWNER))
    r = ctx.request.post(BASE + '/api/auth/signin', data={'username': a['username'], 'password': a['password']}, headers={'origin': BASE}); del a
    assert r.ok, r.status
    tk = lambda i: ctx.request.get(BASE + '/api/collab/tickets/' + i).json()['ticket']
    fields = lambda i: {k: tk(i).get(k) for k in ('release', 'goal', 'appBuild', 'progressMax')}
    prod = [x for x in ctx.request.get(BASE + '/api/collab/board?project=all').json()['products'] if x['id'] == 'developer'][0]
    note('product', prod); assert prod['prodVersion'], prod
    x, y, _ = prod['prodVersion'].split('.'); nxt = '%s.%d.0' % (x, int(y) + 1)
    # 1. two Developer tickets in the next release, grouped under one goal; one of them ships an App build
    t1 = 'T-007'
    t2 = pm('ticket', 'new', '--project', 'developer', '--type', 'feature', '--title', '原型设计器接进打磨对话')['ticket']['id']
    for t in (t1, t2):
        pm('ticket', 'release', t, '--set', nxt)
        pm('ticket', 'set', t, '--goal', GOAL)
    pm('ticket', 'set', t1, '--app-build')
    f1, f2 = fields(t1), fields(t2); note(t1, f1); note(t2, f2)
    assert f1['goal'] == GOAL and f2['goal'] == GOAL and f1['appBuild'] is True and f2['appBuild'] is None, (f1, f2)
    # 2. progressMax: two build lanes done -> the highest; one more lane found -> the live number drops, the highest stays (stored too)
    for l in ('L1', 'L2'): pm('ticket', 'lane', t2, l, '--kind', 'hermes', '--title', l, '--state', 'done')
    top = fields(t2)['progressMax']; note('progressMax after two lanes done', [top, stored(t2)])
    assert top and top > 0 and stored(t2) == top
    pm('ticket', 'lane', t2, 'L3', '--kind', 'hermes', '--title', 'L3', '--state', 'todo')
    after = fields(t2)['progressMax']; note('progressMax after one more lane', [after, stored(t2)])
    assert after == top and stored(t2) == top
    # 3. the board on this backend
    page.goto(BASE + '/?lang=zh'); page.wait_for_selector('#cbk', timeout=30000); page.wait_for_function("CFS.loaded&&document.querySelector('.rvtop .rvrow')", timeout=30000); page.wait_for_timeout(800)
    rows = page.evaluate("[...document.querySelectorAll('.rvtop .rvrow')].map(e=>e.innerText.replace(/\\s+/g,' ').trim())"); note('rows', rows)
    assert any(r.startswith(GOAL) for r in rows) and any(('Developer ' + nxt) in r for r in rows), rows
    info = page.evaluate("id=>{const i=rvInfo(CBD.tk(cbS(),id));return{pct:i.pct,rework:i.rework}}", t2); note('rvInfo ' + t2, info)
    assert info == {'pct': top, 'rework': True}, info
    page.screenshot(path=str(OUT / 'live-gaps__1-board.png'))
    page.locator('.rvtop [data-rvopen="developer"]').click(); page.wait_for_selector('#rvS .rvsb'); page.wait_for_timeout(500)
    hd = page.inner_text('#rvS .rvhd'); note('sheet head', hd); assert '网页＋App 包' in hd, hd
    rw = page.evaluate("[...document.querySelectorAll('#rvS .rvtk[data-rvtk]')].filter(e=>e.querySelector('.cbchip.rec')).map(e=>e.dataset.rvtk)"); note('rework in sheet', rw)
    assert rw == [t2], rw
    page.screenshot(path=str(OUT / 'live-gaps__2-sheet.png'))
    page.locator('#rvS [data-l3x]').click(); page.wait_for_timeout(400)
    page.locator('.rvtop [data-rvopen^="g:developer:"]').click(); page.wait_for_selector('#rvS .rvsb'); page.wait_for_timeout(500)
    g = page.inner_text('#rvS'); note('goal sheet', g.replace('\n', ' | ')); assert '还差什么：' in g and t1 in g and t2 in g, g
    page.screenshot(path=str(OUT / 'live-gaps__3-goal-sheet.png'))
    page.locator('#rvS [data-l3x]').click(); page.wait_for_timeout(400)
    # 4. clear: no goal, no App build
    pm('ticket', 'set', t1, '--no-goal', '--no-app-build')
    f1 = fields(t1); note(t1 + ' cleared', f1); assert f1['goal'] is None and f1['appBuild'] is False, f1
    note('errors', errors); assert not errors, errors
    b.close()
(OUT / 'live-gaps.json').write_text(json.dumps(log, ensure_ascii=False, indent=1))
