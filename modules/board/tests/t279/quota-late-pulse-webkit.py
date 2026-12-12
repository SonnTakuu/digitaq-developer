"""T-486 regression (from repo root): python modules/board/tests/t279/quota-late-pulse-webkit.py BUILD_DIR QUOTA_PHP PULSE_JSON

Reuse the T-279 real Developer HTTP/SQLite fixture. PULSE_JSON must include a
fresh quota.forecast with plottable values. Withhold only pulse delivery until
a normal click has opened the quota panel, then reload through the board API.
"""
import json
from pathlib import Path
import subprocess
import sys

from playwright.sync_api import sync_playwright, TimeoutError as PlaywrightTimeout


def check(browser, origin, name, width, height, idiom, column, g293):
    with browser.new_context(viewport={'width': width, 'height': height},
                             locale='zh-CN', service_workers='block') as ctx:
        assert ctx.request.post(origin + '/__fixture/login').ok
        ctx.add_init_script('window.NWEB_NATIVE=' + json.dumps(dict(
            platform='ios', idiom=idiom, column=column,
            safe=dict(top=0, right=0, bottom=0, left=0))))
        page = ctx.new_page()
        released = False

        def board(route):
            if released:
                route.continue_()
                return
            response = route.fetch()
            if response.ok:
                payload = response.json()
                payload['pulse'] = None
                route.fulfill(response=response, json=payload)
            else:
                route.fulfill(response=response)

        ctx.route(origin + '/api/collab/board?*', board)
        page.goto(origin + '/chat/list?lang=zh', wait_until='domcontentloaded')
        page.wait_for_function("() => CFS.loaded && AIU.rows?.length && document.documentElement.classList.contains('g-ready')")
        assert page.evaluate("document.documentElement.classList.contains('g293')") == g293
        assert not page.evaluate('!!cbPuSnap()')
        page.locator('#aiuRings:visible, .g-qr:visible').first.click()
        panel = page.locator('#gQ:not([hidden])')
        panel.wait_for()
        chart = panel.locator('.g-fc .dq-ch')
        before = chart.count()
        assert before == 0
        page.evaluate('window.__t486Panel = document.querySelector("#gQ")')
        released = True
        with page.expect_response(lambda r: '/api/collab/board?' in r.url and r.ok) as arrival:
            page.evaluate('() => cfLoad(true)')
        assert arrival.value.json()['pulse']['quota']['forecast']['providers']
        page.wait_for_function('() => !!cbPuSnap()?.p?.quota?.forecast')
        try:
            chart.wait_for(timeout=3000)
        except PlaywrightTimeout:
            pass  # report both form factors even when one fails
        after = chart.count()
        same_open_panel = page.evaluate('window.__t486Panel === document.querySelector("#gQ:not([hidden])")')
        print(f'{name} g293={g293} HTTP {arrival.value.status}: chart {before}→{after}, same open panel={same_open_panel}', flush=True)
        return after == 1 and chart.is_visible() and same_open_panel


def main():
    fixture = Path(__file__).resolve().with_name('fixture.mjs')
    srv = subprocess.Popen(['node', str(fixture), *sys.argv[1:4]], stdout=subprocess.PIPE, text=True)
    try:
        assert srv.stdout is not None
        head = srv.stdout.readline().split()
        assert head[:1] == ['READY'], head
        origin = 'http://127.0.0.1:' + head[1]
        with sync_playwright() as p, p.webkit.launch() as browser:
            print(f'{browser.browser_type.name} {browser.version}', flush=True)
            cases = [
                ('Duo outer', 466, 678, 'phone', {'side': 'right', 'width': 84}, False),
                ('iPad without rail', 744, 1133, 'pad', None, True),
            ]
            failed = [case[0] for case in cases if not check(browser, origin, *case)]
        assert not failed, f'Forecast did not appear in the open panel: {failed}'
    finally:
        srv.terminate()
        srv.wait(timeout=10)


if __name__ == '__main__':
    main()
