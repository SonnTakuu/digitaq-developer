"""T-313 WebKit check: the combined quota ring counts what can be used NOW (dispatch-gate rule, 产品决定).
usage: webkit.py <before build> <after build> <pulse.json> <evidence dir>
Real Developer HTTP/SQLite (t279/fixture.mjs) with two synthetic quota snapshots written fresh at run time:
  A  pool empty: account 4 5h used 100 / week used 48, other three Claude week used 100, GPT plan week used 100
     -> ring empty, hint and pop-up top say when the first account comes back, account 4 line says 5h full + HH:MM
  B  account 4 5h used 40 / week used 48 (rest as A) -> ring = weekly room average (52/5 = 10%), not 0
Saves home / pop-up top / pop-up bottom per build x theme for A and composes before|after pairs."""
import base64, json, subprocess, sys, time
from datetime import datetime, timezone, timedelta
from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw, ImageFont

before, after, pulse, ev = sys.argv[1:5]
ev = Path(ev); ev.mkdir(parents=True, exist_ok=True)
fixture = Path(__file__).parents[1] / 't279' / 'fixture.mjs'
W, Hh = 466, 678
H = 3600
errors = []
JST = timezone(timedelta(hours=9))


def check(ok, msg):
    print(('ok   ' if ok else 'FAIL ') + msg, flush=True)
    if not ok:
        errors.append(msg)


def snapshot(h5, path):
    n = int(time.time())
    cw = lambda used, reset: {'key': 'weekly', 'seconds': 604800, 'used': used, 'reset_at': reset}
    idle = {'key': '5h', 'seconds': 18000, 'used': 0, 'reset_at': None}
    d = {'updated_at': n - 20,
         'accounts': [{'id': 'g1', 'username': 'plan@example.test', 'windows': [{'seconds': 604800, 'used': 100, 'reset_at': n + 100 * H}],
                       'reset_credits': {'available_count': 0}, 'auto_reset': 'disabled'}],
         'claude': {'attempted_at': n - 20, 'accounts': [
             {'id': 'max3', 'name': 'example.com Ultra ③', 'fetched_at': n - 20, 'windows': [idle, cw(100, n + 40 * H)]},
             {'id': 'pro', 'name': 'example.com Ultra ②', 'fetched_at': n - 20, 'windows': [idle, cw(100, n + 130 * H)]},
             {'id': 'ultra', 'name': 'Gmail Ultra', 'fetched_at': n - 20, 'windows': [cw(100, n + 30 * H)]},
             {'id': 'acc4', 'name': 'Claude OAuth · 账户 4', 'fetched_at': n - 20,
              'windows': [{'key': '5h', 'seconds': 18000, 'used': h5, 'reset_at': n + 2 * H + 600}, cw(48, n + 5 * H)]}]}}
    Path(path).write_text("<?php return json_decode(base64_decode('" + base64.b64encode(json.dumps(d).encode()).decode() + "'), true);\n")
    return d


GEOM = '''() => {
  const bad = [], box = e => e.getBoundingClientRect(), pop = document.querySelector('.aiu-pop'), P = box(document.getElementById('chm'));
  for (const row of pop.querySelectorAll('.aiu-a, .aiu-r')) {
    const kids = [...row.children].map(box);
    for (let i = 1; i < kids.length; i++) if (kids[i].top < kids[i - 1].bottom - 0.5 && kids[i].left < kids[i - 1].right - 0.5) bad.push('overlap in ' + row.innerText);
    for (const k of kids) if (k.left < P.left - 0.5 || k.right > P.right + 0.5) bad.push('outside pop: ' + row.innerText);
    for (const e of row.querySelectorAll('.aiu-an,.aiu-ax,.aiu-5h,.aiu-n b')) if (e.scrollWidth > e.clientWidth + 1) bad.push('cut: ' + e.innerText);
  }
  return bad; }'''


def shoot(page, path):
    page.screenshot(path=path, animations='disabled')


def run(build, tag, browser, php, case, res):
    srv = subprocess.Popen(['node', str(fixture), build, php, pulse], cwd=fixture.parents[4], stdout=subprocess.PIPE, text=True)
    try:
        head = srv.stdout.readline().split()
        assert head and head[0] == 'READY', head
        origin = 'http://127.0.0.1:' + head[1]
        for theme in ['light', 'dark']:
            ctx = browser.new_context(viewport={'width': W, 'height': Hh}, color_scheme=theme, service_workers='block')
            ctx.route('**/*', lambda r: r.continue_() if r.request.url.startswith(origin + '/') else r.abort())
            assert ctx.request.post(origin + '/__fixture/login').ok
            page = ctx.new_page(); page.set_default_timeout(15000)
            page.add_init_script("localStorage.setItem('nweb.cb.seen', JSON.stringify({developer:1}))")
            page.goto(origin + '/?lang=zh')
            page.wait_for_function('typeof cfOn==="function" && cfOn() && CFS.loaded')
            page.wait_for_selector('#aiuRings:not([hidden]) .aiur-i')
            page.wait_for_timeout(800)
            ring = page.evaluate('''() => { const b = document.querySelector('#aiuRings'); return { aria: b.getAttribute('aria-label'), title: b.getAttribute('title'),
              arcs: [...b.querySelectorAll('.aiur-v')].map(c => c.getAttribute('stroke-dasharray')) } }''')
            pre = f'{case}-{tag}-{theme}'
            shoot(page, ev / f'{pre}-home.png')
            page.click('#aiuRings'); page.wait_for_selector('.aiu-pop'); page.wait_for_timeout(500)
            top = page.evaluate("() => { const r = document.querySelector('.aiu-pop > .aiu-r'); return r ? r.innerText : null }")
            shoot(page, ev / f'{pre}-poptop.png')
            page.evaluate('''() => { const p = document.querySelector('.aiu-pop'); p.scrollTop = p.scrollHeight; }''')
            page.wait_for_timeout(300)
            acc = page.evaluate('''() => [...document.querySelectorAll('.aiu-acc .aiu-a')].map(r => ({ name: r.querySelector('.aiu-an').innerText,
              text: r.querySelector('.aiu-ax').innerText, note: r.querySelector('.aiu-5h') ? r.querySelector('.aiu-5h').innerText : null }))''')
            geom = page.evaluate(GEOM)
            shoot(page, ev / f'{pre}-popend.png')
            res[(case, tag, theme)] = {'ring': ring, 'top': top, 'acc': acc, 'geom': geom}
            ctx.close()
    finally:
        srv.terminate(); srv.wait()


def compose(theme):
    keys = [('home', '首页顶栏（环）'), ('poptop', '点开额度：顶部'), ('popend', '点开额度：各账户')]
    imgs = [[Image.open(ev / f'A-{t}-{theme}-{k}.png') for t in ('before', 'after')] for k, _ in keys]
    w, h = imgs[0][0].size
    pad, lab = 16, 34
    out = Image.new('RGB', (2 * w + 3 * pad, len(keys) * (h + lab + pad) + pad), (40, 40, 44) if theme == 'dark' else (235, 235, 240))
    d = ImageDraw.Draw(out)
    try:
        font = ImageFont.truetype('/System/Library/Fonts/Hiragino Sans GB.ttc', 20)
    except OSError:
        font = ImageFont.load_default()
    for ri, (k, name) in enumerate(keys):
        for ci, t in enumerate(('改前', '改后')):
            x, y = pad + ci * (w + pad), pad + ri * (h + lab + pad)
            d.text((x, y + 4), f'{t} · {name}', fill=(255, 255, 255) if theme == 'dark' else (20, 20, 20), font=font)
            out.paste(imgs[ri][ci], (x, y + lab))
    p = ev / f'T-313-{theme}-前后对比.png'
    out.save(p)
    return p


res, data = {}, {}
with sync_playwright() as pw:
    browser = pw.webkit.launch()
    print('engine webkit', browser.version, flush=True)
    for case, h5 in (('A', 100), ('B', 40)):
        for tag, build in (('before', before), ('after', after)):
            php = ev / f'{case}-quota.php'
            data[case] = snapshot(h5, php)   # fresh timestamps for every server run
            run(build, tag, browser, str(php), case, res)
    browser.close()

for k, r in sorted(res.items()):
    print(*k, json.dumps(r, ensure_ascii=False))

hm = lambda s: datetime.fromtimestamp(s, JST).strftime('%H:%M')
for theme in ('light', 'dark'):
    a = res[('A', 'after', theme)]
    back = hm(data['A']['claude']['accounts'][3]['windows'][0]['reset_at'])
    want = f'此刻全部账户都用不了，{back} 恢复'
    check(not a['ring']['arcs'], f'A {theme}: ring empty (arcs {a["ring"]["arcs"]})')
    check(a['ring']['aria'] == 'AI 额度：' + want and a['ring']['title'] == a['ring']['aria'], f'A {theme}: hint {a["ring"]["aria"]!r} / title {a["ring"]["title"]!r}')
    check(a['top'] == want, f'A {theme}: pop-up top {a["top"]!r}')
    acc4 = [x for x in a['acc'] if '账户 4' in x['name']]
    check(acc4 and acc4[0]['text'] == '剩 52%' and acc4[0]['note'] == f'5 小时已到顶，{back} 恢复', f'A {theme}: account 4 line {acc4}')
    check(sum(x['text'] == '本周已用完' for x in a['acc']) == 4, f'A {theme}: other 3 Claude + GPT plan say week spent')
    check(not a['geom'], f'A {theme}: no overlap/cut {a["geom"]}')
    b = res[('A', 'before', theme)]
    print(f'A {theme} before: hint {b["ring"]["aria"]!r} arcs {b["ring"]["arcs"]}')
    B = res[('B', 'after', theme)]; Bb = res[('B', 'before', theme)]
    check(B['ring']['aria'] == 'AI 额度，合计剩 10%' and B['ring']['arcs'] and B['ring']['arcs'][0].startswith('7.19 '), f'B {theme}: ring {B["ring"]}')
    check(B['ring']['aria'] == Bb['ring']['aria'] and B['ring']['arcs'] == Bb['ring']['arcs'], f'B {theme}: same as before ({Bb["ring"]["aria"]!r})')
    check(B['top'] is None or '用不了' not in B['top'], f'B {theme}: no comeback line ({B["top"]!r})')
    check(not [x for x in B['acc'] if x['note']], f'B {theme}: no 5h note')
    check(not B['geom'], f'B {theme}: no overlap/cut {B["geom"]}')
for theme in ('light', 'dark'):
    print('pair', compose(theme))
print('RESULT', 'FAIL' if errors else 'PASS', len(errors))
sys.exit(1 if errors else 0)
