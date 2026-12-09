/* 规则库页（cbpage=rules）：文档目录、Markdown 阅读、搜索、先读后改（选段落→请 Supervisor 改）（t_1f2ed155，T-408）。从 board-home.js、board-legacy.js 原样抽出，长相和功能不改；
   RU 占位原位换回，函数声明提升，与首页同在一个 <script>。结构树：kit-staging/handover/sdk-round-1206/Developer-规则库页/结构树.md */
/*@@seg:u1*/
/* ================= T-161 (2026-11-25): the Rules library page (cbpage=rules) =================
   Read only. GET /api/collab/rules (the *.md files of NWEB_RULES_DIR) and /api/collab/rules/<file> (text, mtime, recent rows of the change log),
   read on every request: the page shows the file the agents read. Body = md() in .md (the same renderer as chat and posts). The page's HTML is one empty
   root (#rulRoot) that never changes, so cbPaint leaves it alone; everything inside is drawn here (rulDraw) and survives board repaints. */
var RUL={list:null,sel:null,doc:null,gd:null,view:new URLSearchParams(location.search).get("view")==="text"?"text":"guide",err:0,off:0,ld:0,q:"",hits:[],cur:0,pick:"",rq:0},RULI={book:{{I:book-open}},ask:{{I:quote}}};
CBGLOB.push({k:"rules",name:function(){return t("rl.title")},ic:RULI.book,sf:"book",on:function(){return cfOn()}});   /* T-161 规则库是全局页面（设计规范 §0 第 7 条），和素材库同一张登记表 */
function rulFile(){var f=new URLSearchParams(location.search).get("rule");return f&&/\.md$/.test(f)?f:null}
function rulLoad(){if(!cfOn()||RUL.ld)return;RUL.ld=1;
 cfReq("GET","/api/collab/rules").then(function(r){RUL.ld=0;RUL.list=(r.j&&r.j.items)||[];RUL.err=0;RUL.off=0;
   var mention=new URLSearchParams(location.search).get("mention");if(mention&&kitIdPattern().test(mention)){RUL.q=mention;RUL.cur=0}
   var want=RUL.sel||rulFile();if(!RUL.list.some(function(x){return x.file===want}))want=RUL.list.length?RUL.list[0].file:null;
   RUL.sel=null;rulSelect(want,1)},
  function(e){RUL.ld=0;RUL.list=[];RUL.err=1;RUL.off=e&&(e.status===404||e.status===403)?1:0;rulDraw()});rulDraw()}
function rulSelect(file,keep){if(!file){rulDraw();return}
 if(!keep){var from=new URL(location.href);if(from.searchParams.has("mention")){from.searchParams.delete("mention");history.replaceState(history.state,"",from);RUL.q="";RUL.cur=0}}
 if(RUL.sel===file&&RUL.doc&&!keep){rulDraw();return}
 RUL.sel=file;var n=++RUL.rq;if(!keep||!RUL.doc||RUL.doc.file!==file)RUL.doc=null;if(RUL.gd&&RUL.gd.file!==file)RUL.gd=null;rulDraw();
 try{var u=new URL(location.href);u.searchParams.set("rule",file);history.replaceState(history.state,"",u)}catch(_){}
 cfReq("GET","/api/collab/rules/"+encodeURIComponent(file)).then(function(r){if(n!==RUL.rq)return;RUL.doc=r.j;RUL.err=0;rulGuide(n);rulDraw();var a=document.querySelector("#rulRoot .rla");if(a&&!RUL.q)a.scrollTop=0},
  function(){if(n!==RUL.rq)return;RUL.err=1;rulDraw()})}
/* two layers: a rule may have an illustrated copy (图解/<name>.md, pictures under 图解/assets/). The view (guide | text) lives in the address (&view=). */
function rulHasGuide(d){return!!(d&&d.guide&&d.guide.has&&pmon())}
function rulView(){var d=RUL.doc;return d&&d.file===RUL.sel&&rulHasGuide(d)&&RUL.view!=="text"?"guide":"text"}
function rulGuide(n){var d=RUL.doc;if(!rulHasGuide(d)||RUL.gd&&RUL.gd.file===d.file&&RUL.gd.mtime===d.guide.mtime)return;
 cfReq("GET","/api/collab/rules/"+encodeURIComponent(d.file)+"/guide").then(function(r){if(n!==RUL.rq&&n!==-1)return;RUL.gd=r.j;rulDraw()},function(){if(n===RUL.rq||n===-1){RUL.gd={file:d.file,err:1};rulDraw()}})}
function rulPicSrc(u){return"/api/collab/rules-guide-assets/"+String(u).replace(/^assets\//,"").split("/").map(function(x){try{x=decodeURIComponent(x)}catch(_){}return encodeURIComponent(x)}).join("/")}   /* markdown-it hands over addresses already percent-encoded; <picture> ones are raw */
function rulGuideHtml(){var g=RUL.gd;if(!g||g.file!==RUL.sel)return'<p class="cbfeed-s" role="status">'+t("fd.loading")+"</p>";if(g.err)return'<p class="cbfeed-s" role="status">'+t("rl.err")+"</p>";
 if(!window.NWEDIT){pmload().then(function(){rulDraw()},function(){RUL.view="text";rulDraw()});return'<p class="cbfeed-s" role="status">'+t("fd.loading")+"</p>"}
 return'<div class="md mdread rlgd">'+NWEDIT.read(g.text,{resolve:rulPicSrc}).html+"</div>"}
function rulBodyHtml(d){return rulView()==="guide"?rulGuideHtml():'<div class="md rlmd">'+rulMd(d)+"</div>"}
function rulSwitch(d){if(!rulHasGuide(d))return"";var v=rulView();
 return'<div class="rlvw"><div class="glass cap cbseg kit-segment" role="tablist" aria-label="'+imesc(t("rl.view"))+'">'+["guide","text"].map(function(k){return'<button type="button" role="tab" class="press" data-rlview="'+k+'" aria-selected="'+(v===k)+'">'+t("rl.view."+k)+"</button>"}).join("")+"</div>"+
  (d.guide.stale?'<span class="rlstale" role="status">'+t("rl.stale")+"</span>":"")+"</div>"}
/* <picture> light/dark pairs follow the system; when the app's own theme is forced, make the matching source win */
function rulPics(root){if(!root)return;var dark=document.documentElement.classList.contains("th-d")||!document.documentElement.classList.contains("th-l")&&matchMedia("(prefers-color-scheme:dark)").matches;
 [].forEach.call(root.querySelectorAll("source[media]"),function(s){var m=s.dataset.rlmedia||s.getAttribute("media");if(!/prefers-color-scheme/.test(m))return;s.dataset.rlmedia=m;s.setAttribute("media",/dark/.test(m)===dark?"all":"not all")})}
new MutationObserver(function(){rulPics(document.querySelector("#rulRoot .rlgd"))}).observe(document.documentElement,{attributes:true,attributeFilter:["class"]});
/* a click on a picture opens the app's own viewer (the one chat attachments use) over all pictures of the guide */
function rulZoom(img){var all=[].slice.call(document.querySelectorAll("#rulRoot .rlgd img.mdimg")),i=all.indexOf(img);if(i<0)return;
 PV.src={items:all.map(function(x){return{url:x.currentSrc||x.src,filename:x.getAttribute("alt")||x.getAttribute("title")||"",size:0,type:"image"}}),ar:function(n){return 4/3}};OV.after=null;viewer(i,all.map(function(_,j){return j}))}
function rulWhen(iso){try{return new Date(iso).toLocaleString(LANGS[LANG].loc,{timeZone:"Asia/Tokyo",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false})}catch(_){return iso||""}}
function rulName(x){return imesc(x.name||String(x.file).replace(/\.md$/,""))}
function rulPage(){return'<div id="rulRoot" class="rlp"></div>'}
function rulCur(){return RUL.list&&RUL.list.find(function(x){return x.file===RUL.sel})}
function rulNav(){return(RUL.list||[]).map(function(x){return'<button type="button" class="rlr press'+(x.file===RUL.sel?" on":"")+'" aria-current="'+(x.file===RUL.sel)+'" data-rlf="'+imesc(x.file)+'"><b>'+rulName(x)+"</b><small>"+imesc(rulWhen(x.mtime))+"</small></button>"}).join("")}
function rulRecent(d){var L=d&&d.recent||[];if(!L.length)return"";
 return'<section class="rlrc" aria-label="'+imesc(t("rl.recent"))+'"><h4>'+t("rl.recent")+"</h4>"+L.map(function(x){return'<div class="rlrow"><time>'+imesc(x.date)+"</time><span>"+imesc(x.what)+"</span>"+(x.status?"<small>"+imesc(x.status)+"</small>":"")+"</div>"}).join("")+"</section>"}
function rulDraw(){var R=$("rulRoot");if(!R)return;
 var h='<h2 class="cbdt" id="cbwt">'+t("rl.title")+'</h2><p class="cbnote cbpn">'+t("rl.sub")+"</p>";
 if(RUL.list===null)h+='<p class="cbfeed-s" role="status">'+t("fd.loading")+"</p>";
 else if(RUL.err&&!RUL.list.length||!RUL.list.length)h+='<div class="empty rlem">'+RULI.book+"<b>"+t(RUL.off||!RUL.err?"rl.none":"rl.err")+"</b><span>"+t(RUL.off||!RUL.err?"rl.noneSub":"rl.errSub")+'</span><button type="button" class="cbb press" data-rlretry="1"><span>'+t("fd.retry")+"</span></button></div>";
 else{var c=rulCur();
  h+='<div class="rlbody"><div class="rlbar"><button type="button" class="glass cap txt press rlpick" data-rlpick="1" aria-haspopup="menu" aria-expanded="false" aria-controls="chm">'+RULI.book+"<span>"+(c?rulName(c):t("rl.pick"))+"</span></button>"+
   '<div class="glass cap rlfind" role="search">'+IC.find+'<input id="rlq" type="search" enterkeyhint="search" autocomplete="off" placeholder="'+imesc(t("rl.search"))+'" aria-label="'+imesc(t("rl.search"))+'" value="'+imesc(RUL.q)+'"><small id="rlcnt" aria-live="polite"></small>'+
   '<button type="button" data-rlnx="-1" aria-label="'+imesc(t("rl.prev"))+'">'+IC.up+'</button><button type="button" data-rlnx="1" aria-label="'+imesc(t("rl.next"))+'">'+IC.down+"</button></div>"+(CFL.sv&&!(window.NWEB_NATIVE&&NWEB_NATIVE.caps&&NWEB_NATIVE.caps.selectionMenu)?'<button type="button" id="rulSvBtn" class="glass round press rlsv" disabled aria-label="'+imesc(t("rl.ask"))+'" title="'+imesc(t("rl.ask"))+'">'+RULI.ask+"</button>":"")+"</div>"+
   '<div class="rlw"><nav class="rln" aria-label="'+imesc(t("rl.title"))+'">'+rulNav()+"</nav>"+
   '<article class="rla" tabindex="-1">'+(RUL.doc&&RUL.doc.file===RUL.sel?'<p class="rlmeta">'+imesc(RUL.doc.file)+" · "+imesc(t("rl.mtime",{x:rulWhen(RUL.doc.mtime)}))+'</p>'+rulSwitch(RUL.doc)+rulBodyHtml(RUL.doc)+rulRecent(RUL.doc):RUL.err?'<p class="cbfeed-s" role="status">'+t("rl.err")+"</p>":'<p class="cbfeed-s" role="status">'+t("fd.loading")+"</p>")+"</article></div></div>"}
 var q=$("rlq"),had=q&&document.activeElement===q,pos=q?q.selectionStart:0;
 if($("chm").dataset.k==="rules")chmenu();
 R.innerHTML=h;kitLinkBody(R.querySelector(".rlmd"));rulPics(R.querySelector(".rlgd"));rulMark();if(had){q=$("rlq");if(q){q.focus();try{q.setSelectionRange(pos,pos)}catch(_){}}}}
function rulMd(d){return md(d.text,{link:kitDesignHref})+(d.design?md(d.design.text,{link:kitDesignHref}):"")}
/* page search: wrap every match in the body in <mark>, step with the arrows / Enter */
function rulMark(){var body=document.querySelector("#rulRoot .rlmd,#rulRoot .rlgd");RUL.hits=[];var c=$("rlcnt");if(!body){if(c)c.textContent="";return}
 var q=RUL.q.trim().toLowerCase();if(!q){if(c)c.textContent="";return}
 var exact=q===new URLSearchParams(location.search).get("mention");
 var W=document.createTreeWalker(body,NodeFilter.SHOW_TEXT),N=[],n;while((n=W.nextNode()))N.push(n);
 N.forEach(function(tn){var s=tn.nodeValue,l=s.toLowerCase(),i=l.indexOf(q);if(i<0)return;var f=document.createDocumentFragment(),at=0;
  var hits=exact?Array.from(s.matchAll(kitIdPattern())).filter(function(m){return m[0]===q}).map(function(m){return m.index}):null;
  if(hits)i=hits.shift();while(i>=0){f.appendChild(document.createTextNode(s.slice(at,i)));var m=document.createElement("mark");m.className="rlm";m.textContent=s.slice(i,i+q.length);f.appendChild(m);RUL.hits.push(m);at=i+q.length;i=hits?hits.shift():l.indexOf(q,at)}
  if(!at)return;
  f.appendChild(document.createTextNode(s.slice(at)));tn.parentNode.replaceChild(f,tn)});
 if(RUL.cur>=RUL.hits.length)RUL.cur=0;rulStep(0,true)}
function rulStep(d,quiet){var H=RUL.hits,c=$("rlcnt");if(!H.length){if(c)c.textContent=RUL.q.trim()?t("rl.nohit"):"";return}
 H.forEach(function(m){m.classList.remove("cur")});RUL.cur=(RUL.cur+d+H.length)%H.length;var m=H[RUL.cur];m.classList.add("cur");if(c)c.textContent=(RUL.cur+1)+" / "+H.length;
 var move=!quiet||d===0&&RUL.cur===0;
 if(RUL.q.trim().toLowerCase()===new URLSearchParams(location.search).get("mention"))rulMention(m,move);
 else if(move)m.scrollIntoView({block:"center",inline:"nearest"})}
/* select a passage -> "ask the Supervisor to change this": a draft in his conversation, to be completed and sent there */
function rulToSv(e){if(e)e.preventDefault();var k=CFL.sv,c=rulCur();if(!k||!RUL.pick)return;
 var txt="\u300a"+(c?c.name:"")+"\u300b\n"+RUL.pick.split("\n").map(function(l){return"> "+l}).join("\n")+"\n\n"+t("rl.draft"),old=CH.draft[k]||"";
 CH.draft[k]=old.trim()?old.replace(/\s+$/,"")+"\n\n"+txt:txt;var b=$("rulSvBtn");if(b)b.disabled=true;try{getSelection().removeAllRanges()}catch(_){}
 svOpen("sv");setTimeout(function(){var ta=$("imta");if(!ta)return;ta.value=CH.draft[k];imgrow();imbtn();ta.focus();ta.setSelectionRange(ta.value.length,ta.value.length)},60)}
document.addEventListener("selectionchange",function(){clearTimeout(rulSel.t);rulSel.t=setTimeout(rulSel,120)});
addEventListener("pointerdown",function(e){if(e.target.closest&&e.target.closest("#rulSvBtn"))e.preventDefault()},true);
addEventListener("click",function(e){var b=e.target.closest&&e.target.closest("#chm[data-k=rules] [data-rlf]");
 if(e.target.closest&&e.target.closest("#rulSvBtn")){e.preventDefault();rulSel();rulToSv(e);return}
 if(b){e.stopPropagation();chmenu();rulSelect(b.dataset.rlf);return}
 if(!e.target.closest||!e.target.closest("#rulRoot"))return;
 if((b=e.target.closest("[data-rlf]"))){rulSelect(b.dataset.rlf);return}
 if((b=e.target.closest("[data-rlpick]"))){e.stopPropagation();b.parentElement.scrollIntoView({block:"start"});
  chmenu('<div class="rlmenu-scroll" role="presentation">'+RUL.list.map(function(x){return mrow('type="button" role="menuitemradio" aria-checked="'+(x.file===RUL.sel)+'" data-rlf="'+imesc(x.file)+'"',RULI.book,rulName(x),imesc(rulWhen(x.mtime)))}).join("")+"</div>",b,{k:"rules",gap:4});return}
 if((b=e.target.closest("[data-rlview]"))){RUL.view=b.dataset.rlview==="text"?"text":"guide";try{var u=new URL(location.href);u.searchParams.set("view",RUL.view);history.replaceState(history.state,"",u)}catch(_){}var a=document.querySelector("#rulRoot .rla");rulDraw();if(a)a.scrollIntoView({block:"nearest"});return}
 if((b=e.target.closest("#rulRoot .rlgd img.mdimg"))){e.preventDefault();rulZoom(b);return}
 if((b=e.target.closest("[data-rlnx]"))){rulStep(+b.dataset.rlnx);return}
 if(e.target.closest("[data-rlretry]")){RUL.list=null;rulLoad()}},true);   /* capture: the board's own click handlers further down end bubbling for every button */
addEventListener("input",function(e){if(e.target.id!=="rlq")return;RUL.q=e.target.value;RUL.cur=0;var body=document.querySelector("#rulRoot .rlmd,#rulRoot .rlgd");if(body&&RUL.doc){if(body.classList.contains("rlgd")){body.innerHTML=NWEDIT.read(RUL.gd.text,{resolve:rulPicSrc}).html;rulPics(body)}else{body.innerHTML=rulMd(RUL.doc);kitLinkBody(body)}}rulMark()});
addEventListener("keydown",function(e){if(e.target.id==="rlq"&&e.key==="Enter"){e.preventDefault();rulStep(e.shiftKey?-1:1)}},true);
var rl0paint=cbPaint;cbPaint=function(){var r=rl0paint.apply(this,arguments);if(CB.page==="rules"){if(RUL.list===null&&cfOn())rulLoad();var R=$("rulRoot");if(R&&!R.firstChild)rulDraw()}else{var b=$("rulSvBtn");if(b)b.disabled=true}return r};
setInterval(function(){if(document.hidden||CB.page!=="rules"||!RUL.sel||RUL.ld)return;var n=++RUL.rq;   /* the file may have changed: read it again, redraw only when the text differs */
 cfReq("GET","/api/collab/rules/"+encodeURIComponent(RUL.sel)).then(function(r){if(n!==RUL.rq||!r.j||!RUL.doc||CB.page!=="rules")return;if(r.j.text!==RUL.doc.text||r.j.mtime!==RUL.doc.mtime||(r.j.design||{}).mtime!==(RUL.doc.design||{}).mtime||JSON.stringify(r.j.guide)!==JSON.stringify(RUL.doc.guide)){RUL.doc=r.j;rulGuide(-1);var s=getSelection();if(s&&!s.isCollapsed)return;rulDraw()}},noop)},30000);
/*@@seg:u2*/
function rulMention(m,move){var old=RUL.passage;RUL.passage=null;if(old&&old.isConnected)old.replaceWith(...old.childNodes);
 var block=m.closest("p,li,td,th,h1,h2,h3,h4,h5,h6,pre"),passage=m;
 if(block){var run=document.createRange(),first=m;while(first.parentNode!==block)first=first.parentNode;
  var last=first,breaks=function(n){return n.nodeType===1&&n.matches("p,ul,ol,pre,blockquote,div,table")};
  while(first.previousSibling&&!breaks(first.previousSibling))first=first.previousSibling;
  while(last.nextSibling&&!breaks(last.nextSibling))last=last.nextSibling;
  run.setStartBefore(first);run.setEndAfter(last);passage=document.createElement("span");passage.className="rlm";run.surroundContents(passage);RUL.passage=passage}
 if(!move)return;
 // The board's left transition reflows wrapped lines without changing scrollTop: wait for it, then bring the passage to the top (the margin under the bar is .rlm's scroll-margin-top).
 Promise.allSettled($("chat").getAnimations().filter(function(a){return a.transitionProperty==="left"}).map(function(a){return a.finished})).then(function(){
  if(!passage.isConnected||!m.classList.contains("cur")||CB.page!=="rules")return;
  passage.scrollIntoView({block:"start",inline:"nearest"});
 })}

/* T-434: no floating button next to the selection. iOS shell: the action is in the system selection menu (selActReg); browsers: the round button in the toolbar (#rulSvBtn), on only while a passage of the document is selected */
function rulPick(){var s=getSelection(),ok=CB.page==="rules"&&CFL.sv&&s&&s.rangeCount&&!s.isCollapsed&&s.toString().trim();
 var rg=ok&&s.getRangeAt(0),a=rg&&document.querySelector("#rulRoot .rlmd");if(!ok||!a||!a.contains(rg.commonAncestorContainer))return null;
 return{text:s.toString().replace(/\u00a0/g," ").trim()}}
function rulSel(){var b=$("rulSvBtn");if(!b)return;var p=rulPick();RUL.pick=p?p.text:"";b.disabled=!p}
selActReg("rulToSv",{title:function(){return t("rl.ask")},test:rulPick,run:function(p){RUL.pick=p.text;rulToSv()}});
