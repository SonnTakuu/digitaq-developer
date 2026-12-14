#!/usr/bin/env python3
"""设计器接素材库目录（T-474 第 6 路）验收：积木栏的容器和素材库目录逐个对得上；每个容器真拖一遍、把每个参数的每个档位点一遍、
自动存、刷新后一致；画布节点的属性按目录的 attr 写出。浏览器只用 Playwright 的无界面 Chromium（KIT_PY 或 kit-staging/.venv）。

    python catalog_check.py --base http://127.0.0.1:18974 --login data/demo-owner.json --catalog frontend/.kit/catalog.json \
        --kit-home ~/DigitaqAgent/digitaq-kit-wt/t_7e868775 --width 1440 --out 证据目录

步骤：
  1. 积木栏里的容器（DZ.PAL 里 kind=layout）＝目录里带 designer 栏的条目：编号、节点类型、名字逐个相等；
     `kit list layout` 里有、积木栏里没有的列出来（还没写 designer 栏，不算错，写进报告）。
  2. 从空白起，把每个容器从素材面板拖进它能放的地方（拖不进去的地方也试一次，必须被拒）。
  3. 每个容器的每个参数的每个档位：点属性栏里的档位按钮 → 文档里写上 → 自动存（服务端版本号涨）→ 画布节点的 attr 等于该档位。
  4. 刷新页面：整份文档和刷新前一模一样；再逐个核画布 attr。
"""
import argparse, json, os, subprocess, sys
from playwright.sync_api import sync_playwright

ap = argparse.ArgumentParser()
ap.add_argument('--base', default='http://127.0.0.1:18974')
ap.add_argument('--login', required=True)
ap.add_argument('--catalog', required=True, help='素材库目录快照（带 designer 栏）：kit build 出的 catalog.json，或 Developer 的 frontend/.kit/catalog.json')
ap.add_argument('--kit-home', default='', help='素材库工作树（跑 kit list layout 用）；不给就跳过这一项')
ap.add_argument('--width', type=int, default=1440)
ap.add_argument('--out', required=True)
a = ap.parse_args()
os.makedirs(a.out, exist_ok=True)
H = 900 if a.width >= 1000 else 1180 if a.width >= 600 else 844
log, errs = [], []
def say(*x):
    s = ' '.join(str(v) for v in x); log.append(s); print(s, flush=True)
fails = []
def check(ok, what):
    say(('  通过 ' if ok else '  不对 ') + what)
    if not ok: fails.append(what)

cat = json.load(open(a.catalog, encoding='utf-8'))['entries']
want = {e['id']: e for e in cat if e.get('designer') and e.get('kind') == 'layout'}

with sync_playwright() as p:
    br = p.chromium.launch(executable_path=os.path.expanduser('~/.local/bin/headless-chrome'))
    ctx = br.new_context(viewport={'width': a.width, 'height': H}, device_scale_factor=1)
    cred = json.load(open(a.login))
    r = ctx.request.post(a.base + '/api/auth/signin', data={'username': cred['username'], 'password': cred['password']}, headers={'origin': a.base})
    assert r.ok, 'signin %d' % r.status
    pg = ctx.new_page()
    pg.on('pageerror', lambda e: errs.append('pageerror: ' + str(e)))
    pg.on('console', lambda m: m.type == 'error' and not m.text.startswith('Failed to load resource') and errs.append('console: ' + m.text))
    ev = lambda js, arg=None: pg.evaluate(js, arg)
    rev = lambda: ev("DZ.server ? DZ.server.rev : 0")
    def wait_saved(before, what):
        for _ in range(80):
            if ev("DZ.save") == 'ok' and rev() > before: return rev()
            pg.wait_for_timeout(100)
        raise SystemExit('没自动存上：%s（版本停在 %d）' % (what, rev()))
    def center(sel):
        for k in range(5):
            try:
                el = pg.locator(sel + ' >> visible=true').first; el.wait_for(state='visible', timeout=5000); el.scroll_into_view_if_needed(timeout=3000); bb = el.bounding_box()
                if bb: return bb['x'] + bb['width'] / 2, bb['y'] + min(bb['height'] / 2, 30)
            except Exception:
                if k == 4: raise
            pg.wait_for_timeout(200)
        raise AssertionError('找不到 ' + sel)
    def tap(sel):
        x, y = center(sel); pg.mouse.click(x, y); pg.wait_for_timeout(250)
    def drag(src, xy):
        x0, y0 = center(src); x1, y1 = xy
        pg.mouse.move(x0, y0); pg.mouse.down()
        for i in range(1, 13): pg.mouse.move(x0 + (x1 - x0) * i / 12, y0 + (y1 - y0) * i / 12); pg.wait_for_timeout(20)
        pg.wait_for_timeout(100); pg.mouse.up(); pg.wait_for_timeout(400)
    tier = lambda: ev("(DZ.T||DZ.tier()).t")
    def open_pal():
        t = tier()
        if t == 'w':
            if not ev("!!document.querySelector('#dzApp .dz-left')"): tap('#dzApp [data-dz=lrail]')
            return '#dzApp .dz-left'
        if t == 'm':
            if not ev("DZ.rtab==='pal'"): tap('#dzApp [data-dzrt=pal]')
            return '#dzApp .dz-rail'
        tap('#dzApp [data-dz=more]'); tap('#chm [data-dzm=pal]'); return '#dzApp .dz-rail'
    def node_xy(nid):
        loc = pg.locator('.dz-stage .dz-frame [data-n="%s"]' % nid).first
        if not loc.is_visible() and ev("(window.AdvDoc.find(DZ.base,%r)||{}).t" % nid) == 'Sidebar': tap('.dz-stage [data-dzside="%s"]' % nid)
        try: loc.scroll_into_view_if_needed(timeout=2000)
        except Exception: pass
        bb = loc.bounding_box(); assert bb, '画面上没有 ' + nid
        return bb['x'] + bb['width'] / 2, bb['y'] + bb['height'] / 2
    def add(t, target):
        """从素材面板把 t 拖到 target 里；返回新节点 id，被拒返回 None"""
        before = rev(); n0 = ev("Object.keys(AdvDoc.index(DZ.base)).length"); root = open_pal()
        f = pg.locator(root + ' #dzq').first; f.click(); f.fill(''); pg.wait_for_timeout(150)
        src = root + ' [data-pal="%s"]' % t
        if not pg.locator(src).count(): f.fill(ev("(DZ.PAL.filter(function(x){return x.t==='%s'})[0]||{}).n || '%s'" % (t, t))); pg.wait_for_timeout(200)
        assert pg.locator(src).count(), '素材面板里找不到 ' + t
        drag(src, node_xy(target)); pg.wait_for_timeout(300)
        if ev("Object.keys(AdvDoc.index(DZ.base)).length") == n0: return None
        wait_saved(before, '拖入 ' + t); return ev("DZ.sel")
    def select(nid):
        x, y = node_xy(nid); pg.mouse.click(x, y); pg.wait_for_timeout(300)
        if ev("DZ.sel") != nid:   # 点到了里面的子块：用结构树选
            ev("DZ.sel=%r; DZ.render()" % nid)
        if tier() != 'n' and ev("DZ.rtab") != 'prop': tap('#dzApp [data-dzrt=prop]')
    def attr_ok(nid, attr, val):
        return ev("(function(){var e=document.querySelector('.dz-stage .dz-frame [data-n=\"%s\"]');return e? e.getAttribute('%s'):'(无此节点)'})()" % (nid, attr)) == val

    # ---- 1. 积木栏和目录比对 ----
    pg.goto(a.base + '/design'); pg.wait_for_selector('#dzList [data-dzsl=new]', timeout=30000)
    tap('#dzList [data-dzsl=new]'); pg.wait_for_selector('#dzsh [data-dzgo=blank]'); tap('#dzsh [data-dzgo=blank]')
    pg.wait_for_function("window.DZ && DZ.base && document.getElementById('dzApp') && document.getElementById('dzApp').isConnected", timeout=30000); pg.wait_for_timeout(600)
    adv = ev("DZ.adv"); say('新建设计', adv, '档位', tier(), '宽', a.width)
    pal = ev("DZ.PAL.filter(function(x){return x.kind==='layout'}).map(function(x){return {id:x.id,t:x.t,n:x.n}})")
    pal_ids = sorted(x['id'] for x in pal)
    check(pal_ids == sorted(want), '积木栏容器 %d 个 ＝ 目录带 designer 栏的容器 %d 个（%s）' % (len(pal_ids), len(want), '、'.join(pal_ids) if pal_ids != sorted(want) else '编号逐个相等'))
    bad = [(x['id'], x['n'], want[x['id']]['designer']['name']) for x in pal if x['id'] in want and (x['n'] != want[x['id']]['designer']['name'] or x['t'] != want[x['id']]['designer']['node'])]
    check(not bad, '积木栏里每块的名字、节点类型 ＝ 目录 designer.name／node（%s）' % (bad or '一致'))
    cont = ev("Object.keys(AdvDoc.CONT).sort()")
    nodes = set(e['designer']['node'] for e in want.values()) | set(s for e in want.values() for s in e['designer'].get('slots', []))
    check(cont == sorted(nodes), '设计器容器表（AdvDoc.CONT）＝目录节点 %d 个（含固定子栏）' % len(nodes))
    if a.kit_home:
        env = dict(os.environ, KIT_HOME=a.kit_home)
        lst = subprocess.run([os.path.expanduser('~/.local/bin/kit'), 'list', 'layout'], capture_output=True, text=True, env=env).stdout.strip().splitlines()
        kit_layout = [l.split('\t') for l in lst if l]
        ids = {l[0] for l in kit_layout}
        check(set(want) <= ids and set(pal_ids) <= ids, '积木栏里的容器都在 kit list layout 里（%d 个）' % len(pal_ids))
        und = [(l[0], l[4] if len(l) > 4 else '') for l in kit_layout if l[0] not in pal_ids]
        say('  kit list layout 共 %d 条，积木栏 %d 块；其余 %d 条没写 designer 栏（版式／模式／其他路待写），不在积木栏：' % (len(kit_layout), len(pal_ids), len(und)))
        say('    ' + '、'.join('%s(%s)' % u for u in und))

    # ---- 2. 逐个容器真拖 ----
    root_id = ev("AdvDoc.pageRoot(DZ.base,'home').id")
    placed = {}   # 节点类型 → 节点 id
    def put(t, target):
        nid = add(t, target)
        check(nid is not None, '拖入 %s → %s %s' % (t, ev("AdvDoc.find(DZ.base,%r).t" % target), nid))
        if nid: placed[t] = nid
        return nid
    v = put('VStack', root_id)
    put('HStack', v); put('Spacer', placed['HStack']) if 'HStack' in placed else None
    for t in ('ZStack', 'List', 'ScrollView', 'Grid', 'Toolbar'): put(t, root_id)
    put('Sheet', root_id)
    if 'Sheet' in placed: put('NavigationStack', placed['Sheet'])
    # 素材库后来新增的容器（气泡、确认框、操作表、菜单、菜单栏弹出窗……）：按目录 in 放进它能放的地方（$root＝页面根，其余放进第一个 accepts 它的已放容器），不再手写名单
    for x in pal:
        t = x['t']
        if t in placed: continue
        ins = want[x['id']]['designer']['in']
        if '$root' in ins: put(t, root_id)
        else:
            host = next((pt for pt in placed if ('*' in ins or pt in ins) and pt not in ('Spacer',)), None)
            if host: put(t, placed[host])
    # 能不能放：设计器的 AdvDoc.accepts 与这里按目录 in／accepts 独立算的结果逐对核（跳过要看文档位置的 $root）
    ND = {e['designer']['node']: e['designer'] for e in want.values()}
    for e in want.values():
        for sn in e['designer'].get('slots', []): ND[sn] = {'in': [e['designer']['node']], 'accepts': ['*']}
    def want_ok(P, T):
        if not ND[P]['accepts']: return False
        if '$root' in ND[T]['in']: return None
        leaf = not ND[T]['accepts']   # 没有子节点的（Spacer）和组件一样算 leaf
        return ('*' in ND[P]['accepts'] or T in ND[P]['accepts'] or (leaf and 'leaf' in ND[P]['accepts'])) and ('*' in ND[T]['in'] or P in ND[T]['in'])
    wrong = []
    for P in ND:
        for T in ND:
            w = want_ok(P, T)
            if w is None: continue
            got = ev("AdvDoc.accepts(null, {id:'x', t:%r}, %r, null, true)" % (P, T))
            if got != w: wrong.append('%s 放进 %s：设计器 %s、目录 %s' % (T, P, got, w))
    check(not wrong, '容器×容器 %d 对「能不能放」设计器与目录一致（%s）' % (len(ND) ** 2, wrong[:4] or '全部一致'))
    leaf_wrong = [P for P in ND if ev("AdvDoc.accepts(null, {id:'x', t:%r}, 'ui.card', null, true)" % P) != bool('*' in ND[P]['accepts'] or 'leaf' in ND[P]['accepts'])]
    check(not leaf_wrong, '组件（ui.*）能放进哪些容器与目录 accepts 一致（%s）' % (leaf_wrong or '全部一致'))
    # 第二页：底部标签栏 → 标签页 → 左右分栏
    tap('#dzApp [data-dz=pages]'); tap('#chm [data-dzm=pgnew]'); pg.wait_for_timeout(500)
    r2 = ev("AdvDoc.pageRoot(DZ.base, DZ.page).id"); select(r2); before = rev(); tap('#dzApp [data-dzskel=TabView]'); wait_saved(before, '换成底部标签栏')
    tv = ev("AdvDoc.pageRoot(DZ.base, DZ.page).id"); tab = ev("AdvDoc.find(DZ.base,%r).c[0].id" % tv); placed['TabView'] = tv; placed['Tab'] = tab
    check(ev("AdvDoc.find(DZ.base,%r).t" % tv) == 'TabView' and ev("AdvDoc.find(DZ.base,%r).t" % tab) == 'Tab', '换骨架后有 TabView＋Tab')
    nsv = put('NavigationSplitView', tab)
    check(ev("AdvDoc.find(DZ.base,%r).c.map(function(c){return c.t}).join()" % nsv) == 'Sidebar,Detail', '左右分栏自带固定子栏 Sidebar,Detail（取自目录 slots）') if nsv else None
    check(sorted(placed) == sorted(set(x['t'] for x in pal)), '积木栏 %d 种容器都拖进过设计（%s）' % (len(pal), '、'.join(sorted(set(x['t'] for x in pal) - set(placed))) or '全部'))
    ev("DZ.goPage('home')")

    # ---- 3. 每个容器每个参数每个档位 ----
    n_set = 0
    for t, nid in placed.items():
        C = ev("AdvDoc.CONT[%r]" % t)
        pg_of = ev("AdvDoc.pageIdOf(DZ.base,%r)" % nid); ev("DZ.goPage(%r)" % pg_of); pg.wait_for_timeout(300)
        for key, vals in (C.get('props') or {}).items():
            attr = (C.get('attrs') or {}).get(key)
            for val in vals:
                btn = '#dzApp .dz-rail [data-dzset="%s"][data-v="%s"]' % (key, val)
                for _try in range(3):   # 窄档属性栏是升起的面板，选中后要等它画好；没出来就重选一次
                    try: select(nid)
                    except AssertionError:   # 画布上点不到（被滚出去、被盖住）：直接按编号选中，属性栏照样画
                        ev("DZ.sel=%r; DZ.render()" % nid)
                        if tier() != 'n' and ev("DZ.rtab") != 'prop': tap('#dzApp [data-dzrt=prop]')
                    pg.wait_for_timeout(250)
                    if ev("DZ.sel") == nid and pg.locator(btn).count(): break
                if not pg.locator(btn).count():
                    check(False, '%s.%s=%s 属性栏里没有这个档位按钮' % (t, key, val)); continue
                cur = ev("(AdvDoc.find(DZ.base,%r).p||{})[%r]" % (nid, key))
                before = rev(); tap(btn)
                if cur != val:
                    try: wait_saved(before, '%s.%s=%s' % (t, key, val))
                    except SystemExit as e: check(False, str(e)); continue
                got = ev("(AdvDoc.find(DZ.base,%r).p||{})[%r]" % (nid, key))
                ok = got == val and (not attr or attr_ok(nid, attr, val))
                n_set += 1
                if not ok: check(False, '%s.%s=%s：文档里是 %r，画布 %s=%r' % (t, key, val, got, attr, ev("(function(){var e=document.querySelector('.dz-stage .dz-frame [data-n=\"%s\"]');return e&&e.getAttribute('%s')})()" % (nid, attr))))
    say('  共点了 %d 个档位（容器×参数×档位）' % n_set)
    snap = ev("JSON.stringify(DZ.base)"); srv_rev = rev()
    pg.screenshot(path=os.path.join(a.out, 'catalog-check-w%d-edit.png' % a.width))

    # ---- 4. 刷新后一致 ----
    pg.goto(a.base + '/design/' + adv); pg.wait_for_function("window.DZ && DZ.base && document.getElementById('dzApp') && document.getElementById('dzApp').isConnected", timeout=30000); pg.wait_for_timeout(800)
    check(ev("JSON.stringify(DZ.base)") == snap, '刷新后整份文档与刷新前一模一样（服务端第 %d 版）' % srv_rev)
    bad = []
    for t, nid in placed.items():
        C = ev("AdvDoc.CONT[%r]" % t); ev("DZ.goPage(%r)" % ev("AdvDoc.pageIdOf(DZ.base,%r)" % nid)); pg.wait_for_timeout(250)
        for key in (C.get('props') or {}):
            attr = (C.get('attrs') or {}).get(key); val = ev("((AdvDoc.find(DZ.base,%r)||{}).p||{})[%r]" % (nid, key))
            if attr and val is not None and not attr_ok(nid, attr, val): bad.append('%s.%s' % (t, key))
    check(not bad, '刷新后画布 attr 与文档一致（%s）' % (bad or '全部'))
    pg.screenshot(path=os.path.join(a.out, 'catalog-check-w%d-reload.png' % a.width))
    # ---- 5. 别路新加的参数：目录里加一个，设计器代码不改 ----
    ev("""() => { const c = JSON.parse(JSON.stringify(window.__AdvDocCatalog)); const vs = c.find(e => e.id === 'layout.vstack');
      vs.designer.params.wrap = { attr: 'data-wrap', values: ['no', 'yes'], default: 'no', label: '折行', labels: { no: '不折', yes: '折行' } };
      window.__extCat = c; AdvDoc.setCatalog(c); DZ.render() }""")
    ev("DZ.goPage('home')"); pg.wait_for_timeout(300); select(placed['VStack'])
    check(pg.locator('#dzApp .dz-rail [data-dzset="wrap"][data-v="yes"]').count() == 1, '新参数 wrap 出现在属性栏（目录加一条 params，设计器没改代码）')
    before = rev(); tap('#dzApp .dz-rail [data-dzset="wrap"][data-v="yes"]'); wait_saved(before, 'wrap=yes')
    check(ev("AdvDoc.find(DZ.base,%r).p.wrap" % placed['VStack']) == 'yes' and attr_ok(placed['VStack'], 'data-wrap', 'yes'), '新参数写进文档、自动存，画布节点带 data-wrap="yes"')
    pg.screenshot(path=os.path.join(a.out, 'catalog-check-w%d-newparam.png' % a.width))
    check(not errs, '没有脚本报错（%s）' % errs[:3])
    br.close()
open(os.path.join(a.out, 'catalog-check-w%d.log' % a.width), 'w').write('\n'.join(log) + '\n')
say('不对 %d 项' % len(fails))
sys.exit(1 if fails else 0)
