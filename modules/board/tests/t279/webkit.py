"""T-279 WebKit check: one combined quota ring on the board top bar, per-account bars at the bottom of the quota pop-up.
usage: webkit.py <before build> <after build> <quota .php> <pulse.json> <evidence dir> [<budget quota json>]
Real Developer HTTP/SQLite (fixture.mjs), real quota snapshot. Prints ring/bar values next to the API values;
ring and bars use the weekly window (budget.py quota_port: pool left = sum of (100 - weekly used)); a full 5h window is a note.
With the budget.py quota output of the same moment, the ring must match its pools within 1 point.
saves home + pop-up-bottom shots per build x theme x viewport and composes before|after pairs."""
import json, subprocess, sys
from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw, ImageFont

before, after, php, pulse, ev = sys.argv[1:6]
budget = json.loads(Path(sys.argv[6]).read_text()) if len(sys.argv) > 6 else None
ev = Path(ev); ev.mkdir(parents=True, exist_ok=True)
fixture = Path(__file__).with_name('fixture.mjs')
VIEWS = {'duo': (466, 678), 'ipad': (1133, 744)}
errors = []


def check(ok, msg):
    print(('ok   ' if ok else 'FAIL ') + msg, flush=True)
    if not ok:
        errors.append(msg)


GEOM = '''() => {
  const bad = [], box = e => e.getBoundingClientRect();
  const pop = document.querySelector('.aiu-pop'); if (!pop) return ['no pop'];
  const P = box(pop.closest('#chm') || pop);
  for (const row of pop.querySelectorAll('.aiu-a')) {
    const kids = [...row.children].map(box);
    for (let i = 1; i < kids.length; i++) if (kids[i].left < kids[i - 1].right - 0.5) bad.push('overlap in ' + row.innerText);
    for (const k of kids) if (k.left < P.left - 0.5 || k.right > P.right + 0.5) bad.push('outside pop: ' + row.innerText);
    for (const e of row.querySelectorAll('.aiu-an,.aiu-ax')) if (e.scrollWidth > e.clientWidth + 1) bad.push('cut: ' + e.innerText);
  }
  const M = box(document.getElementById('chm')); if (M.top < 0 || M.bottom > innerHeight + 0.5) bad.push('pop-up past the screen edge ' + M.top + '..' + M.bottom);
  for (const id of ['cbProjectName', 'cbPageBtn']) { const e = document.getElementById(id); if (e && e.offsetWidth) { const b = box(e); if (M.top < b.bottom - 0.5) bad.push('pop-up top ' + M.top + ' above top bar ' + id + ' bottom ' + b.bottom); } }
  const I = document.getElementById('imin'); if (I && I.offsetWidth) { const b = box(I); if (M.bottom > b.top + 0.5) bad.push('pop-up bottom ' + M.bottom + ' below message bar top ' + b.top); }
  const L = pop.querySelector('.aiu-acc .aiu-a:last-child'); if (L) { const l = box(L); if (l.bottom > Math.min(P.bottom, innerHeight) + 0.5) bad.push('last line not visible after scroll'); }
  const R = document.querySelector('#aiuRings');
  if (R && R.offsetWidth) { const r = box(R); for (const id of ['cbProjectName', 'cbPageBtn']) { const e = document.getElementById(id); if (e && e.offsetWidth) { const b = box(e); if (b.right > r.left + 0.5 && b.left < r.right && b.bottom > r.top && b.top < r.bottom) bad.push('ring overlaps ' + id); } } }
  return bad; }'''


def run(build, tag, browser, results):
    srv = subprocess.Popen(['node', str(fixture), build, php, pulse], cwd=fixture.parents[4], stdout=subprocess.PIPE, text=True)
    try:
        head = srv.stdout.readline().split()
        assert head and head[0] == 'READY', head
        origin = 'http://127.0.0.1:' + head[1]
        for theme in ['light', 'dark']:
            for vn, (w, h) in VIEWS.items():
                ctx = browser.new_context(viewport={'width': w, 'height': h}, color_scheme=theme, service_workers='block')
                ctx.route('**/*', lambda r: r.continue_() if r.request.url.startswith(origin + '/') else r.abort())
                assert ctx.request.post(origin + '/__fixture/login').ok
                page = ctx.new_page(); page.set_default_timeout(15000)
                page.add_init_script("localStorage.setItem('nweb.cb.seen', JSON.stringify({developer:1}))")
                page.goto(origin + '/?lang=zh')
                page.wait_for_function('typeof cfOn==="function" && cfOn() && CFS.loaded')
                page.wait_for_selector('#aiuRings:not([hidden]) .aiur-i')
                page.wait_for_timeout(800)
                api = page.request.get(origin + '/api/collab/ai-usage').json()['rows']
                ring = page.evaluate('''() => { const b = document.querySelector('#aiuRings'); return { n: b.querySelectorAll('.aiur-i').length, aria: b.getAttribute('aria-label'),
                  dash: [...b.querySelectorAll('.aiur-v')].map(c => c.getAttribute('stroke-dasharray')) } }''')
                page.screenshot(path=ev / f'{tag}-{vn}-{theme}-home.png', animations='disabled')
                page.click('#aiuRings')
                page.wait_for_selector('.aiu-pop')
                page.wait_for_timeout(500)
                page.evaluate('''() => { const p = document.querySelector('.aiu-pop'); let e = p; while (e && e !== document.body) { if (e.scrollHeight > e.clientHeight + 1 && getComputedStyle(e).overflowY !== 'visible') e.scrollTop = e.scrollHeight; e = e.parentElement; }
                  const last = p.lastElementChild; if (last) last.scrollIntoView({ block: 'end' }); }''')
                page.wait_for_timeout(300)
                bars = page.evaluate('''() => [...document.querySelectorAll('.aiu-acc .aiu-a')].map(r => ({ name: r.querySelector('.aiu-an').innerText, text: r.querySelector('.aiu-ax').innerText,
                  width: r.querySelector('.aiu-b i') ? r.querySelector('.aiu-b i').style.width : null }))''')
                geom = page.evaluate(GEOM) if tag == 'after' else []
                edges = page.evaluate('''() => { const b = e => e && e.offsetWidth ? e.getBoundingClientRect() : null, M = b(document.getElementById('chm')), P = document.querySelector('.aiu-pop'),
                  T = ['cbProjectName', 'cbPageBtn'].map(i => b(document.getElementById(i))).filter(Boolean), I = b(document.getElementById('imin')), L = b(document.querySelector('.aiu-acc .aiu-a:last-child'));
                  return { popTop: M.top, popBottom: M.bottom, popLeft: M.left, popRight: M.right, topBarBottom: T.length ? Math.max(...T.map(r => r.bottom)) : null, msgBarTop: I ? I.top : null,
                    lastLineBottom: L ? L.bottom : null, scrolls: P.scrollHeight > P.clientHeight, radius: getComputedStyle(document.getElementById('chm')).borderBottomLeftRadius, vh: innerHeight } }''')
                page.screenshot(path=ev / f'{tag}-{vn}-{theme}-pop.png', animations='disabled')
                results[(tag, theme, vn)] = {'api': api, 'ring': ring, 'bars': bars, 'geom': geom, 'edges': edges}
                ctx.close()
    finally:
        srv.terminate(); srv.wait()


def left(r):
    w = [w for w in r.get('windows') or [] if w['k'] == 'weekly']
    return w[0]['left'] if w else None


def full5h(r):
    return any(w['k'] == '5h' and w['left'] <= 0 for w in r.get('windows') or [])


def compose(theme, vn):
    imgs = [[Image.open(ev / f'{t}-{vn}-{theme}-{k}.png') for t in ('before', 'after')] for k in ('home', 'pop')]
    w, h = imgs[0][0].size
    pad, lab = 16, 34
    out = Image.new('RGB', (2 * w + 3 * pad, 2 * (h + lab) + 3 * pad), (40, 40, 44) if theme == 'dark' else (235, 235, 240))
    d = ImageDraw.Draw(out)
    try:
        font = ImageFont.truetype('/System/Library/Fonts/Hiragino Sans GB.ttc', 20)
    except OSError:
        font = ImageFont.load_default()
    names = {'home': '首页顶栏', 'pop': '额度弹窗滚到底'}
    for ri, k in enumerate(('home', 'pop')):
        for ci, t in enumerate(('改前', '改后')):
            x, y = pad + ci * (w + pad), pad + ri * (h + lab + pad)
            d.text((x, y + 4), f'{t} · {names[k]}', fill=(255, 255, 255) if theme == 'dark' else (20, 20, 20), font=font)
            out.paste(imgs[ri][ci], (x, y + lab))
    p = ev / f'T-279-{vn}-{theme}-前后对比.png'
    out.save(p)
    return p


with sync_playwright() as pw:
    browser = pw.webkit.launch()
    print('engine webkit', browser.version, flush=True)
    res = {}
    run(before, 'before', browser, res)
    run(after, 'after', browser, res)
    browser.close()

for (tag, theme, vn), r in sorted(res.items()):
    api = r['api']
    vals = [left(x) for x in api]
    known = [v for v in vals if v is not None]
    avg = sum(known) / len(known) if known else None
    print(f'{tag:6} {theme:5} {vn:4} rings={r["ring"]["n"]} aria={r["ring"]["aria"]!r}')
    if tag == 'after':
        print('   edges', json.dumps(r['edges']))
    if tag == 'after':
        check(r['ring']['n'] == 1, f'{theme} {vn}: exactly one ring')
        check(avg is not None and f'{round(avg)}%' in (r['ring']['aria'] or ''), f'{theme} {vn}: ring {r["ring"]["aria"]} = combined {avg}')
        if r['ring']['dash']:
            check(abs(float(r['ring']['dash'][0].split()[0]) - avg * 69.115 / 100) < 0.01, f'{theme} {vn}: ring arc {r["ring"]["dash"][0]} matches {avg:.2f}%')
        order = [x for x in api if x['sub'] == 'Claude'] + [x for x in api if x['sub'] != 'Claude']
        bars = r['bars']
        check(len(bars) == len(order) + 1, f'{theme} {vn}: {len(bars)} lines = {len(order)} accounts + balance')
        for x, b in zip(order, bars):
            v = left(x)
            out = v is not None and v <= 0
            want = '未知' if v is None else '本周已用完' if out else f'剩 {round(v)}%'   # T-313: the 5h note is its own line (.aiu-5h), checked by t313/webkit.py
            wantw = '0%' if v is None or out else f'{max(0, min(100, v))}%'
            check(b['text'] == want and b['width'] == wantw, f'{theme} {vn}: {b["name"]} shows {b["text"]} / bar {b["width"]} (data: windows={[(w["k"], w["left"]) for w in x["windows"] or []]})')
        check(bars and bars[-1]['name'] == 'GPT 按量余额', f'{theme} {vn}: last line {bars[-1] if bars else None}')
        check(not r['geom'], f'{theme} {vn}: no overlap/cut/overflow {r["geom"]}')
        e = r['edges']
        check(e['lastLineBottom'] is not None and e['lastLineBottom'] <= e['popBottom'] - 4, f'{theme} {vn}: last line {e["lastLineBottom"]} fully inside pop-up bottom {e["popBottom"]}')
        if budget:
            P = budget['pools']; n = sum(len([a for a in P[k]['accounts'] if a.get('week_used') is not None]) for k in P)
            b = sum(P[k]['remaining_pct'] or 0 for k in P) / n if n else None
            check(b is not None and avg is not None and abs(avg - b) <= 1, f'{theme} {vn}: ring {avg} vs budget.py pools {b} (n={n}, at {budget.get("at_text")})')

for theme in ['light', 'dark']:
    for vn in VIEWS:
        print('pair', compose(theme, vn))
print('RESULT', 'FAIL' if errors else 'PASS', len(errors))
sys.exit(1 if errors else 0)
