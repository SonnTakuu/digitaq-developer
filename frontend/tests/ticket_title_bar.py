"""Ticket window top bar (产品决定): the state capsule and the title share one row of a bar pinned at the top of the window;
scrolling shrinks the title continuously to one line (smaller, lighter) without moving the content under it.

  python frontend/tests/ticket_title_bar.py http://127.0.0.1:<port>/<path>/index.html [evidence-dir]
Runs the demo (?demo=1&product=collab&cbsim=0) in Playwright WebKit for zh / en / ja on Duo inner, Duo outer, phone and desktop sizes.
"""
import io
import json
import sys

from PIL import Image
from playwright.sync_api import sync_playwright

base = sys.argv[1]
out = sys.argv[2] if len(sys.argv) > 2 else None
SIZES = [(951, 669, 'duo-inner'), (466, 678, 'duo-outer'), (393, 852, 'phone'), (1440, 900, 'desktop'), (470, 669, 'split')]
LONG = {
    'zh': None,  # the demo's own T-003
    'en': 'Example App 2.4.0 is live: what this release brings, where to look, and which page shows each of the changes',
    'ja': 'Example App 2.4.0 を公開しました：今回の変更点と確認する場所、それぞれの変更がどの画面で見られるか',
}
STATE = """() => {
  const W = document.querySelector('#cbW'), h = W.querySelector(':scope > .cbwh'), v = W.querySelector('#cbwv');
  const row = h && h.querySelector(':scope > .cbwtr'), tt = row && row.querySelector('#cbwt'), chip = row && row.querySelector('.cbrs');
  if (!h || !v || !row || !tt) throw new Error('top bar / title row missing');
  if (v.contains(tt)) throw new Error('title is still inside the scroll area');
  const cs = getComputedStyle(tt), lh = parseFloat(cs.lineHeight), r = tt.getBoundingClientRect(), hr = h.getBoundingClientRect();
  const sec = v.querySelector('.cbs'), c = chip && chip.getBoundingClientRect();
  const full = tt.querySelector('.cb-title-full'), first = tt.querySelector('.cb-title-first');
  const node = full.firstChild, range = document.createRange(), starts = []; let lastTop, firstEnd;
  for(let i=0;i<node.length;i++){range.setStart(node,i);range.setEnd(node,i+1);const top=range.getBoundingClientRect().top;
    if(lastTop===undefined || Math.abs(top-lastTop)>2){starts.push(i);if(starts.length===2)firstEnd=i;lastTop=top}}
  const factor=full.getBoundingClientRect().width/full.offsetWidth;
  return { y: v.scrollTop, fs: Math.round(parseFloat(cs.fontSize)*factor*10)/10, fw: +cs.fontWeight,
    fade: +getComputedStyle(first).opacity, bold: +getComputedStyle(full).opacity, lightWeight: +getComputedStyle(first).fontWeight,
    starts, expected: node.data.slice(0,firstEnd).trimEnd()+(starts.length>1?'…':''), first:first.textContent+(first.classList.contains('cut')?'…':''),
    shadows: [null,'::before','::after'].map(p=>getComputedStyle(h,p).boxShadow), lh:lh*factor, th: r.height, natural: full.scrollHeight*factor,
    lines: Math.round(r.height / lh), barTop: hr.top, barH: hr.height, pos: getComputedStyle(h).position,
    sec: sec ? sec.getBoundingClientRect().top : null, chip: c ? { l: c.left, cy: c.top + c.height / 2, h: c.height } : null,
    tl: r.left, t1: r.top + lh / 2, max: v.scrollHeight - v.clientHeight };
}"""


def under_bar(page, y):
    """Scroll to y, hide the bar's own drawing and compare its area with the window's page colour:
    nothing that scrolled under the bar may still be readable (产品决定: content fades out under it)."""
    page.evaluate(f"() => {{ document.querySelector('#cbwv').scrollTop = {y} }}"); page.wait_for_timeout(120)
    box = page.evaluate("""() => { const W = document.querySelector('#cbW'), h = W.querySelector(':scope > .cbwh'), v = W.querySelector('#cbwv'), r = h.getBoundingClientRect();
      let bottom = r.bottom; const bar = v.querySelector(':scope > .fdnbar');   // the activity log's pinned filter row counts as part of the bar
      if (bar) { const b = bar.getBoundingClientRect(); if (b.top <= r.bottom + 8) { bottom = Math.max(bottom, b.bottom); bar.style.visibility = 'hidden' } }
      h.style.visibility = 'hidden'; const c = getComputedStyle(W).backgroundColor.match(/[\\d.]+/g).map(Number);
      return { x: r.left + 24, y: r.top + 2, w: r.width - 48, h: bottom - r.top - 2, c } }""")
    shot = Image.open(io.BytesIO(page.screenshot(clip={'x': box['x'], 'y': box['y'], 'width': box['w'], 'height': box['h']}))).convert('RGB')
    page.evaluate("() => { document.querySelector('#cbW > .cbwh').style.visibility = ''; const b = document.querySelector('#cbwv > .fdnbar'); if (b) b.style.visibility = '' }")
    c = box['c'][:3]; px = list(shot.get_flattened_data() if hasattr(shot, 'get_flattened_data') else shot.getdata())
    off = sum(1 for q in px if max(abs(q[i] - c[i]) for i in range(3)) > 24)
    return off / max(1, len(px))


def check(page, size, lang, tid, long_title):
    fails = []
    page.evaluate(f"() => cbOpen({json.dumps(tid)})")
    page.wait_for_function("() => document.querySelector('#cbW > .cbwh #cbwt')", timeout=5000); page.wait_for_timeout(900)
    s0 = page.evaluate(STATE)
    if s0['pos'] != 'absolute': fails.append(f'bar is not pinned over the content ({s0["pos"]})')
    if s0['chip'] is None and tid == 'T-003': fails.append('state capsule missing from the title row')
    if s0['chip'] and not (s0['chip']['l'] < s0['tl'] and abs(s0['chip']['cy'] - s0['t1']) <= 2.5):
        fails.append(f'capsule not on the title\'s first line: {s0["chip"]} vs line centre {s0["t1"]}')
    if (s0['fs'], s0['fw']) != (21, 700): fails.append(f'unscrolled title {s0["fs"]}px/{s0["fw"]}')
    if long_title and s0['lines'] < 2: fails.append('long title is not shown whole at the top')
    rng = s0['th'] + 40
    prev = s0; frames = [s0]; y = 0
    film = []
    def capture():
        if out and long_title and page.evaluate("matchMedia('(prefers-color-scheme: light)').matches"):
            b = page.locator('#cbW > .cbwh').bounding_box()
            film.append(Image.open(io.BytesIO(page.screenshot(clip=b))).convert('RGB'))
    capture()
    while y < rng and y < s0['max']:
        y += 4
        page.evaluate("""y => {document.querySelector('#cbwv').scrollTop=y;
            return new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))}""", y)
        s = page.evaluate(STATE); frames.append(s); capture()
        if s['starts'] != s0['starts']: fails.append(f'line starts moved at {y}')
        if s['first'] != s['expected']: fails.append(f'collapsed prefix differs at {y}: {s["first"]!r} vs {s["expected"]!r}')
        if s['fade'] < prev['fade'] or abs(1-s['fade']-s['bold'])>.001: fails.append(f'weight layers discontinuous at {y}')
        if s['fs'] > prev['fs'] + .01 or prev['fs'] - s['fs'] > 1: fails.append(f'font size jumps {prev["fs"]}->{s["fs"]} at {y}')
        if s['fw'] > prev['fw'] or prev['fw'] - s['fw'] > 25: fails.append(f'weight jumps {prev["fw"]}->{s["fw"]} at {y}')
        if s['th'] > prev['th'] + .5 or prev['th'] - s['th'] > 8: fails.append(f'title height jumps {prev["th"]}->{s["th"]} at {y}')
        if abs(s['barTop'] - s0['barTop']) > .5: fails.append(f'bar moved at {y}')
        if s0['sec'] is not None and abs((s0['sec'] - s['y']) - s['sec']) > 1: fails.append(f'content jumped at {y}: {s["sec"]} vs {s0["sec"] - s["y"]}')
        prev = s
    if any(s['shadows'] != ['none']*3 for s in frames): fails.append('bar or pseudo-element casts a shadow')
    if film:
        w,h=film[0].size; sheet=Image.new('RGB',(w*3,h*((len(film)+2)//3)),'white')
        for i,img in enumerate(film): sheet.paste(img,(w*(i%3),h*(i//3)))
        sheet.save(f'{out}/steps-{lang}-{size[0]}.png')
    last = frames[-1]
    if last['y'] >= s0['th']:
        if last['th'] > last['lh'] + 1: fails.append(f'scrolled title is not one line ({last["th"]} > {last["lh"]})')
        if not (last['fs'] < 21 and last['lightWeight'] == 590 and last['fade'] == 1): fails.append('scrolled title did not shrink / lighten')
        if not long_title and last['natural'] > last['lh'] + 1: fails.append('short title wraps (would show an ellipsis)')
    for yy in (s0['th'] / 2, s0['th'] + 60, 400):
        if yy <= s0['max']:
            r = under_bar(page, yy)
            if r > .002: fails.append(f'content readable under the bar at {yy:.0f}: {r:.2%} of its pixels')
    page.evaluate("() => { document.querySelector('#cbwv').scrollTop = 0 }")
    page.wait_for_function("getComputedStyle(document.querySelector('.cb-title-first')).opacity === '0'", timeout=1500)
    b = page.evaluate(STATE)
    if abs(b['th'] - s0['th']) > .5 or b['fs'] != 21: fails.append('title not restored at the top')
    return fails, frames


bad = []
with sync_playwright() as pw:
    # A Chromium glyph can be taller than the CSS line box. Check the actual
    # collapsed text, not just the height or the presence of the ellipsis.
    with pw.chromium.launch() as chromium:
        pg = chromium.new_page(viewport={'width': 466, 'height': 678})
        pg.goto(f'{base}?demo=1&product=collab&cbsim=0&lang=zh')
        pg.wait_for_function('window.cbS && cbS().tickets.length')
        pg.evaluate("cbOpen('T-003')")
        pg.wait_for_function("document.querySelector('.cb-title-full')?.offsetWidth > 0")
        pg.evaluate("document.querySelector('#cbwv').scrollTop = 160")
        pg.wait_for_function("getComputedStyle(document.querySelector('.cb-title-first')).opacity === '1'")
        collapsed = pg.evaluate(STATE)
        assert len(collapsed['starts']) > 1 and collapsed['first'] == collapsed['expected'], collapsed
        print('Chromium collapsed prefix:', collapsed['first'], flush=True)
    br = pw.webkit.launch()
    for lang in ('zh', 'en', 'ja'):
        for w, h, name in SIZES:
            for rm, cs in (('no-preference', 'light'), ('no-preference', 'dark'), ('reduce', 'light')):
                pg = br.new_page(viewport={'width': w, 'height': h}, reduced_motion=rm, color_scheme=cs)
                errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
                pg.goto(f'{base}?demo=1&product=collab&cbsim=0&lang={lang}')
                pg.wait_for_function("() => window.cbS && document.querySelector('#cbB') && cbS().tickets.length", timeout=20000); pg.wait_for_timeout(600)
                if LONG[lang]: pg.evaluate(f"() => {{ CBD.tk(cbS(), 'T-003').title = {json.dumps(LONG[lang])} }}")
                tag = f'{lang} {name} {w}x{h} {rm} {cs}'
                if rm == 'reduce':
                    pg.evaluate("() => cbOpen('T-003')"); pg.wait_for_timeout(400)
                    pg.evaluate("() => { document.querySelector('#cbwv').scrollTop = 4 }"); pg.wait_for_timeout(80)
                    s = pg.evaluate(STATE)
                    if s['fs'] != 17 or s['th'] > s['lh'] + 1: bad.append(f'{tag}: reduced motion still animates ({s["fs"]}px, {s["th"]})')
                else:
                    for tid, lt in (('T-003', True), ('T-001', False)):
                        f, frames = check(pg, (w, h), lang, tid, lt)
                        bad += [f'{tag} {tid}: {x}' for x in f]
                        if tid == 'T-001':   # the activity log window: its pinned filter row clears the bar, nothing readable under the bar
                            pg.evaluate("() => cbOpen('feed')"); pg.wait_for_timeout(900)
                            for yy in (60, 200, 500):
                                r = under_bar(pg, yy)
                                if r > .002: bad.append(f'{tag} feed: content readable under the bar at {yy}: {r:.2%}')
                        if out and tid == 'T-003':
                            sfx = '' if cs == 'light' else '-dark'
                            with open(f'{out}/frames-{lang}-{name}{sfx}.json', 'w') as fh: json.dump(frames, fh)
                            for k, yy in (('0-top', 0), ('1-half', frames[0]['th'] / 2), ('2-done', frames[0]['th'] + 60)):
                                pg.evaluate(f"() => {{ cbOpen('T-003'); document.querySelector('#cbwv').scrollTop = {yy} }}"); pg.wait_for_timeout(250)
                                pg.screenshot(path=f'{out}/{lang}-{name}{sfx}-{k}.png')
                bad += [f'{tag}: page error {e}' for e in errs]
                print(tag, 'ok' if not [x for x in bad if x.startswith(tag)] else 'FAIL', flush=True)
                pg.close()
    # Duo outer screen in the native shell (?nat=duo + the shell's chrome marks): the bar's glass stays in the content area with a rounded end,
    # and in the control column only the close key shows (the bar's glass is no containing block for the column's fixed close key).
    for cs in ('light', 'dark'):
        pg = br.new_page(viewport={'width': 466, 'height': 678}, color_scheme=cs)
        pg.goto(f'{base}?demo=1&product=collab&cbsim=0&lang=zh&nat=duo')
        pg.wait_for_function("() => window.cbS && document.querySelector('#cbB') && cbS().tickets.length", timeout=20000); pg.wait_for_timeout(600)
        pg.evaluate("() => { const R = document.documentElement; R.classList.add('natchrome'); R.dataset.nc = 'tabs'; try { dqcbSync() } catch (e) {} }")
        pg.evaluate("() => cbOpen('T-003')"); pg.wait_for_timeout(900)
        tag = f'zh duo-outer native {cs}'
        if not pg.evaluate("() => document.documentElement.classList.contains('dqcb')"): bad.append(f'{tag}: the Duo column mode did not switch on')
        for yy in (0, 120, 400):
            pg.evaluate(f"() => {{ document.querySelector('#cbwv').scrollTop = {yy} }}"); pg.wait_for_timeout(400)
            g = pg.evaluate("""() => { const W = document.querySelector('#cbW'), h = W.querySelector(':scope > .cbwh'), bg = h,
                x = document.querySelector('#cbwx'), w = W.getBoundingClientRect(), b = bg.getBoundingClientRect(), k = x.getBoundingClientRect(), cs = getComputedStyle(bg), bf = cs.webkitBackdropFilter || cs.backdropFilter;
              return { content: w.right, bgR: b.right, bottom: b.bottom, key: [k.left, k.top, k.right, k.bottom], rr: parseFloat(cs.borderBottomRightRadius), tr: parseFloat(cs.borderTopRightRadius), bf: bf || 'none' } }""")
            if g['bgR'] > g['content'] + .5: bad.append(f'{tag} at {yy}: bar glass reaches into the column ({g["bgR"]} > {g["content"]})')
            if g['key'][0] < g['content']: bad.append(f'{tag} at {yy}: close key is not in the control column ({g["key"]})')
            if g['bf'] != 'none': bad.append(f'{tag} at {yy}: the bar itself has a backdrop filter (it would catch the column\'s fixed close key)')
            if g['rr'] < 8 or g['tr'] < 8: bad.append(f'{tag} at {yy}: bar glass ends in a square corner at the content edge')
            # column pixels with the window's bar shown vs hidden (close key hidden in both): no difference = nothing of the bar in the column
            clip = {'x': g['content'] + 1, 'y': 0, 'width': 466 - g['content'] - 1, 'height': min(678, g['key'][1] - 4)}
            pg.evaluate("() => { document.querySelector('#cbwx').style.visibility = 'hidden' }")
            a1 = Image.open(io.BytesIO(pg.screenshot(clip=clip))).convert('RGB')
            pg.evaluate("() => { document.querySelector('#cbW > .cbwh').style.visibility = 'hidden' }")
            a2 = Image.open(io.BytesIO(pg.screenshot(clip=clip))).convert('RGB')
            pg.evaluate("() => { document.querySelector('#cbW > .cbwh').style.visibility = ''; document.querySelector('#cbwx').style.visibility = '' }")
            fl = lambda im: list(im.get_flattened_data() if hasattr(im, 'get_flattened_data') else im.getdata()); p1 = fl(a1); p2 = fl(a2)
            diff = sum(1 for u, v in zip(p1, p2) if max(abs(u[i] - v[i]) for i in range(3)) > 6) / max(1, len(p1))
            if diff > .001: bad.append(f'{tag} at {yy}: the bar shows in the control column ({diff:.2%} of its pixels)')
            if out: pg.screenshot(path=f'{out}/duo-outer-native{"" if cs == "light" else "-dark"}-{yy}.png')
        print(tag, 'ok' if not [x for x in bad if x.startswith(tag)] else 'FAIL', flush=True)
        pg.close()
    br.close()
if bad:
    print('\n'.join(bad)); sys.exit(1)
print('all ok')
