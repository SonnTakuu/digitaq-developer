#!/usr/bin/env python3
"""Board column-count check (WebKit, isolated fixture, no live data).
At 700x700 and 800x720 (and the Duo inner screen upright in the native shell, T-382) the Developer board must show at least two columns side by side (threshold: kit shared value
--dq-cols2-min 560 / --dq-cols3-min 840). Narrow phone widths must stay one column (tab bar).

    node tools/board-cols-fixture.mjs /tmp/f.json frontend/out/web-developer/index.html &
    python3 tools/board-cols-check.py /tmp/f.json OUTDIR [--shots TAG]
Exit 0 = pass."""
import argparse, json, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

p = argparse.ArgumentParser()
p.add_argument('fixture', type=Path); p.add_argument('out', type=Path); p.add_argument('--shots', default='')
p.add_argument('--engine', default='webkit')
a = p.parse_args()
f = json.loads(a.fixture.read_text()); base = f['base']
assert base.startswith('http://127.0.0.1:'), 'loopback fixture only'
a.out.mkdir(parents=True, exist_ok=True)
# (name, w, h, mobile, query, min open columns, max open columns)
CASES = [('700x700', 700, 700, False, '', 2, 3), ('800x720', 800, 720, False, '', 2, 3), ('600x700', 600, 700, False, '', 2, 2),
         ('duo-in-port', 669, 951, True, '', 2, 3), ('duo-in-land', 951, 669, True, '', 2, 4), ('ipad-port', 1032, 1376, True, '', 2, 3),
         ('phone', 402, 874, True, '', 1, 1), ('duo-out', 466, 678, True, 'nat=duo', 1, 1),
         ('duo-out-land', 678, 466, True, '', 1, 1),
         ('duo-in-port-native', 669, 951, True, 'native', 2, 2)]
# T-382: the Duo inner screen upright inside the native shell (what the shell really reports there: no system column, native top capsule).
# The project side list (201) would leave the board 468 wide -> one column; it must start folded away so 进行中 + 待处理 sit side by side.
NATIVE = ('window.NWEB_NATIVE_CALL=function(m,d){return Promise.resolve({rendered:(d&&d.items||[]).map(function(i){return i.id})})};window.NWEB_NATIVE={platform:"ios",shell:"0.1.0 (1)",idiom:"phone",column:null,'
          'online:true,offline:false,caps:{chrome:{version:1,minor:1,placement:"topCapsule",menuOnHold:true,edge:null}},safe:{top:82,right:0,bottom:34,left:0},scale:3,'
          'screen:{w:669,h:951},window:{w:669,h:951},view:{w:669,h:951},winctl:{w:16,h:82,trailing:0,bottom:0,corner:0,rowMid:0}}')
JS = '''()=>{const k=document.querySelector("#cbk");if(!k)return null;
 const cs=[...k.querySelectorAll(".cbkc")].filter(c=>c.getBoundingClientRect().width>0);
 return {box:(r=>[r.x,r.y,r.width,r.height])(k.getBoundingClientRect()),hd:(h=>h?[h.getBoundingClientRect().x,h.getBoundingClientRect().y,h.getBoundingClientRect().width,h.getBoundingClientRect().height]:null)(k.querySelector(".cbkc:not(.fold) h3")),cls:k.className,cols:cs.map(c=>({g:c.dataset.cbg,fold:c.classList.contains("fold"),w:Math.round(c.getBoundingClientRect().width)})),
  tabs:!!document.querySelector("#cbT [role=tab]")&&document.querySelector("#cbT [role=tab]").getBoundingClientRect().width>0,
  area:document.querySelector("#cbB").clientWidth,side:(document.querySelector("#cbProjects")||{}).offsetWidth||0,pbo:prodBoardOnly(),root:document.documentElement.className,chat:document.querySelector("#chat").className}}'''
fails = []
with sync_playwright() as pw:
    b = getattr(pw, a.engine).launch()
    for scheme in ('light', 'dark'):
        for state in ('default', 'side-hidden'):
         for name, W, H, mob, q, lo, hi in CASES:
             ctx = b.new_context(viewport={'width': W, 'height': H}, locale='zh-CN', service_workers='block', is_mobile=mob, has_touch=mob, color_scheme=scheme, device_scale_factor=2)
             assert ctx.request.post(base + '/api/auth/signin', data={k: f[k] for k in ('username', 'password')}).ok
             page = ctx.new_page(); errs = []
             if name == 'duo-out-land':
                 page.add_init_script(NATIVE.replace('w:669,h:951', 'w:678,h:466').replace('column:null', 'column:{side:"right",width:84}').replace('top:82,right:0', 'top:0,right:84').replace('placement:"topCapsule"', 'placement:"systemColumn"'))
             if q == 'native': page.add_init_script(NATIVE)
             page.on('pageerror', lambda e: errs.append(str(e)) if 'ResizeObserver' not in str(e) else None)
             def cfg(route):   # the real Developer app is the board alone (product = collab only): no chat list next to it
                 r = route.fetch(); d = r.json(); d['product'] = {'modules': ['collab'], 'home': 'collab'}
                 route.fulfill(response=r, json=d)
             page.route('**/api/config', cfg)
             page.goto(base + '/chat/list?lang=zh' + ('&' + q if q and q != 'native' else ''))
             page.wait_for_function('typeof cfOn==="function"&&cfOn()&&CFS.loaded&&document.querySelector("#cbk .cbkc")', timeout=30000)
             page.wait_for_timeout(1200)
             if state == 'side-hidden':   # the project side list collapsed (menu button / rail): the board gets the full width, but needs its own columns to fit
                 page.evaluate('()=>{CB.menuSidebarHidden=true;cbApply();cbPaint()}'); page.wait_for_timeout(700)
             r = page.evaluate(JS)
             open_ = [c for c in r['cols'] if not c['fold']] if ' one' not in ' ' + r['cls'] else r['cols'][:1]   # one = tab bar mode, one column at a time
             ok = lo <= len(open_) <= hi and not errs
             if q == 'native': ok = ok and 'natchrome' in r['root'] and r['side'] == 0 and r['area'] >= 560   # native chrome on; the side list folded away by default, the board gets the width
             if len(open_) == 2 and W >= 560 and 'one' not in r['cls'].split(): ok = ok and {c['g'] for c in open_} == {'run', 'wait'}   # two columns: 进行中 + 待处理
             print(('PASS' if ok else 'FAIL'), scheme, state, name, f'open={[c["g"] for c in open_]} all={[(c["g"], c["fold"], c["w"]) for c in r["cols"]]} area={r["area"]} side={r["side"]} tabs={r["tabs"]} pbo={r["pbo"]} cls={r["cls"]}', errs or '')
             if not ok: fails.append((scheme, state, name))
             if a.shots and scheme in ('light', 'dark'):
                 page.screenshot(path=str(a.out / f'{a.shots}-{name}-{state}-{scheme}.png'), animations='disabled')
                 (a.out / f'{a.shots}-{name}-{state}-{scheme}.json').write_text(json.dumps(r))
             if state == 'side-hidden' and name == '700x700' and scheme == 'light' and ok:   # a folded column opens on click and the board still fits (2 open)
                 page.locator('#cbk .cbkc.fold button').last.click(); page.wait_for_timeout(700)
                 r2 = page.evaluate(JS); o2 = [c['g'] for c in r2['cols'] if not c['fold']]
                 print('   click unfold ->', o2); ok = ok and len(o2) == 2 and 'done' in o2
             if not ok and (scheme, state, name) not in fails: fails.append((scheme, state, name))
             ctx.close()
    b.close()
sys.exit(1 if fails else 0)
