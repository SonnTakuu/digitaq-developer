/* ================= T-371 品牌卡（卡片回复区的品牌表）=================
   一张 reply.mode === "brand" 的卡在回复区显示品牌表：一行一个叫法（现在／顾问建议／理由／你的决定），
   没定的行「定这一行」、已定的行「改决定」；每张示意图一对「要／不要」；卡上「先定到这」和顾问圆钮（#bdAdv）。
   表从 GET /api/collab/brand/<ticket> 读，写 PATCH 同一接口（baseRev 落后 → 409 带当前表重画）；
   别人（顾问／PM）的改动经 SSE collab.brand 推送进来，亮一下并标「谁刚改」。顾问经 POST /api/collab/adv/brand 开。 */
var BD={ticket:null,card:null,doc:null,loading:false,edit:null,src:{},own:{},pin:{},hot:{},adv:null,ret:null,retTop:0,fl:0};
function bdE(x){return imesc(x==null?"":String(x))}
function bdWho(by){return by==="advisor"?t("bd.who.advisor"):by==="pm"?t("bd.who.pm"):t("bd.who.you")}
function bdRow(k){return BD.doc?BD.doc.rows.filter(function(r){return r.key===k})[0]||null:null}
/* 刚定下（或改回没定）的行先留在原位，直到下次打开这张卡，手指下面的行不跳 */
function bdPin(k){var r=bdRow(k);if(r&&BD.pin[k]==null)BD.pin[k]=!!r.decided}
function bdFileUrl(id){return "/api/collab/files/"+encodeURIComponent(id)}
function bdCount(){var d=BD.doc.rows.filter(function(r){return r.decided}).length;
 return{d:d,n:BD.doc.rows.length,open:BD.doc.rows.length-d,yes:BD.doc.images.filter(function(x){return x.pick===true}).length,no:BD.doc.images.filter(function(x){return x.pick===false}).length}}
function bdReset(ticket,card){BD.ticket=ticket;BD.card=card;BD.doc=null;BD.loading=false;BD.edit=null;BD.src={};BD.own={};BD.pin={};BD.hot={}}
function bdLoad(){if(!cfOn()||!BD.ticket||BD.loading)return;BD.loading=true;
 cfReq("GET","/api/collab/brand/"+encodeURIComponent(BD.ticket)).then(function(r){
  BD.loading=false;BD.doc=(r.j&&r.j.doc)?r.j.doc:{ticket:BD.ticket,rev:0,product:"",rows:[],images:[],by:null,at:null};cbPaintWin();
 },function(e){BD.loading=false;if(e&&e.status===404)BD.doc={ticket:BD.ticket,rev:0,product:"",rows:[],images:[],by:null,at:null};cbPaintWin()})}
function bdApply(doc,changed){BD.doc=doc;
 if(changed)changed.forEach(function(c){if(c&&c.by!=="owner")BD.hot[c.key+"|"+c.field]={by:c.by,at:Date.now()}});
 cbPaintWin();clearTimeout(BD.fl);BD.fl=setTimeout(function(){cbPaintWin()},4300)}
function bdWrite(ops,ok){if(!BD.doc)return;
 cfReq("PATCH","/api/collab/brand/"+encodeURIComponent(BD.ticket),{baseRev:BD.doc.rev,ops:ops}).then(function(r){
  if(r.j&&r.j.doc)bdApply(r.j.doc,[]);if(ok)toast(ok);
 },function(e){if(e&&e.status===409&&e.body&&e.body.doc){bdApply(e.body.doc,null);toast(t("bd.conflict"))}else toast(t("bd.saveFail"))})}
function bdHot(key,field){var h=BD.hot[key+"|"+field];if(!h)return"";var age=Date.now()-h.at;if(age>10*60e3)return"";return" bd-hot"+(age<4000?" bd-flash":"")}
function bdHotTag(key,fields){var h=null;fields.forEach(function(f){var x=BD.hot[key+"|"+f];if(x&&(!h||x.at>h.at))h=x});
 if(!h||Date.now()-h.at>10*60e3)return"";return'<em class="bdwho">'+IC.pen+"<span>"+bdE(t("bd.who.changed",{who:bdWho(h.by)})+" · "+pjAgo(h.at))+"</span></em>"}
function bdCell(r,f,lab,extra){return'<div class="bdc bd-'+f+bdHot(r.key,f)+'" role="cell"><small class="bdk">'+lab+"</small><span>"+bdE(r[f])+"</span>"+(extra||"")+"</div>"}
function bdEditor(r){var src=BD.src[r.key]||"sug",own=BD.own[r.key]!=null?BD.own[r.key]:(r.decided&&r.decision!==r.suggest&&r.decision!==r.current?r.decision:"");
 if(!BD.src[r.key]&&r.decided)src=r.decision===r.suggest?"sug":r.decision===r.current?"cur":"own";
 var opt=function(k,txt){return'<button type="button" role="radio" class="glass cap txt press" aria-checked="'+(src===k)+'" data-bdsrc="'+k+'" data-bdk="'+r.key+'">'+txt+"</button>"};
 return'<div class="bded" role="group" aria-label="'+bdE(t("bd.editOf",{x:r.label}))+'"><div class="cbaw bdopts" role="radiogroup" aria-label="'+t("bd.col.decision")+'">'+opt("sug",t("bd.opt.sug"))+opt("cur",t("bd.opt.cur"))+opt("own",t("bd.opt.own"))+"</div>"+
  (src==="own"?'<div class="bdown">'+kitInputBox('<textarea id="bdin" rows="1" maxlength="200" enterkeyhint="done" data-bdk="'+r.key+'" placeholder="'+t("bd.ownPh")+'" aria-label="'+t("bd.ownPh")+'">'+bdE(own)+"</textarea>",false)+"</div>":'<p class="bdpre">'+bdE(src==="sug"?r.suggest:r.current)+"</p>")+
  '<div class="cbbtns bdbtns">'+(r.decided?'<button type="button" class="bdundo press" data-bdundo="'+r.key+'">'+t("bd.undo")+"</button>":"")+'<button type="button" class="cbb press bdcancel" data-bdx="'+r.key+'">'+t("common.cancel")+"</button>"+
  '<button type="button" class="cbb pri press bdok" data-bdok="'+r.key+'">'+CBI.ok+"<span>"+t("bd.ok")+"</span></button></div></div>"}
function bdRowH(r,ro){var ed=!ro&&BD.edit===r.key,dec=r.decided;
 var decH='<div class="bdc bd-decision'+bdHot(r.key,"decision")+'" role="cell"><small class="bdk">'+t("bd.col.decision")+"</small>"+
  (dec?'<span class="bddv">'+CBI.ok+"<b>"+bdE(r.decision===r.suggest?t("bd.sameSug"):r.decision)+"</b></span>":ro||ed?'<span class="bddv bdnone">'+t("bd.none")+"</span>":"")+
  (ro||ed?"":dec?'<button type="button" class="glass round press bdpen" data-bdedit="'+r.key+'" aria-label="'+bdE(t("bd.changeOf",{x:r.label}))+'" title="'+t("bd.change")+'">'+IC.pen+"</button>":'<button type="button" class="glass cap txt press bdgo" data-bdedit="'+r.key+'" aria-expanded="'+ed+'">'+t("bd.go")+"</button>")+"</div>";
 return'<div class="bdr'+(dec?" done":"")+(ed?" editing":"")+'" role="row" data-bdrow="'+r.key+'"><div class="bdl" role="rowheader"><b>'+bdE(r.label)+"</b>"+(dec?cbChip("s-done",t("bd.decided")):"")+"</div>"+bdCell(r,"current",t("bd.col.current"))+bdCell(r,"suggest",t("bd.col.suggest"),bdHotTag(r.key,["suggest","reason"]))+bdCell(r,"reason",t("bd.col.reason"))+decH+(ed?bdEditor(r):"")+"</div>"}
function bdImgs(ro){var L=BD.doc.images;if(!L.length)return"";
 return'<h5 class="bdh5">'+t("bd.images.h",{n:L.length})+'<small>'+t("bd.images.sub")+'</small></h5><ol class="cbmul bdimgs">'+L.map(function(x,i){var r=bdRow(x.rowKey);
  return'<li class="cbirow'+bdHot("img:"+i,"pick")+'" data-bdimgrow="'+i+'"><button type="button" class="cbith press" data-bdimg="'+i+'" aria-label="'+bdE(t("cb.img.open",{x:x.caption}))+'"><img alt="" src="'+bdE(bdFileUrl(x.fileId))+'"></button>'+
   '<div class="cbib"><span>'+bdE(x.caption)+'</span><small class="bdfor">'+bdE(t("bd.images.for")+(r?r.label:""))+"</small>"+
   (ro?'<small class="bdpicked">'+(x.pick===true?t("bd.yes"):x.pick===false?t("bd.no"):t("bd.picked.none"))+"</small>":'<div class="cbmr"><div class="cbaw" role="radiogroup" aria-label="'+bdE(x.caption)+'">'+[true,false].map(function(v){return'<button type="button" role="radio" class="glass cap txt press" aria-checked="'+(x.pick===v)+'" data-bdpick="'+i+":"+(v?1:0)+'">'+(v?t("bd.yes"):t("bd.no"))+"</button>"}).join("")+"</div></div>")+
   "</div></li>"}).join("")+"</ol>"}
function bdOrder(){var open=[],done=[];BD.doc.rows.forEach(function(r){var d=BD.pin&&BD.pin[r.key]!=null?BD.pin[r.key]:r.decided;(d?done:open).push(r)});return[open,done]}
function bdTable(ro){var g=ro?[[],BD.doc.rows]:bdOrder();
 var hd=function(t2,L){return L.length?'<div class="bdgh" role="row"><span role="columnheader">'+t2+" · "+L.length+" "+t("bd.rows")+"</span></div>":""};
 return'<div class="bdtab" role="table" aria-label="'+t("bd.title")+'"><div class="bdhd" role="row"><span role="columnheader">'+t("bd.col.label")+"</span><span role=\"columnheader\">"+t("bd.col.current")+"</span><span role=\"columnheader\">"+t("bd.col.suggest")+"</span><span role=\"columnheader\">"+t("bd.col.reason")+"</span><span role=\"columnheader\">"+t("bd.col.decision")+"</span></div>"+
  (ro?"":hd(t("bd.group.open"),g[0]))+g[0].map(function(r){return bdRowH(r,ro)}).join("")+(ro?"":hd(t("bd.group.done"),g[1]))+g[1].map(function(r){return bdRowH(r,ro)}).join("")+"</div>"}
function bdReply(c){var n=bdCount();
 var sum=t("bd.sum",{d:n.d,n:n.n})+(n.yes+n.no?" · "+t("bd.sumImg",{x:n.yes+n.no,y:BD.doc.images.length}):"");
 return'<div class="bd" data-bdt="'+bdE(BD.ticket)+'"><div class="bdsum"><b>'+bdE((BD.doc.product?BD.doc.product+" · ":"")+t("bd.title"))+"</b><span>"+bdE(sum)+'</span><i class="bdbar" aria-hidden="true"><i style="width:'+Math.round(n.d/n.n*1000)/10+'%"></i></i></div>'+
  '<p class="bdnote">'+t("bd.note")+"</p>"+bdTable(false)+bdImgs(false)+
  '<div class="cbift"><p class="cbisum">'+bdE(t("bd.handin.sum",{d:n.d,o:n.open}))+'</p><div class="cbbtns"><button type="button" class="cbb pri press" data-bdhand="'+bdE(c.id)+'">'+CBI.ok+"<span>"+t("bd.handin")+"</span></button></div></div></div>"}
function bdAns(c){var n=bdCount();
 return'<div class="cbdone ok">'+CBI.ok+'<div><b>'+bdE(c.ans.text)+"</b><span>"+bdE(pjAgo(c.ans.at)+" · "+t("bd.ans.sub",{n:n.open}))+"</span></div></div>"+
  '<details class="bdro"><summary class="glass cap txt">'+t("bd.viewTable")+"</summary>"+bdTable(true)+bdImgs(true)+"</details>"}
var bd0reply=cbReply;
cbReply=function(c){if(!(c&&c.reply&&c.reply.mode==="brand"))return bd0reply.apply(this,arguments);
 if(BD.ticket!==c.ticket)bdReset(c.ticket,c.id);
 if(!BD.doc){if(!BD.loading)bdLoad();return'<div class="bd bd-loading" role="status">'+t("bd.loading")+"</div>"}
 if(!BD.doc.rows.length)return'<div class="bd bd-empty" role="status">'+t("bd.empty")+"</div>";
 return c.ans?bdAns(c):bdReply(c)};
/* 已答的品牌卡：把「先定到这：…」的原文显示出来（普通卡 ok 回法用不了，brand 无逐项答案） */
var bd0cfAns=cfAns;
cfAns=function(c,a){if(c&&c.mode0==="brand"&&a&&a.ok){var ap=a.applied||{},rcp=a.imported?"imported":a.receipt;
 return{ok:true,at:cfMs(a.at),text:a.text||t("cb.r.pass"),say:"",receipt:rcp,rc:cfRcText(rcp),imp:!!a.imported,files:a.files||[],picks:a.picks||null,notes:a.notes||null,q:"",lb:"fix",from:a.from||null}}
 return bd0cfAns(c,a)};
/* 顾问圆钮：加在卡片的输入条行（.cbsay）上，点它开这张卡的品牌顾问 */
function bdAdvOpen(){var card=BD.card;if(!card)return;
 cfReq("POST","/api/collab/adv/brand",{card:card}).then(function(r){
  var a=r.j&&r.j.advisor;if(!a)return;var o=advGet(a.id);if(o)Object.assign(o,a);else ADV.l.push(a);
  BD.adv=a.id;BD.ret=BD.ticket;try{BD.retTop=$("cbwv").scrollTop}catch(_){BD.retTop=0}
  advGo(a.id);
 },function(e){toast(t(e&&e.code==="adv_full"?"adv.full":"adv.fail"))})}
var bd0win=cbPaintWin;
cbPaintWin=function(){var r=bd0win.apply(this,arguments);
 try{var card=CB.det&&cbCardOf(CB.det,null,true),say=document.querySelector("#cbW .cbsay");
  bdFit();
  if(card&&card.reply&&card.reply.mode==="brand"&&say&&!$("bdAdv")){var b=document.createElement("button");b.type="button";b.id="bdAdv";b.className="glass round press";
   b.setAttribute("aria-label",t("bd.advBtn"));b.title=t("bd.advBtn");b.innerHTML=IC.spark;say.appendChild(b)}
 }catch(_){}return r};
/* 五栏需要宽度：窄于 BD_COLS 时每行折成块（按表自身宽度量，窄卡在宽窗口里也折块） */
var BD_COLS=620;
function bdFit(){[].forEach.call(document.querySelectorAll("#cbW .bd, #cbW .bdro"),function(e){var n=e.clientWidth<BD_COLS;if(e.classList.contains("bdn")!==n)e.classList.toggle("bdn",n);
 e.querySelectorAll(".bdtab").forEach(function(x){x.classList.toggle("bdn",n)})})}
addEventListener("resize",function(){bdFit()});
document.addEventListener("toggle",function(){bdFit()},true);
/* 先定到这：把已定的行交回（答这张卡），没定的保持现状 */
function bdHandIn(id){var c=CBD.cd(cbS(),id);if(!c||c.ans)return;var n=bdCount();
 var tx=t("bd.handin.text",{d:n.d})+(n.yes?t("bd.handin.imgs",{n:n.yes}):"");
 BD.edit=null;
 var b={clientId:cfCid("r"),rev:c.rev,ok:true,text:tx};
 cfReq("POST","/api/collab/cards/"+encodeURIComponent(id)+"/reply",b).then(function(r){
  var j=r.j||{};cfMerge(j);var tk=cbTix(c.ticket);cbHi(c.ticket);
  cbFlash({text:t(tk&&tk.g==="wait"?"cb.fl.stay":"cb.fl.replied",{x:tx,title:tk?tk.title:"",col:t("cb.tg."+(tk&&tk.g!=="queue"?tk.g:"run"))}),next:j.next?j.next.ticket:null,left:j.next?j.next.left:0});
  cfPaint();window.dqTone&&dqTone();
 },function(e){toast(t("bd.saveFail"))})}
/* 输入条行里的点击、编辑器、要／不要、看大图、先定到这 */
addEventListener("click",function(e){var tg=e.target;if(!tg.closest)return;var b=tg.closest("button,summary");if(!b)return;var d=b.dataset||{};
 var eat=function(){e.preventDefault();e.stopPropagation()};
 if(b.id==="bdAdv"){eat();bdAdvOpen();return}
 if(d.bdedit){eat();BD.edit=BD.edit===d.bdedit?null:d.bdedit;delete BD.src[d.bdedit];delete BD.own[d.bdedit];cbPaintWin();bdFocus();return}
 if(d.bdsrc){eat();BD.src[d.bdk]=d.bdsrc;cbPaintWin();if(d.bdsrc==="own"){var ta=$("bdin");ta&&ta.focus({preventScroll:true})}bdFocus();return}
 if(d.bdx){eat();BD.edit=null;cbPaintWin();return}
 if(d.bdundo){eat();BD.edit=null;bdPin(d.bdundo);bdWrite([{key:d.bdundo,field:"decided",value:false},{key:d.bdundo,field:"decision",value:null}]);return}
 if(d.bdok){eat();var r=bdRow(d.bdok);if(!r)return;var src=BD.src[r.key]||(r.decided?null:"sug"),ta2=$("bdin");
  if(!src)src=r.decision===r.suggest?"sug":r.decision===r.current?"cur":"own";
  var v=src==="sug"?r.suggest:src==="cur"?r.current:(ta2?ta2.value.trim():(BD.own[r.key]||"").trim());
  if(!v){toast(t("bd.needOwn"));ta2&&ta2.focus();return}
  BD.edit=null;bdPin(r.key);bdWrite([{key:r.key,field:"decision",value:v},{key:r.key,field:"decided",value:true}],t("bd.done",{x:r.label}));return}
 if(d.bdpick){eat();var p=d.bdpick.split(":"),i=+p[0],v2=p[1]==="1";var im=BD.doc.images[i];if(!im)return;bdWrite([{key:im.fileId,field:"pick",value:im.pick===v2?null:v2}]);return}
 if(d.bdimg!=null){eat();cbLb(BD.doc.images.map(function(x){return{u:bdFileUrl(x.fileId),c:x.caption}}),+d.bdimg);return}
 if(d.bdhand){eat();bdHandIn(d.bdhand);return}
},true);
addEventListener("input",function(e){var tg=e.target;if(tg&&tg.id==="bdin"){BD.own[tg.dataset.bdk]=tg.value;bdGrow(tg);setTimeout(bdFocus,30)}},true);
function bdGrow(ta){if(!ta||!ta.isConnected)return;ta.style.height="";var h=ta.clientHeight;while(ta.value&&h<160&&ta.scrollHeight>h){h=Math.min(160,ta.scrollHeight);ta.style.height=h+"px"}ta.style.overflowY=ta.scrollHeight>ta.clientHeight+1?"auto":"hidden"}
/* 编辑器（直到取消／定下）整体停在输入条上方：把卡滚到按钮落在输入条上沿 20px 之上 */
function bdFocus(again){var e=BD.edit&&document.querySelector('#cbW [data-bdrow="'+BD.edit+'"] .bded'),sc=$("cbwv"),say=document.querySelector("#cbW .cbsay");if(!e||!sc)return;
 var bot=e.getBoundingClientRect().bottom,lim=(say?say.getBoundingClientRect().top:sc.getBoundingClientRect().bottom)-20,top=sc.getBoundingClientRect().top+8,d=bot-lim;
 if(d<0&&e.getBoundingClientRect().top>=top)return;if(d<0)d=e.getBoundingClientRect().top-top;
 else if(e.getBoundingClientRect().top-d<top)d=e.getBoundingClientRect().top-top;
 try{sc.scrollBy({top:d,behavior:matchMedia("(prefers-reduced-motion:reduce)").matches?"auto":"smooth"})}catch(_){sc.scrollTop+=d}
 if(!again)setTimeout(function(){bdFocus(1)},500)}
/* 别人（顾问／PM）刚改：收 collab.brand 推送后重拉整表，只亮别人的改动 */
var bd0sse=chsse.open;chsse.open=function(){var r=bd0sse.apply(this,arguments),es=CH.es;
 if(es&&!es._bd){es._bd=1;es.addEventListener("collab.brand",function(e){
  if(CH.es!==es)return;var d={};try{d=e.data?JSON.parse(e.data):{}}catch(_){}
  if(!BD.ticket||!BD.doc||d.ticket!==BD.ticket)return;if(d.rev<=BD.doc.rev)return;
  var changed=d.changed||[];BD.loading=false;
  cfReq("GET","/api/collab/brand/"+encodeURIComponent(BD.ticket)).then(function(r){if(r.j&&r.j.doc)bdApply(r.j.doc,changed)},function(){});
 })}return r};
/* 离开这张卡的顾问对话：看板钮直接回到卡，宽屏以外的胶囊上写「回到卡」 */
function bdBackToCard(){var k=BD.ret,top=BD.retTop;cbChat(false);setTimeout(function(){cbOpen(k);if(top)setTimeout(function(){var s=$("cbwv");if(s)s.scrollTop=top},80)},0)}
var bd0svCb=svCb;svCb=function(){if(BD.adv&&BD.ret&&CH.cur===BD.adv){bdBackToCard();return true}return bd0svCb.apply(this,arguments)};
(function(){var busy=false,fix=function(){if(busy)return;busy=true;try{var b=$("cbcb"),on=!!(BD.adv&&BD.ret&&CH.cur===BD.adv);
 if(b&&b.classList.contains("cap")){var s=b.querySelector("span"),want=on?t("bd.back"):t("cb.chat.board");if(s&&s.textContent!==want){s.textContent=want;b.setAttribute("aria-label",want)}}}catch(_){}busy=false};
 new MutationObserver(fix).observe(document.body,{childList:true,subtree:true,characterData:true});setTimeout(fix,500)})();
/* 开另一张卡时清掉「刚定下就留在原位」的钉住 */
var bd0open=cbOpen;cbOpen=function(id){if(id!==CB.det)BD.pin={};return bd0open.apply(this,arguments)};
