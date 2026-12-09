"""T-206 WebKit check on Developer's real HTTP/SQLite (isolated DB on 127.0.0.1, synthetic data).
usage: webkit.py <build dir> <evidence dir>
1. saying the report ask in the board PM chat opens the report (three phrasings, within 10 s, line still delivered);
2. only a version-matched release (publication credential) is in 已上线可验;
3. regressions: button opens the report, a number opens the card, closing the card returns to the same place."""
import json, subprocess, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright

build, ev = Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve()
ev.mkdir(parents=True, exist_ok=True)
fixture = Path(__file__).with_name('fixture.mjs')
PHRASES = ['报告现在的情况', '现在什么情况', '报告一下进度']
errors, log = [], []


def check(ok, msg):
    print(('ok   ' if ok else 'FAIL ') + msg, flush=True)
    log.append(('ok' if ok else 'FAIL', msg))
    if not ok:
        errors.append(msg)


def groups(page):
    return page.evaluate('''() => Object.fromEntries(Array.from(document.querySelectorAll('#reportScroll section')).map(s =>
      [s.querySelector('.cbpufold').innerText.replace(/\\s*\\d+\\s*$/, '').trim(), Array.from(s.querySelectorAll('.rrow .cbchip')).map(x => x.dataset.rid)]))''')


with sync_playwright() as pw:
    browser = pw.webkit.launch()
    print('engine', browser.browser_type.name, browser.version, flush=True)
    for theme in ['light', 'dark']:
        srv = subprocess.Popen(['node', str(fixture), str(build)], cwd=fixture.parents[4], stdout=subprocess.PIPE, text=True)
        try:
            head = srv.stdout.readline().split(' ', 2)
            assert head[0] == 'READY', head
            origin, ids = 'http://127.0.0.1:' + head[1], json.loads(head[2])
            print(theme, origin, ids, flush=True)
            ctx = browser.new_context(viewport={'width': 1280, 'height': 900}, color_scheme=theme, service_workers='block')
            ctx.route('**/*', lambda r: r.continue_() if r.request.url.startswith(origin + '/') else r.abort())
            assert ctx.request.post(origin + '/__fixture/login').ok
            page = ctx.new_page(); page.set_default_timeout(10000)
            page.add_init_script("localStorage.setItem('nweb.cb.seen', JSON.stringify({developer:1}))")
            page.goto(origin + '/?lang=zh')
            page.wait_for_function('typeof cfOn==="function" && cfOn() && CFS.loaded')
            start = page.locator('.cbReportStart:visible').first
            start.wait_for()
            # facts straight from the API
            board = {t['id']: t for t in page.request.get(origin + '/api/collab/board?project=all').json()['tickets']}
            check(board[ids['A']]['verification'] is None, f"{theme} API: {ids['A']} (lanes done, prod reach on, no release card) has no verification")
            check((board[ids['B']]['verification'] or {}).get('version') == '9.9.9', f"{theme} API: {ids['B']} (release card 9.9.9 = prod 9.9.9) verification 9.9.9")
            # regression 1: the button opens the report
            start.click()
            page.wait_for_selector('#reportScroll .rlead')
            g = groups(page)
            print(theme, 'groups', json.dumps(g, ensure_ascii=False), flush=True)
            check(g.get('已上线可验') == [ids['B']], f"{theme} report: 已上线可验 = {g.get('已上线可验')} (want only {ids['B']})")
            check(ids['A'] in g.get('进行中', []), f"{theme} report: {ids['A']} is in 进行中, not 已上线可验")
            page.screenshot(path=ev / f't206-open-{theme}.png', animations='disabled')
            # regression 2: a number opens the card; 3: closing it returns to the same place
            sc = page.locator('#reportScroll')
            sc.evaluate('e => e.scrollTop = Math.min(240, e.scrollHeight - e.clientHeight)')
            y0 = sc.evaluate('e => e.scrollTop')
            chip = page.locator('#reportScroll .rrow .cbchip').nth(8)
            rid = chip.get_attribute('data-rid')
            chip.click()
            page.locator('#cbW').wait_for()
            page.wait_for_timeout(400)
            check(page.locator('#reportS').count() == 0 and page.locator('#cbW').is_visible(), f'{theme} number {rid} opens its card')
            page.screenshot(path=ev / f't206-card-{theme}.png', animations='disabled')
            page.locator('#cbwx').click()
            page.wait_for_selector('#reportS')
            page.wait_for_timeout(300)
            y1 = page.locator('#reportScroll').evaluate('e => e.scrollTop')
            focus = page.evaluate('document.activeElement?.dataset?.rid || ""')
            check(y1 == y0 and focus == rid, f'{theme} close card: report back at scrollTop {y1} (was {y0}), focus on {focus or "-"}')
            page.screenshot(path=ev / f't206-back-{theme}.png', animations='disabled')
            page.locator('#reportExit').click()
            page.wait_for_selector('#reportS', state='detached')
            # 1: say it in the PM chat
            conv = page.evaluate('CH.cur')
            for i, phrase in enumerate(PHRASES):
                page.locator('#imta').fill(phrase)
                page.evaluate('''() => { window.__t206 = { t0: performance.now() };
                  new MutationObserver((_, o) => { const s = document.getElementById('reportS');
                    if (s && !__t206.open) __t206.open = performance.now() - __t206.t0;
                    if (s && s.querySelector('.rlead')) { __t206.ready = performance.now() - __t206.t0; o.disconnect(); } })
                  .observe(document.body, { childList: true, subtree: true }); }''')
                page.keyboard.press('Enter')
                try:
                    page.wait_for_selector('#reportScroll .rlead', timeout=10000)
                    m = page.evaluate('window.__t206')
                except Exception:
                    m = page.evaluate('window.__t206')
                popped = 'ready' in m and m['ready'] < 10000
                check(popped, f"{theme} say 「{phrase}」: report shell (正在整理…) after {m.get('open', -1):.0f} ms, filled after {m.get('ready', -1):.0f} ms (limit 10000)")
                if popped:
                    page.wait_for_timeout(200)
                    check(groups(page).get('已上线可验') == [ids['B']], f'{theme} say 「{phrase}」: same grouping as the button')
                    if i == 0:
                        page.screenshot(path=ev / f't206-say-report-{theme}.png', animations='disabled')
                    page.locator('#reportExit').click()
                    page.wait_for_selector('#reportS', state='detached')
                    check(page.evaluate('document.activeElement?.id') == 'imta', f'{theme} say 「{phrase}」: closing returns focus to the input')
                page.wait_for_function('!CH.out.length')
                msgs = page.request.get(f'{origin}/api/chat/conversations/{conv}/messages?limit=20').json()['items']
                check(any(x.get('text') == phrase for x in msgs), f'{theme} say 「{phrase}」: the line itself reached the PM conversation (server read-back)')
            # a normal line must not open it
            page.locator('#imta').fill('报告里第三条再看看'); page.keyboard.press('Enter'); page.wait_for_timeout(1500)
            check(page.locator('#reportS').count() == 0, f'{theme} an ordinary line does not open the report')
            ctx.close()
        finally:
            srv.terminate(); srv.wait(10)
    browser.close()
(ev / 'webkit-log.json').write_text(json.dumps(log, ensure_ascii=False, indent=1))
if errors:
    raise SystemExit(f'{len(errors)} FAIL')
print('PASS')
