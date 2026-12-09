"""Glass on entry (WebKit only). 产品决定 (0.30.0, Duo): opening a ticket, the reply bar's glass started clear and turned
white over about a second, the + key stayed clear, and the hint above the bar was thin.

Opens a ticket window and records, every 50 ms for 2 s from the tap, the effective veil of the bar's + key, field and hint
(each control paints its own surface, with unpainted gaps). Fails when
  enter  a control's first visible frame differs from where it settles by more than .03 (it eased in instead of appearing
         with its material), or
  split  the + key, the field and the hint are not on one level (> .03 apart) at any frame, or
  thin   text is under the bar and the settled veil is below .7, or
  drawn  what is actually composited differs: the window's own entry animation is stepped (0/16/33/50/100 ms) and each
         control's pixels are compared with the settled frame. A veil counts with every ancestor's opacity (a bar that fades
         in with its window is not there from the first frame), and the mean difference per control must stay under 25/255
         (the page's own bar showing through, or the bar at half opacity, is 34-80; what remains is the window's content
         fading in behind glass that is .85 filled). In a sheet (narrow) the bar must also not move.
Usage: kit-staging/.venv/bin/python tools/glass-steady/glass_enter.py --base http://127.0.0.1:18747/<dir> [--out DIR]
"""
import argparse, json, os, sys
from playwright.sync_api import sync_playwright

Q = "?demo=1&product=collab&cbsim=0&lang=zh"
# Duo outer screen inside the native shell (right system column), and the Duo inner screen in a browser
NATIVE = """(function(){window.NWEB_NATIVE={platform:'ios',shell:'test',offline:false,online:true,caps:{push:{},chrome:{version:1,minor:1,placement:'verticalBar',edge:'right',menuOnHold:true}},idiom:'phone',screen:{w:466,h:678},window:{w:466,h:678},view:{w:466,h:678},safe:{top:0,right:93,bottom:0,left:0},scale:3,column:{side:'right',width:93},winctl:{w:0,h:0}};
window.NWEB_NATIVE_CALL=function(n,p){if(n==='chrome.set')return Promise.resolve({rendered:(p.items||[]).map(function(i){return i.id}),placement:'verticalBar'});return Promise.resolve({})};
document.addEventListener('DOMContentLoaded',function(){document.documentElement.style.setProperty('--sim-r','93px')})})()"""
SCENES = [("duo-outer-native", 466, 678, True), ("duo-inner", 951, 669, False), ("phone", 390, 560, False), ("phone-tall", 402, 874, False)]

PROBE = r"""() => new Promise(done => {
  const out = [], t0 = performance.now();
  const alpha = s => { const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/.exec(s || ''); return m ? (m[4] === undefined ? 1 : +m[4]) : 0; };
  const own = g => { const c = getComputedStyle(g), b = getComputedStyle(g, '::before');
    const bf = c.webkitBackdropFilter || c.backdropFilter, bb = b.webkitBackdropFilter || b.backdropFilter;
    const useB = (!bf || bf === 'none') && bb && bb !== 'none';
    let up = 1; for (let e = g; e && e.nodeType === 1; e = e.parentElement) up *= +getComputedStyle(e).opacity;   // what is composited, not the control's own value
    return (useB ? alpha(b.backgroundColor) * +b.opacity : alpha(c.backgroundColor)) * up; };
  const painted = c => alpha(c.backgroundColor) > 0 || c.backgroundImage !== 'none' || (c.backdropFilter || c.webkitBackdropFilter || 'none') !== 'none';
  const hasPaint = e => painted(getComputedStyle(e)) || ['::before','::after'].some(p => {const c = getComputedStyle(e,p); return !['none','normal'].includes(c.content) && painted(c)});
  const tick = () => {
    const W = document.querySelector('#cbW'), bar = W && W.querySelector(':scope > .cbsay');
    const rec = { t: Math.round(performance.now() - t0) };
    if (bar) {
      const parts = { plus: bar.querySelector('#baaddw'), field: bar.querySelector('.glass.cap:has(textarea), .glass.imbox'), hint: bar.querySelector(':scope > small') };
      if (parts.plus && parts.field) {
        const a = parts.plus.getBoundingClientRect(), b = parts.field.getBoundingClientRect();
        const h = parts.hint?.getBoundingClientRect();
        rec.gap = b.left - a.right;
        if (h) rec.hintGap = Math.min(a.top,b.top) - h.bottom;
        rec.backed = hasPaint(bar) || [...bar.children].some(e => !Object.values(parts).includes(e) && e.getBoundingClientRect().width && hasPaint(e));
      }
      for (const [k, g] of Object.entries(parts)) {
        if (!g) continue; const r = g.getBoundingClientRect(); if (!r.width || r.top >= innerHeight || r.bottom <= 0) continue;
        const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); if (e && !g.contains(e) && !e.contains(g)) continue;
        rec[k] = +own(g).toFixed(3);
      }
      // body text under the field?
      const f = parts.field && parts.field.getBoundingClientRect();
      if (f) { const v = W.querySelector('#cbwv'); const tw = document.createTreeWalker(v || W, NodeFilter.SHOW_TEXT); let n; const rg = document.createRange();
        while (!rec.text && (n = tw.nextNode())) { if (!/\S/.test(n.textContent)) continue; rg.selectNodeContents(n);
          for (const b of rg.getClientRects()) if (Math.min(b.right, f.right) - Math.max(b.left, f.left) > 3 && Math.min(b.bottom, f.bottom) - Math.max(b.top, f.top) > 3) { rec.text = true; break; } } }
    }
    out.push(rec);
    if (performance.now() - t0 < 2000) setTimeout(tick, 50); else done(out);
  };
  tick();
})"""


def judge(fr):
    bad = []
    seen = [f for f in fr if any(k in f for k in ('plus', 'field', 'hint'))]
    if not seen: return [dict(kind='unreached', what='the reply bar never showed')]
    last = seen[-1]
    if not all(k in last for k in ('plus', 'field', 'hint')): bad.append(dict(kind='unreached', what='incomplete ticket reply bar'))
    for f in seen:
        if f.get('gap', 0) <= 0 or f.get('hintGap', 0) <= 0 or f.get('backed'):
            bad.append(dict(kind='gap', frame=f)); break
    for k in ('plus', 'field', 'hint'):
        vals = [(f['t'], f[k]) for f in seen if k in f]
        if not vals: continue
        end = vals[-1][1]
        for t, v in vals:
            if abs(v - end) > .03:
                bad.append(dict(kind='enter', control=k, t=t, fill=v, settles=end)); break
        if last.get('text') and end < .7: bad.append(dict(kind='thin', control=k, fill=end))
    for f in seen:
        v = [f[k] for k in ('plus', 'field', 'hint') if k in f]
        if len(v) > 1 and max(v) - min(v) > .03:
            bad.append(dict(kind='split', t=f['t'], **{k: f[k] for k in ('plus', 'field', 'hint') if k in f})); break
    return bad


RECTS = """() => { const W = document.querySelector('#cbW'), bar = W && W.querySelector(':scope > .cbsay'), o = { wide: !!document.querySelector('#chat.cbwc') };
  if (bar) for (const [k, q] of [['plus', '#baaddw'], ['field', '.glass.cap:has(textarea), .glass.imbox'], ['hint', ':scope > small']]) { const e = bar.querySelector(q); if (e) { const r = e.getBoundingClientRect(); o[k] = [r.left, r.top, r.width, r.height]; } }
  return o; }"""
# pause the window's entry animations in the frame the window shows, to step them by hand
HOLD = """() => { window.__an = []; const c = document.querySelector('#chat'), ob = new MutationObserver(() => { if (!c.classList.contains('cbdet')) return; ob.disconnect();
  window.__an = document.getAnimations().filter(a => a.effect && a.effect.target && a.effect.target.closest && a.effect.target.closest('#cbW')); window.__an.forEach(a => a.pause()); });
  ob.observe(c, { attributes: true, attributeFilter: ['class'] }); }"""


def drawn(pg, card, scale=2):
    """Step the window's entry animation and compare each control's pixels with the settled frame."""
    import io
    from PIL import Image, ImageChops, ImageStat
    pg.evaluate(HOLD); pg.mouse.click(card['x'], card['y']); pg.wait_for_timeout(60)
    if not pg.evaluate("() => window.__an.length"): return [dict(kind='unreached', what='the window has no entry animation to step')]
    shots = {}
    for t in (0, 16, 33, 50, 100, 300):
        pg.evaluate("(t) => window.__an.forEach(a => { a.currentTime = t })", t); pg.wait_for_timeout(700 if t == 0 else 150)   # the sampler has settled: only the composite differs
        shots[t] = (Image.open(io.BytesIO(pg.screenshot())).convert('RGB'), pg.evaluate(RECTS))
    bad = []; end_im, end = shots[300]
    crop = lambda im, r: im.crop(tuple(int(round(v * scale)) for v in (r[0] + 3, r[1] + 3, r[0] + r[2] - 3, r[1] + r[3] - 3)))
    for k in ('plus', 'field', 'hint'):
        if k not in end: continue
        for t in (0, 16, 33, 50, 100):
            r = shots[t][1].get(k)
            if not r: bad.append(dict(kind='drawn', control=k, t=t, what='not there')); break
            if not end['wide'] and max(abs(a - b) for a, b in zip(r, end[k])) > 1: bad.append(dict(kind='drawn', control=k, t=t, what='moves', at=r, settles=end[k])); break
            a, z = crop(shots[t][0], r), crop(end_im, end[k])
            if a.size != z.size: a = a.resize(z.size)
            d = sum(ImageStat.Stat(ImageChops.difference(a, z)).mean) / 3
            if d > 25: bad.append(dict(kind='drawn', control=k, t=t, diff=round(d, 1))); break
    return bad


def check(b, base, out=''):
    """Run the entry check with an open WebKit browser b; returns (exit code, report)."""
    rc = 0; report = {}
    if out: os.makedirs(out, exist_ok=True)
    for name, w, h, native in SCENES:
        ctx = b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=2, has_touch=True)
        if native: ctx.add_init_script(NATIVE)
        pg = ctx.new_page(); pg.goto(base.rstrip('/') + '/index.html' + Q); pg.wait_for_timeout(2500)
        if w < 600 and not native:
            pg.locator('.cbseg button:nth-child(2)').first.click(); pg.wait_for_timeout(800)
        card = pg.evaluate(CARD)
        if not card:
            print(f'enter/{name}: no ticket card to tap'); rc = 2; ctx.close(); continue
        pg.evaluate("() => { window.__enter = (" + PROBE + ")(); }")  # starts sampling now, without waiting for it
        pg.mouse.click(card['x'], card['y'])
        fr = pg.evaluate("() => window.__enter")
        if out:  # film: tap again from a fresh load and screenshot the bottom about every 100 ms
            pg.goto(base.rstrip('/') + '/index.html' + Q); pg.wait_for_timeout(2500)
            if w < 600 and not native:
                pg.locator('.cbseg button:nth-child(2)').first.click(); pg.wait_for_timeout(800)
            pg.mouse.click(card['x'], card['y'])
            d = os.path.join(out, name + '-film'); os.makedirs(d, exist_ok=True)
            for i in range(16):
                pg.screenshot(path=os.path.join(d, f'f{i:02d}.png'), clip={'x': 0, 'y': h - 150, 'width': w, 'height': 150})
                pg.wait_for_timeout(60)
        bad = judge(fr)
        pg.goto(base.rstrip('/') + '/index.html' + Q); pg.wait_for_timeout(2500)
        if w < 600 and not native:
            pg.locator('.cbseg button:nth-child(2)').first.click(); pg.wait_for_timeout(800)
        bad += drawn(pg, card)
        report[name] = {'card': card['id'], 'frames': fr, 'failures': bad}
        print(f"enter/{name} ({card['id']}): {len(fr)} samples -> " + ('PASS' if not bad else 'FAIL'))
        for x in bad[:4]: print('   ', json.dumps(x, ensure_ascii=False))
        if bad: rc = max(rc, 1)
        ctx.close()
    if out:
        with open(os.path.join(out, 'enter.json'), 'w') as f: json.dump(report, f, ensure_ascii=False, indent=1)
    return rc, report


CARD = """()=>{const c=[...document.querySelectorAll('[data-cbtix^="T-"]')].map(e=>{const r=e.getBoundingClientRect();return {e,r}}).filter(x=>x.r.width&&x.r.top>=0&&x.r.bottom<=innerHeight&&x.r.left>=0&&x.r.right<=innerWidth&&document.elementFromPoint(x.r.left+x.r.width*.4,x.r.top+Math.min(x.r.height/2,30))?.closest('[data-cbtix]')===x.e);
  return c.length?{x:c[0].r.left+c[0].r.width*.4,y:c[0].r.top+Math.min(c[0].r.height/2,30),id:c[0].e.dataset.cbtix}:null}"""


def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--base', required=True); ap.add_argument('--out', default='')
    a = ap.parse_args()
    with sync_playwright() as p:
        b = p.webkit.launch(); rc, _ = check(b, a.base, a.out); b.close()
    sys.exit(rc)


if __name__ == '__main__':
    main()
