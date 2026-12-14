#!/usr/bin/env python3
"""核查文档缺陷 1 的回归：素材面板里每一件通用组件（含原来「还不支持」的 22 件）都能拖进画面、选中不报错、属性栏能改、
自动存（版本号涨）、撤销后「重做」可点、「操作」里画得出（不出现「还不支持的组件」）。鼠标，电脑宽。

    python generic.py --base http://127.0.0.1:18996 --login data/demo-owner.json --out 证据目录
"""
import argparse, json, os, sys
from playwright.sync_api import sync_playwright
ap = argparse.ArgumentParser(); ap.add_argument('--base', default='http://127.0.0.1:18996'); ap.add_argument('--login', required=True); ap.add_argument('--out', required=True)
a = ap.parse_args(); os.makedirs(a.out, exist_ok=True)
IGNORE = ('/api/media/config', '/api/emby/binding', '/api/admin/media', '/api/collab/ai-usage', '/api/collab/ideas')
with sync_playwright() as p:
    br = p.chromium.launch(executable_path=os.path.expanduser('~/.local/bin/headless-chrome'))
    ctx = br.new_context(viewport={'width': 1440, 'height': 900})
    cred = json.load(open(a.login))
    assert ctx.request.post(a.base + '/api/auth/signin', data={'username': cred['username'], 'password': cred['password']}, headers={'origin': a.base}).ok
    pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append('pageerror: ' + str(e)))
    pg.on('console', lambda m: m.type == 'error' and not m.text.startswith('Failed to load resource') and errs.append('console: ' + m.text))
    pg.on('response', lambda r: r.status >= 400 and not any(x in r.url for x in IGNORE) and errs.append('http %d %s' % (r.status, r.url.replace(a.base, ''))))
    ev = pg.evaluate
    pg.goto(a.base + '/design'); pg.wait_for_selector('#dzList [data-dzsl=new]', timeout=30000)
    pg.click('#dzList [data-dzsl=new]'); pg.click('#dzsh [data-dzgo=blank]')
    pg.wait_for_function("window.DZ && DZ.base && document.getElementById('dzApp') && document.getElementById('dzApp').isConnected", timeout=30000); pg.wait_for_timeout(500)
    if not ev("!!document.querySelector('#dzApp .dz-left')"): pg.click('#dzApp [data-dz=lrail]')
    parts = ev("DZ.PAL.filter(function(e){return e.kind!=='layout' && e.t!=='Placeholder'}).map(function(e){return e.t})")
    print('素材面板：%d 件（容器以外）' % len(parts), '其中拼好的块 %d 件' % ev("DZ.PAL.filter(function(e){return e.asm}).length"))
    bad = {}
    for t in parts:
        root = ev("window.AdvDoc.pageRoot(DZ.base, DZ.page).id"); r0 = ev("DZ.server.rev")
        pg.fill('#dzApp .dz-left #dzq', '')
        for k in range(4):   # 自动存回来会整页重画：元素换了就重找
            try:
                src = pg.locator('#dzApp .dz-left [data-pal="%s"]' % t).first; src.scroll_into_view_if_needed(timeout=3000)
                dst = pg.locator('.dz-stage .dz-frame [data-n="%s"]' % root).first.bounding_box()
                src.drag_to(pg.locator('.dz-stage .dz-frame [data-n="%s"]' % root).first, target_position={'x': dst['width'] / 2, 'y': dst['height'] - 30}, timeout=5000); break
            except Exception:
                if k == 3: raise
                pg.wait_for_timeout(300)
        pg.wait_for_timeout(500)
        for _ in range(40):
            if ev("DZ.save") == 'ok' and ev("DZ.server.rev") > r0: break
            pg.wait_for_timeout(100)
        nid = ev("DZ.sel"); why = []
        if ev("DZ.server.rev") <= r0: why.append('拖入没存')
        if not nid or ev("(window.AdvDoc.find(DZ.base,%r)||{}).t" % nid) != t: why.append('没选中新块')
        else:
            bb = pg.locator('.dz-stage .dz-frame [data-n="%s"]' % nid).first.bounding_box()
            if not bb or bb['width'] < 4 or bb['height'] < 4: why.append('画面上几乎看不见（%s）%s' % (bb and '%dx%d' % (bb['width'], bb['height']), ev("(function(){var e=document.querySelector('.dz-stage .dz-frame [data-n=%s]');if(!e)return '没有节点';var o=[];var x=e;while(x&&!x.classList.contains('dz-frame')){var c=getComputedStyle(x);if(c.display==='none'||x.getBoundingClientRect().height<2)o.push((x.className||x.tagName)+':'+c.display);x=x.parentElement}return e.outerHTML.slice(0,160)+' | '+o.join(' ')})()" % nid)))
            else: pg.mouse.dblclick(bb['x'] + min(bb['width'] / 2, 40), bb['y'] + min(bb['height'] / 2, 20)); pg.wait_for_timeout(300)
            if ev("DZ.sel") != nid: why.append('点它没选中（选中了 %s）' % ev("DZ.sel"))
            if ev("DZ.rtab") != 'prop' and pg.locator('#dzApp [data-dzrt=prop]').count(): pg.click('#dzApp [data-dzrt=prop]'); pg.wait_for_timeout(200)
            if not ev("!!document.querySelector('#dzApp .dz-rail .dq-insp-ttl')"): why.append('属性栏没出来')
            f = pg.locator('#dzApp .dz-rail [data-dzin=text]').first
            if f.count() and f.is_visible():
                r1 = ev("DZ.server.rev"); f.click(); f.fill(''); pg.keyboard.type('改过 ' + t[-6:])
                for _ in range(80):
                    if ev("DZ.save") == 'ok' and ev("DZ.server.rev") > r1: break
                    pg.wait_for_timeout(100)
                if ev("DZ.server.rev") <= r1: why.append('改字没存（%s）' % ev("DZ.save"))
            pg.keyboard.press('Escape')
        tri = ev("[].filter.call(document.querySelectorAll('.dz-stage .dz-frame'),function(f){return /还不支持/.test(f.textContent)}).length")
        if tri: why.append('编辑画面里「还不支持」')
        if why: bad[t] = why
    # 撤销、重做
    pg.click('#dzApp [data-dz=undo]'); pg.wait_for_timeout(800)
    redo_ok = ev("!document.querySelector('#dzApp [data-dz=redo]').disabled")
    if redo_ok: pg.click('#dzApp [data-dz=redo]'); pg.wait_for_timeout(800)
    # 操作
    pg.click('#dzApp [data-dztool=use]'); pg.wait_for_timeout(1200)
    nosup = ev("(function(){var h=document.querySelector('.dz-try');return h?(h.textContent.match(/还不支持的组件：[\\w.\\-]+/g)||[]):['没有试用画面']})()")
    pg.screenshot(path=os.path.join(a.out, 'generic-use.png'), full_page=False)
    pg.click('#dzApp [data-dztool=edit]'); pg.wait_for_timeout(400); pg.screenshot(path=os.path.join(a.out, 'generic-edit.png'))
    pg.reload(); pg.wait_for_function("window.DZ && DZ.base && document.getElementById('dzApp') && document.getElementById('dzApp').isConnected", timeout=30000)
    kept = ev("Object.keys(window.AdvDoc.index(DZ.base)).length")
    print('有问题的件：', json.dumps(bad, ensure_ascii=False) if bad else '无')
    print('撤销后重做可点：', redo_ok, '；操作里「还不支持」：', nosup or '无', '；刷新后节点数：', kept)
    print('脚本报错：', errs or '无')
    br.close(); sys.exit(1 if (bad or errs or nosup or not redo_ok) else 0)
