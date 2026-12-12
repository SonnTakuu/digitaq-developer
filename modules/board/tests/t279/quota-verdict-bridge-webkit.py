"""T-486: from repo root, run with Playwright Python: this_script BUILD_DIR [SCREENSHOT_DIR].
Uses fixture.mjs and synthetic quota inputs; Developer HTTP/SQLite handles the real read path.
"""
import base64
import json
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
import subprocess
import sys
import tempfile

from playwright.sync_api import sync_playwright

FIXTURE = Path(__file__).resolve().with_name('fixture.mjs')
BASE_OK = [
    '够用：剩下的活做得完，不用停派',
    '还剩 1 张卡，约要 20；扣掉最后 5% 的保底能用 65，另有约 45 可再派。',
    '不够时从第 5 级「新大功能」往第 1 级停；合计剩 5% 以下时开发、原型、运维全停。',
]
BRIDGE = 'Claude 12日 23点起断约 5 小时（等 TT 恢复）；按全周额度算，剩下的活做得完。'
BASE_NOT_OK = {
    'warn': ['不够：剩下的活超出可用额度', '剩下的活约要 20，扣掉保底只能用 10；已开跑的卡不停，暂无可停派的卡。'],
    'stop': ['已到停派线：开发、原型、运维全停', '所有额度池合计只剩 4%（5% 以下），只留 PM 和 Supervisor 派卡；回到 5% 以上自动放开。'],
}
VIEWS = [('duo-outer', 466, 678, 'phone', {'side': 'right', 'width': 84}),
         ('ipad', 744, 1133, 'pad', None)]


def pulse(now, kind):
    horizon = 168
    remaining = {'ok': 70, 'warn': 15, 'stop': 4}[kind]
    safe = dict(enabled=True, verdict=dict(ok=True, min=8, at=47),
                values=[max(8, 55 - h) for h in range(horizon + 1)])
    drained = [max(0, 40 - 2*h) if h < 25 else max(10, 53 - (h - 25)/4)
               for h in range(horizon + 1)]
    claude = dict(enabled=True, verdict=dict(ok=False, at=20, gap=5, who='TT'), values=drained)
    gpt = dict(enabled=True, verdict=dict(ok=False, at=22, gap=None, who=None),
               values=[max(0, 44 - 2*h) for h in range(horizon + 1)])
    return dict(v=1, source='T-486 fixture', quota=dict(
        forecast=dict(at=now.isoformat(), start=int(datetime.fromisoformat('2026-12-12T03:00:00+09:00').timestamp() * 1000), horizon=horizon,
                      providers=[dict(id='claude', name='Claude', lines=dict(a=safe, b=claude, c=safe)),
                                 dict(id='gpt', name='OpenAI', lines=dict(a=safe, b=safe, c=gpt))],
                      marks=[dict(p='claude', at=25, text='TT', full='测试周额度账户')]),
        budget=dict(at=now.isoformat(), capacity=100, remaining=remaining, remainingPct=remaining,
                    reserve=5, available=max(0, remaining - 5), need=20,
                    enough=kind == 'ok', stop=kind == 'stop', cards=[dict(
                        title='合成：待办事项', level=3, status='ready', needPct=20)])))


@contextmanager
def backend(build, kind):
    now = datetime.now(timezone.utc)
    epoch = int(now.timestamp())
    usage = dict(claude=dict(attempted_at=epoch, accounts=[dict(
        id='test', name='TT', fetched_at=epoch,
        windows=[dict(key='weekly', seconds=604800, used=30, reset_at=epoch + 36000)])]))
    with tempfile.TemporaryDirectory(prefix='quota-bridge-') as tmp:
        php = Path(tmp) / 'quota.php'
        php.write_text("<?php return json_decode(base64_decode('" +
                       base64.b64encode(json.dumps(usage).encode()).decode() + "'), true);\n")
        snap = Path(tmp) / 'pulse.json'
        snap.write_text(json.dumps(pulse(now, kind)))
        srv = subprocess.Popen(['node', str(FIXTURE), str(build), str(php), str(snap)],
                               cwd=FIXTURE.parents[4], stdout=subprocess.PIPE, text=True)
        try:
            assert srv.stdout is not None
            ready = srv.stdout.readline().split()
            assert ready[:1] == ['READY'], ready
            yield 'http://127.0.0.1:' + ready[1]
        finally:
            srv.terminate()
            srv.wait(timeout=10)


# Measure the actual text fragments, not just the paragraphs' outer boxes.
GEOMETRY = '''(panel, target) => {
  const body = panel.querySelector('.g-qbody'), card = body.querySelector('.g-qv'),
    stop = body.querySelector('.g-fcv.stop'), bounds = body.getBoundingClientRect(),
    issues = {overlap: 0, clipped: 0, overflow: 0};
  const rail = window.NWEB_NATIVE.column?.width || 0;
  if (panel.getBoundingClientRect().right > innerWidth - rail + .5 ||
      body.scrollWidth > body.clientWidth + 1) issues.overflow++;
  let previousBottom = -Infinity;
  const elements = target === 'forecast' ? stop.querySelectorAll(':scope > b, :scope > span') : card.children;
  for (const el of elements) {
    const range = document.createRange(); range.selectNodeContents(el);
    const rects = [...range.getClientRects()];
    if (!rects.length) issues.clipped++;
    for (const r of rects) {
      if (r.left < bounds.left - .5 || r.right > bounds.right + .5) issues.overflow++;
      if (r.top < bounds.top - .5 || r.bottom > bounds.bottom + .5) issues.clipped++;
      if (!el.contains(document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2))) issues.overlap++;
    }
    const box = el.getBoundingClientRect();
    if (card.contains(el) && box.top < previousBottom - .5) issues.overlap++;
    if (card.contains(el)) previousBottom = box.bottom;
  }
  return {viewport: [innerWidth, innerHeight], right: panel.getBoundingClientRect().right,
    scrollTop: body.scrollTop, body: [bounds.top, bounds.bottom],
    stop: stop.getBoundingClientRect().toJSON(), card: card.getBoundingClientRect().toJSON(), issues};
}'''


def check(browser, origin, build, view, kind, shots, failures):
    name, w, h, idiom, column = view
    with browser.new_context(viewport=dict(width=w, height=h), color_scheme='light',
                             locale='zh-CN', service_workers='block') as ctx:
        ctx.route('**/*', lambda route: route.continue_() if route.request.url.startswith(origin + '/') else route.abort())
        assert ctx.request.post(origin + '/__fixture/login').ok
        ctx.add_init_script('window.NWEB_NATIVE=' + json.dumps(dict(
            platform='ios', idiom=idiom, column=column, safe=dict(top=0, right=0, bottom=0, left=0))))
        page = ctx.new_page()
        page.set_default_timeout(10000)
        with page.expect_response(lambda r: '/api/collab/board?' in r.url and r.ok) as response:
            doc = page.goto(origin + '/chat/list?lang=zh', wait_until='domcontentloaded')
        assert doc.body() == (build / 'index.html').read_bytes()
        assert response.value.json()['pulse']['quota']['forecast']['providers'][0]['lines']['b']['verdict']['gap'] == 5
        page.wait_for_function("() => CFS.loaded && AIU.rows?.length && cbPuSnap()?.p?.quota?.budget")
        page.locator('#aiuRings:visible, .g-qr:visible').first.click()
        panel = page.locator('#gQ:not([hidden])')
        card = panel.locator('.g-qv.' + kind)
        card.wait_for()
        stop = panel.locator('.g-fcv.stop')
        assert stop.inner_text().splitlines() == ['Claude', '12日 23点见底，离 TT 恢复差 5 小时']
        texts = card.locator(':scope > *').all_text_contents()
        expected = BASE_OK.copy()
        expected[1] = BRIDGE + ' ' + expected[1]
        want = expected if kind == 'ok' else BASE_NOT_OK[kind]
        passed = texts == want
        print(f'{name} {kind} + stop HTTP {response.value.status}: {"PASS" if passed else "FAIL"} {texts}', flush=True)
        if not passed:
            failures.append(f'{name}: {kind} with outage')
        if kind != 'ok':
            return
        if shots:
            panel.evaluate("el => Promise.allSettled(el.getAnimations({subtree:true}).filter(a=>Number.isFinite(a.effect.getComputedTiming().endTime)).map(a=>a.finished))")
            page.evaluate('document.fonts.ready')
            forecast_geometry = panel.evaluate(GEOMETRY, 'forecast')
            # The short outer viewport needs a scroll to show the whole card.
            if name == 'duo-outer':
                panel.locator('.g-qbody').evaluate('el => { el.scrollTop = 144 }')
            card_geometry = panel.evaluate(GEOMETRY, 'card')
            for label, geometry in [('forecast', forecast_geometry), ('card', card_geometry)]:
                print(f'{name} {label} display {json.dumps(geometry)}', flush=True)
                assert geometry['viewport'] == [w, h] and not any(geometry['issues'].values()), geometry
            page.screenshot(path=shots / f'{name}.png', animations='disabled')
        for pick, outage, bridge in [('0', None, None), ('2', 'OpenAI', 'OpenAI 13日 1点起预计会有一段时间用不了；按全周额度算，剩下的活做得完。')]:
            panel.locator(f'.g-fcest [role="radio"][data-id="{pick}"]').click()
            texts = card.locator(':scope > *').all_text_contents()
            if not outage:
                assert stop.count() == 0
                assert texts == BASE_OK, texts
                print(f'{name} no outage: PASS, all three texts match c24ae62a', flush=True)
            else:
                assert stop.locator('b').inner_text() == outage
                ok = texts[1] == bridge + ' ' + BASE_OK[1]
                print(f'{name} OpenAI outage, no recovery time: {"PASS" if ok else "FAIL"} {texts[1]}', flush=True)
                if not ok:
                    failures.append(f'{name}: unknown recovery bridge')


def main():
    build = Path(sys.argv[1]).resolve()
    shots = Path(sys.argv[2]) if len(sys.argv) > 2 else None
    if shots:
        shots.mkdir(parents=True, exist_ok=True)
    failures = []
    with sync_playwright() as p, p.webkit.launch() as browser:
        print(browser.browser_type.name, browser.version, flush=True)
        for kind in ('ok', 'warn', 'stop'):
            with backend(build, kind) as origin:
                for view in VIEWS if kind == 'ok' else VIEWS[:1]:
                    check(browser, origin, build, view, kind, shots, failures)
    assert not failures, failures


if __name__ == '__main__':
    main()
