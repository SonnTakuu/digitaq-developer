"""T-314 WebKit check: board project bar (ui.scope-chips) + page view switch (ui.segment .dq-vs), activity-log project bar, Kit page view switch.
usage: webkit.py <before build> <after build> <evidence dir> [before label] [after label]
Real Developer HTTP/SQLite (t314/fixture.mjs, 5 synthetic projects, 10 tickets, 10 cards, 5 answered).
For each scene (board / feed / kit) x viewport (402x874 phone, 1133x744 iPad/desktop, 466x678 Duo outer web size) x theme
saves before / after screenshots, a before|after pair, and runs tools/visual-check/checks.js; display errors inside the changed
region (top bar / activity filter row / Kit view row) must be 0 on the after build. Then clicks through the after build at 1133 and 402.
"""
import json, subprocess, sys
from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw, ImageFont

before, after, ev = sys.argv[1:4]
lb = sys.argv[4] if len(sys.argv) > 4 else 'before'
la = sys.argv[5] if len(sys.argv) > 5 else 'after'
ev = Path(ev); ev.mkdir(parents=True, exist_ok=True)
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
CHECKS = (ROOT / 'tools/visual-check/checks.js').read_text(encoding='utf-8')
VPS = {'phone402': (402, 874), 'ipad1133': (1133, 744), 'duo466': (466, 678)}
SCENES = {'board': ('/?lang=zh', '#imth'), 'feed': ('/?lang=zh&cbpage=feed', '.fdnbar'), 'kit': ('/?lang=zh&cbpage=kit', '.kit-sel,.kitvs')}
# ui.scope-chips (stable, 产品决定 方案 A) scrolls sideways with the scrollbar hidden on purpose: the 「›」 key and the edge fade
# say there is more (kit spec). Its options are exempt from clipped-by-ancestor; audit() instead fails a bar that hides options without the 「›」.
VC_OPTS = {'ignore': [{'selector': '.dq-scope-sc', 'kinds': ['clipped-by-ancestor'], 'why': 'ui.scope-chips 横滑条：隐藏滚动条是组件定稿写法，右端「›」＋渐隐提示还有更多'}]}
ERR = {'overlap-controls', 'overlap-control-text', 'overlap-text', 'text-clipped', 'text-overflow', 'outside-container', 'offscreen',
       'page-hscroll', 'clipped-by-ancestor', 'hidden-takes-space', 'script-error'}
errors, report = [], {'scenes': {}, 'clicks': {}}


def check(ok, msg):
    print(('ok   ' if ok else 'FAIL ') + msg, flush=True)
    if not ok:
        errors.append(msg)


def server(build):
    srv = subprocess.Popen(['node', str(HERE / 'fixture.mjs'), build], cwd=ROOT, stdout=subprocess.PIPE, text=True)
    head = srv.stdout.readline().split()
    assert head and head[0] == 'READY', head
    return srv, 'http://127.0.0.1:' + head[1]


def open_page(browser, origin, vp, theme, path):
    ctx = browser.new_context(viewport={'width': vp[0], 'height': vp[1]}, color_scheme=theme, service_workers='block')
    ctx.route('**/*', lambda r: r.continue_() if r.request.url.startswith(origin + '/') else r.abort())
    assert ctx.request.post(origin + '/__fixture/login').ok
    pg = ctx.new_page(); pg.set_default_timeout(15000)
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script("localStorage.setItem('nweb.cb.seen', JSON.stringify({developer:1}))")
    pg.goto(origin + path)
    pg.wait_for_function('typeof cfOn==="function" && cfOn() && CFS.loaded')
    pg.wait_for_timeout(1500)
    return ctx, pg, errs


def audit(pg, sel):
    region = pg.evaluate('''sel => { const L=[...document.querySelectorAll(sel)].filter(e=>e.offsetWidth); if(!L.length) return null;
      const r=L.map(e=>e.getBoundingClientRect()); return [Math.min(...r.map(x=>x.left)),Math.min(...r.map(x=>x.top)),Math.max(...r.map(x=>x.right)),Math.max(...r.map(x=>x.bottom))] }''', sel)
    res = pg.evaluate(CHECKS, VC_OPTS)
    # the reasoned exception only holds if every scope bar that hides options shows the 「›」 (or has scrolled, then the left fade)
    hid = pg.evaluate('''() => [...document.querySelectorAll('.dq-scope-row:not([data-mode=menu]) .dq-scope-sc')].filter(s => s.offsetWidth && s.scrollWidth > s.clientWidth + 1)
      .map(s => { const b = s.closest('.dq-scope'), m = b.querySelector('.dq-scope-more'); return {more: b.classList.contains('l-more'), less: b.classList.contains('l-less'),
        moreShown: !!m && getComputedStyle(m).opacity !== '0' && getComputedStyle(m).visibility !== 'hidden' && m.getBoundingClientRect().width > 0} })''')
    out = [{'kind': 'scope-hidden-without-more', 'msg': json.dumps(h), 'rects': None, 'inRegion': True} for h in hid if not ((h['more'] and h['moreShown']) or h['less'])]
    for i in res['issues']:
        if i.get('severity') != 'error' or i['kind'] not in ERR:
            continue
        hit = region is None or any(x < region[2] + 2 and x + w > region[0] - 2 and y < region[3] + 2 and y + h > region[1] - 2 for x, y, w, h in i.get('rects') or [])
        out.append({'kind': i['kind'], 'msg': i.get('msg', '')[:200], 'rects': i.get('rects'), 'inRegion': hit})
    return region, out


def pair(a, b, path, title):
    A, B = Image.open(a), Image.open(b)
    pad, top = 16, 46
    W = A.width + B.width + pad * 3; H = max(A.height, B.height) + top + pad
    im = Image.new('RGB', (W, H), (250, 250, 250)); d = ImageDraw.Draw(im)
    try:
        f = ImageFont.truetype('/System/Library/Fonts/Hiragino Sans GB.ttc', 18)
    except Exception:
        f = ImageFont.load_default()
    d.text((pad, 12), f'改前 {lb}', fill=(40, 40, 40), font=f)
    d.text((pad * 2 + A.width, 12), f'改后 {la}', fill=(40, 40, 40), font=f)
    d.text((W - pad - 360, 12), title, fill=(120, 120, 120), font=f)
    im.paste(A, (pad, top)); im.paste(B, (pad * 2 + A.width, top)); im.save(path)


def shoot_all(browser, build, tag):
    srv, origin = server(build)
    try:
        for sc, (path, sel) in SCENES.items():
            for vn, vp in VPS.items():
                for theme in ['light', 'dark']:
                    ctx, pg, errs = open_page(browser, origin, vp, theme, path)
                    if sc == 'kit':
                        pg.wait_for_selector('#kitlist', timeout=15000); pg.wait_for_timeout(600)
                    f = ev / f'{sc}-{vn}-{theme}-{tag}.png'
                    pg.screenshot(path=str(f))
                    region, iss = audit(pg, sel)
                    st = {'region': region, 'inRegion': [i for i in iss if i['inRegion']], 'total': len(iss), 'pageErrors': errs}
                    if tag == 'after' and sc == 'board' and pg.evaluate("document.querySelector('.dq-scope-row') && document.querySelector('.dq-scope-row').dataset.mode") == 'menu':
                        pg.click('.dq-scope-mbtn'); pg.wait_for_timeout(400)
                        pg.screenshot(path=str(ev / f'{sc}-{vn}-{theme}-{tag}-menu.png'))
                        r2, i2 = audit(pg, '#imth,.dq-scope-menu')
                        st['menuOpen'] = [i for i in i2 if i['inRegion']]
                    report['scenes'][f'{sc}/{vn}/{theme}/{tag}'] = st
                    ctx.close()
    finally:
        srv.terminate(); srv.wait()


def clicks(browser, build):
    srv, origin = server(build)
    try:
        for vn in ['ipad1133', 'phone402']:
            print('clicks', vn, flush=True)
            vp = VPS[vn]; R = report['clicks'][vn] = {}
            ctx, pg, errs = open_page(browser, origin, vp, 'light', '/?lang=zh')
            pg.wait_for_selector('.dq-scope-row')
            mode = pg.evaluate("document.querySelector('.dq-scope-row').dataset.mode")
            vmode = pg.evaluate("document.querySelector('.cbscvs .dq-vs-wrap').dataset.vs")
            R['modes'] = {'projectBar': mode, 'viewSwitch': vmode}
            # 1 switch project
            if mode == 'menu':
                pg.click('.dq-scope-mbtn'); pg.click('.dq-scope-menu [data-id="nweb"]')
            else:
                pg.click('.dq-scope-o[data-id="nweb"]')
            pg.wait_for_timeout(600)
            got = pg.evaluate('''() => ({pj: CB.pj, cards: [...document.querySelectorAll('#cbk [data-cbtix]')].map(e => e.textContent).filter(t => /示例事项/.test(t)).map(t => (t.match(/(Developer|NWEB|Sora|TYDD|MINI) 示例/)||[])[1]),
              checked: (document.querySelector('.dq-scope-o[aria-checked=true]')||{}).dataset.id, mb: (document.querySelector('.dq-scope-mbtn')||{}).textContent})''')
            R['project'] = got
            check(got['pj'] == 'nweb' and got['checked'] == 'nweb' and got['cards'] and all(c == 'NWEB' for c in got['cards'] if c), f'{vn}: project bar -> NWEB, board shows NWEB cards only {got}')
            pg.screenshot(path=str(ev / f'click-{vn}-1-project-nweb.png'))
            if mode == 'menu':
                pg.click('.dq-scope-mbtn'); pg.click('.dq-scope-menu [data-id="all"]')
            else:
                pg.click('.dq-scope-o[data-id="all"]')
            pg.wait_for_timeout(500)
            check(pg.evaluate('CB.pj') == 'all', f'{vn}: back to all projects')
            # 2 three pages via the view switch
            seen = []
            for k in ['feed', 'digest', 'board']:
                if vmode == 'menu':
                    pg.click('.cbscvs .dq-vs-mbtn'); pg.click(f'.dq-vs-menu [data-id="{k}"]')
                else:
                    pg.click(f'.cbscvs .dq-vs-o[data-id="{k}"]')
                pg.wait_for_timeout(700)
                st = pg.evaluate("({page: CB.page, url: new URL(location.href).searchParams.get('cbpage'), checked: (document.querySelector('.cbscvs .dq-vs-o[aria-checked=true]')||{}).dataset.id, content: !!document.querySelector(CB.page==='feed'?'.fdnbar':CB.page==='digest'?'#cbPageContent':'#cbk')})")
                seen.append(st)
                check(st['page'] == k and st['checked'] == k and st['content'], f'{vn}: view switch -> {k} {st}')
                pg.screenshot(path=str(ev / f'click-{vn}-2-page-{k}.png'))
            R['pages'] = seen
            # 3 activity log filter
            if vmode == 'menu':
                pg.click('.cbscvs .dq-vs-mbtn'); pg.click('.dq-vs-menu [data-id="feed"]')
            else:
                pg.click('.cbscvs .dq-vs-o[data-id="feed"]')
            pg.wait_for_selector('.fdnbar .fdnsc .dq-scope-row'); pg.wait_for_timeout(500)
            fm = pg.evaluate("document.querySelector('.fdnbar .fdnsc .dq-scope-row').dataset.mode")
            if fm == 'menu':
                pg.click('.fdnsc .dq-scope-mbtn'); pg.click('.fdnsc .dq-scope-menu [data-id="sora"]')
            else:
                pg.click('.fdnsc .dq-scope-o[data-id="sora"]')
            pg.wait_for_timeout(1200)
            fd = pg.evaluate('''() => ({pj: FEED.pj, todo: [...document.querySelectorAll('#fdng-todo .fdnr h3')].map(e => e.textContent), done: [...document.querySelectorAll('#fdng-done .fdnr h3')].map(e => e.textContent),
              log: [...document.querySelectorAll('.cbfe .cbfe-t')].map(e => e.textContent).slice(0, 6), keysLeft: document.querySelector('.fdnseg').getBoundingClientRect().left, barLeft: document.querySelector('.fdnsc').getBoundingClientRect().left,
              barTop: document.querySelector('.fdnsc').getBoundingClientRect().top, keysTop: document.querySelector('.fdnseg').getBoundingClientRect().top, mode: document.querySelector('.fdnsc .dq-scope-row').dataset.mode})''')
            R['feed'] = fd
            check(fd['pj'] == 'sora' and fd['todo'] + fd['done'] and all('Sora' in x for x in fd['todo'] + fd['done']), f'{vn}: activity log project bar -> Sora, groups list Sora only {fd}')
            check(fd['keysLeft'] < fd['barLeft'] or fd['barTop'] > fd['keysTop'], f'{vn}: 待处理/已处理 keys stay left, project bar follows or wraps below')
            pg.screenshot(path=str(ev / f'click-{vn}-3-feed-sora.png'))
            # 4 new project action (and the global page as an option) on the board
            pg.goto(origin + '/?lang=zh'); pg.wait_for_function('typeof cfOn==="function" && cfOn() && CFS.loaded'); pg.wait_for_timeout(1200)
            if mode == 'menu':
                pg.click('.dq-scope-mbtn'); pg.click('.dq-scope-menu [data-act="new"]')
            else:
                pg.click('.dq-scope-act[data-act="new"]')
            pg.wait_for_timeout(500)
            dlg = pg.evaluate("!!document.querySelector('.pjnd')")
            check(dlg, f'{vn}: 「＋ 新项目」 opens the new-project dialog')
            pg.screenshot(path=str(ev / f'click-{vn}-4-new-project.png'))
            if dlg:
                pg.click('[data-pjnd="0"]'); pg.wait_for_timeout(300)
            # 5 chat list filter: the list is not part of Developer (brand chat:false -> html.prodnl -> #iml display:none)
            R['chatList'] = pg.evaluate("({prodnl: document.documentElement.classList.contains('prodnl'), imlDisplay: getComputedStyle(document.getElementById('iml')).display, imttlVisible: !!document.getElementById('imttl') && document.getElementById('imttl').getClientRects().length > 0 && getComputedStyle(document.getElementById('imttl')).visibility !== 'hidden'})")
            R['pageErrors'] = errs
            own = [x for x in errs if 'access control checks' not in x]   # /api/chat/presence from the fixture origin: the same on the before build
            check(not own, f'{vn}: no page errors {own}')
            ctx.close()
    finally:
        srv.terminate(); srv.wait()


with sync_playwright() as p:
    b = p.webkit.launch()
    import os
    if not os.environ.get('T314_CLICKS_ONLY'):
        shoot_all(b, before, 'before')
        shoot_all(b, after, 'after')
    clicks(b, after)
    b.close()

for sc in ([] if __import__('os').environ.get('T314_CLICKS_ONLY') else SCENES):
    for vn in VPS:
        for theme in ['light', 'dark']:
            a, c = ev / f'{sc}-{vn}-{theme}-before.png', ev / f'{sc}-{vn}-{theme}-after.png'
            pair(a, c, ev / f'pair-{sc}-{vn}-{theme}.png', f'{sc} · {vn} · {theme} · WebKit')
            st = report['scenes'][f'{sc}/{vn}/{theme}/after']
            bad = st['inRegion'] + st.get('menuOpen', [])
            check(not bad, f'display check {sc}/{vn}/{theme} after: {len(bad)} errors in the changed region {bad[:3]}')
(ev / 'visual-check-report.json').write_text(json.dumps(report, ensure_ascii=False, indent=1))
print('errors:', len(errors))
sys.exit(1 if errors else 0)
