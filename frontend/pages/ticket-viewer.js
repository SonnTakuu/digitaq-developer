/* 工单窗口看图（B9.5）：FullScreenCover 拼成；旧的自量位置的看图（缩放、拖动、停靠、躲键盘、并排量高）整块删除（t_dbad38d7）。TW 占位原位换回。 */
/*@@seg:v20*/
/* B9.5 看图层（工单窗口树第四节）：素材库 FullScreenCover（layout.full-screen-cover），页面只拼结构、不量位置：
   · 横向分页＝ScrollView data-axis=horizontal data-paging，每页一个 Media；翻到哪页由 layout.js 回报（dqscrollposition），翻页用 DQLayout.scrollTo；
   · 捏合、双击放大、放大后拖动＝data-zoomable；下滑关＝data-dismiss=swipe-down；
   · 呈现栈＝DQLayout.present／dismiss：自己进一条历史记录，×（data-dq-close）、Esc、系统返回只关最上一层（T-156）；看图开着时窗口藏在下面（下面 body:has）；
   · 回答面板＝底边 SafeAreaInset，随键盘上移（取代 cbIFit）；
   · 停靠＝data-dock=trailing＋[data-dock-toggle]「全屏」键（T-230）。
   关掉后窗口滚回最后看的那一项（T-136）。并排对比（cmp）只是样式：一排、同高，不量。 */
var CBL={l:[],i:0};
function cbLbEl(){return $("cblb")}
function cbLbSv(l){return l&&l.querySelector("[data-c=ScrollView]")}
function cbLbOff(){var l=cbLbEl();if(l&&!DQLayout.dismiss(l))cbLbEnd(l)}
/* 关完的收尾（dqclose：呈现栈或下滑关把层收起后派发） */
function cbLbEnd(l){CBL.dk=0;document.removeEventListener("keydown",cbLbKey,true);if(l.isConnected)l.remove();
 if(CBL.it){CBL.it=null;if(cbRecOwn()&&CB.vw.lb){imrecDrop(true);CB.vw=null}cbPaintWin();var r=document.querySelector("#cbW .cbicur");if(r)cbIInView(r)}   /* T-136: back on the item last looked at */
 if(typeof chrSoon==="function")chrSoon()}
document.addEventListener("dqclose",function(e){var l=e.target;if(l&&l.id==="cblb")cbLbEnd(l)});
/* 系统返回（左边缘右滑）：看图层铺满屏幕、盖住左边缘，WebKit 的边缘返回手势在被全屏层盖着的边缘起手时不触发（Duo 外屏实测），
   所以层自己认这一下：左边缘起手、横向右滑够远，就关最上一层（同 × 和 Esc，只关看图、窗口留着）。WebKit 自己返回成功时层已被弹栈，这里到点发现不在栈顶就什么也不做，不会关两次。 */
(function(){var E=null;
 addEventListener("touchstart",function(e){var l=cbLbEl(),t=e.touches[0];E=l&&e.touches.length===1&&!l.hasAttribute("data-dock")&&t.clientX<=24?{x:t.clientX,y:t.clientY}:null},{passive:true,capture:true});
 addEventListener("touchcancel",function(){E=null},{passive:true,capture:true});
 addEventListener("touchend",function(e){var s=E;E=null;var l=cbLbEl();if(!s||!l)return;var t=e.changedTouches[0],dx=t.clientX-s.x,dy=t.clientY-s.y;if(dx<60||Math.abs(dy)*1.5>dx)return;
  setTimeout(function(){var S=DQLayout.stack();if(cbLbEl()===l&&S[S.length-1]===l)DQLayout.dismiss(l)},150)},{passive:true,capture:true})})();
function cbLbKey(e){var l=cbLbEl();if(!l||l.classList.contains("cmp")||e.target.closest&&e.target.closest("textarea"))return;
 if(e.key==="ArrowLeft"||e.key==="ArrowRight"){e.preventDefault();cbLbGo(CBL.i+(e.key==="ArrowLeft"?-1:1))}}
function cbLbShow(){var l=cbLbEl(),i=CBL.i,n=CBL.l.length,x=CBL.l[i];if(!l)return;
 var c=l.querySelector(".cblbc");c.textContent=x.c||"";c.hidden=!x.c;var k=l.querySelector(".cblbn");if(k)k.textContent=(i+1)+" / "+n;
 [].forEach.call(l.querySelectorAll(".cblbt button"),function(b,j){b.setAttribute("aria-current",j===i?"true":"false")});
 var p=l.querySelector(".cblbp"),q=l.querySelector(".cblbq");if(p)p.disabled=i===0;if(q)q.disabled=i===n-1;cbIPanel(true);
 var cur=l.querySelector('.cblbt button[aria-current="true"]');if(cur&&cur.scrollIntoView)try{cur.scrollIntoView({block:"nearest",inline:"center"})}catch(_){}}
function cbLbGo(i){var n=CBL.l.length,l=cbLbEl();if(!l||i<0||i>=n)return;CBL.i=i;DQLayout.scrollTo(cbLbSv(l),String(i));cbLbShow()}
/* 并排对比：一排、同高，样式在 ticket-viewer.css；回到某一张 */
function cbLbMode(on,j){var l=cbLbEl();if(!l)return;l.classList.toggle("cmp",on);l.querySelector(".cblbm").setAttribute("aria-pressed",on?"true":"false");
 if(!on)DQLayout.scrollTo(cbLbSv(l),String(j!=null?j:CBL.i))}
function cbLbHtml(list,cid,dock){var n=list.length,thumbs=list.map(function(x,j){return'<button data-j="'+j+'" aria-label="'+imesc(x.c||String(j+1))+'"><img src="'+imesc(x.u)+'" alt=""></button>'}).join("");
 return'<div data-c="Toolbar" data-placement="top"><button class="glass round press cblbx" data-dq-close aria-label="'+imesc(t("cb.close"))+'">'+IC.x+"</button>"+
  (dock?'<button class="glass round press cblbpop" data-dock-toggle aria-label="'+imesc(t("cb.img.full"))+'" title="'+imesc(t("cb.img.full"))+'">'+IC.max+"</button>":"")+
  (n>1?'<span data-placement="principal" class="cblbn" aria-live="polite"></span><button class="glass round press cblbm" data-placement="trailing" aria-pressed="false" aria-label="'+imesc(t("cb.img.side"))+'" title="'+imesc(t("cb.img.side"))+'">'+IC.split+"</button>":"")+"</div>"+
  '<div data-c="ScrollView" data-axis="horizontal" data-paging>'+list.map(function(x,j){return'<div data-c="Media" data-scroll-id="'+j+'">'+(x.video?'<video src="'+imesc(x.u)+'" controls playsinline preload="metadata" aria-label="'+imesc(x.c||"")+'"></video>':'<img src="'+imesc(x.u)+'" alt="'+imesc(x.c||"")+'" draggable="false">')+"</div>"}).join("")+"</div>"+
  (n>1?'<button class="glass round press cblbp" aria-label="'+imesc(t("cb.img.prev"))+'">'+IC.back+'</button><button class="glass round press cblbq" aria-label="'+imesc(t("cb.img.next"))+'">'+IC.right+"</button>":"")+
  '<div data-c="SafeAreaInset" data-edge="bottom" class="cblbf"><p class="cblbc"></p>'+(cid?'<div class="cbipn"></div>':"")+(n>1?'<div class="cblbt">'+thumbs+"</div>":"")+"</div>"}
/* cid: the pictures of that card's items (T-136)；dock: 对话里点开的图（T-230） */
function cbLb(list,i,cid,dock){if(!list||!list.length){cbLbOff();return}var n=list.length,l=cbLbEl(),fresh=!l;
 if(fresh){l=document.createElement("div");l.id="cblb";l.setAttribute("data-c","FullScreenCover");l.setAttribute("data-zoomable","");l.setAttribute("data-dismiss","swipe-down");l.setAttribute("role","dialog");l.setAttribute("aria-label",t("cb.img.view"));
  l.addEventListener("click",function(e){var b=e.target.closest("button"),m=e.target.closest("[data-c=Media]");
   if(b){if(b.classList.contains("cblbp"))cbLbGo(CBL.i-1);else if(b.classList.contains("cblbq"))cbLbGo(CBL.i+1);else if(b.classList.contains("cblbm"))cbLbMode(!l.classList.contains("cmp"));
    else if(b.dataset.j!=null){if(l.classList.contains("cmp"))cbLbMode(false,+b.dataset.j);else cbLbGo(+b.dataset.j)}return}
   if(m&&l.classList.contains("cmp"))cbLbMode(false,+m.dataset.scrollId)});
  l.addEventListener("dqscrollposition",function(e){var j=+e.detail.id;if(j!==CBL.i&&j>=0&&j<CBL.l.length){CBL.i=j;cbLbShow()}});
  document.addEventListener("keydown",cbLbKey,true)}
 CBL.l=list;CBL.i=Math.max(0,Math.min(n-1,i||0));CBL.it=cid?{cid:cid,k:null}:null;CBL.dk=dock?1:0;
 l.className="cblb"+(n>1?" multi":"")+(cid?" cbiv":"");if(dock)l.setAttribute("data-dock","trailing");else{l.removeAttribute("data-dock");l.removeAttribute("data-dock-full")}
 l.setAttribute("aria-modal",dock?"false":"true");l.innerHTML=cbLbHtml(list,cid,dock);
 if(fresh){document.body.appendChild(l);DQLayout.present(l)}
 DQLayout.bind(l);DQLayout.scrollTo(cbLbSv(l),String(CBL.i));cbLbShow();window.glassUp&&glassUp();if(typeof chrSoon==="function")chrSoon();
 var x=l.querySelector(".cblbx");try{x.focus()}catch(_){}}
