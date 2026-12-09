import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hostFamily,say,sendVoice} from './fixtures/host.mjs';
import {watchNoticeScenario} from './fixtures/watch-notice.mjs';
import {toApns} from '../../../server/delivery/apns.mjs';
test('watch notice references preserve chat and audio ownership; only a formal answer settles the card',async t=>{
 const f=await hostFamily(); t.after(()=>f.close());
 const {first,original,card}=await watchNoticeScenario(f);
 assert.notEqual(first.conversationId,original.conversationId);
 const exact=()=>f.owner.req('GET',`/api/collab/watch/cards/${card.id}`);
 const read=(await exact()).body;
 assert.equal(read.conv,first.conversationId); // card-bound recordings belong to the project, not to the originating chat.
 assert.deepEqual(read.sources,[{conv:original.conversationId,id:original.id,seq:original.seq}]);
 assert.equal(read.state,'pending');
 const payload=toApns({native:{watchMessage:{conv:first.conversationId,id:first.id,seq:first.seq}}}).payload;
 assert.equal(payload.watchMessage.id,first.id);
 const audio=new Uint8Array(4000).fill(7);audio.set([26,69,223,163]);audio.set([119,101,98,109],20);
 for(const source of [first,original]) {
   const conv=source.conversationId, extra=()=>({clientId:f.op(),replyTo:source.id});
   const expected=[];
   for(const text of ['键入文字','听写后校正的文字']) expected.push((await say(f.owner,conv,text,extra())).body.message);
   expected.push((await sendVoice(f.owner,conv,{bytes:audio,extra:extra()})).body.message);
   const {items}=(await f.owner.req('GET',`/api/chat/conversations/${conv}/messages?after=${source.seq-1}`)).body;
   assert.equal(items[0].id,source.id);
   for(const m of expected){ const row=items.find(x=>x.id===m.id);assert.equal(row.conversationId,conv);assert.equal(row.replyTo.id,source.id);assert.equal(row.text,m.text); }
   assert.deepEqual((await f.owner.req('GET',items.at(-1).voice.url)).bytes,Buffer.from(audio));
   assert.equal((await f.pm('GET',`/cards/${card.id}`)).body.card.state,'pending');
 }
 assert.equal((await f.owner.req('POST',`/api/collab/cards/${card.id}/reply`,{json:{clientId:f.op(),rev:card.rev,ok:true}})).status,200);
 assert.equal((await f.pm('GET',`/cards/${card.id}`)).body.card.state,'answered');
 f.db.prepare('INSERT INTO nweb_chat_hidden(user_id,msg_id) SELECT ?,id FROM nweb_chat_msg WHERE uid=?').run(f.users.owner.id,original.id);
 assert.deepEqual((await exact()).body.sources,[]);
});
