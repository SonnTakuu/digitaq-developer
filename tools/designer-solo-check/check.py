#!/usr/bin/env python3
"""原型设计器独立全屏（产品决定）验收：只用人的操作（鼠标或触屏拖、点、改属性），从空白搭出看板首页（侧栏、筛选、工单列和卡片）、
工单详情页、对话页（含输入条），给卡片和按钮定「点了去哪一页」，在「操作」里从首页点卡片进详情、再进对话、再返回；
全程自动存（服务端版本号跟着涨）、刷新后还在、没有脚本报错。浏览器只用 ~/.local/bin/headless-chrome（Playwright），一次一个。

    python check.py --base http://127.0.0.1:18996 --login data/demo-owner.json --mode mouse --width 1440 --out 证据目录
    python check.py ... --mode touch --width 820
"""
import argparse, json, os, sys, time
from playwright.sync_api import sync_playwright

ap = argparse.ArgumentParser()
ap.add_argument('--base', default='http://127.0.0.1:18996')
ap.add_argument('--login', required=True, help='JSON：{username, password}（演示账号）')
ap.add_argument('--mode', choices=['mouse', 'touch'], default='mouse')
ap.add_argument('--width', type=int, default=1440)
ap.add_argument('--height', type=int, default=0)
ap.add_argument('--dark', action='store_true')
ap.add_argument('--out', required=True)
ap.add_argument('--shots-only', default='', help='已有设计 id：不搭，只打开它拍图（编辑、操作三页）')
a = ap.parse_args()
os.makedirs(a.out, exist_ok=True)
H = a.height or (900 if a.width >= 1000 else 1180 if a.width >= 600 else 844)
TOUCH = a.mode == 'touch'
tag = '%s-%d-%s' % (a.mode, a.width, 'dark' if a.dark else 'light')
IGNORE = ('/api/media/config', '/api/emby/binding', '/api/admin/media', '/api/collab/ai-usage', '/api/collab/ideas')   # 演示实例没配媒体库、AI 余量、宇点令牌：看板后台请求的 404／409，和设计器无关
log = []
def say(*x):
    s = ' '.join(str(v) for v in x); log.append(s); print(s, flush=True)

with sync_playwright() as p:
    br = p.chromium.launch(executable_path=os.path.expanduser('~/.local/bin/headless-chrome'))
    ctx = br.new_context(viewport={'width': a.width, 'height': H}, has_touch=TOUCH, is_mobile=TOUCH and a.width < 600,
                         device_scale_factor=2 if a.width < 1000 else 1, color_scheme='dark' if a.dark else 'light')
    cred = json.load(open(a.login))
    r = ctx.request.post(a.base + '/api/auth/signin', data={'username': cred['username'], 'password': cred['password']}, headers={'origin': a.base})
    assert r.ok, 'signin %d' % r.status
    pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append('pageerror: ' + str(e)))
    pg.on('console', lambda m: m.type == 'error' and not m.text.startswith('Failed to load resource') and errs.append('console: ' + m.text))
    pg.on('response', lambda r: r.status >= 400 and not any(x in r.url for x in IGNORE) and errs.append('http %d %s %s' % (r.status, r.request.method, r.url.replace(a.base, ''))))
    def on_dialog(d): errs.append('dialog %s: %s' % (d.type, d.message)); d.accept()
    pg.on('dialog', on_dialog)
    cdp = ctx.new_cdp_session(pg) if TOUCH else None
    n_shot = [0]
    AUDIT = '''() => {
      /* 版面体检（每张图都跑）：叠字（两段可见文字的框相交）、截断（文字被裁、没有省略号）、越界（出了窗口）、盖住（按钮中心点到的不是它自己） */
      const W = innerWidth, H = innerHeight, vis = e => { const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return null; const c = getComputedStyle(e); if (c.visibility !== 'visible' || +c.opacity === 0 || /inset\\(50%/.test(c.clipPath)) return null; return r };   /* 读屏专用的隐藏字（1px、clip inset 50%）不算 */
      const inScroll = (e, r) => { let p = e.parentElement; while (p && p !== document.body) { const c = getComputedStyle(p); if (/(auto|scroll|hidden)/.test(c.overflowY + c.overflowX)) { const q = p.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2; if (x < q.left || x > q.right || y < q.top || y > q.bottom) return false } p = p.parentElement } return true };   /* 滚出自己滚动区的不算被盖 */
      const root = document.getElementById('dzApp') && document.getElementById('dzApp').isConnected ? document.getElementById('dzApp') : document.getElementById('dzList');
      if (!root) return { none: 1 };
      const texts = [], out = { overlap: [], clip: [], oob: [], covered: [] };
      const lab = e => ((e.getAttribute && (e.getAttribute('aria-label') || '')) || e.textContent || '').trim().slice(0, 24) + ' <' + e.tagName.toLowerCase() + '.' + String(e.className || '').split(' ')[0] + '>';
      const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let n; while ((n = tw.nextNode())) { if (!n.textContent.trim()) continue; const e = n.parentElement; if (e.closest('svg,[hidden],#chm[hidden]')) continue; const rg = document.createRange(); rg.selectNodeContents(n); const rs = [...rg.getClientRects()].filter(r => r.width > 1 && r.height > 1); if (!rs.length || !vis(e)) continue;
        /* 被父级裁掉的看不见的部分不算：只取和可见祖先框的交集 */
        let clipR = { left: 0, top: 0, right: W, bottom: H }, x = e; while (x && x !== document.body) { const c = getComputedStyle(x); if (c.overflowX !== 'visible' || c.overflowY !== 'visible') { const r = x.getBoundingClientRect(); clipR = { left: Math.max(clipR.left, r.left), top: Math.max(clipR.top, r.top), right: Math.min(clipR.right, r.right), bottom: Math.min(clipR.bottom, r.bottom) } } x = x.parentElement }
        rs.forEach(r => { const L = Math.max(r.left, clipR.left), T = Math.max(r.top, clipR.top), R = Math.min(r.right, clipR.right), B = Math.min(r.bottom, clipR.bottom); if (R - L > 2 && B - T > 2) texts.push({ e, L, T, R, B, t: n.textContent.trim().slice(0, 16) }) }) }
      for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) { const a = texts[i], b = texts[j]; if (a.e === b.e || a.e.contains(b.e) || b.e.contains(a.e)) continue;
        const ix = Math.min(a.R, b.R) - Math.max(a.L, b.L), iy = Math.min(a.B, b.B) - Math.max(a.T, b.T); if (ix > 3 && iy > 3) { /* 上下层（下面那层被盖住、点不到）不算叠字 */ const cx = (Math.max(a.L, b.L) + Math.min(a.R, b.R)) / 2, cy = (Math.max(a.T, b.T) + Math.min(a.B, b.B)) / 2, top = document.elementFromPoint(cx, cy); if (top && (a.e.contains(top) || top.contains(a.e)) !== (b.e.contains(top) || top.contains(b.e))) continue; out.overlap.push(a.t + ' × ' + b.t) } }
      root.querySelectorAll('*').forEach(e => { const r = vis(e); if (!r || e.closest('svg')) return; const c = getComputedStyle(e);
        if (e.children.length === 0 && e.textContent.trim() && (e.scrollWidth > e.clientWidth + 1 && c.overflowX !== 'visible' && c.textOverflow !== 'ellipsis' && c.overflowX !== 'auto' && c.overflowX !== 'scroll')) out.clip.push(lab(e));
        if ((r.right > W + 1 || r.left < -1 || r.bottom > H + 1) && c.position !== 'fixed' && !e.closest('.dz-try,.dz-frame,.dz-pal,.dz-rail .dz-rb,[class*=scroll]') ) { let p = e.parentElement, scrolled = false; while (p) { const pc = getComputedStyle(p); if (/(auto|scroll|hidden)/.test(pc.overflowX + pc.overflowY) && p !== document.body && p !== document.documentElement) { scrolled = true; break } p = p.parentElement } if (!scrolled) out.oob.push(lab(e)) } });
      root.querySelectorAll('button,a[href],[role=button],input').forEach(e => { const r = vis(e); if (!r || r.bottom < 0 || r.top > H || r.right < 0 || r.left > W || !inScroll(e, r)) return; if (e.closest('.dz-try,.dz-frame')) return; const x = Math.min(Math.max(r.left + r.width / 2, 1), W - 1), y = Math.min(Math.max(r.top + r.height / 2, 1), H - 1), t = document.elementFromPoint(x, y); if (t && !e.contains(t) && !t.contains(e) && !t.closest('.toast')) { let sc = t.closest('.dz-rail,.dz-left,.dz-main,.dz-top,#chm,#dzList,.dz-sheetr'); let se = e.closest('.dz-rail,.dz-left,.dz-main,.dz-top,#chm,#dzList,.dz-sheetr'); if (sc !== se || !(se && /(auto|scroll)/.test(getComputedStyle(se).overflowY))) out.covered.push(lab(e) + ' ← ' + lab(t)) } });
      for (const k in out) out[k] = [...new Set(out[k])].slice(0, 8);
      return out }'''
    audits = {}
    def shot(name):
        n_shot[0] += 1; f = os.path.join(a.out, '%s-%02d-%s.png' % (tag, n_shot[0], name)); pg.screenshot(path=f)
        r = ev(AUDIT); bad = {k: v for k, v in r.items() if v}; audits[os.path.basename(f)] = bad
        if bad: say('  体检', os.path.basename(f), json.dumps(bad, ensure_ascii=False))
        return f
    def ev(js, arg=None): return pg.evaluate(js, arg)
    def rev(): return ev("DZ.server ? DZ.server.rev : 0")
    def wait_saved(before, what):
        for _ in range(60):
            if ev("DZ.save") == 'ok' and rev() > before: return rev()
            pg.wait_for_timeout(100)
        raise SystemExit('没自动存上：%s（版本停在 %d）' % (what, rev()))
    def center(sel):
        for k in range(5):   # 整页重画时元素会被换掉：重找
            try:
                el = pg.locator(sel + ' >> visible=true').first; el.wait_for(state='visible', timeout=5000); el.scroll_into_view_if_needed(timeout=3000); bb = el.bounding_box()
                if bb: return bb['x'] + bb['width'] / 2, bb['y'] + min(bb['height'] / 2, 30)
            except Exception as e:
                if k == 4: raise
            pg.wait_for_timeout(200)
        raise AssertionError('找不到 ' + sel)
    def tap(sel):
        x, y = center(sel)
        if TOUCH: pg.touchscreen.tap(x, y)
        else: pg.mouse.click(x, y)
        pg.wait_for_timeout(250)
    def touch(kind, x, y):
        cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [] if kind == 'touchEnd' else [{'x': x, 'y': y}]})
    def drag(src, dst_xy):
        x0, y0 = center(src); x1, y1 = dst_xy
        if TOUCH:
            touch('touchStart', x0, y0); pg.wait_for_timeout(500)   # 按住约半秒再拖（素材面板的触屏拖放）
            for i in range(1, 13): touch('touchMove', x0 + (x1 - x0) * i / 12, y0 + (y1 - y0) * i / 12); pg.wait_for_timeout(30)
            pg.wait_for_timeout(120); touch('touchEnd', x1, y1)
        else:
            pg.mouse.move(x0, y0); pg.mouse.down()
            for i in range(1, 13): pg.mouse.move(x0 + (x1 - x0) * i / 12, y0 + (y1 - y0) * i / 12); pg.wait_for_timeout(20)
            pg.wait_for_timeout(100); pg.mouse.up()
        pg.wait_for_timeout(400)
    def node_xy(nid, where='mid'):
        loc = pg.locator('.dz-stage .dz-frame [data-n="%s"]' % nid).first
        if not loc.is_visible() and ev("(window.AdvDoc.find(DZ.base,%r)||{}).t" % nid) == 'Sidebar':   # 画面窄时侧栏收着：点左上角那颗钮滑出来
            tap('.dz-stage [data-dzside="%s"]' % nid)
        bb = loc.bounding_box()
        if not bb: say('  调试', ev("(function(){var e=document.querySelector('.dz-stage .dz-frame [data-n=%s]');var o={page:DZ.page,tool:DZ.tool,exists:!!e};while(e&&!e.classList.contains('dz-frame')){var c=getComputedStyle(e);if(c.display==='none')o.hidden=(o.hidden||'')+' '+e.className;e=e.parentElement}return o})()" % nid))
        assert bb, '画面上没有 ' + nid
        return (bb['x'] + bb['width'] / 2, bb['y'] + (bb['height'] - 12 if where == 'end' else bb['height'] / 2))
    tier = lambda: ev("(DZ.T||DZ.tier()).t")
    def open_pal():
        """素材面板：宽档在左栏（收起时点「素材库与结构」）；中档在右栏「素材」；窄档在「更多 → 素材库」从底部升起"""
        t = tier()
        if t == 'w':
            if not ev("!!document.querySelector('#dzApp .dz-left')"): tap('#dzApp [data-dz=lrail]')
            return '#dzApp .dz-left'
        if t == 'm':
            if not ev("DZ.rtab==='pal'"): tap('#dzApp [data-dzrt=pal]')
            return '#dzApp .dz-rail'
        tap('#dzApp [data-dz=more]'); tap('#chm [data-dzm=pal]'); return '#dzApp .dz-rail'
    def pal_find(q):
        root = open_pal(); f = pg.locator(root + ' #dzq').first
        f.click() if not TOUCH else tap(root + ' #dzq'); f.fill(q); pg.wait_for_timeout(200)
        return root
    def add(t, q, target_nid, where='mid'):
        """从素材面板把 t（类型）拖到画面上 target 那一块里"""
        before = rev(); root = pal_find(q)
        src = root + ' [data-pal="%s"]' % t
        assert pg.locator(src).count(), '素材面板里搜「%s」没有 %s' % (q, t)
        if tier() == 'n':   # 窄档：面板盖住画面下半，先按住拖出面板再放
            pass
        drag(src, node_xy(target_nid, where))
        r = wait_saved(before, '拖入 ' + t); nid = ev("DZ.sel")
        say('  拖入', t, '→', target_nid, '新块', nid, '第', r, '版')
        if tier() == 'n' and ev("DZ.rtab"): tap('#dzApp [data-dz=shx]')
        return nid
    def select(nid):
        if tier() == 'n' and ev("DZ.rtab"): tap('#dzApp [data-dz=shx]')
        x, y = node_xy(nid)
        if TOUCH: pg.touchscreen.tap(x, y)
        else: pg.mouse.click(x, y)
        pg.wait_for_timeout(300); assert ev("DZ.sel") == nid, '没选中 %s（选中的是 %s）' % (nid, ev("DZ.sel"))
        if tier() != 'n' and ev("DZ.rtab") != 'prop': tap('#dzApp [data-dzrt=prop]')
    def page_root(): return ev("window.AdvDoc.pageRoot(DZ.base, DZ.page).id")
    def menu_pick(key):
        if not pg.locator('#chm [data-dzm="%s"]' % key).first.is_visible():
            pg.wait_for_timeout(400)
            if not pg.locator('#chm [data-dzm="%s"]' % key).first.is_visible():
                say('  调试菜单', ev("(function(){var m=document.getElementById('chm');return m?{hidden:m.hidden,k:m.dataset.k,txt:m.innerText.slice(0,120),cls:m.className}:null})()"), ev("({sel:DZ.sel,rtab:DZ.rtab})"))
        tap('#chm [data-dzm="%s"]' % key)
    def set_go(nid, page_id):
        select(nid); before = rev(); tap('#dzApp [data-dz=goto]'); menu_pick('go:' + page_id); wait_saved(before, '去处')
        assert ev("JSON.stringify((window.AdvDoc.find(DZ.base,%r).b||{}).on||{})" % nid).count(page_id), '去处没写上'
        say('  去处', nid, '→', page_id)
    def type_prop(key, val):
        sel = '#dzApp .dz-rail [data-dzin="%s"]' % key
        if not pg.locator(sel).first.is_visible(): say('  调试属性栏', ev("({sel:DZ.sel,rtab:DZ.rtab,rail:!!document.querySelector('#dzApp .dz-rail'),txt:((document.querySelector('#dzApp .dz-rail')||{}).innerText||'').slice(0,200)})"))
        tap(sel); f = pg.locator(sel).first; f.fill(''); pg.keyboard.type(val); pg.wait_for_timeout(900)
    def rename_page(name):
        before = rev(); tap('#dzApp [data-dz=pages]'); menu_pick('pgprops')
        sel = '#dzApp .dz-rail [data-dzpgname]'; tap(sel); f = pg.locator(sel).first; f.fill(name); pg.keyboard.press('Enter'); wait_saved(before, '页名')
        say('  页名', ev("DZ.page"), '→', name)

    t0 = time.time()
    if a.shots_only:
        pg.goto(a.base + '/design/' + a.shots_only); pg.wait_for_function("window.DZ && DZ.base && document.getElementById('dzApp') && document.getElementById('dzApp').isConnected", timeout=30000); pg.wait_for_timeout(800)
        for pid in ev("window.AdvDoc.pagesOf(DZ.base).map(function(p){return p.id})"):
            ev("DZ.goPage(%r)" % pid) if False else None
        # 编辑态首页、选中一块、属性；操作态三页
        shot('edit-home')
        if tier() != 'n': tap('#dzApp [data-dz=pages]'); shot('pages-menu'); pg.keyboard.press('Escape'); pg.mouse.click(5, 5) if not TOUCH else None
        tap('#dzApp [data-dztool=use]'); pg.wait_for_timeout(600); shot('use-home')
        card = '.dz-try .cbk1[role=button], .dz-try .cbc1[role=button]'
        tap(card); pg.wait_for_timeout(600); shot('use-detail')
        tap('.dz-try [data-t="ui.capsule"] button, .dz-try [data-t="ui.round-button"] button'); pg.wait_for_timeout(600); shot('use-chat')
        tap('#dzApp [data-dz=tryback]'); tap('#dzApp [data-dz=tryback]'); pg.wait_for_timeout(400); shot('use-back-home')
        say('errors', errs); br.close(); sys.exit(1 if errs else 0)

    # ---- 1. 列表 → 新建 → 从空白开始 ----
    pg.goto(a.base + '/design'); pg.wait_for_selector('#dzList [data-dzsl=new]', timeout=30000); shot('list')
    tap('#dzList [data-dzsl=new]'); pg.wait_for_selector('#dzsh [data-dzgo=blank]'); tap('#dzsh [data-dzgo=blank]')
    pg.wait_for_function("window.DZ && DZ.base && document.getElementById('dzApp') && document.getElementById('dzApp').isConnected", timeout=30000); pg.wait_for_timeout(600)
    adv = ev("DZ.adv"); say('新建设计', adv, pg.url, '第', rev(), '版', '档位', tier())
    assert pg.url.endswith('/design/' + adv), '地址不是 /design/<id>'
    covered = ev('''() => { const t=document.querySelector('#dzApp .dz-top').getBoundingClientRect(); return [0.1,0.5,0.9].map(f=>{const e=document.elementFromPoint(t.left+t.width*f,t.top+t.height/2); return e&&e.closest('#dzApp')?'':(e?e.tagName+'#'+e.id+'.'+e.className:'?')}).filter(Boolean) }''')
    assert not covered, '设计器顶栏被盖住：%s' % covered
    vis = ev("['gHead','gDqh','gSide','gBar','cbcb'].filter(function(i){var e=document.getElementById(i);return e&&e.getClientRects().length})")
    assert not vis, '独立模式下看板的栏还在：%s' % vis
    shot('blank')

    # ---- 2. 骨架换成「侧栏＋内容」（属性栏里换） ----
    root0 = page_root(); select(root0); before = rev(); tap('#dzApp [data-dzskel=NavigationSplitView]'); wait_saved(before, '换骨架')
    r = ev("(function(){var r=window.AdvDoc.pageRoot(DZ.base,'home');return {t:r.t,side:r.c[0].id,det:r.c[1].id,nav:r.c[1].c[0].id}})()"); say('骨架', r)
    assert r['t'] == 'NavigationSplitView'
    rename_page('看板首页')
    # ---- 3. 侧栏：边栏；内容：筛选行、横排里三列工单（带卡片） ----
    if tier() == 'n':   # 窄档侧栏不显示（规范 8.2：窄档只留内容）——边栏放进侧栏要在宽一点的画面里看：换成 iPad 画面
        tap('#dzApp [data-dz=more]'); menu_pick('dev'); menu_pick('dev:ipad'); pg.wait_for_timeout(400)
    side = add('ui.sidebar', '边栏', r['side'])
    if ev("!!DZ.view.side[%r]" % r['side']): tap('.dz-stage [data-dzside="%s"]' % r['side'])   # 窄画面里滑出来的侧栏放好东西后收起
    nav = r['nav']
    flt = add('ui.board-filter-row', '筛选', nav)
    row = add('HStack', '横排', nav, 'end')
    c1 = add('ui.ticket-list', '工单列', row)
    select(c1); before = rev(); type_prop('text', '执行中'); wait_saved(before, '改列名')
    before = rev(); type_prop('items', '响应式页面示例，登录页改版，设计器独立全屏'); wait_saved(before, '改卡片')
    assert ev("window.AdvDoc.find(DZ.base,%r).p.items.length" % c1) == 3, '卡片没改上'
    c2 = add('ui.ticket-list', '工单列', row)
    select(c2); tap('#dzApp .dz-rail [data-dzset=stage][data-v=wait]'); pg.wait_for_timeout(500)
    shot('home-built')
    # ---- 4. 第 2 页：工单详情（详情正文＋去对话的按钮） ----
    before = rev(); tap('#dzApp [data-dz=pages]'); menu_pick('pgnew'); wait_saved(before, '新加一页'); p2 = ev("DZ.page"); rename_page('工单详情')
    nav2 = page_root()
    tbar = add('Toolbar', '工具栏', nav2)
    talk = add('ui.capsule', '文字胶囊', tbar)
    select(talk); before = rev(); type_prop('text', '对话'); wait_saved(before, '按钮字')
    det = add('ui.ticket-detail', '工单详情', nav2, 'end')
    shot('detail-built')
    # ---- 5. 第 3 页：对话（气泡两条＋输入条） ----
    before = rev(); tap('#dzApp [data-dz=pages]'); menu_pick('pgnew'); wait_saved(before, '新加一页'); p3 = ev("DZ.page"); rename_page('对话')
    nav3 = page_root()
    b1 = add('ui.chat-bubble', '气泡', nav3)
    b2 = add('ui.chat-bubble', '气泡', nav3, 'end')
    select(b2); tap('#dzApp .dz-rail [data-dzset=from][data-v=me]'); pg.wait_for_timeout(500)
    inp = add('ui.input-bar', '输入条', nav3, 'end')
    shot('chat-built')
    # ---- 6. 去处：首页的工单列（卡片）→ 详情；详情的「对话」→ 对话 ----
    tap('#dzApp [data-dz=pages]'); menu_pick('pg:home'); pg.wait_for_timeout(400)
    set_go(c1, p2); set_go(c2, p2)
    tap('#dzApp [data-dz=pages]'); menu_pick('pg:' + p2); pg.wait_for_timeout(400)
    set_go(talk, p3)
    tap('#dzApp [data-dz=pages]'); menu_pick('pg:home'); pg.wait_for_timeout(400)
    # ---- 7. 刷新：都还在 ----
    final = rev(); doc0 = ev("JSON.stringify({root:DZ.base.root,pages:DZ.base.pages,homeTitle:DZ.base.homeTitle})")
    say('刷新前：存的状态', ev("DZ.save"), '未存改动', ev("DZ.dirty()"))
    pg.reload()
    try: pg.wait_for_function("window.DZ && DZ.base && document.getElementById('dzApp') && document.getElementById('dzApp').isConnected", timeout=30000)
    except Exception:
        say('刷新后没打开：', ev("({url:location.pathname, adv:window.DZ&&DZ.adv, base:!!(window.DZ&&DZ.base), cur:CH.cur, chat:CB.chat, conn:!!(document.getElementById('dzApp')||{}).isConnected, list:!!document.getElementById('dzList'), so:JSON.stringify(DZ.soloState)})"), errs); shot('reload-fail'); raise
    pg.wait_for_timeout(800)
    doc1 = ev("JSON.stringify({root:DZ.base.root,pages:DZ.base.pages,homeTitle:DZ.base.homeTitle})")
    assert pg.url.endswith('/design/' + adv), '刷新后地址变了：' + pg.url
    assert doc0 == doc1 and rev() == final, '刷新后和刷新前不一样（%d → %d）' % (final, rev())
    say('刷新后还在：第', rev(), '版，', ev("window.AdvDoc.pagesOf(DZ.base).map(function(p){return p.title}).join('／')"))
    # ---- 8. 试用：首页点卡片 → 详情 → 点「对话」→ 对话 → 返回 → 返回 ----
    tap('#dzApp [data-dztool=use]'); pg.wait_for_selector('.dz-try [data-c=page]'); pg.wait_for_timeout(500); shot('use-home')
    seen = lambda: ev("(function(){var s=DZ.tryStack||[];return s.length?s[s.length-1]:DZ.page})()")
    tap('.dz-try .cbk1[role=button], .dz-try .cbc1[role=button]'); pg.wait_for_timeout(500)
    assert seen() == p2, '点卡片没进详情（在 %s）' % seen(); shot('use-detail')
    tap('.dz-try [data-n="%s"] button' % talk); pg.wait_for_timeout(500)
    assert seen() == p3, '点「对话」没进对话页（在 %s）' % seen(); shot('use-chat')
    assert ev("!!document.querySelector('.dz-try .imin, .dz-try [data-t=\"ui.input-bar\"]')"), '对话页没有输入条'
    tap('#dzApp [data-dz=tryback]'); assert seen() == p2, '返回没回到详情'
    tap('#dzApp [data-dz=tryback]'); assert seen() == 'home', '再返回没回到首页'; shot('use-back')
    leak = ev("['reportS','cbW','pdv','sx'].filter(function(i){var e=document.getElementById(i);if(!e)return false;var r=e.getBoundingClientRect(),c=getComputedStyle(e);return r.width>0&&r.height>0&&c.visibility!=='hidden'&&c.display!=='none'})")
    assert not leak, '试用漏到了真 App 的页面：%s' % leak
    tap('#dzApp [data-dztool=edit]'); pg.wait_for_timeout(300)
    say('用时 %.0f 秒，设计 %s，第 %d 版' % (time.time() - t0, adv, rev()))
    say('脚本报错：', errs or '无')
    nbad = sum(1 for v in audits.values() if v); say('版面体检：%d 张图，%d 张有问题' % (len(audits), nbad))
    json.dump({'adv': adv, 'rev': rev(), 'tag': tag, 'errors': errs, 'audit': audits, 'log': log}, open(os.path.join(a.out, tag + '.json'), 'w'), ensure_ascii=False, indent=1)
    br.close()
    sys.exit(1 if errs else 0)
