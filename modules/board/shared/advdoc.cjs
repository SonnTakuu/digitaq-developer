/* T-163 原型设计器的文档规则：容器表、能放进哪里、按 id 套改动清单、改动清单的读法。
   服务端（modules/board/server/collab/advdoc.mjs）和前端编辑器用同一份：服务端 import 这个文件，
   前端构建时把它原样内联成一段脚本（浏览器里是 window.AdvDoc）。规格见 kit-staging/handover/design-t163/SPEC-wiring.md 第 1～3 节。
   Kit 组件（t 以 ui. 开头）认不认由调用方给的 kit（编号 → 中文名）决定，这里不带目录。 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.AdvDoc = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // 容器表：不手写。由素材库目录里各条目的「设计器」栏（designer）和「SwiftUI 对应」栏（swiftui）生成（T-474 第 6 路；setCatalog）。
  // CONT[节点类型] = { n 中文名, props {参数: [档位]}, defs {参数: 默认档}, pn {参数: 中文名}, text [可写文字字段]（有才写）, textLabels, icon, fixed, leaf（accepts 为空＝没有子节点）,
  //   swift 对应的 SwiftUI 写法, root 能当根, in 能放进哪, accepts 能放什么, slots 固定子栏, max {by, n, why, valueNames}, id 目录编号 }。
  // 别路给容器新加参数、新加容器，只改素材库目录，这里和设计器都不用改。
  var CONT = {};
  var ROOT_TYPES = [];
  var PLACEHOLDER = 'Placeholder';
  var OPS = ['move', 'add', 'remove', 'set', 'note', 'replace', 'live.add', 'live.remove', 'page.add', 'page.remove', 'page.set', 'root'];
  // 12-10（产品负责人：设计器独立全屏）：一份设计可以有多页。doc.root 是第一页（页编号固定 'home'，页名 doc.homeTitle，没写就叫「首页」）；
  // 其余各页在 doc.pages：[{id, title, root}]。节点 id 在所有页里不重复，所以 set／move／add／remove 按 id 改哪一页都一样。
  // 页级改动：page.add {page:{id,title,root}, index?}、page.remove {id}、page.set {id, key:'title', to}、root {page, node}（整页换骨架，如导航页 → 侧栏＋内容）。
  var HOME = 'home', HOME_N = '首页', MAX_PAGES = 30;
  // T-156 live 段：产品负责人在「真界面上改」的改动，每条 {id, op, target:{selector, text}, value, kit}；和 root 同一个 rev、同一套校验。
  var LIVE_OPS = ['text', 'del', 'move', 'kit', 'swap'];
  var LIVE_KEYS = ['id', 'op', 'target', 'value', 'kit'];
  var MAX_LIVE = 500, MAX_SEL = 500, MAX_VAL = 4000;
  // 属性名和档位的中文（改动清单里用）。容器的参数名、档位名由 setCatalog 从目录补进来；这里只留不属于容器的通用词。
  var LBL = { size: '大小', on: '状态', count: '数量', text: '文字', sub: '副文字', title: '标题', icon: '图标', items: '各项', 'true': '开', 'false': '关', 'size:l': '大（占一整块）' };
  var ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
  var MAX_DEPTH = 40, MAX_NODES = 3000;

  var has = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k) };
  var isObj = function (v) { return !!v && typeof v === 'object' && !Array.isArray(v) };
  var clone = function (o) { return JSON.parse(JSON.stringify(o)) };
  var isCont = function (t) { return has(CONT, t) && !CONT[t].leaf };
  var isKit = function (t) { return typeof t === 'string' && /^ui\./.test(t) };

  function walk(rootNode, fn) { (function w(n, p, i) { fn(n, p, i); (n.c || []).forEach(function (c, j) { w(c, n, j) }) })(rootNode, null, 0) }
  // 各页：[{id, title, root}]，第一项是 doc.root（'home'）
  function pagesOf(doc) { var L = [{ id: HOME, title: (doc && typeof doc.homeTitle === 'string' && doc.homeTitle) || HOME_N, root: doc && doc.root }];
    (doc && Array.isArray(doc.pages) ? doc.pages : []).forEach(function (pg) { if (isObj(pg) && isObj(pg.root)) L.push({ id: pg.id, title: pg.title || pg.id, root: pg.root }) }); return L }
  function pageOf(doc, id) { return pagesOf(doc).filter(function (pg) { return pg.id === id })[0] || null }
  function pageRoot(doc, id) { var pg = pageOf(doc, id || HOME); return pg ? pg.root : doc.root }
  // 节点在哪一页（页编号）；不在任何一页＝null
  function pageIdOf(doc, id) { var r = null; pagesOf(doc).forEach(function (pg) { if (r == null && pg.root) walk(pg.root, function (n) { if (n.id === id) r = pg.id }) }); return r }
  function isPageRoot(doc, id) { return pagesOf(doc).some(function (pg) { return pg.root && pg.root.id === id }) }
  function walkAll(doc, fn) { pagesOf(doc).forEach(function (pg) { if (isObj(pg.root)) walk(pg.root, fn) }) }
  function index(doc) { var m = {}; walkAll(doc, function (n, p, i) { m[n.id] = { n: n, p: p ? p.id : null, i: i } }); return m }
  function find(doc, id) { var r = null; walkAll(doc, function (n) { if (!r && n.id === id) r = n }); return r }
  function parentOf(doc, id) { var r = null; walkAll(doc, function (n, p) { if (!r && n.id === id) r = p }); return r }
  function inside(node, id) { var f = false; walk(node, function (n) { if (n.id === id) f = true }); return f }

  // 目录 → 容器表。entries＝目录条目数组（带 designer、swiftui 栏的才是容器）；原地重建 CONT／ROOT_TYPES／LBL，拿着旧引用的人不用重取。
  var LBL_BASE = clone(LBL);
  function setCatalog(entries) {
    Object.keys(CONT).forEach(function (k) { delete CONT[k] }); ROOT_TYPES.length = 0;
    Object.keys(LBL).forEach(function (k) { delete LBL[k] }); Object.keys(LBL_BASE).forEach(function (k) { LBL[k] = LBL_BASE[k] });
    (Array.isArray(entries) ? entries : []).forEach(function (e) {
      var d = isObj(e) && e.designer; if (!isObj(d) || !d.node) return;
      var sw = isObj(e.swiftui) ? e.swiftui : {}, props = {}, defs = {}, pn = {}, attrs = {};
      Object.keys(d.params || {}).forEach(function (k) {
        var q = d.params[k]; props[k] = (q.values || []).slice(); defs[k] = q.default; if (q.attr) attrs[k] = q.attr; pn[k] = q.label || k; LBL[k] = LBL[k] || q.label || k;
        Object.keys(q.labels || {}).forEach(function (v) { LBL[k + ':' + v] = q.labels[v]; if (!has(LBL, v)) LBL[v] = q.labels[v] });
      });
      var c = { n: d.name || (typeof e.name === 'string' ? e.name : (e.name && e.name.zh) || d.node), id: e.id, props: props, defs: defs, pn: pn, attrs: attrs, swift: sw.view || '', 'in': (d['in'] || []).slice(), accepts: (d.accepts || []).slice() };
      if (!Object.keys(props).length) delete c.props;
      if (d.text && d.text.length) { c.text = d.text.slice(); c.textLabels = d.textLabels || {} }
      if (d.icon) c.icon = true;
      if (d.defaults) c.defaults = clone(d.defaults);
      if (d.fixed) c.fixed = true;
      if (d.root) { c.root = true; ROOT_TYPES.push(d.node) }
      if (!c.accepts.length) c.leaf = true;
      if (d.slots) c.slots = d.slots.slice();
      if (d.max) c.max = d.max;
      CONT[d.node] = c;
      (d.slots || []).forEach(function (sn) {   // 固定子栏（分栏的 Sidebar、Detail）：跟着父容器走，不能单独拖
        var si = (d.slotInfo || {})[sn] || {};
        CONT[sn] = { n: si.name || sn, fixed: true, swift: si.swift || '', 'in': [d.node], accepts: ['*'], slot: true };
      });
    });
    return CONT;
  }
  // 浏览器里构建把目录内联成 window.__AdvDocCatalog；Node 里读素材库目录快照（DQ_KIT_CATALOG 可指定；默认服务端的 web/kit-catalog.json，找不到再读 frontend/.kit/catalog.json）
  (function autoload() {
    try {
      var g = typeof window !== 'undefined' ? window : typeof self !== 'undefined' ? self : null;
      if (g && g.__AdvDocCatalog) return void setCatalog(g.__AdvDocCatalog);
      if (typeof require !== 'function') return;
      var fs = require('fs'), path = require('path'), list = [process.env.DQ_KIT_CATALOG, path.join(__dirname, '../../../web/kit-catalog.json'), path.join(__dirname, '../../../frontend/.kit/catalog.json')];
      for (var i = 0; i < list.length; i++) if (list[i] && fs.existsSync(list[i])) { setCatalog(JSON.parse(fs.readFileSync(list[i], 'utf8')).entries); if (Object.keys(CONT).length) return }
    } catch (_) { /* 没有目录＝容器表是空的，check 会说 */ }
  })();

  function isLeafType(t) { return !isCont(t) }
  function inOk(C, parent, doc) {   // 这个节点的 in 允许放进 parent 吗
    var L = C ? C['in'] : ['*'];
    return L.some(function (x) { return x === '*' ? isCont(parent.t) : x === '$root' ? !!doc && isPageRoot(doc, parent.id) : x === parent.t });
  }
  function takes(P, type) {   // 容器 parent 的 accepts 允许放 type 吗
    return P.accepts.some(function (x) { return x === '*' || (x === 'leaf' ? isLeafType(type) : x === type) });
  }
  // 能不能把 type 放进 parent（拖动时亮哪些容器；movingId = 正在挪的节点，挪进它自己里面不行）。parent 为 null = 当根。
  // 规则全在目录里：type 的 in（能放进哪）、parent 的 accepts（能放什么）、max（同一父节点里同一档位的个数）；两头都允许才放得进。
  function accepts(doc, parent, type, movingId, noPlace) {
    if (!parent) return has(CONT, type) && !!CONT[type].root;
    if (!isCont(parent.t)) return false;
    if (movingId && doc && inside(find(doc, movingId) || { id: '' }, parent.id)) return false;
    // in 里写了 $root 的类型（弹出面板），放在页面最外层就行，不看最外层自己的 accepts（底部标签栏、左右分栏下也一样；旧版就是这样）。
    var C = has(CONT, type) ? CONT[type] : null, rootPass = !!(C && C['in'].indexOf('$root') >= 0 && doc && isPageRoot(doc, parent.id));
    if (!inOk(C, parent, doc) || !(rootPass || takes(CONT[parent.t], type))) return false;
    if (has(CONT, type) && CONT[type].max && !noPlace && maxWhy(doc, parent, type, movingId)) return false;
    return true;
  }

  // 个数限制（目录 max：{by 看哪个参数, n 最多几个, why, valueNames}）：同一个父节点里，by 取同一档的这种节点最多 n 个。Toolbar 的顶部、底部各最多一个就是这样来的。
  function maxType() { return Object.keys(CONT).filter(function (k) { return CONT[k].max })[0] || null }
  function valOf(n, by, type) { var v = n && n.p && n.p[by]; return v == null || v === '' ? CONT[type].defs[by] : v }
  function maxCount(kids, type, val, exceptId) { var by = CONT[type].max.by; return kids.filter(function (c) { return isObj(c) && c.t === type && c.id !== exceptId && valOf(c, by, type) === val }).length }
  function vname(type, v) { var m = CONT[type].max.valueNames || {}; return m[v] || LBL[CONT[type].max.by + ':' + v] || v }
  // 还空着的档（默认档优先，再按 values 顺序）；都满了 = null。
  function freeValue(parent, type, exceptId) {
    if (!type || !has(CONT, type) || !CONT[type].max) return null;
    var by = CONT[type].max.by, vs = CONT[type].props[by] || [], def = CONT[type].defs[by], order = [def].concat(vs.filter(function (v) { return v !== def }));
    for (var i = 0; i < order.length; i++) if (maxCount(parent.c || [], type, order[i], exceptId) < CONT[type].max.n) return order[i];
    return null;
  }
  function freePlace(parent, exceptId) { return freeValue(parent, maxType(), exceptId) }
  function placeOf(n) { var T = n && n.t && CONT[n.t] && CONT[n.t].max ? n.t : maxType(); return T ? valOf(n, CONT[T].max.by, T) : null }
  function occupied(parent, place, exceptId, type) {
    type = type || maxType();
    return type && maxCount(parent.c || [], type, place, exceptId) >= CONT[type].max.n ? '这个' + tname(parent.t) + '的' + vname(type, place) + tname(type) + '已经有一个了' : '';
  }
  // 把 movingId（空 = 新增一个 type）放进 parent：不行时给原因（空串 = 行）。挪动按它自己的档，新增按有空档就行。
  function maxWhy(doc, parent, type, movingId) {
    type = type || maxType();
    if (!type || !parent || !has(CONT[type], 'max')) return '';
    if (CONT[type]['in'].indexOf(parent.t) < 0) return tname(type) + '只能放在' + CONT[type]['in'].map(tname).join('、') + '里';
    var mv = movingId && doc && find(doc, movingId);
    if (mv && mv.t === type) return occupied(parent, valOf(mv, CONT[type].max.by, type), movingId, type);
    if (freeValue(parent, type, movingId)) return '';
    return '这个' + tname(parent.t) + '的' + (CONT[type].props[CONT[type].max.by] || []).map(function (v) { return vname(type, v) }).join('和') + tname(type) + '都有了';
  }
  function toolbarWhy(doc, parent, movingId) { return maxWhy(doc, parent, maxType(), movingId) }
  // 把节点 id 的限制参数改成 place：目标档被同一个父节点的别的同类占着就给原因（空串 = 行）。
  function placeReason(doc, id, place) {
    var n = find(doc, id), p = parentOf(doc, id);
    if (!n || !p || !has(CONT, n.t) || !CONT[n.t].max || CONT[n.t]['in'].indexOf(p.t) < 0) return '';
    var by = CONT[n.t].max.by;
    return occupied(p, place == null || place === '' ? CONT[n.t].defs[by] : place, id, n.t);
  }
  // 拖动时放不下的原因（空串 = 能放）：和 accepts 同一套，给界面当场显示。
  function why(doc, parent, type, movingId) {
    if (accepts(doc, parent, type, movingId)) return '';
    if (has(CONT, type) && CONT[type].max && parent) { var w = maxWhy(doc, parent, type, movingId); if (w) return w }
    return tname(type) + (parent ? '不能放在' + tname(parent.t) + '里' : '不能当最外层');
  }

  // 整份文档验一遍。第二个参数 ctx = { kit, mods, pages }（积木与模块接口约定 3.5）；只给 kit 本身（编号 → 名字，对象或 Map）也行。
  //   kit：编号 → 名字，或 → { name, api }（有 api 的积木才校验 p 与 b.on）；mods：本 App 的模块目录 { modules: [module.json…] }（给了才校验 b.data／do）；
  //   pages：本 App design/pages/ 里的页面编号（空 = 还没进仓库，go 只出警告）。
  // 返回问题清单（空 = 合法），每条 { code, id, message }，带 warn: true 的只是警告（不拦写入）：
  // unknown_type 未知 t／dup_id id 重复／bad_place 放错位置／not_in_kit Kit 编号不在目录／bad_doc 结构不对／
  // bad_prop 属性不在接口或类型不对／bad_event 动作名不在接口／no_data、no_action 不在模块目录／bad_param 参数多了或缺了／bad_ref 取值没有来源／no_page 页面不存在。
  function check(doc, ctx) {
    var out = [], ids = {}, count = 0;
    var kit = ctx && has(ctx, 'kit') ? ctx.kit : ctx;
    var bad = function (code, id, message, warn) { var o = { code: code, id: id == null ? null : id, message: message }; if (warn) o.warn = true; out.push(o) };
    var inKit = function (t) { return kit && (typeof kit.has === 'function' ? kit.has(t) : has(kit, t)) };
    if (!isObj(doc) || !isObj(doc.root)) { bad('bad_doc', null, '文档要有 root 节点'); return out }
    if (doc.homeTitle != null && (typeof doc.homeTitle !== 'string' || doc.homeTitle.length > 40)) bad('bad_doc', null, 'homeTitle（第一页的页名）要是 40 字以内的文字');
    if (doc.pages != null) {
      if (!Array.isArray(doc.pages)) bad('bad_doc', null, 'pages 要是数组');
      else if (doc.pages.length > MAX_PAGES - 1) bad('bad_doc', null, '页太多（最多 ' + MAX_PAGES + ' 页）');
      else { var pids = {}; pids[HOME] = 1;
        doc.pages.forEach(function (pg) {
          if (!isObj(pg) || typeof pg.id !== 'string' || !ID_RE.test(pg.id) || !isObj(pg.root)) { bad('bad_doc', null, '每一页要有 id（字母、数字、- 或 _）和 root'); return }
          for (var k in pg) if (has(pg, k) && ['id', 'title', 'root'].indexOf(k) < 0) bad('bad_doc', pg.id, '页只有 id、title、root 三个字段，多了 ' + k);
          if (has(pids, pg.id)) bad('dup_id', pg.id, '页编号重复：' + pg.id + (pg.id === HOME ? '（home 是第一页）' : '')); pids[pg.id] = 1;
          if (pg.title != null && (typeof pg.title !== 'string' || pg.title.length > 40)) bad('bad_doc', pg.id, '页名要是 40 字以内的文字');
        }) }
    }
    var roots = [doc.root].concat(Array.isArray(doc.pages) ? doc.pages.filter(function (pg) { return isObj(pg) && isObj(pg.root) }).map(function (pg) { return pg.root }) : []);
    roots.forEach(function (r) { (function w(n, parent, depth) {
      if (!isObj(n)) { bad('bad_doc', parent && parent.id, '子节点要是对象'); return }
      if (++count > MAX_NODES) { if (count === MAX_NODES + 1) bad('bad_doc', null, '节点太多（最多 ' + MAX_NODES + ' 个）'); return }
      if (depth > MAX_DEPTH) { bad('bad_doc', n.id, '嵌套太深（最多 ' + MAX_DEPTH + ' 层）'); return }
      for (var k in n) if (has(n, k) && ['id', 't', 'p', 'c', 'b'].indexOf(k) < 0) bad('bad_doc', n.id, '节点只有 id、t、p、c、b 五个字段，多了 ' + k);
      if (n.b != null && !isObj(n.b)) bad('bad_doc', n.id, 'b 要是对象');
      if (typeof n.id !== 'string' || !ID_RE.test(n.id)) bad('bad_doc', null, 'id 要是 1～40 位字母、数字、- 或 _');
      else if (has(ids, n.id)) bad('dup_id', n.id, 'id 重复：' + n.id);
      else ids[n.id] = 1;
      if (n.p != null && !isObj(n.p)) bad('bad_doc', n.id, 'p 要是对象');
      var t = n.t;
      if (isKit(t)) { if (!inKit(t)) bad('not_in_kit', n.id, 'Kit 编号不在目录里：' + t) }
      else if (t !== PLACEHOLDER && !has(CONT, t)) bad('unknown_type', n.id, '不认识的类型：' + String(t));
      var container = isCont(t);
      if (n.c != null && !Array.isArray(n.c)) bad('bad_doc', n.id, 'c 要是数组');
      if (!container && Array.isArray(n.c) && n.c.length) bad('bad_place', n.id, tname(t, kit) + '里不能再放东西');
      if (has(CONT, t) || t === PLACEHOLDER || isKit(t)) {
        if (!parent ? ROOT_TYPES.indexOf(t) < 0 : !accepts(doc, parent, t, n.id, true)) bad('bad_place', n.id, tname(t, kit) + (parent ? '不能放在' + tname(parent.t, kit) + '里' : '不能当最外层（最外层只能是' + ROOT_TYPES.map(function (r) { return tname(r) }).join('、') + '）'));
      }
      var kids = Array.isArray(n.c) ? n.c : [];
      Object.keys(CONT).forEach(function (mt) {   // 目录里的个数限制（max）：同一个父节点里同一档的 mt 最多 n 个
        var M = CONT[mt].max; if (!M || CONT[t] == null || CONT[mt]['in'].indexOf(t) < 0) return;
        (CONT[mt].props[M.by] || []).forEach(function (v) { if (maxCount(kids, mt, v) > M.n) bad('bad_place', n.id, '同一个' + tname(t, kit) + '的' + vname(mt, v) + tname(mt, kit) + '最多' + (M.n === 1 ? '一个' : M.n + '个')) });
      });
      var SL = has(CONT, t) && CONT[t].slots;   // 固定子栏：个数、顺序、类型都按目录
      if (SL && (kids.length !== SL.length || SL.some(function (sn, i) { return !isObj(kids[i]) || kids[i].t !== sn }))) bad('bad_place', n.id, tname(t, kit) + '里固定是' + SL.length + '个：' + SL.map(function (sn) { return tname(sn) }).join('、'));
      if (container) kids.forEach(function (c) { w(c, n, depth + 1) });
    })(r, null, 0) });
    if (ctx && has(ctx, 'kit') && !out.length) checkBind(doc, ctx, bad);
    if (doc.notes != null) {
      if (!Array.isArray(doc.notes)) bad('bad_doc', null, 'notes 要是数组');
      else {
        var nids = {};
        doc.notes.forEach(function (a) {
          if (!isObj(a) || typeof a.id !== 'string' || !ID_RE.test(a.id) || typeof a.node !== 'string' || typeof a.text !== 'string') { bad('bad_doc', null, '批注要有 id、node、text'); return }
          if (has(nids, a.id)) bad('dup_id', a.id, '批注 id 重复：' + a.id);
          nids[a.id] = 1;
        });
      }
    }
    if (doc.live != null) {
      if (!Array.isArray(doc.live)) bad('bad_doc', null, 'live 要是数组');
      else if (doc.live.length > MAX_LIVE) bad('bad_doc', null, 'live 改动太多（最多 ' + MAX_LIVE + ' 条）');
      else {
        var lids = {};
        doc.live.forEach(function (x) {
          var why = liveWhy(x);
          if (why) { bad('bad_doc', isObj(x) && typeof x.id === 'string' ? x.id : null, why); return }
          if (has(lids, x.id)) bad('dup_id', x.id, 'live 改动 id 重复：' + x.id);
          lids[x.id] = 1;
          if (x.kit != null && !(isKit(x.kit) && inKit(x.kit))) bad('not_in_kit', x.id, 'Kit 编号不在目录里：' + x.kit);
        });
      }
    }
    return out;
  }

  // ---- 绑定与接口（积木与模块接口约定 3.1～3.5）：p 对 api.props，b 对模块目录。只在结构合法时跑。
  var RESERVED = ['tiers', 'priority'];
  var B_KEYS = ['data', 'on', 'show', 'page'];
  var EVENTS = ['tap', 'change', 'submit', 'select', 'dismiss', 'delete'];
  var FMT = ['date', 'time', 'datetime', 'relative', 'count'];
  var isRef = function (v) { return isObj(v) && (has(v, '$') || has(v, 'route') || has(v, 'field') || has(v, 'now') || has(v, 'k')) };
  function apiOf(kit, t) { var k = kit && (typeof kit.get === 'function' ? kit.get(t) : kit[t]); return isObj(k) && isObj(k.api) ? k.api : null }
  function modIndex(mods) { var D = {}, A = {}; (mods && Array.isArray(mods.modules) ? mods.modules : mods ? [mods] : []).forEach(function (m) { if (!isObj(m)) return; Object.keys(m.data || {}).forEach(function (k) { D[k] = m.data[k] }); Object.keys(m.actions || {}).forEach(function (k) { A[k] = m.actions[k] }) }); return { D: D, A: A } }
  // 某一类型的字面值对不对（取值对象另查）
  function typeOk(spec, v) {
    if (isRef(v)) return true;
    switch (spec && spec.type) {
      case 'text': return typeof v === 'string' || typeof v === 'number';
      case 'icon': case 'page': return typeof v === 'string' && !!v;
      case 'enum': return Array.isArray(spec.values) && spec.values.indexOf(v) >= 0;
      case 'bool': return typeof v === 'boolean';
      case 'count': return typeof v === 'number' && Number.isInteger(v) && v >= 0;
      case 'list': return Array.isArray(v) && v.every(function (it) { return isObj(it) && Object.keys(it).every(function (k) { return !spec.item || has(spec.item, k) }) });
    }
    return true;
  }
  // 形状里能取到的字段：shape {list:{…}}／{obj:{…}}，按 pick 往下走；列表在重复的容器里就是每一项
  function fieldsOf(shape, pick, each) {
    var cur = shape;
    String(pick || '').split('.').filter(Boolean).forEach(function (k) { var f = cur && (cur.obj || cur.list); cur = f && f[k]; if (cur && !isObj(cur)) cur = null });
    if (!isObj(cur)) return null;
    if (cur.list) return each ? cur.list : null;
    return cur.obj || null;
  }
  function checkBind(doc, ctx, bad) {
    var kit = ctx.kit, M = ctx.mods ? modIndex(ctx.mods) : null, pages = Array.isArray(ctx.pages) ? ctx.pages : null;
    var all = {}; walkAll(doc, function (n) { all[n.id] = n });
    var own = pagesOf(doc).map(function (pg) { return pg.id });   // 本设计自己的各页：go 指向它们一律算有
    var REPEAT = { List: 1, Grid: 1 };
    function ref(v, scope, id, what) {
      if (Array.isArray(v)) { v.forEach(function (x) { ref(x, scope, id, what) }); return }
      if (!isObj(v)) return;
      if (has(v, '$')) {
        if (!scope) { bad('bad_ref', id, what + '取了数据字段「' + v.$ + '」，但外面没有容器绑数据'); return }
        if (v.fmt != null && FMT.indexOf(v.fmt) < 0) bad('bad_ref', id, what + '的格式只能是 ' + FMT.join('／'));
        var first = String(v.$).split('.')[0];
        if (first && scope.fields && !has(scope.fields, first)) bad('bad_ref', id, what + '取的字段「' + first + '」不在「' + scope.from + '」的形状里', true);
        return;
      }
      if (has(v, 'field')) { var f = all[v.field], fa = f && apiOf(kit, f.t); if (!f || !fa || !fa.value) bad('bad_ref', id, what + '读的输入「' + v.field + '」不是本页的输入组件'); return }
      if (has(v, 'now') && v.now !== 'date') bad('bad_ref', id, what + '的 now 只能是 date');
    }
    function action(a, scope, n, ev) {
      var at = nname(n, kit) + '的' + (EV_N[ev] || ev);
      if (!isObj(a)) { bad('bad_doc', n.id, at + '要接一个动作对象'); return }
      var keys = ['do', 'go', 'sheet', 'close', 'toast'].filter(function (k) { return has(a, k) });
      if (keys.length !== 1) { bad('bad_doc', n.id, at + '只能接一个动作（do／go／sheet／close／toast 之一）'); return }
      if (a.then != null) { if (!isObj(a.then) || has(a.then, 'do') || has(a.then, 'then')) bad('bad_doc', n.id, at + '的 then 只能是 go、sheet、close、toast 之一'); else action(a.then, scope, n, ev) }
      Object.keys(a.with || {}).forEach(function (k) { ref(a.with[k], scope, n.id, at + '的参数 ' + k) });
      if (has(a, 'toast')) ref(a.toast, scope, n.id, at);
      if (has(a, 'sheet') && !(all[a.sheet] && all[a.sheet].t === 'Sheet')) bad('bad_ref', n.id, at + '要弹的面板「' + a.sheet + '」不在本页');
      if (has(a, 'go')) { if (typeof a.go !== 'string' || !a.go) bad('bad_doc', n.id, at + '的 go 要写页面编号'); else if (own.indexOf(a.go) < 0 && (!pages || pages.indexOf(a.go) < 0)) bad('no_page', n.id, at + '要去的页面「' + a.go + '」不存在', !pages || !pages.length) }
      if (has(a, 'do') && M) {
        var spec = M.A[a.do];
        if (!spec) { bad('no_action', n.id, at + '接的动作「' + a.do + '」不在模块目录'); return }
        var ps = spec.params || {}, w = a.with || {};
        Object.keys(w).forEach(function (k) { if (!has(ps, k)) bad('bad_param', n.id, at + '多给了参数 ' + k + '（「' + a.do + '」没有这个参数）') });
        Object.keys(ps).forEach(function (k) { if (ps[k] && ps[k].required && !has(w, k)) bad('bad_param', n.id, at + '缺参数 ' + k + '（「' + a.do + '」要它）') });
      }
    }
    function w(n, scope) {
      var b = n.b, api = isKit(n.t) ? apiOf(kit, n.t) : null, p = isObj(n.p) ? n.p : {};
      if (isKit(n.t)) {
        if (!api) { if (Object.keys(p).length || b) bad('bad_prop', n.id, nname(n, kit) + '这块积木还没有接口，属性和接线先不校验', true) }
        else Object.keys(p).forEach(function (k) {
          if (RESERVED.indexOf(k) >= 0) return;
          var spec = api.props && api.props[k];
          if (!spec) bad('bad_prop', n.id, nname(n, kit) + '没有属性 ' + k);
          else if (!typeOk(spec, p[k])) bad('bad_prop', n.id, nname(n, kit) + '的 ' + k + ' 类型不对（要 ' + spec.type + (spec.values ? '：' + spec.values.join('／') : '') + '）');
        });
      }
      Object.keys(p).forEach(function (k) { ref(p[k], scope, n.id, nname(n, kit) + '的 ' + k) });
      var inner = scope;
      if (b) {
        Object.keys(b).forEach(function (k) { if (B_KEYS.indexOf(k) < 0) bad('bad_doc', n.id, 'b 只有 data、on、show、page，多了 ' + k) });
        if (b.data != null) {
          if (!isObj(b.data) || typeof b.data.from !== 'string') bad('bad_doc', n.id, 'b.data 要写 from（数据名）');
          else {
            Object.keys(b.data.with || {}).forEach(function (k) { ref(b.data.with[k], scope, n.id, '数据「' + b.data.from + '」的参数 ' + k) });
            var ds = M && M.D[b.data.from];
            if (M && !ds) bad('no_data', n.id, '数据「' + b.data.from + '」不在模块目录');
            if (ds) Object.keys(b.data.with || {}).forEach(function (k) { if (!has(ds.params || {}, k)) bad('bad_param', n.id, '数据「' + b.data.from + '」没有参数 ' + k) });
            inner = { from: b.data.from, fields: ds && ds.shape ? fieldsOf(ds.shape, b.data.pick, !!REPEAT[n.t]) : null };
          }
        }
        if (b.on != null) {
          if (!isObj(b.on)) bad('bad_doc', n.id, 'b.on 要是对象');
          else Object.keys(b.on).forEach(function (ev) {
            if (EVENTS.indexOf(ev) < 0 || (api && (api.events || []).indexOf(ev) < 0)) bad('bad_event', n.id, nname(n, kit) + '不会发出' + (EV_N[ev] || ev) + '（' + ev + '）' + (api ? '，只有 ' + ((api.events || []).map(function (x) { return (EV_N[x] || x) + '（' + x + '）' }).join('／') || '无') : ''));
            else action(b.on[ev], inner, n, ev);
          });
        }
        if (b.show != null) ref(b.show, scope, n.id, nname(n, kit) + '的显示条件');
        if (b.page != null) { if (n.t !== 'Tab') bad('bad_doc', n.id, 'b.page 只用在标签页上'); else if (!pages || pages.indexOf(b.page) < 0) bad('no_page', n.id, '标签页要打开的页面「' + b.page + '」不存在', !pages || !pages.length) }
      }
      (Array.isArray(n.c) ? n.c : []).forEach(function (c) { w(c, inner) });
    }
    pagesOf(doc).forEach(function (pg) { if (isObj(pg.root)) w(pg.root, null) });
  }

  // live 段一条的形状问题（空串 = 没问题）；kit 认不认由 check 管。
  function liveWhy(x) {
    if (!isObj(x)) return 'live 改动要是对象';
    for (var k in x) if (has(x, k) && LIVE_KEYS.indexOf(k) < 0) return 'live 改动只有 id、op、target、value、kit 五个字段，多了 ' + k;
    if (typeof x.id !== 'string' || !ID_RE.test(x.id)) return 'live 改动的 id 要是 1～40 位字母、数字、- 或 _';
    if (LIVE_OPS.indexOf(x.op) < 0) return 'live 改动的 op 只能是 ' + LIVE_OPS.join('／');
    if (!isObj(x.target) || typeof x.target.selector !== 'string' || !x.target.selector || x.target.selector.length > MAX_SEL) return 'live 改动要有 target.selector（1～' + MAX_SEL + ' 字）';
    for (var t in x.target) if (has(x.target, t) && t !== 'selector' && t !== 'text') return 'live 改动的 target 只有 selector、text';
    if (x.target.text != null && (typeof x.target.text !== 'string' || x.target.text.length > MAX_VAL)) return 'live 改动的 target.text 要是字符串';
    if (x.value !== undefined && JSON.stringify(x.value).length > MAX_VAL) return 'live 改动的 value 太长';
    if (x.kit != null && typeof x.kit !== 'string') return 'live 改动的 kit 要是 Kit 编号';
    if ((x.op === 'kit' || x.op === 'swap') && !x.kit) return 'live 改动 ' + x.op + ' 要带 kit 编号';
    return '';
  }

  // 把改动清单按 id 套到 doc 上（就地改）。返回套不上的那些（原样）。不验合法性，套完由调用方 check。
  function apply(doc, ops) {
    var failed = [];
    (ops || []).forEach(function (o) {
      var n, p, q;
      if (!isObj(o) || OPS.indexOf(o.op) < 0) return failed.push(o);
      if (o.op === 'page.add') { var pg = o.page; if (!isObj(pg) || typeof pg.id !== 'string' || !ID_RE.test(pg.id) || pg.id === HOME || !isObj(pg.root) || pageOf(doc, pg.id)) return failed.push(o);
        var clash = false; walk(pg.root, function (x) { if (isObj(x) && find(doc, x.id)) clash = true }); if (clash) return failed.push(o);
        doc.pages = Array.isArray(doc.pages) ? doc.pages : []; var np = { id: pg.id, title: typeof pg.title === 'string' && pg.title ? pg.title : pg.id, root: clone(pg.root) };
        doc.pages.splice(o.index == null ? doc.pages.length : Math.min(Math.max(0, +o.index || 0), doc.pages.length), 0, np); return }
      if (o.op === 'page.remove') { if (o.id === HOME || !pageOf(doc, o.id)) return failed.push(o); doc.pages = doc.pages.filter(function (x) { return !isObj(x) || x.id !== o.id });
        if (!doc.pages.length) delete doc.pages; return }
      if (o.op === 'page.set') { var tp = pageOf(doc, o.id); if (!tp || o.key !== 'title' || (o.to != null && typeof o.to !== 'string')) return failed.push(o);
        if (o.id === HOME) { if (o.to) doc.homeTitle = o.to; else delete doc.homeTitle } else doc.pages.forEach(function (x) { if (isObj(x) && x.id === o.id) x.title = o.to || x.id }); return }
      if (o.op === 'root') { var rp = pageOf(doc, o.page || HOME); if (!rp || !isObj(o.node) || typeof o.node.id !== 'string') return failed.push(o);
        var ids = {}; walk(rp.root, function (x) { ids[x.id] = 1 }); var dup = false; walk(o.node, function (x) { if (isObj(x) && !ids[x.id] && find(doc, x.id)) dup = true }); if (dup) return failed.push(o);
        if (rp.id === HOME) doc.root = clone(o.node); else doc.pages.forEach(function (x) { if (isObj(x) && x.id === rp.id) x.root = clone(o.node) }); return }
      if (o.op === 'remove') { p = parentOf(doc, o.id); if (p) p.c = p.c.filter(function (c) { return c.id !== o.id }); else if (find(doc, o.id)) return failed.push(o); return }
      if (o.op === 'add') { p = isObj(o.to) && find(doc, o.to.parent); if (!p || !isCont(p.t) || !isObj(o.node) || o.node.id !== o.id || find(doc, o.id)) return failed.push(o);
        if (has(CONT, o.node.t) && CONT[o.node.t].max && (CONT[o.node.t]['in'].indexOf(p.t) < 0 || occupied(p, placeOf(o.node), null, o.node.t))) return failed.push(o); p.c = p.c || []; p.c.splice(Math.min(Math.max(0, +o.to.index || 0), p.c.length), 0, clone(o.node)); return }
      if (o.op === 'move') { n = find(doc, o.id); p = isObj(o.to) && find(doc, o.to.parent); q = parentOf(doc, o.id); if (!n || !p || !isCont(p.t) || !q || inside(n, p.id)) return failed.push(o);
        if (has(CONT, n.t) && CONT[n.t].max && maxWhy(doc, p, n.t, n.id)) return failed.push(o); q.c = q.c.filter(function (c) { return c.id !== o.id }); p.c = p.c || []; p.c.splice(Math.min(Math.max(0, +o.to.index || 0), p.c.length), 0, n); return }
      if (o.op === 'set') { n = find(doc, o.id); if (!n || typeof o.key !== 'string' || !o.key) return failed.push(o); if (o.key === 't') { if (typeof o.to !== 'string' || !o.to) return failed.push(o); n.t = o.to; return }   // 换一种组件（key 't'）
        if (o.in === 'b') { if (B_KEYS.indexOf(o.key) < 0) return failed.push(o); n.b = isObj(n.b) ? n.b : {}; if (o.to == null) delete n.b[o.key]; else n.b[o.key] = clone(o.to); if (!Object.keys(n.b).length) delete n.b; return }   // 接线（3.6）
        if (o.in != null && o.in !== 'p') return failed.push(o);
        if (has(CONT, n.t) && CONT[n.t].max && o.key === CONT[n.t].max.by && placeReason(doc, n.id, o.to)) return failed.push(o);
        n.p = isObj(n.p) ? n.p : {}; if (o.to == null) delete n.p[o.key]; else n.p[o.key] = o.to; return }
      // replace：就地换组件，保留 id 和位置。{op:'replace', id, to:'<类型>', p?:{…}（给了就整份换掉属性）, from?}
      if (o.op === 'replace') { n = find(doc, o.id); if (!n || typeof o.to !== 'string' || !o.to || (o.p != null && !isObj(o.p))) return failed.push(o);
        n.t = o.to; if (o.p != null) n.p = clone(o.p); return }
      // live.add：{op:'live.add', item:{id, op, target, value, kit}}，同 id 已有就换成这条；live.remove：{op:'live.remove', id}
      if (o.op === 'live.add') { if (!isObj(o.item) || liveWhy(o.item)) return failed.push(o);
        doc.live = Array.isArray(doc.live) ? doc.live : [];
        var at = -1; doc.live.forEach(function (x, j) { if (isObj(x) && x.id === o.item.id) at = j });
        if (at >= 0) doc.live[at] = clone(o.item); else doc.live.push(clone(o.item)); return }
      if (o.op === 'live.remove') { var before = Array.isArray(doc.live) ? doc.live.length : 0;
        doc.live = (doc.live || []).filter(function (x) { return !isObj(x) || x.id !== o.id }); if (doc.live.length === before) return failed.push(o); return }
      if (o.op === 'note') {
        if (typeof o.node !== 'string' || !find(doc, o.node) || typeof o.text !== 'string') return failed.push(o);
        doc.notes = Array.isArray(doc.notes) ? doc.notes : [];
        var id = typeof o.id === 'string' && ID_RE.test(o.id) ? o.id : 'a' + (doc.notes.length + 1) + Math.random().toString(36).slice(2, 7);
        if (!doc.notes.some(function (x) { return x.id === id })) doc.notes.push({ id: id, node: o.node, text: o.text, by: o.by === 'agent' ? 'agent' : 'owner', done: false });
      }
    });
    return failed;
  }

  // 一条改动写得对不对：字段缺了或写错了，说缺哪个、应该是什么；字段齐了但对不上文档（节点不在等）也说清哪个节点。空串 = 没发现问题。
  // doc 是这条改动要套上去的那一版（前面的改动已经套上）。
  function opWhy(o, doc) {
    if (!isObj(o)) return '应为对象，例：{"op":"set","id":"n3","key":"text","to":"新文字"}';
    if (OPS.indexOf(o.op) < 0) return '缺字段 op 或写错了：字段 op 应为 ' + OPS.join('／') + ' 之一';
    var str = function (k) { return typeof o[k] === 'string' && o[k] ? '' : (has(o, k) ? '字段 ' + k + ' 应为非空字符串' : '缺字段 ' + k) };
    var pos = function (k) { var t = o[k]; if (!has(o, k)) return '缺字段 ' + k; return isObj(t) && typeof t.parent === 'string' && t.parent && isFinite(+t.index) && t.index !== '' && t.index !== null ? '' : '字段 ' + k + ' 应为 {"parent":"父节点 id","index":位置数字}（不是节点 id 字符串）' };
    var bad = '', need = function (r) { if (!bad && r) bad = r };
    var op = o.op;
    if (op === 'set') { need(str('id')); need(str('key')); need(has(o, 'to') ? '' : '缺字段 to（新值；写 null 表示去掉这个属性）') }
    else if (op === 'move') { need(str('id')); need(pos('to')) }
    else if (op === 'add') { need(str('id')); need(pos('to')); need(!has(o, 'node') ? '缺字段 node' : !isObj(o.node) || typeof o.node.id !== 'string' || typeof o.node.t !== 'string' ? '字段 node 应为 {"id","t","p"}（t 是类型，p 是属性）' : o.node.id !== o.id ? '字段 node.id 要和 id 一样' : '') }
    else if (op === 'replace') { need(str('id')); need(str('to')); need(o.p != null && !isObj(o.p) ? '字段 p 应为对象' : '') }
    else if (op === 'remove') need(str('id'));
    else if (op === 'note') { need(str('node')); need(str('text')) }
    else if (op === 'live.add') need(!has(o, 'item') ? '缺字段 item' : !isObj(o.item) ? '字段 item 应为对象' : liveWhy(o.item));
    else if (op === 'live.remove') need(str('id'));
    else if (op === 'page.add') need(!has(o, 'page') ? '缺字段 page' : !isObj(o.page) || typeof o.page.id !== 'string' || !isObj(o.page.root) ? '字段 page 应为 {"id":"页编号","title":"页名","root":{整页的树}}' : o.page.id === HOME ? 'home 是第一页的编号，新页换一个' : '');
    else if (op === 'page.remove') { need(str('id')); need(o.id === HOME ? '第一页（home）不能删' : '') }
    else if (op === 'page.set') { need(str('id')); need(o.key !== 'title' ? '字段 key 只能是 title（页名）' : '') }
    else if (op === 'root') need(!has(o, 'node') ? '缺字段 node（整页的新骨架）' : !isObj(o.node) || typeof o.node.id !== 'string' || typeof o.node.t !== 'string' ? '字段 node 应为 {"id","t","c"}（整页最外层）' : '');
    if (bad) return bad;
    if (!doc) return '';
    var miss = function (id, f) { return '节点 ' + id + ' 不在文档里' + (f ? '（字段 ' + f + '）' : '') };
    if (op === 'set' || op === 'remove' || op === 'replace') { if (!find(doc, o.id)) return miss(o.id, 'id') }
    else if (op === 'move') { if (!find(doc, o.id)) return miss(o.id, 'id'); if (!find(doc, o.to.parent)) return miss(o.to.parent, 'to.parent') }
    else if (op === 'add') { if (find(doc, o.id)) return '字段 id 已经有这个节点了，换一个新的'; if (!find(doc, o.to.parent)) return miss(o.to.parent, 'to.parent') }
    else if (op === 'note') { if (!find(doc, o.node)) return miss(o.node, 'node') }
    else if (op === 'page.add') { if (pageOf(doc, o.page.id)) return '页编号 ' + o.page.id + ' 已经有了，换一个' }
    else if (op === 'page.remove' || op === 'page.set') { if (!pageOf(doc, o.id)) return '没有编号为 ' + o.id + ' 的页' }
    else if (op === 'root') { if (!pageOf(doc, o.page || HOME)) return '没有编号为 ' + o.page + ' 的页（字段 page）' }
    return '';
  }

  // 改动清单的人话（「把『筛选』胶囊从 顶部工具栏 移到 第二排 第 3 个」那种）。a = 改之前那一版，b = 改之后；kit 给 Kit 组件的中文名。
  function tname(t, kit) {
    if (has(CONT, t)) return CONT[t].n;
    if (t === PLACEHOLDER) return '占位块';
    var k = kit && (typeof kit.get === 'function' ? kit.get(t) : kit[t]);
    if (isObj(k)) k = k.name;
    return typeof k === 'string' && k ? k : String(t);
  }
  function nname(n, kit) { var s = n.p && (n.p.text || n.p.title); if (isObj(s)) s = has(s, '$') ? '‹' + s.$ + '›' : has(s, 'k') ? s.k : ''; return (s ? '「' + s + '」' : '') + tname(n.t, kit) }
  function pathName(doc, pid, kit) { if (!doc) return ''; var M = index(doc), a = []; while (pid && M[pid]) { a.unshift(nname(M[pid].n, kit)); pid = M[pid].p } return a.slice(-3).join(' › ') }
  // ---- 给人看的词：改动清单、属性栏共用，程序词一律换成中文（T-156 返工三 b） ----
  var PN = { text: '文字', sub: '副文字', title: '标题', placeholder: '占位文字', value: '当前值', items: '各项', percent: '进度', count: '数量', on: '开关', icon: '图标', style: '样式', role: '作用', kind: '种类', accessory: '行尾', size: '大小', from: '谁说的', confirm: '确认钮', cancel: '取消钮', level: '级别', device: '设备', agent: 'agent 改', handles: '把手', slash: '斜杠命令', hidden: '显示状态', place: '位置' };
  var VALZ = { prominent: '突出', normal: '普通', primary: '主要', destructive: '危险', regular: '常规', small: '小', me: '我', other: '对方', error: '错误', warn: '警告', none: '无', check: '勾', chevron: '箭头', line: '单行', multiline: '多行', secret: '密码', iphone: 'iPhone', ipad: 'iPad', duo: 'Duo', mac: '电脑' };
  var ICON_N = { plus: '加号', search: '搜索', filter: '筛选', 'arrow-up-down': '排序', share: '分享', heart: '爱心', star: '星标', ellipsis: '更多（三点）', settings: '设置', bell: '铃铛', 'message-circle': '对话气泡', mic: '麦克风', image: '图片', film: '影片', folder: '文件夹', calendar: '日历', clock: '时钟', users: '多人', pencil: '铅笔', 'trash-2': '垃圾桶', pin: '图钉', tag: '标签', globe: '地球', map: '地图', 'refresh-cw': '刷新', x: '关闭', check: '勾', 'chevron-left': '向左箭头', 'chevron-right': '向右箭头', list: '列表', 'layout-grid': '网格', send: '发送', 'archive-restore': '放回', lock: '锁', camera: '相机', house: '主页', trash: '垃圾桶', info: '信息', download: '下载', upload: '上传', copy: '复制', eye: '眼睛', 'eye-off': '隐藏', bookmark: '书签', link: '链接', play: '播放', pause: '暂停', sun: '太阳', moon: '月亮', user: '单人', home: '主页', inbox: '收件箱', bdg: '徽章' };
  // 一个属性值给人看的样子（不带引号）；t 是这个节点的类型（同一个词在容器和组件上意思不同：plain＝容器的「占满一行」，组件的「普通」）
  function valName(key, v, t) {
    if (key === 'hidden') return String(v) === 'true' ? '隐藏' : '显示';
    if (v == null || v === '') return '（空）';
    var s = String(v);
    if (key === 'icon') return has(ICON_N, s) ? ICON_N[s] : s;
    if (s === 'plain') return t && has(CONT, t) ? '占满一行' : '普通';
    if (has(LBL, key + ':' + s)) return LBL[key + ':' + s];
    if (has(VALZ, s)) return VALZ[s];
    return has(LBL, s) ? LBL[s] : s;
  }
  function val(key, v, t) { return (v == null || v === '') && key !== 'hidden' ? '（空）' : '「' + valName(key, v, t) + '」' }
  // 改动清单的一项：{kind: 新增｜删除｜挪动｜改, name 对象中文名, from, to}，人看的 text 由它生成（agent 拿结构，页面和对话显示 text）
  function opItem(o, a, b, kit) {
    if (!isObj(o)) return { kind: '改', name: '', from: '', to: '', text: String(o) };
    var nb = b && o.id && find(b, o.id), na = a && o.id && find(a, o.id);
    var known = nb || na || (isObj(o.node) ? o.node : o.was && o.was.t ? { t: o.was.t, p: {} } : null);
    var nm = known ? nname(known, kit) : '节点 ' + o.id;
    var pos = function (doc, x) { return isObj(x) ? (pathName(doc, x.parent, kit) || '最外层') + ' 第 ' + ((+x.index || 0) + 1) + ' 个' : '?' };
    var other = function (text) { return { kind: '改', name: nm, from: '', to: '', text: text } };
    var it;
    if (o.op === 'move') { it = { kind: '挪动', name: nm, from: pos(a, o.from), to: pos(b, o.to) }; it.text = '挪动：' + nm + '，从 ' + it.from + ' → ' + it.to; return it }
    if (o.op === 'add' && isObj(o.node)) {
      it = { kind: '新增', name: o.node.t === PLACEHOLDER ? '占位块「' + ((o.node.p && o.node.p.text) || '还没写说明') + '」' : nname(o.node, kit), from: '', to: pos(b, o.to) };
      it.text = '新增：' + it.name + (o.node.c && o.node.c.length ? '（里面带 ' + o.node.c.length + ' 项）' : '') + '，放在 ' + it.to; return it
    }
    if (o.op === 'remove') {
      var gone = na ? (function () { var s = {}; walk(na, function (x) { s[x.id] = 1 }); return ((a && a.notes) || []).filter(function (x) { return s[x.node] && !x.done }).length })() : 0;
      it = { kind: '删除', name: (o.was && o.was.name) || nm, from: (o.was && o.was.path) || pathName(a, o.was && o.was.parent, kit) || '最外层', to: '' };
      it.text = '删除：' + it.name + '（原在 ' + it.from + '）' + (gone ? '，上面 ' + gone + ' 条批注一起删了' : ''); return it
    }
    if (o.op === 'replace') return other('换：' + nm + '，' + (o.from ? '原来是' + tname(o.from, kit) + '，' : '') + '换成' + tname(o.to, kit));
    if (o.op === 'live.add' && isObj(o.item)) return other('真界面上改：' + ({ text: '改字', del: '删掉', move: '挪位置', kit: '换成素材库组件', swap: '换组件' }[o.item.op] || o.item.op) + (o.item.target && o.item.target.text ? '「' + o.item.target.text + '」' : '') + (typeof o.item.value === 'string' && o.item.op === 'text' ? ' → 「' + o.item.value + '」' : '') + (o.item.kit ? '（' + tname(o.item.kit, kit) + '）' : ''));
    if (o.op === 'live.remove') return other('撤回真界面上的一处改动（' + o.id + '）');
    if (o.op === 'set' && o.key === 't') return other('换：' + nm + '，原来是' + tname(o.from, kit) + '，换成' + tname(o.to, kit));
    if (o.op === 'set' && o.in === 'b' && o.key === 'show' && (o.to === false || o.to == null)) {   // 隐藏／显示：改的是显示状态，不是接线
      it = { kind: '改', name: nm, what: '显示状态', from: o.to === false ? '「显示」' : '「隐藏」', to: o.to === false ? '「隐藏」' : '「显示」' };
      it.text = '改：' + nm + ' 的显示状态：' + it.from + ' → ' + it.to; return it
    }
    if (o.op === 'set' && o.in === 'b') return other(wireText(nm, o.key, o.to, kit));
    if (o.op === 'set' && known && has(CONT, known.t) && CONT[known.t].max && o.key === CONT[known.t].max.by) {   // 带个数限制的档位（工具栏的顶部／底部）换了＝挪动，不是别的
      var mdef = CONT[known.t].defs[o.key];
      it = { kind: '挪动', name: nm, from: valName(o.key, o.from == null ? mdef : o.from), to: valName(o.key, o.to == null ? mdef : o.to) };
      it.text = '挪动：' + nm + '，从 ' + it.from + ' → ' + it.to; return it
    }
    if (o.op === 'set') {
      var tt = known && known.t, what = PN[o.key] || LBL[o.key] || o.key;
      it = { kind: '改', name: nm, what: what, from: val(o.key, isObj(o.from) ? '（接数据）' : o.from, tt), to: val(o.key, isObj(o.to) ? '（接数据）' : o.to, tt) };
      it.text = '改：' + nm + ' 的' + what + '：' + it.from + ' → ' + it.to; return it
    }
    var pgName = function (id) { var pg = (b && pageOf(b, id)) || (a && pageOf(a, id)); return '「' + (pg ? pg.title : id) + '」' };
    if (o.op === 'page.add' && isObj(o.page)) return { kind: '新增', name: '一页「' + (o.page.title || o.page.id) + '」', from: '', to: '', text: '新增一页：「' + (o.page.title || o.page.id) + '」（' + tname(o.page.root && o.page.root.t, kit) + '）' };
    if (o.op === 'page.remove') { var gp = a && pageOf(a, o.id); return { kind: '删除', name: '一页「' + (gp ? gp.title : o.id) + '」', from: '', to: '', text: '删除一页：「' + (gp ? gp.title : o.id) + '」' } }
    if (o.op === 'page.set') return { kind: '改', name: pgName(o.id), what: '页名', from: val('title', o.from), to: val('title', o.to), text: '改：页' + pgName(o.id) + ' 的页名：' + val('title', o.from) + ' → ' + val('title', o.to) };
    if (o.op === 'root') { var op0 = a && pageOf(a, o.page || HOME); return other('换页面骨架：' + pgName(o.page || HOME) + '，' + (op0 && op0.root ? '原来是' + tname(op0.root.t, kit) + '，' : '') + '换成' + tname(o.node && o.node.t, kit)) }
    if (o.op === 'note') { var n = (b && find(b, o.node)) || (a && find(a, o.node)); return other('批注：' + (n ? nname(n, kit) : o.node) + '：「' + o.text + '」') }
    return other(String(o.op));
  }
  function opText(o, a, b, kit) { return opItem(o, a, b, kit).text }


  // 接线的人话（3.6）：「把『外观』这一行的点按接到：board.ideas.restore」
  var EV_N = { tap: '点按', change: '改值', submit: '提交', select: '选中', dismiss: '关闭', delete: '删除' };
  function actText(a) { if (!isObj(a)) return '（空）'; return a.do ? a.do : a.go ? '打开页面「' + a.go + '」' : a.sheet ? '弹出面板「' + a.sheet + '」' : a.close ? '关闭' : has(a, 'toast') ? '提示一句' : '（空）' }
  function wireText(nm, key, to, kit) {
    if (to == null) return '接线：去掉' + nm + '的' + ({ data: '数据', on: '动作', show: '显示条件', page: '页面' }[key] || key);
    if (key === 'on') return Object.keys(to).map(function (ev) { return '接线：把' + nm + '的' + (EV_N[ev] || ev) + '接到：' + actText(to[ev]) + (to[ev] && to[ev].then ? '，之后' + actText(to[ev].then) : '') }).join('；') || '接线：' + nm + '不接动作';
    if (key === 'data') return '接线：' + nm + '的数据来自「' + (to.from || '?') + '」' + (to.pick ? '的 ' + to.pick : '');
    if (key === 'show') return '接线：' + nm + (to === false ? '先不显示' : '按条件显示');
    if (key === 'page') return '接线：' + nm + '打开页面「' + to + '」';
    return '接线：' + nm + ' 的 ' + key;
  }

  // 导出 SwiftUI 结构草稿：保留堆叠参数，其余 Kit 视图用有标记的占位件。
  // 水平排布：.leading/.center/.trailing → frame(maxWidth: .infinity, alignment:)；spaceBetween → 子节点之间插 Spacer()，同样撑满宽度。
  // 垂直排布：.top/.center/.bottom → frame(maxHeight: .infinity, alignment:)。没写 justify 的旧文档不加 frame（保持原样居中）。
  var SP = { s: 8, m: 12, l: 20 };
  var H_AL = { leading: '.leading', center: '.center', trailing: '.trailing', spaceBetween: '.center' };
  var V_AL = { top: '.top', center: '.center', bottom: '.bottom' };
  function toSwift(doc, kit) {
    var out = [];
    function line(d, s) { out.push(new Array(d + 1).join('    ') + s) }
    function comment(s) { return String(s).replace(/[\r\n\u2028\u2029]/g, ' ') }
    function body(kids, d) { if (!kids.length) line(d, 'EmptyView()'); else kids.forEach(function (c) { w(c, d) }) }
    function w(n, d) {
      var p = n.p || {}, t = n.t, kids = Array.isArray(n.c) ? n.c : [];
      if (t === 'Spacer') return line(d, 'Spacer()');
      if (!isCont(t)) return line(d, 'Text("…") // ' + comment(nname(n, kit)) + (isKit(t) ? ' (' + comment(t) + ')' : ''));
      var args = [], tail = '';
      if (t === 'VStack' || t === 'HStack') {
        if (t === 'VStack' && p.align) args.push('alignment: ' + { leading: '.leading', center: '.center', trailing: '.trailing' }[p.align]);
        if (t === 'HStack' && p.align) args.push('alignment: ' + { top: '.top', center: '.center', bottom: '.bottom' }[p.align]);
        args = args.filter(function (a) { return !/undefined$/.test(a) });
        if (p.spacing && has(SP, p.spacing)) args.push('spacing: ' + SP[p.spacing]);
        var j = p.justify;
        if (t === 'HStack' && has(H_AL, j)) tail = '.frame(maxWidth: .infinity, alignment: ' + H_AL[j] + ')';
        if (t === 'VStack' && has(V_AL, j)) tail = '.frame(maxHeight: .infinity, alignment: ' + V_AL[j] + ')';
        line(d, t + (args.length ? '(' + args.join(', ') + ')' : '') + ' {');
        if (!kids.length) body(kids, d + 1);
        else kids.forEach(function (c, i) { if (t === 'HStack' && j === 'spaceBetween' && i) line(d + 1, 'Spacer()'); w(c, d + 1) });
        line(d, '}' + (t === 'VStack' && p.pad === 'm' ? '.padding(16)' : '') + tail);
        return;
      }
      if (t === 'NavigationSplitView') {
        line(d, 'NavigationSplitView {'); body(kids[0] && kids[0].c || [], d + 1);
        line(d, '} detail: {'); body(kids[1] && kids[1].c || [], d + 1); return line(d, '}');
      }
      var container = { NavigationStack: 'NavigationStack', TabView: 'TabView', ZStack: 'ZStack', List: 'List', Grid: 'Grid', ScrollView: 'ScrollView(.' + (p.axis === 'horizontal' ? 'horizontal' : 'vertical') + ')' }[t];
      line(d, container ? container + ' {' : 'Group { // ' + CONT[t].swift);
      body(kids, d + 1);
      line(d, '}');
    }
    if (doc && isObj(doc.root)) w(doc.root, 0);
    return out.join('\n') + '\n';
  }

  return { CONT: CONT, PLACEHOLDER: PLACEHOLDER, ROOT_TYPES: ROOT_TYPES, OPS: OPS, HOME: HOME, pagesOf: pagesOf, pageOf: pageOf, pageRoot: pageRoot, pageIdOf: pageIdOf, isPageRoot: isPageRoot, walkAll: walkAll, LIVE_OPS: LIVE_OPS, liveWhy: liveWhy, LBL: LBL, isCont: isCont, isKit: isKit,
    setCatalog: setCatalog, freeValue: freeValue, maxWhy: maxWhy, index: index, find: find, parentOf: parentOf, inside: inside, accepts: accepts, why: why, freePlace: freePlace, placeOf: placeOf, placeReason: placeReason, opWhy: opWhy, toSwift: toSwift, check: check, apply: apply, tname: tname, nname: nname, pathName: pathName, opText: opText, opItem: opItem, valName: valName, PN: PN, ICON_N: ICON_N, VALZ: VALZ, clone: clone };
});
