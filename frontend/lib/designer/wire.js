/* T-156 原型设计器接正式后端（designer.js 是编辑器，这里只接 DZ.io 和数据来源）。底子是 T-163 的接线（SPEC-wiring.md 第 3 节），第一期改成自动存：
   - 当前打开的是打磨对话就读它的原型文档 GET /api/collab/adv/:id/doc；没有文档（doc:null）就什么都不加，打磨对话和 T-120 一样。
   - 自动存：每一步改动后 PUT /api/collab/adv/:id/doc {baseRev, ops}（by=owner，服务端 T-156 B），一次只发一个，发的时候又改了就接着再发；
     409（agent 刚写过）＝按 id 把本页的改动套到新版上再存；422（库外组件 not_in_kit、放错位置）＝退回服务端那一版并说原因。
   - 提交＝POST /api/collab/adv/:id/doc/commit {baseRev, ops, root, notes, live}：改动清单那条消息由服务端以 Owner 身份发进对话。
   - 检查：写入的回包带这一版的警告清单（结构类）；渲染类跑完服务端推 collab.adv.check {adv, rev}，这里再取 GET …/doc/check。
   - 事件流里的 collab.adv.doc {adv, rev, by}：是这条对话、版本比手上新就重取一次（by=agent 的那一版画面上闪一下）；每次（重）连上（ready）按 rev 补取一次。不轮询。
   - 素材面板的组件名和「能不能用」来自 Digitaq Kit 目录快照 /kit-catalog.json（服务端验的也是它）。 */
(function () {
'use strict';
var DZ = window.DZ, AD = window.AdvDoc;
if (!DZ || !AD || typeof cfReq !== 'function') return;
var url = function (id, tail) { return '/api/collab/adv/' + encodeURIComponent(id) + '/doc' + (tail || '') };
var say = function (s) { try { toast(s) } catch (_) {} };
var seq = 0, S = { t: 0, busy: false, again: false, reload: null };

/* 当前对话是打磨对话就返回它的 id */
function polishId() { try { var k = CH.cur, a = advIs(k) && advGet(k); return a && a.kind === 'polish' && cfOn() ? a.id : null } catch (_) { return null } }
function reset(id) { DZ.adv = id; DZ.server = DZ.base = DZ.sub = null; DZ.sel = null; DZ.replace = null; DZ.hist = []; DZ.fut = []; DZ.warn = null; DZ.wl = null; DZ.banner = null; DZ.agentHit = {}; DZ.cmp = false; DZ.save = 'ok'; DZ.plan = null; DZ.planOpen = false }
/* 取文档；拿到比手上新的一版就交给编辑器。正在存的时候先不取（存完再取），免得把自己刚发的那步当成别人的改动 */
function load(id, by) {
  if (S.busy) { S.reload = by || 'x'; return }
  var s = ++seq;
  cfReq('GET', url(id)).then(function (r) {
    if (s !== seq || DZ.adv !== id) return;
    var doc = r.j && r.j.doc;
    if (!doc) { if (DZ.base) { reset(id); DZ.mount() } offer(id); return }
    DZ.startClose();
    if (DZ.server && DZ.server.rev >= doc.rev) return;
    var first = !DZ.base;
    DZ.onRemote(doc, by || doc.by, r.j.sub);
    DZ.mount();
    if (first) { check(id); plan(id) }
  }, function () {});
}
/* T-156 第二期：最新一版方案（提交即出）；推 collab.adv.plan 时、（重）连上时重取 */
function plan(id) { cfReq('GET', url(id, '/plan')).then(function (r) { if (DZ.adv === id && DZ.onPlan) DZ.onPlan(r.j && r.j.plan || null, false, r.j && r.j.older || []) }, function () {}) }
function planPost(tail, body) {
  var id = DZ.adv; if (!id) return;
  cfReq('POST', url(id, '/plan/' + tail), body).then(function (r) { if (DZ.adv === id && r.j && r.j.plan) { DZ.onPlan(r.j.plan); if (tail === 'pick') say('已记下') } }, function (e) {
    if (DZ.adv !== id) return; var b = (e && e.body) || {};
    say('没存上：' + (b.message || '网络不通')); if (b.plan !== undefined) DZ.onPlan(b.plan); else plan(id);
  });
}
DZ.io.pick = function (x) { planPost('pick', x) };
DZ.io.accept = function (x) { planPost('accept', x) };
DZ.io.retry = function (x) { planPost('retry', x) };
/* ---- T-156 G：新建时可「从现有页面开始」。清单是随 Developer 一起发的静态列表 /designer-pages/index.json
   （{pages:[{app, name, file}]}，图纸是各产品仓库 design/pages/<页>.json 的副本）；选中的图纸原样复制成这条对话自己的设计（PUT baseRev 0）。
   没有清单（取不到、是空的）就不弹，和以前一样直接是对话；没有图纸的页面不在清单里，所以界面上也没有灰项。 ---- */
var PG = null, offered = {};
function pages() { return PG || (PG = fetch(/\.html$/.test(location.pathname) ? 'designer-pages/index.json' : '/designer-pages/index.json', { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw 0; return r.json() }).then(function (j) { return (j && j.pages) || [] }, function () { return [] })) }
function offer(id) { if (offered[id]) return; offered[id] = 1; pages().then(function (L) { if (L.length && DZ.adv === id && !DZ.base) DZ.startSheet(id, L) }) }
var BLANK = function () { return { id: 'n1', t: 'NavigationStack', p: { title: '新页面' }, c: [] } };
function begin(id, root, title) {
  return cfReq('PUT', url(id), { baseRev: 0, root: root, notes: [], title: title }).then(function () { DZ.startClose(); load(id) }, function (e) {
    var b = (e && e.body) || {};
    if (e && e.status === 409) { DZ.startClose(); load(id); return }   // 这期间 agent 已经写了一版：用它的
    say('没建上：' + (b.message || '网络不通') + '。可以再点一次，或直接在对话里让 agent 搭');
  });
}
/* 页（清单里的一项）或 null＝空白 → {root, title}；图纸打不开就拒绝 */
DZ.io.pages = pages;
DZ.io.rootOf = function (p) {
  if (!p) return Promise.resolve({ root: BLANK(), title: '新页面' });
  return fetch(/\.html$/.test(location.pathname) ? p.file : '/designer-pages/' + encodeURIComponent(p.file), { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw 0; return r.json() }).then(function (d) {
    if (!d || !d.root) throw 0;
    return { root: d.root, title: p.name };
  });
};
DZ.io.startBlank = function (id) { return begin(id, BLANK(), '新页面') };
DZ.io.startFrom = function (id, p) {
  return DZ.io.rootOf(p).then(function (r) { return begin(id, r.root, r.title) }).catch(function (e) { if (e && e.then) return e; say('这一页的图纸打不开，先从空白开始'); return DZ.io.startBlank(id) });
};
/* 已有稿的原型换一页现有页面作起点：整棵换成选中的图纸，存成新的一版（rev＋1，旧版还在），批注留着 */
DZ.io.swap = function (pg) {
  var id = DZ.adv; if (!id || !DZ.server) return;
  return DZ.io.rootOf(pg).then(function (r) {
    return cfReq('PUT', url(id), { baseRev: DZ.server.rev, root: r.root, notes: DZ.server.notes || [], title: r.title }).then(function () { DZ.sel = null; load(id) }, function (e) { say('没换成：' + (((e && e.body) || {}).message || '网络不通')) });
  }, function () { say('这一页的图纸打不开') });
};
/* 新建原型（没有工单）：先选起点，再开一条打磨对话、把起点写成它的第一版，然后进设计器。advNew() 在主程序里（nweb.tpl.html） */
DZ.io.newProto = function (open) {
  pages().then(function (L) {
    DZ.startSheet(function (pg) {
      DZ.io.rootOf(pg).catch(function () { say('这一页的图纸打不开，先从空白开始'); return DZ.io.rootOf(null) }).then(function (r) {
        cfReq('POST', '/api/collab/adv/polish', { title: r.title }).then(function (x) {
          var a = x.j && x.j.advisor; if (!a) return;
          cfReq('PUT', url(a.id), { baseRev: 0, root: r.root, notes: [], title: r.title }).then(function () { open(a) }, function () { open(a) });
        }, function () { say('没建成，再点一次') });
      });
    }, L);
  });
};
function check(id) { cfReq('GET', url(id, '/check')).then(function (r) { var c = r.j && r.j.check; if (DZ.adv === id && c && (!DZ.server || c.rev >= DZ.server.rev)) DZ.setWarn(c) }, function () {}) }
DZ.io.check = function () { if (DZ.adv) check(DZ.adv) };
DZ.io.reload = function () { if (DZ.adv) { load(DZ.adv); check(DZ.adv) } };
/* 切换对话：打开另一条打磨对话就换成它的文档 */
var ap = window.advPane;
window.advPane = function () {
  var id = polishId();
  if (id !== DZ.adv) { reset(id); if (id) load(id) }
  return ap.apply(this, arguments);
};

/* ---- 自动存 ---- */
DZ.io.save = function (delay) { clearTimeout(S.t); S.t = setTimeout(flush, delay || 0) };
function flush() {
  if (S.busy) { S.again = true; return }
  var id = DZ.adv; if (!id || !DZ.server || !DZ.base) return;
  var ops = DZ.diff(DZ.server, DZ.base);
  if (!ops.length) { DZ.save = 'ok'; DZ.head(); done(id); return }
  S.busy = true; DZ.save = 'wait'; DZ.head();
  cfReq('PUT', url(id), { baseRev: DZ.server.rev, ops: ops }).then(function (r) {
    S.busy = false; if (DZ.adv !== id) return;
    var j = r.j || {};
    if (j.doc) DZ.onSaved(j.doc);
    /* 存回来的那一版和刚发的改动对不上（服务端没收其中几处）：以服务端为准，不再反复重发 */
    if (j.doc && DZ.dirty() && JSON.stringify(DZ.diff(j.doc, DZ.base)) === JSON.stringify(ops)) { DZ.base = JSON.parse(JSON.stringify(j.doc)); DZ.render(); say('有 ' + ops.length + ' 处服务端没收，已按服务端那一版显示') }
    if (j.check && j.check.rev >= DZ.server.rev) DZ.setWarn(j.check);
    done(id);
  }, function (e) {
    S.busy = false; if (DZ.adv !== id) return;
    var b = (e && e.body) || {};
    if (e && e.status === 409 && b.doc) { DZ.onRemote(b.doc, b.doc.by); return }
    if (e && e.status === 422) { DZ.onRefused(b); done(id); return }
    DZ.save = 'err'; DZ.head(); S.t = setTimeout(flush, 3000);
  });
}
function done(id) {
  if (S.again || DZ.dirty()) { S.again = false; if (DZ.dirty()) { DZ.io.save(0); return } }
  if (S.reload) { var by = S.reload; S.reload = null; load(id, by === 'x' ? null : by); return }
  if (DZ.wantCommit) { DZ.wantCommit = false; DZ.commit() }
}

/* ---- 提交 ---- */
DZ.io.commit = function (x) {
  var id = DZ.adv, d = x.doc;
  /* before：上次提交的那一版（服务端第一次出方案时用它当「改前」，之后服务端自己记着） */
  var b = x.before && x.before.root ? { root: x.before.root, notes: x.before.notes || [] } : undefined;
  cfReq('POST', url(id, '/commit'), { baseRev: x.baseRev, ops: x.ops, failed: [], root: d.root, pages: d.pages || null, homeTitle: d.homeTitle || null, notes: d.notes || [], live: d.live || [], before: b }).then(function (r) {
    var doc = r.j && r.j.doc; if (DZ.adv === id && doc) DZ.onCommitted(doc, r.j.plan);
  }, function (e) {
    if (DZ.adv !== id) return;
    var b = (e && e.body) || {}, p = b.problems && b.problems[0];
    if (e && e.status === 409 && b.doc) DZ.onRemote(b.doc, b.doc.by);
    say('没提交上：' + (p && p.message || b.message || '网络不通') + '。改动都已存着，可以再点「提交」');
  });
};

/* 实时：collab.adv.doc、collab.adv.check；每次（重）连上补取一次 */
var op = chsse.open;
chsse.open = function () {
  var r = op.apply(this, arguments), es = CH.es;
  if (es && !es._dz) {
    es._dz = 1;
    var data = function (e) { try { return e.data ? JSON.parse(e.data) : {} } catch (_) { return {} } };
    es.addEventListener('collab.adv.doc', function (e) { if (CH.es !== es) return; var d = data(e);
      if (d.adv && d.adv === DZ.adv && !(DZ.server && DZ.server.rev >= d.rev)) load(d.adv, d.by) });
    es.addEventListener('collab.adv.check', function (e) { if (CH.es !== es) return; var d = data(e); if (d.adv && d.adv === DZ.adv) check(d.adv) });
    es.addEventListener('collab.adv.plan', function (e) { if (CH.es !== es) return; var d = data(e); if (d.adv && d.adv === DZ.adv) plan(d.adv) });
    es.addEventListener('ready', function () { if (CH.es === es && DZ.adv) { load(DZ.adv); check(DZ.adv); plan(DZ.adv) } });
  }
  return r;
};

/* 素材面板：Kit 目录（接入点：T-162 的 KIT.d／kitName；没有就读同一个 /kit-catalog.json） */
function useKit(L) {
  /* 有接口（api）且素材库有网页画法（DQR）的组件：画法、可改项、默认值都取素材库（T-156 第三期 K3）；名字和服务端改动清单里的同一个 */
  Object.keys(DZ.LEAF).forEach(function (k) { delete DZ.LEAF[k] });
  L.forEach(function (e) { if (e && e.kind === 'ui' && e.api && window.DQR && DQR[e.id]) DZ.LEAF[e.id] = DZ.leafOf(e) });
  /* 素材面板：目录里 tier=part 的全部条目，按目录顺序；目录新登一个零件，这里就多一行。
     节点类型：容器取用法片段里的 t（SwiftUI 名），占位块取片段里的 data-t，其余 Kit 组件就是编号本身。
     设计器没有专门画法的 Kit 组件，画面上用素材库同一份活样例（KITS），没有样例就画成「图标＋名字」的块 */
  /* 容器：目录条目有「设计器」栏（designer）就是积木，节点类型、给人看的名字（不懂技术的人看，不用「水平／垂直排列」）都取它；目录登一个带 designer 的容器，这里就多一块积木 */
  /* 12-10（产品负责人：搭积木）：组装件里素材库有画法、有接口的（卡片、工单列、列表行、聊天气泡、输入条、选项条、大标题、边栏、工单详情、看板筛选行、PM 聊天窗口……）也进面板，单列一组；
     不能当节点的（目录 notNode：由容器或外壳画）和设计器自己的件（选中描边、检查圈、设备外框、结构树、检查器、对照栅格）不列 */
  var TOOL = { 'ui.selection-frame': 1, 'ui.check-ring': 1, 'ui.device-frame': 1, 'ui.structure-tree': 1, 'ui.inspector-rail': 1, 'ui.tier-compare-grid': 1 };
  DZ.PAL = L.filter(function (e) { return e && !e.notNode && !TOOL[e.id] && (e.tier === 'part' || (e.kind === 'ui' && e.tier === 'assembly' && DZ.LEAF[e.id])) }).map(function (e) {
    var t = e.id, m, nm = e.name || {};
    if (e.kind === 'layout') { if (!e.designer || !e.designer.node) return null; t = e.designer.node }
    else if ((m = /data-t="(\w+)"/.exec(e.usage || ''))) t = m[1];
    if (e.kind === 'ui' && t === e.id && !DZ.LEAF[t]) DZ.LEAF[t] = generic(e);
    return { id: e.id, t: t, kind: e.kind, asm: e.tier === 'assembly', n: (e.designer && e.designer.name) || nm.zh || e.id, en: '', icon: e.icon || ASMI[e.id] || 'layout-grid', q: [e.id, t, nm.zh, nm.en, nm.ja, e.purpose].concat(e.aliases || []).join(' ').toLowerCase() };
  }).filter(function (x) { return x && (DZ.CONT[x.t] || DZ.LEAF[x.t] || x.t === 'Placeholder') });
  if (DZ.base) DZ.render();
}
/* 组装件在目录里没有 icon（只给零件填），面板里按用途配一个 Kit 图标 */
var ASMI = { 'ui.card': 'square', 'ui.ticket-list': 'square-kanban', 'ui.list-row': 'list', 'ui.chat-bubble': 'message-circle', 'ui.input-bar': 'send', 'ui.scope-chips': 'list-filter', 'ui.title-large': 'type',
  'ui.sidebar': 'panel-left', 'ui.ticket-detail': 'file-text', 'ui.board-filter-row': 'sliders-horizontal', 'ui.chat-view': 'messages-square', 'ui.board-status': 'activity', 'ui.empty-state': 'inbox', 'ui.banner': 'info',
  'ui.menu': 'menu', 'ui.alert': 'circle-alert', 'ui.picker': 'chevrons-up-down', 'ui.photo-grid': 'layout-grid', 'ui.dynamic-button': 'circle-plus', 'ui.attachment-tray': 'paperclip', 'ui.avatar-stack': 'users', 'ui.before-after': 'columns-2', 'ui.day-timeline': 'calendar-clock', 'ui.plan-tray': 'calendar-plus' };
function generic(e) {
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] }) }, n = (e.name && e.name.zh) || e.id;
  var s0 = window.KITS && KITS[e.id], sample = s0 && s0.txt ? t(s0.txt) : '';   // 素材库样例文字：拖进来就带着，不是空
  /* 没有接口的通用件：可改的只有样例文字（api 只写这一项，属性栏、存盘都按它走；12-10 修「一选中就报错、之后不再自动存」） */
  return { n: n, d: sample ? { text: sample } : {}, f: sample ? ['text'] : [], api: { props: sample ? { text: { type: 'text' } } : {}, events: [] }, h: function (p) {
    var s = window.KITS && KITS[e.id];
    if (s && s.h) { try { return '<div class="kit-part dz-kit">' + s.h({ txt: (p && p.text) || (s.txt ? t(s.txt) : n), dis: false }) + '</div>' } catch (_) {} }
    return '<span class="glass cap dz-kitchip">' + (DZ.KIC[e.icon] || '') + esc(n) + '</span>';
  } };
}
if (window.KIT && KIT.d) useKit(KIT.d.L);
else fetch(/\.html$/.test(location.pathname) ? 'kit-catalog.json' : '/kit-catalog.json', { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw 0; return r.json() }).then(function (j) { useKit(j.entries || []) }, function () { useKit([]) });

/* 批注框里按回车＝「加上这条批注」（Shift+回车换行；输入法选字时的回车不算）。
   矮屏（Duo 外屏）上键盘弹起会把面板底部那颗按钮整个挡住，这样不用先收键盘 */
document.addEventListener('keydown', function (e) {
  if (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.keyCode === 229 || !e.target || e.target.id !== 'dznt') return;
  var b = document.querySelector('#dzsh [data-dznote]'); if (!b || !e.target.value.trim()) return;
  e.preventDefault(); b.click();
}, true);
/* T-165：批注框里打了还没加上的字留在这台设备上（页面里的草稿存储，按账号＋打磨对话＋组件）；面板再打开时放回去，点「加上这条批注」后删 */
if (typeof dqdGet === 'function') {
  new MutationObserver(function () { var f = document.getElementById('dznt'); if (!f || f._dqd) return; f._dqd = 1; var o = dqdGet(dqdKeyOf(f)); if (o && !f.value) { f.value = o.v; dqdCaret(f) } }).observe(document.getElementById('ov') || document.body, { childList: true });
  document.addEventListener('click', function (e) { if (!e.target.closest || !e.target.closest('#dzsh [data-dznote]')) return; var f = document.getElementById('dznt'), k = dqdKeyOf(f); if (k && f.value.trim()) dqdPut(k, '') }, true);
}
document.addEventListener('touchstart', function (e) { var f = e.target && e.target.id === 'dznt' ? e.target : null; if (f && !f.hasAttribute('enterkeyhint')) f.setAttribute('enterkeyhint', 'done') }, { capture: true, passive: true });
document.addEventListener('focusin', function (e) { var f = e.target && e.target.id === 'dznt' ? e.target : null; if (f && !f.hasAttribute('enterkeyhint')) f.setAttribute('enterkeyhint', 'done') }, true);
/* 窄档：对话栏收在底部只露输入条；点进输入条＝对话面板升起（一次只开一个，属性／素材会收起） */
document.addEventListener('focusin', function (e) { if (!DZ.el.isConnected || !e.target || e.target.id !== 'imta' || DZ.rtab === 'chat') return; if ((DZ.T || DZ.tier()).t === 'n') { DZ.rtab = 'chat'; DZ.render() } }, true);
})();
