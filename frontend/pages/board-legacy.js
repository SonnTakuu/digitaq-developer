/* 旧代码：工单窗口、动态、规则库、原生控件桥等不归看板首页的函数，从 board-home.js 原样搬出（t_f77ebf81 ②）；与首页同在一个 <script>，函数声明提升，行为不变。量位置检查不查本文件。 */
/*@@seg:s01*/
/*@@seg:s02*/
/*@@seg:s03*/
/*{{TW:ticket-window.js#w03}}*/
/*@@seg:s04*/
/*@@seg:s05*/
function cePaint(){CE.raf=0;var on=CE.visible!==null,R0=document.documentElement;
 if(R0.hasAttribute("data-chrome-edges")!==on)R0.toggleAttribute("data-chrome-edges",on);
 function prop(e,k,v){if(e.style.getPropertyValue(k)!==v){if(v)e.style.setProperty(k,v);else e.style.removeProperty(k)}}
 function rect(e){var r=e.getBoundingClientRect();if(!r.width||!r.height||r.bottom<=0||r.right<=0||r.top>=innerHeight||r.left>=innerWidth)return null;
  for(var n=e;n&&n.nodeType===1;n=n.parentElement){var c=getComputedStyle(n);if(c.display==="none"||c.visibility==="hidden"||+c.opacity===0)return null}return r}
 document.querySelectorAll(".edge").forEach(function(e){if(!on){e.removeAttribute("data-ce");["--ce-y","--ce-h"].forEach(function(k){prop(e,k,"")});return}
  var box=e.parentElement,b=box.getBoundingClientRect(),bot=e.classList.contains("bot"),L=[];
  var sel=bot?":scope>.bar .tabs,:scope>.imin .im-composer-row":":scope>.top>*,:scope>.find,:scope>.tbar,:scope>.imth>*, :scope>#imbar>*, :scope>.prodset,:scope>.cbT .cbcs,:scope>.cbC #cbcb";
  var nodes=[].slice.call(box.querySelectorAll(sel));if(!bot&&box.matches(".imt"))nodes=nodes.concat([].slice.call(box.parentElement.querySelectorAll(":scope>.cbT .cbcs,:scope>.cbC #cbcb,:scope>#advPvBtn")));
  nodes.forEach(function(x){var r=rect(x);if(r&&r.right>b.left&&r.left<b.right&&(bot?r.top>b.top+b.height/2:r.top<b.top+b.height/2))L.push(r)});
  CE.visible.forEach(function(x){var r=x.rect;if(!r||x.region!==(bot?"bottom":"top")||r.x+r.width<=b.left||r.x>=b.right)return;
   L.push({top:r.y,bottom:r.y+r.height})});
  var y=L.length?Math.min.apply(null,L.map(function(r){return r.top})):b.top,z=L.length?Math.max.apply(null,L.map(function(r){return r.bottom})):y;
  var state=L.length?"on":"off";if(e.dataset.ce!==state)e.dataset.ce=state;
  prop(e,"--ce-y",Math.max(0,y-b.top)+"px");prop(e,"--ce-h",Math.max(0,z-y)+"px");
  if(!bot&&box.matches(".imt")){prop(box,"--ce-content-top",Math.max(0,z-b.top)+"px");box.toggleAttribute("data-ce-empty",!L.length)}
 });
 if(!on)document.querySelectorAll("[data-ce-empty],.imt").forEach(function(e){e.removeAttribute("data-ce-empty");prop(e,"--ce-content-top","")});
}
/*@@seg:s06*/
(function(){var mo=new MutationObserver(ceSoon);function start(){mo.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:["class","style","hidden","data-nch"]})}
 if(document.body)start();else document.addEventListener("DOMContentLoaded",start);addEventListener("resize",ceSoon)})();

/*@@seg:s07*/
addEventListener("nwebnative",function(e){var d=e&&e.detail;if(!d)return;
 if(d.type==="menu.perform"){chrSystemAction(d.payload?.id);chrSoon();return}
 if(d.type==="window.unavailable"){toast(t("app.newWindowUnavailable"));return}
 if(d.type==="chrome.tap"){try{chrTap(d.payload||{})}catch(_){}return}
 if(d.type==="chrome.layout"){var p=d.payload||{},i=p.insets||{},R0=document.documentElement;if(p.placement&&p.placement!==CHR.pl){CHR.pl=p.placement;chrSoon()}
  if(!CHR.on)return;if(!CHR.hid)[["--nct",i.top],["--ncr",i.right],["--ncb",i.bottom],["--ncl",i.left]].forEach(function(x){R0.style.setProperty(x[0],(+x[1]||0)+"px")});
  if(Array.isArray(p.rendered))chrNc(p.rendered);ceReceipt(p)}});
/*@@seg:s08*/
(function(){var mo=0;function go(){if(!chrCan()||!document.body){chrSoon();return}if(!mo){mo=new MutationObserver(chrSoon);mo.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:["class","hidden","aria-selected","aria-pressed","aria-label"]})}chrSoon()}
 addEventListener("nwebnativechange",function(){var n=window.NWEB_NATIVE,k=n&&n.caps&&n.caps.chrome;if(chrMinor()&&k.placement&&k.placement!==CHR.pl){CHR.pl=k.placement}go()});addEventListener("resize",chrSoon);
 try{new MutationObserver(chrSoon).observe(document.documentElement,{attributes:true,attributeFilter:["class","style","data-thc"]});matchMedia("(prefers-color-scheme:dark)").addEventListener("change",chrSoon)}catch(_){}   /* 换主题色 / 明暗后 tint 跟着重发 */addEventListener("popstate",chrSoon);
 if(document.body)go();else document.addEventListener("DOMContentLoaded",go)})();
/*@@seg:s09*/
/*{{TW:ticket-window.js#w09}}*/
/*@@seg:s10*/
/*{{TW:ticket-window.js#w10}}*/
/*@@seg:s11*/
/*{{FD:feed-digest.js#f06}}*/
/*@@seg:tail*/
/*{{TW:ticket-window.js#w11}}*/
/*{{TW:ticket-window.js#w13}}*/
function dqAttrs(a,b){var A=b.attributes,i,n,v;
 for(i=0;i<A.length;i++){n=A[i].name;v=A[i].value;
  if(n==="class"){var c=v.split(/\s+/).filter(Boolean);DQRC.forEach(function(x){if(a.classList.contains(x)&&c.indexOf(x)<0)c.push(x)});var o=(a.getAttribute("class")||"").split(/\s+/).filter(Boolean);if(o.length!==c.length||c.some(function(x){return o.indexOf(x)<0}))a.setAttribute("class",c.join(" "));continue}
  if(n==="style"){if(a.getAttribute("style")===v)continue;var kp=DQRS.map(function(p){return[p,a.style.getPropertyValue(p)]});a.setAttribute("style",v);kp.forEach(function(p){if(p[1])a.style.setProperty(p[0],p[1])});continue}
  if(a.getAttribute(n)!==v)a.setAttribute(n,v)}
 for(i=a.attributes.length-1;i>=0;i--){n=a.attributes[i].name;if(n==="style"||b.hasAttribute(n))continue;
  if(n==="class"){var r=DQRC.filter(function(x){return a.classList.contains(x)});if(r.length){if(a.classList.length!==r.length)a.setAttribute("class",r.join(" "));continue}}
  a.removeAttribute(n)}}
function chrTint(){try{var e=document.createElement("i");e.style.cssText="position:absolute;visibility:hidden;color:var(--accent)";document.documentElement.appendChild(e);var c=getComputedStyle(e).color,m=/^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c);e.remove();return m?"#"+[m[1],m[2],m[3]].map(function(v){return(+v).toString(16).padStart(2,"0")}).join("").toUpperCase():null}catch(_){return null}}
function chrPl(){if(CHR.pl)return CHR.pl;var n=window.NWEB_NATIVE,k=n&&n.caps&&n.caps.chrome;if(chrMinor()&&k.placement)return k.placement;var c=n&&n.column;return c&&+c.width>=40?"verticalBar":innerWidth>644?"topCapsule":"bars"}
/*{{TW:ticket-window.js#w14}}*/
/*{{FD:feed-digest.js#f05}}*/
/*{{RU:rules-page.js#u2}}*/
/*{{POP:popups.js#jbtail}}*/
/*{{TW:ticket-window.js#w15}}*/
function baProg(it){var e=document.querySelector('.ba1[data-baid="'+it.id+'"] .bapr');if(e)e.style.setProperty("--p",it.p||0);if(!it.uploadId)return;
 var s=document.querySelector('[data-baprogress="'+it.id+'"]');if(s){var text=baState(it);if(s.textContent!==text)s.textContent=text}}
