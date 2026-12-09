"""WebKit regression against Developer's real HTTP/SQLite. Supply a redacted ticket snapshot."""
import argparse
import hashlib
import json
import subprocess
from datetime import datetime
from pathlib import Path

from playwright.sync_api import TimeoutError as PlaywrightTimeout, sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument('snapshot', type=Path)
parser.add_argument('build', type=Path)
parser.add_argument('evidence', type=Path)
a = parser.parse_args()
a.evidence.mkdir(parents=True, exist_ok=True)
records = json.loads(a.snapshot.read_text())['tickets']
fixture = Path(__file__).with_name('ticket-status-fixture.mjs')
errors = []


def check(pass_, message):
    if not pass_:
        errors.append(message)


def report(page, tag):
    page.locator('.cbReportStart:visible').first.click()
    report = page.locator('#reportScroll > .rlead').inner_text()
    print(f'{theme} {tag} report: {report}', flush=True)
    if tag == 'snapshot':
        page.screenshot(path=a.evidence / f'{theme}-report.png', animations='disabled')
    page.locator('#reportExit').click()
    return report


def walk(page, origin, tag, ticket, expected_step, expected_live=False):
    tid = ticket['id']
    card = page.locator(f'#cbB :is(.cbk1, .cbc1:not(.ans))[data-cbtix="{tid}"]')
    card.wait_for()
    def list_state():
        return card.evaluate('''e => {const s=e.querySelector('.cbrs');return {
          label:s?.querySelector('[aria-label]')?.getAttribute('aria-label') || s?.innerText.trim() || '',
          stage:e.querySelector('.cbk1w')?.innerText || '', history:e.querySelector('.cbk1p')?.innerText || ''}}''')
    before = list_state()
    board_url = page.url
    if tag in ('snapshot','queue','issue'):
        card.screenshot(path=a.evidence / f'{theme}-{tag}-{tid}-list.png', animations='disabled')
    with page.expect_response(lambda r: r.url == f'{origin}/api/collab/tickets/{tid}') as detail_response:
        card.click()
    detail = detail_response.value.json()['ticket']
    board = page.request.get(origin + '/api/collab/board?project=all').json()
    summary = next(t for t in board['tickets'] if t['id'] == tid)
    check(all(summary[k] == detail[k] for k in ('column','step','waitingOn','verification')),
          f'{tag} {tid}: board and detail API disagree on the current facts')
    now = page.locator('#cbW .cbnow')
    if now.locator('..').evaluate('e=>e.matches("details:not([open])")'):
        now.locator('..').locator(':scope > summary').click()
    now.wait_for()
    step, status = now.locator('div > b').all_inner_texts()
    if tag in ('snapshot','queue','issue'):
        now.screenshot(path=a.evidence / f'{theme}-{tag}-{tid}-detail.png', animations='disabled')
    check(step == expected_step, f'{tag} {tid}: step {step!r} != {expected_step!r}')
    if before['stage']:
        check(step in before['stage'], f'{tag} {tid}: list step differs: {before["stage"]!r} vs {step!r}')
    check(before['label'] == status, f'{tag} {tid}: list status {before["label"]!r} != detail {status!r}')
    check(('已上线可验' in status) == expected_live, f'{tag} {tid}: unexpected live state: {status!r}')
    check(bool(detail['verification']) == expected_live, f'{tag} {tid}: the detail API disagrees on verification')
    if tag == 'snapshot':
        check(bool(before['history']), f'{tid}: lost history preview')
        if ticket['understandingPresent']:
            check(page.get_by_text('历史收单复述（脱敏）', exact=True).count() > 0, f'{tid}: missing intake history')
    page.go_back(wait_until='domcontentloaded')
    page.locator('#cbW').wait_for(state='hidden')
    card.wait_for()
    page.goto(board_url, wait_until='domcontentloaded')
    card.wait_for()
    after = list_state()
    check(after['label'] == before['label'], f'{tag} {tid}: changed after back/reload')
    print(json.dumps(dict(theme=theme, scenario=tag, id=tid, before=before, detail=[step,status], after=after,
                          server=dict(column=detail['column'], step=detail['step'], stepSince=detail['stepSince'],
                                      reach=detail['reach'], verification=detail['verification'], lanes=[(l['phase'],l['state'],l['changedAt']) for l in detail['lanes']])), ensure_ascii=False), flush=True)


with sync_playwright() as pw:
    browser = pw.webkit.launch()
    for theme in ['light', 'dark']:
        with subprocess.Popen(['node', str(fixture), str(a.snapshot.resolve()), str(a.build.resolve())], stdout=subprocess.PIPE, text=True) as server:
            try:
                assert server.stdout is not None
                line = server.stdout.readline().strip()
                assert line.startswith('READY '), line
                origin = 'http://127.0.0.1:' + line.split()[1]
                print(browser.browser_type.name, browser.version, origin, theme, flush=True)
                context = browser.new_context(viewport={'width': 1280, 'height': 900}, color_scheme=theme,
                                              reduced_motion='reduce', service_workers='block')
                context.route('**/*', lambda route: route.continue_() if route.request.url.startswith(origin + '/') else route.abort())
                assert context.request.post(origin + '/__fixture/login').ok
                page = context.new_page()
                page.set_default_timeout(7000)
                base = min(l['changedAt'] for t in records for l in t['lanes'] if l['phase'] == 'release')
                base_ms = int(datetime.fromisoformat(base).timestamp()*1000)-1
                seen = json.dumps({t['project']:base_ms for t in records})
                page.add_init_script(f"localStorage.setItem('nweb.cb.seen', {json.dumps(seen)})")
                response = page.goto(origin + '/?lang=zh')
                assert response.ok and hashlib.sha256(response.body()).digest() == hashlib.sha256((a.build/'index.html').read_bytes()).digest()
                page.wait_for_function('typeof cfOn === "function" && cfOn() && CFS.loaded')
                names = {'intake':'收单与复述','integ':'整合测试','release':'衍生为正式服务'}
                for t in records:
                    walk(page, origin, 'snapshot', t, names[t['step']])
                check('0 件已上线可验' in report(page, 'snapshot'), 'snapshot catch-up report mistakes finished execution for live')
                ticket = records[0]
                for scenario, live in [('queue',False),('partial',False),('live',False),('issue',True),('wrong-version',False),('withdraw',False)]:
                    if live:
                        card = page.locator(f'#cbB .cbk1[data-cbtix="{ticket["id"]}"]')
                        card.click()
                        page.locator('#cbW .cbnow').wait_for()
                        page.wait_for_function('CH.es?.readyState === 1')
                    r = context.request.post(origin + '/__fixture/' + scenario, data={'id':ticket['id']})
                    assert r.ok
                    if scenario == 'live':
                        assert r.json()['reach']['prod']['state'] == 'on' and r.json()['verification'] is None
                    if live:
                        assert r.json()['verification']['version'] == '9.9.9'
                        try:
                            page.wait_for_function('''id => document.querySelector(`#cbB .cbc1[data-cbtix="${id}"] .cbrs [aria-label]`)?.getAttribute('aria-label') === '已上线可验'
                                && Array.from(document.querySelectorAll('#cbW .cbnow b')).some(b => b.textContent === '已上线可验')''', arg=ticket['id'], timeout=4000)
                            print(f'{theme} SSE: receipt updated list and open detail without navigation', flush=True)
                        except PlaywrightTimeout:
                            errors.append(f'{theme}: receipt did not update list and open detail together via SSE')
                        page.go_back(wait_until='domcontentloaded')
                        page.locator('#cbW').wait_for(state='hidden')
                    page.reload(wait_until='domcontentloaded')
                    walk(page, origin, scenario, ticket, '衍生为正式服务' if scenario in ('issue','wrong-version','withdraw') else '排队中', live)
                    check(f'{int(live)} 件已上线可验' in report(page, scenario), f'{scenario}: wrong live count in catch-up report')
                context.close()
            finally:
                server.terminate()
                server.wait(timeout=10)
    browser.close()
for e in errors:
    print('FAIL', e)
if errors:
    raise SystemExit(1)
print('PASS: same board/detail facts; list click/detail/back+reload; history; only matching pending card + receipt is verifiable; catch-up grouping (both themes)')
