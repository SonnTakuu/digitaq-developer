import test from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily, uploadChatFile, say } from './fixtures/host.mjs';

// Deliberately header-only bytes: these tests cover byte limits and ACL, not decoding.
function video(size, mov = false) {
 const bytes=Buffer.alloc(size); bytes.writeUInt32BE(24); bytes.write('ftyp',4); bytes.write(mov?'qt  ':'isom',8); return bytes;
}
test('video limit is decimal 100 MB, including the boundary; images keep their limit',async()=>{
 const f=await hostFamily();
 try {
  const home=(await f.owner.req('GET','/api/collab')).body.homeConvUid;
  const config=(await f.owner.req('GET','/api/config')).body;
  assert.equal(config.chat.maxVideoBytes,100_000_000);
  for(const [size,mov] of [[99_999_999,false],[100_000_000,true]]) {
   const r=await uploadChatFile(f.owner,home,video(size,mov),{kind:'file',type:mov?'video/quicktime':'video/mp4',name:mov?'boundary.mov':'boundary.mp4'});
   assert.equal(r.status,201,JSON.stringify(r.body));
  }
  const over=await uploadChatFile(f.owner,home,video(100_000_001),{kind:'file',type:'video/mp4',name:'too-large.mp4'});
  assert.equal(over.status,413); assert.match(over.body.message||over.body.error?.message||JSON.stringify(over.body),/100 MB/);
  const image=await uploadChatFile(f.owner,home,Buffer.concat([Buffer.from(f.png),Buffer.alloc(config.chat.maxUploadBytes+1)]));
  assert.equal(image.status,413);
 }finally{f.close()}
});

test('PM and Supervisor video messages reach their own inbox with the original bytes',async()=>{
 const f=await hostFamily();
 try {
  const boot=(await f.owner.req('GET','/api/collab')).body;
  for(const [role,cid] of [['pm',boot.homeConvUid],['supervisor',boot.supervisorConvUid]]) {
   const bytes=video(2048,role==='supervisor');
   const up=await uploadChatFile(f.owner,cid,bytes,{kind:'file',name:'clip.mov',type:'video/quicktime'});
   assert.equal(up.status,201);
   assert.equal((await say(f.owner,cid,'',{kind:'file',fileId:up.body.file.id})).status,201);
   const items=(await f.pm('GET',`/inbox?conv=${role}`)).body.items;
   assert.equal(items.length,1);
   assert.equal(items[0].say.files[0].kind,'file');
   const got=await f.app.request(`/api/collab/pm/inbox/${items[0].seq}/files/0`,{headers:{authorization:`Bearer ${f.token}`}});
   assert.equal(got.status,200);assert.deepEqual(Buffer.from(await got.arrayBuffer()),bytes);
   assert.equal((await f.member.req('GET',up.body.file.url)).status,404);
  }
 }finally{f.close()}
});

test('video file messages preserve the original and existing owner/PM permissions',async()=>{
 const f=await hostFamily();
 try {
  const home=(await f.owner.req('GET','/api/collab')).body.homeConvUid;
  const bytes=video(1024,true);
  const up=await uploadChatFile(f.owner,home,bytes,{kind:'file',name:'fixture.mov',type:'video/quicktime'});
  assert.equal(up.status,201);
  const file=up.body.file;
  assert.equal((await f.member.req('GET',file.url)).status,404);
  assert.equal((await say(f.owner,home,'',{kind:'file',fileId:file.id})).status,201);
  const owner=await f.owner.req('GET',file.url);
  assert.equal(owner.status,200);assert.deepEqual(owner.bytes,bytes);
  assert.equal((await f.member.req('GET',file.url)).status,404);
  const item=(await f.pm('GET','/inbox')).body.items.find(x=>x.kind==='say');
  assert.equal(item.say.files[0].type,'video/quicktime');
  const path=`/api/collab/pm/inbox/${item.seq}/files/0`;
  assert.equal((await f.app.request(path)).status,401);
  const got=await f.app.request(path,{headers:{authorization:`Bearer ${f.token}`}});
  assert.equal(got.status,200);assert.deepEqual(Buffer.from(await got.arrayBuffer()),bytes);
 }finally{f.close()}
});
