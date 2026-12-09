"""Glass steadiness check (WebKit only; headless Chromium does not paint backdrop glass).

Scrolls each page in small steps, one frame at a time, and reads the computed material of every floating glass
control (fill alpha, blur, saturation; from the control or from its ::before when that is where the glass paints).
Fails when
  flip   a control's fill goes up and back down (or down and back up) by more than .1 within 600 ms (always checked;
         with --reduced it is the only time check, as easing is off there), or
  thin   a control with words of its own (field, labelled capsule, hint) has had page text under it for 900 ms (easing in ~300 ms + the .45 s background transition) and its
         veil is still under --min-text (default .7: the text under it must be a pale ghost, not compete with its label), or
  enter  (glass_enter.py, run here too; --only enter for it alone) opening a ticket window, the reply bar's + key, field and
         hint must show their settled veil from the first frame and stay on one level, 50 ms samples for 2 s, or
  jump   a control's fill changes faster than --max-rate per 16.7 ms frame (the material snaps instead of easing), or
  split  two controls of one group (floating glass in one row, or one column of equal keys; found by this script,
         not by the page) differ by more
         than --max-split in fill or by more than 0.6px in blur at the same frame.
Usage:
  kit-staging/.venv/bin/python tools/glass-steady/glass_steady.py --base http://127.0.0.1:18747/glass-steady \
      [--out DIR] [--only NAME] [--film NAME]
Exit 0 = all pass, 1 = failures, 2 = a page could not be reached.
"""
import argparse, json, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import glass_enter  # opening a window: the bar appears with its material, not eased in
from playwright.sync_api import sync_playwright

Q = "?demo=1&product=collab&cbsim=0&lang=zh"
# name, viewport, query extra, steps before scrolling
SCENES = [
    ("board-progress", (390, 520), "", [{"click": ".cbseg button:nth-child(2)"}]),
    ("board-progress-duo", (330, 600), "", [{"click": ".cbseg button:nth-child(2)"}]),
    ("board-ideas", (390, 520), "", [{"click": ".cbseg button:nth-child(1)"}]),
    ("ticket-detail", (390, 560), "", [{"click": ".cbseg button:nth-child(2)"}, {"click": ".cbkcs [data-cbtix^=\"T-\"]"}]),
    ("ticket-detail-duo-outer", (466, 678), "", [{"click": ".cbseg button:nth-child(2)"}, {"click": ".cbkcs [data-cbtix^=\"T-\"]"}]),
    ("ticket-detail-duo-inner", (951, 669), "", [{"click": ".cbkcs [data-cbtix^=\"T-\"], [data-cbtix^=\"T-\"]"}]),
    ("idea-detail", (390, 560), "", [{"click": ".cbseg button:nth-child(1)"}, {"click": ".cbkcs [data-cbtix^=\"idea:\"]"}]),
    ("feed", (390, 560), "&cbpage=feed", []),
    ("project-chat", (390, 560), "", [{"click": "#cbProjectName"}, {"menutext": "Example App"}]),
    ("pm-chat", (390, 560), "", [{"click": "#cbcb"}, {"fill": "#imms, .imms"}]),
    ("history", (390, 560), "", [{"click": ".cbseg button:nth-child(4)"}, {"fill": ".cbkcs"}]),
    ("settings", (390, 560), "", [{"click": "#prodset"}]),
    ("kit", (390, 560), "", [{"click": "#cbProjectName"}, {"menutext": "素材库"}]),
]

READ = r"""() => {
  // Groups are found here, independently of the page's own code: every visible glass control that does not scroll with the
  // content (not inside the scroller) is floating; floating controls in one row, or stacked in one column of equal keys, are a group.
  const vis = g => { const r = g.getBoundingClientRect(); return !g.hidden && r.width && r.height && r.bottom > 0 && r.top < innerHeight && getComputedStyle(g).visibility !== 'hidden' && getComputedStyle(g).display !== 'none'; };
  const sc = window.__gsc, inSc = g => sc && sc !== document.scrollingElement && sc.contains(g);
  const shown = g => { const r = g.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !e || g.contains(e) || e.contains(g); };
  const m = [...document.querySelectorAll('.glass')].filter(g => vis(g) && shown(g) && !inSc(g) && !g.closest('.menu,.sheet,.alert,.side,.llp,#menu,#chm') && !g.parentElement.closest('.glass')).map(g => ({ g, r: g.getBoundingClientRect(), bar: g.closest('.cbsay,#imin') }));
  const par = m.map((_, i) => i), root = i => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
  m.forEach((A, i) => m.forEach((B, j) => { if (j <= i) return; const a = A.r, b = B.r;
    const vo = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top), ho = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const row = vo >= .6 * Math.min(a.height, b.height) || (A.bar && A.bar === B.bar);  // one bar: keys, field, the hint above it
    const col = ho >= .6 * Math.min(a.width, b.width) && Math.max(a.width, b.width) <= 1.3 * Math.min(a.width, b.width) && Math.max(a.top, b.top) - Math.min(a.bottom, b.bottom) <= 24;
    if (row || col) par[root(i)] = root(j); }));
  const gs = {}; m.forEach((x, i) => (gs[root(i)] = gs[root(i)] || []).push(x.g));
  const groups = Object.values(gs);
  const name = g => (g.id ? '#' + g.id : '') + '.' + [...g.classList].filter(c => !/^(press|on-dark|on-photo|glass|over-text|ovl)$/.test(c)).slice(0, 2).join('.');
  const num = (s, re) => { const m = re.exec(s || ''); return m ? parseFloat(m[1]) : null; };
  const mat = g => {
    const c = getComputedStyle(g), b = getComputedStyle(g, '::before');
    const bf = c.webkitBackdropFilter || c.backdropFilter, bb = b.webkitBackdropFilter || b.backdropFilter;
    const useB = (!bf || bf === 'none') && bb && bb !== 'none';
    const bg = useB ? b.backgroundColor : c.backgroundColor, f = useB ? bb : bf;
    const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/.exec(bg) || [0, 0, 0, 0, 0];
    // words of its own, and visible text of the page under it (glyph boxes whose centre is not covered by another layer)
    const own = g.cloneNode(true); own.querySelectorAll('svg,.ic,i,[aria-hidden=true]').forEach(e => e.remove());
    const wordy = !!g.querySelector('textarea,input') || /\S/.test(own.textContent);
    const r = g.getBoundingClientRect(); let under = false;
    if (wordy) { const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n; const rg = document.createRange();
      while (!under && (n = tw.nextNode())) { if (!/\S/.test(n.textContent) || n.parentElement.closest('.glass')) continue;
        rg.selectNodeContents(n);
        for (const b of rg.getClientRects()) { const w = Math.min(b.right, r.right) - Math.max(b.left, r.left), h = Math.min(b.bottom, r.bottom) - Math.max(b.top, r.top);
          if (w < 3 || h < 3) continue;
          const cx = Math.max(b.left, r.left) + w / 2, cy = Math.max(b.top, r.top) + h / 2;
          const top = document.elementsFromPoint(cx, cy).find(e => !e.closest('.glass') && getComputedStyle(e).pointerEvents !== 'none');
          if (top && (top === n.parentElement || n.parentElement.contains(top) || top.contains(n.parentElement))) { under = true; break; } } } }
    const ownA = m[4] === undefined ? 1 : +m[4] * (useB ? +b.opacity : 1);
    return { wordy, under, a: ownA, rgb: [+m[1], +m[2], +m[3]], blur: num(f, /blur\(([\d.]+)px/), sat: num(f, /saturate\(([\d.]+)/), k: g.style.getPropertyValue('--glass-k') || '', cls: g.className };
  };
  return { t: performance.now(), groups: (() => { const used = {}; return groups.map(x => x.map(g => { let n = name(g); used[n] = (used[n] || 0) + 1; if (used[n] > 1) n += '#' + used[n]; return Object.assign({ n }, mat(g)); })); })() };
}"""

PICK = r"""() => {
  let best = null, span = 0;
  document.querySelectorAll('*').forEach(e => { const s = e.scrollHeight - e.clientHeight; const r = e.getBoundingClientRect();
    if (s > 30 && r.height > 120 && /(auto|scroll)/.test(getComputedStyle(e).overflowY) && r.bottom > 0 && r.top < innerHeight && s > span) { best = e; span = s; } });
  const se = document.scrollingElement; if (!best && se.scrollHeight - innerHeight > 30) { best = se; span = se.scrollHeight - innerHeight; }
  window.__gsc = best; return best ? { id: best.id || best.className || 'document', span } : null;
}"""


def reach(pg, base, sc):
    name, vp, extra, steps = sc
    pg.set_viewport_size({"width": vp[0], "height": vp[1]})
    pg.goto(base.rstrip('/') + '/index.html' + Q + extra)
    pg.wait_for_timeout(2500)
    for st in steps:
        if 'click' in st:
            pg.locator(st['click']).first.click(timeout=4000)
        if 'text' in st:
            pg.locator(st['text']).filter(has_text=st['has']).first.click(timeout=4000)
        if 'fill' in st:
            # demo data is short on some pages: add plain paragraphs so text really passes under the floating controls
            pg.evaluate("""(sel)=>{const c=[...document.querySelectorAll(sel)].find(e=>e.getBoundingClientRect().height>100); if(!c) return;
              const d=document.createElement('div'); d.className='gs-fill'; d.style.cssText='padding:12px 20px;font-size:15px;line-height:22px';
              for(let i=0;i<40;i++){const p=document.createElement('p');p.style.margin='0 0 10px';p.textContent='第 '+(i+1)+' 段：用来检查玻璃控件在文字上滚动时的材质，这一行字会从底部条下面经过。';d.appendChild(p);} c.appendChild(d);}""", st['fill'])
        if 'menutext' in st:
            pg.locator('#menu .mt, #chm .mt').filter(has_text=st['menutext']).first.click(timeout=4000)
        pg.wait_for_timeout(900)
    pg.wait_for_timeout(800)


def frames(pg, step, count, shots=None, clip=None):
    out = []
    for i in range(count):
        pg.evaluate("(d)=>new Promise(r=>{const s=window.__gsc; if(s===document.scrollingElement) scrollBy(0,d); else s.scrollTop+=d; requestAnimationFrame(()=>requestAnimationFrame(r))})", step)
        f = pg.evaluate(READ)
        f['y'] = pg.evaluate("()=>{const s=window.__gsc;return s===document.scrollingElement?scrollY:s.scrollTop}")
        out.append(f)
        if shots:
            pg.screenshot(path=os.path.join(shots, f"f{i:03d}.png"), clip=clip)
    return out


def judge(fr, max_rate, max_split, reduced=False, min_text=.7):
    bad = []
    prev = {}
    ev = {}  # control -> list of (t, sign) of large moves, for the back-and-forth check
    since = {}  # control with words of its own -> time text has been under it without a break

    for i, f in enumerate(fr):
        if f.get('rest'): ev.clear()  # a back-and-forth only counts within one continuous scroll
        for grp in f['groups']:
            if len(grp) > 1:
                a = [x['a'] for x in grp]; bl = [x['blur'] for x in grp if x['blur'] is not None]
                if max(a) - min(a) > max_split or (bl and max(bl) - min(bl) > .6):
                    bad.append(dict(kind='split', frame=i, y=f['y'], members={x['n']: (round(x['a'], 3), x['blur']) for x in grp}))
            for x in grp:
                if x.get('wordy') and x.get('under'):
                    t0 = since.setdefault(x['n'], f['t'])
                    if f['t'] - t0 >= 900 and x['a'] < min_text:
                        bad.append(dict(kind='thin', frame=i, y=f['y'], control=x['n'], fill=round(x['a'], 3), text_under_ms=round(f['t'] - t0)))
                else:
                    since.pop(x['n'], None)
                p = prev.get(x['n'])
                if p:
                    dt = max(8.0, f['t'] - p[0])
                    rate = abs(x['a'] - p[1]) / dt * 16.7
                    d = x['a'] - p[1]
                    if abs(d) > .02:
                        L = ev.setdefault(x['n'], [])
                        sg = 1 if d > 0 else -1
                        if L and L[-1][1] != sg and f['t'] - L[-1][0] < 600 and abs(d) > .1:
                            bad.append(dict(kind='flip', frame=i, y=f['y'], control=x['n'], fill=(round(p[1], 3), round(x['a'], 3)), after_ms=round(f['t'] - L[-1][0])))
                        if not L or L[-1][1] != sg or abs(d) > .1: L.append((f['t'], sg))
                    if not reduced and rate > max_rate and abs(x['a'] - p[1]) > .03:
                        bad.append(dict(kind='jump', frame=i, y=f['y'], control=x['n'], fill=(round(p[1], 3), round(x['a'], 3)), ms=round(f['t'] - p[0], 1)))
                prev[x['n']] = (f['t'], x['a'])
    return bad


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--base', required=True)
    ap.add_argument('--out', default='')
    ap.add_argument('--only', default='')
    ap.add_argument('--film', default='', help='scene name: also save a cropped screenshot of the bottom bar every frame')
    ap.add_argument('--step', type=float, default=2)
    ap.add_argument('--reduced', action='store_true', help='emulate reduce-motion: snapping is allowed, flipping back and forth is not')
    ap.add_argument('--max-rate', type=float, default=.16)
    ap.add_argument('--max-split', type=float, default=.05)
    ap.add_argument('--min-text', type=float, default=.7)
    a = ap.parse_args()
    if a.out: os.makedirs(a.out, exist_ok=True)
    rc, report = 0, {}
    with sync_playwright() as p:
        b = p.webkit.launch()
        pg = b.new_page(device_scale_factor=2, reduced_motion='reduce' if a.reduced else 'no-preference')
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        for sc in SCENES:
            if a.only and sc[0] not in a.only.split(','): continue
            try:
                reach(pg, a.base, sc)
            except Exception as e:
                print(f"{sc[0]}: could not reach ({str(e).splitlines()[0]})"); report[sc[0]] = {'unreached': str(e)[:200]}; rc = max(rc, 2); continue
            got = pg.evaluate(PICK)
            if not got:
                print(f"{sc[0]}: nothing scrolls"); report[sc[0]] = {'noscroll': True}
                if a.out: pg.screenshot(path=os.path.join(a.out, sc[0] + '.png'))
                continue
            span = got['span']; n = int(min(span, 900) / a.step)
            if a.out: pg.screenshot(path=os.path.join(a.out, sc[0] + '-start.png'))
            shots = None; clip = None
            if a.film == sc[0] and a.out:
                shots = os.path.join(a.out, sc[0] + '-film'); os.makedirs(shots, exist_ok=True)
                vp = sc[1]; clip = {'x': 0, 'y': vp[1] - 90, 'width': vp[0], 'height': 90}
            fr = frames(pg, a.step, n, shots, clip)
            rest = frames(pg, 0, 4)  # settle: the scrolling has stopped, a change from here on is not "mid-scroll"
            pg.wait_for_timeout(1500); rest += frames(pg, 0, 2)
            for f in rest: f['rest'] = True
            fr += rest
            fr += frames(pg, -a.step * 3, int(n / 3))  # and back up, faster
            bad = judge(fr, a.max_rate, a.max_split, a.reduced, a.min_text)
            if a.out: pg.screenshot(path=os.path.join(a.out, sc[0] + '-end.png'))
            ctrls = sorted({x['n'] for f in fr for g in f['groups'] for x in g})
            report[sc[0]] = {'scroller': got, 'frames': len(fr), 'controls': ctrls, 'groups': [[x['n'] for x in g] for g in fr[0]['groups']], 'failures': bad[:40], 'nfail': len(bad),
                             'series': [{'y': round(f['y'], 1), 't': round(f['t'], 1), **{x['n']: [round(x['a'], 3), x['blur'], x['sat']] for g in f['groups'] for x in g}} for f in fr]}
            kinds = {}
            for x in bad: kinds[x['kind']] = kinds.get(x['kind'], 0) + 1
            print(f"{sc[0]}: {len(fr)} frames, {len(ctrls)} controls, groups={report[sc[0]]['groups']} -> " + ('PASS' if not bad else 'FAIL ' + json.dumps(kinds)))
            for x in bad[:3]: print('   ', json.dumps(x, ensure_ascii=False))
            if bad: rc = max(rc, 1)
        if not a.only or 'enter' in a.only.split(','):
            erc, report['enter'] = glass_enter.check(b, a.base, os.path.join(a.out, 'enter') if a.out else '')
            rc = max(rc, erc)
        if errs:
            print('page errors:', errs[:3]); rc = max(rc, 1)
        b.close()
    if a.out:
        with open(os.path.join(a.out, 'report.json'), 'w') as f: json.dump(report, f, ensure_ascii=False, indent=1)
    sys.exit(rc)


if __name__ == '__main__':
    main()
