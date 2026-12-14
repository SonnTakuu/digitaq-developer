/* ================= b90: the collaboration system prototype inside a chat project (public collaboration demo; lane CB1) =================
   Demo data only (public demo module). Replaces the b64 four-block board in the demo; with a real backend (API.live) or ?pjold=1 the b64 board
   is used unchanged. Nothing in b64 is edited in place: this block wraps pjDeco / pjdWork / pjdReply / pjLine / pjTask / immsgmenu / imfirst /
   imseen / imfit / imPaintRows / imPaintRp / imsend / gsFind and swaps the seeded thread (PJDX.seedMsgs).
   One flow (Owner, 2026-11-18): come in -> ONE board shows everything -> tap a card -> a floating window with that ticket -> answer -> the
   window closes, the card moves to its new column -> next one. A line to the PM can be typed at any time (the thread's own input bar stays
   at the bottom of the board; a button opens the full thread).
   Board = three columns by state (queued tickets sit under in progress): in progress / waiting for you / closed. Wide: side by side (k4, or k3 with "closed" narrow).
   Narrow ("one"): one column at a time, the segmented control on top IS the four columns, swipe sideways, lands on "waiting for you".
   The page picker opens the board, activity log or progress brief. Messages (FYI) hang on their ticket: last one previewed on the card, unread = blue dot, read when the ticket is opened. */
/* T-156 第三期：照设计文档画的页面（构建时内联 design/ 与模块目录，见下面「照设计文档画的页面」）与 Kit 图标（Lucide 名 → SVG）；CB 建好前就要用 */
var DQDESIGN=/*{{DESIGN}}*/{pages:{},app:null,mods:{modules:[]}};
var DQIC=/*{{KITICONS}}*/{};
var CB={k:null,pj:"all",want:null,col:"wait",page:cbPageRead(),det:null,chat:false,projectsOpen:false,q:null,exp:{},fold:{},draft:{},last:null,rz:0,kby:{},kbd:null,hi:null,flash:null,ft:0,newm:{},hist:0,ret:null};
var CB_PENDING_ICON=/*{{KIT_BOARD_PENDING_ICON}}*/{};
var CBI={idea:{{I:lightbulb}},queue:{{I:clock}},run:{{I:list-todo}},wait:'<svg class="ic kit-tag-glyph" viewBox="0 0 24 24" aria-hidden="true">'+CB_PENDING_ICON.web+'</svg>',warn:{{I:triangle-alert}},noack:{{I:circle-dashed}},review:{{I:eye}},rdev:{{I:code}},rproto:{{I:panels-top-left}},rops:{{I:wrench}},rpm:{{I:clipboard}},roth:{{I:user}},doneTab:{{I:history}},go:{{I:arrow-up-right}},ok:{{I:check}},chat:{{I:messages-square}},right:{{I:chevron-right}},down:{{I:chevron-down}},lock:{{I:lock}},mic:{{I:mic}},todo:{{I:circle}},done:{{I:circle-check}},pin:{{I:map-pin}},quote:{{I:quote}},tix:{{I:list-checks}},board:{{I:square-kanban}},send:{{I:send}}};
var CBSEG=[["plan",["idea","ask","intake","research","plan"]],["proto",["proto","trial"]],["build",["split","build","review","merge","toProto"]],["canary",["toCanary","canary"]],["dev",["integ","toDev"]],["use",["release","close"]]];
/* columns of the board; the idea column only exists on the all-projects board */
/* cbMulti: the multi-project features (project switch, project tags, idea column) = the demo store, or the live store (b91) */
function cbMulti(s){s=s||cbS();return!!(s.demo||s.multi)}
function cbCols(){return(cbMulti()&&(CB.pj==="all"||cbS().ideas.some(function(x){return x.p===CB.pj}))?["idea"]:[]).concat(["run","wait","done"])}
function cbScope(tk){return CB.pj==="all"||tk.p===CB.pj}
function cbPj(id){return cbS().projects.filter(function(x){return x.id===id})[0]||null}
function cbPTag(tk){var p=CB.pj==="all"&&cbPj(tk.p);return p?'<span class="cbpt kit-tag"><i style="background:'+imesc(p.color)+'"></i>'+imesc(p.name)+"</span>":""}
var CBSTEP={idea:["owner",""],ask:["owner",""],intake:["pm","intake"],research:["pm","plan"],plan:["owner","plan"],proto:["pm","proto"],trial:["owner","proto"],split:["pm","start"],build:["dev",""],review:["review",""],merge:["pm",""],toProto:["pm","ready"],toCanary:["pm","canary"],canary:["owner","canary"],integ:["pm","integ"],toDev:["pmops","dev"],release:["pmops","release"],close:["owner","close"]};
var CBMSGK={intake:1,start:1,ready:1,integ:1},CBGRP=[["unblock",["unblock"]],["decide",["plan"]],["trial",["proto","canary"]],["release",["dev","release","close"]]];
function cbOn(){return!API.live&&!CBOLD}
function cbS(){return CBD.of(CH.cur)}
function cbProj(){var v=imc(CH.cur);return!!(v&&(v.id||advDraft(CH.cur))&&pjIs(v)&&pjCan()&&cbOn())}
function cbKind(k){return t((CBMSGK[k]?"cb.m.":"cb.k.")+k)}
function cbGrpOf(kind){for(var i=0;i<CBGRP.length;i++)if(CBGRP[i][1].indexOf(kind)>=0)return CBGRP[i][0];return"decide"}
function cbHref(l){if(!l)return"";if(l.url)return pjUrl(l.url);var u=location.origin+location.pathname,q=new URLSearchParams(location.search).get("lang");return u+"?"+(q?"lang="+encodeURIComponent(q)+"&":"")+(l.q||"")+(l.h||"")}
function cbDate(ms){var d=new Date(ms);return(d.getMonth()+1)+"-"+(d.getDate()<10?"0":"")+d.getDate()}
/* 卡片短文本：行内代码点一下复制，网址和 [名字](网址) 变新窗口链接；其余原样转义 */
function cbRich(s){var sv=MDX;MDX={refs:{},n:0,tasks:false,chat:true};try{return mdi(String(s==null?"":s))}finally{MDX=sv}}
function cbMdS(s){return'<div class="immd cbmd md">'+pjMd(s)+"</div>"}
/* ---- wrappers around b64 (demo only; the live path keeps the b64 board) ---- */
if(!CBOLD)PJDX.seedMsgs=CBX.seedMsgs;
var cb0deco=pjDeco;pjDeco=function(){if(!cbOn()){var r=$("chat");if(r)r.classList.remove("cbc");return cb0deco()}return cbDeco()};
var cb0work=pjdWork;pjdWork=function(cid){return cbOn()?cbdWork(cid):cb0work(cid)};
var cb0reply=pjdReply;pjdReply=function(c,m){return cbOn()?cbdReply(c,m):cb0reply(c,m)};
var cb0line=pjLine;pjLine=function(v){if(!cbOn()||!v||!v.work)return cb0line(v);var c=pjCounts(v),a=[];if(c.waiting)a.push(t("cb.line.wait",{n:c.waiting}));if(c.open)a.push(t("cb.line.run",{n:c.open}));if(!a.length)a.push(t("cb.line.none"));return a.join(" \u00b7 ")};
var cb0task=pjTask;pjTask=function(mid){if(!cbOn())return cb0task(mid);var k=CH.cur,m=imfm(k,mid);if(!m)return;var x=m.kind==="text"?mdplain(m.text):m.kind==="card"?m.card.title:m.kind==="voice"?(imtrText(m)||t("chat.voice")):imkindw(m.kind,m.file&&m.file.filename);
 x=Array.from(String(x||"").replace(/\s+/g," ").trim());x=x.length>400?x.slice(0,400).join("")+"\u2026":x.join("");CH.rp=m.id;CH.ed=null;imsend(k,{kind:"text",text:t("cb.task.msg",{text:x}),_wr:{kind:"make_task",cardId:null}})};
var cb0mm=immsgmenu;immsgmenu=function(mid,anchor){var r=cb0mm.apply(this,arguments),M=$("chm"),b=M&&M.querySelector("[data-pjtask] .mt");if(b&&cbOn()&&pjIs(imc(CH.cur)))b.textContent=t("cb.task.item",{name:pjPmName()});return r};
/* the middle width opens the most recent conversation by itself: never the project (the Owner opens it on purpose) */
var cb0first=imfirst;imfirst=function(){if(!cbOn())return cb0first();var S1=CH.sec.agents,all=S1.keys;S1.keys=all.filter(function(k){return!pjIs(imc(k))});try{return cb0first()}finally{S1.keys=all}};
/* the thread is covered by the panel: do not mark it read until the Owner is looking at it */
var cb0seen=imseen;imseen=function(){if(cbProj()&&(!CB.chat||CB.det||CB.projectsOpen||CB.k!==CH.cur)){imDnSync();return}return cb0seen.apply(this,arguments)};
var CB_TAG_ICONS=/*{{KIT_BOARD_TAG_ICONS}}*/{};
var CB_TYPE_NAMES={feature:"Feature",bug:"Bug",change:"Task",decide:"Decision",release:"Release",rule:"Policy"};
var CB_KIND_ICONS={plan:"file-text",proto:"pointer",canary:"flask-conical",dev:"flask-conical",release:"rocket",close:"circle-check",unblock:"lock-open",intake:"inbox",start:"play",ready:"package",integ:"flask-conical",info:"info"};
var CB_GROUP_ICONS={unblock:"lock-open",decide:"scale",trial:"pointer",release:"rocket"};
var CB_COLUMN_ICONS={idea:"lightbulb",run:"loader",done:"circle-check",stage:"flask-conical"};
var CB_ROLE_ICONS={owner:"user",pm:"clipboard-list",dev:"code",review:"search",ops:"server",pmops:"clipboard-list"};
var CB_IDEA_ICONS={raw:"inbox",open:"moon",talking:"message-square-dot",asked:"clipboard-list",dropped:"pause"};
function cbTagIcon(name){return '<svg class="ic kit-tag-glyph" viewBox="0 0 24 24" aria-hidden="true">'+CB_TAG_ICONS[name]+'</svg>'}
function cbTagCount(name,n,label){return '<span class="kit-tag-count" role="img" title="'+imesc(label)+'" aria-label="'+imesc(label)+'">'+(name==="pending"?CBI.wait:cbTagIcon(name))+n+'</span>'}
function cbTagCounts(w,r){return cbTagCount("pending",w,t("cb.line.wait",{n:w}))+cbTagCount("loader",r,t("cb.line.run",{n:r}))}
function cbChip(cls,txt,icon){var label=imesc(txt);return '<span class="cbchip kit-tag kit-tag-badge '+cls+(icon?' kit-tag-icon" role="img" title="'+label+'" aria-label="'+label:'')+'">'+(icon?cbTagIcon(icon):label)+'</span>'}
function cbKindChip(cls,kind){return cbChip(cls,cbKind(kind),CB_KIND_ICONS[kind])}
function cbTypeChip(type){var k=type==="correct"?"change":type,name=Object.hasOwn(CB_TYPE_NAMES,k)&&CB_TYPE_NAMES[k],lb=imesc(t("cb.ty."+type));return name?'<span class="cbchip kit-tag kit-tag-badge kit-ticket-type ty" lang="en" data-type="'+k+'" title="'+lb+'"'+(k!==type?' role="img" aria-label="'+lb+'"':"")+'>'+name+'</span>':cbChip("ty",t("cb.ty."+type))}

function cbStepName(k){return t("cb.s."+k)}
function cbWritingLane(tk){return tk.step==="research"&&tk.g==="run"&&cbLn(tk).find(function(l){return l.phase==="plan"&&l.state==="doing"&&!l.pause})}
function cbTicketStepName(tk){return cbWritingLane(tk)?t("cb.planWriting"):cbStepName(tk.step)}
function cbTix(id){return CBD.tk(cbS(),id)}
function cbCardOf(tid,kinds,pendOnly){var L=cbS().cards.filter(function(c){return c.ticket===tid&&(!kinds||kinds.indexOf(c.kind)>=0)&&(!pendOnly||!c.ans)});return L.sort(function(a,b){return b.at-a.at})[0]||null}
function cbWho(tk){if(tk.g==="wait"){var c=cbCardOf(tk.id,null,true);return t("cb.who.you",{d:pjSince(c?c.at:tk.since)})}
 if(tk.g==="dropped")return t("cb.tg.dropped");if(tk.g==="queue")return t("cb.who.queue");if(tk.g==="done")return t("cb.who.closed",{d:cbDate(tk.closedAt)});
 if(tk.dep){var d=cbTix(tk.dep);return t("cb.who.dep",{x:d?d.title:tk.dep})}
 if(tk.who==="owner"&&!cbCardOf(tk.id,null,true))return t("cb.noPending");
 return""}
function cbName(who){var w=t("cb.o."+(who||"pm"));return LANG!=="en"&&/[A-Za-z]$/.test(w)?w+" ":w}
/* Read the same current step and verification fact in every ticket view. */
function cbNow(tk){var g=tk.g,receipt=tk.verification,
 step=g==="done"?t("cb.at.closed"):g==="dropped"?t("cb.tg.dropped"):g==="queue"&&!receipt?t("cb.at.queue"):cbTicketStepName(tk),
 rs=receipt?{k:"live"}:g==="wait"?{k:"you"}:g==="queue"?{k:"queue"}:g==="run"&&tk.dep?{k:"other"}:cbRs(tk),
 label=t(!receipt&&(g==="wait"||g==="run"&&tk.dep)?"cb.now.wait":"cb.now.state");
 return{step:step,rs:rs,label:label,value:rs?cbRsText(rs,tk):cbWho(tk),receipt:receipt}}
function cbChanName(c){return c.k==="canary"?t("cb.ch.canary"):c.k==="proto"?t("cb.ch.proto"):c.name}
function cbChans(tk,big){var ch=tk.ch||{};return'<span class="cbch'+(big?" big":"")+'" role="img" aria-label="'+imesc(t("cb.ch.aria",{x:CBX.chan.filter(function(c){return ch[c.k]===1}).map(cbChanName).join(t("common.listSep"))||t("cb.ch.none")}))+'">'+
  CBX.chan.filter(function(c){return big||ch[c.k]}).map(function(c){return'<i class="kit-tag '+(ch[c.k]===1?"on":ch[c.k]===2?"half":"")+'">'+imesc(c.k==="prod"?t("cb.ch.prodShort"):cbChanName(c))+"</i>"}).join("")+"</span>"}
function cbOwnerWait(c){return !!(c&&!c.ans&&!c.held&&!c.ro&&c.waitsForOwner!==false)}
function cbWaited(c){if(!cbOwnerWait(c)||!c.at)return"";return Date.now()-c.at<60000?t("cb.justIssued"):t("cb.waited",{d:pjSince(c.at)})}
function cbWaitBadge(c){var label=c.ans?pjAgo(c.ans.at):cbWaited(c);return label?'<span class="cbw">'+imesc(label)+"</span>":""}
function cbIfNot(c,cls){var n=c.noReply||{text:c.ifnot},copy=c.waitsForOwner===false?(n.action?t("cb.ifnot.default",{x:n.action}):n.text||t("cb.ifnot.continue")):n.text&&t("cb.ifnot",{x:n.text});
 return copy?'<p class="'+cls+'">'+(c.waitsForOwner===false?imesc(copy):cbRich(copy))+"</p>":""}
function cbPickup(tk){if(cbS().releaseOwnersStatus==="unavailable")return t("cb.claim.unavailable");var lead=(cbS().releaseOwners||{})[tk.id],seat=/^vl-([1-3])$/.exec(lead||"");
 return t("cb.claim.contact",{name:seat?t("cb.claim.releaseLead",{n:seat[1]}):t("cb.claim.liaison")})}
function cbActionTitle(c){if(!c||c.ans||c.held||c.ro)return "";
 /* Keep literal input intact. Only unwrap inline code and Markdown escapes. */
 return String(c.todo||"").replace(MDI,function(raw,escaped,ticks,code){return ticks?code:escaped||raw})}
/* T-378: a card reads like a product page. Top line = his T number (a tap copies it) + the sentence this card answers (from the server's ownerSaid);
   the first picture is the card's main picture, its corner tag follows the kind of card; the card's internal number stays out of sight. */
function cbSaidLine(c,copy){if(!c||!c.ticket)return"";var id=jbUp(c.ticket),s=c.said,m=s&&/^\d{4}-(\d{2})-(\d{2})$/.exec(s.at||""),q=s&&s.tx&&m?imesc(t("cb.said.q",{m:+m[1],d:+m[2],x:s.tx}))+(s.rv>0?'<span class="cbsaid-rv"> \u00b7 '+imesc(t("cb.said.rv",{n:s.rv}))+"</span>":""):"";
 return'<p class="cbsaid">'+(copy?'<button type="button" class="cbsaid-id kit-tag kit-tag-badge press" data-cbcopy="'+imesc(id)+'" aria-label="'+imesc(t("cb.said.copy",{x:id}))+'">'+imesc(id)+"</button>":'<span class="cbsaid-id kit-tag kit-tag-badge">'+imesc(id)+"</span>")+(q?'<span class="cbsaid-q">'+q+"</span>":"")+"</p>"}
function cbMainTag(kind){return kind==="plan"?"plan":kind==="proto"?"proto":kind==="release"||kind==="canary"?"real":""}
function cbTagH(k){return k?'<span class="cbfig-tag kit-tag kit-tag-badge k-'+k+'">'+imesc(t("cb.img."+k))+"</span>":""}
function cbThumb(c){var i=c&&c.see&&c.see.imgs&&c.see.imgs[0];if(!i)return"";var g=cbMainTag(c.kind);
 return'<span class="cbc1img"><img src="'+imesc(i.u)+'" alt="'+imesc(i.c||"")+'" loading="lazy" decoding="async">'+cbTagH(g)+"</span>"}
function cbCardRow(c){var tk=cbTix(c.ticket)||{},g=cbGrpOf(c.kind),on=false,
 action=cbActionTitle(c),deps=!c.ans&&c.kind==="unblock"?cbS().tickets.filter(function(x){return x.g!=="done"&&x.g!=="dropped"&&(x.deps||[x.dep]).indexOf(c.ticket)>=0}).length:0;
 return'<div class="cbc1 g-'+g+(on?" on":"")+(c.ans?" ans":"")+(CB.hi===c.ticket&&!c.ans?" hi":"")+'" role="button" tabindex="0" aria-haspopup="dialog" data-cbtix="'+imesc(c.ticket)+'"><div class="cbc1h">'+cbKindChip("k-"+g,c.kind)+(tk.id&&c.kind==="release"&&!c.ans&&!c.ro?cbRsHtml(tk):"")+cbWaitBadge(c)+"</div>"+
  '<b class="cbc1t">'+imesc(action||tk.title||"")+"</b>"+(action?'<small class="cbticket-sub">'+imesc(tk.title||"")+"</small>":"")+(c.ans?"":cbThumb(c))+(tk.p?cbPTag(tk):"")+(c.ans?'<div class="cbc1a">'+imesc(cbAnsSaid(c))+(c.ans.say?'<span>'+imesc(t("cb.ans.next",{x:c.ans.say}))+"</span>":"")+(c.ans.rc?'<em class="cbrc">'+imesc(c.ans.rc)+"</em>":"")+"</div>":(deps?'<span class="cbimpact">'+imesc(t("cb.dependentCount",{n:deps}))+"</span>":""))+CBI.right+"</div>"}
function cbSegs(tk){var f=CBD.flow(tk),ci=f.indexOf(tk.step);return CBSEG.map(function(S){var ix=S[1].map(function(k){return f.indexOf(k)}).filter(function(i){return i>=0});
  if(!ix.length)return[S[0],"skip"];if(tk.g==="queue"||tk.g==="dropped")return[S[0],"todo"];
  if(tk.sd)return[S[0],ix.every(function(i){return tk.sd.indexOf(f[i])>=0})?"done":ix.indexOf(ci)>=0&&tk.g!=="done"?"cur":"todo"];
  return[S[0],tk.g==="done"||ci>Math.max.apply(0,ix)?"done":ci>=Math.min.apply(0,ix)?"cur":"todo"]})}
function cbSegBar(tk){var L=cbSegs(tk),dn=L.filter(function(x){return x[1]==="done"}).length,cur=L.filter(function(x){return x[1]==="cur"})[0];
 return'<div class="cbsg g-'+tk.g+'" role="img" aria-label="'+imesc(tk.g==="done"?t("cb.seg.ariaDone"):tk.g==="queue"?t("cb.seg.ariaNone"):t("cb.seg.aria",{n:dn,x:cur?t("cb.seg."+cur[0]):""}))+'">'+L.map(function(x){return'<i class="'+x[1]+'" data-seg="'+x[0]+'"></i>'}).join("")+"</div>"}
/* T-144: tick boxes. Items come from the server (c.ck, ids step:N / todo:N / see:N / moreN:N); a tick is only his own mark, never an answer. */
function cbCk(c,id){return c&&c.ck&&c.ck.filter(function(i){return i.id===id})[0]||null}
function cbCkBox(c,i,num){var ro=c.ro||c.ans||c.held;return'<button type="button" class="cbck press" role="checkbox" aria-checked="'+i.on+'" data-cbck="'+imesc(i.id)+'" data-cbof="'+imesc(c.id)+'" aria-label="'+imesc(i.n+". "+i.tx)+'"'+(ro?' disabled':'')+'><i>'+(num?i.n:"")+"</i></button>"}
function cbRichC(c,src,s){if(!c||!c.ck||!c.ck.length)return cbRich(s);var k=0,out=[],buf=[],flush=function(){if(buf.length){out.push("<span>"+cbRich(buf.join("\n"))+"</span>");buf=[]}};
 String(s==null?"":s).split("\n").forEach(function(l){var m=/^\s*[-*]\s+\[[ xX]\]\s+(.+?)\s*$/.exec(l);if(m){flush();var i=cbCk(c,src+":"+k++);out.push(i?'<span class="cbckr">'+cbCkBox(c,i)+"<span>"+cbRich(m[1])+"</span></span>":"<span>"+cbRich(l)+"</span>")}else buf.push(l)});flush();return out.join("")}
function cbCkAll(c){return!(c.ro||c.ans||c.held)&&c.ck&&c.ck.length&&c.ck.every(function(i){return i.on})&&["pass","approve","done","close"].indexOf(c.mode0)>=0?'<p class="cbckall" role="status">'+imesc(t("cb.ck.all"))+"</p>":""}
function cbSteps(c){if(!c)return"";if(!c.steps||!c.steps.length)return c.tryNone?'<p class="cbp1">'+cbRich(c.tryNone)+"</p>":"";
 return'<ol class="cbst">'+c.steps.map(function(x,n){var i=cbCk(c,"step:"+n);return"<li"+(i?' class="cbckl"':"")+">"+(i?cbCkBox(c,i,1):"")+"<span>"+cbRich(x.d)+"</span>"+(x.e?"<em>"+cbRich(t("cb.expect",{x:x.e}))+"</em>":"")+cbStepShot(x)+"</li>"}).join("")+"</ol>"+cbCkAll(c)}
/* t_25034c45: a step's own screenshot sits right under its words (tap = the same framed viewer), or the one line saying why it has none */
function cbStepShot(x){if(x.img)return cbImgs([x.img]).replace('<div class="cbimgs"','<div class="cbimgs" style="--cbcap:min(40dvh,360px);margin-top:8px"');
 return x.no?"<em>"+imesc(t("cb.noShot",{x:x.no.replace(/^这一步没有截图\s*[：:]\s*/,"")}))+"</em>":""}
function cbPath(p){return p&&p.length?'<div class="cbpath" aria-label="'+imesc(t("cb.pathA",{x:p.join(" \u203a ")}))+'">'+CBI.pin+"<span>"+p.map(imesc).join("<i>\u203a</i>")+"</span></div>":""}
/* T-494: in the native shell the plan page opens in the in-app Safari with the speak-while-viewing rail on top; what is said hangs on this card (plan.open). Elsewhere: the plain link. */
function cbPlanNative(a,e){var c=window.NWEB_NATIVE&&NWEB_NATIVE.caps;if(!(c&&c.planVoice)||typeof window.NWEB_NATIVE_CALL!=="function"||!a.dataset.cbcard)return false;e.preventDefault();e.stopPropagation();
 Promise.resolve(NWEB_NATIVE_CALL("plan.open",{url:a.href,card:a.dataset.cbcard})).catch(function(){window.open(a.href,"_blank","noopener")});return true}
function cbGoBtn(c,key,cls){var u=c&&c.see&&cbHref(c.see.link);return u?'<a class="cbgo press'+(cls?" "+cls:"")+'" href="'+imesc(u)+'" target="_blank" rel="noopener" data-cbseen="'+imesc(key||"")+'" data-cbcard="'+imesc(c.id||"")+'"><span>'+imesc(c.see.label||t("cb.go"))+"</span>"+CBI.go+"</a>":""}
function cbDraft(id){dqdLoad();return CB.draft[id]||(CB.draft[id]={fix:false,text:"",pick:null,multi:null,conf:false})}
/* ---- T-165 (draft part of T-112 C, t112-view 1b0fe5b): what he typed and has not sent stays on this device, per account and place, until the
   server took it or he emptied the box; closing a window, another window, a reload or the app being killed do not lose it.
   localStorage "dq-drafts.<account>" = {key: {v: text, s/e: cursor, t: when}}. Keys: "im:<conversation>" the bottom bar (also its full editor),
   "w:<conversation>:<window>" the window's line (ticket, card incl. 要改, idea), "nw" a new idea, "cb:<card>" the card's 要改 tag,
   "cb:<card>#<item>" an item's note, "dz:<polishing conversation>:<node>" the designer's note box (lib/designer/wire.js), "o:<clientId>" a line sent but not yet taken by the server: after a reload it goes back into its box
   unless the conversation already has it. Text only; picked files stay in memory as before. ---- */
var DQD={u:null,m:{},tm:0,src:null};
function dqdLoad(){var me=window.API&&API.me?API.me():null,u=me?String(me.id):"";if(DQD.u===u)return DQD.m;var was=DQD.u;DQD.u=u;DQD.m={};
 try{var o=JSON.parse(localStorage.getItem("dq-drafts."+u)||"{}");if(o&&typeof o==="object"&&!Array.isArray(o))DQD.m=o}catch(_){}
 if(was!==null)CB.draft={};Object.keys(DQD.m).forEach(function(k){var x=DQD.m[k];if(k.indexOf("cb:")===0&&x)CB.draft[k.slice(3)]={fix:!!x.fix,text:x.v||"",pick:x.ip==null?null:x.ip,multi:Array.isArray(x.im)?x.im:null,choiceRev:x.ir,conf:false,key:x.ik,q:x.iq,voice:x.iv||null}});return DQD.m}
function dqdGet(k){return dqdLoad()[k]||null}
function dqdPut(k,v,s,e){var m=dqdLoad(),o=m[k];if(!v){if(!o)return;delete m[k]}else{o=m[k]=o||{};o.v=v;if(s!=null){o.s=s;o.e=e}o.t=Date.now()}dqdSoon()}
function dqdSoon(){if(!DQD.tm)DQD.tm=setTimeout(dqdSave,300)}
function dqdSave(){clearTimeout(DQD.tm);DQD.tm=0;dqdLoad();var m=DQD.m,now=Date.now();
 /* the card part lives in CB.draft (要改 tag, item notes): mirrored here, cursor and time kept */
 Object.keys(m).forEach(function(k){if(k.indexOf("cb:")===0&&!CB.draft[k.slice(3)])delete m[k]});
 Object.keys(CB.draft).forEach(function(id){var d=CB.draft[id],k="cb:"+id,o=m[k],x=id.indexOf("#")>0?d.text||"":"",f=id.indexOf("#")<0&&!!d.fix;
  var kv=id.indexOf("#~")>0&&d.voice&&d.voice.id;var hp=id.indexOf("#")<0&&(d.pick!=null||Array.isArray(d.multi)&&d.multi.some(function(v){return v!=null}));if(!x&&!f&&!kv&&!hp){delete m[k];return}if(!o||o.v!==x||!!o.fix!==f){o=m[k]=Object.assign(o||{},{v:x,t:now});if(f)o.fix=1;else delete o.fix}if(o&&d.key!=null)o.ik=d.key;if(o&&d.q)o.iq=d.q;if(o){if(kv)o.iv=d.voice;else delete o.iv;var pv=JSON.stringify([o.ip,o.im]);if(hp&&d.pick!=null)o.ip=d.pick;else delete o.ip;if(hp&&Array.isArray(d.multi))o.im=d.multi;else delete o.im;if(hp&&d.choiceRev!=null)o.ir=d.choiceRev;else delete o.ir;if(pv!==JSON.stringify([o.ip,o.im]))o.t=now}});
 var K=Object.keys(m).filter(function(k){return now-(m[k].t||0)<2592e6}).sort(function(a,b){return m[b].t-m[a].t}).slice(0,80),n={};K.forEach(function(k){n[k]=m[k]});DQD.m=m=n;
 try{if(K.length)localStorage.setItem("dq-drafts."+DQD.u,JSON.stringify(m));else localStorage.removeItem("dq-drafts."+DQD.u)}catch(_){}}
function dqdWKey(det){return det==="idea:+"?"nw":"w:"+(CB.k||CH.cur)+":"+det}
function dqdKeyOf(el){if(!el)return null;if(el.id==="imta")return CH.ed?null:"im:"+CH.cur;if(el.id==="dznt")return window.DZ&&DZ.adv&&DZ.sel?"dz:"+DZ.adv+":"+DZ.sel:null;if(el.id==="imedta")return IMED?"im:"+IMED.k:null;if(el.id==="cbsy")return CB.det?dqdWKey(CB.det):null;
 var q=el.dataset;return q&&q.cbin!=null&&q.cbof?"cb:"+q.cbof+"#"+q.cbin:null}
/* the cursor: kept on every keystroke and when the box loses focus; put back when the box is drawn again */
function dqdSel(el){var k=dqdKeyOf(el),o=k&&dqdGet(k);if(o&&o.v===el.value&&el.selectionStart!=null&&(o.s!==el.selectionStart||o.e!==el.selectionEnd)){o.s=el.selectionStart;o.e=el.selectionEnd;dqdSoon()}}
function dqdCaret(el){var o=el&&dqdGet(dqdKeyOf(el));if(o&&o.s!=null&&o.v===el.value)try{el.setSelectionRange(o.s,o.e)}catch(_){}}
addEventListener("input",function(e){var el=e.target,k=dqdKeyOf(el);if(!k)return;if(k.indexOf("cb:")!==0){dqdPut(k,el.value,el.selectionStart,el.selectionEnd);return}
 setTimeout(function(){dqdSave();dqdSel(el)},0)},true);   /* an item's note: CB.draft gets the text in the T-136 listener after this one */
/* the bottom bar's drafts (CH.draft[conversation]) are read from and written to this store */
CH.draft=new Proxy({},{get:function(o,k){var x=typeof k==="string"&&dqdGet("im:"+k);return x?x.v:void 0},set:function(o,k,v){if(typeof k==="string")dqdPut("im:"+k,v);return true},
 deleteProperty:function(o,k){if(typeof k==="string")dqdPut("im:"+k,"");return true}});
function dqdOut(cid,k,src,v){var m=dqdLoad();m["o:"+cid]={k:k,b:src,v:v,t:Date.now()};dqdSoon()}
["focusout","keyup","pointerup","select"].forEach(function(n){addEventListener(n,function(e){dqdSel(e.target)},true)});
document.addEventListener("selectionchange",function(){dqdSel(document.activeElement)});
addEventListener("pagehide",function(){dqdSel(document.activeElement);dqdSave();imViewSave(CH.cur,true)});
document.addEventListener("visibilitychange",function(){if(document.hidden){dqdSel(document.activeElement);dqdSave()}});
/* a line sent from a box: kept as "o:<clientId>" until the server has it (imsend / imkick / imdrop) */
function dqdOutBack(k){var m=dqdLoad(),B=imM(k),ch=0;Object.keys(m).forEach(function(key){var o=m[key];if(key.indexOf("o:")!==0||o.k!==k)return;var cid=key.slice(2);
  if(CH.out.some(function(x){return x.clientId===cid}))return;delete m[key];ch=1;if(B.items.some(function(x){return!x._l&&x.clientId===cid}))return;
  var bx=m[o.b],cur=bx&&bx.v||"";if(cur.indexOf(o.v)<0)dqdPut(o.b,cur?o.v+"\n"+cur:o.v)});
 if(!ch)return;dqdSoon();var ta=$("imta");if(ta&&!CH.ed&&CH.cur===k&&ta!==document.activeElement){ta.value=CH.draft[k]||"";imgrow();imbtn()}
 var sy=$("cbsy");if(sy&&CB.det&&sy!==document.activeElement){var o2=dqdGet(dqdWKey(CB.det));if(o2&&o2.v!==sy.value){sy.value=o2.v;cbSyBtn()}}}
function cbMessageRef(box,det){
 if(box!=="cbsy"||!det)return null;
 if(det.indexOf("idea:")===0)return {kind:"idea",id:det.slice(5)};
 var card=cbCardOf(det,null,true);
 if(card&&!card.held&&cbDraft(card.id).fix&&!["multi","choice","upload"].includes(card.reply.mode))return {kind:"card",id:card.id,label:"fix"};
 return card?{kind:"card",id:card.id,comment:Object.assign({rev:card.rev},card.held?{}:cbSelections(card))}:{kind:"ticket",id:det};
}
function cbRevisionLabel(c){
 var mode=c.reply&&c.reply.mode;
 return mode==="done"?"stuck":mode==="close"?"lack":mode==="choice"?"neither":c.kind==="dev"?"hold":"fix";
}
/* T-103: a reply the PM recorded from his words says so, everywhere a reply is shown */
function cbAnsSaid(c){var m=c.reply&&c.reply.mode||"pass",a=c.ans;
 if(a.decision==="rework")return t("cb.ans.rework");
 if(a.decision!=="pass"&&!a.q)return t("cb.ans.you",{x:a.text});
 return t("cb.ans.pmAs",{x:!a.ok?t("cb.lb."+(a.originalLabel&&a.originalLabel!=="pass"?a.originalLabel:"fix")):m==="choice"||m==="multi"?a.text:t(m==="done"?"cb.r.done":m==="close"?"cb.r.close":"cb.lb.pass")})}
function cbNegativeToast(c){return c.reply.mode==="close"?"cb.fl.lack":"cb.fl.returned"}
/* A recommendation is a label, never an answer. The same two capsules serve rows with and without a picture. */
function cbDecRows(c,D,id){return'<p class="cbp1 g-dech">'+imesc(t("cb.dec.head",{n:c.reply.items.length}))+'</p><p class="g-decnote">'+imesc(t("cb.dec.note"))+'</p><div class="grp g-dec">'+c.reply.items.map(function(x,i){
 return'<div class="li g-decr"><span class="sxt"><b>'+imesc(x.q)+'</b>'+(x.rec==null?"":"<small>"+imesc(t(x.rec?"cb.dec.rec1":"cb.dec.rec0"))+"</small>")+'</span>'+cbIYn(c,i,D,true)+'</div>'}).join("")+"</div>"}
function cbReply(c){var m=c.reply&&c.reply.mode||"pass",D=cbChoiceDraft(c),id=imesc(c.id),h=cbIHas(c)?"":cbIOrph(c),ok=m==="done"?"cb.r.done":m==="close"?"cb.r.close":c.kind==="dev"?"cb.r.approve":"cb.r.pass",action=cbRevisionLabel(c);
 if(c.ans){var a=c.ans,final=a.decision==="rework"||a.decision==="pass",original=a.decision==="rework"&&a.originalLabel==="pass";
  return'<div class="cbdone '+(a.ok?"ok":"fix")+'">'+(a.ok?CBI.ok:(IC.undo||CBI.right))+"<div><b>"+imesc(final?cbAnsSaid(c):cbIHas(c)&&m==="multi"&&!a.q?t("cb.ans.you",{x:t(a.ok?"cb.r.pass":"cb.i.fix")}):a.q||a.ok?cbAnsSaid(c):t(m==="close"?"cb.ans.lack":"cb.ans.returned",{x:a.text}))+"</b><span>"+imesc(pjAgo(a.at)+(a.say?" \u00b7 "+t("cb.ans.next",{x:a.say}):""))+"</span>"+(original?'<em class="cbrc cbq">'+imesc(t("cb.ans.originalPass"))+"</em>":"")+(a.q?'<em class="cbrc cbq">'+imesc(t("cb.pwSaid",{x:a.q}))+"</em>":"")+(a.rc?'<em class="cbrc">'+imesc(a.rc)+"</em>":"")+(cbIHas(c)?cbIAns(c):"")+"</div></div>"+cbFiles(c)}
 if(c.held){var hold=c.hold||{},said=hold.intent==="comment"||hold.decision,option=hold.choice&&m==="choice"&&c.reply.opts.find(function(o){return o.k===hold.choice});
  var sub=hold.decision?t("cb.heldAction",{x:t("cb.lb."+hold.decision)}):said?"":(c.hold?t("cb.tagAs",{x:t("cb.lb."+hold.lb)})+" \u00b7 ":"")+t("cb.pwSub");
  return cbIOrph(c)+'<div class="cbdone ok" role="status">'+(said?CBI.chat:CBI.ok)+"<div><b>"+imesc(t(said?"cb.commentHeld":"cb.pw"))+"</b>"+(sub?"<span>"+imesc(sub)+"</span>":"")+(hold.text?'<em class="cbrc cbq">'+imesc(t("cb.pwSaid",{x:hold.text}))+"</em>":"")+(option?'<em class="cbrc">'+imesc(option.t)+"</em>":"")+cbIAns(c,hold)+"</div></div>"}
 if(m==="choice"){
  if(cbIHas(c))h+=cbIOpts(c,D,id);else h+='<div class="cbopts" role="radiogroup" aria-label="'+t("cb.h.reply")+'">'+c.reply.opts.map(function(o){
   var letter=/^[a-z]$/i.test(o.k)?o.k.toUpperCase():"",images=c.see&&c.see.imgs||[],
    index=letter?images.findIndex(function(img){return new RegExp("^"+letter+"(?:\\s|版|案|[：:.)、-]|$)","i").test(img.c||"")}):-1;
   var option='<button class="cbopt press" role="radio" aria-checked="'+(D.pick===o.k)+'" data-cbpick="'+imesc(o.k)+'" data-cbof="'+id+'"><span><b>'+
    imesc((letter?letter+" · ":"")+o.t)+"</b>"+(o.sub?"<small>"+imesc(o.sub)+"</small>":"")+"</span>"+(o.rec?cbChip("rec",t("cb.r.rec")):"")+'<i class="cboptck" aria-hidden="true">'+CBI.ok+"</i></button>";
   return index<0?option:'<div class="cbopt-line">'+option+'<button class="cbopt-thumb press" data-cboptimg="'+index+'" aria-label="'+imesc(t("cb.optionImage",{x:letter}))+'"><img alt="" src="'+imesc(images[index].u)+'"></button></div>'
  }).join("")+"</div>"}
 if(m==="multi"){if(!D.multi)D.multi=[];
  if(cbIHas(c)){h+=cbIItems(c,D,id);if(!(D.conf&&cbHeavy(c)))return h+cbIFoot(c)}
  else h+=cbDecRows(c,D,id)}
 if(m==="upload"&&!D.fix)return h+cbUpload(c,D);
 if(D.conf&&cbHeavy(c))return h+'<div class="cbconf" role="alert"><p id="cbcf-'+id+'">'+imesc(t("cb.conf."+cbHeavy(c)))+'</p><div class="cbbtns"><button class="cbb press" data-cbconfx="'+id+'">'+t("common.cancel")+'</button><button class="cbb pri press" id="cbsure" data-cbok="'+id+'" data-cbsure="1" aria-describedby="cbcf-'+id+'">'+CBI.ok+"<span>"+t("cb.conf.ok")+"</span></button></div></div>";
  return h+'<div class="cbbtns"><button class="cbb press'+(D.fix?" on":"")+'" data-cbfix="'+id+'" aria-pressed="'+!!D.fix+'">'+(m==="multi"?t("cb.r.say"):t("cb.r."+action))+'</button>'+(c.kind==="plan"&&cfOn()?'<button class="cbb press rt" data-cbrethink="'+id+'">'+t("cb.r.rethink")+"</button>":"")+'<button class="cbb pri press" data-cbok="'+id+'"'+((m==="choice"&&!D.pick||m==="multi"&&!cbIState(c).canSend)?" disabled":"")+">"+CBI.ok+"<span>"+t(m==="choice"||m==="multi"?"cb.r.pick":ok)+"</span></button></div>"}
/* T-136: cards with pictures share the same row controls in the detail and in the picture viewer. */
function cbIHas(c){var r=c&&c.reply;return!!r&&(r.mode==="multi"?r.items.some(function(x){return x.img}):r.mode==="choice"?r.opts.some(function(o){return o.img}):false)}
function cbINote(cid,k){var n=cbDraft(cid+"#"+k);if(n.key==null){var c=CBD.cd(cbS(),cid),x=c&&c.reply&&c.reply.mode==="multi"&&c.reply.items[+k];if(x){n.key=x.key;n.q=x.q}}return n}
/* T-511: answers and per-item notes belong to the item's key, not to its place in the list (an item can vanish while the rev stays) */
function cbAwSet(d){var c=CBD.cd(cbS(),d.cbof),D=c?cbChoiceDraft(c):cbDraft(d.cbof),yn=d.cbaw.split(":"),i=+yn[0];
 if(c&&c.reply&&c.reply.items&&d.cbak!=null){i=c.reply.items.findIndex(function(x){return x.key===d.cbak});if(i<0){toast(t("cf.e.selection_stale"));return}}
 if(D.multi)D.multi[i]=+yn[1]}
function cbKeySync(c,D){var ks=c.reply&&c.reply.mode==="multi"?c.reply.items.map(function(x){return x.key}):c.reply&&c.reply.mode==="choice"?c.reply.opts.map(function(o){return o.k}):null;if(!ks)return;
 if(c.reply.mode==="multi"){
  if(D.mkeys&&D.mkeys.join("\u0001")!==ks.join("\u0001")){var old=D.mkeys,M=D.multi,nm=null;
   if(M){nm=ks.map(function(k){var j=old.indexOf(k);return j<0?null:M[j]==null?null:M[j]})}
   D.multi=nm}
  D.mkeys=ks;
  var pre=c.id+"#",moved={};
  Object.keys(CB.draft).forEach(function(k){if(k.indexOf(pre)!==0)return;var n=CB.draft[k];
   if(k.charAt(pre.length)==="~")return;   /* kept note of an item that left the card */
   if(n.key==null){var x=c.reply.items[+k.slice(pre.length)];if(x){n.key=x.key;n.q=x.q}return}
   var j=ks.indexOf(n.key);if(String(j)!==k.slice(pre.length)){delete CB.draft[k];if(j>=0){n.q=c.reply.items[j].q;moved[pre+j]=n}else if((n.text||"").trim()||n.voice&&n.voice.id)moved[pre+"~"+n.key]=n}});
  Object.keys(moved).forEach(function(k){CB.draft[k]=moved[k]})}
 else if(D.pick!=null&&ks.indexOf(D.pick)<0)D.pick=null}   /* {text, voice: {id, s}, up: saving the recording} */
function cbIYn(c,i,D,hideRec){var id=imesc(c.id),x=c.reply.items[i];return'<div class="cbmr">'+(hideRec||x.rec==null?"":"<small>"+imesc(t("cb.r.recIs",{x:t(x.rec?"cb.r.yes":"cb.r.no")}))+"</small>")+
 '<div class="cbaw" role="radiogroup" aria-label="'+imesc(x.q)+'">'+[1,0].map(function(v){return'<button type="button" role="radio" class="glass cap txt press" aria-checked="'+(D.multi[i]===v)+'" data-cbaw="'+i+":"+v+'" data-cbak="'+imesc(x.key)+'" data-cbof="'+id+'">'+t(v?"cb.r.yes":"cb.r.no")+"</button>"}).join("")+"</div></div>"}
function cbITh(u,k,id,label){return'<button type="button" class="cbith press" data-cbiimg="'+imesc(k)+'" data-cbof="'+id+'" aria-label="'+imesc(t("cb.img.open",{x:label}))+'"><img alt="" src="'+imesc(u)+'"></button>'}
function cbIBar(c,k){var id=imesc(c.id),n=cbINote(c.id,k),v=n.voice;
 return'<div class="cbiio"><div class="cbrec cbirec" data-cbirec="'+k+'" data-cbof="'+id+'"></div><div class="cbisay">'+kitInputBox('<textarea rows="1" maxlength="600" enterkeyhint="done" placeholder="'+imesc(t("cb.i.ph"))+'" aria-label="'+imesc(t("cb.i.ph"))+'" data-cbin="'+k+'" data-cbof="'+id+'">'+imesc(n.text||"")+"</textarea>"+
  '<button type="button" class="imsend press mic" data-cbimic="'+k+'" data-cbof="'+id+'" aria-label="'+imesc(t("chat.rec.holdToTalk"))+'"'+(n.up?" disabled":"")+">"+kitInputGlyph(false)+"</button>",true)+"</div>"+
  (n.up?'<span class="cbivc">'+IC.wave+"<span>"+imesc(t("cb.i.saving"))+"</span></span>":v?'<span class="cbivc">'+IC.wave+"<span>"+imesc(t("cb.i.voice",{d:fmt(v.s)}))+'</span><button type="button" class="press" data-cbivx="'+k+'" data-cbof="'+id+'" aria-label="'+imesc(t("cb.i.voiceX"))+'">&times;</button></span>':"")+"</div>"}
function cbIOrph(c){var pre=c.id+"#~",h="";Object.keys(CB.draft).forEach(function(k){if(k.indexOf(pre)!==0)return;var n=CB.draft[k],tx=(n.text||"").trim(),v=n.voice&&n.voice.id;if(!tx&&!v)return;
 h+='<div class="cbiorph"><b>'+imesc(t("cb.i.orph",{q:n.q||""}))+"</b>"+(tx?"<p>"+imesc(n.text)+"</p>":"")+(v?'<audio controls preload="none" src="'+imesc(cfFileUrl(n.voice.id))+'"></audio>':"")+'<button type="button" class="glass cap txt press" data-cbiox="'+imesc(k.slice(pre.length))+'" data-cbof="'+imesc(c.id)+'">'+imesc(t("cb.i.orphX"))+"</button></div>"});return h}
function cbIItems(c,D,id){return cbIOrph(c)+'<ol class="cbmul">'+c.reply.items.map(function(x,i){var k=String(i);
 return'<li class="'+(x.img?"cbirow":"cbinoimg")+(D.cur===k?" cbicur":"")+'" data-cbrow="'+k+'">'+(x.img?cbITh(x.img,k,id,x.q):"")+'<div class="cbib"><span>'+imesc(x.q)+"</span>"+cbIYn(c,i,D)+cbIBar(c,k)+"</div></li>"}).join("")+"</ol>"}
function cbIOpt(o,D,id){var l=/^[a-z]$/i.test(o.k)?o.k.toUpperCase()+" \u00b7 ":"";return'<button class="cbopt press" role="radio" aria-checked="'+(D.pick===o.k)+'" data-cbpick="'+imesc(o.k)+'" data-cbof="'+id+'"><span><b>'+
 imesc(l+o.t)+"</b>"+(o.sub?"<small>"+imesc(o.sub)+"</small>":"")+"</span>"+(o.rec?cbChip("rec",t("cb.r.rec")):"")+'<i class="cboptck" aria-hidden="true">'+CBI.ok+"</i></button>"}
function cbIOpts(c,D,id){return'<div class="cbopts" role="radiogroup" aria-label="'+t("cb.h.reply")+'">'+c.reply.opts.map(function(o){var b=cbIOpt(o,D,id);
 return o.img?'<div class="cbiopt'+(D.cur===o.k?" cbicur":"")+'" data-cbrow="'+imesc(o.k)+'">'+cbITh(o.img,o.k,id,o.t)+b+"</div>":b}).join("")+"</div>"}
function cbIState(c){var M=cbChoiceDraft(c).multi||[],s={yes:0,no:0,miss:0,said:0,uploading:false};
 c.reply.items.forEach(function(x,i){var v=M[i],n=CB.draft[c.id+"#"+i];if(v===1)s.yes++;else if(v===0)s.no++;else s.miss++;
  if(n){if((n.text||"").trim()||n.voice)s.said++;if(n.up)s.uploading=true}});
 s.canSend=!!(s.yes||s.no||s.said)&&!s.uploading;return s}
function cbIFootH(c){var s=cbIState(c),sum=[s.yes?t("cb.i.nYes",{n:s.yes}):"",s.no?t("cb.i.nNo",{n:s.no}):"",s.said?t("cb.i.nSaid",{n:s.said}):"",s.miss?t("cb.i.nMiss",{n:s.miss}):""].filter(Boolean).join(" \u00b7 ");
 return'<p class="cbisum">'+imesc(sum)+'</p><div class="cbbtns"><button class="cbb pri press" data-cbigo="'+imesc(c.id)+'"'+(s.canSend?"":" disabled")+'>'+CBI.ok+"<span>"+imesc(t(s.said?"cb.sendComment":"cb.r.pick"))+"</span></button></div>"}
function cbIFoot(c){return'<div class="cbift">'+cbIFootH(c)+"</div>"}
function cbIAns(c,a){a=a||c.ans;if(c.reply.mode!=="multi"||!a||!a.picks&&!a.notes)return"";var N=a.notes||{},P=a.picks||{};
 return'<span class="cbians">'+c.reply.items.map(function(x,i){var n=Object.hasOwn(N,x.key)?N[x.key]:{},v=Object.hasOwn(P,x.key)?P[x.key]:null;
  if(v===null&&!n.text&&!n.voice)return"";
  return"<em><b>"+(i+1)+". "+(v===null?"":imesc(t(v?"cb.r.yes":"cb.r.no")))+"</b>"+(n.text?"\u3000"+imesc(n.text):"")+(n.voice?"\u3000"+imesc(t("cb.i.voiceShort")):"")+"</em>"}).join("")+"</span>"}
function cbIInView(r){try{r.scrollIntoView({block:"center"})}catch(_){}}
function cbIGo(id){var c=CBD.cd(cbS(),id);if(!c||c.ans||c.held||!cbIState(c).canSend)return;
 cbSubmitChoice(c,false)}
/* the recording made on an item's bar: kept on the card (demo: in memory only), shown on the item as "voice 0:03 ×" */
function cbIVoice(cid,k,blob,sec){var n=cbINote(cid,k),done=function(v){n.up=0;n.voice=v;cbIRepaint();if(v)toast(t("cb.i.saved",{n:+k+1}))};
 if(!cfOn()||!blob){done({id:"",s:sec});return}n.up=1;cbIRepaint();
 svcRetry(function(){return fetch("/api/collab/cards/"+encodeURIComponent(cid)+"/voice",{method:"POST",credentials:"same-origin",body:blob})
  .then(function(r){return r.json().catch(function(){return null}).then(function(j){if(!r.ok)throw aerr(r.status,j&&j.error&&j.error.code||"http_"+r.status);return j})},function(){throw aerr(0,"network")})})
 .then(function(j){done({id:j.voice,s:sec})},function(){done(null);toast(t("cb.i.saveFail"))})}
function cbIRepaint(){cbPaintWin();cbIPanel(false)}
/* the viewer on an item's picture */
function cbIView(cid,k){var c=CBD.cd(cbS(),cid);if(!c||!c.reply||c.ans)return;var L=[];
 if(c.reply.mode==="multi")c.reply.items.forEach(function(x,i){if(x.img)L.push({u:x.img,c:(i+1)+". "+x.q,k:String(i)})});
 else c.reply.opts.forEach(function(o){if(o.img)L.push({u:o.img,c:o.t,k:o.k})});
 var i=L.findIndex(function(x){return x.k===k});if(i>=0)cbLb(L,i,cid)}
function cbIPanel(scroll){var l=$("cblb"),w=CBL.it;if(!l||!w)return;var c=CBD.cd(cbS(),w.cid),x=CBL.l[CBL.i],p=l.querySelector(".cbipn");if(!c||c.ans||!p||!x)return;
 var D=cbDraft(c.id),k=x.k,id=imesc(c.id);if(w.k!=null&&w.k!==k&&cbRecOwn()&&CB.vw.lb){imrecDrop(true);CB.vw=null;toast(t("chat.rec.canceled"))}w.k=k;D.cur=k;
 if(c.reply.mode==="multi"){var i=+k;p.innerHTML='<p class="cbiq">'+(i+1)+". "+imesc(c.reply.items[i].q)+"</p>"+cbIYn(c,i,D)+cbIBar(c,k)}
 else p.innerHTML=cbIOpt(c.reply.opts.filter(function(o){return o.k===k})[0],D,id);
 [].forEach.call(p.querySelectorAll("textarea[data-cbin]"),taGrow);window.glassUp&&glassUp();if(cbRecOwn()&&CB.vw.lb)imPaintIn();
 var W=$("cbW");if(W)[].forEach.call(W.querySelectorAll("[data-cbrow]"),function(r){var on=r.dataset.cbrow===k;r.classList.toggle("cbicur",on);if(on&&scroll)cbIInView(r)})}
/* clicks inside the viewer's answer panel (the viewer lives outside the window, so the window's click handler does not see them) */
function cbIClick(tg,b,d,e){if(tg.closest("[data-cbirec]")){cbRecKeys(b,d);return}
 if(d.cbaw){cbAwSet(d)}
 else if(d.cbpick!=null)cbDraft(d.cbof).pick=d.cbpick;
 else if(d.cbivx!=null)cbINote(d.cbof,d.cbivx).voice=null;
 else if(d.cbiox!=null)delete CB.draft[d.cbof+"#~"+d.cbiox];
 else if(d.cbimic!=null){if(!e.detail)vlTap("cb",true,void 0,b);return}
 else return;
 cbIRepaint()}
/*{{LEGACY:s01}}*/
/*{{LEGACY:s02}}*/
/* One submit row, even when editing the first of many questions. Let the
   existing bottom inset follow the keyboard; return the row to its list on blur. */
addEventListener("focusin",function(e){var a=e.target;
 if(!a.matches?.("#cbreply .cbmul textarea[data-cbin]"))return;
 var v=a.closest(".cbwv"),list=a.closest(".cbmul"),foot=list.nextElementSibling,slot=v?.parentElement.querySelector(".cbsayw");
 if(!foot?.matches(".cbift")||!slot)return;
 /* WebKit would blur and move the row back between mouse down and click. */
 function hold(e){if(foot.parentNode===slot&&e.target.closest("[data-cbigo]"))e.preventDefault()}
 function restore(){if(foot.parentNode===slot)list.after(foot)}
 function done(){ro.disconnect();cancelAnimationFrame(frame);restore();foot.removeEventListener("mousedown",hold);a.removeEventListener("input",schedule)}
 function reveal(){
  if(!a.isConnected||!foot.isConnected||document.activeElement!==a){done();return}
  if(document.documentElement.matches(".imkb,.tier-short")){if(foot.parentNode!==slot)slot.appendChild(foot)}else restore();
  DQLayout.reveal(v,a,{block:"nearest"});
  /* Rebase keep after revealing: resize would otherwise restore the pre-keyboard anchor. */
  DQLayout.keep(v,noop)}
 /* The viewport and the list can resize independently (late thumbnails). */
 var frame,ro=new ResizeObserver(schedule);
 function schedule(){cancelAnimationFrame(frame);frame=requestAnimationFrame(reveal)}
 [v,list,a].forEach(function(x){ro.observe(x)});
 foot.addEventListener("mousedown",hold);
 a.addEventListener("input",schedule);a.addEventListener("blur",done,{once:true})},true);
addEventListener("input",function(e){var q=e.target.dataset;if(!q||q.cbin==null||!q.cbof)return;cbINote(q.cbof,q.cbin).text=e.target.value;
 [].forEach.call(document.querySelectorAll('textarea[data-cbin="'+q.cbin+'"]'),function(x){if(x!==e.target&&x.dataset.cbof===q.cbof){x.value=e.target.value;taGrow(x)}});
 var c=CBD.cd(cbS(),q.cbof),f=document.querySelector("#cbW .cbift");if(c&&f&&!c.ans)f.innerHTML=cbIFootH(c)},true);
/* upload reply (T-075): pick files, check type, send them in one request; a secret card never shows the file back */
function cbFiles(c){var F=c.ans&&c.ans.files||[];if(!F.length)return"";
 return'<ul class="cbupf done">'+F.map(function(f){return f.secret?'<li class="sec"><span>'+imesc(f.name)+"</span><small>"+imesc(t(f.deleted?"cb.up.gone":"cb.up.kept"))+"</small></li>"
  :'<li><a href="/api/collab/files/'+encodeURIComponent(f.id)+'" download="'+imesc(f.name)+'">'+imesc(f.name)+"</a><small>"+imesc(cbBytes(f.size))+"</small></li>"}).join("")+"</ul>"}
function cbBytes(n){return n<1024?n+" B":n<1048576?Math.round(n/1024)+" KB":(n/1048576).toFixed(1)+" MB"}
function cbUpload(c,D){var r=c.reply,id=imesc(c.id),F=D.files||[],acc=r.accept.join(" ");
 return'<div class="cbup">'+(r.label?'<p class="cbupl">'+imesc(r.label)+"</p>":"")+(r.secret?'<p class="cbups">'+imesc(t("cb.up.secret"))+"</p>":"")+
  (acc?'<p class="cbupt">'+imesc(t("cb.up.types",{x:acc}))+"</p>":"")+
  '<ul class="cbupf">'+F.map(function(f,i){return"<li><span>"+imesc(f.name)+"</span><small>"+imesc(cbBytes(f.size))+'</small><button type="button" class="press" data-cbupx="'+i+'" data-cbof="'+id+'" aria-label="'+imesc(t("cb.up.remove"))+'">&times;</button></li>'}).join("")+"</ul>"+
  '<div class="cbbtns"><label class="cbb press"><input type="file" class="cbupin" data-cbupin="'+id+'"'+(r.max>1?" multiple":"")+(D.busy?" disabled":"")+"><span>"+imesc(t("cb.up.pick"))+"</span></label>"+
  '<button type="button" class="cbb pri press" data-cbupgo="'+id+'"'+(!F.length||D.busy?" disabled":"")+"><span>"+imesc(t(D.busy?"cb.up.busy":"cb.up.send"))+"</span></button></div></div>"}
function cbUpPick(id,list){var c=CBD.cd(cbS(),id),D=cbDraft(id);if(!c||c.ans||!list)return;D.files=D.files||[];var r=c.reply,bad=false,many=false;
 Array.prototype.forEach.call(list,function(f){var ext=(/\.[A-Za-z0-9]{1,10}$/.exec(f.name)||[""])[0].toLowerCase();
  if(r.accept.length&&r.accept.indexOf(ext)<0){bad=true;return}
  if(D.files.length>=r.max){many=true;return}
  D.files.push(f)});
 if(bad)toast(t("cb.up.types",{x:r.accept.join(" ")}));else if(many)toast(t("cb.up.many",{n:r.max}));
 cbPaintWin()}
function cfUpload(id){var c=CBD.cd(CFS,id),D=cbDraft(id);if(!c||c.ans||D.busy||!(D.files||[]).length)return;
 var fd=new FormData(),tx=D.files.map(function(f){return f.name}).join(", ");fd.append("clientId",D.upCid||(D.upCid=cfCid("u")));fd.append("rev",String(c.rev));
 D.files.forEach(function(f){fd.append("file",f,f.name)});
 CB.last=id;var tid=c.ticket;D.busy=true;cbPaintWin();
 svcRetry(function(){return cfReq("POST","/api/collab/cards/"+encodeURIComponent(id)+"/upload",fd)}).then(function(r){var j=r.j||{};delete CB.draft[id];dqdSoon();cfMerge(j);
   CB.det=null;var hadHist=CB.hist;CB.hist=0;if(hadHist)try{history.back()}catch(_){}
   var tk=cbTix(tid);cbHi(tid);cbFlash({text:t(tk&&tk.g==="wait"?"cb.fl.stay":"cb.fl.replied",{x:tx,title:tk?tk.title:"",col:t("cb.tg."+(tk&&tk.g!=="queue"?tk.g:"run"))}),next:j.next?j.next.ticket:null,left:j.next?j.next.left:0});
   cfPaint();window.dqTone&&dqTone()},
  function(e){D.busy=false;if(e&&e.body&&e.body.code==="bad_field"||e&&e.body&&e.body.code==="too_large"){cbPaintWin();toast(errText(e));return}cfConflict(e,tid)})}
/* a reply takes effect the moment it is tapped (no undo, 产品决定). The weighty "yes" answers get one confirming step first:
   approve a Dev release (dev cards, mode approve) and close a ticket (mode close). Post-release confirmation, pass / fix / A or B do not. */
function cbHeavy(c){var m=c&&c.reply&&c.reply.mode;return!c||c.kind==="release"?"":c.kind==="dev"||m==="approve"?"dev":m==="close"||c.kind==="close"?"close":""}
function cbDemoNote(){return cbS().demo?'<p class="cbdemo">'+t("cb.demoNote")+"</p>":""}
function cbArt(tk,key){var s=cbS(),d=CBSTEP[key][1];if(!d)return null;if(CBMSGK[d]){var m=s.msgs.filter(function(x){return x.ticket===tk.id&&x.kind===d})[0];return m?{t:"msg",o:m}:d==="intake"&&tk.got?{t:"msg",o:{id:"in:"+tk.id,kind:"intake",derived:1,text:tk.got+(tk.added&&tk.added.length?" "+t("cb.addedX",{x:tk.added.join("")}):"")}}:null}
 var c=cbCardOf(tk.id,[d]);return c?{t:"card",o:c}:null}
/* ---- messages hang on their ticket (tid) or on the project as a whole (null) ---- */
function cbMsgsOf(tid){return cbS().msgs.filter(function(m){return tid?m.ticket===tid:!m.ticket&&(CB.pj==="all"||!m.p||m.p===CB.pj)}).sort(function(a,b){return b.at-a.at})}
function cbUnread(tid){return cbMsgsOf(tid).filter(function(m){return m.unread}).length}
function cbPrev(m,old){return m?'<div class="cbk1p'+(old?" old":"")+'">'+cbKindChip("km",m.kind)+cbMdS(m.text)+(m.at?"<time>"+imesc(pjAgo(m.at))+"</time>":"")+"</div>":""}
function cbMsgList(L,fresh){return L.map(function(m){return'<div class="cbtm">'+(fresh&&fresh[m.id]?'<i class="cbnew" role="img" aria-label="'+t("cb.unread")+'"></i>':"")+cbKindChip("km",m.kind)+'<span class="cbw">'+imesc(pjAgo(m.at))+"</span>"+cbMdS(m.text)+"</div>"}).join("")}
function cbDemoNote(){return cbS().demo?'<p class="cbdemo">'+t("cb.demoNote")+"</p>":""}
/* ---- layout ---- */
/* wide screens: the chat list steps aside while the board is open, so the board gets everything right of the navigation sidebar */
var CBFWMQ=matchMedia("(min-width:1180px)");   /* 宽档门槛 1180 照旧，用媒体查询给，不读窗口宽 */
function cbFw(){return CH.mode==="w"&&CBFWMQ.matches}
function cbArea(){var lw=parseFloat(R.style.getPropertyValue("--imlw"))||340;return imcw()-(cbFw()?0:lw)}
function cbSplitOk(){var R0=document.documentElement;return R0.classList.contains("g-top")||R0.classList.contains("g-side")||CH.mode==="w"&&cbArea()>=1080}   /* T-293 ⑧：对话检查器——中宽档（顶部标签栏／边栏）一律尾侧并排，窄档才是底部面板 */
function cbTicketThread(id){return!document.documentElement.classList.contains("g293")&&prodBoardOnly()&&cfOn()&&imcw()>=860&&!!cbTix(id)}   /* T-293 ②：新外壳里卡片详情只有一栏（中宽档尾侧检查器、窄档底部面板），不再分两栏 */
/* T-098: chat column width next to the board. min 300; max leaves the board one column (340 = a 300 column + 2x12 padding + room) */
var CBSW=380,CBSWMIN=300,CBSWBOARD=340,cbSwDrag=null;
function cbSwMax(){var root=$("chat"),p=$("cbProjects"),L=root.classList.contains("cb-project-sidebar")&&p?p.offsetWidth:0;return Math.max(CBSWMIN,root.clientWidth-L-CBSWBOARD)}
function cbSwSaved(){var v=null;try{v=localStorage.getItem("nweb-cbsw")}catch(_){}v=parseInt(v,10);return v>0?v:CBSW}
function cbSwSet(w,save){var root=$("chat"),z=$("cbSz");if(!root)return;var mx=cbSwMax();w=Math.round(Math.max(CBSWMIN,Math.min(mx,w)));root.style.setProperty("--cbsw",w+"px");
 if(z){z.setAttribute("aria-valuemin",CBSWMIN);z.setAttribute("aria-valuemax",mx);z.setAttribute("aria-valuenow",w)}
 if(save){try{if(w===CBSW)localStorage.removeItem("nweb-cbsw");else localStorage.setItem("nweb-cbsw",w)}catch(_){}}return w}
function cbSwLive(){var k=$("cbk");if(k&&cbMode()!==(k.classList.contains("k4")?"k4":k.classList.contains("ks")?"ks":"one"))cbPaint()}
(function(){var drag=null;
 document.addEventListener("pointerdown",function(e){var z=e.target.closest&&e.target.closest("#cbSz");if(!z||e.button)return;e.preventDefault();drag=e.pointerId;z.setPointerCapture(e.pointerId);z.classList.add("on");R.classList.add("cbszing")});
 function cbSzMove(e){var z=$("cbSz");if(drag!==e.pointerId||!z)return;cbSwDrag=cbSwSet($("chat").getBoundingClientRect().right-e.clientX,false);cbSwLive()}   /* 手势：把指针坐标换成对话栏宽（登记在 tools/measure-exceptions.json） */
 document.addEventListener("pointermove",cbSzMove);
 var end=function(e){var z=$("cbSz");if(drag!==e.pointerId)return;drag=null;cbSwDrag=null;R.classList.remove("cbszing");if(z){z.classList.remove("on");cbSwSet(parseFloat($("chat").style.getPropertyValue("--cbsw")),true)}cbSwLive()};
 document.addEventListener("pointerup",end);document.addEventListener("pointercancel",end);
 document.addEventListener("dblclick",function(e){if(e.target.closest&&e.target.closest("#cbSz")){cbSwSet(CBSW,true);cbSwLive()}});
 document.addEventListener("keydown",function(e){if(!e.target.closest||!e.target.closest("#cbSz"))return;var cur=parseFloat($("chat").style.getPropertyValue("--cbsw"))||CBSW,st=e.shiftKey?64:16,w=null;
  if(e.key==="ArrowLeft")w=cur+st;else if(e.key==="ArrowRight")w=cur-st;else if(e.key==="Home")w=CBSWMIN;else if(e.key==="End")w=cbSwMax();else if(e.key==="Enter")w=CBSW;if(w===null)return;e.preventDefault();cbSwSet(w,true);cbSwLive()})})()
function cbCfLoad(){if(CB.cf)return CB.cf;var o={};try{o=JSON.parse(localStorage.getItem("nweb-cbcf")||"{}")||{}}catch(_){}CB.cf=o;return o}
function cbCfSave(){try{localStorage.setItem("nweb-cbcf",JSON.stringify(CB.cf||{}))}catch(_){}}
/* Column folding (one mechanism for all columns): cf[g]=true folded by him, false kept open by him, unset = automatic (only "done" folds itself, and only when the board is too narrow). Per device (localStorage). */
function cbFoldCalc(){var b=$("cbB"),s=b&&getComputedStyle(b),w=b?b.clientWidth-parseFloat(s.paddingLeft)-parseFloat(s.paddingRight):0,cols=cbCols(),n=cols.length,sidebar=!R.classList.contains("g293")&&$("chat").classList.contains("cb-project-sidebar"),cf=cbCfLoad(),set={},f=0;
 cols.forEach(function(g){if(cf[g]===true){set[g]=1;f++}});
 var full=sidebar?210:235,tight=sidebar?187:235,c2=cbColsMin("--dq-cols2-min",560),c3=cbColsMin("--dq-cols3-min",840);
 if(w<n*full&&cf.done===undefined&&cols.indexOf("done")>=0&&n-f>1&&w>=(n-f-1)*tight+(f+1)*56){set.done=1;return{md:"k4",set:set}}
 if(w>=(n-f)*full+f*56)return{md:"k4",set:set};
 /* T-382：内容区够两列（共用值 --dq-cols2-min）就并排，不留单列；放不下的列折在旁边（点开）。开列顺序：进行中、待处理、想法、已结。 */
 if(!prodBoardOnly())return{md:w>=560?"ks":"one",set:w>=560?set:{}};
 if(w>=c2&&Math.min(document.documentElement.clientWidth,document.documentElement.clientHeight)>=c2&&n>1){var v=Math.min(n,w>=c3?3:2),pr=["run","wait","idea","done"].filter(function(g){return cols.indexOf(g)>=0}),open=cols.filter(function(g){return!set[g]});
  for(var pi=pr.length-1;pi>=0&&open.length>v;pi--){var pg=pr[pi];if(set[pg]||cf[pg]===false)continue;set[pg]=1;open=open.filter(function(g){return g!==pg})}
  for(pi=pr.length-1;pi>=0&&open.length>v;pi--){pg=pr[pi];if(set[pg])continue;set[pg]=1;open=open.filter(function(g){return g!==pg})}
  if(open.length>=1)return{md:"k4",set:set,max:v}}
 return{md:"one",set:{}}}
/* T-382：只有看板的页面里，项目侧栏会把看板挤到两列以下、而不占侧栏时放得下两列（Duo 内屏竖 669）：侧栏默认收起，行仍在顶部胶囊菜单里；他点过侧栏钮后以他的选择为准。 */
function cbSideAuto(){var root=$("chat"),B=$("cbB");if(!root||!B||!prodBoardOnly()||R.classList.contains("g293"))return false;var s=getComputedStyle(B),cw=root.clientWidth-parseFloat(s.paddingLeft)-parseFloat(s.paddingRight),L=Math.min(220,Math.max(200,root.clientWidth*.3)),c2=cbColsMin("--dq-cols2-min",560);return cw>=c2&&cw-L<c2}
function cbSideHidden(){return CB.menuSidebarHidden!=null?CB.menuSidebarHidden:cbSideAuto()}
function cbColsMin(name,dflt){var v=parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name));return v>0?v:dflt}
function cbMode(){return cbFoldCalc().md}
function cbDeco(){var root=$("chat");if(!root)return;var on=cbProj();root.classList.toggle("cbc",on);if(!on){CB.k=null;return}
 root.classList.toggle("cbfw",cbFw());var hd=$("imth");if(cbFw()&&!prodNoList()&&hd&&!$("cbbk")){var bk=document.createElement("button");bk.id="cbbk";bk.className="glass round press";bk.setAttribute("aria-label",t("chat.backList"));bk.innerHTML=IC.back;hd.insertBefore(bk,hd.firstChild)}
 var fresh=CB.k!==CH.cur;if(fresh){CB.k=CH.cur;CB.pj=prodBoardOnly()?"all":cbMulti()?(CB.want||cbS().self):"self";CB.want=null;CB.col="wait";CB.det=null;CB.hist=0;CB.chat=false;CB.projectsOpen=false;CB.flash=null;CB.hi=null;CB.kby={};CB.q=null}
 ["cbB","cbT","cbF","cbC","cbS","cbSz","cbW","cbProjects","cbProjectsBack","cbProjectName","cbScope"].forEach(function(x){var o=$(x);if(o&&o.parentNode)o.parentNode.removeChild(o)});   /* drawn again without the page rebuilt (a deep link from another page): never two boards */
 var mk=function(tag,id,cls){var e=document.createElement(tag);e.id=id;e.className=cls;root.appendChild(e);return e};
 var B=mk("section","cbB","cbB");B.setAttribute("aria-label",t("cb.panel"));mk("div","cbT","cbT");mk("div","cbF","cbF").setAttribute("role","status");mk("div","cbC","cbC");mk("div","cbS","cbS");var Z=mk("div","cbSz","cbSz");Z.tabIndex=0;Z.setAttribute("role","separator");Z.setAttribute("aria-orientation","vertical");Z.setAttribute("aria-label",t("cb.resize"));Z.title=t("cb.resize");
 var W=mk("section","cbW","cbW");W.setAttribute("role","dialog");W.setAttribute("aria-modal","true");W.setAttribute("aria-labelledby","cbwt");
 if(prodBoardOnly()&&hd)cbMountProjects(root,hd);
 if(fresh&&CH.mode==="n"){[B,$("cbT"),$("cbC")].forEach(function(e){e.classList.add("in")});setTimeout(function(){[B,$("cbT"),$("cbC")].forEach(function(e){e&&e.classList.remove("in")})},330)}
 cbPaint()}
function cbApply(){var root=$("chat"),t0=$("imt");if(!root||!$("cbB"))return;var split=CB.chat&&cbSplitOk(),open=!!CB.det;
 var projects=$("cbProjects"),sidebar=!!projects&&imcw()>=IMRAIL&&!R.classList.contains("rail")&&!cbSideHidden();
 if(sidebar||open)CB.projectsOpen=false;
 root.classList.toggle("cb-project-sidebar",sidebar);
 root.classList.toggle("cb-projects-open",!!projects&&CB.projectsOpen);
 root.classList.toggle("cbchat",CB.chat&&!split);root.classList.toggle("cbwc",root.clientWidth>=760);root.classList.toggle("cbsplit",split);root.classList.toggle("cbdet",open);cbSwSet(cbSwDrag||cbSwSaved(),false);cbDockChat();
 [$("cbB"),$("cbT"),$("cbC"),t0].forEach(function(e){if(e)e.inert=open||!!projects&&CB.projectsOpen});
 if(projects){
  $("cbF").inert=CB.projectsOpen;
  projects.hidden=!sidebar&&!CB.projectsOpen;
  projects.inert=open;
  $("cbProjectName").hidden=false;   /* 11-21：有侧边栏时胶囊也保留（设计稿第 7 条） */
  $("cbProjectsClose").hidden=sidebar;
  $("cbProjectsTitle").className=sidebar?"imsh2":"imbig";
 }
 var W=$("cbW");if(open)W.removeAttribute("inert");else W.setAttribute("inert","");W.setAttribute("aria-hidden",String(!open))}
function cbFit(){var root=$("chat"),t0=$("imt"),tb=$("tbar"),x=$("cbT");if(!root||!x)return;var low=!!t0&&t0.classList.contains("low");
 if(!low&&tb&&R.classList.contains("topbar")){var b=tb.getBoundingClientRect(),h=x.getBoundingClientRect();root.classList.remove("cblow");h=x.getBoundingClientRect();if(b.width&&getComputedStyle(tb).opacity!=="0"&&h.width&&h.right+8>b.left&&h.left<b.right+8&&h.top<b.bottom)low=true}
 root.classList.toggle("cblow",low);root.style.setProperty("--cbth",x.getBoundingClientRect().height+"px");aiuFit()}
var cb0fit=imfit;imfit=function(){var r=cb0fit.apply(this,arguments);if($("cbB"))cbFit();return r};
/* ---- the board ---- */
function cbColList(g){if(g==="idea")return cbS().ideas.filter(function(x){return x.st!=="dropped"&&(CB.pj==="all"||x.p===CB.pj)}).sort(function(a,b){return(a.parked?1:0)-(b.parked?1:0)||b.at-a.at});var L=cbS().tickets.filter(function(x){return(x.g===g||g==="run"&&x.g==="queue")&&cbScope(x)});
 return L.sort(function(a,b){return g==="done"?b.closedAt-a.closedAt:g==="queue"?0:g==="run"?(cbDoing(b)?1:0)-(cbDoing(a)?1:0)||cbRecent(b)-cbRecent(a):(a.since||0)-(b.since||0)})}
/* ---- T-091: who is doing what now / overview / since you last looked ---- */
function cbLn(tk){return(tk.ln||[]).filter(function(l){return l.state!=="dropped"})}
function cbDoing(tk){return tk.g!=="done"&&cbLn(tk).some(cbFresh)}
function cbRecent(tk){return Math.max(tk.lc||0,tk.ua||0)}
/* T-071: latest sign of progress = newest of lane heartbeatAt/changedAt, ticket laneChangedAt, updatedAt; with the freshest doing lane's title when there is one */
function cbProg(tk){var at=cbRecent(tk),dl=null,dm=0;cbLn(tk).forEach(function(l){var m=Math.max(cfMs(l.heartbeatAt)||0,cfMs(l.changedAt)||0);if(m>at)at=m;if(l.state==="doing"&&m>=dm){dm=m;dl=l}});return at?{at:at,l:dl}:null}
function cbProgTxt(tk){var r=tk.g!=="done"&&tk.g!=="dropped"&&cbProg(tk);return r?{at:r.at,x:t(r.l&&r.l.title?"cb.rp.l":"cb.rp",{d:pjAgo(r.at),title:r.l?r.l.title:""})}:null}
function cbLnFor(l){var n=cfMs(l.startedAt)||cfMs(l.changedAt);return n?Date.now()-n:0}
/* T-151: what a ticket is doing RIGHT NOW comes from its execution lanes, never from its stage ("制作") or "waiting on" (those stay as they are).
   Only a doing lane with a recent sign of life is "doing"; the sync writes a heartbeat at most every 5 minutes, so 12 minutes of silence = "maybe stuck".
   Not doing: paused (lane.pause, from the sync) / queued / really stuck / in review / waiting for you / waiting for someone. */
var CBHB=12*6e4;
function cbBeat(l){return cfMs(l.heartbeatAt)||cfMs(l.startedAt)||cfMs(l.changedAt)}
function cbFresh(l){return l.state==="doing"&&Date.now()-cbBeat(l)<=CBHB}
function cbClock(ms){var d=new Date(ms+324e5),p=function(n){return(n<10?"0":"")+n},hm=p(d.getUTCHours())+":"+p(d.getUTCMinutes());return cbDay(ms)===cbDay(Date.now())?hm:p(d.getUTCMonth()+1)+"-"+p(d.getUTCDate())+" "+hm}
function cbRs(tk,lanesOnly){if(tk.g==="done"||tk.g==="dropped")return null;var L=cbLn(tk).filter(function(l){return l.state!=="done"}),F=L.filter(cbFresh),S=L.filter(function(l){return l.state==="doing"&&!cbFresh(l)});
 if(F.length)return{k:"doing",at:Math.max.apply(null,F.map(cbBeat)),L:F};
 if(S.length)return{k:"stale",at:Math.max.apply(null,S.map(cbBeat)),L:S};
 if(tk.g==="wait"&&!lanesOnly)return{k:"you"};
 var P=L.filter(function(l){return l.pause});
 if(L.length&&P.length===L.length){var R=P.map(function(l){return cfMs(l.resumeAt)}).filter(function(n){return n>Date.now()}).sort(function(a,b){return a-b}),N=P.filter(function(l){return l.note})[0];return{k:"pause",at:R[0]||0,why:N?N.note:""}}
 var Q=L.map(function(l){return l.queueAhead}).filter(function(n){return typeof n==="number"});
 if(Q.length)return{k:"queue",n:Math.min.apply(null,Q)};
 var B=L.filter(function(l){return l.state==="blocked"})[0];if(B)return{k:"block",why:B.note||B.title||""};
 var V=L.filter(function(l){return l.state==="review"})[0];if(V)return{k:"review",L:[V]};
 if(tk.g==="queue")return{k:"queue"};
 return{k:"other",L:L}}
function cbBeatTxt(at){var d=Date.now()-at;return d<6e4?t("cb.ln.beat0"):t("cb.ln.beat",{d:pjDur(d)})}
function cbRsText(rs,tk){var k=rs.k;
 if(k==="live")return t("cb.report.live");
 if(k==="doing")return t("cb.rs.doing")+" \u00b7 "+cbBeatTxt(rs.at);
 if(k==="stale")return t("cb.rs.staleFor",{d:pjDur(Date.now()-rs.at)});
 if(k==="pause")return rs.at?t("cb.rs.pauseAt",{x:cbClock(rs.at)}):t("cb.rs.pause");
 if(k==="queue")return rs.n>0?t("cb.ln.queue",{n:rs.n}):t("cb.ln.queue0");
 if(k==="block")return t("cb.rs.block");
 if(k==="review")return t("cb.rs.review");
 if(k==="you"){var c=cbCardOf(tk.id,null,true);return t("cb.now.you",{d:pjSince(c?c.at:tk.since)})}
 return tk.dep?cbWho(tk):tk.who==="owner"?t("cb.noPending"):tk.whoNote||t("cb.rs.wait",{who:cbName(tk.who)})}
/* Fixed status icons with readable labels; stale/blocked retain explanatory text. */
function cbRsHtml(tk,now){now=now||cbNow(tk);var rs=now.rs;if(!rs)return"";var k=rs.k,label=now.value,
 parts=k==="doing"?[["run",cbBeatTxt(rs.at)]]:k==="queue"?[["queue",rs.n>0?rs.n:null]]:k==="review"?[["review"]]:k==="you"?[["roth"],["wait"]]:k==="live"?[["done"]]:null;
 if(k==="other"&&!tk.dep&&tk.who!=="owner"&&!tk.whoNote)return'<span class="cbrs k-'+k+'"><u class="cbpuc g-who" role="img" aria-label="'+imesc(label)+'" title="'+imesc(label)+'">'+(CBI["r"+tk.who]||IC.user2)+CBI.wait+"</u></span>";   /* T-293 D1：谁＋什么状态，两枚固定图标 */
 return'<span class="cbrs k-'+k+'">'+(parts?cbPuChip(parts,label,k==="doing"?"run":k==="you"?"you":""):
  (k==="block"?CBI.warn:k==="stale"?'<i class="dq-status-dot" data-status="quiet" aria-hidden="true"></i>':"")+"<span>"+imesc(label)+"</span>")+"</span>"}

function cbLnLine(tk){if(tk.g==="done"||tk.g==="dropped")return null;var L=cbLn(tk).filter(function(l){return l.state!=="done"});if(!L.length)return null;var rs=cbRs(tk,true),k=rs.k,
 by=function(a,b){return(cfMs(a.startedAt)||cfMs(a.changedAt))-(cfMs(b.startedAt)||cfMs(b.changedAt))};
 if(k==="doing"){var D=rs.L.sort(by),l=D[0],ms=cbLnFor(l);return{k:"doing",x:(t(D.length>1?"cb.ln.doingN":"cb.ln.doing",{who:l.assignee||"",title:l.title||"",n:D.length})+" \u00b7 "+(ms<6e4?t("cb.ln.fresh"):t("cb.ln.for",{d:pjDur(ms)}))).trim()}}
 if(k==="stale"){var s0=rs.L.sort(by)[0];return{k:"stale",x:t("cb.ln.stale",{who:s0.assignee||"",title:s0.title||"",d:pjDur(Date.now()-rs.at)}).trim()}}
 if(k==="pause")return{k:"pause",x:rs.why||t("cb.rs.pause")};
 if(k==="block")return{k:"blocked",x:t("cb.ln.blocked",{x:rs.why})};
 if(k==="review")return{k:"review",x:t("cb.ln.review",{who:rs.L[0].assignee||"",title:rs.L[0].title||""}).trim()};
 if(k==="queue")return null;   /* the badge beside the number already says it */
 var W=L.filter(function(l){return l.note})[0];return W?{k:"todo",x:W.note}:null}
function cbLnHtml(tk){var o=cbLnLine(tk);return o?'<div class="cbk1n k-'+o.k+'"><span>'+imesc(o.x)+"</span></div>":""}
function cbModelName(model){
 if(!model)return "";
 var id=model.split("/").pop(),names={"gpt-6.2-sol":"GPT 6.2 sol","claude-opus-5-5":"Opus 5.5","claude-sonnet-5-5":"Sonnet 5.5","claude-fable-5-2":"Fable 5.2"};
 return Object.hasOwn(names,id)?names[id]:model
}
/* the model this lane is calling right now: only the runner's own receipt for the lane's current run, still fresh; never the pinned or default model (lane.model) */
function cbServed(l){var at=cfMs(l.servedAt);return !l.pause&&cbFresh(l)&&l.run&&l.servedRun===l.run&&at&&Date.now()-at<=CBHB?l.servedModel||"":""}
function cbModelBadge(model){
 if(!model)return"";
 var id=model.split("/").pop(),icon=id.startsWith("gpt-")?AIUI.gpt:id.startsWith("claude-")?AIUI.claude:"";
 return icon?'<span class="sxbd kit-tag cbmodel">'+icon+imesc(cbModelName(model))+"</span>":""
}
function cbModelBadges(tk){var rs=cbRs(tk);if(!rs||rs.k!=="doing")return"";
 var seen={};return rs.L.map(cbServed).filter(function(m){var id=m.split("/").pop();return m&&!seen[id]&&(seen[id]=1)}).map(cbModelBadge).join("")}
function cbLnRow(l,model){var ms=cbLnFor(l),hb=cfMs(l.heartbeatAt),act=l.state!=="done"&&l.state!=="dropped",
 resume=cfMs(l.resumeAt),state=l.pause?cbRsText({k:"pause",at:resume>Date.now()?resume:0}):tk_lane(l.state),
 m=[l.assignee,state,l.state==="doing"&&ms?t("cb.ln.for",{d:pjDur(ms)}):"",act&&hb?(Date.now()-hb<60000?t("cb.ln.beat0"):t("cb.ln.beat",{d:pjDur(Date.now()-hb)})):""].filter(Boolean).join(" · ");
 return'<p class="cbp1 cflane"><b>'+imesc(l.title||"")+"</b><span>"+imesc(m)+"</span>"+(!l.pause&&model||"")+(l.note?'<span class="cflnn">'+imesc(l.note)+"</span>":"")+"</p>"}
function cbDay(ms){return Math.floor((ms+324e5)/864e5)}   /* Tokyo day */
function cbOv(){var P=[];cbS().tickets.forEach(function(tk){if(tk.g==="dropped"||!cbScope(tk))return;(tk.ln||[]).forEach(function(l){if(l.state!=="dropped")P.push({tk:tk,l:l,at:cfMs(l.changedAt)})})});if(!P.length)return"";
 var now=P.filter(function(o){return cbFresh(o.l)&&o.tk.g!=="done"}).length,td=cbDay(Date.now()),dn=P.filter(function(o){return o.l.state==="done"&&cbDay(o.at)===td}).length,
  last=P.slice().sort(function(a,b){return b.at-a.at})[0],l=last.l,k=l.phase==="merge"&&l.state!=="done"?"merge":l.state,w=t("cb.ov."+k,{title:l.title||""});
 return[t(now?"cb.ov.c.now":"cb.ov.c.now0",{n:now}),t("cb.ov.c.done",{n:dn}),t("cb.ov.last",{id:last.tk.id,what:w,ago:pjAgo(last.at)})].join(" · ")}
function cbSnRead(){try{return JSON.parse(localStorage.getItem("nweb.cb.seen")||"{}")||{}}catch(_){return{}}}
function cbSnWrite(m){try{localStorage.setItem("nweb.cb.seen",JSON.stringify(m))}catch(_){}}
var CBSN={b:null,dis:{},next:0};
function cbSnInit(){if(CBSN.b)return;var s=cbS();if(!s.loaded)return;var m=cbSnRead(),ids={};CBSN.b={};Object.keys(m).forEach(function(k){CBSN.b[k]=m[k]});
 s.projects.forEach(function(p){ids[p.id]=1});s.tickets.forEach(function(tk){if(tk.p)ids[tk.p]=1});var ch=0;Object.keys(ids).forEach(function(k){if(!m[k]){m[k]=CBSN.b[k]=Date.now();ch=1}});if(ch)cbSnWrite(m)}   /* first open: only remember, show nothing */
function cbSnBase(tk){cbSnInit();return CBSN.b&&CBSN.b[tk.p]||0}
function cbJb(tk){var b=cbSnBase(tk);return!!b&&tk.lc>b&&(CBSN.dis[tk.id]||0)<tk.lc}
function cbSnSee(tk){if(tk&&tk.lc)CBSN.dis[tk.id]=tk.lc}
function cbSince(){var groups=[[],[],[],[],[]];cbS().tickets.forEach(function(tk){
 if(tk.g==="dropped"||!cbScope(tk))return;var base=cbSnBase(tk),now=cbNow(tk),at=Math.max(cbRecent(tk),now.receipt?cfMs(now.receipt.at):0);if(!base||at<=base)return;
 var g=now.receipt?1:tk.g==="done"?4:tk.g==="wait"?0:tk.g==="queue"?3:2;
 groups[g].push({id:tk.id,name:tk.title,note:now.receipt?now.receipt.version:now.step,state:now.value,at:at})});return groups}
function cbOvHtml(){return cbOn()?cbPuRow()+'<button class="cbReportStart cbsn glass cap txt press" aria-haspopup="dialog">'+t("cb.report.entry")+' '+CBI.right+'</button>':""}
var cbReportHold=null,cbReportCol="",cbReportRet=null;
/* T-206: saying "报告现在的情况" (or the same ask in other words) in the board's PM chat opens the same report as the button; the line still goes to the PM. */
var CBSAY=[/^(?:请|麻烦)?你?(?:给我)?(?:报告|汇报|说说|讲讲)(?:一下)?(?:现在|目前)?的?(?:情况|进度|进展)(?:吧|呢)?$/,/^(?:现在|目前)是?(?:什么|啥)情况了?呢?$/];
function cbReportSay(tx){var x=String(tx||"").replace(/[\s，。！？!?,.、~～…]+/g,"");if(!cbProj()||!CBSAY.some(function(r){return r.test(x)}))return;setTimeout(function(){if(!$("reportS"))cbReportOpen(null,$("imta"))},0)}
function cbGeneratedSheet(id,title,header,body,cls){return layer(id,'<section class="glass sheet llp l3s rvsheet '+(cls||'')+'" role="dialog" aria-modal="true" aria-label="'+imesc(title)+'"><header>'+header+'</header>'+body+'</section>')}
function cbReportOpen(button,ret){cbReportRet=ret||null;cbReportCol=button&&button.closest("[data-cbg]")?.dataset.cbg||"";
 var title=t("cb.report.title"),root=cbGeneratedSheet("reportS",title,'<b class="rvnm">'+title+'</b><button type="button" data-l3x="reportS" class="glass cap txt" id="reportExit">'+t("pj.back")+'</button>','<div id="reportScroll" class="cbpusb" aria-live="polite">'+t("cb.report.loading")+'</div>');
 $("reportExit").focus({preventScroll:true});setTimeout(function(){if(!root.isConnected)return;var G=cbSince();$("reportScroll").innerHTML='<p class="rlead">'+t("cb.report.summary",{n:G.flat().length,w:G[0].length,v:G[1].length})+'</p>'+G.map(function(rows,i){
 var label=t(["cb.report.wait","cb.report.live","cb.tg.run","cb.ln.queue0","cb.report.done"][i]),icon=["wait","done","run","queue","doneTab"][i],state=["wait","done","run","queue","done"][i];
 return '<section class="grp rgroup"><button class="cbpufold rvfc" aria-expanded="'+(i!==4)+'">'+cbPuK(icon,label,label)+'<i class="cbgn">'+rows.length+'</i>'+CBI.down+'</button><div'+(i===4?' hidden':'')+'>'+rows.sort((a,b)=>b.at-a.at).map(function(r){var id=imesc(r.id),text=imesc(r.note);return '<div class="rrow"><button class="cbchip kit-tag kit-tag-badge glass cap txt s-'+state+'" data-rid="'+id+'">'+CBI[icon]+id+'</button><strong>'+imesc(r.name)+'</strong><div>'+(i<2?'<button class="glass cap txt raction" data-rid="'+id+'">'+text+'</button>':text)+'<small>'+imesc(r.state)+'</small></div></div>'}).join("")+'</div></section>'}).join("")},450)}
function cbReportExit(){unlayer("reportS");var r=cbReportRet;cbReportRet=null;if(r&&r.isConnected){r.focus({preventScroll:true});return}document.querySelector((cbReportCol?'[data-cbg="'+cbReportCol+'"] ':'#cbT ')+'.cbReportStart')?.focus({preventScroll:true})}
addEventListener("click",function(e){var b=e.target.closest(".cbReportStart,#reportExit,#reportScroll button");if(!b)return;e.stopImmediatePropagation();if(b.classList.contains("cbReportStart"))cbReportOpen(b);else if(b.id==="reportExit")cbReportExit();else if(b.hasAttribute("data-rid")){cbReportHold={root:$("reportS"),y:$("reportScroll").scrollTop,b:b};cbReportHold.root.remove();cbOpen(b.dataset.rid)}else{var body=b.nextElementSibling;body.hidden=!body.hidden;b.setAttribute("aria-expanded",String(!body.hidden))}},true);
addEventListener("keydown",function(e){if(e.key==="Escape"&&$("reportS")){e.preventDefault();e.stopImmediatePropagation();cbReportExit()}},true);
function cbSnLeave(){if(!CBSN.b)return;var m=cbSnRead(),n=Date.now();Object.keys(CBSN.b).forEach(function(k){m[k]=n});cbSnWrite(m);CBSN.next=n}
document.addEventListener("visibilitychange",function(){if(document.hidden)cbSnLeave();else if(CBSN.next){var n=CBSN.next;CBSN.next=0;Object.keys(CBSN.b).forEach(function(k){CBSN.b[k]=n});CBSN.dis={};if($("cbB"))cbPaint()}});
addEventListener("pagehide",cbSnLeave);
/* T-097: every 30 s only the relative times ("5 minutes ago") can change: paint only when the board's HTML really differs (then only those
   text nodes change, see dqMorph); the open window compares itself (cbPaintWin). Nothing at all while the page is in the background. */
setInterval(function(){if(document.hidden||!$("cbB")||!cbProj()||CB.k!==CH.cur)return;if(CB.page==="feed")fdLoad();   /* T-096: keep the open log current. */
 var md=cbMode(),p={md:md,top:cbTop(md),board:cbBoard(md)};
 if($("cbT")._hs!==p.top||$("cbB")._hs!==p.board){CB.pre=p;cbPaint()}else cbWinBg()},30000);
function cbKbCard(tk,prev){var now=cbNow(tk),rp=cbProgTxt(tk),pend=CBD.pend(cbS(),tk.id).length,un=cbUnread(tk.id),lm=prev?cbMsgsOf(tk.id)[0]||(tk.got?{kind:"intake",text:tk.got}:null):null;
 return'<div class="cbk1 g-'+tk.g+(CB.hi===tk.id?" hi":"")+'" role="button" tabindex="0" aria-haspopup="dialog" data-cbtix="'+imesc(tk.id)+'"><div class="cbk1h">'+(un?'<i class="cbnew" role="img" aria-label="'+t("cb.unread")+'"></i>':"")+'<small class="cbid">'+imesc(tk.id)+"</small>"+cbRsHtml(tk,now)+(cbJb(tk)?'<span class="cbjb">'+t("cb.jb")+"</span>":"")+(pend?'<i class="cbkd" role="img" aria-label="'+t("cb.kb.pend")+'"></i>':"")+"</div><b>"+imesc(tk.title)+"</b>"+(cbPlace(tk)?'<small class="cbticket-sub cb-place">'+imesc(cbPlace(tk))+"</small>":"")+'<div class="cbk1m">'+cbPTag(tk)+cbTypeChip(tk.type)+(tk.from?cbChip("idea",t("cb.idea.from")):"")+cbChans(tk)+cbModelBadges(tk)+"</div>"+cbSegBar(tk)+cbLnHtml(tk)+
  '<div class="cbk1w">'+imesc(cbNowLine(now))+"</div>"+cbPrev(lm,!!(lm&&rp&&rp.at-pjMs(lm.at)>36e5))+"</div>"}
/* T-333: which App and which screen a report is about, one quiet line; nothing when neither is known */
function cbPlace(tk){return[tk.app,tk.screen].filter(function(x){return x}).join(" \u00b7 ")}
function cbNowLine(now){return now.step===now.value?now.step:now.step+" \u00b7 "+now.value}
function cbWaitCol(L){var s=cbS(),ids={},h="",hasTickets=s.tickets.some(function(tk){return tk.g!=="dropped"});L.forEach(function(x){ids[x.id]=1});var P=CBD.pend(s).filter(function(c){return ids[c.ticket]}),A=s.cards.filter(function(c){var k=cbTix(c.ticket);return c.ans&&k&&cbScope(k)}).sort(function(a,b){return b.ans.at-a.ans.at}).slice(0,5);
 CBGRP.forEach(function(G){var X=P.filter(function(c){return G[1].indexOf(c.kind)>=0}).sort(function(a,b){return a.at-b.at});if(!X.length)return;
  h+='<div class="cbg" data-cbgrp="'+G[0]+'"><h4 class="cbgh"><span class="kit-tag-group k-'+G[0]+'">'+cbTagIcon(CB_GROUP_ICONS[G[0]])+t("cb.g."+G[0])+'</span><i class="cbgn k-'+G[0]+'">'+X.length+"</i><small>"+t("cb.gh."+G[0])+"</small></h4>"+X.map(function(c){return cbCardRow(c)}).join("")+"</div>"});
 if(!P.length)h+='<div class="cbempty">'+CBI.done+"<b>"+t(!hasTickets?"cb.tix.none":"cb.wait.none")+"</b>"+("<span>"+t(hasTickets?"cb.wait.noneSub":"cb.wait.new")+"</span>")+"</div>";
 var W=(s.wd||[]).filter(function(c){return c.wa&&cbScope(c)}).sort(function(a,b){return b.wa-a.wa}).slice(0,5);
 if(A.length||W.length){var op=!!CB.fold.answered;h+='<div class="cbg cbansw"><button class="cbfold" data-cbfold="answered" aria-expanded="'+op+'"><span>'+t("cb.answered")+'</span><i class="cbgn">'+A.length+"</i>"+CBI.down+"</button>"+(op?A.map(cbCardRow).join(""):"")+(W.length?'<div class="cbwithdraw">'+W.map(cbWithdrawnRow).join("")+"</div>":"")+"</div>"}
 return '<div class="cbwait-list'+(P.length>4?" dense":"")+'">'+h+'</div>'}
function cbWithdrawnNotice(c){return '<p class="cbp1 cbwithdraw-notice">'+imesc(c.wr?t("cb.withdrawnReason",{x:c.wr}):t("cb.withdrawn"))+'</p>'}
function cbWithdrawnRow(c){return '<button class="cbb press cbwithdraw-row" data-cbtix="'+imesc(c.ticket)+'"><b>'+imesc(c.ticket+" · "+cbKind(c.kind))+'</b><span>'+imesc(c.wr?t("cb.withdrawnReason",{x:c.wr}):t("cb.withdrawn"))+'</span></button>'}
function cbIdeaCard(x){return'<div class="cbk1 cbidea'+(CB.hi===x.id?" hi":"")+(x.parked?" parked":"")+'" role="button" tabindex="0" aria-haspopup="dialog" data-cbtix="idea:'+imesc(x.id)+'"><b>'+imesc(x.title)+'</b><div class="cbk1w">'+imesc(x.got)+'</div><div class="cbk1m">'+cbChip("idea",t(x.parked?"cb.idea.parked":"cb.idea.calm"),x.parked?"pause":"moon")+(x.sug?cbChip("rec",t("cb.idea.ready"),"message-square-dot"):"")+(x.chat.length?'<span class="cbw">'+imesc(t("cb.idea.talk",{n:x.chat.length}))+"</span>":"")+"</div></div>"}
/* T-271 (carried by T-326): the 进行中 list grouped by when it was asked (earlier / yesterday / today, the day turning at 04:00 Tokyo), by stage (the six parts
   of the progress bar, only those with tickets) or by priority (his own signal, tk.pri from the server: back / hot / ok / the rest; cards
   waiting for him stay in their group with their usual mark), each ascending or descending (groups and their cards reverse together).
   Kept on this device: which grouping, and each grouping's own order; the first time = priority, ascending.
   T-326: shown as one capsule above the list (ui.capsule + ui.menu: grouping radios, a divider, the two orders) instead of two segmented rows. */
var CBRG=(function(){var v=null;try{v=JSON.parse(localStorage.getItem("nweb.cb.runGroup")||"null")}catch(_){}var o=v&&v.o||{};
 return{k:v&&/^(time|stage|prio)$/.test(v.k)?v.k:"prio",o:{time:o.time?1:0,stage:o.stage?1:0,prio:o.prio?1:0},q:0}})();
function cbRgSave(){try{localStorage.setItem("nweb.cb.runGroup",JSON.stringify({k:CBRG.k,o:CBRG.o}))}catch(_){}}
function cbRgCa(tk){return tk.ca||tk.since||0}
function cbRgDay(ms){return Math.floor((ms+18e6)/864e5)}   /* Tokyo +9 h, the day starting at 04:00: +5 h */
function cbRgSeg(tk){for(var i=0;i<CBSEG.length;i++)if(CBSEG[i][1].indexOf(tk.step)>=0)return i;return 0}
function cbRgGroups(L){var k=CBRG.k,by=function(a,b){return cbRgCa(a)-cbRgCa(b)},G;
 if(k==="time"){var d=cbRgDay(Date.now()),dd=function(tk){return d-cbRgDay(cbRgCa(tk))};
  G=[["early",function(x){return dd(x)>1}],["yday",function(x){return dd(x)===1}],["today",function(x){return dd(x)<1}]].map(function(g){return{id:g[0],name:t("cb.rg."+g[0]),hint:t("cb.rg."+g[0]+".h"),L:L.filter(g[1]).sort(by)}})}
 else if(k==="stage"){var F=CBD.FLOW.full,ix=function(tk){var i=F.indexOf(tk.step);return i<0?0:i};
  G=CBSEG.map(function(S,i){return{id:S[0],name:t("cb.seg."+S[0]),hint:S[1].filter(function(x){return x!=="idea"}).slice(0,3).map(cbStepName).join(t("common.listSep")),
   L:L.filter(function(x){return cbRgSeg(x)===i}).sort(function(a,b){return ix(a)-ix(b)||by(a,b)})}})}
 else G=["back","hot","ok","rest"].map(function(p){return{id:p,name:t("cb.rg."+p),hint:t("cb.rg."+p+".h"),L:L.filter(function(x){return(x.pri||"rest")===p}).sort(by)}});
 G=G.filter(function(g){return g.L.length});if(CBRG.o[k]){G.reverse();G.forEach(function(g){g.L.reverse()})}return G}
function cbRgBar(){return'<div class="cbrgbar"><button type="button" class="cap txt press cbrgcap" aria-haspopup="menu" aria-expanded="false" data-cbrgmenu="1" aria-label="'+imesc(t("cb.rg.aria"))+'">'+{{I:rows-2}}+"<span>"+imesc(t("cb.rg.cap."+CBRG.k))+"</span>"+{{I:chevron-down}}+"</button></div>"}
function cbRgMenu(btn){var k=CBRG.k,o=CBRG.o[k]?1:0,r=function(at,v,on,x){return mrow('role="menuitemradio" aria-checked="'+on+'" '+at+'="'+v+'"',"",imesc(t(x)))};
 chmenu(["time","stage","prio"].map(function(m){return r("data-cbrgk",m,k===m,"cb.rg.cap."+m)}).join("")+"<hr>"+[0,1].map(function(v){return r("data-cbrgo",v,o===v,"cb.rg.o."+k+"."+v)}).join(""),btn,{k:"cbrg",gap:6});
 btn.setAttribute("aria-expanded","true");cbRgFit()}
/* T-326 A2: the menu stays above the bottom tab bar / chat button (and under the page head); what does not fit scrolls inside the menu */
function cbRgFit(){var M=$("chm");if(!M||M.hidden||M.dataset.k!=="cbrg")return;var vh=innerHeight,lo=8,hi=vh-8;
 ["gBar","gDqh"].forEach(function(i){var e=$(i);if(!e||!e.offsetWidth)return;var r=e.getBoundingClientRect();if(r.height&&r.top>vh/2)hi=Math.min(hi,r.top-8)});
 ["gHead","gDqh"].forEach(function(i){var e=$(i);if(!e||!e.offsetWidth)return;var r=e.getBoundingClientRect();if(r.height&&r.bottom<vh/2)lo=Math.max(lo,r.bottom+8)});
 M.style.maxHeight="";M.style.overflowY="";var H=M.offsetHeight,y=parseFloat(M.style.top)||0;
 if(H>hi-lo){M.style.maxHeight=Math.max(120,hi-lo)+"px";M.style.overflowY="auto";H=M.offsetHeight}
 y=Math.max(lo,Math.min(hi-H,y));M.style.top=y+"px"}
addEventListener("dqresize",cbRgFit);
addEventListener("click",function(e){var c=e.target.closest&&e.target.closest("[data-cbrgmenu]");if(c){e.preventDefault();e.stopPropagation();var M=$("chm");if(M&&!M.hidden&&M.dataset.k==="cbrg")chmenu("");else cbRgMenu(c);return}
 var b=e.target.closest&&e.target.closest("[data-cbrgk],[data-cbrgo]");if(!b)return;e.preventDefault();e.stopPropagation();
 if(b.dataset.cbrgk!=null){if(CBRG.k!==b.dataset.cbrgk){CBRG.k=b.dataset.cbrgk;CBRG.o[CBRG.k]=0}}else{var v=+b.dataset.cbrgo;CBRG.o[CBRG.k]=v}
 cbRgSave();chmenu("");CB.kby.run=0;CBRG.q=1;try{cbPaint()}finally{CBRG.q=0}
 var c2=document.querySelector('#cbk [data-cbg="run"] .cbkcs');if(c2){c2.scrollTop=0;if(c2.animate&&!matchMedia("(prefers-reduced-motion:reduce)").matches)[].forEach.call(c2.querySelectorAll(".cbrg"),function(g){g.animate([{opacity:.6},{opacity:1}],{duration:200,easing:"ease-out"})})}},true);
/* T-275: loading / empty / unreachable, one line each */
function cbIdeaState(L){if(!cfOn())return"";var st=CFL.ideaSt;return st==="err"?'<p class="cbke cbin" role="status">'+t(CFL.ideaErr||"cb.idea.down")+"</p>":L.length?"":'<p class="cbke cbin" role="status">'+t(st==="ok"?"cb.idea.empty":"cb.idea.loading")+"</p>"}
/* T-395: the home card 「开发进度」 sits at the top of the column in view (the code is with the release page, rtHome) */
function cbColBody(g,L){return(g===CB.col?rtHome():"")+cbColBody0(g,L)}
function cbColBody0(g,L){if(g==="wait")return cbWaitCol(L);if(g==="idea")return'<p class="cbke cbin">'+t("cb.idea.note")+"</p>"+cbIdeaState(L)+L.map(cbIdeaCard).join("");
 var h=g==="run"&&L.length?cbRgBar()+cbRgGroups(L).map(function(G){return'<div class="cbg cbrg" data-cbrg="'+G.id+'"><h4 class="cbgh"><span>'+imesc(G.name)+'</span><i class="cbgn">'+G.L.length+"</i><small>"+imesc(G.hint)+"</small></h4>"+G.L.map(function(tk){return cbKbCard(tk,true)}).join("")+"</div>"}).join(""):L.map(function(tk){return cbKbCard(tk,g==="run")}).join(""),P=g==="run"&&(CB.pj==="all"||CB.pj===cbS().self||cbS().live)?cbMsgsOf(null):[];
 if(P.length){var un=cbUnread(null);h+='<div class="cbk1 cbpj" role="button" tabindex="0" aria-haspopup="dialog" data-cbtix="proj"><div class="cbk1h">'+(un?'<i class="cbnew" role="img" aria-label="'+t("cb.unread")+'"></i>':"")+"</div><b>"+t("cb.run.proj")+'</b><div class="cbk1w">'+t("cb.run.projSub")+"</div>"+cbPrev(P[0])+"</div>"}
 if(g==="done"&&cbS().droppedTickets)h+=cbArchive("dropped",cbS().droppedTickets.filter(function(tk){return cbScope(tk)}),function(tk){return cbKbCard(tk,false)});
 return h||'<p class="cbke">'+t("cb.kb.none")+"</p>"}

function cbArchive(key,items,render){return items.length?'<details class="cbarchive" data-cbdetails="'+key+'"'+(CB.exp[key]?" open":"")+'><summary>'+imesc(t("cb.archive."+key))+" <small>"+items.length+"</small></summary>"+items.map(render).join("")+"</details>":""}
function cbColName(g){return g==="idea"?t("cb.idea"):t("cb.tg."+g)}
function cbProjectOptions(s){return [{id:"all",name:t("cb.pj.all")}].concat(s.projects)}
/* project picker menu (title button / filter-row button): same row content as the sidebar rows — colour dot, name, waiting / running, badge */
function cbPjMenu(b){var M=$("chm");if(M&&!M.hidden&&M.dataset.k==="cbpj"){chmenu();return}var s0=cbS();
 chmenu(cbProjectOptions(s0).map(function(x,i){var n=CBD.count(s0,x.id);
  return (i===1?"<hr>":"")+mrow('role="menuitemradio" class="cbpjr" aria-checked="'+(CB.pj===x.id&&!cbGlob(CB.page))+'" data-cbpjset="'+imesc(x.id)+'"',x.id==="all"?IC.grid:'<i class="cbpd"'+(x.color?' style="background:'+imesc(x.color)+'"':"")+'></i>',imesc(x.name),'<span class="kit-tag-counts">'+cbTagCounts(n.cards,n.run)+'</span>').replace(/<\/button>$/,(n.cards?'<span class="pjn" aria-hidden="true">'+(n.cards>99?"99+":n.cards)+"</span>":"")+"</button>")}).join("")+(cfOn()?'<hr><p class="cbfi cbmf">'+imesc(cfPmLabel())+"</p>"+fdnMenuRow(mrow('role="menuitem" data-cbfeedopen="1"',CBI.doneTab,t("fd.title")),1):"")+(cbGlobs().length?"<hr>"+cbGlobs().map(function(g){return mrow('role="menuitemradio" aria-checked="'+(CB.page===g.k)+'" data-cbglob="'+g.k+'"',g.ic,imesc(g.name()))}).join(""):"")+(document.documentElement.classList.contains("dqcb")&&document.documentElement.classList.contains("prodnl")?"<hr>"+mrow('role="menuitem" data-open="settings-all"',IC.gear,t("settings.title")):""),b,{k:"cbpj",gap:8})}   /* 11-21 Duo 控件列放不下设置键：收进项目菜单最后一行 */
/* T-109: one URL per board page; ticket windows keep their existing history entry. */
function cbPageRead(){var v=new URLSearchParams(location.search).get("cbpage");return v==="feed"||v==="digest"||v==="rules"||DQDESIGN.pages[v]?v:"board"}
/* 全局页面（设计规范 §0 第 7 条，T-162 返修）：素材库、规则库这类不属于某个项目的页面。入口和项目并列——侧栏项目列表下、项目菜单、原生项目菜单；
   进了全局页面，左上的项目胶囊显示这一页的名字，页面胶囊收起，选任何项目就回到看板。各页自己登记：CBGLOB.push({k,name:function,ic,sf[,on:function]})；on 返回假时这一页不露入口（规则库只在协作开着时有） */
var CBGLOB=[];
function cbGlobs(){return CBGLOB.filter(function(g){return!g.on||g.on()})}
function cbGlob(k){var L=cbGlobs();for(var i=0;i<L.length;i++)if(L[i].k===k)return L[i];return null}
function cbPages(){return[{k:"board",name:t("cb.chat.board"),ic:IC.grid},{k:"feed",name:t("fd.title"),ic:CBI.doneTab},{k:"digest",name:t("cb.page.digest"),ic:CBI.run}].concat(dqdTabs())}
function cbPageMenu(b){var M=$("chm");if(M&&!M.hidden&&M.dataset.k==="cbpage"){chmenu();return}
 chmenu(cbPages().map(function(x){return fdnMenuRow(mrow('role="menuitemradio" aria-checked="'+(CB.page===x.k)+'" data-cbpage="'+x.k+'"',x.ic,imesc(x.name)),x.k==="feed")}).join("")+"<hr>"+mrow('role="menuitem" data-advproto="1"',IC.pencil,imesc(t("adv.protoRow"))),b,{k:"cbpage",gap:8})}
function fdnMenuRow(h,on){var n=on?fdnCount():0;return n?h.replace(/^<button /,'<button class="fdnmr" ').replace(/<\/button>$/,'<span class="pjn fdnbd" aria-label="'+imesc(t("fd.n.count",{n:n}))+'">'+(n>99?"99+":n)+"</span></button>"):h}
function cbPageGo(page,pop){if(CB.det)return;
 if(advDraft(CH.cur)){var k=cbDlConv();if(k)imopen(k)}
 CB.page=page;CB.chat=false;CB.projectsOpen=false;CB.pre=null;
 if(!pop){var u=new URL(location.href);["kit","kitdoc","mention"].forEach(function(k){u.searchParams.delete(k)});u.searchParams.set("cbpage",page);history.pushState({cbpage:page},"",u)}
 if(page==="feed"){
  if(!pop&&FEED.pj!=="all"&&fdnList().todo.length<fdnCount())fdProject("all");
  fdLoad()
 }if(page==="digest"){DG.open=true;dgLoad()}if(page==="rules")rulLoad();cbPaint();var b=$("cbPageBtn");b&&b.focus({preventScroll:true})}
addEventListener("popstate",function(){var page=cbPageRead();if(page!==CB.page)cbPageGo(page,true)});
function cbStatusLine(s,c){return'<p class="cbfi cbst">'+(cfOn()?'<span class="cbpmst">'+imesc(cfPmLabel())+"</span> · ":"")+imesc(t("cb.sum.total",{n:c.wait+c.run+c.queue+c.done,d:c.done}))+(CB.pj==="all"&&cbMulti(s)?" · "+imesc(t("cb.pj.n",{n:s.projects.length})):"")+(s.demo?" · "+imesc(CBX.note):"")+"</p>"+cbOvHtml()}
/*{{BPQ:brief.js#b1}}*/
/*{{BPQ:quota.js#q1}}*/
/* T-150 board notice: one line under the top controls, owner only, from /api/collab/board-notice (server decides; quota guard first, lane-derived pause second). Same refresh as the rings. */
var BN={t:null};
function bnPlace(){var c=$("chat"),n=$("cbNotice");if(!n)return;if(!c||!c.offsetHeight||CB.page!=="board"||c.classList.contains("cbchat")||c.classList.contains("cbdet")){n.style.display="none";document.documentElement.classList.remove("cbnoted");return}document.documentElement.classList.toggle("cbnoted",!n.hidden);n.style.display="";if(n.hidden)return;var y=0;["imth","cbT"].forEach(function(i){var e=$(i);if(e&&e.offsetHeight){var r=e.getBoundingClientRect();if(r.top<200&&r.bottom>y)y=r.bottom}});var B=$("cbB"),bx=B?B.getBoundingClientRect():{left:0,right:innerWidth},h=$("imth"),l=h&&h.getClientRects().length?h.getBoundingClientRect().left:bx.left+16;n.style.top=y?y+4+"px":"";n.style.left=bx.left+"px";n.style.paddingLeft=Math.max(0,l-bx.left)+"px";var q=$("aiuRings"),qr=q&&q.offsetHeight?q.getBoundingClientRect():null,nr=n.getBoundingClientRect();n.style.right=innerWidth-(qr&&qr.top<nr.bottom&&qr.bottom>nr.top&&qr.left>l?qr.left-8:bx.right)+"px";document.documentElement.style.setProperty("--cbnh",(n.offsetHeight-8)+"px")}
function bnPaint(){var c=$("chat"),n=$("cbNotice");if(!c)return;if(!n){if(!BN.t)return;n=document.createElement("div");n.id="cbNotice";n.className="cbnotice";n.setAttribute("role","status");n.innerHTML="<span class=\"glass cap\"></span>";n.hidden=true;document.body.appendChild(n)}
 var on=!!BN.t&&cfOn();n.hidden=!on;if(n.firstChild.textContent!==(BN.t||""))n.firstChild.textContent=BN.t||"";document.documentElement.classList.toggle("cbnoted",on);if(on)bnPlace()}
function bnLoad(){cfReq("GET","/api/collab/board-notice").then(function(r){BN.t=r.j&&typeof r.j.banner==="string"&&r.j.banner||null;bnPaint()},function(){BN.t=null;bnPaint()})}
var bn0paint=cbPaint;cbPaint=function(){var r=bn0paint.apply(this,arguments);bnPlace();return r};addEventListener("dqresize",bnPlace);
/*{{BPQ:quota.js#q2}}*/
function cbMountProjects(root,header){
 var nav=document.createElement("nav");
 nav.id="cbProjects";nav.className="cb-projects";nav.hidden=true;
 nav.setAttribute("aria-labelledby","cbProjectsTitle");
 nav.innerHTML='<button type="button" class="glass round press" id="cbProjectsClose" aria-label="'+t("pj.back")+'">'+IC.back+'</button>'+
  '<div class="imls"><div id="cbProjectsTitle" role="heading" aria-level="1"><b>'+t("pj.section")+'</b></div><div class="imrows" id="cbProjectRows"></div></div>';
 root.prepend(nav);
 /* 11-21 Owner：没有侧边栏时，左上角的项目名本身就是按钮，按下弹出项目选择（取代原来的返回键进项目列表页） */
 /* 11-21 顶部改悬浮胶囊（DESIGN-developer-topbar）：左上是项目切换胶囊，旁边是页面切换胶囊；内容从屏幕顶端开始、从它们下面滚过 */
 header.insertAdjacentHTML("afterbegin",'<button type="button" class="glass cap txt press cbcap" id="cbProjectName" data-cbpjm="1" aria-haspopup="menu" aria-expanded="false"><i class="cbpji" aria-hidden="true">'+IC.grid+'</i><i class="cbpd" id="cbProjectDot" aria-hidden="true" hidden></i><span id="cbProjectNameT"></span><i class="cbchev" aria-hidden="true">'+CHD+'</i><i class="cbpmdot" id="cbPmDot" role="img" aria-label="'+imesc(t("cb.pmLate"))+'" hidden></i></button>'+
  '<button type="button" class="glass cap txt press cbcap" id="cbPageBtn" aria-haspopup="menu" aria-expanded="false">'+IC.grid+'<span id="cbPageT"></span></button>'+
  '<div class="cbscope" id="cbScope"></div>'+
  '<button type="button" class="glass cap press" id="aiuRings" data-aiur="1" data-chm="1" aria-haspopup="dialog" aria-expanded="false" hidden></button>');
}
function cbPaintProjects(){
 var rows=$("cbProjectRows");if(!rows)return;
 var s=cbS(),h=cbProjectOptions(s).map(function(p){
  var n=CBD.count(s,p.id),active=CB.pj===p.id&&!cbGlob(CB.page);
  return '<button type="button" class="imr'+(active?" on":"")+'" data-cbproject="'+imesc(p.id)+'" aria-current="'+active+'">'+
   '<span class="imrc"><i class="cbpd" aria-hidden="true"'+(p.color?' style="background:'+imesc(p.color)+'"':"")+'></i>'+
   '<span class="imtx"><span class="imtl"><b>'+imesc(p.name)+'</b></span><span class="impv kit-tag-counts">'+cbTagCounts(n.cards,n.run)+'</span></span>'+
   (n.cards?'<span class="pjn" aria-hidden="true">'+(n.cards>99?"99+":n.cards)+'</span>':"")+'</span></button>';
 }).join("");
 if(cfOn())h+='<button type="button" class="imr" data-cbfeedopen="1"><span class="imrc"><i class="cbfdi" aria-hidden="true">'+CBI.doneTab+'</i><span class="imtx"><span class="imtl"><b>'+imesc(t("fd.title"))+"</b></span></span></span></button>";
 cbGlobs().forEach(function(g){var on=CB.page===g.k;h+='<button type="button" class="imr cbglobr'+(on?" on":"")+'" data-cbglob="'+g.k+'" aria-current="'+on+'"><span class="imrc"><i class="cbfdi" aria-hidden="true">'+g.ic+'</i><span class="imtx"><span class="imtl"><b>'+imesc(g.name())+"</b></span></span></span></button>"});
 if(rows._h===h)return;
 var focused=rows.contains(document.activeElement)?document.activeElement.dataset.cbproject:null;
 rows._h=h;rows.innerHTML=h;
 if(focused!=null){
  var row=Array.from(rows.children).find(function(b){return b.dataset.cbproject===focused});
  (row||rows.firstElementChild).focus({preventScroll:true});
 }
}
function cbShowProjects(open){
 CB.projectsOpen=open;
 CB.chat=false;
 cbPaint();
 var focus=open?$("cbProjectRows").querySelector(".on"):$("cbProjectName");
 if(focus)focus.focus();
}
function cbSelectProject(id){
 if(advDraft(CH.cur)){var k=cbDlConv();if(k)imopen(k)}
 if(cbGlob(CB.page))cbPageGo("board");
 CB.pj=id;
 if(cbCols().indexOf(CB.col)<0)CB.col="wait";
}
function cbTop(md){if(CB.page!=="board")return"";var s=cbS(),c=CBD.count(s,CB.pj),h="";
 if(md==="one")h+='<div class="glass cap cbseg cbcs" role="tablist" aria-label="'+t("cb.cols")+'">'+cbCols().map(function(g){var n=cbColList(g).length,un=btColNew(g);
 return'<button role="tab" class="press" id="cbt-'+g+'" data-cbcol="'+g+'" aria-selected="'+(CB.col===g)+'" aria-label="'+imesc(t("cb.kb.col",{name:cbColName(g),n:n}))+'"><span class="cbtab-icon">'+CBI[g==='done'?'doneTab':g]+'</span><span class="cbtab-text"><span class="cbtab-name">'+cbColName(g)+'</span>'+(un?'<i class="cbnew" role="img" aria-label="'+imesc(t("cb.unread"))+'"></i>':"")+'<i class="cbn s-'+g+'">'+(n>99&&document.documentElement.classList.contains("dqcb")?"99+":n)+"</i></span></button>"}).join("")+"</div>";
 return h+(md!=="one"?cbStatusLine(s,c):"")}
function cbBoard(md){if(CB.page!=="board")return'<section class="cbpage" id="cbPageContent">'+(CB.page==="feed"?fdPage():CB.page==="rules"?rulPage():dgHtml())+"</section>";var FS=cbFoldCalc().set;return'<div class="cbk '+md+'" id="cbk">'+cbCols().map(function(g){var L=cbColList(g),lab=imesc(t("cb.kb.col",{name:cbColName(g),n:L.length}));
   if(md!=="one"&&FS[g])return'<section class="cbkc s-'+g+' fold" data-cbg="'+g+'"><button class="cbkf press" data-cbkfold="'+g+'" aria-expanded="false" aria-label="'+imesc(t("cb.kb.unfold",{name:cbColName(g),n:L.length}))+'"><i class="kit-tag-heading s-'+g+'">'+(g==="wait"?CBI.wait:cbTagIcon(CB_COLUMN_ICONS[g]))+'</i><i class="cbgn s-'+g+'">'+L.length+"</i></button></section>";
   return'<section class="cbkc s-'+g+'" data-cbg="'+g+'" aria-label="'+lab+'"'+(md==="one"?' role="tabpanel"':"")+'><h3>'+(md!=="one"?'<button class="glass cap txt press cbkh" data-cbkfold="'+g+'" aria-expanded="true" aria-label="'+imesc(t("cb.kb.fold",{name:cbColName(g),n:L.length}))+'">':"")+'<i class="kit-tag-heading s-'+g+'">'+(g==="wait"?CBI.wait:cbTagIcon(CB_COLUMN_ICONS[g]))+'</i><span>'+cbColName(g)+'</span><i class="cbgn s-'+g+'">'+L.length+"</i>"+(md!=="one"?"</button>":"")+'</h3><div class="cbkcs">'+(md==="one"&&prodBoardOnly()?cbStatusLine(cbS(),CBD.count(cbS(),CB.pj)):"")+cbColBody(g,L)+"</div></section>"}).join("")+"</div>"}
function cbGoCol(g,smooth){CB.col=g;var k=$("cbk");if(!k||!k.classList.contains("one")||CB.det)return;   /* covered by a window: cbPaint moves it after the window closes */
 k._col=g;k.scrollTo({left:cbCols().indexOf(g)*k.clientWidth,behavior:smooth&&!matchMedia("(prefers-reduced-motion:reduce)").matches?"smooth":"auto"});cbSegSync()}
function cbSegSync(){[].forEach.call(document.querySelectorAll("#cbT [data-cbcol]"),function(b){b.setAttribute("aria-selected",String(b.dataset.cbcol===CB.col))})}
/* ---- the ticket window: one ticket, one page. A waiting card's four parts on top, then where it stands, where to see it, messages, what was said ---- */
function cbStepper(tk,pc){var f=CBD.flow(tk),ci=tk.g==="done"?f.length:Math.max(0,f.indexOf(tk.step)),skip=CBD.FLOW.full.filter(function(k){return f.indexOf(k)<0}),h='<ol class="cbflow g-'+tk.g+'">';
 f.forEach(function(k,i){var st=(tk.sd?tk.sd.indexOf(k)>=0:i<ci)?"done":i===ci&&tk.g!=="queue"&&tk.g!=="dropped"?"cur":"todo",a=st==="todo"?null:cbArt(tk,k),own=CBSTEP[k][0],lane=st==="cur"&&k===tk.step&&cbWritingLane(tk),key="st:"+tk.id+":"+k,ex=a&&CB.exp[key];
  if(a&&a.t==="card"&&own==="owner"&&!a.o.ans&&st==="done")a=null;
  h+='<li class="'+st+(tk.blocked&&st==="cur"?" blk":"")+'"'+(st==="cur"?' aria-current="step"':"")+'><i class="cbfd">'+(st==="done"?CBI.ok:"")+'</i><div class="cbfb"><div class="cbfn"><b>'+(st==="cur"&&k===tk.step?cbTicketStepName(tk):cbStepName(k))+"</b><small>"+(lane?imesc(lane.assignee==="proto"?t("cb.o.proto"):lane.assignee||"—"):t("cb.o."+own))+"</small></div>"+
   (st==="cur"?'<div class="cbfc">'+imesc(tk.g==="wait"&&!tk.blocked?t("cb.here.you"):tk.blocked?t("cb.here.blocked"):t("cb.here"))+"</div>":"")+
   (a?(a.t==="card"&&a.o===pc?'<div class="cbfl2">'+imesc(cbKind(a.o.kind))+(own==="owner"?" \u00b7 "+t("cb.pending"):"")+"</div>":
     '<button class="cbfa press" data-cbexp="'+imesc(key)+'" aria-expanded="'+!!ex+'">'+imesc(cbKind(a.o.kind))+(a.t==="card"&&own==="owner"&&a.o.ans?" \u00b7 "+imesc(cbAnsSaid(a.o)):"")+CBI.down+"</button>"+(ex?'<p class="cbfm">'+imesc(a.t==="card"?a.o.todo+(a.o.ans?" "+cbAnsSaid(a.o):""):a.o.text)+"</p>":"")):"")+"</div></li>"});
 h+="</ol>";if(skip.length)h+='<p class="cbskip">'+imesc(t("cb.skip",{x:skip.map(cbStepName).join(t("common.listSep"))}))+"</p>";return h}
/* Board reply fields grow to their cap, then scroll inside. Chat and post comments have their own sizing. */
addEventListener("input",function(e){taGrow(e.target)},true);
addEventListener("focusin",function(e){taGrow(e.target)},true);
/* images of a card (see.imgs: [{u,c}]). T-099: whole pictures at their own proportions, up to three in a row with one shared height,
   the row capped by --cbcap (CSS) so a tall screenshot is scaled down as a whole, never cropped. CBAR keeps each picture's aspect ratio
   once it has loaded, so later repaints of the card window lay out right away. Tap opens #cblb, the framed viewer (cbLb). */
var CBAR={};
function cbImgs(a,comparison,tag,off){if(!a||!a.length)return"";var h='<div class="cbimgs'+(comparison?" cbcompare":"")+'"'+(off!=null?' data-cboff="'+off+'"':"")+'>';
 for(var r=0;r<a.length;r+=3){var row=a.slice(r,r+3),sar=0;row.forEach(function(x){sar+=CBAR[x.u]||.75});
  h+='<div class="cbimr" style="--sar:'+sar+";--gp:"+(row.length-1)*10+'px">'+row.map(function(x,k){return'<figure class="cbfig" style="--ar:'+(CBAR[x.u]||.75)+'"><button class="cbimb press" data-cbimg="'+((off||0)+r+k)+'" data-cbu="'+imesc(x.u)+'" data-cbcap="'+imesc(x.c||"")+'" aria-label="'+imesc(t("cb.img.open",{x:x.c||""}))+'"><img src="'+imesc(x.u)+'" alt="'+imesc(x.c||"")+'" loading="lazy" decoding="async">'+(tag&&!r&&!k?cbTagH(tag):"")+"</button>"+(x.c?"<figcaption>"+imesc(x.c)+"</figcaption>":"")+"</figure>"}).join("")+"</div>"}
 return h+"</div>"}
/*{{LEGACY:s03}}*/
/*{{TW:ticket-viewer.js#v20}}*/
/*{{LEGACY:s04}}*/
function cbReleaseLog(c,trial){var log=c.kind==="release"&&c.releaseLog;if(!log)return "";
 var rows=trial?log.changes.filter(function(r){return r.steps.length}):log.changes;
 if(!rows.length)return "";
 var head=trial?t("cb.release.trials"):t("cb.release.version",{v:log.version});
 return "<h5>"+imesc(head)+'</h5><ol class="cbst cb-release-log">'+rows.map(function(r){
  var name=t("cb.release.source."+r.source,{id:r.ticket}),change=imesc(r.change);
  return '<li><span><b>'+imesc(name)+"</b> · "+change+"</span>"+(trial?r.steps.map(function(s){return '<span>'+imesc(s.do)+'</span><em>'+imesc(t("cb.expect",{x:s.expect}))+"</em>"}).join(""):(r.pain?'<em>'+imesc(t("cb.release.pain",{x:r.pain}))+"</em>":""))+"</li>";
 }).join("")+"</ol>"}
/* t_0fdf4f68: the optional fifth receipt section 「还没改好的」 (UX acceptance items still open) is shown open in the body, never folded */
var CB_OPEN="\u8fd8\u6ca1\u6539\u597d\u7684";
function cbReleaseOpen(c){var h="";(c.kind==="release"&&c.more||[]).forEach(function(x,i){if(x[0]===CB_OPEN&&x[1])h+='<p class="cbp1 cbifn cb-release-open"><b>'+imesc(x[0])+'</b></p><p class="cbp1">'+cbRichC(c,"more"+i,x[1])+"</p>"});return h}
function cbReleaseDetails(c){var key="release-copy:"+c.id,rows=c.more.map(function(x,i){return x[0]===CB_OPEN?"":"<h5>"+imesc(x[0])+'</h5><p class="cbp1">'+cbRichC(c,"more"+i,x[1])+"</p>"}).join("");
 return rows?'<details class="cbs cbmore cbTicketAll" data-cbdetails="'+imesc(key)+'"'+(CB.exp[key]?" open":"")+'><summary>'+t("cb.release.details")+"</summary>"+rows+"</details>":""}
function cbReleaseNotVerified(c){return c.notVerified&&c.notVerified!=="无"?'<p class="cbp1 cbifn"><b>'+t("cb.release.notVerified")+'</b> '+imesc(c.notVerified)+"</p>":""}
function cbPage(id){var s=cbS(),tk=CBD.tk(s,id);if(!tk)return'<div class="cbempty"><b id="cbwt">'+t("cb.gone")+"</b></div>";
 var c=cbCardOf(id,null,true),action=cbActionTitle(c),la=s.cards.filter(function(x){return x.ticket===id&&x.ans}).sort(function(a,b){return b.ans.at-a.ans.at})[0],dep=tk.dep&&cbTix(tk.dep),n=0,h="",
  sec=function(k,body){n++;return'<section class="cbs"'+(k==="cb.h.reply"?' id="cbreply" tabindex="-1"':"")+'><h4><i>'+n+"</i>"+t(k)+"</h4>"+body+"</section>"};
 /* The pending action is content, not floating chrome: long actions must scroll past the reply bar. */
 h+='<div class="cbdk">'+(c?cbKindChip("k-"+cbGrpOf(c.kind),c.kind):"")+cbPTag(tk)+cbTypeChip(tk.type)+(tk.from?cbChip("idea",t("cb.idea.from")):"")+(c?cbWaitBadge(c):cbChip("s-"+tk.g,t("cb.tg."+(tk.g==="queue"?"run":tk.g))))+'</div><h2 class="cbdt'+(action?' cb-action-title':'')+'" id="cbwt">'+imesc(action||tk.title)+"</h2>";
 if(action)h+='<p class="cbticket-sub">'+imesc(tk.title)+"</p>";
 if(cbPlace(tk))h+='<p class="cbticket-sub cb-place">'+imesc(cbPlace(tk))+"</p>";
 if(c||la)h+='<div class="cbdk">'+cbChip("cbclaim",cbPickup(tk))+"</div>";
 if(c){var ub=c.kind==="unblock",see=c.see||{},imgs=see.imgs||[],tick=(c.ck||[]).some(function(i){return i.id.indexOf("todo:")===0}),dk="cdetail:"+c.id;
  /* T-378: his sentence, the card's main picture and the way in come first; then only what he is asked and what happens if he does not answer (three lines);
     the rest (what to look at, how to try, more, the card's own number) is folded into "Details" at the end of the card. */
  h+=cbSaidLine(c,true)+(imgs.length?'<div class="cbmain">'+cbImgs([imgs[0]],false,cbMainTag(c.kind),0)+"</div>":"")+cbGoBtn(c,"","big");
  h+=sec("cb.h.todo",'<div class="cbbrief'+(tick?"":" cbclamp")+'"><p class="cbtodo">'+cbRichC(c,"todo",c.todo||"")+"</p>"+cbIfNot(c,"cbifn")+"</div>");
  if(c.kind==="release"&&c.notVerified&&c.notVerified!=="无")h+='<section class="cbs">'+cbReleaseNotVerified(c)+"</section>";
  if(cbReleaseOpen(c))h+='<section class="cbs">'+cbReleaseOpen(c)+"</section>";
  h+=sec("cb.h.reply",cbReply(c));
  h+=cfAnnotations(tk,c);
  h+='<details class="cbdetail" data-cbdetails="'+imesc(dk)+'"'+(CB.exp[dk]?" open":"")+'><summary class="glass cap txt">'+t("cb.h.detail")+"</summary>";
  h+=sec(ub?"cb.h.where":"cb.h.see",cbReleaseLog(c,false)+'<p class="cbp1">'+cbRichC(c,"see",see.text||"")+"</p>"+cbImgs(imgs.slice(1),c.kind==="release"&&!!c.notVerified,"",1)+cbPath(see.path)+(see.link&&!see.link.url?'<p class="cbaddr">'+imesc(t("cb.addrProto"))+"</p>":"")+(see.report?'<div class="cbrep">'+(see.sample?cbChip("smp",t("cb.sample")):"")+cbMdS(see.report)+"</div>":""));
  h+=sec(ub?"cb.h.do":"cb.h.try",cbReleaseLog(c,true)+(c.releaseLog&&c.steps.length?"<h5>"+imesc(t("cb.release.currentTrial"))+"</h5>":"")+(cbSteps(c)||'<p class="cbp1">'+t("cb.try.none")+"</p>"));
  if(c.kind==="release"&&c.more&&c.more.length)h+=cbReleaseDetails(c);
  else if(c.more&&c.more.length)h+='<section class="cbs cbmore"><h4>'+t("cb.h.more")+"</h4>"+c.more.map(function(x,mi){return"<h5>"+imesc(x[0])+'</h5><p class="cbp1">'+cbRichC(c,"more"+mi,x[1])+"</p>"}).join("")+"</section>";
  h+='<p class="cbp1 cbdim cbintid">'+imesc(t("cb.detail.id",{x:c.id}))+"</p></details>"}
 else if(la)h+=cbReply(la)+cfAnnotations(tk,la);
 if(c){var fold="ticket:"+id;h+='<details class="cbTicketAll" data-cbdetails="'+imesc(fold)+'"'+(CB.exp[fold]?" open":"")+'><summary>'+t("cb.allTicket")+'</summary>'}
 if(tk.g!=="dropped"){var now=cbNow(tk);h+='<div class="cbnow"><div><small>'+t("cb.now.at")+"</small><b>"+imesc(now.step)+"</b></div><div><small>"+imesc(now.label)+"</small><b>"+imesc(now.value)+"</b></div>"+(tk.next?'<p class="cbp1">'+imesc(tk.next)+"</p>":"")+"</div>"}
 if(dep&&cbCardOf(dep.id,null,true))h+='<button class="cbcall press g-unblock" data-cbtix="'+imesc(dep.id)+'"><span><b>'+imesc(t("cb.call.dep",{k:cbKind(cbCardOf(dep.id,null,true).kind)}))+"</b><small>"+imesc(dep.title)+"</small></span>"+CBI.right+"</button>";
 var M=cbMsgsOf(tk.id);if(M.length)h+='<section class="cbs cbtms"><h4>'+t("cb.t.msgs")+"</h4>"+cbMsgList(M,CB.newm)+"</section>";
 h+='<section class="cbs"><h4>'+t("cb.t.steps")+'</h4>'+cbProgress(tk,c)+'</section>';
 var lc=c||cbCardOf(tk.id),chs=CBX.chan.filter(function(x){return tk.ch&&tk.ch[x.k]});
 h+='<section class="cbs"><h4>'+t("cb.t.where")+"</h4>"+cbChans(tk,true)+(chs.length?(!c&&lc&&lc.see&&lc.see.link&&tk.ch[lc.see.link.ch||(lc.see.link.url?"dev":"proto")]===1?cbPath(lc.see.path)+cbGoBtn(lc,""):"")+(tk.ch.proto===2?'<p class="cbp1">'+t("cb.t.native")+"</p>":""):'<p class="cbp1">'+t("cb.t.nowhere")+"</p>")+"</section>";
 if(tk.said&&tk.said.length)h+='<section class="cbs"><h4>'+t("cb.t.said")+"</h4>"+tk.said.map(function(x){return'<blockquote class="cbq">'+imesc(x)+"</blockquote>"}).join("")+"</section>";
 h+='<section class="cbs"><h4>'+t("cb.t.got",{name:pjPmName()})+'</h4><p class="cbp1">'+imesc(tk.got||"")+"</p>"+(tk.added||[]).map(function(x){return'<p class="cbadd">'+cbChip("rec",t("cb.added"))+"<span>"+imesc(x)+"</span></p>"}).join("")+"</section>";
 if(tk.notes&&tk.notes.length)h+='<section class="cbs"><h4>'+t("cb.t.notes")+"</h4>"+tk.notes.map(function(x){return'<blockquote class="cbq">'+imesc(x.text)+"<small>"+imesc(pjAgo(x.at)+(x.rc?" \u00b7 "+x.rc:""))+"</small></blockquote>"}).join("")+"</section>";
 return h+(c?"</details>":"")+cbDemoNote()}
function cbProgress(tk,card){
 var active=tk.g==="run"||tk.g==="wait"||tk.g==="queue",segs=cbSegs(tk),flow=CBD.flow(tk),at=Math.max(0,flow.indexOf(tk.step)),key="steps:"+tk.id,
 next=active&&flow.slice(at).filter(function(step){return !tk.sd||tk.sd.indexOf(step)<0}).map(function(step){var spec=CBSTEP[step];return spec&&spec[0]==="owner"?spec[1]:null}).find(function(kind){return kind&&!CBMSGK[kind]&&(!card||kind!==card.kind)});
 return cbSegBar(tk)+'<ol class="cbphases">'+segs.map(function(segment){return '<li class="'+segment[1]+'"'+(segment[1]==="cur"?' aria-current="step"':"")+'>'+imesc(t("cb.seg."+segment[0]))+'</li>'}).join("")+'</ol>'+
  (next?'<p class="cbp1">'+imesc(next==="plan"&&tk.planSubmitted===false?t("cb.firstPlanNext"):t("cb.nextOwner",{x:cbKind(next)}))+'</p>':"")+
  '<details class="cbmore-steps" data-cbdetails="'+key+'"'+(CB.exp[key]?" open":"")+'><summary class="glass cap txt">'+t("cb.allSteps")+'</summary>'+cbStepper(tk,card)+'</details><div class="cbhistory"></div>';
}
function cbProjPage(){var L=cbMsgsOf(null);return'<h2 class="cbdt" id="cbwt">'+t("cb.run.proj")+'</h2><p class="cbnote cbpn">'+t("cb.run.projSub")+'</p><section class="cbs"><h4>'+t("cb.t.msgs")+"</h4>"+(L.length?cbMsgList(L,CB.newm):'<p class="cbp1">'+t("cb.run.nomsg")+"</p>")+"</section>"+cbDemoNote()}
function cbIdeaPage(id){var s=cbS(),x=CBD.idf(s,id);if(!x)return'<div class="cbempty"><b id="cbwt">'+t("cb.gone")+"</b></div>";var sp=x.sug&&(x.sug.p?cbPj(x.sug.p):{name:x.sug.neu,neu:1}),h="";
 h+='<div class="cbdk">'+cbChip("idea",t("cb.k.idea"),"lightbulb")+cbChip("idea",t(x.parked?"cb.idea.parked":"cb.idea.calm"),x.parked?"pause":"moon")+'</div><h2 class="cbdt" id="cbwt">'+imesc(x.title)+"</h2>";
 h+='<section class="cbs"><h4>'+t("cb.t.said")+'</h4><blockquote class="cbq">'+imesc(x.said)+'</blockquote></section><section class="cbs"><h4>'+t("cb.idea.got",{name:pjPmName()})+'</h4><p class="cbp1">'+imesc(x.got)+"</p></section>";
 h+='<section class="cbs"><h4>'+t("cb.idea.chat",{name:pjPmName()})+"</h4>"+(x.chat.length?'<div class="cbic">'+x.chat.map(function(m){return'<div class="cbl '+(m.who==="me"?"me":"pm")+'"><div class="cbtb immd cbmd">'+pjMd(m.text)+"</div></div>"}).join("")+"</div>":'<p class="cbp1 cbdim">'+t("cb.idea.chat0")+"</p>")+"</section>";
 h+='<section class="cbs cbim"><h4>'+t("cb.idea.next")+"</h4>"+(sp?'<p class="cbp1">'+imesc(t(sp.neu?"cb.idea.sugNew":"cb.idea.sug",{name:sp.name}))+"</p>":'<p class="cbp1 cbdim">'+t("cb.idea.nosug")+"</p>")+
  '<div class="cbbtns"><button class="cbb pri press" data-cbmake="'+imesc(id)+'"'+(sp?"":" disabled")+">"+CBI.ok+"<span>"+t("cb.idea.make")+'</span></button></div><div class="cbbtns cbi2"><button class="cbb press" data-cbpark="'+imesc(id)+'">'+t("cb.idea.park")+'</button><button class="cbb press" data-cbdrop="'+imesc(id)+'">'+t("cb.idea.drop")+"</button></div>"+cbDropConf(id)+"</section>";return h+cbDemoNote()}
function cbDropConf(id){return CB.dropc===id?'<div class="cbconf" role="alert"><p id="cbcfd">'+t("cb.conf.drop")+'</p><div class="cbbtns"><button class="cbb press" data-cbdropx="1">'+t("common.cancel")+'</button><button class="cbb danger press" id="cbsured" data-cbdrop="'+imesc(id)+'" aria-describedby="cbcfd">'+t("cb.conf.dropOk")+"</button></div></div>":""}
function cbPaintFlash(){var F=$("cbF"),f=CB.flash;if(!F)return;var ends=cbFw()?[]:[].slice.call(document.querySelectorAll("#cbB .cbkcs")).filter(function(e){return e.clientHeight&&e.scrollHeight-e.clientHeight-e.scrollTop<1});if(!f){F.innerHTML="";cfNbPaint()}else{
 dqMorph(F,'<div class="glass cbF1"><span>'+imesc(f.text)+'</span><div class="cbFb">'+(f.resultReceipt?'<button class="press" id="fdResultUndo">'+t('fd.result.undo')+'</button>':'')+(f.chat?'<button class="press" data-cbchat="1">'+t("cb.fl.chat")+"</button>":"")+
  (f.go?'<button class="press pri" data-cbtix="'+imesc(f.go)+'">'+imesc(f.goL||t("cb.go"))+"</button>":"")+(f.next?'<button class="press pri" data-cbtix="'+imesc(f.next)+'">'+imesc(t("cb.fl.next",{n:f.left}))+"</button>":"")+'<button class="press x" data-cbflx="1" aria-label="'+t("cb.close")+'">'+IC.x+"</button></div></div>");F.parentElement.style.setProperty("--cbfh",F.offsetHeight+"px")}ends.forEach(function(e){e.scrollTop=e.scrollHeight})}
function cbFlash(f){CB.flash=f;clearTimeout(CB.ft);if(f)CB.ft=setTimeout(function(){CB.flash=null;cbPaintFlash()},f.next?12000:8000);cbPaintFlash();glassUp()}
/* 11-22 T-073 返工：新卡到达用标准提示条（同 .toast.pssn：玻璃胶囊＋右侧按钮，从底部输入条上方升起），不再用卡片区的气泡；点「去看」打开那张卡 */
function cbNewToastOff(){clearTimeout(CB.nt);var d=$("cbnt");if(d)d.remove()}
function cbNewToast(c){if(!$("cbF"))return;cbNewToastOff();var d=document.createElement("div");d.className="glass cap toast pssn cbnt";d.id="cbnt";d.setAttribute("role","status");
 d.innerHTML="<span>"+imesc(t("cb.newCard",{x:cbKind(c.kind),id:c.ticket}))+'</span><button type="button" class="press">'+imesc(t("cb.go"))+"</button>";
 d.querySelector("button").onclick=function(){cbNewToastOff();cbOpen(c.ticket)};$("app").appendChild(d);
glassUp();CB.nt=setTimeout(cbNewToastOff,8000)}
function cbHi(id){CB.hi=id;clearTimeout(CB.ht);CB.ht=setTimeout(function(){CB.hi=null;[].forEach.call(document.querySelectorAll("#cbB .hi"),function(e){e.classList.remove("hi")})},2600)}
function cbDockChat(){var c=$("cbC"),root=$("chat");if(!c||!root)return;
 var host=root.matches(".cbchat,.cbsplit")||R.classList.contains("dqcb")?root:root.querySelector("#imin .im-composer-row");
 if(host&&c.parentElement!==host)host.appendChild(c)}
function cbPaintChat(){var C=$("cbC");if(!C)return;var op=CB.chat,n=op?0:natChatOn()?+NAT.chat.unread||0:svInbox().count;
 var label=t(op?"cb.chat.board":"sv.conv")+(n?" · "+t("sv.unread",{n:n}):"");
 dqMorph(C,'<button class="glass '+(op?"cap":"round")+' press" id="cbcb" aria-pressed="'+op+'" aria-label="'+imesc(label)+'">'+(op?CBI.board+"<span>"+t("cb.chat.board")+"</span>":CBI.chat+(n?'<b class="pjn svn" aria-hidden="true">'+svBadge(n)+"</b>":""))+"</button>");
 var cw=op&&C.offsetWidth;if(cw)document.documentElement.style.setProperty("--cbcw",cw+"px")}
/* 11-22 T-073 返工：他在卡片窗口里打字（含中文／日文输入法候选）时，后台刷新（30 秒计时、同步、回执）不重画窗口，等他离开输入框再补画；看板本身照常刷新。 */
function cbTyping(){var W=$("cbW"),a=document.activeElement;if(CB.comp)return true;if(!W||!a||!W.contains(a))return false;return a.tagName==="TEXTAREA"||a.isContentEditable||a.tagName==="INPUT"&&!/^(button|checkbox|radio|file|range|submit)$/.test(a.type)}
/* 11-23 T-097 止血：他最近 6 秒在卡片窗口里滚动／触摸／惯性滚动时，后台重画也延后，停下后补画；补画后图片加载撑高内容时把位置校正回去（他期间没再滚动才校正）。 */
function cbScrolling(){return Date.now()-(CB.sc||0)<6000}
function cbWinBg(d){var W=$("cbW");if(W&&(W.dataset.det!==(CB.det||"")||!CB.comp&&CB.det&&W.classList.contains("cb-ticket-thread")!==cbTicketThread(CB.det))){CB.winPend=0;cbPaintWin();return}if(CB.comp||cbScrolling()||!d&&cbTyping()){CB.winPend=d||CB.winPend===2?2:1;if(!CB.wt)CB.wt=setTimeout(function(){CB.wt=0;if(CB.winPend)cbWinBg(CB.winPend===2)},1000);return}CB.winPend=0;cbPaintWin()}
function cbUser(e){var W=$("cbW");if(!W||!W.contains(e.target))return;var n=Date.now(),t=e.type,k=t==="keydown"&&/^(PageUp|PageDown|ArrowUp|ArrowDown|Home|End| )$/.test(e.key)&&!/^(TEXTAREA|INPUT)$/.test(e.target.tagName);if(t!=="scroll")CB.ui=n;if(t==="pointerdown"||t==="touchstart"||t==="keydown"&&!k||t==="scroll"&&n-(CB.own||0)<=100)return;CB.sc=n}
["scroll","wheel","touchstart","touchmove","pointerdown","keydown"].forEach(function(n){document.addEventListener(n,cbUser,{capture:true,passive:true})});
document.addEventListener("compositionstart",function(e){var W=$("cbW");if(W&&W.contains(e.target))CB.comp=true},true);
document.addEventListener("compositionend",function(){CB.comp=false;setTimeout(function(){if(CB.winPend&&!cbTyping())cbWinBg()},0)},true);
document.addEventListener("focusout",function(e){var W=$("cbW");if(!W||!W.contains(e.target))return;setTimeout(function(){if(CB.winPend&&!cbTyping())cbWinBg()},0)},true);
/* 11-23 T-097：按块更新（代替整片 innerHTML）。新 HTML 先解析成模板，再和页面上的节点逐个对：
   带编号的块（id、data-jbc、data-cbtix、data-cbg、data-cbgrp、data-cbcol）记住生成它的那段 HTML（_h），没变就整块原样保留——
   图片不重来，动画、滚动位置和后处理加上的标记（编号胶囊、卡号、未读点）都不动；变了才改它的属性和子节点。
   没编号的节点按位置对，相同就不碰；后处理改过的节点（jbRefs 编号胶囊）先记下原 HTML（_h），同样按 HTML 比。输入框、文本框里的字只归他（不改值、不动里面的字）；带 data-keep 的节点（卡角的变动圆点）不删。
   先删掉不要的旧节点再排位置，正在输入的框所在的那一支不会被搬走（搬动会让它失去焦点）。 */
var DQK=["id","data-jbc","data-cbtix","data-cbg","data-cbgrp","data-cbcol"],DQKS="["+DQK.join("],[")+"]";
function dqKey(n){if(n.nodeType!==1)return"";for(var i=0;i<DQK.length;i++){var v=n.getAttribute(DQK[i]);if(v)return DQK[i]+"="+v}return""}
function dqKeep(n){return n.nodeType===1&&n.hasAttribute("data-keep")}
/* a block = a card (data-jbc / data-cbtix) or a keyed element with no keyed parts inside; containers (board, columns, window body) are walked instead */
function dqBlock(n){return n.nodeType===1&&(n.hasAttribute("data-jbc")||n.hasAttribute("data-cbtix")||!!dqKey(n)&&!n.querySelector(DQKS))}
function dqMorph(el,html){var T=document.createElement("template");T.innerHTML=html;dqKids(el,T.content)}
function dqNode(a,b){if(a.nodeType!==1){if(a.nodeValue!==b.nodeValue)a.nodeValue=b.nodeValue;return}
 var h=dqBlock(b)||a._h!==undefined?b.outerHTML:null;if(h!==null?a._h===h:a.isEqualNode(b))return;
 dqAttrs(a,b);if(a.nodeName!=="TEXTAREA"&&a.nodeName!=="INPUT")dqKids(a,b);if(h!==null)a._h=h}
/* what the page adds at run time stays: the glass tone classes (dqTone) and inline style (glass lens, flights, drags) unless the HTML itself has a style */
var DQRC=["on-dark"],DQRS=["--glass-bend","--glass-support","--glass-k"];
function dqKids(a,b){var bs=[].slice.call(b.childNodes),old=[].filter.call(a.childNodes,function(n){return!dqKeep(n)}),K={},U=[],used=new Set(),ui=0;
 old.forEach(function(n){var k=dqKey(n);if(k){if(!K[k])K[k]=n}else U.push(n)});
 var want=bs.map(function(nb){var k=dqKey(nb),m=null;
  if(k){m=K[k]||null;if(m&&(m.nodeName!==nb.nodeName||used.has(m)))m=null}
  else for(var j=ui;j<U.length;j++)if(U[j].nodeType===nb.nodeType&&U[j].nodeName===nb.nodeName){m=U[j];ui=j+1;break}
  if(!m){if(nb.nodeType===1){if(dqBlock(nb))nb._h=nb.outerHTML;[].forEach.call(nb.querySelectorAll(DQKS),function(e){if(dqBlock(e))e._h=e.outerHTML})}return nb}
  used.add(m);return m});
 old.forEach(function(n){if(!used.has(n))a.removeChild(n)});
 var ref=a.firstChild;want.forEach(function(d,i){while(ref&&dqKeep(ref))ref=ref.nextSibling;if(d===ref)ref=ref.nextSibling;else a.insertBefore(d,ref);if(d!==bs[i])dqNode(d,bs[i])})}
function cbPaint(){var root=$("chat"),B=$("cbB");if(!root||!B||CB.k!==CH.cur)return;
 var cbm=cbmSnap();
 if($("cbProjects")&&cbS().live&&CB.pj!=="all"&&!cbPj(CB.pj))cbSelectProject("all");
 /* Save scroll before switching layouts. A covered board reports zero even during receipt repaints. */
 var k0=$("cbk");if(k0&&k0.clientWidth){[].forEach.call(k0.querySelectorAll(".cbkcs"),function(e){CB.kby[e.parentNode.dataset.cbg]=e.scrollTop});if(k0.classList.contains("ks")&&k0.dataset.pj===CB.pj)CB.kbx=k0.scrollLeft;else CB.kbx=null}
 cbApply();
 /* T-097: block update (dqMorph) instead of innerHTML: unchanged cards, columns, tabs and counts keep their nodes, images and scroll positions */
 var md=cbMode();root.classList.toggle("cbone",md==="one"&&CB.page==="board");root.classList.toggle("cbsubpage",CB.page!=="board");var T=$("cbT"),P=CB.pre&&CB.pre.md===md?CB.pre:null;CB.pre=null;   /* the 30-second check already built them */
 var th=P?P.top:cbTop(md);if(T._hs!==th){T._hs=th;dqMorph(T,th)}var bh=P?P.board:cbBoard(md);if(B._hs!==bh){B._hs=bh;dqMorph(B,bh)}
 var k1=$("cbk");if(k1){var fresh=k1!==k0||k1._md!==md;k1.dataset.pj=CB.pj;[].forEach.call(k1.querySelectorAll(".cbkcs"),function(e){var y=CB.kby[e.parentNode.dataset.cbg]||0;if(e.scrollTop!==y)e.scrollTop=y});
  if(md==="ks"&&(fresh||CB.kbx==null)){var wc=k1.querySelector('[data-cbg="'+CB.col+'"]');k1.scrollLeft=CB.kbx!=null?CB.kbx:wc?Math.max(0,wc.offsetLeft+wc.offsetWidth-k1.clientWidth+12):0}   /* columns scroll sideways: start with "waiting for you" in view */
  /* one column: line up with CB.col only when the board is new, the column was chosen elsewhere or the width changed; never during his own swipe */
  /* 11-26 T-155→T-115: never move the columns while a ticket window covers the board (a deep link sets CB.col to the ticket's column
     before opening it). On the iPhone the screen kept showing the old column while the page had already moved, so a tap on the first
     row hit the first card of the hidden column. The move waits for the window to close and happens while the board is in view. */
  if(md==="one"){if(cbCols().indexOf(CB.col)<0)CB.col="wait";if(!CB.det&&(fresh||k1._col!==CB.col||k1._w!==k1.clientWidth)){k1.scrollLeft=cbCols().indexOf(CB.col)*k1.clientWidth;k1._col=CB.col;k1._w=k1.clientWidth}
   if(!k1._sl){k1._sl=1;k1.addEventListener("scroll",function(){clearTimeout(CB.st);CB.st=setTimeout(function(){if(!k1.isConnected||!k1.clientWidth||k1._md!=="one")return;var g=cbCols()[Math.round(k1.scrollLeft/k1.clientWidth)];if(g&&g!==CB.col){CB.col=g;k1._col=g;cbSegSync()}},90)},{passive:true})}}
  k1._md=md}
 cbWinBg();cbPaintFlash();cbPaintChat();cbHead();cbPaintProjects();glassUp();aiuPaint();cbFit();cbmPlay(cbm);cbmWake()}
/* 11-21：控件列自检。分栏放进右侧系统列后，确认它真的在视口里、而且点得到（列中间那一点命中的是分栏自己）；
   不成立就记下 DQCBX（本次打开内一直有效），退出控件列，分栏回到顶部——任何情况下分栏都不能消失。卡片窗口、菜单、遮罩开着时不查。 */
/* ---- 11-21 iOS 原生控件桥 v1（kit-staging/src/nweb-backend/docs/31-iOS原生控件桥-接口约定.md；设计规范 §8b）----
   外壳报 NWEB_NATIVE.caps.chrome.version≥1 时：每次界面变化（同一帧合并）按当前状态生成一份声明交给外壳（chrome.set），
   回执里 rendered 列出的 id 对应的网页按钮由 html.natchrome[data-nc~=id] 藏起来；外壳点了发 chrome.tap，这里调用原按钮的同一段处理（对隐藏的原按钮 .click()）。
   没有 caps.chrome（浏览器、PWA、第 4 版 App）或 ?natchrome=0：什么都不做。chrome.layout 的 insets 写进 --nct/--ncr/--ncb/--ncl，内容按它留白。
   声明（看板首页）：项目（菜单：全部项目＋各项目，竖轴时末行「设置」）、通道（菜单）｜灵感、聊天｜设置（非竖轴时单独一颗）；分栏只在单列模式（窄屏）时声明。
   卡片 / 工单 / 灵感窗口开着：只有关闭键。聊天页：返回看板＋项目、通道。设置：返回（设置页头的返回 / 关闭键）。
   v1.1（约定 §8；外壳报 caps.chrome.minor≥1 才用 checked、badge:true、caps.chrome.placement、tint，旧外壳用括号里的旧写法）：
   菜单当前项用 checked（旧：icon "checkmark"）；红点用 badge:true（旧：「•」）；首次声明按 caps.chrome.placement 定设置放哪（旧：按 NWEB_NATIVE.column 猜），回执不同以回执为准再发；
   带 tint＝当前计算出的 --accent。§8.3（新旧外壳都适用）：natchrome 期间网页胶囊只在「本次声明了、回执 rendered 没有」时画，其余一律不画。 */
/* T-118: only the new layout receipt opts in. Old shells and browsers keep their existing edges. */
var CE={visible:null,raf:0};
function ceReceipt(p){if(p&&Array.isArray(p.visibleChrome)){document.documentElement.classList.add('v10chrome');CE.visible=p.visibleChrome;ceSoon()}}
function ceReset(){CE.visible=null;ceSoon()}
function ceSoon(){if(!CE.raf)CE.raf=requestAnimationFrame(cePaint)}
/*{{LEGACY:s05}}*/
/*{{LEGACY:s06}}*/
var CHR={on:0,dead:0,sent:"",pl:null,raf:0,busy:0,again:0,ids:[],rend:[]};
function chrMinor(){var n=window.NWEB_NATIVE,c=n&&n.caps&&n.caps.chrome;return!!(c&&+c.minor>=1)}
function chrDot(){return chrMinor()?true:"\u2022"}
function chrCan(){var n=window.NWEB_NATIVE,c=n&&n.platform==="ios"&&n.caps&&n.caps.chrome;return!!(c&&+c.version>=1&&typeof window.NWEB_NATIVE_CALL==="function"&&!CHR.dead&&new URLSearchParams(location.search).get("natchrome")!=="0")}
function chrVis(e){return!!(e&&e.isConnected)}
function chrSx(){var L=document.querySelectorAll("#sx .sxh>button[data-sxback],#sx .sxh>button[data-sxclose]");return L.length?L[L.length-1]:null}
var CHRCOL={idea:"lightbulb",queue:"clock",run:"checklist",wait:CB_PENDING_ICON.ios,done:"clock.arrow.circlepath"};
function chrLx(){return document.querySelector("#cblb:not([data-dock]) .cblbx,#pv>.ptop>button.round[data-shut],#reportExit")}   /* T-230: a docked picture is not a layer; the conversation beside it keeps its keys */
function chrDecl(){var d={v:1,page:"other",nav:null,items:[],tabs:null,hidden:false},sx=chrSx(),tn=chrMinor()&&chrTint();if(tn)d.tint=tn;
 if(sx){d.page="settings";d.nav={id:"sxback",role:sx.dataset.sxclose?"close":"back",label:sx.getAttribute("aria-label")||t("settings.title")};return d}
 /* T-156: a layer over the page (card picture viewer, photo viewer, a sheet or page in #ov) owns the close key. The keys of the page under it are not drawn:
    in the Duo control column the shell draws the viewer's own close key (lbclose), everywhere else the shell's keys are put away and the layer keeps its own. */
 var lx=chrLx();if(lx||document.querySelector("#ov>.pg,#ov>.sheetwrap")){d.page="layer";
  if(lx&&chrPl()==="verticalBar")d.nav={id:"lbclose",role:lx.closest("#cblb")?"close":"back",label:lx.getAttribute("aria-label")||t("cb.close")};else d.hidden=true;return d}
 if(typeof CB==="undefined"||!$("cbB")||CB.k!==CH.cur||!cbProj())return d;
 /* T-285（Owner 选做法 A；Duo 外屏右列上方不放交互）：竖轴上外壳不画卡片窗口的关闭键，键收起、窗口留着自己的关闭键（顶栏右上，和对话键同一行）；别的摆法照旧由外壳画 */
 /* T-285 体验验收：iPad／Duo 内屏（topCapsule、bars）上外壳画的关闭键落在窗口左上、压住卡号，且和对话键不一样大、不同行；所有摆法都收起外壳的键，统一用窗口顶栏右上自己的关闭键 */
 if(CB.det&&$("cbwx")){d.page="board.card";d.hidden=true;return d}
 if(CB.projectsOpen){var pc=$("cbProjectsClose")||$("cbProjectsBack");if(pc){d.page="board.projects";d.nav={id:"pjclose",role:pc.id==="cbProjectsClose"?"close":"back",label:pc.getAttribute("aria-label")||t("cb.close")};return d}}
 if(document.documentElement.classList.contains("g-q-open")&&$("gQ")&&!$("gQ").hidden&&document.documentElement.classList.contains("rail")){d.page="board.quota";d.nav={id:"aiuclose",role:"close",label:t("common.close")};return d}   /* T-252: the quota panel owns the vertical bar; only its close key is declared */
 var vb=chrPl()==="verticalBar",pb=$("cbProjectName"),cb=$("cbPageBtn"),pmd=$("cbPmDot"),s=cbS();
 if(pb){var pj=CB.pj!=="all"&&cbPj(CB.pj);d.items.push({id:"project",icon:"square.grid.2x2",label:pb.getAttribute("aria-label")||t("cb.pj.all"),group:1,priority:90,style:"glass",selected:false,disabled:false,badge:pmd&&!pmd.hidden?chrDot():null,
  menu:cbProjectOptions(s).map(function(x){return chrRow("pj:"+x.id,x.name,CB.pj===x.id&&!cbGlob(CB.page))}).concat(cfOn()?[{id:"feed",label:t("fd.title"),icon:"clock.arrow.circlepath",destructive:false}]:[],cbGlobs().map(function(g){return chrRow("glob:"+g.k,g.name(),CB.page===g.k)}),vb?[{id:"settings",label:t("settings.title"),icon:"gearshape",destructive:false}]:[])})}
 if(cb&&!cbGlob(CB.page))d.items.push({id:"page",icon:"square.stack",label:t("cb.page.switch",{name:$("cbPageT").textContent}),group:1,priority:60,style:"glass",selected:false,disabled:false,badge:CB.page==="feed"?null:fdnCount()||null,
 menu:cbPages().map(function(x){return chrRow("page:"+x.k,x.name,CB.page===x.k)})});
 var ps=$("prodset"),st=!vb&&ps?{id:"settings",icon:"gearshape",label:t("settings.title"),group:3,priority:40,style:"glass",selected:false,disabled:false,badge:null,menu:null}:null;
 if(CB.chat){d.page="board.chat";d.nav={id:"board",role:"back",label:t("cb.chat.board")};if(st)d.items.push(st);return d}
 d.page="board";var qi=$("cbQuickIdea"),cc=$("cbcb");
 if(chrVis(qi))d.items.push({id:"idea",icon:"lightbulb",label:qi.getAttribute("aria-label")||t("cb.quickIdea"),group:2,priority:70,style:"glass",selected:false,disabled:false,badge:null,menu:null});
 if(vb&&chrVis($("aiuRings"))&&!$("aiuRings").hidden)d.items.push({id:"aiu",icon:"gauge.with.dots.needle.33percent",label:$("aiuRings").getAttribute("aria-label")||t("ai.title"),group:2,priority:75,style:"glass",selected:false,disabled:false,badge:null,menu:null});   /* T-252：Duo 外屏竖轴里的额度圈（经 chrome 声明放出来；点它打开额度面板，面板开着时竖轴只留关闭） */
 if(chrVis(cc))d.items.push({id:"chat",icon:"bubble.left.and.bubble.right",label:cc.getAttribute("aria-label")||t("cb.chat.open"),group:2,priority:80,style:"glass",selected:false,disabled:false,badge:svInbox().count||null,menu:null});
 if(st)d.items.push(st);
 var T=document.querySelectorAll("#cbT .cbcs [data-cbcol]");
 if(T.length)d.tabs={items:[].map.call(T,function(b){var g=b.dataset.cbcol,n=cbColList(g).length;
   return{id:g,icon:CHRCOL[g]||"circle",label:vb?t("cb.kb.col",{name:cbColName(g),n:n}):cbColName(g),badge:(g==="wait"||vb&&g===CB.col)&&n>0?n:null}}),selected:CB.col};   /* Duo 竖条：只给选中栏和「待处理」带数字，免得四个角标挤在一起 */
 return d}
function chrRow(id,label,on){return chrMinor()?{id:id,label:label,icon:null,checked:!!on,destructive:false}:{id:id,label:label,icon:on?"checkmark":null,destructive:false}}
var CHRSEL={project:"#cbProjectName",page:"#cbPageBtn",idea:"#cbQuickIdea",chat:"#cbcb",board:"#cbcb",settings:"#prodset",tabs:"#cbT .cbcs",close:"#cbwx",pjclose:"#cbProjectsClose,#cbProjectsBack",aiuclose:"#gQrx",aiu:"#aiuRings"};
/* v1.1 §8.3：data-nc 列出网页不画的胶囊＝全部系统级胶囊减去「本次声明了、回执没接住」的（同一个网页按钮的几个 id 一起算；竖轴上设置收在项目菜单里，项目没接住时网页的设置键也露出来） */
var CHRSAME={chat:"board",board:"chat"};
function chrDeclIds(d){var L=d.items.map(function(x){return x.id});if(d.nav)L.push(d.nav.id);if(d.tabs)L.push("tabs");return L}
function chrNc(L){if(Array.isArray(L))CHR.rend=L.slice();document.documentElement.classList.toggle("nclb",CHR.rend.indexOf("lbclose")>=0);var S=CHR.ids.filter(function(x){return CHR.rend.indexOf(x)<0});if(S.indexOf("project")>=0&&CHR.ids.indexOf("settings")<0)S.push("settings");
 document.documentElement.dataset.nc=Object.keys(CHRSEL).concat("sxback").filter(function(x){return S.indexOf(x)<0&&S.indexOf(CHRSAME[x])<0&&!(CHR.own&&x==="close")&&(x!=="aiu"||CHR.ids.indexOf("aiu")>=0)}).join(" ")}
function chrOff(){ceReset();var R0=document.documentElement;CHR.ids=[];CHR.rend=[];R0.classList.remove("natchrome","nclb");delete R0.dataset.nc;["--nct","--ncr","--ncb","--ncl"].forEach(function(k){R0.style.removeProperty(k)})}
/* System menu on iPad and Apple silicon Mac. Only a shell declaring the capability
   receives this state; selecting a command uses the existing page actions. */
function chrSystemMenu(){
 var s={language:LANG,enabled:["refresh"],checked:[],projects:[],advisors:[]},en=s.enabled,ch=s.checked;
 var home=cbDlConv();
 if(meU()&&home)s.projects=cbProjectOptions(cbS()).filter(function(p){return p.id!=="all"}).map(function(p){return{id:p.id,title:p.name}});
 if(!meU()||$("sx")||CB.det||chrLx()||document.querySelector("#ov>.pg,#ov>.sheetwrap"))return s;
 en.push("about","settings","update");
 var size=fzGet();if(size<FZM.length-1)en.push("zoomIn");if(size>0)en.push("zoomOut");if(size!==1)en.push("actualSize");
 if(!prodNoList()&&API.caps.chat&&$("iml"))en.push("list");
 var ready=home&&CB.k===CH.cur&&cbProj()&&$("cbB");
 if(!ready)return s;
 en.push("pm","message");
 if(CFL.sv&&imc(CFL.sv))en.push("supervisor");
 if(cfOn()){
  en.push("idea","newAdvisor");
  var rows=svRows().filter(function(r){return r[1]});
  if(rows.length>1)en.push("previous","next");
  s.advisors=rows.filter(function(r){return r[0].startsWith("adv:")}).map(function(r){en.push(r[0]);if(r[1]===CH.cur)ch.push(r[0]);return{id:r[0],title:r[3]}});
 }
 if($("cbProjects")){
  en.push("sidebar");
  if(!$("cbProjects").hidden)ch.push("sidebar");
 }
 if(CH.cur===home&&!CB.projectsOpen&&jbOn())en.push("jump");
 cbPages().forEach(function(p){en.push("page:"+p.k)});
 if(CH.cur===home&&!CB.chat)ch.push("page:"+CB.page);
 cbGlobs().forEach(function(g){en.push("global:"+g.k)});
 if(CB.page==="proto"&&cbGlob("proto"))ch.push("global:proto");
 en.push("project:all");s.projects.forEach(function(p){en.push("project:"+p.id)});
 if(CH.cur!==home)return s;
 if(!cbGlob(CB.page))ch.push("project:"+CB.pj);
 if(CB.page==="board"&&!CB.chat&&!CB.projectsOpen&&document.querySelector('#chat [data-cbpu="open"]'))en.push("page:health");
 if(CB.page==="board"&&typeof cbFoldCalc==="function"){
  var board=$("cbk"),cols=board&&board.querySelectorAll("[data-cbkfold]");
  var count=board&&board.querySelectorAll('[data-cbkfold][aria-expanded="true"]').length;
  if(cols&&!board.classList.contains("one"))Array.from(cols).forEach(function(b){
   var id="column:"+b.dataset.cbkfold,shown=b.getAttribute("aria-expanded")==="true";
   if(shown)ch.push(id);
   if(!CB.projectsOpen&&(!shown||count>1))en.push(id);
  });
 }
 return s;
}
function chrSystemAction(id){
 if(!window.NWEB_NATIVE?.caps?.systemMenu||chrSystemMenu().enabled.indexOf(id)<0)return;
 if(id==="refresh"){location.reload();return}
 if(id==="about"||id==="settings"){settingsPage(id==="about"?["general","about"]:[]);return}
 if(id==="update"){updCheck(true);return}
 if(id==="zoomIn"||id==="zoomOut"||id==="actualSize"){fzSet(id==="actualSize"?1:fzGet()+(id==="zoomIn"?1:-1));return}
 if(id==="list"){imback();return}
 if(id==="newAdvisor"){chmenu(null);advNew();return}
 if(id.startsWith("adv:")){svOpen(id);return}
 if(id==="previous"||id==="next"){
  var rows=svRows().filter(function(r){return r[1]}),i=rows.findIndex(function(r){return r[1]===CH.cur}),n=rows.length;
  svOpen(rows[(Math.max(0,i)+(id==="next"?1:n-1))%n][0]);return;
 }
 if(id==="jump"){JB.hw=true;jbPh();$("imta").focus({preventScroll:true});return}
 if(id==="sidebar"){
  if(imcw()>=IMRAIL&&!R.classList.contains("rail")){CB.menuSidebarHidden=!cbSideHidden();cbPaint()}
  else cbShowProjects(!CB.projectsOpen);
  return;
 }
 if(id==="pm"||id==="message"||id==="supervisor"){
  svOpen(id==="supervisor"?"sv":"pm");
  if(id==="message")$("imta")?.focus({preventScroll:true});
  return;
 }
 if(id.startsWith("column:")){
  document.querySelector('#cbk [data-cbkfold="'+id.slice(7)+'"]')?.click();return;
 }
 if(id==="page:health"){document.querySelector('#chat [data-cbpu="open"]')?.click();return}
 var home=cbDlConv();if(CH.cur!==home)imopen(home);
 if(id==="idea"){if(CB.chat)cbChat(false);cbOpen("idea:+");return}
 if(id.startsWith("page:")){cbPageGo(id.slice(5));return}
 if(id.startsWith("global:")){cbPageGo(id.slice(7));return}
 if(id.startsWith("project:")){cbSelectProject(id.slice(8));if(CB.projectsOpen)cbShowProjects(false);else cbPaint()}
}
function chrScenePath(kind,id){
 var u=new URL(rhref(kind==="current"?rsegs():["chat","list"]),location.href);u.search="";
 if(kind==="ticket")u.searchParams.set("ticket",id);
 if(kind==="card"){
  var cid=cfNorm(id);if(!cid)return null;
  u.searchParams.set("collab","card");u.searchParams.set("ticket",cid);u.searchParams.set("card",id);
 }
 if(kind==="conversation")u.searchParams.set("dqconversation",id);
 if(kind==="global")u.searchParams.set("cbpage",id);
 if(kind==="current"){
  if(cbProj()&&CB.k===CH.cur&&$("cbB")){
   if(/^T-\d{3,}$/.test(CB.det||""))u.searchParams.set("ticket",CB.det);
   if(CB.page!=="board")u.searchParams.set("cbpage",CB.page);
   if(CB.pj&&CB.pj!=="all"&&!cbGlob(CB.page))u.searchParams.set("dqproject",CB.pj);
   var row=CB.chat&&svRows().find(function(r){return r[1]===CH.cur});if(row)u.searchParams.set("dqconversation",row[0]);
  }
 }
 return u.pathname+u.search+u.hash;
}
function chrRestoreScene(){
 if(!meU()||!cbProj()||CB.k!==CH.cur||!cfOn()||!CFS.loaded||!$("cbB"))return;
 var u=new URL(location.href),q=u.searchParams;
 var cv=q.get("dqconversation"),pj=q.get("dqproject"),tk=!q.has("collab")&&q.get("ticket");
 if(!cv&&!pj&&!tk)return;
 ["dqconversation","dqproject","ticket"].forEach(function(k){q.delete(k)});
 history.replaceState(history.state,"",u);
 if(pj&&cbPj(pj)&&!cbGlob(CB.page)){cbSelectProject(pj);cbPaint()}
 if(cv&&svRows().some(function(r){return r[0]===cv&&r[1]}))svOpen(cv);
 if(tk&&/^T-\d{3,}$/.test(tk)&&cbTix(tk))cbOpen(tk);
}
function chrSync(){CHR.raf=0;ceSoon();if(!chrCan()){if(CHR.on){CHR.on=0;CHR.sent="";chrOff();if(!CHR.dead)try{Promise.resolve(NWEB_NATIVE_CALL("chrome.clear",{})).then(null,noop)}catch(_){}}return}
 if(CHR.busy){CHR.again=1;return}
 if(window.NWEB_NATIVE?.caps?.windowScenes)chrRestoreScene();
 var d=chrDecl();if(window.NWEB_NATIVE?.caps?.systemMenu)d.systemMenu=chrSystemMenu();
 if(window.NWEB_NATIVE?.caps?.windowScenes&&meU()&&!RPEND&&!CBDL&&!["dqconversation","dqproject","ticket"].some(function(k){return new URLSearchParams(location.search).has(k)}))d.scene={path:chrScenePath("current")};
 var j=JSON.stringify(d);if(j===CHR.sent&&CHR.on)return;CHR.sent=j;CHR.busy=1;CHR.hid=d.hidden;CHR.own=d.hidden&&d.page==="board.card";   /* T-156: while the keys are put away the shell reports zero insets; the page under the layer keeps its layout */var ids=chrDeclIds(d);
 var done=function(){CHR.busy=0;if(CHR.again){CHR.again=0;chrSoon()}};
 Promise.resolve(NWEB_NATIVE_CALL("chrome.set",d)).then(function(r){var R0=document.documentElement;r=r||{};CHR.on=1;CHR.ids=ids;R0.classList.add("natchrome");chrNc(Array.isArray(r.rendered)?r.rendered:[]);ceReceipt(r);
  var pl=r.placement||null,ch=pl&&pl!==CHR.pl;CHR.pl=pl;if(ch)CHR.again=1;if(R0.classList.contains("dqcb"))try{cbFit()}catch(_){}done()},
  function(){CHR.dead=1;CHR.on=0;CHR.sent="";chrOff();done()})}
function chrSoon(){if(!CHR.raf)CHR.raf=requestAnimationFrame(chrSync)}
function chrTap(p){var id=p&&p.id,m=p&&p.menu,el;if(!id)return;
 if(id==="lbclose"){el=chrLx();if(el)el.click();chrSoon();return}
 if(id==="tab"){el=document.querySelector('#cbT [data-cbcol="'+(p.tab||"")+'"]');if(el)el.click();else if(p.tab&&typeof cbGoCol==="function"){cbGoCol(p.tab,true)}chrSoon();return}
 if(m!=null&&(id==="project"||id==="page")){if(m==="feed"){if(chmenu)chmenu();cbFeedOpen();chrSoon();return}if(m==="settings"){if(chmenu)chmenu();el=$("prodset");if(el)el.click();else{el=document.createElement("button");el.type="button";el.dataset.open="settings-all";el.hidden=true;document.body.appendChild(el);el.click();el.remove()}chrSoon();return}
  if(id==="project"&&m.indexOf("glob:")===0){if(chmenu)chmenu();if(cbGlob(m.slice(5))&&CB.page!==m.slice(5))cbPageGo(m.slice(5))}
  else if(id==="project"&&m.indexOf("pj:")===0){if(chmenu)chmenu();cbSelectProject(m.slice(3));cbPaint()}
  else if(id==="page"&&m.indexOf("page:")===0){if(chmenu)chmenu();cbPageGo(m.slice(5))}
  chrSoon();return}
 if(id==="sxback")el=chrSx();else if(CHRSEL[id])el=document.querySelector(CHRSEL[id]);
 if(el)el.click();chrSoon()}
/*{{LEGACY:s07}}*/
/* Reuse the product's menu for alternate-click/hold; the window itself is a UIKit scene. */
(function(){
 var hold,ate;
 function target(e){
  if(!window.NWEB_NATIVE?.caps?.windowScenes?.canOpen||!meU()||!cfOn()||!e.target.closest)return null;
  if(e.target.closest("textarea,input,select,[contenteditable]"))return null;
  return e.target.closest('[data-jbc],[data-cbtix],[data-svconv],[data-cbpage="proto"]');
 }
 function path(b){
  var d=b.dataset,cv=d.svconv,tk=d.cbtix,id=d.jbc;
  return cv?chrScenePath("conversation",cv):id?chrScenePath("card",id):/^T-\d{3,}$/.test(tk||"")?chrScenePath("ticket",tk):d.cbpage==="proto"&&cbGlob("proto")?chrScenePath("global","proto"):null;
 }
 function open(b){
  var p=path(b);
  if(!p)return false;
  chmenu(mrow('data-dqnewwindow="'+imesc(p)+'"',IC.plus,imesc(t("app.newWindow"))),b,{k:"newWindow",gap:8});
  return true;
 }
 function stop(){if(hold){clearTimeout(hold.timer);hold=null}}
 addEventListener("contextmenu",function(e){var b=target(e);if(b&&open(b)){stop();e.preventDefault();e.stopImmediatePropagation()}},true);
 addEventListener("pointerdown",function(e){stop();ate=null;var b=target(e);if(!b||!e.isPrimary||e.pointerType==="mouse"||e.button!==0)return;
  if(window.NWEB_NATIVE.caps.windowScenes.canDrag){var p=path(b);if(p)Promise.resolve(NWEB_NATIVE_CALL("window.dragTarget",{path:p,x:e.clientX,y:e.clientY})).catch(noop)}
  hold={x:e.clientX,y:e.clientY,timer:setTimeout(function(){stop();if(b.isConnected&&open(b))ate=b},550)}},true);
 addEventListener("pointermove",function(e){if(hold&&Math.hypot(e.clientX-hold.x,e.clientY-hold.y)>10)stop()},true);
 ["scroll","pointerup","pointercancel"].forEach(function(k){addEventListener(k,stop,true)});
 addEventListener("click",function(e){
  var b=e.target.closest&&e.target.closest("[data-dqnewwindow]");
  if(b){e.preventDefault();e.stopImmediatePropagation();chmenu(null);
   NWEB_NATIVE_CALL("window.open",{path:b.dataset.dqnewwindow}).catch(function(){toast(t("app.newWindowUnavailable"))});return}
  if(ate&&ate.contains(e.target)){ate=null;e.preventDefault();e.stopImmediatePropagation()}
 },true);
})();
/*{{LEGACY:s08}}*/
/* the page header names what the board shows: all projects, or the project picked (it used to keep the conversation's own name, e.g. NWEB, on the all-projects board) */
function cbHead(){if(!cbProj())return;var g=cbGlob(CB.page),p=!g&&CB.pj!=="all"&&cbPj(CB.pj),x=g?g.name():p?p.name:CB.pj==="all"?t("cb.pj.all"):imname(imc(CH.cur));
 var ch=$("chat");if(ch)ch.classList.toggle("cbglob",!!g);var pi=document.querySelector("#cbProjectName .cbpji");if(pi){var ic=g?g.ic:IC.grid;if(pi._ic!==ic){pi._ic=ic;pi.innerHTML=ic}}
 [document.querySelector("#imhd b"),$("cbProjectNameT")].forEach(function(b){if(b&&b.textContent!==x)b.textContent=x});
 var pb=$("cbProjectName"),dt=$("cbProjectDot");if(pb)pb.setAttribute("aria-label",t("cb.pj.switch",{name:x}));if(dt){dt.hidden=!p;dt.style.background=p&&p.color||""}
 var cb=$("cbPageBtn"),cn=(cbPages().find(function(x){return x.k===CB.page})||{name:g?g.name():""}).name;
 if(cb){var n=fdnCount();cb.setAttribute("aria-label",t("cb.page.switch",{name:cn})+(n?" · "+t("fd.n.count",{n:n}):""));var ct=$("cbPageT");if(ct.textContent!==cn)ct.textContent=cn;
  if(n){var count=n>99?"99+":String(n);if(cb.dataset.n!==count)cb.dataset.n=count}else if(cb.dataset.n!==undefined)delete cb.dataset.n}
 cfPmPaint()}
/* ---- the chat list: an entry above the two blocks while cards are waiting; ?cb=1 opens the project ---- */
function cbEntry(){var bn=$("imbn"),e=$("cbent");if(!bn)return;var ks=cbOn()&&pjCan()&&!CH.flt&&!R.classList.contains("sel")?Object.keys(CH.cv).filter(function(k){var v=CH.cv[k];return pjIs(v)&&v.id&&v.work&&pjCounts(v).waiting>0}):[];
 if(!ks.length){if(e)e.remove();return}
 var h=ks.map(function(k){var v=CH.cv[k],n=pjCounts(v).waiting;return'<button class="cbent1 press'+(k===CH.cur&&CH.mode!=="n"?" on":"")+'" data-cbent="'+imesc(k)+'"><i class="cbn">'+(n>99?"99+":n)+"</i><span><b>"+imesc(t("cb.ent",{n:n}))+"</b><small>"+t("cb.ent.sub")+"</small></span>"+CBI.right+"</button>"}).join("");
 if(!e){e=document.createElement("div");e.id="cbent";e.className="cbent";bn.parentNode.insertBefore(e,bn.nextSibling)}if(e._h!==h){e._h=h;e.innerHTML=h}}
var CBGO=new URLSearchParams(location.search).get("cb")==="1";
var cb0rows=imPaintRows;imPaintRows=function(){var r=cb0rows.apply(this,arguments);cbEntry();if($("cbC")&&CB.k===CH.cur&&cbProj()){cbPaintChat();svRefreshMarks();svSide();chrSoon();glassUp()}
 if(CBDL)cbDlTry();
 if(CBGO&&!CB.went&&cbOn()&&CH.loaded&&pjCan()){var k0=cbDlConv();if(k0){CB.went=1;setTimeout(function(){if(S.g===3&&!pjIs(imc(CH.cur))){CB.want="all";imopen(k0)}},0)}}return r};
function cbChanged(cid){var v=imc(cid);if(v&&pjIs(v)){v.work=cbdWork(cid);imPaintRowsSoon()}if(CH.cur!==cid||!$("cbB"))return;
 var ni=CBD.of(cid).ideas.filter(function(x){return x.fresh})[0];if(ni){delete ni.fresh;cbHi(ni.id);CB.flash={text:t("cb.fl.idea"),chat:1};clearTimeout(CB.ft);CB.ft=setTimeout(function(){CB.flash=null;cbPaintFlash()},8000)}
 var nw=CBD.of(cid).tickets.filter(function(x){return x.fresh})[0];if(nw){var mk=nw.fresh===2;delete nw.fresh;cbHi(nw.id);var np=cbPj(nw.p);CB.flash=mk?{text:t("cb.fl.made",{id:nw.id,name:np?np.name:"",col:t("cb.tg.run")})}:{text:t("cb.fl.intake",{id:nw.id,col:t("cb.tg."+(nw.g==="queue"?"run":nw.g))}),chat:1};clearTimeout(CB.ft);CB.ft=setTimeout(function(){CB.flash=null;cbPaintFlash()},8000)}cbPaint()}
/* ---- opening / closing the window. Browser back closes it (one history entry while it is open); focus goes in and comes back ---- */
function cbOpen(id,keepUnread){var was=CB.det,tk=cbTix(id);CB.det=id;cbSnSee(tk);CB.pmReply=!!(tk&&tk.newLines);CB.newm={};var tid=id==="proj"?null:id.indexOf("idea:")===0?"-":id;cbMsgsOf(tid).forEach(function(m){if(m.unread)CB.newm[m.id]=1});
 if(!was){CB.ret=id;if(!CB.hist){try{history.pushState({cb:1},"");CB.hist=1}catch(_){}}}if(CB.flash&&!CB.flash.keep){CB.flash=null;clearTimeout(CB.ft)}
 if(keepUnread||!CBD.read(CH.cur,null,tid))cbPaint();var W=$("cbW");if(W&&was)W.dataset.det="";cbPaintWin();var v=$("cbwv");if(v)v.scrollTop=0;var x=$("cbwx");x&&x.focus({preventScroll:true})}
function cbClose(pop){if(!CB.det)return;if(cbRecOwn()&&CB.vw.draft)cbCancelDraftRec(CB.vw.draft);CB.det=null;if(CB.hist){CB.hist=0;if(!pop)try{history.back()}catch(_){}}cbPaint();
 if(fdResultHold){var saved=fdResultHold;fdResultHold=null;$("ov").appendChild(saved.root);fdResultUpdates();$("fdResultBody").scrollTop=saved.y;saved.b.focus({preventScroll:true});return}
 if(cbReportHold){var h=cbReportHold;cbReportHold=null;$("ov").appendChild(h.root);$("reportScroll").scrollTop=h.y;h.b.focus({preventScroll:true});return}
 var r=CB.ret&&document.querySelector('#cbB [data-cbtix="'+CB.ret+'"]');if(r&&r.offsetParent)r.focus({preventScroll:true})}
addEventListener("popstate",function(e){if(CB.det&&CB.hist&&!(e.state&&e.state.cb)){CB.hist=0;cbClose(true)}});
function cbAnswer(id,ok){var s=cbS(),c=CBD.cd(s,id),D=cbDraft(id);if(!c||c.ans)return;var m=c.reply&&c.reply.mode||"pass",tx;
 if(m==="choice"){var o=c.reply.opts.filter(function(x){return x.k===D.pick})[0];if(!o)return;tx=o.t}
 else if(m==="multi")tx=cbPickSummary(c,cbSelections(c).picks||{});
 else tx=t(m==="done"?"cb.r.done":m==="close"?"cb.r.close":c.kind==="dev"?"cb.r.approve":"cb.r.pass");
 if(!tx)return;CB.last=id;delete CB.draft[id];dqdSoon();if(ok){CB.det=null;var hadHist=CB.hist;CB.hist=0;if(hadHist)try{history.back()}catch(_){}}
 CBD.reply(CH.cur,id,{ok:!!ok,text:tx});
 var tk=cbTix(c.ticket),P=CBD.pend(s).sort(function(a,b){return a.at-b.at});cbHi(tk.id);
 cbFlash({text:t(tk.g==="wait"?"cb.fl.stay":"cb.fl.replied",{x:tx,title:tk.title,col:t("cb.tg."+(tk.g==="queue"?"run":tk.g))}),next:P[0]?P[0].ticket:null,left:P.length});cbPaint();window.dqTone&&dqTone()}
var cb0send=imsend;imsend=function(k,b,file){
 var q=CB.q;
 if(!API.live&&b&&!b._wr&&cbOn()&&pjIs(imc(k))&&q&&q.k===k&&b.kind==="text"&&!b._cbq){
  b.text=t("cb.q.msg",{ref:q.ref,text:b.text});b._cbq=1;CB.q=null
 }
 return cb0send(k,b,file)
};
function cbChat(on){if(on&&natChatOn()){natChatOpen();return}CB.chat=on;cbPaint();if(on)setTimeout(imChatShow,0);window.dqTone&&dqTone()}
addEventListener("change",function(e){var tg=e.target;if(!tg||!tg.dataset||!tg.dataset.cbupin||!cbOn())return;cbUpPick(tg.dataset.cbupin,tg.files);tg.value=""},true);
/* ---- clicks (window capture, like b64) ---- */
addEventListener("click",function(e){var tg=e.target;if(!tg.closest||!cbOn())return;var eat=function(){e.preventDefault();e.stopPropagation()};
 var lk=tg.closest('a[href^="/~cb/"]');if(lk&&tg.closest("#imms")){eat();if(!cbProj())return;var x=lk.getAttribute("href").slice(5),cc=/^T-/.test(x)?null:CBD.cd(cbS(),x),tid=cc?cc.ticket:x;if(CB.chat&&!cbSplitOk())CB.chat=false;cbOpen(tid);return}
 var rf=tg.closest(".imref");if(rf&&tg.closest("#imms")){eat();if(!cbProj())return;var rt=imrefTarget(rf.dataset.imref);if(!rt)return;if(CB.chat&&!cbSplitOk())CB.chat=false;cbOpen(rt);return}
 if(tg.id==="cbS"){eat();cbClose();return}
 if(!SEGM.fire&&tg.closest("[data-segm]"))return;   /* an option capsule (segm) opens its menu itself; its pick comes back here as a click carrying the item's data-* */
 if(tg.closest(".dq-scope-row,.dq-vs-wrap"))return;   /* T-314: Kit scope chips / view switch handle their own clicks (onChange) */
 if(tg.closest(".dqr-host"))return;   /* T-156 第三期：设计文档生成的页由 DQRender 自己接点按（行的 tap、放回钮的 do）；这里吞掉就点不开、放不回 */
 var b=tg.closest("button,a,[role=button]");if(!b)return;var d=b.dataset||{};
 if(b.closest(".dqb.danger"))return;   /* T-293 ⑥：动态按钮的「点两下才算」由素材库按钮自己管，这里不吃它的点击 */
 if(d.cbent){eat();CB.want="all";if(CH.cur!==d.cbent||CH.mode==="n")imopen(d.cbent);else if($("cbB")){CB.want=null;if(CB.det)cbClose();CB.chat=false;CB.pj="all";CB.col="wait";cbPaint()}return}
 if(d.cbpjset!=null&&tg.closest("#chm")){eat();chmenu();cbSelectProject(d.cbpjset);cbPaint();var pb=$("cbpjb")||$("cbProjectName");pb&&pb.focus({preventScroll:true});return}
 if(b.id==="cbProjectName"){eat();cbPjMenu(b);return}
 if(d.cbpage!=null&&tg.closest("#chm")){eat();chmenu();cbPageGo(d.cbpage);return}
 if(b.id==="cbPageBtn"){eat();cbPageMenu(b);return}
 if(b.id==="cbProjectsBack"||b.id==="cbProjectsClose"){eat();cbShowProjects(b.id==="cbProjectsBack");return}
 if(d.cbfeedopen){eat();if(tg.closest("#chm"))chmenu();cbFeedOpen();return}
 if(d.cbglob&&cbGlob(d.cbglob)){eat();if(tg.closest("#chm"))chmenu();if(CB.page!==d.cbglob)cbPageGo(d.cbglob);return}
 if(d.cbproject!=null&&b.closest("#cbProjects")){
  eat();cbSelectProject(d.cbproject);
  if(CB.projectsOpen)cbShowProjects(false);else{CB.chat=false;cbPaint()}
  return
 }
 if(b.id==="cbbk"){eat();imback();return}
 if(tg.closest(".cbipn")){eat();cbIClick(tg,b,d,e);return}
 if(!tg.closest("#cbB,#cbT,#cbW,#cbF,#cbC"))return;
 if(tg.closest("#cbrec,[data-cbirec]")){eat();cbRecKeys(b,d);return}
 if(d.cbiimg!=null){eat();cbIView(d.cbof,d.cbiimg);return}
 if(d.cbimic!=null){eat();if(!e.detail)vlTap("cb",true,void 0,b);return}   /* keyboard / switch / screen reader (no pointer: detail 0) = hands-free; a press is handled on pointerdown */
 if(d.cbivx!=null){eat();cbINote(d.cbof,d.cbivx).voice=null;cbPaintWin();return}
 if(d.cbiox!=null){eat();delete CB.draft[d.cbof+"#~"+d.cbiox];dqdSoon();cbPaintWin();return}
 if(d.cbigo){eat();cbIGo(d.cbigo);return}
 if(b.id==="cbsyb"&&b.classList.contains("mic")){eat();vlTap("cb");return}
 if(d.cbcard&&b.tagName==="A"&&cbPlanNative(b,e))return;
 if((d.cbseen!=null||d.kitlink!=null||b.target==="_blank")&&b.tagName==="A"){e.stopPropagation();return}
 /* the chat's own rows in the talk (cfTalkH): play / show-hide transcript / transcribe are the chat's handlers; photo viewer, downloads and the kit's player are handled by their own listeners */
 if(tg.closest("#cbW .cftalk")){if(d.impl){eat();implay(d.impl);return}if(d.imtg){eat();imtx(d.imtg);cbPaintWin();return}if(d.imtxr){eat();imtxr(d.imtxr);cbPaintWin();return}if(d.bamedia||b.matches("a.dq-chat-file,.dq-chat-voice>button"))return}
 eat();
 if(d.cbcopy){copyText(d.cbcopy);return}
 if(d.fdnjump){fdnJump(d.fdnjump,true);return}
 if(d.fdno!=null){fdnGo(d.fdno);return}
 if(d.cbfo!=null){fdGo(d.cbfo);return}
 if(d.cbfpj!=null){fdProject(d.cbfpj);fdLoad();cbPaint();return}
 if(d.cbfmore){fdLoad(true);return}
 if(d.cbfretry){FEED.err=0;fdLoad();cbPaint();return}
 if(e.detail&&svEat===b){svEat=null;return}
 if(b.id==="cbTalk"){svOpen(svOwner(cbTix(CB.det)));return}
 if(b.id==="cbcb"){if(svCb())return;cbChat(!CB.chat);return}
 if(b.id==="cbwx"){cbClose();return}
 if(d.cbpjm){if(svPill(b))return;cbPjMenu(b);return}
 if(d.cbmake){var mt=CBD.ideaMake(CH.cur,d.cbmake);if(mt){CB.col="run";cbClose()}return}
 if(d.cbpark){CBD.ideaSet(CH.cur,d.cbpark,"park");cbClose();return}
 if(d.cbdrop){if(CB.dropc!==d.cbdrop){CB.dropc=d.cbdrop;cbPaintWin();var sd=$("cbsured");sd&&sd.focus({preventScroll:true});return}CB.dropc=null;if(cfOn()){cfIdeaAct(d.cbdrop,"drop");return}CBD.ideaSet(CH.cur,d.cbdrop,"drop");cbClose();cbFlash({text:t("cb.fl.dropped")});return}
 if(d.cbdropx){CB.dropc=null;cbPaintWin();return}
 if(d.cbcol){cbGoCol(d.cbcol,true);return}
 if(d.cbfold){CB.fold[d.cbfold]=!CB.fold[d.cbfold];cbPaint();return}
 if(d.cbimg!=null){var cbg=e.target.closest(".cbimgs"),cbr=cbg&&cbg.dataset.cboff!=null&&cbg.closest(".cbwv"),cbl=cbg?[].map.call(cbr?[].slice.call(cbr.querySelectorAll(".cbimgs[data-cboff] [data-cbimg]")).sort(function(x,y){return x.dataset.cbimg-y.dataset.cbimg}):cbg.querySelectorAll("[data-cbimg]"),function(b){return{u:b.dataset.cbu,c:b.dataset.cbcap||""}}):[];cbLb(cbl,+d.cbimg);return}
 if(d.cbexp){CB.exp[d.cbexp]=!CB.exp[d.cbexp];cbPaintWin();return}
 if(d.cbkfold){var fc=cbFoldCalc(),fg=d.cbkfold,cf=cbCfLoad();if(fc.set[fg]){cf[fg]=false;var cs=cbCols();   /* no room for one more open column: fold the others (leftmost first) until the board fits again, never the one just opened */
  for(var ci=0;ci<cs.length&&cbFoldCalc().md==="one";ci++)if(cs[ci]!==fg&&cf[cs[ci]]!==true)cf[cs[ci]]=true}else if(cbCols().length-Object.keys(fc.set).length>1)cf[fg]=true;else return;cbCfSave();cbPaint();return}

 if(d.cboptimg!=null){var preview=cbCardOf(CB.det,null,true);if(preview&&preview.see)cbLb(preview.see.imgs,+d.cboptimg);return}
 if(d.cbck!=null){cfCheck(d.cbof,d.cbck);return}
 if(d.cbpick!=null){cbDraft(d.cbof).pick=d.cbpick;cbPaintWin();return}
 if(d.cbaw){cbAwSet(d);cbPaintWin();return}
 if(d.cbfix){var fd=cbDraft(d.cbfix);fd.fix=!fd.fix;dqdSoon();cbPaintWin();var fs=$("cbsy");if(fd.fix&&fs){fs.focus({preventScroll:true});cbJump("reply")}return}
 if(d.cbfixx){cbDraft(d.cbfixx).fix=false;dqdSoon();cbPaintWin();var fs2=$("cbsy");if(fs2)fs2.focus({preventScroll:true});return}
 if(d.cbupx!=null){var UD=cbDraft(d.cbof);UD.files&&UD.files.splice(+d.cbupx,1);cbPaintWin();return}
 if(d.cbupgo){cfUpload(d.cbupgo);return}
 if(d.cbjump){cbJump(d.cbjump,true);return}
 if(d.cbrethink){cfRethink(d.cbrethink);return}
 if(d.cbok){var hc=CBD.cd(cbS(),d.cbok);if(hc)cbSubmitChoice(hc,!!d.cbsure);return}
 if(d.cbconfx){cbDraft(d.cbconfx).conf=false;cbPaintWin();return}
 if(d.cbsay){cbSay(d.cbsay);return}
 if(d.cbflx){cbFlash(null);return}
 if(d.cbchat){cbFlash(null);cbChat(true);return}
 if(d.cbtix){cbOpen(d.cbtix);return}},true);
addEventListener("toggle",function(e){var el=e.target;if(el.isConnected&&el.dataset&&el.dataset.cbdetails)CB.exp[el.dataset.cbdetails]=el.open},true);
addEventListener("input",function(e){if(e.target.id==="cbsy")cbSyBtn()},true);
addEventListener("keydown",function(e){var tg=e.target;if(S.g!==3||!$("cbB")||!tg.closest)return;
 if(e.key==="Escape"&&$("cblb")){e.preventDefault();e.stopPropagation();cbLbOff();return}
 if(e.key==="Escape"&&CB.det){e.preventDefault();e.stopPropagation();cbClose();return}
 if(e.key==="Escape"&&CB.projectsOpen&&tg.closest("#cbProjects")){e.preventDefault();e.stopPropagation();cbShowProjects(false);return}
 if(!tg.closest("#cbB,#cbT,#cbW,#cbF"))return;
 if(tg.id==="cbsy"&&e.key==="Enter"&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){e.preventDefault();cbSay(CB.det);return}
 if((e.key==="Enter"||e.key===" ")&&tg.matches("[role=button]")){e.preventDefault();tg.click();return}
 if(e.key==="Tab"&&CB.det&&tg.closest("#cbW")){var L=[].filter.call($("cbW").querySelectorAll("button,a[href],textarea,[tabindex='0']"),function(x){return!x.disabled&&x.offsetParent}),i=L.indexOf(tg);if(e.shiftKey&&i<=0){e.preventDefault();L[L.length-1].focus()}else if(!e.shiftKey&&i===L.length-1){e.preventDefault();L[0].focus()}return}
 if((e.key==="ArrowRight"||e.key==="ArrowLeft"||R.classList.contains("dqcb")&&(e.key==="ArrowDown"||e.key==="ArrowUp"))&&tg.matches("[role=tab]")){var T=[].slice.call(document.querySelectorAll("#cbT [role=tab]")),j=T.indexOf(tg),n=T[(j+(e.key==="ArrowRight"||e.key==="ArrowDown"?1:T.length-1))%T.length];if(n){e.preventDefault();n.click();n.focus()}}},true);
/*{{LEGACY:s09}}*/
addEventListener("dqresize",function(){clearTimeout(CB.rz);CB.rz=setTimeout(function(){if(S.g!==3||!$("cbB")||CB.k!==CH.cur)return;if(cbFw()!==$("chat").classList.contains("cbfw"))imDraw();else cbPaint();taGrow($("cbsy"))},320)});
/* b36 gestures: with the window open a right swipe closes it (same as back) */
var cb0gs=gsFind;gsFind=function(t0,dir,x0){if($("cbW")&&CB.det&&dir==="r"&&t0.closest&&t0.closest("#cbW")&&!gsOwnX(t0,dir)){var b=$("cbwx");if(b)return{btn:b,el:$("cbW"),k:"p"}}return cb0gs(t0,dir,x0)};

/* ---- voice in the window (产品决定: the board is used on the phone, mostly by voice). The thread's input bar has its hold-to-talk key on the
   board; with a window open that bar is inert under it, so the window's own "say something" row has the same key: empty = hold to talk,
   text = send. It records with the chat's recorder (CH.rec, same limits, same preview: discard / listen / + more / send); the recording UI is
   drawn in the window (#cbrec) instead of the bar, and the voice message carries the window's object as context like a typed line
   (live: collabRef card / ticket / idea through b91's imsend; demo: a note on the ticket or idea, "transcribing…"). ---- */
function cbSyBtnH(id,sv){var go=!!String(sv||"").trim(),off=id==="idea:+"&&(CFL.transcribing||CFL.newBusy);return'<button class="imsend press'+(go?" go":" mic")+'" id="cbsyb" data-cbsay="'+imesc(id)+'" aria-label="'+t(go?"cb.r.send":"chat.rec.holdToTalk")+'"'+(off?" disabled":"")+'>'+(kitInputGlyph(go))+"</button>"}
function cbSyBtn(){var b=$("cbsyb"),ta=$("cbsy");taGrow(ta);if(!b||!ta)return;var go=!!ta.value.trim();if(b.classList.contains("mic")!==go)return;b.classList.toggle("mic",!go);b.classList.toggle("go",go);b.disabled=CB.det==="idea:+"&&!!(CFL.transcribing||CFL.newBusy);b.innerHTML=kitInputGlyph(go);b.setAttribute("aria-label",t(go?"cb.r.send":"chat.rec.holdToTalk"))}
function cbRecOwn(){var Rc=CH.rec,w=CB.vw;return!!(Rc&&w&&Rc.k===w.k&&CB.det&&CB.det===w.det)}
function cbRecDown(e,b){if(!b||e.button>0||!CB.det)return;e.preventDefault();try{b.setPointerCapture(e.pointerId)}catch(_){}
 if(VL.h)return;if(CH.rec&&!(cbRecOwn()&&CB.vw.it===(b.dataset.cbimic==null?null:b.dataset.cbimic))&&vlBlocked(false))return;CB.vw=cbVw(b);CH.hold=true;vlBegin(e,"cb");
 if(!CH.mic){var md=navigator.mediaDevices;if(!md||!md.getUserMedia||!window.MediaRecorder){imsim();if(!API.live)imrecStart("hold");return}
  CH.mic="asking";md.getUserMedia({audio:true}).then(function(st){st.getTracks().forEach(function(t0){t0.stop()});CH.mic="ok";vlGranted()},function(){imsim();if(CH.hold&&!API.live)imrecStart("hold")});return}
 if(CH.mic==="asking")return;if(CH.mic==="sim"&&API.live){toast(t("chat.rec.noMic"));return}imrecStart("hold")}
document.addEventListener("pointerdown",function(e){var b=e.target.closest&&e.target.closest("#cbsyb.mic,[data-cbimic]:not(:disabled)");if(!b||S.g!==3||!cbOn())return;e.stopPropagation();cbRecDown(e,b)},true);
/* the chat draws the recorder into #imir; while the window owns the recording it is drawn into #cbrec (ids swapped for that one call) */
function cbRecClear(keep){[].forEach.call(document.querySelectorAll("#cbrec,[data-cbirec]"),function(g){if(g!==keep&&(g.firstChild||g.classList.contains("on"))){g.innerHTML="";g.classList.remove("on")}})}
var cb0pin=imPaintIn;imPaintIn=function(){var Rc=CH.rec;if(!cbRecOwn()){if(CB.vw&&!Rc)CB.vw=null;cbRecClear();var r0=cb0pin.apply(this,arguments);if(!Rc&&CB.det)cfVoiceOpen(CB.det);return r0}   /* recorder emptied (sent / deleted): bring back the next held recording */
 var bar=$("imir"),box=cbRecEl(),oid=box&&box.id;cbRecClear(box);if(box&&bar){bar.id="imir-cbhold";box.id="imir";try{cb0pin.apply(this,arguments)}finally{if(oid)box.id=oid;else box.removeAttribute("id");bar.id="imir"}box.classList.add("on")}
 CH.rec=null;try{return cb0pin.apply(this,arguments)}finally{CH.rec=Rc}};
/* the keys of the recorder strip drawn over a card's input bar (the card's own, or an item's) */
function cbRecKeys(b,d){if(b.id==="imrx")vlDrop(b);else if(b.id==="imrs"){if(!vlEat()&&!baSendRecorded("cb"))cbRecSend()}else if(b.id==="imrapp"){if(CH.pl&&CH.pl.mid==="recp")imstop();imrecStart("app")}else if(b.id==="imstop"){if(CH.rec&&CH.rec.ph==="app")imrecPause()}else if(d.impl)implay(d.impl)}
function cbRecPaint(){if(cbRecOwn())imPaintIn();else cbRecClear()}
function cbRecSend(){var Rc=CH.rec;if(!cbRecOwn())return;var det=CB.det,w=CB.vw,draft=w.draft,sec=Math.max(1,Math.round(Rc.acc||imrdur()||1));
 if(w.it!=null){CB.vw=null;imrecSend(function(blob){cbIVoice(w.cid,w.it,blob,sec)});cbRecClear();return}   /* T-136: the recording stays on that item */
 if(draft){CB.vw=null;imrecSend(function(blob){cbTranscribeDraft(draft,det,blob)});return}
 if(!cfOn()){CB.vw=null;cbVoiceSaid(det,sec);imrecSend();cbRecClear();return}
 var k=baConv("cbsy",det),ref=cbMessageRef("cbsy",det);if(!k||!ref)return;
 imensure(k).then(function(){if(CH.rec!==Rc||CB.vw!==w||!cbRecOwn())return;CB.vw=null;cbVoiceSaid(det,sec,ref);Rc.cardRef=ref;Rc.k=k;Rc.cardTicket=det;imrecSend();cbRecClear()},function(e){toast(errText(e))})}
/* where the voice line shows up in the window (demo: in memory; b91 wraps it: collabRef on the message + a local "transcribing" line) */
function cbVoiceSaid(det,sec){var x=t("cb.voice.said",{d:fmt(sec)});if(det.indexOf("idea:")===0){CBD.ideaSay(CH.cur,det.slice(5),x);return}var tk=cbTix(det);if(!tk)return;
 CBD.note(CH.cur,tk.id,x);var n=(tk.notes||[])[tk.notes.length-1];if(n){n.rc=t("cb.voice.stt");if(CB.det===det)cbPaintWin();later0(function(){n.rc=t("cb.rc.seen");if(CB.det===det)cbWinBg()})}toast(t("cb.said"))}
function later0(fn){setTimeout(fn,2600)}
/* ---- straight to a card from a notification (public collaboration contract 变更 11-18 10:37 item 2; backend COLLAB-BE-DELIVERY「前端深链」):
   ?collab=card&card=C-…&ticket=T-…  -> the board of the PM conversation with that ticket's window open (its waiting card on top);
                                        the card gone / taken back / no access -> one sentence, stay on the board ("waiting for you")
   ?collab=cards                     -> the board on "waiting for you" (several cards in one notification)
   Read once when the page loads and taken out of the address at once (the router keeps location.search). The native shell's warm start calls
   window.NWEB_PUSH_ROUTE(path) (native push contract 3.4 / 3.5): the page moves there without reloading. Demo: same parameters with the demo
   ids (card=c-014&ticket=T-014), so it can be seen on Proto. b91 supplies the live parts (board data, the home PM conversation, O3). ---- */
function cbDlRead(search,strip){var q=new URLSearchParams(search||""),m=q.get("collab");if(m!=="card"&&m!=="cards"&&m!=="voice"&&m!=="design")return null;
 var o={m:m,card:String(q.get("card")||"").slice(0,40),ticket:String(q.get("ticket")||"").slice(0,40),t0:Date.now()};
 if(m==="voice"){o.entry=q.get("entry");q.delete("entry")}
 if(strip){["collab","card","ticket"].forEach(function(k){q.delete(k)});var x=q.toString();try{history.replaceState(history.state,"",location.pathname+(x?"?"+x:"")+location.hash)}catch(_){}}return o}
var CBDL=cbDlRead(location.search,true);
function cbDlConv(){return Object.keys(CH.cv).filter(function(k){return pjIs(CH.cv[k])&&CH.cv[k].id&&k!==CFL.sv&&!(typeof rvIs==="function"&&rvIs(k))&&!(typeof advIs==="function"&&advIs(k))})[0]||null}
function cbDlReady(){return cbOn()&&CH.loaded&&pjCan()}
function cbDlTry(){var o=CBDL;if(!o||o.busy)return;clearTimeout(CB.dlt);if(Date.now()-o.t0>45000){CBDL=null;return}
 if(!meU()||!cbDlReady()){CB.dlt=setTimeout(cbDlTry,400);return}
 if(S.g!==3){rapply(["chat","list"]);draw();rsync();CB.dlt=setTimeout(cbDlTry,300);return}
 if(o.m==="design"){if(!CFS.loaded){CB.dlt=setTimeout(cbDlTry,300);return}CBDL=null;dzDeep(o.ticket);return}
 var k=cbDlConv();if(!k){CB.dlt=setTimeout(cbDlTry,400);return}
 if(o.m==="voice"&&CH.rec&&(CH.rec.k!==k||CB.vw)){CBDL=null;toast(t("chat.rec.draftElse",{name:imname(imc(CH.rec.k))}));return}
 if(CH.cur!==k||CB.k!==k||!$("cbB")){CB.want="all";if(CH.cur!==k)imopen(k);CB.dlt=setTimeout(cbDlTry,300);return}
 if(o.m==="voice"){CBDL=null;svOpen("pm");cbVoiceEntry(k,o.entry);return}
 CBDL=null;if(CB.det)cbClose();CB.chat=false;if(CB.pj!=="all"&&cbMulti())CB.pj="all";
 /* let the router write the conversation into the address first: the window's own history entry has to come after it (else closing the
    window would go back to the bare list) */
 rsync();o.busy=1;setTimeout(function(){if(o.m==="cards")cbDlBoard();else cbDlCard(o)},140)}
// A plain URL (including a remote push) cannot start capture. The shell must
// redeem its one-shot action, then we recheck the visible PM conversation.
async function cbVoiceEntry(k,entry){
 function here(){return !document.hidden&&S.g===3&&CH.cur===k&&cbDlConv()===k&&CB.chat&&!CB.det&&!CH.rec&&imc(k)&&imc(k).can.send}
 if(!entry||!API.live||!here()||typeof NWEB_NATIVE_CALL!=="function")return;
 try{var d=await NWEB_NATIVE_CALL("voice.entry",{conv:k,entry:entry});if(!here()||!d)return;
  if(d.state==="draft"){var bytes=Uint8Array.from(atob(d.audio),function(c){return c.charCodeAt(0)}),blob=new Blob([bytes],{type:"audio/mp4"}),url=URL.createObjectURL(blob);
   CH.rec={k:k,ph:"prev",lk:1,acc:d.ms/1000,lv:[],real:true,on:false,pend:false,ch:[],segs:[blob],bytes:blob.size,mime:blob.type,job:Promise.resolve(blob),url:url,pm:{id:"recp",mine:true,sender:{type:"user"},voice:{durationMs:d.ms,waveform:[],mime:blob.type,url:url},_p:0}};CH.mic="ok";imPaintIn();return}
  if(d.state!=="idle")return;
  if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia||!window.MediaRecorder){toast(t("chat.rec.noMic"));return}
  // imrecMic owns the one system permission request. Allocate the pending
  // recorder first so navigating away or cancelling while asked invalidates it.
  CH.mic="ok";CH.hold=false;imrecStart("app");if(CH.rec){CH.rec.lk=1;imPaintIn()}
 }catch(_){toast(t("chat.rec.noMic"))}}
/* T-156 第二期：?collab=design[&ticket=T-…] 直接进原型设计器（旧的独立外壳页 /nview/ 跳到这里，入口只留设计器一个）。
   带工单号＝那张工单的打磨对话（没有就开一条）；不带＝最近一条打磨对话；一条都没有就停在看板，说一句从哪进。 */
function dzDeep(tk){if(/^T-\d{3,}$/.test(tk||"")&&cbTix(tk)){advPolish(tk);return}
 var L=ADV.l.filter(function(a){return a.kind==="polish"&&a.state!=="archived"}),a=L[L.length-1];
 if(a){advGo(a.id);return}cbDlBoard();toast(t("cb.dl.design"))}
function cbDlBoard(k){CB.col="wait";cbPaint();cbGoCol("wait");if(k)toast(t("cb.dl."+k))}
function cbDlCard(o){var s=cbS(),c=CBD.cd(s,o.card),tk=c&&cbTix(c.ticket);
 if(!c||!tk||o.ticket&&tk.id!==o.ticket){cbDlBoard("gone");return}if(c.wd){cbDlBoard("wd");return}
 CB.col=tk.g==="queue"?"run":tk.g;cbOpen(tk.id);if(c.ans)toast(t("cb.dl.done"))}
var cb0route=window.NWEB_PUSH_ROUTE;
window.NWEB_PUSH_ROUTE=function(path){path=String(path||"");if(!/^\/(?![\/\\])/.test(path)||/[\s\\\u0000-\u001f]/.test(path)||path.length>500)return cb0route?cb0route(path):false;
 var u;try{u=new URL(path,location.origin)}catch(_){return false}if(u.origin!==location.origin)return false;
 var dl=cbDlRead(u.search,false),q=new URLSearchParams(u.search);if(dl&&dl.m==="voice")q.delete("entry");["collab","card","ticket"].forEach(function(k){q.delete(k)});var qs=q.toString();
 try{if(CFG.routing==="path")history.pushState(null,"",u.pathname+(qs?"?"+qs:"")+u.hash);else history.pushState(null,"",location.pathname+location.search+"#"+u.pathname)}catch(_){return false}
 if(dl)CBDL=dl;if(CB.det)cbClose(true);rapply(rread());draw();rsync();if(CBDL)cbDlTry();return true};
/* ================= b91 (lane CF1): the b90 board on real data (public collaboration contract §3.1 Owner endpoints, §3.3, §3.4 events) =================
   Switch: Proto / demo (!API.live) keeps the b90 demo store untouched. With a backend, GET /api/collab decides: enabled -> this layer feeds the
   b90 board; 404 (collab off, not the Owner) -> the b64 board as before. The b90 painter reads the demo-store shape (CBD / CBX), so this block
   keeps ONE live store in that shape (cfS) and converts on the way in (cfTk / cfCard / cfAns / cfMsg / cfIdea = the field table of public collaboration contract §6.4).
   Writes go to the endpoints (reply / read / ideas); every change comes back as collab.update and the board is fetched again (ETag).
   A reply takes effect at once and is in the PM's inbox at once (产品决定: no undo, no 15-second hold; public collaboration contract 变更).
   Said in the board's input bar, a window, or "Hand to PM as a Ticket" = the existing chat send with collabRef (O7), attached in imsend/imdeliver.
   Nothing in b90 is replaced in place: CBD methods, cbOn / cbAnswer / cbSay / cbOpen / cbIdeaCard / cbIdeaPage / cbLookX / cbPage / cbBoard /
   cbColBody / cbStepName / cbPaint and pjIs / imput / imsend / imdeliver / fxLine / chev / chsse.open are wrapped (each falls through when off). */
var CFL={lm:{},rv:null,on:false,st:"",home:null,etag:null,ld:null,again:0,pm:{listening:false,lastSeenAt:null,inboxPending:0},rc:{},sn:{},dc:{},ret:{},tm:0,pend:[],q:null,up:0};
Object.defineProperty(CFL,"nw",{get:function(){return(dqdGet("nw")||{}).v||""},set:function(v){dqdPut("nw",v)}});   /* T-165: the new idea's text is kept on this device */
CBMSGK.info=1;   /* 《消息》 (public collaboration contract §2.5 kind info) */
var CFCOL=["#5e5ce6","#ff9500","#30a46c","#0a84ff","#af52de","#ff2d55","#8e8e93"],CFSTEPS=CBD.FLOW.full.concat(["idea"]);
function cfOn(){return!!(API.live&&CFL.on)}
function cfMs(x){var n=x?Date.parse(x):0;return isFinite(n)?n:0}
function cfCid(p){return p+"-"+imuuid().replace(/[^A-Za-z0-9]/g,"").slice(0,24)}
/* fetch with the error body kept (409 carries the current card) and 304 as a result, not an error */
function cfReq(m,p,b,etag){var h={Accept:"application/json"},init={method:m,credentials:"same-origin",headers:h,cache:"no-store"};if(etag)h["If-None-Match"]=etag;
 if(b instanceof FormData)init.body=b;else if(b!==undefined){h["Content-Type"]="application/json";init.body=JSON.stringify(b)}
 return fetch(p,init).then(function(r){if(r.status===304)return{st:304,j:null,etag:etag};return r.text().then(function(tx){var j=null;try{j=tx?JSON.parse(tx):null}catch(_){}
   if(r.ok)return{st:r.status,j:j,etag:r.headers.get("etag")};var e=aerr(r.status,j&&j.error&&j.error.code||"http_"+r.status,+(r.headers.get("retry-after")||0));e.body=j&&j.error||{};throw e})},
  function(e){if(e&&e.code)throw e;throw aerr(0,"network")})}
/* ---- the live store (the demo-store shape b90 paints) ---- */
var CFS={demo:false,multi:true,live:true,loaded:false,self:"all",projects:[],ideas:[],tickets:[],cards:[],wd:[],msgs:[],looks:[],seen:{},v:1};
function cfSelf(cid){var p=CFS.projects.filter(function(x){return x.convUid&&String(x.convUid)===String(cid)})[0];return p?p.id:"all"}
function cfS(cid){CFS.self=cfSelf(cid===undefined?CH.cur:cid);return CFS}
function cfChan(k){return CBX.chan.filter(function(c){return c.k===k})[0]||null}
/* channel-relative entry {channel, query, hash} -> <channel base>/?<query>#<hash> (public collaboration contract §2.7); {url} as it is */
function cfLink(l){if(!l)return null;if(l.url)return{url:l.url};var c=cfChan(l.channel);if(!c||!c.base)return null;return{url:c.base.replace(/\/+$/,"")+"/"+(l.query?"?"+l.query:"")+(l.hash?"#"+String(l.hash).replace(/^#/,""):""),ch:l.channel}}
function cfOwn(o){o=o||[];return o.indexOf("owner")>=0?"owner":o.indexOf("pm")>=0&&o.indexOf("ops")>=0?"pmops":o[0]||"pm"}
function cfStepReg(k,name,owners){if(!CBSTEP[k])CBSTEP[k]=[cfOwn(owners),""];if(name&&CFSTEPS.indexOf(k)<0)CFL.sn[k]=name}
function cfTk(x,old){var ch={},R=x.reach||{};Object.keys(R).forEach(function(k){ch[k]=R[k]&&R[k].state==="partial"?2:1});
 var S=x.steps||[];S.forEach(function(s){cfStepReg(s.key,s.name,s.owners)});
 var t={id:x.id,p:x.project,title:x.title||"",type:x.type||"feature",g:x.column||x.state,step:x.step,flow:x.flow,fkeys:S.filter(function(s){return s.state!=="skipped"}).map(function(s){return s.key}),
  since:cfMs(x.stepSince),who:x.waitingOn&&x.waitingOn.who||"pm",whoNote:x.waitingOn&&x.waitingOn.note||null,blocked:x.blocked?1:0,dep:x.dependsOn&&x.dependsOn[0]||null,deps:x.dependsOn||[],ch:ch,reach:R,verification:x.verification,
  said:x.said||[],got:x.understanding||"",added:x.added||[],next:x.nextNote||"",closedAt:cfMs(x.closedAt),from:x.fromIdea?{idea:x.fromIdea,title:""}:null,rev:x.rev,planSubmitted:x.planSubmitted,lm:x.lastMessage||null,ua:cfMs(x.updatedAt),lc:cfMs(x.laneChangedAt),ln:x.lanes||null,ca:cfMs(x.createdAt),pri:x.priority||""};
 if(old){if(old.notes)t.notes=old.notes;if(old.talk)t.talk=old.talk;if(old.annotations)t.annotations=old.annotations;if(old._talkd)t._talkd=old._talkd;if(old.lanes)t.lanes=old.lanes;if(old.from&&t.from)t.from.title=old.from.title}return t}
function cfRcText(r){return r==="queued"?t(CFL.pm.listening?"cb.rc.queued":"cb.rc.left"):r==="seen"?t("cb.rc.seen"):r==="joined"?t("cb.rc.joined"):r==="handled"?t("cb.rc.handled"):r==="imported"?t("cb.rc.imported"):""}
function cfStepName(k){return CFSTEPS.indexOf(k)>=0?t("cb.s."+k):CFL.sn[k]||k}
function cfAns(c,a){var m=c.mode0,ok=a.decision==="pass"?true:a.decision==="rework"?false:!!a.ok,tx;if(!ok)tx=a.text||(m==="yesno"?cbPickSummary(c,a.picks||{}):"");
 else if(m==="yesno")tx=cbPickSummary(c,a.picks||{});
 else if(m==="choice"){var o=c.reply.opts.filter(function(y){return y.k===a.choice})[0];tx=o?o.t:String(a.choice||"")}
 else if(m==="upload")tx=(a.files||[]).map(function(f){return f.name}).join(", ");
 else tx=t(m==="done"?"cb.r.done":m==="close"?"cb.r.close":c.kind==="release"?"cb.r.pass":m==="approve"||c.kind==="dev"?"cb.r.approve":"cb.r.pass");
 var ap=a.applied||{},to=ap.to||{},fr=ap.from||{},say=to.column==="done"?t("cf.say.closed"):to.step&&to.step!==fr.step?t("cf.say.to",{x:cfStepName(to.step)}):"";
 /* an imported reply (answer.imported, public collaboration contract 变更 09:31 item 2 / 10:26) is marked as such and has no "handed to the PM" receipt */
 var rcp=a.imported?"imported":a.receipt;return{ok:ok,decision:a.decision,at:cfMs(a.at),text:tx,say:say,receipt:rcp,rc:cfRcText(rcp),imp:!!a.imported,files:a.files||[],picks:a.picks||null,notes:a.notes||null,annotations:a.annotations||[],q:a.source==="pm_final"&&a.heldText||"",originalLabel:a.label,from:a.from||null}}
function cfFileUrl(id){return id?"/api/collab/files/"+encodeURIComponent(id):""}   /* T-136: an item's / option's picture */
function cfCard(x){var rp=x.reply||{},m=rp.mode||"pass",see=x.see||{},tr=x.try||{};
 var c={id:x.id,ticket:x.ticket,kind:x.kind,at:cfMs(x.issuedAt),rev:x.rev,todo:x.todo||"",ifnot:x.ifNot||"",mode0:m,held:x.state==="held",hold:x.state==="held"&&x.hold?{text:x.hold.text||"",at:cfMs(x.hold.at),lb:x.hold.label||"fix"}:null,said:x.ownerSaid?{tx:x.ownerSaid.text||"",at:x.ownerSaid.at||"",rv:+x.ownerSaid.revisions||0}:null,wd:x.state==="withdrawn",wr:x.withdrawReason||"",wa:cfMs(x.withdrawnAt),p:x.project||null,
  waitsForOwner:x.waitsForOwner,noReply:x.noReply,
  see:{text:see.text||"",path:see.path||[],link:cfLink(see.link),label:see.label||null,report:see.report||null,imgs:(see.images||[]).map(function(i){return{u:"/api/collab/files/"+encodeURIComponent(i.fileId),c:i.caption||""}})},
  steps:(tr.steps||[]).map(function(s){return{d:s["do"],e:s.expect,img:s.image&&s.image.fileId?{u:cfFileUrl(s.image.fileId),c:s.image.caption||""}:null,no:s.noShot||""}}),tryNone:tr.none||"",more:x.more||[],releaseLog:x.releaseLog||null,notVerified:x.notVerified||"",ro:x.state!=="pending",ck:(x.checklist||[]).map(function(i){return{id:i.id,n:i.n,tx:i.text,on:!!i.checked}}),
  reply:m==="yesno"?{mode:"multi",items:(rp.items||[]).map(function(i){return{key:i.key,q:i.q,rec:i.rec===true?1:i.rec===false?0:null,img:cfFileUrl(i.image)}})}
   :m==="choice"?{mode:"choice",opts:(rp.options||[]).map(function(o){return{k:o.key,t:o.title,sub:o.sub||"",rec:!!o.rec,img:cfFileUrl(o.image)}})}
   :m==="upload"?{mode:"upload",accept:rp.accept||[],max:rp.max||1,secret:!!rp.secret,label:rp.label||""}:{mode:m}};
 if(c.hold)Object.assign(c.hold,{intent:x.hold.intent,decision:x.hold.decision,picks:x.hold.picks,choice:x.hold.choice,notes:x.hold.notes});
 if(x.state==="answered"&&x.answer){c.ans=cfAns(c,x.answer);c.claim=x.claim}return c}
function cfMsg(x){return{id:x.id,kind:x.kind,ticket:x.ticket||null,p:x.project||null,at:cfMs(x.at),unread:x.unread?1:0,ra:cfMs(x.readAt),text:x.text||""}}
function cfIdeaM(x,old){return{id:x.id,p:x.project||null,title:x.title||"",said:(x.said&&x.said.length?x.said.join("\n"):x.text)||"",got:x.text||"",at:cfMs(x.createdAt),st:x.state,
  unread:+x.unread||0,receipt:x.receipt||null,tickets:x.tickets||[],parked:x.state==="asked"?1:0,chat:old?old.chat:[],sug:null,script:[]}}
function cfProjects(L){CFS.projects=(L||[]).filter(function(p){return!p.archived}).map(function(p,i){return{id:p.id,name:p.name,color:CFCOL[i%CFCOL.length],convUid:p.convUid||null}})}
function cfChans(L){if(!L||!L.length)return;CBX.chan=L.map(function(c){return{k:c.key,name:c.name,what:c.what||"",addr:(c.addr||[]).join(" · "),note:c.note||null,empty:c.empty||null,base:c.base||null}})}
function cfWf(w){if(!w)return;(w.steps||[]).forEach(function(s){cfStepReg(s.key,s.name,s.owners)})}
/* the board response (O2) -> the store. Detail-only things (older answered cards, lines, lanes) are kept from the last O3 of that ticket */
function cfApply(b){var S=CFS,old={},oi={},oc=cbmCards(S.cards),ol=S.loaded;S.tickets.forEach(function(x){old[x.id]=x});S.ideas.forEach(function(x){oi[x.id]=x});
 /* T-511: releaseOwnersStatus "unavailable" = the owner source failed: drop the old map and show no assignee; absent = old server, old rule; a missing key under "available" = genuinely unassigned */
 S.releaseOwnersStatus=b.releaseOwnersStatus==="available"||b.releaseOwnersStatus==="unavailable"?b.releaseOwnersStatus:null;
 S.releaseOwners=S.releaseOwnersStatus==="unavailable"?{}:b.releaseOwners||{};
 S.droppedTickets=(b.droppedTickets||[]).map(function(x){return cfTk(x,old[x.id])});
 S.tickets=(b.tickets||[]).map(function(x){var tk=old[x.id];return tk&&tk.rev>x.rev?tk:cfTk(x,tk)}).concat(S.droppedTickets);
 var C={},W={},M={};Object.keys(CFL.dc).forEach(function(tid){(CFL.dc[tid].cards||[]).forEach(function(x){if(x.state==="withdrawn")W[x.id]=x;else if(x.state==="answered")C[x.id]=x});   /* pending ones only from the board: gone from it = no longer pending */(CFL.dc[tid].messages||[]).forEach(function(x){M[x.id]=x})});
 (b.withdrawnCards||[]).forEach(function(x){W[x.id]=x;delete C[x.id]});
 (b.cards||[]).forEach(function(x){delete W[x.id];C[x.id]=x});
 S.tickets.forEach(function(tk){if(tk.lm&&!M[tk.lm.id])M[tk.lm.id]={id:tk.lm.id,kind:tk.lm.kind,ticket:tk.id,project:tk.p,text:tk.lm.text,at:tk.lm.at,unread:false}});
 (b.messages||[]).forEach(function(x){M[x.id]=x});
 var live={};S.tickets.forEach(function(x){live[x.id]=1});
 S.cards=Object.keys(C).map(function(k){return cfCard(C[k])}).filter(function(c){return live[c.ticket]});S.wd=Object.keys(W).map(function(k){return cfCard(W[k])});
 var U={};(b.messages||[]).forEach(function(x){U[x.id]=x.unread});
 S.msgs=Object.keys(M).map(function(k){var m=cfMsg(M[k]);if(U[k]===undefined&&!(b.messages||[]).some(function(y){return y.id===k}))m.unread=0;return m});
 S.looks=[];S.tickets.forEach(function(tk){Object.keys(tk.reach).forEach(function(ch){var r=tk.reach[ch];if(r&&r.state==="partial")S.looks.push({ch:ch,title:"",ticket:tk.id,lock:r.lock||"",card:null})})});
 if(b.pm)CFL.pm=Object.assign({},CFL.pm,b.pm);S.loaded=true;S.v++;cbmDiff(old,oc,ol);cfPaint()}
/* one card / ticket / idea from a write response */
function cfMerge(j){if(!j)return;var S=CFS;if(j.ticket){var i=S.tickets.map(function(x){return x.id}).indexOf(j.ticket.id),old=S.tickets[i];if(!old)S.tickets.unshift(cfTk(j.ticket));else if(old.rev<=j.ticket.rev)S.tickets[i]=cfTk(j.ticket,old)}
 if(j.card){var c=cfCard(j.card),k=S.cards.map(function(x){return x.id}).indexOf(c.id);if(c.wd){if(k>=0)S.cards.splice(k,1)}else if(k>=0)S.cards[k]=c;else S.cards.push(c)}S.v++}
function cfIdea(x){var S=CFS,i=S.ideas.map(function(y){return y.id}).indexOf(x.id);if(["raw","open","talking","asked","dropped"].indexOf(x.state)<0){if(i>=0)S.ideas.splice(i,1);return}
 S.droppedIdeas=(S.droppedIdeas||[]).filter(function(item){return item.id!==x.id});
 var n=cfIdeaM(x,S.ideas[i]);if(i>=0)S.ideas[i]=n;else S.ideas.unshift(n);if(x.state==="dropped")S.droppedIdeas.unshift(n);S.v++}
/* ---- T-073 board motion: flash, slide-in, FLIP, column move + step bar, catch-up replay ----
   Data comes from the board diff in cfApply (collab.update -> reload); cbPaint snapshots card rectangles before it redraws and cbmPlay animates the difference.
   A change while he is not looking (other page, tab hidden, a sheet or chat open) is kept as an entry in CBM.un: a dot on the card until seen (in view ~1 s or opened), replayed on return (latest 5, one by one). Kept in localStorage. */
var CBM={cur:null,un:[],sig:null,has:false,rp:0,hid:0,visAt:0,fl:{},en:{},gh:[],ld:0};
function cbmRM(){return matchMedia("(prefers-reduced-motion:reduce)").matches}
function cbmLoad(){if(CBM.ld)return;CBM.ld=1;try{var j=JSON.parse(localStorage.getItem("dq-cbm")||"null");if(j){CBM.sig=j.sig||{};CBM.has=true;CBM.un=j.un||[]}}catch(_){}}
function cbmSave(){try{localStorage.setItem("dq-cbm",JSON.stringify({sig:CBM.sig||{},un:CBM.un}))}catch(_){}}
function cbmCards(L){var m={};L.forEach(function(c){if(!c.ans)m[c.ticket]=(m[c.ticket]||"")+c.id+":"+(c.kind==="release"?1:c.rev)+";"});return m}   /* pending cards only: answered ones come and go with the detail cache */
function cbmCol(g){return g==="queue"?"run":g}
function cbmSig(tk,cd){return[tk.rev,tk.g,tk.step,tk.since,tk.title,cd[tk.id]||""].join("|")}
function cbmPresent(){var K=$("cbk");return document.visibilityState==="visible"&&!!K&&K.clientWidth>0&&!CB.det&&!CB.chat&&!CB.projectsOpen}
function cbmDiff(old,oc,had){cbmLoad();var S=CFS,cd=cbmCards(S.cards),sg={},R=[],now=Date.now();
 S.tickets.forEach(function(tk){if(tk.g==="dropped")return;var sig=cbmSig(tk,cd),o=old[tk.id],k=null,sf=null;sg[tk.id]=sig;
  if(had){if(!o||o.g==="dropped")k="new";else if(cbmSig(o,oc)!==sig){k=cbmCol(o.g)!==cbmCol(tk.g)?"move":o.step!==tk.step?"step":"touch";if(k!=="touch")sf=cbSegs(o).map(function(x){return x[1]})}}
  else if(CBM.has){var ps=(CBM.sig||{})[tk.id];if(ps===undefined)k="new";else if(ps!==sig)k="touch"}
  if(k)R.push({id:tk.id,k:k,sf:sf,s:tk.since||0})});
 R.sort(function(a,b){return a.s-b.s||(a.id<b.id?-1:1)});R.forEach(function(r,i){r.at=now+i;delete r.s});   /* oldest change first: that is the order they are replayed in */
 CBM.sig=sg;CBM.has=true;
 var away=!had||!cbmPresent()||(CBM.hid&&now-CBM.visAt<2500);
 if(away){if(!had)R=R.slice(-5);R.forEach(function(r){cbmAdd(r,false)})}else CBM.cur=(CBM.cur||[]).concat(R);cbmSave()}
function cbmAdd(r,played){var L=CBM.un,i=-1,rk={touch:0,step:1,move:2,"new":3};L.forEach(function(u,j){if(u.id===r.id)i=j});
 if(i>=0){var u=L.splice(i,1)[0];if(rk[r.k]>=rk[u.k])u.k=r.k;if(!u.sf)u.sf=r.sf;u.at=r.at;u.played=played&&u.played?1:0;u.dw=0;L.push(u)}
 else L.push({id:r.id,k:r.k,sf:r.sf,at:r.at,played:played?1:0});if(L.length>30)L.splice(0,L.length-30)}
function cbmSeen(id){var n=CBM.un.length;CBM.un=CBM.un.filter(function(u){return u.id!==id});if(CBM.un.length!==n){cbmSave();[].forEach.call(document.querySelectorAll(".cbmdot"),function(d){if(d.parentNode.dataset.cbtix===id){d.classList.add("out");setTimeout(function(){d.remove()},320)}})}}
/* rectangles */
function cbmClip(e){var K=$("cbk"),r=K.getBoundingClientRect(),s=e.closest(".cbkcs"),q=s?s.getBoundingClientRect():r;return{l:Math.max(r.left,q.left,0),t:Math.max(r.top,q.top,0),r:Math.min(r.right,q.right,innerWidth),b:Math.min(r.bottom,q.bottom,innerHeight)}}
function cbmVis(o,c,whole){var w=Math.min(o.l+o.w,c.r)-Math.max(o.l,c.l),h=Math.min(o.t+o.h,c.b)-Math.max(o.t,c.t);return w>8&&h>(whole?Math.min(o.h*.6,120):8)}
function cbmRect(e){var r=e.getBoundingClientRect();return{l:r.left,t:r.top,w:r.width,h:r.height}}
function cbmKeyOf(){var K=$("cbk");return K?[CB.pj,K.className,K.clientWidth,K.clientHeight].join("|"):""}
function cbmEls(){var m={};[].forEach.call(document.querySelectorAll("#cbk .cbk1[data-cbtix],#cbk .cbc1[data-cbtix]"),function(e){if(!m[e.dataset.cbtix])m[e.dataset.cbtix]=e});return m}
function cbmSnap(){var K=$("cbk");if(!K||!K.clientWidth||document.hidden)return null;var m={key:cbmKeyOf(),c:{}},E=cbmEls();Object.keys(E).forEach(function(id){var e=E[id],s=e.closest(".cbkc");if(CBRG.q&&s&&s.dataset.cbg==="run")return;m.c[id]={r:cbmRect(e),col:s?s.dataset.cbg:"",clip:cbmClip(e)}});return m}
/* pieces */
function cbmFlash(e,id,ago){if(!e)return;e.classList.remove("hi","cbm-fo");e.classList.remove("cbm-f");void e.offsetWidth;e.style.setProperty("--cbm-d",ago?-ago+"ms":"0s");e.classList.add("cbm-f");
 var rm=cbmRM();if(!ago)CBM.fl[id]=Date.now();var left=(rm?4000:1250)-(ago||0);
 setTimeout(function(){if(rm)e.classList.add("cbm-fo");setTimeout(function(){e.classList.remove("cbm-f","cbm-fo")},rm?900:0)},Math.max(0,left))}
function cbmSeg(bar,from,d){if(!bar||!from||cbmRM())return;var I=[].slice.call(bar.querySelectorAll("i")),to=I.map(function(i){return i.className});if(from.join()===to.join())return;
 I.forEach(function(i,j){if(from[j])i.className=from[j]});
 setTimeout(function(){I.forEach(function(i,j){if(i.className!==to[j]){i.className=to[j];i.animate([{transform:"scaleX(.15)",transformOrigin:"0 50%",filter:"brightness(1.6)"},{transform:"scaleX(1)",transformOrigin:"0 50%",filter:"brightness(1)"}],{duration:480,easing:"cubic-bezier(.2,.8,.2,1)"})}})},d)}
function cbmGone(w,done){w.remove();CBM.gh=CBM.gh.filter(function(x){return x!==w});var e=cbmEls()[w._id];if(e)e.style.visibility="";if(done)done()}
function cbmFly(e,id,o,n,sf,after,out){var K=$("cbk"),sec=e.closest(".cbkc"),W=document.createElement("div"),cl=e.cloneNode(true);cl.removeAttribute("data-cbtix");cl.removeAttribute("tabindex");cl.removeAttribute("role");cl.classList.remove("hi","cbm-f");[].forEach.call(cl.querySelectorAll(".cbmdot"),function(x){x.remove()});
 W.className=K.className+" cbm-gw";W.setAttribute("aria-hidden","true");W.style.cssText="left:"+o.l+"px;top:"+o.t+"px;width:"+n.w+"px";
 W.innerHTML='<section class="'+sec.className.replace(/\s*fold/,"")+'"><div class="cbkcs"></div></section>';W.firstChild.firstChild.appendChild(cl);$("chat").appendChild(W);W._id=id;CBM.gh.push(W);e.style.visibility="hidden";
 var tr=out&&out.nodeType&&out.getBoundingClientRect(),dx=tr?tr.left+tr.width/2-(o.l+o.w/2):n.l-o.l,dy=tr?tr.top+tr.height/2-(o.t+o.h/2):n.t-o.t,a=W.animate(tr?[{transform:"translate(0,0) scale(1)",opacity:1},{transform:"translate("+dx*.55+"px,"+dy*.55+"px) scale(.45)",opacity:.9,offset:.55},{transform:"translate("+dx+"px,"+dy+"px) scale(.06)",opacity:.25}]:out?[{transform:"translate(0,0)",opacity:1},{transform:"translate("+dx+"px,"+dy+"px) scale(.96)",opacity:0}]:[{transform:"translate(0,0) scale(1)"},{transform:"translate("+dx*.5+"px,"+dy*.5+"px) scale(1.035)",offset:.5},{transform:"translate("+dx+"px,"+dy+"px) scale(1)"}],{duration:tr?640:out?420:560,easing:"cubic-bezier(.3,.7,.2,1)",fill:"forwards"});
 cbmSeg(cl.querySelector(".cbsg"),sf,150);var fin=function(){cbmGone(W,after)};a.onfinish=fin;a.oncancel=fin}
function cbmBump(g,tab){var T=tab?$("cbt-"+g):document.querySelector('#cbk .cbkc[data-cbg="'+g+'"] .cbgn'),n=tab&&T&&T.querySelector(".cbn");if(!T)return;T.animate([{transform:"scale(1)"},{transform:"scale(1.14)"},{transform:"scale(1)"}],{duration:380,easing:"cubic-bezier(.3,1.4,.4,1)"});n&&n.animate([{transform:"scale(1)"},{transform:"scale(1.6)"},{transform:"scale(1)"}],{duration:380,easing:"cubic-bezier(.3,1.4,.4,1)"})}
function cbmEnter(e,dx,dy,id,ago){var a=e.animate([{opacity:0,transform:"translate("+dx+"px,"+dy+"px) scale(.96)"},{opacity:1,transform:"none"}],{duration:440,easing:"cubic-bezier(.2,.8,.2,1)"});if(ago)a.currentTime=ago;else if(id)CBM.en[id]={at:Date.now(),dx:dx,dy:dy}}
function cbmMove(e,o,n){e.style.zIndex=3;var a=e.animate([{transform:"translate("+(o.l-n.l)+"px,"+(o.t-n.t)+"px)"},{transform:"none"}],{duration:420,easing:"cubic-bezier(.2,.8,.2,1)"});a.onfinish=a.oncancel=function(){e.style.zIndex=""}}
function cbmDots(){var E=cbmEls();CBM.un.forEach(function(u){var e=E[u.id];if(e&&!e.querySelector(".cbmdot")){var i=document.createElement("i");i.className="cbmdot";i.dataset.keep="1";i.setAttribute("role","img");i.setAttribute("aria-label",t("cb.chg.dot"));e.appendChild(i)}})}
function cbmPlay(s){var cur=CBM.cur;CBM.cur=null;var K=$("cbk");
 if(!K||!K.clientWidth||!cbmPresent()){cur&&cur.forEach(function(r){cbmAdd(r,false)});cur&&cbmSave();cbmDots();return}
 var E=cbmEls(),rm=cbmRM(),now=Date.now(),C={},same=s&&s.key===cbmKeyOf();(cur||[]).forEach(function(r){if(!C[r.id])C[r.id]=r});CBM.gh.forEach(function(w){if(E[w._id])E[w._id].style.visibility="hidden"});
 Object.keys(E).forEach(function(id){var e=E[id],r=C[id],n=cbmRect(e),cl=cbmClip(e),vn=cbmVis(n,cl),o=same&&s.c[id],ago=CBM.fl[id]&&now-CBM.fl[id]<1200?now-CBM.fl[id]:0,fl=false,d=0;
  if(rm){if(r||ago)cbmFlash(e,id,ago);if(r&&!vn)cbmAdd(r,true);return}
  if(e.style.visibility==="hidden")return;   /* a flying copy is carrying this card */
  var en=CBM.en[id];if(en&&now-en.at<430){cbmEnter(e,en.dx,en.dy,id,now-en.at);if(ago)cbmFlash(e,id,ago);return}
  if(!o){if(r&&r.k==="new"&&vn){cbmEnter(e,0,-16,id);d=360;fl=true}}
  else{var vo=cbmVis(o.r,o.clip),mv=Math.abs(o.r.t-n.t)>2||Math.abs(o.r.l-n.l)>2;
   if(o.col!==(e.closest(".cbkc")||{dataset:{}}).dataset.cbg){if(vo&&vn){cbmFly(e,id,o.r,n,r&&r.sf,function(){cbmFlash(cbmEls()[id],id)});return}if(vn){cbmEnter(e,o.r.l<n.l?-30:30,0,id);cbmSeg(e.querySelector(".cbsg"),r&&r.sf,200);d=420;fl=true}else if(vo){if(r)cbmAdd(r,true);var sc=e.closest(".cbkc"),cg=sc.dataset.cbg,tb=K.classList.contains("one")&&$("cbt-"+cg),sr=sc.getBoundingClientRect(),cc=cbmClip(e),cv=!tb&&sr.right>cc.l+20&&sr.left<cc.r-20,   /* several columns: the card moves over into its new column, down/up to the edge where its place is out of view */
    dn=cv?{l:n.l,t:Math.min(Math.max(n.t,cc.t-o.r.h*.5),cc.b-o.r.h*.35),w:o.r.w,h:o.r.h}:{l:o.r.l+(n.l>o.r.l?70:-70),t:o.r.t,w:o.r.w,h:o.r.h};
   cbmFly(e,id,o.r,tb?o.r:dn,null,tb||cv?function(){cbmBump(cg,tb)}:null,tb||true);return}}
   else if(mv&&(vo||vn)){cbmMove(e,o.r,n);d=360;fl=true;if(r&&r.sf)cbmSeg(e.querySelector(".cbsg"),r.sf,160)}
   else{fl=!!r;if(r&&r.sf&&vn)cbmSeg(e.querySelector(".cbsg"),r.sf,100)}}
  if(r&&!vn)cbmAdd(r,true);
  if(r&&vn||ago)setTimeout(function(){var x=cbmEls()[id];if(x&&x.isConnected)cbmFlash(x,id,ago)},Math.max(0,d-80))});
 cbmSave();cbmDots()}
/* back on the board: replay what happened while away (latest 5, one by one) */
function cbmWake(){if(CBM.rp||!cbmPresent())return;var L=CBM.un.filter(function(u){return!u.played}).sort(function(a,b){return a.at-b.at});if(!L.length)return;
 L.forEach(function(u){u.played=1});cbmSave();var Q=L.slice(-5);CBM.rp=1;
 var step=function(){if(!cbmPresent()){Q.forEach(function(u){u.played=0});CBM.rp=0;return}var u=Q.shift();if(!u){CBM.rp=0;return}var e=cbmEls()[u.id];
  if(e&&cbmVis(cbmRect(e),cbmClip(e))){if(u.k==="new"&&!cbmRM())cbmEnter(e,0,-16,u.id);if(u.sf)cbmSeg(e.querySelector(".cbsg"),u.sf,120);cbmFlash(e,u.id);setTimeout(step,800)}else step()};
 setTimeout(step,500)}
setInterval(function(){if(CBM.rp||!CBM.un.length||!cbmPresent())return;var E=cbmEls(),ch=0;CBM.un.slice().forEach(function(u){var e=E[u.id];if(e&&cbmVis(cbmRect(e),cbmClip(e),true)){u.dw=(u.dw||0)+400;if(u.dw>=1000)cbmSeen(u.id)}else u.dw=0})},400);
document.addEventListener("visibilitychange",function(){if(document.hidden)CBM.hid=1;else{CBM.visAt=Date.now();setTimeout(cbmWake,0)}});
var cbm0open=cbOpen;cbOpen=function(id){var r=cbm0open.apply(this,arguments);if(id)cbmSeen(String(id));return r};
/* ---- loading ---- */
function cfBoot(force){if(!API.live||!pjCan())return;if(CFL.st==="loading"||CFL.st&&!force)return;CFL.st="loading";
 cfReq("GET","/api/collab").then(function(r){var j=r.j;if(!j||!j.enabled){CFL.st="off";return}CFL.st="ok";var was=CFL.on;CFL.on=true;CFL.home=j.homeConvUid?String(j.homeConvUid):null;CFL.sv=j.supervisorConvUid?String(j.supervisorConvUid):null;if(j.svPresence){CFL.svp=j.svPresence;svpPaint()}CFL.rv=j.reviewConvUid?String(j.reviewConvUid):null;if(j.advisors)advSet(j.advisors);if(CFL.sv&&window.SVCAND===CFL.sv){window.SVCAND=null;setTimeout(function(){window.NWEB_PUSH_ROUTE("/chat/list/~c/"+encodeURIComponent(CFL.sv))},0)}   /* cold start from a notification: the address named the Supervisor before the board knew its id */if(CFL.sv&&!imc(CFL.sv))imensure(CFL.sv).then(imPaintRowsSoon,noop);if(CFL.rv&&!imc(CFL.rv))imensure(CFL.rv).then(imPaintRowsSoon,noop);if(CFL.rv&&window.SVCAND===CFL.rv){window.SVCAND=null;setTimeout(function(){window.NWEB_PUSH_ROUTE("/chat/list/~c/"+encodeURIComponent(CFL.rv))},0)}
   if(j.pm)CFL.pm=Object.assign({},CFL.pm,j.pm);cfChans(j.channels);cfWf(j.workflow);cfProjects(j.projects);
   if(!was)cfSetRe(true);
   aiuLoad();var go=function(){cfLoad(!was).then(function(){if(was)return;var v=imc(CH.cur);if(v&&pjIs(v)&&$("chat"))imDraw();imPaintRowsSoon()})};
   if(CFL.home&&!imc(CFL.home))imensure(CFL.home).then(function(){imPaintRowsSoon();go()},go);else go()},
  function(e){CFL.st=e.status===404||e.status===403?"off":"";if(!CFL.st)setTimeout(function(){cfBoot()},8000)})}
/* T-097: after the first load only what changed since our version (?since=); the server answers with the whole board when it cannot tell
   (restarted, too old). A delta keeps every list's order as ids; an id we do not have -> fetch the whole board once. */
function cfDelta(d){var o=CFL.raw;if(!o)return null;var b={},ok=true;Object.keys(d).forEach(function(k){if(k!=="delta"&&k!=="order"&&k!=="since")b[k]=d[k]});
 Object.keys(d.order||{}).forEach(function(k){var m={};(o[k]||[]).forEach(function(x){m[x.id]=x});(d[k]||[]).forEach(function(x){m[x.id]=x});b[k]=d.order[k].map(function(id){if(!m[id])ok=false;return m[id]})});return ok?b:null}
/* T-275: ideas live in the shared pool on Sora (one per Yudian-token account); the board no longer carries them. Quiet failure: the old list stays, one line says it is unreachable. */
function cfIdeasLoad(force){if(!cfOn())return;var n=Date.now();if(CFL.il||!force&&CFL.ilAt&&n-CFL.ilAt<4000)return;CFL.ilAt=n;if(CFL.ideaSt==null){CFL.ideaSt="loading";cfPaint()}
 CFL.il=cfReq("GET","/api/collab/ideas").then(function(r){CFL.il=null;var j=r.j||{},S=CFS,oi={};S.ideas.forEach(function(x){oi[x.id]=x});
  S.droppedIdeas=(j.droppedIdeas||[]).map(function(x){return cfIdeaM(x,oi[x.id])});S.ideas=(j.ideas||[]).map(function(x){return cfIdeaM(x,oi[x.id])}).concat(S.droppedIdeas);CFL.ideaSt="ok";CFL.ideaErr=null;S.v++;cfPaint()},
  function(e){CFL.il=null;CFL.ideaSt="err";CFL.ideaErr=e&&(e.code==="connect_not_linked"||e.code==="connect_auth")?"err.c."+e.code:null;CFS.v++;cfPaint()})}
document.addEventListener("visibilitychange",function(){if(!document.hidden)cfIdeasLoad(true)});
function cfLoad(force){if(!cfOn())return Promise.resolve();cfIdeasLoad();if(CFL.ld&&!force){CFL.again=1;return CFL.ld}
 var p=cfReq("GET","/api/collab/board?project=all"+(!force&&CFL.raw?"&since="+CFL.raw.version:""),undefined,force?null:CFL.etag).then(function(r){if(r.st!==304&&r.j){var b=r.j.delta?cfDelta(r.j):r.j;if(!b){CFL.ld=null;return cfLoad(true)}CFL.raw=b;CFL.etag=r.etag;cfApply(b)}CFL.ld=null;if(CFL.again){CFL.again=0;return cfLoad()}if(CBDL)cbDlTry()},
  function(e){CFL.ld=null;if(e.status===404){CFL.on=false;CFL.st="off";if($("chat"))imDraw()}});
 CFL.ld=p;return p}
/* O3 / O8: the open window's details (all cards of the ticket, its messages, lines = "what you said later", lanes) */
function cfDetail(id){if(!cfOn()||!id||id==="proj"||id==="feed")return;var iid=id.indexOf("idea:")===0?id.slice(5):null;if(iid==="+")return;
 svcRetry(function(){return cfReq("GET",iid?"/api/collab/ideas/"+encodeURIComponent(iid):"/api/collab/tickets/"+encodeURIComponent(id))},true).then(function(r){var j=r.j||{},newer=false;
  if(iid){if(j.idea)cfIdea(j.idea);var x=CBD.idf(CFS,iid);if(x)x.chat=(j.lines||[]).slice().reverse().map(function(l){return{who:l.who==="owner"?"me":"pm",text:cfLineText(l),at:cfMs(l.at),msg:l.msgUid,receipt:l.receipt,attachments:l.attachments,caption:l.caption,message:cfLM(l.message)}})}
  else{CFL.dc[id]={cards:j.cards||[],messages:j.messages||[]};var tk=cbTix(id);if(j.ticket){newer=!tk||tk.rev<j.ticket.rev;cfMerge({ticket:j.ticket});tk=cbTix(id)}
   (j.cards||[]).forEach(function(x){var c=cfCard(x),S=CFS,k=S.cards.map(function(y){return y.id}).indexOf(c.id);if(c.wd){if(k>=0)S.cards.splice(k,1);if(!S.wd.some(function(y){return y.id===c.id}))S.wd.push(c)}else if(k>=0)S.cards[k]=c;else S.cards.push(c)});
   (j.messages||[]).forEach(function(x){var m=cfMsg(x),k=CFS.msgs.map(function(y){return y.id}).indexOf(m.id);if(k>=0)CFS.msgs[k]=m;else CFS.msgs.push(m)});
   if(tk){var n0=(tk.talk||[]).filter(function(x){return x.who==="pm"}).length;tk.talk=(j.lines||[]).filter(function(l){return!l.recalled}).slice().reverse().map(cfTicketLine);
    tk.annotations=(j.annotations||[]).map(cfTicketLine);
    tk.notes=tk.talk.filter(function(x){return x.who==="me"});var n1=tk.talk.filter(function(x){return x.who==="pm"}).length;if(CB.det===id){cfPmSeen(id);if(n1>n0&&tk._talkd)CB.pmReply=true;if(cbTicketThread(id)&&tk._talkd&&n1>n0)CFL.toEnd=1}tk._talkd=1;
    if(j.ticket&&j.ticket.rev===tk.rev&&j.ticket.lanes)tk.lanes=j.ticket.lanes;if(j.idea&&tk.from)tk.from.title=j.idea.title||""}}
  if(iid){var xi=CBD.idf(CFS,iid);if(xi&&CB.det===id){var p1=(xi.chat||[]).filter(function(m){return m.who==="pm"}).length;if(xi._pn!=null&&p1>xi._pn)CFL.toEnd=1;xi._pn=p1;cfPmSeen(id)}}
  CFS.v++;if(newer)cfPaint();if(CB.det===id){if(CFL.toEnd){cbPaintWin();CFL.toEnd=0;cfTalkBottom()}else cbWinBg(1)}},noop)}
/* a line said by voice: "[Voice] transcript" (no transcript yet / none: just "[Voice]"); images and files come as "［图片］name" from the backend */
/* One chat only: a line in a card / ticket / idea window is the ordinary chat message (the server sends its chat view with the line) and is drawn by the chat's own row (imRowH):
   text, image, screenshot, voice with transcript, quote - the same as in the conversation. Messages older than the chat's loaded page are kept in CFL.lm so play / transcript / open-photo work on them too. */
function cfLM(x){if(!x||!x.id)return null;var o=CFL.lm[x.id];if(o)["_so","_p","_w","_trq","_txb"].forEach(function(k){if(o[k]!=null&&x[k]==null)x[k]=o[k]});CFL.lm[x.id]=x;return x}
function cfTicketLine(l){return{card:l.ctx&&l.ctx.kind==="card"?l.ctx.id:null,who:l.who==="owner"?"me":"pm",at:cfMs(l.at),text:cfLineText(l),msg:l.msgUid,receipt:l.receipt,attachments:l.attachments,caption:l.caption,message:cfLM(l.message)}}
function cfLmExtra(k){var L=imM(k).items,o=[];Object.keys(CFL.lm).forEach(function(id){var m=CFL.lm[id];if(m.conversationId===k&&!L.some(function(y){return y.id===id}))o.push(m)});return o}
function cfLineText(l){var x=l.text||"";return l.input==="voice"?t("cb.voice.said",{d:""}).replace(/\s+(?=[\uff3d\]])/,"")+(x?" "+x:""):x}
/* conversation rows: the numbers of each PM conversation (home = all projects; a bound one = its project) */
function cfWork(){if(!cfOn())return;var ch=false;Object.keys(CH.cv).forEach(function(k){var v=CH.cv[k];if(!pjIs(v)||!v.id)return;var pj=cfSelf(v.id),c=CBD.count(CFS,pj==="all"?null:pj),
  w={waiting:c.cards,notDone:c.run,running:c.run,stale:false,version:CFS.v,cb:1},o=v.work||{};if(o.waiting!==w.waiting||o.notDone!==w.notDone)ch=true;v.work=w});if(ch)imPaintRowsSoon()}
/* T-097: data that arrives while the page is in the background is kept; it is painted once he is back */
function cfPaint(){if(!cfOn())return;if($("fdResultS"))fdResultUpdates();if(document.hidden){CFL.dirty=1;return}CFL.dirty=0;cfWork();if(CH.cur&&$("cbB")&&CB.k===CH.cur&&cbProj())cbPaint()}
document.addEventListener("visibilitychange",function(){if(!document.hidden&&CFL.dirty)cfPaint()});
/* ---- events (public collaboration contract §3.4) ---- */
function cfEv(ev,d){d=d||{};
 if(CB.det==="feed"&&ev!=="collab.update")fdLoad();   /* T-096: the open log catches up (collab.update does it in cfAfter) */
 if(ev==="collab.pm"){CFL.pm=Object.assign({},CFL.pm,d);cfPill();cfRcRepaint();return}
 if(ev==="collab.receipt"){var r=d.ref||{},st=d.state;
   if(d.at&&cfMs(d.at)>cfMs(CFL.pm.lastActionAt))CFL.pm.lastActionAt=d.at;
   if(r.kind==="line")cfBoardReceipt(r.msgUid,st);if(r.kind==="line"){CFL.rc["line:"+r.msgUid]=st;CFS.tickets.forEach(function(tk){(tk.notes||[]).forEach(function(n){if(n.msg===r.msgUid)n.receipt=st})});CFS.ideas.forEach(function(x){(x.chat||[]).forEach(function(n){if(n.msg===r.msgUid)n.receipt=st})})}
   else if(r.kind==="card"){var c=CBD.cd(CFS,r.id);if(c&&c.ans&&!c.ans.imp){c.ans.receipt=st;c.ans.rc=cfRcText(st)}}else if(r.kind==="idea"){var x=CBD.idf(CFS,r.id);if(x)x.receipt=st}
   cfPill();cfRcRepaint();return}
 if(ev==="collab.update"){CFL.pend.push(d);clearTimeout(CFL.tm);CFL.tm=setTimeout(function(){var L=CFL.pend;CFL.pend=[];cfLoad().then(function(){cfAfter(L)})},200)}}
function cfRcRepaint(){CFS.cards.forEach(function(c){if(c.ans)c.ans.rc=cfRcText(c.ans.receipt)});if(CH.cur&&pjIs(imc(CH.cur))&&$("immi"))imPaintMsgs();cfPaint()}
function cfAfter(L){var det=CB.det,hit=false,nc=null,nr=null,nw=null;L.forEach(function(d){var ch=d.changed||{},rs=d.reasons||[];
  if(det){if(det.indexOf("idea:")===0){if((ch.ideas||[]).indexOf(det.slice(5))>=0)hit=true}else if((ch.tickets||[]).indexOf(det)>=0)hit=true;else(ch.cards||[]).forEach(function(id){var c=CBD.cd(CFS,id)||CFS.wd.filter(function(x){return x.id===id})[0]||(CFL.dc[det]&&CFL.dc[det].cards||[]).filter(function(x){return x.id===id})[0];if(c&&c.ticket===det)hit=true});if(rs.indexOf("card_withdrawn")>=0||rs.indexOf("card_revised")>=0)hit=true}
  if(rs.indexOf("card_withdrawn")>=0)(ch.cards||[]).forEach(function(id){var c=CFS.wd.find(function(x){return x.id===id});if(c)nw=c});
  if(rs.indexOf("card_issued")>=0)(ch.cards||[]).forEach(function(id){var c=CBD.cd(CFS,id);if(c&&!c.ans)nc=c});
  if(rs.indexOf("card_answered")>=0)(ch.cards||[]).forEach(function(id){var c=CBD.cd(CFS,id);if(c&&c.ans&&!c.ans.ok&&!CFL.ret[id]){CFL.ret[id]=1;nr={card:c,ticket:cbTix(c.ticket)}}})});
 if(nw){cbFlash({text:t("cb.cardTakenBack",{x:nw.ticket+" · "+cbKind(nw.kind),r:nw.wr}),go:nw.ticket});cbHi(nw.ticket);cfPaint()}
 if(nc){cbNewToast(nc);cbHi(nc.ticket);cfPaint()}if(nr){cbFlash({text:t(cbNegativeToast(nr.card),{x:nr.card.ans.text,title:nr.ticket?nr.ticket.title:nr.card.ticket,col:nr.ticket?t("cb.tg."+(nr.ticket.g==="queue"?"run":nr.ticket.g)):t("cb.tg.run")}),go:nr.ticket&&nr.ticket.id,goL:t("cb.go")})}if(hit)cfDetail(det);if(det==="feed")fdLoad()}
var cf0open=chsse.open;chsse.open=function(){var r=cf0open.apply(this,arguments),es=CH.es;
 if(es&&!es._cf){es._cf=1;["collab.update","collab.receipt","collab.pm"].forEach(function(n){es.addEventListener(n,function(e){if(CH.es!==es)return;CH.sseAt=Date.now();if(e.lastEventId)CH.lastId=e.lastEventId;var d={};try{d=e.data?JSON.parse(e.data):{}}catch(_){}chev(n,d)})})}return r};
var cf0chev=chev;chev=function(ev,d){if(ev==="collab.update"||ev==="collab.receipt"||ev==="collab.pm"){if(cfOn())cfEv(ev,d);return}
 var r=cf0chev.apply(this,arguments);
 if(ev==="ready"){if(CFL.up&&cfOn())cfBoot(true);CFL.up=1}   /* reconnected: fetch the start info and the board again (events in between may be gone) */
 else if(ev==="resync"&&cfOn())cfBoot(true);
 else if(ev==="conversation.update"&&$("cbB")&&CB.k===CH.cur)cbHead();
 else if((ev==="message.new"||ev==="message.update")&&cfOn()&&d&&d.message&&d.message.collabRef)cfAfterSay(d.message.collabRef);
 if(ev==="message.update"&&d&&d.message){var um=d.message,uk=String(um.conversationId),UB=CH.ms[uk],UL=UB&&UB.items||[],ui=-1,ul=!!CFL.lm[um.id];
  for(var uj=0;uj<UL.length;uj++)if(UL[uj].id===um.id){ui=uj;break}
  /* a chat page that is not loaded (the card's conversation is not the open one) keeps the copy imsend gave it ("transcribing…"); imfm reads that copy first, so bring it up to date too */
  if(ui>=0&&!UB.ok){um._p=UL[ui]._p;um._so=UL[ui]._so;UL[ui]=um}
  if(ul||ui>=0&&um.collabRef){cfLM(um);if(CB.det)cbWinBg(1)}}
 return r};
/* ---- the CBD methods the board calls ---- */
var CFD0={};["of","flow","read","ideaSet","ideaMake"].forEach(function(k){CFD0[k]=CBD[k]});
CBD.of=function(cid){return cfOn()?cfS(cid):CFD0.of(cid)};
CBD.flow=function(tk){return tk&&tk.fkeys?(tk.from?["idea"].concat(tk.fkeys):tk.fkeys):CFD0.flow(tk)};
CBD.read=function(cid,id,tid){if(!cfOn())return CFD0.read(cid,id,tid);var s=CFS,n=0,body=null,ids=[];
 if(tid==="-"){var iid=(CB.det||"").slice(5),x=CBD.idf(s,iid);if(x&&x.unread){n=x.unread;x.unread=0;body={idea:iid}}}
 else{s.msgs.forEach(function(m){if(m.unread&&(!id||m.id===id)&&(tid===undefined||(tid===null?!m.ticket&&(CB.pj==="all"||!m.p||m.p===CB.pj):m.ticket===tid))){m.unread=0;m.ra=Date.now();n++;ids.push(m.id)}});
  body=tid?{ticket:tid}:ids.length?{messages:ids}:null}
 if(body)svcRetry(function(){return cfReq("POST","/api/collab/read",body)},true).then(null,noop);if(n)cfPaint();return n};
CBD.ideaSet=function(cid,id,st){if(!cfOn())return CFD0.ideaSet(cid,id,st);cfIdeaAct(id,st==="drop"?"drop":"park")};
CBD.ideaMake=function(cid,id){if(!cfOn())return CFD0.ideaMake(cid,id);cfIdeaAct(id,"make_ticket");return null};
/* ---- writes ---- */
function cbChoiceDraft(c){var D=cbDraft(c.id);cbKeySync(c,D);if(c.rev!=null&&D.choiceRev!==c.rev){D.choiceRev=c.rev;D.multi=null;D.pick=null;D.conf=false}return D}
function cbSelections(c){var D=cbChoiceDraft(c),out={};
 if(c.reply.mode==="multi"){
  var P=Object.create(null);c.reply.items.forEach(function(x,i){var v=(D.multi||[])[i];if(v===0||v===1)P[x.key]=v===1});
  if(Object.keys(P).length)out.picks=P;
 }else if(c.reply.mode==="choice"&&c.reply.opts.some(function(o){return o.k===D.pick}))out.choice=D.pick;
 return out}
function cbPickSummary(c,picks){return c.reply.items.map(function(x,i){return Object.hasOwn(picks,x.key)?(i+1)+" "+t(picks[x.key]?"cb.r.yes":"cb.r.no"):""}).filter(Boolean).join(t("cb.sep"))}
function cbWordDraft(c){var ta=CB.det===c.ticket&&$("cbsy");return ta&&ta.value.trim()?ta.value:""}
function cbSubmitChoice(c,confirmed){var m=c.reply.mode,D=cbDraft(c.id);if(c.ans||c.held)return;
 if(cbRecOwn()){toast(t("cb.i.recOn"));return}
 var said=cbWordDraft(c)||(m==="multi"&&cbIState(c).said),yes=m!=="multi"||!cbIState(c).no;
 if(!said&&yes&&cbHeavy(c)&&!confirmed){D.conf=true;cbPaintWin();var su=$("cbsure");su&&su.focus({preventScroll:true});return}
 cbAnswer(c.id,yes||!cbIHas(c))}
function cfAnswer(id,ok){var s=CFS,c=CBD.cd(s,id),D=cbDraft(id);if(!c||c.ans||c.held||D.busy||D.transcribing)return;
 var m=c.mode0,tx,original=cbWordDraft(c),wk=dqdWKey(c.ticket),b=Object.assign({clientId:cfCid("r"),rev:c.rev,ok:!!ok},cbSelections(c));
 if(original)b.text=original;
 if(m==="choice"){var o=c.reply.opts.find(function(x){return x.k===b.choice});if(!o&&!b.text)return;tx=o&&o.t}
 else if(m==="yesno"){
  if(cbIState(c).uploading){toast(t("cb.i.wait"));return}
  var nts=Object.create(null);c.reply.items.forEach(function(x,i){var n=CB.draft[id+"#"+i],q=n&&(n.text||"").trim();if(q||n&&n.voice&&n.voice.id){nts[x.key]={};if(q)nts[x.key].text=n.text;if(n.voice&&n.voice.id)nts[x.key].voice=n.voice.id}});
  if(Object.keys(nts).length)b.notes=nts;
  if(!b.picks&&!b.notes&&!b.text)return;
  tx=cbPickSummary(c,b.picks||{});
 }else tx=t(m==="done"?"cb.r.done":m==="close"?"cb.r.close":c.kind==="release"?"cb.r.pass":m==="approve"||c.kind==="dev"?"cb.r.approve":"cb.r.pass");
 var comment=!!(b.text||b.notes);
 if(comment&&(m==="yesno"||m==="choice"))delete b.ok;
 CB.last=id;var tid=c.ticket;D.busy=true;
 if(!comment){CB.det=null;var hadHist=CB.hist;CB.hist=0;if(hadHist)try{history.back()}catch(_){}}
 cbPaint();
 svcRetry(function(){return cfReq("POST","/api/collab/cards/"+encodeURIComponent(id)+"/reply",b)}).then(function(r){var j=r.j||{};if(original)cfCardDraftSent(tid,{id:id},wk,original);delete CB.draft[id];Object.keys(CB.draft).forEach(function(k){if(k.indexOf(id+"#")===0&&k.indexOf(id+"#~")!==0)delete CB.draft[k]});dqdSoon();cfMerge(j);
   var tk=cbTix(tid);cbHi(tid);cbFlash({text:j.card&&j.card.state==="held"?t("cb.commentHeld"):t(tk&&tk.g==="wait"?"cb.fl.stay":"cb.fl.replied",{x:tx,title:tk?tk.title:"",col:t("cb.tg."+(tk&&tk.g!=="queue"?tk.g:"run"))}),next:j.next?j.next.ticket:null,left:j.next?j.next.left:0});
   cfPaint();if(comment&&CB.det===tid){if(CB.comp)cbWinBg(true);else cbPaintWin()}window.dqTone&&dqTone()},
  function(e){D.busy=false;cfConflict(e,tid,{id:id,picks:b.picks,choice:b.choice,body:b})})}
/* T-144: one tick; shown at once, stored on the server (so another device and the PM see it), put back if the server refuses */
function cfCheck(id,k){var c=CBD.cd(CFS,id),i=cbCk(c,k);if(!c||!i||c.ro||c.ans||c.held)return;var on=!i.on;i.on=on;cbPaintWin();
 cfReq("POST","/api/collab/cards/"+encodeURIComponent(id)+"/check",{item:k,checked:on}).then(null,function(e){i.on=!on;cfConflict(e,c.ticket)})}
/* 409: the card changed under him (PM revised / withdrew it, or it was answered on another device) -> fetch, show it again, say why */
function cfConflict(e,tid,sent){var k=e&&e.code,said=sent&&(sent.picks&&Object.keys(sent.picks).length||sent.choice!=null);
 /* T-511: the direct-reply route carries the picks too; a refused pick says so, clears the picks, keeps the words, never shows the generic line */
 if(said&&(k==="selection_stale"||k==="bad_field")){cfSendFail(e,tid,{kind:"card",id:sent.id,comment:sent.body},true);return}
 if(e&&e.body&&e.body.card)cfMerge({card:e.body.card});
 if(CB.det===tid&&k!=="card_changed"&&k!=="already_replied"&&k!=="card_not_pending"&&k!=="card_held"){cbPaintWin();toast(errText(e));return}
 var msg=k==="card_changed"||k==="already_replied"||k==="card_not_pending"||k==="card_held"?t("cf.e."+k):errText(e);
 cfLoad(true).then(function(){if(cbTix(tid))cbOpen(tid);cfDetail(tid);toast(msg)})}
/* T-275 "放回灵感": the plan card goes back into the idea pool; the ticket is paused (dropped) and the card withdrawn by the server */
function cfRethink(id){if(CFL.rethink)return;CFL.rethink=id;
 svcRetry(function(){return cfReq("POST","/api/collab/cards/"+encodeURIComponent(id)+"/rethink",{clientId:cfCid("r")})}).then(function(r){CFL.rethink=null;if(r.j&&r.j.idea)cfIdea(r.j.idea);CB.det=null;cbClose();cbFlash({text:t("cb.fl.rethink")});cfLoad(true);cfIdeasLoad(true)},function(e){CFL.rethink=null;toast(errText(e))})}
/*{{POP:popups.js#idea}}*/
/* the window's "say something": a chat message with collabRef (card while one is waiting, else the ticket; or the idea) */
/* T-511: a card line that carried picks was refused because the card moved on (409 selection_stale) or an option is gone (400 bad_field):
   nothing was saved, so show the card as it is now (the old picks are cleared with its revision), keep the words and attachments, say so plainly. */
/* T-511: a recording whose card line was refused goes back into its card's recorder (preview, playable, not re-sent by itself);
   if the card is not open or another recording is in the recorder, it waits for that card and comes back when it is opened with a free recorder */
var CFV={};
function cfVoiceBack(det,rv){(CFV[det]=CFV[det]||[]).push(rv);cfVoiceOpen(det)}   /* queue per card: a refused recording is appended, never overwrites an earlier one */
function cfVoiceOpen(id){var q=CFV&&CFV[id];if(q&&q.length&&!CH.rec&&CB.det===id){var rv=q.shift();if(!q.length)delete CFV[id];CH.rec=rv.rec;CB.vw=rv.window;imPaintIn()}}
function cfSendFail(e,det,ref,reopen){var k=e&&e.code,c=ref&&ref.kind==="card"&&ref.comment,picked=!!c&&(c.choice!=null||!!c.picks&&Object.keys(c.picks).length>0),said=t("cf.e.selection_stale");
 if(k!=="selection_stale"&&!(k==="bad_field"&&picked)){toast(t("chat.cardSendFailed"));return}
 /* say it at once; the refresh below may be slow or fail, and the old picks must not look saved meanwhile */
 toast(said);var cid=ref.id,dd=cid&&CB.draft[cid];if(dd){dd.multi=null;dd.pick=null;dd.conf=false}if(e.body&&e.body.card)cfMerge({card:e.body.card});if(CB.det===det)cbPaintWin();else if(reopen&&cbTix(det))cbOpen(det);
 cfLoad(true).then(function(){if(CB.det===det)cbPaintWin();else if(reopen&&cbTix(det))cbOpen(det)},function(e2){toast(errText(e2))})}
function cfCardSending(det){return CH.out.some(function(m){return m._ct===det&&m._cardDone})}
function cfCardDraftSent(det,ref,wk,original){var saved=dqdGet(wk),input=CB.det===det&&dqdWKey(det)===wk&&$("cbsy");
 if((input?input.value:saved&&saved.v||"")!==original)return;
 cbDraft(ref.id).fix=false;dqdPut(wk,"");if(input)baSetText("cbsy","")}
var cf0say=cbSay;cbSay=function(id){if(!cfOn())return cf0say(id);var ta=$("cbsy"),tx=ta?ta.value.trim():"",ref,tk;if(!tx||!id)return;
 if(id.indexOf("idea:")===0)ref={kind:"idea",id:id.slice(5)};else{tk=cbTix(id);if(!tk)return;ref=cbMessageRef("cbsy",id)||{kind:"ticket",id:tk.id}}
 var card=ref.kind==="card"&&CBD.cd(CFS,ref.id);
 if(card&&!card.held&&["yesno","choice"].includes(card.mode0)){cfAnswer(card.id,true);return}
 if(card&&!card.held&&ref.label==="fix"){cfAnswer(card.id,false);return}
 var k=baConv("cbsy",id),original=ta.value,wk=dqdWKey(id);if(!k)return;
 imensure(k).then(function(){var input=$("cbsy");if(CB.det!==id||!input||input.value.trim()!==tx)return;
  if(ref.kind==="card"){
   if(cfCardSending(id))return;
   imsend(k,{kind:"text",text:tx,_cr:ref,_ct:id,_cardDone:function(e){if(e)cfSendFail(e,id,ref);else cfCardDraftSent(id,ref,wk,original)}});return
  }
  input.value="";cbSyBtn();cfSaidLocal(id,tx);dqdPut(wk,"");DQD.src={b:wk,v:tx};imsend(k,{kind:"text",text:tx,_cr:ref,_ct:id});DQD.src=null;toast(t(ref.kind==="idea"?"cf.said.idea":"cb.said"))},function(e){toast(errText(e))})};
function cfAfterSay(cr){var d=CB.det;if(!d||!cr)return;if(cr.kind==="idea"?d==="idea:"+cr.id:cr.kind==="ticket"?d===cr.id:cr.kind==="card"?(CBD.cd(CFS,cr.id)||{}).ticket===d:false)cfDetail(d)}
/* collabRef (O7): the window's ref, "Hand to PM as a Ticket" (intent), or the project the board shows; nothing on the all-projects board */
var cf0send=imsend;imsend=function(k,b,file){var v=imc(k);if(!cfOn()||!b||!pjIs(v))return cf0send(k,b,file);
 if(!b._cr){var ref=b._wr&&b._wr.kind==="make_task"?{kind:"none",intent:"ticket"}:null;
  if(!ref&&CB.k===k&&CB.pj&&CB.pj!=="all"&&cbPj(CB.pj))ref={kind:"project",id:CB.pj};b._cr=ref||{kind:"none"}}
 if(b._wr&&b._wr.kind==="make_task")delete b._wr;   /* workRef is not used once collab is on (public collaboration contract §3.3 item 3) */
 /* imsend builds the body itself and delivers at once (imkick -> imdeliver): the ref waits in CFL.wr and imdeliver puts it on (as b64 does with workRef) */
 var cr=b._cr.kind==="none"&&!b._cr.intent?null:b._cr;
 var boardSay=!!($("cbB")&&CB.k===k&&!CB.det&&!CB.chat&&(!cr||cr.kind==="project"||cr.kind==="none")&&(b.kind==="text"||b.kind==="voice"));
 CFL.wr={k:k,kind:b.kind,text:b.text||null,ref:cr,boardSay:boardSay};var r=cf0send(k,b,file);
 if(CFL.wr){CH.out.forEach(function(m){var w=CFL.wr;if(w&&m._k===k&&!m._cf&&m.kind===w.kind&&(m._b.text||null)===w.text){cfTag(m,w.ref,w.boardSay);CFL.wr=null}});CFL.wr=null}
 /* The outgoing bubble is already queued, even when its voice upload or transcript is pending. */
 if(boardSay&&CH.cur===k&&(!cr||!cr.intent)){
  var input=$("imta");if(!cbSplitOk()&&input&&document.activeElement===input)input.blur();
  cbChat(true)
 }
 return r};
function cfTag(m,ref,boardSay){m._cf=1;m._cfBoardSay=boardSay;if(ref){m._b.collabRef=ref;m.collabRef=ref}}
var cf0dlv=imdeliver;imdeliver=function(m){var w=CFL.wr;if(w&&m&&m._k===w.k&&!m._cf&&m.kind===w.kind&&(m._b&&m._b.text||null)===w.text){cfTag(m,w.ref,w.boardSay);CFL.wr=null}
 var p=cf0dlv.apply(this,arguments);if(m&&m._cf&&cfOn())p.then(function(r){var nm=r&&r.message;if(nm&&!CFL.rc["line:"+nm.id])CFL.rc["line:"+nm.id]="queued";
  if(nm&&m._cfBoardSay)cfBoardSaid(m._k,nm);
  if(CH.cur===m._k)setTimeout(function(){if(CH.cur===m._k&&$("immi"))imPaintMsgs()},0);
  if(nm&&m._ct&&CB.det===m._ct){CFL.toEnd=1;cfDetail(m._ct)}else cfAfterSay(m._b&&m._b.collabRef)},noop);return p};
/* ---- chat: the conversation view's collab block -> the list row numbers; the PM conversation is a project conversation ---- */
var cf0put=imput;imput=function(v){if(v&&v.collab&&typeof v.collab==="object"){var c=v.collab;v.work={waiting:+c.waiting||0,notDone:+c.running||0,running:+c.running||0,stale:false,version:+c.version||0,cb:1}}return cf0put.apply(this,arguments)};
var cf0is=pjIs;pjIs=function(v){return cf0is(v)||!!(v&&v.collab&&typeof v.collab==="object")};
var cf0rows=imPaintRows;imPaintRows=function(){var r=cf0rows.apply(this,arguments);if(API.live&&!CFL.st&&CH.loaded&&pjCan())cfBoot();return r};
/* a bubble in a PM conversation: the object it is about (tap = its window), and for his own lines the receipt */
function cfRefName(r){var S=CFS;if(r.kind==="ticket"){var tk=cbTix(r.id);return r.id+(tk?" "+tk.title:"")}if(r.kind==="card"){var c=CBD.cd(S,r.id)||S.wd.find(function(x){return x.id===r.id});return c?t("cb.cardOfTicket",{id:c.ticket,x:cbKind(c.kind)}):t("cb.k.card")}
 if(r.kind==="idea"){var x=CBD.idf(S,r.id);return r.id+(x?" "+x.title:"")}if(r.kind==="project"){var p=cbPj(r.id);return p?p.name:r.id}return""}
var cf0fx=fxLine;fxLine=function(m){var h=cf0fx.apply(this,arguments);if(!cfOn()||!m||m._l)return h;var v=imc(CH.cur);if(!pjIs(v))return h;var x="",r=m.collabRef;
 if(r&&r.kind&&r.kind!=="none"&&r.id)x+='<button type="button" class="cfref press" data-cfref="'+imesc(r.kind+":"+r.id)+'">'+CBI.quote+"<span>"+imesc(cfRefName(r))+"</span></button>";
 var rc=null;if(m.mine){var L=imrowBatch(m);if(L[L.length-1]===m)for(var j=L.length-1;j>=0&&!rc;j--)rc=CFL.rc["line:"+L[j].id]||null}if(rc)x+='<div class="imstat cfrc" data-cfrc="'+imesc(rc)+'">'+imesc(cfRcText(rc))+"</div>";return h+x};
/* ---- the board: wrappers that only act when live ---- */
var cf0on=cbOn;cbOn=function(){return API.live?cfOn()&&!CBOLD:cf0on()};
var cf0board=cbBoard;cbBoard=function(md){if(cfOn()&&!CFS.loaded)return'<div class="imld" aria-label="'+t("common.loading")+'"><i></i></div>';return cf0board(md)};
/* 不要了的灵感：T-156 第三期起是照设计文档画的页面（design/pages/ideas-dropped.json，页面菜单进入），这里不再另画一份 */
var cf0cb=cbColBody;cbColBody=function(g,L){var h=cf0cb(g,L);if(!cfOn()||g!=="idea")return h;
 return '<button class="cfadd press" data-cbtix="idea:+">'+CBI.idea+"<span>"+t("cf.idea.add")+"</span></button>"+h};
/* ---- T-156 第三期：照设计文档画的页面（积木与模块接口约定 4.1、6.1）。design/app.json 的标签页＝页面菜单里多出的页，design/pages/<页>.json 由素材库的
   DQRender 画、DQModules 调现有接口；这里只有宿主胶水（挂到哪、路由、事件、字典），不写界面。构建时 tools/design-build.mjs 先校验再内联。 ---- */
function dqdText(v){return v&&typeof v==="object"?(v.k?t(v.k):""):String(v==null?"":v)}
function dqdTabs(){var r=DQDESIGN.app&&DQDESIGN.app.root;return(r&&r.c||[]).filter(function(x){return x.t==="Tab"&&x.b&&DQDESIGN.pages[x.b.page]}).map(function(x){var p=x.p||{};return{k:x.b.page,name:dqdText(p.title),ic:DQIC[p.icon]||IC.grid}})}
var DQSUB={};
function dqrSub(ev,fn){(DQSUB[ev]=DQSUB[ev]||[]).push(fn);return function(){DQSUB[ev]=(DQSUB[ev]||[]).filter(function(f){return f!==fn})}}
var dq0chev=chev;chev=function(ev,d){var r=dq0chev.apply(this,arguments);(DQSUB[ev]||[]).slice().forEach(function(f){try{f(d)}catch(_){}});return r};
/* 设计器「试用」和页面共用：同一个渲染器、同一份模块目录 */
function dqrEnv(o){return Object.assign({mods:DQModules.create(DQDESIGN.mods),t:t,lang:(LANGS[LANG]||{}).loc,icon:function(n){return DQIC[n]||""},toast:toast,
  confirm:function(m){return Promise.resolve(window.confirm(m))},subscribe:dqrSub,head:function(){},
  navigate:function(p,w){if(DQDESIGN.pages[p])cbPageGo(p);else if(p==="idea"&&w&&w.id)cbOpen("idea:"+w.id)},back:function(){cbPageGo("board")}},o||{})}   /* idea＝宿主自带的灵感详情（server/design.mjs HOST_PAGES），同看板上点灵感卡 */
/* 页面参数（约定 3.2 {route}）：project＝当前选的项目，「全部项目」不带（只列这个项目的，同看板）；换项目只换参数重画，不重挂 */
function dqrRoute(){return{project:CB.pj==="all"?undefined:CB.pj}}
var DQP={k:null,host:null,app:null,env:null,pj:null};
/* 设计文档页里只有图标的按钮（如「恢复到灵感」）：鼠标停上去也要有字，和读屏名同一句 */
document.addEventListener("mouseover",function(e){var b=e.target.closest&&e.target.closest(".dqr-host button[aria-label]");if(b&&!b.title)b.title=b.getAttribute("aria-label")},true);
function dqrPlace(){var slot=$("dqrPage");
 if(!slot||!window.DQRender){if(DQP.app&&!DQDESIGN.pages[CB.page]){DQP.app.destroy();DQP={k:null,host:null,app:null,env:null,pj:null}}return}
 if(DQP.k!==CB.page){if(DQP.app)DQP.app.destroy();var h=document.createElement("div"),env=dqrEnv({route:dqrRoute()});h.className="dqr-host";DQP={k:CB.page,host:h,env:env,pj:CB.pj,app:DQRender.mount(h,DQDESIGN.pages[CB.page],env)}}
 else if(DQP.pj!==CB.pj){DQP.pj=CB.pj;DQP.env.route=dqrRoute();DQP.app.update(DQDESIGN.pages[CB.page])}
 if(DQP.host.parentNode!==slot)slot.appendChild(DQP.host)}
var dq0board=cbBoard;cbBoard=function(md){return DQDESIGN.pages[CB.page]&&!cbGlob(CB.page)?'<section class="cbpage" id="cbPageContent"><div id="dqrPage"></div></section>':dq0board.apply(this,arguments)};
var dq0paint=cbPaint;cbPaint=function(){var r=dq0paint.apply(this,arguments);dqrPlace();return r};
var cf0sn=cbStepName;cbStepName=function(k){return CFSTEPS.indexOf(k)>=0?cf0sn(k):CFL.sn[k]||k};
var cf0paint=cbPaint;cbPaint=function(){var r=cf0paint.apply(this,arguments);cfPill();return r};

var cf0page=cbPage;cbPage=function(id,rail){if(!cfOn())return cf0page(id);var tk=cbTix(id),keep=tk&&tk.notes;if(tk)tk.notes=null;var h;try{h=cf0page(id)}finally{if(tk)tk.notes=keep}if(!tk)return h;var x="";
 CFS.wd.filter(function(c){return c.ticket===id}).forEach(function(c){x+='<p class="cbp1 cfwd">'+imesc(t("cf.withdrawn",{k:cbKind(c.kind),x:c.wr||""}))+"</p>"});
 var lns=tk.ln||tk.lanes;if(lns&&lns.length)x+='<section class="cbs"><h4>'+t("cf.lanes")+"</h4>"+lns.map(function(l){return cbLnRow(l,cbModelBadge(cbServed(l)))}).join("")+taHtml(tk)+"</section>";
 var card=cbCardOf(id,null,true),talk=cfTicketTalk(tk),
  openTalk=CB.pmReply||talk.some(function(m){return m.who==="pm"}),recent=CFS.wd.find(function(c){return c.ticket===id&&c.wa});
 if(card&&openTalk){var marker='</h2>';h=h.replace(marker,marker+'<button class="cbb press cbpm-jump" data-cbjump="talk">'+imesc(t(CB.pmReply?"cb.pmReply":"cb.readPmReply"))+CBI.down+'</button>')}
 if(recent&&!card)h=h.replace("</h2>","</h2>"+cbWithdrawnNotice(recent));
 if(!rail){var shown=new Set(cfCardNotes(tk,card||cbCardOf(id)).map(function(m){return m.msg}));talk=talk.filter(function(m){return !shown.has(m.msg)})}
 return h+x+(rail?"":cfTalkH(talk,false))};
function cfTicketTalk(tk){return tk.talk||(tk.notes||[]).map(function(n){return Object.assign({who:"me"},n)})}
function cfCardNotes(tk,c){if(!c)return[];var included=c.ans&&new Set((c.ans.annotations||[]).map(function(n){return n.msgUid}));return(tk.annotations||[]).filter(function(m){return m.card===c.id&&(!included||included.has(m.msg))})}
function cfAnnotations(tk,c){var notes=cfCardNotes(tk,c);return notes.length?cfTalkH(notes,false,true):""}
/* the talk with the PM in a window (ticket / card / idea): his lines right, the PM's left, in time order. A line of his is "PM replied" once a
   PM line follows it (the reply is right below); otherwise the inbox receipt (handed over / got it / handled). 产品决定: where he said it,
   the PM's answer has to show up there too. */
function cfTalkH(L,idea,annotations){var h='<section class="cbs cftalk" id="'+(annotations?"cfannotations":"cftalk")+'"><h4>'+t(annotations?"cf.annotations":idea?"cb.idea.chat":"cf.talk",{name:pjPmName()})+"</h4>";
 if(!L.length)return h+'<p class="cbp1 cbdim">'+t(idea?"cb.idea.chat0":"cf.talk0",{name:pjPmName()})+"</p></section>";
 var M=[],MI=L.map(function(m){var x=m.message&&imfm(m.message.conversationId,m.message.id)||m.message;if(x&&(annotations||imc(x.conversationId))){M.push(x);return M.length-1}return-1}),lastMe=imlastMe(M);
 return h+'<div class="cbic">'+L.map(function(m,i){var me=m.who==="me",later=L.slice(i+1).some(function(y){return y.who==="pm"}),
   rc=me?(later?t("cb.rc.replied"):m.vp?t("cb.voice.stt"):cfRcText(CFL.rc["line:"+m.msg]||m.receipt)):"",j=MI[i];
   if(j>=0)return'<div class="cbl cbchat '+(me?"me":"pm")+'">'+imRowH(imc(M[j].conversationId)||{type:"assistant"},M,j,lastMe).replace(new RegExp('<button type="button" class="cfref press" data-cfref="'+((CB.det||"").indexOf("idea:")===0?"":"ticket:")+(CB.det||"").replace(/[^\w:-]/g,"")+'"[^>]*>[\\s\\S]*?</button>'),"")+'<em class="cbrc">'+imesc(pjAgo(m.at))+"</em></div>";   /* the chat's own row (its receipt is in the row); the window's own ref chip is left out */
   return'<div class="cbl '+(me?"me":"pm")+'">'+(me?"":'<b class="cfwho">'+imesc(pjPmName())+"</b>")+(m.attachments&&m.attachments.length?imAttachmentGroup(m.attachments,m.caption,"cbtb"):'<div class="cbtb immd cbmd">'+pjMd(m.text)+"</div>")+'<em class="cbrc">'+imesc(pjAgo(m.at)+(rc?" \u00b7 "+rc:""))+"</em></div>"}).join("")+"</div></section>"}
function tk_lane(s){return["todo","doing","review","done","blocked","dropped"].indexOf(s)>=0?t("cf.lane."+s):""}
var cf0open2=cbOpen;cbOpen=function(id){if(cfOn()){id=cfNorm(id);if(!id)return}var r=cf0open2(id,arguments[1]);if(cfOn())cfDetail(id);
 if(id==="idea:+"&&$("cbsy"))$("cbsy").focus({preventScroll:true});return r};
function cfNorm(id){id=String(id||"");if(/^I-\d/.test(id))return"idea:"+id;if(/^C-\d/.test(id)){var c=CBD.cd(CFS,id)||CFS.wd.filter(function(x){return x.id===id})[0];return c?c.ticket:null}
 if(/^M-\d/.test(id)){var m=CFS.msgs.filter(function(x){return x.id===id})[0];return m?m.ticket||"proj":null}return id}
var cf0answer=cbAnswer;cbAnswer=function(id,ok){if(!cfOn())return cf0answer(id,ok);cfAnswer(id,ok)};
/* ideas: the card shows where it stands (PM not sorted yet / noted / talking it over / handed to the PM); the window has the talk and the actions */
var cf0ic=cbIdeaCard;cbIdeaCard=function(x){if(!cfOn())return cf0ic(x);var st=x.st||"open";
 return'<div class="cbk1 cbidea'+(CB.hi===x.id?" hi":"")+(st==="asked"?" parked":"")+'" role="button" tabindex="0" aria-haspopup="dialog" data-cbtix="idea:'+imesc(x.id)+'"><div class="cbk1h">'+(x.unread?'<i class="cbnew" role="img" aria-label="'+t("cb.unread")+'"></i>':"")+'<small class="cbid">'+imesc(x.id)+"</small></div><b>"+imesc(x.title)+'</b><div class="cbk1w">'+(st==="raw"?imesc(x.said):cbMdS(x.got))+'</div><div class="cbk1m">'+cbPTag({p:x.p})+cbChip(st==="asked"?"rec":"idea",t("cf.idea.st."+st),CB_IDEA_ICONS[st])+"</div></div>"};
var cf0ip=cbIdeaPage;cbIdeaPage=function(id){if(!cfOn())return cf0ip(id);if(id==="+")return cfNewPage();var x=CBD.idf(CFS,id);if(!x)return'<div class="cbempty"><b id="cbwt">'+t("cb.gone")+"</b></div>";var st=x.st||"open",h="";
 h+='<div class="cbdk">'+cbChip("idea",t("cb.k.idea"),"lightbulb")+cbPTag({p:x.p})+cbChip(st==="asked"?"rec":"idea",t("cf.idea.st."+st),CB_IDEA_ICONS[st])+'</div><h2 class="cbdt" id="cbwt">'+imesc(x.title)+"</h2>";
 h+='<section class="cbs"><h4>'+t("cb.t.said")+"</h4>"+String(x.said||"").split("\n").map(function(s){return'<blockquote class="cbq">'+imesc(s)+"</blockquote>"}).join("")+"</section>";
 h+='<section class="cbs"><h4>'+t("cb.idea.got",{name:pjPmName()})+"</h4>"+(st==="raw"?'<p class="cbp1 cbdim">'+t("cf.idea.raw")+"</p>":cbMdS(x.got))+"</section>";
 h+=cfTalkH(x.chat,true);
 if(st==="dropped")return h+'<section class="cbs"><button class="cbb press" data-cfrestore="'+imesc(id)+'">'+t("cb.idea.restore")+"</button></section>";
 var rc=(x.receipt==="seen"||x.receipt==="joined"||x.receipt==="handled")&&cfRcText(x.receipt);   /* "handed to the PM" is already the paragraph itself */
 h+='<section class="cbs cbim"><h4>'+t("cb.idea.next")+"</h4>"+(st==="asked"?'<p class="cbp1 cfasked">'+t("cf.idea.askedP")+(rc?' <em class="cbrc">'+imesc(rc)+"</em>":"")+"</p>":'<p class="cbp1">'+t("cf.idea.makeP")+'</p><div class="cbbtns"><button class="cbb pri press" data-cbmake="'+imesc(id)+'">'+CBI.ok+"<span>"+t("cb.idea.make")+"</span></button></div>")+
  '<div class="cbbtns cbi2">'+(st==="asked"?"":'<button class="cbb press" data-cbpark="'+imesc(id)+'">'+t("cb.idea.park")+"</button>")+'<button class="cbb press" data-cbdrop="'+imesc(id)+'">'+t("cb.idea.drop")+"</button></div>"+cbDropConf(id)+"</section>";return h};
function cbCancelDraftRec(id){
 var d=id==="idea:+"?CFL:cbDraft(id);if(d.voiceRequest)d.voiceRequest.abort();
 if(cbRecOwn()&&CB.vw.draft===id){CH.hold=false;imrecDrop(true)}
}
function cbTranscribeDraft(id,det,blob){
 if(!blob||!blob.size){toast(t("cb.transcriptionFailed"));return}
 var idea=id==="idea:+",d=idea?CFL:cbDraft(id),req=new AbortController(),auto=false;
 d.transcribing=true;d.voiceRequest=req;if(CB.det===det)cbPaintWin();
 svcRetry(function(){if(req.signal.aborted)return Promise.reject({code:"aborted"});   /* the recording is kept and sent again while the service restarts */
  return fetch("/api/collab/draft-transcription",{method:"POST",credentials:"same-origin",body:blob,signal:req.signal})
  .then(function(r){return r.text().then(function(tx){var j=null;try{j=tx?JSON.parse(tx):null}catch(_){}if(!r.ok){var e=aerr(r.status,j&&j.error&&j.error.code||"http_"+r.status);if(e.code==="stt_unavailable")e.status=0;throw e}return j&&j.text})},
   function(){throw req.signal.aborted?{code:"aborted"}:aerr(0,"network")})})
 .then(function(tx){
   if(!tx||!tx.trim()){toast(t("cb.transcriptionEmpty"));return}
   var old=idea?CFL.nw:d.text,joined=Array.from([old.trimEnd(),tx.trim()].filter(Boolean).join("\n")).slice(0,idea?2000:600).join("");
   if(idea){CFL.nw=joined;auto=true}else d.text=joined;
 },function(e){if(!req.signal.aborted)toast(t(e&&e.code==="stt_unavailable"?"chat.sttOff":"cb.transcriptionFailed"))})
 .finally(function(){if(d.voiceRequest!==req)return;d.transcribing=false;d.voiceRequest=null;if(CB.det===det)cbPaintWin();
  if(auto&&CB.det===det&&$("cbsy"))cbSay(det)});   /* new idea (T-064): the voice is the idea - Send in the recorder notes it once it is text */
}
function cfNewPage(){return'<div class="cbdk">'+cbChip("idea",t("cb.k.idea"),"lightbulb")+'</div><h2 class="cbdt" id="cbwt">'+t("cf.idea.addT")+'</h2><p class="cbp1">'+t("cf.idea.addP")+"</p>"}
/* Show verifiable PM activity in the filter row, and send receipts beside the composer. */
var CFSAID={},cfPmClock=0;
function cfPmLate(){var stale=cfMs(CFL.pm.oldestPendingAt),own=CFSAID[CH.cur];if(own&&own.state==="queued"&&(!stale||own.at<stale))stale=own.at;return!!stale&&Date.now()-stale>=15*60000}
function cfPmLabel(){
 var a=cfMs(CFL.pm.lastActionAt);
 var base=a?t("cb.pmActivity",{x:pjAgo(a)}):t("cb.pmNoActivity");
 return base+(cfPmLate()?" · "+t("cb.pmBuffered"):"")
}
function cfPmPaint(){
 var E=document.querySelectorAll("#cbPmActivity,.cbpmst"),dt=$("cbPmDot");if(dt)dt.hidden=!cfOn()||!cfPmLate();if(!E.length||!cfOn())return;var h=cfPmLabel();
 [].forEach.call(E,function(e){if(e.textContent!==h)e.textContent=h});
 if(!cfPmClock)cfPmClock=setTimeout(function(){cfPmClock=0;cfPmPaint()},30000);
}
function cfPill(){cfPmPaint();cbIdeaShortcut();cfReceiptPaint();iminh()}
function cfBoardSaid(k,m){
 var said=CFSAID[k]={id:m.id,text:m.kind==="voice"?t("cb.sentVoice"):m.text||"",state:CFL.rc["line:"+m.id],at:cfMs(m.createdAt)};
 if(said.state==="handled")cfBoardReceipt(m.id,"handled");else cfPill();
}
function cfBoardReceipt(id,state){
 var k=Object.keys(CFSAID).find(function(c){return CFSAID[c].id===id}),said=k&&CFSAID[k];if(!said)return;
 if(said.state==="handled"&&state!=="handled")return;
 said.state=state;cfReceiptPaint();
 if(state==="handled"&&!said.finish){
   said.finish=setTimeout(function(){if(CFSAID[k]===said){delete CFSAID[k];cfReceiptPaint()}},5000);
   cfReq("GET","/api/collab/lines?msgs="+encodeURIComponent(id)).then(function(r){
     if(CFSAID[k]!==said)return;var line=r.j&&r.j.lines&&r.j.lines[0];
     said.result=line&&line.result;cfReceiptPaint()
   },noop)
 }
}
function cfReceiptPaint(){
 var bar=$("imin");if(!bar)return;var row=$("cbSaid"),s=!CB.chat&&CB.k===CH.cur&&cfOn()?CFSAID[CH.cur]:null;
 if(!s){if(row){row.remove();iminh()}return}
 if(!row){row=document.createElement("div");row.id="cbSaid";row.className="cb-said";row.setAttribute("role","status");bar.insertBefore(row,bar.firstChild)}
 var status=t(s.state==="handled"?"cb.rc.handled":s.state==="joined"?"cb.rc.joined":s.state==="seen"?"cb.rc.seen":"chat.st.delivered"),tickets=s.result&&s.result.tickets;
 var h='<span>'+imesc(t("cb.justSaid",{x:s.text}))+'</span><b>'+imesc(status+(tickets&&tickets.length?" · "+t("cb.becameTicket",{x:tickets.join(t("common.listSep"))}):""))+'</b>';
 if(row._markup!==h){row._markup=h;row.innerHTML=h;iminh()}
}
function cbIdeaShortcut(){
 var host=$("imir"),b=$("cbQuickIdea"),on=host&&!CB.chat&&CB.k===CH.cur&&cfOn()&&$("imta")&&!CH.ed;
 if(!on){if(b)b.remove();return}
 if(!b){b=document.createElement("button");b.type="button";b.id="cbQuickIdea";b.className="glass round press";
  b.dataset.cfquickidea="1";b.innerHTML=CBI.idea;host.appendChild(b);glassUp()}
 b.title=t("cb.quickIdea");b.setAttribute("aria-label",b.title);
}
var cf0paintIn=imPaintIn;imPaintIn=function(){var r=cf0paintIn.apply(this,arguments);var host=$("imir");if(host&&!host.classList.contains("cbrec")&&$("cbB"))cfPill();return r};
/* clicks of this layer (window capture, after b90's own listener; b90 stops propagation but not other listeners on window) */
addEventListener("click",function(e){var tg=e.target;if(!tg.closest||!cfOn())return;var b=tg.closest("button");if(!b)return;var d=b.dataset||{};
 if(d.cfrestore){e.preventDefault();e.stopPropagation();cfIdeaAct(d.cfrestore,"restore");return}
 if(d.cfquickidea){e.preventDefault();e.stopPropagation();var ta=$("imta");if(ta&&ta.value.trim())cfNewIdea(ta);else cbOpen("idea:+");return}
 if(d.cfref&&b.closest("#imms")){e.preventDefault();e.stopPropagation();if(!cbProj()||!$("cbB"))return;var x=d.cfref.split(":"),id=x.slice(1).join(":"),tid=x[0]==="idea"?"idea:"+id:x[0]==="card"?cfNorm(id):x[0]==="ticket"?id:null;
  if(x[0]==="project"){var pj=id;if(CB.chat&&!cbSplitOk())CB.chat=false;if(CB.det)cbClose();CB.pj=cbPj(pj)?pj:"all";cbPaint();return}
  if(!tid)return;if(CB.chat&&!cbSplitOk())CB.chat=false;cbOpen(tid)}},true);
addEventListener("input",function(e){if(e.target.id==="cbsy"&&CB.det==="idea:+")CFL.nw=e.target.value},true);
/* ---- deep links from a notification, live parts (the common part is in b90): the board is the home PM conversation; the card is looked up with
   O3 GET /api/collab/tickets/:ticket (no single-card endpoint, backend COLLAB-BE-DELIVERY「前端深链」). 404 = gone or no access. ---- */
var cf0dlc=cbDlConv;cbDlConv=function(){if(!API.live)return cf0dlc();return CFL.home&&imc(CFL.home)?CFL.home:null};
var cf0dlr=cbDlReady;cbDlReady=function(){if(!API.live)return cf0dlr();if(CFL.st==="off"){CBDL=null;toast(t("cb.dl.off"));return false}return cfOn()&&CFS.loaded&&CH.loaded&&pjCan()};
var cf0dlk=cbDlCard;cbDlCard=function(o){if(!cfOn())return cf0dlk(o);var tid=o.ticket||(CBD.cd(CFS,o.card)||{}).ticket;if(!tid||!/^T-\d{3,}$/.test(tid)){cbDlBoard("gone");return}
 svcRetry(function(){return cfReq("GET","/api/collab/tickets/"+encodeURIComponent(tid))}).then(function(r){var j=r.j||{},c=(j.cards||[]).filter(function(x){return x.id===o.card})[0];
   if(j.ticket)cfMerge({ticket:j.ticket});CFL.dc[tid]={cards:j.cards||[],messages:j.messages||[]};
   if(!c||!cbTix(tid)){cbDlBoard("gone");return}if(c.state==="withdrawn"){cfMerge({card:c});cbDlBoard("wd");return}
   var tk=cbTix(tid);CB.col=tk.g==="queue"?"run":tk.g;
   if(window.NWEB_NATIVE?.caps?.windowScenes&&/^C-\d{3,}$/.test(c.id))JB.want={id:c.id,kind:c.kind,t:Date.now()};
   cbOpen(tid);if(c.state==="answered")toast(t("cb.dl.done"))},
  function(e){cbDlBoard(e&&e.status===404?"gone":null);if(!(e&&e.status===404))toast(errText(e))})};
/* voice from the window: the message carries the window's object (collabRef) like a typed line; until the transcript is in, the window shows
   "[Voice 0:03] transcribing…" (the line index gets the transcript when the backend has it, public collaboration contract O7) */
var cf0vs=cbVoiceSaid;cbVoiceSaid=function(det,sec,ref){if(!cfOn())return cf0vs(det,sec);var x=t("cb.voice.said",{d:fmt(sec)}),now=Date.now();
 if(ref.kind==="idea"){var it=CBD.idf(CFS,ref.id);if(it)it.chat.push({who:"me",text:x,at:now,msg:null,receipt:null,vp:1})}
 else{var tk=cbTix(det);if(!tk)return;(tk.notes=tk.notes||[]).push({at:now,text:x,msg:null,receipt:null,vp:1});(tk.talk=tk.talk||[]).push({who:"me",at:now,text:x,msg:null,receipt:null,vp:1});if(CB.det===det){cbPaintWin();cfTalkBottom()}}
 if(ref.kind==="card")cbDraft(ref.id).fix=false;toast(t(ref.kind==="idea"?"cf.said.idea":"cb.said"))};
/* ---- notifications (public collaboration contract 变更 11-18 10:37 item 2: a new card is pushed to the phone; kind collab.card, user setting push.collab.card).
   1. Settings › Notifications: a "Collaboration" group with the collab.card switch (only when the board is on for this account).
   2. Native shell (NWEB_NATIVE.caps.push; bridge = native push contract §3; backend = nweb-backend/public push contract §4, §10):
      - every page load (and every sign-in / switch of account: imboot runs again) asks push.status; with a token the device is registered with
        POST /api/push/apns/subscribe — unconditionally once per load and per account (the backend is idempotent; registrations never carry over
        to another account); a token change unregisters the previous one first; push.revoked / status.revoked unregister; signing out
        unregisters first and only then signs out.
      - the backend answering "not enabled" (503 apns_disabled; 404 on an older backend) is a quiet state, never an error toast.
      - Settings › Notifications › This device shows the App's state instead of the web-push rows; "send a test notification" there checks the
        bridge's push.received testId ("this device got it"); the device list names this device "This iPhone (App)" and can remove it.
      - the first time the board is opened a quiet bar offers "Turn on notifications…"; only a tap calls push.enable.
      - after the first successful registration (per account) one hint: the home-screen web app may also notify, it can be turned off in Settings.
   3. Browser / home-screen web app: the existing web-push subscription; the backend picks kinds by the user's settings, collab.card included. ---- */
var CFI={bell:{{I:bell}}};
var CFPUSH={url:"/api/push/apns/subscribe",unurl:"/api/push/apns/unsubscribe",st:null,tok:null,reg:"",regKey:"",devId:null,busy:0,msg:"",test:null,uid:null};
function cfNat(){var n=window.NWEB_NATIVE;return!!(natIs()&&n&&n.caps&&n.caps.push&&typeof window.NWEB_NATIVE_CALL==="function")}
function cfLs(k,v){try{if(v===undefined)return localStorage.getItem(k);if(v===null)localStorage.removeItem(k);else localStorage.setItem(k,v)}catch(_){}return null}
/* register this device's token for the signed-in account (once per page load and account; force = after push.enable / a new token) */
function cfPushReg(st,force){var u=meU();if(!st||!st.token||!st.env||!st.topic){CFPUSH.reg=CFPUSH.reg==="ok"?"ok":"";return Promise.resolve(false)}CFPUSH.tok=st.token;
 if(!API.live||!u)return Promise.resolve(false);var key=u.id+"|"+st.token+"|"+st.env+"|"+st.topic;if(CFPUSH.regKey===key&&CFPUSH.reg==="busy"&&CFPUSH.p)return CFPUSH.p;   /* one registration in flight per account and token */
 if(!force&&CFPUSH.regKey===key&&CFPUSH.reg)return Promise.resolve(CFPUSH.reg==="ok");
 CFPUSH.regKey=key;CFPUSH.reg="busy";var b={token:st.token,env:st.env,topic:st.topic};if(st.device)b.device=String(st.device).slice(0,128);
 return CFPUSH.p=t056Register(key,b).then(function(r){var d=r.j&&r.j.device;CFPUSH.p=null;if(CFPUSH.regKey!==key)return false;CFPUSH.reg="ok";CFPUSH.devId=d&&d.id||null;cfDupHint(u);cfDevRe();cfNbPaint();return true},
  function(e){CFPUSH.p=null;if(CFPUSH.regKey!==key)return false;CFPUSH.reg=e&&(e.code==="apns_disabled"||e.status===404)?"off":"fail";CFPUSH.regKey=CFPUSH.reg==="fail"?"":key;cfSetRe(true);cfNbPaint();return false})}
/* unregister a token for the signed-in account; the promise says whether the backend confirmed it */
function cfPushUnreg(tok){if(!tok||!API.live||!meU())return Promise.resolve(false);
 return cfReq("POST",CFPUSH.unurl,{token:tok}).then(function(){if(tok===CFPUSH.tok){CFPUSH.reg="";CFPUSH.regKey="";CFPUSH.devId=null}if(meU())cfDevRe();return true},function(){return false})}
function cfDevRe(){cfSetRe(true);if(API.push.loadDevices)API.push.loadDevices().then(function(){cfSetRe(true)},noop)}   /* the device list on the settings page was read before this registration */
function cfDupHint(u){var k="nweb.cf.duphint."+u.id;if(cfLs(k))return;cfLs(k,"1");var d=document.createElement("div");d.className="glass cap toast cflong";d.setAttribute("role","status");d.textContent=t("cf.nb.dup");$("app").appendChild(d);glassUp();setTimeout(function(){d.remove()},7000)}   /* long enough to read (the usual toast is 1.6 s) */
/* the native state, read at every load and after every sign-in (imboot runs again then) */
function cfNatSync(){if(!cfNat()||!API.live||!meU())return Promise.resolve(null);var uid=meU().id;if(CFPUSH.uid!==uid){CFPUSH.uid=uid;CFPUSH.regKey="";CFPUSH.devId=null;CFPUSH.reg="";CFPUSH.p=null}
 return NWEB_NATIVE_CALL("push.status",{}).then(function(st){CFPUSH.st=st||null;var p=st&&st.revoked?cfPushUnreg(st.revoked):Promise.resolve();
   return p.then(function(){if(st&&st.state==="on")return cfPushReg(st)}).then(function(){cfNbPaint();cfSetRe(true);return st})},function(){return null})}
/* in the App, "notifications are on for this device" = this install is registered (the web-push subscription does not apply there; the
   settings groups' "this device has not turned notifications on" line reads API.push.on()). Installed lazily: API is built after this block. */
function cfOnHook(){if(!API.push||API.push._cf)return;var on0=API.push.on;API.push.on=function(){return cfNat()&&API.live?CFPUSH.reg==="ok":on0.apply(this,arguments)};API.push._cf=1}
var cf0boot=imboot;imboot=function(){var r=cf0boot.apply(this,arguments);cfOnHook();setTimeout(cfNatSync,0);return r};
/* sign out: unregister this device first, wait for the answer, then sign out (a notice when it could not be confirmed) */
var cf0so=signOut;signOut=function(){var a=arguments,self=this;if(!cfNat()||!API.live||!meU()||!CFPUSH.tok)return cf0so.apply(self,a);
 var done=false,go=function(ok){if(done)return;done=true;if(!ok)toast(t("cf.nb.unregFail"));cf0so.apply(self,a)};
 cfPushUnreg(CFPUSH.tok).then(go,function(){go(false)});setTimeout(function(){go(false)},8000)};
function cfPushOn(){if(!cfNat()||CFPUSH.busy)return;CFPUSH.busy=1;cfNbPaint();
 NWEB_NATIVE_CALL("push.enable",{}).then(function(st){CFPUSH.busy=0;CFPUSH.st=st||null;var k=st&&st.state||"failed";CFPUSH.msg=k;if(k==="on"||k==="pending")cfLs("nweb.cf.nb","done");
   (k==="on"?cfPushReg(st,true):Promise.resolve()).then(function(){cfNbPaint();cfSetRe(true)})},
  function(){CFPUSH.busy=0;CFPUSH.msg="failed";cfNbPaint()})}
addEventListener("nwebnative",function(e){var d=e.detail||{},p=d.payload||{};
 if(d.type==="push.token"){var st=Object.assign({},CFPUSH.st||{},{state:"on",token:p.token,env:p.env,topic:p.topic,device:p.device}),prev=p.previous&&p.previous!==p.token?p.previous:null;CFPUSH.st=st;
  (prev?cfPushUnreg(prev):Promise.resolve()).then(function(){return cfPushReg(st,true)}).then(function(){if(CFPUSH.msg==="pending")CFPUSH.msg="on";cfNbPaint();cfSetRe(true)})}
 else if(d.type==="push.revoked"){cfPushUnreg(p.token);if(p.reason==="denied"&&CFPUSH.st)CFPUSH.st.state="denied";cfNbPaint();cfSetRe(true)}
 else if(d.type==="push.received"&&p.testId&&CFPUSH.test&&CFPUSH.test.id===p.testId){clearTimeout(CFPUSH.test.t);CFPUSH.test.st="ok";cfSetRe(true)}});
/* "send a test notification" for the App: POST /api/push/test {testId}; the bridge's push.received with that testId = this device got it */
function cfNatTest(){if(CFPUSH.test&&CFPUSH.test.st==="wait")return;var id=imuuid().replace(/[^A-Za-z0-9_-]/g,"").slice(0,32),T={id:id,st:"wait"};CFPUSH.test=T;cfSetRe(true);
 T.t=setTimeout(function(){if(T.st==="wait"){T.st="miss";cfSetRe(true)}},30000);
 areq("POST","/api/push/test",{testId:id}).then(function(r){if(r&&r.sent===0&&T.st==="wait"){clearTimeout(T.t);T.st="miss";cfSetRe(true)}},function(e){clearTimeout(T.t);T.st="";toast(errText(e));cfSetRe(true)})}
/*{{POP:popups.js#nb}}*/
addEventListener("click",function(e){var b=e.target.closest&&e.target.closest("[data-cfnb]");if(!b)return;e.preventDefault();e.stopPropagation();var a=b.dataset.cfnb;
 if(a==="on")cfPushOn();else if(a==="set"){NWEB_NATIVE_CALL("push.openSettings",{}).then(null,noop)}else{cfLs("nweb.cf.nb","done");CFPUSH.msg="";var x=$("cfnb");if(x)x.remove()}},true);
/* Settings › Notifications in the native shell: "This device" is the App (the web-push rows do not apply there; pushState() says "n") */
function cfNatRows(){var st=CFPUSH.st||{},k=st.state||"",R0=[{k:"ro",t:t("push.status"),v:function(){var s2=CFPUSH.st||{},k2=s2.state||"";return t("cf.ps."+(k2==="on"?(CFPUSH.reg==="ok"?"onReg":CFPUSH.reg==="off"?"srvOff":CFPUSH.reg==="fail"?"failed":"onTok"):k2||"unknown"))}}],T=CFPUSH.test;
 if(k==="ask"||k==="failed"||!k)R0.push({k:"btn",t:t("cf.nb.turnOn"),prim:1,act:function(){cfPushOn();return 0}});
 else if(k==="denied")R0.push({k:"btn",t:t("cf.nb.openSet"),act:function(){NWEB_NATIVE_CALL("push.openSettings",{}).then(null,noop);return 0}});
 if(k==="on"&&CFPUSH.reg==="ok"){R0.push({k:"btn",t:t("push.test"),dis:function(){return!!(CFPUSH.test&&CFPUSH.test.st==="wait")},act:function(){cfNatTest();return 0}});
  if(T&&T.st)R0.push({k:"ro",t:t("push.ck.title"),v:T.st==="wait"?t("push.ck.wait"):T.st==="ok"?'<span class="sxbd ok">'+t("cf.ps.testOk")+"</span>":'<span class="sxbd off">'+t("push.ck.miss")+"</span>"})}
 return[{t:t("push.device"),r:R0,n:t(CFPUSH.reg==="off"?"cf.ps.noteOff":"cf.ps.note")}]}
var cfpr0=pushRows;pushRows=function(){if(cfNat()&&API.live)return cfNatRows();return cfpr0.apply(this,arguments)};
/* the device list: this App install is "This iPhone (App)"; other App installs say "(App)"; ids are kept as strings ("apns:<n>") */
var cfpd0=pushDevs;pushDevs=function(){var G=cfpd0.apply(this,arguments),D=API.push.devices();if(!D||!G.length||!D.length)return G;
 G[0].r.forEach(function(row,i){var d=D[i];if(!d||d.transport!=="apns")return;var me=CFPUSH.devId&&String(d.id)===String(CFPUSH.devId);row.t=imesc(me?t("cf.ps.thisApp"):t("cf.ps.app",{d:d.device||"iPhone"}));
  var a0=row.act;row.act=function(){var r=a0.apply(this,arguments);if(me){CFPUSH.reg="";CFPUSH.regKey="";CFPUSH.devId=null}return r}});return G};
function cfPushGroups(){if(typeof CFL==="undefined")return[];if(API.live&&!CFL.st)setTimeout(function(){if(!CFL.st&&pjCan())cfBoot()},0);if(!cfOn())return[];
 return[{pre:function(){return cfNat()||API.push.on()?"":t("notif.devOff")},t:t("notif.collab"),r:[pushSw("push.collab.card",t("notif.collab.card"))],n:t("notif.collab.note")}]}
function cfSetRe(open){try{if($("sx")){if(open){sxmk();sxdraw(0)}}else sxmk()}catch(_){}}
/* ---- "the PM replied to you": a PM line about a ticket / card / idea while its window is not open. The card on the board gets a dot and
   "PM replied", a bar says so with "Open", opening the window clears it (kept per account in this browser). Lines about a project or about
   nothing are in the thread: the bar offers the thread, and the thread button carries the chat's own unread dot. ---- */
CFL.pmNew=null;
function cfPmKey(r){if(!r||!r.kind)return null;if(r.kind==="ticket")return r.id;if(r.kind==="card"){var c=CBD.cd(CFS,r.id)||CFS.wd.filter(function(x){return x.id===r.id})[0];return c?c.ticket:null}if(r.kind==="idea")return"idea:"+r.id;return null}
function cfPmLoad(){var u=meU();if(!u)return{};if(!CFL.pmNew||CFL.pmNew._u!==u.id){var o={};try{o=JSON.parse(cfLs("nweb.cf.pmnew."+u.id)||"{}")||{}}catch(_){}CFL.pmNew=o;Object.defineProperty(o,"_u",{value:u.id,enumerable:false})}return CFL.pmNew}
function cfPmSave(){var u=meU(),o=CFL.pmNew;if(u&&o)cfLs("nweb.cf.pmnew."+u.id,JSON.stringify(o))}
function cfPmSeen(key){var o=cfPmLoad();if(o[key]){delete o[key];cfPmSave();cfPaint()}}
function cfPmMark(key,msgId){var o=cfPmLoad();if(!key||CB.det===key)return false;if(o[key]===msgId)return false;o[key]=msgId||1;cfPmSave();return true}
function cfPmName(key){if(key.indexOf("idea:")===0){var x=CBD.idf(CFS,key.slice(5));return key.slice(5)+(x?" "+x.title:"")}var tk=cbTix(key);return key+(tk?" "+tk.title:"")}
function cfPmArrived(m){var v=imc(CH.cur),r=m.collabRef,key=cfPmKey(r);if(!cfOn())return;
 if(key){if(CB.det===key)return;if(!cfPmMark(key,m.id))return;cfPaint();if($("cbB")&&CB.k===CH.cur&&!CB.chat)cbFlash({text:t("cf.pmr.fl",{x:cfPmName(key)}),go:key,goL:t("cf.pmr.go")})}
 else if($("cbB")&&CB.k===CH.cur&&!CB.chat&&String(m.conversationId||"")===String(CH.cur))cbFlash({text:t("cf.pmr.flChat",{name:pjPmName()}),chat:1})}
var cf0chev3=chev;chev=function(ev,d){var r=cf0chev3.apply(this,arguments);if(ev==="message.new"&&cfOn()&&d&&d.message){var m=d.message,s0=m.sender||{};if(s0.type&&s0.type!=="user"&&(m.collabRef||pjIs(imc(String(m.conversationId||"")))))cfPmArrived(m)}return r};
/* after a reload: the PM conversation's unread messages (the board keeps them unread until the thread is looked at) */
function cfPmScan(){var k=CFL.home,v=k&&imc(k),B=k&&imM(k);if(!v||!B||!B.items||!(+v.unread))return;var L=B.items.filter(function(m){return!m.mine&&!m._l&&m.collabRef}).slice(-(+v.unread)),ch=false;
 L.forEach(function(m){var key=cfPmKey(m.collabRef);if(key&&cfPmMark(key,m.id))ch=true});if(ch)cfPaint()}
var cf0open3=cbOpen;cbOpen=function(id){var r=cf0open3.apply(this,arguments);if(cfOn()&&id)cfPmSeen(String(id).indexOf("idea:")===0||/^T-/.test(id)?id:cfNorm(id)||id);return r};
var cf0chat3=cbChat;cbChat=function(on){if(on&&cfOn()){CFL.pmNew=null;var u=meU();if(u)cfLs("nweb.cf.pmnew."+u.id,null)}return cf0chat3.apply(this,arguments)};
function cfPmTag(key,h,anchor){var o=cfOn()&&cfPmLoad();if(!o||!o[key])return h;var i=h.indexOf(anchor);if(i<0)return h;i+=anchor.length;
 return h.slice(0,i)+'<i class="cbnew cfpmd" role="img" aria-label="'+t("cf.pmr.chip")+'"></i><span class="cbchip kit-tag kit-tag-badge pmr">'+t("cf.pmr.chip")+"</span>"+h.slice(i)}
var cf0kb=cbKbCard;cbKbCard=function(tk,prev){return cfPmTag(tk.id,cf0kb.apply(this,arguments),'<div class="cbk1h">')};
var cf0row=cbCardRow;cbCardRow=function(c){return cfPmTag(c.ticket,cf0row.apply(this,arguments),'<div class="cbc1h">')};
var cf0ic2=cbIdeaCard;cbIdeaCard=function(x){return cfPmTag("idea:"+x.id,cf0ic2.apply(this,arguments),'<div class="cbk1h">')};
var cf0paint4=cbPaint;cbPaint=function(){if(cfOn())cfPmScan();return cf0paint4.apply(this,arguments)};
/* the thread button's dot is the thread's own unread only (T-090: a reply waiting in a ticket window keeps its dot on that card, not on the thread button) */
/* his typed line shows in the window's talk at once ("handed to the PM" until the receipts come); the next detail fetch replaces it */
function cfSaidLocal(id,tx){var now=Date.now(),n={who:"me",at:now,text:tx,msg:null,receipt:"queued"};if(id.indexOf("idea:")===0){var x=CBD.idf(CFS,id.slice(5));if(x)x.chat.push(n)}else{var tk=cbTix(id);if(tk)(tk.talk=tk.talk||[]).push(n)}
 if(CB.det===id){cbPaintWin();cfTalkBottom()}}
/* a new PM line while the window is open: scroll to the latest (whatever path redrew the window) */
CFL.lastPm={};
/*{{LEGACY:s10}}*/
/*{{FD:feed-digest.js#f02}}*/
var fdResultPage,fdResultHold,fdResultCache;
function fdResultItems(){return fdnList().todo.filter(n=>n.msg)}
function fdResultUpdates(){var root=$("fdResultS");if(!root)return;var newer=fdResultItems().filter(n=>!root.ids.has(n.msg)),note=$("fdResultNew");note.textContent=newer.length?t("fd.result.new",{n:newer.length}):"";
 root.querySelectorAll("[data-result-ticket]").forEach(b=>{b.querySelector(".dgx-n").textContent=newer.some(n=>n.ticket===b.dataset.resultTicket)?t("fd.result.updated"):""})}
/* T-196: one sentence per matter (in progress rows go one-line only once they fold, so a short list reads whole), in three groups (needs you / done / in progress), worded by the model through the bridge on CS.
   Until the wording is back (or when it failed) the same groups show each matter's latest notice, so the sheet is never empty; the count in
   the header is the number of rows listed. Rows open their ticket; a row without a ticket points at its notice in the list. */
async function fdResultOpen(){var L=fdResultItems();if(!L.length)return;var ids=new Set(L.map(n=>n.msg)),key=JSON.stringify([...ids].sort()),title=t("fd.result.title"),range=t("fd.result.range0",{a:fdnWhen(L[L.length-1].at),b:fdnWhen(L[0].at),n:L.length});
 var root=cbGeneratedSheet("fdResultS",title,'<b class="rvnm t196hd"><span>'+title+'</span><small id="fdResultRange">'+imesc(range)+'</small></b><button type="button" data-l3x="fdResultS">'+t("common.done")+'</button>','<div class="cbpusb t196b" id="fdResultBody" aria-live="polite"><div class="empty pload">'+SPIN+t("cb.report.loading")+'</div></div><footer class="t196f"><p class="t196fn" id="fdResultNew"></p><button class="cbb pri press" type="button" id="fdResultAll" disabled>'+t("fd.result.all")+'</button></footer>',"t196sh");root.ids=ids;root.rangeArgs={a:fdnWhen(L[L.length-1].at),b:fdnWhen(L[0].at),n:L.length};root.querySelector("[data-l3x]").focus({preventScroll:true});
 await fdResultLoad(root,ids,key)}
function fdResultRow(r,plain){var tk=r.ticket&&cbTix(r.ticket),text=plain?[tk?cbColName(tk.g):"",r.title,r.text].filter(Boolean).join(" · "):r.text;
 return r.ticket?'<button type="button" class="dgx-row press" data-result-ticket="'+imesc(r.ticket)+'"><span class="kit-tag kit-tag-badge">'+imesc(r.ticket)+'</span><span class="dgx-t">'+imesc(text)+'</span><small class="dgx-n"></small>'+CBI.right+'</button>':
  '<button type="button" class="dgx-row press" data-result-msg="'+imesc(r.open)+'"><span class="kit-tag kit-tag-badge">'+t("fd.result.sys")+'</span><span class="dgx-t">'+imesc(text)+'</span>'+CBI.right+'</button>'}
function fdResultBodyHtml(v,ids){var plain=!v.lead,S=v.sections,sec=function(k,cls,ic,L,fold){var rows=L.map(r=>fdResultRow(r,plain)),more="";
  if(fold&&rows.length>6){more='<button type="button" class="dgx-more press" aria-expanded="false" data-result-more><span>'+imesc(t("fd.result.more",{n:rows.length-4}))+CBI.down+'</span></button>';rows=rows.map((h,i)=>i<4?h:h.replace('class="dgx-row press"','class="dgx-row press" hidden'))}
  return'<section class="dgx-sec'+cls+'"><h5>'+ic+imesc(t("fd.result."+k))+" · "+L.length+'</h5><div class="dgx-list'+(more?" is-compact":"")+'">'+rows.join("")+more+"</div></section>"},
  head=v.status==="pending"?'<div class="empty pload t196wd" role="status">'+SPIN+t("fd.result.wording")+"</div>":v.status==="failed"?'<div class="cbempty t196fail" role="status">'+CBI.warn+"<b>"+t("fd.result.fail")+"</b><span>"+imesc(t("fd.result.failNote",{n:ids.size}))+'</span><button type="button" class="cbb press" id="fdResultRetry">'+t("fd.result.retry")+"</button></div>":v.lead?'<p class="dgx-lead">'+imesc(v.lead)+"</p>":"";
 if(!v.matters)return'<div class="dgx"><p class="cbempty">'+t("fd.result.empty")+"</p></div>";
 return'<div class="dgx">'+head+(S.need.length?sec("need"," is-warn",cbTagIcon("inbox"),S.need):'<section class="dgx-sec is-warn"><h5>'+cbTagIcon("inbox")+imesc(t("fd.result.need"))+'</h5><p class="cbempty">'+CBI.done+"<span>"+t("fd.result.noNeed")+"</span></p></section>")+
  (S.done.length?sec("done"," is-done",CBI.done,S.done):"")+(S.doing.length?sec("doing"," is-doing",cbTagIcon("loader"),S.doing,true):"")+"</div>"}
async function fdResultLoad(root,ids,key,retry){var tries=0,v;
 try{for(;;){v=fdResultCache?.key===key?fdResultCache.v:(await cfReq("POST","/api/collab/result-summary",Object.assign({messages:[...ids]},retry&&!tries?{retry:true}:{}))).j;if(!root.isConnected)return;
   if(v.status==="pending"&&++tries>40)v=Object.assign({},v,{status:"failed"});   /* about 160 s: the bridge is not answering */
   fdResultPaint(root,ids,v);if(v.status!=="pending")break;await new Promise(r=>setTimeout(r,4000));if(!root.isConnected)return}
  if(v.status==="ready")fdResultCache={key,v}}
 catch(_){if(!root.isConnected)return;fdResultPaint(root,ids,v?Object.assign({},v,{status:"failed"}):null)}}
function fdResultPaint(root,ids,v){var B=$("fdResultBody");if(!B)return;var y=B.scrollTop,sig=JSON.stringify(v);if(root.sig===sig)return;root.sig=sig;   /* polling: repaint only when something changed */

 if(!v)B.innerHTML='<div class="cbempty t196fail" role="status">'+CBI.warn+"<b>"+t("fd.result.fail")+"</b><span>"+imesc(t("fd.result.failNote",{n:ids.size}))+'</span><button type="button" class="cbb press" id="fdResultRetry">'+t("fd.result.retry")+"</button></div>";
 else{B.innerHTML=fdResultBodyHtml(v,ids);B.scrollTop=y;var R=$("fdResultRange");if(R&&root.rangeArgs)R.textContent=t("fd.result.range",Object.assign({k:v.matters},root.rangeArgs))}
 $("fdResultAll").disabled=false;fdResultUpdates()}
async function fdResultRetry(b){var root=$("fdResultS");if(!root||b.disabled)return;b.disabled=true;fdResultCache=null;await fdResultLoad(root,root.ids,JSON.stringify([...root.ids].sort()),true)}
/* a row without a ticket: close the sheet and bring its notice into view in the list (it stays unread; the batch marks it) */
function fdResultMsg(id){var el=document.querySelector('[data-fdno="m-'+CSS.escape(id)+'"]');unlayer("fdResultS");if(!el)return;el.scrollIntoView({block:"center",behavior:fdnReduce()?"auto":"smooth"});el.focus({preventScroll:true})}
async function fdResultApply(b,receipt){if(b.disabled)return;b.disabled=true;var root=$("fdResultS");try{fdResultPage ||= crypto.randomUUID();var j=(await cfReq("POST","/api/collab/result-batch",Object.assign({page:fdResultPage},receipt?{receipt}:{messages:[...root.ids]}))).j,changed=new Set(j.read);
 cbS().msgs.forEach(m=>{if(changed.has(m.id)){m.unread=receipt?1:0;m.ra=receipt?null:Date.now()}});if(root&&root.isConnected)unlayer("fdResultS");cbPaint();cbFlash(receipt?null:{text:t("fd.result.receipt",{n:j.count}),resultReceipt:j.receipt})}catch(_){toast(t("fd.result.error"));b.disabled=false}}
addEventListener("click",function(e){var b=e.target.closest("#fdResultKey,#fdResultAll,#fdResultUndo,#fdResultRetry,[data-result-ticket],[data-result-msg],[data-result-more]");if(!b)return;e.preventDefault();e.stopImmediatePropagation();if(b.id==="fdResultKey")fdResultOpen();else if(b.id==="fdResultRetry")fdResultRetry(b);else if(b.dataset.resultMsg)fdResultMsg(b.dataset.resultMsg);else if(b.hasAttribute("data-result-more")){b.parentNode.querySelectorAll(".dgx-row[hidden]").forEach(x=>x.hidden=false);b.remove()}else if(b.dataset.resultTicket){fdResultHold={root:$("fdResultS"),y:$("fdResultBody").scrollTop,b};fdResultHold.root.remove();cbOpen(b.dataset.resultTicket,true)}else fdResultApply(b,b.id==="fdResultUndo"&&CB.flash.resultReceipt)},true);
/*{{FD:feed-digest.js#f03}}*/
/*{{LEGACY:s11}}*/
/*{{FD:feed-digest.js#f04}}*/
/*{{RU:rules-page.js#u1}}*/

function fdGo(id){cbOpen(id)}
/* the strip: lanes[].activity merged, newest first, at most 30 */
function taRows(tk){var L=tk.lanes,A=[];if(!L)return null;L.forEach(function(l,i){(l.activity||[]).forEach(function(a){A.push({at:cfMs(a.at),who:a.who||"",x:a.text||"",l:L.length>1?l.title||"":"",k:a.at+"|"+i+"|"+(a.kind||"")+"|"+String(a.text||"").slice(0,24)})})});
 A.sort(function(a,b){return b.at-a.at});return A.slice(0,30)}
function taHtml(tk){var A=taRows(tk);if(!A||!A.length)return"";var key="act:"+tk.id,open=!!CB.exp[key],S=TA.seen[tk.id],n=Date.now(),dup={};
 A.forEach(function(a){while(dup[a.k])a.k+="+";dup[a.k]=1});
 if(!S){S=TA.seen[tk.id]={};A.forEach(function(a){S[a.k]=0})}else A.forEach(function(a){if(S[a.k]==null)S[a.k]=n});
 var show=open?A:A.slice(0,3);
 return'<div class="cbact">'+(A.length>3?'<button type="button" class="cbact-h press" data-cbexp="'+key+'" aria-expanded="'+open+'"><span>'+t("ta.title")+"</span><small>"+t(open?"ta.less":"ta.more",{n:A.length})+"</small>"+CBI.down+"</button>":'<div class="cbact-h"><span>'+t("ta.title")+"</span></div>")+
  '<ol class="'+(open?"op":"cl")+'">'+show.map(function(a){return'<li class="cbfe-a'+(S[a.k]&&n-S[a.k]<1500?" cbfe-in":"")+'" data-cbfe="a:'+imesc(a.k)+'"><span class="cbfe-x"><b>'+imesc(a.who)+"</b> "+(a.l?"<em>"+imesc(a.l)+"</em> ":"")+imesc(a.x)+"</span><time>"+imesc(pjAgo(a.at))+"</time></li>"}).join("")+"</ol></div>"}
/*{{POP:popups.js#jb}}*/
// Explicit Apple Watch Handoff. Never put a draft in the URL, send it, or substitute a recipient.
window.NWEB_WATCH_CONTINUE=async function(target){
 var valid=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(x),k=target.conv,id=target.message,seq=target.seq;
 if(!API.live||!meU()||!valid(k)||!valid(id)||!Number.isSafeInteger(seq)||seq<1||CH.rec||CH.ed)return false;
 var draft=typeof target.draft==="string",file=target.file;
 if(draft===valid(file)||draft&&target.draft.length>64000)return false;
 function conflict(){return draft&&(!!CH.draft[k]&&CH.draft[k]!==target.draft||CH.cur===k&&(CH.ed||CH.rp&&CH.rp!==id||$("imta")&&$("imta").value&&$("imta").value!==target.draft)||BA.T["b:"+k]?.length||PJ.q)}
 if(conflict()||CH.rp&&(CH.cur!==k||CH.rp!==id))return false;
 try{
   var v=await imensure(k);if(!v||v.id!==k||draft&&!v.can?.send)return false;
   if(S.g!==3){rapply(["chat","list"]);draw();rsync()}
   if(CB.det)cbClose(true);imopen(k,seq);if($("cbB")&&CB.k===k&&!CB.chat)cbChat(true);
   var batch=imM(k),generation=batch.g;
   for(var n=0;n<100&&batch.busy&&batch.g===generation&&CH.cur===k;n++)await new Promise(r=>setTimeout(r,100));
   var m=imfm(k,id);if(batch.busy||batch.err||batch.g!==generation||CH.cur!==k||S.g!==3||!m||m.id!==id||m.seq!==seq||m.recalled||conflict())return false;
   imgoto(id,seq);
   if(draft){if(!$("imta"))return false;CH.rp=id;CH.draft[k]=target.draft;imPaintIn();return CH.rp===id&&$("imta")?.value===target.draft}
   var f=(m.attachments||[m.file]).find(f=>f&&f.id===file&&f.url==="/api/chat/files/"+file),row=document.querySelector('#immi [data-mid="'+CSS.escape(id)+'"]');if(!f||!row)return false;
   var control=Array.from(row.querySelectorAll('[data-bamedia],[data-imimg],a[download],audio')).find(el=>el.dataset.bamedia===f.url||el.dataset.imimg===id&&m.file?.id===file||el.getAttribute('href')===f.url||el.getAttribute('src')===f.url);
   if(!control)return false;control.scrollIntoView({block:"center"});control.focus({preventScroll:true});
   // Keep downloads and playback user-initiated; open the exact image/video viewer when available.
   if(control.hasAttribute('data-bamedia')||control.hasAttribute('data-imimg'))control.click();return true
 }catch(_){return false}
};
/*{{CHAT_ATTACHMENT_JS}}*/
function imAttachmentGroup(files,text,cls,transcript){
 return DQChatAttachments.render({files,text,transcript,bubbleClass:cls,captionClass:"immd",voiceLabel:t("chat.voice"),playLabel:t("common.play"),pauseLabel:t("common.pause"),progressLabel:t("video.progress"),icons:IC,renderText:pjMd,formatSize:fsize})
}
/* 素材库 mod.attachment-composer（.kit/web/attachment-composer.js 镜像，不要手改）：选文件、粘贴与拖入里取文件、拖入时判断有没有文件用它的 pick／filesOf／hasFiles。
   待发条的状态（本地草稿、视频分块续传与阶段提示、语音配图、卡片草稿）仍由下面的 ba* 管：素材库 0.2.0 还没有这几样。 */
/*{{KIT:attachment-composer.js}}*/
/* Collaborative composer: start the existing per-file uploads as files are added;
   Send waits for readiness and queues one ordered message with the captured context. */
var BA={T:{},n:0,tk:{},box:null,dz:null,dzt:0};
var BAMAX=10,BAI={x:{{I:x}},plus:{{I:plus}},alert:{{I:circle-alert}},retry:{{I:refresh-cw}}};
/* where photos can go: the PM conversation's own bar (board or its full thread; not while editing a message), or the open ticket / idea window */
function baPm(){return!!(S.g===3&&cbOn()&&(svIs(CH.cur)||cbProj()&&CB.k===CH.cur))}
function baBarOn(){return baPm()&&!CB.det&&!CH.ed&&!!$("imta")}
function baWinOn(){return S.g===3&&cbOn()&&!!CB.det&&CB.det!=="proj"&&!!$("cbsy")&&!!baConv("cbsy",CB.det)}
function baConv(box,det){
 if(box!=="cbsy")return CH.cur;
 if(!cfOn())return CB.k;
 var item=det.indexOf("idea:")===0?CBD.idf(CFS,det.slice(5)):cbCardOf(det,null,true)||cbTix(det),p=item&&item.p&&cbPj(item.p);
 return p&&p.convUid||CFL.home
}
function baKey(box){return box==="cbsy"?"w:"+baConv(box,CB.det)+":"+CB.det:"b:"+CH.cur}
function baList(box){var k=baKey(box),L=BA.T[k]||(BA.T[k]=[]);if(L.voice&&!L.voice.sending&&L.voice.rec!==CH.rec)delete L.voice;return L}
function baResetTrays(){Object.values(BA.T).forEach(function(L){clearTimeout(L.nt);L.forEach(function(it){if(it.ab)it.ab();URL.revokeObjectURL(it.url)})});BA.T={}}
function baFind(id){var r=null;Object.keys(BA.T).forEach(function(k){BA.T[k].forEach(function(it){if(it.id===id)r=it})});return r}
function baBoxOf(it){return it.key.indexOf("w:")===0?"cbsy":"imta"}
function baCur(box){return box==="cbsy"?baWinOn()&&baKey("cbsy"):baBarOn()&&baKey("imta")}
function baMax(){return API.live&&CFG.chat&&CFG.chat.maxUploadBytes||30*1048576}
function baMb(n){return Math.floor(n/1048576)}
function baVideo(f){return /^(video\/mp4|video\/quicktime)$/.test(f.type||"")||(!f.type||f.type==="application/octet-stream")&&/\.(mp4|mov)$/i.test(f.name||"")}
/* ---- adding ---- */
function baAdd(box,files){var L=baList(box),key=baKey(box),k=baConv(box,CB.det),draftAdv=box!=="cbsy"&&advDraft(k),max=baMax(),big=0,videoBig=0,many=0;if(!k||L.sending||L.auto||L.voice)return;
 [].forEach.call(files||[],function(f){if(!f)return;var video=baVideo(f),image=IMGT.test(f.type||"");if(f.size>(video?2*1024*1024*1024:max)){if(video)videoBig++;else big++;return}if(L.length>=BAMAX){many++;return}
  var it={id:"ba"+(++BA.n),key:key,k:k,cid:draftAdv?null:k,f:f,url:URL.createObjectURL(f),st:"up",p:0,fid:null,w:null,h:null,err:null};
  it.video=video;it.kind=image?"image":"file";
  if(image)try{var im=new Image();im.onload=function(){it.w=im.naturalWidth;it.h=im.naturalHeight};im.src=it.url}catch(_){}
  L.push(it);if(it.cid)baUp(it);else it.st="ok"});
 var msg=[];if(big)msg.push(t("ba.e.big",{n:big,mb:baMb(max)}));if(videoBig)msg.push(t("ba.e.videoBig"));if(many)msg.push(t("ba.e.many",{n:BAMAX}));
 if(msg.length)baNote(box,msg.join(" "));else if(L.note){L.note=null};baPaint(box)}
/* a sentence that has to stay readable (a toast is gone after 1.6 s): shown in the tray's status line for 8 s, read out (role=status) */
function baNote(box,x,tip){var L=baList(box),key=baKey(box);L.note=x;L.tip=!!tip;clearTimeout(L.nt);L.nt=setTimeout(function(){var M=BA.T[key];if(M&&M.note===x){M.note=null;baPaint(box)}},8000);baPaint(box)}
/* One resumable session per selection. Every retry asks the server which parts survived,
   including when the reply to the final part or complete was lost. */
function baVideoUUID(){if(crypto.randomUUID)return crypto.randomUUID();var a=crypto.getRandomValues(new Uint8Array(16));a[6]=a[6]&15|64;a[8]=a[8]&63|128;
 var h=Array.from(a,function(b){return b.toString(16).padStart(2,"0")}).join("");return [h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20)].join("-")}
function baVideoUpload(it){
 var file=it.f,part=8*1024*1024,count=Math.ceil(file.size/part),base="/api/chat/conversations/"+encodeURIComponent(it.cid)+"/video-uploads/"+(it.uploadId||(it.uploadId=baVideoUUID()));
 var stopped=false,xhr=null,wake=null,tries=0;
 function phase(s){if(it.phase!==s){it.phase=s;baPaint(baBoxOf(it))}}
 function request(method,path,body,progress){return new Promise(function(resolve,reject){
  if(stopped)return reject(aerr(0,"aborted"));if(!imonline())return reject(aerr(0,"network"));
  var x=xhr=new XMLHttpRequest();x.open(method,base+path);var idle;function heartbeat(){clearTimeout(idle);idle=setTimeout(function(){x.abort()},120000)}
  x.onloadend=function(){clearTimeout(idle)};heartbeat();x.setRequestHeader("Accept","application/json");
  if(body!=null)x.setRequestHeader("Content-Type",progress?"application/octet-stream":"application/json");
  if(progress)x.upload.onprogress=function(e){heartbeat();progress(e.loaded)};
  x.onload=function(){var j;try{j=JSON.parse(x.responseText)}catch(_){}if(x.status>=200&&x.status<300)resolve(j);else reject(aerr(x.status,j&&j.error&&j.error.code||"http_"+x.status))};
  x.onerror=x.ontimeout=function(){reject(aerr(0,"network"))};x.onabort=function(){reject(aerr(0,stopped?"aborted":"network"))};x.send(body)
 })}
 function offline(){phase("offline");if(xhr)xhr.abort();if(wake)wake()}
 function online(){if(wake)wake()}
 function delay(ms){return new Promise(function(resolve){var timer;wake=function(){clearTimeout(timer);wake=null;resolve()};if(ms!=null)timer=setTimeout(wake,ms)})}
 async function run(){while(!stopped){try{
  if(!imonline()){tries=Math.max(tries,1);phase("offline");await delay(null);continue}
  phase(tries?"resume":"upload");var state=await request("PUT","",JSON.stringify({name:file.name,size:file.size}));
  if(state&&state.file&&state.file.id)return state;if(!state||!Array.isArray(state.received))throw aerr(502,"bad_receipt");
  var have=new Set(state.received),done=0;function size(i){return Math.min(part,file.size-i*part)}
  for(var i=0;i<count;i++)if(have.has(i))done+=size(i);
  function progress(bytes){it.p=Math.min(.99,bytes/file.size||0);baProg(it)}progress(done);
  for(var i=0;i<count;i++){if(have.has(i))continue;var chunk=file.slice(i*part,(i+1)*part);
   await request("PUT","/parts/"+i,chunk,function(n){progress(done+Math.min(n,chunk.size))});done+=chunk.size;progress(done);tries=0}
  var r=await request("POST","/complete",null);if(!r||!r.file||!r.file.id)throw aerr(502,"bad_receipt");return r
 }catch(e){if(stopped||!(svcDown(e)||e.status===408||e.status===429||e.status>=500))throw e;
  phase(imonline()?"waiting":"offline");await delay(imonline()?svcWait(tries++):null);tries=Math.max(tries,1)
 }}throw aerr(0,"aborted")}
 addEventListener("offline",offline);addEventListener("online",online);
 return {p:run().finally(function(){removeEventListener("offline",offline);removeEventListener("online",online)}),abort:function(){stopped=true;if(xhr)xhr.abort();if(wake)wake()}}
}
function baUp(it){it.st="up";if(!it.uploadId)it.p=0;it.err=null;var U;try{U=it.video&&API.live?baVideoUpload(it):API.chat.upload(it.cid,it.f,it.kind,null,function(p){it.p=p;baProg(it)})}catch(e){U={p:Promise.reject(e),abort:noop}}it.ab=U.abort;
 U.p.then(function(r){if(!baFind(it.id))return;it.ab=null;it.st="ok";it.file=r.file;it.fid=r.file.id;it.p=1;baPaint(baBoxOf(it));baGo(it.key)},
  function(e){it.ab=null;if(!baFind(it.id)||e&&e.code==="aborted")return;it.err=e;it.st=e&&(e.status===413||e.code==="file_too_large"||e.code==="bad_file_type"||e.code==="bad_request")?"bad":"fail";
   var A=BA.T[it.key].auto;if(A&&(it.st==="bad"||!BA.T[it.key].some(function(x){return x.uploadId}))){BA.T[it.key].auto=null;baBack(it.key,A)}baPaint(baBoxOf(it))})}
function baRm(it){var L=BA.T[it.key];if(!L||L.sending)return;if(it.ab)try{it.ab()}catch(_){}var i=L.indexOf(it);if(i>=0)L.splice(i,1);try{URL.revokeObjectURL(it.url)}catch(_){}baPaint(baBoxOf(it));if(L.auto||L.voice)baGo(it.key)}
function baState(it){if(it.st==="up"&&it.uploadId)return t("ba.progress."+(it.phase||"upload"),{p:Math.floor(it.p*100)});return it.st==="up"?t("ba.st.up"):it.st==="ok"?t("ba.st.ok"):it.st==="bad"?t("ba.st.bad",{x:baWhy(it)}):t("ba.st.fail")}
function baWhy(it){var e=it.err||{};return e.status===413||e.code==="file_too_large"?(it.video?t("ba.e.videoBig"):t("ba.why.big",{mb:baMb(baMax())})):e.code==="bad_file_type"?t("ba.why.type"):errText(e)}
/* ---- the tray: thumbnails above the text (bar: inside #imin above the input row; window: above the say row) ---- */
function baTrayH(box){var L=baList(box),A=L.auto,nf=L.filter(function(x){return x.st==="fail"||x.st==="bad"}).length,cls=box==="cbsy"?"w":"b";if(!L.length&&!L.note)return"";
 var h='<div class="batr batr-'+cls+(cls==="b"?" glass":"")+(A?" wait":"")+'" id="batr-'+cls+'"><div class="bas" role="list" aria-label="'+imesc(t("ba.tray",{n:L.length}))+'">'+L.map(function(it,i){var lab=t("ba.item",{i:i+1})+t("cb.paren",{x:baState(it)});
  return'<div class="ba1 st-'+it.st+'" role="listitem" data-baid="'+it.id+'"><button type="button" class="ba1i press" data-bapv="'+it.id+'" aria-label="'+imesc(lab)+'">'+(it.kind==="image"?'<img src="'+imesc(it.url)+'" alt="">':'<span class="ba1v">'+(it.video?IC.video:IC.file)+"<span>"+imesc(it.f.name||"")+'</span></span>'+(it.video?'<video src="'+imesc(it.url)+'#t=0.1" muted playsinline preload="metadata"></video>':""))+
   (it.st==="up"?'<i class="bapr" style="--p:'+(it.p||0)+'"></i>':"")+(it.st==="fail"?'<i class="bafx">'+BAI.retry+"</i>":it.st==="bad"?'<i class="bafx bad">'+BAI.alert+"</i>":"")+
   '</button><button type="button" class="ba1x" data-bax="'+it.id+'" aria-label="'+imesc(t("ba.rm",{i:i+1}))+'">'+BAI.x+"</button></div>"}).join("")+"</div>";
 var active=L.find(function(it){return it.st==="up"&&it.uploadId&&(it.phase==="waiting"||it.phase==="offline")})||L.find(function(it){return it.st==="up"&&it.uploadId});
 var m=(L.note&&!L.tip?L.note:null)||(A&&!nf?t("ba.wait"):L.note)||(nf?t(L.some(function(x){return x.st==="fail"})?"ba.line.fail":"ba.line.bad",{n:nf}):t("ba.videoLimit"));
 return(L.length?h:h.replace(/<div class="bas"[^>]*><\/div>$/,""))+'<p class="bamsg'+((nf||L.note&&!L.tip)&&!A?" err":"")+'" role="status">'+(active&&!nf&&(!L.note||L.tip)?'<span data-baprogress="'+active.id+'">'+imesc(baState(active))+'</span>'+(A||L.voice?" · "+imesc(t("ba.sendWhenReady")):""):imesc(m))+"</p></div>"}
function baPaint(box){if(box==="cbsy"){baPaintW();return}var nIn=$("imin"),row=nIn&&nIn.querySelector(":scope>.im-composer-row"),old=$("batr-b"),on=baBarOn(),h=on?baTrayH("imta"):"";
 if(!row){return}if(!h){if(old){old.remove();iminh()}baBtn();return}
 if(!old||old.dataset.h!==h){var d=document.createElement("div");d.innerHTML=h;var n=d.firstChild;n.dataset.h=h;if(old)old.replaceWith(n);else nIn.insertBefore(n,row)}
 else if(old.nextSibling!==row)nIn.insertBefore(old,row);
 iminh();baBtn();glassUp&&glassUp()}
function baPaintW(){var W=$("cbW"),say=W&&W.querySelector(".cbsay"),old=$("batr-w");if(!say){if(old)old.remove();return}
 var on=baWinOn();if(on&&!$("baaddw")){var b=document.createElement("button");b.type="button";b.className="glass round press baadd";b.id="baaddw";b.setAttribute("aria-label",t("ba.add"));b.innerHTML=BAI.plus;say.insertBefore(b,say.firstChild)}
 var h=on?baTrayH("cbsy"):"";if(!h){if(old)old.remove()}
 else if(!old||old.dataset.h!==h||old.nextSibling!==say){var d=document.createElement("div");d.innerHTML=h;var n=d.firstChild;n.dataset.h=h;if(old)old.remove();say.parentNode.insertBefore(n,say)}
 baSyBtn()}
/* Keep the native hold gesture on the microphone and add a separate Send key. */
function baButtons(box){
 var win=box==="cbsy",active=win?baWinOn():baBarOn(),mic=$(win?"cbsyb":"imgo"),id=win?"baSendW":"baSendB",send=$(id),input=$(box)?.parentElement,
  files=active&&baList(box).length,changed=false;
 if(!mic||!files){
  changed=!!send;
  if(send){send.remove();if(win)ba0syb();else ba0btn()}
 }else{
  if(!send){
   send=document.createElement("button");send.type="button";send.id=id;
   send.className=win?"imsend go press":"imsend go";send.innerHTML=IC.up;
   send.setAttribute("aria-label",t(win?"cb.r.send":"common.send"));input.after(send);changed=true
  }
  if(win){mic.classList.add("mic");mic.classList.remove("go")}else{mic.dataset.go="false";mic.classList.remove("go")}
  mic.innerHTML=IC.wave;mic.setAttribute("aria-label",t("chat.rec.holdToTalk"))
 }
 if(input&&mic){
  if(active&&mic.classList.contains("go")){if(mic.parentNode===input){input.after(mic);changed=true}}
  else if(mic.parentNode!==input){input.insertBefore(mic,win?null:$("vlhf"));changed=true}
 }
 if(changed){if(win)taGrow($(box));else imgrow()}
}
function baBtn(){baButtons("imta")}
function baSyBtn(){baButtons("cbsy")}
/* ---- sending ---- */
function baText(box){var ta=$(box);return ta?ta.value.replace(/\s+$/,""):""}
function baSetText(box,x){var ta=$(box);if(!ta)return;ta.value=x;if(box==="imta"){CH.draft[CH.cur]=x;imgrow();imbtn()}else{cbSyBtn()}try{ta.dispatchEvent(new Event("input",{bubbles:true}))}catch(_){}}
/* the held text goes back into the box when the send could not happen (in front of anything typed since) */
function baBack(key,A){var box=key.indexOf("w:")===0?"cbsy":"imta";if(baCur(box)!==key)return;if(!A.cardDraft&&A.text){var cur=baText(box);baSetText(box,cur.trim()?A.text+"\n"+cur:A.text)}baNote(box,t("ba.e.notSent",{n:BA.T[key].filter(function(x){return x.st!=="ok"}).length}))}
function baCardDraft(box,ref){return cfOn()&&box==="cbsy"&&ref?.kind==="card"?{key:dqdWKey(CB.det),text:$(box).value}:null}
/* true = handled (sent, or held / refused with a message) */
function baSend(box){var key=baCur(box);if(!key)return false;var L=BA.T[key];if(!L||!L.length)return false;
 if(L.voice){baFinishVoice(key);return true}
 var nf=L.filter(function(x){return x.st==="fail"||x.st==="bad"}).length;if(nf){baNote(box,t("ba.e.notSent",{n:nf}));return true}
 if(L.auto||L.sending||box==="cbsy"&&cfCardSending(CB.det))return true;var tx=baText(box),ref=cbMessageRef(box,CB.det),cardDraft=baCardDraft(box,ref);
 if(L.some(function(x){return x.st==="up"})){L.auto={text:tx,det:CB.det,ref:ref,cardDraft:cardDraft};if(tx&&!cardDraft)baSetText(box,"");baPaint(box);return true}
 baDo(box,key,tx,CB.det,ref,null,cardDraft);return true}
/* an upload finished: if Send was pressed and everything is up now, send */
function baGo(key){var L=BA.T[key];if(!L)return;
 if(L.voice){baFinishVoice(key);return}
 if(!L.auto)return;if(!L.length){var A0=L.auto;L.auto=null;var bx=key.indexOf("w:")===0?"cbsy":"imta";if(!A0.cardDraft&&A0.text&&baCur(bx)===key)baSetText(bx,A0.text);baPaint(bx);return}
 if(L.some(function(x){return x.st!=="ok"}))return;var A=L.auto;L.auto=null;var box=key.indexOf("w:")===0?"cbsy":"imta";
 baDo(box,key,A.text,A.det,A.ref,null,A.cardDraft)}   /* what he typed after pressing Send stays in the box for the next message */
/* Keep the destination and text from the original Send, not the current screen after uploads finish. */
function baDo(box,key,tx,det,ref,recording,cardDraft){var L=BA.T[key],k=L.length?L[0].k:baConv(box,det);
 if(!imc(k)){
  if(L.opening)return;L.opening=true;
  imensure(k).then(function(){L.opening=false;if(BA.T[key]!==L||recording&&CH.rec!==recording.rec)return;baDo(box,key,tx,det,ref,recording,cardDraft)},function(e){L.opening=false;delete L.voice;toast(errText(e))});return
 }
 if(box!=="cbsy"&&advDraft(k)){
  L.forEach(function(it){imsend(k,{kind:it.kind,file:{id:null,kind:it.kind,mime:it.f.type,filename:it.f.name,size:it.f.size,url:it.url,width:it.w,height:it.h}},it.f)});
  BA.T[key]=[];
  if(tx){baSetText(box,tx);imsendText()}
  baPaint(box);return
 }
 var attachments=L.map(function(it){return{id:it.fid,kind:it.kind,mime:it.file?it.file.mime:it.f.type,filename:it.f.name||it.kind,size:it.f.size,url:it.url}});
 var fileIds=L.map(function(it){return it.fid}),draft=tx.trim()?{b:box==="cbsy"?dqdWKey(det):"im:"+k,v:tx}:null;
 function commit(){BA.T[key]=[];
  if(baCur(box)===key){if(tx&&baText(box)===tx)baSetText(box,"");if(ref&&ref.kind==="card")cbDraft(ref.id).fix=false;baPaint(box)}
 }
 function cardDone(e){delete L.sending;delete L.voice;
  if(e){if(recording)cfVoiceBack(det,recording);cfSendFail(e,det,ref);return}
  BA.T[key]=[];cfCardDraftSent(det,ref,cardDraft.key,cardDraft.text);if(baCur(box)===key)baPaint(box)
 }
 if(cardDraft){if(L.sending||cfCardSending(det))return;L.sending=true}
 if(recording){
  L.voice.sending=true;
  imrecSend(null,{attachments:attachments,fileIds:fileIds,text:tx,draft:draft,k:k,det:box==="cbsy"?det:null,done:cardDraft?cardDone:null,commit:function(){if(box==="cbsy"&&CB.vw===recording.window)CB.vw=null;commit()},release:function(){delete L.voice}});
  return
 }
 if(cardDraft){imsend(k,{kind:"text",attachments:attachments,fileIds:fileIds,text:tx,_cr:ref,_ct:det,_cardDone:cardDone});return}
 commit();
 if(box==="cbsy"&&!cfOn()&&det)baDemoSaid(det,[baTok({files:attachments,text:tx})]);
 DQD.src=draft;imsend(k,{kind:"text",attachments:attachments,fileIds:fileIds,text:tx,_cr:ref,_ct:box==="cbsy"?det:null});DQD.src=null;
 toast(t(box==="cbsy"?"cb.said":"ba.sent",{name:pjPmName()}))}
/* Keep the stopped recorder in preview until every accompanying attachment is ready.
   Retrying a failed upload resumes this send. Discarding the recording cancels it. */
function baSendRecorded(src){
 if(src==="cb"&&CB.vw&&(CB.vw.draft||CB.vw.it!=null))return false;
 var box=src==="cb"?"cbsy":"imta",key=baCur(box),rec=CH.rec;
 if(!rec||!key)return false;var L=baList(box),tx=baText(box);
 var ref=cbMessageRef(box,CB.det),cardDraft=baCardDraft(box,ref);
 if(!L.length&&!tx.trim()&&!cardDraft)return false;
 if(rec.on)imrecPause();
 if(L.length>=BAMAX){baNote(box,t("ba.e.voiceRoom",{n:BAMAX}));return true}
 if(L.voice||L.sending||cardDraft&&cfCardSending(CB.det))return true;
 rec.cardRef=ref;
 L.voice={rec:rec,box:box,det:CB.det,window:CB.vw,text:tx,cardDraft:cardDraft};baFinishVoice(key);return true
}
function baFinishVoice(key){
 var L=BA.T[key],pair=L.voice;
 if(!pair||pair.sending)return;
 if(CH.rec!==pair.rec||baCur(pair.box)!==key){delete L.voice;return}
 if(L.some(function(it){return it.st!=="ok"}))return;
 baDo(pair.box,key,pair.text,pair.det,pair.rec.cardRef,pair,pair.cardDraft)
}
/* demo: the photos join "what you said" of the ticket / the idea talk (live: the backend's lines, see cfTalkH below) */
function baDemoSaid(det,toks){var s=cbS();if(det.indexOf("idea:")===0){var x=CBD.idf(s,det.slice(5));if(x)toks.forEach(function(tk){x.chat.push({who:"me",text:tk,at:Date.now()})})}
 else{var tk=cbTix(det);if(!tk)return;toks.forEach(function(tok){(tk.notes=tk.notes||[]).push({at:Date.now(),text:tok,rc:t("cb.rc.seen")})})}s.v++;if(CB.det===det)cbPaintWin()}
function baTok(o){var k="ba106x"+(++BA.n)+"x";BA.tk[k]=o;return k}
var ba0btn=imbtn;imbtn=function(){var r=ba0btn.apply(this,arguments);baBtn();return r};
var ba0st=imsendText;imsendText=function(){if(baBarOn()&&baList("imta").length){baSend("imta");return}return ba0st.apply(this,arguments)};
var ba0say=cbSay;cbSay=function(id){if(baWinOn()&&baList("cbsy").length){baSend("cbsy");return}return ba0say.apply(this,arguments)};
/* T-064 (产品决定): the new-idea window has the chat's input bar. Send notes the idea (POST /api/collab/ideas, text or the voice turned into
   text); photos added with "+" then go to the PM as that idea's photos (image messages with collabRef idea). Photos alone: the idea says "[photo]". */
var cfNsay=cbSay;cbSay=function(id){if(id!=="idea:+"||!cfOn())return cfNsay.apply(this,arguments);
 var ta=$("cbsy"),key=baCur("cbsy"),L=key&&BA.T[key]||[];if(!ta)return;
 if(!L.length){cfNewIdea(ta);return}
 var nf=L.filter(function(x){return x.st==="fail"||x.st==="bad"}).length;if(nf){baNote("cbsy",t("ba.e.notSent",{n:nf}));return}
 if(L.some(function(x){return x.st==="up"})){L.ideaAuto=1;baNote("cbsy",t("ba.wait"));return}
 if(!ta.value.trim()){ta.value=t("ba.photo");CFL.nw=ta.value}
 cfNewIdea(ta,function(x){baDo("cbsy",key,"","idea:"+x.id,{kind:"idea",id:x.id})})};
var cfNbs=baSend;baSend=function(box){if(box==="cbsy"&&CB.det==="idea:+"&&cfOn()){cbSay("idea:+");return true}return cfNbs.apply(this,arguments)};
var cfNgo=baGo;baGo=function(key){var L=BA.T[key];if(L&&L.ideaAuto&&CB.det==="idea:+"&&key===baCur("cbsy")&&!L.some(function(x){return x.st==="up"})){L.ideaAuto=0;cbSay("idea:+");return}return cfNgo.apply(this,arguments)};
var ba0syb=cbSyBtn;cbSyBtn=function(){var r=ba0syb.apply(this,arguments);baSyBtn();return r};
var ba0in=imPaintIn;imPaintIn=function(){var r=ba0in.apply(this,arguments);try{baPaint("imta")}catch(_){}return r};
var cbi0win=cbPaintWin;cbPaintWin=function(){var r=cbi0win.apply(this,arguments);var W=$("cbW");if(W&&W.querySelector(".cbisay")){[].forEach.call(W.querySelectorAll("textarea[data-cbin]"),taGrow);window.glassUp&&glassUp()}return r};   /* T-136 item bars */
var ba0win=cbPaintWin;cbPaintWin=function(){var r=ba0win.apply(this,arguments);try{baPaintW();baThumbs();if($("cbW")&&$("cbW").querySelector(".cbsay"))glassUp()}catch(_){}return r};
var ba0cbp=cbPaint;cbPaint=function(){var r=ba0cbp.apply(this,arguments);try{baPaint("imta")}catch(_){}return r};
/* Convert the in-memory demo note; live cards receive attachment descriptors from their own detail API. */
function baThumbs(){var W=$("cbW");if(!W)return;var tw=document.createTreeWalker(W,NodeFilter.SHOW_TEXT,null),hit=[],n;while((n=tw.nextNode()))if(/ba106x\d+x/.test(n.nodeValue))hit.push(n);
 hit.forEach(function(n){var o=BA.tk[/ba106x\d+x/.exec(n.nodeValue)[0]];if(!o)return;var t0=document.createElement("template");t0.innerHTML=imAttachmentGroup(o.files,o.text,"");n.parentNode.replaceChild(t0.content,n)})}
/* ---- the system picker ---- */
function baPick(box){baNote(box,t("ba.videoLimit"),1);BA.box=box;DQAttachComposer.pick({},function(f){var bx=BA.box;if(bx&&baCur(bx))baAdd(bx,f)},imPickOpen)}
/* clicks: window capture. b90 eats every click inside the board / window, but other window listeners still run; the chat's own handlers
   (document) must not see the bar's "+" and the empty send key while photos are on the board */
addEventListener("click",function(e){var tg=e.target;if(!tg.closest)return;var b=tg.closest("button");if(!b)return;var d=b.dataset||{};
 var eat=function(){e.preventDefault();e.stopPropagation()};
 if(b.id==="imadd"&&baBarOn()){eat();baPick("imta");return}
 if(b.id==="baaddw"&&baWinOn()){eat();baPick("cbsy");return}
 if(b.id==="baSendW"){eat();baSend("cbsy");return}
 if(b.id==="baSendB"&&baBarOn()&&baList("imta").length){eat();baSend("imta");return}
 if(d.bax){eat();var it=baFind(d.bax);if(it)baRm(it);return}
 if(d.bamedia){eat();var list=d.bavideo?[b]:Array.from(b.closest(".dq-chat-attachments").querySelectorAll("[data-bamedia]:not([data-bavideo])"));cbLb(list.map(function(btn){return{u:btn.dataset.bamedia,c:btn.getAttribute("aria-label"),video:!!btn.dataset.bavideo}}),list.indexOf(b),null,!!b.closest("#immi"));return}   /* T-230: from a conversation's messages, the viewer may dock beside it (cbLbDockOk) */
 if(d.bapv){eat();var x=baFind(d.bapv);if(!x)return;if(x.st==="fail"){baUp(x);baPaint(baBoxOf(x));return}if(x.st==="bad"){baNote(baBoxOf(x),baWhy(x));return}
  if(!x.video&&x.kind!=="image")return;var L=x.video?[x]:(BA.T[x.key]||[]).filter(function(y){return y.kind==="image"});cbLb(L.map(function(y,j){return{u:y.url,c:y.video?y.f.name:t("ba.item",{i:j+1}),video:y.video}}),L.indexOf(x));return}
 if(d.baimg){eat();var sec=b.closest(".cbs")||$("cbW"),A=[].slice.call(sec.querySelectorAll("[data-baimg]"));cbLb(A.map(function(y){return{u:y.dataset.baimg,c:""}}),A.indexOf(b));return}},true);
/* paste: an image on the clipboard goes into the tray of that box; text in the same paste still lands as text */
document.addEventListener("paste",function(e){var tg=e.target,box=tg&&tg.id==="imta"&&baBarOn()?"imta":tg&&tg.id==="cbsy"&&baWinOn()?"cbsy":null;if(!box)return;var cd=e.clipboardData;if(!cd)return;
 var F=DQAttachComposer.filesOf(cd);if(!F.length)return;
 var ty=[].slice.call(cd.types||[]);if(ty.indexOf("text/plain")<0)e.preventDefault();baAdd(box,F)},true);
/* drag and drop (computer): files dragged anywhere over the PM conversation go to the window's box when one is open, else to the bar.
   The box that will take them is highlighted only while files are over the page and only when they can be taken (HIG: Drag and drop) */
function baDzBox(){return baWinOn()?"cbsy":baBarOn()?"imta":null}
function baDzEl(box){return box==="cbsy"?($("cbW")||{}).querySelector&&$("cbW").querySelector(".cbsay"):document.querySelector("#imir .imbox")}
function baDz(on){var box=on?baDzBox():null,el=box&&baDzEl(box);if(BA.dz&&BA.dz!==el)BA.dz.classList.remove("badz");BA.dz=el||null;if(el)el.classList.add("badz")}
document.addEventListener("dragover",function(e){if(!baDzBox()||!e.dataTransfer||[].indexOf.call(e.dataTransfer.types||[],"Files")<0)return;e.preventDefault();var ok=DQAttachComposer.hasFiles(e.dataTransfer,function(){return true});
 e.dataTransfer.dropEffect=ok?"copy":"none";clearTimeout(BA.dzt);baDz(ok);BA.dzt=setTimeout(function(){baDz(false)},180)},true);
document.addEventListener("drop",function(e){if(!baDzBox()||!e.dataTransfer||[].indexOf.call(e.dataTransfer.types||[],"Files")<0)return;e.preventDefault();e.stopPropagation();clearTimeout(BA.dzt);baDz(false);
 var box=baDzBox();if(box)baAdd(box,DQAttachComposer.filesOf(e.dataTransfer))},true);
document.addEventListener("dragleave",function(e){if(!e.relatedTarget){clearTimeout(BA.dzt);baDz(false)}},true);
/* ================= T-275 (2026-11-30): 记灵感 quick entries, first block (iPhone share sheet, shortcuts, settings choice) =================
   The share extension, the two shortcuts and the shell's capture sheet live in the iOS shell (ios/Packages/DigitaqIdeaKit, shared with Sora);
   they keep what could not be sent in the shell's queue and upload it when the network is back. This page only:
   - says how many wait on this iPhone in the ideas column ("待上传 N 条"; NWEB_NATIVE.caps.idea.pending, then nwebnative idea.pending);
   - has "挂到项目（可不挂）" in the new-idea window, nothing picked by default (prototype step 3, see cfNewIdea);
   - offline in the app: hands a typed idea to the shell's queue instead of waiting, and the idea button opens the shell's capture sheet
     (which can record offline); in a browser nothing changes;
   - settings › 通用: "锁屏「记灵感」按钮" 两个都放（默认） / 只放 Sora, kept by the shell for the lock screen button of the next block. */
var IDQ={n:0,pj:null,lock:"both"};
function idqCap(){var c=window.NWEB_NATIVE&&NWEB_NATIVE.caps;return c&&c.idea&&c.idea.version>=1?c.idea:null}
(function(){var c=idqCap();if(c){IDQ.n=+c.pending||0;IDQ.lock=c.lock==="sora"?"sora":"both"}})();
function idqCall(type,p){try{return Promise.resolve(window.NWEB_NATIVE_CALL(type,p||{}))}catch(e){return Promise.reject(e)}}
addEventListener("nwebnative",function(e){var d=e.detail||{},p=d.payload||{};
 if(d.type==="idea.pending"){var n=+p.n||0;if(n!==IDQ.n){IDQ.n=n;if(cfOn())cfPaint()}}
 else if(d.type==="idea.saved"&&cfOn()){cfLoad(true);cbFlash({text:t("cf.fl.ideaNew")})}});
/* offline in the app: the shell keeps it (same clientId, so a later upload never doubles it) */
function idqOffline(nb,done){if(!idqCap()||imonline())return false;
 idqCall("idea.queue",nb).then(function(r){done();var n=r&&+r.pending;if(n)IDQ.n=n;cbFlash({text:t("idea.keptOffline")});cfPaint()},function(e){CFL.newBusy=false;toast(errText(e))});return true}
var idq0cb=cbColBody;cbColBody=function(g,L){var h=idq0cb.apply(this,arguments);if(g!=="idea"||!IDQ.n||!cfOn())return h;
 var chip='<p class="cbp1 cbdim idqpend" role="status">'+IC.cloudup+"<span>"+imesc(t("idea.pending",{n:IDQ.n}))+"</span></p>",i=h.indexOf('class="cfadd'),j=i<0?-1:h.indexOf("</button>",i);
 return j<0?chip+h:h.slice(0,j+9)+chip+h.slice(j+9)};
var idq0np=cfNewPage;cfNewPage=function(){var h=idq0np.apply(this,arguments),P=CFS.projects||[];if(!P.length)return h;if(IDQ.pj&&!cbPj(IDQ.pj))IDQ.pj=null;
 return h+'<p class="cbp1 cbdim idqlbl" id="idqlbl">'+t("idea.pjPick")+'</p><div class="idqpjs">'+segm({id:"idqpj",aria:t("idea.pjPick"),opts:[{k:{"data-idqpj":""},t:imesc(t("idea.pjNone")),on:!IDQ.pj}].concat(P.map(function(p){
  return{k:{"data-idqpj":p.id},ic:'<i class="idqdot" style="background:'+imesc(p.color)+'"></i>',t:imesc(p.name),on:IDQ.pj===p.id}}))})+"</div>"};
var idq0open=cbOpen;cbOpen=function(id){if(id==="idea:+"&&idqCap()&&!imonline()){idqCall("idea.capture",{record:true}).catch(function(){idq0open("idea:+")});return}return idq0open.apply(this,arguments)};
addEventListener("click",function(e){var b=e.target.closest&&e.target.closest("[data-idqpj]");if(!b)return;e.preventDefault();e.stopPropagation();
 var id=b.dataset.idqpj;IDQ.pj=id||null;var ta=$("cbsy");if(ta)CFL.nw=ta.value;cbPaintWin()},true);
/* ================= b108 (lane BT1, ticket T-044, 2026-11-18): every thing he says gets a response and a result =================
   产品决定: "the number stays the same for the whole task; everything I say is organised into cards; even accepted items show read /
   unread; one ticket may hold several asks, each ticked with its own result". Design and decisions: BT1-DESIGN.md / BT1-DELIVERY.md.
   Back end (app-096-bt1): ticket.asks [{n,text,state open|done|dropped,note,at}], ticket.result (one sentence), ticket.newLines (PM lines
   since he last opened the window, server-side read:T-…), line.result (where the PM said it went: tickets / ideas / cards / messages / note),
   GET /api/collab/lines?msgs=a,b (his lines by chat message id).
   A. Unread (server, all devices): the existing dot in a tile's header lights for unread messages, PM lines since the last open, and a waiting
      card he has not opened; a column / one-column tab gets class btnew (CSS dot) when anything in it is unread. Opening the window clears it.
      The b91 per-browser "PM replied" marks (localStorage) are replaced by the server's newLines only when the server sends that field.
   B. A ticket's asks: "2/3" chip in the tile's existing chip row; a checklist section in the window; the result sentence under "where it
      stands" and, for a closed ticket, in the tile's status line (replacing who-is-on-it; no new line on any tile).
   C. What he said: under his own message (PM conversation) and his lines in a window, the receipt survives a reload and, once handled,
      "became T-045, T-046" (tap opens) or the PM's note.
   Nothing in b90 / b91 / b102 is edited: cfTk / cfCard / cfReq / cfDetail / cfEv / cfPm* / CBD.read / CBD.of / cbKbCard / cbCardRow /
   cbPaint / cbPage / cfTalkH / fxLine are wrapped (each falls through when the board is off). */
var BT={rx:{},q:{},tm:0,pm:{},busy:0,srv:false};
var BTI={done:CBI.done,todo:CBI.todo,drop:{{I:circle-minus}}};
function btLive(){return typeof cfOn==="function"&&cfOn()}
/* the server sends newLines (BT1 back end): only then does the server's read state replace b91's per-browser "PM replied" marks */
function btSrv(){return btLive()&&BT.srv}
/* ---- live fields the b91 converters drop ---- */
if(typeof cfTk==="function"){var bt0tk=cfTk;cfTk=function(x,old){var r=bt0tk.apply(this,arguments);if(x&&typeof x.newLines==="number")BT.srv=true;r.asks=Array.isArray(x.asks)?x.asks:[];r.result=x.result||"";r.newLines=+x.newLines||0;return r}}
if(typeof cfCard==="function"){var bt0cd=cfCard;cfCard=function(x){var c=bt0cd.apply(this,arguments);c.seen=x.seenAt?cfMs(x.seenAt):0;return c}}
/* his lines arrive in every ticket / idea detail (O3 / O8) and in lines?msgs=: keep receipt + result by chat message id */
function btKeep(L){(L||[]).forEach(function(l){if(l&&l.who==="owner"&&l.msgUid)BT.rx[l.msgUid]={receipt:l.receipt||null,result:l.result||null}})}
if(typeof cfReq==="function"){var bt0req=cfReq;cfReq=function(m,p){return bt0req.apply(this,arguments).then(function(r){try{if(r&&r.j&&r.j.lines)btKeep(r.j.lines)}catch(_){}return r})}}
/* ---- A. unread ---- */
function btCardNew(c){return!!(c&&!c.ans&&!c.wd&&(btLive()?!c.seen:false))}
function btTkNew(tk){if(!tk)return false;if(cbUnread(tk.id))return true;if(btLive()){if(btSrv()&&(tk.newLines>0||BT.pm[tk.id]))return true;return cbS().cards.some(function(c){return c.ticket===tk.id&&btCardNew(c)})}return false}
function btColNew(g){var L=cbColList(g);if(g==="idea")return L.some(function(x){return+x.unread>0});
 if(g==="wait"){var ids={};L.forEach(function(x){ids[x.id]=1});return CBD.pend(cbS()).some(function(c){return ids[c.ticket]&&(btCardNew(c)||btTkNew(cbTix(c.ticket)))})}
 /* The run column also owns the project-level summary row, which is not a ticket in cbColList(). */
 if(g==="run"&&(CB.pj==="all"||CB.pj===cbS().self||cbS().live)&&cbUnread(null)>0)return true;
 return L.some(btTkNew)}
function btDot(){return'<i class="cbnew btnew" role="img" aria-label="'+imesc(t("cb.unread"))+'"></i>'}
var bt0kb=cbKbCard;cbKbCard=function(tk,prev){var h=bt0kb.apply(this,arguments);if(!tk)return h;var a='<div class="cbk1h">',i=h.indexOf(a);
 if(i>=0&&btTkNew(tk)&&h.slice(i,i+a.length+40).indexOf("cbnew")<0)h=h.slice(0,i+a.length)+btDot()+h.slice(i+a.length);
 h=btAsksChip(tk,h);
 if(tk.g==="done"&&tk.result)h=h.replace(/<div class="cbk1w">[\s\S]*?<\/div>/,'<div class="cbk1w btres1">'+imesc(t("bt.res",{x:tk.result}))+"</div>");
 return h};
/* a waiting card's row: the ticket number stays first (b102); the dot goes right after it */
var bt0row=cbCardRow;cbCardRow=function(c){var h=bt0row.apply(this,arguments);if(!c||c.ans)return h;var a='<div class="cbc1h">',i=h.indexOf(a);
 if(i<0||!(btCardNew(c)||btTkNew(cbTix(c.ticket))))return h;var j=i+a.length,hd=h.slice(j,j+400),k=hd.indexOf("cbnew");if(k>=0&&k<hd.indexOf("</div>"))return h;
 var m=/^<small class="cbid jbid[^"]*"[^>]*>[^<]*<\/small>/.exec(hd);if(m)j+=m[0].length;return h.slice(0,j)+btDot()+h.slice(j)};
/* column headings (k modes) and the one-column tabs: after the board is painted, a class on the existing column / tab element (+ CSS dot) and an
   accessible description; no other module's HTML is rewritten */
function btCols(){if(!cbOn()||!$("cbB"))return;cbCols().forEach(function(g){var on=false;try{on=btColNew(g)}catch(_){}
  [].forEach.call(document.querySelectorAll('#cbk .cbkc[data-cbg="'+g+'"]'),function(e){e.classList.toggle("btnew",on);if(on)e.setAttribute("aria-description",t("bt.colNew"));else e.removeAttribute("aria-description")})})}
var bt0paint=cbPaint;cbPaint=function(){var r=bt0paint.apply(this,arguments);try{btCols()}catch(_){}return r};
/* opening a ticket window = read (b91 posts read {ticket}); clear the local copies at once so the dots go out without waiting for the board */
var bt0read=CBD.read;CBD.read=function(cid,id,tid){var n=bt0read.apply(this,arguments);if(!btSrv()||!tid||tid==="-"||id)return n;var tk=cbTix(tid),hit=0;
 if(tk&&tk.newLines){tk.newLines=0;hit=1}if(BT.pm[tid]){delete BT.pm[tid];hit=1}cbS().cards.forEach(function(c){if(c.ticket===tid&&btCardNew(c)){c.seen=Date.now();hit=1}});if(hit)cfPaint();return n+hit};
/* the window stays open while the PM writes on it: he is looking at it, so it is read (post again, keep the dots off) */
var cfV0det=cfDetail;cfDetail=function(id){var r=cfV0det.apply(this,arguments);cfVoiceOpen(id);return r};
if(typeof cfDetail==="function"){var bt0det=cfDetail;cfDetail=function(id){var r=bt0det.apply(this,arguments);try{var tk=!fdResultHold&&btSrv()&&CB.det===id&&cbTix(id);
  if(tk&&(tk.newLines>0||cbS().cards.some(function(c){return c.ticket===id&&btCardNew(c)}))){tk.newLines=0;cbS().cards.forEach(function(c){if(c.ticket===id&&btCardNew(c))c.seen=Date.now()});svcRetry(function(){return cfReq("POST","/api/collab/read",{ticket:id})},true).then(null,noop)}}catch(_){}return r}}
/* b91's "PM replied" marks: from the server (newLines) while live; the in-page marks only bridge the second until the board is fetched again */
if(typeof cfPmLoad==="function"){var bt0pl=cfPmLoad,bt0pm=cfPmMark,bt0ps=cfPmSeen,bt0sc=cfPmScan;
 cfPmLoad=function(){if(!btSrv())return bt0pl.apply(this,arguments);var o={};Object.keys(BT.pm).forEach(function(k){o[k]=BT.pm[k]});CFS.tickets.forEach(function(tk){if(tk.newLines>0)o[tk.id]=1});return o};
 cfPmMark=function(key,msgId){if(!btSrv())return bt0pm.apply(this,arguments);if(!key||CB.det===key||BT.pm[key]===(msgId||1))return false;BT.pm[key]=msgId||1;return true};
 cfPmSeen=function(key){if(!btSrv())return bt0ps.apply(this,arguments);var tk=cbTix(key),had=!!BT.pm[key];delete BT.pm[key];if(tk&&tk.newLines){tk.newLines=0;had=true}if(had)cfPaint()};
 cfPmScan=function(){if(!btSrv())return bt0sc.apply(this,arguments)}}   /* the chat's unread count is not per ticket; the server's read state is */
/* ---- B. asks and result ---- */
function btAsks(tk){return tk&&Array.isArray(tk.asks)?tk.asks:[]}
function btAsksChip(tk,h){var A=btAsks(tk);if(!A.length)return h;var d=A.filter(function(a){return a.state!=="open"}).length,lab=t("bt.chipA",{n:A.length,d:d}),
  c='<span class="cbchip kit-tag kit-tag-badge btac'+(d===A.length?" all":"")+'" role="img" aria-label="'+imesc(lab)+'">'+imesc(t("bt.chip",{n:A.length,d:d}))+"</span>",a='<div class="cbk1m">',i=h.indexOf(a);
 return i<0?h:h.slice(0,i+a.length)+c+h.slice(i+a.length)}
function btAsksH(tk){var A=btAsks(tk);if(!A.length)return"";var d=A.filter(function(a){return a.state==="done"}).length,x=A.filter(function(a){return a.state==="dropped"}).length;
 return'<section class="cbs btask" id="btask"><h4>'+imesc(t("bt.asks"))+'<small>'+imesc(t(x?"bt.asksNX":"bt.asksN",{n:A.length,d:d,x:x}))+'</small></h4><ol class="btal">'+A.map(function(a){var st=a.state==="done"?"done":a.state==="dropped"?"drop":"todo";
   return'<li class="bta1 s-'+st+'"><i class="btai" role="img" aria-label="'+imesc(t("bt.st."+st))+'">'+BTI[st]+'</i><div class="btab"><p class="btat">'+imesc(a.text||"")+"</p>"+
    (a.note?'<p class="btan">'+imesc(t(st==="drop"?"bt.why":"bt.got",{x:a.note}))+"</p>":'<p class="btan dim">'+imesc(t("bt.st.todo"))+"</p>")+"</div></li>"}).join("")+"</ol></section>"}
function btResH(tk){return tk&&tk.result?'<p class="btres" id="btres"><b>'+imesc(t("bt.resL"))+"</b><span>"+imesc(tk.result)+"</span></p>":""}
/* the end of the window's "where it stands" box (a balanced <div>), or -1 */
function btAfterNow(h){var i=h.indexOf('<div class="cbnow">');if(i<0)return-1;var re=/<\/?div\b[^>]*>/g,dep=0,m;re.lastIndex=i;while((m=re.exec(h))){dep+=m[0][1]==="/"?-1:1;if(!dep)return re.lastIndex}return-1}
var bt0page=cbPage;cbPage=function(id){var h=bt0page.apply(this,arguments),tk=cbTix(id);if(!tk||(!tk.result&&!btAsks(tk).length))return h;var x=btResH(tk)+btAsksH(tk),j=btAfterNow(h);
 return j<0?h+x:h.slice(0,j)+x+h.slice(j)};
/* ---- C. where what he said went ---- */
function btIds(v){return Array.isArray(v)?v.filter(function(x){return typeof x==="string"}):[]}
function btWent(rx,inChat){var r=rx&&rx.result;if(!r||typeof r!=="object")return"";var B=[];
 btIds(r.tickets).forEach(function(id){var tk=cbTix(id);B.push(btGo("ticket",id,id,tk?tk.title:"",inChat))});
 btIds(r.ideas).forEach(function(id){var x=CBD.idf(cbS(),id);B.push(btGo("idea",id,x?x.title:t("cb.idea"),x?x.title:"",inChat))});
 btIds(r.cards).forEach(function(id){var c=CBD.cd(cbS(),id)||(cbS().wd||[]).filter(function(y){return y.id===id})[0];B.push(btGo("card",id,c?c.ticket:id,c?cbKind(c.kind):"",inChat))});
 var h=B.length?'<span class="btwl">'+imesc(t(!btIds(r.tickets).length&&btIds(r.ideas).length?"cb.savedToIdeas":"bt.became"))+"</span>"+B.join('<span class="btsep">'+imesc(t("bt.sep"))+"</span>"):"";
 if(typeof r.note==="string"&&r.note)h+='<span class="btnote">'+imesc(t(B.length?"bt.noteAlso":"bt.note",{name:pjPmName(),x:r.note}))+"</span>";
 return h?'<div class="'+(inChat?"imstat ":"")+'btwent">'+h+"</div>":""}
/* a chip: in the chat it is b91's reference button (data-cfref, opens the window over the board); in a window b102's (data-jbgo) */
function btGo(kind,id,shown,title,inChat){var lab=t("bt.open",{id:shown,x:title||""});
 return inChat?'<button type="button" class="press btgo" data-cfref="'+imesc(kind+":"+id)+'" aria-label="'+imesc(lab)+'">'+imesc(shown)+"</button>":'<button type="button" class="press btgo jbref kit-tag" data-jbgo="'+imesc(id)+'" aria-label="'+imesc(lab)+'">'+imesc(shown)+"</button>"}
/* the window's talk: under each line of his that the PM has handled */
if(typeof cfTalkH==="function"){var bt0talk=cfTalkH;cfTalkH=function(L){var h=bt0talk.apply(this,arguments);if(!btLive()||!L||!L.length)return h;var k="<em class=\"cbrc\">",parts=h.split(k);if(parts.length!==L.length+1)return h;
  return parts.map(function(p,i){if(!i)return p;var m=L[i-1],w="";try{w=m&&m.who==="me"&&m.msg?btWent(BT.rx[m.msg],false):""}catch(_){}if(!w)return k+p;var e=p.indexOf("</em>");return e<0?k+p:k+p.slice(0,e+5)+w+p.slice(e+5)}).join("")}}
/* his messages in a PM conversation: the receipt after a reload (b91 only knows the ones sent in this page) + where it went */
function btAsk(id){if(!id||BT.rx[id]!==undefined||BT.q[id])return;BT.q[id]=1;clearTimeout(BT.tm);BT.tm=setTimeout(btFetch,150)}
function btFetch(){var L=Object.keys(BT.q).slice(0,100);if(!L.length||!btLive())return;L.forEach(function(k){delete BT.q[k]});
 cfReq("GET","/api/collab/lines?msgs="+L.map(encodeURIComponent).join(",")).then(function(){L.forEach(function(k){if(BT.rx[k]===undefined)BT.rx[k]=null});btRepaint();if(Object.keys(BT.q).length)btFetch()},function(){L.forEach(function(k){BT.rx[k]=null})})}
function btRepaint(){if(CH.cur&&pjIs(imc(CH.cur))&&$("immi"))imPaintMsgs();if(CB.det&&$("cbW"))cbWinBg()}
var bt0fx=fxLine;fxLine=function(m){var h=bt0fx.apply(this,arguments);try{if(!btLive()||!m||m._l||!m.mine||!m.id)return h;var v=imc(CH.cur);if(!pjIs(v))return h;
 var L=imrowBatch(m),x="",rc=null,w=[];L.forEach(function(y){if(y.mine&&!y._l&&y.id&&BT.rx[y.id]===undefined)btAsk(y.id)});if(L[L.length-1]!==m)return h;
 for(var j=L.length-1;j>=0;j--){var rx=BT.rx[L[j].id];if(!rx)continue;if(rc==null&&typeof rx.receipt==="string")rc=rx.receipt;var g=btWent(rx,true);if(g&&w.indexOf(g)<0)w.push(g)}
 if(h.indexOf("cfrc")<0&&rc!=null)x+='<div class="imstat cfrc" data-cfrc="'+imesc(rc)+'">'+imesc(cfRcText(rc))+"</div>";
 return h+x+w.join("")}catch(_){return h}};   /* the batch's receipt and where it went, once, under its last line (T-085); never let a bad receipt break the chat */
/* a receipt event for one of his lines: read that line again (the event has no body; "handled" may now carry where it went) */
if(typeof cfEv==="function"){var bt0ev=cfEv;cfEv=function(ev,d){var r=bt0ev.apply(this,arguments);try{var f=d&&d.ref;if(ev==="collab.receipt"&&f&&f.kind==="line"&&f.msgUid){if(BT.rx[f.msgUid])BT.rx[f.msgUid].receipt=d.state;if(d.state==="handled"){delete BT.rx[f.msgUid];btAsk(f.msgUid)}else btRepaint()}}catch(_){}return r}}
/* ===== PM activity (产品决定): while the PM works on what he said — dots (the chat's own typing bubble), progress
   sentences, an "running ›" row that opens the steps sheet (label per step; tap = full command / output, copyable). When the
   answer lands it all folds into one line above it; a failed run leaves one grey line. None of it is a chat message: no push,
   no unread. Data: GET /api/collab/activity?conv= (summaries), GET /api/collab/activity/<seq> (full steps), SSE collab.activity. ==== */
var PG={runs:{},conv:{},det:{},open:null,fold:{},exp:{},more:{},T:null,dT:null,place:null},PGIC={term:{{I:terminal}},file:{{I:file}},web:{{I:globe}},msg:{{I:message-circle}},step:{{I:circle-check}},right:{{I:chevron-right}},down:{{I:chevron-down}},copy:{{I:copy}}},PGMAX=1500;
function pgOn(){return cfOn()}
function pgUntil(iso,sk){var u=Date.parse(iso||"");return isFinite(u)?u+(sk||0):0}
function pgSkew(now){var a=Date.parse(now||"");return isFinite(a)?Date.now()-a:0}
function pgPut(r,sk){var o=PG.runs[r.seq]||{},n=Object.assign({},o,r);n.tyU=r.typing?pgUntil(r.typing,sk):0;PG.runs[r.seq]=n;return n}
function pgLoad(conv,force){if(!pgOn()||!conv)return;var c=PG.conv[conv];if(c&&(c.busy||!force&&Date.now()-c.at<15000))return;PG.conv[conv]={busy:1,at:Date.now()};
 cfReq("GET","/api/collab/activity?conv="+encodeURIComponent(conv)).then(function(x){var j=x&&x.j||{},sk=pgSkew(j.serverTime);(j.runs||[]).forEach(function(r){pgPut(r,sk)});PG.conv[conv]={at:Date.now()};pgSync(conv);pgRepaint(conv)},function(){PG.conv[conv]={at:Date.now()}})}
/* the dots: the chat's own typing bubble for this conversation, owned by us while a run says "working" */
function pgSync(conv){if(!conv)return;var u=0,n=Date.now();for(var s in PG.runs){var r=PG.runs[s];if(r.convUid===conv&&r.state==="running"&&r.tyU>n)u=Math.max(u,r.tyU)}
 var ty=CH.ty[conv];if(u){if(!ty||ty.pg||ty.until<u)CH.ty[conv]={id:null,name:svIs(conv)?svName():pjPmName(),state:"typing",until:u,pg:1}}else if(ty&&ty.pg)delete CH.ty[conv];
 clearTimeout(PG.T);var nx=0;for(var k in PG.runs){var y=PG.runs[k].tyU;if(y>n&&(!nx||y<nx))nx=y}if(nx)PG.T=setTimeout(function(){var c=CH.cur;Object.keys(PG.runs).forEach(function(q){if(PG.runs[q].tyU<=Date.now())PG.runs[q].tyU=0});if(c){pgSync(c);pgRepaint(c)}},nx-n+60)}
function pgRepaint(conv){if(CH.cur===conv&&$("immi"))imPaintMsgs();if(PG.open!=null&&$("ov")&&$("ov").querySelector(".pgsh"))pgSheetPaint(PG.open)}
function pgEv(d){if(!d||d.seq==null)return;var sk=pgSkew(d.now),r=PG.runs[d.seq];
 if(!r)r=PG.runs[d.seq]={seq:d.seq,convUid:d.convUid,msgUid:d.msgUid,state:d.state,progress:[],steps:[],startedAt:d.now};
 r.state=d.state||r.state;r.convUid=d.convUid||r.convUid;if(d.msgUid)r.msgUid=d.msgUid;r.tyU=d.typing?pgUntil(d.typing,sk):0;
 if(d.progress){var P=r.progress||(r.progress=[]);if(!P.some(function(p){return p.at===d.progress.at&&p.text===d.progress.text}))P.push(d.progress)}
 if(d.step){var L=r.steps||(r.steps=[]),i=-1;L.forEach(function(x,j){if(x.id===d.step.id)i=j});if(i<0)L.push(d.step);else L[i]=Object.assign({},L[i],d.step)}
 if(d.step||d.change==="end"||d.change==="answered"){var dd=PG.det[d.seq];if(dd)dd._stale=1;if(PG.open===d.seq){clearTimeout(PG.dT);PG.dT=setTimeout(function(){pgDetail(d.seq)},400)}}
 pgSync(r.convUid);pgRepaint(r.convUid)}
function pgDetail(seq){return cfReq("GET","/api/collab/activity/"+encodeURIComponent(seq)).then(function(x){var a=x&&x.j&&x.j.activity;if(!a)return;PG.det[seq]=a;var r=PG.runs[seq];
  if(r){r.steps=(a.steps||[]).map(function(s){return{id:s.id,at:s.at,label:s.label,tool:s.tool,state:s.state,error:s.error,durationMs:s.durationMs}});r.progress=a.progress||r.progress;r.state=a.state}
  if(PG.open===seq)pgSheetPaint(seq)},function(){})}
/* where each run goes: right after his message (the batch it is in) it answers; otherwise after the last message before it started */
function pgPlace(k){var M=imM(k).items||[],out={},R=[];for(var s in PG.runs){var r=PG.runs[s];if(r.convUid===k)R.push(r)}if(!R.length)return null;
 R.sort(function(a,b){return Date.parse(a.startedAt||0)-Date.parse(b.startedAt||0)});
 R.forEach(function(r){var at=-1,t0=Date.parse(r.startedAt||"")||Date.now();for(var i=0;i<M.length;i++){if(M[i]._l)continue;if(r.msgUid&&M[i].id===r.msgUid){at=i;break}}
  if(at<0)for(var j=M.length-1;j>=0;j--){if(M[j]._l)continue;if(imms0(M[j].createdAt)<=t0){at=j;break}}
  if(at<0)return;var id=imbatch(M,at).pop().id;(out[id]=out[id]||[]).push(r)});return out}   /* after his whole batch, not inside it (T-085) */
function pgMsgs(L){return L.filter(function(s){return s.tool==="send_message"}).length}
function pgTitle(L){var m=pgMsgs(L),n=L.length-m;return m?t("pg.titleMsg",{n:n,m:m}):t("pg.title",{n:n})}
function pgIcon(tool){return/^(terminal|execute_code|process_manage)$/.test(tool||"")?PGIC.term:/^(read_file|write_file|patch|search_files)$/.test(tool||"")?PGIC.file:/^(web_|browser_)/.test(tool||"")?PGIC.web:tool==="send_message"?PGIC.msg:PGIC.step}
function pgRunBtn(r,done){var L=r.steps||[],act=L.filter(function(s){return s.state==="running"}),cur=act[act.length-1]||L[L.length-1],label=done?pgTitle(L):t(act.length?"pg.tasks":"pg.running",{n:act.length});
 return'<button type="button" class="pgrun press" data-pgopen="'+imesc(r.seq)+'" aria-label="'+imesc(label)+'" title="'+imesc(label)+'"><span>'+(done?PGIC.term+"<b>"+imesc(label)+"</b>":CBI.run+(act.length?"<b>"+act.length+"</b>":""))+'<i class="pgchev">'+PGIC.right+"</i></span>"+
  (!done&&cur?"<small>"+imesc(t("pg.doing",{x:cur.label||cur.tool||""}))+"</small>":"")+"</button>"}
/* "running" only while the dots are alive (or just started): a bridge that died leaves it folded, never "working" for ever */
function pgLive(r){return r.state==="running"&&(r.tyU>Date.now()||Date.now()-(Date.parse(r.startedAt||"")||0)<20000)}
function pgBlock(r){var L=r.steps||[],P=r.progress||[],h="",bub=function(){return P.map(function(p){return'<div class="imb pgp">'+imlink(p.text||"")+"</div>"}).join("")};
 if(pgLive(r)){if(!P.length&&!L.length)return"";h=bub()+(L.length?pgRunBtn(r,false):"")}
 else{var op=!!PG.fold[r.seq];if(P.length||L.length)h='<button type="button" class="pgfold press" data-pgfold="'+imesc(r.seq)+'" aria-expanded="'+op+'">'+PGIC.term+"<span>"+imesc(t("pg.fold",{n:L.length}))+"</span>"+(op?PGIC.down:PGIC.right)+"</button>"+(op?bub()+(L.length?pgRunBtn(r,true):""):"");
  if(r.state==="failed")h+='<div class="pgfail">'+imesc(t("pg.failed",{name:pjPmName()}))+"</div>"}
 return h?'<div class="imrow gs pgrow" data-mid="~pg-'+imesc(r.seq)+'"><div class="imcol">'+h+"</div></div>":""}
var pg0msgs=imMsgs;imMsgs=function(k){PG.place=null;try{var v=CH.cv[k];if(pgOn()&&v&&pjIs(v)){if(!PG.conv[k])pgLoad(k);PG.place=pgPlace(k)}}catch(_){PG.place=null}
 try{return pg0msgs.apply(this,arguments)}finally{PG.place=null}};
var pg0row=imRowH;imRowH=function(v,M,i){var h=pg0row.apply(this,arguments),P=PG.place,m=M[i];if(!P||!m||!P[m.id])return h;try{return h+P[m.id].map(pgBlock).join("")}catch(_){return h}};
/* the steps sheet (the app's own bottom sheet) */
function pgStepDetail(seq,s){var d=PG.det[seq],x=null;(d&&d.steps||[]).forEach(function(y){if(y.id===s.id)x=y});if(!x)return'<div class="pgd"><p class="pgnone">'+t("common.loading")+"</p></div>";
 var k=seq+"|"+s.id,h='<div class="pgd">',sec=function(lab,txt,kind){var long=txt.length>PGMAX&&!PG.more[k+kind];return'<div class="pgdh"><span>'+imesc(lab)+'</span><button type="button" class="press" data-pgcopy="'+imesc(k+"|"+kind)+'" aria-label="'+imesc(t("pg.copy"))+'">'+PGIC.copy+"</button></div>"+
   '<pre class="pgpre">'+imesc(long?txt.slice(0,PGMAX)+"…":txt)+"</pre>"+(long?'<button type="button" class="pgmore press" data-pgmore="'+imesc(k+kind)+'">'+t("pg.more")+"</button>":"")};
 if(x.command)h+=sec(t("pg.cmd"),x.command,"c");
 if(x.output)h+=sec(t("pg.out"),x.output,"o");else if(x.state!=="running")h+='<div class="pgdh"><span>'+imesc(t("pg.out"))+'</span></div><p class="pgnone">'+t(x.error?"pg.err":"pg.noOut")+"</p>";
 return h+"</div>"}
function pgRows(seq){var r=PG.runs[seq]||{},d=PG.det[seq],L=(d&&d.steps)||r.steps||[];if(!L.length)return'<p class="pgnone">'+t("pg.none")+"</p>";
 return L.map(function(s){var ex=!!PG.exp[seq+"|"+s.id];return'<div class="pgst"><button type="button" class="pgsr press'+(s.state==="error"?" err":"")+'" data-pgstep="'+imesc(seq+"|"+s.id)+'" aria-expanded="'+ex+'"><span class="pgi">'+pgIcon(s.tool)+"</span><b>"+imesc(s.label||s.tool||"")+"</b>"+
  (s.state==="running"?'<span class="pgsp" role="img" aria-label="'+imesc(t("pg.inProg"))+'" title="'+imesc(t("pg.inProg"))+'">'+CBI.run+"</span>":"")+'<span class="pgch">'+(ex?PGIC.down:PGIC.right)+"</span></button>"+(ex?pgStepDetail(seq,s):"")+"</div>"}).join("")}
function pgSheetTitle(seq){var r=PG.runs[seq]||{},d=PG.det[seq];return pgTitle((d&&d.steps)||r.steps||[])}
function pgSheet(seq){PG.open=seq;OV.f=function(){pgSheet(seq)};var ti=pgSheetTitle(seq);
 ov('<div class="sheetwrap" data-shut="1"><section class="glass sheet pgsh" data-pgseq="'+imesc(seq)+'" role="dialog" aria-modal="true" aria-label="'+imesc(ti)+'"><header><b>'+imesc(ti)+'</b><button data-shut="1">'+t("common.done")+'</button></header><div class="pgl">'+pgRows(seq)+"</div></section></div>");
 if(!PG.det[seq]||PG.det[seq]._stale)pgDetail(seq)}
function pgSheetPaint(seq){var o=$("ov"),sh=o&&o.querySelector('.pgsh[data-pgseq="'+seq+'"]');if(!sh){if(PG.open===seq&&o&&!o.querySelector(".pgsh"))PG.open=null;return}var y=sh.scrollTop,ti=pgSheetTitle(seq);
 sh.querySelector("header b").textContent=ti;sh.setAttribute("aria-label",ti);sh.querySelector(".pgl").innerHTML=pgRows(seq);sh.scrollTop=y}
document.addEventListener("click",function(e){var b=e.target&&e.target.closest&&e.target.closest("[data-pgopen],[data-pgfold],[data-pgstep],[data-pgcopy],[data-pgmore]");if(!b)return;e.preventDefault();e.stopPropagation();var d=b.dataset;
 if(d.pgopen){pgSheet(isNaN(+d.pgopen)?d.pgopen:+d.pgopen);return}
 if(d.pgfold){var f=+d.pgfold;PG.fold[f]=!PG.fold[f];if(CH.cur)imPaintMsgs(false,true);return}
 var seq=PG.open;
 if(d.pgstep){var p=d.pgstep.split("|");PG.exp[d.pgstep]=!PG.exp[d.pgstep];if(PG.exp[d.pgstep]&&(!PG.det[+p[0]]||PG.det[+p[0]]._stale))pgDetail(+p[0]);pgSheetPaint(+p[0]);return}
 if(d.pgmore){PG.more[d.pgmore]=1;if(seq!=null)pgSheetPaint(seq);return}
 if(d.pgcopy){var q=d.pgcopy.split("|"),dd=PG.det[+q[0]],x=null;(dd&&dd.steps||[]).forEach(function(y){if(y.id===q[1])x=y});var tx=x?(q[2]==="c"?x.command:x.output)||"":"";
  try{navigator.clipboard.writeText(tx).catch(function(){})}catch(_){}toast(t("common.copied"))}},true);
var pg0open=chsse.open;chsse.open=function(){var r=pg0open.apply(this,arguments),es=CH.es;
 if(es&&!es._pg){es._pg=1;es.addEventListener("collab.activity",function(e){if(CH.es!==es)return;CH.sseAt=Date.now();var d={};try{d=e.data?JSON.parse(e.data):{}}catch(_){}try{if(pgOn())pgEv(d)}catch(_){}})}return r};
var pg0chev=chev;chev=function(ev,d){var r=pg0chev.apply(this,arguments);try{if(ev==="ready"&&pgOn()){PG.conv={};if(CH.cur)pgLoad(CH.cur,true)}}catch(_){}return r};
var pg0shut=shut;shut=function(){PG.open=null;return pg0shut.apply(this,arguments)};
/* ---- Proto (demo): a few asks and a result on the sample tickets, so the checklist and the result can be tried there ---- */
var bt0of=CBD.of;CBD.of=function(cid){var s=bt0of.apply(this,arguments);if(s&&s.demo&&!s._bt){s._bt=1;try{btDemo(s)}catch(_){}}return s};
function btDemo(s){var D=BTDEMO,f=function(id){return(s.tickets||[]).filter(function(x){return x.id===id})[0]};Object.keys(D).forEach(function(id){var tk=f(id);if(!tk)return;var d=D[id];
  if(d.asks)tk.asks=d.asks.map(function(a,i){return{n:i+1,text:a[0],state:a[1],note:a[2]||null}});if(d.result)tk.result=d.result})}
/*@data*/
var BTDEMO={
 "T-014":{asks:[["照片能编辑（裁剪、调色、滤镜、美颜）","done","方案定了；原型位于照片页右上角「编辑」"],["改完的照片直接替换原来那张","open"],["已发动态里的这张也跟着变","dropped","这一期先不做，照片编辑上线后再定"]]},
 "T-002":{result:"长按界面不再选中文字，Dev 上已用上；正文和输入框照常能选"},
 "T-007":{result:"宽屏帖子详情是大图加缩略图条，Dev 上打开任意一条带多张图的动态就能看到"}
};
/*@end*/
