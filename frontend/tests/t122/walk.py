"""T-122 releases + progress at a glance: real-browser walk-through in five widths (real clicks, real touch / mouse drags), on the demo store
with the approved prototype's demo data (demo.js next to this file). The steps are the prototype's test_walk.py
(kit-staging/handover/design-t122-progress-proto/source/), plus: his own expedite / defer request and its answer, the hold-and-drag
(asserted once the card is picked up, never after a fixed wait), a fix that cannot be dragged, the fix card on the release page in percent,
and the phone's "N more" line on one line. Fails on any page error or any write request (the demo store sends nothing).
Usage: python walk.py <base url ending in /> <out dir> [phone,duo-outer,ipad-window,ipad,desk]"""
import json, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE, OUT = sys.argv[1], Path(sys.argv[2])
OUT.mkdir(parents=True, exist_ok=True)
FIX = (Path(__file__).resolve().parent / 'demo.js').read_text()
Q = 'index.html?demo=1&product=collab&lang=zh&cbsim=0&pjsim=0'
SIZES = {'phone': (393, 852), 'duo-outer': (382, 678), 'ipad-window': (507, 1010), 'ipad': (1024, 1366), 'desk': (1440, 900)}
ROWS = "()=>[...document.querySelectorAll('.rvtop .rvrow')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.left>=0&&r.left<innerWidth}).map(e=>e.innerText.replace(/\\s+/g,' ').trim())"
VIS = "s=>[...document.querySelectorAll(s)].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&r.right>0&&r.left<innerWidth}).length"
REL = "id=>CBD.tk(cbS(),id).release"
CARD = '#rvV .cbk1[data-cbtix="%s"]'
report = {}


def load(page, extra=''):
    page.goto(BASE + Q + extra); page.wait_for_selector('#cbk,#rvV'); page.wait_for_timeout(900)
    page.evaluate(FIX); page.wait_for_timeout(500)


def centre(page, tid):
    page.evaluate('id=>document.querySelector(\'#rvV .cbk1[data-cbtix="\'+id+\'"]\').scrollIntoView({block:"center"})', tid)
    page.wait_for_timeout(250)
    b = page.locator(CARD % tid).bounding_box()
    return b['x'] + b['width'] / 2, b['y'] + 18


def target(page, slot):
    b = page.locator('#rvV .rvcol[data-rvslot="%d"]' % slot).bounding_box()
    return b['x'] + b['width'] / 2, b['y'] + min(b['height'] / 2, 160)


def drag(page, tid, slot, touch):
    """Real input: the mouse presses, moves and lets go; a finger presses, holds, moves and lifts (CDP touch events).
    The hold is asserted when the card is picked up (or refused), not after a fixed wait. slot None = a card that must not move."""
    x0, y0 = centre(page, tid)
    assert page.evaluate('([x,y,id])=>{const e=document.elementFromPoint(x,y);return !!e&&!!e.closest(\'[data-cbtix="\'+id+\'"]\')}', [x0, y0, tid]), 'the card is covered'
    picked = "document.getElementById('rvV').classList.contains('drag')"
    refused = "!!document.getElementById('rvT')"
    if touch:
        cdp = page.context.new_cdp_session(page)
        pt = lambda x, y: [{'x': round(x), 'y': round(y), 'id': 1}]
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': pt(x0, y0)})
        page.wait_for_function(picked if slot is not None else refused, timeout=4000)
        if slot is not None:
            x1, y1 = target(page, slot)
            for i in range(1, 9):
                cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': pt(x0 + (x1 - x0) * i / 8, y0 + (y1 - y0) * i / 8)})
            page.wait_for_function("document.querySelector('#rvV .rvcol.over')!=null", timeout=2000)
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
        cdp.detach()
    else:
        page.mouse.move(x0, y0); page.mouse.down(); page.mouse.move(x0 + 9, y0 + 5, steps=3)
        page.wait_for_function(picked if slot is not None else refused, timeout=4000)
        if slot is not None:
            x1, y1 = target(page, slot); page.mouse.move(x1, y1, steps=10)
            page.wait_for_function("document.querySelector('#rvV .rvcol.over')!=null", timeout=2000)
        page.mouse.up()
    page.wait_for_function("!document.getElementById('rvV').classList.contains('drag')&&!document.querySelector('.rvghost')", timeout=2000)


def run(browser, name, w, h):
    seen = {}
    touch = name != 'desk'
    ctx = browser.new_context(viewport={'width': w, 'height': h}, device_scale_factor=2, service_workers='block', has_touch=touch)
    page = ctx.new_page(); errors, writes = [], []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('request', lambda r: writes.append(r.method + ' ' + r.url) if r.method not in ('GET', 'HEAD') else None)
    load(page)
    def inview(sel):
        i = page.evaluate("s=>[...document.querySelectorAll(s)].findIndex(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.left>=0&&r.left<innerWidth})", sel)
        assert i >= 0, sel
        return page.locator(sel).nth(i)
    shot = lambda k: page.screenshot(path=str(OUT / f'{name}__{k}.png'))
    # 1. the row is there without pressing anything
    rows = page.evaluate(ROWS); seen['rows'] = rows
    assert any('Developer 0.12.0' in r and '52%' in r and '待处理 1' in r for r in rows), rows
    narrow = page.evaluate("document.getElementById('cbk').classList.contains('one')"); seen['narrow'] = narrow
    if narrow:
        assert len(rows) == 3, rows
        more = inview('.rvtop [data-rvmore]'); seen['more'] = more.inner_text()
        assert '素材库与原型设计器 31%' in seen['more'], seen['more']   # the goal row sits after the releases
        assert page.evaluate("e=>{const s=e.querySelector('span'),r=s.getClientRects();return r.length===1&&s.getBoundingClientRect().height<30}", more.element_handle()), 'the "N more" line wraps'
    else:
        assert len(rows) == 5, rows
        assert '素材库与原型设计器' in rows[-1] and '31%' in rows[-1] and '等你 1' in rows[-1], rows   # the goal row, last (prototype desk__1-board)
    assert page.evaluate("getComputedStyle(document.querySelector('.rvtop .rvbar')).height") == '3px'
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    shot('1-board')
    if narrow:
        page.locator('#cbt-run').click(); page.wait_for_timeout(600); shot('1b-running')
    card = page.evaluate("(()=>{const c=[...document.querySelectorAll('.cbk1[data-cbtix=\"T-122\"]')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.left>=0&&r.left<innerWidth})[0];return c?c.innerText.replace(/\\s+/g,' '):''})()")
    seen['card'] = card
    assert '返工中' in card, card   # 45% is the highest it reached; the live number is lower
    assert '45%' in card and '在拖这一版' in card and '延到下一版' in card and '继续等' in card and '0.12.0' in card, card
    page.evaluate("(()=>{const c=[...document.querySelectorAll('.cbk1[data-cbtix=\"T-122\"]')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.left>=0&&r.left<innerWidth})[0];c.scrollIntoView({block:'center'})})()"); page.wait_for_timeout(300); shot('1c-card')
    # 2. press the row: the sheet
    inview('.rvtop [data-rvopen="dev"]').click(); page.wait_for_selector('#rvS .rvsb'); page.wait_for_timeout(500)
    body = page.inner_text('#rvS'); seen['sheet'] = body.replace('\n', ' | ')
    assert '待处理 1 · 只发网页' in page.inner_text('#rvS .rvhd'), page.inner_text('#rvS .rvhd')
    for x in ('52%', '待满足的发布条件', '2 项待合并发布', '35 小时', '4 倍', '56%', '本版修复 2 项', '58%', 'T-136', 'T-122', 'T-162', '75%', '45%', '34%'):
        assert x in body, (x, body)
    for label, count in [('2 项在制作', '2'), ('1 项待审阅', '1')]:
        chip = page.locator('#rvS .rvneed [aria-label="'+label+'"]')
        assert chip.inner_text() == count and chip.locator('svg').count() == 1, label
    assert 'T-129' not in body   # fixes folded
    shot('2-sheet')
    page.locator('#rvS [data-rvsfold]').click(); page.wait_for_timeout(250)
    b2 = page.inner_text('#rvS'); assert 'T-129' in b2 and 'T-149' in b2 and '50%' in b2
    rw = page.evaluate("[...document.querySelectorAll('#rvS .rvtk[data-rvtk]')].filter(e=>e.querySelector('.cbchip.rec')).map(e=>e.dataset.rvtk)"); seen['rework'] = rw
    assert rw == ['T-129', 'T-122'], rw   # prototype phone__3-sheet-fixes: the purple 返工中 on T-129 (and T-122)
    assert page.evaluate("getComputedStyle(document.querySelector('#rvS .rvtk[data-rvtk=\"T-129\"] .cbchip.rec')).color") == 'rgb(94, 92, 230)'
    shot('3-sheet-fixes')
    page.locator('#rvS [data-rvsfold]').click(); page.wait_for_timeout(200)
    box = page.locator('#rvS .sheet').bounding_box()
    if name == 'desk':   # a press that starts inside the sheet and ends outside does not close it
        page.mouse.move(box['x'] + 40, box['y'] + 80); page.mouse.down(); page.mouse.move(box['x'] - 60, box['y'] + 80, steps=5); page.mouse.up(); page.wait_for_timeout(250)
        assert page.locator('#rvS').count() == 1
    # 3. the PM's suggestion: in effect at once, can be undone
    page.locator('#rvS [data-rvdefer="T-122"]').click(); page.wait_for_timeout(500)
    b3 = page.inner_text('#rvS'); seen['deferred'] = b3.replace('\n', ' | ')
    assert '56%' in b3 and 'T-122 已延到 0.13.0' in b3 and page.locator('#rvS .rvneed [aria-label="1 项在制作"]').inner_text() == '1' and '撤回' in b3, b3
    assert page.evaluate(REL, 'T-122') == '0.13.0'
    shot('4-deferred')
    page.locator('#rvNt button').click(); page.wait_for_timeout(400)   # undo on the toast
    assert page.evaluate(REL, 'T-122') == '0.12.0' and '52%' in page.inner_text('#rvS .rvhd')
    page.locator('#rvS [data-rvdefer="T-122"]').click(); page.wait_for_timeout(300)
    page.locator('#rvS [data-l3x]').click(); page.wait_for_timeout(2600)
    assert page.locator('#rvS').count() == 0
    rows = page.evaluate(ROWS); assert any('Developer 0.12.0' in r and '56%' in r for r in rows), rows
    # the goal row opens the same sheet: what is still needed, its tickets, no deferral and no fold
    inview('.rvtop [data-rvmore]').click() if narrow else None; page.wait_for_timeout(300)
    inview('.rvtop [data-rvopen^="g:dev:"]').click(); page.wait_for_selector('#rvS .rvsb'); page.wait_for_timeout(400)
    g = page.inner_text('#rvS'); seen['goalSheet'] = g.replace('\n', ' | ')
    assert '素材库与原型设计器' in g and '31%' in g and '还差什么：' in g and 'T-162' in g and 'T-163' in g and '延到下一版' not in g and '只发网页' not in g and '看板里只看这一版' not in g, g
    shot('2b-goal-sheet')
    page.locator('#rvS [data-l3x]').click(); page.wait_for_timeout(400)
    # the way in from the board's progress block, one tap
    load(page)
    assert page.evaluate("document.getElementById('cbPageBtn').querySelector('.cbchev')!=null")
    inview('.rvtop [data-rvgo]').click(); page.wait_for_selector('#rvV'); page.wait_for_timeout(700)
    assert page.evaluate("CB.page") == 'rel' and 'cbpage=rel' in page.url
    heads = page.evaluate("[...document.querySelectorAll('#rvV .rvcol h3 .rvnh')].map(e=>e.innerText.replace(/\\s+/g,' ').trim())"); seen['colHeadsAll'] = heads
    assert heads[0] == '下一版' and heads[1] == '再下一版' and heads[2].startswith('下一大版本'), heads
    ph = page.evaluate("[...document.querySelectorAll('#rvV .rvnph')].map(e=>e.innerText.replace(/\\s+/g,' ').trim())"); seen['productHeads'] = ph
    assert any(x.startswith('Developer 0.12.0') and '现在正式版 0.11.0' in x for x in ph), ph
    assert page.evaluate("parseFloat(getComputedStyle(document.querySelector('#rvV .rvnph>b')).fontSize)") >= 17
    note = page.inner_text('#rvV .rvplan'); seen['noteAll'] = note
    assert '不用设置' in note and '加 1' in note, note
    shot('4b-releases-all')
    page.evaluate("CB.pj='dev';CB.pre=null;cbPaint()"); page.wait_for_timeout(500)
    heads = page.evaluate("[...document.querySelectorAll('#rvV .rvcol h3 .rvnh')].map(e=>[e.querySelector('b').innerText,e.querySelector('small').innerText])"); seen['colHeadsDev'] = heads
    assert [x[0] for x in heads] == ['0.12.0', '0.13.0', '1.0.0'] and heads[0][1] == '下一版' and heads[1][1] == '再下一版', heads
    note = page.inner_text('#rvV .rvplan'); assert '现在正式版 0.11.0' in note and '0.12.0' in note and '不用设置' in note, note
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    # the fix card on the release page reads in percent and opens
    fc = page.locator('#rvV [data-rvfold="dev|0.12.0"]'); fc.scroll_into_view_if_needed(); t = fc.inner_text(); seen['fixCard'] = t.replace('\n', ' | ')
    assert '本版修复 2 项' in t and '58%' in t and '已好' not in t, t
    page.evaluate("document.querySelector('#rvV .rvplan').scrollIntoView()"); page.wait_for_timeout(300)
    shot('4c-releases-dev')
    fc.click(); page.wait_for_timeout(300); assert page.locator('#rvV .rvfxl [data-cbtix="T-129"]').count() == 1
    fc.click(); page.wait_for_timeout(200)
    page.evaluate("CB.pj='all';CB.pre=null;cbPaint()"); page.wait_for_timeout(300)
    # 4. the release page: same row, same place; the heading carries the same bar; the card that was moved can be moved back
    load(page, '&cbpage=rel')
    rows = page.evaluate(ROWS); seen['relRows'] = rows
    assert any('Developer 0.12.0' in r and '52%' in r for r in rows), rows
    heads = page.evaluate("[...document.querySelectorAll('#rvV .rvrh')].map(e=>e.innerText.replace(/\\s+/g,' ').trim())"); seen['relHeads'] = heads
    assert any('52%' in x for x in heads), heads
    assert any(x.startswith('这一版进度') and '等你 1 · 只发网页' in x for x in heads), heads          # Developer 0.12.0: no App build
    assert any('网页＋App 包' in x for x in heads), heads                                            # NWEB 0.12.0: T-006 / T-007 ship an App build
    sums = page.evaluate("[...document.querySelectorAll('#rvV .rvsum')].map(e=>e.innerText)"); seen['relSums'] = sums
    assert sums and all(x.endswith(' · 只发网页') for x in sums if '张' in x), sums
    assert '出 App 包' in page.inner_text(CARD % 'T-006') and '出 App 包' not in page.inner_text(CARD % 'T-163')
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    shot('5-releases')
    page.locator('#rvV .rvrh[data-rvopen="dev"]').click(); page.wait_for_selector('#rvS .rvsb'); page.wait_for_timeout(400)
    page.locator('#rvS [data-rvdefer="T-122"]').click(); page.wait_for_timeout(300)
    page.locator('#rvS [data-l3x]').click(); page.wait_for_timeout(300)
    c = page.locator(CARD % 'T-122'); c.scroll_into_view_if_needed(); t = c.inner_text(); seen['movedCard'] = t.replace('\n', ' | ')
    assert '已延到 0.13.0 · 原定 0.12.0' in t and '改回' in t and '已延' in t, t
    assert page.evaluate("id=>document.querySelector('#rvV .cbk1[data-cbtix=\"'+id+'\"]').closest('.rvcol').dataset.rvslot", 'T-122') == '1'
    shot('6-moved-card')
    c.locator('[data-rvback]').click(); page.wait_for_timeout(400)
    assert page.evaluate(REL, 'T-122') == '0.12.0' and page.evaluate("CB.det") in (None, '')
    # 5. "keep waiting" folds the suggestion away
    c = page.locator(CARD % 'T-122'); c.scroll_into_view_if_needed(); c.locator('[data-rvwait]').click(); page.wait_for_timeout(300)
    assert page.locator(CARD % 'T-122' + ' [data-rvdefer]').count() == 0
    # 6. his own request: hold a feature card and drag it to the next release = "requested, waiting for PM"; the PM answers; a fix cannot move
    drag(page, 'T-163', 0, touch)
    assert page.evaluate("id=>CBD.tk(cbS(),id).releaseRequest.action+':'+CBD.tk(cbS(),id).releaseRequest.state", 'T-163') == 'urgent:pending'
    c = page.locator(CARD % 'T-163'); t = c.inner_text(); seen['askedCard'] = t.replace('\n', ' | ')
    assert '已请求 · PM 安排中' in t and '已请求加急进 0.12.0 · PM 调整后生效' in t and '撤回' in t, t
    assert page.evaluate("document.querySelector('#rvV .cbk1[data-cbtix=\"T-163\"]').classList.contains('rvpend')")
    assert page.evaluate("document.querySelector('#rvV .cbk1[data-cbtix=\"T-163\"]').closest('.rvcol').dataset.rvslot") == '0'
    c.scroll_into_view_if_needed(); shot('8-asked')
    c.locator('[data-rva^="cancel:"]').click(); page.wait_for_timeout(300)
    assert page.evaluate("id=>CBD.tk(cbS(),id).releaseRequest", 'T-163') is None
    drag(page, 'T-163', 0, touch)
    page.evaluate("RV.tq.splice(0).forEach(f=>f())"); page.wait_for_timeout(400)   # the PM answers
    assert page.evaluate(REL, 'T-163') == '0.12.0'
    c = page.locator(CARD % 'T-163'); c.scroll_into_view_if_needed(); t = c.inner_text(); seen['answeredCard'] = t.replace('\n', ' | ')
    assert '已加急 · 原定 0.13.0 · PM：好，已排好。' in t and '改回' in t, t
    assert 'T-163 已排到 0.12.0' in page.inner_text('#cbF'), page.inner_text('#cbF')
    shot('9-answered')
    page.locator('#rvV [data-rvfold="dev|0.12.0"]').click(); page.wait_for_timeout(300)   # open the fixes, hold one
    drag(page, 'T-129', None, touch)   # a fix: refused with one line, stays where it is
    assert '修复必须随下一版发' in page.inner_text('#rvT') and page.evaluate(REL, 'T-129') == '0.12.0'
    assert page.evaluate("(()=>{const r=document.getElementById('rvT').getBoundingClientRect();return r.height<=44&&r.left>=0&&r.right<=innerWidth})()")
    page.wait_for_timeout(500)   # the click that ends a refused hold is eaten for 450 ms (so that it does not open the ticket)
    # 7. a ticket line in the sheet opens the existing ticket window, which says which release it is in
    inview('.rvtop [data-rvopen="dev"]').click(); page.wait_for_selector('#rvS .rvsb'); page.wait_for_timeout(300)
    page.locator('#rvS [data-rvtk="T-136"]').click(); page.wait_for_function("CB.det==='T-136'", timeout=5000); page.wait_for_timeout(400)
    win = page.inner_text('#cbW'); seen['ticketWindow'] = win.replace('\n', ' | ')[:400]
    assert '排在哪一版' in win and '0.12.0 · 下一版' in win and '75%' in win and '缓发' in win, win
    shot('7-ticket')
    seen['errors'], seen['writes'] = errors, writes
    assert not errors and not writes, (errors, writes)
    ctx.close(); return seen


with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, executable_path=str(Path.home() / '.local/bin/headless-chrome'))
    only = sys.argv[3].split(',') if len(sys.argv) > 3 else list(SIZES)
    for name in only:
        w, h = SIZES[name]
        try: report[name] = run(browser, name, w, h); print('ok', name)
        except Exception as e: report[name] = {'FAIL': repr(e)[:1500]}; print('FAIL', name, repr(e)[:1500])
    browser.close()
(OUT / 'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=1))
sys.exit(0 if all('FAIL' not in v for v in report.values()) else 1)
