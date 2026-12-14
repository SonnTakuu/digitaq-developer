/* 弹层组（T-408 t_8618439f）：灵感详情的动作、新建项目面板、工单编号跳转框、通知条——从 board-home.js / board-legacy.js / nweb.tpl.html 原样搬出，占位 /*{{POP:文件#段}}*/ 原位换回（构建 pages_inline.py）。 */
/*@@seg:idea*/
function cfIdeaAct(id,a){var det="idea:"+id;if(CFL.ideaAct===id)return;CFL.ideaAct=id;var ib={clientId:cfCid("i"),action:a};svcRetry(function(){return cfReq("POST","/api/collab/ideas/"+encodeURIComponent(id)+"/action",ib)}).then(function(r){CFL.ideaAct=null;if(r.j&&r.j.idea)cfIdea(r.j.idea);
   if(a==="drop"){if(CB.det===det)cbClose();cbFlash({text:t("cb.fl.dropped"),go:det,goL:t("cb.idea.find")})}
   if(a==="restore")toast(t("cb.idea.restored"));
   if(a==="make_ticket")cbFlash({text:t("cf.fl.asked")});cfPaint()},
  function(e){CFL.ideaAct=null;toast(e.code==="bad_transition"?t("cf.e.idea"):errText(e));cfLoad(true)})}
function cfNewIdea(ta,done){
 var tx=ta?ta.value.trim():"",fromBar=ta&&ta.id==="imta",k=CH.cur;
 if(!tx||CFL.newBusy||!fromBar&&CFL.transcribing)return;
 if(Array.from(tx).length>2000){toast(t("cb.ideaTooLong"));return}
 CFL.newBusy=true;if(!fromBar)cbSyBtn();
 /* T-275 (prototype step 3): no project unless he picks one in the window ("挂到项目（可不挂）"); the bar's quick idea takes none */
 var pj=!fromBar&&IDQ.pj&&cbPj(IDQ.pj)?IDQ.pj:null,original=ta.value;
 var nb={clientId:cfCid("n"),text:tx,project:pj};
 if(idqOffline(nb,function(){CFL.newBusy=false;if(fromBar){var c0=$("imta");if(c0&&c0.value===original){c0.value="";CH.draft[k]="";imgrow();imbtn()}}else{CFL.nw="";IDQ.pj=null;if(CB.det==="idea:+")cbClose()}}))return;
 svcRetry(function(){return cfReq("POST","/api/collab/ideas",nb)}).then(function(r){
   CFL.newBusy=false;if(!fromBar)IDQ.pj=null;
   if(fromBar){var current=$("imta");if(CH.cur===k&&current&&current.value===original){current.value="";CH.draft[k]="";imgrow();imbtn();jbPaint()}}
   if(done&&r.j&&r.j.idea)done(r.j.idea);
   if(!fromBar&&CFL.nw===original){CFL.nw="";if(CB.det==="idea:+")cbClose()}
   if(r.j&&r.j.idea){cfIdea(r.j.idea);cbHi(r.j.idea.id)}
   if(CH.cur===k){CB.col="idea";cbFlash({text:t("cf.fl.ideaNew")});cfPaint()}
 },function(e){CFL.newBusy=false;if(CB.det==="idea:+")cbPaintWin();toast(errText(e))});
}
/*@@seg:nb*/
/* the quiet bar on the board: only in the native shell, only until it is answered (turned on, or closed with ×) */
function cfNbWant(){var st=CFPUSH.st&&CFPUSH.st.state;if(!cfOn()||!cfNat())return false;if(CFPUSH.msg)return true;return st==="ask"&&cfLs("nweb.cf.nb")!=="done"}
function cfNbH(){var k=CFPUSH.msg,x,btn="";
 if(CFPUSH.busy)x=t("cf.nb.asking");
 else if(k==="on")x=t(CFPUSH.reg==="ok"?"cf.nb.on":CFPUSH.reg==="off"?"cf.nb.srvOff":CFPUSH.reg==="fail"?"cf.nb.regFail":"cf.nb.asking");else if(k==="pending")x=t("cf.nb.pending");
 else if(k==="denied"){x=t("cf.nb.denied");btn='<button class="press" data-cfnb="set">'+t("cf.nb.openSet")+"</button>"}
 else if(k==="no_entitlement")x=t("cf.nb.noEnt");else if(k)x=t("cf.nb.failed");
 else{x=t("cf.nb.ask");btn='<button class="press pri" data-cfnb="on">'+t("cf.nb.turnOn")+"</button>"}
 return'<div class="glass cap cfnb" id="cfnb" role="status"><i class="cfnbi">'+CFI.bell+"</i><span>"+imesc(x)+"</span>"+btn+'<button class="press x" data-cfnb="x" aria-label="'+t("cb.close")+'">'+IC.x+"</button></div>"}
function cfNbPaint(){var root=$("chat"),e=$("cfnb"),want=cfNbWant()&&!!root&&!!$("cbB")&&CB.k===CH.cur&&!CB.chat;if(!want){if(e)e.remove();return}
 var h=cfNbH();if(e&&e._h===h){root.style.setProperty("--cfnbh",e.offsetHeight+"px");return}if(e)e.remove();var w=document.createElement("div");w.innerHTML=h;e=w.firstChild;e._h=h;root.appendChild(e);root.style.setProperty("--cfnbh",e.offsetHeight+"px");glassUp()}
var cf0paint2=cbPaint;cbPaint=function(){var r=cf0paint2.apply(this,arguments);if(cfOn()&&cfNat()&&!CFPUSH.st&&!CFPUSH.asked){CFPUSH.asked=1;cfNatSync()}cfNbPaint();return r};
/*@@seg:jb*/
/* ================= b102 (lane JB1, 2026-11-18): the ticket number as the one stable name + the board's bottom bar as a jump box =================
   产品决定: "the PM says card C-031 but I cannot find it" and "the bar at the bottom of the board: type a number, see its title,
   Enter goes there; anything else is sent to the PM as before". 11-18 20:20: "the number must stay the same for the whole life of a task" ->
   a card is shown as a step of its ticket: "T-037 · <kind> card · version 2" (version = ordinal among the ticket's cards of that kind, withdrawn
   and answered ones included, oldest = 1; shown when > 1 or when there is more than one). The C number stays in jump targets and accessibility descriptions. Previously it was shown at the
   bottom of the card in the window, in a history row's detail, and as the accessible description. Details and decisions: JB1-DELIVERY.md.
   A. Card tiles (waiting list, answered fold) lead with the T number; the window's card block / answered block / step entries / withdrawn
      lines carry kind + version; numbers quoted in PM messages (T, or C shown as its T) become chips.
   B. Only the board's own bottom bar (#imta while the board is showing, no window open): exact number -> grey ghost title after the text +
      "Enter opens"; Enter = open (C = its ticket window, scrolled to and focused on that card); send button still sends; Shift+Enter newline;
      Escape dismisses the match; ArrowRight at the end writes the canonical number into the box. IME composition never jumps.
      Auto-focus only where a hardware keyboard is likely; never steals focus, never scrolls.
   Nothing in b90 / b91 is edited: cbCardRow / cbPaintWin / cbPaint / cbOpen / cbClose / imPaintIn / cfApply are wrapped here (each falls through when off). */
var JB={xc:{},sw:0,swp:null,go:null,hw:false,comp:false,ce:0,esc:null,m:null,none:null,from:false,k0:null,said:"",want:null};
function jbUp(id){return String(id||"").toUpperCase()}
/* lenient: full-width -> half-width (NFKC), no spaces, no hyphen-like characters, any case; leading zeros do not matter */
/* (the character classes are built from char codes: the build's i18n check rejects CJK characters in the code, and it sees \u escapes as them) */
var JBWS=new RegExp("[\\s"+String.fromCharCode(0x3000)+"]+","g"),JBDASH=new RegExp("[-_."+String.fromCharCode(0x2010)+"-"+String.fromCharCode(0x2015,0x2212,0x30fc,0xff70)+"]","g");
function jbNorm(x){x=String(x||"");try{x=x.normalize("NFKC")}catch(_){}return x.replace(JBWS,"").replace(JBDASH,"").toLowerCase()}
function jbKey(id){var m=/^([TCI])-?0*(\d+)$/i.exec(String(id||""));return m?m[1].toLowerCase()+(+m[2]):null}
function jbPad(n){n=String(n);return n.length<3?("00"+n).slice(-3):n}
/* raw text -> null (not a number at all) | {none:1,id} (a number nothing has) | {k:"t"|"c"|"i",id,o,tid} */
function jbFind(raw){raw=String(raw||"");if(!raw.trim()||/[\r\n]/.test(raw)||raw.length>24)return null;var m=/^([tci])0*(\d{1,6})$/.exec(jbNorm(raw));if(!m||+m[2]===0)return null;
 var key=m[1]+(+m[2]),s=cbS(),hit=null;if(!s)return null;
 if(m[1]==="t")(s.tickets||[]).forEach(function(x){if(!hit&&jbKey(x.id)===key)hit={k:"t",id:x.id,o:x,tid:x.id}});
 else if(m[1]==="c")(s.cards||[]).concat(s.wd||[]).concat(s.live?Object.keys(JB.xc).map(function(k){return JB.xc[k]}):[]).forEach(function(x){if(!hit&&jbKey(x.id)===key&&cbTix(x.ticket))hit={k:"c",id:x.id,o:x,tid:x.ticket}});
 else(s.ideas||[]).forEach(function(x){if(!hit&&jbKey(x.id)===key)hit={k:"i",id:x.id,o:x,tid:"idea:"+x.id}});
 return hit||{none:1,id:m[1].toUpperCase()+"-"+jbPad(+m[2]),c:m[1]==="c"}}
/* live: the board only carries pending cards and the 20 last answered ones; withdrawn and older cards come from the ticket details (O3).
   They are read for all tickets on the board in the background (at most once a minute, after a board load, and at once when an unknown C
   number is typed), kept apart from b91's detail cache: needed for the version ordinals and for C numbers the PM quotes. */
function jbSweep(force){if(!(cbOn()&&API.live&&typeof cfReq==="function"))return null;if(JB.swp)return JB.swp;if(Date.now()-JB.sw<(force?5000:60000))return null;JB.sw=Date.now();
 var L=(cbS().tickets||[]).map(function(x){return x.id}),i=0,X={};
 var one=function(){var id=L[i++];if(!id)return Promise.resolve();return cfReq("GET","/api/collab/tickets/"+encodeURIComponent(id)).then(function(r){((r.j||{}).cards||[]).forEach(function(x){X[x.id]=cfCard(x)})},noop).then(one)};
 JB.again=0;JB.swp=Promise.all([one(),one(),one(),one()]).then(function(){JB.xc=X;JB.swp=null;if(JB.again){JB.again=0;JB.sw=0;setTimeout(function(){jbSweep(false)},0)}if(CB.k===CH.cur&&$("cbB"))cbPaint();else jbPaint();var g=JB.go;JB.go=null;if(g){if(JB.m&&g===($("imta")||{}).value)jbGo(JB.m);else if(g===($("imta")||{}).value)imsendText()}});return JB.swp}
/* the board was fetched again: a swept card that was pending and is no longer on the board has changed (withdrawn / answered) -> drop it
   until the next sweep; then sweep again (throttled) */
if(typeof cfApply==="function"){var jb0apply=cfApply;cfApply=function(b){var on={};((b&&b.cards)||[]).forEach(function(x){on[x.id]=1});var gone=0;Object.keys(JB.xc).forEach(function(k){var c=JB.xc[k];if(!c.wd&&!c.ans&&!on[k]){delete JB.xc[k];gone++}});
 var r=jb0apply.apply(this,arguments);if(gone){JB.sw=0;if(JB.swp)JB.again=1}setTimeout(function(){jbSweep(false)},400);return r}}   /* a card left the board: look again now */
/* all cards the page knows: the board / store first (fresher), then the swept ones */
function jbCards(){var s=cbS(),M={};(s.cards||[]).concat(s.wd||[]).forEach(function(c){M[c.id]=c});if(s.live)Object.keys(JB.xc).forEach(function(k){if(!M[k])M[k]=JB.xc[k]});return Object.keys(M).map(function(k){return M[k]})}
/* version of a card within its ticket and kind: 0 = the only one (no "version" shown) */
function jbVer(c){var L=jbCards().filter(function(x){return x.ticket===c.ticket&&x.kind===c.kind}).sort(function(a,b){return(a.at||0)-(b.at||0)||(jbKey(a.id)>jbKey(b.id)?1:-1)}),i=L.map(function(x){return x.id}).indexOf(c.id),n=i<0?L.length+1:i+1;return n>1||L.length>1?n:0}
/* "<kind card> · version 2" (+ " · withdrawn / answered" with st) */
function jbCardName(c,st){var v=jbVer(c);return cbKind(c.kind)+(v?" · "+t("jb.ver",{n:v}):"")+(st?(c.wd?" · "+t("jb.wd"):c.ans?" · "+t("jb.ans"):""):"")}
function jbTitle(h){if(h.k==="t")return h.o.title||"";if(h.k==="i")return t("jb.idea")+" · "+(h.o.title||"");var tk=cbTix(h.o.ticket)||{};
 return t("jb.cghost",{id:jbUp(tk.id||h.o.ticket),title:tk.title||"",card:jbCardName(h.o,true)})}
/* the bar is the jump box only on the board itself (all projects or one project), never in an ordinary chat, never inside a window */
function jbOn(){var ta=$("imta");return!!(ta&&S.g===3&&cbOn()&&cbProj()&&$("cbB")&&CB.k===CH.cur&&!CB.det&&(!CB.chat||cbSplitOk())&&!CH.ed&&!(CH.rec&&CH.rec.k===CH.cur))}
/* a hardware keyboard is likely: fine pointer with hover (desktop, iPad with trackpad), or a key was pressed while no text field had focus
   (only a hardware keyboard can do that on a phone / iPad). The native iPhone shell and phone-size touch screens never count by themselves. */
function jbEditable(e){return!!(e&&(e.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName)))}
addEventListener("keydown",function(e){if(!jbEditable(e.target)&&e.key&&(e.key.length===1||/^(Tab|Arrow|Enter|Escape)/.test(e.key)))JB.hw=true},true);
/* ---- the ghost: an aria-hidden layer over the textarea with the same box and font; the typed text is mirrored transparent, the title follows ---- */
function jbLr(x){var l=$("jblr");if(!l){l=document.createElement("div");l.id="jblr";l.className="jbsr";l.setAttribute("role","status");l.setAttribute("aria-live","polite");document.body.appendChild(l)}
 if(JB.said!==x){JB.said=x;l.textContent=x}}
document.addEventListener("input",function(e){if(e.target.id==="imta"){if(JB.esc!==e.target.value)JB.esc=null;jbPaint()}},true);
document.addEventListener("compositionstart",function(e){if(e.target.id==="imta"){JB.comp=true;jbPaint()}},true);
document.addEventListener("compositionend",function(e){if(e.target.id==="imta"){JB.comp=false;JB.ce=Date.now();setTimeout(jbPaint,0)}},true);
addEventListener("dqresize",function(){if($("jbg"))jbPlace()});   /* B4.3 容器事件，不再自己听窗口 resize */
/* keys of the bar (window capture: before the chat's own Enter = send on document) */
addEventListener("keydown",function(e){var ta=e.target;if(!ta||ta.id!=="imta"||S.g!==3)return;
 if(e.isComposing||e.keyCode===229||JB.comp)return;   /* the Enter that confirms a Chinese / Japanese composition neither jumps nor (chat) sends */
 if(e.key==="Enter"&&Date.now()-JB.ce<80)return;    /* Safari: compositionend arrives just before that Enter */
 var mod=e.shiftKey||e.metaKey||e.ctrlKey||e.altKey;
 if(e.key==="Escape"&&(JB.m||JB.none)&&!mod){e.preventDefault();e.stopPropagation();JB.esc=ta.value;jbPaint();return}
 if(e.key==="Enter"&&!mod&&JB.none&&JB.swp&&jbOn()){e.preventDefault();e.stopPropagation();JB.go=ta.value;return}   /* still looking the number up: Enter waits for the answer (then opens it, or sends) */
 if(!JB.m||!jbOn())return;
 if(e.key==="Enter"&&!mod){e.preventDefault();e.stopPropagation();jbGo(JB.m);return}
 if(e.key==="ArrowRight"&&!mod&&ta.selectionStart===ta.selectionEnd&&ta.selectionEnd===ta.value.length){var x=jbUp(JB.m.id);if(ta.value!==x){e.preventDefault();ta.value=x;CH.draft[CH.cur]=x;imgrow();imbtn();try{ta.setSelectionRange(x.length,x.length)}catch(_){}jbPaint()}}},true);
function jbGo(h){var ta=$("imta");if(ta){ta.value="";CH.draft[CH.cur]="";imgrow();imbtn()}JB.esc=null;jbPaint();JB.from=true;
 JB.want=h.k==="c"?{id:jbUp(h.id),kind:h.o.kind,t:Date.now()}:null;cbOpen(h.tid)}
/* ---- the ticket number leads; kind + version; the C number only as a muted detail and the accessible description ---- */
function jbTChip(tid,cls){return'<small class="cbid jbid kit-tag'+(cls?" "+cls:"")+'" data-jbid="'+imesc(jbUp(tid))+'">'+imesc(jbUp(tid))+"</small>"}
function jbVerH(c){var v=jbVer(c);return v?'<span class="jbv">'+imesc(t("jb.ver",{n:v}))+"</span>":""}
var jb0row=cbCardRow;cbCardRow=function(c){var h=jb0row.apply(this,arguments);if(!c||!c.id)return h;
 h=h.replace('<div class="cbc1h">',function(){return cbSaidLine(c)+'<div class="cbc1h">'});var v=jbVerH(c);if(v)h=h.replace(/(<div class="cbc1h">(?:(?!<\/span>)[\s\S])*?<span class="cbchip [^"]*"[^>]*>[\s\S]*?<\/span>)/,"$1"+v);
 return h.replace(/^<div class="cbc1/,'<div data-jbc="'+imesc(jbUp(c.id))+'" class="cbc1')};
/* numbers quoted in a message text become chips: a T number as it is, a C number as its ticket (T-…, the card in the label); in the window
   a chip is a button that opens it (a C chip opens the ticket on that card) */
function jbRefs(root,btn){if(!root)return;if(root._h===undefined)root._h=root.outerHTML;   /* T-097: dqMorph leaves it alone while its HTML stays the same */var W=document.createTreeWalker(root,NodeFilter.SHOW_TEXT,null),L=[],n;while((n=W.nextNode()))if(/[TCI]-\d/i.test(n.nodeValue)&&!(n.parentNode.closest&&n.parentNode.closest(".jbid,.jbref")))L.push(n);
 L.forEach(function(n){var s=n.nodeValue,re=/(^|[^A-Za-z0-9])([TCItci]-\d{2,6})(?![A-Za-z0-9])/g,out="",last=0,mm,hit=0;
  while((mm=re.exec(s))){var id=mm[2],h=jbFind(id);if(!h||h.none)continue;var st=mm.index+mm[1].length,shown=h.k==="c"?jbUp(h.o.ticket)+" "+jbCardName(h.o,false):jbUp(h.id),
    lab=h.k==="c"?t("jb.open",{id:jbUp(h.o.ticket),x:jbCardName(h.o,true)}):t("jb.open",{id:jbUp(h.id),x:jbTitle(h)});out+=imesc(s.slice(last,st));
   out+=btn?'<button type="button" class="jbref kit-tag press" data-jbgo="'+imesc(id)+'" aria-label="'+imesc(lab)+'">'+imesc(shown)+"</button>":'<span class="jbref kit-tag" title="'+imesc(lab)+'">'+imesc(shown)+"</span>";last=st+id.length;hit=1}
  if(!hit)return;out+=imesc(s.slice(last));var sp=document.createElement("span");sp.innerHTML=out;n.parentNode.replaceChild(sp,n)})}
/* The window shows the ticket number and card version. Keep card IDs on targets for existing deep links. */
function jbWin(){var W=$("cbW"),id=CB.det;if(!W||!id||id==="proj"||id.indexOf("idea:")===0)return;var tk=cbTix(id);if(!tk)return;var s=cbS();
 var pc=cbCardOf(id,null,true),dk=W.querySelector(".cbwh .cbdk");
 if(pc&&dk&&!dk.dataset.jbc){dk.dataset.jbc=jbUp(pc.id);dk.tabIndex=-1;var kc=dk.querySelector(".cbchip");if(kc)kc.insertAdjacentHTML("afterend",jbVerH(pc));
 }
 if(!pc){var la=s.cards.filter(function(x){return x.ticket===id&&x.ans}).sort(function(a,b){return b.ans.at-a.ans.at})[0],dn=W.querySelector(".cbwv > .cbdone");
  if(la&&dn&&!dn.dataset.jbc){var b=dn.querySelector("b");if(b)b.insertAdjacentHTML("beforebegin",'<span class="jbcard">'+imesc(jbCardName(la,false))+"</span>");dn.dataset.jbc=jbUp(la.id);dn.tabIndex=-1}}
 var f=CBD.flow(tk);[].forEach.call(W.querySelectorAll(".cbflow > li"),function(li,i){var k=f[i],a=k&&CBSTEP[k]&&cbArt(tk,k);if(!a||a.t!=="card"||li.dataset.jbc)return;li.dataset.jbk=a.o.kind;
  var x=li.querySelector(".cbfa,.cbfl2");if(!x)return;var v=jbVer(a.o);if(v){var tn=x.firstChild,kn=cbKind(a.o.kind);if(tn&&tn.nodeType===3&&tn.nodeValue.indexOf(kn)===0)tn.nodeValue=kn+" · "+t("jb.ver",{n:v})+tn.nodeValue.slice(kn.length)}
  li.dataset.jbc=jbUp(a.o.id);li.tabIndex=-1;if(x.classList.contains("cbfa"))li.dataset.jbx=x.dataset.cbexp||"";
 });
 var wd=(s.wd||[]).filter(function(c){return c.ticket===id});[].forEach.call(W.querySelectorAll(".cfwd"),function(p,i){var c=wd[i];if(!c||p.dataset.jbc)return;var v=jbVer(c);
  if(v)p.insertAdjacentHTML("afterbegin",'<span class="jbcard">'+imesc(t("jb.ver",{n:v}))+"</span>");p.dataset.jbc=jbUp(c.id);p.tabIndex=-1});
 jbHist(W,tk);
 [].forEach.call(W.querySelectorAll(".cbtm .cbmd"),function(p){jbRefs(p,true)})}
/* the ticket's card history: every card it has had, oldest first, "<kind> · version n · answered / withdrawn / waiting for you" + what happened
   Shown once the ticket has an answered or withdrawn card, below the steps fold;
   it replaces b91's one-line withdrawn notes (same content). */
function jbHist(W,tk){var L=jbCards().filter(function(c){return c.ticket===tk.id}).sort(function(a,b){return(a.at||0)-(b.at||0)});if(!L.some(function(c){return c.ans||c.wd})||W.querySelector(".jbhist"))return;
 var sec=W.querySelector(".cbhistory");if(!sec)return;
 var h='<div class="jbhist"><h5>'+imesc(t("jb.hist"))+'</h5><ol class="jbhl">'+L.map(function(c){var st=c.wd?t("jb.wd"):c.ans?t("jb.ans"):t("jb.pend"),d=c.wd?(c.wr||""):c.ans?cbAnsSaid(c):(c.todo||"");
  var key="release-history:"+c.id,log=c.kind==="release"&&c.releaseLog&&(c.ans||c.wd)?'<details class="cbTicketAll" data-jbrel="1" data-cbdetails="'+imesc(key)+'"'+(CB.exp[key]?" open":"")+'><summary>'+imesc(t("cb.release.version",{v:c.releaseLog.version}))+"</summary>"+cbReleaseLog(c,false)+cbReleaseLog(c,true)+"</details>":"";
  return'<li class="jbh1'+(c.wd?" wd":c.ans?"":" pend")+'" data-jbc="'+imesc(jbUp(c.id))+'" tabindex="-1"><div class="jbh1t"><b>'+imesc(jbCardName(c,false))+'</b><span class="jbhs">'+imesc(st)+"</span>"+(c.at?"<time>"+imesc(pjAgo(c.at))+"</time>":"")+'</div>'+(d?'<p class="jbhd">'+imesc(d)+"</p>":"")+log+"</li>"}).join("")+"</ol></div>";
 sec.insertAdjacentHTML("beforeend",h);[].forEach.call(W.querySelectorAll(".cfwd"),function(p){p.hidden=true;p.removeAttribute("data-jbc")})}
/* after a jump to a card: scroll the window to it (inside the window only, never the page), mark it and put focus on it */
var jb0win=cbPaintWin;cbPaintWin=function(){var r=jb0win.apply(this,arguments);if(!CB.det)JB.from=false;try{jbWin();if(!JB.inOpen)jbWant()}catch(_){}return r};
/* T-135: the header's tag row stays on one line; tags that do not fit fold into "+N" (after jbWin, which adds the card version to the row) */
   /* even the first tag alone is too wide (large text, long project name): it ends in an ellipsis */
addEventListener("click",function(e){var b=e.target.closest&&e.target.closest("#cbW .cbdkn");if(!b)return;e.stopPropagation();var M=$("chm");   /* "+N": the folded tags as capsules in the usual menu */
 if(M&&!M.hidden&&M.dataset.k==="cbdk")chmenu();else chmenu(cbDkHid(b).map(function(x){return mrow('role="menuitem"',"",x.outerHTML.replace(/ hidden(="")?/,""))}).join(""),b,{k:"cbdk",gap:8})},true);
/* cbOpen ends by focusing the close button and scrolling to the top: the jump target is applied after it */
var jb0open=cbOpen;cbOpen=function(id){JB.inOpen=1;var r;try{r=jb0open.apply(this,arguments)}finally{JB.inOpen=0}try{jbWant()}catch(_){}return r};
/* the board: quoted numbers in the previews; the bar's placeholder says it takes numbers; first paint of a board = focus the bar (keyboard only) */
var jb0paint=cbPaint;cbPaint=function(){var r=jb0paint.apply(this,arguments);try{[].forEach.call(document.querySelectorAll("#cbB .cbk1p .cbmd"),function(e){jbRefs(e,false)});jbPh();jbPaint();
  if($("cbB")&&CB.k===CH.cur&&JB.k0!==CB.k){JB.k0=CB.k;setTimeout(jbAuto,90)}}catch(_){}return r};
var jb0in=imPaintIn;imPaintIn=function(){var r=jb0in.apply(this,arguments);try{jbPh();jbPaint()}catch(_){}return r};
/* the placeholder gets " · or a number to open" only when the whole line fits in the box (phone / Duo boxes are too narrow: it keeps its own text) */
addEventListener("dqresize",function(){clearTimeout(JB.rz);JB.rz=setTimeout(jbPh,200)});
/* focus the bar without taking it from anything: no window, image viewer, menu, dialog, recording; nothing else focused; never scroll */
function jbAuto(){var ta=$("imta");if(!ta||!jbOn()||!jbKb()||document.hidden)return;var a=document.activeElement;
 if(a&&a!==document.body&&a!==document.documentElement&&a!==ta)return;if($("cblb")||CH.rec)return;var M=$("chm");if(M&&!M.hidden)return;
 if([].some.call(document.querySelectorAll('[aria-modal="true"],[role="alertdialog"]'),function(d){return d.id!=="cbW"&&d.offsetParent!==null&&!d.hidden}))return;
 if(!ta.offsetParent)return;try{ta.focus({preventScroll:true})}catch(_){}}
/* a window opened from the bar gives focus back to the bar when it closes (b90 returns it to the tile it came from otherwise) */
var jb0close=cbClose;cbClose=function(pop){var was=!!CB.det,from=JB.from;JB.from=false;var r=jb0close.apply(this,arguments);if(was&&from&&!CB.det&&jbKb()){var ta=$("imta");if(ta&&ta.offsetParent)try{ta.focus({preventScroll:true})}catch(_){}}jbPaint();return r};
/* chips in a window message are buttons: open what they name (b90 eats clicks in the window; this listener still runs, same target) */
addEventListener("click",function(e){var b=e.target.closest&&e.target.closest("[data-jbgo]");if(!b||!cbOn())return;e.preventDefault();e.stopPropagation();var h=jbFind(b.dataset.jbgo);if(!h||h.none)return;
 JB.want=h.k==="c"?{id:jbUp(h.id),kind:h.o.kind,t:Date.now()}:null;cbOpen(h.tid)},true);
/*@@seg:jbtail*/
function jbKb(){if(JB.hw)return true;try{if(natIs&&natIs())return false}catch(_){}var mm=function(q){try{return matchMedia(q).matches}catch(_){return false}};
 return mm("(pointer:fine)")&&mm("(hover:hover)")&&!(mm("(max-width:599.98px)")&&mm("(any-pointer:coarse)"))}
function jbPaint(){var ta=$("imta"),g=$("jbg"),h=null;
 if(ta&&jbOn()&&!JB.comp)h=jbFind(ta.value);if(h&&JB.esc!=null&&JB.esc===ta.value)h=null;
 JB.m=h&&!h.none?h:null;JB.none=h&&h.none?h:null;
 if(!h){if(g){g.hidden=true;g.innerHTML=""}jbLr("");return}
 if(h.none&&h.c&&jbSweep())h.look=1;
 var box=ta.parentNode;if(!g){g=document.createElement("div");g.id="jbg";g.className="jbg";g.setAttribute("aria-hidden","true")}if(g.parentNode!==box)box.insertBefore(g,ta.nextSibling);
 var cs=getComputedStyle(ta);g.hidden=false;
 ["fontFamily","fontSize","fontWeight","fontStyle","letterSpacing","lineHeight","paddingTop","paddingRight","paddingBottom","paddingLeft","borderTopWidth","borderRightWidth","borderBottomWidth","borderLeftWidth","wordSpacing","textTransform","fontFeatureSettings","fontKerning"].forEach(function(k){g.style[k]=cs[k]});
 g.innerHTML='<span class="jbm">'+imesc(ta.value)+"</span>"+(h.none?'<span class="jbn">'+imesc(t(h.look?"jb.look":"jb.none",{id:h.id,name:pjPmName()}))+"</span>":'<span class="jbt">'+imesc(jbTitle(h))+'</span><span class="jbk">'+imesc(t("jb.hint"))+"</span>");
 jbPlace();jbLr(h.none?t("jb.noneA",{id:h.id,name:pjPmName()}):h.k==="c"?t("jb.lr",{id:"",x:jbTitle(h).replace(/^→\s*/,"")}).replace(/\s+/g," "):t("jb.lr",{id:jbUp(h.id),x:jbTitle(h)}))}
function jbPlace(){var ta=$("imta"),g=$("jbg");if(!ta||!g||g.hidden)return;var P=g.offsetParent||g.parentNode,pr=P.getBoundingClientRect(),r=ta.getBoundingClientRect();
 g.style.left=(r.left-pr.left-(P.clientLeft||0))+"px";g.style.top=(r.top-pr.top-(P.clientTop||0))+"px";g.style.width=r.width+"px";g.style.height=r.height+"px";
 var m=g.querySelector(".jbm");if(m)m.style.transform=ta.scrollTop?"translateY("+(-ta.scrollTop)+"px)":""}
/*@@seg:pj*/
function pjNewMenu(b){chmenu((imCanNew()?mrow('role="menuitem" data-pjnew="a"',IC.spark,t("pj.new.asst")):"")+mrow('role="menuitem" data-pjnew="pm"',PJI.kb,t("pj.new.proj"),t("pj.new.projSub")),b,{k:"pjnew"})}
function pjNewDlg(){var d=document.createElement("div");d.className="sheetwrap a2 pjnw";
 d.innerHTML='<section class="glass alert pjnd" role="dialog" aria-modal="true" aria-labelledby="pjndt"><b id="pjndt">'+t("pj.new.title")+"</b><p>"+t("pj.new.note")+'</p><input id="pjnm" maxlength="64" autocomplete="off" enterkeyhint="done" placeholder="'+t("pj.new.ph")+'" aria-label="'+t("pj.new.ph")+'"><div><button data-pjnd="0">'+t("common.cancel")+'</button><button class="pri" data-pjnd="1" disabled>'+t("pj.new.make")+"</button></div></section>";
 $("ov").appendChild(d);glassUp();setTimeout(function(){var i=$("pjnm");i&&i.focus()},60)}
function pjNewGo(){var i=$("pjnm"),nm=i?i.value.trim():"";if(!nm)return;var w=document.querySelector(".pjnw");var bt=w&&w.querySelector('[data-pjnd="1"]');if(bt)bt.disabled=true;
 PJAPI.create(nm).then(function(r){if(w)w.remove();var k=imput(r.conversation);imtop(k);imPaintRows();imopen(k);setTimeout(function(){var ta=$("imta");ta&&ta.focus({preventScroll:true})},80)},
  function(e){if(bt)bt.disabled=false;toast(errText(e))})}
