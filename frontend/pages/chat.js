/* 对话页（会话列表＋线程：气泡、输入条、引用、附件、语音、特效、检查器）：从 nweb.tpl.html 原样搬出，构建时 /*{{CHAT:chat.js#js}}*/ 原位换回（产物逐字节不变）。T-408 t_27e0edb0 */
/*@@seg:js*/
function imS0(){return{keys:[],next:null,busy:false,done:false,err:null}}
var CH={cv:{},sec:{agents:imS0(),people:imS0()},su:imS0(),flt:0,ms:{},cur:null,mode:null,me:null,q:"",fnd:false,sr:null,rp:null,ed:null,rec:null,pl:null,draft:{},ty:{},dl:{},sw:null,lp:null,eat:0,mic:null,
    out:[],gen:0,un:null,sttOff:false,seen:{},rd:{},conn:null,es:null,lastId:"",bo:0,hid:0,loaded:false};
function imesc(s){return String(s==null?"":s).replace(/[&<>"]/g,function(ch){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[ch]})}
function imd0(t){var d=new Date(t);d.setHours(0,0,0,0);return d.getTime()}
function imdd(t){return Math.round((imd0(Date.now())-imd0(t))/864e5)}
function hm(ts){return fdate(ts,{hour:"numeric",minute:"2-digit"})}
function imlt(ts){var n=imdd(ts);return n<=0?hm(ts):n===1?frel(-1,"day"):n<7?fdate(ts,{weekday:"long"}):fdate(ts,{year:"numeric",month:"numeric",day:"numeric"})}
function imsepT(ts){var n=imdd(ts);return"<b>"+(n<=0?frel(0,"day"):n===1?frel(-1,"day"):n<7?fdate(ts,{weekday:"long"}):fdate(ts,{month:"long",day:"numeric"}))+"</b> "+hm(ts)}
function imms0(x){return typeof x==="number"?x:x?Date.parse(x):0}
/* 长网址的显示文字做短——「域名＋路径末段」，完整地址只在 href 里；复制值（code 胶囊）不走这里 */
function urlShort(u){u=String(u||"");if(u.length<=40)return u;var m=/^(?:https?:\/\/)?([^\/?#]+)([^?#]*)/i.exec(u);if(!m)return u;
 var h=m[1].replace(/^www\./i,""),p=m[2].split("/").filter(Boolean),l=p.length?p[p.length-1]:"";try{l=decodeURIComponent(l)}catch(_){}
 if(l.length>30)l=l.slice(0,29)+"\u2026";return h+(p.length>1?"/\u2026/":p.length?"/":"")+l+(!p.length&&m[0].length<u.length?"/\u2026":"")}
/* 文字里的网址、电话变成链接 */
function imlink(s){return imesc(s).replace(/(https?:\/\/[\w\-.~:\/?#@!$&;%=+]*[\w\/=#]|www\.[\w\-.~:\/?#@!$&;%=+]*[\w\/=#]|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:link|com|jp|net|org)(?:\/[\w\-.\/]*)?|(?:\+\d{1,3} ?)?0\d{1,4}-\d{2,4}-\d{3,4})/gi,function(u){
  var tel=/^[+0-9]/.test(u)&&!/[a-z]/i.test(u);return'<a href="'+(tel?"tel:"+u.replace(/[ -]/g,""):/^https?:/i.test(u)?u:"https://"+u)+'"'+(tel?"":' target="_blank" rel="noopener"')+">"+(tel?u:urlShort(u))+"</a>"})}
function imhl(t,q){t=String(t==null?"":t);if(!q)return imesc(t);var lo=t.toLowerCase(),ql=q.toLowerCase(),h="",i=0,j;while((j=lo.indexOf(ql,i))>=0){h+=imesc(t.slice(i,j))+"<mark>"+imesc(t.slice(j,j+q.length))+"</mark>";i=j+q.length}return h+imesc(t.slice(i))}
function imsnip(t,q){t=String(t||"");var i=t.toLowerCase().indexOf(q.toLowerCase());return i>14?"…"+t.slice(i-8):t}
function imuuid(){try{if(crypto.randomUUID)return crypto.randomUUID()}catch(_){}var s="";for(var i=0;i<4;i++)s+=Math.random().toString(36).slice(2,10);return s.slice(0,32)}
/* ---- 会话：key、名字、头像、所在的块 ---- */
function ck(v){return v.id?String(v.id):"~u"+v.peerUserId}
function imc(k){return k?CH.cv[k]||null:null}
function imsec(v){return v.type==="notify"||v.type==="assistant"?"agents":"people"}
function imMe(){var u=meU();return u?u.id:null}
function imMine(id){var me=imMe();return me!=null&&String(id)===String(me)}
function imBotName(){return asstNm()}
function imuname(u){return u?(u.displayName||u.username||t("chat.unknownUser")):t("chat.unknownUser")}
function imname(v){if(!v)return"";if(v.type==="notify")return t("chat.notice.name");if(v.type==="assistant")return v.title||t("chat.agent.untitled");
 if(v.type==="group")return v.title||fjoin((v.members||[]).filter(function(u){return!imMine(u.id)}).map(imuname))||t("chat.kind.groupName");return imuname(v.peer)}
var IMG=[["#ff9f0a","#ff6b00"],["#64d2ff","#007aff"],["#30d158","#0f9d58"],["#bf5af2","#7b3fe4"],["#ff6482","#d70040"],["#5e5ce6","#3a36c4"],["#ffd60a","#f2a900"]];
function imhash(x){x=String(x);var h=0;for(var i=0;i<x.length;i++)h=(h*31+x.charCodeAt(i))|0;return Math.abs(h)}
function imuav(u){if(!u)return'<i class="imav gp">'+IC.users+"</i>";var g=IMG[imhash(u.id)%IMG.length];
 return'<i class="imav'+(u.disabled?" off":"")+'" style="background:linear-gradient(160deg,'+g[0]+","+g[1]+')">'+(u.avatarUrl?'<img src="'+imesc(u.avatarUrl)+'" alt="">':imesc(Array.from(imuname(u))[0]||"?"))+"</i>"}
var SIC={"calendar":{{I:calendar}},"clock":{{I:clock}},"list-todo":{{I:list-todo}},"shopping-bag":{{I:shopping-bag}},"shopping-cart":{{I:shopping-cart}},"coffee":{{I:coffee}},"utensils":{{I:utensils}},"cooking-pot":{{I:cooking-pot}},"plane":{{I:plane}},"train":{{I:train}},"car":{{I:car}},"map":{{I:map}},"compass":{{I:compass}},"book":{{I:book}},"book-open":{{I:book-open}},"graduation-cap":{{I:graduation-cap}},"wallet":{{I:wallet}},"piggy-bank":{{I:piggy-bank}},"house":{{I:house}},"washing-machine":{{I:washing-machine}},"sprout":{{I:sprout}},"heart":{{I:heart}},"heart-pulse":{{I:heart-pulse}},"baby":{{I:baby}},"paw-print":{{I:paw-print}},"cat":{{I:cat}},"dog":{{I:dog}},"code":{{I:code}},"terminal":{{I:terminal}},"pencil":{{I:pencil}},"notebook-pen":{{I:notebook-pen}},"music":{{I:music}},"headphones":{{I:headphones}},"film":{{I:film}},"camera":{{I:camera}},"image":{{I:image}},"sun":{{I:sun}},"cloud":{{I:cloud}},"gift":{{I:gift}},"lightbulb":{{I:lightbulb}},"sparkles":{{I:sparkles}},"star":{{I:star}},"briefcase":{{I:briefcase}},"dumbbell":{{I:dumbbell}},"palette":{{I:palette}},"gamepad-2":{{I:gamepad-2}},"globe":{{I:globe}},"leaf":{{I:leaf}}},SESN=["calendar", "clock", "list-todo", "shopping-bag", "shopping-cart", "coffee", "utensils", "cooking-pot", "plane", "train", "car", "map", "compass", "book", "book-open", "graduation-cap", "wallet", "piggy-bank", "house", "washing-machine", "sprout", "heart", "heart-pulse", "baby", "paw-print", "cat", "dog", "code", "terminal", "pencil", "notebook-pen", "music", "headphones", "film", "camera", "image", "sun", "cloud", "gift", "lightbulb", "sparkles", "star", "briefcase", "dumbbell", "palette", "gamepad-2", "globe", "leaf"],SESC={rose:"#f0527a",orange:"#f2812f",amber:"#d99a16",green:"#2fa85c",teal:"#1f9e9e",blue:"#2f7df0",indigo:"#5b62e6",violet:"#9a57e0"},SESK=["rose","orange","amber","green","teal","blue","indigo","violet"];
function sesCol(v){if(v.icon&&SESC[v.icon.color])return v.icon.color;var h=2166136261,s=String(v.id||v.key||""),i;for(i=0;i<s.length;){var c=s.codePointAt(i);h=Math.imul(h^c,16777619);i+=c>65535?2:1}return SESK[(h>>>0)%8]}
function sesTxt(tl){tl=String(tl||"").trim();if(!tl)return"";var cp=Array.from(tl),c0=cp[0].codePointAt(0);if(c0>=0x2E80)return cp.slice(0,3).join("");var m=/^[A-Za-z0-9\u00C0-\u024F]+/.exec(tl);return m?m[0].slice(0,4):cp.slice(0,2).join("")}
function sesAv(v){var key=sesCol(v),style=' style="background:'+SESC[key]+';color:'+(key==="indigo"?"#fff":"#000")+'"';if(v.icon&&SIC[v.icon.name])return'<i class="imav ai ses ses-glyph"'+style+'>'+SIC[v.icon.name]+"</i>";var tx=sesTxt(v.title);if(tx)return'<i class="imav ai ses txt n'+Array.from(tx).length+(tx.charCodeAt(0)<0x2E80?" lt":"")+'"'+style+'>'+imesc(tx)+"</i>";return""}
function imav(v){if(v.type==="assistant"){var sv=sesAv(v);if(sv)return sv}if(v.type==="notify")return'<i class="imav nt">'+IC.bell+"</i>";if(v.type==="assistant"){var au=asstAv();return au?'<i class="imav ai img"><img src="'+mdesc(au)+'" alt=""></i>':'<i class="imav ai">'+IC.spark+"</i>"}if(v.type==="group")return'<i class="imav gp">'+IC.users+"</i>";return imuav(v.peer)}
function imAsst(){return CH.me&&CH.me.assistant||{allowed:false,available:false,online:false,mode:"off"}}
function imCanNew(){var a=imAsst();return!!(a.allowed&&a.available)}
function imOffline(v){var a=imAsst();return v&&v.type==="assistant"&&a.mode==="channel"&&!a.online}
/* 列表行的摘要：发送者、内容（图片 / 文件 / 语音按种类出字典词）、系统消息按 code */
function imsys(s,v){if(!s)return"";var code=s.code||s,who=function(id){if(imMine(id))return t("chat.you");var u=(v&&v.members||[]).filter(function(x){return String(x.id)===String(id)})[0];return u?imuname(u):t("chat.someone")};
 var names=function(L){return fjoin((L||[]).map(who))};
 if(code==="group_created")return t("chat.sys.created",{name:who(s.actorId)});if(code==="group_renamed")return s.title?t("chat.sys.renamed",{name:who(s.actorId),title:s.title}):t("chat.sys.renamedOff",{name:who(s.actorId)});
 if(code==="members_added")return t("chat.sys.added",{name:who(s.actorId),who:names(s.userIds)});if(code==="member_left")return t("chat.sys.left",{name:who(s.actorId)});
 if(code==="member_removed")return t("chat.sys.removed",{name:who(s.actorId),who:names(s.userIds)});if(code==="assistant_no_response")return t("chat.sys.noResponse");if(code==="live_location_started")return t("chat.live.system.started",{name:who(s.actorId)});if(code==="live_location_ended")return s.reason==="turned_off"?t("chat.live.system.ended.turned_off"):tk("chat.live.system.ended."+(s.reason||""),t("chat.live.system.ended",{name:who(s.actorId)})).replace("{name}",who(s.actorId));return t("chat.sys.misc")}
function imkindw(kind,snip){return kind==="image"?t("chat.photo"):kind==="file"?t("chat.file"):kind==="voice"?(snip||t("chat.voice")):kind==="card"?(snip||t("chat.card")):snip||""}
/* Markdown → 纯文本（照后端 render-html.mjs 的 plainText：去掉标题井号、列表符号、强调、代码围栏、链接只留文字、引用、表格单元格用空格隔开、图片留 alt）。只给演示后端做摘要用 */
function mdplain(s){var L=String(s||"").replace(/\r\n?/g,"\n").split("\n"),out=[];L.forEach(function(l){if(/^\s{0,3}(`{3,}|~{3,})/.test(l))return;if(/^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(l)&&/-/.test(l)&&/\|/.test(l))return;
  l=l.replace(/^\s{0,3}#{1,6}\s+/,"").replace(/^\s{0,3}>\s?/,"").replace(/^\s*([-*+]|\d{1,9}[.)])\s+(\[[ xX]\]\s+)?/,"");if(/\|/.test(l))l=l.replace(/^\s*\|/,"").replace(/\|\s*$/,"").split("|").map(function(c){return c.trim()}).join(" ");
  l=l.replace(/!\[([^\]]*)\]\([^)]*\)/g,"$1").replace(/\[([^\]]*)\]\([^)]*\)/g,"$1").replace(/(\*\*|__|~~|==)(?=\S)([^\n]*?\S)\1/g,"$2").replace(/(\*|_)(?=\S)([^\n*_]*?\S)\1/g,"$2").replace(/`+([^`]*)`+/g,"$1");out.push(l)});
 return out.join(" ").replace(/\s+/g," ").trim()}
function implain(s){return String(s||"").replace(/!?\[([^\]]*)\]\([^)]*\)/g,"$1").replace(/[*_`~#>|]+/g,"").replace(/^\s*[-+]\s+/gm,"").replace(/\s+/g," ").trim()}
function impv(v){var L=v.lastMessage;if(!L)return null;if(L.kind==="system")return imsys(L.system,v);
 if(L.recalled)return L.senderId!=null&&imMine(L.senderId)?t("chat.recalledMine"):t("chat.recalledPv");
 var who=v.type==="group"&&L.senderType==="user"&&!imMine(L.senderId)&&L.senderName?t("chat.from",{name:L.senderName}):v.type!=="notify"&&L.senderType==="user"&&imMine(L.senderId)&&v.type!=="assistant"?t("chat.from",{name:t("chat.you")}):"";
 return who+(L.preview&&L.preview.kind==="effect"&&L.preview.name==="invisible"?t("chat.effect.preview.invisible"):imkindw(L.kind,L.snippet))}
function imtime(v){return imms0(v.lastMessage&&v.lastMessage.createdAt||v.activityAt)}
/* ---- 两块列表的数据 ---- */
function imput(v,keep){var k=ck(v),o=CH.cv[k];if(o&&keep&&o.members&&v.members&&v.members.length<v.memberCount&&o.members.length===v.memberCount)v.members=o.members;CH.cv[k]=v;return k}   /* 列表视图的成员只有前 5 个（不含自己）：已有完整成员（详情）且人数对得上时保留完整的 */
function imunkey(k){["agents","people"].forEach(function(s){var L=CH.sec[s].keys,i=L.indexOf(k);if(i>=0)L.splice(i,1)})}
/* 有新活动的会话挪到它那一块的最前（Agent 块里通知会话固定第一；成员块里没有消息的排在后面按名字） */
function imtop(k){var v=CH.cv[k];if(!v)return;var s=imsec(v),L=CH.sec[s].keys,i=L.indexOf(k);if(i>=0)L.splice(i,1);
 if(CH.flt&&!v.unread)return;var at=0;if(s==="agents"&&v.type!=="notify"&&L[0]&&imc(L[0])&&imc(L[0]).type==="notify")at=1;if(v.type==="notify")at=0;L.splice(at,0,k)}
function imreload(){CH.gen++;CH.sec.agents=imS0();CH.sec.people=imS0();CH.su=imS0();imload("agents",false);imload("people",false)}
function imload(sec,more){var S1=CH.sec[sec];if(S1.busy||more&&(S1.done||!S1.next))return;var g=CH.gen;S1.busy=true;S1.err=null;
 API.chat.list(sec,more?S1.next:null,CH.flt?"unread":null).then(function(r){if(g!==CH.gen)return;S1.busy=false;if(!more)S1.keys=[];
   (r.items||[]).forEach(function(v){var k=imput(v,true);if(S1.keys.indexOf(k)<0)S1.keys.push(k)});S1.next=r.nextCursor||null;S1.done=!S1.next;var first=!CH.loaded;CH.loaded=true;if(first&&!CH.cur&&CH.mode&&CH.mode!=="n"&&$("chat"))imDraw();else imPaintRows();imfill()},
  function(e){if(g!==CH.gen)return;S1.busy=false;S1.err=e;imPaintRows()})}
function imloadU(more){var S1=CH.su;if(S1.busy||more&&(S1.done||!S1.next))return;var g=CH.gen;S1.busy=true;
 API.chat.list(null,more?S1.next:null,"unread").then(function(r){if(g!==CH.gen)return;S1.busy=false;
   (r.items||[]).forEach(function(v){var k=imput(v,true),L=CH.sec[imsec(v)].keys;if(L.indexOf(k)<0)L.push(k)});S1.next=r.nextCursor||null;S1.done=!S1.next;CH.sec.agents.done=CH.sec.people.done=S1.done;imPaintRows();imfill()},
  function(e){if(g!==CH.gen)return;S1.busy=false;CH.sec.agents.err=CH.sec.people.err=e;imPaintRows()})}
function immore(sec){imload(sec,true)}
/* 一块没装满（没有滚动条）又还有下一页：接着取，直到能滚或取完 */
function imfill(){setTimeout(function(){["agents","people"].forEach(function(s){var el=$(s==="agents"?"imAs":"imPs"),S1=CH.sec[s];if(!el||S1.done||S1.busy)return;if(el.scrollHeight<=el.clientHeight+40)immore(s)})},30)}
/* ---- 列表行 ---- */
function imrow(k){var v=CH.cv[k];if(!v)return"";if(v.liveLocation&&v.liveLocation.count>0&&llAvail(v))return imrow0(k).replace(/(<div class="imtl"><b>)/,'$1<span class="llrow'+(v.liveLocation.mine?" on":"")+'" aria-label="'+imesc(t("chat.live.countSharing",{count:v.liveLocation.count}))+'">'+IC.pinmap+"</span>");return imrow0(k)}
function imrow0(k){var v=CH.cv[k];if(!v)return"";var sel=R.classList.contains("sel"),on=!sel&&CH.mode!=="n"&&k===CH.cur,pv=impv(v),nm=!v.hasMessages&&v.type!=="notify"&&v.type!=="assistant",
  off=v.type==="dm"&&v.peer&&v.peer.disabled,acts="";
 if(!v.virtual)acts='<div class="imra"><button class="mu" data-imsw="mu">'+(v.muted?IC.bell:IC.belloff)+(v.muted?t("chat.unmute"):t("chat.mute"))+"</button>"+(v.type==="notify"?"":'<button class="dl" data-imsw="dl">'+IC.trash+t(v.type==="dm"?"chat.clear":"common.delete")+"</button>")+"</div>";
 return'<div class="imr'+(v.unread?" ud":"")+(on?" on":"")+(S.sel[k]?" pk":"")+(nm?" nm":"")+(off?" off":"")+(v.virtual?" vt":"")+'" data-cv="'+imesc(k)+'" role="button" tabindex="0">'+acts+
  '<div class="imrc"><span class="imud" aria-hidden="true"></span><span class="imck">'+IC.chk+"</span>"+imav(v)+'<div class="imtx"><div class="imtl"><b>'+imesc(imname(v))+"</b>"+(off?'<span class="sxbd off">'+t("chat.disabled")+"</span>":"")+
  "<time>"+(v.muted?IC.belloff:"")+(v.lastMessage?imlt(imtime(v)):"")+(CH.mode==="n"&&!sel?IC.right:"")+'</time></div><div class="impv">'+imesc(pv==null?t("chat.noMsgs"):pv)+"</div></div></div>"+(v.unread?'<span class="vh">'+t("chat.unreadAria")+"</span>":"")+"</div>"}
function imsecrows(sec){var S1=CH.sec[sec],h="",L=S1.keys.filter(function(k){var v=CH.cv[k];return v&&(!CH.flt||v.unread)});
 L.forEach(function(k){h+=imrow(k)});
 var busy=S1.busy,err=S1.err;
 if(sec==="agents"&&!CH.flt){var a=imAsst();if(CH.me&&!a.allowed)h+='<div class="imnote">'+t("chat.agent.noAccess")+"</div>";else if(CH.me&&!a.available)h+='<div class="imnote">'+t("chat.agent.notReady")+"</div>"}
 if(busy)h+='<div class="imld" aria-label="'+t("common.loading")+'"><i></i></div>';
 else if(err)h+='<div class="imnote err">'+imesc(errText(err))+' <button class="lnk" data-imretry="'+sec+'">'+t("common.retry")+"</button></div>";
 else if(!L.length)h+='<div class="imnote">'+t(CH.flt?"chat.empty.unread":sec==="agents"?"chat.empty.agents":"chat.empty.people")+"</div>";
 return h}
function imPaintRows(){var a=$("imAr"),p=$("imPr");if(!a||!p)return;a.innerHTML=imsecrows("agents");p.innerHTML=imsecrows("people");var b=$("imbn");if(b)b.innerHTML=imbanner();
 var n=$("imn");if(n)n.hidden=!imCanNew()||!!CH.flt;imsplit();imfill();imDot()}
/* 推送横幅：设备还没问过通知权限（c）或 iOS 还没装成 PWA（b）时，列表顶上提示一次；点 ✕ 本设备不再提示 */
function imbanner(){var st=pushState();if((st!=="c"&&st!=="b")||CH.q)return"";try{if(localStorage.getItem("dq-push-banner")==="0")return""}catch(_){}
 return'<div class="imbn" role="status">'+IC.bell+"<span>"+t(st==="c"?"push.banner.c":"push.banner.b")+"</span>"+(st==="c"?'<button class="on" data-impush="1">'+t("push.banner.on")+"</button>":"")+'<button class="x" data-impushx="1" aria-label="'+t("common.close")+'">'+IC.x+"</button></div>"}
/* ---- 两块的分配：上块按内容自适应高度，上限默认是可用高度的 40%；拖分隔条改上限，记在本机 ---- */
function imfrac(){var f=NaN;try{f=parseFloat(localStorage.getItem("nweb-chat-split"))}catch(_){}return f>=.12&&f<=.8?f:.4}
function imsplit(){var ls=$("imls"),A0=$("imA");if(!ls||!A0)return;var cs=getComputedStyle(ls),av=ls.clientHeight-parseFloat(cs.paddingTop)-parseFloat(cs.paddingBottom)-($("imbn")?$("imbn").offsetHeight:0)-18;
 A0.style.maxHeight=Math.max(96,Math.round(av*imfrac()))+"px"}
function imsplitDrag(e){var ls=$("imls"),A0=$("imA");if(!ls||!A0)return;var r=ls.getBoundingClientRect(),top=A0.getBoundingClientRect().top,cs=getComputedStyle(ls),av=ls.clientHeight-parseFloat(cs.paddingTop)-parseFloat(cs.paddingBottom)-18;
 var f=Math.max(.12,Math.min(.8,(e.clientY-top)/Math.max(1,av)));try{localStorage.setItem("nweb-chat-split",f.toFixed(3))}catch(_){}imsplit();void r}
/* 聊天列表的页头：和照片页同一套结构（.top 里「标题＋下拉箭头」、搜索圆钮、编辑胶囊；.find 搜索胶囊；矮屏 .edge）。标题＝当前筛选项，选「全部」时是聊天服务名 */
function imtitle(){var sel=R.classList.contains("sel"),n=Object.keys(S.sel).length;return sel?(n?t("sel.count",{n:n}):t("sel.title")):CH.flt?t(IMFLT[CH.flt][0]):t("svc.chat")}
function imHead(){var s=$("imtt");if(s)s.textContent=imtitle();var e=$("ime");if(e)e.textContent=R.classList.contains("sel")?t("common.done"):t("common.edit")}
function imsearch(show){CH.fnd=show;R.classList.toggle("finding",show);var b=$("imfbtn");if(b)b.setAttribute("aria-expanded",show);
 if(show){setTimeout(function(){var i=$("imqi");if(i)i.focus({preventScroll:true})},180)}
 else{var i=$("imqi");if(i){i.value="";i.blur()}if(CH.q){CH.q="";CH.sr=null;imPaintSearch()}}setTimeout(function(){window.dqTone&&dqTone()},300)}
/* ---- 搜索：会话名（后端：群名、单聊对方；通知会话、助手会话的名字在这里自己匹配）与消息内容；点消息定位到那一条 ---- */
function imfind(q){clearTimeout(imfind.t);CH.q=q;q=q.trim();if(!q){CH.sr=null;imPaintSearch();return}
 imfind.t=setTimeout(function(){var g=++imfind.g;CH.sr={q:q,busy:true,cs:[],ms:[],next:null,engine:null};imPaintSearch();
  API.chat.search(q).then(function(r){if(g!==imfind.g)return;var cs=(r.conversations||[]).map(function(v){return imput(v,true)}),ql=q.toLowerCase();
   Object.keys(CH.cv).forEach(function(k){var v=CH.cv[k];if(v.type==="notify"&&imname(v).toLowerCase().indexOf(ql)>=0&&cs.indexOf(k)<0)cs.unshift(k)});
   CH.sr={q:q,busy:false,cs:cs,ms:r.messages&&r.messages.items||[],next:r.messages&&r.messages.nextCursor,engine:r.engine,emp:(r.messages&&r.messages.items||[]).length?0:1};imPaintSearch();imsrfill()},
   function(e){if(g!==imfind.g)return;CH.sr={q:q,busy:false,cs:[],ms:[],err:e};imPaintSearch()})},250)}
imfind.g=0;
/* 0.6.7 搜索结果的正文：hit.snippet ＋ hit.ranges 高亮；hit 为 null → 按类型占位；没有 hit（老后端 / 老数据）→ 原文上找 */
var IMSRMAX=8;
function imsrtx(m,tx,q){var h=m.hit;if(h===undefined)return imhl(imsnip(tx,q),q);
 if(h===null||typeof h!=="object"||typeof h.snippet!=="string")return'<span class="imsrph">'+imesc(m.effect&&m.effect.name==="invisible"?t("chat.effect.preview.invisible"):imkindw(m.kind,null))+"</span>";
 var s=h.snippet,R1=(Array.isArray(h.ranges)?h.ranges:[]).filter(function(r){return Array.isArray(r)&&r[0]>=0&&r[1]>r[0]&&r[1]<=s.length}).sort(function(a,b){return a[0]-b[0]}),o="",i=0;
 R1.forEach(function(r){if(r[0]<i)return;o+=imesc(s.slice(i,r[0]))+"<mark>"+imesc(s.slice(r[0],r[1]))+"</mark>";i=r[1]});return o+imesc(s.slice(i))}
/* 一页空但还有下一页 → 接着取（连续 IMSRMAX 页都空就停，等用户点「继续搜索」）；结果撑不满列表也接着取 */
function imsrfill(){var R0=CH.sr,el=$("imSR");if(!R0||R0.busy||!R0.next||R0.emp>=IMSRMAX)return;if(R0.emp||el&&el.scrollHeight<=el.clientHeight+120)setTimeout(imfindMore,0)}
document.addEventListener("click",function(e){var b=e.target.closest&&e.target.closest("[data-imsrmore]");if(!b||!CH.sr)return;CH.sr.emp=0;imfindMore()});
/* 演示后端：按 0.6.7 的规则命中（去掉 Markdown 记号的纯文本；隐形墨水、卡片、没转写的语音给 hit:null） */
function dsrhit(m,ql){var ink=m.fx&&m.fx.name==="invisible",tr=m.vo&&(m.vo.trDone||m.st==="assistant")&&m.vo.tr;
 if(m.kind==="card"){var cs=[m.card&&m.card.title,m.card&&m.card.body].join(" ").toLowerCase();return cs.indexOf(ql)>=0?{hit:null}:null}
 var p=m.kind==="voice"?String(tr||""):mdplain(m.text||""),lo=p.toLowerCase(),i=lo.indexOf(ql);if(i<0)return null;if(ink)return{hit:null};
 var st=Math.max(0,i-20);if(st>0&&/[\udc00-\udfff]/.test(p.charAt(st)))st--;var en=Math.min(p.length,st+120);if(en<p.length&&/[\ud800-\udbff]/.test(p.charAt(en-1)))en--;
 var pre=st>0?"…":"",sn=pre+p.slice(st,en)+(en<p.length?"…":""),R1=[],j=0,sl=sn.toLowerCase();while((j=sl.indexOf(ql,j))>=0&&ql){R1.push([j,j+ql.length]);j+=ql.length}return{hit:{snippet:sn,ranges:R1}}}
function imfindMore(){var R0=CH.sr;if(!R0||R0.busy||!R0.next)return;R0.busy=true;var g=imfind.g;API.chat.search(R0.q,R0.next).then(function(r){if(g!==imfind.g)return;R0.busy=false;var it=r.messages.items||[];R0.ms=R0.ms.concat(it);R0.next=r.messages.nextCursor;R0.emp=it.length?0:(R0.emp||0)+1;imPaintSearch();imsrfill()},function(){R0.busy=false})}
function imPaintSearch(){var el=$("imSR"),ls=$("imls");if(!el||!ls)return;var R0=CH.sr;ls.classList.toggle("srch",!!R0);if(!R0){el.innerHTML="";return}var q=R0.q,h="";
 if(R0.cs.length){h+='<div class="imsh2"><b>'+t("chat.sr.convs")+'</b></div><div class="imrows">'+R0.cs.map(function(k){var v=CH.cv[k];if(!v)return"";
   return'<div class="imr" data-cv="'+imesc(k)+'" role="button" tabindex="0"><div class="imrc"><span class="imud"></span>'+imav(v)+'<div class="imtx"><div class="imtl"><b>'+imhl(imname(v),q)+'</b></div><div class="impv">'+imesc(impv(v)||t("chat.noMsgs"))+"</div></div></div></div>"}).join("")+"</div>"}
 if(R0.ms.length){h+='<div class="imsh2"><b>'+t("chat.sr.msgs")+'</b></div><div class="imrows">'+R0.ms.map(function(m){var v=CH.cv[m.conversationId],nm=v?imname(v):"",tx=m.kind==="voice"?(imtrText(m)||""):m.kind==="card"?(m.card.title+" "+m.card.body):m.text||"";
   return'<div class="imr" data-cv="'+imesc(m.conversationId)+'" data-imloc="'+m.seq+'" role="button" tabindex="0"><div class="imrc"><span class="imud"></span>'+(v?imav(v):'<i class="imav gp">'+IC.msg+"</i>")+'<div class="imtx"><div class="imtl"><b>'+imesc(nm||imuname(m.sender))+"</b><time>"+imlt(imms0(m.createdAt))+'</time></div><div class="impv">'+(m.sender&&m.sender.type==="user"&&v&&v.type==="group"?imesc(t("chat.from",{name:imuname(m.sender)})):"")+imsrtx(m,tx,q)+"</div></div></div></div>"}).join("")+"</div>"}
 if(R0.busy)h+='<div class="imld"><i></i></div>';else if(R0.err)h+='<div class="imnote err">'+imesc(errText(R0.err))+"</div>";
 else if(R0.next&&R0.emp>=IMSRMAX)h+='<div class="imsrmore"><button type="button" class="imsrmb press" data-imsrmore="1">'+t("chat.sr.more")+"</button></div>";
 else if(!R0.cs.length&&!R0.ms.length)h+='<div class="empty">'+IC.find+"<b>"+t("common.noResults")+"</b><span>"+t("common.tryOther")+"</span></div>";
 if(R0.engine==="like"&&!R0.busy)h+='<div class="imnote">'+t("chat.sr.recentOnly")+"</div>";
 el.innerHTML=h}
/* 搜索结果里点了某条会话：没加载过的先取（GET 会话） */
function imensure(k){if(CH.cv[k])return Promise.resolve(CH.cv[k]);var p=k.indexOf("~u")===0?API.chat.dm(k.slice(2)):API.chat.get(k);return p.then(function(r){imput(r.conversation);return r.conversation})}
/* ---- 消息 ---- */
function imM(k){return CH.ms[k]||(CH.ms[k]={items:[],before:false,after:false,busy:false,ok:false})}
function imlastSeq(k){var L=imM(k).items,s=0;L.forEach(function(m){if(m.seq&&m.seq>s)s=m.seq});return s}
function imfm(k,id){var L=imM(k).items;for(var i=0;i<L.length;i++)if(L[i].id===id)return L[i];var o=typeof CFL!=="undefined"&&CFL.lm[id];return o&&o.conversationId===k?o:null}   /* o: a message only a card window loaded (cfLM) */
function imfmAny(id){for(var k in CH.ms){var m=imfm(k,id);if(m)return{k:k,m:m}}var o=typeof CFL!=="undefined"&&CFL.lm[id];if(o)return{k:o.conversationId,m:o};if(CH.rec&&id==="recp")return{k:CH.rec.k,m:CH.rec.pm};return null}
/* 合并一条后端消息：按 id 去重；自己的按 clientId 换掉乐观显示的那条；保持 seq 升序（本地还没落库的排在最后） */
function immerge(k,m){var B=imM(k),L=B.items,i,v0=CH.cv[k];if(m.mine&&m.status==="delivered"&&v0&&v0.type!=="group"&&m.seq&&(v0.peerReadSeq||0)>=m.seq)m.status="read";for(i=0;i<L.length;i++){var x=L[i];if(x.id===m.id||m.clientId&&x._l&&x.clientId===m.clientId){m._p=x._p;m._so=x._so;var tx=x.transcript,tm=m.transcript;if(tx&&tm&&tm.state==="pending"&&tx.state!=="pending"&&tx.state!=="none"){if(x._trq)m._trq=1;else{m.transcript=tx;if(x.can&&m.can)m.can.transcribe=x.can.transcribe}}L[i]=m;imsortM(L);return"upd"}}
 L.push(m);imsortM(L);return"new"}
function imsortM(L){L.sort(function(a,b){if(a._l!==b._l)return a._l?1:-1;return a._l?a._n-b._n:a.seq-b.seq})}
function imsender(m){var s=m.sender||{};if(s.type==="assistant")return imBotName();if(s.type==="system")return t("chat.notice.name");if(m.mine)return t("chat.you");return imuname(s)}
function imsttOpen(m){return m._so!=null?m._so:true}
function imvd(m){return((m.voice&&m.voice.durationMs)||0)/1000}
function improg(m){var d=imvd(m);return d?Math.min(1,(m._p||0)/d):0}
function implaying(m){return!!(CH.pl&&CH.pl.mid===m.id&&!CH.pl.paused)}
function imleft(m){var d=imvd(m);return m._p>0?Math.max(0,Math.ceil(d-m._p)):Math.max(1,Math.round(d))}
function imwf(m){var w=m.voice&&m.voice.waveform;if(!w||!w.length)w=dcwave(imhash(m.id||"x")%97);var n=Math.min(40,Math.max(14,Math.round(imvd(m)*4)));var a=[],k=w.length/n;
 for(var i=0;i<n;i++){var s=0,c2=0;for(var j=Math.floor(i*k);j<Math.max(Math.floor((i+1)*k),Math.floor(i*k)+1)&&j<w.length;j++){s+=w[j];c2++}a.push(c2?s/c2/255:.1)}var mx=Math.max.apply(null,a)||1;return a.map(function(x){return Math.max(.08,x/mx)})}
function imwv(m,id){var w=m._w||(m._w=imwf(m)),k=Math.round(improg(m)*w.length);return'<span class="imw" data-imw="'+id+'" role="slider" aria-label="'+t("video.progress")+'">'+w.map(function(a,j){return'<i class="'+(j<k?"on":"")+'" style="height:'+Math.round(16+a*84)+'%"></i>'}).join("")+"</span>"}
function impb(m,id){var p=implaying(m);return'<button class="impl" data-impl="'+id+'" data-s="'+p+'" aria-label="'+(p?t("common.pause"):t("common.play"))+'">'+(p?IC.pause:IC.play)+"</button>"}
function imcanplay(m){var mt=m.voice&&m.voice.mime;if(!mt)return!!(m.voice&&m.voice.url);try{return!!document.createElement("audio").canPlayType(mt)}catch(_){return false}}
var IMSRC={system:"bell",backup:"cloud",storage:"cloud",calendar:"cal",users:"users","example-team":"spark",assistant:"spark",security:"shield"},IMSRCC={system:"#ff9f0a",backup:"#30b0c7",storage:"#0a84ff",calendar:"#ff3b30",users:"#34c759","example-team":"#5e5ce6",assistant:"#5e5ce6",security:"#636366"};
/* T-140: a video sent as a file plays in the bubble (the file URL streams with Range); while it uploads, or without a URL, it stays the plain file card */
var IMVID=/^video\//i;
function imVideoBody(m,T){var f=m.file;if(!f||!IMVID.test(f.mime||"")||!f.url||m._l)return"";return'<div class="imb imvd'+T+'"><video controls playsinline preload="metadata" src="'+imesc(f.url)+'#t=0.1" aria-label="'+imesc(f.filename)+'"></video><a class="imvn" href="'+imesc(f.url)+'" download="'+imesc(f.filename)+'"><b>'+imesc(f.filename)+"</b><small>"+fsize(f.size)+"</small></a></div>"}
function imBody(m,tl){var T=tl?" tl":"";
 if(m.recalled)return'<div class="imb rc">'+imesc(m.mine?t("chat.recalledMine"):t("chat.recalledBy",{name:imsender(m)}))+"</div>";
 if(m.attachments&&m.attachments.length)return imAttachmentGroup(m.attachments,m.text,"imb"+T,m.transcript&&m.transcript.text);
 if(m.kind==="image"&&m.file){var f=m.file,a=f.width&&f.height?f.width/f.height:4/3,src=f.thumbnailUrl||f.url;
  return'<i class="imim'+(f.cls?" "+f.cls:"")+'" style="--a:'+a.toFixed(4)+'" data-imimg="'+imesc(m.id)+'" role="button" aria-label="'+t("chat.photo")+'">'+(src?'<img src="'+imesc(src)+'" alt="" loading="lazy" decoding="async">':f.cls?"":'<span class="imph" aria-hidden="true">'+IC.img+"</span>")+(m._l&&m._st!=="failed"?'<u class="improg" style="--p:'+(m._prog||0)+'"></u>':"")+"</i>"}
 if(m.kind==="file"&&m.file){var vb=imVideoBody(m,T);if(vb)return vb;var f2=m.file;return'<a class="imb imfl'+T+'" '+(f2.url&&!m._l?'href="'+imesc(f2.url)+'" download="'+imesc(f2.filename)+'"':"")+">"+IC.file+"<span><b>"+imesc(f2.filename)+"</b><small>"+fsize(f2.size)+(m._l&&m._st!=="failed"?" · "+Math.round((m._prog||0)*100)+"%":"")+"</small></span></a>"}
 if(m.kind==="card"&&m.card){var cd=m.card,ic=IMSRC[cd.source]||"bell";return'<div class="imcd"><i class="ico" style="background:'+(IMSRCC[cd.source]||"#8e8e93")+'">'+IC[ic]+"</i><div><b>"+imesc(cd.title)+"</b>"+(cd.body?"<p>"+imlink(cd.body)+"</p>":"")+"<small>"+hm(imms0(m.createdAt))+"</small>"+
   (cd.action?'<button data-imact="'+imesc(m.id)+'">'+imesc(cd.action.label||t("chat.card.open"))+"</button>":"")+"</div></div>"}
 if(m.kind==="voice"&&m.voice){var can=imcanplay(m);
  return'<div class="imb vo'+T+'">'+(can?'<div class="imvr">'+impb(m,m.id)+imwv(m,m.id)+'<span class="imdur">'+fmt(imleft(m))+"</span></div>":'<div class="imvr nop">'+IC.wave+"<span>"+t("chat.cantPlay")+'</span><span class="imdur">'+fmt(Math.round(imvd(m)))+"</span></div>")+
   imtrLine(m)+"</div>"}
 return imtxtb(m.text||"",T)}
/* 聊天文字：真用到 Markdown 才走 md(…,{chat:1})（.imb.md），否则原样走 imlink（观感和以前一模一样）。结果按原文缓存 */
var IMMD={},IMMDN=0;
function immd(s){s=String(s==null?"":s);if(Object.prototype.hasOwnProperty.call(IMMD,s))return IMMD[s];if(++IMMDN>600){IMMD={};IMMDN=1}
 var h=md(s,{chat:1}),ex="",g=[];s.replace(/\r\n?/g,"\n").split("\n").forEach(function(l){if(/^\s*$/.test(l)){if(g.length)ex+="<p>"+g.join("<br>")+"</p>";g=[]}else g.push(mdesc(l))});if(g.length)ex+="<p>"+g.join("<br>")+"</p>";
 return IMMD[s]=h.replace(/<a [^>]*>|<\/a>/g,"")===ex?null:h}
/* Hermes slash commands (messaging surface, https://hermes-agent.nousresearch.com/docs/reference/slash-commands) in assistant / project bubbles: a tap puts the command in the input box, never sends it */
var IMCMD="agents approvals approve busy bg blueprint branch btw bundles codex-runtime commands compress context curator debug deny diff discard egress fast footer goal heartbeat help init insights kanban learn login loop memory moa model new pause personality plan platform queue reasoning refine reload-mcp reload-skills restart resume retry review rollback save sessions sethome skills start status steer stop subgoal suggestions title topic topup undo update usage verbose version voice whoami yolo".split(" "),IMCMDRE=new RegExp("^\\/(?:"+IMCMD.join("|")+")(?:\\s[^\\n]*)?$");
function imcmds(h){var v=CH.cv[CH.cur];if(!v||v.type!=="assistant"&&!pjIs(v))return h;var skip=0,re=new RegExp("<(\\/?)(a|code|pre)\\b[^>]*>|<[^>]*>|(?<![^\\s>(\\uff08:\\uff1a,\\uff0c\\u3001])\\/("+IMCMD.join("|")+")(?![\\w\\/.-])","g");
 return h.replace(re,function(m,cl,tag,c){if(tag){skip=Math.max(0,skip+(cl?-1:1));return m}if(!c||skip)return m;return'<code class="cpc cps" role="button" tabindex="0">/'+c+"</code>"})}
function imFill(c){var ta=$("imta");if(!ta)return;ta.value=c;ta.dispatchEvent(new Event("input",{bubbles:true}));ta.focus();ta.setSelectionRange(c.length,c.length)}
function cpcAct(el){var s=el.classList.contains("mdcp")?"":el.textContent.trim();if(s&&el.closest(".imb")&&IMCMDRE.test(s)&&$("imta"))imFill(s);else cpcDo(el,el.classList.contains("mdcp")?el.parentNode.querySelector("pre code"):el)}
function imtxtb(s,T){var h=immd(s);return h==null?'<div class="imb'+T+'">'+imcmds(imrefs(imlink(s)))+"</div>":'<div class="imb md'+T+'">'+imcmds(imrefs(h))+"</div>"}
/* T-/C-/I- + 3 digits in project-chat bubbles: a tappable capsule when the board knows the number (loaded, else asked once); code and links stay plain */
var IMREF={};
function imrefTarget(id){var S=CFS,k=id.charAt(0);if(k==="I")return(S.ideas.concat(S.droppedIdeas||[])).some(function(x){return x.id===id})?"idea:"+id:null;
 if(k==="T")return S.tickets.some(function(x){return x.id===id})?id:null;var c=S.cards.concat(S.wd).filter(function(x){return x.id===id})[0];return c?c.ticket:null}
function imrefAsk(id){var k=id.charAt(0);if(k==="C"||IMREF[id])return;IMREF[id]=1;
 cfReq("GET","/api/collab/"+(k==="I"?"ideas/":"tickets/")+encodeURIComponent(id)).then(function(r){var j=r.j||{};if(j.ticket)cfMerge({ticket:j.ticket});if(j.idea)cfIdea(j.idea);if(imrefTarget(id)&&CH.cur&&$("immi"))imPaintMsgs()},noop)}
function imrefs(h){if(!cfOn()||!cbProj())return h;var skip=0;
 return h.replace(/<(\/?)(a|code|pre)\b[^>]*>|<[^>]*>|\b([TCI])-(\d{3})\b/g,function(m,cl,tag,k,n){if(tag){skip=Math.max(0,skip+(cl?-1:1));return m}if(!k||skip)return m;
  var id=k+"-"+n;if(imrefTarget(id))return'<a class="imref" role="button" tabindex="0" data-imref="'+id+'">'+id+"</a>";imrefAsk(id);return m})}
function imstatus(m,v){if(m._l)return m._st==="failed"?'<button class="imstat bad" data-imretry2="'+imesc(m.clientId)+'">'+t("chat.st.failed")+"</button>":'<div class="imstat">'+t(m._st==="queued"?"chat.st.queued":"chat.st.sending")+"</div>";
 if(!m.status)return"";if(v.type==="group")return'<div class="imstat">'+t("chat.st.delivered")+"</div>";return'<div class="imstat">'+t("chat.st."+m.status)+"</div>"}
/* T-085: one batch = his lines sent one after another (same user, each within 40 s of the previous: the PM bridge's grouping window).
   The PM takes a batch as one: its receipt shows once, under the last line, and the PM's progress goes after the whole batch. */
var IMBW=4e4,IMROW=null;
function imbatchOk(a,b){return!!(a&&b&&a.kind!=="system"&&b.kind!=="system"&&a.sender&&b.sender&&a.sender.type==="user"&&b.sender.type==="user"&&a.sender.id===b.sender.id&&imms0(b.createdAt)-imms0(a.createdAt)<=IMBW)}
function imbatch(M,i){var s=i,e=i;while(s>0&&imbatchOk(M[s-1],M[s]))s--;while(e<M.length-1&&imbatchOk(M[e],M[e+1]))e++;return M.slice(s,e+1)}
function imrowBatch(m){var r=IMROW;return r&&r.M[r.i]===m?imbatch(r.M,r.i):[m]}   /* the batch of the row imRowH is drawing */
function imRowH(v,M,i,lastMe){IMROW={M:M,i:i};var m=M[i],p=M[i-1],n=M[i+1],me=!!m.mine,ts=imms0(m.createdAt),pt=p?imms0(p.createdAt):0,sep=!p||ts-pt>36e5,sk=function(x){return x.kind==="system"?"sys":x.sender.type+":"+x.sender.id};
 if(m.kind==="system")return(sep?'<div class="imts">'+imsepT(ts)+"</div>":"")+'<div class="imrow sys" data-mid="'+imesc(m.id)+'">'+(m.system&&m.system.code==="live_location_started"&&llAvail(v)?'<button type="button" class="imsys llsys" data-llopen="1">'+IC.pinmap+imesc(imsys(m.system,v))+"</button>":'<div class="imsys">'+imesc(imsys(m.system,v))+"</div>")+"</div>";
 var ub=m.sender.type==="user"&&pjIs(v),gs=sep||!p||sk(p)!==sk(m)||ts-pt>3e5||p.kind==="card"||p.kind==="system"||ub&&!imbatchOk(p,m),ge=!n||sk(n)!==sk(m)||imms0(n.createdAt)-ts>3e5||n.kind==="system"||ub&&!imbatchOk(m,n),tl=ge&&m.kind!=="image"&&m.kind!=="card"&&!m.recalled,grp=v.type==="group",oth=!me&&m.sender.type==="user";
 var rp=m.replyTo,q="";if(rp)q='<button class="imqt" data-imgoto="'+imesc(rp.id||"")+'"'+(rp.seq?' data-imseq="'+(+rp.seq)+'"':"")+(rp.available===false?' data-imgone="1"':"")+'>'+IC.reply+"<span>"+(rp.available===false?imesc(t(rp.id?"chat.quoteGone":"chat.quoteDeleted")):imesc(t("chat.from",{name:rp.sender?(rp.sender.type==="assistant"?imBotName():rp.sender.type==="system"?t("chat.notice.name"):imMine(rp.sender.id)?t("chat.quote.you"):imuname(rp.sender)):""}))+imesc(rp.recalled?t("chat.recalledPv"):(rp.preview&&rp.preview.kind==="effect"?t("chat.effect.preview.invisible"):imkindw(rp.kind,rp.snippet))))+"</span></button>";
 return(sep?'<div class="imts">'+imsepT(ts)+"</div>":"")+'<div class="imrow'+(me?" me":"")+(gs?" gs":"")+(m._l?" pend":"")+(v.type==="assistant"?" ful":"")+'" data-mid="'+imesc(m.id)+'">'+(grp&&oth?'<span class="imsm">'+(ge?imuav(m.sender):"")+"</span>":"")+
  '<div class="imcol'+(m.kind==="card"?" wd":"")+'">'+(grp&&oth&&gs?'<div class="imnm">'+imesc(imsender(m))+(m.sender.disabled?" · "+t("chat.disabled"):"")+"</div>":"")+q+(q&&m.restateState==='confirmed'?restateButton(m):'')+fxBody(m,tl)+
  imtrBtn(m)+fxLine(m)+(q&&m.restateState==='confirmed'?'':restateButton(m))+
  (m.editedAt&&!m.recalled&&m.sender.type==="user"?'<div class="imstat">'+t("chat.edited")+"</div>":"")+(i===lastMe||m._l?imstatus(m,v):"")+"</div>"+
  (m.kind==="voice"&&!me&&m.voice&&!m.voice.heard&&!m.recalled?'<span class="imnew" aria-label="'+t("chat.unheard")+'"></span>':"")+"</div>"}
function imtrOn(){return!CH.sttOff&&(API.live?!!(CFG.chat&&CFG.chat.transcription):true)}
function imtr(m){if(!imtrOn()||m.kind!=="voice"||m.recalled||!m.voice)return null;return m.transcript||null}
function imtrText(m){var tr=m&&m.transcript;return tr&&tr.state==="done"?tr.text:null}   /* 只有 done 才有文字（'' = 没有识别出内容） */
function imsttCan(m){var tr=imtr(m);return!!tr&&!!(m.can&&m.can.transcribe)}
function imtrLine(m){var tr=imtr(m);if(!tr||!imsttOpen(m))return"";var id=imesc(m.id),bt=function(k){return' <button class="imtxr" data-imtxr="'+id+'">'+t(k)+"</button>"};
 if(tr.state==="pending")return'<div class="imst pend" aria-live="polite"><span class="spin" aria-hidden="true"></span>'+t("chat.voice.transcript.pending")+"</div>";
 if(tr.state==="done")return tr.text?'<div class="imst">'+imlink(tr.text)+"</div>":'<div class="imst dim">'+t("chat.voice.transcript.empty")+"</div>";
 if(tr.state==="failed")return'<div class="imst dim">'+t("chat.voice.transcript.failed")+(m.can&&m.can.transcribe?bt("chat.voice.transcript.retry"):"")+"</div>";
 if(tr.state==="skipped")return'<div class="imst dim">'+t("chat.voice.transcript.skipped")+(m.can&&m.can.transcribe?bt("chat.voice.transcript.transcribe"):"")+"</div>";
 return""}
function imtrBtn(m){var tr=imtr(m);if(!tr)return"";var id=imesc(m.id);if(tr.state==="none")return"";
 return'<button class="imtg" data-imtg="'+id+'" aria-expanded="'+imsttOpen(m)+'">'+t(imsttOpen(m)?"chat.hideText":"chat.showText")+"</button>"}
function imlastMe(M){for(var i=M.length-1;i>=0;i--)if(M[i].mine&&!M[i]._l)return i;return-1}
function imMsgs(k){var v=CH.cv[k],B=imM(k),M=B.items,h="",lastMe=imlastMe(M);if(!v)return"";
 if(B.before)h+='<div class="imld top" data-imolder="1"><i></i></div>';
 if(B.ok&&!M.length&&v.type==="assistant")h+='<div class="imaempty">'+imav(v)+"<b>"+imesc(imBotName())+"</b>"+(asstIntro()?"<p>"+imesc(asstIntro())+"</p>":"")+"</div>";
 if(B.ok&&!M.length)h+='<div class="imts">'+t(v.type==="assistant"?"chat.agent.newHint":v.type==="notify"?"chat.empty.notices":"chat.newHint")+"</div>";
 if(!B.ok&&B.busy)h+='<div class="imld"><i></i></div>';if(B.err&&!M.length)h+='<div class="imnote err">'+imesc(errText(B.err))+"</div>";
 for(var i=0;i<M.length;i++){if(B.div&&M[i].id===B.div)h+='<div class="imdiv" role="separator">'+imesc(t("chat.unreadDivider"))+"</div>";h+=imRowH(v,M,i,lastMe)}
 var dl=CH.dl[k];if(dl&&dl.text)h+='<div class="imrow gs" data-mid="~delta"><div class="imcol">'+imtxtb(dl.text," tl")+"</div></div>";
 var ty=CH.ty[k];if(ty&&ty.until>Date.now())h+='<div class="imrow gs" data-ty="1"><div class="imcol">'+(ty.state==="recording"?'<div class="imb tl ty rec">'+IC.mic+"<span>"+t("chat.recordingNow",{name:ty.name})+"</span></div>":'<div class="imb tl ty" aria-label="'+t("chat.typingNow",{name:ty.name})+'"><i></i><i></i><i></i></div>')+"</div></div>";
 if(B.after)h+='<div class="imld" data-imnewer="1"><i></i></div>';
 return h}
function imms(){return $("imms")}
function imAtB(){var s=imms();return!s||s.scrollHeight-s.scrollTop-s.clientHeight<40}
function imBottom(smooth){imBt=Date.now();imStk=true;var s=imms();if(s)s.scrollTo({top:s.scrollHeight,behavior:smooth?"smooth":"auto"});var d=$("imdn");if(d)d.hidden=true}
/* a video / image in a bubble has no height until its metadata is in; when it grows right after we pinned to the bottom, pin again so the last bubble does not end up under the input bar (T-380) */
var imBt=0;
/* T-433: the reader stays pinned to the newest message until they scroll up (updated by the scroll listener); whatever makes the thread taller afterwards (a video / image metadata arriving late, a receipt line, the floating bar growing) pins again, so the last bubble never ends up under the input / recording bar. The 4 s window above only covers media that load right after a pin. */
var imStk=true;
function imGrow(){var s=imms();if(s&&imStk&&!imAtB()&&!imM(CH.cur).after)s.scrollTo({top:s.scrollHeight,behavior:"auto"});imseen()}
["loadedmetadata","load"].forEach(function(ev){document.addEventListener(ev,function imMediaBottom(e){var t=e.target;if(!t||!t.closest||!imBt||Date.now()-imBt>4000||!t.closest("#immi"))return;var s=imms();if(s&&s.scrollHeight-s.scrollTop-s.clientHeight>=40&&!imM(CH.cur).after){s.scrollTo({top:s.scrollHeight,behavior:"auto"})}},true)});
/* T-085: repaint the thread in place. A row whose markup did not change keeps its node; a row that did change keeps its <img>s.
   Rebuilding it all (innerHTML) on every progress / receipt / typing change re-created the screenshots' <img>, which paint blank
   until they decode again: the white flash. */
function imKeepImg(o,n){var L=[].slice.call(o.querySelectorAll("img"));if(L.length)[].forEach.call(n.querySelectorAll("img"),function(im){var s=im.getAttribute("src");
 for(var i=0;i<L.length;i++)if(L[i].getAttribute("src")===s){im.replaceWith(L.splice(i,1)[0]);return}})}
function imSwap(el,html){var w=document.createElement("div"),old={},key=function(n){var d=n.dataset||{};return d.mid?"m"+d.mid:d.ty?"ty":n.className+"\u0001"+n.textContent};w.innerHTML=html;
 [].forEach.call(el.children,function(n){var k=key(n);(old[k]=old[k]||[]).push(n)});
 var N=[].map.call(w.children,function(n){var q=old[key(n)],o=q&&q.shift();if(!o)return n;if(o.outerHTML===n.outerHTML)return o;imKeepImg(o,n);return n});
 [].slice.call(el.children).forEach(function(n){if(N.indexOf(n)<0)el.removeChild(n)});
 N.forEach(function(n,i){if(el.children[i]!==n)el.insertBefore(n,el.children[i]||null)})}
function imPaintMsgs(stick,na){var el=$("immi");if(!el||!CH.cur)return;var s=imms(),atb=!na&&imAtB(),y=s.scrollTop;imSwap(el,imMsgs(CH.cur));if((stick||atb)&&!imM(CH.cur).after)imBottom();else{s.scrollTop=y;if(!atb)$("imdn").hidden=false}imseen()}
/* 只换一条消息（编辑、撤回、流式更新、转文字）：不整片重画，不跳动；贴底时继续贴底 */
function impatch(k,m){if(CB.det&&CFL.lm[m.id]&&$("cbW"))cbWinBg(1);if(k!==CH.cur)return;var el=document.querySelector('#immi [data-mid="'+(window.CSS&&CSS.escape?CSS.escape(m.id):m.id)+'"]');if(!el){imPaintMsgs();return}
 var M=imM(k).items,i=M.indexOf(m);if(i<0){imPaintMsgs();return}var atb=imAtB(),w=document.createElement("div");w.innerHTML=imRowH(CH.cv[k],M,i,imlastMe(M));
 var nw=w.querySelector("[data-mid]");if(!nw){imPaintMsgs();return}imKeepImg(el,nw);el.replaceWith(nw);if(atb&&!imM(k).after)imBottom()}
/* 打开会话：取最新一页；上滑取更早（before）；从搜索定位来的取那一条附近（after），到底时接着取更新的 */
function imopenLoad(k,seq){var v=CH.cv[k],B=imM(k);if(!v)return;if(v.virtual||!v.id){B.ok=true;B.items=B.items.filter(function(m){return m._l});imPaintMsgs(true);return}
 /* T-363 打开：先向服务端要这个对话「看到哪里」（换设备、别处翻过都以服务端为准），再取页 */
 if(!seq&&!B.noanc&&!B.vwd){B.vwd=true;B.busy=true;API.chat.get(v.id).then(function(r){var c=r&&r.conversation;if(c)v.viewSeq=c.viewSeq==null?null:c.viewSeq},noop).then(function(){B.busy=false;if(CH.cur===k)imopenLoad(k)});return}
 var vs=!seq&&!B.noanc&&v.viewSeq>0?v.viewSeq:0,anc=0;if(!seq&&!vs&&!B.noanc&&v.unread&&(v.readSeq||0)>0&&(v.lastSeq||0)>v.readSeq)anc=v.readSeq;
 if(!seq&&!B.noanc){B.div=null;B.anc=anc;B.ancDone=0;(CH.vw=CH.vw||{})[k]=vs||"b"}B.noanc=true;
 B.busy=true;B.err=null;var o=seq?{after:Math.max(0,seq-8),limit:30}:vs?{after:vs-1,limit:50}:anc?{after:Math.max(0,anc-20),limit:50}:{limit:30},g=B.g=(B.g||0)+1;
 API.chat.messages(v.id,o).then(function(r){if(B.g!==g)return;B.busy=false;var pend=B.items.filter(function(m){return m._l});B.items=(r.items||[]).concat(pend);imsortM(B.items);B.before=!!r.hasMoreBefore;B.after=!!r.hasMoreAfter;B.ok=true;dqdOutBack(k);
   if(r.conversation&&v){v.lastSeq=r.conversation.lastSeq;v.peerReadSeq=r.conversation.peerReadSeq}
   if(anc){var f=null;B.items.forEach(function(m){if(!f&&m.seq>anc&&!m.mine&&!m._l)f=m});if(f)B.div=f.id}
   if(vs){var hit=null;B.items.forEach(function(m){if(m.seq===vs)hit=m});
    if(!hit){var nx=B.items.filter(function(m){return m.seq&&!m._l})[0];   /* 存的那条没了（删、撤回）：回到它之前最近的一条；没有就当在底部 */
     if(nx)return API.chat.messages(v.id,{before:nx.seq,limit:1}).then(function(p){B.busy=false;var pr=(p.items||[])[0];if(pr){immerge(k,pr);B.vseq=pr.seq}else{v.viewSeq=null;CH.vw[k]="b";B.noanc=true;B.items=[];B.ok=false;imopenLoad(k);return}if(CH.cur===k){imPaintMsgs(false,true);imViewGo(B.vseq)}},function(){B.busy=false});
     v.viewSeq=null;CH.vw[k]="b";B.items=[];B.ok=false;return imopenLoad(k)}}
   if(CH.cur===k){imPaintMsgs(!seq&&!anc&&!vs,!!anc||!!vs);if(seq)imgoto(null,seq);else if(vs)imViewGo(vs);else if(anc){imAnchor(anc);if(window.CB&&CB.chat)B.ancDone=1}}},
  function(e){if(B.g!==g)return;B.busy=false;B.err=e;if(e.code==="not_found"||e.code==="assistant_forbidden"){toast(errText(e));if(CH.cur===k)imback();return}if(CH.cur===k)imPaintMsgs()})}
/* T-363 看到哪里：把存的那条顶到视口上沿；离开（滚动停 800ms、页面隐藏、关页、换对话）时记下视口最上面那条（在底部＝删掉） */
function imViewGo(seq){var k=CH.cur,sc=imms(),M=imM(k).items,m=null;M.forEach(function(x){if(x.seq===seq)m=x});if(!sc||!m)return;var el=document.querySelector('#immi [data-mid="'+CSS.escape(m.id)+'"]');if(el){var pv=el.previousElementSibling;sc.scrollTop=Math.max(0,(pv&&pv.classList.contains("imts")?pv:el).offsetTop-imPadT())}imDnSync();imseen()}
function imPadT(){var sc=imms();return sc?parseFloat(getComputedStyle(sc).paddingTop)||0:0}   /* 浮在上面的页头占掉的高度：视口「最上面」从它下面算 */
/* 项目聊天（PM）每次翻开聊天页：停在「看到哪里」；有未读锚点的第一次停在锚点；其余贴底 */
function imChatShow(){var k=CH.cur,B=k&&imM(k),n=k&&CH.vw&&CH.vw[k];if(!B||!B.ok){imBottom();imseen();return}
 if(n&&n!=="b")imViewGo(n);else if(B.anc&&B.div&&!B.ancDone){B.ancDone=1;imAnchor(B.anc)}else imBottom();imseen()}
function imViewTop(){var sc=imms(),el=$("immi"),k=CH.cur;if(!sc||!el)return 0;var rows=el.querySelectorAll(".imrow[data-mid]");for(var i=0;i<rows.length;i++){var r=rows[i];if(r.offsetTop+r.offsetHeight>sc.scrollTop+imPadT()+2){var m=imfm(k,r.dataset.mid);if(m&&m.seq&&!m._l)return m.seq}}return 0}
function imViewSave(k,keep){var v=imc(k),B=CH.ms[k],sc=imms();if(!v||!v.id||!B||!B.ok||k!==CH.cur||!sc||sc.dataset.cv!==k||!sc.clientHeight||cbProj()&&!CB.chat)return;   /* 项目聊天页没翻开时版面不是真的，不记 */
 var val=imAtB()&&!B.after?"b":imViewTop();if(!val)return;CH.vw=CH.vw||{};if(CH.vw[k]===val)return;CH.vw[k]=val;v.viewSeq=val==="b"?null:val;
 API.chat.view(v.id,val==="b"?{bottom:true}:{seq:val},keep).then(null,function(){delete CH.vw[k]})}
var imViewT=0;
function imViewLeave(k){if(!k)return;imViewSave(k);var B=CH.ms[k];if(B)B.div=null}
function imolder(){var k=CH.cur,v=imc(k),B=imM(k);if(!v||!v.id||B.busy||!B.before)return;var first=null;B.items.forEach(function(m){if(m.seq&&(first==null||m.seq<first))first=m.seq});if(!first)return;B.busy=true;
 API.chat.messages(v.id,{before:first,limit:30}).then(function(r){B.busy=false;if(CH.cur!==k)return;var s=imms(),h0=s?s.scrollHeight:0,y0=s?s.scrollTop:0;(r.items||[]).forEach(function(m){immerge(k,m)});B.before=!!r.hasMoreBefore;
   var el=$("immi");if(el&&s){imSwap(el,imMsgs(k));s.scrollTop=y0+(s.scrollHeight-h0)}},function(){B.busy=false})}
function imnewer(gap){var k=CH.cur,v=imc(k),B=imM(k);if(!v||!v.id||B.busy)return Promise.resolve();var last=imlastSeq(k);B.busy=true;
 return API.chat.messages(v.id,{after:last,limit:50}).then(function(r){B.busy=false;(r.items||[]).forEach(function(m){immerge(k,m)});B.after=!!r.hasMoreAfter;if(CH.cur===k)imPaintMsgs(!gap&&!B.after)},function(){B.busy=false})}
/* 定位一条消息（引用、搜索结果）：已在页上就滚过去并闪一下；不在就按 seq 取它附近 */
function imgoto(id,seq){var M=imM(CH.cur).items,m=null;M.forEach(function(x){if(id&&x.id===id||seq&&x.seq===seq)m=x});
 if(!m){if(seq&&!imM(CH.cur).busy)imopenLoad(CH.cur,seq);else if(id)toast(t("chat.quoteNotLoaded"));return}
 var el=document.querySelector('#immi [data-mid="'+CSS.escape(m.id)+'"]');if(!el)return;var sc=imms();if(sc)sc.scrollTop=Math.max(0,el.offsetTop-sc.clientHeight/2+el.offsetHeight/2);el.classList.add("hl");setTimeout(function(){el.classList.remove("hl")},1600);var d=$("imdn");if(d)d.hidden=imAtB()}
/* 看完了就标已读：会话开着、页面可见、贴底（没有更新的未取）时，读到最后一条 */
/* 打开有未读的会话：把最后一条已读放在视口中下部（下面紧跟着未读），不直接跳到底 */
function imAnchor(seq){var k=CH.cur,M=imM(k).items,m=null;M.forEach(function(x){if(x.seq&&x.seq<=seq)m=x});var sc=imms();if(!sc)return;
 if(m){var el=document.querySelector('#immi [data-mid="'+CSS.escape(m.id)+'"]');if(el)sc.scrollTop=Math.max(0,el.offsetTop+el.offsetHeight-sc.clientHeight*.55)}else sc.scrollTop=0;
 var d=$("imdn");if(d)d.hidden=imAtB()&&!imM(k).after;imDnSync();imseen()}
function imDnSync(){var d=$("imdn"),v=imc(CH.cur);if(!d)return;d.hidden=imAtB()&&!imM(CH.cur).after;var n=!d.hidden&&v&&v.unread?(v.unreadCount||0):0;if(n>0)d.dataset.n=v.more||n>=99?"99+":String(n);else delete d.dataset.n}
/* Content can shrink to fit without firing scroll (process fold, media, viewport resize). */
function imWatch(){if(imWatch.ro)imWatch.ro.disconnect();if(!$("immi"))return;if(!imWatch.ro)imWatch.ro=new ResizeObserver(imGrow);imWatch.ro.observe($("immi"));imWatch.ro.observe(imms())}
function imseen(){imDnSync();var k=CH.cur,v=imc(k);if(!v||!v.id||document.visibilityState!=="visible"||!$("immi")||imM(k).after||!imM(k).ok)return;if(CH.mode==="n"&&!R.classList.contains("chth"))return;if(!imAtB())return;
 var sc=imms();if(!sc||!sc.clientHeight||sc.dataset.cv!==k)return;
 var last=imlastSeq(k);if(!last||v.lastMessage&&last<v.lastMessage.seq)return;if(v.unread||v.quietUnreadCount||v.markedUnread||last>(v.readSeq||0)){v.readSeq=Math.max(v.readSeq||0,last);imClearUnread(v);imPaintRowsSoon();
  imDnSync();clearTimeout(CH.rd[k]);CH.rd[k]=setTimeout(function(){svcRetry(function(){return API.chat.read(v.id,last)},true).catch(imcatchup)},300)}}
function imClearUnread(v){v.unread=false;v.unreadCount=0;v.attentionUnreadCount=0;v.quietUnreadCount=0;v.more=false;v.markedUnread=false}
function imPaintRowsSoon(){clearTimeout(imPaintRowsSoon.t);imPaintRowsSoon.t=setTimeout(imPaintRows,30)}
/* ---- 摆法 ---- */
var IMW2=680;   /* 双列的门槛：列表列至少 300 ＋ 对话列至少 360 ＋ 余量 */
function imcw(){var use=parseFloat(R.style.getPropertyValue("--use"))||innerWidth;return use-(R.classList.contains("pin")&&R.classList.contains("side-open")?Math.min(300,innerWidth*.34):0)}
var IMRAIL=560;   /* 头像窄栏的宽度下限：窄栏 76 ＋ 对话列至少约 480 */
function immode(){var tb=R.classList.contains("topbar"),c=imcw();return c>=IMW2?"w":(tb||c>=IMRAIL)?"m":"n"}
function imlayout(){var use=parseFloat(R.style.getPropertyValue("--use"))||innerWidth,cw=use-(R.classList.contains("pin")&&R.classList.contains("side-open")?Math.min(300,innerWidth*.34):0);
 R.style.setProperty("--imlw",Math.round(Math.max(300,Math.min(340,cw*.36)))+"px");imstack()}
function imstack(){var c=$("chat"),sd=$("side");if(!c||!sd)return;var sw=sd.offsetWidth,cw=c.clientWidth,w=Math.max(280,Math.min(Math.min(360,cw*.86),cw-sw-48));c.style.setProperty("--imsx",sw+"px");c.style.setProperty("--imsw",Math.round(w)+"px")}
/* 上方栏（居中的一级导航）挡住对话顶部的头像名称时，把那一行挪到上方栏下面 */
function imfit(){var t0=$("imt"),hd=$("imth");if(!t0||!hd)return;t0.classList.remove("low");if(!R.classList.contains("topbar")||R.classList.contains("chdr"))return;
 if(R.classList.contains("side-open")&&!R.classList.contains("pin"))return;var tb=$("tbar").getBoundingClientRect();if(!tb.width||getComputedStyle($("tbar")).opacity==="0")return;
 var h=hd.getBoundingClientRect();if(h.right+8>tb.left&&h.left<tb.right+8)t0.classList.add("low")}
/* ---- 整体 ---- */
function imfirst(){var a=CH.sec.agents.keys,p=CH.sec.people.keys,best=null,bt=-1;a.concat(p).forEach(function(k){var v=CH.cv[k];if(v&&v.hasMessages!==false&&imtime(v)>bt){bt=imtime(v);best=k}});return best||a[0]||null}
function imDraw(){var root=$("chat");if(!root)return;var mode=immode(),sel=R.classList.contains("sel");CH.mode=mode;R.classList.toggle("chw2",mode==="w");R.classList.toggle("chm2",mode==="m");imlayout();R.classList.remove("away");
 if(!CH.loaded&&!CH.sec.agents.busy&&!CH.sec.people.busy){imstart()}
 if(CH.cur&&CH.pendCur&&meU()&&!CH.pendGo){var pk=CH.cur;CH.pendGo=1;var fin=function(){CH.pendCur=false;CH.pendGo=0};if(imc(pk)){fin();imM(pk).ok=false;setTimeout(function(){imopenLoad(pk)},0)}else imensure(pk).then(function(){fin();if(CH.cur===pk){imM(pk).ok=false;imDraw();imopenLoad(pk)}},function(e){fin();if(CH.cur===pk){CH.cur=null;R.classList.remove("chth");toast(errText(e));imDraw()}})}
 if(CH.cur&&!imc(CH.cur)&&CH.loaded&&!CH.pendCur)CH.cur=null;if(mode==="m"&&!CH.cur&&CH.loaded){CH.cur=imfirst();if(CH.cur)imopenLoad(CH.cur)}
 R.classList.toggle("chth",mode==="n"&&!!CH.cur);if(mode!=="m")R.classList.remove("chdr");
 var A1=$("imAs"),P1=$("imPs"),ay=A1?A1.scrollTop:0,py=P1?P1.scrollTop:0,os=imms(),same=os&&os.dataset.cv===CH.cur,my=same?os.scrollTop:0,atb=same?imAtB():true,v=imc(CH.cur);
 root.className="imc m"+mode;
 root.innerHTML='<section class="iml" id="iml" aria-label="'+t("chat.list")+'"><div class="imls" id="imls"><div id="imbn"></div>'+
   '<div class="imsec ag" id="imA"><div class="imsh2"><b>'+t("chat.sec.agents")+'</b><button class="glass round press imadd3" id="imn" aria-label="'+t("chat.agent.new")+'"'+(imCanNew()?"":" hidden")+">"+IC.plus+'</button></div><div class="imsc" id="imAs"><div class="imrows" id="imAr"></div></div></div>'+
   '<div class="imsplit" id="imsp" role="separator" aria-orientation="horizontal" aria-label="'+t("chat.splitAria")+'" tabindex="0"><i></i></div>'+
   '<div class="imsec pp" id="imP"><div class="imsh2"><b>'+t("chat.sec.people")+'</b></div><div class="imsc" id="imPs"><div class="imrows" id="imPr"></div></div></div>'+
   '<div class="imsc imsr" id="imSR"></div></div><div class="edge"><i></i><i></i><i></i><i></i></div>'+
   (mode==="m"?'<button class="glass round press imrx" id="imdr" aria-label="'+t("chat.showList")+'">'+PNL+"</button>":"")+
   '<div class="top"><button class="glass round press imsb" data-side="1" aria-label="'+t("nav.showSidebar")+'" aria-controls="side">'+PNL+'</button><button class="tone ttl" id="imttl" data-chm="flt" aria-haspopup="menu" aria-expanded="false"><span id="imtt">'+imesc(imtitle())+"</span><i>"+CHD+'</i></button><span class="grow"></span>'+
   '<button class="glass round press" id="imfbtn" aria-label="'+t("common.search")+'" aria-expanded="'+!!CH.fnd+'" aria-controls="imfind">'+IC.find+'</button><button class="glass cap txt press" id="ime">'+(sel?t("common.done"):t("common.edit"))+"</button></div>"+
   '<div class="glass cap find" id="imfind" role="search">'+IC.find+'<input id="imqi" type="search" placeholder="'+t("common.search")+'" aria-label="'+t("chat.searchAria")+'" autocomplete="off" enterkeyhint="search" value="'+imesc(CH.q)+'"><button id="imqx" aria-label="'+t("nav.closeSearch")+'">'+IC.x+"</button></div></section>"+
  '<section class="imt" id="imt" aria-label="'+t("chat.thread")+'">'+(v?'<div class="edge imte" aria-hidden="true"><i></i><i></i><i></i><i></i></div><div class="imms" id="imms" data-cv="'+imesc(CH.cur)+'"><div class="immi" id="immi"></div></div>'+
   '<div class="imth" id="imth">'+(mode==="n"?'<button class="glass round press" id="imbk" aria-label="'+t("chat.backList")+'">'+IC.back+"</button>":"")+
    '<button class="glass cap press imhd" id="imhd" aria-label="'+t("chat.details")+'">'+imav(v)+"<b>"+imesc(imname(v))+"</b>"+IC.right+'</button></div><div id="imbar"></div>'+
   '<button class="glass round press imdn" id="imdn" aria-label="'+t("chat.toBottom")+'" hidden>'+IC.down+'</button><div class="imin" id="imin"><div id="immdh" class="glass cap immdh" hidden></div><div id="imrpw"></div><div class="im-composer-row"><div class="imir" id="imir"></div></div></div>'
   :'<div class="empty">'+IC.msg+"<b>"+t(CH.loaded?"chat.pick":"common.loading")+"</b></div>")+'</section><div class="imsh" id="imsh"></div>';
 imPaintRows();imPaintSearch();$("imAs").scrollTop=ay;$("imPs").scrollTop=py;
 if(v){imPaintBar();imPaintIn();$("immi").innerHTML=imMsgs(CH.cur);var s=imms();if(same&&!atb){s.scrollTop=my;$("imdn").hidden=false}else imBottom();imseen()}
 imWatch();glassUp();imfit();impres()}
function imPaintBar(){var b=$("imbar"),v=imc(CH.cur);if(!b)return;var h="";
 if(v&&imOffline(v))h='<div class="glass cap imbar">'+IC.cloud+"<span>"+t("chat.agent.offline")+"</span></div>";
 else if(v&&v.type==="assistant"&&!imAsst().available&&imAsst().allowed&&!prodBoardOnly())h='<div class="glass cap imbar">'+IC.spark+"<span>"+t("chat.agent.notReady")+"</span></div>";
 else if(v&&llAvail(v)&&v.liveLocation&&v.liveLocation.count>0)h='<button type="button" class="glass cap imbar llbar'+(v.liveLocation.mine?" on":"")+'" data-llopen="1">'+IC.pinmap+"<span>"+imesc(v.liveLocation.mine?t("chat.live.sharingNow")+" · "+t("chat.live.countSharing",{count:v.liveLocation.count}):t("chat.live.countSharing",{count:v.liveLocation.count}))+"</span><b>"+t("chat.live.openMap")+"</b></button>";
 b.innerHTML=h;var t0=$("imt");if(t0)t0.classList.toggle("hasbar",!!h);glassUp()}
function imOff(){imViewLeave(CH.cur);if(imWatch.ro)imWatch.ro.disconnect();if(CH.pl)imstop();if(CH.rec)vlAway("nav");R.classList.remove("chth","chdr","imkb","chm2");chmenu();impres()}
function imRefresh(){if(!$("chat"))return;imPaintRows();imPaintMsgs();imDot()}
function imDot(){llTab();var u=!!(CH.un&&(CH.un.count>0||CH.un.more));[].forEach.call(document.querySelectorAll('#tabs [data-g="3"],#tbar [data-g="3"],#tree [data-g="3"]'),function(b){b.classList.toggle("ud",u)})}
function imopen(k,seq){var v=imc(k);if(!v)return;var diff=k!==CH.cur;if(diff){imViewLeave(CH.cur);if(CH.pl)imstop();if(CH.rec)vlAway("nav");CH.rp=null;CH.ed=null}CH.cur=k;
 if(CH.mode==="m"&&R.classList.contains("chdr"))imdrawer(false);var B=imM(k);if(diff){B.noanc=false;B.vwd=false}if(diff||seq||!B.ok)B.ok=false;imDraw();if(!B.ok||seq)imopenLoad(k,seq);
 if(CH.mode==="n"){var t0=$("imt");t0.classList.add("in");setTimeout(function(){t0.classList.remove("in")},320)}imDot();rsync();impres()}
function imback(){imViewLeave(CH.cur);if(CH.pl)imstop();if(CH.rec)vlAway("nav");CH.cur=null;CH.rp=null;CH.ed=null;R.classList.remove("chth");imDraw();rsync();impres()}

function imdrawer(on){if(!on&&CH.mode==="m"&&R.classList.contains("side-open")&&!R.classList.contains("pin"))side(false);R.classList.toggle("chdr",on);if(on){var r=document.querySelector(".imr.on");if(r)r.scrollIntoView({block:"nearest"})}setTimeout(function(){imfit();window.dqTone&&dqTone()},360)}
/* 第一次进聊天（或登录后）：读能力、两块列表、未读 */
function imstart(){if(!meU()||!API.caps.chat)return;CH.loaded=false;imreload();imcaps();imunread()}
function imcaps(){if(!meU()||!API.caps.chat)return Promise.resolve();return API.chat.me().then(function(r){var was=CH.me?JSON.stringify(CH.me.assistant):"";CH.me=r;if(JSON.stringify(r.assistant)!==was&&$("chat")){imPaintRows();imPaintBar();imPaintIn()}},noop)}
function imunread(){if(!meU()||!API.caps.chat)return;API.chat.unread().then(function(r){CH.un=r;imDot()},noop)}
/* 换人、退出：清掉上一个人的聊天状态 */
function imreset(){chsse.close();if(typeof BA!=="undefined"&&BA)baResetTrays();CH.out.forEach(function(m){m._cancelled=true});CH.busyOut=false;CH.activeOut=null;if(typeof CFSAID!=="undefined")CFSAID={};CH.cv={};CH.sec={agents:imS0(),people:imS0()};CH.su=imS0();CH.ms={};CH.vw={};CH.cur=null;CH.me=null;CH.un=null;CH.out=[];CH.ty={};CH.dl={};CH.seen={};CH.loaded=false;CH.gen++;CH.sr=null;CH.q="";imDot()}
/* ---- 菜单（筛选、＋、长按气泡）：同一个 #chm，行用 mrow() ---- */
function chmenu(h,anchor,d){var M=$("chm");if(!M)return;var a=h?anchor:M._anchor;if(a&&a.hasAttribute("aria-expanded"))a.setAttribute("aria-expanded",String(!!h));var tt=$("imttl");if(tt)tt.setAttribute("aria-expanded",!!h&&!!d&&d.k==="flt");var tp=$("cbProjectName");if(tp)tp.setAttribute("aria-expanded",!!h&&!!d&&d.k==="cbpj"&&anchor===tp);var tc=$("cbPageBtn");if(tc)tc.setAttribute("aria-expanded",!!h&&!!d&&d.k==="cbpage");var ar=$("aiuRings");if(ar)ar.setAttribute("aria-expanded",!!h&&!!d&&d.k==="aiu");if(!h){M.hidden=true;M._anchor=null;M.dataset.k="";M.dataset.mid="";return}
 M._anchor=d&&d.k==="msg"&&CH.lpd&&CH.lpd.mid===d.mid&&!CH.lpd.up?null:anchor;M.innerHTML=h;M.setAttribute("role",d&&d.role||"menu");M.dataset.k=d&&d.k||"";M.dataset.mid=d&&d.mid||"";M.style.visibility="hidden";M.hidden=false;
 var list=M.querySelector(".rlmenu-scroll"),sel=list&&list.querySelector('[aria-checked="true"]');
 if(sel)list.scrollTop=sel.offsetTop-list.offsetTop-(list.clientHeight-sel.offsetHeight)/2;
 var r=anchor.getBoundingClientRect(),W=M.offsetWidth,H=M.offsetHeight,vw=innerWidth,vh=innerHeight,right=(r.left+r.right)/2>vw/2,x=right?r.right-W:r.left,y=r.bottom+(d&&d.gap!=null?d.gap:8),up=false;
 if(y+H>vh-12){y=r.top-8-H;up=true}if(y<12){y=Math.max(12,Math.min(vh-H-12,r.top));up=false}x=Math.max(12,Math.min(vw-W-12,x));
 var nc=window.NWEB_NATIVE&&NWEB_NATIVE.column,cw=document.documentElement.classList.contains("dqcb")&&nc&&+nc.width||0;if(cw&&r.left>=vw-cw-1){x=Math.max(12,vw-cw-8-W);y=Math.max(12,Math.min(vh-H-12,r.top));up=false}   /* 11-21：控件列里的按钮弹出的菜单排在左侧内容区，顶边与按钮对齐 */
 M.style.left=x+"px";M.style.top=y+"px";M.style.transformOrigin=(right?"100% ":"0 ")+(up?"100%":"0");M.style.visibility="";glassUp()}
/* 选项胶囊：几项的切换、排序、筛选都用它（设计规范 §5「选择规则」：几项到十来项 → 菜单；不再用分段按钮 .seg）。
   一枚标准文字胶囊（.glass.cap.txt.press）显示当前项，点开和标题菜单一样的菜单选一项。
   o={id:登记名, aria:无障碍名, cls:额外类, dis:整体不可点, opts:[{k:{属性名:值},ic:图标,t:文字,on:当前项,dis:该项不可选}]}。
   选项的属性只在派发选择点击期间可见：面板继续使用原 data-* 委托，下一次真实点击只打开菜单。 */
var SEGM={at:null,fire:0};
function segm(o){var cur=o.opts.filter(function(x){return x.on})[0]||o.opts[0];SEGM[o.id]=o.opts;
 return'<button type="button" class="glass cap txt press segm'+(o.cls?" "+o.cls:"")+'" data-segm="'+o.id+'" data-chm="1" aria-haspopup="menu" aria-expanded="false" aria-label="'+mdesc(o.aria)+'"'+(o.dis?" disabled":"")+">"+(cur.ic||"")+"<span>"+cur.t+"</span>"+IC.vb4down+"</button>"}
document.addEventListener("click",function(e){var b=e.target.closest&&e.target.closest("[data-segm],#chm[data-k=segm] [data-sgi]");if(!b||SEGM.fire)return;e.stopPropagation();e.preventDefault();var M=$("chm");
 if(b.dataset.segm!=null){if(M&&!M.hidden&&M.dataset.k==="segm"&&M.dataset.mid===b.dataset.segm){chmenu();b.setAttribute("aria-expanded","false");return}
  var O=SEGM[b.dataset.segm];if(!O)return;SEGM.at=b;chmenu(O.map(function(x,j){return mrow('role="menuitemradio" data-sgi="'+j+'" aria-checked="'+!!x.on+'"'+(x.dis?' class="dis" aria-disabled="true"':""),x.ic,x.t)}).join(""),b,{k:"segm",mid:b.dataset.segm,gap:6});b.setAttribute("aria-expanded","true");return}
 var at=SEGM.at,O=SEGM[M.dataset.mid]||[],x=at&&O[+b.dataset.sgi];if(!x||x.dis)return;chmenu();at.setAttribute("aria-expanded","false");
 O.forEach(function(y){y.on=y===x});at.innerHTML=(x.ic||"")+"<span>"+x.t+"</span>"+IC.vb4down;
 var old=Object.keys(x.k).map(function(a){var v=at.getAttribute(a);at.setAttribute(a,x.k[a]);return [a,v]});
 SEGM.fire=1;try{at.dispatchEvent(new MouseEvent("click",{bubbles:true,cancelable:true}))}finally{SEGM.fire=0;old.forEach(function(p){if(p[1]===null)at.removeAttribute(p[0]);else at.setAttribute(p[0],p[1])})}},true);
function imfltmenu(b){   /* 和照片的标题菜单一样：筛选只留「全部 / 未读」，分组线后「设置」 */
 chmenu(IMFLT.map(function(x,j){return mrow('role="menuitemradio" data-imflt="'+j+'" aria-checked="'+(j===CH.flt)+'"',IC[x[1]],t(x[0]))}).join("")+"<hr>"+mrow('role="menuitem" data-open="settings"',IC.gear,t("settings.title")),b,{k:"flt",gap:2})}
/* 键盘弹着点「＋」：系统的「写真ライブラリ／写真を撮る／ファイルを選択」菜单是在点击那一刻按「＋」当时的位置摆的，之后不会跟着挪；
   选择器一弹出键盘就收，输入条落回底部，菜单就停在半空。只在屏幕键盘还占着（文字框聚焦或刚失焦，且可视高度比这个宽度下见过的最高矮 120px 以上；
   iOS 27 Safari 键盘弹起时 innerHeight 和 visualViewport 一起变矮，所以和见过的最高比）或刚收（可视高度 800ms 内跳过 120px 以上）时，
   先失焦，等键盘收完、可视区域和「＋」位置连续 160ms 不再变（至少 400ms、最多 1.5 秒）再开选择器，菜单就贴着落定后的「＋」。
   桌面、外接键盘、没弹键盘时立刻打开、不失焦。等待期间再点「＋」或照片／文件项不再起新的等待、不重复打开。 */
var imKbT=0,imKbH=0,imPk=0,imFo=0,imHM={};
function imVH(){var v=window.visualViewport,h=v?Math.min(innerHeight,v.height*v.scale):innerHeight,w=innerWidth;if(!(imHM[w]>=h))imHM[w]=h;return imHM[w]-h>120}
addEventListener("focusout",function(e){if(e.target&&/^(TEXTAREA|INPUT)$/.test(e.target.tagName))imFo=Date.now()},true);
addEventListener("dqvvresize",function imKbWatch(){var h=visualViewport.height;if(Math.abs(h-imKbH)>120)imKbT=Date.now();imKbH=h;imVH()});
function imPickOpen(fi){if(imPk)return;var t0=Date.now(),ae=document.activeElement,tx=ae&&/^(TEXTAREA|INPUT)$/.test(ae.tagName)&&ae!==fi,up=imVH()&&(tx||t0-imFo<500);
 if(!up&&t0-imKbT>800){fi.click();return}
 var v=window.visualViewport,A=$("imadd"),key=function(){return innerHeight+"/"+(v?Math.round(v.height)+"/"+Math.round(v.offsetTop):"")+"/"+(A?Math.round(A.getBoundingClientRect().top):0)},k=key(),ts=t0;
 imPk=1;if(up&&tx)ae.blur();
 (function w(){var n=Date.now(),k2=key();if(k2!==k){k=k2;ts=n}if(n-ts>=160&&n-t0>=400&&!imVH()||n-t0>=1500){imPk=0;fi.click()}else setTimeout(w,30)})()}
function imKbInit(){if(window.visualViewport)imKbH=visualViewport.height;imVH()}imKbInit();addEventListener("dqresize",imVH);
function imaddmenu(b){chmenu(mrow('role="menuitem" data-imadd="image"',IC.img,t("common.photo"))+mrow('role="menuitem" data-imadd="file"',IC.file,t("common.file")),b,{k:"add"})}
function immsgmenu(mid,anchor){var k=CH.cur,m=imfm(k,mid);if(!m||m.kind==="system")return;var h="";
 if(m._l){h=(m._st==="failed"?mrow('role="menuitem" data-imm="retry"',IC.up,t("chat.retry")):"")+mrow('role="menuitem" class="red" data-imm="drop"',IC.trash,t("chat.cancelSend"));chmenu(h,anchor,{k:"msg",mid:mid});return}
 if(!m.recalled&&imc(k)&&imc(k).can.send)h+=mrow('role="menuitem" data-imm="rp"',IC.reply,t("chat.reply"));
 if(!m.recalled&&m.kind!=="image")h+=mrow('role="menuitem" data-imm="cp"',IC.copy,t("common.copy"));
 var trm=imtr(m);if(trm&&trm.state!=="none")h+=mrow('role="menuitem" data-imm="tx"',IC.capt,t(imsttOpen(m)?"chat.hideText":"chat.showText"));
 if(m.can&&m.can.edit)h+=mrow('role="menuitem" data-imm="ed"',IC.pencil||IC.pen,t("common.edit"));
 if(m.can&&m.can.recall)h+=mrow('role="menuitem" data-imm="rc"',IC.undo||IC.back,t("chat.recall"));
 h+="<hr>"+mrow('role="menuitem" class="red" data-imm="dl"',IC.trash,t("chat.delForMe"));chmenu(h,anchor,{k:"msg",mid:mid})}
/* ---- 输入条 ---- */
function imPaintRp(){var w=$("imrpw");if(!w)return;var k=CH.cur,r=CH.rp&&imfm(k,CH.rp),e=CH.ed&&imfm(k,CH.ed);if(!r)CH.rp=null;if(!e)CH.ed=null;
 w.innerHTML=e?'<div class="glass cap imrp">'+IC.pen+"<span>"+t("chat.editing")+'</span><button data-imedx="1" aria-label="'+t("chat.cancelEdit")+'">'+IC.x+"</button></div>":
  r?'<div class="glass cap imrp">'+IC.reply+"<span>"+t("chat.from",{name:"<b>"+imesc(imsender(r))+"</b>"})+imesc(imkindw(r.kind,r.effect&&r.effect.name==="invisible"?t("chat.effect.preview.invisible"):r.kind==="text"?mdplain(r.text):r.kind==="card"?r.card.title:imtrText(r)))+'</span><button data-imrpx="1" aria-label="'+t("chat.cancelReply")+'">'+IC.x+"</button></div>":"";glassUp();iminh()}
function iminh(){var e=$("imin");if(!e)return;R.style.setProperty("--inh",(e.offsetHeight||(R.classList.contains("g-bot")&&R.classList.contains("g293")?parseFloat(getComputedStyle(R).getPropertyValue("--g-chat-d"))||54:0))+"px");   /* T-293：窄档底部是外壳的标签栏＋对话钮（输入条已收进对话面板），浮在底部的提示条、列表底留白按它的高度让位 */
 var root=$("chat");if(root&&root.classList.contains("cbc")&&!CB.chat&&e.offsetHeight)root.style.setProperty("--cbfoot",Math.ceil(root.getBoundingClientRect().bottom-e.getBoundingClientRect().top+10)+"px")}
function imPaintIn(){var el=$("imir"),v=imc(CH.cur);if(!el||!v)return;var Rc=CH.rec;
 if(!v.can.send){el.innerHTML='<div class="glass cap imbox ro"><span>'+t(v.type==="dm"&&v.peer&&v.peer.disabled?"chat.peerDisabled":v.type==="assistant"?"chat.agent.noAccess":"chat.cantSend")+"</span></div>";CH.rp=null;imPaintRp();glassUp();iminh();return}
 var vlr=!!(Rc&&Rc.k===CH.cur&&(Rc.ph==="hold"||Rc.ph==="app"||Rc.ph==="prev")),vlo=$("vlov");   /* b96: recorder = overlay #vlov over the untouched bar */
 if(el.classList.contains("cbrec")){el.innerHTML=vlr?vlMark(Rc):"";if(vlr&&el.classList.contains("cb-win-rec")){var wb=el.querySelector(".imbox");if(wb)wb.classList.remove("glass")}if(vlr)vlFx(el,Rc);if(vlr&&Rc.ph==="prev")VL.prevT=performance.now();if(vlr)imlvPaint(Rc);glassUp();return}
 if(vlr?!el.querySelector("#imta"):!(vlo&&el.contains(vlo)&&el.querySelector("#imta")))el.innerHTML=kitInputBar({placeholder:v.type==="notify"?t("chat.replyNotice"):v.type==="assistant"?t("chat.agent.placeholder",{name:imBotName()}):t("chat.placeholder"),editing:CH.ed,enter:S.set.chatenter});
 if(vlr)vlOv(el,Rc);else{vlo=$("vlov");if(vlo)vlo.remove();el.classList.remove("vlon")}
 var ta=$("imta");if(ta){ta.value=CH.ed?(imfm(CH.cur,CH.ed)||{}).text||"":CH.draft[CH.cur]||"";imgrow();dqdCaret(ta)}imbtn();imPaintRp();glassUp();iminh()}
function imgrow(){var ta=$("imta");if(!ta)return;ta.style.height="";if(ta.value&&ta.scrollHeight>ta.clientHeight)ta.style.height=Math.min(132,ta.scrollHeight)+"px";
 if(baBarOn()&&ta===document.activeElement&&ta.selectionStart===ta.value.length&&ta.selectionEnd===ta.value.length&&ta.scrollHeight>ta.clientHeight)ta.scrollTop=ta.scrollHeight;
 var was=imAtB();iminh();if(was)imBottom()}
function imbtn(){var b=$("imgo"),ta=$("imta");if(!b||!ta)return;var go=!!ta.value.trim()||!!CH.ed;if(b.dataset.go===String(go))return;b.dataset.go=go;b.classList.toggle("go",go);var fk=$("imfxk");if(fk)fk.hidden=!go||!!CH.ed;b.innerHTML=kitInputGlyph(go);b.setAttribute("aria-label",go?t("common.send"):t("chat.rec.holdToTalk"))}
function imsendText(){var ta=$("imta"),k=CH.cur,v=imc(k);if(!ta||!v)return;var tx=ta.value.replace(/\s+$/,"");
 if(CH.ed){var m=imfm(k,CH.ed);CH.ed=null;ta.value="";imbtn();imgrow();imPaintIn();if(!m||!tx.trim()||tx===m.text)return;var old=m.text;m.text=tx;impatch(k,m);
  API.chat.edit(v.id,m.id,tx).then(function(r){immerge(k,r.message);impatch(k,imfm(k,r.message.id))},function(e){m.text=old;impatch(k,m);toast(errText(e))});return}
 if(!tx.trim())return;ta.value="";CH.draft[k]="";imbtn();imgrow();immdhReset();DQD.src={b:"im:"+k,v:tx};imsend(k,{kind:"text",text:tx,effect:fxTake("text")});DQD.src=null;cbReportSay(tx)}
/* ---- 发送：乐观显示 → 排队按序发出（断线时排着，恢复后再发；重试用同一个 clientId） ---- */
var IMN=0;
function imsend(k,b,file){var v=imc(k);if(!v)return;var cid=imuuid().replace(/[^A-Za-z0-9_-]/g,""),rp=!b._ct&&CH.rp&&imfm(k,CH.rp),me=meU(),src=DQD.src;if(!b._ct)CH.rp=null;DQD.src=null;if(src&&(b.kind==="text"||b.attachments))dqdOut(cid,k,src.b,src.v);
 var m={id:"l:"+cid,_l:1,_n:++IMN,_st:"sending",clientId:cid,seq:null,conversationId:v.id,kind:b.kind,mine:true,sender:{type:"user",id:me&&me.id,displayName:me&&me.dn},text:b.text||null,createdAt:new Date().toISOString(),
  replyTo:rp?{id:rp.id,seq:rp.seq,kind:rp.kind,sender:rp.sender,snippet:rp.kind==="text"?mdplain(rp.text).slice(0,120):rp.kind==="card"?rp.card.title:imtrText(rp),recalled:false,available:true,preview:rp.effect&&rp.effect.name==="invisible"?{kind:"effect",name:"invisible"}:null}:null,
  file:b.file||null,attachments:b.attachments,voice:b.voice?{durationMs:b.voice.durationMs,waveform:b.voice.waveform,mime:b.voice.mime,url:b.voice.url,heard:true}:null,effect:b.effect||null,can:{},status:null,_b:{effect:b.effect||undefined,kind:b.kind,text:b.text||undefined,fileIds:b.fileIds,replyTo:rp?rp.id:undefined,voice:b.voice?{durationMs:b.voice.durationMs,waveform:b.voice.waveform}:undefined},_file:file||null,_k:k,_ct:b._ct,_cardDone:b._cardDone};
 imM(k).items.push(m);imsortM(imM(k).items);CH.out.push(m);imPaintRp();if(CH.cur===k)imPaintMsgs(true);imkick()}
/* ---- the service restarting (a new version going in: the proxy answers 502/503/504, or the connection drops for a few seconds) is not an error
   to show. Writes that the server de-duplicates (clientId) and reads are tried again after 1, 2, 4, 8 … s (at most 60 s apart) until they go
   through; meanwhile one quiet pill "The service is updating. Retrying automatically…" and nothing is cleared. The SSE "ready" (the server is
   back) or "online" wakes every waiting retry at once. Other errors (4xx, 500) are handled as before. ---- */
var SVC={n:0,el:null,w:[]};
function svcDown(e){return!!e&&(e.code==="network"||e.status===502||e.status===503||e.status===504)}
function svcWait(i){return Math.min(60000,1000*Math.pow(2,i))}
function svcPill(d){SVC.n=Math.max(0,SVC.n+d);var el=SVC.el;
 if(SVC.n){if(!el||!el.isConnected){el=SVC.el=document.createElement("div");el.className="glass cap toast svcup";el.setAttribute("role","status");el.textContent=t("err.svcBusy");($("app")||document.body).appendChild(el);try{glassUp()}catch(_){}}}
 else if(el){el.remove();SVC.el=null}}
/* sleep before the next try; svcWake() cuts every sleep short */
function svcSleep(ms,f){var o={f:f,t:0};o.t=setTimeout(function(){SVC.w=SVC.w.filter(function(x){return x!==o});f()},ms);SVC.w.push(o)}
function svcWake(){var L=SVC.w;SVC.w=[];L.forEach(function(o){clearTimeout(o.t);setTimeout(o.f,0)})}
addEventListener("online",svcWake);
/* run f() (a promise); while the service is down try again. quiet: no pill (read receipts, background reads) */
function svcRetry(f,quiet){var i=0,shown=false;
 return new Promise(function(res,rej){var end=function(cb){return function(x){if(shown){shown=false;svcPill(-1)}cb(x)}};
  var go=function(){f().then(end(res),function(e){if(!svcDown(e)){end(rej)(e);return}if(!quiet&&!shown){shown=true;svcPill(1)}svcSleep(svcWait(i++),go)})};go()})}
function imonline(){return navigator.onLine!==false}
function imkick(){if(CH.busyOut)return;var m=CH.out.filter(function(x){return x._st==="sending"||x._st==="queued"})[0];if(!m)return;
 if(!imonline()){CH.out.forEach(function(x){if(x._st==="sending"){x._st="queued";imrepaint(x)}});return}
 CH.busyOut=true;CH.activeOut=m;m._st="sending";imrepaint(m);var fin=function(){CH.busyOut=false;CH.activeOut=null;imkick();imsvc(false)};
 imdeliver(m).then(function(r){if(!CH.out.includes(m))return;var k=m._k;CH.out.splice(CH.out.indexOf(m),1);dqdPut("o:"+m.clientId,"");var nm=r.message;nm._so=m._so;
   if(nm.effect)fxMark(nm.id);var B=imM(k),i=B.items.indexOf(m);if(i>=0)B.items.splice(i,1);if(nm.voice&&m.voice&&m.voice.url&&!API.live)nm.voice.url=nm.voice.url||m.voice.url;immerge(m._k,nm);
   var v=imc(m._k);if(v){v.lastMessage=imsum(nm);v.hasMessages=true;v.lastSeq=Math.max(v.lastSeq||0,nm.seq);v.readSeq=Math.max(v.readSeq||0,nm.seq);imtop(m._k)}
   if(m._cardDone)m._cardDone(null);if(CH.cur===m._k)imPaintMsgs(imStk);imPaintRowsSoon();fin()},
  function(e){if(!CH.out.includes(m))return;if(svcDown(e)||e.status===0&&e.code!=="aborted"||m._unknownReceipt&&(e.status===408||e.status===429||e.status>=500)){m._st="queued";imrepaint(m);CH.busyOut=false;CH.activeOut=null;imsvc(true);return}   /* same clientId on every try: the server keeps one */
   if(m._cardDone&&!m._unknownReceipt){CH.out.splice(CH.out.indexOf(m),1);var B=imM(m._k);B.items=B.items.filter(function(x){return x!==m});if(CH.cur===m._k)imPaintMsgs();m._cardDone(e);fin();return}
   if(e.code==="aborted"){fin();return}m._st="failed";m._err=e;imrepaint(m);toast(errText(e));fin()})}
/* a message waiting for the service to come back: pill on, try again after 1, 2, 4 … s; off once nothing is waiting */
function imsvc(down){if(down){if(!CH.svcOn){CH.svcOn=1;CH.svcI=0;svcPill(1)}if(!CH.svcT){CH.svcT=1;svcSleep(svcWait(CH.svcI++),function(){CH.svcT=0;if(!CH.svcOn)return;CH.out.forEach(function(x){if(x._st==="queued"){x._st="sending";imrepaint(x)}});imkick()})}return}
 if(CH.svcOn&&!CH.out.some(function(x){return x._st==="queued"||x._st==="sending"})){CH.svcOn=0;CH.svcI=0;svcPill(-1)}}
function imrepaint(m){if(CH.cur===m._k)impatch(m._k,m)}
/* 先传附件拿 fileId 再发消息；虚拟单聊走 /dm/:userId（后端这时才建会话，事件 conversation.update 带 peerUserId 来了再换成真实会话） */
function imdeliver(m){var v=imc(m._k),peer=v&&(v.virtual||!v.id)?v.peerUserId:null,id=v&&v.id,b={};for(var x in m._b)if(m._b[x]!==undefined)b[x]=m._b[x];b.clientId=m.clientId;
 var up=m._file&&!m._fid?(function(){var U=API.chat.upload(id,m._file,m.kind,peer,function(f){m._prog=f;imupprog(m)});m._ab=U.abort;return U.p.then(function(r){m._fid=r.file.id;m._ab=null;return r})})():Promise.resolve();
 return up.then(function(){if(m._fid){if(b.fileIds)b.fileIds=b.fileIds.concat(m._fid);else b.fileId=m._fid}var v2=imc(m._k);if(v2&&v2.id){peer=null;id=v2.id}if(!id||!b.fileIds||!b.fileIds.length)return API.chat.send(id,b,peer);
   /* Only the original clientId can settle an ambiguous send. Read forward from
      the pre-send cursor before retrying, not just the most recent screenful. */
   async function reconcile(){var cursor=m._receiptAfter;
    while(true){var page=await API.chat.messages(id,{after:cursor,limit:50});if(!page||!Array.isArray(page.items))throw aerr(502,"bad_receipt");
     var found=page.items.find(function(row){return row.mine&&row.clientId===m.clientId});if(found)return {message:found};
     if(!page.hasMoreAfter)return null;var next=page.items.reduce(function(n,row){return Math.max(n,row.seq||0)},cursor);
     if(next<=cursor)throw aerr(502,"bad_receipt");cursor=next}}
   async function deliver(){if(m._unknownReceipt){var receipt=await reconcile();if(receipt)return receipt}
    if(m._cancelled)throw aerr(0,"aborted");if(m._receiptAfter==null)m._receiptAfter=v2&&v2.lastSeq||0;
    try{var result=await API.chat.send(id,b,peer);if(!result||!result.message||!result.message.id)throw aerr(502,"bad_receipt");m._unknownReceipt=false;return result}
    catch(e){m._unknownReceipt=svcDown(e)||e.status===0||e.status===408||e.status>=500;throw e}}
   return deliver()})}
function imupprog(m){if(!m._l)return 0;var el=document.querySelector('[data-mid="'+CSS.escape(m.id)+'"] .improg');if(el)el.style.setProperty("--p",m._prog||0);else if(m.kind==="file")imrepaint(m);return 0}
function imretry(cid){var m=CH.out.filter(function(x){return x.clientId===cid})[0];if(!m)return;m._st="sending";imrepaint(m);imkick()}
function imdrop(cid){var m=CH.out.filter(function(x){return x.clientId===cid})[0];if(!m)return;m._cancelled=true;dqdPut("o:"+cid,"");if(m._ab)m._ab();CH.out.splice(CH.out.indexOf(m),1);var B=imM(m._k),i=B.items.indexOf(m);if(i>=0)B.items.splice(i,1);if(CH.cur===m._k)imPaintMsgs();if(CH.activeOut===m){CH.busyOut=false;CH.activeOut=null}imkick();imsvc(false)}
/* 后端 Message → 列表行的 lastMessage 摘要 */
function imsum(m){return{id:m.id,seq:m.seq,kind:m.kind,senderType:m.sender.type,senderId:m.sender.id,senderName:m.sender.displayName,snippet:m.recalled?null:m.kind==="text"?mdplain(m.text).slice(0,120):m.kind==="card"?m.card&&m.card.title:m.kind==="voice"?imtrText(m):null,recalled:m.recalled,preview:m.effect&&m.effect.name==="invisible"&&!m.recalled?{kind:"effect",name:"invisible"}:null,createdAt:m.createdAt,system:m.kind==="system"&&m.system?m.system:undefined}}
/* 选了图片 / 文件：能用待发区的地方（PM、Supervisor 的输入条和对话页、工单窗口）先进待发区；其余会话一个文件一条消息；大小超过后端上限的先挡下 */
var IMGT=/^image\/(jpeg|png|gif|webp|heic|heif|avif)$/i;   /* 和后端聊天图片消息接受的格式一致（chat/service.mjs IMAGE_TYPES） */
document.addEventListener("error",function(e){var im=e.target;if(!im||im.tagName!=="IMG")return;var w=im.closest&&im.closest(".imim");if(!w||w.classList.contains("imfail"))return;w.classList.add("imfail");
 var s=document.createElement("span");s.className="imph";s.innerHTML=IC.img+'<button type="button" class="imretry" data-imretry="1">'+t("common.retry")+"</button>";w.appendChild(s)},true);
document.addEventListener("click",function(e){var b=e.target.closest&&e.target.closest("[data-imretry]");if(!b)return;e.preventDefault();e.stopPropagation();var w=b.closest(".imim"),im=w&&w.querySelector("img");if(!im)return;
 w.classList.remove("imfail");var p=b.closest(".imph");if(p)p.remove();var u=im.getAttribute("src");im.src=u+(u.indexOf("?")<0?"?":"&")+"r="+Date.now()},true);
function impick(files,kind){var bx=baDzBox();if(bx){baAdd(bx,files);return}   /* T-125: PM / Supervisor bar, its thread and the ticket window: into the tray, sent with the text on one Send */
 var k=CH.cur;if(!imc(k))return;var max=API.live&&CFG.chat&&CFG.chat.maxUploadBytes||30*1048576;
 [].forEach.call(files||[],function(f){var kd=IMGT.test(f.type||"")?"image":"file";if(f.size>max){toast(t("chat.tooLarge",{name:f.name,max:fsize(max)}));return}
  var url=URL.createObjectURL(f),fo={id:null,kind:kd,mime:f.type,filename:f.name,size:f.size,url:url,thumbnailUrl:kd==="image"?url:null,width:null,height:null};
  if(kd==="image"){var im=new Image();im.onload=function(){fo.width=im.naturalWidth;fo.height=im.naturalHeight};im.src=url}
  imsend(k,{kind:kd,file:fo},f)})}
/* ---- 播放：同一时间只播一条；按消息的 mime 用 canPlayType 判断；流式读取（Range）可以拖动；播完调 heard ---- */
function imac(){try{var A=new(window.AudioContext||window.webkitAudioContext)();if(A.state==="suspended")A.resume();return A}catch(_){return null}}
/* T-158: one mic stream + one level-meter AudioContext per recorded segment; both are released together (a context left running keeps the iOS audio session in record/call mode) */
function imrel(Rc){if(!Rc)return;if(Rc.st)Rc.st.getTracks().forEach(function(t0){t0.stop()});Rc.st=null;try{Rc.src&&Rc.src.disconnect()}catch(_){}try{Rc.an&&Rc.an.disconnect()}catch(_){}Rc.src=Rc.an=null;var A=Rc.ac;Rc.ac=null;try{A&&A.state!=="closed"&&A.close()}catch(_){}}
/* T-158: the mic is open only while a segment is being recorded. Lift / pause / leaving ends the segment (recorder stopped, mic and context released);
   "+" opens the mic again for a new segment. One segment is sent as recorded; several are decoded and joined into one WAV (16 kHz mono 16-bit; a lower rate only past ~4 min, to stay under the size cap).
   Rc.job resolves with the draft's audio so far; the preview and send wait for it. */
function imseg(Rc){var mr=Rc.mr,ch=Rc.ch,io={st:Rc.st,src:Rc.src,an:Rc.an,ac:Rc.ac};Rc.mr=Rc.st=Rc.src=Rc.an=Rc.ac=null;Rc.ch=[];
 var p=Rc.job=new Promise(function(ok,no){var done=function(){imrel(io);if(ch.length)Rc.segs.push(new Blob(ch,{type:Rc.mime}));if(Rc.segs.length>1)imjoin(Rc.segs,Rc.acc).then(ok,no);else ok(Rc.segs[0]||null)};
   if(mr&&mr.state!=="inactive"){mr.onstop=done;try{mr.stop()}catch(_){done()}}else done()});
 p.then(function(b){if(Rc.job!==p)return;Rc.url&&URL.revokeObjectURL(Rc.url);Rc.url=b?URL.createObjectURL(b):null;if(Rc.pm)Rc.pm.voice.url=Rc.url},noop)}
function imjoin(segs,sec){var C=window.OfflineAudioContext||window.webkitOfflineAudioContext,sr=Math.max(8000,Math.min(16000,Math.floor(Math.min(imrecMax().bytes,8388608)*.95/2/Math.max(1,sec)))),A=new C(1,1,sr);   /* voice files are capped at 8 MiB by the server */
 return Promise.all(segs.map(function(b){return b.arrayBuffer().then(function(x){return new Promise(function(ok,no){A.decodeAudioData(x,ok,no)})})})).then(function(B){
  var n=B.reduce(function(a,b){return a+b.length},0),ab=new ArrayBuffer(44+n*2),v=new DataView(ab),o=44,w=function(q,x){for(var i=0;i<x.length;i++)v.setUint8(q+i,x.charCodeAt(i))};
  w(0,"RIFF");v.setUint32(4,36+n*2,true);w(8,"WAVEfmt ");v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,sr,true);v.setUint32(28,sr*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);w(36,"data");v.setUint32(40,n*2,true);
  B.forEach(function(b){var c0=b.getChannelData(0),c1=b.numberOfChannels>1?b.getChannelData(1):null;for(var i=0;i<b.length;i++,o+=2){var x=c1?(c0[i]+c1[i])/2:c0[i];v.setInt16(o,Math.max(-1,Math.min(1,x))*32767,true)}});
  return new Blob([ab],{type:"audio/wav"})})}
/* open the mic for one segment (the first, or a continuation of the draft) */
function imrecMic(Rc){Rc.pend=true;
 navigator.mediaDevices.getUserMedia({audio:true}).then(function(st){if(CH.rec!==Rc||!Rc.pend){st.getTracks().forEach(function(t0){t0.stop()});return}Rc.st=st;var mt=imrecMime(),ch=Rc.ch=[];
  try{Rc.mr=mt?new MediaRecorder(st,{mimeType:mt}):new MediaRecorder(st)}catch(_){try{Rc.mr=new MediaRecorder(st)}catch(__){imrel(Rc);if(Rc.segs.length){imrecBack(Rc);toast(t("chat.rec.noMic"));return}Rc.real=false;if(API.live){imrecDrop(true);toast(t("chat.rec.noMic"));return}imrecGo(Rc);return}}
  Rc.mime=(Rc.mr.mimeType||mt||"audio/webm");
  Rc.mr.ondataavailable=function(ev){if(ev.data&&ev.data.size){ch.push(ev.data);Rc.bytes+=ev.data.size;if(Rc.on&&Rc.bytes>imrecMax().bytes*.92){Rc.full=true;imrecPause();toast(t("chat.rec.maxReached"))}}};Rc.mr.start(1000);
  var A=imac();if(A)try{Rc.ac=A;Rc.src=A.createMediaStreamSource(st);Rc.an=A.createAnalyser();Rc.an.fftSize=1024;Rc.src.connect(Rc.an);Rc.buf=new Uint8Array(Rc.an.fftSize)}catch(_){}
  if(Rc.ph==="hold"&&!CH.hold){if(Rc.segs.length)imrecBack(Rc);else imrecShort();return}imrecGo(Rc)},
 function(){if(CH.rec!==Rc)return;imsim();if(Rc.segs.length){imrecBack(Rc);return}Rc.real=false;if(API.live)imrecDrop(true);else imrecGo(Rc)})}
/* a continuation that did not start: back to the preview, the draft stays */
function imrecBack(Rc){try{if(Rc.mr&&Rc.mr.state!=="inactive")Rc.mr.stop()}catch(_){}Rc.mr=null;imrel(Rc);Rc.pend=false;Rc.on=false;Rc.ph="prev";imPaintIn()}
function implay(mid){var r=imfmAny(mid);if(!r)return;var m=r.m,Rc=CH.rec;
 if(mid==="recp"&&Rc&&Rc.real&&!m.voice.url&&Rc.job){Rc.job.then(function(){if(CH.rec===Rc&&Rc.pm===m&&m.voice.url)implay(mid)},noop);return}
 if(CH.pl&&CH.pl.mid===mid){if(CH.pl.paused){CH.pl.paused=false;imstart2()}else impause();return}
 if(CH.pl)imstop();if((m._p||0)>=imvd(m)-.05)m._p=0;
 if(mid!=="recp"&&!m.mine&&m.voice&&!m.voice.heard&&!m._l){m.voice.heard=true;var dot=document.querySelector('[data-mid="'+CSS.escape(mid)+'"] .imnew');if(dot)dot.remove();var v=imc(r.k);if(v&&v.id)API.chat.heard(v.id,m.id).then(null,noop)}
 CH.pl={mid:mid,k:r.k,paused:false};imstart2()}
function imstart2(){var P=CH.pl,r=imfmAny(P.mid);if(!r){CH.pl=null;return}var m=r.m;P.at=performance.now();P.from=m._p||0;
 if(!P.a){P.a=new Audio();P.a.preload="auto";P.a.src=m.voice.url;P.a.onerror=function(){if(CH.pl===P){toast(t("chat.cantPlay"));imstop()}}}
 try{if(P.from>0)P.a.currentTime=P.from}catch(_){}var pr=P.a.play();pr&&pr.catch(function(){});
 imupd(m);cancelAnimationFrame(CH.raf);CH.raf=requestAnimationFrame(imtick)}
function imtick(){var P=CH.pl;if(!P||P.paused)return;var r=imfmAny(P.mid);if(!r){imstop();return}var m=r.m,d=imvd(m),ct=P.a.currentTime||0;
 m._p=Math.max(ct,0);if(P.a.ended||m._p>=d+.4&&d>0){imdone();return}imupd(m);CH.raf=requestAnimationFrame(imtick)}
function impause(){var P=CH.pl;if(!P)return;P.paused=true;if(P.a)P.a.pause();cancelAnimationFrame(CH.raf);var r=imfmAny(P.mid);if(r)imupd(r.m)}
function imstop(){var P=CH.pl;if(!P)return;CH.pl=null;if(P.a){P.a.pause()}cancelAnimationFrame(CH.raf);var r=imfmAny(P.mid);if(r)imupd(r.m)}
function imdone(){var P=CH.pl,r=imfmAny(P.mid);CH.pl=null;if(P.a)P.a.pause();if(!r)return;r.m._p=0;imupd(r.m);
 if(P.mid==="recp"||!S.set.chatauto)return;var M=imM(r.k).items,i=M.indexOf(r.m);for(var j=i+1;j<M.length;j++){var n=M[j];if(n.kind==="voice"&&!n.mine&&n.voice&&!n.voice.heard&&imcanplay(n)){setTimeout(function(){if(!CH.pl&&imfm(r.k,n.id)){var row=document.querySelector('[data-mid="'+CSS.escape(n.id)+'"]'),sc=imms();if(row&&sc&&(row.offsetTop+row.offsetHeight>sc.scrollTop+sc.clientHeight||row.offsetTop<sc.scrollTop))sc.scrollTo({top:row.offsetTop-sc.clientHeight/2,behavior:"smooth"});implay(n.id)}},350);return}}}
function imupd(m){var id=CH.rec&&m===CH.rec.pm?"recp":m.id,el=document.querySelector('[data-imw="'+(window.CSS?CSS.escape(id):id)+'"]');if(!el)return;var k=Math.round(improg(m)*el.children.length);
 [].forEach.call(el.children,function(b,j){b.classList.toggle("on",j<k)});var row=el.parentNode,d=row.querySelector(".imdur");if(d)d.textContent=fmt(imleft(m));
 var pb=row.querySelector(".impl"),p=implaying(m);if(pb&&pb.dataset.s!==String(p)){pb.dataset.s=p;pb.innerHTML=p?IC.pause:IC.play;pb.setAttribute("aria-label",p?t("common.pause"):t("common.play"))}}
function imseek(id,f){var r=imfmAny(id);if(!r)return;var m=r.m,P=CH.pl;m._p=Math.max(0,Math.min(.999,f))*imvd(m);
 if(P&&P.mid===id){if(P.a)try{P.a.currentTime=m._p}catch(_){}}imupd(m)}
/* 转文字：已有转写就展开 / 收起；没有就调接口（转写所有成员共用一份）；stt_unavailable 时提示并把菜单项置灰 */
function imtx(mid){var k=CH.cur,m=imfm(k,mid);if(!m)return;m._so=!imsttOpen(m);impatch(k,m)}
function imtxr(mid){var k=CH.cur,v=imc(k),m=imfm(k,mid);if(!m||!v||m._txb)return;m._txb=1;m._so=true;m._trq=1;
 API.chat.retx(v.id,m.id).then(function(r){m._txb=0;var x=imfm(k,mid)||m,cur=x.transcript&&x.transcript.state;if(r&&r.transcript&&cur!=="done"){   /* SSE 的 done 可能先于这个响应到：不要用响应里的 pending 盖回去 */x.transcript=r.transcript;if(x.can)x.can.transcribe=r.transcript.state==="none"||r.transcript.state==="failed"||r.transcript.state==="skipped"}impatch(k,x)},
  function(e){m._txb=0;if(e.code==="stt_unavailable"){CH.sttOff=true;toast(t("chat.sttOff"));if(CH.cur===k)imPaintMsgs()}else toast(e.code==="rate_limited"?t("chat.voice.transcript.rateLimited"):errText(e))})}
var kitInputLockOpen={{I:lock-open}};
/*{{KIT_INPUT_JS}}*/
/*{{KIT_VOICE_JS}}*/
/*{{KIT_INPUT_PREVIEW_JS}}*/
/* ---- 新建 Agent 会话：直接进入空会话（首条文字之后后端自动起标题，之后可以在资料页改名） ---- */
function imnewAgent(){if(!imCanNew())return;var b=$("imn");if(b)b.disabled=true;
 API.chat.create({type:"assistant"}).then(function(r){if(b)b.disabled=false;var k=imput(r.conversation);imtop(k);imPaintRows();imopen(k);setTimeout(function(){var ta=$("imta");ta&&ta.focus({preventScroll:true})},80);if(CH.me)CH.me.assistant.conversations++},
  function(e){if(b)b.disabled=false;toast(e.code==="assistant_limit"?t("chat.agent.limit",{n:imAsst().maxConversations||50}):errText(e))})}
/* ---- 资料页（点对话顶部的头像 / 名字）：单聊＝对方资料、共同的群、静音、添加人（建新群）；群＝改名、成员、加人、移人、退出、静音；Agent＝改名、助手在线状态、删除；通知＝静音 ---- */
var IP={k:null,prof:null,full:null,busy:false,pick:null,title:null};
function improfile(){var k=CH.cur,v=imc(k);if(!v)return;IP.k=k;IP.prof=null;IP.full=null;IP.title=null;OV.f=improfDraw;improfDraw();
 if(v.type==="dm")API.chat.profile(v.peerUserId).then(function(r){if(IP.k===k){IP.prof=r;if($("improf"))improfDraw()}},function(e){toast(errText(e))});
 if(v.id&&v.type==="group")API.chat.get(v.id).then(function(r){if(IP.k===k){IP.full=r.conversation;imput(r.conversation,true);if($("improf"))improfDraw()}},noop);
 if(v.type==="assistant")imcaps().then(function(){if(IP.k===k&&$("improf"))improfDraw()})}
function sesCan(v){var A0=imAsst();return!!(v&&v.id)&&!!(A0.mode==="channel"?A0.online:A0.available)}
function sesIconSec(v){if(!v.id)return"";var cur=v.icon&&SIC[v.icon.name]?v.icon.name:"",col=sesCol(v),tx=sesTxt(v.title);
 var h='<div class="gt">'+t("chat.sessionMeta.icon")+'</div><div class="grp sesic"><div class="sesg" role="group" aria-label="'+t("chat.sessionMeta.icon")+'">'+
  '<button type="button" class="sesb gen" data-sesgen="icon" aria-label="'+t("chat.sessionMeta.chooseIcon")+'" title="'+t("chat.sessionMeta.chooseIcon")+'"'+(sesCan(v)?"":" disabled")+">"+(IP.gen&&IP.gen.icon?SPIN:IC.spark)+"</button>"+
  '<button type="button" class="sesb tx'+(cur?"":" on")+'" data-sesic="" aria-pressed="'+!cur+'" aria-label="'+t("chat.sessionMeta.clearIcon")+'"><b>'+imesc(tx||"Aa")+"</b></button>"+
  SESN.map(function(n){return'<button type="button" class="sesb'+(n===cur?" on":"")+'" data-sesic="'+n+'" aria-pressed="'+(n===cur)+'" aria-label="'+n+'"'+(n===cur?' style="background:'+SESC[col]+';color:#fff"':"")+">"+SIC[n]+"</button>"}).join("")+"</div>";
 if(cur)h+='<div class="sescols" role="group" aria-label="'+t("chat.sessionMeta.color")+'">'+SESK.map(function(c){return'<button type="button" class="sesc'+(c===col?" on":"")+'" data-sescol="'+c+'" aria-pressed="'+(c===col)+'" aria-label="'+c+'" style="background:'+SESC[c]+'"></button>'}).join("")+"</div>";
 h+="</div>";if(!sesCan(v))h+='<div class="gn">'+t("chat.sessionMeta.offline")+"</div>";return h}
function sesHead(k){if(CH.cur!==k)return;var a=document.querySelector("#imhd .imav"),v=imc(k);if(a&&v){var d=document.createElement("div");d.innerHTML=imav(v);if(d.firstChild)a.replaceWith(d.firstChild)}var b=document.querySelector("#imhd b");if(b&&v)b.textContent=imname(v)}
function sesEdit(k){var v=imc(k);if(!v)return;IP.k=k;IP.prof=null;IP.full=null;IP.title=null;IP.gen={};OV.f=improfDraw;improfDraw()}
document.addEventListener("click",function(e){var b=e.target.closest&&e.target.closest("[data-sesic],[data-sescol],[data-sesgen]");if(!b||!$("improf"))return;var v=imc(IP.k);if(!v||!v.id)return;e.preventDefault();e.stopPropagation();
 if(b.dataset.sesgen){var f=b.dataset.sesgen;if(b.disabled||IP.gen&&IP.gen[f])return;IP.gen=IP.gen||{};IP.gen[f]=1;improfDraw();var k0=IP.k;
  API.chat.suggest(v.id,[f]).then(function(){setTimeout(function(){if(IP.k===k0&&IP.gen&&IP.gen[f]){IP.gen={};if($("improf"))improfDraw();toast(t("chat.sessionMeta.timeout"))}},33000)},function(er){IP.gen={};if($("improf"))improfDraw();toast(er&&er.code==="assistant_offline"?t("chat.sessionMeta.offline"):errText(er))});return}
 var ic=b.dataset.sescol?(v.icon?{name:v.icon.name,color:b.dataset.sescol}:null):b.dataset.sesic?{name:b.dataset.sesic,color:v.icon&&SESC[v.icon.color]?v.icon.color:sesCol(v)}:null;if(b.dataset.sescol&&!ic)return;
 API.chat.seticon(v.id,ic).then(function(r){imput(r.conversation,true);imPaintRows();sesHead(IP.k);if($("improf"))improfDraw()},function(er){toast(errText(er))})},true);
/* 长按助手会话行 → 编辑页（520ms；移动超过 8 或松手就取消；之后那一下 click 不算） */
(function(){var T=0,K=null,x0=0,y0=0,off=function(e){if(e&&e.type==="pointermove"&&Math.abs(e.clientX-x0)<8&&Math.abs(e.clientY-y0)<8)return;K=null;clearTimeout(T)};
 document.addEventListener("pointerdown",function(e){off();if(e.button>0)return;var r=e.target.closest&&e.target.closest("#iml .imr[data-cv]");if(!r||R.classList.contains("sel"))return;var v=imc(r.dataset.cv);if(!v||v.type!=="assistant"||!v.id)return;K=r.dataset.cv;x0=e.clientX;y0=e.clientY;
  T=setTimeout(function(){var k=K;K=null;if(!k)return;CH.lpEat=Date.now();sesEdit(k)},520)},true);
 ["pointermove","pointerup","pointercancel"].forEach(function(n){document.addEventListener(n,off,true)});document.addEventListener("scroll",function(){off()},true);
 document.addEventListener("click",function(e){if(CH.lpEat&&Date.now()-CH.lpEat<700&&e.target.closest&&e.target.closest("#iml .imr")){e.preventDefault();e.stopPropagation()}},true)})();
function imsw(a,on,lab){return'<div class="li">'+lab+'<button class="sw" role="switch" '+a+' aria-checked="'+!!on+'" aria-label="'+imesc(lab)+'"></button></div>'}
function improfDraw(){var v=imc(IP.k);if(!v){shut();return}var h="",P=IP.prof,F=IP.full||v,kind;
 if(v.type==="dm"){var u=P?P.user:v.peer;kind="@"+imesc(u&&u.username||"");
  h+='<div class="imdh">'+imuav(u)+"<b>"+imesc(imuname(u))+"</b><small>"+kind+'</small><div class="bds">'+(P?'<span class="sxbd'+(P.user.isAdmin?" ad":"")+'">'+t(P.user.isAdmin?"admin.role.admin":"admin.role.member")+"</span>":"")+(u&&u.disabled?'<span class="sxbd off">'+t("chat.disabled")+"</span>":"")+"</div></div>";
  var g1=(u&&u.username&&!u.disabled?'<button class="li sxb" data-uhome="'+imesc(String(u.id||u.username))+'">'+IC.user2+"<span>"+t("user.viewHome")+"</span></button>":"")+(u&&!u.disabled?'<button class="li sxb" data-improf="addp">'+IC.plus+"<span>"+t("chat.prof.addPeople")+"</span></button>":"");
  if(g1)h+='<div class="grp">'+g1+"</div>"+(u&&!u.disabled?'<div class="gn">'+t("chat.prof.addPeopleNote")+"</div>":"");
  if(P&&P.commonGroups.length)h+='<div class="gt">'+t("chat.prof.common")+'</div><div class="grp">'+P.commonGroups.map(function(g){return'<button class="li" data-improf="grp" data-id="'+imesc(g.id)+'"><span class="imdm"><i class="imav gp">'+IC.users+"</i>"+imesc(g.title||t("chat.kind.groupName"))+"</span><small>"+t("chat.kind.group",{n:g.memberCount})+"</small></button>"}).join("")+"</div>";
  h+=llProfRow(v);
  if(v.id)h+='<div class="gt">'+t("chat.alerts")+'</div><div class="grp">'+imsw('data-immu="1"',v.muted,t("chat.mute"))+"</div>"}
 else if(v.type==="group"){var ms=(F.members||[]);
  h+='<div class="imdh">'+imav(v)+"<b>"+imesc(imname(v))+"</b><small>"+t("chat.kind.group",{n:F.memberCount||ms.length})+"</small></div>";
  h+='<div class="gt">'+t("chat.prof.groupName")+'</div><div class="grp"><label class="li sxin"><input id="imtitle" maxlength="64" placeholder="'+t("chat.prof.groupNamePh")+'" value="'+imesc(IP.title!=null?IP.title:v.title||"")+'"></label></div>';
  h+=llProfRow(v);
  h+='<div class="gt">'+t("chat.members")+'</div><div class="grp">'+ms.map(function(u){var me=imMine(u.id);return'<div class="li"><span class="imdm">'+imuav(u)+imesc(imuname(u))+(u.disabled?' <span class="sxbd off">'+t("chat.disabled")+"</span>":"")+"</span>"+(me?"<small>"+t("chat.you")+"</small>":v.can.removeMembers?'<button class="lnk red" data-improf="kick" data-id="'+imesc(u.id)+'">'+t("chat.prof.remove")+"</button>":"")+"</div>"}).join("")+
   (v.can.addMembers?'<button class="li sxb" data-improf="addm">'+IC.plus+"<span>"+t("chat.prof.addMembers")+"</span></button>":"")+"</div>";
  h+='<div class="gt">'+t("chat.alerts")+'</div><div class="grp">'+imsw('data-immu="1"',v.muted,t("chat.mute"))+"</div>";
  if(v.can.leave)h+='<div class="grp"><button class="li sxb red" data-improf="leave"><span>'+t("chat.prof.leave")+"</span></button></div>"}
 else if(v.type==="assistant"){var A0=imAsst();
  h+='<div class="imdh">'+imav(v)+"<b>"+imesc(imname(v))+"</b><small>"+imesc(imBotName())+"</small>"+(asstIntro()?'<p class="imintro">'+imesc(asstIntro())+"</p>":"")+"</div>";
  h+='<div class="gt">'+t("chat.prof.title")+'</div><div class="grp"><label class="li sxin sesti"><input id="imtitle" maxlength="64" placeholder="'+t("chat.agent.untitled")+'" value="'+imesc(IP.title!=null?IP.title:v.title||"")+'"><button type="button" class="sesgen" data-sesgen="title" aria-label="'+t("chat.sessionMeta.generateTitle")+'" title="'+t("chat.sessionMeta.generateTitle")+'"'+(sesCan(v)?"":" disabled")+">"+(IP.gen&&IP.gen.title?SPIN:IC.spark)+"</button></label></div>";h+=sesIconSec(v);
  h+='<div class="grp"><div class="li">'+t("chat.prof.status")+"<small>"+(A0.mode==="channel"?'<span class="sxbd '+(A0.online?"ok":"off")+'">'+t(A0.online?"chat.agent.online":"chat.agent.offlineShort")+"</span>":'<span class="sxbd'+(A0.available?" ok":" off")+'">'+t(A0.available?"chat.agent.online":"chat.agent.unavailable")+"</span>")+"</small></div></div>";
  if(A0.mode==="channel"&&!A0.online)h+='<div class="gn">'+t("chat.agent.offline")+"</div>";
  h+='<div class="gt">'+t("chat.alerts")+'</div><div class="grp">'+imsw('data-immu="1"',v.muted,t("chat.mute"))+"</div>";
  h+='<div class="grp"><button class="li sxb red" data-improf="del"><span>'+t("chat.agent.delete")+'</span></button></div><div class="gn">'+t("chat.agent.deleteNote")+"</div>"}
 else{h+='<div class="imdh">'+imav(v)+"<b>"+imesc(imname(v))+"</b><small>"+t("chat.kind.notice")+'</small></div><div class="gt">'+t("chat.alerts")+'</div><div class="grp">'+imsw('data-immu="1"',v.muted,t("chat.set.muteNotice"))+'</div><div class="gn">'+t("chat.set.notifNote")+"</div>"}
 var ph=imM(IP.k).items.filter(function(m){return m.kind==="image"&&m.file&&!m._l});
 if(ph.length)h+='<div class="gt">'+t("chat.photos")+'</div><div class="imdg">'+ph.slice(-16).map(function(m){var f=m.file;return'<i class="'+(f.cls||"")+'" data-imimg="'+imesc(m.id)+'" role="button" aria-label="'+t("chat.photo")+'">'+(f.thumbnailUrl||f.url?'<img src="'+imesc(f.thumbnailUrl||f.url)+'" alt="" loading="lazy">':"")+"</i>"}).join("")+"</div>";
 var cur=$("improf");if(cur&&cur.dataset.h===String(imhash(h))&&cur.dataset.k===IP.k)return;   /* 内容没变就不重画（免得点到正被换掉的按钮） */
 var ti=$("imtitle"),foc=ti&&document.activeElement===ti;
 ov('<div class="sheetwrap" data-shut="1"><section class="glass sheet" id="improf" data-h="'+imhash(h)+'" data-k="'+imesc(IP.k)+'" role="dialog" aria-modal="true" aria-label="'+t("chat.details")+'"><header><b>'+t("chat.detailsShort")+'</b><button data-improfok="1">'+t("common.done")+"</button></header>"+h+"</section></div>");if(foc&&$("imtitle"))$("imtitle").focus()}
/* 资料页里的改名：点「完成」或离开输入框时存 */
function imtitleSave(){var i=$("imtitle"),v=imc(IP.k);if(!i||!v||!v.id)return;var nv=i.value.trim();IP.title=nv;if(nv===(v.title||""))return;
 API.chat.rename(v.id,nv).then(function(r){imput(r.conversation,true);IP.title=null;imPaintRows();var hd=document.querySelector("#imhd b");if(hd&&CH.cur===IP.k)hd.textContent=imname(imc(IP.k));toast(t("chat.prof.renamed"))},function(e){toast(errText(e))})}
/* 选成员（DM 的「添加人」= 与对方＋所选的人建新群；群的「加人」） */
function impicker(mode){var v=imc(IP.k);if(!v)return;IP.pick={mode:mode,sel:{},items:null};imPickDraw();
 API.chat.contacts().then(function(r){if(!IP.pick)return;var ex={};(mode==="dm"?[v.peer]:(IP.full||v).members||[]).forEach(function(u){if(u)ex[u.id]=1});IP.pick.items=(r.items||[]).filter(function(u){return!ex[u.id]&&!u.disabled});imPickDraw()},function(e){toast(errText(e))})}
function imPickDraw(){var P=IP.pick;if(!P)return;OV.f=imPickDraw;var n=Object.keys(P.sel).length;
 ov('<div class="sheetwrap" data-shut="1"><section class="glass sheet" role="dialog" aria-modal="true" aria-label="'+t("chat.prof.pick")+'"><header><button data-impickx="1" style="color:inherit">'+t("common.cancel")+"</button><b>"+t(P.mode==="dm"?"chat.prof.addPeople":"chat.prof.addMembers")+'</b><button data-impickok="1"'+(n&&!IP.busy?"":" disabled")+">"+t(P.mode==="dm"?"chat.prof.createGroup":"common.add")+"</button></header>"+
  '<div class="gt">'+t(P.mode==="dm"?"chat.prof.pickDm":"chat.prof.pick")+'</div><div class="grp">'+(P.items?P.items.length?P.items.map(function(u){var on=!!P.sel[u.id];return'<button class="li impk" data-impk="'+imesc(u.id)+'" aria-pressed="'+on+'">'+imuav(u)+'<span class="sxt">'+imesc(imuname(u))+'</span><span class="imck2">'+IC.chk+"</span></button>"}).join(""):'<div class="li">'+t("chat.prof.nobody")+"</div>":'<div class="li">'+t("common.loading")+"</div>")+"</div></section></div>")}
function imPickOk(){var P=IP.pick,v=imc(IP.k);if(!P||!v||IP.busy)return;var ids=Object.keys(P.sel).map(function(x){var u=(P.items||[]).filter(function(z){return String(z.id)===x})[0];return u?u.id:x});if(!ids.length)return;IP.busy=true;imPickDraw();
 if(P.mode==="dm")API.chat.create({type:"group",userIds:[v.peerUserId].concat(ids)}).then(function(r){IP.busy=false;IP.pick=null;shut();var k=imput(r.conversation);imtop(k);imPaintRows();imopen(k);toast(t("chat.prof.groupMade"))},function(e){IP.busy=false;imPickDraw();toast(errText(e))});
 else API.chat.addMembers(v.id,ids).then(function(r){IP.busy=false;IP.pick=null;IP.full=r.conversation;imput(r.conversation,true);improfDraw();toast(t("chat.prof.added"))},function(e){IP.busy=false;imPickDraw();toast(errText(e))})}
/* 删除：Agent 会话是真删（二次确认并说明）；单聊是「对自己清空并隐藏消息」（行本身常驻）；群是对自己删除；通知会话不能删 */
function imdel(keys,after){var L=keys.map(imc).filter(function(v){return v&&v.id&&v.type!=="notify"});if(!L.length){toast(t("chat.delNone"));return}
 var ag=L.filter(function(v){return v.type==="assistant"}).length,dm=L.filter(function(v){return v.type==="dm"}).length,txt=[];
 if(ag)txt.push(t("chat.delAgentNote"));if(dm)txt.push(t("chat.delDmNote"));if(L.length-ag-dm)txt.push(t("chat.delGroupNote"));
 (($("sx")||$("improf"))?ask2:ask)(L.length>1?t("chat.delMany"):ag?t("chat.agent.deleteQ"):dm?t("chat.clearQ"):t("chat.delOne"),txt.join(" "),t(ag&&L.length===1?"common.delete":dm&&L.length===1?"chat.clear":"common.delete"),function(){
  var ids=L.map(function(v){return v.id}),p=ids.length>1?API.chat.batch(ids,"delete"):API.chat.remove(ids[0]);
  p.then(function(){L.forEach(function(v){var k=ck(v);if(v.type==="dm"){v.hasMessages=false;v.lastMessage=null;v.unread=false;delete CH.ms[k];var s=CH.sec.people.keys,i=s.indexOf(k);if(i>=0){s.splice(i,1);s.push(k)}}else{imunkey(k);delete CH.cv[k];delete CH.ms[k]}
     if(k===CH.cur&&v.type!=="dm"){CH.cur=null;R.classList.remove("chth")}if(v.type==="assistant"&&CH.me)CH.me.assistant.conversations=Math.max(0,CH.me.assistant.conversations-1)});
   if($("improf"))shut();after&&after();draw(true);toast(t(dm&&L.length===1?"chat.cleared":"common.deleted"))},function(e){toast(errText(e))})})}
function immute(k,v0){var v=imc(k);if(!v||!v.id)return;var nv=v0==null?!v.muted:v0;v.muted=nv;imPaintRows();
 var p=v.type==="notify"?(S.set.chatnmute=nv,API.live?API.settings.put({"chat.notify_mute":nv}):(DCS.set["chat.notify_mute"]=nv,Promise.resolve())):API.chat.mute(v.id,nv);
 p.then(function(){toast(nv?t("chat.toast.muted"):t("chat.toast.unmuted"))},function(e){v.muted=!nv;imPaintRows();toast(errText(e))})}
function imimgs(mid){var k=CH.cur,M=imM(k).items.concat(cfLmExtra(k)).filter(function(m){return m.kind==="image"&&m.file&&!m._l}),i=-1;M.forEach(function(m,j){if(m.id===mid)i=j});
 var IM=M.map(function(m){var f=m.file;return{url:f.url,filename:f.filename,size:f.size,type:f.mime,width:f.width,height:f.height,cls:f.url?null:f.cls}});
 if(i<0)return;PV.src={items:IM,ar:function(n){return IM[n].width&&IM[n].height?IM[n].width/IM[n].height:4/3}};OV.after=null;viewer(i,IM.map(function(_,j){return j}))}
function imselbar(){var n=Object.keys(S.sel).length;[].forEach.call($("selbar").querySelectorAll("button"),function(b){b.disabled=!n});imHead()}
/* 通知卡片的按钮：站内路径用前端路由（换地址后按地址打开），https 新窗口打开 */
function imcard(mid){var m=imfm(CH.cur,mid);if(!m||!m.card||!m.card.action)return;var u=m.card.action.url||"";
 if(/^https:\/\//i.test(u)){if(!dqOpenLink(u))window.open(u,"_blank","noopener");return}if(/^\/glasses(\/|$)/.test(u)){if(!dqOpenLink(location.origin+u))window.open(location.origin+u,"_blank");return}if(!/^\/(?!\/)/.test(u))return;
 if(!API.live){toast(t("chat.openCard",{x:m.card.title}));return}try{history.pushState(null,"",u)}catch(_){}rapply(rread());draw();rsync()}
/* ---- 点击 ---- */
function imclick(e,b){var tg=e.target,d=b?b.dataset:{};
 if(CH.lpd&&CH.lpd.up){var lu=Date.now()-CH.lpd.up;CH.lpd=null;if(lu<1000&&tg.closest("#chat"))return 1}
 if(CH.eat&&Date.now()-CH.eat<700&&tg.closest("#chat")){CH.eat=0;return 1}CH.eat=0;
 if(b&&d.act&&b.closest("#selbar")){var ids=Object.keys(S.sel).filter(function(k){var v=imc(k);return v&&v.id});if(!ids.length)return 1;var rid=ids.map(function(k){return imc(k).id});
  if(d.act==="read"){API.chat.batch(rid,"read").then(function(){ids.forEach(function(k){var v=imc(k);if(v){imClearUnread(v);v.readSeq=v.lastSeq}});selmode(false);imunread();toast(t("chat.toast.read"))},function(e2){toast(errText(e2))})}
  else if(d.act==="mute"){var all=ids.every(function(k){return imc(k).muted});API.chat.batch(rid,all?"unmute":"mute").then(function(){ids.forEach(function(k){imc(k).muted=!all});selmode(false);toast(all?t("chat.toast.unmuted"):t("chat.toast.muted"))},function(e2){toast(errText(e2))})}
  else imdel(ids,function(){R.classList.remove("sel");S.sel={}});return 1}
 if(b&&d.imsw){var rw=b.closest(".imr"),k0=rw.dataset.cv;CH.sw=null;rw.classList.remove("op");rw.querySelector(".imrc").style.transform="";if(d.imsw==="mu")immute(k0);else imdel([k0]);return 1}
 if(b&&d.imflt!=null){var nf=+d.imflt;chmenu();if(nf!==CH.flt){CH.flt=nf;imreload();imPaintRows()}imHead();return 1}
 if(b&&d.impush){pushAsk(function(){imPaintRows();if($("sx"))sxdraw(0)});return 1}      /* 直接在这一下点击里申请权限 */
 if(b&&d.impushx){try{localStorage.setItem("dq-push-banner","0")}catch(_){}imPaintRows();return 1}
 if(b&&d.imretry){immore(d.imretry);CH.sec[d.imretry].err=null;imload(d.imretry,false);return 1}
 if(b&&d.imadd){chmenu();var fi=$("imfile");if(fi){fi.accept=d.imadd==="image"?"image/*,video/*":"";fi.dataset.kind=d.imadd;fi.multiple=true;imPickOpen(fi)}return 1}
 if(b&&d.imm){var mid=$("chm").dataset.mid,k=CH.cur,m=imfm(k,mid),v=imc(k);chmenu();if(!m||!v)return 1;if(b.getAttribute("aria-disabled")==="true"){toast(t("chat.sttOff"));return 1}
  if(d.imm==="rp"){CH.rp=m.id;CH.ed=null;imPaintIn();var ta=$("imta");ta&&ta.focus({preventScroll:true})}
  else if(d.imm==="cp"){var tx=m.kind==="voice"?(imtrText(m)||""):m.kind==="card"?m.card.title+"\n"+m.card.body:m.kind==="file"?m.file.filename:m.text||"";try{navigator.clipboard.writeText(tx).catch(function(){})}catch(_){}toast(t("common.copied"))}
  else if(d.imm==="tx")imtx(m.id);
  else if(d.imm==="ed"){CH.ed=m.id;CH.rp=null;imPaintIn();var ta2=$("imta");if(ta2){ta2.focus({preventScroll:true});ta2.setSelectionRange(ta2.value.length,ta2.value.length)}}
  else if(d.imm==="rc")API.chat.del(v.id,m.id,true).then(function(){m.recalled=true;m.text=null;m.file=null;impatch(k,m);imPaintRowsSoon()},function(e2){toast(errText(e2))});
  else if(d.imm==="retry")imretry(m.clientId);else if(d.imm==="drop")imdrop(m.clientId);
  else ask(t("chat.delMsg"),t("chat.delMsgNote"),t("common.delete"),function(){API.chat.del(v.id,m.id,false).then(function(){imhide(k,m.id);toast(t("common.deleted"))},function(e2){toast(errText(e2))})});return 1}
 if(b&&d.impk){var P=IP.pick;if(P){if(P.sel[d.impk])delete P.sel[d.impk];else P.sel[d.impk]=1;imPickDraw()}return 1}
 if(b&&d.impickok){imPickOk();return 1}
 if(b&&d.impickx){IP.pick=null;improfDraw();return 1}
 if(b&&d.improfok){imtitleSave();shut();return 1}
 if(b&&d.immu){var vk=imc(IP.k);if(vk){immute(IP.k);b.setAttribute("aria-checked",String(vk.muted))}return 1}
 if(b&&d.improf){var a=d.improf;if(a==="addp")impicker("dm");else if(a==="addm")impicker("group");else if(a==="del")imdel([IP.k]);
  else if(a==="grp"){shut();imensure(d.id).then(function(){imopen(d.id)},function(e2){toast(errText(e2))})}
  else if(a==="leave"){var vl=imc(IP.k);ask2(t("chat.prof.leaveQ"),t("chat.prof.leaveNote"),t("chat.prof.leave"),function(){API.chat.leave(vl.id).then(function(){shut();imunkey(IP.k);delete CH.cv[IP.k];if(CH.cur===IP.k)CH.cur=null;R.classList.remove("chth");draw(true);toast(t("chat.prof.left"))},function(e2){toast(errText(e2))})})}
  else if(a==="kick"){var vk2=imc(IP.k),uid=d.id;API.chat.removeMember(vk2.id,uid).then(function(){return API.chat.get(vk2.id)}).then(function(r){IP.full=r.conversation;imput(r.conversation,true);improfDraw();toast(t("chat.prof.removed"))},function(e2){toast(errText(e2))})}
  return 1}
 if(b&&d.imretry2){imretry(d.imretry2);return 1}
 if(b&&d.imgoto!=null){if(d.imgone)toast(t(d.imgoto?"chat.quoteGone":"chat.quoteDeleted"));else if(d.imgoto||d.imseq)imgoto(d.imgoto,+d.imseq||0);return 1}
 var im=tg.closest("[data-imimg]");if(im){if(tg.closest("#ov"))shut();imimgs(im.dataset.imimg);return 1}
 if(!tg.closest("#chat"))return 0;
 if(CH.fnd&&!CH.q&&!tg.closest("#imfind")&&!(b&&b.id==="imfbtn"))imsearch(false);      /* 和照片页一样：搜索框里没字时点别处，收回成圆钮 */
 var row=tg.closest("#imls .imr");
 if(row&&!b){var id=row.dataset.cv;if(R.classList.contains("sel")){var vs=imc(id);if(!vs||!vs.id)return 1;if(S.sel[id])delete S.sel[id];else S.sel[id]=1;row.classList.toggle("pk",!!S.sel[id]);imselbar();return 1}
  var loc=row.dataset.imloc?+row.dataset.imloc:null;imensure(id).then(function(){imopen(id,loc)},function(e2){toast(errText(e2))});return 1}
 if(tg.id==="imsh"){imdrawer(false);return 1}
 if(!b)return 1;var id2=b.id;
 if(id2==="imttl"){if(!$("chm").hidden&&$("chm").dataset.k==="flt")chmenu();else imfltmenu(b);return 1}
 if(id2==="imadd"){var fi=$("imfile");if(fi){fi.accept="";fi.multiple=true;fi.dataset.kind="auto";imPickOpen(fi)}return 1}
 if(id2==="ime"){selmode(!R.classList.contains("sel"));return 1}
 if(id2==="imfbtn"){imsearch(!CH.fnd);return 1}
 if(id2==="imqx"){imsearch(false);return 1}
 if(id2==="imn"){imnewAgent();return 1}
 if(id2==="imbk"){imback();return 1}
 if(id2==="imdr"){imdrawer(true);return 1}
 if(id2==="imhd"){improfile();return 1}
 if(id2==="imdn"){if(imM(CH.cur).after)imopenLoad(CH.cur);else imBottom(true);return 1}
 if(id2==="imgo"){if($("imta")&&($("imta").value.trim()||CH.ed))imsendText();else vlTap("chat");return 1}
 if(id2==="imrx"){vlDrop(b);return 1}
 if(id2==="imrs"){if(!vlEat()&&!baSendRecorded("chat"))imrecSend();return 1}
 if(id2==="imrapp"){if(CH.pl&&CH.pl.mid==="recp")imstop();imrecStart("app");return 1}
 if(id2==="imstop"){if(CH.rec&&CH.rec.ph==="app")imrecPause();return 1}
 if(d.imrpx){CH.rp=null;imPaintRp();return 1}
 if(d.imedx){CH.ed=null;imPaintIn();return 1}
 if(d.impl){implay(d.impl);return 1}
 if(d.imtg){imtx(d.imtg);return 1}
 if(d.imact){imcard(d.imact);return 1}
 return 0}
function imhide(k,mid){var B=imM(k),m=imfm(k,mid);if(!m)return;B.items.splice(B.items.indexOf(m),1);if(CH.pl&&CH.pl.mid===mid)imstop();if(CH.cur===k)imPaintMsgs();var v=imc(k);if(v&&v.lastMessage&&v.lastMessage.id===mid){var L=B.items.filter(function(x){return!x._l});v.lastMessage=L.length?imsum(L[L.length-1]):null;imPaintRowsSoon()}}
/* ---- 手势：按住录音、长按气泡、拖动波形、列表行左滑、拖分隔条 ---- */
(function(){var sw=null,wv=null,sp=null;
 document.addEventListener("pointerdown",function imGesDown(e){if(S.g!==3)return;var t0=e.target;
  if(t0.closest("#imsp")){e.preventDefault();sp=true;try{t0.closest("#imsp").setPointerCapture(e.pointerId)}catch(_){}R.classList.add("imdrag");return}
  var go=t0.closest("#imgo");if(go&&!go.classList.contains("go")){imrecDown(e);return}
  var w=t0.closest(".imw[data-imw]");if(w){e.preventDefault();wv={el:w,id:w.dataset.imw};var mv=function(ev){var r=wv.el.getBoundingClientRect();imseek(wv.id,(ev.clientX-r.left)/r.width)};mv(e);wv.mv=mv;try{w.setPointerCapture(e.pointerId)}catch(_){}return}
  var o=document.querySelector(".imr.op");if(o&&!t0.closest(".imr.op .imra")){o.classList.remove("op");o.querySelector(".imrc").style.transform="";CH.sw=null;CH.eat=Date.now();return}
  var bb=t0.closest("#imms .imb,#imms .imim,#imms .imcd");
  if(bb&&e.button===0&&!t0.closest("a,button")){var pid=e.pointerId,mid=bb.closest("[data-mid]").dataset.mid;CH.lp={x:e.clientX,y:e.clientY,t:setTimeout(function(){CH.lp=null;CH.lpd={id:pid,mid:mid,up:0};immsgmenu(mid,bb)},480)}}
  var r=t0.closest("#imls .imr");if(r&&r.querySelector(".imra")&&!R.classList.contains("sel")&&e.button===0&&(e.pointerType!=="mouse"||CH.mode==="n"))sw={r:r,x:e.clientX,y:e.clientY,m:null,dx:0}},true);
 document.addEventListener("pointermove",function imGesMove(e){
  if(sp){imsplitDrag(e);return}
  if(wv){wv.mv(e);return}
  if(CH.lp&&Math.abs(e.clientX-CH.lp.x)+Math.abs(e.clientY-CH.lp.y)>10){clearTimeout(CH.lp.t);CH.lp=null}
  if(!sw)return;var dx=e.clientX-sw.x,dy=e.clientY-sw.y;
  if(!sw.m){if(Math.abs(dx)<10&&Math.abs(dy)<10)return;sw.m=Math.abs(dx)>Math.abs(dy)*1.3&&dx<0?"h":"v";if(sw.m==="h")sw.r.classList.add("drag")}
  if(sw.m!=="h")return;sw.dx=dx;sw.r.querySelector(".imrc").style.transform="translateX("+Math.max(-180,Math.min(0,dx))+"px)"},true);
 function end(e){if(sp){sp=null;R.classList.remove("imdrag");imfill()}vlEnd(e);wv=null;if(CH.lp){clearTimeout(CH.lp.t);CH.lp=null}if(!sw)return;var k=sw;sw=null;if(k.m!=="h")return;k.r.classList.remove("drag");CH.eat=Date.now();
  var n=k.r.querySelectorAll(".imra button").length,op=k.dx<-60;k.r.classList.toggle("op",op);k.r.querySelector(".imrc").style.transform=op?"translateX(-"+(74*n)+"px)":"";CH.sw=op?k.r.dataset.cv:null}
 addEventListener("pointerup",end,true);addEventListener("pointercancel",end,true);
 /* 长按开菜单：松手那一下点击只吞一次（按本次按下的松开判定，不看时间窗）；下一次按下即清，独立点击不受影响。菜单不把气泡当二点锚，免得同一次松手被通用菜单当成再点锚而关掉 */
 addEventListener("pointerup",function(e){if(CH.lpd&&CH.lpd.id===e.pointerId)CH.lpd.up=Date.now()},true);addEventListener("pointerdown",function(){CH.lpd=null},true);
 document.addEventListener("contextmenu",function(e){if(S.g!==3)return;var t0=e.target;if(t0.closest("#imgo,.imw")){e.preventDefault();return}
  var bb=t0.closest("#imms .imb,#imms .imim,#imms .imcd");if(!bb||t0.closest("a"))return;e.preventDefault();if(CH.lp){clearTimeout(CH.lp.t);CH.lp=null}var mid=bb.closest("[data-mid]").dataset.mid;
  if($("chm").hidden||$("chm").dataset.mid!==mid)immsgmenu(mid,bb)});
 document.addEventListener("input",function(e){var t0=e.target;
  if(t0.id==="imta"){if(!CH.ed)CH.draft[CH.cur]=t0.value;imgrow();imbtn();imtyping();immdhUpd(t0.value)}
  else if(t0.id==="imqi")imfind(t0.value);
  else if(t0.id==="imtitle")IP.title=t0.value});
 document.addEventListener("change",function(e){var t0=e.target;if(t0.id==="imfile"){impick(t0.files,t0.dataset.kind);t0.value=""}
  else if(t0.id==="imtitle")imtitleSave()});
 document.addEventListener("keydown",function(e){if(S.g!==3)return;
  if(e.target.id==="imta"&&e.key==="Enter"&&!e.isComposing&&e.keyCode!==229){var snd=S.set.chatenter?(e.metaKey||e.ctrlKey):!e.shiftKey;if(snd){e.preventDefault();imsendText()}return}
  if(e.target.id==="imtitle"&&e.key==="Enter"){e.preventDefault();e.target.blur();return}
  if(e.target.id==="imsp"&&(e.key==="ArrowUp"||e.key==="ArrowDown")){e.preventDefault();var f=Math.max(.12,Math.min(.8,imfrac()+(e.key==="ArrowUp"?-.05:.05)));try{localStorage.setItem("nweb-chat-split",f.toFixed(3))}catch(_){}imsplit();return}
  if(e.target.closest&&e.target.closest("#imls .imr")&&e.key==="Enter"){e.target.click();return}
  if(e.key==="Escape"){if(CH.rec){imrecDrop();return}if(CH.ed){CH.ed=null;imPaintIn();return}if(CH.fnd){imsearch(false);return}if(R.classList.contains("chdr"))imdrawer(false)}});
 document.addEventListener("scroll",function imScroll(e){var id=e.target.id;if(id==="view"&&S.g===3&&e.target.scrollTop){e.target.scrollTop=0;return}   /* 聊天整页不滚（scrollIntoView、浏览器自动滚到焦点时会把外层也滚走） */
  if(id==="imms"){var d=$("imdn"),s=e.target;imStk=imAtB();imDnSync();if(d)d.hidden=imAtB()&&!imM(CH.cur).after;if(s.scrollTop<80)imolder();if(imAtB()){if(imM(CH.cur).after)imnewer(true);imseen()}clearTimeout(imViewT);imViewT=setTimeout(function(){imViewSave(CH.cur)},800)}
  if(id==="imSR"){var q=e.target;if(q.scrollHeight-q.scrollTop-q.clientHeight<120)imfindMore()}
  if(id==="imAs"||id==="imPs"){var s2=e.target,y=s2.scrollTop,dd=y-(s2._ly||0);if(s2.scrollHeight-y-s2.clientHeight<160)immore(id==="imAs"?"agents":"people");   /* 列表也照照片页的「矮屏让位」 */
   if(!R.classList.contains("short")||R.classList.contains("rail")||R.classList.contains("topbar")){s2._ly=y;R.classList.remove("away");return}
   if(dd<0||y<=24){s2._ly=y;R.classList.remove("away")}else if(dd>=8){s2._ly=y;R.classList.add("away")}}},true);
 addEventListener("dqresize",function imResize(){if(S.g!==3||!$("chat"))return;var atb=imAtB();if(immode()!==CH.mode)imDraw();else{imlayout();imfit();imsplit()}if(atb)setTimeout(function(){imBottom()},0)});
 /* 键盘：输入条跟着可视区域上移，消息区保持贴底 */
 /* T-240: in the iPad app's web view innerHeight shrinks with the keyboard while fixed bars stay on the full-height box, so innerHeight-vv.height read 0
    and the bar was left wherever iOS happened to scroll it. Measure that fixed box itself; in Safari its height equals innerHeight, so nothing changes there. */
 if(window.visualViewport){var vv=visualViewport,kbBox=document.createElement("div");kbBox.setAttribute("aria-hidden","true");kbBox.style.cssText="position:fixed;top:0;bottom:0;left:0;width:0;visibility:hidden;pointer-events:none";(document.body||R).appendChild(kbBox);
  /* Whether the keyboard is up comes from how much the visible area shrank; iOS also scrolls the page part of the way, which only lowers how far the bar still has to lift. */
  var kb=function(){var H=kbBox.offsetHeight||innerHeight,h=Math.max(0,Math.round(H-vv.height-vv.offsetTop)),was=imAtB();var own=window.DQLayout&&!window.NWEB_NATIVE;   /* --kb 只留一个主人：底座 layout.js 已载入且没有原生桥时由它写，这里只做聊天自己的 imkb 与贴底 */
  if(!own)R.style.setProperty("--kb",h+"px");R.classList.toggle("imkb",H-vv.height*(vv.scale||1)>60);if(was){if(own)requestAnimationFrame(imBottom);else imBottom()}};
  addEventListener("dqvvresize",kb);vv.addEventListener("scroll",kb)}   /* T-408：visualViewport 的 resize 由外壳层转成 dqvvresize（页面不监听 resize） */
 immic();
 var s0=side;side=function(v){s0(v);if(S.g===3){imlayout();setTimeout(function(){imlayout();imfit()},360)}}})();
/* 正在输入：输入框有输入时每 3 秒最多报一次 */
function imtyping(){var v=imc(CH.cur);if(!v||!v.id||CH.ed)return;var n=Date.now();if(imtyping.k===CH.cur&&n-imtyping.at<3000)return;imtyping.k=CH.cur;imtyping.at=n;API.chat.typing(v.id).then(null,noop)}
imtyping.at=0;
/* ---- 实时：一条 EventSource('/api/chat/events')（登录后且聊天可用时；退出、会话失效时关）。05-聊天.md §6 ----
   ready 记 connectionId；可续传事件带 id，断线后自己重连时用 ?lastEventId= 续上（浏览器自动重连时自带 Last-Event-ID）；resync 重拉列表与当前会话；
   replaced / unauthorized 不自动重连（后者去确认会话）；其他断线按 1、2、4…30 秒退避。页面隐藏超过 30 秒再回来：重连并用 after=<本地最后 seq> 补齐当前会话。 */
var chsse={
 open:function(){if(!API.live||!meU()||!API.caps.chat||CH.es||chsse.final)return;var u="/api/chat/events"+(CH.lastId?"?lastEventId="+encodeURIComponent(CH.lastId):"");var es;
  try{es=new EventSource(u,{withCredentials:true})}catch(_){chsse.later();return}CH.es=es;chsse.st="connecting";
  CH.sseAt=Date.now();var on=function(ev){es.addEventListener(ev,function(e){if(CH.es!==es)return;CH.sseAt=Date.now();if(ev==="ping")return;if(e.lastEventId)CH.lastId=e.lastEventId;var d=null;try{d=e.data?JSON.parse(e.data):{}}catch(_){d={}}chev(ev,d)})};
  ["ready","message.new","message.update","message.hide","read","voice.heard","conversation.update","conversation.remove","unread","typing","assistant.delta","assistant.status","conversation.suggest","people.update","share.start","share.update","share.end","resync","replaced","unauthorized","ping","config.changed","video.job","video.capture"].forEach(on);
  es.onerror=function(){if(CH.es!==es)return;chsse.st="down";if(es.readyState===2){CH.es=null;CH.conn=null;chsse.later()}}},
 close:function(){if(CH.es){try{CH.es.close()}catch(_){}}CH.es=null;CH.conn=null;chsse.st="off";clearTimeout(chsse.t)},
 later:function(){clearTimeout(chsse.t);var n=Math.min(30000,1000*Math.pow(2,CH.bo++));chsse.t=setTimeout(function(){   /* 重连前先悄悄确认会话还在：失效了就停（等下一次操作照常回登录页），不反复连 */
   areq("GET","/api/auth/me",undefined,{quiet:true}).then(function(){chsse.open()},function(e){if(e.code==="unauthenticated"||e.status===401){chsse.final=true;chsse.close()}else chsse.later()})},n)},
 restart:function(){chsse.close();chsse.final=false;CH.bo=0;chsse.open()},
 start:function(){chsse.final=false;CH.bo=0;CH.lastId="";chsse.open()}};
/* 事件分发（真实＝SSE，演示＝DC 直接调） */
function chev(ev,d){var v,k,m;
 if(ev==="ready"){var was=chsse.wasUp;CH.conn=d.connectionId||null;chsse.st="open";chsse.wasUp=true;CH.bo=0;svcWake();impres();imkick();imcaps();if(was)imcatchup();llReady();return}
 if(ev==="video.job"||ev==="video.capture"){vxEv(ev,d);return}
 if(ev==="config.changed"){vxCfgEv(d);cfgChanged(d);return}
 if(ev==="resync"){cfgChanged(null,true);imreload();imunread();if(CH.cur)imnewer(true);return}
 if(ev==="replaced"){chsse.final=true;chsse.close();return}
 if(ev==="unauthorized"){chsse.final=true;chsse.close();return}   /* 会话失效 / 被停用：不重连；下一次操作照常经 401 回登录页 */
 if(ev==="unread"){CH.un=d;imDot();return}
 if(ev==="message.new"||ev==="message.update"){m=d.message;if(!m)return;k=String(d.conversationId);v=imc(k);
  if(!v){imensure(k).then(function(){imtop(k);imPaintRowsSoon()},noop);imnotify(k,m,ev);return}
  var B=CH.ms[k],r=B&&B.ok?immerge(k,m):null,nm=B?imfm(k,m.id):null;
  if(ev==="message.new"&&m.seq>(v.lastSeq||0)){v.lastSeq=m.seq;v.lastMessage=imsum(m);v.hasMessages=true;
   if(!m.mine&&!m.recalled){
    var field=m.quiet||m.kind==="system"||m.sender.type==="system"?"quietUnreadCount":"attentionUnreadCount";
    v[field]=(v[field]||0)+1;if(m.kind!=="system"){v.unread=true;v.unreadCount=Math.min(99,(v.unreadCount||0)+1)}}
   if(m.sender.type==="assistant"){delete CH.dl[k];delete CH.ty[k]}else if(m.sender.type==="user"&&CH.ty[k]&&String(CH.ty[k].id)===String(m.sender.id))delete CH.ty[k];
   imtop(k)}
  else if(v.lastMessage&&v.lastMessage.id===m.id)v.lastMessage=imsum(m);
  if(k===CH.cur&&B&&B.ok){if(r==="new"||ev==="message.new"&&r!=="upd")imPaintMsgs(m.mine);else if(nm)impatch(k,nm);else imPaintMsgs()}
 
  imPaintRowsSoon();if(ev==="message.new")imnotify(k,m,ev);return}
 if(ev==="share.start"||ev==="share.update"||ev==="share.end"){llEv(ev,d);return}
 if(ev==="message.hide"){imhide(String(d.conversationId),d.messageId);return}
 if(ev==="read"){k=String(d.conversationId);v=imc(k);if(!v)return;if(d.userId!=null&&imMine(d.userId)){v.readSeq=Math.max(v.readSeq||0,d.seq);if(d.seq>=(v.lastSeq||0))imClearUnread(v);imPaintRowsSoon();return}
  v.peerReadSeq=Math.max(v.peerReadSeq||0,d.seq);var ch=false;(CH.ms[k]&&CH.ms[k].items||[]).forEach(function(x){if(x.mine&&!x._l&&x.seq<=d.seq&&x.status==="delivered"&&v.type!=="group"){x.status="read";ch=true}});if(ch&&k===CH.cur)imPaintMsgs();return}
 if(ev==="voice.heard"){k=String(d.conversationId);m=imfm(k,d.messageId);if(!m||!m.voice)return;if(imMine(d.userId))m.voice.heard=true;else if(m.mine)m.voice.playedByPeer=true;if(k===CH.cur)impatch(k,m);return}
 if(ev==="conversation.update"){v=d.conversation;if(!v)return;k=ck(v);
  var vk=v.peerUserId!=null?"~u"+v.peerUserId:null;if(vk&&vk!==k&&CH.cv[vk])imrekey(vk,k);
  var old=CH.cv[k];imput(v,true);sesHead(k);if(!old){var L=CH.sec[imsec(v)].keys;if(L.indexOf(k)<0){if(v.hasMessages||v.type==="assistant"||v.type==="group")imtop(k);else L.push(k)}}
  else if(old.activityAt!==v.activityAt&&v.hasMessages)imtop(k);
  if(k===CH.cur){var hd=document.querySelector("#imhd b");if(hd)hd.textContent=imname(v);if(!old||old.can.send!==v.can.send)imPaintIn()}
  if($("improf")&&IP.k===k)improfDraw();imPaintRowsSoon();return}
 if(ev==="conversation.remove"){k=String(d.conversationId);v=imc(k);if(!v)return;if(v.type==="dm"){v.hasMessages=false;v.lastMessage=null;imPaintRowsSoon();return}
  imunkey(k);delete CH.cv[k];delete CH.ms[k];if(CH.cur===k){CH.cur=null;R.classList.remove("chth");if($("chat"))imDraw()}else imPaintRowsSoon();return}
 if(ev==="typing"){k=String(d.conversationId);var sd=d.sender||{};if(sd.type==="user"&&imMine(sd.id))return;
  if(d.state==="idle"){delete CH.ty[k]}else CH.ty[k]={id:sd.id,name:sd.type==="assistant"?imBotName():sd.displayName||t("chat.someone"),state:d.state||"typing",until:Date.now()+(d.ttlMs||6000)};
  if(k===CH.cur)imPaintMsgs();clearTimeout(CH.tyT);CH.tyT=setTimeout(function(){var n=Date.now(),ch=false;for(var x in CH.ty)if(CH.ty[x].until<=n){delete CH.ty[x];ch=true}if(ch&&CH.cur)imPaintMsgs()},(d.ttlMs||6000)+50);return}
 if(ev==="conversation.suggest"){k=String(d.conversationId);if(IP.k===k){IP.gen={};if($("improf"))improfDraw();if(d.status==="timeout")toast(t("chat.sessionMeta.timeout"))}sesHead(k);return}
 if(ev==="assistant.delta"){k=String(d.conversationId);CH.dl[k]={rid:d.requestId,text:d.text||""};delete CH.ty[k];if(k===CH.cur){var el=document.querySelector('#immi [data-mid="~delta"] .imb');if(el){var atb=imAtB();el.innerHTML=md(d.text||"");if(atb)imBottom()}else imPaintMsgs()}return}
 if(ev==="assistant.status"){k=String(d.conversationId);if(CH.me&&d.online!=null&&CH.me.assistant.online!==!!d.online){CH.me.assistant.online=!!d.online;if(k===CH.cur)imPaintBar()}
  if(d.stage==="queued"&&d.online!==false){if(!CH.ty[k])CH.ty[k]={id:null,name:imBotName(),state:"typing",until:Date.now()+60000};if(k===CH.cur)imPaintMsgs()}
  if(d.stage==="done"){delete CH.ty[k];delete CH.dl[k];if(k===CH.cur)imPaintMsgs()}return}
 if(ev==="people.update"){var u=d.user;if(!u)return;var key="~u"+u.id,found=false;
  Object.keys(CH.cv).forEach(function(x){var c=CH.cv[x];if(c.type==="dm"&&c.peer&&String(c.peer.id)===String(u.id)){found=true;c.peer=u;c.peerUserId=u.id;c.can.send=c.available=!u.disabled;
    if(u.disabled&&c.virtual){imunkey(x);delete CH.cv[x];if(CH.cur===x){CH.cur=null;if($("chat"))imDraw()}}else if(x===CH.cur)imPaintIn()}});
  if(!found&&!u.disabled&&d.action!=="disabled"){CH.cv[key]={id:null,type:"dm",title:null,peer:u,peerUserId:u.id,virtual:true,hasMessages:false,members:[u],memberCount:2,lastMessage:null,unread:false,unreadCount:0,more:false,muted:false,lastSeq:0,readSeq:0,peerReadSeq:0,can:{send:true}};if(CH.sec.people.keys.indexOf(key)<0)CH.sec.people.keys.push(key)}
  imPaintRowsSoon();return}}
/* 虚拟单聊变成真实会话：把本地的消息、发送中的、当前会话、地址都换到新 id */
function imrekey(a,b){if(CH.ms[a]){var B=CH.ms[a];if(CH.ms[b]){B.items.forEach(function(m){immerge(b,m)})}else CH.ms[b]=B;delete CH.ms[a]}
 CH.out.forEach(function(m){if(m._k===a)m._k=b});(CH.ms[b]&&CH.ms[b].items||[]).forEach(function(m){if(m._k===a)m._k=b});
 ["agents","people"].forEach(function(s){var L=CH.sec[s].keys,i=L.indexOf(a);if(i>=0)L[i]=b});delete CH.cv[a];if(CH.draft[a]){CH.draft[b]=CH.draft[a];delete CH.draft[a]}
 if(CH.cur===a){CH.cur=b;var ms=imms();if(ms)ms.dataset.cv=b;rsync();impres()}if(CH.rec&&CH.rec.k===a)CH.rec.k=b;if(IP.k===a)IP.k=b}
/* 断线回来：当前会话用 after=<本地最后 seq> 补齐，列表重拉第一页 */
function imcatchup(){imunread();if(CH.cur&&imM(CH.cur).ok)imnewer(true);imreload()}
/* presence：打开 / 切换会话、页面可见性变化时上报（后端据此「正开着这个会话就不推送」） */
/* active（在用）＝页面可见，且最近 120 秒内有操作（iOS App 外壳：页面可见就算在用，原生前台弹横幅，服务器必须不推）。操作监听只记时间戳；只在状态变化时上报，在用期间每 3 分钟补报一次保活；计时器 30 秒一跳，页面隐藏时停 */
var IMA={t:Date.now(),on:false,rep:0,tm:0};
function imAct(){return document.visibilityState==="visible"&&(Date.now()-IMA.t<120000||!!(window.NWEB_NATIVE&&NWEB_NATIVE.platform==="ios"))}
function imTouch(){IMA.t=Date.now();if(!IMA.on)impres()}
["pointermove","keydown","pointerdown","wheel","touchstart"].forEach(function(e){addEventListener(e,imTouch,{passive:true,capture:true})});
function imTick(){impres(IMA.on&&Date.now()-IMA.rep>180000)}
function impres(force){if(!API.live||!CH.conn)return;var v=S.g===3&&$("immi")&&(CH.mode!=="n"||R.classList.contains("chth"))?imc(CH.cur):null,id=v&&v.id||null,vis=document.visibilityState==="visible",act=imAct();
 if(vis&&!IMA.tm)IMA.tm=setInterval(imTick,30000);else if(!vis&&IMA.tm){clearInterval(IMA.tm);IMA.tm=0}
 IMA.on=act;var key=id+"|"+vis+"|"+act;if(force!==true&&impres.last===key+CH.conn)return;impres.last=key+CH.conn;IMA.rep=Date.now();API.chat.presence(CH.conn,id,vis,act).then(null,function(e){if(e.code==="connection_not_found"){impres.last="";chsse.restart()}})}
document.addEventListener("visibilitychange",function(){var vis=document.visibilityState==="visible";
 if(!vis){CH.hid=Date.now();imViewSave(CH.cur,true);impres();return}impres();if(!meU()||!API.caps.chat)return;
 if(API.live&&CH.hid&&Date.now()-CH.hid>30000){chsse.restart();imcaps()}else if(API.live&&!CH.es)chsse.open();CH.hid=0;imseen()});
addEventListener("online",function(){if(API.live&&meU()&&API.caps.chat){if(!CH.es)chsse.restart();imkick()}});
setInterval(function(){if(document.visibilityState==="visible"&&meU()&&API.caps.chat)imcaps()},120000);   /* 助手桥开了 / 适配器上线：不用重新登录，按钮和提示自己出来 */
/* ---- 新消息的提醒：不在当前会话且页面可见 → 应用内轻提示；页面在后台而这台设备没有可用的 Web Push → 本地通知（见 lnotify） ---- */
function imnotify(k,m,ev){if(m.mine||m.kind==="system"||ev!=="message.new"||CH.seen[m.id])return;CH.seen[m.id]=1;var v=imc(k);if(v&&v.muted)return;
 var vis=document.visibilityState==="visible",open=vis&&S.g===3&&k===CH.cur&&$("immi")&&(CH.mode!=="n"||R.classList.contains("chth"));if(open)return;
 var who=m.sender.type==="assistant"?imBotName(k):m.sender.type==="system"?t("chat.notice.name"):imuname(m.sender),body=m.kind==="card"?m.card.title:imkindw(m.kind,m.kind==="text"?m.text:imtrText(m));
 if(vis){imtoast(k,who,body);return}
 var kind=m.kind==="card"?"push.chat.notify":m.sender.type==="assistant"?"push.chat.assistant":"push.chat.member";
 lnotify({kind:kind,id:"c:"+m.id,tag:"chat:"+(v&&v.id||k),title:v&&v.type==="group"?imname(v):who,body:(v&&v.type==="group"?who+": ":"")+body,url:"/"+slugOf("chat")+"/list/~c/"+encodeURIComponent(v&&v.id||k)})}
function imtoast(k,who,body){var d=document.createElement("button");d.className="glass cap toast imtoast";d.innerHTML="<b>"+imesc(who)+"</b><span>"+imesc(String(body||"").slice(0,80))+"</span>";
 d.onclick=function(){d.remove();if(S.g!==3){S.g=3;draw()}imensure(k).then(function(){imopen(k)},noop)};$("app").appendChild(d);glassUp();setTimeout(function(){d.remove()},3200)}
