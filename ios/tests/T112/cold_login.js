// Actual frontend functions and native JS, deterministic clock; no account/network.
import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../../../',import.meta.url));
const front=fs.readFileSync(root+'/frontend/nweb.tpl.html','utf8');
const push=fs.readFileSync(root+'/ios/Packages/DigitaqShellKit/Sources/DigitaqShellKit/PushOpen.swift','utf8');
const host=fs.readFileSync(root+'/ios/DigitaqDev/WebViewController.swift','utf8');
const read=front.slice(front.indexOf('function cbDlRead('),front.indexOf('function cbDlConv('));
const consume=front.slice(front.indexOf('function cbDlTry('),front.indexOf('function cbDlBoard('));
const route=front.slice(front.indexOf('var cb0route='),front.indexOf('/* ================= b91'));
let native=push.match(/let js = """\n([\s\S]*?)\n\s*"""/)[1];
native=native.replaceAll('\\(initialDocument ? "true" : "false")','true').replaceAll('\\(json)',JSON.stringify(['/chat/list?collab=card&card=C-test&ticket=T-test']));
const injected=(push.match(/public static let initialRouteScript = """\n([\s\S]*?)\n\s*"""/)||[])[1]||'';
for(const delay of [-1,0,46000,120000]){
 const c=vm.createContext({URL,URLSearchParams,now:0,logged:false,calls:0,opened:0,visible:'home',timers:[],location:{origin:'https://fixture.invalid',pathname:'/chat/list',search:'?collab=card&card=C-test&ticket=T-test',hash:''},CB:{},CH:{cur:'pm'},S:{g:3},CFG:{routing:'path'}});
 vm.runInContext(`window=globalThis;Date.now=()=>now;history={state:null,replaceState(s,t,p){const u=new URL(p,location.origin);location.pathname=u.pathname;location.search=u.search;location.hash=u.hash},pushState(s,t,p){this.replaceState(s,t,p)}};function meU(){return logged?{}:null}function cbDlReady(){return true}function cbDlConv(){return 'pm'}function $(id){return true}function clearTimeout(){}function setTimeout(f){timers.push(f);return timers.length}function rapply(){}function rread(){}function draw(){}function rsync(){}function cbMulti(){return false}function cbClose(){}function cbDlCard(o){opened++;visible=o.card}function cbDlBoard(){opened++;visible='board'};CB.k='pm';`,c);
 // The host must install the takeover only for the initial notification document.
 if(injected)assert.match(host,/initialOpenID != nil[\s\S]*?PushOpen.initialRouteScript/);
 vm.runInContext('window.__nwebPushInitialPath=location.pathname+location.search+location.hash',c);
 vm.runInContext(injected,c);
 c.logged=delay<0;
 vm.runInContext(read+consume+route,c);
 vm.runInContext(`const realRoute=NWEB_PUSH_ROUTE;NWEB_PUSH_ROUTE=function(p){calls++;return realRoute(p)};cbDlTry()`,c);
 if(delay>=0)assert.equal(vm.runInContext(native,c),'auth');
 c.now=delay;vm.runInContext('cbDlTry()',c);
 assert.equal(c.calls,0);assert.equal(c.opened,0);
 c.logged=true;
 assert.equal(vm.runInContext(native,c),'accepted');
 vm.runInContext('for(let n=0;n<20&&timers.length;n++){timers.shift()()}',c);
 assert.equal(c.visible,'C-test',`login after ${delay}: lost target`);
 assert.equal(c.opened,1,`login after ${delay}: duplicate consumption`);
 assert.equal(c.calls,1,`login after ${delay}: not genuinely routed`);
 console.log(JSON.stringify({delay,nativeResult:'accepted',routeCalls:c.calls,opened:c.opened,visible:c.visible}));
}
