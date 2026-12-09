/* T-156 原型设计器第二期：方案页（提交即出方案，要／不要就在设计器里点）。
   数据来自服务端 GET /api/collab/adv/:id/doc/plan（wire.js 取、推 collab.adv.plan 时重取），这里只画和接点按：
   - 每一档有变化就一块 ui.before-after（改前｜改后并排，改动处已在图上圈出），配 ui.dynamic-button 的「不要」「要」；不要可写一句原因；
   - 组件清单（只含素材库编号）、验收条目（ui.check-circle，可勾）；
   - 全部点完＝定案（服务端写回设计文档，看板上那张方案卡同时变成已回）；定案后显示各档定案图。
   画在画面区里（顶栏「方案」钮切换，跟「对照」一样是看画面的另一种方式），不另开页面。 */
(function () {
'use strict';
var DZ = window.DZ; if (!DZ) return;
var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] }) };
var ic = function (n) { return (window.IC && IC[n]) || '' };
var dark = function () { try { return typeof isDark === 'function' ? !!isDark() : matchMedia('(prefers-color-scheme: dark)').matches } catch (_) { return false } };
var img = function (id) { return id ? '/api/collab/files/' + encodeURIComponent(id) : '' };
var TN = { narrow: '窄档', medium: '中档', wide: '宽档', short: '矮档', rail: '竖轴（右侧竖排按钮栏）' };
DZ.plan = null; DZ.planOpen = false; DZ.planOlder = []; DZ.planView = null;   /* planView＝正在回看的旧一版的 n（null＝最新一版） */
DZ.io.pick = DZ.io.pick || function () {}; DZ.io.accept = DZ.io.accept || function () {}; DZ.io.retry = DZ.io.retry || function () {};

function stateLine(p) {
  if (p.state === 'building') return '正在按五档、亮暗出改前改后图…';
  if (p.state === 'failed') return '这一版没出成';
  if (p.state === 'nochange') return '各档画面都没有变化';
  if (p.state === 'decided') return '已定案 · ' + (p.via === 'board' ? '在看板上点的' : '在设计器里点的') + (p.decidedAt ? ' · ' + new Date(p.decidedAt).toTimeString().slice(0, 5) : '');
  if (p.state === 'returned') return '已退回 · ' + (p.returned && p.returned.text ? '「' + p.returned.text + '」' : '');
  if (p.old && p.state === 'ready') return '已被新一版取代 · 只能回看';
  var left = p.items.filter(function (i) { return typeof p.picks[i.key] !== 'boolean' }).length;
  return left ? '还有 ' + left + ' 张没点 · 全部点完就定案' : '正在定案…';
}
/* 一档一块：改前｜改后并排（ui.before-after），配「不要」「要」（ui.dynamic-button） */
function item(p, it, i) {
  var th = dark() && it.images.dark ? 'dark' : it.images.light ? 'light' : 'dark', im = it.images[th] || {}, pk = p.picks[it.key], open = p.state === 'ready' && !p.old;
  var side = function (k, lab) { return '<figure class="dq-ba-side is-' + k + '"><figcaption>' + lab + '</figcaption><div class="dq-ba-img">' + (im[k] ? '<img alt="' + esc(it.name + lab) + '" src="' + img(im[k]) + '" loading="lazy">' : '<span class="dz-h">' + (k === 'before' ? '第一次提交，没有上一版' : '') + '</span>') + '</div></figure>' };
  var btn = function (v, lab, icn, pri) { return dqBtn({ icon: ic(icn), label: lab, priority: v ? 2 : 1, primary: pri && pk === v, expanded: 'always', attrs: 'aria-pressed="' + (pk === v) + '" data-dzpk="' + esc(it.key) + ':' + (v ? 1 : 0) + '"' + (open ? '' : ' disabled') }) };
  var why = pk === false ? (open ? '<label class="dq-insp-row dz-tx dz-planr"><span>不要的原因</span><input type="text" data-dzpr="' + esc(it.key) + '" value="' + esc(p.reasons[it.key] || '') + '" placeholder="可不写" maxlength="200" aria-label="不要的原因"></label>' : (p.reasons[it.key] ? '<p class="dz-h">不要的原因：' + esc(p.reasons[it.key]) + '</p>' : '')) : '';
  return '<article class="dq-ba" data-kit="ui.before-after" aria-label="方案 ' + (i + 1) + '：' + esc(it.name) + '"><header class="dq-ba-hd"><b>' + (i + 1) + ' · ' + esc(it.name) + '</b><small>' + esc(it.dims) + ' · ' + (th === 'dark' ? '暗色' : '亮色') + ' · 改动处已圈出</small></header>' +
    '<div class="dq-ba-pair">' + side('before', '改前') + side('after', '改后') + '</div>' + why +
    '<footer class="dq-ba-ft"><div class="dqbg end">' + btn(false, '不要', 'x', false) + btn(true, '要', 'chk', true) + '</div></footer></article>';
}
function finals(p) {
  var th = dark() ? 'dark' : 'light', L = (p.pack && p.pack.shots || []).filter(function (s) { return s.theme === th });
  if (!L.length) return '';
  return '<h4 class="dq-insp-lab">各档定案图（' + (th === 'dark' ? '暗色' : '亮色') + '）</h4><div class="dz-planfin">' + L.map(function (s) {
    return '<article class="dq-ba" data-kit="ui.before-after" aria-label="' + esc(TN[s.tier]) + '定案图"><header class="dq-ba-hd"><b>' + esc(TN[s.tier]) + '</b><small>' + (s.from === 'before' ? '保持改前' : '按改后') + '</small></header><div class="dq-ba-pair"><figure class="dq-ba-side' + (s.from === 'after' ? ' is-after' : '') + '"><div class="dq-ba-img"><img alt="' + esc(TN[s.tier]) + '定案图" src="' + img(s.fileId) + '" loading="lazy"></div></figure></div></article>' }).join('') + '</div>';
}
/* 版本号只用一个：和看板上那张方案卡同一个号（p.ver）；更早几版在 DZ.planOlder，顶上的切换只读回看 */
var verOf = function (x) { return x.ver || x.n };
DZ.planShown = function () { var v = DZ.planView; return v != null && (DZ.planOlder || []).filter(function (x) { return x.n === v })[0] || DZ.plan };
DZ.planHtml = function () {
  var p = DZ.planShown();
  if (!p) return '<div class="dz-planv"><p class="dz-h">还没有方案：在画面上改好以后点「提交」，这里就出各档的改前改后图。</p></div>';
  var many = (DZ.planOlder || []).length > 0;
  var h = '<header class="dq-insp-ttl dz-planh">' + ic('bdg').replace('<svg', '<svg class="ic"') + '<div><b>第 ' + verOf(p) + ' 版方案</b><small>' + esc(stateLine(p)) + '</small></div>' +
    (many ? '<button type="button" class="glass cap txt press dz-plv" data-dzplv="1" aria-haspopup="menu" aria-label="切换方案版本" title="看以前几版方案">' + '切换版本' + ic('down') + '</button>' : '') + '</header>';
  if (p.state === 'building') h += '<p class="dz-h">出好后自动显示在这里；不用等着，可以先点「方案」回到画面接着改。</p>';
  if (p.state === 'failed') h += '<p class="dz-h">' + esc(p.error || '') + '</p><div class="dqbg">' + dqBtn({ icon: ic('refresh'), label: '重出', expanded: 'always', attrs: 'data-dzplan="retry"' }) + '</div>';
  if (p.state === 'nochange') h += '<p class="dz-h">这次提交里改的东西在各档画面上看不出来（例如只加了批注），不用点要／不要。</p>';
  if (p.items && p.items.length) h += '<div class="dz-planitems">' + p.items.map(function (it, i) { return item(p, it, i) }).join('') + '</div>';
  if (p.card) h += '<p class="dz-h">看板上是同一张卡，两边点哪边都算。</p>';
  else if (p.cardError) h += '<p class="dz-h">没能发到看板（' + esc(p.cardError) + '），在这里点照样算数。</p>';
  if (p.state === 'decided') h += finals(p);
  if (p.components && p.components.length) h += '<h4 class="dq-insp-lab">用到的组件</h4><div class="dq-insp-grp">' + p.components.map(function (c) { return '<div class="dq-insp-row" title="素材库编号 ' + esc(c.id) + '"><span>' + esc(c.name) + '</span>' + (c.count > 1 ? '<small>× ' + c.count + '</small>' : '') + '</div>' }).join('') + '</div>';
  if (p.accept && p.accept.length) h += '<h4 class="dq-insp-lab">验收条目</h4><div class="dq-insp-grp">' + p.accept.map(function (x) {
    /* data-kit 只能标在行上：主程序把带 data-kit 的按钮当成「打开素材库这一条」的入口，会吞掉点按 */
    return '<div class="dq-ckrow dq-insp-row dz-acc" data-kit="ui.check-circle"><button type="button" class="dq-ck" role="checkbox" aria-checked="' + !!x.checked + '" aria-label="' + (x.checked ? '取消勾：' : '勾掉：') + esc(x.text) + '" data-dzac="' + esc(x.id) + '"' + (!p.old && (p.state === 'ready' || p.state === 'decided') ? '' : ' disabled') + '>' + ic('chk').replace('<svg', '<svg class="ic"') + '</button><span>' + esc(x.text) + '</span></div>' }).join('') + '</div>';
  return '<div class="dz-planv" role="region" aria-label="方案">' + h + '</div>';
};
/* 服务端来了新的一版方案：换上；正开着方案页就重画（保持滚动位置由 render 负责） */
DZ.onPlan = function (p, open, older) {
  DZ.plan = p || null; if (older) DZ.planOlder = older; if (open) DZ.planView = null;
  if (open) { DZ.planOpen = true; DZ.cmp = false }
  if (DZ.el.isConnected) DZ.render();
};
DZ.el.addEventListener('click', function (e) {
  var sw = e.target.closest && e.target.closest('[data-dzplv]');
  if (sw && DZ.plan) { var cur = DZ.planShown(); DZ.menu([DZ.plan].concat(DZ.planOlder || []).map(function (x) { return ['plv:' + (x === DZ.plan ? 'now' : x.n), '第 ' + verOf(x) + ' 版方案' + (x === DZ.plan ? '（最新）' : '') + ' · ' + stateLine(x), x === cur ? 'chk' : null] }), sw, 'dzplv'); return }
  var b = e.target.closest && e.target.closest('[data-dzpk],[data-dzac],[data-dzplan]'); if (!b || b.disabled || !DZ.plan) return;
  var p = DZ.plan;
  if (b.dataset.dzpk) { var a = b.dataset.dzpk.split(':'), v = a[1] === '1', cur = p.picks[a[0]];
    /* 再点一次已选的＝取消（还没定） */
    var next = cur === v ? null : v; if (next === null) delete p.picks[a[0]]; else p.picks[a[0]] = next; DZ.render();
    DZ.io.pick({ n: p.n, key: a[0], pick: next }); return }
  if (b.dataset.dzac) { var x = p.accept.filter(function (y) { return y.id === b.dataset.dzac })[0]; if (!x) return; x.checked = !x.checked; DZ.render(); DZ.io.accept({ n: p.n, item: x.id, checked: x.checked }); return }
  if (b.dataset.dzplan === 'retry') { p.state = 'building'; DZ.render(); DZ.io.retry({ n: p.n }) }
});
/* 不要的原因：打完（回车或离开输入框）才存，免得一个字存一次 */
DZ.el.addEventListener('change', function (e) { var k = e.target.dataset && e.target.dataset.dzpr; if (!k || !DZ.plan) return; var p = DZ.plan; p.reasons[k] = e.target.value; DZ.io.pick({ n: p.n, key: k, pick: false, reason: e.target.value }) });
})();
