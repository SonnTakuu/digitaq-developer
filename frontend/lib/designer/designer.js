/* T-156 原型设计器（第一期：新版式三形态）。底子是 T-163 的画布设计器（文档＝容器—组件树，存服务端 advdoc:<打磨对话>，见 SPEC-wiring.md）。
   这里是：渲染、顶栏一行（返回、标题｜操作·编辑｜撤销 重做｜对照｜更多｜提交）、左栏素材库＋结构（宽档）、右栏检查器（属性｜对话，中档多「素材」，窄档从底部升起）、
   点选即出属性、双击直接改字、右键／长按出菜单、拖放、对照五档、检查圈。界面件按素材库编号引用（data-kit），样式正本在 kit/web/designer-kit.css。
   接后端（自动存、提交、检查、事件）在 wire.js：DZ.io.save / commit / check。 */
(function () {
'use strict';
var $ = function (id) { return document.getElementById(id) };
var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] }) };
var ic = function (n) { return (window.IC && IC[n]) || '' };
var clone = function (o) { return JSON.parse(JSON.stringify(o)) };
var say = function (s) { try { toast(s) } catch (_) {} };

/* ---------- 类型表 ---------- */
var CONT = {
  VStack: window.AdvDoc.CONT.VStack,
  HStack: window.AdvDoc.CONT.HStack,
  ZStack: { n: '叠放', props: { align: ['topLeading', 'top', 'topTrailing', 'leading', 'center', 'trailing', 'bottomLeading', 'bottom', 'bottomTrailing'] } },
  List: { n: '列表', text: { title: '标题' }, props: { style: ['inset', 'plain'] } },
  ScrollView: { n: '滚动区', props: { axis: ['vertical', 'horizontal'] } },
  Grid: { n: '网格', props: { cols: ['2', '3', '4', 'auto'], spacing: ['s', 'm', 'l'] } },
  NavigationStack: { n: '导航页', text: { title: '标题' }, props: { titleMode: ['large', 'inline'] } },
  Toolbar: { n: '工具栏', props: { place: ['top', 'bottom'] } },
  TabView: { n: '底部标签栏', fixed: 1 },
  Tab: { n: '标签页', text: { title: '名称' }, icon: 1 },
  NavigationSplitView: { n: '左右分栏' },
  Sidebar: { n: '侧栏', fixed: 1 }, Detail: { n: '内容区', fixed: 1 },
  Sheet: { n: '弹出面板', text: { title: '标题' }, props: { detent: ['medium', 'large'] } },
  Spacer: { n: '留白', leaf: 1 }
};
/* 素材面板＝素材库目录里 tier=part 的全部条目（wire.js 读目录后填 DZ.PAL：{id, t, kind, n, en, icon, q}）；图标是条目的 icon，SVG 由构建按名字从 Kit 图标集内联进 KIC */
var KIC = window.DQIC || {};   /* Kit 图标（Lucide 名 → SVG），构建按名字内联在主页面（DQIC），设计器与照设计文档画的页面共用 */
var LBL = { spacing: '间距', align: '对齐', justify: '排布', spaceBetween: '两端分开', pad: '内边距', style: '样式', axis: '方向', cols: '列数', titleMode: '标题样式', place: '位置', detent: '高度', size: '大小', on: '状态', count: '数量',
  s: '小', m: '中', l: '大', '0': '无', leading: '靠左', center: '居中', trailing: '靠右', top: '靠上', bottom: '靠下', topLeading: '左上', topTrailing: '右上', bottomLeading: '左下', bottomTrailing: '右下',
  inset: '圆角分组', plain: '占满一行', vertical: '竖向', horizontal: '横向', large: '大标题', inline: '行内', medium: '半屏', auto: '自动', 'true': '开', 'false': '关' };
/* 积木属性名的中文（属性栏、改动清单） */
var PN = { text: '文字', sub: '副文字', title: '标题', placeholder: '占位文字', value: '当前值', items: '各项', percent: '进度', count: '数量', on: '开关', icon: '图标', style: '样式', role: '作用', kind: '种类', accessory: '行尾', size: '大小', from: '谁说的', confirm: '确认钮', cancel: '取消钮', level: '级别', device: '设备', agent: 'agent 改', handles: '把手', slash: '斜杠命令' };
LBL['detent:large'] = '接近全屏'; LBL['titleMode:large'] = '大标题'; LBL['size:l'] = '大（占一整块）';
var GAP = { s: 8, m: 12, l: 20 }, AL = { leading: 'flex-start', center: 'center', trailing: 'flex-end', top: 'flex-start', bottom: 'flex-end' };
var ZAL = { topLeading: 'start start', top: 'start center', topTrailing: 'start end', leading: 'center start', center: 'center', trailing: 'center end', bottomLeading: 'end start', bottom: 'end center', bottomTrailing: 'end end' };
/* 图标面板：Lucide 名（Kit 图标集 token.icon），SVG 取 KIC */
var ICONS = ['plus', 'search', 'filter', 'arrow-up-down', 'share', 'heart', 'star', 'ellipsis', 'settings', 'bell', 'message-circle', 'mic', 'image', 'film', 'folder', 'calendar', 'clock', 'users', 'pencil', 'trash-2', 'pin', 'tag', 'globe', 'map', 'refresh-cw', 'x', 'check', 'chevron-left', 'chevron-right', 'list', 'layout-grid', 'send', 'archive-restore'];
/* 叶子＝素材库组件（T-156 第三期，积木与模块接口约定 1.4、8.1 K3）：画法是素材库 web/render.js 的 DQR（运行时同一张），可改项与默认值是条目的 api；
   wire.js 读到目录后按条目调 DZ.leafOf 填进 LEAF。wide＝占满一行（设计器的版式）；SAMPLE＝接口里没有默认值的必填列表，画布上新放一个时先给几项样子 */
var LEAF = {};
var WIDE = { 'ui.title-large': 1, 'ui.list-row': 1, 'ui.card': 1, 'ui.switch': 1, 'ui.form-field': 1, 'ui.picker': 1, 'ui.search-capsule': 1, 'ui.input-bar': 1, 'ui.empty-state': 1, 'ui.banner': 1, 'ui.progress': 1, 'ui.photo-grid': 1 };
var SAMPLE = { 'ui.segment': [{ key: 'all', text: '全部' }, { key: 'fav', text: '收藏' }, { key: 'video', text: '视频' }], 'ui.capsule-group': [{ key: 'share', icon: 'share', text: '分享' }, { key: 'heart', icon: 'heart', text: '喜欢' }, { key: 'more', icon: 'ellipsis', text: '更多' }] };
var DX = { icon: function (n) { return KIC[n] || '' } };
var isB = function (v) { return !!v && typeof v === 'object' && !Array.isArray(v) };
/* 画布上看接线的属性：字典键显示译文，数据字段显示 ‹字段›，输入值留空 */
function shown(v) { if (!isB(v)) return v; if ('k' in v) { try { return t(v.k) } catch (_) { return v.k } } if ('$' in v) return '‹' + v.$ + '›'; if ('route' in v) return '‹' + v.route + '›'; if ('now' in v) return new Date().toISOString().slice(0, 10); return '' }
function leafOf(e) { var P = (e.api && e.api.props) || {}, d = {};
  Object.keys(P).forEach(function (k) { if (P[k].default !== undefined) d[k] = clone(P[k].default) }); if (SAMPLE[e.id] && d.items === undefined) d.items = clone(SAMPLE[e.id]);
  return { n: (e.name && e.name.zh) || e.id, d: d, f: Object.keys(P), api: e.api, wide: WIDE[e.id], h: function (p) { var o = {}; Object.keys(p || {}).forEach(function (k) { var v = shown(p[k]); o[k] = P[k] && P[k].type === 'list' && !Array.isArray(v) ? [] : v }); return window.DQR[e.id](o, DX) } } }
/* 堆叠主轴对齐的合法值；没写或不认识的 = 旧文档的居中，不迁移 */
var STJ = { VStack: CONT.VStack.props.justify, HStack: CONT.HStack.props.justify };
var isCont = function (t) { return !!CONT[t] && !CONT[t].leaf };
var tname = function (t) { return (CONT[t] || LEAF[t] || { n: t === 'Placeholder' ? '占位块' : t }).n };
function nname(n) { var s = n.p && (n.p.text || n.p.title); s = isB(s) ? shown(s) : s; return (s ? '「' + s + '」' : '') + tname(n.t) }

/* ---------- 树的工具 ---------- */
function index(doc) { var m = {}; (function w(n, p, i) { m[n.id] = { n: n, p: p, i: i }; (n.c || []).forEach(function (c, j) { w(c, n.id, j) }) })(doc.root, null, 0); return m }
function find(doc, id) { var r = null; (function w(n) { if (r) return; if (n.id === id) { r = n; return } (n.c || []).forEach(w) })(doc.root); return r }
function parentOf(doc, id) { var r = null; (function w(n) { if (r) return; (n.c || []).forEach(function (c) { if (c.id === id) r = n; else w(c) }) })(doc.root); return r }
function inside(node, id) { var f = false; (function w(n) { if (n.id === id) f = true; (n.c || []).forEach(w) })(node); return f }
function pathName(doc, pid) { var M = index(doc), a = []; while (pid && M[pid]) { a.unshift(nname(M[pid].n)); pid = M[pid].p } return a.slice(-3).join(' › ') }
function accepts(doc, parent, type, movingId) { return window.AdvDoc.accepts(doc, parent, type, movingId) }
function newNode(doc, type) {
  var mx = 0; Object.keys(index(doc)).forEach(function (k) { var m = /^o(\d+)$/.exec(k); if (m) mx = Math.max(mx, +m[1]) }); DZ.seq = Math.max(DZ.seq || 0, mx) + 1;
  var n = { id: 'o' + DZ.seq, t: type, p: {} };
  if (type === 'Placeholder') n.p = { text: '', size: 'm' };
  else if (LEAF[type]) n.p = clone(LEAF[type].d);
  else {
    if (!CONT[type].leaf) n.c = [];
    if (type === 'NavigationStack' || type === 'Sheet') n.p.title = '标题';
    if (type === 'Tab') { n.p.title = '新标签'; n.p.icon = 'star' }
    if (type === 'NavigationSplitView') n.c = [{ id: n.id + 's', t: 'Sidebar', p: {}, c: [] }, { id: n.id + 'd', t: 'Detail', p: {}, c: [] }];
  }
  return n;
}

/* ---------- 改动清单：拿两棵树按 id 比结果，不记过程 ---------- */
function lcs(a, b) { var n = a.length, m = b.length, T = [], i, j; for (i = 0; i <= n; i++) { T[i] = [0]; for (j = 1; j <= m; j++) T[i][j] = 0 }
  for (i = 1; i <= n; i++) for (j = 1; j <= m; j++) T[i][j] = a[i - 1] === b[j - 1] ? T[i - 1][j - 1] + 1 : Math.max(T[i - 1][j], T[i][j - 1]);
  var keep = {}; i = n; j = m; while (i && j) { if (a[i - 1] === b[j - 1]) { keep[a[i - 1]] = 1; i--; j-- } else if (T[i - 1][j] >= T[i][j - 1]) i--; else j-- } return keep }
function diff(a, b) {
  var A = index(a), B = index(b), ops = [], k;
  for (k in A) if (!B[k] && (A[k].p === null || B[A[k].p])) ops.push({ op: 'remove', id: k, was: { parent: A[k].p, index: A[k].i, t: A[k].n.t, name: nname(A[k].n), path: pathName(a, A[k].p) } });
  for (k in B) if (!A[k] && B[k].p && A[B[k].p]) ops.push({ op: 'add', id: k, node: clone(B[k].n), to: { parent: B[k].p, index: B[k].i } });
  var moved = {};
  for (k in B) if (A[k] && A[k].p !== B[k].p) moved[k] = 1;
  for (k in B) { var nb = B[k].n; if (!A[k] || !nb.c) continue; var same = function (M, pid) { return function (c) { return A[c.id] && B[c.id] && A[c.id].p === pid && B[c.id].p === pid } };
    var sa = (A[k].n.c || []).filter(same(A, k)).map(function (c) { return c.id }), sb = nb.c.filter(same(B, k)).map(function (c) { return c.id }), keep = lcs(sa, sb);
    sb.forEach(function (id) { if (!keep[id]) moved[id] = 1 }) }
  for (k in moved) ops.push({ op: 'move', id: k, from: { parent: A[k].p, index: A[k].i }, to: { parent: B[k].p, index: B[k].i } });
  for (k in B) if (A[k]) { if (A[k].n.t !== B[k].n.t) ops.push({ op: 'set', id: k, key: 't', from: A[k].n.t, to: B[k].n.t }); var pa = A[k].n.p || {}, pb = B[k].n.p || {}, keys = {}; Object.keys(pa).concat(Object.keys(pb)).forEach(function (x) { keys[x] = 1 });
    var js = function (v) { return v == null ? '' : JSON.stringify(v) };
    Object.keys(keys).forEach(function (x) { if (js(pa[x]) !== js(pb[x])) ops.push({ op: 'set', id: k, key: x, from: pa[x] == null ? null : pa[x], to: pb[x] == null ? null : pb[x] }) });
    var ba = A[k].n.b || {}, bb = B[k].n.b || {}, bk = {}; Object.keys(ba).concat(Object.keys(bb)).forEach(function (x) { bk[x] = 1 });   /* 接线（b）：set 带 in:'b'（约定 3.6） */
    Object.keys(bk).forEach(function (x) { if (js(ba[x]) !== js(bb[x])) ops.push({ op: 'set', id: k, in: 'b', key: x, from: ba[x] == null ? null : ba[x], to: bb[x] == null ? null : bb[x] }) }) }
  var na = {}; (a.notes || []).forEach(function (n) { na[n.id] = 1 });
  (b.notes || []).forEach(function (n) { if (!na[n.id]) ops.push({ op: 'note', id: n.id, node: n.node, text: n.text }) });
  var ord = { move: 0, add: 1, remove: 2, set: 3, note: 4 }; ops.sort(function (x, y) { return ord[x.op] - ord[y.op] });
  return ops;
}
function apply(doc, ops) { return window.AdvDoc.apply(doc, ops) }
/* 改动清单的人话和结构都来自共享的 AdvDoc.opItem（服务端发进对话、出方案用的是同一个），这里只补设计器自己认得的组件中文名 */
var KITN = { get: function (t) { var l = LEAF[t]; return l ? l.n : undefined } };
function opText(o, a, b) { return window.AdvDoc.opText(o, a, b, KITN) }

/* ---------- 状态 ----------
   T-156 第一期：不再有「草稿＋✓／✕」。每一步改动立刻改 DZ.base（画面上马上变），并自动存到服务端（PUT /doc，by=owner，见 wire.js 的 DZ.io.save）；
   「提交」＝把上次提交以来的改动清单发给 agent（POST /doc/commit）。撤销／重做是本页的整份快照栈，撤到哪一版也照样自动存。 */
var DEV = { iphone: { n: 'iPhone 17 Pro', w: 402, h: 874, r: 50 }, ipad: { n: 'iPad Pro 13', w: 1366, h: 1024, r: 26 }, duo: { n: 'iPhone Duo', w: 466, h: 678, r: 42 }, mac: { n: '电脑窗口', w: 1440, h: 900, r: 12 } };
/* 对照五档：窄、中、宽、矮、竖轴（设计规范 8.1；档位界线只取 web/tier.js 的 600／1000／矮 500） */
var TIERS = [{ k: 'narrow', n: '窄', dev: 'iphone', w: 402, h: 874 }, { k: 'medium', n: '中', dev: 'ipad', w: 820, h: 1180 }, { k: 'wide', n: '宽', dev: 'mac', w: 1440, h: 900 }, { k: 'short', n: '矮', dev: 'iphone', w: 874, h: 402 }, { k: 'rail', n: '竖轴', dev: 'duo', w: 466, h: 678 }];
var DZ = window.DZ = { adv: null, server: null, base: null, sub: null, sel: null, dev: 'ipad', W: 1366, H: 1024, view: { tab: {}, side: {} }, busy: null, seq: 0,
  tool: 'edit', cmp: false, rtab: null, sheet: null, lrail: null, hist: [], fut: [], warn: null, agentHit: {}, save: 'ok', q: '',
  CONT: CONT, LEAF: LEAF, leafOf: leafOf, diff: diff, apply: apply, index: index, find: find, opText: opText, accepts: accepts, TIERS: TIERS };
DZ.cur = function () { return DZ.base };
DZ.dirty = function () { return !!(DZ.server && DZ.base && diff(DZ.server, DZ.base).length) };
DZ.ops = function () { return DZ.sub && DZ.base ? diff(DZ.sub, DZ.base) : [] };   /* DZ.sub＝服务端记着的「上次提交的那一版」（GET /doc 的 sub）：换浏览器、换设备，清单一样 */
DZ.io = { save: function () {}, commit: function () {}, check: function () {} };
function tier() { var mq = function (q) { return typeof matchMedia === 'function' && matchMedia(q).matches }; try { if (typeof dqTier === 'function') { var o = dqTier(); return { t: o.t, w3: o.w3, short: o.short, rail: o.rail } } } catch (_) {}
  return { t: mq('(min-width:1000px)') ? 'w' : mq('(min-width:600px)') ? 'm' : 'n', w3: mq('(min-width:1200px)'), short: mq('(max-height:499px)'), rail: false } }   /* 档位只取 web/tier.js；它不在时才用媒体查询兜底（不读窗口尺寸） */
DZ.tier = tier;
/* 服务端来了新一版：本页没有没存上的改动就直接换上；有就把本页的改动按 id 重新套到新版上（套不上的说一声）。
   by=agent 的那一版：改过的块闪一下主题色边，结构树里标「agent 改」。 */
DZ.onRemote = function (doc, by, sub) {
  var old = DZ.base, mine = DZ.server && old ? diff(DZ.server, old) : [];
  DZ.server = doc;
  if (sub && sub.root) DZ.sub = sub;
  if (!old) { DZ.base = clone(doc); DZ.sub = DZ.sub || clone(doc); render(); return }
  var next = clone(doc), failed = mine.length ? apply(next, clone(mine)) : [];
  if (failed.length) say(failed.length + ' 处改动没接上（agent 刚好也动了这里）');
  var oi = index(old), M = index(next), hit = [];
  if (by === 'agent') { var mv = {}; diff(old, next).forEach(function (o) { if (o.op === 'move') mv[o.id] = 1 });   /* 同一容器里挪位置也算 agent 改（只看父容器会漏） */
    Object.keys(M).forEach(function (k) { if (!oi[k] || mv[k] || JSON.stringify(oi[k].n.p) !== JSON.stringify(M[k].n.p) || oi[k].n.t !== M[k].n.t || oi[k].p !== M[k].p) { hit.push(k); DZ.agentHit[k] = 1 } }) }
  /* agent 写入的每一步也进撤销栈：撤销＝回到它改之前的那一版（撤销同样自动存） */
  if (by === 'agent' && diff(old, next).length) { DZ.hist.push(old); if (DZ.hist.length > 100) DZ.hist.shift(); DZ.fut = []; DZ.typing = false }
  DZ.base = next;
  if (DZ.sel && !find(next, DZ.sel)) DZ.sel = null;
  render();
  hit.forEach(function (k) { var e = nodeEl(k); if (e) { e.getAnimations().forEach(function (a) { a.cancel() }); e.classList.remove('flash'); requestAnimationFrame(function () { e.classList.add('flash') }); setTimeout(function () { e.classList.remove('flash') }, 1300) } });
  if (mine.length) DZ.io.save();
};
/* 存好了（PUT 的回包）：服务端这一版和本页一样就整份换上（带上新的 rev） */
DZ.onSaved = function (doc) { DZ.server = doc; if (!diff(doc, DZ.base).length) DZ.base = clone(doc); DZ.save = 'ok'; head() };
function edit(fn, lazy) {
  if (!DZ.base) return;
  var before = clone(DZ.base), next = clone(DZ.base); fn(next);
  if (!diff(before, next).length) { render(); return }
  if (!lazy || !DZ.typing) { DZ.hist.push(before); if (DZ.hist.length > 100) DZ.hist.shift() }
  DZ.typing = !!lazy; DZ.fut = []; DZ.base = next; DZ.save = 'wait';
  render(); DZ.io.save(lazy ? 600 : 0);
}
DZ.edit = edit;
function undo() { if (!DZ.hist.length) return; DZ.fut.push(clone(DZ.base)); var was = DZ.base; DZ.base = DZ.hist.pop(); diff(was, DZ.base).forEach(function (o) { delete DZ.agentHit[o.id] }); DZ.typing = false; if (DZ.sel && !find(DZ.base, DZ.sel)) DZ.sel = null; DZ.save = 'wait'; render(); DZ.io.save(0) }
function redo() { if (!DZ.fut.length) return; DZ.hist.push(clone(DZ.base)); DZ.base = DZ.fut.pop(); DZ.typing = false; DZ.save = 'wait'; render(); DZ.io.save(0) }
DZ.undo = undo; DZ.redo = redo;
/* 存失败：库外组件、放错位置（422）就退回服务端那一版并说原因；警告清单（kit-only）照样画到画面上 */
DZ.onRefused = function (body) {
  var p = (body && body.problems && body.problems[0]) || {};
  say('这一步没存上：' + (p.message || (body && body.message) || '服务端不收'));
  if (body && body.warnings && body.warnings.length) DZ.warn = { warnings: body.warnings, rev: DZ.server.rev, ranAt: new Date().toISOString(), refused: true };
  if (DZ.hist.length) DZ.hist.pop();
  DZ.base = clone(DZ.server); DZ.save = 'ok'; render();
};
DZ.commit = function () {
  if (DZ.dirty()) { DZ.wantCommit = true; DZ.io.save(0); say('正在存最后一步，存好就提交'); return }
  var ops = DZ.ops(); if (!ops.length) { say('上次提交以来没有改动'); return }
  DZ.io.commit({ baseRev: DZ.server.rev, ops: ops, doc: DZ.base, before: DZ.sub });
};
DZ.onCommitted = function (doc, plan) {
  var bad = warnReal().length; DZ.server = doc; DZ.base = clone(doc); DZ.sub = clone(doc); DZ.wl = null;
  DZ.rtab = 'chat'; DZ.sel = DZ.sel && find(doc, DZ.sel) ? DZ.sel : null;
  DZ.planView = null; banner('已提交给顾问' + (plan && plan.ver ? '，正在出第 ' + plan.ver + ' 版方案' : '') + (bad ? '（有 ' + bad + ' 处检查没过）' : '')); if (plan && DZ.onPlan) DZ.onPlan(plan, true); else render();
  [60, 500, 1500].forEach(function (ms) { setTimeout(function () { try { imBottom() } catch (_) {} }, ms) });   /* 对话滚到刚发出的那一条 */
};
/* 顶部一句提示（4 秒后收起）：存在 DZ 里，整页重画也不丢 */
function banner(s) { DZ.banner = s; clearTimeout(DZ.bt); DZ.bt = setTimeout(function () { DZ.banner = null; var b = el.querySelector('[data-dzrow=banner]'); if (b) b.remove() }, 4000) }
function bannerHtml() { return DZ.banner ? '<div class="glass cap" data-dzrow="banner" role="status">' + esc(DZ.banner) + '</div>' : '' }
DZ.setWarn = function (c) { DZ.warn = c && Array.isArray(c.warnings) ? c : null; render() };

/* ---------- 渲染 ---------- */
var el = document.createElement('div'); el.className = 'dz'; el.id = 'dzApp'; DZ.el = el;
function nodeEl(id) { return el.querySelector('.dz-stage .dz-frame [data-n="' + id + '"]') }
function noteBadge(n) { var L = (DZ.cur().notes || []).filter(function (x) { return x.node === n.id && !x.done }); return L.length ? '<s class="dz-note">' + L.length + '</s>' : '' }
function A(n, cls, st, extra) { return ' class="dz-n ' + cls + (n.id === DZ.sel ? ' dz-on' : '') + '" data-n="' + n.id + '" data-t="' + n.t + '"' + (st ? ' style="' + st + '"' : '') + (extra || '') }
function kids(n, list) { var c = (list || n.c || []).filter(function (x) { return x.t !== 'Sheet' }); return c.length ? c.map(node).join('') : '<div class="dz-slot">拖到这里</div>' }
function node(n) {
  var p = n.p || {}, t = n.t, b = noteBadge(n);
  var off = (n.b && n.b.show === false) || String(p.hidden) === 'true';   /* 不显示＝b.show:false（约定 3.1）；p.hidden 是第一期的旧写法，只读不写 */
  if (off && DZ.tool !== 'edit') return '';
  var hid = off ? ' data-hid="1"' : '';
  if (t === 'Placeholder') return '<div' + A(n, 'dz-Placeholder', '', ' data-size="' + esc(p.size || 'm') + '"' + hid) + '>' + esc(p.text || '占位块：写一句这里要什么') + b + '</div>';
  if (LEAF[t]) return '<div' + A(n, 'dz-leaf' + (LEAF[t].wide ? ' dz-wide' : ''), '', hid) + '>' + LEAF[t].h(p) + b + '</div>';
  if (t === 'Spacer') return '<div' + A(n, 'dz-Spacer') + '></div>';
  if (t === 'VStack' || t === 'HStack') return '<div' + A(n, 'dz-' + t, '--g:' + GAP[p.spacing || 'm'] + 'px;--a:' + AL[p.align || 'center'], ' data-pad="' + esc(p.pad || '0') + '"' + (STJ[t].indexOf(p.justify) >= 0 ? ' data-j="' + p.justify + '"' : '') + hid) + '>' + kids(n) + b + '</div>';
  if (t === 'ZStack') return '<div' + A(n, 'dz-ZStack', '--a:' + ZAL[p.align || 'center'], hid) + '>' + kids(n) + b + '</div>';
  if (t === 'List') return '<div' + A(n, 'dz-List', '', ' data-style="' + esc(p.style || 'inset') + '"' + hid) + '>' + kids(n) + b + '</div>';
  if (t === 'ScrollView') return '<div' + A(n, 'dz-ScrollView', '', ' data-axis="' + esc(p.axis || 'vertical') + '"' + hid) + '>' + kids(n) + b + '</div>';
  if (t === 'Grid') return '<div' + A(n, 'dz-Grid', '--c:' + (parseInt(p.cols, 10) || 3) + ';--g:' + GAP[p.spacing || 'm'] + 'px', ' data-cols="' + esc(p.cols || '3') + '"' + hid) + '>' + kids(n) + b + '</div>';
  if (t === 'Toolbar') return '<div' + A(n, 'dz-Toolbar', '', ' data-place="' + esc(p.place || 'top') + '"' + hid) + '>' + kids(n) + b + '</div>';
  if (t === 'NavigationStack') { var tb = (n.c || []).filter(function (c) { return c.t === 'Toolbar' }), rest = (n.c || []).filter(function (c) { return c.t !== 'Toolbar' && c.t !== 'Sheet' }), inl = p.titleMode === 'inline';
    return '<div' + A(n, 'dz-NavigationStack') + '>' + tb.map(node).join('') + (p.title ? '<div class="dz-nvt' + (inl ? ' inline' : '') + '">' + (inl ? esc(shown(p.title)) : '<div class="title tone"><b>' + esc(shown(p.title)) + '</b></div>') + '</div>' : '') + '<div class="dz-nvc">' + (rest.length ? rest.map(node).join('') : '<div class="dz-slot">拖到这里</div>') + '</div>' + b + '</div>' }
  if (t === 'TabView') { var tabs = (n.c || []).filter(function (c) { return c.t === 'Tab' }), i = Math.min(DZ.view.tab[n.id] || 0, Math.max(0, tabs.length - 1));
    return '<div' + A(n, 'dz-TabView') + '>' + (tabs[i] ? node(tabs[i]) : '<div class="dz-slot">先放一个标签页</div>') + '<div class="dz-tabbar"><div class="glass cap tabs" role="tablist" style="--n:' + (tabs.length || 1) + ';--i:' + i + '"><span class="pill" aria-hidden="true"></span>' +
      tabs.map(function (c, j) { return '<button role="tab" aria-selected="' + (j === i) + '" data-dztab="' + n.id + ':' + j + '" data-tabnode="' + c.id + '">' + ic(c.p && c.p.icon || 'star') + esc(shown(c.p && c.p.title) || '') + '</button>' }).join('') + '</div></div>' + b + '</div>' }
  if (t === 'Tab' || t === 'Detail') return '<div' + A(n, 'dz-' + t) + '>' + kids(n) + b + '</div>';
  if (t === 'Sidebar') return '<div' + A(n, 'dz-Sidebar' + (DZ.view.side[n.id] ? ' show' : '')) + '>' + kids(n) + b + '</div>';
  if (t === 'NavigationSplitView') return '<div' + A(n, 'dz-NavigationSplitView') + '>' + (n.c || []).map(node).join('') + b + '</div>';
  return '<div' + A(n, 'dz-Placeholder') + '>不认识的类型 ' + esc(t) + '</div>';
}
function sheetLayer(doc) { var s = (doc.root.c || []).filter(function (c) { return c.t === 'Sheet' && String((c.p || {}).open) !== 'false' }).pop(); if (!s) return '';
  return '<div class="dz-sheetlayer"><section' + A(s, 'glass sheet dz-Sheet', '', ' data-detent="' + esc((s.p || {}).detent || 'medium') + '"') + '><header><b>' + esc(shown((s.p || {}).title) || '') + '</b></header><div class="dz-shc">' + kids(s) + '</div>' + noteBadge(s) + '</section></div>' }
/* 设备外框（ui.device-frame）：外层占缩放后的大小，里层按设备点数排版再缩放 */
function frame(dev, W, H, s, doc, extra) { var d = DEV[dev] || DEV.ipad;
  return '<div class="dq-dev-box" data-dev="' + dev + '" style="--dq-dev-w:' + W + 'px;--dq-dev-h:' + H + 'px;--dq-dev-s:' + s.toFixed(4) + ';--dq-dev-r:' + d.r + 'px">' +
    '<div class="dq-dev dz-frame" data-dev="' + dev + '"' + (DZ.th ? ' data-th="' + DZ.th + '"' : '') + '><div class="dq-dev-st dz-status"><span>9:41</span><span></span></div><div class="dq-dev-scr dz-page">' + (tryOn() ? tryBar(DZ.tryStack && DZ.tryStack.length) : node(doc.root)) + '</div>' + (tryOn() ? '' : sheetLayer(doc)) + '</div>' + (extra || '') + '</div>' }
/* 「操作」＝试用（约定 4.2 第 1 条，AUD 12-02）：单屏时画面里不画编辑用的样子，改由素材库 DQRender 把这份文档画成能点的界面——和 App 运行时同一个渲染器、同一份文档。
   不接真实数据、不执行真实动作：数据读不到（用设计里填的示例）、动作只给一句「这里会：…」；「去哪一页」能跳到应用里已有的那一页并能返回。
   挂在一个常驻的块上（整页重画时挪回去）；文档换了版就 update，回到「编辑」就拆掉。「全屏试用」是同一份文档的另一个挂点（DZ.full） */
function tryOn() { return DZ.tool === 'use' && !DZ.cmp && !!window.DQRender && typeof dqrEnv === 'function' }
/* 渲染器要每项带 key 才选得了（设计里的分段、胶囊项只写字）：交给渲染器之前按字补上 key */
function tryDoc() { if (DZ.tryRaw !== DZ.base) { DZ.tryRaw = DZ.base; DZ.tryNorm = clone(DZ.base); (function w(n) { var p = n.p || {}; Object.keys(p).forEach(function (k) { if (Array.isArray(p[k])) p[k].forEach(function (it, i) { if (it && typeof it === 'object' && it.key == null) it.key = it.text != null ? it.text : String(i) }) }); (n.c || []).forEach(w) })(DZ.tryNorm.root) }
  return DZ.tryStack && DZ.tryStack.length ? DZ.tryStack[DZ.tryStack.length - 1] : DZ.tryNorm }
var tryBtn = '';   /* 刚点的那颗按钮自己的字：提示用它说话，不露程序里的动作名 */
var TRYMODS = { load: function () { return Promise.reject({ message: '试用里不接真实数据' }) }, call: function () { say('这里会：执行「' + (tryBtn || '这个按钮') + '」的动作'); return Promise.resolve() }, action: function () { return null }, data: function () { return null } };
function tryHost() {
  var h = document.createElement('div'); h.className = 'dqr-host dz-try';
  h.addEventListener('click', function (e) { var t = e.target.closest('button,[role=button]'); tryBtn = t ? (t.getAttribute('aria-label') || t.textContent || '').trim() : '' }, true);
  h.addEventListener('click', function (e) { var b = e.target.closest('.kit-segment [role=tab],.dq-scope-o'); if (!b) return;   /* 分段、胶囊选项：渲染器只在设计里接了动作时才动，试用里总要能选 */
    [].forEach.call(b.parentNode.children, function (x) { if (x.hasAttribute('aria-selected')) x.setAttribute('aria-selected', String(x === b)); if (x.hasAttribute('aria-checked')) x.setAttribute('aria-checked', String(x === b)) }) });
  return h }
function tryMountIn(host, key) {
  if (!DZ[key]) DZ[key] = DQRender.mount(host, tryDoc(), dqrEnv({ mods: TRYMODS, head: undefined,
    navigate: function (p) { var pg = typeof DQDESIGN !== 'undefined' && DQDESIGN.pages[p]; if (!pg) { say('这里会：去「' + p + '」页'); return } DZ.tryStack = (DZ.tryStack || []).concat([pg]); tryRefresh() },
    back: function () { tryBack() } }));
  return DZ[key] }
function tryRefresh() { ['tryApp', 'fullApp'].forEach(function (k) { if (DZ[k]) DZ[k].update(tryDoc()) }); var q = el.querySelector('.dz-trybar'); if (q) q.hidden = !(DZ.tryStack && DZ.tryStack.length) }
function tryBack() { if (DZ.tryStack && DZ.tryStack.length) { DZ.tryStack.pop(); tryRefresh() } else if (DZ.full) fullClose() }
function tryMount() {
  var pg = tryOn() && el.querySelector('.dz-stage .dz-page');
  if (!pg) { if (DZ.tryApp) { DZ.tryApp.destroy(); DZ.tryApp = DZ.tryHost = null } return }
  if (!DZ.tryApp) { DZ.tryHost = tryHost(); tryMountIn(DZ.tryHost, 'tryApp'); DZ.tryAt = tryDoc() }
  else if (DZ.tryAt !== tryDoc()) { DZ.tryApp.update(tryDoc()); DZ.tryAt = tryDoc() }
  if (DZ.tryHost.parentNode !== pg) pg.appendChild(DZ.tryHost);
  var bar = pg.querySelector('.dz-trybar'); if (bar) bar.hidden = !(DZ.tryStack && DZ.tryStack.length);
}
function tryBar(shown) { return '<div class="dz-trybar"' + (shown ? '' : ' hidden') + '><button type="button" class="glass round press" data-dz="tryback" aria-label="返回" title="返回">' + ic('left') + '</button></div>' }
/* 全屏试用：同一份文档整屏画成能点的界面，左上角一个返回（有跳过页就先退一页） */
function fullOpen() { fullClose(); DZ.full = true; var w = document.createElement('div'); w.className = 'dz-full'; if (DZ.th) w.dataset.th = DZ.th; w.innerHTML = tryBar(true) + '<div class="dz-fullbd"></div>'; document.body.appendChild(w); w.querySelector('[data-dz=tryback]').addEventListener('click', tryBack);
  DZ.fullHost = tryHost(); w.querySelector('.dz-fullbd').appendChild(DZ.fullHost); tryMountIn(DZ.fullHost, 'fullApp'); try { glassUp() } catch (_) {} }
function fullClose() { if (DZ.fullApp) { DZ.fullApp.destroy(); DZ.fullApp = DZ.fullHost = null } var w = document.querySelector('.dz-full'); if (w) w.remove(); DZ.full = false }
DZ.fullOpen = fullOpen; DZ.fullClose = fullClose;

/* 素材库（素材面板）：目录里 tier=part 的全部条目（wire.js 填 DZ.PAL）；按住拖进画面，点一下＝放进选中的容器 */
function palHtml() {
  var q = (DZ.q || '').trim().toLowerCase(), hit = function (e) { return !q || e.q.indexOf(q) >= 0 };
  var row = function (e) { return '<button class="li press" data-pal="' + esc(e.t) + '"><i>' + (KIC[e.icon] || '') + '</i><span class="sxt"><b>' + esc(e.n) + '</b>' + '</span></button>' };
  var grp = function (h, L) { L = L.filter(hit); return L.length ? '<h4>' + h + '</h4><div class="grp">' + L.map(row).join('') + '</div>' : '' };
  var P = DZ.PAL || [], ph = P.filter(function (e) { return e.t === 'Placeholder' }), c = P.filter(function (e) { return e.kind === 'layout' }), l = P.filter(function (e) { return e.kind !== 'layout' && e.t !== 'Placeholder' });
  return '<div class="dz-palh"><div class="sxq">' + ic('find') + '<input id="dzq" type="search" placeholder="搜容器或组件" aria-label="搜容器或组件" value="' + esc(DZ.q || '') + '"></div></div><div class="dz-pl">' +
    (DZ.replace ? '<h4>选一个来替换（再点一次「换成…」取消）</h4>' + grp('组件（Digitaq Kit）', l) : grp('还没想好', ph) + grp('版面（先放它）', c) + grp('组件（Digitaq Kit）', l)) + '</div>';
}
DZ.KIC = KIC;
/* 结构树（ui.structure-tree）：点一行＝选中画面上那一块 */
var TIC = { NavigationStack: 'file', Toolbar: 'more', VStack: 'albums', HStack: 'albums', List: 'list', Grid: 'grid', TabView: 'grid', Tab: 'star', ScrollView: 'albums', ZStack: 'albums', Sheet: 'up', NavigationSplitView: 'split', Sidebar: 'split', Detail: 'file', Spacer: 'min' };
function treeHtml(doc) { var out = [];
  (function w(n, lv) { var p = n.p || {}, s = shown(p.text || p.title) || '', nm = tname(n.t);
    out.push('<li class="dq-tree-i press" role="treeitem" style="--lv:' + lv + '" aria-selected="' + (n.id === DZ.sel) + '" data-dzsel="' + n.id + '">' + ic(TIC[n.t] || (LEAF[n.t] ? 'pill' : 'file')).replace('<svg', '<svg class="ic"') + '<span title="' + esc(nm) + '">' + esc(s || nm) + '</span>' + (DZ.agentHit[n.id] ? '<em class="dq-tree-tag">agent 改</em>' : '') + '</li>');
    (n.c || []).forEach(function (c) { w(c, lv + 1) }) })(doc.root, 0);
  return '<ul class="dq-tree" role="tree" aria-label="结构">' + out.join('') + '</ul>' }

/* 属性（ui.inspector-rail 的内容）：选中这一块的文字、图标、显示、所在容器的对齐与间距、换成…、跟 agent 说这块 */
var chipT = null;   /* 正在出属性栏的这一块的类型：同一个词在容器和组件上意思不同（plain＝占满一行／普通） */
function chips(key, vals, cur, icons, lab) { return '<div class="glass cap cbseg kit-segment dz-ch' + (icons ? ' ic' : '') + '" role="tablist" aria-label="' + esc(lab || LBL[key] || key) + '">' + vals.map(function (v) { return '<button type="button" role="tab" aria-selected="' + (String(cur) === String(v)) + '" data-dzset="' + key + '" data-v="' + esc(v) + '"' + (icons ? ' aria-label="' + esc(v || '无') + '"' : '') + '>' + (icons ? (v ? ic(v) : '无') : esc(key === 'justify' ? t('designer.justify.' + v) : LBL[key + ':' + v] || window.AdvDoc.valName(key, v, chipT))) + '</button>' }).join('') + '</div>' }
function propHtml() {
  var doc = DZ.cur(), n = DZ.sel && find(doc, DZ.sel);
  if (!n) return '<p class="dz-h">在画面上点一块就能改它的属性；双击文字直接改字。</p>';
  var p = n.p || {}, L = LEAF[n.t], C = CONT[n.t], par = parentOf(doc, n.id), pc = par && CONT[par.t], h = ''; chipT = n.t;
  var row = function (lab, c, sub) { return '<div class="dq-insp-row"><span>' + lab + (sub ? '<small> ' + sub + '</small>' : '') + '</span>' + c + '</div>' };
  var tx = function (key, lab) { var v = p[key]; v = Array.isArray(v) ? v.map(function (x) { return x && x.text != null ? x.text : '' }).join('，') : isB(v) ? shown(v) : v; return '<label class="dq-insp-row dz-tx"><span>' + lab + '</span><input type="text" data-dzin="' + key + '" value="' + esc(v == null ? '' : v) + '" autocomplete="off" aria-label="' + lab + '"></label>' };
  h += '<div class="dq-insp-ttl">' + ic(TIC[n.t] || (L ? 'pill' : 'file')).replace('<svg', '<svg class="ic"') + '<div><b>' + esc(shown(p.text || p.title) || tname(n.t)) + '</b><small>' + esc(tname(n.t)) + (par ? ' · 在「' + esc(tname(par.t)) + '」里' : '') + '</small></div></div>';
  var own = blockWarns(n.id).length; if (own) h += '<button type="button" class="dq-insp-warn press" data-dzrow="own" data-dzwl="own">这块有 ' + own + ' 处没过' + ic('right') + '</button>';
  var g = '';
  if (n.t === 'Placeholder') g += tx('text', '要什么');
  else if (L) L.f.forEach(function (k) { var sp = L.api.props[k] || {}, v = p[k], lab = PN[k] || k;   /* 按积木接口的类型出改法；接了数据的属性只显示接到哪 */
    if (isB(v) && !('k' in v)) { g += row(lab, '<small class="dz-bind">' + esc(shown(v) || '接输入') + '</small>'); return }
    if (sp.type === 'text' || sp.type === 'count' || sp.type === 'list') g += tx(k, lab);
    else if (sp.type === 'enum') g += row(lab, chips(k, sp.values, v == null ? sp.default : v));
    else if (sp.type === 'bool') g += row(lab, '<button type="button" class="sw" role="switch" data-dzbool="' + esc(k) + '" aria-checked="' + (v === true) + '" aria-label="' + esc(lab) + '"></button>') });
  else if (C) Object.keys(C.text || {}).forEach(function (k) { g += tx(k, C.text[k]) });
  if (n.id !== doc.root.id && !(C && C.fixed)) g += row('显示', '<button type="button" class="sw" role="switch" data-dzhide="1" aria-checked="' + !((n.b && n.b.show === false) || String(p.hidden) === 'true') + '" aria-label="显示"></button>');
  if (g) h += '<div class="dq-insp-grp">' + g + '</div>';
  if (L && L.f.indexOf('icon') >= 0) h += '<p class="dq-insp-lab">图标</p><div class="dq-insp-grp dz-icons" role="group" aria-label="图标">' + (L.api.props.icon && L.api.props.icon.required ? [] : ['']).concat(ICONS.slice(0, 15)).map(function (v) { return '<button type="button" class="glass round press" data-dzset="icon" data-v="' + esc(v) + '" aria-pressed="' + (String(p.icon || '') === v) + '" aria-label="' + esc(v ? window.AdvDoc.valName('icon', v) : '不要图标') + '" title="' + esc(v ? window.AdvDoc.valName('icon', v) : '不要图标') + '">' + (v ? DX.icon(v) : '无') + '</button>' }).join('') + '</div>';
  if (C && C.props) { var cg = ''; Object.keys(C.props).forEach(function (k) { cg += row(k === 'justify' ? t(n.t === 'HStack' ? 'designer.horizontal' : 'designer.vertical') : LBL[k] || k, chips(k, C.props[k], p[k] || C.props[k][k === 'spacing' ? 1 : k === 'align' ? (n.t === 'ZStack' ? 4 : 1) : k === 'justify' || k === 'cols' ? 1 : 0])) }); if (cg) h += '<p class="dq-insp-lab">这一块的排版</p><div class="dq-insp-grp">' + cg + '</div>' }
  if (pc && pc.props && (pc.props.align || pc.props.spacing)) { var pp = par.p || {}, pg = '';
    if (pc.props.align) pg += row('对齐', chips('align', pc.props.align.slice(0, 3), pp.align || pc.props.align[1], false, '对齐').replace(/data-dzset=/g, 'data-dzpar="' + par.id + '" data-dzset='));
    if (pc.props.spacing) pg += row('间距', chips('spacing', pc.props.spacing, pp.spacing || 'm', false, '间距').replace(/data-dzset=/g, 'data-dzpar="' + par.id + '" data-dzset='));
    h += '<p class="dq-insp-lab">所在容器的对齐与间距</p><div class="dq-insp-grp">' + pg + '</div>' }
  var acts = '';
  if (L || n.t === 'Placeholder') acts += '<button type="button" class="dq-insp-row press" data-dz="swap"><span>换成…</span><small>' + (DZ.replace ? '在素材库里点一个' : '素材库同类') + '</small></button>';
  acts += '<button type="button" class="dq-insp-row press" data-dz="say"><span>跟 agent 说这块</span>' + ic('msg') + '</button>';
  acts += '<button type="button" class="dq-insp-row press" data-dz="note"><span>批注</span>' + ic('right') + '</button>';
  if (n.id !== doc.root.id && !(C && C.fixed)) acts += '<button type="button" class="dq-insp-row press dz-del" data-dz="del"><span>删除这一块</span>' + ic('trash') + '</button>';
  h += '<div class="dq-insp-grp">' + acts + '</div>';
  if (STJ[n.t]) h += '<button type="button" class="glass cap txt press dz-swiftb" data-dzswift="1">' + esc(t('designer.swift')) + '</button>';
  return h;
}
var TN = { narrow: '窄档', medium: '中档', wide: '宽档', short: '矮档', rail: '竖轴（右侧竖排按钮栏）', all: '' };
function warnList() { var c = DZ.warn; if (!c || !Array.isArray(c.warnings)) return []; return c.warnings.filter(function (w) { return w && w.message }) }
/* 「检查没跑成」那一条（规则 check）不算没过：只在属性栏顶上写一行，不进数字、不圈画面 */
/* 同一块同一条规则只留一条：只差在「窄档／竖轴…」这些档位字样的，合成一条，档位合并写在句子里（接口清单里仍是分档的原始数据） */
var TW = /(窄档|中档|宽档|矮档|竖轴)(?:[、＋+和](窄档|中档|宽档|矮档|竖轴))*/, TWO = ['窄档', '中档', '宽档', '矮档', '竖轴'];
function warnReal() { var by = {}, out = [];
  warnList().forEach(function (w) { if (w.rule === 'check') return; var m = TW.exec(w.message), tiers = m ? m[0].split(/[、＋+和]/) : [], base = m ? w.message.replace(TW, '\u0001') : w.message, k = w.rule + '|' + wIds(w).slice().sort().join(',') + '|' + base, h = by[k];
    if (!h) { h = by[k] = Object.assign({}, w, { _t: [], _base: base }); out.push(h) } else if (w.severity === 'error') h.severity = 'error';
    tiers.forEach(function (x) { if (h._t.indexOf(x) < 0) h._t.push(x) }) });
  out.forEach(function (h) { if (h._t.length) h.message = h._base.replace('\u0001', TWO.filter(function (x) { return h._t.indexOf(x) >= 0 }).join('、')) });
  return out }
function warnFail() { return warnList().filter(function (w) { return w.rule === 'check' })[0] }
function wIds(w) { return w.nodeIds && w.nodeIds.length ? w.nodeIds : w.nodeId ? [w.nodeId] : [] }
function blockWarns(id) { return warnReal().filter(function (w) { return wIds(w).indexOf(id) >= 0 }) }
/* 一条警告的三段话：哪里不对（含是哪一块）。怎么改。末尾小字规范条款 */
function warnParts(w) { var m = String(w.message), rule = '', r = /（(规范[^）]*)）\s*$/.exec(m); if (r) { rule = r[1]; m = m.slice(0, r.index) }
  var i = m.indexOf('。'), what = i < 0 ? m : m.slice(0, i), fix = i < 0 ? '' : m.slice(i + 1).replace(/。\s*$/, '');
  var pre = TN[w.tier] && what.indexOf(TN[w.tier]) < 0 ? TN[w.tier] + '：' : ''; return { what: pre + what, fix: fix, rule: rule } }
function warnRow(w, i) { var p = warnParts(w); return '<button type="button" class="dq-insp-warn press' + (w.severity === 'error' ? '' : ' warn') + '" data-dzrow="wr" data-dzwarn="' + i + '"><span><b>' + esc(p.what) + '</b>' + (p.fix ? '<em>' + esc(p.fix) + '</em>' : '') + (p.rule ? '<small>' + esc(p.rule) + '</small>' : '') + '</span>' + ic('right') + '</button>' }
/* 警告列表：占满面板，带返回；only＝只看这一块 */
function warnListHtml() { var only = DZ.wl && DZ.wl.only, L = warnReal(), shown = L.map(function (w, i) { return [w, i] }).filter(function (x) { return !only || wIds(x[0]).indexOf(only) >= 0 }), n = only && find(DZ.cur(), only);
  return '<div class="dq-insp-ttl" data-dzrow="wlh"><button type="button" class="glass round press" data-dzwl="back" aria-label="返回属性">' + ic('left') + '</button><b>' + (n ? esc(nname(n)) + ' · ' : '检查：') + shown.length + ' 处没过</b></div><div class="dz-warns">' + shown.map(function (x) { return warnRow(x[0], x[1]) }).join('') + '</div>' }
/* 属性栏顶上只占一行摘要（没有未过的就不显示）；检查没跑成时多一行大白话 */
function sumHtml() { var f = warnFail(), n = warnReal().length;
  return (f ? '<p class="dz-h" data-dzrow="fail" role="status">' + esc(f.message) + '</p>' : '') + (n ? '<button type="button" class="dq-insp-warn press" data-dzrow="sum" data-dzwl="all"><b>检查：' + n + ' 处没过</b>' + ic('right') + '</button>' : '') }

function railHtml(T) {
  var tabs = T.t === 'w' ? [['prop', '属性'], ['chat', '对话']] : [['prop', '属性'], ['chat', '对话'], ['pal', '素材']], cur = DZ.rtab;
  var seg = '<div class="glass cap cbseg kit-segment" role="tablist" aria-label="右栏">' + tabs.map(function (x) { return '<button type="button" role="tab" aria-selected="' + (cur === x[0]) + '" data-dzrt="' + x[0] + '">' + x[1] + '</button>' }).join('') + '</div>';
  var close = T.t === 'n' ? '<button type="button" class="glass round press dz-shx" data-dz="shx" aria-label="收起">' + ic('down') + '</button>' : '';
  var body = cur === 'prop' ? (DZ.wl ? '<div class="dq-insp-bd dz-prop">' + warnListHtml() + '</div>' : sumHtml() + '<div class="dq-insp-bd dz-prop">' + propHtml() + '</div>') : cur === 'pal' ? '<div class="dq-insp-bd dz-pal">' + palHtml() + '</div>' : '<div class="dq-insp-bd dz-chatslot" aria-hidden="true"></div>';
  return '<aside class="glass dq-insp dz-rail' + (T.t === 'n' ? ' dz-sheetr' : '') + '" aria-label="检查器" data-kit="ui.inspector-rail"><div class="dq-insp-hd">' + seg + close + '</div>' + body + '</aside>';
}
function leftHtml(doc) { return '<aside class="glass dq-insp dz-left" aria-label="素材库与结构" data-kit="ui.inspector-rail"><div class="dz-lsec dz-pal"><h3 class="dz-lh">素材库<small>按住拖进画面</small></h3>' + palHtml() + '</div><div class="dz-lsec dz-tree"><h3 class="dz-lh">结构<small>' + esc(plain(doc.title)) + '</small></h3>' + treeHtml(doc) + '</div></aside>' }
/* 界面上不出现「打磨」：对话标题「打磨：相册页」只显示「相册页」 */
function plain(s) { return String(s || '').replace(/^打磨[：:]\s*/, '') }
function topHtml(T) {
  var a = null; try { a = advGet(CH.cur) } catch (_) {}
  var ttl = a ? (a.ticket ? a.ticket + ' · ' : '') + plain(a.title) : (DZ.server && DZ.server.title) || '原型';
  var rb = function (k, icn, lab, dis, extra) { return '<button type="button" class="glass round press" data-dz="' + k + '" aria-label="' + lab + '" title="' + lab + '"' + (dis ? ' disabled' : '') + (extra || '') + '>' + ic(icn) + '</button>' };
  var mode = '<div class="glass cap cbseg kit-segment dz-mode" role="tablist" aria-label="操作或编辑" data-kit="ui.mode-toggle">' + [['use', '操作'], ['edit', '编辑']].map(function (x) { return '<button type="button" role="tab" aria-selected="' + (DZ.tool === x[0]) + '" data-dztool="' + x[0] + '">' + x[1] + '</button>' }).join('') + '</div>';
  var errs = warnReal().length, nops = DZ.ops().length, sub = nops
    ? '<button type="button" class="glass cap txt press dz-submit" data-dz="submit" aria-label="提交' + (errs ? '（有 ' + errs + ' 处检查没过，点数字看是哪几处）' : '') + '" title="' + (errs ? '提交 · 有 ' + errs + ' 处检查没过，点数字看是哪几处' : '提交') + '">提交' + (errs ? '<i class="dq-ckr-n" data-dzbadge="1" title="' + errs + ' 处检查没过，点这里看是哪几处">' + errs + '</i>' : '') + '</button>'
    : '<button type="button" class="glass cap txt press dz-submit" data-dz="submit" disabled aria-label="没有改动" title="没有改动">没有改动</button>';   /* 没有改动：不可点，写明原因 */
  var tb = '<b class="dz-ttl" title="' + esc(ttl) + '">' + esc(ttl) + '</b>';   /* 窄档（Duo 外屏、手机）一行放不下标题：标题另起一行排在按钮行下面（T-156） */
  var lead = rb('back', 'left', '返回看板') + (T.t !== 'n' ? tb : '') + (T.t === 'w' && !T.w3 ? rb('lrail', 'library', DZ.lrail ? '收起素材库与结构' : '素材库与结构', false, ' aria-pressed="' + !!DZ.lrail + '"') : '');
  var pl = DZ.plan ? rb('plan', 'bdg', DZ.planOpen ? '回到画面' : '方案（要／不要）', false, ' aria-pressed="' + !!DZ.planOpen + '"') : '';   /* 提交过才有方案；窄档也放在顶栏（他要在这里点要／不要） */
  var tail = (T.t !== 'n' ? rb('undo', 'peUndo', '撤销', !DZ.hist.length) + rb('redo', 'peRedo', '重做', !DZ.fut.length) + rb('cmp', 'grid', DZ.cmp ? '回到单屏' : '对照五档', false, ' aria-pressed="' + DZ.cmp + '"') : '') + pl + rb('more', 'more', '更多', false, ' aria-haspopup="menu"') + sub;
  return '<header class="dz-top" role="toolbar" aria-label="设计器"><div class="dz-tl">' + lead + '</div><div class="dz-tm">' + mode + '</div><div class="dz-tr">' + tail + '</div>' + (T.t === 'n' ? tb : '') + '</header>';
}
/* 同一台设备的尺寸到处一个写法：宽×高，并标横／竖（7.2 走查：菜单写 1133×744、档位写 744×1133 读着不一致） */
function dimLab(w, h) { w = Math.round(w); h = Math.round(h); return (w > h ? '横 ' : w < h ? '竖 ' : '') + w + '×' + h }
/* 设备名只跟它自己的尺寸（横竖都算）一起写；拖成别的尺寸或按档位（如中档 820×1180）时写「自由尺寸」，免得同一台设备两处写出两种尺寸 */
function devLab(dev, w, h) { if (DZ.duoForm && DZ.duoForm !== 'out') return 'Duo ' + DUOF[DZ.duoForm][0] + ' ' + dimLab(w, h); if (isBare() && DEV[dev]) return DEV[dev].n + '（满屏）' + ' ' + Math.round(w) + '×' + Math.round(h); var d = DEV[dev], own = d && ((Math.round(w) === d.w && Math.round(h) === d.h) || (Math.round(w) === d.h && Math.round(h) === d.w)); return (own ? d.n : '自由尺寸') + ' ' + dimLab(w, h) }
/* 设备下方这排（方案第三节「通用规矩」）：设备、主屏、重新载入、旋转、Duo 三形态（选了 Duo 才有）、亮暗、截图、标注；放不下的收进「…」 */
function ic2(n) { return ic(n) || (window.SIC && SIC[n]) || '' }
var SIM = [['dev', 'monitor', '设备'], ['home', 'house', '主屏（回到起始页）'], ['reload', 'refresh', '重新载入'], ['rot', 'peRot', '旋转'], ['duo', 'phone', 'Duo 形态'], ['theme', 'sun', '亮暗切换'], ['shot', 'vxcam', '截图'], ['note', 'pen', '标注']];
function simKeys(T) { var ks = ['dev', 'home', 'reload', 'rot'], bar = T.t === 'n' ? ks : ks.concat(DZ.duoForm ? ['duo'] : [], ['theme', 'shot'], ['note']), more = SIM.map(function (x) { return x[0] }).filter(function (k) { return bar.indexOf(k) < 0 && (k !== 'duo' || DZ.duoForm) });
  return { bar: bar, more: more } }
function simHtml() { var lab = devLab(DZ.dev, DZ.W, DZ.H), T = DZ.T || tier(), K = simKeys(T);
  if (T.t === 'n') return '';   /* 窄档底部只留对话输入条：设备那排收进顶栏「更多」 */
  var btn = function (k) { var x = SIM.filter(function (y) { return y[0] === k })[0], l = k === 'dev' ? '设备：' + lab : x[2], icn = k === 'dev' ? (DZ.dev === 'mac' ? 'monitor' : DZ.dev === 'ipad' ? 'tablet2' : 'phone') : x[1];
    return '<button type="button" class="press" data-dz="' + k + '"' + (k === 'dev' || k === 'duo' ? ' aria-haspopup="menu"' : '') + ' aria-label="' + esc(l) + '" title="' + esc(l) + '">' + ic2(icn) + '</button>' };
  return '<div class="dz-simw"><div class="glass cap pbar dz-sim" role="toolbar" aria-label="模拟器控制" data-kit="ui.sim-toolbar">' + K.bar.map(btn).join('') +
    '<button type="button" class="press" data-dz="simmore" aria-haspopup="menu" aria-label="更多" title="更多">' + ic('more') + '</button></div><span class="dz-size">' + esc(lab) + '</span></div>' }
/* 窄档（<600）而且被设计的就是手机：不画手机外框，画面满屏；选了别的设备才显示缩小的设备框 */
function isBare() { var T = DZ.T || tier(); return T.t === 'n' && DZ.dev === 'iphone' && !DZ.cmp && !DZ.noBare }
function stageHtml(doc) {
  /* T-156 第二期：方案页（plan.js）画在画面区里，和「对照」一样是看画面的另一种方式 */
  if (DZ.planOpen && DZ.planHtml) return '<div class="dz-stage dz-planst">' + DZ.planHtml() + '</div>';
  if (DZ.cmp) { var cells = TIERS.map(function (x) { return '<figure class="dq-tcell" data-tier="' + x.k + '"><div class="dq-tcell-hit" role="button" tabindex="0" data-dzcell="' + x.k + '" aria-label="放大' + x.n + '档">' + frame(x.dev, x.w, x.h, .1, doc) + '</div><figcaption><b>' + x.n + '</b>' + devLab(x.dev, x.w, x.h) + '</figcaption></figure>' }).join('');
    return '<div class="dz-stage dz-cmpst"><div class="dq-tgrid" data-kit="ui.tier-compare-grid">' + cells + '</div></div>' }
  var bare = isBare();
  return '<div class="dz-stage"' + (bare ? ' data-bare="1"' : '') + '>' + frame(DZ.dev, DZ.W, DZ.H, DZ.scale || .5, doc, bare ? '' : '<i class="dz-rz r" data-rz="r"></i><i class="dz-rz b" data-rz="b"></i><i class="dz-rz c" data-rz="c"></i>') + '<div class="dz-ov" aria-hidden="true"></div></div>' + simHtml();
}
function render() {
  var doc = DZ.cur(); if (!doc) { el.innerHTML = '<div class="advwait" style="flex:1;display:grid;place-items:center;color:var(--ink2)">画布准备中…</div>'; return }
  var T = tier(); DZ.T = T;
  if (DZ.wl && !warnReal().length) DZ.wl = null;
  if (DZ.lrail == null) DZ.lrail = !!T.w3;
  if (DZ.rtab == null || (T.t === 'w' && DZ.rtab === 'pal')) DZ.rtab = T.t === 'n' ? null : DZ.sel ? 'prop' : 'chat';
  if (!DZ.devInit) { DZ.devInit = 1; var dv = T.t === 'n' ? 'iphone' : 'ipad'; DZ.dev = dv; DZ.W = DEV[dv].w; DZ.H = DEV[dv].h; if (T.t === 'm') { DZ.W = DEV.ipad.h; DZ.H = DEV.ipad.w } }   /* 中档（竖着的 iPad、Duo 内屏）默认竖放 */
  var keep = {}; [].forEach.call(el.querySelectorAll('.dz-pl,.dq-insp-bd,.dq-tree,.dz-ScrollView,.dz-nvc,.dz-Tab,.dz-Detail,.dz-planst'), function (s) { keep[(s.dataset.n || s.className)] = [s.scrollTop, s.scrollLeft] });
  var focus = document.activeElement && el.contains(document.activeElement) && document.activeElement.id === 'dzq';
  el.className = 'dz tier-' + T.t + (DZ.cmp ? ' cmp' : '') + (DZ.planOpen ? ' planv' : '') + (DZ.tool === 'use' ? ' use' : ' editing') + (T.t === 'w' && DZ.lrail ? ' lopen' : '') + (DZ.rtab ? ' rt-' + DZ.rtab : ' rt-none') + (DZ.drag ? ' paldrag' : '');
  el.innerHTML = topHtml(T) + (T.t === 'w' && DZ.lrail ? leftHtml(doc) : '') + '<main class="dz-main">' + stageHtml(doc) + '</main>' + (T.t !== 'n' || DZ.rtab ? railHtml(T) : '') + bannerHtml();
  [].forEach.call(el.querySelectorAll('.dz-pl,.dq-insp-bd,.dq-tree,.dz-ScrollView,.dz-nvc,.dz-Tab,.dz-Detail,.dz-planst'), function (s) { var k = keep[(s.dataset.n || s.className)]; if (k) { s.scrollTop = k[0]; s.scrollLeft = k[1] } });
  if (focus) { var q = $('dzq'); if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length) } }
  tryMount(); fit(); chatSlot(); head();
}
DZ.render = render;
/* 滚得动的栏（属性、素材、结构）下面还有内容时，底边淡出作「下面还有」提示；滚到底就不淡 */
function moreHint() { [].forEach.call(el.querySelectorAll('.dz-pl,.dq-insp-bd,.dz-lsec.dz-tree'), function (s) { var m = s.scrollHeight - s.scrollTop - s.clientHeight > 4; if ((s.dataset.more === '1') !== m) { if (m) s.dataset.more = '1'; else delete s.dataset.more } }) }
el.addEventListener('scroll', function (e) { moreHint(); if (e.target && e.target.closest && e.target.closest('.dz-frame')) overlay(1) }, true);
/* 只换画面以外的部分（顶栏、左栏、右栏、选中框）：点选时画面那棵 DOM 不重建，双击、拖动才接得上 */
function soft() {
  var doc = DZ.cur(), T = DZ.T || tier(); if (!doc || !el.firstChild) { render(); return }
  if (DZ.rtab == null && T.t !== 'n') DZ.rtab = 'chat';
  el.className = 'dz tier-' + T.t + (DZ.cmp ? ' cmp' : '') + (DZ.planOpen ? ' planv' : '') + (DZ.tool === 'use' ? ' use' : ' editing') + (T.t === 'w' && DZ.lrail ? ' lopen' : '') + (DZ.rtab ? ' rt-' + DZ.rtab : ' rt-none');
  var swap = function (sel, html) { var o = el.querySelector(sel); if (o && html) { var w = document.createElement('div'); w.innerHTML = html; var keep = o.querySelector('.dq-insp-bd,.dq-tree'), top = keep ? keep.scrollTop : 0; o.replaceWith(w.firstChild); var nk = el.querySelector(sel + ' .dq-insp-bd,' + sel + ' .dq-tree'); if (nk && keep && keep.className === nk.className) nk.scrollTop = top } else if (o) o.remove(); else if (html) { var w2 = document.createElement('div'); w2.innerHTML = html; el.appendChild(w2.firstChild) } };
  swap('.dz-top', topHtml(T));
  var lt = el.querySelector('.dz-left .dq-tree'); if (lt) { var w3 = document.createElement('div'); w3.innerHTML = treeHtml(doc); var st = lt.parentNode.scrollTop; lt.replaceWith(w3.firstChild); } 
  swap('.dz-rail', T.t !== 'n' || DZ.rtab ? railHtml(T) : '');
  [].forEach.call(el.querySelectorAll('.dz-stage .dz-frame [data-n].dz-on'), function (e) { e.classList.remove('dz-on') }); var se = DZ.sel && nodeEl(DZ.sel); if (se) se.classList.add('dz-on');
  requestAnimationFrame(function () { fit(); chatSlot(); head() });
}
DZ.soft = soft;
/* 缩放：设备框放进画面区，最多 1 倍；对照时五格按行高一起缩 */
function fit() {
  moreHint(); var st = el.querySelector('.dz-stage'); if (!st) return;
  if (DZ.cmp) { var g = st.querySelector('.dq-tgrid'), H = Math.max(120, st.clientHeight - 60), Wd = st.clientWidth - 40, cols = Wd > 900 ? 5 : Wd > 520 ? 3 : 2, rows = Math.ceil(5 / cols), rh = (H - (rows - 1) * 40) / rows, cw = (Wd - (cols - 1) * 12) / cols - 12;
    [].forEach.call(g.querySelectorAll('.dq-dev-box'), function (b, i) { var x = TIERS[i], s = Math.max(.06, Math.min(1, (rh - 30) / x.h, cw / x.w)); b.style.setProperty('--dq-dev-s', s.toFixed(4)) }); return }
  var box = st.querySelector('.dq-dev-box'); if (!box) return;
  if (isBare()) { DZ.W = Math.round(st.clientWidth); DZ.H = Math.round(st.clientHeight); DZ.scale = 1; box.style.setProperty('--dq-dev-w', DZ.W + 'px'); box.style.setProperty('--dq-dev-h', DZ.H + 'px'); box.style.setProperty('--dq-dev-s', '1'); overlay(); return }
  var s = Math.max(.15, Math.min(1, (st.clientWidth - 24) / DZ.W, (st.clientHeight - 24) / DZ.H)); DZ.scale = s;
  box.style.setProperty('--dq-dev-w', DZ.W + 'px'); box.style.setProperty('--dq-dev-h', DZ.H + 'px'); box.style.setProperty('--dq-dev-s', s.toFixed(4));
  var z = el.querySelector('.dz-size'); if (z) z.textContent = devLab(DZ.dev, DZ.W, DZ.H);
  simFit(); overlay();
}
/* 设备那排放不下的收进「…」（中档规矩：按钮排不出画面栏）：从右往左收，收了谁记在 DZ.simHide，「…」菜单里补上 */
function simFit() { var sw = el.querySelector('.dz-sim'), mn = el.querySelector('.dz-main'); DZ.simHide = []; if (!sw || !mn) return;
  var bs = [].slice.call(sw.querySelectorAll('button[data-dz]')).filter(function (b) { return b.dataset.dz !== 'simmore' }); bs.forEach(function (b) { b.hidden = false });
  for (var i = bs.length - 1; i > 0 && sw.offsetWidth > mn.clientWidth - 24; i--) { bs[i].hidden = true; DZ.simHide.unshift(bs[i].dataset.dz) } }
/* 窄档面板升起时（连上沿阴影一起算，阴影向上伸 36）：选中的那块若被面板盖住，整张画面上移到刚好露在面板上方（量的是没上移时的位置，所以重复算也稳） */
function lift(st) { var d = 0, rail = el.querySelector('.dz-rail.dz-sheetr'), n = DZ.tool === 'edit' && DZ.sel && nodeEl(DZ.sel), box = st.querySelector('.dq-dev-box');
  if (rail && n && box && n.getClientRects().length) { var ty = liftNow(box), r = n.getBoundingClientRect(), sr = st.getBoundingClientRect(), bot = r.bottom - ty, top = r.top - ty, pt = rail.getBoundingClientRect().top;
    d = Math.max(0, Math.min(bot + 44 - pt, top - sr.top - 4)) }
  st.style.setProperty('--dz-lift', Math.round(d) + 'px') }
function liftNow(box) { var m = getComputedStyle(box).transform; return m && m !== 'none' ? new DOMMatrix(m).m42 : 0 }
/* 画面上的标记：选中描边与把手（ui.selection-frame）、检查圈（ui.check-ring），按目标块的外框量、外扩 5 */
function overlay(keep) {
  var ov = el.querySelector('.dz-ov'), st = el.querySelector('.dz-stage'); if (!ov || !st) return;
  if (DZ.tool === 'use') { if (ov._h) { ov._h = ''; ov.innerHTML = '' } return }   /* 操作模式：不出现选中框、把手和检查圈 */
  /* 设备框变矮（展开、转屏后）时，选中的那块可能落在画面外：先滚进画面再量，免得选中框飘在设备框外面 */
  var sel0 = DZ.tool === 'edit' && DZ.sel && nodeEl(DZ.sel), fr0 = sel0 && sel0.closest('.dz-frame');
  if (!keep && sel0 && fr0 && sel0.getClientRects().length) { var a0 = sel0.getBoundingClientRect(), f0 = fr0.getBoundingClientRect(); if (a0.bottom > f0.bottom || a0.top < f0.top) sel0.scrollIntoView({ block: 'nearest' }) }
  lift(st); var bx = st.querySelector('.dq-dev-box'), ty = bx ? liftNow(bx) : 0;
  var sr = st.getBoundingClientRect(), h = '', rect = function (e) { var r = e.getBoundingClientRect(); return { l: r.left - sr.left - 2, t: r.top - sr.top - ty - 2, w: r.width + 4, h: r.height + 4 } };   /* 选中框只比块大一圈描边（2px），不压到紧挨着的标题、状态栏 */
  var doc = DZ.cur(), n = DZ.tool === 'edit' && DZ.sel && find(doc, DZ.sel), e = n && nodeEl(n.id);
  if (e && e.getClientRects().length) { var r = rect(e), par = parentOf(doc, n.id), ax = par && (par.t === 'HStack' || par.t === 'Toolbar') ? ['w', 'e'] : par && par.t !== 'ZStack' ? ['n', 's'] : [];
    h += '<div class="dq-sel' + (DZ.agentHit[n.id] ? ' is-agent' : '') + '" style="left:' + r.l + 'px;top:' + r.t + 'px;width:' + r.w + 'px;height:' + r.h + 'px;--dq-sel-r:' + (r.h > 70 ? 'var(--r-card,22px)' : '999px') + '" data-kit="ui.selection-frame" aria-label="' + esc(tname(n.t)) + '">' + ax.map(function (k) { return '<i class="dq-sel-h" data-h="' + k + '"></i>' }).join('') + '</div>' }
  /* 一块东西只画一个圈，圈上数字＝这块的条数；几个圈的数字角标互相挨着时往下错开（同一处多条合成一个角标） */
  var by = {}, order = []; warnReal().forEach(function (w) { wIds(w).forEach(function (id) { var b = by[id] || (by[id] = { n: 0, err: false }); if (!b.n) order.push(id); b.n++; if (w.severity === 'error') b.err = true }) });
  var taken = []; order.forEach(function (id) { var we = nodeEl(id); if (!we || !we.getClientRects().length) return; var r = rect(we), b = by[id], bw = b.n > 9 ? 26 : 20, dy = 0, tries = 0;
    /* 角标默认骑在圈的右上角；贴着画面边时往里收，免得被裁；和别的角标挨着时往下错开 */
    var dx = Math.max(0, r.l + r.w + 11 - (st.clientWidth - 2)), dy0 = Math.max(0, 2 - (r.t - 11));
    var box = function (d) { return [r.l + r.w + 11 - bw - dx, r.t - 11 + dy0 + d, r.l + r.w + 11 - dx, r.t + 9 + dy0 + d] };
    while (tries++ < 8 && taken.some(function (o) { var x = box(dy); return x[0] < o[2] + 2 && x[2] > o[0] - 2 && x[1] < o[3] + 2 && x[3] > o[1] - 2 })) dy += 22;
    taken.push(box(dy));
    h += '<div class="dq-ckr' + (b.err ? '' : ' warn') + '" style="left:' + r.l + 'px;top:' + r.t + 'px;width:' + r.w + 'px;height:' + r.h + 'px;--dq-ckr-r:' + (r.h > 70 ? 'var(--r-card,22px)' : '999px') + '" data-kit="ui.check-ring"><i class="dq-ckr-n"' + (dx || dy || dy0 ? ' style="' + (dx ? 'right:' + (-11 + dx) + 'px;' : '') + 'top:' + (dy + dy0 - 11) + 'px"' : '') + '>' + b.n + '</i></div>' });
  if (ov._h !== h) { ov._h = h; ov.innerHTML = h }
}
DZ.overlay = overlay;
/* 对话：主程序的对话栏（#imt）原样放进右栏「对话」那一格（窄档：底部面板）；属性／素材打开时把它藏起来 */
function chatSlot() {
  var chat = $('chat'); if (!chat) return;
  var slot = el.isConnected && DZ.rtab === 'chat' && el.querySelector('.dz-chatslot');
  chat.classList.toggle('dzchat', !!slot);
  chat.classList.toggle('dzbar', !!(el.isConnected && (DZ.T || tier()).t === 'n' && !DZ.rtab));   /* 窄档平时只露底部输入条 */
  if (!slot) return;
  var r = slot.getBoundingClientRect(), pr = chat.getBoundingClientRect();
  [['--dzcx', r.left - pr.left], ['--dzcy', r.top - pr.top], ['--dzcw', r.width], ['--dzch', r.height]].forEach(function (x) { chat.style.setProperty(x[0], Math.round(x[1]) + 'px') });
}
DZ.chatSlot = chatSlot;
function head() { var b = el.querySelector('.dz-ttl'); if (b) b.dataset.save = DZ.save; var tl = el.querySelector('.dz-tl'); if (tl) tl.title = DZ.save === 'ok' ? '已自动存 · 第 ' + (DZ.server ? DZ.server.rev : '–') + ' 版' : DZ.save === 'err' ? '没存上，正在重试' : '正在存…' }
DZ.head = head;

/* ---------- 面板：批注、改动清单、Swift（现成的 .glass.sheet） ---------- */
function sheet(title, body, done) { closeSheet(); var w = document.createElement('div'); w.className = 'sheetwrap a3 dzshw'; w.id = 'dzsh'; w.style.zIndex = 60;
  w.innerHTML = '<section class="glass sheet dzsh" data-c="Sheet" role="dialog" aria-modal="true" aria-label="' + esc(title) + '"><header><b>' + esc(title) + '</b><button type="button" data-dzclose="1">' + (done || '完成') + '</button></header>' + body + '</section>';
  ($('ov') || document.body).appendChild(w); try { glassUp() } catch (_) {}
  { var sh = w.querySelector('.sheet'), m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(getComputedStyle(sh).backgroundColor); if (m) { sh.style.setProperty('background', 'rgb(' + m[1] + ',' + m[2] + ',' + m[3] + ')', 'important'); sh.style.setProperty('backdrop-filter', 'none', 'important'); sh.style.setProperty('-webkit-backdrop-filter', 'none', 'important') } }   /* 面板底用同色实底（素材库玻璃色，透明度加到 1）：不透出后面的聊天字、列表 */
  /* 形状法则 6：在面板里按住拖出去不关；只有在面板外按下并抬起才关 */
  var downOut = false; w.addEventListener('pointerdown', function (e) { downOut = e.target === w });
  w.addEventListener('click', function (e) { if ((e.target === w && downOut) || e.target.closest('[data-dzclose]')) closeSheet(); downOut = false }); return w }
function closeSheet() { var w = $('dzsh'); if (w) w.remove() }
/* T-156 G：新建原型时的起点面板——「从空白开始」或「从现有页面开始」（先选产品，再选页面）。列表来自 wire.js 读到的静态清单 */
var START_KEY = 'dz.startApp';
DZ.startClose = function () { var w = $('dzsh'); if (w && w.dataset.dzstart) w.remove() };
DZ.startSheet = function (adv, L, title, hint) {   /* adv：对话 id（弹出时对话已在）；或一个函数 on(页或 null＝空白)（新建原型：还没有对话）。L 为空只显示「空白」 */
  var apps = []; L.forEach(function (x) { if (apps.indexOf(x.app) < 0) apps.push(x.app) });
  var cur; try { cur = localStorage.getItem(START_KEY) } catch (_) {} if (apps.indexOf(cur) < 0) cur = apps.indexOf('Developer') >= 0 ? 'Developer' : apps[0];
  var body = function () { return (hint ? '<p class="dz-h">' + esc(hint) + '</p>' : '') + '<div class="grp"><button type="button" class="li" data-dzgo="blank"><span class="sxt">从空白开始</span></button></div>' + (!L.length ? '' :
    '<p class="dz-h">从现有页面开始</p>' +
    '<div class="glass cap cbseg kit-segment" role="tablist">' + apps.map(function (a) { return '<button type="button" role="tab" data-dzapp="' + esc(a) + '" aria-selected="' + (a === cur) + '">' + esc(a) + '</button>' }).join('') + '</div>' +
    '<div class="grp">' + L.map(function (x, i) { return x.app === cur ? '<button type="button" class="li" data-dzgo="' + i + '"><span class="sxt">' + esc(x.name) + '</span></button>' : '' }).join('') + '</div>') };
  var w = sheet(title || '新建原型', body(), '关闭'); w.dataset.dzstart = '1';
  w.addEventListener('click', function (e) {
    var a = e.target.closest('[data-dzapp]'); if (a) { cur = a.dataset.dzapp; try { localStorage.setItem(START_KEY, cur) } catch (_) {} var s = w.querySelector('section'), h = w.querySelector('header').outerHTML; s.innerHTML = h + body(); return }
    var g = e.target.closest('[data-dzgo]'); if (!g) return;
    var pg = g.dataset.dzgo === 'blank' ? null : L[+g.dataset.dzgo];
    if (typeof adv === 'function') { closeSheet(); adv(pg) } else if (pg) DZ.io.startFrom(adv, pg); else DZ.io.startBlank(adv);
  });
};
function noteSheet() { var n = find(DZ.cur(), DZ.sel); if (!n) return; var id = n.id, old = (DZ.cur().notes || []).filter(function (x) { return x.node === id && !x.done });
  var w = sheet('批注：' + nname(n), (old.length ? '<ol class="dz-ops">' + old.map(function (x) { return '<li>' + esc(x.text) + '</li>' }).join('') + '</ol>' : '') + '<textarea id="dznt" placeholder="写一句：这里怎么了、想要什么"></textarea><div class="svbt"><button type="button" class="cbb pri press" data-dznote="1">加上这条批注</button></div>', '关闭');
  w.addEventListener('click', function (e) { if (!e.target.closest('[data-dznote]')) return; var v = $('dznt').value.trim(); if (!v) return; edit(function (d) { d.notes = d.notes || []; d.notes.push({ id: 'a' + Date.now().toString(36), node: id, text: v, by: 'owner', done: false }) }); closeSheet() });
  setTimeout(function () { var f = $('dznt'); if (f) f.focus() }, 60) }
function opsSheet() { var ops = DZ.ops(), a = DZ.sub, b = DZ.base;
  sheet('上次提交以来改了 ' + ops.length + ' 处', '<p class="dz-h">点「提交」后，这份清单连同整棵新树发给 agent。每一步都已经自动存好了。</p><ol class="dz-ops">' + ops.map(function (o) { return '<li>' + esc(opText(o, a, b)) + '</li>' }).join('') + '</ol>', '关闭') }
function swiftSheet() { var body = sheet(t('designer.swift'), '<pre class="dz-swift" tabindex="0">' + esc(window.AdvDoc.toSwift(DZ.cur())) + '</pre>'); body.querySelector('pre').focus() }

/* ---------- 菜单（ui.menu，主程序同一个 #chm） ---------- */
function menu(rows, anchor, k) { if (typeof chmenu !== 'function' || typeof mrow !== 'function') return; chmenu(rows.map(function (r) { return r === '-' ? '<hr>' : mrow('role="menuitem" data-dzm="' + r[0] + '"' + (r[3] ? ' disabled' : ''), r[2] ? ic2(r[2]) : '', esc(r[1])) }).join(''), anchor, { k: k || 'dz' }) }
DZ.menu = menu;
function moreMenu(b) { var T = DZ.T || tier(), rows = [];
  if (T.t === 'n') { var a = null; try { a = advGet(CH.cur) } catch (_) {} rows.push(['', (a ? (a.ticket ? a.ticket + ' · ' : '') + plain(a.title) : '原型'), 'file', true]); rows.push(['undo', '撤销', 'peUndo', !DZ.hist.length], ['redo', '重做', 'peRedo', !DZ.fut.length], ['cmp', DZ.cmp ? '回到单屏' : '对照五档', 'grid']) }
  if (T.t === 'n') { rows.push(['pal', '素材库', 'library'], ['chat', '对话', 'msg'], '-');
    SIM.forEach(function (x) { if (x[0] !== 'duo') rows.push([x[0], x[2], x[1]]) });
    if (DZ.duoForm) rows.push(['duof:out', '合上', 'phone'], ['duof:half', '半开', 'phone'], ['duof:open', '展开', 'phone']) }
  if (T.t === 'm') rows.push(['tree', '结构', 'list']);
  rows.push('-', ['swap', '换一页现有页面作起点', 'file'], ['ops', '改动记录（上次提交以来）', 'list', !DZ.ops().length], ['revert', '还原到上次提交', 'undo', !DZ.ops().length], ['preview', '全屏试用', 'ext'], '-', ['swift', t('designer.swift'), 'file']);
  menu(rows, b, 'dzmore') }
function devMenu(b) { var rows = Object.keys(DEV).map(function (k) { return ['dev:' + k, DEV[k].n + ' ' + dimLab(DEV[k].w, DEV[k].h), k === 'mac' ? 'monitor' : k === 'ipad' ? 'tablet2' : 'phone'] });
  rows.push('-'); TIERS.forEach(function (x) { rows.push(['tier:' + x.k, '按档位：' + x.n + '（' + dimLab(x.w, x.h) + '）', 'grid']) }); rows.push('-', ['size', '回到设备尺寸', 'refresh']); menu(rows, b, 'dzdev') }
var DUOF = { out: ['合上', 'duo', 466, 678], half: ['半开', 'ipad', 820, 590], open: ['展开', 'ipad', 820, 1180] };   /* 合上＝外屏；半开＝内屏上半；展开＝内屏整块，横竖用「旋转」切 */   /* DUOF 在 devLab 用到时已定义（函数里才读） */
function duoMenu(b) { menu(Object.keys(DUOF).map(function (k) { return ['duof:' + k, DUOF[k][0] + ' ' + DUOF[k][2] + '×' + DUOF[k][3], 'phone'] }), b, 'dzduo') }
function simMenu(b) { var K = simKeys(DZ.T || tier()), rows = (DZ.simHide || []).concat(K.more).map(function (k) { var x = SIM.filter(function (y) { return y[0] === k })[0]; return [k, x[2], k === 'dev' ? 'monitor' : x[1]] }); rows.push(['preview', '全屏试用', 'ext']); menu(rows, b, 'dzsim') }
/* 截图：把画面（设备框里的页面）连同样式画成一张 PNG 存下来；玻璃的背景模糊画不进图，只存结构和颜色 */
function snap() { var fr = el.querySelector('.dz-stage .dq-dev'); if (!fr) { say('先回到单屏再截图'); return }
  var w = DZ.W, h = DZ.H, css = ''; [].forEach.call(document.styleSheets, function (ss) { try { [].forEach.call(ss.cssRules, function (r) { css += r.cssText + '\n' }) } catch (_) {} });
  var cl = fr.cloneNode(true); cl.style.cssText = 'position:static;transform:none;width:' + w + 'px;height:' + h + 'px'; var dk = document.documentElement.className;
  var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" class="' + dk + '" style="width:' + w + 'px;height:' + h + 'px"><style><![CDATA[' + css + ']]></sty' + 'le>' + new XMLSerializer().serializeToString(cl) + '</div></foreignObject></svg>';
  var img = new Image(); img.onload = function () { var c = document.createElement('canvas'); c.width = w * 2; c.height = h * 2; var x = c.getContext('2d'); x.scale(2, 2); x.fillStyle = getComputedStyle(document.body).backgroundColor || '#fff'; x.fillRect(0, 0, w, h); x.drawImage(img, 0, 0, w, h);
    try { c.toBlob(function (bl) { if (!bl) { say('这台设备截不了图'); return } var a = document.createElement('a'); a.href = URL.createObjectURL(bl); a.download = 'design-' + (DZ.server ? 'r' + DZ.server.rev : 'x') + '.png'; document.body.appendChild(a); a.click(); a.remove(); say('截图已存') }, 'image/png') } catch (_) { say('这台设备截不了图') } };
  img.onerror = function () { say('这台设备截不了图') }; img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) }
function ctxMenu(x, y) { var n = DZ.sel && find(DZ.cur(), DZ.sel); if (!n) return; var doc = DZ.cur(), C = CONT[n.t], fixed = n.id === doc.root.id || (C && C.fixed), p = n.p || {};
  var anchor = { getBoundingClientRect: function () { return { left: x, right: x, top: y, bottom: y, width: 0, height: 0 } }, hasAttribute: function () { return false }, contains: function () { return false } };   /* 主程序的菜单关闭逻辑会对锚点调 contains */
  var rows = [];
  if (p.text != null || p.title != null) rows.push(['type', '改字', 'pen']);
  if (LEAF[n.t] || n.t === 'Placeholder') rows.push(['swap', '换成素材库组件…', 'refresh']);
  rows.push(['say', '把组件名放进聊天框', 'msg'], ['note', '批注', 'quote']);
  if (!fixed) rows.push('-', ['del', '删除', 'trash']);
  menu(rows, anchor, 'dzctx') }
function sayInChat(n) { var s = '「' + (shown((n.p || {}).text || (n.p || {}).title) || '') + '」' + tname(n.t) + '（' + (/^ui\./.test(n.t) ? n.t + ' · ' : '') + n.id + '）';
  s = s.replace(/^「」/, ''); var f = $('imta'); DZ.rtab = 'chat'; if ((DZ.T || tier()).t === 'n') DZ.rtab = 'chat'; render();
  setTimeout(function () { f = $('imta'); if (!f) return; f.value = (f.value ? f.value.replace(/\s*$/, ' ') : '') + s + ' '; f.dispatchEvent(new Event('input', { bubbles: true })); try { f.focus() } catch (_) {} }, 60) }
DZ.sayInChat = sayInChat;
document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('#chm [data-dzm]'); if (!b) return; e.preventDefault(); e.stopPropagation(); var k = b.dataset.dzm; chmenu(null); act(k) }, true);
function act(k) {
  var n = DZ.sel && find(DZ.cur(), DZ.sel);
  if (k === 'undo') undo(); else if (k === 'redo') redo();
  else if (k === 'cmp') { DZ.cmp = !DZ.cmp; DZ.planOpen = false; render() }
  else if (k === 'plan') { DZ.planOpen = !DZ.planOpen; DZ.planView = null; DZ.cmp = false; render() }
  else if (k.indexOf('plv:') === 0) { DZ.planView = k === 'plv:now' ? null : +k.slice(4); render() }
  else if (k === 'pal' || k === 'chat' || k === 'tree') { DZ.rtab = k === 'tree' ? 'prop' : k; if (k === 'tree') { DZ.treeOpen = 1 } render() }
  else if (k === 'dev') devMenu(el.querySelector('[data-dz=more]'));
  else if (k === 'rot') { var w0 = DZ.W; DZ.W = DZ.H; DZ.H = w0; render() }
  else if (k === 'ops') opsSheet();
  else if (k === 'revert') { var s = DZ.sub; edit(function (d) { d.root = clone(s.root); d.notes = clone(s.notes || []) }) }
  else if (k === 'swap') DZ.io.pages().then(function (L) { DZ.startSheet(function (pg) { DZ.io.swap(pg) }, L, '换一页现有页面作起点', '另存为新一版，不覆盖：原来的版本还在，可以回看') });
  else if (k === 'swift') swiftSheet();
  else if (k === 'preview') fullOpen();
  else if (k === 'tryback') tryBack()
  else if (k.indexOf('dev:') === 0) { DZ.dev = k.slice(4); DZ.W = DEV[DZ.dev].w; DZ.H = DEV[DZ.dev].h; DZ.cmp = false; DZ.duoForm = DZ.dev === 'duo' ? 'out' : null; render() }
  else if (k.indexOf('duof:') === 0) { var df = DUOF[k.slice(5)]; DZ.duoForm = k.slice(5); DZ.dev = df[1]; DZ.W = df[2]; DZ.H = df[3]; DZ.cmp = false; render() }
  else if (k === 'size') { var dv = DEV[DZ.dev] || DEV.ipad; if (!DEV[DZ.dev]) DZ.dev = 'ipad'; DZ.W = dv.w; DZ.H = dv.h; DZ.duoForm = DZ.dev === 'duo' ? 'out' : null; render() }
  else if (k === 'home') { DZ.tryStack = []; tryRefresh(); DZ.view = { tab: {}, side: {} }; DZ.sel = null; DZ.wl = null; DZ.replace = null; closeSheet(); render(); [].forEach.call(el.querySelectorAll('.dz-stage .dz-page,.dz-stage .dz-page *'), function (s) { if (s.scrollTop) s.scrollTop = 0 }); say('已回到起始页') }
  else if (k === 'reload') { DZ.io.reload(); render(); say('已重新载入') }
  else if (k === 'theme') { var h = document.documentElement, dark = DZ.th ? DZ.th === 'd' : (h.classList.contains('th-d') || (!h.classList.contains('th-l') && matchMedia('(prefers-color-scheme:dark)').matches)); DZ.th = dark ? 'l' : 'd'; render() }   /* 亮暗只切被设计的画面（设备框），设计器自己的界面不动 */
  else if (k === 'shot') snap();
  else if (k.indexOf('tier:') === 0) { var x = TIERS.filter(function (y) { return y.k === k.slice(5) })[0]; DZ.dev = x.dev; DZ.W = x.w; DZ.H = x.h; DZ.cmp = false; render() }
  else if (k === 'type' && n) typeAt(n.id);
  else if (k === 'swap' && n) { DZ.replace = DZ.replace ? null : n.id; DZ.rtab = (DZ.T || tier()).t === 'w' ? DZ.rtab : 'pal'; if ((DZ.T || tier()).t === 'w' && !DZ.lrail) DZ.lrail = true; render() }
  else if (k === 'say' && n) sayInChat(n);
  else if (k === 'note') { if (n) noteSheet(); else say('先在画面上点一块，再标注') }
  else if (k === 'del' && n) delSel();
}
function delSel() { var id = DZ.sel; if (!id) return; DZ.sel = null; edit(function (doc) { var p = parentOf(doc, id); if (p) p.c = p.c.filter(function (c) { return c.id !== id }); doc.notes = (doc.notes || []).filter(function (x) { return x.node !== id || x.by !== 'owner' }) }) }
/* 双击文字＝直接在画面上改字：一个输入框盖在那块上，回车或点别处就存，Esc 取消 */
function typeAt(id) {
  var n = find(DZ.cur(), id), e = nodeEl(id), st = el.querySelector('.dz-stage'); if (!n || !e || !st) return;
  var key = (n.p || {}).text != null || (LEAF[n.t] && LEAF[n.t].f.indexOf('text') >= 0) || n.t === 'Placeholder' ? 'text' : (n.p || {}).title != null || (CONT[n.t] && CONT[n.t].text) ? 'title' : null; if (!key) return;
  if (isB((n.p || {})[key])) { say('这里的字接了数据或字典，不在画面上改'); return }
  var tgt = n.t === 'NavigationStack' ? e.querySelector('.dz-nvt') || e : e, r = tgt.getBoundingClientRect(), sr = st.getBoundingClientRect(), s = DZ.scale || 1;
  var f = document.createElement('input'); f.type = 'text'; f.className = 'dz-type'; f.value = (n.p || {})[key] || ''; f.setAttribute('aria-label', '改字');
  f.style.cssText = 'left:' + (r.left - sr.left) + 'px;top:' + (r.top - sr.top + r.height / 2 - Math.max(22, 26 * s)) + 'px;width:' + Math.max(120, r.width) + 'px;height:' + Math.max(44, 52 * s) + 'px;font-size:' + Math.max(15, Math.round(17 * s)) + 'px';
  st.appendChild(f); f.focus(); f.select();
  var done = false, fin = function (ok) { if (done) return; done = true; var v = f.value; f.remove(); if (ok && v !== ((n.p || {})[key] || '')) edit(function (d) { var x = find(d, id); if (x) { x.p = x.p || {}; x.p[key] = v } }); else render() };
  f.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' && !ev.isComposing && ev.keyCode !== 229) { ev.preventDefault(); fin(true) } else if (ev.key === 'Escape') fin(false) });
  f.addEventListener('blur', function () { fin(true) });
}
DZ.typeAt = typeAt;

/* ---------- 点按与拖放 ---------- */
function addInto(type) {
  var doc = DZ.cur(), sel = DZ.sel && find(doc, DZ.sel), target = null, idx = null;
  if (DZ.replace) { var rid = DZ.replace; DZ.replace = null; if (!LEAF[type] && type !== 'Placeholder') { say('只能换成组件或占位块'); render(); return }
    edit(function (d) { var x = find(d, rid); if (!x) return; var keep = x.p || {}; x.t = type; x.p = type === 'Placeholder' ? { text: keep.text || '', size: 'm' } : clone(LEAF[type].d); ['text', 'sub', 'icon'].forEach(function (k) { if (keep[k] && k in x.p) x.p[k] = keep[k] }); delete x.c }); return }
  if (type === 'Sheet') target = doc.root;
  else { var n = sel; while (n) { if (accepts(doc, n, type)) { target = n; break } var p = parentOf(doc, n.id); if (p && accepts(doc, p, type) && idx == null) { target = p; idx = p.c.indexOf(n) + 1; break } n = p } }
  if (!target && type === 'Toolbar') { var nv = sel; while (nv && nv.t !== 'NavigationStack') nv = parentOf(doc, nv.id); if (!nv && doc.root.t === 'NavigationStack') nv = doc.root; if (nv) { say(window.AdvDoc.why(doc, nv, 'Toolbar')); return } }
  if (!target) { say(sel ? '这里放不了' + tname(type) + '，先选一个能放它的容器' : '先在画面上点一个容器，再点这里；或者直接拖进去'); return }
  var tid = target.id; edit(function (d) { var tg = find(d, tid), nn = newNode(d, type); if (type === 'Toolbar') nn.p.place = window.AdvDoc.freePlace(tg) || 'top'; tg.c.splice(idx == null ? tg.c.length : idx, 0, nn); DZ.sel = nn.id; if (type === 'Tab') DZ.view.tab[tid] = tg.c.filter(function (c) { return c.t === 'Tab' }).length - 1 });
  if ((DZ.T || tier()).t === 'n') { DZ.rtab = 'prop'; render() }
}
function dropAt(x, y, type, movingId) {
  var doc = DZ.cur(), e = document.elementFromPoint(x, y), fr = el.querySelector('.dz-stage .dz-frame'); if (!e || !fr || !fr.contains(e)) return null;
  var ne = e.closest('[data-n]'), n = ne ? find(doc, ne.dataset.n) : doc.root;
  if (type === 'Sheet') n = doc.root; else if (type === 'Tab') { while (n && n.t !== 'TabView') n = parentOf(doc, n.id); if (!n && doc.root.t === 'TabView') n = doc.root }
  while (n && !accepts(doc, n, type, movingId)) n = parentOf(doc, n.id);
  if (!n) return null;
  var horiz = n.t === 'HStack' || n.t === 'Toolbar' || n.t === 'TabView' || (n.t === 'ScrollView' && (n.p || {}).axis === 'horizontal'), grid = n.t === 'Grid';
  if (horiz && n.t === 'Toolbar' && DZ.dev === 'duo') horiz = false;
  var cs = (n.c || []).filter(function (c) { return c.t !== 'Sheet' && c.id !== movingId }), idx = cs.length, rects = cs.map(function (c) { var ce = c.t === 'Tab' ? el.querySelector('[data-tabnode="' + c.id + '"]') : nodeEl(c.id); return ce ? ce.getBoundingClientRect() : null });
  for (var i = 0; i < cs.length; i++) { var r = rects[i]; if (!r) continue; var before = grid ? (y < r.top || (y < r.bottom && x < r.left + r.width / 2)) : horiz ? x < r.left + r.width / 2 : y < r.top + r.height / 2; if (before) { idx = i; break } }
  var real = idx >= cs.length ? (n.c || []).filter(function (c) { return c.id !== movingId }).length : (n.c || []).filter(function (c) { return c.id !== movingId }).indexOf(cs[idx]);
  var host = n.t === 'TabView' ? el.querySelector('.dz-tabbar .tabs') : nodeEl(n.id), hr = host ? host.getBoundingClientRect() : null, line = null, ref = rects[idx] || null, prev = rects[idx - 1] || null;
  if (hr) { if (horiz) { var lx = ref ? ref.left - 4 : prev ? prev.right + 4 : hr.left + hr.width / 2; line = { x: lx, y: (ref || prev || hr).top, w: 3, h: (ref || prev || hr).height } }
    else { var ly = ref ? ref.top - 4 : prev ? prev.bottom + 4 : hr.top + hr.height / 2; var rr = ref || prev || hr; line = grid ? { x: rr.left - 4, y: rr.top, w: 3, h: rr.height } : { x: rr.left, y: ly, w: rr.width, h: 3 }; if (grid && !ref && prev) line.x = prev.right + 2 } }
  return { parent: n.id, index: real, line: line, host: nodeEl(n.id) };
}
function dropWhy(x, y, type, movingId) {
  var doc = DZ.cur(), e = document.elementFromPoint(x, y), fr = el.querySelector('.dz-stage .dz-frame'); if (!e || !fr || !fr.contains(e)) return '';
  var ne = e.closest('[data-n]'), n = ne ? find(doc, ne.dataset.n) : doc.root;
  if (type === 'Toolbar') { while (n && n.t !== 'NavigationStack') n = parentOf(doc, n.id); if (!n) return window.AdvDoc.why(doc, ne ? find(doc, ne.dataset.n) : doc.root, 'Toolbar', movingId) }
  return n ? window.AdvDoc.why(doc, n, type, movingId) : '';
}
var G = null;
function ghost(txt) { var g = document.createElement('div'); g.className = 'dz-ghost'; g.textContent = txt; document.body.appendChild(g); return g }
function startDrag(g) { g.on = true; DZ.drag = true; if (g.src === 'pal') el.classList.add('paldrag'); g.ghost = ghost(g.label); if (g.id) { var e = nodeEl(g.id); if (e) e.classList.add('drag') } try { navigator.vibrate && navigator.vibrate(8) } catch (_) {} }
function moveDrag(g, x, y) { g.ghost.style.left = x + 'px'; g.ghost.style.top = y + 'px'; var d = dropAt(x, y, g.type, g.id); [].forEach.call(el.querySelectorAll('.drop'), function (e) { e.classList.remove('drop') });
  var st = el.querySelector('.dz-stage'), ins = st && st.querySelector('.dz-ins'); g.drop = d; var why = d ? '' : dropWhy(x, y, g.type, g.id); g.ghost.textContent = why ? g.label + ' ✕ ' + why : g.label; g.ghost.classList.toggle('no', !!why); if (!d || !st) { if (ins) ins.remove(); return } if (d.host) d.host.classList.add('drop');
  if (d.line) { if (!ins) { ins = document.createElement('i'); ins.className = 'dz-ins'; st.appendChild(ins) } var s = st.getBoundingClientRect(); ins.style.cssText = 'left:' + (d.line.x - s.left) + 'px;top:' + (d.line.y - s.top) + 'px;width:' + d.line.w + 'px;height:' + d.line.h + 'px' } }
function endDrag(g, cancel) { DZ.drag = false; el.classList.remove('paldrag'); if (g.ghost) g.ghost.remove(); var ins = el.querySelector('.dz-ins'); if (ins) ins.remove(); var d = g.drop;
  if (cancel || !d) { render(); return }
  if (g.src === 'pal' && (DZ.T || tier()).t === 'n') DZ.rtab = 'prop';
  edit(function (doc) { var p = find(doc, d.parent); if (!p) return; var n;
    if (g.id) { n = find(doc, g.id); var q = parentOf(doc, g.id); if (!n || !q) return; q.c = q.c.filter(function (c) { return c.id !== g.id }) } else { n = newNode(doc, g.type); if (g.type === 'Toolbar') n.p.place = window.AdvDoc.freePlace(p) || 'top' }
    p.c.splice(Math.min(d.index, p.c.length), 0, n); DZ.sel = n.id; if (n.t === 'Tab') DZ.view.tab[p.id] = p.c.filter(function (c) { return c.t === 'Tab' }).indexOf(n) });
}
var LP = null;   // 长按（触摸）＝上下文菜单
el.addEventListener('pointerdown', function (e) {
  if (e.button > 0) return; var rz = e.target.closest('[data-rz]');
  if (rz) { e.preventDefault(); G = { rz: rz.dataset.rz, x: e.clientX, y: e.clientY, W: DZ.W, H: DZ.H }; try { rz.setPointerCapture(e.pointerId) } catch (_) {} return }
  var pal = e.target.closest('[data-pal]'), fr = e.target.closest('.dz-stage .dz-frame'), tab = e.target.closest('[data-tabnode]'), ne = fr && (tab ? null : e.target.closest('[data-n]')), doc = DZ.cur(); if (!doc) return;
  if (pal) { if (DZ.replace) return; G = { type: pal.dataset.pal, label: '＋ ' + tname(pal.dataset.pal), x: e.clientX, y: e.clientY, touch: e.pointerType !== 'mouse', src: 'pal' } }
  else if (DZ.tool !== 'edit') return;
  else if (tab) { var tn = find(doc, tab.dataset.tabnode); G = { id: tn.id, type: 'Tab', label: nname(tn), x: e.clientX, y: e.clientY, touch: e.pointerType !== 'mouse' } }
  else if (ne) { var n = find(doc, ne.dataset.n); if (!n) return; var fixed = n.id === doc.root.id || (CONT[n.t] || {}).fixed; G = { id: fixed ? null : n.id, nid: n.id, nodrag: fixed, type: n.t, label: nname(n), x: e.clientX, y: e.clientY, touch: e.pointerType !== 'mouse' } }
  else return;
  if (G.touch && G.nid) { var g0 = G; LP = setTimeout(function () { if (G === g0 && !g0.on && !g0.dead) { g0.dead = true; g0.menu = true; DZ.sel = g0.nid; soft(); ctxMenu(g0.x, g0.y) } }, 500) }
  else if (G.touch && !G.nodrag && G.src === 'pal') { var g = G; g.tm = setTimeout(function () { if (G === g && !g.on && !g.dead) startDrag(g), moveDrag(g, g.x, g.y) }, 330) }
});
addEventListener('pointermove', function (e) { var g = G; if (!g) return;
  if (g.rz) { var s = DZ.scale || 1, dx = (e.clientX - g.x) / s * 2, dy = (e.clientY - g.y) / s * 2; if (g.rz !== 'b') DZ.W = Math.max(320, Math.min(1600, Math.round(g.W + dx))); if (g.rz !== 'r') DZ.H = Math.max(360, Math.min(1400, Math.round(g.H + dy))); if (DZ.dev !== 'duo') DZ.dev = 'free'; fit(); return }
  var far = Math.abs(e.clientX - g.x) + Math.abs(e.clientY - g.y) > 8;
  if (!g.on) { if (g.nodrag || g.dead) return; if (g.touch) { if (far) { clearTimeout(g.tm); clearTimeout(LP); if (g.src !== 'pal' && g.id) { startDrag(g) } else { g.dead = true; return } } else return } else if (far) startDrag(g); else return }
  e.preventDefault(); moveDrag(g, e.clientX, e.clientY) }, { passive: false });
addEventListener('touchmove', function (e) { if (G && (G.on || G.rz)) e.preventDefault() }, { passive: false });
function up(e, cancel) { var g = G; clearTimeout(LP); if (!g) return; G = null; clearTimeout(g.tm); if (g.rz) { render(); return } if (g.menu) { DZ.justDragged = Date.now(); return } if (g.on) { endDrag(g, cancel); DZ.justDragged = Date.now(); return } }
addEventListener('pointerup', function (e) { up(e, false) });
addEventListener('pointercancel', function (e) { up(e, true) });
el.addEventListener('contextmenu', function (e) { var ne = e.target.closest('.dz-stage .dz-frame [data-n]'); if (e.target.closest('.dz-stage,.dz-pal')) e.preventDefault(); if (!ne || DZ.tool !== 'edit' || e.pointerType === 'touch') return; DZ.sel = ne.dataset.n; soft(); ctxMenu(e.clientX, e.clientY) });
el.addEventListener('dblclick', function (e) { if (DZ.tool !== 'edit') return; var ne = e.target.closest('.dz-stage .dz-frame [data-n]'); if (!ne) return; e.preventDefault(); if (DZ.sel !== ne.dataset.n) { DZ.sel = ne.dataset.n; soft() } typeAt(ne.dataset.n) });
el.addEventListener('click', function (e) {
  if (DZ.justDragged && Date.now() - DZ.justDragged < 150) return;
  var b = e.target.closest('[data-dz],[data-dzsel],[data-pal],[data-dztab],[data-dztool],[data-dzrt],[data-dzcell],[data-dzwarn],[data-dzwl],[data-dzset],[data-dzhide],[data-dzbool],[data-dzswift]'), d = b && b.dataset;
  if (d && d.dztab) { var a = d.dztab.split(':'); DZ.view.tab[a[0]] = +a[1]; if (DZ.tool === 'edit') { DZ.sel = d.tabnode; if (DZ.rtab !== 'pal') DZ.rtab = 'prop' } render(); return }
  if (d && d.pal) { addInto(d.pal); return }
  if (d && d.dzsel) { DZ.sel = d.dzsel; var was = DZ.tool; DZ.tool = 'edit'; DZ.rtab = 'prop'; if (was !== 'edit' || DZ.cmp || DZ.planOpen) { DZ.cmp = false; DZ.planOpen = false; render() } else soft(); return }
  if (d && d.dztool) { DZ.tool = d.dztool; if (DZ.tool === 'use') DZ.sel = null; render(); return }
  if (d && d.dzrt) { DZ.rtab = d.dzrt; render(); return }
  if (d && d.dzcell) { var x = TIERS.filter(function (y) { return y.k === d.dzcell })[0]; DZ.dev = x.dev; DZ.W = x.w; DZ.H = x.h; DZ.cmp = false; render(); return }
  if (d && d.dzwl) { DZ.wl = d.dzwl === 'back' ? null : { only: d.dzwl === 'own' ? DZ.sel : null }; render(); return }
  if (d && d.dzwarn != null) { var w = warnReal()[+d.dzwarn], wid = w && wIds(w).filter(function (x) { return find(DZ.cur(), x) })[0]; if (wid) { DZ.sel = wid; DZ.tool = 'edit'; DZ.cmp = false; DZ.planOpen = false; DZ.wl = null; DZ.rtab = 'prop'; render() } return }
  if (d && d.dzswift) { swiftSheet(); return }
  if (d && d.dzhide) { var hid = DZ.sel; edit(function (doc) { var x2 = find(doc, hid); if (!x2) return; var was = (x2.b && x2.b.show === false) || String((x2.p || {}).hidden) === 'true'; if (x2.p) delete x2.p.hidden;
    if (was) { if (x2.b) { delete x2.b.show; if (!Object.keys(x2.b).length) delete x2.b } } else { x2.b = x2.b || {}; x2.b.show = false } }); return }
  if (b && b.dataset.dzbool) { var bk = b.dataset.dzbool, bid = DZ.sel; edit(function (doc) { var x4 = find(doc, bid); if (x4) { x4.p = x4.p || {}; x4.p[bk] = x4.p[bk] !== true } }); return }
  if (d && d.dzset) { var k0 = d.dzset, v = d.v, nid = d.dzpar || DZ.sel, cn = find(DZ.cur(), nid);
    if (k0 === 'place' && cn && cn.t === 'Toolbar') { var why = window.AdvDoc.placeReason(DZ.cur(), nid, v); if (why) { say(why); return } }
    edit(function (doc) { var x3 = find(doc, nid); if (x3) { x3.p = x3.p || {}; if (v === '') delete x3.p[k0]; else x3.p[k0] = v } }); return }
  if (d && d.dz) { var k = d.dz;
    if (k === 'back') { try { cbChat(false) } catch (_) {} }
    else if (k === 'lrail') { DZ.lrail = !DZ.lrail; render() }
    else if (k === 'undo') undo(); else if (k === 'redo') redo();
    else if (k === 'cmp') { DZ.cmp = !DZ.cmp; DZ.planOpen = false; render() }
    else if (k === 'plan') act('plan');
    else if (k === 'more') moreMenu(b);
    else if (k === 'dev') devMenu(b);
    else if (k === 'duo') duoMenu(b);
    else if (k === 'simmore') simMenu(b);
    else if (k === 'rot') { var w0 = DZ.W; DZ.W = DZ.H; DZ.H = w0; render() }
    else if (k === 'size') { var dv = DEV[DZ.dev] || DEV.ipad; if (!DEV[DZ.dev]) DZ.dev = 'ipad'; DZ.W = dv.w; DZ.H = dv.h; render() }
    else if (k === 'preview') act('preview');
    else if (k === 'submit') { if (e.target.closest('[data-dzbadge]')) { DZ.wl = { only: null }; DZ.rtab = 'prop'; DZ.cmp = false; DZ.planOpen = false; render() } else DZ.commit() }
    else if (k === 'shx') { DZ.rtab = null; render() }
    else act(k);
    return }
  var fr = e.target.closest('.dz-stage .dz-frame'); if (fr && DZ.tool === 'edit') { var ne = e.target.closest('[data-n]'), id2 = ne ? ne.dataset.n : null; if (id2 === DZ.sel) return; DZ.sel = id2; if (id2) DZ.rtab = DZ.rtab === 'pal' && (DZ.T || tier()).t !== 'w' ? 'pal' : 'prop'; soft(); return }
  if (e.target.closest('.dz-stage') && DZ.tool === 'edit' && !e.target.closest('.dz-sim,.dz-type') && DZ.sel) { DZ.sel = null; soft() }
});
el.addEventListener('input', function (e) {
  if (e.target.id === 'dzq') { DZ.q = e.target.value; [].forEach.call(el.querySelectorAll('.dz-pal'), function (pl) { var h = palHtml(), w = document.createElement('div'); w.innerHTML = h; pl.querySelector('.dz-pl').innerHTML = w.querySelector('.dz-pl').innerHTML }); return }
  var k = e.target.dataset && e.target.dataset.dzin; if (!k || !DZ.sel) return; var id = DZ.sel, v = e.target.value;
  var nb = clone(DZ.base), x = find(nb, id); if (!x) return; if (!DZ.typing) { DZ.hist.push(clone(DZ.base)); DZ.typing = true } x.p = x.p || {}; x.p[k] = typed(x, k, v); DZ.base = nb; DZ.fut = []; DZ.save = 'wait';
  /* 打字时不整页重画（输入框会丢焦点）：只换画面那一块和结构树 */
  var st = el.querySelector('.dz-stage .dz-page'); if (st) st.innerHTML = node(nb.root); var tr = el.querySelector('.dq-tree'); if (tr) tr.outerHTML = treeHtml(nb); overlay(); head(); DZ.io.save(600);
});
/* 输入框里的字按积木接口的类型存：count 存数字，list 按逗号拆成各项（原来各项的图标按位置留着） */
function typed(x, k, v) { var sp = LEAF[x.t] && LEAF[x.t].api && LEAF[x.t].api.props[k]; if (!sp) return v;
  if (sp.type === 'count') { var n = parseInt(v, 10); return isNaN(n) || n < 0 ? 0 : n }
  if (sp.type === 'list') { var old = Array.isArray(x.p[k]) ? x.p[k] : []; return v.split(/[,，、]/).map(function (s) { return s.trim() }).filter(Boolean).map(function (s, i) { var o = { key: (old[i] && old[i].key) || s, text: s }; if (old[i] && old[i].icon) o.icon = old[i].icon; return o }) }
  return v }
el.addEventListener('focusout', function (e) { if (e.target.dataset && e.target.dataset.dzin) { DZ.typing = false; setTimeout(render, 0) } });
addEventListener('keydown', function (e) { if (!el.isConnected) return; var tg = (e.target || {}).tagName || '';
  if ((e.metaKey || e.ctrlKey) && (e.key === 'z' || e.key === 'Z') && !/INPUT|TEXTAREA/.test(tg)) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return }
  if (!DZ.sel || /INPUT|TEXTAREA/.test(tg)) return; if (e.key === 'Backspace' || e.key === 'Delete') delSel(); else if (e.key === 'Escape') { DZ.sel = null; render() } else if (e.key === 'Enter') { e.preventDefault(); typeAt(DZ.sel) } });

/* ---------- 挂到打磨对话上：有原型文档时，设计器铺满对话页（顶栏一行＋左栏｜画面｜右栏），主程序的对话栏放进右栏「对话」 ---------- */
function isOn() { try { var k = CH.cur, a = advIs(k) && advGet(k); return !!(a && a.kind === 'polish' && a.id === DZ.adv && $('chat') && CB.chat && cbProj() && DZ.base) } catch (_) { return false } }
function mount() {
  var chat = $('chat'), imt = $('imt'); if (!chat) return;
  if (!isOn()) { if (el.parentNode) el.remove(); chat.classList.remove('dzon', 'dzchat', 'dzbar'); document.documentElement.classList.remove('dzapp'); return }
  var host = (imt && imt.parentNode) || chat;
  chat.classList.add('dzon'); document.documentElement.classList.add('dzapp');
  if (el.parentNode !== host) { host.appendChild(el); render() } else chatSlot();
}
DZ.mount = mount;
var ap0 = window.advPane; window.advPane = function () { var r = ap0.apply(this, arguments); try { mount() } catch (e) { console.error('dz mount', e) } return r };
try { new ResizeObserver(function () { if (el.isConnected) { fit(); chatSlot() } }).observe(el) } catch (_) {}
var rzT = 0; addEventListener('dqtier', function () { if (!el.isConnected) return; clearTimeout(rzT); rzT = setTimeout(render, 60) });   /* 档位变了才重画；窗口拖大小由上面 el 的 ResizeObserver 重新缩放 */
})();
