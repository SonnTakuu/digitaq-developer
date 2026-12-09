"""Short-screen T-122 regression against the isolated real backend.

With the nine synthetic tickets in the 显示检查样例 goal (T-161 replay fixture):
  python frontend/tests/t122/sheet.py http://127.0.0.1:<port> <test-login.json>
Requires Playwright WebKit, Chromium and Pillow. VC_CHROMIUM can select a local executable.
"""
import io
import json
import os
from pathlib import Path
import sys
from urllib.parse import urlparse

from PIL import Image
from playwright.sync_api import sync_playwright

base, credentials = sys.argv[1:]
assert urlparse(base).hostname == '127.0.0.1', 'disposable test backend only'
key = 'g:board:显示检查样例'
ids = ['T-003', 'T-004', *[f'T-{i:03}' for i in range(10, 17)]]
body = (20, 120, 373, 456)  # Interior only; ignore the rounded outside corners.


def pixels(page):
    return Image.open(io.BytesIO(page.screenshot())).convert('RGB').crop(body).tobytes()


with sync_playwright() as pw:
    for engine in ('webkit', 'chromium'):
        executable = os.environ.get('VC_CHROMIUM') if engine == 'chromium' else None
        browser = getattr(pw, engine).launch(executable_path=executable)
        ctx = browser.new_context(viewport={'width': 393, 'height': 480}, is_mobile=True,
                                  has_touch=True, reduced_motion='reduce', service_workers='block')
        with Path(credentials).open() as f:
            user = json.load(f)
        response = ctx.request.post(base + '/api/auth/signin', headers={'Origin': base},
                                    data={k: user[k] for k in ('username', 'password')})
        del user
        assert response.ok, response.status
        page = ctx.new_page()
        page.goto(base + '/?cbpage=rel')
        entry = page.locator(f'[data-rvopen="{key}"]')
        entry.wait_for()
        assert page.evaluate('k=>!cbS().demo && rvGoal(k).L.map(t=>t.id).sort()', key) == ids
        entry.click()
        sheet, scroller = page.locator('#rvS .sheet'), page.locator('#rvSb')
        sheet.wait_for()
        sheet.evaluate('''async e=>{await document.fonts.ready;
          await Promise.allSettled(e.getAnimations({subtree:true})
            .filter(a=>Number.isFinite(a.effect?.getComputedTiming().endTime)).map(a=>a.finished))}''')
        assert sheet.evaluate('e=>e.clientHeight===e.scrollHeight'), f'{engine}: the reading surface itself scrolls'
        close = sheet.locator('button[data-l3x]')
        assert close.evaluate('e=>parseFloat(getComputedStyle(e).borderTopLeftRadius)>=e.offsetHeight/2')
        rows = sheet.locator('[data-rvtk]')
        assert rows.count() == 9
        for fraction in (0, .5, 1):
            scroller.evaluate('(e,f)=>e.scrollTo({top:(e.scrollHeight-e.clientHeight)*f,behavior:"instant"})', fraction)
            assert scroller.evaluate('''(e,f)=>e.scrollHeight>e.clientHeight &&
              Math.abs(e.scrollTop-(e.scrollHeight-e.clientHeight)*f)<=1 && getComputedStyle(e).maskImage==='none' ''', fraction)
            assert sheet.evaluate('e=>e.clientHeight===e.scrollHeight && getComputedStyle(e).maskImage==="none"')
            if fraction != .5:
                row = rows.last if fraction else rows.first
                assert row.locator(':scope > b').evaluate('''e=>{const r=e.getBoundingClientRect(),s=e.closest('#rvSb').getBoundingClientRect();
                  return r.top>=s.top && r.bottom<=s.bottom && e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}''')
            before = pixels(page)
            underlay = page.locator('#rvV')
            underlay.evaluate('e=>e.style.setProperty("visibility","hidden","important")')
            assert before == pixels(page), f'{engine}: underlying release page changes the sheet body at {fraction}'
            underlay.evaluate('e=>e.style.removeProperty("visibility")')
        close.click()
        sheet.wait_for(state='detached')
        page.evaluate("()=>{cbS().tickets.filter(t=>t.goal==='显示检查样例').slice(1).forEach(t=>t.goal='');cbPaint()}")
        entry.click()
        assert rows.count() == 1
        assert scroller.evaluate('e=>e.scrollHeight===e.clientHeight && getComputedStyle(e).maskImage==="none"')
        print(f'{engine}: nine rows at start/middle/end, and short control passed')
        browser.close()
