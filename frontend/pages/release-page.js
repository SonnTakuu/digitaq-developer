/* 版本页（rel）：版本栏、工单阶段条、页头、三列版本、版本详情面板、拖动改版本（t_5018fdf0，T-408）。从 nweb.tpl.html 原样抽出，长相和功能不改；
   RL 占位原位换回，函数声明提升，与首页同在一个 <script>。结构树：kit-staging/handover/sdk-round-1206/Developer-版本页/结构树.md */
/*@@seg:r1*/
/* ================= T-122: releases and progress at a glance (prototype t122-progress-proto v2, approved by the 产品决定 on C-177) =================
   Data, from the board (cfTk): release (X.Y.Z, empty = not planned), releaseFrom (where it was planned before it was moved), workload {size, text, done, total, stuck},
   releaseRequest {action urgent | defer, at, state pending | done | refused, note}, releaseSuggest {to, reason}; and products[] {id, name, prodVersion (X.Y.Z or null), stale}.
   The release numbers are never set by hand (release rule, 总纲 10): next = X.(Y+1).0, the one after = X.(Y+2).0, next major = (X+1).0.0 of the live version;
   X.Y.(Z+1) of the live X.Y.Z is the urgent minimal patch.
   1. board and release page: one row per product's next release under the status line (name, 3px bar, percentage, who it waits for); pressing it opens a sheet:
      the same number, what is still missing, the PM's suggestion, one line per ticket (fixes folded);
   2. ticket cards: five weighted stages (plan 10 / prototype 15 / build 50 / merge and check 15 / ship 10; without plan / prototype their 25 go to build)
      with a percentage, then where it stands and who it waits for; the release chip; the request / suggestion row;
   3. the page menu gets "Releases": the columns are releases (side by side when wide, one above the other when narrow); fixes fold into one card per release;
      a feature card pressed and held (mouse: dragged) to another release = asking the PM to expedite / defer ("requested, waiting for PM" until he decides);
   4. the PM's suggestion to defer takes effect at once and can be undone (POST release-suggest/accept, /undo); his own request goes through the PM.
   Build stage: workload done / total when the PM has set it; else done lanes / (done + build lanes not done) (merge / ship lanes not done do not count); else the steps.
   A release's number = the tickets' percentages weighted by their lane count (at least 1).
   Wraps cfTk / cfApply / cbKbCard / cbColList / cbColBody / cbStatusLine / cbBoard / cbPage / cbPages / cbPageRead / cbOpen / cbPaint / cbPaintFlash. */
var RV={lgo:{},f:null,all:false,MD:"",put:false,view:false,fold:{},sfold:{},key:null,kept:null,busy:{},drag:null,eat:0,ref:null,tq:[]};
var RVSEG=[["plan",10,["intake","research","plan"]],["proto",15,["proto","trial"]],["build",50,["split","build","review"]],["check",15,["merge","toProto","toCanary","canary","integ"]],["ship",10,["toDev","release","close"]]];
function rvV(s){var m=/^(\d+)\.(\d+)\.(\d+)$/.exec(String(s||""));return m?[+m[1],+m[2],+m[3]]:null}
/* the product's live version and its next three releases */
function rvRel(p){var x=(cbS().products||[]).filter(function(o){return o.id===p})[0],c=x&&rvV(x.prodVersion);if(!c)return null;
 /* T-395 new numbers 0.<SDK>.<feature>: next = feature + 1, the one after = feature + 2, next major = SDK + 1; no patch place */
 if(x.era==="new")return{cur:x.prodVersion,stale:!!x.stale,nw:true,seq:["0."+c[1]+"."+(c[2]+1),"0."+c[1]+"."+(c[2]+2),"0."+(c[1]+1)+".0"]};
 /* T-393: an old live number (0.138.0 etc.) is below every new one, so recognise the boundary first: the next release is the first new number 0.2.0, then 0.2.1, then 0.3.0 */
 return{cur:x.prodVersion,stale:!!x.stale,seq:["0.2.0","0.2.1","0.3.0"]}}
/* T-395: old numbers (Developer 0.120 on, NWEB/TYDD/MINI 0.15 on) and new ones (0.2.x) overlap numerically, so the middle place decides, never an open ticket:
   middle <= (the SDK live version's middle + 1; 2 when the SDK has none) is new, the rest is old. One rule for every product. */
function rvProd(p){return(cbS().products||[]).filter(function(o){return o.id===p})[0]||null}
function rvCmp(a,b){for(var i=0;i<3;i++)if(a[i]!==b[i])return a[i]<b[i]?-1:1;return 0}
function rvIsNew(p,v,L){var a=rvV(v),k=rvProd("sdk"),c=k&&rvV(k.prodVersion);return!!a&&a[1]<=(c?c[1]:2)+1}
function rvAlive(tk){return tk.g!=="done"&&tk.g!=="dropped"}
function rvFix(tk){return tk.type==="bug"}
function rvHot(tk){var R=rvRel(tk.p),v=rvV(tk.release),c=R&&!R.nw&&rvV(R.cur);return!!(v&&c&&v[0]===c[0]&&v[1]===c[1]&&v[2]>c[2])}
/* an open card on an old-number release (any old number counts as already past) moves to the next release on screen only; one already live in prod or closed is not carried */
function rvCarried(tk){if(!tk.release||!rvAlive(tk)||tk.step==="close"||(tk.reach&&tk.reach.prod&&tk.reach.prod.state==="on"&&tk.step==="release"))return false;var R=rvRel(tk.p),v=rvV(tk.release);return!!(R&&v&&R.seq.indexOf(tk.release)<0&&!rvIsNew(tk.p,tk.release,[tk])&&!rvHot(tk))}
function rvIdx(tk,v){var R=rvRel(tk.p);return R?R.seq.indexOf(v===undefined?tk.release:v):-1}
function rvCan(tk){return rvIdx(tk)>=0&&!rvFix(tk)&&rvAlive(tk)}
function rvMembers(p,v){var R=rvRel(p);return cbS().tickets.filter(function(tk){return tk.p===p&&rvAlive(tk)&&(tk.release===v||(R&&v===R.seq[0]&&rvCarried(tk)))})}
function rvF(){return RV.f&&(CB.pj==="all"||CB.pj===RV.f)?RV.f:null}
/* the state of a ticket's release: asked (his request, PM not done yet) / took (he took the PM's suggestion) / moved (the PM moved it) / refused (the PM kept it) */
function rvSt(tk){var r=tk.releaseRequest,s=tk.releaseSuggest;if(r&&r.state==="pending")return"asked";
 if(tk.releaseFrom&&s&&s.to===tk.release)return"took";if(tk.releaseFrom&&tk.releaseFrom!==tk.release)return"moved";if(r&&r.state==="refused")return"refused";return""}
/* a pending request already sits where it was asked to go */
function rvShown(tk){var R=rvRel(tk.p),i=rvIdx(tk);if(R&&rvCarried(tk))return R.seq[0];if(rvSt(tk)!=="asked"||i<0)return tk.release;return tk.releaseRequest.action==="urgent"?R.seq[0]:R.seq[Math.min(2,i+1)]}
function rvKept(){if(!RV.kept){try{RV.kept=JSON.parse(localStorage.getItem("dq-rv-kept")||"{}")||{}}catch(_){RV.kept={}}}return RV.kept}
/* the PM's suggestion, while it can still be taken: a feature in the next release, not taken, not answered "keep waiting" */
function rvSug(tk){var s=tk.releaseSuggest;if(!s||!s.to||!rvAlive(tk)||rvFix(tk)||rvSt(tk)||tk.release!==(rvRel(tk.p)||{seq:[]}).seq[0]||rvKept()[tk.id]===s.to)return null;
 var L=rvMembers(tk.p,tk.release);return{tk:tk,to:s.to,v:tk.release,why:s.reason||"",after:rvPct(L.filter(function(x){return x!==tk}))}}
function rvSugOf(p){var R=rvRel(p);if(!R)return null;var L=rvMembers(p,R.seq[0]);for(var i=0;i<L.length;i++){var g=rvSug(L[i]);if(g)return g}return null}
/* ---- the percentages ---- */
function rvInfo(tk){if(tk.g==="dropped")return null;var F=CBD.FLOW.full,ci=tk.g==="done"?F.length:Math.max(0,F.indexOf(tk.step)),past=function(k){return tk.sd?tk.sd.indexOf(k)>=0:F.indexOf(k)<ci},
  pp=RVSEG[0][2].concat(RVSEG[1][2]).some(past),L=cbLn(tk),build=L.filter(function(l){return l.phase!=="plan"}),wl=tk.workload,segs=[];
 RVSEG.forEach(function(S){if(!pp&&(S[0]==="plan"||S[0]==="proto"))return;var f;
  if(tk.g==="done")f=1;
  else if(S[0]==="build"&&wl&&wl.total>0)f=Math.min(1,(wl.done||0)/wl.total);
  else if(S[0]==="build"&&build.length){var d=build.filter(function(l){return l.state==="done"}).length,u=build.filter(function(l){return l.state!=="done"&&l.phase!=="merge"&&l.phase!=="release"}).length;f=d+u?d/(d+u):1}
  else f=S[2].filter(past).length/S[2].length;
  segs.push({k:S[0],w:S[1]+(!pp&&S[0]==="build"?25:0),f:f})});
 var cur=segs.filter(function(x){return x.f<1})[0]||segs[segs.length-1],n=Math.round(segs.reduce(function(n,x){return n+x.w*x.f},0)),mx=tk.pmax||0,left=mx;
 /* never goes back: the server keeps the highest it reached (progressMax); lower now = rework, and the bar stays filled up to that highest number */
 if(n<mx)segs.forEach(function(x){x.f=Math.min(1,left/x.w);left=Math.max(0,left-x.w)});
 return{segs:segs,pct:Math.max(n,mx),rework:n<mx,stage:cur.k,lanes:Math.max(1,L.length)}}
function rvPct(L){var a=0,b=0;L.forEach(function(tk){var i=rvInfo(tk);if(i){a+=i.pct*i.lanes;b+=i.lanes}});return b?Math.round(a/b):0}
function rvStuck(tk){return!!(tk.blocked||tk.workload&&tk.workload.stuck)}
/* ---- pieces: the release bar is Kit ui.progress, the card's five stages ui.progress.stages ---- */
function rvBar(n,label){return'<u class="rvbar'+(n>=100?" ok":"")+'" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+n+'" aria-label="'+imesc(label)+'"><em style="width:'+n+'%"></em></u>'}
function rvSegBar(tk,i){return'<div class="rvsgw"><div class="cbsg rvsg g-'+tk.g+'" role="img" aria-label="'+imesc(t("rvp.aria",{n:i.pct,x:t("rvp."+i.stage)}))+'">'+i.segs.map(function(x){return'<i class="'+(x.f>=1?"done":"")+'" data-seg="'+x.k+'" style="flex:'+x.w+' 1 0">'+(x.f>0&&x.f<1?'<em style="width:'+Math.round(x.f*100)+'%"></em>':"")+"</i>"}).join("")+"</div><b>"+i.pct+"%</b></div>"}
function rvNow(tk,i){var w=tk.workload||{};return imesc(cbNowLine(cbNow(tk)))+(w.text?" \u00b7 "+imesc(w.text):"")+
  (rvStuck(tk)?' <span class="cbchip rvfix">'+imesc(t("rvp.stuck"))+"</span>"+(w.stuck?" "+imesc(w.stuck):""):"")+(i.rework?" "+cbChip("rec",t("rvp.rework")):"")}
function rvFlags(r){if(r.srv)return rvSFlag(r.srv);var you=r.L.filter(function(tk){return tk.g==="wait"}).length,bl=r.L.filter(rvStuck);
 return you||bl.length?(you?'<i style="background:var(--cbo)"></i><b>'+imesc(t("rvp.youN",{n:you}))+"</b>":"")+(you&&bl.length?"\u3000":"")+bl.map(function(tk){return'<i style="background:#ff3b30"></i>'+imesc(t("rvp.stuckId",{id:tk.id}))}).join("\u3000")
  :'<i style="background:var(--cbg)"></i>'+imesc(t(r.pct>=100?"rvp.ready":"rvp.moving"))}
function rvRow(p){if(p.indexOf("s:")===0)return(rvRows()||[]).filter(function(r){return r.key===p})[0]||null;if(p.indexOf("g:")===0)return rvGoal(p);var pj=cbPj(p),R=rvRel(p);if(!pj||!R)return null;var L=rvMembers(p,R.seq[0]);return{key:p,p:p,v:R.seq[0],name:pj.name+" "+R.seq[0],color:pj.color,L:L,pct:rvPct(L)}}
/* a goal (the PM grouped a few tickets under one name, not a release): key g:<project>:<name>; same number, same sheet */
function rvGoal(key){var i=key.indexOf(":",2),p=key.slice(2,i),g=key.slice(i+1),L=cbS().tickets.filter(function(tk){return tk.p===p&&tk.goal===g&&rvAlive(tk)});return{key:key,p:p,goal:1,name:g,color:"#30b0c7",L:L,pct:rvPct(L)}}
/* the rows: every product's next release that has tickets, closest to shipping first; then the goals (not while narrowed to one release) */
/* 12-11 AUD: live, the list is the server's: one row per product (Developer, NWEB 系, SDGs, SDK) plus the urgent exceptions under their product, computed by the clerk
   from the version sheets (stage, ETA, how often it moved). The page computes no percentage; no fresh list = no rows. The demo keeps the old computed rows. */
function rvSR(){var s=cbS();return!s.demo&&s.releaseRows!==undefined?s.releaseRows||[]:null}
function rvDay(x){if(!x)return"";var d=new Date(),z=function(n){return(n<10?"0":"")+n},td=z(d.getMonth()+1)+"-"+z(d.getDate());return x.indexOf(td+" ")===0?x.slice(6):x}
function rvSFlag(r){var c={ontrack:"var(--cbg)",late:"var(--cbo)",blocked:"#ff3b30",delivered:"#34c759"}[r.state]||"var(--ink2)",x;
 if(r.state==="queued")x=t("rvs.queued",{x:r.after||""});else if(r.state==="delivered")x=t("rvs.delivered",{at:rvDay(r.deliveredAt)});
 else if(r.state==="blocked")x=t("rvs.blocked",{why:r.why||""});
 else if(r.state==="late")x=r.overdue?t("rvs.overdue",{eta:rvDay(r.eta)}):r.changes?t("rvs.late",{f:rvDay(r.firstEta),eta:rvDay(r.eta),n:r.changes}):t("rvs.lateN",{eta:rvDay(r.eta)});
 else x=r.eta?t("rvs.ontrack",{eta:rvDay(r.eta)}):t("rvs.noEta");
 return'<i style="background:'+c+'"></i>'+imesc(x)}
function rvPcT(r){var x=r.srv;if(!x)return r.pct+"%";return x.pct==null?t(x.state==="queued"?"rvs.q":"rvs.noStage"):(x.stage&&x.stage!=="delivered"?t("rvs.st."+x.stage)+" ":"")+x.pct+"%"}
function rvSRow(x,p){var pj=cbPj(x.project||p)||{},ids=x.tickets||[x.id];return{key:"s:"+x.id,p:x.project||p,srv:x,goal:1,name:x.name,color:pj.color||"#30b0c7",pct:x.pct,
 L:cbS().tickets.filter(function(tk){return ids.indexOf(tk.id)>=0&&rvAlive(tk)})}}
function rvRows(){var S=rvSR();if(S){var out=[];S.forEach(function(x){if(CB.pj!=="all"&&(x.projects||[x.project]).indexOf(CB.pj)<0)return;out.push(rvSRow(x));
  (x.urgent||[]).forEach(function(u){var r=rvSRow(u,x.project);r.urg=1;out.push(r)})});return out}
 var f=rvF(),P=cbS().projects.filter(function(p){return f?p.id===f:CB.pj==="all"||CB.pj===p.id}),by=function(a,b){return b.pct-a.pct},G={};
 if(!f)cbS().tickets.forEach(function(tk){if(tk.goal&&rvAlive(tk)&&P.some(function(p){return p.id===tk.p}))G["g:"+tk.p+":"+tk.goal]=1});
 return P.map(function(p){return rvRow(p.id)}).filter(function(r){return r&&r.L.length}).sort(by).concat(Object.keys(G).map(rvGoal).sort(by))}
/* web only or web + App build: an App build when any ticket of the release needs one */
function rvPkg(p,v){return t(rvMembers(p,v).some(function(tk){return tk.appBuild})?"rv.pkgApp":"rv.pkgWeb")}
function rvRowH(r,cls,extra){return'<div class="rvrow '+(cls||"")+'" role="button" tabindex="0" aria-haspopup="dialog" data-rvopen="'+imesc(r.key)+'"><span class="rvnm"><i style="background:'+imesc(r.color)+'"></i><span>'+imesc(r.name)+'</span></span><b class="rvpc">'+imesc(rvPcT(r))+"</b>"+(r.pct==null?"":rvBar(r.pct,r.name))+'<span class="rvfl">'+rvFlags(r)+(extra?" \u00b7 "+imesc(extra):"")+"</span></div>"}
/* the row block: board (under the status line; one column at a time: at the top of each column) and release page (under its first line) */
function rvTop(where){var R=rvRows(),f=rvF();if(!R.length)return"";
 /* short screens (Duo outer 678, Duo inner 669, phones): one row by default, so the first item waiting for him stays on the first screen.
    Which one shows is decided by CSS (min-height 900: .rvshortonly hidden; below: .rvtallonly hidden), the page does not read the screen height. */
 var sh="";if(where==="board"&&!CBPU.ver){var y=0;R.forEach(function(r){y+=r.L.filter(function(tk){return tk.g==="wait"}).length});
  var nv=R.filter(function(r){return!r.urg}).length;
  sh='<button type="button" class="cbpurow cbpuver press rvshortonly" data-cbpu="ver1" aria-expanded="false" aria-label="'+imesc(t("cb.pu.verN",{n:nv}))+'"><span>'+cbPuK("board",t("cb.pu.verN",{n:nv}),imesc(t("cb.pu.verN",{n:nv})))+"<em>"+imesc(R[0].name)+" <b>"+imesc(rvPcT(R[0]))+"</b></em>"+(y?cbPuK("wait",t("cb.pu.you")+" "+y,String(y),"you"):"")+"</span>"+CBI.down+"</button>"}
 var puFold=where==="board"&&CBPU.ver?'<button type="button" class="cbpufold press rvshortonly" data-cbpu="ver0">'+imesc(t("cb.pu.fold"))+"</button>":"";var one=RV.MD==="one",cap=one&&!RV.all?3:99,A=R.slice(0,cap),B=R.slice(cap);
 return sh+'<div class="rvtop'+(one?" one":"")+" "+where+(sh?" rvtallonly":"")+'">'+A.map(function(r){return rvRowH(r)}).join("")+
  (B.length?'<button type="button" class="rvmore press" data-rvmore="1" aria-expanded="false"><span>'+imesc(t("rvp.more",{n:B.length,x:B.map(function(r){return r.name+" "+rvPcT(r)}).join(" \u00b7 ")}))+"</span>"+CBI.right+"</button>":one&&RV.all&&R.length>3?'<button type="button" class="rvmore press" data-rvmore="1" aria-expanded="true"><span>'+imesc(t("rvp.less"))+"</span></button>":"")+
  (f&&where==="board"?'<button type="button" class="rvmore press" data-rvclear="1"><span>'+imesc(t("rvp.only",{x:R[0].name}))+" \u00b7 "+imesc(t("rvp.all"))+"</span>"+IC.x+"</button>":"")+
  (where==="board"?'<button type="button" class="rvmore press rvgo" data-rvgo="1">'+IC.cal+"<span>"+imesc(t("rv.go"))+"</span>"+CBI.right+"</button>":"")+puFold+"</div>"}
/* ---- the card's release row: what pressing would do, his request, the PM's answer ---- */
function rvTypeChip(tk){return rvFix(tk)?'<span class="cbchip rvfix">'+imesc(t("rv.fix"))+"</span>":cbChip("ty",t("rv.feat"))}
function rvChips(tk){if(!tk.release)return"";var st=rvSt(tk),R=rvRel(tk.p),hot=rvHot(tk);
 if(rvCarried(tk))return cbChip("s-wait",t("rv.carried",{v:tk.release}));
 return(hot?'<span class="cbchip rvfix">'+imesc(t("rv.hot",{v:tk.release}))+"</span>":RV.view?"":cbChip(R&&tk.release===R.seq[0]&&tk.g!=="done"?"s-run":"ty",tk.release))+
  (tk.appBuild&&tk.g!=="done"?cbChip("ty",t("rv.app")):"")+(tk.g==="done"?"":st==="asked"?cbChip("rec",t("rv.chipAsked")):st==="took"?cbChip("s-done",t("rvp.chip")):st==="moved"?cbChip("s-done",t(rvIdx(tk)>=0&&rvIdx(tk)<rvIdx(tk,tk.releaseFrom)?"rv.chipRush":"rv.chipDefer")):rvSug(tk)?cbChip("s-wait",t("rv.drag")):"")}
function rvEffect(tk){var R=rvRel(tk.p),L=rvMembers(tk.p,R.seq[0]),now=rvPct(L);
 if(tk.release===R.seq[0]){var n=rvPct(L.filter(function(x){return x!==tk}));return n>now?t("rv.cDefer",{n:n}):t("rv.cDeferNo")}
 return t("rv.cRush",{v:R.seq[0],n:rvPct(L.concat([tk]))})}
function rvBtn(tk,st){var R=rvRel(tk.p),i=rvIdx(tk),id=imesc(tk.id);
 if(st==="asked")return'<button type="button" class="cbb press" data-rva="cancel:'+id+'">'+imesc(t("rv.undo"))+"</button>";
 if(st==="took")return'<button type="button" class="cbb press" data-rvback="'+id+'">'+imesc(t("rvp.back"))+"</button>";
 if(!rvCan(tk))return"";
 if(st==="moved"){var j=rvIdx(tk,tk.releaseFrom);if(j>=0&&j!==i)return'<button type="button" class="cbb press" data-rva="'+(j<i?"urgent":"defer")+":"+id+'">'+imesc(t("rv.back"))+"</button>"}
 if(i===0)return R.seq[1]&&rvInfo(tk).pct<100?'<button type="button" class="cbb press" data-rva="defer:'+id+'">'+imesc(t("rv.defer"))+"</button>":"";
 return'<button type="button" class="cbb press'+(rvPct(rvMembers(tk.p,R.seq[0]).concat([tk]))>=rvPct(rvMembers(tk.p,R.seq[0]))?" pri":"")+'" data-rva="urgent:'+id+'">'+imesc(t("rv.rush"))+"</button>"}
function rvReqLine(tk,st){var r=tk.releaseRequest||{},note=r.note?" \u00b7 "+t("rv.pmSaid",{x:r.note}):"";
 if(st==="asked")return(r.action==="urgent"?t("rv.askedRush",{v:rvShown(tk)}):t("rv.askedDefer",{v:rvShown(tk)}))+" \u00b7 "+t("rv.waitPm");
 if(st==="took")return t("rvp.doneCard",{v:tk.release,f:tk.releaseFrom});
 if(st==="moved")return t(rvIdx(tk)>=0&&rvIdx(tk)<rvIdx(tk,tk.releaseFrom)?"rv.doneRush":"rv.doneDefer",{v:tk.releaseFrom})+note;
 return t("rv.refused",{v:tk.release})+note}
function rvAct(tk){if(!tk.release||!rvAlive(tk)||!rvRel(tk.p))return"";var st=rvSt(tk),b=rvBtn(tk,st);if(!b&&!st)return"";
 return'<div class="rva'+(st==="asked"?" asked":st?" done":"")+'" data-rvrow="'+imesc(tk.id)+'"><span>'+imesc(st?rvReqLine(tk,st):rvEffect(tk))+"</span>"+b+"</div>"}
function rvSugText(g){return t("rvp.sug",{why:g.why,v:g.to,n:g.after})}
function rvSugBtns(g){var id=imesc(g.tk.id);return'<button type="button" class="cbb press pri" data-rvdefer="'+id+'">'+imesc(t("rvp.defer"))+'</button><button type="button" class="cbb press" data-rvwait="'+id+'">'+imesc(t("rvp.keep"))+"</button>"}
function rvSugRow(g){return'<div class="rva rvsug" data-rvrow="'+imesc(g.tk.id)+'"><span>'+imesc(rvSugText(g))+'</span><div class="rvbt">'+rvSugBtns(g)+"</div></div>"}
/* ---- 1. the ticket card ---- */
var rv0kb=cbKbCard;cbKbCard=function(tk,prev){var h=rv0kb.apply(this,arguments);if(!tk||!tk.id||tk.id.indexOf("idea:")===0)return h;var i=rvAlive(tk)&&rvInfo(tk),g=rvSug(tk),st=rvSt(tk),ty=cbChip("ty",t("cb.ty."+tk.type));
 h=h.replace('</div><div class="cbsg',rvChips(tk)+'</div><div class="cbsg');
 if(/^(bug|feature|change)$/.test(tk.type))h=h.replace(ty,rvTypeChip(tk));
 if(RV.view)h=h.replace('<div class="cbk1m">','<div class="cbk1m">'+cbChip(tk.g==="queue"?"ty":"s-"+tk.g,t("cb.tg."+tk.g))).replace('class="cbk1 ','class="cbk1 '+(st==="asked"?"rvpend ":""));
 if(i)h=h.replace(/<div class="cbsg g-[^"]*"[^>]*>.*?<\/div>/,rvSegBar(tk,i)).replace(/<div class="cbk1w">.*?<\/div>/,function(){var n=rvNow(tk,i);return n===imesc(t("cb.who.queue"))?"":'<div class="cbk1w rvnow">'+n+"</div>"});   /* T-293 D2：卡头已有排队图标，这一行不再只写「排队中」 */
 var row=g?rvSugRow(g):st||!RV.view&&rvF()===tk.p?rvAct(tk):"";
 return row?h.slice(0,-6)+row+"</div>":h};
/* ---- 2. the board: the row under the status line; "only this release" narrows the same columns ---- */
/*@@seg:r2*/
var rv0st=cbStatusLine;cbStatusLine=function(){var h=rv0st.apply(this,arguments),pu=h.indexOf('data-cbpu="open"'),at=pu>=0?h.indexOf("</button>",pu)+9:h.indexOf("</p>")+4;   /* the release block goes under the pulse row */
 RV.put=true;return CB.page==="board"?h.slice(0,at)+rvTop("board")+h.slice(at):h};
var rv0list=cbColList;cbColList=function(g){var L=rv0list.apply(this,arguments),f=rvF(),R=f&&rvRel(f);if(!R)return L;if(g==="idea")return L.filter(function(x){return x.p===f});
 return L.filter(function(tk){return tk.p===f&&tk.release===R.seq[0]}).sort(function(a,b){return g==="run"?(rvSug(b)?1:0)-(rvSug(a)?1:0)||rvInfo(a).pct-rvInfo(b).pct:0})};   /* narrowed: the one holding it up first, then the slowest */
var rv0body=cbColBody;cbColBody=function(g,L){var had=RV.put;RV.put=false;var h=(RV.MD==="one"&&!had&&CB.page==="board"?rvTop("board"):"")+rv0body.apply(this,arguments),f=rvF(),R=f&&rvRel(f);if(g!=="run"||!R)return h;
 var rest=rv0list("run").filter(function(tk){return tk.p===f&&tk.release===R.seq[1]}).sort(function(a,b){return rvInfo(b).pct-rvInfo(a).pct}),shut=!!CB.fold.rvshut;if(!rest.length)return h;
 return h+'<div class="cbg rvgrp"><button class="cbfold" data-cbfold="rvshut" aria-expanded="'+!shut+'"><span>'+imesc(t("rv.canPull",{v:R.seq[1]}))+'</span><i class="cbgn">'+rest.length+"</i>"+CBI.down+"</button>"+(shut?"":rest.map(function(tk){return cbKbCard(tk,true)}).join(""))+"</div>"};
/* ---- 3. the ticket window: which release it is in, with the same row ---- */
var rv0page=cbPage;cbPage=function(id){var h=rv0page.apply(this,arguments),tk=cbTix(id),R=tk&&tk.release&&rvRel(tk.p);if(!R)return h;
 var at=h.indexOf('<div class="cbnow">'),to=at<0?-1:h.indexOf("<section",at);if(to<0)return h;var i=rvAlive(tk)&&rvInfo(tk),g=rvSug(tk),hot=rvHot(tk);
 return h.slice(0,to)+'<section class="cbs rvs"><h4>'+imesc(t("rv.where"))+'</h4><div class="rvw"><b>'+imesc(tk.g==="done"?t("rv.shipped",{v:tk.release}):hot?t("rv.hot",{v:tk.release}):tk.release+(tk.release===R.seq[0]?" \u00b7 "+t("rv.next"):""))+"</b>"+
  (i?"<span>"+imesc(hot?t("rv.hotLine",{v:R.seq[0]}):cbNowLine(cbNow(tk))+" \u00b7 "+i.pct+"%"+(rvFix(tk)?" \u00b7 "+t("rv.fixRule"):""))+"</span>":"")+"</div>"+(g?rvSugRow(g):rvAct(tk))+"</section>"+h.slice(to)};
/* ---- 4. the release page (Kit ui.release-columns, fixes folded: ui.fix-fold): the board's own columns and cards, a column is a release ---- */
/* wide (three columns side by side, content width >= 630) or tall (one above the other) is decided by CSS: the .rvb container query on #cbB below; no class, no measuring */
function rvCard(tk){RV.view=true;try{return cbKbCard(tk,false)}finally{RV.view=false}}
function rvOrder(a,b){return(rvSug(b)?1:0)-(rvSug(a)?1:0)||rvInfo(a).pct-rvInfo(b).pct}
function rvFold(p,v,L){if(!L.length)return"";var k=p+"|"+v,open=!!RV.fold[k],n=rvPct(L),x=t("rv.fixFold",{n:L.length});
 return'<div class="cbk1 rvfc" role="button" tabindex="0" aria-expanded="'+open+'" data-rvfold="'+imesc(k)+'"><div class="cbk1m"><span class="cbchip rvfix">'+imesc(t("rv.fix"))+"</span></div><b>"+imesc(x)+'</b><div class="rvsgw">'+rvBar(n,x)+"<b>"+n+'%</b></div><div class="cbk1w">'+imesc(t("rv.fixShip",{v:v}))+"</div>"+CBI.down+"</div>"+
  (open?'<div class="rvfxl">'+L.map(rvCard).join("")+"</div>":"")}
function rvSection(p,i,all){var R=rvRel(p),v=R.seq[i],pj=cbPj(p),L=cbS().tickets.filter(function(tk){return tk.p===p&&rvAlive(tk)&&rvShown(tk)===v}).sort(rvOrder),M=rvMembers(p,v);
 return{n:L.length,h:'<div class="rvps" data-rvp="'+imesc(p)+'">'+(all?'<div class="rvph rvnph"><i style="background:'+imesc(pj.color)+'"></i><b>'+imesc(pj.name+" "+v)+"</b>"+(i===0?"<small>"+imesc(t("rv.live",{v:R.cur}))+"</small>":"")+"</div>":"")+
  (i===0&&M.length?rvRowH({key:p,p:p,v:v,name:t("rv.prog"),color:pj.color,L:M,pct:rvPct(M)},"rvrh",rvPkg(p,v)):'<p class="cbfi rvsum">'+imesc(M.length?t("rv.nCards",{n:M.length})+" \u00b7 "+rvPkg(p,v):t("rv.none"))+"</p>")+
  '<p class="rvdrop" data-rvv="'+imesc(v)+'"></p>'+rvFold(p,v,L.filter(rvFix))+L.filter(function(tk){return!rvFix(tk)}).map(rvCard).join("")+"</div>"}}
/* ---- T-395: the version list under the columns: every product (SDK and SDGs included), versions newest to oldest, the tickets each version carries with their state;
   shipped versions start folded. New numbers on top, a divider, then the old ones. State icons are the board's fixed tag icons. ---- */
var RVLG_IC={live:"circle-check",run:"loader",plan:"hourglass"};
function rvLgSt(tk){return tk.g==="done"||tk.step==="close"?"live":tk.g==="queue"?"plan":"run"}
function rvLgChip(st,n){var lb=t("rv.lg."+st);return cbChip("s-"+(st==="live"?"done":st==="run"?"run":"queue"),n?lb+" "+n:lb,RVLG_IC[st])}
function rvLgTk(tk){var st=rvLgSt(tk);return'<div class="rvtk rvlt" role="button" tabindex="0" data-rvtk="'+imesc(tk.id)+'">'+rvLgChip(st)+'<small class="cbid">'+imesc(tk.id)+"</small><b>"+imesc(tk.title)+"</b></div>"}
function rvLgGroups(x){var by={};cbS().tickets.forEach(function(tk){if(tk.p!==x.id||!tk.release||tk.g==="dropped")return;(by[tk.release]=by[tk.release]||[]).push(tk)});
 var live=rvV(x.prodVersion);if(live&&x.era==="new"&&!by[x.prodVersion])by[x.prodVersion]=[];
 var G=Object.keys(by).filter(function(v){return rvV(v)}).map(function(v){return{v:v,L:by[v],nw:rvIsNew(x.id,v,by[v])}});
 G.sort(function(a,b){return a.nw!==b.nw?(a.nw?-1:1):rvCmp(rvV(b.v),rvV(a.v))});return G}
function rvLgGroup(x,g){var k=x.id+"|"+g.v,n={live:0,run:0,plan:0};g.L.forEach(function(tk){n[rvLgSt(tk)]++});var done=g.L.length>0&&!n.run&&!n.plan||(!g.L.length&&x.prodVersion===g.v),
  open=RV.lgo[k]===undefined?!done:RV.lgo[k];
 return'<div class="rvlg1"><div class="cbk1 rvfc" role="button" tabindex="0" aria-expanded="'+open+'" data-rvlg="'+imesc(k)+'"><b>'+imesc(g.v)+(x.prodVersion===g.v?" \u00b7 "+imesc(t("rv.lg.now")):"")+"</b><span class=\"rvlgn kit-tag-counts\">"+
  (g.L.length?["live","run","plan"].filter(function(s){return n[s]}).map(function(s){return cbTagCount(RVLG_IC[s],n[s],t("rv.lg."+s)+" "+n[s])}).join(""):imesc(t("rv.none")))+"</span>"+CBI.down+"</div>"+(open&&g.L.length?'<div class="rvlgl dq-tkl">'+g.L.map(rvLgTk).join("")+"</div>":"")+"</div>"}
function rvLedger(){var s=cbS(),P=(s.products||[]).filter(function(x){return CB.pj==="all"||CB.pj===x.id}).filter(function(x){return s.projects.some(function(p){return p.id===x.id})});if(!P.length)return"";
 return'<div class="rvlgw">'+P.map(function(x){var pj=cbPj(x.id),G=rvLgGroups(x),i=G.findIndex(function(g){return!g.nw}),m=i<0?null:G[i].v,lv=x.era!=="new"&&rvV(x.prodVersion);if(m&&lv&&rvCmp(lv,rvV(m))>0)m=x.prodVersion;
  return'<div class="rvps rvlgp" data-rvlgp="'+imesc(x.id)+'"><div class="rvph rvnph"><i style="background:'+imesc(pj.color)+'"></i><b>'+imesc(pj.name)+"</b><small>"+imesc(x.prodVersion?t("rv.live",{v:x.prodVersion}):t("rv.lg.nolive"))+"</small></div>"+
   (G.length?G.map(function(g,j){return(j===i&&j>0?'<p class="cbfi rvlgdiv">'+imesc(t("rv.lg.old",{v:m||g.v}))+"</p>":"")+rvLgGroup(x,g)}).join(""):'<p class="cbfi rvsum">'+imesc(t("rv.none"))+"</p>")+"</div>"}).join("")+"</div>"}
function rvPage(){var s=cbS(),all=CB.pj==="all",P=s.projects.filter(function(p){return rvRel(p.id)&&(all||CB.pj===p.id)}),one=!all&&P[0]?P[0]:null,R1=one&&rvRel(one.id),tone=["s-run","s-queue","s-stage"];
 var hot=s.tickets.filter(function(tk){return rvAlive(tk)&&rvHot(tk)&&P.some(function(p){return p.id===tk.p})}),stale=P.some(function(p){return rvRel(p.id).stale});
 var cols=[0,1,2].map(function(i){var X=P.map(function(p){return rvSection(p.id,i,all)}),n=X.reduce(function(a,x){return a+x.n},0),sl=t("rv.slot"+i),name=(R1?R1.seq[i]+" ":"")+sl;
  return'<section class="cbkc rvcol '+tone[i]+'" data-rvslot="'+i+'" aria-label="'+imesc(t("cb.kb.col",{name:name,n:n}))+'"><h3><i class="cbdo '+tone[i]+'"></i>'+
   (R1?'<span class="rvnh"><b class="rvnv">'+imesc(R1.seq[i])+"</b><small>"+imesc(sl+(i===2?" \u00b7 "+t("rv.major"):""))+"</small></span>":'<span class="rvnh"><b>'+imesc(sl)+"</b>"+(i===2?"<small>"+imesc(t("rv.major"))+"</small>":"")+"</span>")+
   '<i class="cbgn '+tone[i]+'">'+n+'</i></h3><div class="cbkcs">'+X.map(function(x){return x.h}).join("")+"</div></section>"});
 return'<div class="rvv" id="rvV">'+rtSeg()+'<p class="cbfi cbst rvplan">'+imesc(R1?t("rv.rule1",{p:one.name,c:R1.cur,a:R1.seq[0],b:R1.seq[1],m:R1.seq[2]}):t("rv.ruleAll"))+(stale?" \u00b7 "+imesc(t("rv.stale")):"")+(s.demo?" \u00b7 "+imesc(CBX.note):"")+"</p>"+rvTop("rel")+
  (hot.length?'<div class="rvhot">'+hot.map(function(tk){return rvCard(tk).slice(0,-6)+'<div class="rva drag"><span>'+imesc(t("rv.hotLine",{v:rvRel(tk.p).seq[0]}))+"</span></div></div>"}).join("")+"</div>":"")+
  '<div class="cbk stage k4 rvk">'+cols.join("")+"</div>"+rvLedger()+"</div>"}
var rv0board=cbBoard;cbBoard=function(md){RV.MD=md;RV.put=false;if(CB.page==="rel"&&rtView()==="list"){rtLoad();return rtPage()}return CB.page==="rel"?rvPage():rv0board.apply(this,arguments)};
var rv0pages=cbPages,rv0read=cbPageRead;
cbPages=function(){var L=rv0pages.apply(this,arguments);L.splice(1,0,{k:"rel",name:t("rv.page"),ic:IC.cal});return L};
cbPageRead=function(){return new URLSearchParams(location.search).get("cbpage")==="rel"?"rel":rv0read.apply(this,arguments)};
if(cbPageRead()==="rel")CB.page="rel";
/* the page capsule reads as a menu, like the project capsule next to it */
var rv0paint=cbPaint;cbPaint=function(){var r=rv0paint.apply(this,arguments),b=$("cbPageBtn");if(b&&!b.querySelector(".cbchev"))b.insertAdjacentHTML("beforeend",'<i class="cbchev" aria-hidden="true">'+CHD+"</i>");return r};
/* ---- 5. the sheet (Kit ui.sheet; the suggestion is ui.banner): the same number, what is still missing, the suggestion, one line per ticket ---- */
function rvNeed(r){var c={plan:0,build:0,check:0,ship:0,you:0};r.L.forEach(function(tk){var i=rvInfo(tk);if(tk.g==="wait")c.you++;else c[i.stage==="proto"?"plan":i.stage]++});
 var P=[["plan","nPlan"],["build","nBuild","run"],["check","nMerge"],["ship","nShip","send"],["you","nYou","wait"]].filter(function(x){return c[x[0]]});
 return P.length?P.map(function(x){var n=c[x[0]],label=t("rvp."+x[1],{n:n});return x[2]?cbPuChip([[x[2],n]],label):"<span>"+imesc(label)+"</span>"}).join(" "):imesc(t("rvp.nNone"))}
function rvTkRow(tk){var i=rvInfo(tk);return'<div class="rvtk" role="button" tabindex="0" data-rvtk="'+imesc(tk.id)+'"><small class="cbid">'+imesc(tk.id)+"</small><b>"+imesc(tk.title)+"</b>"+rvSegBar(tk,i)+'<div class="rvnow">'+rvNow(tk,i)+"</div></div>"}
function rvSheetBody(r){var g=r.goal?null:rvSugOf(r.p),fx=r.goal?[]:r.L.filter(rvFix),ft=r.L.filter(function(tk){return!rvFix(tk)}).sort(function(a,b){return rvInfo(b).pct-rvInfo(a).pct}),open=!!RV.sfold[r.key],fp=rvPct(fx),fn=t("rv.fixFold",{n:fx.length});
 var moved=r.goal?[]:cbS().tickets.filter(function(tk){return tk.p===r.p&&rvAlive(tk)&&rvSt(tk)==="took"&&tk.releaseFrom===r.v});
 return'<div class="rvhd"><b>'+imesc(rvPcT(r))+'</b><span class="rvfl">'+rvFlags(r)+(r.goal?"":" \u00b7 "+imesc(rvPkg(r.p,r.v)))+"</span></div>"+(r.pct==null?"":rvBar(r.pct,r.name))+'<p class="rvneed"><b>'+imesc(t(r.goal?"rvp.needGoal":"rvp.need"))+"</b>"+imesc(t("rvp.colon"))+rvNeed(r)+"</p>"+
  (g?'<div class="rvbn" role="note"><span>'+imesc(rvSugText(g))+'</span><div class="rvbt">'+rvSugBtns(g)+"</div></div>":"")+
  moved.map(function(tk){return'<div class="rvbn done"><span>'+imesc(t("rvp.done",{id:tk.id,v:tk.release,f:r.v}))+'</span><div class="rvbt"><button type="button" class="cbb press" data-rvback="'+imesc(tk.id)+'">'+imesc(t("rvp.back"))+"</button></div></div>"}).join("")+
  (fx.length?'<div class="rvtk rvfx" role="button" tabindex="0" aria-expanded="'+open+'" data-rvsfold="'+imesc(r.key)+'"><span class="cbchip rvfix">'+imesc(t("rv.fix"))+"</span><b>"+imesc(fn)+"</b>"+CBI.down+'<div class="rvsgw">'+rvBar(fp,fn)+"<b>"+fp+"%</b></div></div>"+(open?'<div class="rvsfl">'+fx.map(rvTkRow).join("")+"</div>":""):"")+
  ft.map(rvTkRow).join("")+(CB.page==="board"&&!r.goal&&rvF()!==r.p?'<div class="rvbt rvft"><button type="button" class="cbb press" data-rvonly="'+imesc(r.p)+'">'+imesc(t("rvp.onlyBtn"))+"</button></div>":"")}
function rvOpen(key){var r=rvRow(key);if(!r)return;RV.key=key;
 layer("rvS",'<section class="glass sheet llp l3s rvsheet" role="dialog" aria-modal="true" aria-label="'+imesc(r.name)+'"><header><b class="rvnm"><i style="background:'+imesc(r.color)+'"></i><span>'+imesc(r.name)+'</span></b><button type="button" data-l3x="rvS">'+imesc(t("common.done"))+'</button></header><div class="rvsb" id="rvSb">'+rvSheetBody(r)+"</div></section>")}
function rvSheetPaint(){var b=$("rvSb"),r=RV.key&&$("rvS")&&rvRow(RV.key);if(b&&r)b.innerHTML=rvSheetBody(r)}
function rvRepaint(){CB.pre=null;cbPaint();cbPaintWin();rvSheetPaint()}
function rvSay(text,btn,fn){var o=$("rvNt");if(o)o.remove();var d=document.createElement("div");d.className="glass cap toast pssn cbnt rvnt";d.id="rvNt";d.setAttribute("role","status");
 d.innerHTML="<span>"+imesc(text)+"</span>"+(btn?'<button type="button" class="press">'+imesc(btn)+"</button>":"");if(btn)d.querySelector("button").onclick=function(e){e.stopPropagation();d.remove();fn()};
 ($("rvS")||$("app")).appendChild(d);glassUp();setTimeout(function(){d.remove()},btn?7000:2400)}
/* ---- 6. writes. Live: the endpoints, the answer is merged and the board comes back as collab.update. Demo store: in memory, the PM answers by himself. ---- */
function rvLater(fn){var q=new URLSearchParams(location.search).get("cbsim"),ms=q==null?2600:+q;if(ms>0)setTimeout(fn,ms);else RV.tq.push(fn)}
function rvPost(id,path,body,demo,done){if(RV.busy[id])return;var tk=cbTix(id);if(!tk)return;
 if(cbS().demo){demo(tk);tk.ua=Date.now();rvRepaint();if(done)done();return}
 RV.busy[id]=1;cfReq("POST","/api/tickets/"+encodeURIComponent(id)+path,body).then(function(r){RV.busy[id]=0;if(r.j&&r.j.ticket)cfMerge({ticket:r.j.ticket});rvRepaint();if(done)done()},function(e){RV.busy[id]=0;toast(errText(e));rvRepaint()})}
function rvAsk(id,action){var tk=cbTix(id);if(!tk||!rvCan(tk)&&!(action==="cancel"&&rvSt(tk)==="asked"))return;
 rvPost(id,"/release-request",{action:action},function(x){if(action==="cancel"){x.releaseRequest=null;return}var R=rvRel(x.p),i=rvIdx(x),r=x.releaseRequest={action:action,at:new Date().toISOString(),state:"pending",note:""};
  rvLater(function(){if(x.releaseRequest!==r)return;var to=action==="urgent"?R.seq[0]:R.seq[Math.min(2,i+1)];r.state="done";r.note=t("rv.demoNote");x.releaseFrom=x.release;x.release=to;x.ua=Date.now();
   rvRepaint();cbFlash({rv:1,text:t("rv.flashDone",{id:x.id,v:to}),go:x.id,goL:t("rv.open")})})})}
function rvTake(id){var tk=cbTix(id),g=tk&&rvSug(tk);if(!g)return;
 rvPost(id,"/release-suggest/accept",{},function(x){x.releaseFrom=x.release;x.release=g.to},function(){rvSay(t("rvp.toast",{id:id,v:g.to}),t("rvp.undo"),function(){rvUndo(id)})})}
function rvUndo(id){var tk=cbTix(id);if(!tk||rvSt(tk)!=="took")return;var to=tk.releaseFrom;
 rvPost(id,"/release-suggest/undo",{},function(x){x.release=x.releaseFrom;x.releaseFrom=null},function(){rvSay(t("rvp.toastBack",{id:id,v:to}))})}
function rvKeep(id){var tk=cbTix(id);if(!tk||!tk.releaseSuggest)return;rvKept()[id]=tk.releaseSuggest.to;try{localStorage.setItem("dq-rv-kept",JSON.stringify(RV.kept))}catch(_){}rvRepaint();rvSay(t("rvp.kept"))}
/* the PM answered a request while the board is open: one line, with a way to the ticket */
if(typeof cfApply==="function"){var rv0apply=cfApply;cfApply=function(b){var was={};CFS.tickets.forEach(function(tk){if(tk.releaseRequest&&tk.releaseRequest.state==="pending")was[tk.id]=1});
 if(b&&b.products)CFS.products=b.products;if(b&&"releaseRows" in b)CFS.releaseRows=b.releaseRows;var r=rv0apply.apply(this,arguments);
 CFS.tickets.forEach(function(tk){var q=tk.releaseRequest;if(was[tk.id]&&q&&q.state!=="pending")cbFlash({rv:1,text:t(q.state==="done"?"rv.flashDone":"rv.flashNo",{id:tk.id,v:tk.release}),go:tk.id,goL:t("rv.open")})});return r}}
var rv0tk=cfTk;cfTk=function(x,old){var r=rv0tk.apply(this,arguments);r.release=x.release||null;r.releaseFrom=x.releaseFrom||null;r.workload=x.workload||null;r.releaseRequest=x.releaseRequest||null;r.releaseSuggest=x.releaseSuggest||null;r.goal=x.goal||null;r.appBuild=!!x.appBuild;r.app=x.app||"";r.screen=x.screen||"";r.pmax=x.progressMax||0;
 r.sd=x.steps?x.steps.filter(function(s){return s.state==="done"}).map(function(s){return s.key}):null;return r};
var rv0flash=cbPaintFlash;cbPaintFlash=function(){var F=$("cbF");if(F)F.classList.toggle("rvflash",!!(CB.flash&&CB.flash.rv));return rv0flash.apply(this,arguments)};
/* ---- 7. drag on the release page (Kit ui.card-drag): the mouse drags at once; a finger presses and holds first, so that scrolling still works.
   While a card is held, narrow screens fold every release down to its heading, so that all three fit on the screen as places to drop. ---- */
function rvRefuse(text){var o=$("rvT");if(o)o.remove();toast(text);$("app").lastChild.id="rvT"}
function rvDropEnd(){var D=RV.drag;if(!D)return;clearTimeout(D.t);if(D.g)D.g.remove();var v=$("rvV"),b=$("cbB");if(v){v.classList.remove("drag");[].forEach.call(v.querySelectorAll(".over,.rvheld"),function(e){e.classList.remove("over","rvheld")})}if(D.on&&b&&D.top!=null)b.scrollTop=D.top;RV.drag=null}
function rvPick(){var d=RV.drag,tk=d.id&&cbTix(d.id),v=$("rvV");RV.eat=Date.now();
 if(!tk||!rvCan(tk)){RV.drag=null;RV.ref=d.pid;d.c.classList.remove("rvno");void d.c.offsetWidth;d.c.classList.add("rvno");rvRefuse(t(tk&&rvHot(tk)?"rv.hotNo":"rv.fixNo"));return}
 var r=d.c.getBoundingClientRect(),g=d.g=d.c.cloneNode(true),R=rvRel(tk.p),at=rvIdx(tk),asked=rvSt(tk)==="asked",shown=rvShown(tk);
 g.removeAttribute("data-cbtix");g.className+=" rvghost";g.style.cssText="transform:rotate(1.5deg);width:"+r.width+"px;left:"+r.left+"px;top:"+r.top+"px;background-color:"+getComputedStyle(d.c).backgroundColor;
 d.ox=Math.min(d.x-r.left,150);d.oy=d.y-r.top;d.on=true;cbFlash(null);d.top=$("cbB").scrollTop;d.c.classList.add("rvheld");
 [].forEach.call(v.querySelectorAll(".rvps"),function(ps){var e=ps.querySelector(".rvdrop"),i=+ps.closest(".rvcol").dataset.rvslot,to=R.seq[i],mine=ps.dataset.rvp===tk.p;ps.classList.toggle("rvmine",mine);
  e.textContent=!mine?"":asked&&to===tk.release?t("rv.dropUndo",{v:to}):to===shown?t("rv.dropStay",{v:to}):i<at?t("rv.dropRush",{v:R.seq[0]}):t("rv.dropDefer",{v:R.seq[Math.min(2,at+1)]})});
 v.classList.add("drag");$("chat").appendChild(g);if(d.touch)d.oy=g.offsetHeight+12;   /* a finger would cover it: the card rides just above the finger */
 var cs=v.querySelectorAll(".rvcol");if(cs.length>1&&cs[1].offsetLeft<=cs[0].offsetLeft)$("cbB").scrollTop=0;   /* columns stacked (narrow): back to the top so all three headings are on screen as drop places */
 try{navigator.vibrate&&navigator.vibrate(10)}catch(_){}rvMove(d.x,d.y)}
function rvColAt(x,y){var e=document.elementFromPoint(x,y);return e&&e.closest?e.closest("#rvV .rvcol"):null}
function rvMove(x,y){var D=RV.drag;D.g.style.left=(x-D.ox)+"px";D.g.style.top=(y-D.oy)+"px";var c=rvColAt(x,y);[].forEach.call(document.querySelectorAll("#rvV .rvcol"),function(e){e.classList.toggle("over",e===c)})}
addEventListener("pointerdown",function(e){if(CB.page!=="rel"||e.button>0||RV.drag)return;var c=e.target.closest&&e.target.closest("#rvV .cbk1");if(!c||e.target.closest("button"))return;
 RV.drag={c:c,id:c.dataset.cbtix||"",x:e.clientX,y:e.clientY,pid:e.pointerId,touch:e.pointerType!=="mouse",on:false};if(RV.drag.touch)RV.drag.t=setTimeout(function(){if(RV.drag)rvPick()},380)},true);
addEventListener("pointermove",function(e){var D=RV.drag;if(!D||e.pointerId!==D.pid)return;var far=Math.hypot(e.clientX-D.x,e.clientY-D.y);
 if(!D.on){if(D.touch){if(far>10)rvDropEnd();return}if(far<6)return;rvPick();if(!RV.drag)return}e.preventDefault();rvMove(e.clientX,e.clientY)},true);
addEventListener("pointerup",function(e){if(e.pointerId===RV.ref){RV.ref=null;RV.eat=Date.now()}var d=RV.drag;if(!d||e.pointerId!==d.pid)return;var c=d.on&&rvColAt(e.clientX,e.clientY);rvDropEnd();if(!d.on)return;RV.eat=Date.now();
 var tk=cbTix(d.id);if(!c||!tk)return;var R=rvRel(tk.p),to=R.seq[+c.dataset.rvslot],i=rvIdx(tk),asked=rvSt(tk)==="asked";
 if(asked&&to===tk.release)rvAsk(d.id,"cancel");else if(to!==rvShown(tk)&&to!==tk.release)rvAsk(d.id,R.seq.indexOf(to)<i?"urgent":"defer");else return;
 requestAnimationFrame(function(){var n=document.querySelector('#rvV .cbk1[data-cbtix="'+d.id+'"]');if(n){n.scrollIntoView({block:"nearest"});n.classList.add("hi")}})},true);
addEventListener("pointercancel",function(e){if(RV.drag&&e.pointerId===RV.drag.pid)rvDropEnd()},true);
addEventListener("touchmove",function(e){if(RV.drag&&RV.drag.on&&e.cancelable)e.preventDefault()},{capture:true,passive:false});
addEventListener("contextmenu",function(e){if(CB.page==="rel"&&e.target.closest&&e.target.closest("#rvV .cbk1"))e.preventDefault()},true);
/* the click that ends a drag or a refused hold must not open the ticket (the board opens tickets in its own earlier click handler, so the guard sits on cbOpen) */
var rv0open=cbOpen;cbOpen=function(id){if(CB.page==="rel"&&Date.now()-RV.eat<450)return;return rv0open.apply(this,arguments)};
/* ---- 8. presses ---- */
var rvIn=false;addEventListener("pointerdown",function(e){rvIn=!!(e.target.closest&&e.target.closest("#rvS .sheet"))},true);
function rvPress(e){var q=e.target.closest?e.target:null;if(!q)return;
 if(e.type==="click"&&q.id==="rvS"&&rvIn){e.preventDefault();e.stopImmediatePropagation();return}   /* a press that started inside the sheet and slid out does not close it */
 var b=q.closest("[data-rva],[data-rvdefer],[data-rvwait],[data-rvback],[data-rvmore],[data-rvclear],[data-rvonly],[data-rvgo],[data-rvfold],[data-rvsfold],[data-rvlg],[data-rvtk],[data-rvopen],[data-rtview],[data-rtgo]");if(!b)return;var d=b.dataset;e.preventDefault();e.stopImmediatePropagation();
 if(d.rva){var a=d.rva.split(":");rvAsk(a[1],a[0])}
 else if(d.rvdefer)rvTake(d.rvdefer);else if(d.rvwait)rvKeep(d.rvwait);else if(d.rvback)rvUndo(d.rvback);
 else if(d.rvmore){RV.all=!RV.all;rvRepaint()}
 else if(d.rvclear){RV.f=null;rvRepaint()}
 else if(d.rvonly){unlayer("rvS");RV.key=null;RV.f=d.rvonly;if(cbCols().indexOf(CB.col)<0)CB.col="run";rvRepaint()}
 else if(d.rvgo)cbPageGo("rel");
 else if(d.rvfold){RV.fold[d.rvfold]=!RV.fold[d.rvfold];rvRepaint()}
 else if(d.rvlg){var o=b.getAttribute("aria-expanded")==="true";RV.lgo[d.rvlg]=!o;rvRepaint()}
 else if(d.rvsfold){RV.sfold[d.rvsfold]=!RV.sfold[d.rvsfold];rvSheetPaint()}
 else if(d.rvtk){unlayer("rvS");RV.key=null;cbOpen(d.rvtk)}
 else if(d.rvopen)rvOpen(d.rvopen)
 else if(d.rtview){rtSetView(d.rtview);rvRepaint()}
 else if(d.rtgo){rtSetView("list");if(CB.page==="rel")rvRepaint();else cbPageGo("rel")}}
addEventListener("click",rvPress,true);
addEventListener("keydown",function(e){if((e.key==="Enter"||e.key===" ")&&e.target.matches&&e.target.matches("[data-rvopen],[data-rvfold],[data-rvsfold],[data-rvlg],[data-rvtk]"))rvPress(e)},true);
/* ---- T-395: the to-do list (default view of the release page) and the numbers behind the home card. Data: GET /api/collab/todo-list (tickets from the board, times only from the scheduler's file).
   Segment = Kit ui.segment (.cbseg.kit-segment); the state icons are Kit token.status-icons (frontend/.kit/status-icons.json); the progress bar is the release bar (ui.progress, .rvbar). ---- */
var RVST_G=/*{{KIT_STATUS_ICONS}}*/[];
var RT={v:null,d:null,ld:null,at:0,bad:false};
function rtView(){if(!RT.v){var s=null;try{s=localStorage.getItem("dq-rv-view")}catch(_){}RT.v=s==="cols"?"cols":"list"}return RT.v}
function rtSetView(v){RT.v=v;try{localStorage.setItem("dq-rv-view",v)}catch(_){}}
/* the list is read at most once a minute; a new answer repaints the release page and the home card only when something changed */
function rtLoad(force){if(!cfOn()||RT.ld||!force&&RT.d&&Date.now()-RT.at<6e4)return;
 RT.ld=cfReq("GET","/api/collab/todo-list").then(function(r){RT.ld=null;RT.at=Date.now();var j=r.j,same=JSON.stringify(j)===JSON.stringify(RT.d);RT.bad=!j||!j.steps;if(!RT.bad)RT.d=j;if(!same||RT.bad)rtRepaint()},function(){RT.ld=null;RT.at=Date.now();RT.bad=!RT.d;rtRepaint()})}
function rtRepaint(){if(CB.page==="rel"&&rtView()==="list"||CB.page==="board")cbPaint()}
function rtSeg(){return'<div class="glass cap cbseg kit-segment rtseg" role="tablist" aria-label="'+imesc(t("rv.td.seg"))+'">'+["list","cols"].map(function(k){return'<button type="button" role="tab" class="press" data-rtview="'+k+'" aria-selected="'+(k===rtView())+'">'+imesc(t("rv.td."+k))+"</button>"}).join("")+"</div>"}
function rtIc(st){var g=st==="pending"?null:RVST_G.filter(function(x){return x.id===st})[0];return(st==="pending"?CBI.wait:'<svg class="ic kit-tag-glyph" viewBox="0 0 24 24" aria-hidden="true">'+(g?g.web:"")+"</svg>").replace('class="ic kit-tag-glyph"','class="ic kit-tag-glyph rtic s-'+st+'"')}
function rtName(st){return t("rv.td.st."+st)}
/* "12-06 13:20" for this year; another year gets the year (the day only when dayOnly) */
function rtWhen(at,dayOnly){var m=/^(\d{4})-(\d\d-\d\d)(?: (\d\d:\d\d))?/.exec(at||"");if(!m)return"";var same=+m[1]===new Date().getFullYear(),far=Date.parse(m[1]+"-"+m[2]+"T"+(m[3]||"00:00"))-Date.now()>1296e5;return(same?"":m[1]+"-")+m[2]+(m[3]&&same&&!dayOnly&&!far?" "+m[3]:"")}   /* the clock time only for what is within 36 hours; further out it would be false precision */
function rtLate(m){return m>=1440?t("rv.td.lateD",{n:Math.round(m/144)/10}):m>=60?t("rv.td.lateH",{n:Math.floor(m/60),m:m%60}):t("rv.td.lateM",{n:m})}
/* what the right side and the note line of a row say: one reading of the ticket's entry in the scheduler's file, nothing computed here */
function rtRight(r,ok){var e=r.eta;
 if(r.state==="completed")return{w:r.doneAt?t("rv.td.done",{t:rtWhen(new Date().getFullYear()+"-"+r.doneAt)}):"",note:""};
 if(!ok)return{w:t("rv.td.missing"),note:""};
 if(!e)return{w:"",note:""};
 if(e.kind==="noest")return{w:t("rv.td.noest"),note:e.why||""};
 if(e.kind==="owner")return{w:"",note:e.why||""};   /* the status word already says 待处理; the reason is the note line */
 if(e.kind==="blocked")return{w:t("rv.td.blocked"),note:e.why||""};
 return{w:t("rv.td.eta",{t:rtWhen(e.at)}),note:e.late?t("rv.td.lateWhy",{p:e.late.promised,x:rtLate(e.late.byMin),why:(e.used||[]).join(t("rv.td.sep"))}):"",late:!!e.late}}
function rtMeta(r){var ids=r.ids||[r.id],f=ids[0],l=ids[ids.length-1],P=(r.projects||[r.project]).map(function(p){var j=cbPj(p);return j?j.name:p}).filter(function(x,i,a){return a.indexOf(x)===i}).join("\uff0f"),V=r.releases||(r.release?[r.release]:[]),
 idt=ids.length>2&&ids.every(function(x,i){return!i||+x.slice(2)===+ids[i-1].slice(2)+1})?f+"\uff5e"+l.slice(2):ids.join("\u3001");
 return[idt,(P||"")+(V.length?" "+(V.length>1?V[0]+"\uff5e"+V[V.length-1]:V[0]):"")].filter(Boolean).join(" \u00b7 ")}
function rtRow(r,ok){var ids=r.ids||[r.id],R=rtRight(r,ok),n=r.step?t(r.cont?"rv.td.stepCont":"rv.td.step",{n:r.step}):"",
 lbl=(n?n+" ":"")+r.title+", "+rtName(r.state)+(R.w?", "+R.w:"");
 return'<div class="rtrow'+(ids.length?"":" rtend")+'" role="'+(ids.length?"button":"group")+'" tabindex="0" aria-label="'+imesc(lbl)+'"'+(ids.length?' data-rvtk="'+imesc(ids[0])+'"':"")+">"+rtIc(r.state)+'<div class="rtm"><b>'+(n?'<span class="rtn">'+imesc(n)+"</span>":"")+imesc(r.title+(ids.length>1?t("rv.td.moreT",{n:ids.length}):""))+"</b><small>"+imesc(rtMeta(r))+"</small>"+(R.note?'<small class="rtnote'+(R.late?" late":"")+'">'+imesc(R.note)+"</small>":"")+"</div>"+
  '<div class="rtr"><em class="s-'+r.state+'">'+imesc(rtName(r.state))+"</em>"+(R.w?"<span"+(R.late?' class="late"':"")+">"+imesc(R.w)+"</span>":"")+(R.late?'<span class="late">'+imesc(t("rv.td.late"))+"</span>":"")+"</div></div>"}
function rtSec(title,sub,rows,ok){return rows.length?'<section class="rtsec"><h3>'+imesc(title)+(sub?"<small>"+imesc(sub)+"</small>":"")+'</h3><div class="rtcard">'+rows.map(function(r){return rtRow(r,ok)}).join("")+"</div></section>":""}
function rtPend(D){return D.pending.length+D.steps.filter(function(s){return s.state==="pending"}).length}   /* every row that shows 待处理: the loose ones and the ones inside steps 1–10 */
function rtEnd(D){return D.endAt?rtWhen(D.endAt,true):t("rv.td.missing")}
function rtSum(D){var pct=D.stepsTotal?Math.round(D.stepsDone/D.stepsTotal*100):0;
 return'<div class="rtsum"><p><b>'+imesc(t("rv.td.sum1",{n:D.total}))+"</b> \u00b7 "+imesc(t("rv.td.sumW",{n:rtPend(D)}))+"</p><p>"+imesc(t("rv.td.sum2",{n:D.stepsTotal,d:D.stepsDone,e:rtEnd(D)}))+"</p>"+rvBar(pct,t("rv.td.barAria",{d:D.stepsDone,n:D.stepsTotal}))+"</div>"}
function rtPage(){var D=RT.d,top='<div class="rvv rtv" id="rvV">'+rtSeg();
 if(!cfOn())return top+'<p class="cbfi rtnone">'+imesc(t("rv.td.demo"))+"</p></div>";
 if(!D)return top+'<p class="cbfi rtnone">'+imesc(t(RT.bad?"rv.td.err":"rv.td.loading"))+"</p></div>";
 var ok=D.etaOk;
 return top+'<div class="rtlist">'+rtSum(D)+rtSec(t("rv.td.pending"),t("rv.td.cnt",{n:D.pending.length}),D.pending,ok)+rtSec(t("rv.td.steps",{n:D.stepsTotal}),t("rv.td.stepsSub",{d:D.stepsDone}),D.steps,ok)+
  rtSec(t("rv.td.rest"),t("rv.td.restSub",{n:D.rest.length}),D.rest,ok)+'<p class="cbfi rtasof">'+imesc(ok?t("rv.td.asof",{t:D.asof}):t("rv.td.asofNo"))+"</p></div></div>"}
/* the home card: how many of the ten steps are done, which one is being worked on, the estimated end; pressing it opens the list */
function rtCur(D){var L=D.steps.filter(function(s){return!s.cont&&s.state!=="completed"&&!s.end}),a=L.filter(function(s){return s.state==="running"||s.state==="pending-release"||s.state==="blocked"}),first=a[0]||L[0];if(!first)return null;
 var G=[first];L.forEach(function(s){if(s!==first&&s.state===first.state&&s.step===G[G.length-1].step+1)G.push(s)});
 var nx=L.filter(function(s){return s.step>G[G.length-1].step})[0]||null;return{G:G,next:nx}}
function rtCardLine(k,G,D){var f=G[0],e=G.map(function(s){return s.eta}).filter(function(x){return x&&x.kind==="eta"}).sort(function(a,b){return b.at.localeCompare(a.at)})[0]||f.eta,
 w=!D.etaOk?t("rv.td.missing"):e?e.kind==="eta"?t("rv.td.eta",{t:rtWhen(e.at)}):e.kind==="noest"?t("rv.td.noest"):e.kind==="owner"?t("rv.td.owner"):t("rv.td.blocked"):"";
 return'<div class="rtcl">'+rtIc(f.state)+'<span class="rtt"><span class="rtk">'+imesc(t(k))+'</span>'+imesc(t("rv.td.stepN",{n:G.map(function(s){return s.step}).join("\u3001")})+" "+f.title+(G.length>2?" "+t("rv.td.more",{n:G.length}):""))+'</span>'+(w?'<span class="rtw">'+imesc(w)+"</span>":"")+"</div>"}
function rtHome(){var D=RT.d;if(!cfOn()||CB.page!=="board")return"";rtLoad();if(!D||!D.stepsTotal)return"";var c=rtCur(D),pct=Math.round(D.stepsDone/D.stepsTotal*100);
 return'<section class="rthome" aria-label="'+imesc(t("rv.td.card"))+'"><button type="button" class="rth press" data-rtgo="1"><b>'+imesc(t("rv.td.card"))+"</b><span>"+imesc(t("rv.td.sum2",{n:D.stepsTotal,d:D.stepsDone,e:rtEnd(D)}))+"</span>"+CBI.right+"</button>"+rvBar(pct,t("rv.td.barAria",{d:D.stepsDone,n:D.stepsTotal}))+
  (c?rtCardLine("rv.td.now",c.G,D)+(c.next?rtCardLine("rv.td.next",[c.next],D):""):"")+'<div class="rtcl">'+rtIc("pending")+'<span class="rtt"><span class="rtk">'+imesc(t("rv.td.pending"))+'</span>'+imesc(t("rv.td.cardPend",{n:D.total,w:rtPend(D)}))+"</span></div></section>"}
/* a board change may have moved a step: read again (at most once a minute) */
if(typeof cfApply==="function"){var rt0apply=cfApply;cfApply=function(){var r=rt0apply.apply(this,arguments);if(RT.d)rtLoad();return r}}
