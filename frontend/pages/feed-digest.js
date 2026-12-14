/* 动态页与总结页（T-408）：动态（feed：按天分组的列表行、执行动态条、变动提示、待处理／已处理）和总结（digest：通知总结卡、折叠头）。
   与首页同在一个 <script>，FD 占位原位换回，函数声明提升，顺序不变。结构树：kit-staging/handover/sdk-round-1206/Developer-动态页与总结页/结构树.md */
/*@@seg:f02*/
/* ================= T-096 (2026-11-23): the activity log page ("動態") and the ticket's run-activity strip =================
   Log: window CB.det==="feed", data from GET /api/collab/feed (docs/ACTIVITY-FEED.md): newest first, grouped by day (Tokyo), a row = time · who · what ·
   number chips; rows with a body / a card open to the full text (the card as it is now, with his answer). Read only: no push, no unread, no
   history entries of its own. New rows arriving while it is open come in through dqMorph (keyed rows, scroll anchored) and fade in once.
   Strip: tk.lanes[].activity (only in the ticket detail), newest 3 under the lanes, the button shows up to 30. */
var FEED={items:[],more:false,next:null,pj:"all",ld:0,again:0,err:0,loaded:0,fresh:{},sy:0},TA={seen:{}};
DQK.push("data-cbfe","data-cbfday");DQKS="["+DQK.join("],[")+"]";
function fdProject(id){FEED.pj=id;FEED.items=[];FEED.loaded=0;FEED.more=false;FEED.next=null}
function fdLoad(more){if(!cfOn())return;if(FEED.ld){if(!more)FEED.again=1;return}var pj=FEED.pj;FEED.ld=1;
 cfReq("GET","/api/collab/feed?limit=40"+(pj!=="all"?"&project="+encodeURIComponent(pj):"")+(more&&FEED.next?"&before="+FEED.next:"")).then(function(r){FEED.ld=0;var j=r.j||{},L=j.items||[];
  if(pj!==FEED.pj){fdLoad();return}
  var have={};FEED.items.forEach(function(x){have[x.id]=1});
  if(more){L.forEach(function(x){if(!have[x.id])FEED.items.push(x)});FEED.more=!!j.more;FEED.next=j.next}
  else{var lo=L.length?L[L.length-1].id:0,keep=FEED.loaded&&j.more?FEED.items.filter(function(x){return x.id<lo}):[];
   if(FEED.loaded)L.forEach(function(x){if(!have[x.id])FEED.fresh[x.id]=1});   /* the time starts when it is first painted (the window may wait for him to stop scrolling) */
   FEED.items=L.concat(keep);if(!keep.length){FEED.more=!!j.more;FEED.next=j.next}}
  FEED.loaded=1;FEED.err=0;if(CB.page==="feed")cbPaint();if(FEED.again){FEED.again=0;fdLoad()}},
  function(){FEED.ld=0;FEED.err=1;if(CB.page==="feed")cbPaint()})}
function fdNb(x){return String(x==null?"":x).replace(/([A-Z])-(\d)/g,"$1\u2011$2")}
function fdTime(ms){return new Date(ms).toLocaleTimeString("en-GB",{timeZone:"Asia/Tokyo",hour:"2-digit",minute:"2-digit",hour12:false})}
function fdDayName(ms){var d=cbDay(ms),n=cbDay(Date.now()),s=new Date(ms).toLocaleDateString(LANGS[LANG].loc,{timeZone:"Asia/Tokyo",month:"long",day:"numeric",weekday:"short"});
 return d===n?t("fd.today")+" \u00b7 "+s:d===n-1?t("fd.yday")+" \u00b7 "+s:s}
function fdChips(x){var h="",c=function(label,to){return'<button type="button" class="cbchip kit-tag kit-tag-badge cbfe-id press" data-cbfo="'+imesc(to)+'" aria-label="'+imesc(t("fd.open",{x:label}))+'">'+imesc(label)+"</button>"};
 if(x.ticket)h+=c(x.ticket,x.ticket);
 if(x.card)h+=c(x.card,x.ticket||x.card);else if(x.idea)h+=c(x.idea,"idea:"+x.idea);else if(!x.ticket&&x.message)h+=c(x.message,x.message);return h}
/* the card as it is now (what it said, what he answered) - read only: only the answered view of cbReply is used, never the form */
function fdCard(x){var c=cfCard(x.cardFull),ub=c.kind==="unblock",h="<h5>"+imesc(cbKind(c.kind)+" \u00b7 "+x.card+(c.rev>1?" \u00b7 "+t("jb.ver",{n:c.rev}):""))+"</h5>";
 h+='<p class="cbp1">'+cbRichC(c,"todo",c.todo||"")+"</p>"+cbIfNot(c,"cbp1 cbifn");
 if(c.releaseLog||c.see.text||c.see.imgs.length||c.see.report)h+="<h5>"+t(ub?"cb.h.where":"cb.h.see")+"</h5>"+cbReleaseLog(c,false)+'<p class="cbp1">'+cbRichC(c,"see",c.see.text||"")+"</p>"+cbImgs(c.see.imgs,c.kind==="release"&&!!c.notVerified)+(c.see.report?'<div class="cbrep">'+cbMdS(c.see.report)+"</div>":"");
 if(c.releaseLog||c.steps.length)h+="<h5>"+t(ub?"cb.h.do":"cb.h.try")+"</h5>"+cbReleaseLog(c,true)+cbSteps(c);
 if(c.kind==="release"){h+=cbReleaseNotVerified(c)+cbReleaseOpen(c);if(c.more.length)h+=cbReleaseDetails(c)}
 return h+(c.ans?"<h5>"+t("fd.ans")+"</h5>"+cbReply(c):c.wd?cbWithdrawnNotice(c):'<p class="cbp1 cbdim">'+t("fd.pending")+"</p>")}
function fdRow(x){var ms=cfMs(x.at),ex=!!(x.cardFull||x.body),key="fe:"+x.id,fv=FEED.fresh[x.id],fr=fv&&Date.now()-(fv===1?FEED.fresh[x.id]=Date.now():fv)<1500,
 head='<time datetime="'+imesc(x.at)+'">'+fdTime(ms)+'</time><span class="cbfe-t"><b class="cbfe-w '+imesc(x.who)+'">'+imesc(x.whoName||x.who)+"</b> "+imesc(fdNb(x.text))+(x.body&&!x.cardFull?'<span class="cbfe-q">'+imesc(" \u00b7 "+fdNb(x.body.replace(/\s+/g," ").slice(0,48))+(x.body.length>48?"\u2026":""))+"</span>":"")+(ex?'<i class="cbfe-c" aria-hidden="true">'+CBI.down+"</i>":"")+'</span><span class="cbfe-ids">'+fdChips(x)+"</span>",
 cls="cbfe"+(fr?" cbfe-in":"");
 if(!ex)return'<div class="'+cls+'" data-cbfe="'+x.id+'"><div class="cbfe-r">'+head+"</div></div>";
 return'<details class="'+cls+'" data-cbfe="'+x.id+'" data-cbdetails="'+key+'"'+(CB.exp[key]?" open":"")+'><summary class="cbfe-r">'+head+'</summary><div class="cbfe-b">'+(x.cardFull?fdCard(x):'<p class="cbp1 cbfe-p">'+imesc(x.body)+"</p>")+"</div></details>"}
function fdPage(){var s=cbS(),G=fdnGroups(),h='<h2 class="cbdt" id="cbwt">'+t("fd.title")+"</h2>";
 /* T-186: the two jump keys and the project filter share one pinned row; 待处理 and 已处理 come first, the log follows with its own note */
 h+='<div class="cbfeed-f fdnbar'+(cbMulti(s)?" fdnpj":"")+'">'+fdnKeys(G.n)+'</div><div class="fdnbody">'+G.h+'<div class="fdnlog"><p class="cbnote cbpn">'+t("fd.sub")+"</p>";   /* T-314: the project filter is the Kit scope chips (ui.scope-chips), mounted after paint by scSync() next to the two keys */
 var days=[],last=null;FEED.items.forEach(function(x){var ms=cfMs(x.at),d=cbDay(ms);if(!last||last.d!==d){last={d:d,ms:ms,L:[]};days.push(last)}last.L.push(x)});
 h+=days.map(function(g){return'<section class="cbs cbfeed" data-cbfday="'+g.d+'"><h4>'+imesc(fdDayName(g.ms))+"</h4>"+g.L.map(fdRow).join("")+"</section>"}).join("");
 if(!FEED.loaded&&!FEED.err)h+='<p class="cbfeed-s" role="status">'+t("fd.loading")+"</p>";
 else if(FEED.err&&!FEED.items.length)h+='<p class="cbfeed-s" role="status">'+t("fd.err")+'</p><div class="cbfeed-more"><button type="button" class="cbb press" data-cbfretry="1"><span>'+t("fd.retry")+"</span></button></div>";
 else if(!FEED.items.length)h+='<p class="cbfeed-s" role="status">'+t("fd.none")+"</p>";
 else if(FEED.more)h+='<div class="cbfeed-more"><button type="button" class="cbb press" data-cbfmore="1"><span>'+t("fd.more")+"</span></button></div>";
 return h+"</div></div>"}
function cbFeedOpen(){if(cfOn())cbPageGo("feed")}
/* ================= T-186 (2026-11-26): the notification centre is part of the activity log page =================
   One page, no switching: 待处理 on top (cards waiting for his answer, unread result messages), 已处理 under it (answered / opened in the last 14 days,
   with where and when), under that the log as before. A pinned capsule with two keys (ui.segment) scrolls to either group; the group in view is lit.
   Nothing is kept here: both groups are read from the board data, so a card answered anywhere moves down by itself - on the card, in the conversation
   (an Owner message holds the card, the PM finalizes it), on the watch or from the system notification (answer.from, set by the server).
   While the list changes under him the row he is looking at stays where it is, and no row is left half under the keys; a row that moves slides there. */
var FDN={at:"todo",pend:null,moved:{},jumping:0,jt:0};
DQK.push("data-fdno");DQKS="["+DQK.join("],[")+"]";
function fdnKind(k){var x=cbKind(k).replace(/[《》]/g,"").trim();return LANG==="en"?x:x.replace(/\s+/g,"")}   /* 《方案 卡》 -> 方案卡, as in the prototype */
function fdnTp(tid){var k=tid&&cbTix(tid);return k?k.p:null}
function fdnHow(c){var a=c.ans,m=c.mode0||c.reply&&c.reply.mode,x=a.text||"",
  h=!a.ok?t("fd.n.h.reject",{x:x}):m==="choice"?t("fd.n.h.pick",{x:x}):t("fd.n.h.ok",{x:x});
 return a.from?t("fd.n.line",{w:t("fd.n.w."+a.from),h:h}):h}
function fdnList(){var s=cbS(),lim=Date.now()-14*864e5,pj=FEED.pj,L=[],inPj=function(p){return pj==="all"||!p||p===pj};
 s.cards.forEach(function(c){if(c.wd||!inPj(c.p||fdnTp(c.ticket)))return;var n={id:"c-"+c.id,ticket:c.ticket,kind:"ask",label:fdnKind(c.kind),text:c.todo,at:c.at,done:null};
  if(c.ans){if(c.ans.at<lim)return;n.done={at:c.ans.at,how:fdnHow(c)}}
  else if(c.held){var ha=c.hold&&c.hold.at||c.at;if(ha<lim)return;n.done={at:ha,how:t("fd.n.line",{w:t("fd.n.w.chat"),h:t("fd.n.h.fix",{x:c.hold&&c.hold.text||""})})}}
  L.push(n)});
 (s.msgs||[]).forEach(function(m){if(!inPj(m.p||fdnTp(m.ticket)))return;var n={id:"m-"+m.id,ticket:m.ticket,msg:m.id,kind:"info",label:t("fd.n.info"),text:m.text,at:m.at,done:null};
  if(!m.unread){if(!m.ra||m.ra<lim)return;n.done={at:m.ra,how:t("fd.n.opened")}}L.push(n)});
 return{todo:L.filter(function(n){return!n.done}).sort(function(a,b){return b.at-a.at}),done:L.filter(function(n){return n.done}).sort(function(a,b){return b.done.at-a.done.at})}}
/* the count on the page capsule and in the menus: everything still pending, in every project */
function fdnCount(){var s=cbS();if(!s)return 0;return s.cards.filter(function(c){return!c.ans&&!c.held&&!c.wd}).length+(s.msgs||[]).filter(function(m){return m.unread}).length}
function fdnWhen(ms){var d=cbDay(ms),n=cbDay(Date.now());return(d===n?t("fd.today")+" ":d===n-1?t("fd.yday")+" ":new Date(ms).toLocaleDateString(LANGS[LANG].loc,{timeZone:"Asia/Tokyo",month:"numeric",day:"numeric"})+" ")+fdTime(ms)}
function fdnRow(n){var k=cbTix(n.ticket),ti=k?k.title:n.ticket||n.label,d=n.done,ask=n.kind==="ask",label=t(d?"fd.n.done":ask?"fd.n.st.ask":"fd.n.st.info");
 return'<article class="li fdnr'+(d?"":" is-new")+'" role="button" tabindex="0" data-fdno="'+imesc(n.id)+'" aria-label="'+imesc((n.ticket?t("fd.open",{x:n.ticket})+" · ":"")+ti+" · "+label)+'">'+
  '<div class="fdnr-b"><div class="fdnr-top">'+(n.ticket?'<span class="cbchip kit-tag kit-tag-badge cbfe-id">'+imesc(fdNb(n.ticket))+"</span>":"")+'<span class="kit-tag kit-tag-badge fdnr-k">'+imesc(n.label)+'</span><time datetime="'+new Date(n.at).toISOString()+'">'+imesc(fdnWhen(n.at))+"</time></div>"+
  "<h3>"+imesc(ti)+"</h3><p>"+imesc(d?d.how+" · "+fdnWhen(d.at):n.text)+"</p></div>"+
  '<span class="kit-tag kit-tag-badge fdnr-st '+(d?"s-done":ask?"s-ask":"s-info")+'" title="'+imesc(label)+'" aria-hidden="true">'+(d?CBI.done:ask?CBI.wait:{{I:eye}})+imesc(label)+"</span></article>"}
function fdnKeys(n){var b=function(k,ic,c){return'<button type="button" class="press" role="tab" data-fdnjump="'+k+'" aria-selected="'+(FDN.at===k)+'" aria-controls="fdng-'+k+'">'+ic+"<span>"+t("fd.n."+k)+"</span>"+(c?'<i class="cbn" aria-label="'+imesc(t("fd.n.count",{n:c}))+'">'+(c>99?"99+":c)+"</i>":"")+"</button>"};
 return'<div class="glass cap cbseg fdnseg" role="tablist" aria-label="'+imesc(t("fd.n.jump"))+'">'+b("todo",cbTagIcon("inbox"),n)+b("done",CBI.done)+"</div>"}
function fdnGroups(){var G=fdnList(),ul=function(L,k){return'<div class="grp fdnl" role="list" aria-label="'+imesc(t("fd.n."+k))+'">'+L.map(fdnRow).join("")+"</div>"},
  sec=function(k,body,note){return'<section class="cbs fdng" id="fdng-'+k+'" aria-labelledby="fdnh-'+k+'"><h4 id="fdnh-'+k+'">'+t("fd.n."+k)+"</h4>"+(note?'<p class="cbnote fdngn">'+t(note)+"</p>":"")+body+"</section>"};
 var ask=G.todo.filter(n=>!n.msg), info=G.todo.filter(n=>n.msg);
 return{n:G.todo.length,h:sec("todo",G.todo.length?(ask.length?ul(ask,"todo"):"")+(info.length?'<h4 class="t196gh"><span>'+t("fd.result.group")+' · '+info.length+'</span><button type="button" id="fdResultKey" class="glass round press t196sum" aria-haspopup="dialog" aria-label="'+t("fd.result.sum")+'" title="'+t("fd.result.sum")+'">'+IC.sx_sparkles+'</button></h4>'+ul(info,"todo"):""):'<div class="grp"><p class="cbempty fdnnone" role="status">'+CBI.done+"<span>"+t("fd.n.none")+"</span></p></div>")+
  sec("done",G.done.length?ul(G.done,"done"):'<div class="grp"><p class="cbempty fdnnone" role="status">'+CBI.doneTab+"<span>"+t("fd.n.noneDone")+"</span></p></div>","fd.n.doneNote")}}
/*@@seg:f03*/
function fdnFind(id){var G=fdnList();return G.todo.concat(G.done).filter(function(n){return n.id===id})[0]||null}
/* open one: the card's ticket (wide screens: the conversation column opens on the right, as production's own split); a result message counts as handled once opened */
addEventListener("keydown",function(e){var r=e.target;if((e.key==="Enter"||e.key===" ")&&r&&r.matches&&r.matches("[data-fdno]")){e.preventDefault();fdnGo(r.dataset.fdno)}},true);
/* ---- the jump keys: a tap scrolls to the group; while scrolling the group in view is lit ---- */
/* the pinned 待处理／已处理 row: both groups and the log are cut at the row's lower edge, so scrolled entries leave there and never run behind the two keys */
document.addEventListener("scroll",function(e){if(e.target&&e.target.id==="cbB")fdnClip()},{capture:true,passive:true});
/*@@seg:f04*/
function fdnLit(k){if(FDN.at===k)return;FDN.at=k;[].forEach.call(document.querySelectorAll("[data-fdnjump]"),function(b){b.setAttribute("aria-selected",String(b.dataset.fdnjump===k))})}
function fdnReduce(){return matchMedia("(prefers-reduced-motion: reduce)").matches}
document.addEventListener("scroll",function(e){if(e.target&&e.target.id==="cbB"&&CB.page==="feed")fdnSpy()},true);
/* ---- the move and the kept place. Before each repaint of the page the rows' places are noted, and the first row fully below the keys; after it that row
   is put back where it was (if he was at the head of 已处理 and something moved in, the head is lined up under the keys again so the new row shows in
   full); a row the change brought to the keys' lower edge is tucked away (a sliver) or pulled down whole; then the rows slide from where he saw them. ---- */
function fdnSel(){return"#cbPageContent [data-fdno], #cbPageContent .fdng>h4, #cbPageContent .fdnlog .cbfe"}
function fdnKey(e){return e.dataset.fdno?"o:"+e.dataset.fdno:e.id?"i:"+e.id:e.dataset.cbfe?"f:"+e.dataset.cbfe:null}
function fdnByKey(k){var v=k.slice(2);return k[0]==="o"?document.querySelector('#cbPageContent [data-fdno="'+v+'"]'):k[0]==="i"?$(v):document.querySelector('#cbPageContent [data-cbfe="'+v+'"]')}
var fdn0paint=cbPaint;cbPaint=function(){var on=CB.page==="feed"&&!CB.det&&!!$("cbPageContent"),before=on?fdnRects():null,todo0={};
 if(on)[].forEach.call(document.querySelectorAll("#fdng-todo [data-fdno]"),function(e){todo0[e.dataset.fdno]=1});
 var place=on?fdnNote():null,r=fdn0paint.apply(this,arguments);fdnBind();if(CB.page!=="feed"||CB.det||!$("cbPageContent"))return r;
 if(!on){FDN.pend=FDN.pend||"todo";}
 var moved={};if(on)[].forEach.call(document.querySelectorAll("#fdng-done [data-fdno]"),function(e){var id=e.dataset.fdno;if(todo0[id])moved[id]=FDN.moved[id]||before[id]||1});FDN.moved={};
 if(FDN.pend){var k=FDN.pend;FDN.pend=null;fdnJump(k,false)}else fdnHold(place,Object.keys(moved).length>0);
 if(on){Object.keys(moved).forEach(function(id){if(moved[id]===1)delete moved[id]});fdnSlide(before,moved)}fdnClip();fdnSpy();return r};
/*@@seg:f05*/
function fdnGo(id){var n=fdnFind(id);if(!n)return;var el=document.querySelector('[data-fdno="'+id+'"]');
 if(n.msg&&!n.done){if(el){var r=el.getBoundingClientRect();FDN.moved[id]={x:r.left,y:r.top}}CBD.read(CH.cur,n.msg)}
 if(!n.ticket){cbPaint();return}
 try{if(!cbTicketThread(n.ticket)&&cbSplitOk()&&!CB.chat)cbChat(true)}catch(_){}cbOpen(n.ticket)}
function fdnClip(){var b=document.querySelector(".fdnbar"),l=b&&b.nextElementSibling;if(!l||!l.classList.contains("fdnbody"))return;
 var n=Math.ceil(b.getBoundingClientRect().bottom-l.getBoundingClientRect().top),clip=n>0?"inset("+n+"px 0 0 0)":"";
 if(l.style.clipPath!==clip)l.style.clipPath=clip}
function fdnBarBottom(){var b=document.querySelector(".fdnbar"),B=$("cbB");if(!b||!B)return 0;return B.getBoundingClientRect().top+(parseFloat(getComputedStyle(b).top)||0)+b.getBoundingClientRect().height}
function fdnSpy(){if(CB.page!=="feed"||FDN.jumping)return;var B=$("cbB"),h=$("fdnh-done");if(!B||!h)return;
 fdnLit(B.scrollTop>0&&B.scrollTop+B.clientHeight>=B.scrollHeight-2||h.getBoundingClientRect().top<=fdnBarBottom()+24?"done":"todo")}
function fdnJump(k,smooth){var B=$("cbB"),g=$("fdng-"+k);if(!B||!g)return;fdnLit(k);
 var y=k==="todo"?0:Math.max(0,B.scrollTop+g.getBoundingClientRect().top-fdnBarBottom()-8);
 FDN.jumping=1;clearTimeout(FDN.jt);B.scrollTo({top:y,behavior:smooth&&!fdnReduce()?"smooth":"auto"});FDN.jt=setTimeout(function(){FDN.jumping=0},smooth?700:50)}
function fdnRects(){var o={};[].forEach.call(document.querySelectorAll("#cbPageContent [data-fdno]"),function(e){var r=e.getBoundingClientRect();if(r.height)o[e.dataset.fdno]={x:r.left,y:r.top}});return o}
function fdnCut(){var y0=fdnBarBottom(),L=document.querySelectorAll(fdnSel());for(var i=0;i<L.length;i++){var r=L[i].getBoundingClientRect();if(!r.height||r.bottom<=y0+1)continue;return r.top<y0-.5?fdnKey(L[i]):null}return null}
function fdnNote(){var B=$("cbB");if(!B||!B.scrollTop||!document.querySelector(".fdnbar"))return null;var y0=fdnBarBottom(),h=$("fdnh-done"),a=null,L=document.querySelectorAll(fdnSel());
 for(var i=0;i<L.length;i++){var r=L[i].getBoundingClientRect();if(r.height&&r.top>=y0-.5){a=L[i];break}}if(!a||!fdnKey(a))return null;
 var ht=h?h.getBoundingClientRect().top:-1e9;return{k:fdnKey(a),top:a.getBoundingClientRect().top,cut:fdnCut(),head:FDN.at==="done"&&ht>=y0-8&&ht<=y0+40}}
function fdnClear(){var B=$("cbB");if(!B)return;var y0=fdnBarBottom();
 for(var k=0;k<4;k++){var cut=null,next=null,L=document.querySelectorAll(fdnSel());
  for(var i=0;i<L.length;i++){var r=L[i].getBoundingClientRect();if(!r.height||r.bottom<=y0+1)continue;if(cut){next=r;break}if(r.top<y0-.5){cut=r;continue}break}
  if(!cut)return;var st=B.scrollTop,tuck=cut.bottom-y0+1;
  B.scrollTop=tuck<=41&&(!next||next.top-tuck>=y0-.5)?st+tuck:Math.max(0,st-(y0-cut.top+1));if(Math.abs(B.scrollTop-st)<.5)return}}
function fdnHold(n,movedIn){var B=$("cbB");if(!n||!B)return;if(n.head&&movedIn){fdnJump("done",false);return}
 var e=fdnByKey(n.k);if(e){var d=e.getBoundingClientRect().top-n.top;if(Math.abs(d)>=1)B.scrollTop=B.scrollTop+d}
 var c=fdnCut();if(c&&c!==n.cut)fdnClear()}
function fdnSlide(before,moved){if(fdnReduce())return;var vh=innerHeight;
 [].forEach.call(document.querySelectorAll("#cbPageContent [data-fdno]"),function(e){var id=e.dataset.fdno,a=moved[id]||before[id],r=e.getBoundingClientRect();if(!a||!r.height||!e.animate)return;
  var dy=a.y-r.top,dx=a.x-r.left;if(Math.abs(dy)<1&&Math.abs(dx)<1)return;if(moved[id])dy=Math.max(Math.min(dy,vh),-vh);   /* a row landing off screen starts from the screen's edge */
  e.animate([{transform:"translate("+dx+"px,"+dy+"px)"},{transform:"none"}],{duration:moved[id]?420:300,easing:"cubic-bezier(.2,.8,.2,1)"});
  if(moved[id])e.animate([{boxShadow:"0 0 0 2px var(--accent)"},{boxShadow:"0 0 0 2px transparent"}],{duration:1400,delay:300,easing:"ease-out"})})}
/*@@seg:f06*/
/* The scope chips mount after paint and may wrap without resizing the window. */
var fdnObserver,fdnObserved;
function fdnBind(){if(!window.ResizeObserver)return;
 var b=document.querySelector(".fdnbar");if(b===fdnObserved)return;
 if(fdnObserver)fdnObserver.disconnect();fdnObserved=b;if(!b)return;
 if(!fdnObserver)fdnObserver=new ResizeObserver(fdnClip);
 fdnObserver.observe(document.documentElement);fdnObserver.observe(b)}
if(!window.ResizeObserver)addEventListener("orientationchange",fdnClip);