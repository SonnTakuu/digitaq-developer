/* 工单窗口（B9）：窗口头标题＝NavigationStack（多行大标题，往下滚收成一行小标题，只跟自己的滚动区）、留言条＝SafeAreaInset(bottom)、
   标签行＝ViewThatFits、正文＝ScrollView data-anchor=keep、跳到某一步＝DQLayout.scrollTo（t_dbad38d7）。旧的自量位置的标题收放、留言条让位、保锚、标签行量宽整块删除。
   与首页同在一个 <script>，TW 占位原位换回，函数声明提升。 */
/*@@seg:w03*/
/* a card picture has loaded: remember its proportions and correct its row in place (no repaint) */
function cbImgAr(e){var im=e&&e.target||e,b=im&&im.parentNode;if(!b||im.tagName!=="IMG"||!im.naturalWidth||!b.classList||!b.classList.contains("cbimb"))return;
 var ar=im.naturalWidth/im.naturalHeight,f=b.parentNode,row=f.parentNode,sa=0;CBAR[b.dataset.cbu]=ar;f.style.setProperty("--ar",ar);
 [].forEach.call(row.children,function(x){sa+=+x.style.getPropertyValue("--ar")||.75});row.style.setProperty("--sar",sa)}
addEventListener("load",cbImgAr,true);
/*@@seg:w09*/
/* the narrow window is a sheet: pull its head down to close（Sheet data-dismiss=drag 要窗口自己是 Sheet 容器，窗口外壳还在首页；先登记手势例外）；关窗时清掉拖出来的位移 */
function cbWinPull(){var y0=null,dy=0;addEventListener("touchstart",function(e){var h=e.target.closest&&e.target.closest(".cbwh");y0=h&&CB.det&&!e.target.closest("button")?e.touches[0].clientY:null;dy=0},{passive:true});
 addEventListener("touchmove",function(e){if(y0==null)return;dy=Math.max(0,e.touches[0].clientY-y0);var W=$("cbW");if(W){W.style.transition="none";W.style.transform="translateY("+dy+"px)"}},{passive:true});
 addEventListener("touchend",function(){if(y0==null)return;y0=null;var W=$("cbW");if(W){W.style.transition="";if(dy>90)cbClose();else W.style.transform=""}},{passive:true});
 document.addEventListener("cbwinreset",function(){var W=$("cbW");if(W)W.style.transform=""})}cbWinPull();
/*@@seg:w10*/
var cf0pw=cbPaintWin;cbPaintWin=function(){var r=cf0pw.apply(this,arguments),d=CB.det;if(!cfOn()||!d)return r;
 if(d.indexOf("idea:")!==0)return r;var L=((CBD.idf(CFS,d.slice(5))||{}).chat||[]),n=L.filter(function(m){return m.who==="pm"}).length,was=CFL.lastPm[d];
 CFL.lastPm[d]=n;if(was!=null&&n>was)cbToEnd();return r};
/*@@seg:w11*/
function taGrow(ta){var isSay=ta?.id==="cbsy",isItem=ta?.dataset?.cbin!=null;if(!(isSay||isItem)||!ta.isConnected)return;ta.style.height="";
 var box=isSay?ta.parentElement:null;
 if(box)box.style.removeProperty("--cbsy-height");
 var h=ta.clientHeight,cap=isSay?parseFloat(getComputedStyle(ta).maxHeight):120;
 // The radius inset narrows the text column. Grow until all lines fit or the Kit input reaches its scroll height cap.
 while(ta.value&&h<cap&&ta.scrollHeight>h){h=Math.min(cap,ta.scrollHeight);ta.style.height=h+"px";if(box)box.style.setProperty("--cbsy-height",h+"px")}
 var over=ta.scrollHeight>ta.clientHeight+1;ta.style.overflowY=over?"auto":"hidden";
 // Measuring starts at one line, which resets WebKit's scroll offset even when the typing caret is still at the end.
 if(over&&isSay&&ta===document.activeElement&&ta.selectionStart===ta.value.length&&ta.selectionEnd===ta.value.length)ta.scrollTop=ta.scrollHeight}
/*@@seg:w13*/
/* 标签行（B9.2.2）：三个候选交给 ViewThatFits——全排、前两个＋「+n」、只留第一个＋「+n」；放得下哪个由容器按实际内容宽选（项目名和字号会改变所需宽度），页面不量。
   「等了多久」(.cbw) 不进标签行，另起一小行放在标题下面（原先放不下时也是掉到自己一行）。 */
function cbDkVtf(dkHtml){var d=document.createElement("div");d.innerHTML=dkHtml;var row=d.firstChild,w=row.querySelector(".cbw"),wait="";if(w){wait=w.outerHTML;w.remove()}
 var c=[].map.call(row.children,function(e){return e.outerHTML}),n=c.length,
  more=function(k){return n>k?'<button type="button" class="cbchip kit-tag kit-tag-badge cbdkn press" aria-haspopup="menu" aria-expanded="false" data-cbkeep="'+k+'">+'+(n-k)+"</button>":""};
 return{wait:wait,html:'<div data-c="ViewThatFits" class="cbdkv" data-fit="content"><div class="cbdk">'+c.join("")+"</div>"+(n>2?'<div class="cbdk">'+c.slice(0,2).join("")+more(2)+"</div>":"")+
  '<div class="cbdk">'+c.slice(0,1).join("")+more(1)+"</div></div>"}}
/* 「+N」点开：藏起来的那几个（第一个候选里排在前 k 个之后的） */
function cbDkHid(b){var all=document.querySelector("#cbW .cbdkv>.cbdk:first-child"),k=+(b&&b.dataset.cbkeep)||1;return all?[].slice.call(all.children).slice(k):[]}
/* 滚动区里的每一块带上 data-scroll-id：重画、图片撑高后容器按它保住正在看的那一项（data-anchor=keep） */
function cbScrollIds(v){var n={};[].forEach.call(v.children,function(c){if(c.hasAttribute("data-scroll-id"))return;var k=c.id||c.dataset.jbc||(String(c.className).split(" ")[0]||c.tagName);n[k]=(n[k]||0)+1;c.setAttribute("data-scroll-id",c.id||c.dataset.jbc||k+":"+n[k])})}
/* 滚到最底（新消息到、发出一条之后）：底上那一小块空白（.cbwend）的下沿贴到滚动区下沿 */
function cbToEnd(){var v=$("cbwv");if(!v)return;
 requestAnimationFrame(function(){v.setAttribute("data-anchor","off");clearTimeout(v._cbT);   /* 滚的这一下期间容器的保锚先歇着（它按滚之前记的那一项把位置拉回去），滚完它自己重新记 */
  var e=v.querySelector(":scope>.cbwend");if(e)e.scrollIntoView({block:"end"});
  v._cbT=setTimeout(function(){v.setAttribute("data-anchor","keep")},300)})}
/* 新消息到时原来就在底，就跟到底（B9.3：对话类的 defaultScrollAnchor(.bottom)；容器的 data-anchor 一个滚动区只能选一种，这里是保锚，所以「在不在底」用底上那一小块（.cbwend）进没进视野来判断，不量位置） */
function cbEndWatch(){var v=$("cbwv"),s=v&&v.querySelector(":scope>.cbwend");if(!v||!s||!window.IntersectionObserver)return;var w=v._cbEnd;
 if(w&&w.s===s)return;if(w){w.io.disconnect();w.mo.disconnect()}
 w=v._cbEnd={s:s,at:false};w.io=new IntersectionObserver(function(es){w.at=es[es.length-1].isIntersecting},{root:v,threshold:0});w.io.observe(s);
 w.mo=new MutationObserver(function(){if(w.at)cbToEnd()});w.mo.observe(v,{childList:true,subtree:true})}
function cbPaintWin(){var W=$("cbW");if(!W)return;var id=CB.det;if(!id){W.innerHTML="";W.dataset.det="";document.dispatchEvent(new Event("cbwinreset"));return}
 W.classList.remove("cb-ticket-thread");
 var isI=id.indexOf("idea:")===0,card=cbCardOf(id,null,true),idea=isI&&CBD.idf(cbS(),id.slice(5)),same=W.dataset.det===id,cardId=card?card.id:"",ae=document.activeElement,fid=ae&&W.contains(ae)&&ae.id||"",sel=fid&&ae.selectionStart!=null?[ae.selectionStart,ae.selectionEnd]:null,sy=$("cbsy"),sv=id==="idea:+"?CFL.nw:same&&sy?sy.value:(dqdGet(dqdWKey(id))||{}).v||"",nw=id==="idea:+";
 var talk=cfOn()&&cbTix(id)?'<button class="glass round press" id="cbTalk" aria-label="'+t(CFL.sv?"sv.conv":"cb.chat.open")+'">'+CBI.chat+'</button>':"";
 /* T-135: the page's tag row (.cbdk) sits in the header next to the number; the title is the NavigationStack's large title (first thing in the scroll area) */
 var pg=id==="proj"?cbProjPage():id==="feed"?fdPage():isI?cbIdeaPage(id.slice(5)):cbPage(id,false),dk=/^<div class="cbdk">[\s\S]*?<\/div>/.exec(pg);
 var rest=dk?pg.slice(dk[0].length):pg,tt=/^<h2 class="cbdt" id="cbwt">([\s\S]*?)<\/h2>/.exec(rest),rsh=cbTix(id)?cbRsHtml(cbTix(id)):"";if(tt)rest=rest.slice(tt[0].length);
 var vt=dk?cbDkVtf(dk[0]):{wait:"",html:""};
 var inl=tt||rsh?'<div class="cbwti" aria-hidden="true">'+rsh+(tt?'<span data-c="NavTitleInline">'+tt[1]+"</span>":"")+"</div>":"",
  wh='<div class="cbwh" data-c="Toolbar"><i class="cbwg" aria-hidden="true"></i>'+(id!=="proj"&&id!=="feed"?'<span class="cbid">'+imesc(isI?id.slice(5):id)+"</span>":"")+vt.html+inl+talk+'<button class="glass round press" id="cbwx" aria-label="'+t("cb.close")+'">'+IC.x+"</button></div>",
  head=tt||rsh?'<div class="cbwtr" data-scroll-id="ttl">'+rsh+(tt?'<h2 data-c="NavTitle" class="cbdt" id="cbwt">'+tt[1]+"</h2>":"")+"</div>":"",
  wait=vt.wait?'<div class="cbdk cbwwait" data-scroll-id="wait">'+vt.wait+"</div>":"",
  say=nw||idea&&idea.st!=="dropped"||!isI&&id!=="proj"&&cbTix(id)&&cbTix(id).g!=="dropped"?'<div class="cbsay">'+(card?(card.held?'<small class="glass cap">'+t(card.hold&&card.hold.intent==="comment"?"cb.commentHeld":"cb.pwSub")+'</small>':cbDraft(card.id).fix?'<small class="glass cap cbtag"><button type="button" class="press" data-cbfixx="'+imesc(card.id)+'" aria-label="'+imesc(t("cb.fixCancel"))+'"><span>'+imesc(t("cb.tagAs",{x:t("cb.lb."+cbRevisionLabel(card))}))+'</span><i aria-hidden="true">&times;</i></button></small>':'<small class="glass cap">'+t("cb.informal")+'</small>'):"")+kitInputBox('<textarea id="cbsy" rows="1" maxlength="'+(nw?2000:600)+'" enterkeyhint="send" placeholder="'+imesc(nw?t(CFL.transcribing?"cb.transcribing":"cf.idea.addPh"):t(isI?"cb.idea.sayPh":card?(cbDraft(card.id).fix&&!card.held?"cb.fixPh":"cb.sayPh"):"cb.ticketSayPh"))+'" aria-label="'+imesc(t(nw?"cf.idea.addT":isI?"cb.idea.sayPh":card?"cb.sayPh":"cb.ticketSayPh"))+'">'+imesc(sv)+'</textarea>'+cbSyBtnH(id,sv),true)+"</div>":"";
 /* B9.4 留言条＝SafeAreaInset(bottom)，写成滚动区的下一个兄弟：自己占一条、滚动区自动变矮让出、键盘出来整条上移；录音条、附件条、输入条都在它里面 */
 var h='<div class="cbwns" data-c="NavigationStack" data-title-mode="large" data-title-lines="3" data-title-follow="self">'+wh+
  '<div class="cbwv" id="cbwv" data-c="ScrollView" data-anchor="keep" tabindex="-1">'+head+wait+rest+'<div class="cbwend" aria-hidden="true"></div></div>'+
  (say?'<div class="cbsayw" data-c="SafeAreaInset" data-edge="bottom"><div class="cbrec cb-win-rec" id="cbrec"></div>'+say+"</div>":'<div class="cbrec cb-win-rec" id="cbrec"></div>')+"</div>";
 /* T-097: the same window again: nothing changed -> leave it as it is; something changed -> only those parts (his draft, focus, images stay) */
 W.dataset.det=id;W.dataset.card=cardId;if(same){if(W._h===h)return;dqMorph(W,h)}else{W.innerHTML=h;[].forEach.call(W.querySelectorAll("#cbsy,textarea[data-cbin]"),dqdCaret)}W._h=h;
 [].forEach.call(W.querySelectorAll(".cbimb>img"),function(im){if(im.complete)cbImgAr(im)});   /* T-378: the list thumbnail already loaded this picture, so its load event is gone before the window is in the page */
 var v=$("cbwv");if(v)cbScrollIds(v);
 cbRecPaint();taGrow($("cbsy"));CB.own=Date.now();cbEndWatch();if(fid&&$(fid)){$(fid).focus({preventScroll:true});if(sel)try{$(fid).setSelectionRange(sel[0],sel[1])}catch(_){}}}
/*@@seg:w14*/
function cbSay(id){var ta=$("cbsy"),tx=ta?ta.value.trim():"";if(!tx)return;
 if(id.indexOf("idea:")===0){ta.value="";cbSyBtn();CBD.ideaSay(CH.cur,id.slice(5),tx);cbToEnd();return}
 var tk=cbTix(id);if(!tk)return;var card=cbCardOf(id,null,true);
 ta.value="";cbSyBtn();CB.q={k:CH.cur,ref:t("cb.q.ref",{k:card?cbKind(card.kind):"",id:tk.id,title:tk.title})};
 var wk=dqdWKey(id);dqdPut(wk,"");DQD.src={b:wk,v:tx};imsend(CH.cur,{kind:"text",text:tx});DQD.src=null;toast(t("cb.said"))}
/* B9.6 跳到某一步／某张卡：DQLayout.scrollTo，顶上留白由滚动区的 scroll-padding（＝--dq-inset-top）给 */
function cbGoTo(el,pos){var v=$("cbwv");if(!v||!el)return;var sid=el.getAttribute("data-scroll-id");if(!sid){sid=el.id||"go";el.setAttribute("data-scroll-id",sid)}DQLayout.scrollTo(v,sid,pos)}
function cbJump(to,focus){var el=$(to==="reply"?"cbreply":"cftalk"),v=$("cbwv");if(!el||!v)return;
 if(v.contains(el))cbGoTo(el,"top");
 if(focus){el.tabIndex=-1;el.focus({preventScroll:true})}}
function cfTalkBottom(){cbToEnd()}
/*@@seg:w15*/
function jbWant(){var w=JB.want,W=$("cbW"),v=$("cbwv");if(!w||!W||!v||!CB.det)return;if(Date.now()-w.t>6000){JB.want=null;return}
 var el=W.querySelector('[data-jbc="'+w.id+'"]');
 if(!el){if(cbOn()&&API.live&&Date.now()-w.t<5000)return;el=W.querySelector('[data-jbk="'+w.kind+'"]');if(!el){JB.want=null;return}}   /* live: the detail (older / withdrawn cards) may still be on its way */
 var folds=[],parent=el.parentElement;while(parent&&parent!==v){if(parent.matches("details:not([open])"))folds.push(parent);parent=parent.parentElement}
 folds.forEach(function(f){f.open=true});
 if(el.dataset.jbx&&!CB.exp[el.dataset.jbx]){CB.exp[el.dataset.jbx]=true;cbPaintWin();return}   /* a step entry: open it so the card text shows (cbPaintWin calls back here) */
 JB.want=null;if(!el.hasAttribute("tabindex"))el.tabIndex=-1;
 if(el.classList.contains("cbdk"))v.scrollTop=0;else cbGoTo(el,"center");
 el.classList.add("jbhi");try{el.focus({preventScroll:true})}catch(_){}setTimeout(function(){el.classList.remove("jbhi")},2600)}
function jbPh(){var ta=$("imta");if(!ta)return;var on=!!(cbOn()&&cbProj()&&$("cbB")&&CB.k===CH.cur&&(!CB.chat||cbSplitOk())),base=ta.dataset.jbph!=null?ta.dataset.jbph:ta.placeholder;
 if(on){var x=base+t("jb.ph"),cs=getComputedStyle(ta),c=(jbPh.c=jbPh.c||document.createElement("canvas").getContext("2d"));c.font=cs.fontStyle+" "+cs.fontWeight+" "+cs.fontSize+" "+cs.fontFamily;
  var room=ta.clientWidth-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight)-2;ta.dataset.jbph=base;ta.placeholder=room>0&&c.measureText(x).width<=room?x:base}
 else if(ta.dataset.jbph!=null){ta.placeholder=ta.dataset.jbph;delete ta.dataset.jbph}}
/*@@seg:w21*/
/* （旧：留言条／附件条量高写 --cbsay-h／--cbtray-h、窗口大标题量高缩字淡出——整块已删，由 SafeAreaInset／NavigationStack 给） */
