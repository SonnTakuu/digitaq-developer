// Run: node ios/tests/T245/location-contract.mjs (from the isolated worktree).
// Current host capability is OFF. For enabled behavior, use the original web demo's
// actual dll/dllView contract in memory, not a newly enabled Developer route.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import vm from 'node:vm';
import { hostFamily } from '../../../modules/board/tests/fixtures/host.mjs';
const exec = promisify(execFile), root = mkdtempSync(join(tmpdir(), 'watch-location-'));
const family = await hostFamily(), exe = join(root, 'contract');
let mode = 'current'; const observed = [];
const user = { id:'synthetic-a', username:'synthetic-a' };
const peer = { id:'synthetic-b', username:'synthetic-b' };
const fixture = { sh: { 'fixture-a': { peer: { id:'peer', user:peer, lat:0.011, lng:-0.01 } }, 'fixture-b':{} } };
const ctx = vm.createContext({ DLL:fixture, meU:()=>user, dllSeed(){}, dllTick(){}, dllSys(){}, setTimeout, aerr:(status,code)=>({status,code}) });
const web = readFileSync('frontend/nweb.tpl.html','utf8');
vm.runInContext(web.slice(web.indexOf('function dllView('), web.indexOf('/* 演示：每 3 秒假成员')),ctx);
const server = createServer(async (req,res)=>{
  try {
    observed.push([req.method,req.url]); let out;
    if (mode==='current') { assert.equal(req.url,'/api/config'); out=(await family.owner.req('GET','/api/config')).body; }
    else if(req.url==='/api/config') out={chat:{liveLocation:true,liveLocationMap:mode==='map-off'?null:{}}};
    else if(req.url==='/api/chat/conversations/fixture-a') out={conversation:{id: mode==='mismatch'?'fixture-b':'fixture-a',type:mode==='agent'?'agent':'group',virtual:mode==='virtual',can:{send:mode!=='read-only'}}};
    else {
      assert.equal(mode,'enabled');assert.equal(req.url,'/api/chat/conversations/fixture-a/live-location'+(['PUT','DELETE'].includes(req.method)?'/me':''));
      let text=''; for await(const chunk of req) text+=chunk;
      out=await ctx.dll(req.method,'fixture-a',text?JSON.parse(text):undefined);
      if(req.method==='GET') { // Payload faults must not disclose another thread or locked coordinates.
        out.items.push({...out.items[0],id:'foreign',conversationId:'fixture-b',location:{latitude:1,longitude:1}});
        if(out.locked) out.items[0].location={latitude:2,longitude:2};
      }
    }
    res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(out));
  }catch(err){res.writeHead(500);res.end();console.error(err.message);}
});
try {
  const cfg=await family.owner.req('GET','/api/config'); assert.equal(cfg.body.chat.liveLocation,false);assert.equal(cfg.body.chat.liveLocationMap,null);
  const home=await family.owner.req('GET','/api/collab/watch');assert.equal(home.status,200);assert.ok(home.body.conv);
  const detail=await family.owner.req('GET','/api/chat/conversations/'+home.body.conv);assert.equal(detail.status,200);console.log('Authenticated isolated host: capability off, map absent; home type:',detail.body.conversation.type);
  await exec('swiftc',['ios/tests/T245/LocationContract.swift','ios/DigitaqDevWatch/WatchThreadLocation.swift','-o',exe]);
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
  for(mode of ['current','agent','virtual','read-only','map-off','mismatch','enabled']) {
    observed.length=0;
    const {stdout}=await exec(exe,[`http://127.0.0.1:${server.address().port}`,mode]);
    if(mode!=='enabled') assert.equal(observed.filter(([,url])=>url.includes('live-location')).length,0);
    else { assert.deepEqual(observed.filter(([,u])=>u.includes('live-location')).map(([m])=>m),['GET','POST','GET','PUT','GET','DELETE','GET']);assert.equal(fixture.sh['fixture-a'][user.id],undefined);assert.deepEqual(fixture.sh['fixture-b'],{}); }
    process.stdout.write(stdout);
  }
} finally { server.close(); family.close();rmSync(root,{recursive:true,force:true}); }
