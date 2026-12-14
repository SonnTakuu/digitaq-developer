/* 12-10（产品负责人：设计器独立出来做成全屏）：自己的地址 /design（列表＋新建）和 /design/<id>（打开这一份），刷新不丢。
   独立模式（html.dzsolo）：不显示看板的顶栏、左栏、看板本身；设计器铺满整屏，右栏「对话」照旧是这份设计自己的打磨对话；「返回」回设计列表。
   底子不变：一份设计＝一条打磨对话（/api/collab/adv/:id），设计器还是挂在对话页上（designer.js mount），这里只管地址、列表和「不经看板直接打开」。
   后端对非 /api 的页面路径都回同一个页面，不用改。 */
(function () {
'use strict';
var DZ = window.DZ; if (!DZ) return;
var RE = /^\/design(?:\/([A-Za-z0-9_-]{1,64}))?\/?$/;
var m = RE.exec(location.pathname); if (!m) return;
var $ = function (id) { return document.getElementById(id) };
var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] }) };
var ic = function (n) { return (window.IC && IC[n]) || '' };
var SO = DZ.soloState = { want: m[1] || null, list: !m[1], t: 0, tries: 0 };
DZ.solo = true; document.documentElement.classList.add('dzsolo');
var path = function () { return SO.want ? '/design/' + encodeURIComponent(SO.want) : '/design' };
var setUrl = function (push) { var u = path(); if (location.pathname === u) return; try { (push ? H0.push : H0.rep)(null, '', u) } catch (_) {} };
/* 看板的路由、对话窗口会把地址改写成 /chat/list/~c/<对话>（replaceState／pushState）：独立模式下地址只由这里写——
   别处写进来的路径一律换成当前设计的地址（state 原样留着，返回键照旧一层层退） */
var H0 = { push: history.pushState.bind(history), rep: history.replaceState.bind(history) };
var pin = function (u) { try { var x = new URL(u == null ? location.href : String(u), location.href); return RE.test(x.pathname) ? x.pathname + x.search + x.hash : path() } catch (_) { return path() } };
history.pushState = function (st, t, u) { return H0.push(st, t, pin(u)) };
history.replaceState = function (st, t, u) { return H0.rep(st, t, pin(u)) };
if (typeof window.rsync === 'function') window.rsync = function () { setUrl(false) };
var ready = function () { try { return meU() && cfOn() && typeof cbDlReady === 'function' && cbDlReady() && CFS.loaded } catch (_) { return false } };
var designs = function () { return (ADV.l || []).filter(function (a) { return a.kind === 'polish' && a.state !== 'archived' }) };
/* 打开一份：进对话页、开这条打磨对话（designer.js 的 mount 在它的文档到了以后铺满） */
function openIt(id) {
  var a = advGet(id);
  if (!a) { if ((SO.miss = (SO.miss || 0) + 1) < 25) { SO.t = setTimeout(function () { if (SO.want === id) openIt(id) }, 400); return }   /* 设计清单可能还没到：等一会儿再认 */
    SO.miss = 0; listShow('没找到这份设计（可能已经归档了）'); SO.want = null; setUrl(false); return }
  SO.miss = 0; SO.guard = Date.now();
  if (S.g !== 3) { try { rapply(['chat', 'list']); draw() } catch (_) {} }
  listHide();
  if (CH.cur !== id || !CB.chat) advGo(id);
  DZ.mount();
}
/* 开页后的头十几秒，看板自己的启动（恢复上次的对话、推送深链）可能把当前对话换走：换走了就再开回这一份 */
setInterval(function () { if (!SO.want || SO.list || !SO.guard || Date.now() - SO.guard > 15000) return; try { if (CH.cur !== SO.want || !CB.chat) { advGo(SO.want); DZ.mount() } } catch (_) {} }, 500);
function tick() {
  clearTimeout(SO.t);
  if (!ready()) { if (++SO.tries < 300) SO.t = setTimeout(tick, 200); return }
  if (SO.want) openIt(SO.want); else listShow();
}
/* ---- 列表页：素材库的列表行（.grp/.li）、文字胶囊（新建，主色），页首一行；不引看板的任何东西 ---- */
var L = document.createElement('div'); L.id = 'dzList'; L.className = 'dz-solo-list'; L.setAttribute('role', 'main');
function ago(s) { var d = new Date(s); if (isNaN(d)) return ''; var x = (Date.now() - d) / 60000; return x < 1 ? '刚刚' : x < 60 ? Math.round(x) + ' 分钟前' : x < 1440 ? Math.round(x / 60) + ' 小时前' : (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日' }
function listHtml(note) {
  var D = designs().slice().sort(function (a, b) { return String(b.updatedAt || b.lastAt || '').localeCompare(String(a.updatedAt || a.lastAt || '')) });
  return '<header class="dz-sl-hd"><a class="glass round press" href="/" aria-label="回看板" title="回看板">' + ic('left') + '</a><h1>原型设计</h1><button type="button" class="glass cap txt press dz-sl-new" data-dzsl="new">' + ic('plus') + '<span>新建</span></button></header>' +
    (note ? '<p class="dz-h" role="status">' + esc(note) + '</p>' : '') +
    (D.length ? '<div class="grp">' + D.map(function (a) { var w = a.updatedAt || a.lastAt || a.createdAt; return '<a class="li press" href="/design/' + encodeURIComponent(a.id) + '" data-dzsl="open" data-id="' + esc(a.id) + '">' + ic('file') + '<span class="sxt">' + esc(String(a.title || '原型').replace(/^打磨[：:]\s*/, '')) + '</span><small>' + esc((a.ticket ? a.ticket + ' · ' : '') + (w ? ago(w) : '')) + '</small>' + ic('right') + '</a>' }).join('') + '</div>'
      : '<div class="empty">' + ic('file') + '<b>还没有设计</b><span>点「新建」从空白或现有页面开始，像搭积木一样拖出界面</span></div>');
}
function listShow(note) { SO.list = true; L.innerHTML = listHtml(note); if (!L.isConnected) document.body.appendChild(L); document.documentElement.classList.add('dzsolo-list'); try { glassUp() } catch (_) {} }
function listHide() { SO.list = false; if (L.isConnected) L.remove(); document.documentElement.classList.remove('dzsolo-list') }
L.addEventListener('click', function (e) {
  var b = e.target.closest('[data-dzsl]'); if (!b) return;
  if (b.dataset.dzsl === 'open') { e.preventDefault(); SO.want = b.dataset.id; setUrl(true); openIt(SO.want) }
  else if (b.dataset.dzsl === 'new') DZ.io.newProto(function (a) { var o = advGet(a.id); if (o) Object.assign(o, a); else ADV.l.push(a); SO.want = a.id; setUrl(true); openIt(a.id) });
});
/* 设计器里的「返回」＝回列表（designer.js 调 DZ.io.toList） */
DZ.io.toList = function () { SO.want = null; setUrl(true); listShow() };
addEventListener('popstate', function () { var x = RE.exec(location.pathname); if (!x) { location.reload(); return } SO.want = x[1] || null; if (SO.want) openIt(SO.want); else listShow() });
/* 列表开着时设计（打磨对话）有增减就重画 */
var as0 = window.advSet; if (typeof as0 === 'function') window.advSet = function () { var r = as0.apply(this, arguments); if (SO.list && L.isConnected) L.innerHTML = listHtml(); return r };
/* 独立模式下设计器不看「看板对话栏开没开」：只要当前是这份设计的打磨对话、文档到了就铺满 */
DZ.soloOn = function () { try { var a = advIs(CH.cur) && advGet(CH.cur); return !!(a && a.kind === 'polish' && a.id === DZ.adv && $('chat') && DZ.base && !SO.list) } catch (_) { return false } };
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', tick); else setTimeout(tick, 0);
})();
