// Run from repository root: node modules/board/tests/t232/real-ui.mjs
// Existing deps, ffmpeg + ffprobe, kit-staging WebKit Python. No services survive exit.
import {pathToFileURL} from 'node:url';
import {serve} from '@hono/node-server';
import {createHash} from 'node:crypto';
import {spawn,execFileSync} from 'node:child_process';
import {mkdirSync,existsSync,readFileSync,writeFileSync,createReadStream,createWriteStream,mkdtempSync,rmSync} from 'node:fs';
import {pipeline} from 'node:stream/promises';
import {resolve,join,basename,extname} from 'node:path';
import assert from 'node:assert/strict';
const src=process.cwd(), project=resolve(src,'..'), out=join(project,'evidence/T232');
assert.equal(basename(project),'T232'); mkdirSync(out,{recursive:true});
const temp=mkdtempSync(join(project,'ui-run-'));process.env.TMPDIR=temp;
const compare=process.env.T232_COMPARE||'';
assert.ok(['','before','after'].includes(compare));
const tree=compare==='before'?resolve(process.env.T232_BASELINE):src;
const web=join(tree,'frontend/out/web-developer');
const {hostFamily}=await import(pathToFileURL(join(tree,'modules/board/tests/fixtures/host.mjs')));
const wires=[],seen=[];
const mutation=(method,path)=>path.startsWith('/api/')&&!['GET','HEAD','OPTIONS'].includes(method);
// Inspect HTTP/1 bytes before Node parses them. Keep lengths only, never headers/cookies or bodies.
function meter(socket){let prefix=Buffer.alloc(0),left=0,row;
 socket.prependListener('data',chunk=>{while(chunk.length){
  if(left){const n=Math.min(left,chunk.length);if(row)row.bodyBytes+=n; left-=n;chunk=chunk.subarray(n);continue}
  const buf=prefix.length?Buffer.concat([prefix,chunk]):chunk,end=buf.indexOf('\r\n\r\n');
  if(end<0){assert.ok(buf.length<65536);prefix=buf;break}
  const header=buf.toString('latin1',0,end),[method,target]=header.split('\r\n',1)[0].split(' ');
  assert.ok(!/^transfer-encoding:/im.test(header),'unsupported wire framing');
  left=Number(/^content-length:\s*(\d+)/im.exec(header)?.[1]||0);
  const path=new URL(target,'http://localhost').pathname;row=null;
  if(mutation(method,path)){row={method,path,headerBytes:end+4,bodyBytes:0,declaredBodyBytes:left};wires.push(row)}
  chunk=buf.subarray(end+4);prefix=Buffer.alloc(0);
 }});
}
function verifyWire(){assert.deepEqual(wires.map(r=>r.method+' '+r.path).sort(),seen.sort());
 for(const r of wires){assert.equal(r.bodyBytes,r.declaredBodyBytes);r.totalBytes=r.headerBytes+r.bodyBytes;assert.ok(r.totalBytes<100_000_000)}
 writeFileSync(join(out,compare?`upload-${compare}-requests.json`:'http-request-sizes.json'),JSON.stringify(wires,null,2));}

const hash=async p=>{const h=createHash('sha256'); for await(const b of createReadStream(p))h.update(b); return h.digest('hex')};
const events=[],meta=[],uploads=new Map();let cutPart=false,cutReceipt=false,server,f;
try{
 for(const [name,duration,options] of [['normal.mp4','3',[]],['large.mp4','12',['-b:v','80M','-minrate','80M','-maxrate','80M','-bufsize','8M','-x264-params','nal-hrd=cbr']],['image.png','1',['-frames:v','1']]]){
  const p=join(temp,name),video=name.endsWith('.mp4');
  execFileSync('ffmpeg',['-nostdin','-v','error','-f','lavfi','-i','testsrc2=size=640x360:rate=24','-t',duration,...(video?['-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p']:[]),...options,p]);
  const probe=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','format=size,duration:stream=codec_name,width,height','-of','json',p]));
  if(name==='large.mp4')assert.ok(+probe.format.size>100_000_000);
  execFileSync('ffmpeg',['-nostdin','-v','error','-xerror','-i',p,'-f','null','-']);
  meta.push({name,probe,sha256:await hash(p)});
 }
 f=await hostFamily();const cid=(await f.owner.req('GET','/api/collab')).body.homeConvUid;
 const documentSHA=await hash(join(web,'index.html'));
 server=serve({port:0,hostname:'127.0.0.1',fetch:async(req,env)=>{
  const path=new URL(req.url).pathname;
  if(mutation(req.method,path))seen.push(req.method+' '+path);
  if(!path.startsWith('/api/')){
   const file=resolve(web,'.'+decodeURIComponent(path));assert.ok(file===web||file.startsWith(web+'/'));
   const asset=extname(file)?file:join(web,'index.html'); if(!existsSync(asset))return new Response(null,{status:404});
   return new Response(readFileSync(asset),{headers:{'content-type':({'.html':'text/html; charset=utf-8','.js':'application/javascript','.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.css':'text/css'})[extname(asset)]||'application/octet-stream'}});
  }
  const match=path.match(/\/video-uploads\/([^/]+)(.*)$/);let name;
  if(match){if(!match[2])uploads.set(match[1],(await req.clone().json()).name); name=uploads.get(match[1]);
   if(!compare&&name==='large.mp4'&&match[2]==='/parts/1'&&!cutPart){await req.arrayBuffer();cutPart=true;events.push({name,step:'socket cut before part 1'});env.outgoing.destroy();return new Response(null)} }
  const r=await f.app.fetch(req);if(match){events.push({name,step:match[2]||'init',status:r.status,...(!match[2]?{received:(await r.clone().json()).received}:{})})}
  if(path.endsWith('/messages')&&req.method==='POST'){const msg=(await r.clone().json()).message;events.push({step:'post',status:r.status,id:msg?.id,text:msg?.text});
   if(msg?.attachments?.some(x=>x.name==='normal.mp4'||x.filename==='normal.mp4')&&!cutReceipt){cutReceipt=true;events.push({step:'socket cut after message commit',id:msg.id});env.outgoing.destroy()}}
  return r;
 }});server.on('connection',meter);await new Promise(ok=>server.once('listening',ok));const url=`http://127.0.0.1:${server.address().port}`;
 f.config.publicOrigin=url;f.reopen();
 const child=spawn(process.env.WEBKIT_PYTHON||'~/DigitaqAgent/kit-staging/.venv/bin/python',['-B',join(import.meta.dirname,compare?'upload-comparison.py':'webkit.py')],{stdio:['pipe','inherit','inherit']});
 child.stdin.end(JSON.stringify({url,cid,cookie:f.owner.cookie,temp,out,documentSHA,compare,large:meta.find(x=>x.name==='large.mp4')}));
 const code=await new Promise((ok,no)=>{child.once('error',no);child.once('exit',ok)});assert.equal(code,0);
 verifyWire();
 if(compare){console.log('Captured',compare,'; measured',wires.length,'mutations')}else{
 const receipts=(await f.pm('GET','/inbox?conv=pm')).body.items.filter(x=>x.kind==='say');
 const history=(await f.owner.req('GET',`/api/chat/conversations/${cid}/messages`)).body.items;
 const checks=[];for(const r of receipts){const msg=history.find(m=>m.id===r.say.msgUid);assert.ok(msg); const originals=[];
  for(const [i,a] of (r.say.files||[]).entries()){const got=await f.app.request(`/api/collab/pm/inbox/${r.seq}/files/${i}`,{headers:{authorization:`Bearer ${f.token}`}});assert.equal(got.status,200);
   const m=meta.find(m=>m.name===a.name);assert.ok(m);const dst=join(out,'pm-original-'+a.name);await pipeline(got.body,createWriteStream(dst));const sha=await hash(dst);assert.equal(sha,m.sha256);originals.push({name:a.name,sha256:sha,path:dst});}
  const row={receipt:r,message:msg,originals};checks.push(row);for(const o of originals.filter(x=>x.name.endsWith('.mp4')))writeFileSync(join(out,o.name+'.receipt.json'),JSON.stringify(row,null,2));}
 assert.deepEqual(checks.map(x=>[x.receipt.say.text||'',x.originals.map(o=>o.name)]),[['T232 text',[]],['',['image.png']],['T232 mixed',['image.png']],['',['normal.mp4']],['',['large.mp4']]]);
 assert.ok(cutPart&&cutReceipt);assert.ok(events.some(e=>e.name==='large.mp4'&&e.step==='init'&&e.received?.includes(0)));assert.equal(events.filter(e=>e.name==='large.mp4'&&e.step==='/parts/0').length,1);assert.equal(events.filter(e=>e.step==='post').length,5);
 writeFileSync(join(out,'real-ui.json'),JSON.stringify({web,documentSHA,meta,checks,events},null,2));console.log('Verified',checks.length,'PM receipts;',wires.length,'measured requests, max',Math.max(...wires.map(r=>r.totalBytes)),'bytes');}
}finally{if(!compare)writeFileSync(join(out,'transport.json'),JSON.stringify(events,null,2));if(server){server.closeAllConnections();server.close()}if(f)f.close();rmSync(temp,{recursive:true,force:true})}
