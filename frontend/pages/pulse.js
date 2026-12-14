/* 运行状况（pulse，看板顶部一行＋弹层）：从 nweb.tpl.html、board-home.js、board-home.css 原样搬出（t_18fe9387）；BPQ 占位在原位换回，产物与抽出前逐字节相同。 */
/*@@seg:p1*/
/* ---- Board pulse, v1 (产品决定: the top of the board answers "is it moving, how much, when is the next release, is anything stuck").
   Only data the page already has: lanes (tk.ln), blocked flags, the waiting column. No parallel limit, quota or estimates yet: those blocks are left out, not invented.
   Wording and icons: rules/用词与图标.md. One state = fixed icon + number; words only when something is wrong. ---- */
var CBPU_TRAINS=[7,13,19];   /* release times of the day (Tokyo hours): the Developer train schedule; fixed here until the server reports it */
var CBPU={ver:false,park:false};
function cbPuNext(){var d=new Date(Date.now()+324e5),h=d.getUTCHours()+d.getUTCMinutes()/60,n=CBPU_TRAINS.filter(function(x){return x>h})[0];if(n==null)n=CBPU_TRAINS[0];return(n<10?"0":"")+n+":00"}
/* ---- Board pulse, v2: the snapshot the Mac running the Hermes team pushes every 1-2 minutes (server: modules/board/server/collab/pulse.mjs).
   Older than 5 minutes = not used for the live numbers; blocks drawn from it then say "HH:MM 更新" instead of passing old numbers off as now. ---- */
var CBPU_STALE=3e5;
if(typeof cfApply==="function"){var pu0apply=cfApply;cfApply=function(b){if(b&&typeof b==="object"&&"pulse"in b)CFS.pulse=b.pulse&&typeof b.pulse==="object"?b.pulse:null;return pu0apply.apply(this,arguments)}}
function cbPuSnap(){var p=cbS().pulse;if(!p||typeof p!=="object")return null;var at=cfMs(p.generatedAt);if(!at)return null;return{p:p,at:at,fresh:Date.now()-at<=CBPU_STALE}}
function cbPuHM(ms){var d=new Date(ms+324e5),f=function(n){return(n<10?"0":"")+n};return f(d.getUTCHours())+":"+f(d.getUTCMinutes())}
function cbPuUpd(S){return S&&!S.fresh?" <small>"+imesc(t("cb.pu.upd",{t:cbPuHM(S.at)}))+"</small>":""}
function cbPuRole(r){return["dev","proto","ops","pm"].indexOf(r)>=0?r:"oth"}
function cbPuChip(parts,label,cls){return'<u class="cbpuc '+(cls||"")+'" role="img" aria-label="'+imesc(label)+'" title="'+imesc(label)+'">'+parts.map(function(q){return(CBI[q[0]]||"")+(q[1]!=null?"<span>"+imesc(q[1])+"</span>":"")}).join("")+"</u>"}
function cbPuSys(S){var s=S&&S.fresh&&S.p.system||null,g=s&&s.gateway;if(!s)return null;if(g&&g.state==="down")return{lv:"d",head:t("cb.pu.gwDown")};if(g&&g.state==="draining")return{lv:"d",head:t("cb.pu.gwDrain")};if(s.board&&s.board.state==="down")return{lv:"d",head:t("cb.pu.sys.board")+" "+t("cb.pu.sys.down")};return null}
/* 产品决定 ("这个阻塞什么意思？要我干嘛？"): a hold is sorted before it is shown.
   stuck   = 阻塞: something went wrong and nobody is on it (orange, counted in the row, listed first);
   you     = 待处理: it waits for him (sign off, reply, try, decide); the first line says what to do, a tap opens the ticket;
   park    = 暂缓: someone took it over, it was merged into another ticket, or it waits for another ticket (grey, folded, count only);
   shipped = the ticket is already out (its release <= the live version, or it reached the close step): not listed at all.
   Keyword rules, no model; the same rules run in tools/board-pulse/snapshot.py block_kind() (shared cases: tools/board-pulse/block-kind-cases.json),
   and the snapshot's own blockedClass for the ticket wins. The hold's own words are never shown: they are written for the team. */
var CBPU_RX={ship:/已(?:随\s*v?\d+(?:\.\d+){1,2}\s*)?(?:上线|发布|发版|出正式版)|已在正式版/,merge:/并入|合入|合并到|合进/,dep:/等|先|依赖|之后|完成后|待/,   /* @cjk-ok: rules match the team's own Chinese hold notes */
 own:/产品负责人|Owner|owner/,act:/定稿|回复|答复|回话|试用|试一下|试试|真机验|确认|拍板|批复|批准|选定|挑选|决定/,wait:/等|待|经|请|需/,   /* @cjk-ok: rules match the team's own Chinese hold notes */
 hand:/接手|交给|转给|转交|改由|改为|移交|暂放|暂缓|按计划|搁置|排在/};   /* @cjk-ok: rules match the team's own Chinese hold notes */
function cbPuKind(id,why){var s=String(why||""),R=CBPU_RX,dep=(s.match(/T-\d{1,4}/g)||[]).filter(function(x){return x!==id})[0]||null,c;   /* @cjk-ok: rules match the team's own Chinese hold notes */
 if(R.ship.test(s))return{k:"shipped"};
 if(dep&&R.merge.test(s))return{k:"park",to:"merged",dep:dep};
 if(dep&&R.dep.test(s))return{k:"park",to:"dep",dep:dep};
 c=s.split(/[，,。；;\n]/).filter(function(x){return R.own.test(x)&&R.act.test(x)&&R.wait.test(x)})[0];   /* @cjk-ok: rules match the team's own Chinese hold notes */
 if(c)return{k:"you",act:/定稿/.test(c)?"finalize":/回复|答复|回话/.test(c)?"reply":/试|真机验/.test(c)?"try":"decide",obj:/图|设计/.test(c)?"design":/原型/.test(c)?"proto":/方案/.test(c)?"plan":""};   /* @cjk-ok: rules match the team's own Chinese hold notes */
 if(R.hand.test(s))return{k:"park",to:"handed",who:/本地\s*Claude|Supervisor|Fable|Opus/i.test(s)?"sup":/开发|\bdev\b/i.test(s)?"dev":/运维|\bops\b/i.test(s)?"ops":""};   /* @cjk-ok: rules match the team's own Chinese hold notes */
 return{k:"stuck"}}
function cbPuShipped(tk){var R=rvRel(tk.p),v=rvV(tk.release),c=R&&rvV(R.cur);if(tk.step==="close")return true;if(!v||!c)return false;
 if(rvCarried(tk))return false;
 var x=rvProd(tk.p),vn=rvIsNew(tk.p,tk.release,[tk]);if(x&&x.legacyMax&&vn!==(x.era==="new"))return!vn;   /* the other numbering: old numbers are all out once the live one is new; new ones are not out while it is still old */
 return rvCmp(v,c)<=0}
function cbPuClass(tk,why,x){if(cbPuShipped(tk))return{k:"shipped"};var k=x&&x.blockedClass,c=cbCardOf(tk.id,null,true),optional=tk.g!=="wait"&&c&&c.waitsForOwner===false;
 if(k&&typeof k==="object"&&["stuck","you","park","shipped"].indexOf(k.k)>=0&&!(optional&&k.k==="you"))return k;
 if(tk.deps&&tk.deps.length)return{k:"park",to:"dep",dep:tk.deps[0]};if(tk.who==="owner"&&!optional)return{k:"you",act:"decide",obj:""};
 k=cbPuKind(tk.id,why);return optional&&k.k==="you"?{k:"stuck"}:k}
function cbPuAsk(id,k){return t("cb.pu.ask."+(["finalize","reply","try","decide"].indexOf(k.act)>=0?k.act:"decide"),{id:id,o:k.obj&&["design","proto","plan"].indexOf(k.obj)>=0?t("cb.pu.obj."+k.obj):""})}
function cbPuParkWhy(k){return k.to==="merged"&&k.dep?t("cb.pu.park.merged",{id:k.dep}):k.to==="dep"&&k.dep?t("cb.pu.park.dep",{id:k.dep}):["sup","dev","ops"].indexOf(k.who)>=0?t("cb.pu.park.handedTo",{who:t("cb.pu.r."+k.who)}):t("cb.pu.park.handed")}
function cbPuData(){var run=[],q=0,blk=[],ask=[],park=[],you=0,rel=[],S=cbPuSnap(),X={};
 (S&&Array.isArray(S.p.tickets)?S.p.tickets:[]).forEach(function(x){if(x&&x.ticket)X[x.ticket]=x});
 cbS().tickets.forEach(function(tk){if(tk.g==="dropped"||tk.g==="done"||!cbScope(tk))return;if(tk.g==="wait")you++;
  var L=cbLn(tk);L.forEach(function(l){if(cbFresh(l))run.push({tk:tk,l:l});else if(l.state==="todo"&&!l.pause)q++});
  var B=L.filter(function(l){return l.state==="blocked"})[0];
  if(B||rvStuck(tk)){var x=X[tk.id],why=B&&(B.note||"")||tk.workload&&typeof tk.workload.stuck==="string"&&tk.workload.stuck||"",k=cbPuClass(tk,why||x&&x.blockedWhy,x),
    bc=x&&Array.isArray(x.cards)?x.cards.filter(function(c){return c&&c.status==="blocked"})[0]:null,o={tk:tk,at:B?cfMs(B.changedAt):cfMs(x&&x.blockedSince),k:k,role:bc&&bc.role?cbPuRole(bc.role):""};
   (k.k==="you"?ask:k.k==="park"?park:k.k==="stuck"?blk:[]).push(o)}
  if(["merge","toProto","toCanary","canary","integ","toDev","release"].indexOf(tk.step)>=0)rel.push(tk.id)});
 var L=S&&S.fresh&&S.p.lanes,n=run.length,w=null,old=function(a,b){return(a.at||Infinity)-(b.at||Infinity)};blk.sort(old);ask.sort(old);park.sort(old);
 if(L&&typeof L.running==="number"){n=L.running;q=typeof L.ready==="number"?L.ready:q;w=L.target||L.max||null}
 return{run:run,n:n,w:w,q:q,blk:blk,ask:ask,park:park,you:you,rel:rel,next:cbPuNext(),S:S,L:L,sys:cbPuSys(S)}}
function cbPuK(icon,label,html,cls){return'<span class="cbpuk '+(cls||"")+'" role="img" aria-label="'+imesc(label)+'" title="'+imesc(label)+'">'+CBI[icon]+"<span>"+html+"</span></span>"}
function cbPuDot(d){var lv=d.sys?d.sys.lv:d.blk.length?"w":"ok";   /* glossary §3/§6: blocked / abnormal = triangle alert (orange / red); all clear keeps the green dot */
 return lv==="ok"?'<svg class="cbpud ok" viewBox="0 0 10 10" aria-hidden="true"><circle cx="5" cy="5" r="5"/></svg>':'<i class="cbpud cbpuw '+lv+'" aria-hidden="true">'+CBI.warn+"</i>"}
function cbPuRow(){var d=cbPuData(),a=[];
 if(d.sys)a.push('<b class="d">'+imesc(d.sys.head)+"</b>");
 else if(d.blk.length)a.push('<b class="w">'+imesc(t("cb.pu.blkN",{n:d.blk.length}))+"</b>");
 a.push(d.w?cbPuK("run",t("cb.pu.runCap",{n:d.n,w:d.w}),d.n+"<em>\uff0f"+d.w+"</em>"):cbPuK("run",t("cb.pu.run")+" "+d.n,String(d.n)));
 a.push(cbPuK("queue",t("cb.pu.queue")+" "+d.q,String(d.q)));
 a.push(cbPuK("send",t("cb.pu.next")+" "+d.next,d.next));
 return'<button type="button" class="cbpurow press" data-cbpu="open" aria-haspopup="dialog" aria-label="'+imesc(t("cb.pu.title"))+'">'+cbPuDot(d)+'<span>'+a.join("")+"</span>"+CBI.right+"</button>"}
function cbPuH(icon,k){return"<h4>"+(icon?CBI[icon]:"")+imesc(t(k))+"</h4>"}
function cbPuBody(){var d=cbPuData(),h="",G={},S=d.S,P=S&&S.p;
 if(d.sys)h+='<div class="cbpual d"><b>'+imesc(d.sys.head)+"</b></div>";
 var since=function(o){return o.at?t("cb.pu.for",{d:pjDur(Date.now()-o.at)}):""},row=function(o,cls,top,sub){return'<div class="'+cls+'" role="button" tabindex="0" data-cbpu="tk" data-id="'+imesc(o.tk.id)+'">'+(top?"<em>"+imesc(top)+"</em>":"")+"<b>"+imesc(o.tk.id+" "+(o.tk.title||""))+"</b>"+(sub?"<span>"+imesc(sub)+"</span>":"")+"</div>"};
 /* 阻塞 first and only for real trouble; 待处理 right under it: what he is asked to do, then the waiting column */
 if(d.blk.length)h+=cbPuH("warn","cb.pu.blk")+d.blk.map(function(o){return row(o,"cbpual",null,[o.role?t("cb.pu.r."+o.role):"",since(o)].filter(Boolean).join(" · "))}).join("");
 h+=cbPuH("wait","cb.pu.you")+d.ask.map(function(o){return row(o,"cbpual you",cbPuAsk(o.tk.id,o.k),since(o))}).join("")+(d.you||!d.ask.length?'<div class="cbpubig'+(d.you?' cbpubtn" role="button" tabindex="0" data-cbpu="you':'')+'"><b>'+(d.you||0)+'</b><span>'+imesc(d.you?t("cb.pu.youN",{n:""}).trim():t("cb.pu.you0"))+"</span>"+(d.you?CBI.right:"")+"</div>":"");   /* T-293 ⑤：三节同一样式（大号数字＋一行小字） */
 d.run.forEach(function(o){var k=o.l.assignee||"—";(G[k]=G[k]||{n:0,m:{}}).n++;var m=cbModelName(cbServed(o.l)||o.l.model);if(m)G[k].m[m]=1});
 var L=d.L;
 h+=cbPuH("run","cb.pu.run")+'<div class="cbpubig"><b>'+d.n+(d.w?"<small>\uff0f"+imesc(t("cb.pu.cap",{n:d.w}))+"</small>":"")+"</b><span>"+imesc(t("cb.pu.queue")+" "+d.q)+"</span>"+(L&&typeof L.doneLastHour==="number"?"<span>"+imesc(t("cb.pu.hour",{n:L.doneLastHour}))+"</span>":"")+"</div>";
 if(L&&Array.isArray(L.roles)&&L.roles.length)h+='<p class="cbpup cbpuleg">'+L.roles.filter(function(r){return r&&r.running}).map(function(r){var k=cbPuRole(r.role);return"<span>"+CBI["r"+k]+imesc(t("cb.pu.r."+k)+" "+r.running)+"</span>"}).join("")+"</p>";
 else h+=d.run.length?'<p class="cbpup">'+Object.keys(G).sort(function(a,b){return G[b].n-G[a].n}).map(function(k){var m=Object.keys(G[k].m);return imesc(k+" "+G[k].n+(m.length?" ("+m.join(", ")+")":""))}).join(" · ")+"</p>":'<p class="cbpup">'+imesc(t("cb.pu.run0"))+"</p>";
 if(L){var why=[];if(L.notFull&&L.notFull.reason==="no_ready_work")why.push(t("cb.pu.idle"));else if(L.notFull)why.push(t("cb.pu.limited"));if(L.target&&L.max&&L.target<L.max)why.push(t("cb.pu.narrow",{w:L.target,m:L.max}));h+=why.map(function(x){return'<p class="cbpup">'+imesc(x)+"</p>"}).join("")}
 if(P)h+=cbPuSaid(S)+cbPuEta(S);
 h+=cbPuH("send","cb.pu.next")+'<div class="cbpubig"><b>'+imesc(d.next)+"</b><span>"+imesc(t("cb.pu.relN",{n:d.rel.length}))+"</span>"+(d.rel.length?'<span class="cbpurel">'+imesc(d.rel.join(" "))+"</span>":"")+"</div>";
 if(P)h+=cbPuQuota(S)+cbPuSysH(S);
 /* 暂缓: held on purpose, someone has it; folded, grey, count only until he opens it */
 if(d.park.length)h+='<button type="button" class="cbpufold cbpupark" data-cbpu="park" aria-expanded="'+!!CBPU.park+'"><span>'+imesc(t("cb.pu.park"))+'</span><i class="cbgn">'+d.park.length+"</i>"+CBI.down+"</button>"+(CBPU.park?d.park.map(function(o){return row(o,"cbpuli cbpuhold","",[cbPuParkWhy(o.k),since(o)].filter(Boolean).join(" · "))}).join(""):"");
 h+=cbPuH("","cb.pu.legend")+'<p class="cbpuleg">'+[["run","cb.pu.run"],["queue","cb.pu.queue"],["noack","cb.pu.noack"],["wait","cb.pu.you"],["send","cb.pu.next"],["warn","cb.pu.blk"],["rdev","cb.pu.r.dev"],["rproto","cb.pu.r.proto"],["rops","cb.pu.r.ops"],["rpm","cb.pu.r.pm"]].map(function(q){return"<span>"+CBI[q[0]]+imesc(t(q[1]))+"</span>"}).join("")+"</p>";
 return h}
/* his recent words (server joins its inbox with the snapshot): fixed icons, words only in aria-label / long-press */
function cbPuSaid(S){var I=(S.p.instructions||[]).filter(function(x){return x&&typeof x==="object"});if(!I.length)return"";
 return cbPuH("chat","cb.pu.said").replace("</h4>",cbPuUpd(S)+"</h4>")+I.map(function(x){var k=["reject","request","reply","hold","idea"].indexOf(x.kind)>=0?x.kind:"request",r=cbPuRole(x.role),c;
  if(x.state==="waiting"){var d=pjDur((x.waitingMin||0)*6e4);c=cbPuChip([["noack",d]],t("cb.pu.s.noack",{d:d}),(x.waitingMin||0)>=5?"you":"")}
  else if(x.state==="running")c=cbPuChip([["r"+r],["run"]],t("cb.pu.s.run",{r:t("cb.pu.r."+r)}),"run");
  else if(x.state==="queued")c=cbPuChip([["r"+r],["queue",x.queuePos!=null?String(x.queuePos):null]],t("cb.pu.s.queue",{n:x.queuePos||"?"}),"run");
  else c='<span>'+imesc(t("cb.pu.s.ack"))+"</span>";
  var tk=x.ticket&&cbTix(x.ticket);
  return'<div class="cbpuli"'+(tk?' role="button" tabindex="0" data-cbpu="tk" data-id="'+imesc(x.ticket)+'"':"")+'><b class="cut">'+imesc(t("cb.pu.k."+k))+" "+(x.ticket?"<small>"+imesc(x.ticket)+"</small>":"")+imesc(x.text?"\u300c"+x.text+"\u300d":"")+"</b>"+c+"</div>"}).join("")}
/* expected delivery: the snapshot's estimate per ticket (median of the same kind of task + queue place + release train); no basis = no time */
function cbPuTiming(x,at){var owner=cfMs(x.ownerAt),late=null,peak=0;
 if(owner||x.noEta==="blocked")return{owner:owner,late:null};
 var C=Array.isArray(x.cards)?x.cards:[];
 C.forEach(function(c){var start=cfMs(c.startedAt),m=c.basis&&c.basis.medianMin,eta=cfMs(c.eta);
  if(c.status==="running"&&start&&m>0){eta=start+m*6e4;var age=at-start;
   if(age>2*m*6e4){var byMin=Math.floor((at-eta)/6e4);if(!late||byMin>late.byMin)late={byMin:byMin,median:m}}}
  peak=Math.max(peak,eta)});
 if(!late&&x.noEta==="over_median"&&peak&&C.every(function(c){return cfMs(c.eta)||c.noEta==="over_median"&&cfMs(c.startedAt)&&c.basis&&c.basis.medianMin>0})){
  owner=peak;
  if(x.via==="train"){var day=Math.floor((Math.max(peak,at)+324e5)/864e5)*864e5-324e5;
   owner=CBPU_TRAINS.map(function(h){return day+h*36e5}).find(function(d){return d>=Math.max(peak,at)})||day+864e5+CBPU_TRAINS[0]*36e5}}
 return{owner:owner,late:late}}
function cbPuEta(S){var P=S.p,pz=P.paused||{},pt=pz.tickets||[],pp=pz.projects||[],R=[];
 (Array.isArray(P.tickets)?P.tickets:[]).forEach(function(x){var tk=x&&x.ticket&&cbTix(x.ticket);if(!tk||tk.g==="done"||tk.g==="dropped"||pt.indexOf(tk.id)>=0||pp.indexOf(tk.p)>=0)return;var k=x.noEta==="blocked"?cbPuClass(tk,x.blockedWhy,x):null;if(k&&k.k==="shipped")return;var q=cbPuTiming(x,S.at);R.push({x:x,tk:tk,o:q.owner,late:q.late,k:k})});
 if(!R.length)return"";
 R.sort(function(a,b){var A=a.o?0:a.late?1:2,B=b.o?0:b.late?1:2;return A-B||a.o-b.o||(b.late?b.late.byMin:0)-(a.late?a.late.byMin:0)});
 return cbPuH("queue","cb.pu.eta").replace("</h4>",cbPuUpd(S)+"</h4>")+R.slice(0,12).map(function(o){var x=o.x,C=Array.isArray(x.cards)?x.cards:[],run=C.filter(function(c){return c.status==="running"})[0],rdy=C.filter(function(c){return c.status==="ready"})[0],blk=C.filter(function(c){return c.status==="blocked"})[0],late=o.late,right,sub="",chip="";
  if(o.o)right='<u>'+imesc(t("cb.pu.at",{t:cbPuHM(o.o)}))+"</u>";
  else if(late)right='<u class="late">'+imesc(t("cb.pu.lateN",{d:pjDur(late.byMin*6e4)}))+"</u>";
  else right='<u class="no">'+imesc(t("cb.pu.noEta"))+"</u>";
  var bk=blk&&o.k&&o.k.k!=="stuck"?o.k:null;if(bk)blk=null;   /* a hold that waits for him or is parked is not drawn as trouble */
  if(blk)chip=cbPuChip([["warn"],["r"+cbPuRole(blk.role)]],t("cb.pu.why.blocked")+" · "+t("cb.pu.r."+cbPuRole(blk.role)),"late");
  else if(bk&&bk.k==="you")chip=cbPuChip([["wait"]],t("cb.pu.you"),"you");
  else if(run)chip=cbPuChip([["r"+cbPuRole(run.role)],["run"]],t("cb.pu.r."+cbPuRole(run.role))+" · "+t("cb.pu.st.run"),late?"late":"");
  else if(rdy)chip=cbPuChip([["r"+cbPuRole(rdy.role)],["queue",rdy.queuePos!=null?String(rdy.queuePos):null]],t("cb.pu.r."+cbPuRole(rdy.role))+" · "+t("cb.pu.st.queue",{n:rdy.queuePos||"?"}));
  if(bk)sub=bk.k==="you"?cbPuAsk(o.tk.id,bk):cbPuParkWhy(bk);
  else if(x.noEta==="blocked")sub=t("cb.pu.why.blocked");
  else if(late)sub=t("cb.pu.why.over",{n:late.median});
  else if(o.o)sub=x.via==="train"?t("cb.pu.via.train",{t:cbPuHM(o.o)}):x.via==="app"?t("cb.pu.via.app"):"";
  else sub=t({waiting_on_parent:"cb.pu.why.parent",scheduled:"cb.pu.why.sched",not_triaged:"cb.pu.why.triage",no_history:"cb.pu.why.hist"}[x.noEta]||"cb.pu.noEta");
  return'<div class="cbpuli" role="button" tabindex="0" data-cbpu="tk" data-id="'+imesc(o.tk.id)+'"><b class="cut"><small>'+imesc(o.tk.id)+"</small>"+imesc(o.tk.title||"")+"</b>"+right+'<span class="cbpusub'+(late||blk?" late":"")+'">'+chip+(sub?"<i>"+imesc(sub)+"</i>":"")+"</span></div>"}).join("")}
function cbPuQuota(S){var Q=S.p.quota||{},A=Array.isArray(Q.accounts)?Q.accounts:[];if(!A.length&&!Q.gptBalance)return"";
 var W=function(w){return w.key==="5h"?t("cb.pu.q.5h",{n:Math.round(w.leftPct)}):w.key==="fable_weekly"?t("cb.pu.q.fable",{n:Math.round(w.leftPct)}):t("cb.pu.q.week",{n:Math.round(w.leftPct)})};
 return cbPuH("","cb.pu.quota").replace("</h4>",cbPuUpd(S)+"</h4>")+A.map(function(a){var w=Array.isArray(a.windows)?a.windows.filter(function(x){return x&&typeof x.leftPct==="number"}):null,m=w&&w.length?w.slice().sort(function(x,y){return x.leftPct-y.leftPct})[0]:null,r=m&&cfMs(m.resetAt);
  return'<div class="cbpuli"><b class="cut">'+imesc(a.name||a.id||"")+"</b>"+(m?"<u>"+imesc(W(m))+"</u>":'<u class="no">'+imesc(t("cb.pu.q.none"))+"</u>")+(m?"<span>"+imesc([r?t("cb.pu.q.reset",{t:cbPuHM(r)+(r-Date.now()>864e5?" ("+new Date(r+324e5).toISOString().slice(5,10).replace("-","/")+")":"")}):""].concat(w.filter(function(x){return x!==m}).map(W)).filter(Boolean).join(" · "))+"</span>":"")+"</div>"}).join("")+
  (Q.gptBalance&&typeof Q.gptBalance.credits==="number"?'<p class="cbpup">'+imesc(t("cb.pu.q.bal",{n:Q.gptBalance.credits.toLocaleString()}))+"</p>":"")}
function cbPuSysH(S){var s=S.p.system;if(!s||typeof s!=="object")return"";var bad=(Array.isArray(s.problems)?s.problems:[]).filter(function(k){return s[k]});
 return cbPuH("","cb.pu.sys").replace("</h4>",cbPuUpd(S)+"</h4>")+'<p class="cbpup">'+imesc(s.ok&&!bad.length?t("cb.pu.sys.ok"):bad.map(function(k){var st=s[k].state;return t("cb.pu.sys."+k)+" "+t("cb.pu.sys."+(st==="draining"?"draining":st==="stale"?"stale":"down"))}).join(" · ")||t("cb.pu.q.none"))+"</p>"}
function cbPuOpen(){var d=cbPuData();layer("cbPuS",'<section class="glass sheet llp l3s rvsheet" role="dialog" aria-modal="true" aria-label="'+imesc(t("cb.pu.title"))+'"><header><b class="rvnm">'+cbPuDot(d)+'<span>'+imesc(t("cb.pu.title"))+'</span></b><button type="button" class="glass round press g-x" data-l3x="cbPuS" aria-label="'+imesc(t("common.close"))+'" title="'+imesc(t("common.close"))+'">'+IC.x+'</button></header><div class="cbpusb" id="cbPuSb">'+cbPuBody()+"</div></section>")}
function cbPuRepaint(){var c=CB.col;CB.pre=null;cbPaint();if(c){cbGoCol(c);setTimeout(function(){cbGoCol(c)},120)}}   /* a repaint must not move him to another column */
addEventListener("click",function(e){var q=e.target.closest&&e.target.closest("[data-cbpu]");if(!q)return;e.stopPropagation();var k=q.dataset.cbpu,S=$("cbPuS");
 if(k==="open")cbPuOpen();
 else if(k==="ver1"||k==="ver0"){CBPU.ver=k==="ver1";cbPuRepaint()}
 else if(k==="park"){CBPU.park=!CBPU.park;var sb=$("cbPuSb");if(sb){var y=sb.scrollTop;sb.innerHTML=cbPuBody();sb.scrollTop=y}}
 else if(k==="you"){if(S)S.remove();CB.col="wait";cbPaint();cbGoCol("wait",true)}
 else if(k==="tk"){if(S)S.remove();cbOpen(q.dataset.id)}},true);
/*@@seg:p2*/
  /* ---- ⑤ 运行状况：面板的上下沿（页首最低一枚按钮的下沿＋8；标签栏／对话钮最高上沿−8，D-1770）和中宽档贴着那一行弹出的位置，都量出来、不写死 ---- */
  function puBox() {
    if (R.classList.contains('tier-short')) {
      var hb = 0;
      ['#gHead', '#gDqh'].forEach(function (q) { var e = $(q); if (e && e.offsetWidth) $$('button,.dqh-b,.g-title', e).forEach(function (b) { var r = b.getBoundingClientRect(); if (r.width && r.bottom > hb && r.bottom < innerHeight / 2) hb = r.bottom }) });
      if (hb) R.style.setProperty('--g-pu-t', Math.round(hb + 8) + 'px');
      var bt = innerHeight;
      ['#gBar', '#gDqh'].forEach(function (q) { var e = $(q); if (e && e.offsetWidth) { var r = e.getBoundingClientRect(); if (r.height && r.top > innerHeight / 2 && r.top < bt) bt = r.top } });
      R.style.setProperty('--g-pu-b', Math.round(innerHeight - bt + 8) + 'px');
    }
  }
  function pulse() {
    var row = $('.cbpurow');
    if (row && row.offsetParent) { var r = row.getBoundingClientRect(); R.style.setProperty('--g-pu-t', Math.round(r.bottom + 8) + 'px'); R.style.setProperty('--g-pu-l', Math.round(r.left) + 'px') }
  }
