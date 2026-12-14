/* 顶栏额度面板（aiu-*：额度圈、各账户额度条）：从 nweb.tpl.html、board-home.js、board-home.css 原样搬出（t_18fe9387）；BPQ 占位在原位换回，产物与抽出前逐字节相同。 */
/*@@seg:q1*/
/* I-007 AI quota strip: owner only, read from /api/collab/ai-usage (the same snapshot the quota service shows); a row past its expiry shows unknown, never the old numbers. */
var AIU={rows:null,tm:0};
function aiuIn(n){var m=Math.ceil(Math.max(0,n-Date.now()/1000)/60),d=Math.floor(m/1440),h=Math.floor(m%1440/60);return d?d+"d "+h+"h":h?h+"h "+m%60+"m":m+"m"}
function aiuWins(r){return r.windows&&r.until>Date.now()/1000?r.windows:null}
function aiuRow(r){var W=aiuWins(r);
 return'<div class="aiu-r"><div class="aiu-n"><b>'+imesc(r.name)+"</b><small>"+imesc(r.sub)+'</small></div><div class="aiu-w">'+(W?W.map(function(w,i){
  var when=w.resetAt===null?t("ai.idle"):'<span title="'+imesc(new Date(w.resetAt*1000).toLocaleString("sv-SE",{timeZone:"Asia/Tokyo"})+" JST")+'">'+imesc(t("ai.reset",{t:aiuIn(w.resetAt)}))+"</span>";
  return'<div class="aiu-t"><span class="aiu-l">'+imesc(t("ai.k."+w.k))+'</span><span class="aiu-b" role="img" aria-label="'+imesc(t("ai.left",{n:w.left}))+'"><i class="o'+i+'" style="width:'+w.left+'%"></i></span><span class="aiu-x">'+imesc(t("ai.left",{n:w.left}))+" · "+when+"</span></div>"}).join(""):'<span class="aiu-u">'+t("ai.unknown")+"</span>")+"</div></div>"}
/* top-bar rings (11-22): one ring per account; too narrow → one per vendor (average of its accounts) → one ring (average of all). A ring shows the window with the least left; stale rows are "?" and stay out of every average.
   T-279 (11-29): every form shows only the one combined ring (Claude accounts + GPT plan, GPT credits not in it); the per-account bars moved to the bottom of the pop-up ("各账户"). */
function aiuLeft(r){var W=aiuWins(r);return W?Math.min.apply(null,W.map(function(w){return w.left})):null}
function aiuShort(r){return r.name.indexOf("@")>0?r.name.split("@")[0].slice(0,7):r.name.split(" ").pop()}
function aiuWeek(r){var W=aiuWins(r),w=W&&W.filter(function(x){return x.k==="weekly"})[0];return w?w.left:null}   /* T-279: ring and 各账户 bars count the weekly window (same as the budget tool and the T-276 card); a full 5h window is only a note */
function aiu5hFull(r){var W=aiuWins(r);return!!W&&W.some(function(w){return w.k==="5h"&&w.left<=0})}
function aiuStop(r){var W=aiuWins(r);return W?W.filter(function(w){return(w.k==="5h"||w.k==="weekly")&&w.left<=0}):[]}
function aiuNow(r){var p=aiuWeek(r);return p===null?null:aiuStop(r).length?0:p}   /* T-313: same rule as the dispatch gate (11-29 19:34): a spent weekly window or a full 5h window (even with week left) = this account can't be used now = 0 */
function aiuBack(r){var S=aiuStop(r);return S.length&&S.every(function(w){return typeof w.resetAt==="number"})?Math.max.apply(null,S.map(function(w){return w.resetAt})):null}   /* usable again when every window that stops it has reset */
function aiuAllOut(R){if(!R||!R.length)return null;var T=[];for(var i=0;i<R.length;i++){if(aiuNow(R[i])!==0)return null;var b=aiuBack(R[i]);if(b!==null)T.push(b)}return{at:T.length?Math.min.apply(null,T):null}}   /* every account (Claude + GPT plan) known and unusable: earliest moment one comes back; an unknown row is not called "out" */
function aiuHM(s){var o={timeZone:"Asia/Tokyo"},d=new Date(s*1000),hm=d.toLocaleTimeString("en-GB",{timeZone:"Asia/Tokyo",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}),day=d.toLocaleDateString("sv-SE",o);return day===new Date().toLocaleDateString("sv-SE",o)?hm:day.slice(5).replace("-","/")+" "+hm}
function aiuOutText(o){return o.at===null?t("ai.allout0"):t("ai.allout",{t:aiuHM(o.at)})}
function aiuAvg(L){var v=L.map(aiuNow).filter(function(x){return x!==null});return v.length?v.reduce(function(a,b){return a+b},0)/v.length:null}
/*{{KIT_PROVIDER_ICONS_JS}}*/
function aiuItem(p,ic,lab){var u=p===null,C=69.115;
 return'<span class="aiur-i'+(u?" u":"")+'"><span class="aiur-d"><svg viewBox="0 0 28 28" aria-hidden="true"><circle class="aiur-t" cx="14" cy="14" r="11"/>'+(u||Math.round(p)===0?"":'<circle class="aiur-v" cx="14" cy="14" r="11" stroke-dasharray="'+(Math.max(0,Math.min(100,p))*C/100).toFixed(2)+" "+C+'"/>')+'</svg><span class="aiur-c">'+(u?"?":ic==="ai"?IC.spark:AIUI[ic])+"</span></span>"+(lab?"<small>"+imesc(lab)+"</small>":"")+"</span>"}
function aiuDraw(lv){var R=AIU.rows,b=$("aiuRings"),C=R.filter(function(r){return r.sub==="Claude"}),G=R.filter(function(r){return r.sub!=="Claude"}),
 g=lv===4?R.map(function(r){return{p:aiuLeft(r),ic:r.sub==="Claude"?"claude":"gpt",lab:aiuShort(r),n:r.name}}):lv===2?[{p:aiuAvg(G),ic:"gpt",lab:"GPT",n:"GPT",count:G.length},{p:aiuAvg(C),ic:"claude",lab:"Claude",n:"Claude",count:C.length}].filter(function(x){return x.count}):[{p:(C.length?aiuAvg(C):aiuAvg(R)),ic:"ai",lab:"",n:""}],
 pc=function(p){return p===null?t("ai.unknown"):t("ai.left",{n:Math.round(p)})},
 O=aiuAllOut(R),
 aria=O?t("ai.title")+"："+aiuOutText(O):lv===1?(g[0].p===null?t("ai.title")+"："+t("ai.unknown"):t(C.length?"aiu.t2.entryA":"ai.avg",{n:Math.round(g[0].p)})):t("ai.title")+"："+g.map(function(x){return x.n+" "+pc(x.p)}).join("，"),
 h=g.map(function(x){return aiuItem(x.p,x.ic,x.lab)}).join("");
 b.classList.toggle("one",lv===1);b.setAttribute("aria-label",aria);if(O)b.title=aria;else b.removeAttribute("title");if(b.dataset.h!==h){b.dataset.h=h;b.innerHTML=h}}
function aiuFit(){var b=$("aiuRings"),cb=$("cbPageBtn");if(!b)return;if(!b.hidden&&AIU.rows)aiuDraw(1);aiuIconly(cb)}   /* T-279: only the one combined ring (lv 1) is ever drawn, so the draw is idempotent (dataset.h) and needs no size key; its width is the CSS constant (#aiuRings.one), no --aiuw any more */
function aiuIconly(cb){if(!cb)return;cb.classList.remove("iconly");if([$("cbProjectNameT"),$("cbPageT")].some(function(e){return e&&e.scrollWidth>e.clientWidth}))cb.classList.add("iconly")}   /* 登记例外（内容宽自适应，待素材库 ViewThatFits data-fit=content）：页名或项目名被截断时，页面胶囊只留图标（名字仍在读屏名里） */
/* T-279 各账户: one bar per account (Claude first, then the GPT plan) with what is left; a spent weekly window says so and draws an empty bar; GPT credits on their own line (board pulse, null when stale -> unknown) */
function meEll(s,tap,cls){s=String(s);var i=s.lastIndexOf("@"),e=imesc(s);return'<span class="'+(cls?cls+" ":"")+'me" title="'+e+'"'+(tap?' data-me="1" role="button" tabindex="0" aria-expanded="false" aria-label="'+e+'"':"")+">"+(i>0?'<span class="me-h">'+imesc(s.slice(0,i))+'</span><span class="me-t">'+imesc(s.slice(i))+"</span>":'<span class="me-h">'+e+"</span>")+"</span>"}   /* kit ui.middle-ellipsis: text (an e-mail) split before the last @; hover = title; tap = clickable (data-me): tap or Enter shows it whole */
function meTog(ev){var m=ev.target&&ev.target.closest&&ev.target.closest(".me[data-me]");if(!m||ev.type==="keydown"&&ev.key!=="Enter"&&ev.key!==" ")return;ev.preventDefault();m.setAttribute("aria-expanded",String(m.classList.toggle("full")));if(m.closest(".aiu-pop"))aiuBound()}   /* one listener for every ui.middle-ellipsis; in the quota pop-up it re-bounds the pop-up as before */
document.addEventListener("click",meTog,true);document.addEventListener("keydown",meTog,true);
function aiuNm(n){return meEll(n,1,"aiu-an")}   /* T-329: account = login email, ui.middle-ellipsis */
function aiuAcc(){var R=AIU.rows,C=R.filter(function(r){return r.sub==="Claude"}),G=R.filter(function(r){return r.sub!=="Claude"}),S=typeof cbPuSnap==="function"?cbPuSnap():null,B=S&&S.p.quota&&S.p.quota.gptBalance;
 return'<div class="aiu-acc"><b class="aiu-ph">'+t("ai.acc")+"</b>"+C.concat(G).map(function(r){var p=aiuWeek(r),out=p!==null&&p<=0,f5=p!==null&&!out&&aiu5hFull(r),b5=f5?aiuBack(r):null,t5=b5===null?t("ai.h5full0"):t("ai.h5full",{t:aiuHM(b5)}),v=p===null?t("ai.unknown"):out?t("ai.out"):t("ai.left",{n:Math.round(p)}),w=p===null||out?0:Math.max(0,Math.min(100,p)),n=r.sub==="Claude"?r.name:"GPT · "+r.name;
  return'<div class="aiu-a'+(out?" out":p===null?" u":"")+'">'+aiuNm(n)+'<span class="aiu-b" role="img" aria-label="'+imesc(n+" "+v+(f5?" · "+t5:""))+'"><i style="width:'+w+'%"></i></span><span class="aiu-ax">'+imesc(v)+"</span>"+(f5?'<small class="aiu-5h">'+imesc(t5)+"</small>":"")+"</div>"}).join("")+
  '<div class="aiu-a bal"><span class="aiu-an">'+imesc(t("ai.bal"))+'</span><span class="aiu-ax">'+(B&&typeof B.credits==="number"?imesc(B.credits.toLocaleString()):imesc(t("ai.unknown")))+"</span></div></div>"}
function aiuShow(b){if(window.T252Q&&/(^|\s)(g293|rail)(\s|$)/.test(document.documentElement.className)){T252Q.open();return}var O=AIU.rows&&aiuAllOut(AIU.rows);chmenu('<div class="aiu-pop"><b class="aiu-ph">'+t("ai.title")+"</b>"+(O?'<div class="aiu-r"><span class="aiu-n"><b>'+imesc(aiuOutText(O))+"</b></span></div>":"")+AIU.rows.map(aiuRow).join("")+aiuAcc()+"</div>",b,{k:"aiu",gap:8,role:"dialog"});aiuBound()}
/* T-279: the pop-up stays between the top bar and the message bar (both stay readable); what does not fit scrolls inside the pop-up */
function aiuBound(){var M=$("chm"),P=M&&M.querySelector(".aiu-pop");if(!P||M.hidden)return;var vh=innerHeight,lo=12,hi=vh-12,vis=function(e){return e&&e.offsetWidth&&e.getClientRects().length&&getComputedStyle(e).visibility!=="hidden"},q=["cbProjectName","cbPageBtn","cbScope"].map($).filter(vis),c=$("imin");
 q.forEach(function(e){var r=e.getBoundingClientRect();if(r.top<vh/2)lo=Math.max(lo,r.bottom+8)});var ar=$("aiuRings");if(q.length&&vis(ar)){var rr=ar.getBoundingClientRect();if(rr.top<lo)lo=Math.max(lo,rr.bottom+8)}   /* the ring sits in the top row too (not in the Duo control column) */
 if(vis(c)){var r=c.getBoundingClientRect();if(r.top>vh/2)hi=Math.min(hi,r.top-8)}
 var pad=M.offsetHeight-P.offsetHeight;P.style.maxHeight=Math.max(120,hi-lo-pad)+"px";var y=parseFloat(M.style.top)||0,H=M.offsetHeight;y=Math.max(lo,Math.min(hi-H,y));M.style.top=y+"px"}
function aiuPaint(){var b=$("aiuRings");if(!b)return;b.hidden=!AIU.rows||!AIU.rows.length||!cfOn();if(b.hidden)return;aiuFit();var M=$("chm");if(M&&!M.hidden&&M.dataset.k==="aiu")aiuShow(b)}
/*@@seg:q2*/
function aiuLoad(){if(!cfOn())return;bnLoad();cfReq("GET","/api/collab/ai-usage").then(function(r){AIU.rows=r.j&&r.j.rows||null;aiuPaint()},function(e){if(e.status===404||e.status===403)AIU.rows=null;aiuPaint()});
 if(!AIU.tm)AIU.tm=setInterval(function(){if(!document.hidden)aiuLoad()},60000)}
addEventListener("click",function(e){var b=e.target.closest&&e.target.closest("[data-aiur]");if(!b)return;e.stopPropagation();if(window.G326&&(document.documentElement.classList.contains("g293")||window.NWEB_NATIVE?.platform==="ios")){G326.quota(true);return}var M=$("chm");if(M&&!M.hidden&&M.dataset.k==="aiu")chmenu();else aiuShow(b)},true);
/*@@seg:q3*/
  /* ---------- ③ 额度（读数：AIU.rows ＝ /api/collab/ai-usage；预算：看板脉搏里的 quota.budget；都不改） ---------- */
  var GAUGE = function (pct) { var r = 8, c = 2 * Math.PI * r, d = c * Math.max(0, Math.min(1, pct / 100)); return '<svg class="g-ring" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="' + r + '" class="tr"/>' + (pct > 0 ? '<circle cx="10" cy="10" r="' + r + '" class="fg" stroke-dasharray="' + d.toFixed(1) + ' ' + c.toFixed(1) + '" transform="rotate(-90 10 10)"/>' : '') + '</svg>' };
  function bud() { var S = cbPuSnap(), B = S && S.p.quota && S.p.quota.budget; if (!B || typeof B !== 'object' || !(B.capacity > 0)) return null; var at = cfMs(B.at); if (!at || Date.now() - at > 1800000) return null; B._at = at; return B }
  function N(x) { x = +x || 0; var a = Math.abs(x); return (a >= 100 ? x.toFixed(0) : a >= 1 || a === 0 ? x.toFixed(1) : x.toFixed(2)).replace(/\.0+$/, '') }
  function DT(ms) { var d = new Date(ms + 324e5), f = function (n) { return (n < 10 ? '0' : '') + n }; return f(d.getUTCMonth() + 1) + '-' + f(d.getUTCDate()) + ' ' + f(d.getUTCHours()) + ':' + f(d.getUTCMinutes()) }
  function hasRead() { return !!bud() || (AIU.rows || []).some(function (r) { return !!aiuWins(r) }) }
  function pct() { var B = bud(); if (B) return B.remainingPct; var a = AIU.rows && aiuAvg(AIU.rows); return a == null ? null : a }
  function lv(B) {
    var L = [0, 1, 2, 3, 4].map(function (i) { return { i: i, c: [], need: 0, held: 0 } }), O = { i: 'ops', c: [], need: 0, held: 0 };
    (Array.isArray(B.cards) ? B.cards : []).forEach(function (c) { if (!c || typeof c !== 'object') return; var g = c.ops ? O : L[c.level >= 0 && c.level <= 4 ? c.level : 4]; g.c.push(c); g.need += +c.needPct || 0; if (c.held) g.held++ });
    return { L: L, O: O };
  }
  function verdict(B, G, stop) {
    var sp = B.reserve / B.capacity * 100, n = G.L.reduce(function (a, g) { return a + g.c.length }, 0) + G.O.c.length, held = G.L.reduce(function (a, g) { return a + g.held }, 0) + G.O.held;
    if (B.stop) return { k: 'stop', b: t('aiu.v.stop'), s: t('aiu.v.stopS', { p: N(B.remainingPct), sp: N(sp) }) };
    if (B.enough) {
      var bridge = !stop ? '' : (stop.who && stop.n != null ? t('aiu.v.okBridge', stop) : t('aiu.v.okBridgeUnknown', stop)) + ' ';
      return { k: 'ok', b: t('aiu.v.ok'), s: bridge + t('aiu.v.okS', { n: n, need: N(B.need), sp: N(sp), avail: N(B.available), spare: N(B.available - B.need) }), h: t('aiu.v.okH', { sp: N(sp) }) };
    }
    var f = G.L.filter(function (g) { return g.held })[0];
    if (!f) return { k: 'warn', b: t('aiu.v.short0'), s: t('aiu.v.short0S', { need: N(B.need), avail: N(Math.max(0, B.available)) }) };
    return { k: 'warn', b: t('aiu.v.short', { n: f.i + 1, lv: t('aiu.lv.' + f.i) }), s: t(f.i === 4 ? 'aiu.v.shortS5' : 'aiu.v.shortS', { need: N(B.need), avail: N(Math.max(0, B.available)), n: f.i + 1, held: held }) };
  }
  function stOf(c) { return c.held ? t('aiu.held') : t({ running: 'cb.pu.run', blocked: 'cb.pu.blk', scheduled: 'cb.pu.park', todo: 'cb.pu.queue', ready: 'cb.pu.queue', triage: 'cb.pu.why.triage', review: 'cb.rs.review' }[c.status] || 'cb.pu.queue') }
  function pace(B) {
    var P = B.pace || {}, Q = B.pools || {};
    return Object.keys(P).filter(function (k) { return P[k] && Q[k] }).map(function (k) {
      var p = P[k], q = Q[k], nm = t('aiu.pool.' + (k === 'claude' || k === 'gpt' ? k : 'etc')), out = cfMs(p.runsOutAt), rs = cfMs(p.nextReset);
      if (!(q.remaining > 0)) return t('aiu.paceOut', { name: nm, t: rs ? DT(rs) : '—' }); if (!(p.burnPerHour > 0) || !out) return t('aiu.paceIdle', { name: nm });
      return t(rs && out > rs ? 'aiu.paceSafe' : 'aiu.paceRun', { name: nm, b: N(p.burnPerHour), t: DT(out), r: rs ? DT(rs) : '—' });
    }).join(t('aiu.sep'));
  }
  function howLis(B) {
    var E = B.est || {}, T = E.tier || {}, Ln = E.lane || {}, S = E.samples || {}, v = function (o, k) { return o[k] != null ? N(o[k]) : '—' }, sp = N(B.reserve / B.capacity * 100), pc = pace(B);
    return [t('aiu.how1', { a: v(T, 'small'), b: v(T, 'normal'), c: v(T, 'newui'), sa: v(S, 'small'), sb: v(S, 'normal'), sc: v(S, 'newui'), d: v(Ln, 'dev'), e: v(Ln, 'proto'), f: v(Ln, 'ops') }),
      t('aiu.how2', { m: N(B.needMin) }), t('aiu.how3', { k: (+B.pctPerMin || 0).toFixed(4), m: N(B.needMin), need: N(B.need) }) + (B.factorNote ? t('aiu.how3b', { x: B.factorNote }) : ''),
      t('aiu.how4'), t('aiu.how5', { sp: sp, r: N(B.reserve) }), t('aiu.how6')].concat(pc ? [t('aiu.how7', { x: pc })] : []);
  }
  function me(e) { var i = e.indexOf('@'); if (i < 1) return '<span class="me-h">' + esc(e) + '</span>'; return '<span class="me" title="' + esc(e) + '" role="button" tabindex="0" aria-label="' + esc(e) + '"><span class="me-h">' + esc(e.slice(0, i)) + '</span><span class="me-t">' + esc(e.slice(i)) + '</span></span>' }
  /* ===== T-252 r2 原型层（注入在 G326 闭包里 qPaint 之前；同名函数声明后者生效，覆盖原来的 acct／pools／qHtml／entry）=====
     改三处：① 预算读数缺失或过期时，用各户本周已用量估「几点停」，标明估算、原因、恢复；② 每个池一眼可见的合计、顶栏胶囊只算 Claude 池、GPT 户不再和 Claude 户同名；
     ③ 名字不截断（账户名独占一行）；Duo 内屏面板让出顶栏那一行；Duo 外屏改用同一个底部面板（整高、只在面板里滚、底部不加渐隐、关闭钮在竖轴）。 */
  var T2W = 7 * 86400;
  function tz(k, o) { return t('aiu.' + k, o) }
  function rowsOf(k) { return (AIU.rows || []).filter(function (r) { return k === 'claude' ? r.sub === 'Claude' : r.sub !== 'Claude' }) }
  /* 池合计：只用各户的周窗口读数（预算读数缺失时也有）；没读到的户不算进去、单独写 */
  function poolSum(k) {
    var R2 = rowsOf(k), s = { k: k, n: R2.length, known: 0, left: 0, ok: 0, back: null, unk: 0 };
    R2.forEach(function (r) {
      var p = aiuWeek(r); if (p === null) { s.unk++; return }
      s.known++; s.left += Math.max(0, Math.min(100, p));
      if (aiuNow(r) > 0) s.ok++; else { var b = aiuBack(r); if (b !== null && (s.back === null || b < s.back)) s.back = b }
    });
    s.cap = s.known * 100; s.pct = s.cap ? s.left / s.cap * 100 : null; return s;
  }
  /* 估算「几点停」：本周平均速度＝本池各户本周已用之和 ÷ 本周已过的小时数（取最早开始的那户）；
     按「最先重置的先用」逐 10 分钟往后推，到点的户补回 100；只剩最后一户且用到 90% ＝不再派新的开发卡（《额度与预算》第三节），全部用完＝什么都不派 */
  function estimate(k) {
    var now = Date.now() / 1000, A = [], used = 0, span = 3600;
    rowsOf(k).forEach(function (r) {
      var W = aiuWins(r), wk = W && W.filter(function (x) { return x.k === 'weekly' })[0]; if (!wk || typeof wk.resetAt !== 'number') return;
      var el = Math.max(0, Math.min(T2W, now - (wk.resetAt - T2W)));
      used += Math.max(0, 100 - wk.left); span = Math.max(span, el); A.push({ left: Math.max(0, wk.left), reset: wk.resetAt });
    });
    if (!A.length) return null;
    var rate = used / (span / 3600), e = { rate: rate, stop: null, out: null, back: null, now: now };
    var live0 = A.filter(function (a) { return a.left > 0 });
    if (!live0.length) { e.out = now; e.back = Math.min.apply(null, A.map(function (a) { return a.reset })); return e }
    if (live0.length === 1 && live0[0].left <= 10) e.stop = now;
    if (!(rate > 0)) return e;
    for (var t0 = now, step = 600; t0 < now + T2W; t0 += step) {
      A.forEach(function (a) { if (t0 >= a.reset) { a.left = 100; a.reset += T2W } });
      var live = A.filter(function (a) { return a.left > 0 }).sort(function (x, y) { return x.reset - y.reset });
      if (!live.length) { e.out = t0; e.back = Math.min.apply(null, A.map(function (a) { return a.reset })); break }
      if (live.length > 1) e.stop = null;   /* 中途有户重置补回、又不止一户：前面那次不算 */
      else if (live[0].left <= 10 && e.stop === null) e.stop = t0;
      var need = rate * step / 3600; for (var i = 0; i < live.length && need > 0; i++) { var d = Math.min(live[i].left, need); live[i].left -= d; need -= d }
    }
    return e;
  }
  function rawBud() { var S = cbPuSnap(), B = S && S.p.quota && S.p.quota.budget; return B && typeof B === 'object' ? B : null }
  function budgetAt() { var S = cbPuSnap(), q = S && S.p.quota; return q && q.budgetAt ? cfMs(q.budgetAt) : null }
  function ago(ms) { var m = Math.max(1, Math.round((Date.now() - ms) / 60000)), d = Math.floor(m / 1440), h = Math.floor(m % 1440 / 60); return d ? tz('t2.d', { d: d, h: h }) : h ? tz('t2.h', { h: h, m: m % 60 }) : tz('t2.m', { m: m }) }
  /* 时刻统一一种写法：今天的只写 HH:MM，别的天写 MM-DD HH:MM（和各户「本周额度 12-09 16:00 重置」同一格式）；数字和单位之间用不换行空格 */
  function T2(ms) { var d = DT(ms), td = DT(Date.now()); return (d.slice(0, 5) === td.slice(0, 5) ? d.slice(6) : d).replace(' ', '\u00a0').replace(/-/g, '\u2011') }
  /* ① 读数缺失时的结论（ui.aiu-verdict 加「估算」标：.g-qv.est＋ui.badge） */
  function estVerdict() {
    var S = poolSum('claude'), e = estimate('claude'), rb = rawBud(), at = rb ? cfMs(rb.at) : budgetAt(), why, v;
    why = at ? tz('t2.why', { at: T2(at), ago: ago(at) }) : tz('t2.why0');
    var F = function (s) { return s ? T2(s * 1000) : '—' };
    if (!e || !S.known) v = { k: 'warn', b: tz('t2.v.unk'), s: tz('t2.v.unkS') };
    else if (S.ok === 0 && e.out !== null && e.out <= e.now + 60) v = { k: 'stop', b: tz('t2.v.outNow'), s: tz('t2.v.outNowS', { back: F(e.back) }) };
    else if (e.stop !== null && e.stop <= e.now + 60) v = { k: 'stop', b: tz('t2.v.stopNow'), s: tz(e.out ? 't2.v.stopNowS' : 't2.v.stopNowS0', { out: F(e.out), back: F(e.back) }) };
    else if (e.stop !== null || e.out !== null) v = { k: 'warn', b: tz('t2.v.stop', { t: F(e.stop || e.out) }), s: tz(e.out ? 't2.v.stopS' : 't2.v.stopS0', { r: N(e.rate), out: F(e.out), back: F(e.back) }) };
    else v = { k: 'ok', b: tz('t2.v.ok'), s: tz(e.rate > 0 ? 't2.v.okS' : 't2.v.okS0', { r: N(e.rate) }) };
    return '<section class="g-qv est ' + v.k + '" role="status"><b><span class="g-qtag">' + esc(tz('t2.est')) + '</span>' + esc(v.b) + '</b><p>' + esc(v.s) + '</p><p>' + esc(why) + '</p></section>';
  }
  /* ② 每个池一块：标题行（池名＋能不能用）→ 大字合计 → 合计条 → 一句用途 → 各户 */
  function poolHead(k, B) {
    var S = poolSum(k), P = B && B.pools && B.pools[k], left = P ? +P.remaining || 0 : S.left, cap = P ? +P.capacity || 0 : S.cap, pc = cap ? Math.max(0, Math.min(100, left / cap * 100)) : null,
      st = !S.n ? '' : S.ok > 0 ? '<span class="g-qpst ok">' + esc(tz('t2.pool.ok', { a: S.ok, n: S.n })) + '</span>' : '<span class="g-qpst out">' + esc(S.back ? tz('t2.pool.outB', { t: T2(S.back * 1000) }) : tz('t2.pool.out')) + '</span>';
    return '<div class="g-qrow g-qph"><b>' + esc(t('aiu.pool.' + k)) + '</b>' + st + '</div>' +
      (pc === null ? '<p class="g-qunit">' + esc(t('ai.unknown')) + '</p>' :
        '<div class="g-qpn"><b>' + esc(tz('t2.pool.left', { r: N(left) })) + '</b><span>' + esc(tz('t2.pool.of', { c: N(cap), p: Math.round(pc) })) + '</span></div>' +
        '<div class="g-qbar" role="img" aria-label="' + esc(t('aiu.pool.' + k) + ' ' + tz('t2.pool.left', { r: N(left) }) + tz('t2.pool.of', { c: N(cap), p: Math.round(pc) })) + '"><i class="b" style="width:' + pc.toFixed(2) + '%"></i></div>') +
      '<small class="g-qpu">' + esc(tz(k === 'claude' ? 't2.pool.useC' : 't2.pool.useG') + (S.unk ? tz('t2.pool.unk', { n: S.unk }) : '')) + '</small>';
  }
  /* 账户行：名字独占一行（不和状态抢宽度，长的才中间省略）；GPT 户主名写「GPT 套餐」，登录邮箱写在下面小字，不再和 Claude 户同名 */
  function acct(r) {
    var g = r.sub !== 'Claude', p = aiuWeek(r), out = p !== null && p <= 0, W = aiuWins(r), wk = W && W.filter(function (x) { return x.k === 'weekly' })[0], fb = W && W.filter(function (x) { return x.k === 'fable_weekly' })[0],
      f5 = p !== null && !out && aiu5hFull(r), b5 = f5 ? aiuBack(r) : null, w = p === null || out ? 0 : Math.max(0, Math.min(100, p)),
      right = p === null ? '<span>' + esc(t('ai.unknown')) + '</span>' : out ? '<span class="g-qout2">' + esc(t('ai.out')) + '</span>' : '<span>' + esc(t('ai.left', { n: Math.round(p) })) + '</span>',
      note = [wk && typeof wk.resetAt === 'number' ? t('aiu.acct.reset', { t: DT(wk.resetAt * 1000) }) : '', fb ? t('aiu.acct.fable', { n: Math.round(100 - fb.left) }) : '', f5 ? (b5 === null ? t('ai.h5full0') : t('ai.h5full', { t: aiuHM(b5) })) : ''].filter(Boolean).map(function (x, i) { return '<span class="g-nw">' + (i ? '· ' : '') + esc(x) + '</span>' }).join(' ');
    var nm = g ? '<b class="g-qgn">' + esc(t('ai.plan')) + '</b><small class="g-qgm">' + esc(tz('t2.login', { e: r.name })) + '</small>' : me(r.name);
    return '<div class="li g-qa"><div class="g-qan">' + nm + '</div><div class="g-qrow g-qar"><div class="g-qab" role="img" aria-label="' + esc((g ? t('ai.plan') + ' ' : '') + r.name) + '"><i style="width:' + w + '%"></i></div>' + right + '</div>' + (note ? '<small>' + note + '</small>' : '') + '</div>';
  }
  /* ② 两个池的合计放在一组里、紧跟结论：不用往下滑就能同时看到两池各剩多少、能不能用 */
  function poolsTop(B) {
    var ks = ['claude', 'gpt'].filter(function (k) { return rowsOf(k).length || (B && B.pools && B.pools[k]) });
    return '<section class="g-qsec g-qpools"><div class="grp">' + ks.map(function (k) { return '<div class="li g-qpr" data-pool="' + k + '">' + poolHead(k, B) + '</div>' }).join('') + '</div><p class="g-qunit">' + esc(tz('t2.pool.unit')) + '</p></section>';
  }
  /* 各户：每池一组，组头写「Claude 池 · 各户」（第 3 问，行内容不变） */
  function pools(B) {
    var S = cbPuSnap(), bal = S && S.p.quota && S.p.quota.gptBalance;
    return ['claude', 'gpt'].filter(function (k) { return rowsOf(k).length }).map(function (k) {
      var R2 = rowsOf(k);
      return '<section class="g-qsec g-qpool" data-pool="' + k + '"><div class="g-qrow"><b>' + esc(tz('t2.pool.accts', { name: t('aiu.pool.' + k) })) + '</b></div><div class="grp g-qacc">' + R2.map(acct).join('') +
        (k === 'gpt' ? '<div class="li g-qa"><div class="g-qrow"><span>' + esc(t('ai.bal')) + '</span><span>' + (bal && typeof bal.credits === 'number' ? esc(bal.credits.toLocaleString()) : esc(t('ai.unknown'))) + '</span></div></div>' : '') + '</div>' +
        (k === 'claude' && R2.length > 1 ? '<p class="g-qunit">' + esc(t('aiu.h5note')) + '</p>' : '') + '</section>';
    }).join('');
  }
  /* T-486 往后七天：每家模型商一条线（ui.chart，color:'series'），估法用 ui.scope-chips（plain）；数据是脉搏里的 quota.forecast（tools/board-pulse/snapshot.py 由 quota_forecast.py 的 providers[] 来）。
     过了 30 分钟没更新就当没有；估法没过回放的线标「估法还在校准」（enabled=false）。结论行的钟点和账户缩写都是宿主拼法，沿用面板的 g-qsec／g-qrow。 */
  var FCS = { pick: 1 }, FCK = ['a', 'b', 'c'];
  function fcData() {   /* T-252：预测图只画 Claude，不算 OpenAI／GPT（他定的）；数据里有也在这里滤掉，滤完没有就不画 */
    var S = cbPuSnap(), F = S && S.p.quota && S.p.quota.forecast, at = F && cfMs(F.at); if (!F || !Array.isArray(F.providers) || !at || Date.now() - at > 1800000) return null;
    var P = F.providers.filter(function (p) { return p && p.id !== 'gpt' }); if (!P.length) return null;
    return P.length === F.providers.length ? F : Object.assign({}, F, { providers: P, marks: (F.marks || []).filter(function (m) { return m.p !== 'gpt' }) });
  }
  function fcNw(x) { return '<span class="g-fcnw">' + esc(x) + '</span>' }
  function fcWhen(F, h) { var d = new Date(F.start + h * 3600e3 + 324e5); return t('aiu.fc.when', { d: d.getUTCDate(), h: d.getUTCHours() }) }
  function fcOrder(P) {   /* 先见底的排最前；都接得上时最低的排前；暂无读数排最后 */
    return P.slice().sort(function (a, b) {
      var va = a.v, vb = b.v;
      if (!va !== !vb) return va ? -1 : 1; if (!va) return 0;
      if (va.ok !== vb.ok) return va.ok ? 1 : -1;
      return va.ok ? va.min - vb.min : va.at - vb.at;
    });
  }
  function fcRows(F) {
    var k = FCK[FCS.pick];
    return fcOrder(F.providers.map(function (p, i) {
      var L = p.lines && (p.lines[k] || p.lines['*']), v = L && L.verdict;
      return { p: p, c: i, L: L, v: v, stop: v && !v.ok ? { name: p.name, w: fcWhen(F, v.at), who: v.who, n: v.gap } : null };
    }));
  }
  function fcRow(F, o) {
    var v = o.v, h;
    if (!v) h = '<span class="g-fcnd">' + esc(t('aiu.fc.nodata')) + '</span><small>' + esc(o.p.spanH != null ? t('aiu.fc.span', { n: Math.round(o.p.spanH) }) : (o.p.verdict && o.p.verdict.text) || '') + '</small>';
    else if (v.ok) h = esc(t('aiu.fc.ok', { n: Math.round(v.min), w: fcWhen(F, v.at) }));
    else h = fcNw(t('aiu.fc.stop', { w: o.stop.w })) + (o.stop.who && o.stop.n != null ? esc(t('aiu.fc.gap', { who: o.stop.who, n: o.stop.n })) : '');
    return '<li class="g-fcv' + (v && !v.ok ? ' stop' : '') + (v ? '' : ' none') + '" style="--c:var(--ch-c' + o.c + ')"><i></i><b>' + esc(o.p.name) + '</b><span>' + h + '</span></li>';
  }
  function fcBlock(F, O) {
    var drawn = O.filter(function (o) { return o.L && o.L.values && o.L.values.length }), calib = drawn.some(function (o) { return !o.L.enabled }),
      h = '<section class="g-qsec g-fc" data-fc="1"><div class="g-qrow"><b>' + esc(t('aiu.fc.title')) + '</b>' + (calib ? '<span class="g-fccal">' + esc(t('aiu.fc.cal')) + '</span>' : '') + '</div><ul class="g-fcvs" role="status">' + O.map(function (o) { return fcRow(F, o) }).join('') + '</ul>';
    if (!drawn.length) return h + '<p class="g-qunit">' + esc(t('aiu.fc.empty')) + '</p></section>';
    var ms = (F.marks || []).map(function (m) { var i = F.providers.findIndex(function (p) { return p.id === m.p }), j = drawn.findIndex(function (o) { return o.c === i }); return { at: m.at, text: m.text, full: m.full, s: j } }).filter(function (m) { return m.s >= 0 }),
      seen = {}, ab = [], red = drawn.some(function (o) { return o.v && !o.v.ok });
    ms.forEach(function (m) { if (m.full && !seen[m.text]) { seen[m.text] = 1; ab.push('<span class="g-fcnw"><b>' + esc(m.text) + '</b> ' + esc(m.full) + '</span>') } });
    h += DQChart.html({ hours: F.horizon, step: 1, start: F.start, dayTicks: true, max: 100, floor: 0, floorText: t('aiu.fc.floor'), floorLabel: 'first', color: 'series', fill: 0,
      series: drawn.map(function (o) { return { name: o.p.name, values: o.L.values, c: o.c } }), marks: ms,
      label: t('aiu.fc.label', { m: t('aiu.fc.m' + FCS.pick), s: O.map(function (o) { var v = o.v; return o.p.name + ' ' + (!v ? t('aiu.fc.lblNone') : v.ok ? t('aiu.fc.lblOk') : t('aiu.fc.stop', { w: fcWhen(F, v.at) })) }).join(t('aiu.sep')) }),
      height: innerWidth >= 700 ? 180 : 168 });
    return h + (ab.length ? '<p class="g-qunit g-fcab">' + ab.join('') + '</p>' : '') + '<div class="g-fcest"></div><p class="g-qunit">' + esc(t('aiu.fc.note', { how: t('aiu.fc.how' + FCS.pick) }) + (red ? t('aiu.fc.noteRed') : '') + t('aiu.fc.end') + (calib ? ' ' + t('aiu.fc.noteCal') : '')) + '</p></section>';
  }
  /* 检查器重画后接线：结论行的色点读图里的 --ch-cN（抄到整块上）；估法条；宽度变了（让出竖轴、转屏）就重新挪一次「见底」字 */
  function fcBind(q) {
    var n = $('[data-fc]', q); if (!n) return; if (q._fro) { q._fro.disconnect(); q._fro = null }
    var ch = $('.dq-ch', n); if (!ch) return; var cs = getComputedStyle(ch); for (var k = 0; k < 4; k++) n.style.setProperty('--ch-c' + k, cs.getPropertyValue('--ch-c' + k));
    DQScopeChips($('.g-fcest', n), { label: t('aiu.fc.est'), plain: true, min: 2, value: String(FCS.pick), options: [0, 1, 2].map(function (i) { return { id: String(i), label: t('aiu.fc.m' + i) } }), onChange: function (id) { FCS.pick = +id; q._h = ''; qPaint() } });
    var pl = $('.dq-ch-p', n); if (pl && window.ResizeObserver) { q._fro = new ResizeObserver(function () { DQChart.fit(n) }); q._fro.observe(pl) }
    requestAnimationFrame(function () { DQChart.fit(n) });
  }
  function qHtml() {
    var B = bud(), h = '<div class="g-qhead"><div class="g-qtt"><b>' + esc(t('ai.title')) + '</b><small>' + esc(B ? t('aiu.readAt', { t: cbPuHM(B._at) }) : tz('t2.readAcc', { t: cbPuHM(Date.now()) })) + '</small></div><button type="button" class="round ctl-fill press g-qx" aria-label="' + esc(t('common.close')) + '" title="' + esc(t('common.close')) + '">' + (I('x') || I('close')) + '</button></div><div class="g-qbody">';
    if (!hasRead()) return h + '<p class="g-qnone">' + esc(t('aiu.none')) + '</p></div>';
    var F = fcData(), forecastRows = F ? fcRows(F) : [];
    if (F) h += fcBlock(F, forecastRows);
    var O = AIU.rows && aiuAllOut(AIU.rows), out = O ? '<p class="g-qout" role="status">' + esc(aiuOutText(O)) + '</p>' : '';
    if (!B) return h + estVerdict() + (poolSum('claude').ok > 0 ? out : '') + poolsTop(null) + pools(null) + '</div>';   /* Claude 池此刻全用完时结论已写恢复时刻，不再重复一行 */
    var G = lv(B), v = verdict(B, G, forecastRows[0]?.stop), C = B.capacity, pc = function (x) { return Math.max(0, Math.min(100, x / C * 100)) }, L = pc(B.remaining), Rs = pc(B.reserve),
      Nd = Math.min(pc(Math.min(B.need, Math.max(0, B.available))), Math.max(0, L - Rs)), spare = B.available - B.need, sp = N(B.reserve / C * 100), P = B.pools || {},
      pn = ['claude', 'gpt'].concat(Object.keys(P).filter(function (k) { return k !== 'claude' && k !== 'gpt' })).filter(function (k) { return P[k] && P[k].capacity > 0 }).map(function (k) { return t('aiu.unitPool', { name: t('aiu.pool.' + (k === 'claude' || k === 'gpt' ? k : 'etc')), n: P[k].accounts || 0, c: N(P[k].capacity) }) }).join(t('aiu.sep')),
      n = G.L.reduce(function (a, g) { return a + g.c.length }, 0) + G.O.c.length, held = G.L.reduce(function (a, g) { return a + g.held }, 0) + G.O.held;
    h += '<section class="g-qv ' + v.k + '" role="status"><b>' + esc(v.b) + '</b><p>' + esc(v.s) + '</p>' + (v.h ? '<p>' + esc(v.h) + '</p>' : '') + '</section>' + out;
    /* ② 两个池紧跟结论（原来在最底下）；原「合计余量」改叫「两池合计（停派线按它算）」，不再当一眼看的数 */
    h += poolsTop(B);
    h += '<section class="g-qsec"><div class="g-qrow"><b>' + esc(tz('t2.total')) + '</b><span>' + esc(t('aiu.totalS', { r: N(B.remaining), c: N(C), p: Math.round(B.remainingPct) })) + '</span></div>' +
      '<div class="g-qbar" role="img" aria-label="' + esc(t('aiu.totalA', { r: N(B.remaining), sp: sp })) + '"><i class="r" style="width:' + Math.min(Rs, L).toFixed(2) + '%"></i><i class="g" style="width:' + Nd.toFixed(2) + '%"></i><i class="b" style="width:' + Math.max(0, L - Rs - Nd).toFixed(2) + '%"></i></div>' +
      '<ul class="g-qlg"><li><i class="g"></i>' + esc(t('aiu.lg.need', { n: N(B.need) })) + '</li>' + (spare > 0 ? '<li><i class="b"></i>' + esc(t('aiu.lg.spare', { n: N(spare) })) + '</li>' : '') + (B.reserve > 0 ? '<li><i class="r"></i>' + esc(t('aiu.lg.reserve', { n: N(B.reserve), sp: sp })) + '</li>' : '') + '</ul><p class="g-qunit">' + esc(t('aiu.unit', { pools: pn, c: N(C) })) + '</p></section>';
    var row = function (g, name, num) {
      var z = !g.c.length, st = g.held ? '<small class="g-qst hold">' + esc(t('aiu.lvHeld', { n: g.held })) + '</small>' : '<small class="g-qst">' + esc(t(z ? 'aiu.lvNone' : 'aiu.lvGo')) + '</small>';
      return '<details class="li g-qli"' + (z ? ' data-empty="1"' : '') + ' data-g326lv="' + g.i + '"><summary><span class="g-qn">' + (num || '·') + '</span><span class="sxt">' + esc(name) + '</span><small>' + (z ? esc(t('aiu.lvNone')) : esc(t('aiu.cards', { n: g.c.length })) + ' · ' + esc(N(g.need))) + '</small>' + (z ? '' : st) + (z ? '<i class="g-icsp"></i>' : CHEV) + '</summary>' +
        (z ? '' : '<ol>' + g.c.map(function (c) { return '<li><b>' + esc(c.title || '—') + '</b><u>' + esc(stOf(c)) + '</u></li>' }).join('') + '</ol>') + '</details>';
    };
    h += '<section class="g-qsec"><div class="g-qrow"><b>' + esc(t('aiu.work')) + '</b><span>' + esc(t('aiu.workS', { n: n, need: N(B.need) })) + '</span></div><div class="grp g-qlv">' + G.L.map(function (g) { return row(g, t('aiu.lv.' + g.i), g.i + 1) }).join('') + row(G.O, t('aiu.lvOps'), 0) + '</div><p class="g-qunit">' + esc(t('aiu.lvNote', { n: held })) + '</p></section>';
    h += '<details class="g-qhow" data-g326how="1"><summary><b>' + esc(t('aiu.how')) + '</b>' + CHEV + '</summary><ul>' + howLis(B).map(function (x) { return '<li>' + esc(x) + '</li>' }).join('') + '</ul></details>';
    return h + pools(B) + '</div>';   /* 各户照原来放在最下面 */
  }
  /* 外屏（竖轴、没有 g293 外壳）：入口仍是竖轴里的额度圈，点了打开同一个面板；关闭钮放到竖轴最上面（8.8 第 4 条），面板只在自己里面滚。
     原生壳里由 chrome 声明只留关闭（chrDecl 的 aiuclose），网页自己的 #gQrx 在壳接住后收起（data-nc 含 aiuclose） */
  function railX(on) {
    var x = $('#gQrx');
    if (!on) { if (x) x.hidden = true; return }
    if (!x) { x = document.createElement('button'); x.id = 'gQrx'; x.type = 'button'; x.className = 'round glass press'; x.setAttribute('aria-label', t('common.close')); x.title = t('common.close'); x.innerHTML = I('x') || I('close'); document.body.appendChild(x) }
    x.hidden = false;
  }
  function chrSync() { if (typeof chrSoon === 'function') chrSoon() }
  window.T252Q = { open: function () { quotaOpen(true) }, close: function () { quotaOpen(false) }, est: estimate, pool: poolSum };
  addEventListener('click', function (e) { if (e.target.closest && e.target.closest('#gQrx')) T252Q.close() }, true);
  function claudePct() { var B = bud(), P = B && B.pools && B.pools.claude; if (P && P.capacity > 0) return P.remaining / P.capacity * 100; return poolSum('claude').pct }
  function entry() {
    $$('.cbpurow[data-cbpu="open"]').forEach(function (row) {
      var w = row.parentElement;
      if (!w || !w.classList.contains('g-purw')) { w = document.createElement('div'); w.className = 'g-purw'; row.parentNode.insertBefore(w, row); w.appendChild(row) }
      var s = $('.g-qr', w), shown = !!AIU.rows && AIU.rows.length && (cfOn() || cbS().demo), p = claudePct();
      if (!shown) { if (s) s.remove(); return }
      if (!s) { s = document.createElement('button'); s.type = 'button'; s.className = 'g-qr cap press'; s.title = t('ai.title'); w.appendChild(s) }
      var h = GAUGE(p == null ? 0 : p) + '<b>' + esc(tz('t2.entryPool')) + ' ' + (p == null ? '?' : Math.round(p) + '%') + '</b>', a = p == null ? t('ai.title') + '\uff1a' + t('ai.unknown') : tz('t2.entryA', { n: Math.round(p) });
      if (s._h !== h) { s._h = h; s.innerHTML = h } if (s.getAttribute('aria-label') !== a) s.setAttribute('aria-label', a);
    });
  }

  function qPaint() {
    var q = $('#gQ'); if (!q || q.hidden) return; var h = qHtml(); if (q._h === h) return;
    var b = $('.g-qbody', q), y = b ? b.scrollTop : 0, op = $$('details', q).map(function (d) { return d.open }); q._h = h; q.innerHTML = h;
    $$('details', q).forEach(function (d, i) { if (op[i]) d.open = true }); var b2 = $('.g-qbody', q); if (b2) b2.scrollTop = y;
    fcBind(q);
  }
  function quotaOpen(on) {
    var q = $('#gQ');
    if (!q) { q = document.createElement('aside'); q.id = 'gQ'; q.className = 'glass thick g-q'; q.setAttribute('aria-label', t('ai.title')); q.hidden = true; document.body.appendChild(q) }
    if (on) { var x = $('#cbW[aria-hidden=false] #cbwx'); if (x) x.click(); if (R.classList.contains('g-chat-open')) { var cb = $('#cbcb'); if (cb) cb.click() } }
    q.hidden = !on; R.classList.toggle('g-q-open', !!on); if (on) { q._h = ''; qPaint() } qSheet(); qCols(); if (on) edgeH();
    railX(!!on && R.classList.contains('rail')); chrSync();
  }
  /* 中档里让出检查器后看板栏不到 280（Duo 内屏竖）就改用面板：页首标题和按钮在 230 宽里摆不下 */
  function qSheet() {
    var q = $('#gQ'), rail = window.NWEB_NATIVE?.column;
    if (q) q.style.setProperty('--g-q-rail-right', rail?.side === 'right' && rail.width > 0 ? rail.width + 'px' : '0px');
    var cs = getComputedStyle(R), iw = parseFloat(cs.getPropertyValue('--g-insp-w')) || 400, gi = parseFloat(cs.getPropertyValue('--g-in')) || 8;
    var c = $('#chat'), cw = c ? c.getBoundingClientRect().width : 0;
    R.classList.toggle('g-q-sheet', !R.classList.contains('g293') || (!R.classList.contains('g-side') && !R.classList.contains('g-bot') && cw > 0 && (cw - iw - gi * 2) < 280));
  }
  /* 中宽档开检查器时请正式版按新宽度重排看板（放不下四栏就是整列，和打开卡片详情一样） */
  var qk = '';
  function qCols() {
    var on = R.classList.contains('g-q-open') && !R.classList.contains('g-bot') && !R.classList.contains('g-q-sheet') ? '1' : '';
    if (qk !== on) { qk = on; requestAnimationFrame(function () { requestAnimationFrame(function () { try { typeof cbPaint === 'function' && cbPaint() } catch (_) { } }) }) }
  }
  /* 入口：运行状况那一行旁边独立的一颗（圈＋百分比）；栏窄只留圈，再窄让出（运行状况那一行的字不被挤断） */
