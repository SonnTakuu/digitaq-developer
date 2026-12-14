/* 简报（页面菜单「简报」brief，T-092/T-095 卡片与历史）：从 nweb.tpl.html、board-home.js、board-home.css 原样搬出（t_18fe9387）；BPQ 占位在原位换回，产物与抽出前逐字节相同。 */
/*@@seg:b1*/
/* ---- T-092: the "while you were away" brief card (GET /api/digest, POST /api/digest/seen); owner only, never unread / sound / push.
   Cached copy first, silent refresh; a failed request hides the card. Collapsed state per device (localStorage dq-dg-open). ---- */
var DG={rng:"since",dr:"",d:null,off:false,open:null,nav:null,view:null,sent:{},tm:0,tmId:"",sy:0,req:0,hid:0,go:0},DGK=["done","advanced","started","waiting","soon"];
function dgOpen(){if(DG.open===null){var v=null;try{v=localStorage.getItem("dq-dg-open")}catch(_){}DG.open=v!=="0"}return DG.open}
function dgJ(x){return new Date(x).toLocaleString("sv-SE",{timeZone:"Asia/Tokyo"})}
function dgHm(x){var s=dgJ(x);return s.slice(0,10)===dgJ(Date.now()).slice(0,10)?s.slice(11,16):s.slice(5,10).replace("-","/")+" "+s.slice(11,16)}
function dgCache(r,d){try{var o=JSON.parse(localStorage.getItem("dq-dg")||"{}")||{};if(d===undefined)return o[r]||null;o[r]=d;localStorage.setItem("dq-dg",JSON.stringify(o))}catch(_){return null}}
function dgRange(d,hist){return hist?t("dg.rangeTo",{a:dgHm(d.from),b:dgHm(d.to)}):t("dg.range",{t:dgHm(d.from)})}
function dgItems(d){var P=d.prose&&d.prose.summary?'<p class="dgs">'+imesc(d.prose.summary)+"</p>":"",pi=d.prose&&d.prose.items||{},h=P;
 (d.projects||[]).forEach(function(p){var n=0,g=p.groups||{},b="";
  DGK.forEach(function(k){var L=g[k]||[];if(!L.length)return;n++;
   b+='<div class="dgg k-'+k+'"><h5>'+t("dg.g."+k)+"</h5>"+L.map(function(f){var x=pi[f.id]||f.text||"";
    if(!f.ticket)return '<p class="dgx">'+imesc(f.text)+"</p>";
    return'<button type="button" class="dgi press" data-dgt="'+imesc(f.ticket)+'" title="'+imesc(x)+'"><span class="dgn">'+imesc(f.ticket)+"</span>"+(f.cardId?'<span class="dgn c">'+imesc(f.cardId)+"</span>":"")+'<span class="dgx">'+imesc(x)+"</span></button>"}).join("")+"</div>"});
  h+=n?'<section class="dgp"><h4>'+imesc(p.label)+"</h4>"+b+"</section>":'<section class="dgp dgq"><h4>'+imesc(p.label)+"</h4><span>"+t("dg.none")+"</span></section>"});
 var T=d.totals||{};return h+dgJudg(d)+'<p class="dgf">'+imesc(t("dg.total",{a:T.done||0,b:T.advanced||0,c:T.linesDoing||0}))+"</p>"}
/* T-095: "what the team judged" in the brief card. The data is the Supervisor's own judgment messages (d.judgments: options, answer); the buttons are the same
   ones as in the Supervisor conversation (svpick -> POST /api/collab/sv/<msg>/pick, one state in SV.d), so answering in either place shows in both. Nothing here is written in the UI. */
function dgJTix(j){var r=[j.ticket].concat(j.refs||[]).filter(function(x){return/^T-\d+$/.test(x||"")});return r[0]||""}
function dgJWhy(x){var L=String(x||"").replace(/[*_`#>\[\]]/g,"").split("\n").map(function(l){return l.replace(/\s+/g," ").trim()}).filter(Boolean);return(L.filter(function(l){return l.length>12})[0]||L[0]||"").slice(0,80)}
function dgJudg(d){var L=d.judgments||[];if(!L.length)return"";
 return'<section class="dgp dgj"><h4>'+imesc(t("dg.judge",{n:L.length}))+"</h4>"+L.map(function(j){if(SV.d[j.msgUid]===undefined)SV.d[j.msgUid]=JSON.parse(JSON.stringify(j));var s=SV.d[j.msgUid]||j,tk=dgJTix(j),a=s.answer&&s.answer.optionKey,id=imesc(j.msgUid);
  return'<div class="dgjr"><div class="dgjt">'+(tk?'<button type="button" class="dgn press" data-dgt="'+imesc(tk)+'">'+imesc(tk)+"</button>":"")+'<span class="dgjx" title="'+imesc(dgJWhy(j.text))+'">'+imesc(dgJWhy(j.text))+'</span></div><div class="svbt">'+
   (j.options||[]).map(function(o,i){var on=a===o.key;return'<button type="button" class="cbb press'+(a?(on?" sel":" dim"):(i===0?" pri":""))+'" data-svpick="'+id+'" data-svkey="'+imesc(o.key)+'"'+(a&&!on?" disabled":"")+(on?' aria-pressed="true"':"")+">"+(on?CBI.done:"")+"<span>"+imesc(o.label)+"</span></button>"}).join("")+
   '<button type="button" class="cbb press" data-dgsay="'+id+'">'+imesc(t("sv.say"))+"</button></div></div>"}).join("")+"</section>"}
function dgJSeed(d){((d&&d.judgments)||[]).forEach(function(j){SV.d[j.msgUid]=JSON.parse(JSON.stringify(j))})}
function dgSay(id){svOpen("sv");var n=0;(function go(){if(!svIs(CH.cur)||!CH.cv[CH.cur]||++n>40)return;if(!$("imta")||!imfm(CH.cur,id)){setTimeout(go,150);return}CH.rp=id;CH.ed=null;imPaintIn();var ta=$("imta");ta&&ta.focus({preventScroll:true})})()}
function dgNavHtml(){var N=DG.nav;if(!N.days)return'<p class="dgz">…</p>';
 if(N.day===null||N.day===undefined)return N.days.length?N.days.map(function(x){return'<button type="button" class="dgd press" data-dgday="'+imesc(x)+'"><span>'+imesc(x)+"</span>"+CBI.right+"</button>"}).join(""):'<p class="dgz">'+t("dg.hist.none")+"</p>";
 if(!N.items)return'<p class="dgz">…</p>';
 return N.items.length?N.items.map(function(d,i){var T=d.totals||{};return'<button type="button" class="dgd press" data-dgv="'+i+'"><span>'+imesc(dgHm(d.seenAt||d.to).slice(-5)+" · "+t("dg.rangeTo",{a:dgHm(d.from),b:dgHm(d.to)}))+"</span>"+CBI.right+"</button>"}).join(""):'<p class="dgz">'+t("dg.hist.none")+"</p>"}
function dgHtml(){var d=DG.view||DG.d;if(CB.page!=="digest"||!cfOn()||DG.off||!d)return'<div id="dgc" hidden></div>';var open=dgOpen();
 var ctl=DG.nav||DG.view?'<div class="dgk"><button type="button" class="press" data-dg="back">'+CBI.right.replace("<svg",'<svg style="transform:rotate(180deg)"')+"<span>"+t("dg.back")+"</span></button></div>"
  :'<div class="dgk"><button type="button" class="press" data-dg="today" aria-pressed="'+(DG.rng==="today")+'">'+t("dg.today")+'</button><button type="button" class="press" data-dg="24h" aria-pressed="'+(DG.rng==="24h")+'">'+t("dg.h24")+'</button><i class="dgsp"></i><button type="button" class="press" data-dg="hist">'+t("dg.hist")+"</button></div>";
 return'<section id="dgc" class="dgc" aria-label="'+t("dg.title")+'"><button type="button" class="dgh press" data-dg="fold" aria-expanded="'+open+'"><b>'+t("dg.title")+"</b><span>"+imesc(DG.view?dgRange(d,1):DG.nav?t("dg.hist"):dgRange(d))+"</span>"+CBI.down+"</button>"+
  (open?ctl+'<div class="dgb" id="dgb">'+(DG.nav&&!DG.view?dgNavHtml():dgItems(d))+'<i class="dgend" aria-hidden="true"></i></div>':"")+"</section>"}
function dgPaint(){if(CB.page==="digest")cbPaint();dgAfter()}
function dgSeen(id){if(DG.sent[id])return;DG.sent[id]=1;cfReq("POST","/api/digest/seen",{id:id}).then(noop,function(){delete DG.sent[id]})}
function dgShown(){var el=$("dgc");return!!(el&&!el.hidden&&(!el.checkVisibility||el.checkVisibility())&&dgOpen()&&DG.d&&!DG.view&&!DG.nav&&!document.hidden&&!CB.det&&!CB.chat)}
var DGIO;/* 简报卡底部渐隐：末尾哨兵 .dgend 还看不见＝下面还有（IntersectionObserver，不量坐标） */
function dgFade(b){if(DGIO)DGIO.disconnect();var e=b.querySelector(".dgend");if(!e||!window.IntersectionObserver){b.classList.remove("more");return}DGIO=new IntersectionObserver(function(es){b.classList.toggle("more",!es[es.length-1].isIntersecting)},{root:b});DGIO.observe(e)}
/* An ellipsis stays painted at the original line end during a pan in some engines. */
function dgTitleScroll(e){var x=e.target;if(x.matches(".dgi>span.dgx"))x.classList.toggle("dgx-panned",x.scrollLeft!==0)}
function dgAfter(){var b=$("dgb");if(b){b.addEventListener("scroll",dgTitleScroll,true);b.scrollTop=DG.sy;dgFade(b)}
 if(!dgShown()||DG.sent[DG.d.id]){clearTimeout(DG.tm);DG.tmId="";return}
 if(DG.tmId===DG.d.id)return;clearTimeout(DG.tm);var id=DG.tmId=DG.d.id;DG.tm=setTimeout(function(){DG.tmId="";if(DG.d&&DG.d.id===id&&dgShown())dgSeen(id)},3000)}
function dgLoad(){if(!cfOn())return;var r=DG.rng,n=++DG.req;
 if(DG.dr!==r){var c=dgCache(r);if(c){DG.d=c;DG.dr=r;DG.off=false;dgPaint()}}
 function bad(){if(n!==DG.req)return;DG.off=true;DG.d=null;DG.dr="";dgPaint()}
 cfReq("GET","/api/digest?range="+r).then(function(x){if(n!==DG.req)return;var d=x.j;if(!d||!d.projects)return bad();DG.d=d;DG.dr=r;DG.off=false;dgJSeed(d);dgCache(r,d);dgPaint()},bad)}
function dgNavGo(){DG.sy=0;dgPaint()}
addEventListener("click",function(e){var b=e.target.closest&&e.target.closest("[data-dg],[data-dgt],[data-dgday],[data-dgv],[data-dgsay]");if(!b)return;var D=b.dataset;
 if(D.dgsay){e.preventDefault();e.stopPropagation();dgSay(D.dgsay);return}
 if(D.dgt){if(!DG.view&&DG.d)dgSeen(DG.d.id);if(cbTix(D.dgt))cbOpen(D.dgt);return}
 if(D.dgday){DG.nav.day=D.dgday;DG.nav.items=null;dgNavGo();cfReq("GET","/api/digest/history?day="+encodeURIComponent(D.dgday)).then(function(r){if(DG.nav&&DG.nav.day===D.dgday){DG.nav.items=r.j&&r.j.items||[];DG.nav.items.forEach(dgJSeed);dgNavGo()}},function(){DG.nav=null;dgNavGo()});return}
 if(D.dgv!==undefined){DG.view=DG.nav.items[+D.dgv]||null;dgNavGo();return}
 var a=D.dg;if(a==="fold"){DG.open=!dgOpen();try{localStorage.setItem("dq-dg-open",DG.open?"1":"0")}catch(_){}DG.sy=0;dgPaint();return}
 if(a==="today"||a==="24h"){DG.rng=DG.rng===a?"since":a;DG.sy=0;dgLoad();dgPaint();return}
 if(a==="hist"){DG.nav={days:null,day:null,items:null};dgNavGo();cfReq("GET","/api/digest/history/days").then(function(r){if(DG.nav){DG.nav.days=r.j&&r.j.days||[];dgNavGo()}},function(){DG.nav=null;dgNavGo()});return}
 if(a==="back"){if(DG.view)DG.view=null;else if(DG.nav&&DG.nav.day)DG.nav.day=null,DG.nav.items=null;else DG.nav=null;dgNavGo()}},true);
addEventListener("scroll",function(e){if(e.target&&e.target.id==="dgb"){DG.sy=e.target.scrollTop}},true);
document.addEventListener("visibilitychange",function(){if(document.hidden){DG.hid=Date.now();return}if(DG.hid&&Date.now()-DG.hid>6e5)dgLoad();dgAfter()});
var dg0paint=cbPaint;cbPaint=function(){var r=dg0paint.apply(this,arguments);if(cfOn()&&!DG.go){DG.go=1;dgLoad();if(CB.page==="feed")fdLoad()}dgAfter();return r};
