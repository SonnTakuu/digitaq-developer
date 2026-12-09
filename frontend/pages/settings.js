/* 登录与设置（T-408）：登录页、设置根与细项、行渲染、滑块／排序行、第三四批设置页。与首页同在一个 <script>，ST 占位原位换回，函数声明提升。 */
/*@@seg:j1*/
var SX={path:[],q:"",wide:null,form:null,bf:null},SXROOT=[["general","appearance","notif"],["photos","swipe","video","posts","chat"],["net"],["admin","inst","memoset","geoadm","chatadm","media","ops"]],
    SXVIS=[K("posts.vis.me"),K("posts.vis.ws"),K("posts.vis.pub")],CHV={{I:chevron-right}},SVCS=["photos","videos","posts","chat"];
IC.undo={{I:undo-2}};IC.pencil={{I:pencil}};IC["sx_sparkles"]={{I:sparkles}};IC["sx_circle-user-round"]={{I:circle-user-round}};IC["sx_settings"]={{I:settings}};IC["sx_palette"]={{I:palette}};IC["sx_image"]={{I:image}};IC["sx_gallery-vertical-end"]={{I:gallery-vertical-end}};IC["sx_clapperboard"]={{I:clapperboard}};IC["sx_message-circle"]={{I:message-circle}};IC["sx_wifi"]={{I:wifi}};IC["sx_shield"]={{I:shield}};IC["sx_server"]={{I:server}};IC["sx_newspaper"]={{I:newspaper}};IC.smile={{I:smile-plus}};IC.tag={{I:tag}};IC.sort={{I:arrow-down-up}};IC["sx_globe"]={{I:globe}};IC.globe={{I:globe}};IC.archive={{I:archive}};IC.unarc={{I:archive-restore}};IC.pin={{I:pin}};IC.clip={{I:paperclip}};IC.refresh={{I:refresh-cw}};IC.key={{I:key-round}};IC.login2={{I:log-in}};IC["sx_bell"]={{I:bell}};
function sxnb(tt,k){return{k:"sw",t:tt,get:function(){return!S.nobadge[k]},set:function(v){S.nobadge[k]=!v;draw(true)}}}     /* S.nobadge 记的是「不显示」，这里取反 */
function sxoff(){var all=0,ok=0,S2=sets();["surprise","random","mixed"].forEach(function(m){S2[m].forEach(function(s){if(s.done)return;all++;if(s.off===2)ok++})});return t("swipe.off.progress",{ok:ok,all:all})}
/* ---- 推送通知（PWA / 网页推送）：前端原型，只做界面和权限流程，不接后端 ----
   设备状态 pushState()：a 不支持、b iOS 还没装成 PWA、c 还没问过、d 已允许、e 已拒绝。设备状态跟着设备走；推送项目（u.push）跟着用户走，默认全开。
   申请权限必须在用户这一下点击里直接调 Notification.requestPermission()，中间不能隔别的弹框或异步步骤（Safari 会拒）。 */
var PUSHK=["push.chat.member","push.chat.notify","push.chat.assistant","push.posts.new","push.posts.comment","push.posts.mention","push.posts.reaction","push.collab.card","push.preview"];
function pushIOS(){var ua=navigator.userAgent;return/iPhone|iPad|iPod/.test(ua)||(/Macintosh/.test(ua)&&navigator.maxTouchPoints>1)}
function pushSA(){return navigator.standalone===true||matchMedia("(display-mode: standalone)").matches}
function pushState(){if(natIs())return"n";if(pushIOS()&&!pushSA())return"b";if(!("Notification" in window)||!("PushManager" in window))return"a";var p=Notification.permission;return p==="granted"?"d":p==="denied"?"e":"c"}
function pushDev(v){try{if(v!=null)localStorage.setItem("dq-push-dev",v?"1":"0");return localStorage.getItem("dq-push-dev")!=="0"}catch(_){return v!=null?v:true}}
function pushOn(){return pushState()==="d"&&pushDev()}
function upush(){var u=meU();if(!u)return{};if(!u.push){u.push={};PUSHK.forEach(function(k){u.push[k]=true})}return u.push}
function pushAsk(done){var fin=function(p){if(p==="granted"){pushDev(true);toast(t("push.toast.on"))}else if(p==="denied")toast(t("push.toast.denied"));done&&done()};
 try{var r=Notification.requestPermission(fin);if(r&&r.then)r.then(fin,function(){done&&done()})}catch(_){done&&done()}}      /* 新浏览器返回 Promise，老 Safari 只认回调；fin 被调两次也无妨 */
function pushTest(){var tt=t("push.test.title"),o={body:t("push.test.body"),lang:LANGS[LANG].html,tag:"nweb-test"};
 try{new Notification(tt,o);toast(t("push.test.sent"));return}catch(_){}
 try{navigator.serviceWorker.getRegistration().then(function(r){if(r){r.showNotification(tt,o);toast(t("push.test.sent"))}else toast(t("push.test.fail"))},function(){toast(t("push.test.fail"))})}catch(_){toast(t("push.test.fail"))}}
function pushRows(){if(!API.push.enabled())return[{t:t("push.device"),r:[{k:"ro",t:t("push.status"),v:t("push.st.srvoff")}],n:t("push.note.srvoff")}];   /* 服务器没配 VAPID：只说明 */
 var st=pushState(),P0=phRows(),sf=API.live&&phGet().subFail,R0=[{k:"ro",t:t("push.status"),v:function(){return t("push.st."+st+(st==="d"&&!API.push.on()?"off":""))}}],
  flip=function(v){API.push.setOn(v).then(function(){if(v)phSet({subFail:false});sxmk();sxdraw(0);imRefresh();if(v&&API.live)pushConfirm()},function(e){if(v&&API.live&&e&&e.code==="push_service"){phSet({subFail:true});PH.msg=null}else toast(errText(e));sxmk();sxdraw(0)})};   /* 订阅本身失败：出说明卡，不让人反复点「开启」 */
 if(st==="c"&&!sf)R0.push({k:"btn",t:t("push.enable"),prim:1,act:function(){flip(true);return 0}});
 if(st==="d"){R0.push({k:"sw",t:t("push.thisDevice"),dis:function(){return sf&&!PUSHS.sub},get:function(){return API.push.on()},set:function(v){flip(v)}});
  R0.push({k:"btn",t:t("push.test"),dis:function(){return!API.push.on()||!!PH.wait},act:function(){pushConfirm();return 0}})}
 return[{t:t("push.device"),r:R0.concat(P0.r),n:P0.n||t("push.note."+st)}].concat(P0.g)}
/* 这个账号开了推送的设备（真实模式；演示没有这一组） */
function pushDevs(){var D=API.push.devices();if(!D)return[];return[{t:t("push.devices"),r:D.length?D.map(function(d){return{k:"act",t:imesc(d.device||"?"),sub:fdate(Date.parse(d.createdAt),{dateStyle:"medium"}),bt:t("push.devRemove"),
  act:function(){API.push.removeDevice(d.id).then(function(){toast(t("push.devRemoved"));sxmk();sxdraw(0)},function(e){toast(errText(e))})}}}):[{k:"ro",t:t("push.devNone"),v:""}]}]}
function pushSw(key,lab){return{k:"sw",t:lab,get:function(){return!!upush()[key]},set:function(v){upush()[key]=v;var o={};o[key]=v;API.settings.put(o)}}}
/* ---- 管理员：用户管理、添加用户、用户详情、服务名称 ---- */
function uadmins(){return USERS.filter(function(u){return u.role==="admin"&&!u.off}).length}
function ulast(u){return u.role==="admin"&&!u.off&&uadmins()<=1}      /* 最后一个还在用的管理员：不能降级、不能停用 */
function uav(u){var k=USERS.indexOf(u),G=[["#ff9f0a","#ff6b00"],["#64d2ff","#007aff"],["#30d158","#0f9d58"],["#bf5af2","#7b3fe4"],["#ff6482","#d70040"]][(k<0?0:k)%5];return'<i class="imav" aria-hidden="true" style="background:linear-gradient(160deg,'+G[0]+","+G[1]+')">'+imesc(String(u.dn||u.un).charAt(0))+"</i>"}
function ubadges(u,all){return(u.role==="admin"?'<span class="sxbd ad">'+t("admin.role.admin")+"</span>":all?'<span class="sxbd">'+t("admin.role.member")+"</span>":"")+(u.off?'<span class="sxbd off">'+t("admin.disabledBadge")+"</span>":"")}
function uform(){return SX.form||(SX.form={un:"",dn:"",pw:"",role:"member",lang:CFG.defaultLang,show:false,err:{}})}
function uadd(){var f=uform(),un=f.un.trim(),e={};if(f.busy)return;
 if(!un)e.un=K("admin.err.unRequired");if(!f.pw)e.pw=K("err.c.bad_password");f.err=e;if(e.un||e.pw){sxdraw(0);return}
 f.busy=true;API.users.create({un:un,dn:f.dn.trim(),pw:f.pw,role:f.role,lang:f.lang}).then(function(u){SX.form=null;sxmk();sxgo(["admin","users"],-1);toast(t("admin.added",{name:u.dn}))},
  function(er){f.busy=false;var c=er.code,k=ekey(er);f.err=/^password_|^bad_password$/.test(c)?{pw:k}:c==="username_taken"?{un:[K("admin.err.unTaken"),{u:imesc(un)}]}:{un:k};sxmk();sxdraw(0)})}
function ucan(u,act){var me=meU();if(act==="off")return!(me&&u.id===me.id)&&!ulast(u);if(act==="role")return!ulast(u);return true}
/* 改用户：经 API.users.update，后端的规则错误（不能停用自己、最后一个管理员、显示名不合格……）就地显示在那一组下面（u._e = {g 组号, k 文案键}） */
function uerr(u,g){return u._e&&u._e.g===g?terr(u._e.k):""}
function uupd(u,ch,g,ok){u._e=null;var wasAdm=isAdmin();API.users.update(u,ch).then(function(){var me=meU();if(me&&u.id===me.id&&ch.lang){LQ=null;setLang(u.lang)}if(ok)ok();sxmk();
  if(wasAdm&&!isAdmin()){SX.path=[];toast(t("admin.toast.selfDemoted"));draw(true)}sxdraw(0)},function(e){u._e={g:g,k:ekey(e)};sxmk();sxdraw(0)})}
function ureset(u){var pw=u._pw||"";API.users.resetPw(u,pw).then(function(){u._pw="";u._e=null;toast(t("admin.resetDone",{name:u.dn}));sxmk();sxdraw(0)},function(e){u._e={g:4,k:ekey(e)};sxmk();sxdraw(0)})}
function upage(u){var isme=function(){var me=meU();return!!me&&me.id===u.id};
 return{t:imesc(u.dn),up:"users",admin:1,hdr:function(){return'<div class="sxhc sxhu">'+uav(u)+"<b>"+imesc(u.dn)+"</b><small>@"+imesc(u.un)+'</small><div class="bds">'+ubadges(u,1)+"</div></div>"},g:[
  {r:[{k:"in",t:t("admin.f.dn"),get:function(){return u._dn!=null?u._dn:u.dn},set:function(v){u._dn=v},commit:function(v){u._dn=null;v=v.trim();if(v===u.dn)return;uupd(u,{dn:v},0)}},{k:"ro",t:t("admin.f.un"),v:"@"+imesc(u.un)}],
   n:function(){return uerr(u,0)},err:function(){return!!uerr(u,0)}},
  {t:t("admin.f.lang"),r:CFG.langs.map(function(l){return{k:"radio",t:LANGS[l].self,lang:l,get:function(){return u.lang===l},set:function(){if(u.lang!==l)uupd(u,{lang:l},1)}}}),n:function(){return uerr(u,1)||t("admin.langNote")},err:function(){return!!uerr(u,1)}},
  {r:[{k:"seg",t:t("admin.f.role"),opts:[t("admin.role.member"),t("admin.role.admin")],dis:function(){return!ucan(u,"role")},get:function(){return u.role==="admin"?1:0},
    set:function(j){if(!ucan(u,"role"))return;var r=j?"admin":"member";if(r!==u.role)uupd(u,{role:r},2)}}],n:function(){return uerr(u,2)||(ulast(u)?t("admin.lastAdmin"):"")},err:function(){return!!uerr(u,2)}},
  {r:[{k:"sw",t:t("admin.f.disabled"),dis:function(){return!ucan(u,"off")},get:function(){return!!u.off},set:function(v){if(!ucan(u,"off"))return;uupd(u,{off:v},3,function(){toast(t(v?"admin.toast.disabled":"admin.toast.enabled",{name:u.dn}))})}}],
   n:function(){return uerr(u,3)||(isme()?t("admin.cantDisableSelf"):ulast(u)?t("admin.lastAdminOff"):t("admin.offNote"))},err:function(){return!!uerr(u,3)}},
  {t:t("admin.resetPw"),r:[{k:"pw",t:t("admin.f.newPw"),ph:t("admin.ph.pw"),ac:"new-password",get:function(){return u._pw||""},set:function(v){u._pw=v},show:function(){return!!u._pws},flip:function(){u._pws=!u._pws}},
    {k:"btn",t:t("admin.resetPw"),act:function(){ureset(u);return 0}}],n:function(){return uerr(u,4)||t("admin.resetPwNote")},err:function(){return!!uerr(u,4)}}]}}
/* ---- 管理员：媒体来源（Emby 服务器、照片库、视频库、未绑定用户）。按项目设置，改了立刻对所有人生效 ---- */
function mform(){return MS.form||(MS.form={url:"",un:"",pw:"",show:false,err:""})}
function bform(){return SX.bf||(SX.bf={un:"",pw:"",show:false,err:""})}
function mconnect(){var F=mform(),u=F.url.trim(),e="";if(MS.busy)return 0;
 if(!u)e=K("media.err.url");else if(!F.un.trim())e=K("admin.err.unRequired");else if(!F.pw)e=K("media.err.pw");
 F.err=e;if(e){sxmk();sxdraw(0);return 0}
 MS.busy=true;sxmk();sxdraw(0);
 API.media.connect({url:u,un:F.un.trim(),pw:F.pw}).then(function(){MS.busy=false;F.pw="";F.show=false;MS.form=null;mchg();toast(t("media.connected",{name:EMBY.name}));sxmk();sxdraw(0)},   /* 密码只用这一次：不管成不成功都清掉 */
  function(er){MS.busy=false;F.pw="";F.show=false;F.err=ekey(er);sxmk();sxdraw(0)});return 0}
/* 管理员改了照片库、视频库或公开标记：界面上先改好（MS），再存到后端；存失败就提示并按后端的值重画 */
function msave(k){mchg();API.media.save(k).then(function(ch){if(ch){mchg();if($("sx"))sxdraw(0)}},function(e){toast(errText(e));API.media.load().then(function(){mchg();if($("sx"))sxdraw(0)})})}
function mbind(){var F=bform(),u=meU();if(!u||!MS.on||F.busy)return;
 if(!F.un.trim()||!F.pw){F.err=K("acct.emby.err.need");sxmk();sxdraw(0);return}
 F.busy=true;API.media.bind(F.un.trim(),F.pw).then(function(){SX.bf=null;mchg();sxgo(["acct"],-1);toast(t("acct.emby.boundToast"))},function(e){F.busy=false;F.pw="";F.err=ekey(e);sxmk();sxdraw(0)})}
function mgroups(){var F=mform(),G=[];
 if(MS.on){G.push({t:t("media.srv"),r:[{k:"ro",t:t("media.srv.name"),v:imesc(EMBY.name)},{k:"ro",t:t("media.srv.ver"),v:EMBY.ver},{k:"ro",t:t("media.srv.url"),v:imesc(MS.url)},
   {k:"ro",t:t("media.srv.status"),v:MS.conn===false?'<span class="sxbd off">'+t("media.srv.unreachable")+"</span>":'<span class="sxbd ok">'+t("media.srv.connected")+"</span>"}],n:t("media.srv.note",{u:imesc(MS.admin)})});
  G.push({r:[{k:"btn",t:t("media.disconnect"),red:1,act:function(){ask2(t("media.disc.title"),t("media.disc.text"),t("media.disconnect"),function(){API.media.disconnect().then(function(){mchg();sxdraw(0);toast(t("media.disc.toast"))}).then(null,function(e){toast(errText(e));API.media.load().then(function(){mchg();if($("sx"))sxdraw(0)},noop)})});return 0}}]})}
 else{G.push({t:t("media.srv"),r:[{k:"in",t:t("media.f.url"),ph:"https://media.example.invalid",nocap:1,type:"url",get:function(){return F.url},set:function(v){F.url=v}},
    {k:"in",t:t("media.f.un"),ph:t("admin.ph.required"),nocap:1,get:function(){return F.un},set:function(v){F.un=v}},
    {k:"pw",t:t("login.password"),ph:t("admin.ph.required"),ac:"current-password",get:function(){return F.pw},set:function(v){F.pw=v},show:function(){return F.show},flip:function(){F.show=!F.show}},
    {k:"btn",t:MS.busy?t("media.connecting"):t("media.connect"),prim:1,dis:function(){return MS.busy},act:mconnect}],
   n:function(){return terr(F.err)||t("media.f.note")},err:function(){return!!F.err}});
  if(API.caps.demo)G.push({t:t("media.sim.title"),r:[0,1,2,3].map(function(j){return{k:"radio",t:t("media.sim."+["ok","unreachable","auth","notEmby"][j]),get:function(){return MS.sim===j},set:function(){MS.sim=j}}}),n:t("media.sim.note")})}   /* 原型：演示三种连接失败 */
 G.push({t:t("media.libs"),r:[{k:"go",t:t("media.photoLib"),to:"medphoto",dis:function(){return!MS.on},v:function(){var L=mplib();return L?glb(L.id)+imesc(L.n):t("media.none")}},
   {k:"go",t:t("media.videoLibs"),to:"medvideo",dis:function(){return!MS.on},v:function(){var A=mvlibs();return A.length?fjoin(A.map(function(L){return glb(L.id)+imesc(L.n)})):t("media.none")}}],
  n:MS.on?t("media.libsNote"):t("media.needConn")});
 phxAdmG(G);   /* 第二版的占位：以后能指定免登录只读的 Immich 相册 */
 return G}
/* 免登录只读（按库）：打开前确认；打开后库名前有一个地球小图标 */
function glb(id){return MS.pub[id]?'<span class="glb" role="img" aria-label="'+t("media.pub.on")+'">'+IC.globe+"</span>":""}
function mpubrow(L){return{k:"sw",t:glb(L.id)+imesc(L.n),get:function(){return!!MS.pub[L.id]},redraw:1,set:function(v){
  var sk=L.id===MS.photo?(MS.vids.indexOf(L.id)>=0?"both":"photo"):"videos";if(!v){delete MS.pub[L.id];msave(sk);return}
  ask2(t("media.pub.askTitle",{name:imesc(L.n)}),t("media.pub.askText"),t("media.pub.askYes"),function(){MS.pub[L.id]=1;msave(sk);sxdraw(0);toast(t("media.pub.toast",{name:L.n}))})}}}
/* 视频库：已勾选的按顺序排在前面（右边有上移、下移），其余能选的在后面，音乐这类不支持的灰掉 */
function mvrows(){var A=MS.vids.map(mlib).filter(Boolean),B=LIBS.filter(function(L){return LIBOK[L.ty]&&MS.vids.indexOf(L.id)<0}),U=LIBS.filter(function(L){return!LIBOK[L.ty]});
 return A.concat(B,U).map(function(L){return{k:"lib",L:L,t:imesc(L.n)}})}
/* 叠在设置页上面的确认框（ask() 会换掉整个叠层，设置页里用这个） */
function ask2(title,text,yes,fn){S.yes2=fn;var d=document.createElement("div");d.className="sheetwrap a2";d.innerHTML='<section class="glass alert" role="alertdialog" aria-modal="true"><b>'+title+"</b><p>"+text+'</p><div><button data-a2="0">'+t("common.cancel")+'</button><button class="red" data-a2="1">'+yes+"</button></div></section>";$("ov").appendChild(d);glassUp()}
/*@@seg:j2*/
function svcCustom(id){var o=CFG.services[id];return!!o&&(typeof o==="string"||!!(o.all||o.en||o.zh||o.ja))}     /* 配了自己的名字（只配了地址名不算） */
function pwf(){return SX.pf||(SX.pf={o:"",n:"",n2:"",err:null,busy:false})}
function pwgo(){var f=pwf();if(f.busy)return;f.err=!f.o?K("acct.pw.errOld"):!f.n?K("err.c.bad_password"):f.n!==f.n2?K("setup.err.pwMismatch"):null;if(f.err){sxmk();sxdraw(0);return}
 f.busy=true;sxmk();sxdraw(0);API.auth.password(f.o,f.n).then(function(){SX.pf=null;sxmk();sxgo(["acct"],-1);toast(t("acct.pw.done"))},function(e){f.busy=false;f.o=e.code==="wrong_password"?"":f.o;f.err=ekey(e);sxmk();sxdraw(0)})}
function sxmk(){var P={
 acct:{t:t("acct.title"),ic:"circle-user-round",c:"#8e8e93",d:t("acct.desc"),g:[
  {r:[{k:"ro",t:t("acct.displayName"),v:function(){var u=meU();return u?imesc(u.dn):""}},{k:"ro",t:t("acct.username"),v:function(){var u=meU();return u?"@"+imesc(u.un):""}},{k:"ro",t:t("acct.role"),v:function(){var u=meU();return u?t("admin.role."+u.role):""}}].concat(API.caps.demo?[{k:"ro",t:t("acct.source"),v:"Memos · workspace"}]:[])},
  {t:"Emby",r:mbound()?[{k:"ro",t:t("acct.emby"),v:function(){var u=meU();return u&&u.emby?imesc(u.emby):""}},
    {k:"btn",t:t("acct.emby.unbind"),red:1,act:function(){ask2(t("acct.emby.unTitle"),t("acct.emby.unText"),t("acct.emby.unbind"),function(){API.media.unbind().then(function(){mchg();sxdraw(0);toast(t("acct.emby.unboundToast"))},function(e){toast(errText(e))})});return 0}}]
   :[{k:"btn",t:t("acct.emby.bind"),dis:function(){return!MS.on},act:function(){unlock();return 0}}],   /* 没绑定：点它弹出和「解锁」同一个面板 */
   n:function(){return mbound()?t("acct.emby.note"):!MS.on?t("acct.emby.noSrv"):t("acct.emby.noteNeed")}},
  API.caps.demo?{r:[{k:"go",t:t("acct.switch"),to:"switch",v:function(){var u=meU();return u?imesc(u.dn):t("acct.signedOut")}}],n:t("acct.switchNote")}:{r:[]},   /* 切换用户只在演示里有 */
  {r:[{k:"go",t:t("acct.pw.title"),to:"pwd"}]},
  {r:[{k:"btn",t:t("acct.signOut"),red:1,act:function(){signOut()}}]}].filter(function(G){return G.r.length})},
 pwd:{t:t("acct.pw.title"),up:"acct",g:[{r:[
   {k:"pw",t:t("acct.pw.old"),ph:t("admin.ph.required"),ac:"current-password",get:function(){return pwf().o},set:function(v){pwf().o=v},show:function(){return!!pwf().so},flip:function(){pwf().so=!pwf().so}},
   {k:"pw",t:t("acct.pw.new"),ph:t("admin.ph.pw"),ac:"new-password",get:function(){return pwf().n},set:function(v){pwf().n=v},show:function(){return!!pwf().sn},flip:function(){pwf().sn=!pwf().sn}},
   {k:"pw",t:t("acct.pw.new2"),ph:t("admin.ph.pw"),ac:"new-password",get:function(){return pwf().n2},set:function(v){pwf().n2=v},show:function(){return!!pwf().sn2},flip:function(){pwf().sn2=!pwf().sn2}}],
   n:function(){return terr(pwf().err)||t("acct.pw.note")},err:function(){return!!pwf().err}},
  {r:[{k:"btn",t:pwf().busy?t("common.loading"):t("acct.pw.title"),prim:1,dis:function(){return!!pwf().busy},act:function(){pwgo();return 0}}]}]},
 "switch":{t:t("acct.switch"),up:"acct",hide:!API.caps.demo,g:[{r:USERS.map(function(u){return{k:"radio",t:imesc(u.dn),sub:function(){return t("admin.role."+u.role)+" · "+LANGS[u.lang].self+(u.off?" · "+t("admin.disabledBadge"):"")},dis:function(){return!!u.off},get:function(){return ME_ID===u.id},set:function(){asUser(u.id)}}}).concat([{k:"radio",t:t("acct.signedOut"),get:function(){return!ME_ID&&USERS.length>0},set:function(){asUser(null)}},{k:"radio",t:t("acct.fresh"),sub:t("acct.freshSub"),get:function(){return!USERS.length},set:function(){USERS.length=0;SU.err={};asUser(null)}}]),n:t("acct.switchNote")}]},
 general:{t:t("general.title"),ic:"settings",c:"#8e8e93",d:t(prodBoardOnly()?"general.descB":"general.desc"),g:[
  {r:[{k:"go",t:t("about.title"),to:"about"},{k:"go",t:t("lang.title"),to:"lang",v:function(){return LANGS[LANG].self}}]}].concat(prodBoardOnly()?[]:[   /* 11-21：折叠屏开关只为安卓折叠屏服务，Developer 里不放 */
  {r:[{k:"sw",t:t("device.rail"),get:function(){return R.classList.contains("rail")},set:function(v){S.set.rail=v;try{localStorage.setItem("dq-rail",v?"1":"0")}catch(_){}dqUpd();window.dqTone&&dqTone()}}],
   n:t("device.railNote")}])},
 about:{t:t("about.title"),up:"general",g:[{r:(function(){var a=API.about(),r=[{k:"ro",t:t("about.appVersion"),v:imesc(a.app)},{k:"btn",t:UPD.has&&UPD.srv?t("upd.row",{v:UPD.srv.version||""}):t("upd.check"),act:function(){updCheck(true);return 0}},{k:"ro",t:t("about.server"),v:imesc(a.server)}];if(BUILDCH.tag)r.splice(1,0,{k:"ro",t:t("about.channel"),v:t("about.ch."+BUILDCH.ch)});if(a.memos)r.push({k:"ro",t:t("about.memos"),v:a.memos});r.push({k:"ro",t:t("about.emby"),v:imesc(a.emby)});r.push({k:"ro",t:t("about.build"),v:imesc(BUILDT)});return r})()}]},
 lang:{t:t("lang.title"),up:meU()?"general":undefined,ic:"globe",c:"#0a84ff",g:[{r:CFG.langs.map(function(l){return{k:"radio",t:LANGS[l].self,lang:l,get:function(){return LANG===l},set:function(){var u=meU();if(u){u.lang=l;API.settings.put({lang:l})}else try{localStorage.setItem("dq-lang",l)}catch(_){}LQ=null;setLang(l)}}}),n:t("lang.note")}]},
 appearance:{t:t("appearance.title"),ic:"palette",c:"#0a84ff",d:t("appearance.desc"),g:[
  {r:[{k:"seg",t:t("appearance.theme"),opts:[t("appearance.auto"),t("appearance.light"),t("appearance.dark")],get:function(){return S.set.theme},set:function(j){themeSet(j)}}]},
  {r:[{k:"seg",t:t("appearance.fontsize"),opts:[t("appearance.fs.s"),t("appearance.fs.m"),t("appearance.fs.l"),t("appearance.fs.xl")],get:fzGet,set:fzSet}],n:t("appearance.fontsizeNote")}]},
 notif:{t:t("notif.title"),ic:"bell",c:"#ff3b30",d:t("notif.desc"),load:function(){return API.push.loadDevices()},g:pushRows().concat(pushDevs(),API.caps.chat?[
  {pre:function(){return API.push.on()?"":t("notif.devOff")},t:t("svc.chat"),r:[pushSw("push.chat.member",t("notif.chat.member")),pushSw("push.chat.notify",t("notif.chat.notify")),pushSw("push.chat.assistant",t("notif.chat.assistant"))]}]:[],cfPushGroups(),[
  {pre:function(){return API.caps.chat||API.push.on()||!API.push.enabled()?"":t("notif.devOff")},t:t("svc.posts"),r:[pushSw("push.posts.new",t("notif.posts.new")),pushSw("push.posts.comment",t("notif.posts.comment")),pushSw("push.posts.mention",t("notif.posts.mention")),pushSw("push.posts.reaction",t("notif.posts.reaction"))]},
  {r:[pushSw("push.preview",t("notif.preview"))],n:t("notif.previewNote")}])},
 photos:{t:t("svc.photos"),ic:"image",c:"#ff9f0a",d:t("photos.set.desc"),g:[
  {t:t("photos.set.badges"),r:[sxnb(t("photos.set.badgeGrid"),"0-0"),sxnb(t("photos.set.badgeFolders"),"0-1"),sxnb(t("photos.set.badgeFav"),"0-3"),{k:"sw",t:t("photos.set.badgeViewer"),get:function(){return S.set.bigbadge},set:function(v){S.set.bigbadge=v}}],
   n:t("photos.set.badgeNote")},
  {t:t("photos.set.video"),r:[{k:"sw",t:t("b100.auto"),get:function(){return b100auto()},set:function(v){b100set(v)}}],n:t("b100.autoNote")},
  {r:[{k:"ro",t:t("photos.set.viewed"),v:t("photos.set.viewedV")}],n:t("photos.set.viewedNote")}]},
 swipe:{t:t("photos.view.swipe"),ic:"gallery-vertical-end",c:"#af52de",d:t("swipe.set.desc"),g:[
  {r:[{k:"ro",t:t("swipe.set.perSet"),v:"40"},{k:"go",t:t("swipe.off.title"),to:"offline",v:API.live?offtext:sxoff}]}]},
 offline:{t:t("swipe.off.title"),up:"swipe",load:API.live?offest:undefined,g:API.live?sxoffg():[
  {r:[{k:"ro",t:t("swipe.set.status"),v:sxoff},{k:"ro",t:t("swipe.set.used"),v:funit(312,"megabyte")}],n:t("swipe.set.offNote")},
  {r:[{k:"btn",t:t("swipe.set.clear"),red:1,act:function(){var S2=sets();for(var m in S2)S2[m].forEach(function(s){s.off=0;s.dl=0});offpaint();toast(t("swipe.set.cleared"));return 1}}]}]},
 offmax:{t:t("swipe.set.max"),up:"offline",hide:!API.live,g:[{r:[200,500,1024,2048].map(function(n){return{k:"radio",t:offmb(n),get:function(){return(S.set.offmax||500)===n},set:function(){S.set.offmax=n;API.prefs.save();offenforce();offkick()}}}),n:t("swipe.set.maxNote")}]},
 video:{t:t("svc.videos"),ic:"clapperboard",c:"#ff3b30",d:t("video.set.desc"),g:[
  {r:[{k:"sw",t:t("video.autoNext"),get:function(){return S.set.auto},set:episodeSavePreference},{k:"go",t:t("video.set.quality"),to:"quality",v:function(){return qlab(V.qual)}}]},
  {r:[{k:"ro",t:t("video.set.rw"),v:funit(10,"second")},{k:"ro",t:t("video.set.ff"),v:funit(15,"second")}]}]},
 quality:{t:t("video.set.quality"),up:"video",g:[{r:QUAL.map(function(q){return{k:"radio",t:qlab(q),get:function(){return V.qual===q},set:function(){V.qual=q;try{wsync()}catch(_){}}}}),   /* 和播放器的画质按钮同一个 V.qual */
  n:t("video.set.qualNote")}]},
 posts:{t:t("svc.posts"),ic:"message-circle",c:"#34c759",d:t("posts.set.desc"),g:[
  {t:t("posts.set.vis"),r:SXVIS.map(function(x,j){return{k:"radio",t:t(x),get:function(){return S.set.postvis===j},set:function(){S.set.postvis=j;API.settings.put({post_visibility:VISK[j]})}}}),n:t("posts.set.visNote")},
  {t:t("posts.set.sort"),r:["desc","asc"].map(function(o){return{k:"radio",t:t("posts.sort."+o),get:function(){return(S.set.postsort||"desc")===o},set:function(){S.set.postsort=o;API.settings.put({post_sort:o});PS.key=null;if(S.g===2)draw(true)}}}),n:t("posts.set.sortNote")}].concat(sxgeo())},
 mapapp:{t:t("geo.set.mapApp"),up:"posts",g:[{r:["auto","apple","google"].map(function(x){return{k:"radio",t:t("geo.app."+x),get:function(){return(S.set.mapapp||"auto")===x},set:function(){S.set.mapapp=x;API.settings.put({location_map_app:x})}}}),n:t("geo.set.mapAppNote")}]},
 geoadm:{t:t("geo.adm.title"),ic:"map-pin",c:"#ff3b30",d:t("geo.adm.desc"),admin:1,load:function(){return API.geo.admin().then(function(r){GEO.adm=r.geo;return true})},g:sxgeoadm()},
 memoset:{t:t("memo.title"),ic:"newspaper",c:"#34c759",d:t("memo.desc"),admin:1,load:function(){return API.posts.memoLoad()},g:memogroups()},
 chat:{t:t("svc.chat"),ic:"message-circle",c:"#5e5ce6",d:t("chat.set.desc"),hide:!API.caps.chat,g:[
  {t:t("chat.set.voice"),r:[].concat([   /* 后端没开转文字：不显示这一项 */
     {k:"sw",t:t("chat.set.autoplay"),get:function(){return!!S.set.chatauto},set:function(v){imsetk("auto",v)}}]),
   n:t("chat.set.voiceNote")},
  {t:t("chat.set.notif"),r:[{k:"sw",t:t("chat.set.muteNotice"),get:function(){return!!S.set.chatnmute},set:function(v){imsetk("nmute",v)}},
     {k:"go",t:t("chat.set.pushLink"),to:"notif"}],n:t("chat.set.notifNote")},
  {r:[{k:"sw",t:tk("settings.user.chat.effects.label"),get:function(){return S.set.chatfx!==false},set:function(v){imsetk("fx",v)}}],n:tk("settings.user.chat.effects.help")},
  {t:t("chat.set.enter"),r:[{k:"radio",t:t("chat.set.enterSend"),get:function(){return!S.set.chatenter},set:function(){imsetk("enter",0)}},{k:"radio",t:t("chat.set.enterNewline"),get:function(){return S.set.chatenter===1},set:function(){imsetk("enter",1)}}],
   n:t("chat.set.enterNote")}]},
 chatadm:{t:t("chat.adm.title"),ic:"sparkles",c:"#5e5ce6",d:t("chat.adm.desc"),admin:1,hide:!API.caps.chat,load:caLoad,g:cagroups()},
 net:{t:t("net.title"),ic:"wifi",c:"#30b0c7",d:t("net.desc"),g:[
  {r:[{k:"ro",t:t("net.current"),v:function(){return{cellular:t("net.cellular"),wifi:"Wi‑Fi",other:t("net.otherType")}[netkind()]||t("net.unknown")}},
      {k:"sw",t:t("net.cellOrig"),get:function(){return S.set.cell},set:function(v){S.set.cell=v},dis:function(){return!netkind()}}],
   n:function(){return netkind()?t("net.cellNote"):t("net.cellNoteNA")}},
  {r:[{k:"ro",t:t("net.cache"),v:funit(1.8,"gigabyte")},{k:"btn",t:t("net.clearCache"),act:function(){toast(t("net.cleared"))}}]}]},
 admin:{t:t("admin.title"),ic:"shield",c:"#636366",d:t("admin.desc"),admin:1,g:[
  {r:[{k:"go",t:t("admin.users"),to:"users"},{k:"go",t:t("admin.addUser"),to:"adduser"},{k:"go",t:t("admin.svcNames"),to:"svcnames"}]}]},
 users:{t:t("admin.users"),up:"admin",admin:1,load:function(){return API.users.load()},g:[{r:USERS.map(function(u){return{k:"user",u:u,to:"user-"+u.id}})},{r:[{k:"go",t:t("admin.addUser"),to:"adduser"}]}]},
 adduser:{t:t("admin.addUser"),up:"users",admin:1,g:[
  {r:[{k:"in",t:t("admin.f.un"),ph:t("admin.ph.required"),nocap:1,get:function(){return uform().un},set:function(v){uform().un=v}},
      {k:"in",t:t("admin.f.dn"),ph:t("admin.ph.optional"),get:function(){return uform().dn},set:function(v){uform().dn=v}}],n:function(){return terr(uform().err.un)},err:function(){return!!uform().err.un}},
  {r:[{k:"pw",t:t("admin.f.pw"),ph:t("admin.ph.pw"),get:function(){return uform().pw},set:function(v){uform().pw=v},show:function(){return uform().show},flip:function(){uform().show=!uform().show}}],
   n:function(){return terr(uform().err.pw)||t("admin.pwHint")},err:function(){return!!uform().err.pw}},
  {r:[{k:"seg",t:t("admin.f.role"),opts:[t("admin.role.member"),t("admin.role.admin")],get:function(){return uform().role==="admin"?1:0},set:function(j){uform().role=j?"admin":"member"}}]},
  {t:t("admin.f.lang"),r:CFG.langs.map(function(l){return{k:"radio",t:LANGS[l].self,lang:l,get:function(){return uform().lang===l},set:function(){uform().lang=l}}}),n:t("admin.langDefault",{lang:LANGS[CFG.defaultLang].self})},
  {r:[{k:"btn",t:t("admin.addUser"),prim:1,act:function(){uadd()}}]}]},
 media:{t:t("media.title"),ic:"server",c:"#5856d6",d:t("media.desc"),admin:1,load:function(){return API.media.load()},g:mgroups()},
 medphoto:{t:t("media.photoLib"),up:"media",admin:1,g:[{r:[{k:"radio",t:t("media.none"),get:function(){return!MS.photo},set:function(){MS.photo=null;msave("photo")}}].concat(LIBS.filter(function(L){return L.ty==="homevideos"}).map(function(L){   /* 只列「家庭照片与视频」类型的库 */
   return{k:"radio",t:glb(L.id)+imesc(L.n),get:function(){return MS.photo===L.id},set:function(){if(MS.photo!==L.id){MS.photo=L.id;msave("photo")}}}})),n:t("media.photoLibNote")}].concat(MS.photo&&mlib(MS.photo)?[{t:t("media.pub.title"),r:[mpubrow(mlib(MS.photo))],n:t("media.pub.note")}]:[])},
 medvideo:{t:t("media.videoLibs"),up:"media",admin:1,g:[{r:mvrows(),n:t("media.videoLibsNote")}].concat(MS.vids.length?[{t:t("media.pub.title"),r:MS.vids.filter(mlib).map(function(id){return mpubrow(mlib(id))}),n:t("media.pub.note")}]:[])},
 embybind:{t:t("acct.emby.bind"),up:"acct",hide:true,g:[
  {r:[{k:"in",t:t("acct.emby.f.un"),ph:t("admin.ph.required"),nocap:1,get:function(){return bform().un},set:function(v){bform().un=v}},
      {k:"pw",t:t("login.password"),ph:t("admin.ph.required"),ac:"current-password",get:function(){return bform().pw},set:function(v){bform().pw=v},show:function(){return bform().show},flip:function(){bform().show=!bform().show}}],
   n:function(){return terr(bform().err)||t("acct.emby.f.note")},err:function(){return!!bform().err}},
  {r:[{k:"btn",t:t("acct.emby.linkBtn"),prim:1,dis:function(){return!!bform().busy},act:function(){mbind()}}]}]},
 svcnames:{t:t("admin.svcNames"),up:"admin",admin:1,g:SVCS.map(function(id){return{t:imesc(svc(id)),r:CFG.langs.map(function(l){return{k:"ro",t:LANGS[l].self,lang:l,v:imesc(svc(id,l))}}).concat([{k:"ro",t:t("admin.svcAddr"),v:imesc(rhref([id]).replace(/\?.*$/,"")+"/")}]),n:svcCustom(id)?t("admin.svcCustom"):t("admin.svcDefault")}}).concat([{r:[],n:t("admin.svcNote")}])}};
 USERS.forEach(function(u){P["user-"+u.id]=upage(u)});sx6inst(P);sx6(P);phxSx(P);vxSx(P);sx68(P);sx72(P);sxOps(P);familySharingSettings(P);SXP=P}
/*@@seg:j3*/
function sxv(v){return typeof v==="function"?v():v}
function sxchain(k){var a=[];while(k&&SXP[k]){a.unshift(k);k=SXP[k].up}return a}
function sxic(P){return'<span class="sxi" style="background:'+P.c+'">'+IC["sx_"+P.ic]+"</span>"}
function sxrow(pk,gi,ri,x){var id=pk+"."+gi+"."+ri,tt=sxv(x.t),L='<span class="sxt" id="sxl-'+id+'"'+(x.lang?' lang="'+LANGS[x.lang].html+'"':"")+">"+tt+"</span>",dis=!!(x.dis&&x.dis());if(SXK6[x.k])return SXK6[x.k](id,L,x,dis);
 if(x.k==="sw")return'<div class="li">'+L+'<button class="sw" role="switch" data-sx="'+id+'" aria-checked="'+!!x.get()+'" aria-labelledby="sxl-'+id+'"'+(dis?" disabled":"")+"></button></div>";
 if(x.k==="seg")return'<div class="li">'+L+segm({id:"sx-"+id,aria:String(tt).replace(/<[^>]*>/g,""),dis:dis,opts:x.opts.map(function(o,j){return{k:{"data-sx":id,"data-j":j},t:o,on:j===x.get()}})})+"</div>";
 if(x.k==="in")return'<label class="li sxin">'+L+'<input data-sxin="'+id+'" type="'+(x.type||"text")+'" value="'+imesc(x.get())+'" placeholder="'+(x.ph||"")+'" aria-labelledby="sxl-'+id+'" autocomplete="off"'+(x.nocap?' autocapitalize="off" spellcheck="false"':"")+"></label>";
 if(x.k==="pw"){var sh=x.show();return'<label class="li sxin">'+L+'<input data-sxin="'+id+'" type="'+(sh?"text":"password")+'" value="'+imesc(x.get())+'" placeholder="'+(x.ph||"")+'" aria-labelledby="sxl-'+id+'" autocomplete="'+(x.ac||"new-password")+'"><button class="eye" data-sx="'+id+'" aria-label="'+(sh?t("admin.pwHide"):t("admin.pwShow"))+'" aria-pressed="'+sh+'">'+(sh?IC.eyeoff:IC.eye)+"</button></label>"}
 if(x.k==="user"){var u=x.u;return'<button class="li sxu" data-sx="'+id+'">'+uav(u)+'<span class="sxt"><b>'+imesc(u.dn)+"</b><small>@"+imesc(u.un)+" · "+LANGS[u.lang].self+"</small></span>"+ubadges(u)+CHV.replace('class="ic','class="ic sxc')+"</button>"}
 if(x.k==="go")return'<button class="li" data-sx="'+id+'"'+(dis?' aria-disabled="true"':"")+">"+L+(x.v?"<small>"+sxv(x.v)+"</small>":"")+CHV.replace('class="ic','class="ic sxc')+"</button>";
 if(x.k==="ro")return'<div class="li" role="group" aria-labelledby="sxl-'+id+'">'+L+"<small>"+sxv(x.v)+"</small></div>";
 if(x.k==="btn")return'<button class="li sxb'+(x.red?" red":"")+(x.prim?" prim":"")+'" data-sx="'+id+'"'+(dis?' aria-disabled="true"':"")+">"+L+"</button>";
 if(x.k==="lib"){var Lb=x.L,ok=!!LIBOK[Lb.ty],on=MS.vids.indexOf(Lb.id),nn=MS.vids.length,mv=function(dl,ic,lab,off){return'<button class="sxmv" data-sx="'+id+'" data-lib="'+Lb.id+'" data-lb="'+dl+'" aria-label="'+lab+'"'+(off?" disabled":"")+">"+ic+"</button>"};
  return'<div class="li sxlib'+(ok?"":" no")+'"><button class="sxlt" data-sx="'+id+'" data-lib="'+Lb.id+'" data-lb="0" role="checkbox" aria-checked="'+(on>=0)+'"'+(ok?"":" disabled")+'><span class="sxck">'+IC.chk+"</span>"+'<span class="sxt" id="sxl-'+id+'">'+glb(Lb.id)+tt+(ok?"":"<small>"+t("media.unsupported")+"</small>")+"</span></button>"+
   '<span class="sxbd">'+t("media.ty."+Lb.ty)+"</span>"+(on>=0?mv(-1,IC.up,t("media.moveUp"),on===0)+mv(1,IC.down,t("media.moveDown"),on===nn-1):"")+"</div>"}
 if(x.k==="raw")return x.h();
 if(x.k==="act")return'<div class="li"><span class="sxt" id="sxl-'+id+'">'+tt+(x.sub?"<small>"+sxv(x.sub)+"</small>":"")+"</span>"+(x.bt?'<button class="sxmini'+(x.acc?" acc":"")+'" data-sx="'+id+'">'+x.bt+"</button>":"")+"</div>";   /* 一行带一个小按钮（例如推送设备的「移除」） */
 if(x.k==="radio")return'<button class="li" role="radio" data-sx="'+id+'" aria-checked="'+!!x.get()+'"'+(dis?' aria-disabled="true"':"")+">"+L+(x.sub?"<small>"+sxv(x.sub)+"</small>":"")+IC.chk+"</button>";
 return""}
function sxbody(pk){var P=SXP[pk],h=P.hdr?P.hdr():P.up?"":'<div class="sxhc">'+sxic(P)+"<b>"+P.t+"</b>"+(P.d?"<p>"+P.d+"</p>":"")+"</div>";   /* 类别页顶上是头卡；细项页没有（用户详情页有自己的头卡） */
 P.g.forEach(function(G,gi){var rad=G.r.length&&G.r.every(function(x){return x.k==="radio"}),pre=G.pre&&sxv(G.pre),nn=G.n&&sxv(G.n);
  h+='<div class="sxg'+(G.dim?" dim":"")+(!G.r.length&&G.t&&!nn&&!pre?" sxhd":"")+'">'+(pre?'<div class="gn pre">'+pre+"</div>":"")+(G.t?'<div class="gt">'+G.t+"</div>":"")+(G.r.length?'<div class="grp"'+(rad?' role="radiogroup" aria-label="'+(G.t||P.t)+'"':"")+">"+G.r.map(function(x,ri){return sxrow(pk,gi,ri,x)}).join("")+"</div>":"")+(nn?'<div class="gn'+(G.err&&G.err()?" err":"")+'"'+(G.err&&G.err()?' role="alert"':"")+">"+nn+"</div>":"")+"</div>"});
 return h}
/* 根的列表：账号卡＋分组的类别。cur＝宽屏时高亮的类别。有搜索词时换成搜索结果 */
function sxlist(wide,cur){if(SX.q)return sxfind(SX.q);
 if(!meU())return'<button class="grp sxa" data-lgin="1"><i class="sxav" aria-hidden="true">'+IC.login2+"</i><span><b>"+t("guest.signIn")+"</b><small>"+t("guest.signInSub")+"</small></span></button>"+   /* 访客：设置只有「语言」「外观」 */
  '<div class="sxg"><div class="'+(wide?"sxside":"grp")+'">'+["lang","appearance"].map(function(k){var P=SXP[k],on=k===cur;return'<button class="li'+(on?" on":"")+'" data-sxgo="'+k+'"'+(on?' aria-current="page"':"")+">"+sxic(P)+'<span class="sxt">'+P.t+"</span>"+(wide?"":CHV.replace('class="ic','class="ic sxc'))+"</button>"}).join("")+"</div></div>";
 var a=cur==="acct",me=meU()||{dn:"?",un:""},h='<button class="grp sxa'+(a?" on":"")+'" data-sxgo="acct"'+(a?' aria-current="page"':"")+'><i class="sxav" aria-hidden="true">'+imesc(String(me.dn).charAt(0))+"</i><span><b>"+imesc(me.dn)+"</b><small>"+(mbound()?t("acct.card.bound"):t("acct.card.unbound"))+"</small></span>"+(wide?"":CHV.replace('class="ic','class="ic sxc'))+"</button>";
 SXROOT.forEach(function(L){L=L.filter(function(k){return(!SXP[k].admin||isAdmin())&&!SXP[k].hide});if(!L.length)return;h+='<div class="sxg"><div class="'+(wide?"sxside":"grp")+'">'+L.map(function(k){var P=SXP[k],on=k===cur;
   return'<button class="li'+(on?" on":"")+'" data-sxgo="'+k+'"'+(on?' aria-current="page"':"")+">"+sxic(P)+'<span class="sxt">'+P.t+"</span>"+(wide?"":CHV.replace('class="ic','class="ic sxc'))+"</button>"}).join("")+"</div></div>"});
 return h}
/* 搜索：在所有页名和行名里做包含匹配，结果列成一组，点了进到那一项所在的页 */
function sxfind(q){q=q.toLowerCase();var out=[],ok=function(k){return sxchain(k).every(function(x){return(!SXP[x].admin||isAdmin())&&!SXP[x].hide})};
 Object.keys(SXP).forEach(function(k){if(!ok(k))return;var P=SXP[k],where=sxchain(k).map(function(x){return SXP[x].t}).join(" › ");
  if(P.t.toLowerCase().indexOf(q)>=0)out.push([P.t,k,sxchain(k).slice(0,-1).map(function(x){return SXP[x].t}).join(" › ")||t("settings.title")]);
  P.g.forEach(function(G){G.r.forEach(function(x){if(x.t==null)return;var s=String(sxv(x.t));if(x.k!=="go"&&s.toLowerCase().indexOf(q)>=0)out.push([s,k,where])})})});
 if(!out.length)return'<div class="gn">'+t("settings.notFound",{q:imesc(q)})+"</div>";
 return'<div class="gt">'+t("settings.results")+'</div><div class="grp">'+out.map(function(r){return'<button class="li" data-sxgo="'+r[1]+'"><span class="sxt">'+r[0]+"</span><small>"+r[2]+"</small></button>"}).join("")+"</div>"}
function sxsearch(){return'<label class="sxq">'+IC.find+'<input id="sxq" type="search" placeholder="'+t("common.search")+'" aria-label="'+t("settings.search")+'" value="'+SX.q.replace(/"/g,"&quot;")+'"></label>'}
/* 一层页面。宽屏右栏的类别页没有顶栏；再往下一层才出现返回按钮和居中标题 */
function sxpane(path,wide){var pk=path[path.length-1],head,body;
 if(!pk){head='<button class="glass round press" data-sxback="1" aria-label="'+t("settings.close")+'">'+IC.back+"</button>";body='<h1 class="sxbig">'+t("settings.title")+"</h1>"+sxsearch()+'<div id="sxlist">'+sxlist(false)+"</div>"}
 else{head=(!wide||path.length>1?'<button class="glass round press" data-sxback="1" aria-label="'+t("common.back")+'">'+IC.back+"</button>":"")+(SXP[pk].up?'<b class="glass cap txt">'+SXP[pk].t+"</b>":"");body=sxbody(pk)}
 return'<div class="sxp" data-pk="'+(pk||"")+'"><div class="sxh">'+head+'</div><div class="sxs"><div class="sxw">'+body+"</div></div></div>"}
function sxwide(){return dqAtLeast("m")}   /* 宽窄只问底座档位（tier.js）：中档起为宽（原 620，现 600，设备尺寸里没有落在 600–619 的） */
/* 画出当前位置。dir：1 进下一层（从右滑入）、-1 回上一层、0 原地重画（保留滚动位置） */
function sxdraw(dir){var el=$("sx");if(!el)return;if(!SX.path.every(function(k){return SXP[k]&&(!SXP[k].admin||isAdmin())&&!SXP[k].hide})||!meU()&&SX.path.length&&!{lang:1,appearance:1}[SX.path[0]])SX.path=[];   /* 页面不在了、或不是管理员：回根 */
 var wide=sxwide(),path=wide&&!SX.path.length?[meU()?"general":"appearance"]:SX.path,
  same=SX.wide===wide&&el.firstChild;SX.wide=wide;
 var pk0=path[path.length-1];if(!pk0)SX.ld=null;else if(SX.ld!==pk0){SX.ld=pk0;var P0=SXP[pk0];if(P0&&P0.load)P0.load().then(function(ch){if(ch&&$("sx")){sxmk();sxdraw(0)}},function(e){if($("sx"))toast(errText(e))})}   /* 进到要从后端取数据的页面（用户列表、媒体来源、推送设备）：取一次再重画 */el.classList.toggle("wide",wide);
 if(!same){el.innerHTML=wide?'<div class="sxl"><div class="sxp"><div class="sxh"><button class="glass round press" data-sxclose="1" aria-label="'+t("settings.close")+'">'+IC.x+'</button><b class="glass cap txt">'+t("settings.title")+'</b></div><div class="sxs">'+sxsearch()+'<div id="sxlist"></div></div></div></div><div class="sxr"></div>':"";dir=0}
 var host=wide?el.querySelector(".sxr"):el,old=host.querySelector(".sxp:not(.out-l):not(.out-r)"),tmp=document.createElement("div");tmp.innerHTML=sxpane(path,wide);var nw=tmp.firstChild;
 if(wide)$("sxlist").innerHTML=sxlist(true,path[0]);
 if(old&&!dir&&old.dataset.pk===nw.dataset.pk){var st=old.querySelector(".sxs").scrollTop;host.replaceChild(nw,old);nw.querySelector(".sxs").scrollTop=st}
 else{[].forEach.call(host.querySelectorAll(".out-l,.out-r"),function(x){x.remove()});host.appendChild(nw);
  if(old){if(dir&&!matchMedia("(prefers-reduced-motion:reduce)").matches){old.classList.add(dir>0?"out-l":"out-r");nw.classList.add(dir>0?"in-r":"in-l");setTimeout(function(){old.remove()},260)}else old.remove()}}
 glassUp();rsync();sxoRefocus()}
function sxgo(path,dir){SX.path=path;sxdraw(dir)}
function sxback(){var n=SX.path.length;if(n>(SX.wide?1:0))sxgo(SX.path.slice(0,-1),-1);else shut()}
function settingsPage(path){S.set.rail=R.classList.contains("rail");SX.ld=null;if(S.set.postvis==null)S.set.postvis=1;
 var p=path||[],k=p[p.length-1];SX.path=SXP[k]&&sxchain(k).every(function(x){return!SXP[x].admin||isAdmin()})?sxchain(k):[];SX.q="";SX.wide=null;
 ov('<section class="sx" id="sx" role="dialog" aria-modal="true" aria-label="'+t("settings.title")+'"></section>');sxdraw(0)}
function sxclick(b){var d=b.dataset;
 if(d.sxback){sxback();return 1}if(d.sxclose){shut();return 1}
 if(d.sxgo){var fromq=!!SX.q;if(fromq){SX.q="";var qi=$("sxq");if(qi)qi.value=""}sxgo(sxchain(d.sxgo),SX.wide?(fromq&&sxchain(d.sxgo).length>1?0:0):1);return 1}
 if(d.sx==null)return 0;var a=d.sx.split("."),x=SXP[a[0]].g[+a[1]].r[+a[2]];
 if(x.k==="sw"){if(b.disabled)return 1;x.set(!x.get());b.setAttribute("aria-checked",!!x.get());if(x.redraw)sxdraw(0)}
 else if(x.k==="pw"){x.flip();var ip=b.parentNode.querySelector("input"),sh=x.show();ip.type=sh?"text":"password";b.innerHTML=sh?IC.eyeoff:IC.eye;b.setAttribute("aria-pressed",sh);b.setAttribute("aria-label",sh?t("admin.pwHide"):t("admin.pwShow"))}
 else if(x.k==="user")sxgo(sxchain(x.to),1);
 else if(x.k==="seg"){if(x.dis&&x.dis())return 1;x.set(+d.j)}
 else if(x.k==="go"){if(x.dis&&x.dis())return 1;sxgo(sxchain(x.to),1)}
 else if(x.k==="lib"){var Lb=x.L,i=MS.vids.indexOf(Lb.id),dl=+d.lb;if(!LIBOK[Lb.ty]||b.disabled)return 1;
  if(!dl){if(i>=0)MS.vids.splice(i,1);else MS.vids.push(Lb.id)}else{var j2=i+dl;if(i<0||j2<0||j2>=MS.vids.length)return 1;MS.vids.splice(i,1);MS.vids.splice(j2,0,Lb.id)}
  msave("videos");sxdraw(0);var nb=document.querySelector('#sx [data-lib="'+Lb.id+'"][data-lb="'+d.lb+'"]');if(nb&&!nb.disabled)nb.focus({preventScroll:true})}
 else if(x.k==="radio"){if(x.dis&&x.dis())return 1;x.set();sxdraw(0)}
 else if(x.k==="btn"){if(x.dis&&x.dis())return 1;if(x.act())sxdraw(0)}
 else if(x.k==="act")x.act();
 else if(x.k==="sec"||x.k==="img"||x.k==="ops"){if(!b.disabled)x.act(d.sa,b)}
 API.prefs.save();return 1}
document.addEventListener("input",function(e){var tg=e.target;if(tg.dataset&&tg.dataset.sxin){var a=tg.dataset.sxin.split("."),P=SXP[a[0]],x=P&&P.g[+a[1]].r[+a[2]];if(x)x.set(tg.value);return}
 if(tg.id!=="sxq")return;SX.q=tg.value.trim();var l=$("sxlist");if(l)l.innerHTML=sxlist(SX.wide,SX.wide?(SX.path[0]||"general"):null)});
document.addEventListener("change",function(e){var tg=e.target;if(!tg.dataset||!tg.dataset.sxin)return;var a=tg.dataset.sxin.split("."),P=SXP[a[0]],x=P&&P.g[+a[1]].r[+a[2]];if(x&&x.commit)x.commit(tg.value)});   /* 要存到后端的输入框：改完（失焦、回车）才存 */
document.addEventListener("keydown",function(e){var tg=e.target;if(e.key!=="Enter"||!tg.dataset||!tg.dataset.sxin)return;var pk=tg.dataset.sxin.split(".")[0];
 if(pk==="adduser"){e.preventDefault();uadd()}else if(pk==="pwd"){e.preventDefault();pwgo()}else if(pk==="embybind"){e.preventDefault();mbind()}else if(pk==="media"){e.preventDefault();mconnect()}});
addEventListener("keydown",function(e){if(e.key!=="Escape"||!$("sx"))return;var qi=$("sxq");if(qi&&document.activeElement===qi&&qi.value){qi.value="";SX.q="";sxdraw(0);return}sxback()});   /* Esc：返回上一层，根层关闭 */
document.addEventListener("dqresize",function(){if($("sx")&&sxwide()!==SX.wide)sxdraw(0)});   /* 宽窄切换：同一位置换一种摆法 */
/*@@seg:j4*/
/* ---- 设置里的范围滑块（schema kind:"range"）：两端图标、刻度点、刻度名作 aria-valuetext；glass 另有实时预览卡 ---- */
var SXR={};
/* 液态玻璃是一个标量设置：连续拖动时只串行写最后一个待选值，中间值合并掉。
   保存期间不重画设置页，避免重绘把手指最后停留的预览档位冲掉；远端变更仍走 SSE。 */
var glassWrite=null,glassWanted=null;
function glassSave(value){
 glassWanted=glassVal(value,GL.v);
 if(!glassWrite)glassWrite=glassWritePending();
 return glassWrite;
}
async function glassWritePending(){
 var submitted;
 try{
  while(glassWanted!==null){
   submitted=glassWanted;
   glassWanted=null;
   var result;
   try{
    result=await API.b6.instPut("appearance",{glass:submitted});
   }catch(error){
    if(glassWanted!==null)continue;
    INS.err["appearance.glass"]=error.reason?[K("sx.err.reason"),{msg:errText(error),why:tk("err.reason."+error.reason,error.reason)}]:ekey(error);
    throw error;
   }
   INS.vals.appearance=result;
   INS.err["appearance.glass"]=null;
   insself("appearance");
   glassSet(result.values.glass,{ack:true});
   // The self-broadcast compares the public config snapshot. Acknowledging
   // this one field avoids rebuilding the board and replacing the slider.
   if(API.live && window.CFGJ){
    var snapshot=JSON.parse(window.CFGJ);
    snapshot.theme=snapshot.theme||{};snapshot.theme.glass=GL.v;
    window.CFGJ=JSON.stringify(snapshot);
    glassCfgWrite(snapshot);
   }
   if(glassWanted===GL.v)glassWanted=null;
  }
  toast(t("sx.saved"));
 }finally{
  glassWrite=null;
  // Replacing an input during the next gesture loses native pointer capture.
  if(!GL.dragging){
   glassPreview(null);
   var sliderFocused=document.activeElement && document.activeElement.matches("input[data-sxr]");
   sxmk();
   sxdraw(0);
   if(sliderFocused){
    var slider=document.querySelector("#sx input[data-sxr]");
    if(slider)slider.focus({preventScroll:true});
   }
  }
 }
}
var GLIC={clear:'<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="7" width="13" height="13" rx="3.5"/><rect x="8" y="3" width="13" height="13" rx="3.5"/></svg>',
 solid:'<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="7" width="13" height="13" rx="3.5" fill="currentColor" stroke="none" opacity=".55"/><rect x="8" y="3" width="13" height="13" rx="3.5" fill="currentColor" stroke="none"/></svg>'};
function sxrStop(it,v){if(it.key==="glass")return String(Math.round(v))+"%";var s=(it.stops||[]).filter(function(x){return x.value===v})[0];return s?tk(s.labelKey,String(v)):String(v)}
function glassCard(){return'<div class="glpv" aria-hidden="true"><div class="glpvbg"><p>'+imesc(t("gl.prev.text"))+"</p><p>"+imesc(t("gl.prev.text2"))+'</p></div>'+
  '<span class="glass round glpvb">'+IC.heart+'</span><span class="glass cap glpvs">'+IC.find+"<span>"+imesc(t("common.search"))+"</span></span></div>"}
function sxRangeRow(id,L,x,dis){var it=x.it,v=+x.get();if(isNaN(v))v=it["default"]!=null?it["default"]:it.min;SXR[id]=x;var stops=it.stops||[];
 return'<div class="li sxrng'+(dis?" dim":"")+'"><div class="rngh">'+L+'<b class="rngv" id="sxrv-'+id+'">'+imesc(sxrStop(it,v))+"</b></div>"+(it.key==="glass"?glassCard():"")+
  '<div class="rngw"><span class="rngi">'+(it.key==="glass"?GLIC.clear:"")+'</span><div class="rngt"><input type="range" data-sxr="'+id+'" min="'+it.min+'" max="'+it.max+'" step="'+(it.step||1)+'" value="'+v+'" aria-labelledby="sxl-'+id+'" aria-valuetext="'+imesc(sxrStop(it,v))+'"'+(dis?" disabled":"")+">"+
  '<div class="rngd" aria-hidden="true">'+stops.map(function(s){return'<i data-v="'+s.value+'"'+(s.value===v?' class="on"':"")+"></i>"}).join("")+'</div></div><span class="rngi">'+(it.key==="glass"?GLIC.solid:"")+"</span></div>"+(it.key==="glass"?'<div class="vorlb glassrange-labels"><span>'+imesc(t("settings.instance.appearance.glass.edge.clear"))+'</span><span>'+imesc(t("settings.instance.appearance.glass.edge.tint"))+'</span></div>':"")+"</div>"}
setTimeout(function(){SXK6.range=sxRangeRow},0);   /* SXK6 在后面才定义：等整段脚本跑完再登记 */
function sxrUpd(e,final){
 var el=e.target;
 if(!el.matches || !el.matches("input[data-sxr]"))return;
 var x=SXR[el.dataset.sxr];if(!x)return;
 var v=+el.value, lab=sxrStop(x.it,v);
 el.setAttribute("aria-valuetext",lab);
 var b=document.getElementById("sxrv-"+el.dataset.sxr);if(b)b.textContent=lab;
 [].forEach.call(el.parentNode.querySelectorAll(".rngd i"),function(i){i.classList.toggle("on",+i.dataset.v===v)});
 if(x.it.key!=="glass"){if(final&&v!==Number(x.get()))x.save(v);return}
 glassPreview(v);
 if(!final)return;
 GL.dragging=false; GL.activePointer=null;
 if(glassWrite || v!==GL.v)x.save(v).catch(noop);
 else glassPreview(null);
}
document.addEventListener("input",function(e){sxrUpd(e,false)});
document.addEventListener("change",function(e){sxrUpd(e,true)});
document.addEventListener("pointerdown",function(e){
 var el=e.target,x=el.dataset&&SXR[el.dataset.sxr];
 if(!x || x.it.key!=="glass")return;
 GL.dragging=true;GL.activePointer=e.pointerId;
 if(GL.prev===null)glassPreview(GL.v);
},true);
function glassPointerEnd(e){
 if(GL.activePointer!==e.pointerId)return;
 // The native change event runs after pointerup. A tap on the thumb can omit it.
 setTimeout(function(){
  if(GL.activePointer!==e.pointerId)return;
  GL.activePointer=null;GL.dragging=false;
  if(!glassWrite){glassPreview(null);glassRestoreSlider(GL.v)}
 },0);
}
document.addEventListener("pointerup",glassPointerEnd,true);
document.addEventListener("pointercancel",glassPointerEnd,true);
function glassRestoreSlider(value){
 var host=$("sx");if(!host)return;var input=null;
 [].forEach.call(host.querySelectorAll("input[data-sxr]"),function(el){var x=SXR[el.dataset.sxr];if(!input&&x&&x.it.key==="glass")input=el});
 if(!input)return;var v=glassVal(value,GL.v),lab=sxrStop({key:"glass"},v);input.value=String(v);input.setAttribute("aria-valuetext",lab);
 var b=document.getElementById("sxrv-"+input.dataset.sxr);if(b)b.textContent=lab;
 [].forEach.call(input.parentNode.querySelectorAll(".rngd i"),function(i){i.classList.toggle("on",+i.dataset.v===v)});
}
/* SSE/config pulls may redraw the whole settings pane while the pointer is down.
   Let the normal redraw happen, then restore only the active continuous preview. */
var glassSxdraw=sxdraw;
sxdraw=function(dir){if(GL.dragging)return;var keep=glassSettingsBusy(),value=GL.prev,result=glassSxdraw.apply(this,arguments);if(keep&&value!=null)glassRestoreSlider(value);return result};
IC.ordgrip={{I:menu}};
/* ================= 设置里的排序列表（b34）：schema kind:"order"（stringList，options 的全排列；0.6.10 的 nav.order） ================= */
/* 每个选项一行：服务图标、名字（服务用 svc() 的自定义名，其他用 options[].labelKey）、上移 / 下移按钮、拖动把手。
   拖动：只在把手上按下才开始（touch-action:none 只在把手上，列表其余部分照常滚动）；行跟手，其他行让位；松手 PUT 整个数组。
   键盘：行可聚焦，上下方向键移动；上移 / 下移按钮。保存中再移动 → 排队，前一次完成后再发最新的。失败 → 组重读（界面退回）＋提示。 */
var SXO={},SXOQ={},SXOF=null,SXOD=null;
function sxoIds(it){return(it.options||[]).map(function(o){return o.value})}
function sxoList(x){var ids=sxoIds(x.it),v=x.get(),L=[];if(Array.isArray(v))v.forEach(function(k){if(ids.indexOf(k)>=0&&L.indexOf(k)<0)L.push(k)});ids.forEach(function(k){if(L.indexOf(k)<0)L.push(k)});return L}
function sxoName(it,k){if(SVCS.indexOf(k)>=0)return svc(k);var o=(it.options||[]).filter(function(y){return y.value===k})[0];return o?tk(o.labelKey,k):k}
function sxoIcon(k){var n=NAV.filter(function(x){return x.id===k})[0];return n&&n.icon||""}
function sxoRow(id,L,x,dis){SXO[id]=x;var it=x.it,V=sxoList(x),n=V.length;
 return'<div class="sxord'+(dis?" dis":"")+'" role="list" aria-label="'+imesc(sxv(x.t))+'" data-sxo="'+id+'">'+V.map(function(k,i){var nm=imesc(sxoName(it,k));
   return'<div class="li sxor" role="listitem" tabindex="0" data-k="'+k+'" aria-label="'+imesc(t("sx.ord.pos",{name:sxoName(it,k),n:i+1,total:n}))+'" aria-keyshortcuts="ArrowUp ArrowDown">'+
    '<span class="sxoi">'+sxoIcon(k)+'</span><span class="sxt">'+nm+"</span>"+
    '<button class="sxmv" data-sxo-mv="-1" aria-label="'+imesc(t("sx.ord.up",{name:sxoName(it,k)}))+'"'+(dis||!i?" disabled":"")+">"+IC.up+"</button>"+
    '<button class="sxmv" data-sxo-mv="1" aria-label="'+imesc(t("sx.ord.down",{name:sxoName(it,k)}))+'"'+(dis||i===n-1?" disabled":"")+">"+IC.down+"</button>"+
    '<span class="sxoh" title="'+imesc(t("sx.ord.drag"))+'" aria-hidden="true">'+IC.ordgrip+"</span></div>"}).join("")+
  '<span class="vh" role="status" aria-live="polite" data-sxo-live="1"></span></div>'}
setTimeout(function(){SXK6.order=sxoRow},0);   /* SXK6 在后面才定义：等整段脚本跑完再登记 */
/* 把 k 挪到第 to 位并保存；how = row | -1 | 1 | drag（重画后焦点回到哪里） */
function sxoMove(id,k,to,how){var x=SXO[id];if(!x||x.dis&&x.dis())return;var L=sxoList(x),i=L.indexOf(k);if(i<0||to<0||to>=L.length||to===i)return;
 L.splice(i,1);L.splice(to,0,k);SXOF={k:k,how:how,until:Date.now()+6000,msg:t("sx.ord.pos",{name:sxoName(x.it,k),n:to+1,total:L.length})};sxoSave(x,L)}
function sxoSave(x,L){var it=x.it,q=SXOQ[it.group+"."+it.key]||(SXOQ[it.group+"."+it.key]={busy:false,next:null});
 if(q.busy){q.next=L;var V=INS.vals[it.group];if(V&&V.values)V.values[it.key]=L;sxdraw(0);return}   /* 前一次还在路上：只改界面，完成后再发最新的 */
 q.busy=true;var p=x.save(L);sxdraw(0);
 var done=function(){q.busy=false;if(q.next){var n=q.next;q.next=null;sxoSave(x,n)}};
 if(p&&p.then)p.then(done,function(e){q.busy=false;q.next=null;SXOF=null;if(!e||e.code!=="cancelled")toast(errText(e))});else done()}
/* 重画（保存、恢复、配置重拉）之后把焦点放回刚移动的那一行 / 那个按钮（只在焦点因为重画丢了的时候） */
function sxoRefocus(){var f=SXOF;if(!f)return;if(Date.now()>f.until){SXOF=null;return}var a=document.activeElement;if(a&&a!==document.body&&document.contains(a))return;
 var r=document.querySelector('#sx .sxor[data-k="'+f.k+'"]');if(!r)return;var b=f.how==="-1"||f.how==="1"?r.querySelector('[data-sxo-mv="'+f.how+'"]'):null;
 (b&&!b.disabled?b:r).focus({preventScroll:true});var lv=r.parentNode.querySelector("[data-sxo-live]");if(lv&&f.msg){lv.textContent=f.msg;f.msg=""}}
document.addEventListener("click",function(e){var b=e.target.closest&&e.target.closest("#sx [data-sxo-mv]");if(!b)return;e.preventDefault();if(b.disabled)return;
 var r=b.closest(".sxor"),box=r.parentNode,x=SXO[box.dataset.sxo];if(!x)return;var L=sxoList(x),k=r.dataset.k;sxoMove(box.dataset.sxo,k,L.indexOf(k)+ +b.dataset.sxoMv,b.dataset.sxoMv)});
document.addEventListener("keydown",function(e){var r=e.target;if(!r||!r.classList||!r.classList.contains("sxor")||!r.closest("#sx"))return;if(e.key!=="ArrowUp"&&e.key!=="ArrowDown"||e.altKey||e.ctrlKey||e.metaKey)return;
 e.preventDefault();e.stopPropagation();var box=r.parentNode,x=SXO[box.dataset.sxo];if(!x||box.classList.contains("dis"))return;var L=sxoList(x),k=r.dataset.k;sxoMove(box.dataset.sxo,k,L.indexOf(k)+(e.key==="ArrowUp"?-1:1),"row")},true);
/* ---- 拖动（指针：触摸 / 鼠标 / 笔） ---- */
function sxoRM(){try{return matchMedia("(prefers-reduced-motion: reduce)").matches}catch(_){return false}}
function sxoDown(e){var h=e.target.closest&&e.target.closest("#sx .sxoh");if(!h||e.button>0||SXOD)return;var row=h.closest(".sxor"),box=row.parentNode,x=SXO[box.dataset.sxo];if(!x||box.classList.contains("dis"))return;
 e.preventDefault();e.stopPropagation();var rows=[].slice.call(box.querySelectorAll(".sxor")),R0=rows.map(function(r){return r.getBoundingClientRect()}),i=rows.indexOf(row);
 SXOD={id:box.dataset.sxo,box:box,row:row,rows:rows,R0:R0,i:i,j:i,y0:e.clientY,pid:e.pointerId,h:h,dy:0};try{h.setPointerCapture(e.pointerId)}catch(_){}
 box.classList.add("dragging");row.classList.add("drag");document.addEventListener("touchmove",sxoTM,{passive:false});if(!sxoRM())box.classList.add("anim")}document.addEventListener("pointerdown",sxoDown,true);
function sxoDrag(e){var D=SXOD;if(!D||e.pointerId!==D.pid)return;e.preventDefault();var R0=D.R0,i=D.i,n=R0.length,dy=e.clientY-D.y0;
 dy=Math.max(R0[0].top-R0[i].top,Math.min(R0[n-1].bottom-R0[i].bottom,dy));D.dy=dy;D.row.style.transform="translateY("+dy+"px)";
 var c=(R0[i].top+R0[i].bottom)/2+dy,j=0;for(var k=0;k<n;k++){var ck=(R0[k].top+R0[k].bottom)/2;if(k<i?ck<c:k>i&&ck<=c)j++}D.j=j;var H=R0[i].height;
 D.rows.forEach(function(r,k){if(k===i)return;var s=i<k&&k<=j?-H:j<=k&&k<i?H:0;r.style.transform=s?"translateY("+s+"px)":""})}
function sxoEnd(e,cancel){var D=SXOD;if(!D||e.pointerId!==D.pid)return;SXOD=null;document.removeEventListener("touchmove",sxoTM,{passive:false});try{D.h.releasePointerCapture(D.pid)}catch(_){}
 var k=D.row.dataset.k,j=cancel?D.i:D.j;D.box.classList.remove("dragging");D.row.classList.remove("drag");
 if(j===D.i){D.rows.forEach(function(r){r.style.transform=""});setTimeout(function(){D.box.classList.remove("anim")},220);return}
 D.box.classList.remove("anim");sxoMove(D.id,k,j,"drag")}
document.addEventListener("pointermove",sxoDrag,{passive:false});
document.addEventListener("pointerup",function(e){sxoEnd(e,false)});
document.addEventListener("pointercancel",function(e){sxoEnd(e,true)});
function sxoTM(e){if(SXOD)e.preventDefault()}   /* iOS：拖动中不让页面跟着滚（只在拖动期间挂，平时不加非被动的 touchmove） */
/*@@seg:j5*/
/* ================= 设置（第三、四批）：按 schema 生成的设置行、本人资料、已登录设备、访问令牌、Webhook、单点登录、实例设置、身份提供方 =================
   生成器 sxgen()：一个 SchemaItem → 一组设置行（开关、单选、文本、数字、多行文本、列表、密钥、图片）。开关和单选即时保存，文本类改完（失焦、回车）才存；
   effective:false 的项整组置灰并在组下写 reasonKey 的说明；后端的校验错误就地写在那一组下面。已经手写的设置项（HAND6）不再生成，免得同一项出现两处。 */
var THM=["auto","light","dark"];
function themeSet(j){S.set.theme=j;thm();var u=meU();if(API.live&&u)API.settings.put({theme:THM[j]})}   /* 登录用户以后端为准（换设备跟着走），并同步到本机；访客只存本机 */
function tk(k,fb){return k&&tget("en",k)!=null?t(k):fb||""}
/* 用户级 schema 里已经有手写界面的键（语言、外观、动态、定位、推送、聊天、密码……）；其余 via=settings 的项由生成器补进对应的类别页 */
var HAND6={"video.autoplay_next":1,post_visibility:1,post_layout:1,post_sort:1,location_suggest:1,location_map_app:1,theme:1,lang:1,"push.chat.member":1,"push.chat.notify":1,"push.chat.assistant":1,"push.posts.new":1,"push.posts.comment":1,"push.posts.mention":1,"push.posts.reaction":1,"push.collab.card":1,"push.preview":1,"chat.stt_auto":1,"chat.voice_autoplay":1,"chat.enter_send":1,"chat.notify_mute":1};
var US6={items:null,busy:false,vals:{},err:{}},UGRP={posts:"posts",location:"posts",general:"general",push:"notif",chat:"chat",account:"acct"};
function usload(){if(US6.items||US6.busy||!meU())return Promise.resolve(false);US6.busy=true;return API.b6.userSchema().then(function(r){US6.busy=false;US6.items=r.items||[];return true},function(){US6.busy=false;return false})}
/* 生成器。o = {get(), save(v) → Promise, err(), dis()}；返回一个或几个分组 */
function sxgen(it,o0){var o={};for(var k0 in o0)o[k0]=o0[k0];o.save=function(v){var p=o0.save(v);if(p&&p.then)p.then(null,noop);return p};   /* 保存失败已就地显示：这里吃掉拒绝，免得成未处理的 promise */
var lab=tk(it.labelKey,it.key),help=tk(it.helpKey),rk=!it.effective&&it.reasonKey?tk(it.reasonKey):"",note=function(){var e=o.err&&o.err();return e?terr(e):rk||help},er=function(){return!!(o.err&&o.err())},
  dis=function(){return!!(o.dis&&o.dis())},G={n:note,err:er,dim:!it.effective,key:it.key},ty=it.type;
 if(!it.effective&&!it.secret&&ty!=="bool"&&ty!=="enum"){var vv=o.get();G.r=[{k:"ro",t:lab,v:imesc(Array.isArray(vv)?vv.join(", "):vv==null||vv===""?t("sx.empty"):String(vv))}];return[G]}   /* 不生效的项只读显示（Owner：不做的功能不要做成可用的样子） */
 if(!it.effective){var d0=dis;dis=function(){return true};void d0}
 if(it.secret){var st={ed:false,v:""};G.r=[{k:"sec",t:lab,st:st,set0:function(){return!!o.get()},dis:dis,act:function(a){if(a==="ch"){st.ed=!st.ed;st.v="";sxdraw(0);var ip=document.querySelector('#sx [data-sec="'+it.key+'"]');if(ip)ip.focus()}
   else if(a==="clr")ask2(t("sx.sec.clearT",{name:lab}),t("sx.sec.clearX"),t("sx.sec.clear"),function(){o.save("").then(function(){st.ed=false},noop)});
   else if(a==="ok"){var ip2=document.querySelector('#sx [data-sec="'+it.key+'"]'),v=ip2?ip2.value:"";if(!v){st.ed=false;sxdraw(0);return}o.save(v).then(function(){st.ed=false;sxdraw(0)},noop)}},key:it.key}];return[G]}
 if(ty==="bool"){G.r=[{k:"sw",t:lab,dis:dis,get:function(){return!!o.get()},set:function(v){o.save(!!v)}}];return[G]}
 if(ty==="enum"){G.t=lab;G.r=(it.options||[]).map(function(op){var od=op.effective===false;return{k:"radio",t:(op.sw||"")+tk(op.labelKey,String(op.value)),sub:od&&op.reasonKey?tk(op.reasonKey):"",dis:function(){return dis()||od&&o.get()!==op.value},get:function(){return o.get()===op.value},set:function(){if(o.get()!==op.value)o.save(op.value)}}});return[G]}
 if(ty==="int"&&it.kind==="range"){G.r=[{k:"range",t:lab,it:it,get:o.get,save:o.save,dis:dis}];return[G]}
 if(ty==="int"){G.r=[{k:"in",type:"number",t:lab,ph:it.min!=null&&it.max!=null?it.min+"–"+it.max:"",get:function(){var v=o.get();return v==null?"":String(v)},set:noop,commit:function(v){v=String(v).trim();if(!/^-?\d+$/.test(v)){o.bad();return}var n=+v;if(it.min!=null&&n<it.min||it.max!=null&&n>it.max){o.bad();return}if(n!==o.get())o.save(n)}}];return[G]}
 if(ty==="stringList"&&it.kind==="order"){G.t=lab;G.r=[{k:"order",t:lab,it:it,get:o.get,save:o.save,dis:dis}];return[G]}
 if(ty==="stringList"){G.r=[{k:"ta",t:lab,ph:t("sx.listPh"),get:function(){return(o.get()||[]).join("\n")},set:noop,commit:function(v){var L=String(v).split(/\n/).map(function(s){return s.trim()}).filter(Boolean);if(L.join("\n")!==(o.get()||[]).join("\n"))o.save(L)}}];return[G]}
 if(ty==="image"){G.r=[{k:"img",t:lab,get:o.get,act:function(a){if(a==="up"){var f=$("sx6file");if(f){f.dataset.key=it.key;f.click()}}else if(a==="rm")o.save("")},key:it.key,dis:dis}];sx6img[it.key]=o.save;return[G]}
 var long=ty==="text"||it.maxLength>2000;G.r=[{k:long?"ta":"in",type:ty==="url"?"url":"text",nocap:ty==="url"||/url|path|template|key|id$/i.test(it.key),t:lab,ph:it.required?t("admin.ph.required"):"",ro:o.ro,get:function(){var v=o.get();return v==null?"":String(v)},set:noop,commit:function(v){if(String(v)!==String(o.get()==null?"":o.get()))o.save(v)}}];return[G]}
var sx6img={};
/* 新的行种类：多行文本、密钥（已设置 / 未设置；更改、清除；输入不回显）、图片（头像：上传、移除） */
var SXK6={
 ta:function(id,L,x){return'<label class="li sxin sxta">'+L+'<textarea data-sxin="'+id+'" rows="3" placeholder="'+(x.ph||"")+'" aria-labelledby="sxl-'+id+'"'+(x.nocap?' autocapitalize="off" spellcheck="false"':"")+">"+imesc(x.get())+"</textarea></label>"},
 sec:function(id,L,x,dis){var on=x.set0(),st=x.st;return'<div class="li" data-fga="sec">'+L+"<small>"+t(on?"sx.sec.set":"sx.sec.unset")+'</small><button class="sxmini acc" data-sx="'+id+'" data-sa="ch"'+(dis?" disabled":"")+">"+t(st.ed?"common.cancel":"sx.sec.change")+"</button>"+(on&&!st.ed?'<button class="sxmini red" data-sx="'+id+'" data-sa="clr"'+(dis?" disabled":"")+">"+t("sx.sec.clear")+"</button>":"")+"</div>"+
  (st.ed?'<label class="li sxin"><span class="sxt">'+t("sx.sec.new")+'</span><input type="password" data-sec="'+x.key+'" autocomplete="new-password" autocapitalize="off" spellcheck="false" aria-label="'+t("sx.sec.new")+'"><button class="sxmini acc" data-sx="'+id+'" data-sa="ok">'+t("common.save")+"</button></label>":"")},
 img:function(id,L,x,dis){var v=x.get()||"";return'<div class="li sximg">'+L+(v?'<i class="pav sxav6"><img src="'+mdesc(v)+'" alt=""></i>':'<i class="pav sxav6">'+IC.user2+"</i>")+'<button class="sxmini acc" data-sx="'+id+'" data-sa="up"'+(dis?" disabled":"")+">"+t("sx.img.upload")+"</button>"+(v?'<button class="sxmini red" data-sx="'+id+'" data-sa="rm"'+(dis?" disabled":"")+">"+t("sx.img.remove")+"</button>":"")+"</div>"}};
/* 头像：在浏览器里缩到 256×256 以内、≤256 KiB 的 JPEG data URI（后端只收 data URI） */
function avshrink(file){return new Promise(function(res,rej){var u=URL.createObjectURL(file),im=new Image();im.onload=function(){var s=Math.min(1,256/Math.max(im.naturalWidth,im.naturalHeight)),w=Math.max(1,Math.round(im.naturalWidth*s)),h=Math.max(1,Math.round(im.naturalHeight*s)),c=document.createElement("canvas");c.width=w;c.height=h;
  c.getContext("2d").drawImage(im,0,0,w,h);URL.revokeObjectURL(u);var q=.88,d=c.toDataURL("image/jpeg",q);while(d.length>340000&&q>.4){q-=.12;d=c.toDataURL("image/jpeg",q)}res(d)};im.onerror=function(){URL.revokeObjectURL(u);rej(aerr(400,"bad_avatar"))};im.src=u})}
document.addEventListener("change",function(e){if(e.target.id!=="sx6file")return;var f=e.target.files&&e.target.files[0],k=e.target.dataset.key;e.target.value="";if(!f||!sx6img[k])return;avshrink(f).then(function(d){sx6img[k](d)},function(er){toast(errText(er))})});

/* 演示：0.6.10 的实例设置 schema（app-070 的 instanceSchema() 原样输出，work/b17-dsch070.json；比 0.6.8 多 workspace、nav） */
/*@data*/DSCH.inst=[{"group":"general","storedAs":"system_setting:GENERAL","titleKey":"settings.instance.general.title","read":"public","write":"admin","items":[{"key":"disallowUserRegistration","group":"general","type":"bool","default":true,"secret":false,"effective":false,"reason":"no_self_signup","reasonKey":"settings.reason.no_self_signup","labelKey":"settings.instance.general.disallowUserRegistration.label","helpKey":"settings.instance.general.disallowUserRegistration.help"},{"key":"disallowPasswordAuth","group":"general","type":"bool","default":false,"secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.general.disallowPasswordAuth.label","helpKey":"settings.instance.general.disallowPasswordAuth.help"},{"key":"additionalScript","group":"general","type":"string","maxLength":65536,"default":"","secret":false,"effective":false,"reason":"unsafe_injection","reasonKey":"settings.reason.unsafe_injection","labelKey":"settings.instance.general.additionalScript.label","helpKey":"settings.instance.general.additionalScript.help"},{"key":"additionalStyle","group":"general","type":"string","maxLength":65536,"default":"","secret":false,"effective":false,"reason":"unsafe_injection","reasonKey":"settings.reason.unsafe_injection","labelKey":"settings.instance.general.additionalStyle.label","helpKey":"settings.instance.general.additionalStyle.help"},{"key":"customProfile.title","group":"general","type":"string","maxLength":64,"default":"","secret":false,"effective":false,"reason":"overridden_by_service_names","reasonKey":"settings.reason.overridden_by_service_names","labelKey":"settings.instance.general.customProfile.title.label","helpKey":"settings.instance.general.customProfile.title.help"},{"key":"customProfile.description","group":"general","type":"string","maxLength":500,"default":"","secret":false,"effective":true,"scope":"frontend","labelKey":"settings.instance.general.customProfile.description.label","helpKey":"settings.instance.general.customProfile.description.help"},{"key":"customProfile.logoUrl","group":"general","type":"string","maxLength":524288,"default":"","secret":false,"effective":true,"scope":"frontend","labelKey":"settings.instance.general.customProfile.logoUrl.label","helpKey":"settings.instance.general.customProfile.logoUrl.help","hint":"https 地址或 data:image/(png|jpeg|gif|webp);base64","hintKey":"settings.instance.general.customProfile.logoUrl.hint"},{"key":"weekStartDayOffset","group":"general","type":"int","min":0,"max":6,"default":0,"secret":false,"effective":true,"scope":"frontend","labelKey":"settings.instance.general.weekStartDayOffset.label","helpKey":"settings.instance.general.weekStartDayOffset.help"},{"key":"disallowChangeUsername","group":"general","type":"bool","default":false,"secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.general.disallowChangeUsername.label","helpKey":"settings.instance.general.disallowChangeUsername.help"},{"key":"disallowChangeNickname","group":"general","type":"bool","default":false,"secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.general.disallowChangeNickname.label","helpKey":"settings.instance.general.disallowChangeNickname.help"}]},{"group":"storage","storedAs":"system_setting:STORAGE","titleKey":"settings.instance.storage.title","read":"admin","write":"admin","items":[{"key":"storageType","group":"storage","type":"enum","options":[{"value":"DATABASE","labelKey":"settings.instance.storage.storageType.option.DATABASE","effective":true},{"value":"LOCAL","labelKey":"settings.instance.storage.storageType.option.LOCAL","effective":true},{"value":"S3","labelKey":"settings.instance.storage.storageType.option.S3","effective":false,"reason":"s3_not_implemented","reasonKey":"settings.reason.s3_not_implemented"}],"default":"LOCAL","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.storage.storageType.label","helpKey":"settings.instance.storage.storageType.help"},{"key":"filepathTemplate","group":"storage","type":"string","default":"assets/{timestamp}_{filename}","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.storage.filepathTemplate.label","helpKey":"settings.instance.storage.filepathTemplate.help","hint":"相对数据目录的路径，1–256 字，不能是绝对路径、不能有 ..，占位符只认 {filename}{timestamp}{year}{month}{day}{hour}{minute}{second}{uuid}","hintKey":"settings.instance.storage.filepathTemplate.hint"},{"key":"uploadSizeLimitMb","group":"storage","type":"int","min":1,"max":100,"default":30,"secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.storage.uploadSizeLimitMb.label","helpKey":"settings.instance.storage.uploadSizeLimitMb.help"},{"key":"s3Config.accessKeyId","group":"storage","type":"string","maxLength":256,"default":"","secret":false,"effective":false,"reason":"s3_not_implemented","reasonKey":"settings.reason.s3_not_implemented","labelKey":"settings.instance.storage.s3Config.accessKeyId.label","helpKey":"settings.instance.storage.s3Config.accessKeyId.help"},{"key":"s3Config.accessKeySecret","group":"storage","type":"string","maxLength":512,"default":null,"secret":true,"effective":false,"reason":"s3_not_implemented","reasonKey":"settings.reason.s3_not_implemented","labelKey":"settings.instance.storage.s3Config.accessKeySecret.label","helpKey":"settings.instance.storage.s3Config.accessKeySecret.help"},{"key":"s3Config.endpoint","group":"storage","type":"string","maxLength":512,"default":"","secret":false,"effective":false,"reason":"s3_not_implemented","reasonKey":"settings.reason.s3_not_implemented","labelKey":"settings.instance.storage.s3Config.endpoint.label","helpKey":"settings.instance.storage.s3Config.endpoint.help"},{"key":"s3Config.region","group":"storage","type":"string","maxLength":64,"default":"","secret":false,"effective":false,"reason":"s3_not_implemented","reasonKey":"settings.reason.s3_not_implemented","labelKey":"settings.instance.storage.s3Config.region.label","helpKey":"settings.instance.storage.s3Config.region.help"},{"key":"s3Config.bucket","group":"storage","type":"string","maxLength":256,"default":"","secret":false,"effective":false,"reason":"s3_not_implemented","reasonKey":"settings.reason.s3_not_implemented","labelKey":"settings.instance.storage.s3Config.bucket.label","helpKey":"settings.instance.storage.s3Config.bucket.help"},{"key":"s3Config.usePathStyle","group":"storage","type":"bool","default":false,"secret":false,"effective":false,"reason":"s3_not_implemented","reasonKey":"settings.reason.s3_not_implemented","labelKey":"settings.instance.storage.s3Config.usePathStyle.label","helpKey":"settings.instance.storage.s3Config.usePathStyle.help"}]},{"group":"memo","storedAs":"system_setting:MEMO_RELATED","titleKey":"settings.instance.memo.title","read":"public","write":"admin","items":[{"key":"disallowPublicVisibility","group":"memo","type":"bool","default":false,"secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.memo.disallowPublicVisibility.label","helpKey":"settings.instance.memo.disallowPublicVisibility.help"},{"key":"displayWithUpdateTime","group":"memo","type":"bool","default":false,"secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.memo.displayWithUpdateTime.label","helpKey":"settings.instance.memo.displayWithUpdateTime.help"},{"key":"contentLengthLimit","group":"memo","type":"int","min":1,"max":1048576,"default":8192,"secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.memo.contentLengthLimit.label","helpKey":"settings.instance.memo.contentLengthLimit.help"},{"key":"enableDoubleClickEdit","group":"memo","type":"bool","default":false,"secret":false,"effective":true,"scope":"frontend","labelKey":"settings.instance.memo.enableDoubleClickEdit.label","helpKey":"settings.instance.memo.enableDoubleClickEdit.help"},{"key":"reactions","group":"memo","type":"stringList","maxLength":32,"maxItems":50,"default":["👍","👎","❤️","🎉","😄","😕","😢","😡"],"secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.memo.reactions.label","helpKey":"settings.instance.memo.reactions.help"}]},{"group":"nweb","storedAs":"nweb_instance_setting:instance.nweb","titleKey":"settings.instance.nweb.title","read":"admin","write":"admin","items":[{"key":"rssEnabled","group":"nweb","type":"bool","default":false,"secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.nweb.rssEnabled.label","helpKey":"settings.instance.nweb.rssEnabled.help","resettable":true},{"key":"allowSearchIndexing","group":"nweb","type":"bool","default":false,"secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.nweb.allowSearchIndexing.label","helpKey":"settings.instance.nweb.allowSearchIndexing.help","resettable":true},{"key":"webhookAllowPrivateNetwork","group":"nweb","type":"bool","default":false,"secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.nweb.webhookAllowPrivateNetwork.label","helpKey":"settings.instance.nweb.webhookAllowPrivateNetwork.help","resettable":true},{"key":"ssoAllowPrivateNetwork","group":"nweb","type":"bool","default":false,"secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.nweb.ssoAllowPrivateNetwork.label","helpKey":"settings.instance.nweb.ssoAllowPrivateNetwork.help","resettable":true},{"key":"chatLiveLocation","group":"nweb","type":"bool","default":true,"secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.nweb.chatLiveLocation.label","helpKey":"settings.instance.nweb.chatLiveLocation.help","resettable":true}]},{"group":"services","storedAs":"nweb_instance_setting:instance.services","titleKey":"settings.instance.services.title","read":"admin","write":"admin","items":[{"key":"photos.name.en","group":"services","type":"string","maxLength":40,"default":"","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.services.photos.name.en.label","helpKey":"settings.instance.services.photos.name.en.help","resettable":true,"env":"NWEB_SVC_PHOTOS","danger":true,"dangerKey":"settings.instance.services.photos.name.en.danger","hint":"1–40 个字，不含 | { } 和控制字符；留空 = 用前端字典里的默认名（界面语言没填时跟随英文名）","hintKey":"settings.instance.services.photos.name.en.hint"},{"key":"photos.name.zh","group":"services","type":"string","maxLength":40,"default":"","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.services.photos.name.zh.label","helpKey":"settings.instance.services.photos.name.zh.help","resettable":true,"env":"NWEB_SVC_PHOTOS","hint":"1–40 个字，不含 | { } 和控制字符；留空 = 用前端字典里的默认名（界面语言没填时跟随英文名）","hintKey":"settings.instance.services.photos.name.zh.hint"},{"key":"photos.name.ja","group":"services","type":"string","maxLength":40,"default":"","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.services.photos.name.ja.label","helpKey":"settings.instance.services.photos.name.ja.help","resettable":true,"env":"NWEB_SVC_PHOTOS","hint":"1–40 个字，不含 | { } 和控制字符；留空 = 用前端字典里的默认名（界面语言没填时跟随英文名）","hintKey":"settings.instance.services.photos.name.ja.hint"},{"key":"photos.slug","group":"services","type":"string","maxLength":32,"default":"","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.services.photos.slug.label","helpKey":"settings.instance.services.photos.slug.help","resettable":true,"env":"NWEB_SVC_PHOTOS_SLUG","danger":true,"dangerKey":"settings.instance.services.photos.slug.danger","hint":"只能用小写字母 a-z、数字和 -，1–32 位；留空 = 由英文名自动生成","hintKey":"settings.instance.services.photos.slug.hint"},{"key":"videos.name.en","group":"services","type":"string","maxLength":40,"default":"","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.services.videos.name.en.label","helpKey":"settings.instance.services.videos.name.en.help","resettable":true,"env":"NWEB_SVC_VIDEOS","danger":true,"dangerKey":"settings.instance.services.videos.name.en.danger","hint":"1–40 个字，不含 | { } 和控制字符；留空 = 用前端字典里的默认名（界面语言没填时跟随英文名）","hintKey":"settings.instance.services.videos.name.en.hint"},{"key":"videos.name.zh","group":"services","type":"string","maxLength":40,"default":"","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.services.videos.name.zh.label","helpKey":"settings.instance.services.videos.name.zh.help","resettable":true,"env":"NWEB_SVC_VIDEOS","hint":"1–40 个字，不含 | { } 和控制字符；留空 = 用前端字典里的默认名（界面语言没填时跟随英文名）","hintKey":"settings.instance.services.videos.name.zh.hint"},{"key":"videos.name.ja","group":"services","type":"string","maxLength":40,"default":"","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.services.videos.name.ja.label","helpKey":"settings.instance.services.videos.name.ja.help","resettable":true,"env":"NWEB_SVC_VIDEOS","hint":"1–40 个字，不含 | { } 和控制字符；留空 = 用前端字典里的默认名（界面语言没填时跟随英文名）","hintKey":"settings.instance.services.videos.name.ja.hint"},{"key":"videos.slug","group":"services","type":"string","maxLength":32,"default":"","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.services.videos.slug.label","helpKey":"settings.instance.services.videos.slug.help","resettable":true,"env":"NWEB_SVC_VIDEOS_SLUG","danger":true,"dangerKey":"settings.instance.services.videos.slug.danger","hint":"只能用小写字母 a-z、数字和 -，1–32 位；留空 = 由英文名自动生成","hintKey":"settings.instance.services.videos.slug.hint"},{"key":"posts.name.en","group":"services","type":"string","maxLength":40,"default":"","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.services.posts.name.en.label","helpKey":"settings.instance.services.posts.name.en.help","resettable":true,"env":"NWEB_SVC_POSTS","danger":true,"dangerKey":"settings.instance.services.posts.name.en.danger","hint":"1–40 个字，不含 | { } 和控制字符；留空 = 用前端字典里的默认名（界面语言没填时跟随英文名）","hintKey":"settings.instance.services.posts.name.en.hint"},{"key":"posts.name.zh","group":"services","type":"string","maxLength":40,"default":"","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.services.posts.name.zh.label","helpKey":"settings.instance.services.posts.name.zh.help","resettable":true,"env":"NWEB_SVC_POSTS","hint":"1–40 个字，不含 | { } 和控制字符；留空 = 用前端字典里的默认名（界面语言没填时跟随英文名）","hintKey":"settings.instance.services.posts.name.zh.hint"},{"key":"posts.name.ja","group":"services","type":"string","maxLength":40,"default":"","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.services.posts.name.ja.label","helpKey":"settings.instance.services.posts.name.ja.help","resettable":true,"env":"NWEB_SVC_POSTS","hint":"1–40 个字，不含 | { } 和控制字符；留空 = 用前端字典里的默认名（界面语言没填时跟随英文名）","hintKey":"settings.instance.services.posts.name.ja.hint"},{"key":"posts.slug","group":"services","type":"string","maxLength":32,"default":"","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.services.posts.slug.label","helpKey":"settings.instance.services.posts.slug.help","resettable":true,"env":"NWEB_SVC_POSTS_SLUG","danger":true,"dangerKey":"settings.instance.services.posts.slug.danger","hint":"只能用小写字母 a-z、数字和 -，1–32 位；留空 = 由英文名自动生成","hintKey":"settings.instance.services.posts.slug.hint"},{"key":"chat.name.en","group":"services","type":"string","maxLength":40,"default":"","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.services.chat.name.en.label","helpKey":"settings.instance.services.chat.name.en.help","resettable":true,"env":"NWEB_SVC_CHAT","danger":true,"dangerKey":"settings.instance.services.chat.name.en.danger","hint":"1–40 个字，不含 | { } 和控制字符；留空 = 用前端字典里的默认名（界面语言没填时跟随英文名）","hintKey":"settings.instance.services.chat.name.en.hint"},{"key":"chat.name.zh","group":"services","type":"string","maxLength":40,"default":"","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.services.chat.name.zh.label","helpKey":"settings.instance.services.chat.name.zh.help","resettable":true,"env":"NWEB_SVC_CHAT","hint":"1–40 个字，不含 | { } 和控制字符；留空 = 用前端字典里的默认名（界面语言没填时跟随英文名）","hintKey":"settings.instance.services.chat.name.zh.hint"},{"key":"chat.name.ja","group":"services","type":"string","maxLength":40,"default":"","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.services.chat.name.ja.label","helpKey":"settings.instance.services.chat.name.ja.help","resettable":true,"env":"NWEB_SVC_CHAT","hint":"1–40 个字，不含 | { } 和控制字符；留空 = 用前端字典里的默认名（界面语言没填时跟随英文名）","hintKey":"settings.instance.services.chat.name.ja.hint"},{"key":"chat.slug","group":"services","type":"string","maxLength":32,"default":"","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.services.chat.slug.label","helpKey":"settings.instance.services.chat.slug.help","resettable":true,"env":"NWEB_SVC_CHAT_SLUG","danger":true,"dangerKey":"settings.instance.services.chat.slug.danger","hint":"只能用小写字母 a-z、数字和 -，1–32 位；留空 = 由英文名自动生成","hintKey":"settings.instance.services.chat.slug.hint"}]},{"group":"workspace","storedAs":"nweb_instance_setting:instance.workspace","titleKey":"settings.instance.workspace.title","read":"admin","write":"admin","items":[{"key":"name.en","group":"workspace","type":"string","maxLength":40,"default":"","secret":false,"effective":true,"scope":"frontend","labelKey":"settings.instance.workspace.name.en.label","helpKey":"settings.instance.workspace.name.en.help","resettable":true,"hint":"1–40 个字，不含 | { } 和控制字符；留空 = 用该语言前端字典里的默认叫法","hintKey":"settings.instance.workspace.name.en.hint"},{"key":"name.zh","group":"workspace","type":"string","maxLength":40,"default":"","secret":false,"effective":true,"scope":"frontend","labelKey":"settings.instance.workspace.name.zh.label","helpKey":"settings.instance.workspace.name.zh.help","resettable":true,"hint":"1–40 个字，不含 | { } 和控制字符；留空 = 用该语言前端字典里的默认叫法","hintKey":"settings.instance.workspace.name.zh.hint"},{"key":"name.ja","group":"workspace","type":"string","maxLength":40,"default":"","secret":false,"effective":true,"scope":"frontend","labelKey":"settings.instance.workspace.name.ja.label","helpKey":"settings.instance.workspace.name.ja.help","resettable":true,"hint":"1–40 个字，不含 | { } 和控制字符；留空 = 用该语言前端字典里的默认叫法","hintKey":"settings.instance.workspace.name.ja.hint"}]},{"group":"nav","storedAs":"nweb_instance_setting:instance.nav","titleKey":"settings.instance.nav.title","read":"admin","write":"admin","items":[{"key":"order","group":"nav","type":"stringList","kind":"order","options":[{"value":"photos","labelKey":"settings.instance.nav.order.option.photos","effective":true},{"value":"videos","labelKey":"settings.instance.nav.order.option.videos","effective":true},{"value":"posts","labelKey":"settings.instance.nav.order.option.posts","effective":true},{"value":"chat","labelKey":"settings.instance.nav.order.option.chat","effective":true}],"maxLength":6,"maxItems":4,"default":["posts","photos","videos","chat"],"secret":false,"effective":true,"scope":"frontend","labelKey":"settings.instance.nav.order.label","helpKey":"settings.instance.nav.order.help","resettable":true}]},{"group":"assistant","storedAs":"nweb_instance_setting:instance.assistant","titleKey":"settings.instance.assistant.title","read":"admin","write":"admin","items":[{"key":"assistantBridge","group":"assistant","type":"enum","options":[{"value":"off","labelKey":"settings.instance.assistant.assistantBridge.option.off","effective":true},{"value":"echo","labelKey":"settings.instance.assistant.assistantBridge.option.echo","effective":true},{"value":"http","labelKey":"settings.instance.assistant.assistantBridge.option.http","effective":true},{"value":"channel","labelKey":"settings.instance.assistant.assistantBridge.option.channel","effective":true}],"default":"off","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.assistant.assistantBridge.label","helpKey":"settings.instance.assistant.assistantBridge.help","resettable":true,"env":"NWEB_ASSISTANT_BRIDGE"},{"key":"assistantAgent","group":"assistant","type":"string","maxLength":64,"default":"","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.assistant.assistantAgent.label","helpKey":"settings.instance.assistant.assistantAgent.help","resettable":true,"env":"NWEB_ASSISTANT_AGENT","hint":"字母或数字开头，字母、数字、下划线、连字符，最多 64 位（例如 sora）","hintKey":"settings.instance.assistant.assistantAgent.hint"},{"key":"assistantName.en","group":"assistant","type":"string","maxLength":40,"default":"","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.assistant.assistantName.en.label","helpKey":"settings.instance.assistant.assistantName.en.help","resettable":true,"env":"NWEB_ASSISTANT_NAME","hint":"1–40 个字，不含 | { } 和控制字符；留空 = 默认叫法（Assistant / Home Assistant / ホームアシスタント）","hintKey":"settings.instance.assistant.assistantName.en.hint"},{"key":"assistantName.zh","group":"assistant","type":"string","maxLength":40,"default":"","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.assistant.assistantName.zh.label","helpKey":"settings.instance.assistant.assistantName.zh.help","resettable":true,"env":"NWEB_ASSISTANT_NAME","hint":"1–40 个字，不含 | { } 和控制字符；留空 = 默认叫法（Assistant / Home Assistant / ホームアシスタント）","hintKey":"settings.instance.assistant.assistantName.zh.hint"},{"key":"assistantName.ja","group":"assistant","type":"string","maxLength":40,"default":"","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.assistant.assistantName.ja.label","helpKey":"settings.instance.assistant.assistantName.ja.help","resettable":true,"env":"NWEB_ASSISTANT_NAME","hint":"1–40 个字，不含 | { } 和控制字符；留空 = 默认叫法（Assistant / Home Assistant / ホームアシスタント）","hintKey":"settings.instance.assistant.assistantName.ja.hint"},{"key":"assistantAvatarUrl","group":"assistant","type":"string","maxLength":409600,"default":"","secret":false,"effective":true,"scope":"frontend","labelKey":"settings.instance.assistant.assistantAvatarUrl.label","helpKey":"settings.instance.assistant.assistantAvatarUrl.help","resettable":true,"hint":"PNG / JPEG / GIF / WebP 的 data URI，最大 256 KiB（同用户头像）；留空 = 没有头像","hintKey":"settings.instance.assistant.assistantAvatarUrl.hint"},{"key":"assistantIntro.en","group":"assistant","type":"string","maxLength":200,"default":"","secret":false,"effective":true,"scope":"frontend","labelKey":"settings.instance.assistant.assistantIntro.en.label","helpKey":"settings.instance.assistant.assistantIntro.en.help","resettable":true},{"key":"assistantIntro.zh","group":"assistant","type":"string","maxLength":200,"default":"","secret":false,"effective":true,"scope":"frontend","labelKey":"settings.instance.assistant.assistantIntro.zh.label","helpKey":"settings.instance.assistant.assistantIntro.zh.help","resettable":true},{"key":"assistantIntro.ja","group":"assistant","type":"string","maxLength":200,"default":"","secret":false,"effective":true,"scope":"frontend","labelKey":"settings.instance.assistant.assistantIntro.ja.label","helpKey":"settings.instance.assistant.assistantIntro.ja.help","resettable":true},{"key":"assistantUrl","group":"assistant","type":"string","maxLength":2048,"default":"","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.assistant.assistantUrl.label","helpKey":"settings.instance.assistant.assistantUrl.help","resettable":true,"env":"NWEB_ASSISTANT_URL","hint":"http:// 或 https:// 地址，不带用户名密码（桥设成 http 时用）","hintKey":"settings.instance.assistant.assistantUrl.hint"},{"key":"assistantToken","group":"assistant","type":"string","maxLength":600,"default":null,"secret":true,"effective":true,"scope":"backend","labelKey":"settings.instance.assistant.assistantToken.label","helpKey":"settings.instance.assistant.assistantToken.help","resettable":true,"env":"NWEB_ASSISTANT_TOKEN","generatable":true,"hint":"16–512 个可打印的 ASCII 字符（不含空格）；留空 = 清除","hintKey":"settings.instance.assistant.assistantToken.hint"},{"key":"agentToken","group":"assistant","type":"string","maxLength":600,"default":null,"secret":true,"effective":true,"scope":"backend","labelKey":"settings.instance.assistant.agentToken.label","helpKey":"settings.instance.assistant.agentToken.help","resettable":true,"env":"NWEB_AGENT_TOKEN","danger":true,"dangerKey":"settings.instance.assistant.agentToken.danger","generatable":true,"hint":"16–512 个可打印的 ASCII 字符（不含空格）；留空 = 清除；换令牌时可写多个，逗号分隔（新旧并存）","hintKey":"settings.instance.assistant.agentToken.hint"},{"key":"assistantMaxConversations","group":"assistant","type":"int","min":1,"max":500,"default":50,"secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.assistant.assistantMaxConversations.label","helpKey":"settings.instance.assistant.assistantMaxConversations.help","resettable":true,"env":"NWEB_ASSISTANT_MAX_CONVERSATIONS"},{"key":"assistantTimeoutSec","group":"assistant","type":"int","min":5,"max":600,"default":60,"secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.assistant.assistantTimeoutSec.label","helpKey":"settings.instance.assistant.assistantTimeoutSec.help","resettable":true,"env":"NWEB_ASSISTANT_TIMEOUT_SEC"},{"key":"notifyToken","group":"assistant","type":"string","maxLength":600,"default":null,"secret":true,"effective":true,"scope":"backend","labelKey":"settings.instance.assistant.notifyToken.label","helpKey":"settings.instance.assistant.notifyToken.help","resettable":true,"env":"NWEB_NOTIFY_TOKEN","generatable":true,"hint":"16–512 个可打印的 ASCII 字符（不含空格）；留空 = 清除","hintKey":"settings.instance.assistant.notifyToken.hint"},{"key":"chatLiveTimeoutSec","group":"assistant","type":"int","min":60,"max":3600,"default":300,"secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.assistant.chatLiveTimeoutSec.label","helpKey":"settings.instance.assistant.chatLiveTimeoutSec.help","resettable":true,"env":"NWEB_CHAT_LIVE_TIMEOUT_SEC"}]},{"group":"geo","storedAs":"nweb_instance_setting:instance.geo","titleKey":"settings.instance.geo.title","read":"admin","write":"admin","items":[{"key":"geoProvider","group":"geo","type":"enum","options":[{"value":"osm","labelKey":"settings.instance.geo.geoProvider.option.osm","effective":true},{"value":"geoapify","labelKey":"settings.instance.geo.geoProvider.option.geoapify","effective":true},{"value":"off","labelKey":"settings.instance.geo.geoProvider.option.off","effective":true}],"default":"osm","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.geo.geoProvider.label","helpKey":"settings.instance.geo.geoProvider.help","resettable":true,"env":"NWEB_GEO_PROVIDER"},{"key":"geoFallback","group":"geo","type":"enum","options":[{"value":"osm","labelKey":"settings.instance.geo.geoFallback.option.osm","effective":true},{"value":"off","labelKey":"settings.instance.geo.geoFallback.option.off","effective":true}],"default":"osm","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.geo.geoFallback.label","helpKey":"settings.instance.geo.geoFallback.help","resettable":true,"env":"NWEB_GEO_FALLBACK"},{"key":"geoapifyKey","group":"geo","type":"string","maxLength":600,"default":null,"secret":true,"effective":true,"scope":"backend","labelKey":"settings.instance.geo.geoapifyKey.label","helpKey":"settings.instance.geo.geoapifyKey.help","resettable":true,"env":"NWEB_GEO_GEOAPIFY_KEY","hint":"8–128 位字母、数字、- 或 _；留空 = 清除","hintKey":"settings.instance.geo.geoapifyKey.hint"},{"key":"geoDailyCreditCap","group":"geo","type":"int","min":0,"max":3000,"default":2400,"secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.geo.geoDailyCreditCap.label","helpKey":"settings.instance.geo.geoDailyCreditCap.help","resettable":true,"env":"NWEB_GEO_DAILY_CREDIT_CAP"},{"key":"geoContact","group":"geo","type":"string","maxLength":200,"default":"","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.geo.geoContact.label","helpKey":"settings.instance.geo.geoContact.help","resettable":true,"env":"NWEB_GEO_CONTACT"},{"key":"geoOverpassUrl","group":"geo","type":"string","maxLength":2048,"default":"","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.geo.geoOverpassUrl.label","helpKey":"settings.instance.geo.geoOverpassUrl.help","resettable":true,"env":"NWEB_GEO_OVERPASS_URL","hint":"http(s) 地址；留空 = 公共实例","hintKey":"settings.instance.geo.geoOverpassUrl.hint"},{"key":"geoPhotonUrl","group":"geo","type":"string","maxLength":2048,"default":"","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.geo.geoPhotonUrl.label","helpKey":"settings.instance.geo.geoPhotonUrl.help","resettable":true,"env":"NWEB_GEO_PHOTON_URL","hint":"http(s) 地址；留空 = 公共实例","hintKey":"settings.instance.geo.geoPhotonUrl.hint"},{"key":"geoGeoapifyApiUrl","group":"geo","type":"string","maxLength":2048,"default":"","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.geo.geoGeoapifyApiUrl.label","helpKey":"settings.instance.geo.geoGeoapifyApiUrl.help","resettable":true,"env":"NWEB_GEO_GEOAPIFY_API_URL","hint":"http(s) 地址；留空 = 官方地址","hintKey":"settings.instance.geo.geoGeoapifyApiUrl.hint"},{"key":"geoGeoapifyTileUrl","group":"geo","type":"string","maxLength":2048,"default":"","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.geo.geoGeoapifyTileUrl.label","helpKey":"settings.instance.geo.geoGeoapifyTileUrl.help","resettable":true,"env":"NWEB_GEO_GEOAPIFY_TILE_URL","hint":"http(s) 地址；留空 = 官方地址","hintKey":"settings.instance.geo.geoGeoapifyTileUrl.hint"},{"key":"geoCache","group":"geo","type":"enum","options":[{"value":"db","labelKey":"settings.instance.geo.geoCache.option.db","effective":true},{"value":"memory","labelKey":"settings.instance.geo.geoCache.option.memory","effective":true}],"default":"db","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.geo.geoCache.label","helpKey":"settings.instance.geo.geoCache.help","resettable":true,"env":"NWEB_GEO_CACHE"}]},{"group":"stt","storedAs":"nweb_instance_setting:instance.stt","titleKey":"settings.instance.stt.title","read":"admin","write":"admin","items":[{"key":"sttUrl","group":"stt","type":"string","maxLength":2048,"default":"","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.stt.sttUrl.label","helpKey":"settings.instance.stt.sttUrl.help","resettable":true,"env":"NWEB_STT_URL","hint":"http(s) 基地址（形如 http://voice.example.invalid:8000/v1）；留空 = 关闭转写","hintKey":"settings.instance.stt.sttUrl.hint"},{"key":"sttToken","group":"stt","type":"string","maxLength":600,"default":null,"secret":true,"effective":true,"scope":"backend","labelKey":"settings.instance.stt.sttToken.label","helpKey":"settings.instance.stt.sttToken.help","resettable":true,"env":"NWEB_STT_TOKEN","hint":"16–512 个可打印的 ASCII 字符（不含空格）；留空 = 清除","hintKey":"settings.instance.stt.sttToken.hint"},{"key":"sttModel","group":"stt","type":"string","maxLength":128,"default":"whisper-1","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.stt.sttModel.label","helpKey":"settings.instance.stt.sttModel.help","resettable":true,"env":"NWEB_STT_MODEL","hint":"字母、数字和 . _ : / -，最多 128 个字符","hintKey":"settings.instance.stt.sttModel.hint"},{"key":"sttTimeoutMs","group":"stt","type":"int","min":1000,"max":1800000,"default":900000,"secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.stt.sttTimeoutMs.label","helpKey":"settings.instance.stt.sttTimeoutMs.help","resettable":true,"env":"NWEB_STT_TIMEOUT_MS"},{"key":"sttMaxSeconds","group":"stt","type":"int","min":1,"max":300,"default":300,"secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.stt.sttMaxSeconds.label","helpKey":"settings.instance.stt.sttMaxSeconds.help","resettable":true,"env":"NWEB_STT_MAX_SECONDS"},{"key":"ttsBridge","group":"stt","type":"enum","options":[{"value":"off","labelKey":"settings.instance.stt.ttsBridge.option.off","effective":true},{"value":"http","labelKey":"settings.instance.stt.ttsBridge.option.http","effective":true}],"default":"off","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.stt.ttsBridge.label","helpKey":"settings.instance.stt.ttsBridge.help","resettable":true,"env":"NWEB_TTS_BRIDGE"},{"key":"ttsUrl","group":"stt","type":"string","maxLength":2048,"default":"","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.stt.ttsUrl.label","helpKey":"settings.instance.stt.ttsUrl.help","resettable":true,"env":"NWEB_TTS_URL","hint":"http(s) 地址，不带用户名密码","hintKey":"settings.instance.stt.ttsUrl.hint"},{"key":"ttsToken","group":"stt","type":"string","maxLength":600,"default":null,"secret":true,"effective":true,"scope":"backend","labelKey":"settings.instance.stt.ttsToken.label","helpKey":"settings.instance.stt.ttsToken.help","resettable":true,"env":"NWEB_TTS_TOKEN","hint":"16–512 个可打印的 ASCII 字符（不含空格）；留空 = 清除","hintKey":"settings.instance.stt.ttsToken.hint"}]},{"group":"push","storedAs":"nweb_instance_setting:instance.push","titleKey":"settings.instance.push.title","read":"admin","write":"admin","items":[{"key":"vapidPublic","group":"push","type":"string","maxLength":128,"default":"","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.push.vapidPublic.label","helpKey":"settings.instance.push.vapidPublic.help","resettable":true,"env":"NWEB_VAPID_PUBLIC","danger":true,"dangerKey":"settings.instance.push.vapidPublic.danger","hint":"npx web-push generate-vapid-keys 输出的 Public Key","hintKey":"settings.instance.push.vapidPublic.hint"},{"key":"vapidPrivate","group":"push","type":"string","maxLength":600,"default":null,"secret":true,"effective":true,"scope":"backend","labelKey":"settings.instance.push.vapidPrivate.label","helpKey":"settings.instance.push.vapidPrivate.help","resettable":true,"env":"NWEB_VAPID_PRIVATE","danger":true,"dangerKey":"settings.instance.push.vapidPrivate.danger","hint":"npx web-push generate-vapid-keys 输出的 Private Key；留空 = 清除","hintKey":"settings.instance.push.vapidPrivate.hint"},{"key":"vapidSubject","group":"push","type":"string","maxLength":300,"default":"","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.push.vapidSubject.label","helpKey":"settings.instance.push.vapidSubject.help","resettable":true,"env":"NWEB_VAPID_SUBJECT","hint":"mailto: 或 https: 开头，例如 mailto:ops@example.com","hintKey":"settings.instance.push.vapidSubject.hint"},{"key":"pushAllowHosts","group":"push","type":"stringList","maxLength":200,"maxItems":50,"default":[],"secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.push.pushAllowHosts.label","helpKey":"settings.instance.push.pushAllowHosts.help","resettable":true,"env":"NWEB_PUSH_ALLOW_HOSTS"}]},{"group":"security","storedAs":"nweb_instance_setting:instance.security","titleKey":"settings.instance.security.title","read":"admin","write":"admin","items":[{"key":"outboundHttp","group":"security","type":"bool","default":false,"secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.security.outboundHttp.label","helpKey":"settings.instance.security.outboundHttp.help","resettable":true,"env":"NWEB_OUTBOUND_HTTP","danger":true,"dangerKey":"settings.instance.security.outboundHttp.danger"},{"key":"patAdminScope","group":"security","type":"bool","default":false,"secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.security.patAdminScope.label","helpKey":"settings.instance.security.patAdminScope.help","resettable":true,"env":"NWEB_PAT_ADMIN_SCOPE","danger":true,"dangerKey":"settings.instance.security.patAdminScope.danger"},{"key":"corsOrigins","group":"security","type":"stringList","maxLength":200,"maxItems":50,"default":[],"secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.security.corsOrigins.label","helpKey":"settings.instance.security.corsOrigins.help","resettable":true,"env":"NWEB_CORS_ORIGINS"},{"key":"nviewFrameSrc","group":"security","type":"stringList","maxLength":200,"maxItems":50,"default":["'self'","https:"],"secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.security.nviewFrameSrc.label","helpKey":"settings.instance.security.nviewFrameSrc.help","resettable":true,"env":"NWEB_NVIEW_FRAME_SRC"},{"key":"imgProxy","group":"security","type":"bool","default":true,"secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.security.imgProxy.label","helpKey":"settings.instance.security.imgProxy.help","resettable":true,"env":"NWEB_IMG_PROXY"}]},{"group":"appearance","storedAs":"nweb_instance_setting:instance.appearance","titleKey":"settings.instance.appearance.title","read":"admin","write":"admin","items":[{"key":"theme","group":"appearance","type":"enum","options":[{"value":"default","labelKey":"settings.instance.appearance.theme.option.default","effective":true},{"value":"pink","labelKey":"settings.instance.appearance.theme.option.pink","effective":true},{"value":"sky","labelKey":"settings.instance.appearance.theme.option.sky","effective":true},{"value":"lavender","labelKey":"settings.instance.appearance.theme.option.lavender","effective":true},{"value":"bluepurple","labelKey":"settings.instance.appearance.theme.option.bluepurple","effective":true},{"value":"mint","labelKey":"settings.instance.appearance.theme.option.mint","effective":true},{"value":"peach","labelKey":"settings.instance.appearance.theme.option.peach","effective":true},{"value":"cream","labelKey":"settings.instance.appearance.theme.option.cream","effective":true},{"value":"pinkblue","labelKey":"settings.instance.appearance.theme.option.pinkblue","effective":true}],"default":"default","secret":false,"effective":true,"scope":"frontend","labelKey":"settings.instance.appearance.theme.label","helpKey":"settings.instance.appearance.theme.help","resettable":true},{"key":"glass","group":"appearance","type":"int","min":0,"max":100,"kind":"range","step":1,"stops":[{"value":0,"labelKey":"settings.instance.appearance.glass.stop.0"},{"value":100,"labelKey":"settings.instance.appearance.glass.stop.100"}],"default":5,"secret":false,"effective":true,"scope":"frontend","labelKey":"settings.instance.appearance.glass.label","helpKey":"settings.instance.appearance.glass.help","resettable":true,"hint":"0–100 的整数百分比：默认 5；100 为标准外观，降低透明度时强制使用","hintKey":"settings.instance.appearance.glass.hint"}]},{"group":"defaults","storedAs":"nweb_instance_setting:instance.defaults","titleKey":"settings.instance.defaults.title","read":"admin","write":"admin","items":[{"key":"defaultLang","group":"defaults","type":"enum","options":[{"value":"en","labelKey":"settings.instance.defaults.defaultLang.option.en","effective":true},{"value":"zh","labelKey":"settings.instance.defaults.defaultLang.option.zh","effective":true},{"value":"ja","labelKey":"settings.instance.defaults.defaultLang.option.ja","effective":true}],"default":"en","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.defaults.defaultLang.label","helpKey":"settings.instance.defaults.defaultLang.help","resettable":true,"env":"NWEB_DEFAULT_LANG"},{"key":"postVisibility","group":"defaults","type":"enum","options":[{"value":"private","labelKey":"settings.instance.defaults.postVisibility.option.private","effective":true},{"value":"workspace","labelKey":"settings.instance.defaults.postVisibility.option.workspace","effective":true},{"value":"public","labelKey":"settings.instance.defaults.postVisibility.option.public","effective":true}],"default":"workspace","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.defaults.postVisibility.label","helpKey":"settings.instance.defaults.postVisibility.help","resettable":true,"env":"NWEB_POST_VISIBILITY"},{"key":"readState","group":"defaults","type":"enum","options":[{"value":"emby","labelKey":"settings.instance.defaults.readState.option.emby","effective":true},{"value":"local","labelKey":"settings.instance.defaults.readState.option.local","effective":true},{"value":"off","labelKey":"settings.instance.defaults.readState.option.off","effective":true}],"default":"emby","secret":false,"effective":true,"scope":"backend","labelKey":"settings.instance.defaults.readState.label","helpKey":"settings.instance.defaults.readState.help","resettable":true,"env":"NWEB_READ_STATE"}]}];/*@end*/
DSCH.inst.push({"group": "video", "storedAs": "nweb_instance_setting:instance.video", "titleKey": "settings.instance.video.title", "read": "admin", "write": "admin", "items": [{"key": "clipMode", "group": "video", "type": "enum", "options": [{"value": "auto", "labelKey": "settings.instance.video.clipMode.option.auto", "effective": true}, {"value": "copy", "labelKey": "settings.instance.video.clipMode.option.copy", "effective": true}], "default": "auto", "secret": false, "effective": true, "scope": "backend", "labelKey": "settings.instance.video.clipMode.label", "helpKey": "settings.instance.video.clipMode.help", "resettable": true}, {"key": "clipCodec", "group": "video", "type": "enum", "options": [{"value": "auto", "labelKey": "settings.instance.video.clipCodec.option.auto", "effective": true}, {"value": "hevc", "labelKey": "settings.instance.video.clipCodec.option.hevc", "effective": true}, {"value": "h264", "labelKey": "settings.instance.video.clipCodec.option.h264", "effective": true}], "default": "auto", "secret": false, "effective": true, "scope": "backend", "labelKey": "settings.instance.video.clipCodec.label", "helpKey": "settings.instance.video.clipCodec.help", "resettable": true}]});   /* b40: 0.6.11 group "video" */
/* ---- 实例设置（管理员）：GET /api/admin/instance/schema；四组 general / storage / memo / nweb。memo 组已有手写页（memoset），这里链过去 ---- */
var INS={schema:null,vals:{},err:{},busy:0};
function insload(g){var L=[];if(!INS.schema)L.push(API.b6.instSchema().then(function(r){INS.schema=r.groups||[]}));if(g&&g!=="memo")L.push(API.b6.instGet(g).then(function(r){INS.vals[g]=r}));return Promise.all(L).then(function(){return true})}
function insput(g,key,v){INS.err[g]=null;var r0=INS.vals[g];if(r0&&r0.values&&!(r0.secrets&&r0.secrets[key]))r0.values[key]=v;
 return API.b6.instPut(g,(function(){var o={};o[key]=v;return o})()).then(function(r){INS.vals[g]=r;insself(g);if(g==="general")CFG.instance=pinst(r.values||{});if(g==="nweb"&&CFG.auth)CFG.auth.rss=!!(r.values||{}).rssEnabled;INS.err[g+"."+key]=null;insafter(g);sxmk();sxdraw(0);toast(t("sx.saved"))},
  function(e){INS.err[g+"."+key]=e.reason?[K("sx.err.reason"),{msg:errText(e),why:tk("err.reason."+e.reason,e.reason)}]:ekey(e);insload(g).then(function(){sxmk();sxdraw(0)});throw e})}
/* insgroups / sx6inst 见下文「实例设置 0.6.6」（b17） */
/* ================= 实例设置 0.6.6：全局变量各组（b17） ================= */
/* 演示后端：8 个新组的值、来源（settings / env / default）、环境变量层的值（恢复时回到它）、密钥只记「设没设、来源」 */
function i66d(v){return new Promise(function(r){setTimeout(function(){r(v)},120)})}
function i66r(st,c){return Promise.reject(aerr(st,c))}
var INS66=null,INSG66=["video","services","workspace","nav","assistant","geo","stt","push","security","appearance","defaults"];
function ins66(){if(INS66)return INS66;INS66={};(DSCH.inst||[]).forEach(function(G){if(INSG66.indexOf(G.group)<0)return;var o={v:{},src:{},env:{},def:{},sec:{},it:{}};
  G.items.forEach(function(it){o.it[it.key]=it;if(it.secret){o.sec[it.key]={set:false,source:"default"};return}var d=JSON.parse(JSON.stringify(it["default"]));o.v[it.key]=d;o.def[it.key]=d;o.src[it.key]="default"});INS66[G.group]=o});
 var env=function(g,k,v){var o=INS66[g];if(!o)return;if(o.sec[k]){o.sec[k]={set:true,source:"env"};o.env[k]=true;return}o.env[k]=v;o.v[k]=v;o.src[k]=JSON.stringify(v)===JSON.stringify(o.def[k])?"default":"env"},
  set=function(g,k,v){var o=INS66[g];if(!o)return;if(o.sec[k]){o.sec[k]={set:true,source:"settings"};return}o.v[k]=v;o.src[k]="settings"};
 env("assistant","assistantBridge","channel");env("assistant","assistantAgent","sora");env("assistant","agentToken");set("assistant","notifyToken");
 var A0=CFG.chat&&CFG.chat.assistant||{};["en","zh","ja"].forEach(function(l){if(A0.name&&A0.name[l])set("assistant","assistantName."+l,A0.name[l]);if(A0.intro&&A0.intro[l])set("assistant","assistantIntro."+l,A0.intro[l])});
 env("geo","geoProvider","osm");env("geo","geoContact","postmaster@example.com");env("stt","sttUrl","http://voice.example.invalid:8000/v1");env("stt","sttToken");
 env("push","vapidPublic","BDemoDemoDemoDemoDemoDemoDemoDemoDemoDemoDemoDemoDemoDemoDemoDemoDemoDemoDemoDemoDemoDemoD");env("push","vapidPrivate");env("push","vapidSubject","mailto:ops@example.com");
 env("defaults","defaultLang",CFG.defaultLang||"en");if(typeof GL!=="undefined"&&GL.v!==GLDEFAULT)set("appearance","glass",GL.v);if(thcNow()!=="default")set("appearance","theme",thcNow());
 var W0=CFG.workspace&&CFG.workspace.name;if(W0&&typeof W0==="object")["en","zh","ja"].forEach(function(l){if(W0[l])set("workspace","name."+l,String(W0[l]))});   /* ?wsname= 演示成「来自设置」 */
 if(CFG.nav&&Array.isArray(CFG.nav.order)&&CFG.nav.order.join()!==NAVDEF.join())set("nav","order",CFG.nav.order.slice());return INS66}
function ins66view(g){var o=ins66()[g],v={},s={},d={},sr={};for(var k in o.v){v[k]=JSON.parse(JSON.stringify(o.v[k]));d[k]=o.def[k];sr[k]=o.src[k]}for(var k2 in o.sec)s[k2]={set:o.sec[k2].set,source:o.sec[k2].source};return{group:g,values:v,secrets:s,defaults:d,sources:sr}}
function ins66ok(it,v){var ty=it.type;if(it.secret)return typeof v==="string"&&(v===""||(it.key==="geoapifyKey"?/^[A-Za-z0-9_-]{8,128}$/:it.key==="vapidPrivate"?/^[A-Za-z0-9_-]{40,50}$/:/^[\x21-\x7e]{16,512}(,[\x21-\x7e]{16,512})*$/).test(v));
 if(ty==="bool")return typeof v==="boolean";if(ty==="int")return typeof v==="number"&&v%1===0&&v>=it.min&&v<=it.max;if(ty==="enum")return(it.options||[]).some(function(x){return x.value===v});
 if(ty==="stringList"&&it.kind==="order"){var ov=(it.options||[]).map(function(x){return x.value});return Array.isArray(v)&&v.length===ov.length&&v.every(function(x,i){return ov.indexOf(x)>=0&&v.indexOf(x)===i})}
 if(ty==="stringList")return Array.isArray(v)&&v.length<=(it.maxItems||50);if(typeof v!=="string"||it.maxLength&&v.length>it.maxLength)return false;
 if(/\.slug$/.test(it.key))return v===""||/^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/.test(v);if(/name\.(en|zh|ja)$|Name\.(en|zh|ja)$/.test(it.key))return!/[|{}\u0000-\u001f]/.test(v);
 if(/Url$/.test(it.key)&&it.key!=="assistantAvatarUrl")return v===""||/^https?:\/\/[^\s@]+$/.test(v);if(it.key==="vapidSubject")return v===""||/^(mailto:[^\s@]+@[^\s@]+|https:\/\/\S+)$/.test(v);return true}
function ins66put(g,ch){var o=ins66()[g];for(var k in ch){var it=o.it[k];if(!it||!ins66ok(it,ch[k]))return i66r(400,"bad_setting")}
 for(var k3 in ch){if(o.sec[k3])o.sec[k3]={set:!!ch[k3],source:"settings"};else{o.v[k3]=JSON.parse(JSON.stringify(ch[k3]));o.src[k3]="settings"}}return i66d(ins66view(g))}
function ins66reset(g,k){var o=ins66()[g];if(!o.it[k])return i66r(404,"bad_setting");if(o.sec[k]){o.sec[k]=o.env[k]?{set:true,source:"env"}:{set:false,source:"default"}}else if(Object.prototype.hasOwnProperty.call(o.env,k)){o.v[k]=o.env[k];o.src[k]=JSON.stringify(o.env[k])===JSON.stringify(o.def[k])?"default":"env"}else{o.v[k]=o.def[k];o.src[k]="default"}return i66d(ins66view(g))}
function ins66vapid(b){var o=ins66().push;if(!b||b.confirm!==true)return i66r(400,"bad_request");if(!o.v.vapidSubject&&!(b.subject))return i66r(400,"bad_setting");
 var a=new Uint8Array(65);crypto.getRandomValues(a);a[0]=4;o.v.vapidPublic=b64u(a);o.src.vapidPublic="settings";o.sec.vapidPrivate={set:true,source:"settings"};if(b.subject){o.v.vapidSubject=b.subject;o.src.vapidSubject="settings"}return i66d(ins66view("push"))}
function b64u(a){var s="";for(var i=0;i<a.length;i++)s+=String.fromCharCode(a[i]);return btoa(s).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"")}
/* 演示的「/api/config」：服务名、助手名 / 简介 / 头像、主题、默认语言 → 和真实模式同一个 cfgApply 的后半段 */
function cfgDemo(){var I=ins66(),S0=I.services.v,A0=I.assistant.v,c={services:{},chat:CFG.chat};
 SVCS.forEach(function(id){var n={};["en","zh","ja"].forEach(function(l){var x=S0[id+".name."+l]||"";if(x)n[l]=x});c.services[id]={names:Object.keys(n).length?n:null,slug:S0[id+".slug"]||null}});
 var nm={},it={};["en","zh","ja"].forEach(function(l){nm[l]=A0["assistantName."+l]||A0["assistantName.en"]||"";it[l]=A0["assistantIntro."+l]||""});
 var ca={};for(var k in CFG.chat.assistant||{})ca[k]=CFG.chat.assistant[k];ca.name=nm;ca.intro=it;ca.avatarUrl=A0.assistantAvatarUrl||"";c.chat={};for(var k2 in CFG.chat)c.chat[k2]=CFG.chat[k2];c.chat.assistant=ca;
 c.theme={name:I.appearance.v.theme||"default",glass:I.appearance.v.glass==null?GLDEFAULT:I.appearance.v.glass};c.defaultLang=I.defaults.v.defaultLang;
 if(I.workspace)c.workspace={name:{en:I.workspace.v["name.en"]||"",zh:I.workspace.v["name.zh"]||"",ja:I.workspace.v["name.ja"]||""}};if(I.nav)c.nav={order:I.nav.v.order};cfgApply(c,true)}
/* 新的 /api/config 原地生效：服务名与路径、聊天（助手名等）、推送、默认语言、主题；然后重排导航、重画当前页、按新路径名改写地址 */
function cfgApply(c,demo){if(!c||!c.services)return;navOrdSet(c.nav&&c.nav.order);wsSet(c.workspace);if(!demo)prodSet(c.product);
 SVCS.forEach(function(id){var s=c.services[id]||{},n=s.names,o=null;if(n){CFG.langs.forEach(function(l){if(n[l]){o=o||{};o[l]=n[l]}})}if(s.slug){o=o||{};o.slug=s.slug}CFG.services[id]=o});
 if(c.chat&&typeof c.chat==="object")CFG.chat=c.chat;if(!demo&&c.push)CFG.push=c.push;if(c.defaultLang&&CFG.langs.indexOf(c.defaultLang)>=0)CFG.defaultLang=c.defaultLang;
 if(window.thcSet)thcSet(c.theme&&c.theme.name);if(window.glassSet)glassSet(c.theme&&c.theme.glass);if(!demo){window.CFGJ=JSON.stringify(c);glassCfgWrite(c)}
 try{mkslugs()}catch(_){}vnav();sxmk();if($("sx")&&!CCH.keep&&!glassSettingsBusy())sxdraw(0);draw(true);if(S.g===3&&$("chat"))imDraw();try{rsync()}catch(_){}}
/* 保存 / 恢复之后：影响 /api/config 的组重新取一次（不刷新页面就用新名字、新主题） */
/* ================= 0.6.7：实例设置改了 → SSE config.changed → 重拉公开配置（b22） ================= */
var CCH={t:0,g:{},all:false};INS.self={};
function insself(g){INS.self[g]=Date.now()}
function cfgChanged(d,resync){var gs=d&&Array.isArray(d.groups)?d.groups:[];gs.forEach(function(g){if(typeof g==="string"&&/^[a-z]+$/.test(g))CCH.g[g]=1});if(resync)CCH.all=true;
 clearTimeout(CCH.t);CCH.t=setTimeout(cfgRefresh,200)}
/* 当前开着的实例设置组（宽屏左右两栏时也算） */
function insopen(){if(!$("sx")||!isAdmin())return[];return SX.path.filter(function(k){return/^inst-/.test(k)}).map(function(k){return k.slice(5)})}
/* 设置页上有没保存的输入：文字框里的值和画出来时不一样（开关、选项是点了就存的，不算） */
function insdirty(){var el=$("sx");if(!el)return false;return[].some.call(el.querySelectorAll("input,textarea"),function(e){if(/^(checkbox|radio|file|range|button|submit)$/.test(e.type)||e.readOnly||e.disabled||e.id==="sxq")return false;return e.value!==e.defaultValue})}
function cfgRefresh(){var gs=Object.keys(CCH.g),all=CCH.all;CCH.g={};CCH.all=false;
 if(!API.live){CCH.keep=insdirty()||glassSettingsBusy();cfgDemo();CCH.keep=false}else fetch("/api/config",{credentials:"same-origin",cache:"no-store",headers:{Accept:"application/json"}}).then(function(r){return r.ok?r.json():null}).then(function(c){if(!c||!c.services)return;
  if(JSON.stringify(c)!==window.CFGJ){CCH.keep=insdirty()||glassSettingsBusy();try{cfgLive(c)}finally{CCH.keep=false}}},noop);
 insopen().forEach(function(g){if(g==="memo"||!all&&gs.indexOf(g)<0||Date.now()-(INS.self[g]||0)<3000)return;
  if(insdirty()||glassSettingsBusy()){toast(t("sx.inst.remoteDirty"));return}
  var o=JSON.stringify(INS.vals[g]||null);API.b6.instGet(g).then(function(r){if(insopen().indexOf(g)<0||insdirty())return;INS.vals[g]=r;if(g==="general")CFG.instance=pinst(r.values||{});
   if(JSON.stringify(r)!==o){sxmk();sxdraw(0);toast(t("sx.inst.remoteUpd"))}},noop)})}
/* 新的 /api/config 全部原地生效：cfgApply 那几项（服务名、聊天、推送、默认语言、主题）之外，再加动态、定位、登录方式、公开媒体、实例的公开项 */
function cfgLive(c){CFG.posts=pcfg(c.posts);CFG.geo=c.geo&&typeof c.geo==="object"?{enabled:!!c.geo.enabled,map:!!c.geo.map}:{enabled:false,map:false};CFG.publicMedia=c.publicMedia||{};
 if(c.auth&&typeof c.auth==="object")CFG.auth={idps:Array.isArray(c.auth.idps)?c.auth.idps:[],passwordAuthForUsers:c.auth.passwordAuthForUsers!==false,rss:c.auth.rss!==false};if(c.instance&&typeof c.instance==="object")CFG.instance=c.instance;
 var was=!!API.caps.chat;cfgApply(c);API.caps.chat=!!(CFG.chat&&CFG.chat.enabled);if(was!==API.caps.chat){if(API.caps.chat)imboot();else chsse.close();sxmk();vnav();draw(true)}}
function insafter(g){if(["services","workspace","nav","assistant","appearance","defaults","push"].indexOf(g)>=0)API.b6.cfgPull().then(noop,noop)}
function ask3(title,text,yes,fn,no){ask2(title,text,yes,fn);S.no2=no||null}
function rndtok(){var a=new Uint8Array(32);crypto.getRandomValues(a);return b64u(a)}   /* 256 位随机数，base64url 43 位（符合 16–512 个可打印字符） */
/* 一项的「来源」与说明尾巴：来自设置 / 来自环境变量 / 默认，对应的环境变量名，取值写法（后端的 hint 只有中文：中文界面才显示） */
function insrc(g,it){var V=INS.vals[g];if(!V)return"";var s=it.secret?(V.secrets&&V.secrets[it.key]||{}).source:(V.sources||{})[it.key];var h="";
 if(s)h+='<span class="sxbd'+(s==="settings"?" ok":"")+'">'+t("sx.inst.src."+(s==="settings"||s==="env"?s:"default"))+"</span>";
 if(it.env)h+='<span class="sxenv">'+t("sx.inst.env",{env:"<code>"+imesc(it.env)+"</code>"})+"</span>";
 var hn=it.hintKey?tk(it.hintKey,it.hint||""):it.hint||"";if(hn)h+='<span class="sxhint">'+imesc(hn)+"</span>";return h?'<span class="sxsrc">'+h+"</span>":""}
function inssrc0(g,it){var V=INS.vals[g];if(!V)return null;return it.secret?(V.secrets&&V.secrets[it.key]||{}).source:(V.sources||{})[it.key]}
/* 危险项：先确认再保存（开关只在打开时确认；清除密钥已经有自己的确认） */
function insdanger(g,it,v,go,no){if(!it.danger||it.type==="bool"&&v===false||it.secret&&v===""){go();return}
 ask3(tk(it.labelKey,it.key),imesc(tk(it.dangerKey,"")),t("sx.inst.dangerGo"),go,function(){insload(g).then(function(){sxmk();sxdraw(0)});if(no)no()})}
function insreset(g,it){insdanger(g,it,null,function(){API.b6.instReset(g,it.key).then(function(r){INS.vals[g]=r;insself(g);INS.err[g+"."+it.key]=null;insafter(g);sxmk();sxdraw(0);toast(t("sx.inst.resetDone"))},function(e){toast(errText(e))})})}
function insgen(g,it){var lab=tk(it.labelKey,it.key);insdanger(g,it,"x",function(){var v=rndtok();API.b6.instPut(g,(function(){var o={};o[it.key]=v;return o})()).then(function(r){INS.vals[g]=r;insself(g);insafter(g);sxmk();sxdraw(0);secshow(t("sx.inst.genT",{name:imesc(lab)}),v,t("sx.inst.genOnce"))},function(e){toast(errText(e))})})}
function insvapid(){var V=INS.vals.push,sub=V&&V.values&&V.values.vapidSubject;if(!sub){toast(t("sx.inst.vapidNeedSub"));return}
 ask3(t("sx.inst.vapidGen"),imesc(tk("settings.instance.push.vapidPrivate.danger","")),t("sx.inst.dangerGo"),function(){API.b6.vapidGen({confirm:true}).then(function(r){INS.vals.push=r;insself("push");insafter("push");sxmk();sxdraw(0);toast(t("sx.inst.vapidDone"))},function(e){toast(errText(e))})})}
/* 一项 → 若干组：在 sxgen 的结果上加来源、恢复、生成；头像按图片上传，简介用多行 */
function thcsw(n){var c={default:"#0a84ff",pink:"#c2306a",sky:"#0a6fb0",lavender:"#7448c7",bluepurple:"linear-gradient(120deg,#3d63e0,#7a3fd1)",mint:"#0b7a5c",peach:"#b8481f",cream:"#8a5a00",pinkblue:"linear-gradient(120deg,#c2306a,#3a64c9)"}[n];return c?'<i class="thsw" style="background:'+c+'" aria-hidden="true"></i>':""}
function insitem(g,it){if(g==="appearance"&&it.key==="theme"&&it.options){var it3={};for(var k3 in it)it3[k3]=it[k3];it3.options=it.options.map(function(o){var o2={};for(var k4 in o)o2[k4]=o[k4];o2.sw=thcsw(o.value);return o2});it=it3}var it2=it;if(it.key==="assistantAvatarUrl"){it2={};for(var k in it)it2[k]=it[k];it2.type="image"}else if(/^assistantIntro\./.test(it.key)){it2={};for(var k1 in it)it2[k1]=it[k1];it2.type="text"}
 var Gs=sxgen(it2,{get:function(){var vv=INS.vals[g];if(it.secret)return vv&&vv.secrets&&vv.secrets[it.key]&&vv.secrets[it.key].set;return vv&&vv.values?vv.values[it.key]:undefined},
   save:function(v){if(g==="appearance"&&it.key==="glass")return glassSave(v);return new Promise(function(res,rej){insdanger(g,it,v,function(){insput(g,it.key,v).then(res,rej)},function(){rej(aerr(0,"cancelled"))})})},
   err:function(){return INS.err[g+"."+it.key]},bad:function(){INS.err[g+"."+it.key]=K("err.c.bad_setting");sxmk();sxdraw(0)}});
 var G=Gs[0];if(!G)return Gs;var n0=G.n;G.n=function(){var a=sxv(n0)||"",e=G.err&&G.err();return e?a:a+insrc(g,it)};
 if(it.generatable)G.r.push({k:"btn",t:t("sx.inst.gen"),act:function(){insgen(g,it);return 0}});
 if(it.resettable&&inssrc0(g,it)==="settings")G.r.push({k:"btn",t:t(it.env?"sx.inst.resetEnv":"sx.inst.resetDef"),act:function(){insreset(g,it);return 0}});
 return Gs}
/* 分组页里的排序与小节标题（没列出的项按 schema 顺序接在后面） */
var INSLAY={assistant:[["sx.inst.sec.display",["assistantName.en","assistantName.zh","assistantName.ja","assistantIntro.en","assistantIntro.zh","assistantIntro.ja","assistantAvatarUrl"]],
  ["sx.inst.sec.connect",["assistantBridge","assistantAgent","assistantUrl","assistantToken","agentToken","notifyToken"]],["sx.inst.sec.limits",["assistantMaxConversations","assistantTimeoutSec","chatLiveTimeoutSec"]]]};
function insgroups(g,only){var S0=(INS.schema||[]).filter(function(x){return x.group===g})[0],V=INS.vals[g];if(!S0||!V)return[{r:[{k:"ro",t:t("common.loading"),v:""}]}];var out=[],items=S0.items.filter(function(it){return!only||only(it)}),done={};
 (INSLAY[g]||[]).forEach(function(sec){var L=sec[1].map(function(k){return items.filter(function(it){return it.key===k})[0]}).filter(Boolean);if(!L.length)return;out.push({t:t(sec[0]),r:[]});L.forEach(function(it){done[it.key]=1;out=out.concat(insitem(g,it))})});
 items.forEach(function(it){if(!done[it.key])out=out.concat(insitem(g,it))});
 if(g==="push")out.push({r:[{k:"btn",t:t("sx.inst.vapidGen"),act:function(){insvapid();return 0}}],n:t("sx.inst.vapidGenNote")});
 return out}
function sx6inst(P){var have=function(g){return!INS.schema||INS.schema.some(function(x){return x.group===g})},row=function(g){return{k:"go",t:tk("settings.instance."+g+".title",g),to:g==="memo"?"memoset":"inst-"+g}};
 var SEC=[["sx.inst.sec.site",["general","memo","storage","nweb"]],["sx.inst.sec.look",["services","workspace","nav","appearance","defaults"]],["sx.inst.sec.ext",["assistant","geo","stt","push","video"]],["",["security"]]],G=[],seen={};
 SEC.forEach(function(s){var L=s[1].filter(have);L.forEach(function(g){seen[g]=1});if(L.length)G.push({t:s[0]?t(s[0]):"",r:L.map(row)})});
 var rest=(INS.schema||[]).map(function(x){return x.group}).filter(function(g){return!seen[g]});if(rest.length)G.push({r:rest.map(row)});G.push({r:[],n:t("sx.inst.note")});
 P.inst={t:t("sx.inst.title"),ic:"sliders-horizontal",c:"#636366",d:t("sx.inst.desc"),admin:1,load:function(){return insload(null)},g:G};
 (INS.schema||["general","storage","nweb"].concat(INSG66).map(function(g){return{group:g}})).forEach(function(x){var g=x.group;if(g==="memo")return;
  P["inst-"+g]={t:tk("settings.instance."+g+".title",g),up:"inst",admin:1,load:function(){return insload(g)},g:g==="services"?inssvc():insgroups(g)}});
 SVCS.forEach(function(id){P["inst-services-"+id]={t:svc(id),up:"inst-services",admin:1,load:function(){return insload("services")},g:insgroups("services",function(it){return it.key.indexOf(id+".")===0})}})}
/* 服务名称与地址：每个服务一个子页（三语名称＋路径名），列表上显示现在的名字和地址 */
function inssvc(){if(!INS.vals.services)return[{r:[{k:"ro",t:t("common.loading"),v:""}]}];
 return[{r:SVCS.map(function(id){return{k:"go",t:imesc(svc(id)),to:"inst-services-"+id,v:function(){return"/"+imesc(SLUG&&SLUG[id]||id)+"/"}}}),n:tk("settings.instance.services.photos.slug.help")}]}
/* ---- 本人资料（/api/auth/profile）：行由用户级 schema 里 via=profile 的项生成 ---- */
var PRF={p:null,can:null,err:{}},PRFK=[{key:"profile.username",type:"string",effective:true,labelKey:"settings.user.profile.username.label",helpKey:"settings.user.profile.username.help"},{key:"profile.displayName",type:"string",effective:true,labelKey:"settings.user.profile.displayName.label",helpKey:"settings.user.profile.displayName.help"},
 {key:"profile.email",type:"string",effective:true,labelKey:"settings.user.profile.email.label",helpKey:"settings.user.profile.email.help"},{key:"profile.avatarUrl",type:"image",effective:true,labelKey:"settings.user.profile.avatarUrl.label",helpKey:"settings.user.profile.avatarUrl.help"},{key:"profile.description",type:"text",effective:true,labelKey:"settings.user.profile.description.label",helpKey:"settings.user.profile.description.help"}];
function prfload(){return Promise.all([usload(),API.b6.profile().then(function(r){PRF.p=r.profile;PRF.can=r.can})]).then(function(){return true})}
function prfsave(f,v){var o={};o[f]=v;PRF.err[f]=null;return API.b6.profileSave(o).then(function(r){PRF.p=r.profile;PRF.can=r.can||PRF.can;sxmk();sxdraw(0);draw(true);toast(t("sx.saved"))},function(e){PRF.err[f]=ekey(e);sxmk();sxdraw(0);throw e})}
function prfgroups(){if(!PRF.p)return[{r:[{k:"ro",t:t("common.loading"),v:""}]}];var L=(US6.items||[]).filter(function(x){return x.via==="profile"});if(!L.length)L=PRFK;var out=[];
 L.forEach(function(it){var f=it.key.replace(/^profile\./,""),ro=f==="username"&&PRF.can&&PRF.can.changeUsername===false||f==="displayName"&&PRF.can&&PRF.can.changeDisplayName===false;
  if(ro){out.push({r:[{k:"ro",t:tk(it.labelKey,f),v:imesc(PRF.p[f]||"")}],n:t(f==="username"?"err.c.username_change_disabled":"err.c.nickname_change_disabled")});return}
  out=out.concat(sxgen(it,{get:function(){return PRF.p[f]},save:function(v){return prfsave(f,v)},err:function(){return PRF.err[f]},bad:noop}))});return out}

/* ---- 已登录设备 ---- */
var SES6={items:null};
function devname(s){var d=s.device||{};return[d.browser,d.os].filter(Boolean).join(" · ")||t("sx.sess.unknown")}
function sessgroups(){var L=SES6.items;if(!L)return[{r:[{k:"ro",t:t("common.loading"),v:""}]}];var ic={mobile:IC.phone,tablet:IC.tablet2,desktop:IC.monitor};
 return[{r:L.map(function(s){var d=s.device||{};return{k:"act",t:'<span class="sxdev">'+(ic[d.type]||IC.monitor)+imesc(devname(s))+(s.current?'<span class="sxbd ok">'+t("sx.sess.this")+"</span>":"")+"</span>",
   sub:[s.addrPrefix?t("sx.sess.addr",{a:imesc(s.addrPrefix)}):"",t("sx.sess.seen",{t:fpast(Date.parse(s.lastSeenAt||s.createdAt))})].filter(Boolean).join(" · "),bt:t("sx.sess.out"),act:function(){sessout(s)}}}),n:t("sx.sess.note")},
  {r:[{k:"btn",t:t("sx.sess.others"),red:1,dis:function(){return L.length<2},act:function(){ask2(t("sx.sess.othersT"),t("sx.sess.othersX"),t("sx.sess.othersBtn"),function(){API.b6.sessOthers().then(function(r){toast(t("sx.sess.othersDone",{n:r.removed||0}));sessload().then(function(){sxmk();sxdraw(0)})},function(e){toast(errText(e))})});return 0}}]}]}
function sessload(){return API.b6.sessions().then(function(r){SES6.items=r.items||[];return true})}
function sessout(s){var go=function(){var was=meU();API.b6.sessOut(s.id).then(function(r){if(r&&r.current){toast(t("sx.sess.outThis"));shut();if(API.live){SES.me=null;LG.ret=null;afterAuth(was)}else signOut();return}toast(t("sx.sess.outDone"));sessload().then(function(){sxmk();sxdraw(0)})},function(e){toast(errText(e))})};
 if(s.current)ask2(t("sx.sess.thisT"),t("sx.sess.thisX"),t("sx.sess.out"),go);else go()}

/* ---- 个人访问令牌 ---- */
var TOK={items:null,limits:null,f:null};
function tokload(){return API.b6.tokens().then(function(r){TOK.items=r.items||[];TOK.limits=r.limits||{};return true})}
function tokform(){return TOK.f||(TOK.f={name:"",exp:30,sc:{"posts:read":true},err:null,busy:false})}
function scopelab(s){return tk("settings.token.scope."+s,s)}
function tokgroups(){var L=TOK.items;if(!L)return[{r:[{k:"ro",t:t("common.loading"),v:""}]}];var df={dateStyle:"medium"};
 return[{r:(L.length?L.map(function(x){var ex=x.expiresAt?t(x.expired?"sx.tok.expired":"sx.tok.expires",{d:fdate(Date.parse(x.expiresAt),df)}):tk("settings.token.expiry.never");
   return{k:"act",t:'<span class="sxdev">'+IC.key+imesc(x.name)+(x.legacy?'<span class="sxbd">'+tk("settings.token.legacy")+"</span>":"")+(x.expired?'<span class="sxbd off">'+t("sx.tok.expiredBadge")+"</span>":"")+"</span>",
    sub:fjoin(x.scopes.map(scopelab))+" · "+t("sx.tok.created",{d:fdate(Date.parse(x.createdAt),df)})+" · "+ex+" · "+(x.lastUsedAt?t("sx.tok.used",{t:fpast(Date.parse(x.lastUsedAt))}):t("sx.tok.never")),bt:t("sx.tok.revoke"),
    act:function(){ask2(t("sx.tok.revokeT",{name:imesc(x.name)}),t("sx.tok.revokeX"),t("sx.tok.revoke"),function(){API.b6.tokenDel(x.id).then(function(){toast(t("sx.tok.revoked"));tokload().then(function(){sxmk();sxdraw(0)})},function(e){toast(errText(e))})})}}}):[{k:"ro",t:t("sx.tok.none"),v:""}]),n:tk("settings.user.accessTokens.help")},
  {r:[{k:"go",t:t("sx.tok.new"),to:"tokennew",dis:function(){return L.length>=((TOK.limits||{}).max||20)}}]}]}
function toknewgroups(){var F=tokform(),Lm=TOK.limits||{},EX=Lm.expiryDays||[7,30,90,180,365,null],SC0=(Lm.scopes||[]).slice();
 return[{r:[{k:"in",t:t("sx.tok.name"),ph:t("admin.ph.required"),get:function(){return F.name},set:function(v){F.name=v}}],n:function(){return terr(F.err)||""},err:function(){return!!F.err}},
  {t:t("sx.tok.expiry"),r:EX.map(function(n){return{k:"radio",t:n?tk("settings.token.expiry.days").replace("{n}",n):tk("settings.token.expiry.never"),get:function(){return F.exp===n},set:function(){F.exp=n}}})},
  {t:t("sx.tok.scopes"),r:SC0.map(function(s){return{k:"sw",t:scopelab(s),get:function(){return!!F.sc[s]},set:function(v){F.sc[s]=v}}}),n:t(SC0.indexOf("admin")>=0?"sx.tok.scopesNoteAdm":"sx.tok.scopesNote")},
  {r:[{k:"btn",t:F.busy?t("common.loading"):t("sx.tok.create"),prim:1,dis:function(){return F.busy},act:function(){toknew();return 0}}]}]}
function toknew(){var F=tokform(),sc=Object.keys(F.sc).filter(function(k){return F.sc[k]});if(!F.name.trim()){F.err=K("sx.tok.needName");sxmk();sxdraw(0);return}if(!sc.length){F.err=K("err.c.bad_scope");sxmk();sxdraw(0);return}
 F.busy=true;F.err=null;sxmk();sxdraw(0);API.b6.tokenNew({name:F.name.trim(),expiresInDays:F.exp,scopes:sc}).then(function(r){TOK.f=null;tokload().then(function(){sxmk();sxgo(["acct","tokens"],-1);secshow(t("sx.tok.createdT"),r.secret,tk("settings.token.shownOnce"))})},function(e){F.busy=false;F.err=ekey(e);sxmk();sxdraw(0)})}
/* 只显示一次的密钥（令牌、Webhook 签名密钥）：复制按钮、「我已保存」才能关（点外面不关） */
function secshow(title,secret,note){var d=document.createElement("div");d.className="sheetwrap a2 secw";d.innerHTML='<section class="glass alert secx" role="alertdialog" aria-modal="true"><b>'+title+"</b><p>"+imesc(note)+'</p><code class="secv" id="secv" tabindex="0">'+imesc(secret)+'</code><div><button data-seccp="1">'+IC.copy+t("common.copy")+'</button><button class="prim" data-secok="1">'+t("sx.sec.saved")+"</button></div></section>";$("ov").appendChild(d);d.dataset.v=secret;glassUp()}
document.addEventListener("click",function(e){var b=e.target.closest&&e.target.closest("[data-seccp],[data-secok]");if(!b)return;var w=b.closest(".secw");if(!w)return;e.stopPropagation();if(b.dataset.seccp)copyText(w.dataset.v);else w.remove()},true);

/* ---- Webhook ---- */
var HK={items:null,events:null,limits:null,dl:{},f:null,ed:{},err:{}};
function hkload(){return API.b6.hooks().then(function(r){HK.items=r.items||[];HK.events=r.events||[];HK.limits=r.limits||{};return true})}
function hkfind(id){return(HK.items||[]).filter(function(h){return h.id===id})[0]}
function hkstate(h){return h.enabled?'<span class="sxbd ok">'+t("sx.hk.on")+"</span>":'<span class="sxbd off">'+tk("settings.webhook.disabled."+(h.disabledReason||"manual"))+"</span>"}
function hkgroups(){var L=HK.items;if(!L)return[{r:[{k:"ro",t:t("common.loading"),v:""}]}];
 return[{r:L.length?L.map(function(h){return{k:"go",t:'<span class="sxdev">'+IC.webhook+imesc(h.title)+"</span>",to:"hook-"+h.id,v:function(){return hkstate(h)}}}):[{k:"ro",t:t("sx.hk.none"),v:""}],n:tk("settings.user.webhooks.help")},
  {r:[{k:"go",t:t("sx.hk.new"),to:"hooknew",dis:function(){return L.length>=((HK.limits||{}).max||10)}}]}]}
function hkevrows(get,set){return(HK.events||[]).map(function(ev){return{k:"sw",t:tk("settings.webhook.event."+ev,ev),get:function(){return get().indexOf(ev)>=0},set:function(v){var L=get().filter(function(x){return x!==ev});if(v)L.push(ev);set(L)}}})}
function hkform(){return HK.f||(HK.f={title:"",url:"",events:null,inc:true,sec:"generate",err:null,busy:false})}
function hknewgroups(){var F=hkform();return[{r:[{k:"in",t:t("sx.hk.title"),ph:t("admin.ph.required"),get:function(){return F.title},set:function(v){F.title=v}},{k:"in",t:t("sx.hk.url"),type:"url",nocap:1,ph:"https://",get:function(){return F.url},set:function(v){F.url=v}}],n:function(){return terr(F.err)||t("sx.hk.urlNote")},err:function(){return!!F.err}},
  {t:t("sx.hk.events"),r:hkevrows(function(){return F.events||(HK.events||[]).slice()},function(L){F.events=L}).concat([{k:"sw",t:tk("settings.webhook.includeComments"),get:function(){return F.inc},set:function(v){F.inc=v}}])},
  {t:tk("settings.webhook.secret"),r:[["generate","sx.hk.secGen"],["none","sx.hk.secNone"]].map(function(x){return{k:"radio",t:t(x[1]),get:function(){return F.sec===x[0]},set:function(){F.sec=x[0]}}}),n:tk("settings.webhook.secret.help")},
  {r:[{k:"btn",t:F.busy?t("common.loading"):t("sx.hk.create"),prim:1,dis:function(){return F.busy},act:function(){hknew();return 0}}]}]}
function hknew(){var F=hkform();if(!F.title.trim()||!F.url.trim()){F.err=K("sx.hk.need");sxmk();sxdraw(0);return}F.busy=true;F.err=null;sxmk();sxdraw(0);
 API.b6.hookNew({title:F.title.trim(),url:F.url.trim(),events:F.events||(HK.events||[]).slice(),includeComments:F.inc,secret:F.sec==="generate"?"generate":null}).then(function(r){HK.f=null;hkload().then(function(){sxmk();sxgo(["acct","hooks","hook-"+r.webhook.id],-1);if(r.secret)secshow(t("sx.hk.secT"),r.secret,t("sx.hk.secOnce"))})},
  function(e){F.busy=false;F.err=e.reason?[K("sx.err.reason"),{msg:errText(e),why:tk("err.reason."+e.reason,e.reason)}]:ekey(e);sxmk();sxdraw(0)})}
function hksave(h,ch){HK.err[h.id]=null;return API.b6.hookSave(h.id,ch).then(function(r){var i=HK.items.indexOf(h);if(i>=0)HK.items[i]=r.webhook;sxmk();sxdraw(0);if(r.secret)secshow(t("sx.hk.secT"),r.secret,t("sx.hk.secOnce"));else toast(t("sx.saved"))},
  function(e){HK.err[h.id]=e.reason?[K("sx.err.reason"),{msg:errText(e),why:tk("err.reason."+e.reason,e.reason)}]:ekey(e);sxmk();sxdraw(0);throw e})}
function hkdl(id){return API.b6.hookDeliveries(id).then(function(r){HK.dl[id]=r.items||[];return true})}
function dlrow(h,x){var ok=x.state==="success",lab=tk("settings.webhook.state."+x.state,x.state);return{k:"act",t:'<span class="sxdev"><span class="sxbd '+(ok?"ok":x.state==="failed"?"off":"")+'">'+lab+"</span>"+imesc(tk("settings.webhook.event."+x.event,x.event))+"</span>",
  sub:[fdate(Date.parse(x.lastAttemptAt||x.createdAt),{dateStyle:"short",timeStyle:"medium"}),x.lastStatus?"HTTP "+x.lastStatus:"",x.lastMs!=null?funit(x.lastMs,"millisecond"):"",x.lastError?imesc(x.lastError):""].filter(Boolean).join(" · "),
  acc:1,bt:x.canResend&&x.state!=="pending"?t("sx.hk.resend"):"",act:function(){if(!x.canResend)return;API.b6.hookTest(h.id,x.id).then(function(r){toast(t(r.delivery.state==="success"?"sx.hk.testOk":"sx.hk.testFail"));hkdl(h.id).then(function(){hkload().then(function(){sxmk();sxdraw(0)})})},function(e){toast(errText(e))})}}}
function hkpage(h){var ed=HK.ed[h.id]||(HK.ed[h.id]={st:{ed:false}});return{t:imesc(h.title),up:"hooks",load:function(){return hkdl(h.id)},hdr:function(){return'<div class="sxhc sxhu"><span class="sxi" style="background:#5e5ce6">'+IC.webhook+"</span><b>"+imesc(h.title)+"</b><small>"+imesc(h.url)+'</small><div class="bds">'+hkstate(h)+"</div></div>"},g:[
  {r:[{k:"sw",t:t("sx.hk.enabled"),get:function(){return!!h.enabled},set:function(v){hksave(h,{enabled:v}).then(null,noop)}}],n:function(){return h.disabledReason==="auto_failures"?'<span class="hkwarn">'+t("sx.hk.autoOff",{n:h.failStreak||5})+"</span>":t("sx.hk.enabledNote")},err:function(){return h.disabledReason==="auto_failures"}},
  {r:[{k:"in",t:t("sx.hk.title"),get:function(){return h.title},set:noop,commit:function(v){v=v.trim();if(v&&v!==h.title)hksave(h,{title:v}).then(null,noop)}},{k:"in",t:t("sx.hk.url"),type:"url",nocap:1,ph:h.url,get:function(){return""},set:noop,commit:function(v){v=v.trim();if(v)hksave(h,{url:v}).then(null,noop)}}],
   n:function(){return terr(HK.err[h.id])||t("sx.hk.urlEdit")},err:function(){return!!HK.err[h.id]}},
  {t:t("sx.hk.events"),r:hkevrows(function(){return h.events||[]},function(L){hksave(h,{events:L}).then(null,noop)}).concat([{k:"sw",t:tk("settings.webhook.includeComments"),get:function(){return!!h.includeComments},set:function(v){hksave(h,{includeComments:v}).then(null,noop)}}])},
  {r:[{k:"sec",t:tk("settings.webhook.secret"),st:ed.st,set0:function(){return!!h.hasSecret},key:"hk-"+h.id,act:function(a){if(a==="ch"){ed.st.ed=!ed.st.ed;sxdraw(0)}else if(a==="clr")ask2(t("sx.sec.clearT",{name:tk("settings.webhook.secret")}),t("sx.sec.clearX"),t("sx.sec.clear"),function(){hksave(h,{secret:null}).then(null,noop)});
     else if(a==="ok"){var ip=document.querySelector('#sx [data-sec="hk-'+h.id+'"]'),v=ip?ip.value:"";ed.st.ed=false;hksave(h,{secret:v||"generate"}).then(null,noop)}}}],n:function(){return t("sx.hk.secNote")}},
  {r:[{k:"btn",t:t("sx.hk.test"),act:function(){API.b6.hookTest(h.id).then(function(r){var x=r.delivery;toast(t(x.state==="success"?"sx.hk.testOk":"sx.hk.testFail")+(x.lastStatus?" · HTTP "+x.lastStatus:x.lastError?" · "+x.lastError:""));hkdl(h.id).then(function(){hkload().then(function(){sxmk();sxdraw(0)})})},function(e){toast(errText(e))});return 0}}]},
  {t:t("sx.hk.deliveries"),r:(HK.dl[h.id]||[]).length?HK.dl[h.id].slice(0,50).map(function(x){return dlrow(h,x)}):[{k:"ro",t:t(HK.dl[h.id]?"sx.hk.noDeliveries":"common.loading"),v:""}],n:t("sx.hk.dlNote")},
  {r:[{k:"btn",t:t("sx.hk.delete"),red:1,act:function(){ask2(t("sx.hk.delT",{name:imesc(h.title)}),t("sx.hk.delX"),t("common.delete"),function(){API.b6.hookDel(h.id).then(function(){hkload().then(function(){sxmk();sxgo(["acct","hooks"],-1);toast(t("common.deleted"))})},function(e){toast(errText(e))})});return 0}}]}]}}

/* ---- 单点登录：我已绑定的提供方、绑定 / 解绑（绑定 = 整页跳到提供方，回来落在 /settings/#sso=bound|error） ---- */
var SSB={items:null};
function ssbload(){return Promise.all([cfgauth(),API.b6.ssoBinds()]).then(function(R0){SSB.items=R0[1].items||[];return true})}   /* 提供方列表现取一次（管理员可能刚加） */
function ssbgroups(){var I=(CFG.auth&&CFG.auth.idps)||[];if(!SSB.items)return[{r:[{k:"ro",t:t("common.loading"),v:""}]}];var B={};SSB.items.forEach(function(x){B[x.idpId]=x});
 return[{r:I.length?I.map(function(p){var b=B[p.id];return{k:"act",t:'<span class="sxdev">'+IC.shield2+imesc(p.title)+(b?'<span class="sxbd ok">'+t("sx.sso.bound")+"</span>":"")+"</span>",sub:b?t("sx.sso.subject",{s:imesc(b.subjectHint||"")})+(b.lastLoginAt?" · "+t("sx.sso.last",{t:fpast(Date.parse(b.lastLoginAt))}):""):t("sx.sso.notBound"),
   acc:!b,bt:t(b?"sx.sso.unbind":"sx.sso.bind"),act:function(){if(b)ask2(t("sx.sso.unbindT",{name:imesc(p.title)}),t("sx.sso.unbindX"),t("sx.sso.unbind"),function(){API.b6.ssoUnbind(p.id).then(function(){toast(t("sx.sso.unbound"));ssbload().then(function(){sxmk();sxdraw(0)})},function(e){toast(errText(e))})});
    else API.b6.ssoBind(p.id).then(function(r){if(r&&r.url){location.href=r.url;return}toast(t("sx.sso.boundToast",{name:p.title}));ssbload().then(function(){sxmk();sxdraw(0)})},function(e){toast(errText(e))})}}}):[{k:"ro",t:t("sx.sso.noIdp"),v:""}],n:tk("settings.user.ssoBindings.help")}]}

/* ---- 管理员：身份提供方。表单字段来自 /api/admin/idps/schema；client secret 只写；填 issuer 后可以「发现」端点；测试连通；警告逐条显示 ---- */
var IDP={items:null,rd:"",schema:null,f:{},err:{},busy:false,bind:{},chk:{}};
function idpload(){var L=[API.b6.idps().then(function(r){IDP.items=r.items||[];IDP.rd=r.redirectUri||""})];if(!IDP.schema)L.push(API.b6.idpSchema().then(function(r){IDP.schema=r.fields||[];IDP.rd=r.redirectUri||IDP.rd}));return Promise.all(L).then(function(){return true})}
function idpfind(id){return(IDP.items||[]).filter(function(x){return x.id===id})[0]}
function idpget(F,k){var a=k.split("."),v=F;for(var i=0;i<a.length;i++){v=v==null?undefined:v[a[i]]}return v}
function idpset(F,k,v){var a=k.split("."),o=F;for(var i=0;i<a.length-1;i++){o=o[a[i]]||(o[a[i]]={})}o[a[a.length-1]]=v}
function idpform(id){var f=IDP.f[id||"new"];if(f)return f;if(!IDP.schema)return{_sec:""};   /* schema 还没取到：不缓存空表单（否则默认值丢了） */var x=id?idpfind(id):null,F={};(IDP.schema||[]).forEach(function(fd){if(fd.secret)return;var v=x?idpget(x,fd.key):fd["default"];if(v!==undefined)idpset(F,fd.key,JSON.parse(JSON.stringify(v)))});F._sec="";return IDP.f[id||"new"]=F}
function idpbody(F){var b={};(IDP.schema||[]).forEach(function(fd){if(fd.key==="type")return;   /* schema 里有 type（只有 oauth2），但创建 / 修改接口不收这个键（会 400 bad_idp） */
  if(fd.secret){if(F._sec)b[fd.key]=F._sec;return}var v=idpget(F,fd.key);if(v!==undefined)idpset(b,fd.key,v)});return b}
function idpfields(id){var F=idpform(id),x=id?idpfind(id):null,out=[];
 (IDP.schema||[]).forEach(function(fd){if(fd.key==="type"&&(fd.options||[]).length<2)return;var it={key:fd.key,type:fd.secret?"string":fd.type,effective:true,labelKey:fd.labelKey,helpKey:fd.helpKey,options:fd.options,required:fd.required};
  if(fd.secret){out.push({r:[{k:"pw",t:tk(fd.labelKey,fd.key),ph:F._sec?t("sx.idp.secFilled"):x&&x.hasClientSecret?t("sx.idp.secKeep"):t("admin.ph.required"),ac:"new-password",get:function(){return""},set:function(v){F._sec=v},show:function(){return!!F._ss},flip:function(){F._ss=!F._ss}}],n:tk(fd.helpKey)+(x?" · "+t(x.hasClientSecret?"sx.sec.set":"sx.sec.unset"):"")});return}
  var g=sxgen(it,{get:function(){return idpget(F,fd.key)},save:function(v){idpset(F,fd.key,v);return Promise.resolve()},err:noop,bad:noop});
  g.forEach(function(G){G.r.forEach(function(r){if(r.k==="in"||r.k==="ta"){r.set=function(v){if(it.type==="stringList")idpset(F,fd.key,String(v).split(/[\s,]+/).filter(Boolean));else idpset(F,fd.key,v)};r.commit=noop;r.get=function(){var v=idpget(F,fd.key);return Array.isArray(v)?v.join(" "):v==null?"":String(v)};if(r.k==="ta")r.k="in"}
    if(r.k==="sw"){var s0=r.set;r.set=function(v){s0(v)}}if(r.k==="radio")r.redraw=1})});
  if(fd.key==="issuer")g.push({r:[{k:"btn",t:t("sx.idp.discover"),act:function(){idpdisc(id);return 0}}]});out=out.concat(g)});return out}
function idperr(id){return terr(IDP.err[id||"new"])}
function idppage(id){var x=id?idpfind(id):null,F=idpform(id),key=id||"new";
 var G=[{r:[{k:"ro",t:t("sx.idp.redirect"),v:'<span class="sxsel">'+imesc(IDP.rd)+"</span>"},{k:"btn",t:t("sx.idp.copyRedirect"),act:function(){copyText(IDP.rd);return 0}}],n:t("sx.idp.redirectNote")}];
 if(x&&(x.warnings||[]).length)G.push({r:[],n:function(){return x.warnings.map(function(w){return'<span class="hkwarn">'+tk("sx.idp.warn."+w,w)+"</span>"}).join("<br>")},err:function(){return true}});
 G=G.concat(idpfields(id));
 G.push({r:[{k:"btn",t:IDP.busy?t("common.loading"):t(x?"common.save":"sx.idp.create"),prim:1,dis:function(){return IDP.busy},act:function(){idpsave(id);return 0}}],n:function(){return idperr(id)},err:function(){return!!IDP.err[key]}});
 if(x){G.push({r:[{k:"btn",t:t("sx.idp.test"),act:function(){API.b6.idpTest(id).then(function(r){IDP.chk[id]=r;sxmk();sxdraw(0)},function(e){IDP.err[key]=ekey(e);sxmk();sxdraw(0)});return 0}}].concat((IDP.chk[id]&&IDP.chk[id].checks||[]).map(function(c){return{k:"ro",t:imesc(c.name||c.step||""),v:'<span class="sxbd '+(c.ok?"ok":"off")+'">'+t(c.ok?"sx.idp.ok":"sx.idp.bad")+"</span>"+(c.code?" "+imesc(c.code):"")}}))});
  G.push({r:[{k:"btn",t:t("sx.idp.delete"),red:1,act:function(){ask2(t("sx.idp.delT",{name:imesc(x.title)}),t("sx.idp.delX"),t("common.delete"),function(){API.b6.idpDel(id).then(function(){idpload().then(function(){cfgauth();sxmk();sxgo(["admin","idps"],-1);toast(t("common.deleted"))})},function(e){toast(errText(e))})});return 0}}]})}
 return{t:x?imesc(x.title):t("sx.idp.new"),up:"idps",admin:1,g:G}}
function idpdisc(id){var F=idpform(id),iss=String(F.issuer||"").trim();if(!iss){IDP.err[id||"new"]=K("sx.idp.needIssuer");sxmk();sxdraw(0);return}
 API.b6.idpDiscover(iss).then(function(r){["authUrl","tokenUrl","userInfoUrl","jwksUrl"].forEach(function(k){if(r[k])F[k]=r[k]});if(r.issuer)F.issuer=r.issuer;IDP.err[id||"new"]=null;sxmk();sxdraw(0);toast(t("sx.idp.discovered"))},function(e){IDP.err[id||"new"]=e.reason?[K("sx.err.reason"),{msg:errText(e),why:imesc(e.reason)}]:ekey(e);sxmk();sxdraw(0)})}
function cfgauth(){if(!API.live){return Promise.resolve()}return fetch("/api/config",{credentials:"same-origin",cache:"no-store",headers:{Accept:"application/json"}}).then(function(r){return r.ok?r.json():null}).then(function(c){if(c&&c.auth)CFG.auth=c.auth},noop)}
function idpsave(id){var F=idpform(id),b=idpbody(F);if(!id&&!b.title){IDP.err.new=K("err.c.bad_idp");sxmk();sxdraw(0);return}IDP.busy=true;IDP.err[id||"new"]=null;sxmk();sxdraw(0);
 API.b6.idpSave(id,b).then(function(r){IDP.busy=false;delete IDP.f[id||"new"];idpload().then(function(){cfgauth();sxmk();if(!id)sxgo(["admin","idps","idp-"+r.idp.id],-1);else sxdraw(0);toast(t("sx.saved"))})},function(e){IDP.busy=false;IDP.err[id||"new"]=e.reason?[K("sx.err.reason"),{msg:errText(e),why:imesc(e.reason)}]:ekey(e);sxmk();sxdraw(0)})}
function idpgroups(){var L=IDP.items;if(!L)return[{r:[{k:"ro",t:t("common.loading"),v:""}]}];
 return[{r:L.length?L.map(function(x){return{k:"go",t:'<span class="sxdev">'+IC.shield2+imesc(x.title||"?")+"</span>",to:"idp-"+x.id,v:function(){return x.enabled?(x.usable?'<span class="sxbd ok">'+t("sx.idp.on")+"</span>":'<span class="sxbd">'+t("sx.idp.incomplete")+"</span>"):'<span class="sxbd off">'+t("sx.idp.off")+"</span>"}}}):[{k:"ro",t:t("sx.idp.none"),v:""}],n:t("sx.idp.note")},
  {r:[{k:"go",t:t("sx.idp.new"),to:"idpnew"}]}]}
/* 用户详情里：为每个提供方预填这个用户的绑定标识（PUT …/bindings/<userId>；留空 = 删除绑定） */
function idpuser(u){var L=(IDP.items||[]);if(!L.length)return null;
 return{t:t("sx.idp.userT"),r:L.map(function(x){var B=IDP.bind[x.id]||{};return{k:"in",t:imesc(x.title),nocap:1,ph:t("sx.idp.subjectPh"),get:function(){return B[u.id]||""},set:noop,commit:function(v){v=v.trim();var was=B[u.id]||"";if(v===was)return;
   (v?API.b6.idpBindPut(x.id,u.id,v):API.b6.idpBindDel(x.id,u.id)).then(function(){B[u.id]=v;IDP.bind[x.id]=B;u._ie=null;sxmk();sxdraw(0);toast(t("sx.saved"))},function(e){u._ie=ekey(e);sxmk();sxdraw(0)})}}}),n:function(){return u._ie?terr(u._ie):t("sx.idp.userNote")},err:function(){return!!u._ie}}}
function idpbinds(){return idpload().then(function(){return Promise.all((IDP.items||[]).map(function(x){return API.b6.idpBinds(x.id).then(function(r){var B={};(r.items||[]).forEach(function(b){B[b.userId]=b.subject});IDP.bind[x.id]=B})}))}).then(function(){return true})}

/* ---- 把以上页面接进设置的数据表（sxmk 的最后调用） ---- */
function sx6(P){var me=meU();if(!me)return;
 var acct=P.acct;if(acct){var gi=0;acct.g.splice(1,0,{r:[{k:"go",t:t("sx.prof.title"),to:"profile",v:function(){return imesc(me.dn)}}]},
   {r:[{k:"go",t:t("sx.sess.title"),to:"sessions"},{k:"go",t:t("sx.tok.title"),to:"tokens"},{k:"go",t:t("sx.hk.title2"),to:"hooks"}].concat((CFG.auth&&CFG.auth.idps||[]).length?[{k:"go",t:t("sx.sso.title"),to:"ssob"}]:[])});void gi}
 P.profile={t:t("sx.prof.title"),up:"acct",load:prfload,g:prfgroups()};
 P.sessions={t:t("sx.sess.title"),up:"acct",load:sessload,g:sessgroups()};
 P.tokens={t:t("sx.tok.title"),up:"acct",load:tokload,g:tokgroups()};
 P.tokennew={t:t("sx.tok.new"),up:"tokens",load:function(){return TOK.limits?Promise.resolve(false):tokload()},g:toknewgroups()};
 P.hooks={t:t("sx.hk.title2"),up:"acct",load:hkload,g:hkgroups()};
 P.hooknew={t:t("sx.hk.new"),up:"hooks",load:function(){return HK.events?Promise.resolve(false):hkload()},g:hknewgroups()};
 (HK.items||[]).forEach(function(h){P["hook-"+h.id]=hkpage(h)});
 P.ssob={t:t("sx.sso.title"),up:"acct",load:ssbload,g:ssbgroups()};
 /* 用户级 schema 里有、界面上还没有的设置：补进对应的类别页（现在的后端没有这种项；以后加了自动出现） */
 (US6.items||[]).forEach(function(it){if(it.via!=="settings"||HAND6[it.key])return;var pg=P[UGRP[it.group]||"general"];if(!pg)return;
  pg.g=pg.g.concat(sxgen(it,{get:function(){return US6.vals[it.key]},save:function(v){var o={};o[it.key]=v;US6.vals[it.key]=v;return API.settings.put(o).then(function(){US6.err[it.key]=null;sxmk();sxdraw(0)},function(e){US6.err[it.key]=ekey(e);sxmk();sxdraw(0);throw e})},err:function(){return US6.err[it.key]},bad:noop}))});
 if(isAdmin()){sx6inst(P);P.idps={t:t("sx.idp.title"),up:"admin",admin:1,load:idpload,g:idpgroups()};P.idpnew=idppage(null);P.idpnew.load=function(){return IDP.schema?Promise.resolve(false):idpload()};
  (IDP.items||[]).forEach(function(x){P["idp-"+x.id]=idppage(x.id)});if(P.admin)P.admin.g.push({r:[{k:"go",t:t("sx.inst.title"),to:"inst"},{k:"go",t:t("sx.idp.title"),to:"idps"}]});
  USERS.forEach(function(u){var pg=P["user-"+u.id];if(!pg||BUILDCH.bundleId==="digitaq-developer"&&prodBoardOnly())return;pg.load=idpbinds;var G=idpuser(u);if(G)pg.g.splice(pg.g.length-1,0,G)})}}

/* ---- 登录页：单点登录按钮、管理员用密码登录的折叠入口；回来时 #sso=ok / #sso=error&code=… ---- */
function lgsso(){var I=(CFG.auth&&CFG.auth.idps)||[];if(!I.length)return"";return'<div class="lgsso">'+I.map(function(p){
 /* TYDD 登录方（id tydd）：登录入口两行，字取素材库品牌用语（brand.login.ask／brand.login.go，产品决定 定稿） */
 if(p.id==="tydd")return"<p>"+imesc(t("brand.login.ask"))+'</p><button type="button" class="lgs" data-sso="'+mdesc(p.id)+'">'+IC.shield2+"<span>"+imesc(t("brand.login.go"))+"</span>"+IC.right+"</button>";
 return'<button type="button" class="lgs" data-sso="'+mdesc(p.id)+'">'+IC.shield2+"<span>"+t("login.sso",{name:imesc(p.title)})+"</span></button>"}).join("")+"</div>"}
function lgpwhide(){return!!(CFG.auth&&CFG.auth.passwordAuthForUsers===false&&(CFG.auth.idps||[]).length)&&!SU.pwOpen}
function ssogo(id){if(API.live){var gb=document.querySelector('.lgs[data-sso="'+id+'"] span');if(gb){gb.parentNode.disabled=true;gb.textContent=t("login.ssoGoing")}location.href="/api/auth/sso/"+encodeURIComponent(id)+"/start";return}
 var D={bind:API.b6.demoBinds()},uid=null;for(var k in D.bind){var a=k.split(":");if(a[0]===id){uid=a[1];break}}var u=uid&&USERS.filter(function(x){return x.id===uid})[0];
 if(!u||u.off){SU.err.login=K(u?"err.c.sso_user_disabled":"err.c.sso_not_bound");login(true);return}ME_ID=u.id;afterAuth(null)}
function ssofrag(){var h=location.hash||"";if(!/^#sso=/.test(h))return;var p=new URLSearchParams(h.slice(1)),st=p.get("sso"),code=p.get("code")||"";
 try{history.replaceState(null,"",location.pathname.replace(/^\/login\/?$/,"/")+location.search)}catch(_){}
 var key=code&&tget("en","err.c."+code)!=null?"err.c."+code:"err.c.sso_failed";
 if(st==="ok"){if(meU())toast(t("login.ssoOk"));return}
 if(st==="bound"){if(meU()){settingsPage(["ssob"]);toast(t("sx.sso.boundOk"))}return}
 if(st==="error"){if(meU()&&/^\/settings/.test(location.pathname)){settingsPage(["ssob"]);toast(t(key))}else{SU.err.login=K("login.ssoFamErr");if($("login"))login(true);else{LG.want=true;gate()}}}}
/*@@seg:j6*/
var SU={un:"",dn:"",pw:"",pw2:"",lang:null,show:{},err:{}};
function upw(u){return u.pw||"nweb1234"}      /* 原型：假用户的密码都是 nweb1234；管理员添加的用户用当时填的初始密码 */
function terr(e){return e?(typeof e==="string"?t(e):t(e[0],e[1])):""}      /* 错误存成键（或 [键, 变量]），画的时候再翻译：换语言后错误也跟着换 */
function lgfield(k,lab,type,ac,val,err){err=terr(err);var pw=type==="password",sh=pw&&SU.show[k];
 return'<label class="lgl"><span>'+lab+'</span><input data-su="'+k+'" name="'+k+'" type="'+(pw&&!sh?"password":"text")+'" autocomplete="'+ac+'" autocapitalize="off" spellcheck="false" value="'+imesc(val||"")+'" aria-invalid="'+!!err+'" aria-describedby="lge-'+k+'">'+
  (pw?'<button type="button" class="eye" data-sueye="'+k+'" aria-label="'+(sh?t("admin.pwHide"):t("admin.pwShow"))+'" aria-pressed="'+!!sh+'">'+(sh?IC.eyeoff:IC.eye)+"</button>":"")+'</label><div class="lge" id="lge-'+k+'" role="alert">'+(err||"")+"</div>"}
function lghtml(){var E=SU.err,ns=API.auth.needsSetup();
 if(ns)return'<form class="lgf" id="suf" novalidate><div class="lgi">'+prodLogo()+"</div><h1>"+prodApp()+"</h1><p>"+t("setup.sub")+"</p>"+
   '<div class="lgg">'+lgfield("un",t("admin.f.un"),"text","username",SU.un,E.un)+"</div>"+'<div class="lgn">'+t("setup.unHint")+"</div>"+     /* 用户名单独成组，格式提示紧跟在它下面（以前排在「显示名」下面，像在说显示名） */
   '<div class="lgg">'+lgfield("dn",t("admin.f.dn"),"text","name",SU.dn,E.dn)+"</div>"+
   '<div class="lgg">'+lgfield("pw",t("login.password"),"password","new-password",SU.pw,E.pw)+lgfield("pw2",t("setup.pw2"),"password","new-password",SU.pw2,E.pw2)+"</div>"+
   '<div class="lgn">'+t("admin.pwHint")+"</div>"+
   '<div class="lgt">'+t("admin.f.lang")+'</div>'+segm({id:"sulang",aria:t("admin.f.lang"),opts:CFG.langs.map(function(l){return{k:{lang:LANGS[l].html,"data-sulang":l},t:LANGS[l].self,on:LANG===l}})})+
   '<div class="lge lgfail" id="lge-setup" role="alert">'+terr(E.form)+'</div><button class="lgb" type="submit"'+(SU.busy?" disabled":"")+">"+t(SU.busy?"setup.busy":"setup.go")+"</button></form>";
 return'<form class="lgf" id="lgf" novalidate><div class="lgi">'+prodLogo()+"</div><h1>"+prodApp()+"</h1><p>"+imesc(brandLoginText(t("login.sub")))+"</p>"+lgsso()+(lgpwhide()?'<div class="lge lgfail" id="lge-login" role="alert">'+terr(E.login)+'</div><button type="button" class="lgg2" data-lgpw="1">'+t("login.adminPw")+"</button>":'<div class="lgg">'+lgfield("lu",t("login.username"),"text","username",SU.lu,"")+lgfield("lp",t("login.password"),"password","current-password",SU.lp,"")+ 
   '</div><div class="lge lgfail" id="lge-login" role="alert">'+terr(E.login)+'</div><button class="lgb" type="submit"'+(SU.busy?" disabled":"")+">"+t(SU.busy?"login.busy":"login.signIn")+"</button>")+(gpub()?'<button type="button" class="lgg2" data-lgguest="1">'+t("login.guest")+"</button>":"")+"<small>"+t("login.noAccount")+"</small>"+(API.caps.demo&&USERS.length?"<small class=\"lgd\">"+t("login.demo",{un:imesc(USERS[0].un),pw:"nweb1234"})+"</small>":"")+"</form>"}
function login(on){var el=$("login");if(!on){if(el)el.remove();R.classList.remove("signedout");return}
 if(!el){el=document.createElement("section");el.id="login";el.className="login";$("app").appendChild(el)}
 el.setAttribute("aria-label",API.auth.needsSetup()?t("setup.sub"):t("login.signIn"));el.innerHTML=lghtml();R.classList.add("signedout")}
function suerr(k,msg){msg=terr(msg);var e=$("lge-"+k),i=document.querySelector('[data-su="'+k+'"]');if(e)e.textContent=msg||"";if(i)i.setAttribute("aria-invalid",!!msg)}
document.addEventListener("input",function(e){var k=e.target.dataset&&e.target.dataset.su;if(!k)return;SU[k]=e.target.value;if(SU.err[k]){delete SU.err[k];suerr(k,"")}if(k==="lu"||k==="lp"){SU.err.login="";suerr("login","")}});
document.addEventListener("click",function(e){var b=e.target.closest&&e.target.closest("#login button");if(!b)return;
 if(b.dataset.sueye){var k=b.dataset.sueye,sh=SU.show[k]=!SU.show[k],ip=b.parentNode.querySelector("input");ip.type=sh?"text":"password";b.innerHTML=sh?IC.eyeoff:IC.eye;b.setAttribute("aria-pressed",sh);b.setAttribute("aria-label",sh?t("admin.pwHide"):t("admin.pwShow"));ip.focus()}
 else if(b.dataset.sulang){SU.lang=b.dataset.sulang;setLang(SU.lang)}
 else if(b.dataset.sso)ssogo(b.dataset.sso);
 else if(b.dataset.lgpw){SU.pwOpen=true;login(true);var lu=document.querySelector('[data-su="lu"]');lu&&lu.focus()}
 else if(b.dataset.lgguest){LG.want=false;LG.ret=null;if(gate())draw()}});      /* 引导页上换语言：即时生效，填过的字保留 */
function lgbusy(v){SU.busy=v;var b=document.querySelector("#login .lgb"),ns=API.auth.needsSetup();if(b){b.disabled=v;b.textContent=t(v?(ns?"setup.busy":"login.busy"):(ns?"setup.go":"login.signIn"))}}
/* 引导页的错误：前端只查「必填」「两次密码一样」，用户名规则、密码长度以后端为准（错误码就地显示在对应的格子下面） */
function suset(E){SU.err=E;["un","dn","pw","pw2"].forEach(function(k){suerr(k,E[k])});suerr("setup",E.form);var bad=["un","dn","pw","pw2"].filter(function(k){return E[k]})[0];if(bad){var ip=document.querySelector('[data-su="'+bad+'"]');ip&&ip.focus()}return!!(bad||E.form)}
document.addEventListener("submit",function(e){var f=e.target;if(!f||(f.id!=="lgf"&&f.id!=="suf"))return;e.preventDefault();if(SU.busy)return;
 if(f.id==="lgf"){var un=(SU.lu||"").trim();if(!un||!SU.lp){SU.err.login=K("login.fail");suerr("login",SU.err.login);return}
  lgbusy(true);API.auth.signin(un,SU.lp).then(function(){SU.lp="";SU.busy=false;afterAuth(null)},
   function(er){lgbusy(false);var c=er.code;SU.err.login=c==="bad_credentials"||c==="bad_request"?K("login.fail"):ekey(er);suerr("login",SU.err.login)});return}
 var E={},u2=(SU.un||"").trim();
 if(!u2)E.un=K("admin.err.unRequired");if(!SU.pw)E.pw=K("err.c.bad_password");else if(SU.pw2!==SU.pw)E.pw2=K("setup.err.pwMismatch");
 if(suset(E))return;
 lgbusy(true);API.auth.setup({username:u2,displayName:(SU.dn||"").trim()||u2,password:SU.pw,lang:SU.lang||LANG}).then(function(){SU={un:"",dn:"",pw:"",pw2:"",lang:null,show:{},err:{}};afterAuth(null)},
  function(er){lgbusy(false);var c=er.code,k=ekey(er),E2={};
   if(c==="setup_done"){SU={un:"",dn:"",pw:"",pw2:"",lang:null,show:{},err:{login:k}};login(true);return}     /* 别人已经建好了：换成登录页 */
   if(c==="bad_username"||c==="username_taken")E2.un=k;else if(c==="bad_display_name")E2.dn=k;else if(c==="bad_password"||/^password_/.test(c))E2.pw=k;else E2.form=k;suset(E2)})});
document.addEventListener("focusin",function(e){if(!e.target.closest||!e.target.closest("#login"))return;setTimeout(function(){var b=document.querySelector("#login .lgb");if(b&&R.classList.contains("imkb"))b.scrollIntoView({block:"nearest"})},320)});
