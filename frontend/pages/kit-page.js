/* 素材库页（cbpage=kit）代码：目录快照、素材卡、新建面板、样例舞台（t_7752f8fd，T-408）。从 nweb.tpl.html 原样抽出，功能不改；KP 占位原位换回，函数声明提升，与首页同在一个 <script>。结构树：kit-staging/handover/sdk-round-1206/Developer-素材库页/结构树.md */
/*@@seg:k1*/
/*KITJS{*/
/* ================= KIT 素材库（T-162）=================
   看板页面胶囊（看板／动态记录／进度简报）里加一页「素材库」。数据是 Digitaq Kit 总目录的快照 /kit-catalog.json
   （frontend/kit_fetch.py 按 KIT_PIN 取出）。和前面各层一样只在外面包一层：cbPages / cbPageRead / cbPageGo / cbBoard / cbPaint。
   样例用页面里真实的类渲染；拉条只改详情舞台（#kitst）上的变量或样例元素的行内样式，不动全站。 */
var KIT={d:null,ld:0,err:0,q:"",zone:"part",view:new URLSearchParams(location.search).get("kitview")==="names"?"names":"cards",cur:null,v:{},spec:{},bg:"photo",dk:false,dis:false,hv:false,txt:null,pre:null};
var KITTOP=["token.shape","token.glass","ui.sheet","ui.round-button","ui.capsule","ui.capsule-group","ui.input-bar","ui.chat-bubble","ui.card"];
var KITDESIGN="\u8bbe\u8ba1",KITDESIGNSPEC=KITDESIGN+"\u89c4\u8303.md";
function kitIdPattern(){return /(?<![\w.-])(?:ui|token|mod)\.[a-z0-9]+(?:[.-][a-z0-9]+)*(?![\w-]|\.[\w.-])/g}
function kitHref(page,params){var q=new URLSearchParams(location.search);["kit","rule","mention","kitdoc"].forEach(function(k){q.delete(k)});q.set("cbpage",page);
 Object.keys(params).forEach(function(k){q.set(k,params[k])});return "?"+q}
function kitDesignHref(path){if(typeof path!=="string")return;var file=path.split(/[?#]/)[0],suffix="digitaq-kit/design/"+KITDESIGNSPEC;
 if(file===suffix||file.endsWith("/"+suffix))return kitHref("kit",{kitdoc:KITDESIGNSPEC})}
function kitLinkBody(body){if(!body)return;
 var ids=kitIdPattern(),paths="(?:[\\w./-]+/)?digitaq-kit/design/"+KITDESIGNSPEC.replace(".","\\."),pattern=new RegExp(paths+"|"+ids.source,"g");
 var w=document.createTreeWalker(body,NodeFilter.SHOW_TEXT),nodes=[],node;
 while((node=w.nextNode()))if(!node.parentElement.closest("a"))nodes.push(node);
 nodes.forEach(function(n){var text=n.data,at=0,m,f=document.createDocumentFragment();pattern.lastIndex=0;
  while((m=pattern.exec(text))){var word=m[0],href=kitDesignHref(word)||(kitGet(word)?kitHref("kit",{kit:word}):null);if(!href)continue;
   f.append(text.slice(at,m.index));var a=document.createElement("a");a.setAttribute("href",href);a.dataset.kitlink="";a.textContent=word;f.append(a);at=pattern.lastIndex}
  if(at){f.append(text.slice(at));n.replaceWith(f)}});
 if(!KIT.d&&!KIT.err)kitLoad()}
function kitRulesRow(e,items){var files=(items||[]).filter(function(r){return (r.kit||[]).includes(e.id)||e.kind==="token"&&(r.file===KITDESIGN+".md"||r.file===KITDESIGNSPEC)});
 return files.length?files.map(function(r){var to={rule:r.file};if((r.kit||[]).includes(e.id))to.mention=e.id;
  return '<a href="'+imesc(kitHref("rules",to))+'">'+rulName(r)+"</a>"}).join(" · "):imesc(t("kit.rules.none"))}
function kitRulesFill(e){var row=$("kitrules");if(!row||!cfOn())return;
 cfReq("GET","/api/collab/rules").then(function(r){if(row.isConnected)row.innerHTML=kitRulesRow(e,r.j.items)},function(err){if(row.isConnected)row.textContent=t(err.status===404?"kit.rules.none":"rl.err")})}
function kitDesignPage(){if(!KIT.design&&cfOn()){KIT.design={};cfReq("GET","/api/collab/rules/"+encodeURIComponent(KITDESIGNSPEC)).then(function(r){KIT.design=r.j.design||{err:1};kitRepaint()},function(){KIT.design={err:1};kitRepaint()})}
 var d=KIT.design||{};
 return '<h2 class="cbdt" id="cbwt"><a data-kitlink href="'+imesc(kitHref("kit",{}))+'">'+t("kit.title")+'</a> · '+t("kit.design")+'</h2><article class="rla"><div class="md rlmd" id="kitdoc">'+(d.text?md(d.text,{link:kitDesignHref}):'<p class="cbfeed-s" role="status">'+t(d.err?"rl.err":"fd.loading")+"</p>")+"</div></article>"}
function kitLang(){var l=(document.documentElement.lang||"zh").slice(0,2);return l==="ja"||l==="en"?l:"zh"}
function kitName(e){return e.name[kitLang()]||e.name.zh}
function kitGet(id){return KIT.d&&KIT.d.by[id]}
function kitIc(n){var m={search:"find",settings:"gear","chevron-down":"down","chevron-right":"right",images:"img","trash-2":"trash","cloud-off":"wifioff","panel-left":"list"};return IC[m[n]||n]||IC.grid}
function kitLoad(){if(KIT.d||KIT.ld)return;KIT.ld=1;KIT.err=0;
 fetch(/\.html$/.test(location.pathname)?"kit-catalog.json":"/kit-catalog.json",{cache:"no-cache"}).then(function(r){if(!r.ok)throw 0;return r.json()}).then(function(j){
  var by=Object.create(null);j.entries.forEach(function(e){by[e.id]=e});KIT.d={L:j.entries,by:by,at:j.generated,G:j.groups||{}};KIT.ld=0;kitRepaint();
  if(CB.page==="rules")rulDraw();
  var want=new URLSearchParams(location.search).get("kit");if(want&&by[want]&&CB.page==="kit")kitOpen(want)},function(){KIT.ld=0;KIT.err=1;kitRepaint()})}
function kitRepaint(){if(CB.page==="kit"&&typeof cbPaint==="function")cbPaint()}
/* ---- 样例：x={txt,dis}。能直接用页面真实类画出来的才有样例，其余只列文字 ---- */
function kitDis(x){return x.dis?" disabled":""}
function kitRound(x,icon,label,attrs){return '<button type="button" class="glass round press" aria-label="'+imesc(t(label))+'"'+(attrs||'')+kitDis(x)+'>'+kitIc(icon)+'</button>'}
function kitCap(x,label,attrs){return '<button type="button" class="glass cap txt press"'+(attrs||'')+kitDis(x)+'>'+imesc(t(label))+'</button>'}
function kitImg(){return '<img class="kit-img" width="144" height="96" src="/icon.svg" alt="'+imesc(t('kit.s.image'))+'">'}
function kitLayout(s){return '<div class="kit-layout-demo">'+s+'</div>'}
function kitItems(letters){return letters.split('').map(function(k){return '<span class="li dz-n">'+k+'</span>'}).join('')}
function kitTabs(x,single){return '<div class="dz-TabView" data-kit-group><div class="dz-Tab" data-kit-panel>'+imesc(t('kit.s.page'))+' A</div>'+(single?'':'<div class="dz-Tab" data-kit-panel hidden>'+imesc(t('kit.s.page'))+' B</div>')+'<div class="glass cap tabs" role="tablist" aria-label="'+imesc(t('kit.tier.part'))+'" style="--n:'+(single?1:2)+'"><span class="pill" aria-hidden="true"></span><button type="button" role="tab" aria-selected="true" data-kitpick="0"'+kitDis(x)+'>'+IC.grid+'A</button>'+(single?'':'<button type="button" role="tab" aria-selected="false" data-kitpick="1"'+kitDis(x)+'>'+IC.msg+'B</button>')+'</div></div>'}
var KITS={
 "token.reading-surface":null,
 "token.glass":{bg:1,txt:"kit.s.glass",h:function(x){return'<div class="glass kit-pane"><b>'+imesc(x.txt)+"</b><small>"+imesc(t("kit.s.glass2"))+'</small></div><button class="glass round press" aria-label="'+imesc(t("common.search"))+'"'+kitDis(x)+">"+IC.find+'</button><button class="glass cap txt press"'+kitDis(x)+">"+imesc(t("kit.s.filter"))+"</button>"},
  p:["glass","gfill","gblur","gsat","glight","ghl","gedge","gsh","shadow",["rad",".kit-pane"]]},
 "ui.sheet":{bg:1,txt:"kit.s.sheet",h:function(x){return'<section class="glass sheet" aria-label="'+imesc(x.txt)+'"><header><b>'+imesc(x.txt)+'</b><button class="glass round press" aria-label="'+imesc(t("cb.close"))+'"'+kitDis(x)+">"+IC.x+'</button></header><div class="grp"><div class="li">'+imesc(t("kit.s.row1"))+"<small>"+imesc(t("kit.s.row1v"))+'</small></div><div class="li">'+imesc(t("kit.s.row2"))+'<button class="sw" role="switch" data-kitsw="1" aria-checked="true" aria-label="'+imesc(t("kit.s.row2"))+'"'+kitDis(x)+"></button></div></div></section>"},
  p:["rop","rblur","rsat",["rad",".sheet"],"shadow"]},
 "ui.round-button":{bg:1,h:function(x){return'<button class="glass round press" aria-label="'+imesc(t("common.search"))+'"'+kitDis(x)+">"+IC.find+'</button><button class="glass round press" aria-label="'+imesc(t("kit.s.add"))+'"'+kitDis(x)+">"+IC.plus+'</button><button class="glass round press" aria-label="'+imesc(t("kit.s.set"))+'"'+kitDis(x)+">"+IC.gear+"</button>"},
  p:["glass","gfill","gblur","gsat","ghl","gedge","shadow","ctl",["rad",".round"],["icn",".round .ic"]]},
 "ui.capsule":{bg:1,txt:"kit.s.filter",h:function(x){return'<button class="glass cap txt press" aria-haspopup="menu"'+kitDis(x)+">"+imesc(x.txt)+'</button><button class="glass cap txt press"'+kitDis(x)+">"+imesc(t("cb.chat.board"))+"</button>"},
  p:["glass","gfill","gblur","gsat","ghl","gedge","shadow","ctl",["rad",".txt"],["padx",".txt"],["fs",".txt"],["fw",".txt"]]},
 "ui.capsule-group":{bg:1,h:function(x){return'<div class="glass cap pbar"><button aria-label="'+imesc(t("kit.s.share"))+'"'+kitDis(x)+">"+IC.share+'</button><button data-kitpr="1" aria-pressed="true" aria-label="'+imesc(t("kit.s.fav"))+'"'+kitDis(x)+">"+IC.heart+'</button><button aria-label="'+imesc(t("kit.s.del"))+'"'+kitDis(x)+">"+IC.trash+"</button></div>"},
  p:["glass","gfill","gblur","gsat","ghl","gedge","shadow",["gap",".pbar"],["pad",".pbar"],["bw",".pbar button"],["bh",".pbar button"]]},
 "ui.input-bar":{bg:1,txt:"kit.s.ph",h:function(x){return kitInputPreview(x.txt,x.dis)},
  p:["glass","gfill","gblur","gsat","ghl","gedge","shadow","ctl",["rad",".imbox"],["gap",".imir"],["padl",".imbox"],["fs",".imbox textarea"]]},
 "ui.input-bar.voice":{bg:1,txt:"kit.s.ph",h:function(x){return kitInputPreview(x.txt,x.dis)},p:[]},
 "ui.chat-bubble":{txt:"kit.s.msg",col:1,h:function(x){return'<div class="kit-chat"><div class="imrow gs"><div class="imcol"><div class="imb tl">'+imesc(t("kit.s.msg0"))+'</div></div></div><div class="imrow gs me"><div class="imcol"><div class="imb tl">'+imesc(x.txt)+"</div></div></div></div>"},
  p:[["rad",".imb"],["fs",".imb"],["padx",".imb"],["pady",".imb"],"imme","imo"]},
 "ui.card":{txt:"kit.s.card",col:1,h:function(x){return'<div class="grp"><div class="li">'+imesc(x.txt)+"<small>30%</small></div><div class=\"li\">"+imesc(t("kit.s.row1"))+"<small>"+imesc(t("kit.s.row1v"))+'</small></div><div class="li">'+imesc(t("kit.s.row2"))+'<button class="sw" role="switch" data-kitsw="1" aria-checked="true" aria-label="'+imesc(t("kit.s.row2"))+'"'+kitDis(x)+"></button></div></div>"},
  p:["cardbg",["rad",".grp"],["rowh",".li"],["padx",".li"],["fs",".li"]]},
 /* 形状：卡片、菜单、面板、确认框各用自己那一档圆角变量，下面一排是胶囊控件（文字胶囊、圆形按钮、搜索框） */
 "token.shape":{txt:"kit.s.shape",h:function(x){var d=kitDis(x);return'<div class="kit-shp"><div class="ks-card"><b>'+imesc(t("kit.sh.card"))+"</b><small>--r-card</small></div>"+
   '<div class="ks-menu"><b>'+imesc(t("kit.sh.menu"))+"</b><small>--r-menu</small></div>"+
   '<div class="ks-sheet"><b>'+imesc(t("kit.sh.sheet"))+"</b><small>--r-sheet</small></div>"+
   '<div class="ks-alert"><b>'+imesc(t("kit.sh.alert"))+"</b><small>--r-alert</small></div>"+
   '<div class="ks-ctl"><button class="glass cap txt press"'+d+">"+imesc(x.txt)+'</button><button class="glass round press" aria-label="'+imesc(t("kit.s.add"))+'"'+d+">"+IC.plus+"</button></div></div>"},
  p:["rcard","rmenu","rsheet","ralert"]},
 "ui.switch":{h:function(x){return'<button class="sw" role="switch" data-kitsw="1" aria-checked="true" aria-label="'+imesc(t("kit.s.row2"))+'"'+kitDis(x)+'></button><button class="sw" role="switch" data-kitsw="1" aria-checked="false" aria-label="'+imesc(t("kit.s.row2"))+'"'+kitDis(x)+"></button>"},p:[["rad",".sw"]]},
 "ui.list-row":{col:1,h:function(x){return'<div class="grp"><button class="li"'+kitDis(x)+'><span class="sxt">'+imesc(t("kit.s.row1"))+"</span><small>"+imesc(t("kit.s.row1v"))+"</small></button></div>"},p:[["rowh",".li"],["padx",".li"],["fs",".li"]]},
 "ui.slider":{col:1,h:function(x){return'<div class="rngt"><input type="range" min="0" max="100" value="5" aria-label="'+imesc(t("kit.p.glass"))+'"'+kitDis(x)+"></div>"},p:[]}
};
/* 零件样例沿用 Kit 已有类；布局容器和设计器共用 dz-*，这里不调用设计器逻辑。 */
Object.assign(KITS,{
 "ui.icon":{h:function(){return IC.find+IC.gear+IC.plus},p:[]},
 "ui.text":{col:1,txt:"kit.s.copy",h:function(x){return '<p class="kit-copy">'+imesc(x.txt)+'<small>'+imesc(t('kit.s.caption'))+'</small></p>'},p:[]},
 "ui.image":{h:kitImg,p:[]},
 "ui.divider":{h:function(){return '<div class="kit-divider"><span>A</span><hr><span>B</span></div>'},p:[]},
 "ui.avatar":{h:function(){return '<div class="imav">'+kitImg()+'</div><div class="imav" role="img" aria-label="PM">PM</div><div class="imav" role="img" aria-label="'+imesc(t('kit.s.avatar'))+'">'+IC.user2+'</div>'},p:[]},
 "ui.badge":{h:function(){return '<span class="pjn">4</span><i class="cbn">99+</i><span class="cbchip rec">'+imesc(t('cf.idea.st.asked'))+'</span><span class="sxbd">3</span><span class="sxbd">99+</span><span class="sxbd">'+imesc(t('kit.s.row2'))+'</span><span class="cbud" aria-hidden="true"></span>'},p:[]},
 "ui.note-badge":{h:function(){return '<s class="dz-note">1</s><s class="dz-note">12</s>'},p:[]},
 "ui.placeholder-block":{col:1,h:function(){return ['s','m','l'].map(function(k){return '<div class="dz-Placeholder" data-size="'+k+'">'+k.toUpperCase()+'</div>'}).join('')},p:[]},
 "ui.form-field":{bg:1,col:1,h:function(x){var a=imesc(t('kit.s.copy'));return ['empty','filled','invalid'].map(function(k){return '<label class="sxin"><span class="sxt">'+imesc(t('kit.s.field.'+k))+'</span><input class="glass cap kit-field" type="text" '+(k==='empty'?'placeholder':'value')+'="'+a+'"'+(k==='invalid'?' aria-invalid="true"':'')+kitDis(x)+'></label>'}).join('')},p:[]},
 "ui.search-capsule":{bg:1,col:1,h:function(x){var a=imesc(t('common.search'));return '<div class="kit-layout-demo" data-kit-group>'+kitRound(x,'search','common.search',' aria-expanded="true" data-kitfold')+'<label class="glass cap find">'+IC.find+'<input type="search" aria-label="'+a+'" placeholder="'+a+'"'+kitDis(x)+'></label></div>'},p:[]},
 "ui.segment":{bg:1,h:function(x){return '<div class="glass cap cbseg kit-segment" role="tablist" aria-label="'+imesc(t('kit.tier.part'))+'" data-kit-group><button type="button" role="tab" aria-selected="true" data-kitpick="0"'+kitDis(x)+'>A</button><button type="button" role="tab" aria-selected="false" data-kitpick="1"'+kitDis(x)+'>B</button></div>'},p:[]},
 "ui.selection-pill":{bg:1,h:function(x){return kitTabs(x,false)},p:[]},
 "ui.loading":{h:function(){return '<div role="status" aria-label="'+imesc(t('common.loading'))+'">'+SPIN+'</div>'},p:[]},
 "ui.progress":{col:1,h:function(){return '<div class="offb">'+[0,30,100].map(function(n){return '<div><b>'+n+'%</b><u role="progressbar" aria-label="'+n+'%" aria-valuenow="'+n+'"><em style="width:'+n+'%"></em></u></div>'}).join('')+'</div>'},p:[]},
 "ui.edge-fade":{h:function(){return '<p class="kit-copy">'+imesc(t('kit.s.edgeDisabled'))+'</p>'},p:[]},
 "ui.chat-split-handle":{h:function(){return '<span>A</span><span class="cbSz on" role="separator" aria-orientation="vertical"></span><span>B</span>'},p:[]},
 "layout.vstack":{h:function(){return kitLayout('<div class="dz-VStack" data-pad="m">'+kitItems('ABC')+'</div>')},p:[]},
 "layout.hstack":{h:function(){return kitLayout('<div class="dz-HStack">'+kitItems('ABC')+'</div>')},p:[]},
 "layout.zstack":{h:function(){return kitLayout('<div class="dz-ZStack"><div class="dz-n">'+kitImg()+'</div><span class="dz-n sxbd">3</span></div>')},p:[]},
 "layout.list":{col:1,h:function(){return kitLayout(['inset','plain'].map(function(k){return '<small>'+imesc(t('kit.s.'+k))+'</small><div class="dz-List" data-style="'+k+'">'+kitItems('AB')+'</div>'}).join(''))},p:[]},
 "layout.scroll-view":{col:1,h:function(){return kitLayout('<small>'+imesc(t('kit.s.vertical'))+'</small><div class="dz-ScrollView" tabindex="0">'+kitItems('ABCDE')+'</div><small>'+imesc(t('kit.s.horizontal'))+'</small><div class="dz-ScrollView" data-axis="horizontal" tabindex="0">'+kitItems('ABCDEFGHIJK')+'</div>')},p:[]},
 "layout.grid":{col:1,h:function(){return kitLayout('<div class="dz-Grid" style="--c:3;--g:var(--gap)">'+kitItems('ABCDEF')+'</div>')},p:[]},
 "layout.navigation-stack":{col:1,h:function(x){var page=imesc(t('kit.s.page'));return kitLayout('<div class="dz-NavigationStack"><div class="dz-nvc" data-kit-nav-page><div class="title"><b>'+page+' A</b></div>'+kitCap(x,'kit.s.navOpen',' data-kitnav="1"')+'</div><div class="dz-Toolbar" data-kit-nav-page hidden>'+kitRound(x,'left','common.back',' data-kitnav="0"')+'</div><div class="dz-nvc" data-kit-nav-page hidden><div class="title"><b>'+page+' B</b></div>'+kitItems('B')+'</div></div>')},p:[]},
 "layout.toolbar":{bg:1,col:1,h:function(x){return kitLayout('<div class="dz-NavigationStack"><div class="dz-Toolbar">'+kitRound(x,'search','common.search')+'<i class="dz-Spacer"></i>'+kitRound(x,'settings','kit.s.set')+'</div><div class="dz-nvc">'+kitItems('A')+'</div><div class="dz-Toolbar" data-place="bottom">'+kitRound(x,'plus','kit.s.add')+'</div></div>')},p:[]},
 "layout.tab-view":{bg:1,h:function(x){return kitLayout(kitTabs(x,false))},p:[]},
 "layout.tab":{bg:1,h:function(x){return kitLayout(kitTabs(x,true))},p:[]},
 "layout.navigation-split-view":{col:1,h:function(x){return kitLayout('<div class="dz-NavigationSplitView"><div class="dz-Sidebar">'+imesc(t('kit.s.sidebar'))+'</div><div class="dz-Detail">'+imesc(t('kit.s.page'))+'</div></div><div class="dz-NavigationSplitView" data-kit-group>'+kitRound(x,'panel-left','kit.s.sidebar',' aria-expanded="false" data-kitfold')+'<div class="dz-Sidebar" hidden>'+imesc(t('kit.s.sidebar'))+'</div><div class="dz-Detail kit-split-toggle">'+imesc(t('kit.s.page'))+'</div></div>')},p:[]},
 "layout.sheet":{bg:1,col:1,h:function(x){var a=imesc(t('kit.s.sheet'));return kitLayout('<div class="kit-layout-demo" data-kit-group>'+kitCap(x,'kit.s.sheet',' aria-expanded="true" data-kitfold')+'<section class="glass sheet"><header><b>'+a+'</b></header><div class="dz-nvc">'+kitItems('A')+'</div></section></div>')},p:[]},
 "layout.spacer":{bg:1,col:1,h:function(x){return kitLayout('<div class="dz-Toolbar">'+kitRound(x,'search','common.search')+'<i class="dz-Spacer"></i>'+kitRound(x,'settings','kit.s.set')+'</div>')},p:[]}
});
/* 其余条目：用法片段能原样画好的才出样例（逐条看过），别的先只列文字 */
var KITGEN={"token.motion":1,"token.radius":1,"ui.alert":1,"ui.banner":1,"ui.breadcrumb":1,"ui.card.choice":1,"ui.comment-row":1,"ui.empty-state":1,"ui.form-field":1,"ui.post-card":1,"ui.progress":1,"ui.search-capsule":1,"ui.supervisor-conversation":1,"ui.title-inline":1,"ui.title-large":1,"ui.picker":1,"ui.reaction-bar":1};
function kitSample(e){var s=KITS[e.id];if(s)return s;if(!KITGEN[e.id])return null;
 var u=String(e.usage||"").split("\n\n//")[0].replace(/<!--[\s\S]*?-->/g,"").replace(/\s(id|aria-labelledby|for)="[^"]*"/g,"").trim();if(u.charAt(0)!=="<"||/<script|\son\w+=|\ssrc=|\shref=/i.test(u))return null;
 return{gen:1,bg:/class="[^"]*\bglass\b/.test(u)?1:0,col:/class="(grp|post|cm|offb|empty|crumb|sheetwrap|bar)\b/.test(u)?1:0,h:function(x){var h=u.replace(/\{\{i:([a-z0-9-]+)\}\}/g,function(_,n){return kitIc(n)});return x.dis?h.replace(/<(button|input|select|textarea)\b/g,"<$1 disabled"):h},
  p:/\bglass\b/.test(u)&&!/\b(sheet|alert|menu)\b/.test(u)?["glass","gfill","gblur","gsat","ghl","gedge","shadow"]:/\b(sheet|alert|menu)\b/.test(u)?["rop","rblur","rsat"]:[]}}
/* ---- 参数：css＝显示给人看的变量或属性名；v＝写在舞台上的变量；prop＝写在样例元素上的行内属性 ---- */
var KITP={
 glass:{t:"kit.p.glass",css:"html[data-glass]",min:0,max:100,step:1,spec:5,master:1},
 gfill:{t:"kit.p.gfill",v:"--glass-fill",min:0,max:1,step:.01,g:1},
 gblur:{t:"kit.p.gblur",v:"--glass-blur",min:0,max:30,step:.5,u:"px",g:1},
 gsat:{t:"kit.p.gsat",v:"--glass-sat",min:1,max:2.6,step:.01,g:1},
 glight:{t:"kit.p.glight",v:"--glass-light",min:.9,max:1.3,step:.01,g:1},
 ghl:{t:"kit.p.ghl",v:"--glass-highlight",min:0,max:1,step:.01,g:1},
 gedge:{t:"kit.p.gedge",v:"--glass-edge-alpha",min:0,max:1,step:.01,g:1},
 gsh:{t:"kit.p.gsh",v:"--glass-shadow",min:0,max:.6,step:.01,g:1},
 shadow:{t:"kit.p.shadow",css:"--shadow",min:0,max:.6,step:.01,spec:function(){return KIT.dk?.5:.14},set:function(st,v){st.style.setProperty("--shadow","0 2px 12px rgba(0,0,0,"+v+")")},show:function(v){return"0 2px 12px rgba(0,0,0,"+v+")"}},
 ctl:{t:"kit.p.ctl",v:"--ctl",min:28,max:64,step:1,u:"px"},
 rad:{t:"kit.p.rad",prop:"border-radius",min:0,max:40,step:1,u:"px",cap:1},
 padx:{t:"kit.p.padx",prop:"padding-inline",read:"paddingLeft",min:0,max:36,step:1,u:"px"},
 pady:{t:"kit.p.pady",prop:"padding-block",read:"paddingTop",min:0,max:20,step:.5,u:"px"},
 padl:{t:"kit.p.padx",prop:"padding-left",read:"paddingLeft",min:0,max:36,step:1,u:"px"},
 pad:{t:"kit.p.pad",prop:"padding",read:"paddingTop",min:0,max:16,step:1,u:"px"},
 gap:{t:"kit.p.gap",prop:"gap",read:"columnGap",min:0,max:24,step:1,u:"px"},
 fs:{t:"kit.p.fs",prop:"font-size",read:"fontSize",min:11,max:24,step:.5,u:"px"},
 fw:{t:"kit.p.fw",prop:"font-weight",read:"fontWeight",min:400,max:800,step:100},
 icn:{t:"kit.p.icn",prop:"width",read:"width",also:"height",min:14,max:32,step:1,u:"px"},
 bw:{t:"kit.p.bw",prop:"width",read:"width",min:36,max:72,step:1,u:"px"},
 bh:{t:"kit.p.bh",prop:"height",read:"height",min:36,max:60,step:1,u:"px"},
 rowh:{t:"kit.p.rowh",prop:"min-height",read:"minHeight",min:36,max:72,step:1,u:"px"},
 rop:{t:"kit.p.rop",css:".glass.sheet background α",min:.3,max:1,step:.01,spec:.86,sel:".sheet,.alert,.menu",set:function(st,v,els){els.forEach(function(e){e.style.setProperty("background","rgba("+(KIT.dk?"40,40,44":"246,246,248")+","+v+")","important")})}},
 rblur:{t:"kit.p.gblur",css:"backdrop-filter blur",min:0,max:40,step:1,u:"px",spec:18,sel:".sheet,.alert,.menu",bf:1},
 rsat:{t:"kit.p.gsat",css:"backdrop-filter saturate",min:1,max:2.6,step:.05,spec:1.8,sel:".sheet,.alert,.menu",bf:1},
 cardbg:{t:"kit.p.cardbg",css:".grp background α",min:0,max:.4,step:.01,spec:.12,sel:".grp",set:function(st,v,els){els.forEach(function(e){e.style.background="rgba(120,120,128,"+v+")"})}},
 rcard:{t:"kit.p.rcard",v:"--r-card",min:8,max:40,step:1,u:"px"},
 rmenu:{t:"kit.p.rmenu",v:"--r-menu",min:8,max:40,step:1,u:"px"},
 rsheet:{t:"kit.p.rsheet",v:"--r-sheet",min:12,max:48,step:1,u:"px"},
 ralert:{t:"kit.p.ralert",v:"--r-alert",min:12,max:48,step:1,u:"px"},
 imme:{t:"kit.p.imme",v:"--imme",color:["#0a84ff","#34c759","#ff375f","#ff9500","#5e5ce6","#1c1c1e"]},
 imo:{t:"kit.p.imo",v:"--imo",color:["#e9e9eb","#f2f2f7","#dfe8f7","#e6f4ea","#262629"]}
};
function kitPs(){var e=kitGet(KIT.cur),s=e&&kitSample(e);return s?s.p.map(function(x){var k=typeof x==="string"?x:x[0],P=KITP[k];return{id:typeof x==="string"?k:k+"@"+x[1],k:k,P:P,sel:typeof x==="string"?P.sel||null:x[1]}}):[]}
function kitNum(v,P){var s=P.step||1,d=s>=1?0:s>=.1?1:2;return String(+(+v).toFixed(d))}
function kitShow(p,v){var P=p.P;if(P.color)return v;if(P.cap&&+v>=P.max)return"999px";return kitNum(v,P)+(P.u||"")}
function kitCss(p){var P=p.P;return P.v||P.css||((p.sel||"")+" "+P.prop)}
function kitEls(p){var sm=$("kitsm");return sm&&p.sel?[].slice.call(sm.querySelectorAll(p.sel)):[]}
/* 规范值＝没动过时页面真实样式算出来的值（玻璃各项按透明度 15 算），不另抄一份数字 */
function kitSpecs(){var st=$("kitst");if(!st)return;var cs=getComputedStyle(st);KIT.spec={};kitPs().forEach(function(p){var P=p.P,v;
  if(P.color)v=P.color[KIT.dk&&p.k==="imo"?P.color.length-1:0];else if(P.spec!=null)v=typeof P.spec==="function"?P.spec():P.spec;
  else if(P.v)v=parseFloat(cs.getPropertyValue(P.v));else{var el=kitEls(p)[0];v=el?parseFloat(getComputedStyle(el)[P.read||"borderTopLeftRadius"]):P.min}
  if(!P.color){if(isNaN(v))v=P.min;v=Math.min(P.max,Math.max(P.min,v))}KIT.spec[p.id]=v})}
function kitVal(p){return KIT.v[p.id]!=null?KIT.v[p.id]:KIT.spec[p.id]}
function kitApply(){var st=$("kitst");if(!st)return;var ps=kitPs(),m=ps.filter(function(p){return p.P.master})[0];
 if(m&&window.dqGlassMaterial)dqGlassMaterial(st,kitVal(m));var bf={};
 ps.forEach(function(p){var P=p.P,v=kitVal(p),ch=KIT.v[p.id]!=null,els=kitEls(p);if(P.master)return;
  if(P.bf){bf[p.k]=v;bf.els=els;return}
  if(P.set){if(ch||p.k==="rop"||p.k==="shadow")P.set(st,v,els);return}
  if(P.v){if(ch)st.style.setProperty(P.v,P.color?v:kitNum(v,P)+(P.u||""));else if(!P.g)st.style.removeProperty(P.v);return}
  els.forEach(function(e){var val=ch?(P.cap&&v>=P.max?"999px":kitNum(v,P)+(P.u||"")):"";e.style.setProperty(P.prop,val);if(P.also)e.style.setProperty(P.also,val)})});
 if(bf.els)bf.els.forEach(function(e){var f="blur("+(bf.rblur!=null?bf.rblur:18)+"px) saturate("+(bf.rsat!=null?bf.rsat:1.8)+")";e.style.setProperty("backdrop-filter",f,"important");e.style.setProperty("-webkit-backdrop-filter",f,"important")})}
function kitSync(){kitPs().forEach(function(p){var v=kitVal(p),P=p.P,o=$("kitv-"+p.id),i=document.querySelector('[data-kitp="'+p.id+'"]'),ch=KIT.v[p.id]!=null&&String(KIT.v[p.id])!==String(KIT.spec[p.id]);
  if(o){o.textContent=P.show?P.show(v):kitShow(p,v);o.classList.toggle("kit-ch",ch)}if(i&&!P.color&&document.activeElement!==i)i.value=v;
  if(P.color)[].forEach.call(document.querySelectorAll('[data-kitc="'+p.id+'"]'),function(b){b.setAttribute("aria-pressed",String(b.dataset.c===v))})});
 var send=$("kitsend");if(send)send.disabled=!!send.dataset.pending||!kitChanged().length}
/* 透明度总拉条一动，下面几项细调跟着回到它算出来的值（和产品里滑块的换算是同一个函数） */
function kitMaster(){var st=$("kitst");if(!st)return;kitPs().forEach(function(p){if(p.P.g){delete KIT.v[p.id];st.style.removeProperty(p.P.v)}});kitApply();var cs=getComputedStyle(st);kitPs().forEach(function(p){if(p.P.g)KIT.v[p.id]=+kitNum(parseFloat(cs.getPropertyValue(p.P.v)),p.P)})}
function kitChangeValue(p,v){return p.P.show?p.P.show(v):kitShow(p,v)}
function kitChanged(){return kitPs().filter(function(p){return KIT.v[p.id]!=null&&kitChangeValue(p,KIT.v[p.id])!==kitChangeValue(p,KIT.spec[p.id])})}
/* ---- 画 ---- */
function kitStageH(e,mini){var s=kitSample(e),x={txt:!mini&&KIT.txt!=null?KIT.txt:(s.txt?t(s.txt):""),dis:!mini&&KIT.dis};
 return'<div class="kit-stage'+(e.tier==="part"?" kit-part":"")+(mini?" kit-mini":"")+(!mini&&KIT.dk?" kit-dk":"")+'"'+(mini?' inert aria-hidden="true"':' id="kitst"')+' data-bg="'+(s.bg?(mini?"photo":KIT.bg):(mini?"plain":KIT.bg==="photo"?"plain":KIT.bg))+'">'+
  (s.bg||(!mini&&KIT.bg!=="photo")?'<div class="glpvbg" aria-hidden="true"><p>'+imesc(t("gl.prev.text"))+"</p><p>"+imesc(t("gl.prev.text2"))+"</p><p>"+imesc(t("gl.prev.text"))+"</p></div>":"")+
  '<div class="kit-sm'+(s.col?" col":"")+'"'+(mini?"":' id="kitsm"')+">"+s.h(x)+"</div></div>"}
/* 五个平行的区，一次只看一个：零件（界面零件）、成品、版式（全部 layout.*，容器和整页骨架都在这里，不进零件区）、设计基础、原生与技术模块。
   零件和版式再按目录里的 group 分组：组名和顺序来自目录快照的 groups（Kit catalog/groups.json），这里不写组名 */
var KITZ=[["part","kit.tier.part"],["assembly","kit.tier.assembly"],["layout","kit.tier.pattern"],["token","kit.cat.token"],["mod","kit.cat.text"]];
(function(){var z=new URLSearchParams(location.search).get("kitzone");if(KITZ.some(function(x){return x[0]===z}))KIT.zone=z})();
function kitZone(e){return e.kind==="layout"?"layout":e.kind==="ui"?(e.tier==="part"?"part":"assembly"):e.kind==="token"?"token":"mod"}
function kitMatch(e){
 var q=KIT.q.trim().toLowerCase();if(!q)return true;return[e.id,e.name.zh,e.name.en,e.name.ja,e.purpose].concat(e.aliases||[]).join("\n").toLowerCase().indexOf(q)>=0}
function kitNamesH(){var L=KIT.d.L.filter(kitMatch);if(!L.length)return'<p class="cbfeed-s" role="status">'+t("kit.none")+"</p>";
 var th=function(k){return"<span>"+t("kit.th."+k)+"</span>"};
 return'<p class="cbnote kit-nn" role="status">'+t("kit.nn",{n:L.length})+'</p><div class="grp kit-l kit-nt"><div class="kit-nh" aria-hidden="true">'+["en","zh","ja","al","id"].map(th).join("")+"</div>"+L.map(function(e){var al=(e.aliases||[]).join(" / ");
  return'<button type="button" class="li kit-nr press" data-kit="'+imesc(e.id)+'" aria-label="'+imesc(e.name.en+" · "+e.name.zh+" · "+e.name.ja+" · "+e.id)+'"><b class="kn-en">'+imesc(e.name.en)+'</b><span class="kn-zh" lang="zh">'+imesc(e.name.zh)+'</span><span class="kn-ja" lang="ja">'+imesc(e.name.ja)+'</span><span class="kn-al">'+imesc(al||"—")+'</span><code class="kn-id">'+imesc(e.id)+"</code></button>"}).join("")+"</div>"}
function kitCardsH(L,bare){var rk=function(e){var i=KITTOP.indexOf(e.id);return i<0?99:i};
 var A=L.filter(kitSample).sort(function(a,b){return rk(a)-rk(b)}),B=L.filter(function(e){return!kitSample(e)});
 var en=kitLang()==="en",h="";
 if(A.length)h+='<div class="kit-g">'+A.map(function(e){return'<div class="kit-t">'+kitStageH(e,1)+'<button type="button" class="kit-tb press" data-kit="'+imesc(e.id)+'"><b>'+imesc(kitName(e))+"</b>"+(en?"":"<small>"+imesc(e.name.en)+"</small>")+"<code>"+imesc(e.id)+"</code></button></div>"}).join("")+"</div>";
 if(B.length)h+=(bare||!A.length?"":'<h3 class="kit-gt">'+t("kit.textOnly",{n:B.length})+'</h3>')+'<div class="grp kit-l">'+B.map(function(e){return'<button type="button" class="li" data-kit="'+imesc(e.id)+'"><span class="sxt">'+imesc(kitName(e))+(en?"":"<small>"+imesc(e.name.en)+"</small>")+"</span><small>"+imesc(e.id)+"</small></button>"}).join("")+"</div>";
 return h}
function kitSecH(id,name,rows,bare){return'<section class="kit-zone" id="kit-zone-'+imesc(id)+'" aria-labelledby="kit-zh-'+imesc(id)+'"><h3 class="kit-gt" id="kit-zh-'+imesc(id)+'" tabindex="-1">'+imesc(name)+" <b>"+rows.length+"</b></h3>"+kitCardsH(rows,bare)+"</section>"}
function kitListH(){if(KIT.view==="names")return kitNamesH();var L=KIT.d.L.filter(kitMatch),none='<p class="cbfeed-s" role="status">'+t("kit.none")+"</p>";
 if(KIT.q.trim())return KITZ.map(function(z){var rows=L.filter(function(e){return kitZone(e)===z[0]});return rows.length?kitSecH(z[0],t(z[1]),rows):""}).join("")||none;
 L=L.filter(function(e){return kitZone(e)===KIT.zone});if(!L.length)return none;
 var G=(KIT.d.G[KIT.zone]||[]).map(function(g){return{g:g,rows:L.filter(function(e){return e.group===g.id})}}).filter(function(x){return x.rows.length});
 if(!G.length)return kitCardsH(L);
 var nm=function(g){return g.name[kitLang()]||g.name.zh};
 return'<nav class="kit-compose kit-idx" aria-label="'+imesc(t("kit.groups"))+'">'+G.map(function(x){return'<button type="button" class="glass cap txt press" data-kitjump="'+imesc(x.g.id)+'">'+imesc(nm(x.g))+" <b>"+x.rows.length+"</b></button>"}).join("")+"</nav>"+
  G.map(function(x){return kitSecH(x.g.id,nm(x.g),x.rows,1)}).join("")}
function kitZonesH(){var on=!KIT.q.trim();return KITZ.map(function(z){return'<button type="button" class="glass cap txt press" data-kitzone="'+z[0]+'" aria-pressed="'+(on&&KIT.zone===z[0])+'">'+t(z[1])+" <b>"+KIT.d.L.filter(function(e){return kitZone(e)===z[0]}).length+"</b></button>"}).join("")}   /* five parallel zones, all visible at once (产品决定); a deliberate exception to the option capsule (t_15121e07 r2) */
function kitPage(){var h='<h2 class="cbdt" id="cbwt">'+t("kit.title")+"</h2>";
 if(new URLSearchParams(location.search).get("kitdoc")===KITDESIGNSPEC)return kitDesignPage();
 if(!KIT.d){kitLoad();return h+'<p class="cbfeed-s" role="status">'+t(KIT.err?"kit.err":"fd.loading")+"</p>"+(KIT.err?'<div class="cbfeed-more"><button type="button" class="cbb press" data-kitretry="1"><span>'+t("fd.retry")+"</span></button></div>":"")}
 var n=KIT.d.L.filter(kitSample).length;
 return h+'<p class="cbnote cbpn">'+t("kit.sub",{n:KIT.d.L.length,m:n})+'</p><label class="sxq kit-q">'+IC.find+'<input type="search" id="kitq" autocomplete="off" placeholder="'+imesc(t("kit.search"))+'" aria-label="'+imesc(t("kit.search"))+'" value="'+imesc(KIT.q)+'"></label>'+
  '<div class="kit-f kitvs"></div>'+(KIT.view==="names"?"":'<div class="kit-f kit-zones" id="kitzones" role="group" aria-label="'+imesc(t("kit.cat"))+'">'+kitZonesH()+'</div>')+'<div id="kitlist">'+kitListH()+"</div>"}
/* 小样例比预览区高就整体缩小到放得下（zoom 变了宽度会跟着重排，所以量三遍） */
/* 窗口大小变了要重缩：不再监听 window resize，改看列表容器自己的尺寸（ResizeObserver，只在 kitFit 里）；缺的底座参数见结构树「待底座」 */
var KITRO=null;
function kitFit(){var L=$("kitlist");if(L&&typeof ResizeObserver==="function"&&(!KITRO||KITRO.el!==L)){if(KITRO)KITRO.ro.disconnect();KITRO={el:L,ro:new ResizeObserver(function(){requestAnimationFrame(kitFit)})};KITRO.ro.observe(L)}
 [].forEach.call(document.querySelectorAll("#kitlist .kit-mini>.kit-sm"),function(s){s.style.zoom="";var H=s.parentNode.clientHeight,z=.62;
 for(var i=0;i<3;i++){var h=s.getBoundingClientRect().height;if(h<=H+.5)break;z=z*H/h*.99;s.style.zoom=z}})}
function kitListPaint(){var L=$("kitlist"),Z=$("kitzones");if(L&&KIT.d){L.innerHTML=kitListH();if(Z)Z.innerHTML=kitZonesH();glassUp();kitFit()}}
function kitRowH(p){var P=p.P,v=kitVal(p),sp=KIT.spec[p.id],lab=imesc(t(P.t)),id=imesc(p.id);
 if(P.color)return'<div class="li"><span class="sxt" id="kitl-'+id+'">'+lab+'<small class="kit-var">'+imesc(kitCss(p))+': <span id="kitv-'+id+'">'+imesc(v)+'</span></small></span><span class="kit-sw" role="group" aria-labelledby="kitl-'+id+'">'+P.color.map(function(c){return'<button type="button" class="press kit-sp" data-kitc="'+id+'" data-c="'+c+'" aria-pressed="'+(c===v)+'" aria-label="'+c+(c===sp?" "+imesc(t("kit.spec")):"")+'"><i class="thsw" style="background:'+c+'"></i></button>'}).join("")+"</span></div>";
 var pct=Math.max(0,Math.min(100,(sp-P.min)/(P.max-P.min)*100));
 return'<div class="li sxrng"><div class="rngh"><span id="kitl-'+id+'">'+lab+'<small class="kit-var">'+imesc(kitCss(p))+'</small></span><b class="rngv" id="kitv-'+id+'"></b></div><div class="rngw"><div class="rngt"><input type="range" data-kitp="'+id+'" min="'+P.min+'" max="'+P.max+'" step="'+P.step+'" value="'+v+'" aria-labelledby="kitl-'+id+'"><div class="rngd" aria-hidden="true"><i style="left:'+pct.toFixed(1)+'%"></i></div></div>'+
  '<button type="button" class="kit-sp press" data-kitrs="'+id+'" aria-label="'+imesc(t("kit.resetOne",{v:kitShow(p,sp)}))+'"><small>'+t("kit.spec")+"</small>"+imesc(kitShow(p,sp))+"</button></div></div>"}
function kitPresets(id){try{return(JSON.parse(localStorage.getItem("dq-kit-presets")||"{}")[id])||[]}catch(_){return[]}}
function kitPreH(id){var L=kitPresets(id);return L.length?'<div class="kit-f kit-sel">'+segm({id:"kitpre",aria:t("kit.mine"),opts:(KIT.pre==null?[{k:{},t:imesc(t("kit.mine")),on:true}]:[]).concat(L.map(function(x,i){return{k:{"data-kitpre":i},t:imesc(x.name),on:KIT.pre===i}}))})+(KIT.pre!=null?'<button type="button" class="glass cap txt press" data-kitpredel="1">'+t("kit.mineDel")+"</button>":"")+"</div>":""}
function kitDetH(e){var s=kitSample(e),ps=kitPs(),li=function(a){return"<ul>"+a.map(function(x){return"<li>"+imesc(x)+"</li>"}).join("")+"</ul>"};
 var h='<section class="glass sheet kitsh" role="dialog" aria-modal="true" aria-labelledby="kitdt"><header><b id="kitdt">'+imesc(kitName(e))+'</b><button class="glass round press" data-kitx="1" aria-label="'+imesc(t("cb.close"))+'">'+IC.x+"</button></header>";
   var nt='<p class="cbnote">'+imesc([e.name.en,e.name.zh,e.name.ja].filter(function(x,i,a){return a.indexOf(x)===i}).join(" · "))+' · <span class="kit-id">'+imesc(e.id)+"</span>"+(e.aliases&&e.aliases.length?"<br>"+imesc(t("kit.alias",{a:e.aliases.join(" / ")})):"")+"</p>";
 if(s){h+=kitStageH(e)+'<div class="kit-f kit-bgf">'+segm({id:"kitbg",aria:t("kit.bg"),opts:(s.bg?["photo","text","light","dark"]:["photo","dark"]).map(function(b){return{k:{"data-kitbg":b},t:t(s.bg||b!=="photo"?"kit.bg."+b:"kit.bg.plain"),on:KIT.bg===b}})})+"</div>"+'<div class="kit-body">'+nt+
   (ps.length?'<p class="cbnote">'+t("kit.hint")+'</p><div class="grp kit-grp" id="kitps">'+ps.map(kitRowH).join("")+'</div><div class="svbt kit-act"><button type="button" class="cbb press" data-kitreset="1">'+t("kit.reset")+'</button></div><div id="kitpre">'+kitPreH(e.id)+"</div>":"")+
   '<div class="grp kit-grp">'+'<div class="li">'+t("kit.dark")+'<button class="sw" role="switch" data-kitdk="1" aria-checked="'+KIT.dk+'" aria-label="'+imesc(t("kit.dark"))+'"></button></div><div class="li">'+t("kit.dis")+'<button class="sw" role="switch" data-kitdis="1" aria-checked="'+KIT.dis+'" aria-label="'+imesc(t("kit.dis"))+'"></button></div><div class="li" id="kithvr">'+t("kit.hv")+"</div>"+
   (s.txt?'<label class="li sxin"><span class="sxt">'+t("kit.text")+'</span><input type="text" id="kittx" autocomplete="off" value="'+imesc(KIT.txt!=null?KIT.txt:t(s.txt))+'"></label>':"")+"</div>"}
 if(!s)h+='<div class="kit-body">'+nt;
 h+='<section class="cbs"><h4>'+t("kit.rules")+'</h4><p id="kitrules">'+t(cfOn()?"fd.loading":"kit.rules.none")+"</p></section>";
 h+='<section class="cbs"><h4>'+t("kit.use")+"</h4><p>"+imesc(e.purpose)+"</p></section>";
 if(e.composedOf&&e.composedOf.length)h+='<section class="cbs"><h4>'+t(e.tier==="assembly"?"kit.parts":"kit.structure")+'</h4><div class="kit-compose">'+e.composedOf.map(function(id){return '<button type="button" class="glass cap txt press" data-kit="'+imesc(id)+'">'+imesc(kitName(kitGet(id)))+'</button>'}).join("")+'</div></section>';
 if(e.usedIn)h+='<section class="cbs"><h4>'+t("kit.usedIn")+'</h4><p>'+imesc(e.usedIn)+'</p></section>';
 if(e.fixed&&e.fixed.length)h+='<section class="cbs"><h4>'+t("kit.fixed")+"</h4>"+li(e.fixed)+"</section>";
 if(e.editable&&e.editable.length)h+='<section class="cbs"><h4>'+t("kit.editable")+"</h4>"+li(e.editable)+"</section>";
 if(e.usage)h+='<section class="cbs"><h4>'+t("kit.usage")+"</h4><pre>"+imesc(e.usage)+"</pre></section>";
 h+='<section class="cbs"><h4>'+t("kit.where")+"</h4><p>"+imesc(e.platforms.join(" · ")+(e.products.length?" | "+e.products.join(" · "):""))+"</p></section>";
 h+="</div>";
 if(s&&ps.length)h+='<div class="cbF" id="kitreceipt" role="status"></div><div class="svbt kit-act kit-foot"><button type="button" class="cbb press" data-kitsave="1">'+t("kit.save")+'</button><button type="button" class="cbb pri press" data-kitsend="1" id="kitsend" disabled>'+t("kit.send")+"</button></div>";
 return h+"</section>"}
/* 悬停：页面样式表里选择器带 :hover、去掉 :hover 后能套中样例里元素的规则，就是这个组件真实的悬停样子；
   把这些规则原样改挂到 .kit-hv 上画出来（不另写一份悬停样式）。套上后样例的样子真有变化才给开关，
   一条规则也没有、或套上和平时一样（如样例本来就是选中样子），就写「无悬停变化」 */
function kitHvRules(){var sm=$("kitsm"),out=[],props={};if(!sm)return{css:out,props:[]};
 var walk=function(L){[].forEach.call(L||[],function(r){var s=r.selectorText;
  if(s==null){if(!r.cssRules)return;if(r.media){if(!matchMedia(r.media.mediaText).matches)return}else if(r.conditionText!=null&&window.CSS&&CSS.supports&&!CSS.supports(r.conditionText))return;walk(r.cssRules);return}
  if(s.indexOf(":hover")<0)return;
  var hit=s.split(",").filter(function(x){if(x.indexOf(":hover")<0)return false;try{return!!sm.querySelector(x.replace(/:hover/g,"").replace(/::?(before|after|placeholder)\b/g,"")||"*")}catch(_){return false}});
  if(hit.length){out.push(hit.map(function(x){return x.replace(/:hover/g,".kit-hv")}).join(",")+"{"+r.style.cssText+"}");for(var i=0;i<r.style.length;i++)props[r.style[i]]=1}})};
 [].forEach.call(document.styleSheets,function(sh){try{walk(sh.cssRules)}catch(_){}});return{css:out,props:Object.keys(props)}}
function kitHvSnap(P){var sm=$("kitsm");return sm?[].map.call(sm.querySelectorAll("*"),function(e){return["","::before","::after"].map(function(ps){var c=getComputedStyle(e,ps||null);return P.map(function(k){return c.getPropertyValue(k)}).join("|")}).join("#")}).join("\n"):""}
function kitHvApply(){var st=$("kitst"),sm=$("kitsm"),old=$("kithvst");if(old)old.remove();if(!st||!sm)return;var on=KIT.hv&&KIT.hvr&&KIT.hvr.length;
 [].forEach.call(sm.querySelectorAll("*"),function(e){e.classList.toggle("kit-hv",!!on)});
 if(on){var y=document.createElement("style");y.id="kithvst";y.textContent=KIT.hvr.join("\n");st.appendChild(y)}}
function kitHvFill(){var r=$("kithvr"),R=kitHvRules(),hv=KIT.hv;KIT.hvr=R.css;
 if(R.css.length){var z=document.createElement("style");z.textContent="#kitsm *,#kitsm *::before,#kitsm *::after{transition:none!important;animation:none!important}";document.head.appendChild(z);   /* 量的时候不走过渡，读到的是最终样子 */
  var a=kitHvSnap(R.props);KIT.hv=true;kitHvApply();var b=kitHvSnap(R.props);KIT.hv=false;kitHvApply();getComputedStyle($("kitsm")).color;z.remove();KIT.hv=hv;if(a===b)KIT.hvr=[]}
 if(r)r.innerHTML=imesc(t("kit.hv"))+(KIT.hvr.length?'<button class="sw" role="switch" data-kithv="1" aria-checked="'+!!KIT.hv+'" aria-label="'+imesc(t("kit.hv"))+'"></button>':"<small>"+imesc(t("kit.hvNone"))+"</small>");kitHvApply()}
function kitMount(){var st=$("kitst");if(!st)return;if(window.dqGlassMaterial)dqGlassMaterial(st,5);kitSpecs();kitApply();var ps=$("kitps");if(ps)ps.innerHTML=kitPs().map(kitRowH).join("");kitSync();kitHvFill();glassUp()}
function kitRestage(){var st=$("kitst"),e=kitGet(KIT.cur);if(!st||!e)return;var d=document.createElement("div");d.innerHTML=kitStageH(e);st.replaceWith(d.firstChild);kitMount()}
function kitOpen(id){var e=kitGet(id);if(!e)return;var s=kitSample(e);KIT.cur=id;KIT.v={};KIT.spec={};KIT.dk=false;KIT.dis=false;KIT.hv=false;KIT.txt=null;KIT.pre=null;KIT.bg="photo";
 layer("kitd",kitDetH(e));kitMount();kitRulesFill(e);var x=document.querySelector("#kitd [data-kitx]");if(x)x.focus({preventScroll:true})}
function kitClose(){unlayer("kitd");var b=KIT.cur&&document.querySelector('[data-kit="'+KIT.cur+'"]');KIT.cur=null;if(b)b.focus({preventScroll:true})}
function kitSend(b){var changes=kitChanged().map(function(p){return{id:p.id,variable:kitCss(p),label:t(p.k==="glass"?"kit.glassLabel":p.P.t),before:kitChangeValue(p,KIT.spec[p.id]),after:kitChangeValue(p,KIT.v[p.id])}});
 if(!changes.length||$("kitapply"))return;
 var proposal={component:KIT.cur,changes:changes},d=document.createElement("dialog");
 d.id="kitapply";d.className="sheetwrap";d.setAttribute("role","alertdialog");d.setAttribute("aria-labelledby","kitapplytitle");
 d.innerHTML='<section class="glass alert"><b id="kitapplytitle">'+t("kit.sendConfirm")+'</b><p>'+changes.map(function(x){return imesc(proposal.component+" · "+x.label+" "+x.before+"→"+x.after)}).join("<br>")+'</p><div><button type="button" class="press" autofocus>'+t("common.cancel")+'</button><button type="button" class="cbb pri press">'+t("kit.sendPM")+'</button></div></section>';
 var buttons=d.querySelectorAll("button");buttons[0].onclick=function(){d.close()};buttons[1].onclick=function(){d.close();
  if(!cfOn()){toast(t("kit.nopm"));return}
  var receipt=$("kitreceipt");receipt.replaceChildren();b.dataset.pending="1";b.disabled=true;
  cfReq("POST","/api/collab/kit/apply",proposal).then(function(r){if(!receipt.isConnected)return;
   var id=r.j.id;receipt.innerHTML='<div class="glass cbF1"><span>'+t(r.st===201?"kit.sent":"kit.already")+' ·</span><div class="cbFb"><button type="button" class="press">'+imesc(id)+'</button></div></div>';
   receipt.querySelector("button").onclick=function(){cfReq("GET","/api/collab/tickets/"+encodeURIComponent(id)).then(function(r){
    if(!receipt.isConnected)return;cfMerge(r.j);cbPageGo("board");cbOpen(id)
   },function(e){if(receipt.isConnected)toast(errText(e))})};glassUp()
  },function(e){toast(errText(e))}).finally(function(){delete b.dataset.pending;if(b.isConnected)kitSync()})};
 d.addEventListener("close",function(){d.remove();if(b.isConnected&&!b.disabled)b.focus({preventScroll:true})},{once:true});
 $("ov").appendChild(d);d.showModal();glassUp()}
function kitSave(){var L=kitChanged();if(!L.length){toast(t("kit.nochange"));return}var all={};try{all=JSON.parse(localStorage.getItem("dq-kit-presets")||"{}")}catch(_){}
 var A=all[KIT.cur]||(all[KIT.cur]=[]),v={};L.forEach(function(p){v[p.id]=KIT.v[p.id]});A.push({name:t("kit.mineN",{n:A.length+1}),at:Date.now(),v:v});try{localStorage.setItem("dq-kit-presets",JSON.stringify(all))}catch(_){}
 KIT.pre=A.length-1;var P=$("kitpre");if(P)P.innerHTML=kitPreH(KIT.cur);toast(t("kit.saved"))}
/* ---- 接进页面胶囊 ---- */
/* 素材库是全局页面（设计规范 §0 第 7 条）：入口在侧栏项目列表下、项目菜单和原生项目菜单里，和项目并列，不在项目的页面胶囊里 */
CBGLOB.push({k:"kit",name:function(){return t("kit.title")},ic:IC.albums,sf:"square.grid.3x3"});
var kit0read=cbPageRead;cbPageRead=function(){return new URLSearchParams(location.search).get("cbpage")==="kit"?"kit":kit0read()};
if(cbPageRead()==="kit")CB.page="kit";
var kit0go=cbPageGo;cbPageGo=function(page){if(page==="kit")kitLoad();if(page!=="kit"&&$("kitd"))kitClose();return kit0go.apply(this,arguments)};
var kit0board=cbBoard;cbBoard=function(){if(CB.page==="kit")return'<section class="cbpage" id="cbPageContent">'+kitPage()+"</section>";return kit0board.apply(this,arguments)};
var kit0paint=cbPaint;cbPaint=function(){var q=document.activeElement&&document.activeElement.id==="kitq",r=kit0paint.apply(this,arguments);if(CB.page==="kit"){kitLinkBody($("kitdoc"));glassUp();kitFit();if(q){var i=$("kitq");if(i){i.focus({preventScroll:true});try{i.setSelectionRange(i.value.length,i.value.length)}catch(_){}}}}return r};
/*@@seg:k2*/
addEventListener("input",function(e){var el=e.target,d=el.dataset||{};
 if(el.id==="kitq"){KIT.q=el.value;kitListPaint();return}
 if(el.id==="kittx"){KIT.txt=el.value;var sm=$("kitsm"),en=kitGet(KIT.cur),s=en&&kitSample(en);if(sm&&s){sm.innerHTML=s.h({txt:KIT.txt,dis:KIT.dis});kitApply();kitHvApply();glassUp()}return}
 if(d.kitp){var p=kitPs().filter(function(x){return x.id===d.kitp})[0];if(!p)return;KIT.v[p.id]=+el.value;KIT.pre=null;if(p.P.master)kitMaster();else kitApply();kitSync()}},true);
addEventListener("keydown",function(e){if(e.key==="Escape"&&$("kitd")&&!$("kitapply")&&!e.cancelBubble){e.preventDefault();e.stopPropagation();kitClose()}},true);
addEventListener("click",function(e){var tg=e.target;if(!tg.closest)return;if(tg.id==="kitd"){kitClose();return}var b=tg.closest("button");if(!b)return;var d=b.dataset||{},stop=function(){e.preventDefault();e.stopPropagation()};
 if(d.kit&&!b.closest("#kitst")){stop();kitOpen(d.kit)}
 else if(d.kitzone){stop();KIT.zone=d.kitzone;if(KIT.q){KIT.q="";var q0=$("kitq");if(q0)q0.value=""}kitListPaint()}
 else if(d.kitjump){stop();var hd=$("kit-zh-"+d.kitjump);if(hd){hd.scrollIntoView({block:"start",behavior:matchMedia("(prefers-reduced-motion:reduce)").matches?"auto":"smooth"});hd.focus({preventScroll:true})}}
 else if(d.kitview){if(b.dataset.segm!=null&&!SEGM.fire)return;stop();KIT.view=d.kitview;kitRepaint()}
 else if(d.kitretry){stop();kitLoad();kitRepaint()}
 else if(!b.closest("#kitd"))return;
 else if(d.kitx){stop();kitClose()}
 else if(d.kitbg){if(b.dataset.segm!=null&&!SEGM.fire)return;   /* the menu button carries the chosen value after a pick; a real press on it opens the menu again (segm), only the pick itself changes the background */
  stop();KIT.bg=d.kitbg;if(d.kitbg==="dark")KIT.dk=true;else if(d.kitbg==="light")KIT.dk=false;[].forEach.call(document.querySelectorAll("#kitd [data-kitbg]"),function(x){x.setAttribute("aria-pressed",String(x.dataset.kitbg===KIT.bg))});var k=document.querySelector("#kitd [data-kitdk]");if(k)k.setAttribute("aria-checked",String(KIT.dk));kitRestage()}
 else if(d.kitdk){stop();KIT.dk=!KIT.dk;b.setAttribute("aria-checked",String(KIT.dk));kitRestage()}
 else if(d.kitdis){stop();KIT.dis=!KIT.dis;b.setAttribute("aria-checked",String(KIT.dis));kitRestage()}
 else if(d.kithv){stop();KIT.hv=!KIT.hv;b.setAttribute("aria-checked",String(KIT.hv));kitHvApply()}
 else if(d.kitsw){stop();b.setAttribute("aria-checked",String(b.getAttribute("aria-checked")!=="true"))}
 else if(d.kitnav!=null){stop();var nav=b.closest('.dz-NavigationStack'),child=d.kitnav==='1';nav.querySelectorAll('[data-kit-nav-page]').forEach(function(p,i){p.hidden=child?i===0:i!==0});nav.querySelector('button[data-kitnav="'+(child?0:1)+'"]').focus()}
 else if(d.kitpick!=null){stop();var group=b.closest('[data-kit-group]');group.querySelectorAll('[data-kitpick]').forEach(function(item){item.setAttribute('aria-selected',String(item===b))});group.querySelectorAll('[data-kit-panel]').forEach(function(item,i){item.hidden=i!==+d.kitpick});}
 else if(d.kitfold!=null){stop();var show=b.getAttribute('aria-expanded')!=='true';b.setAttribute('aria-expanded',String(show));b.nextElementSibling.hidden=!show}
 else if(d.kitpr){stop();b.setAttribute("aria-pressed",String(b.getAttribute("aria-pressed")!=="true"))}
 else if(d.kitrs){stop();var p0=kitPs().filter(function(x){return x.id===d.kitrs})[0];if(!p0)return;if(p0.P.master){delete KIT.v[p0.id];kitPs().forEach(function(x){if(x.P.g)delete KIT.v[x.id]})}else if(p0.P.g)KIT.v[p0.id]=KIT.spec[p0.id];else delete KIT.v[p0.id];KIT.pre=null;kitRestage()}
 else if(d.kitc){stop();KIT.v[d.kitc]=d.c;KIT.pre=null;kitApply();kitSync()}
 else if(d.kitreset){stop();KIT.v={};KIT.pre=null;kitRestage();var P1=$("kitpre");if(P1)P1.innerHTML=kitPreH(KIT.cur);toast(t("kit.resetDone"))}
 else if(d.kitpre){stop();var x1=kitPresets(KIT.cur)[+d.kitpre];if(!x1)return;KIT.v={};Object.keys(x1.v).forEach(function(k){KIT.v[k]=x1.v[k]});KIT.pre=+d.kitpre;kitRestage();var P2=$("kitpre");if(P2)P2.innerHTML=kitPreH(KIT.cur)}
 else if(d.kitpredel){stop();var all={};try{all=JSON.parse(localStorage.getItem("dq-kit-presets")||"{}")}catch(_){}if(all[KIT.cur]&&KIT.pre!=null){all[KIT.cur].splice(KIT.pre,1);try{localStorage.setItem("dq-kit-presets",JSON.stringify(all))}catch(_){}}KIT.pre=null;var P3=$("kitpre");if(P3)P3.innerHTML=kitPreH(KIT.cur)}
 else if(d.kitsave){stop();kitSave()}
 else if(d.kitsend){stop();kitSend(b)}
 else if(b.closest("#kitst")){stop()}},true);
KITS["token.reading-surface"]={bg:1,txt:KITS["ui.sheet"].txt,h:KITS["ui.sheet"].h,p:KITS["ui.sheet"].p};
/*}KITJS*/
