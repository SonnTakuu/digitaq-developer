import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily, say } from './fixtures/host.mjs';
import { poolFamily } from './fixtures/idea-pool.mjs';

test('watch project context requires exact visible source, exposes a real restatement, never confirms by reading', async t => {
  const f = await hostFamily(); t.after(f.close);
  const { homeConvUid: conv, supervisorConvUid: other } = (await f.owner.req('GET','/api/collab')).body;
  const stale = (await f.pm('POST','/say',{opId:f.op(),text:'Restatement',restate:true})).body.line.msgUid;
  const { line } = (await f.pm('POST','/say',{ opId:f.op(), text:'Restatement', restate:true })).body;
  const { id, seq } = (await f.owner.req('GET',`/api/chat/conversations/${conv}/messages`)).body.items.find(m=>m.id===line.msgUid);
  const path = (c=conv,s=seq) => `/api/collab/watch/source/${c}/${id}?seq=${s}`;
  const get = () => f.owner.req('GET',path());
  const initial = await get(); assert.equal(initial.status,200); assert.equal(initial.body.line.restateState,'pending');
  assert.equal((await f.member.req('GET',path())).status,404);
  assert.equal((await f.owner.req('GET',path(other))).status,404);
  assert.equal((await f.owner.req('GET',path(conv,seq+1))).status,404);
  assert.equal((await say(f.owner,conv,'Confirmed',{intent:'confirm_restate',restateMessageId:id})).status,201);
  assert.equal((await get()).body.line.restateState,'confirmed');
  assert.equal((await f.owner.req('GET',`/api/collab/lines?msgs=${stale}`)).body.lines[0].restateState,'responded');
});

test('board notices exist without chat lines: all five kinds, targeted follow-up and single read receipt', async t => {
  const f = await hostFamily(); t.after(f.close);
  const get = async path => (await f.owner.req('GET','/api/collab'+path)).body;
  const pm = async (path,data) => (await f.pm('POST',path,{opId:f.op(),...data})).body;
  const {homeConvUid: home} = await get('');
  await pm('/projects',{id:'notice-project',name:'Notices'});
  const {conversation} = f.app.chat.createAssistantConv(f.users.owner.id,{title:'Notices',bot:f.app.chat.projectBot(),suppressCollab:true});
  assert.equal((await f.pm('PATCH','/projects/notice-project',{opId:f.op(),convUid:conversation.id})).status,200);
  const {ticket} = await pm('/tickets',{project:'notice-project',title:'Same title'});
  const {card} = await pm('/cards',{ticket:ticket.id,kind:'plan',todo:'Approve?',ifNot:'Keep',try:{none:'test'}});
  const cardBefore=(await get(`/watch/cards/${card.id}`)); assert.equal(cardBefore.state,'pending');
  const kinds = ['intake','start','ready','integ','info'];
  const ids = [];
  for (const kind of kinds) ids.push((await pm('/messages',{kind,ticket:ticket.id,text:'Same notice',advance:false})).message.id);
  const path = id => `/watch/messages/${id}`;
  assert.deepEqual((await get('/watch/messages')).messages.map(m=>m.id), ids.toReversed());
  const target = await get(path(ids[2]));
  assert.equal(target.kind,'ready'); assert.equal(target.unread,true);
  const project = (await get('')).projects.find(p=>p.id==='notice-project');
  assert.notEqual(project.convUid,home); assert.equal(target.replyConv,project.convUid);
  const follow = await say(f.owner,target.replyConv,`${target.id}: A question`,{collabRef:{kind:'ticket',id:target.ticket}});
  assert.equal(follow.status,201); assert.equal(follow.body.message.conversationId,target.replyConv);
  const line = (await get(`/lines?msgs=${follow.body.message.id}`)).lines[0];
  assert.deepEqual(line.ctx,{kind:'ticket',id:ticket.id});
  const homeLines=(await f.owner.req('GET',`/api/chat/conversations/${home}/messages`)).body.items;
  assert.ok(!homeLines.some(m=>m.id===follow.body.message.id));
  const ack=await f.pm('POST','/inbox/ack',{seqs:[line.inboxSeq],result:{messages:[target.id],tickets:[ticket.id],note:'Exact result'}});
  assert.equal(ack.status,200);
  const exact=(await get(`/watch/source/${target.replyConv}/${follow.body.message.id}?seq=${follow.body.message.seq}`)).line;
  assert.deepEqual(exact.result.messages,[target.id]); assert.equal(exact.result.note,'Exact result');
  const result=await get(path(target.id)); assert.equal(result.isResult,true);
  assert.deepEqual(result.origins,[{conv:target.replyConv,id:follow.body.message.id,seq:follow.body.message.seq}]);
  assert.deepEqual(result.resultNotes,['Exact result']); assert.equal((await get(path(ids[1]))).isResult,false);
  assert.equal((await f.member.req('GET','/api/collab'+path(target.id))).status,404);
  assert.equal((await f.member.req('POST','/api/collab/read',{json:{messages:[target.id]}})).status,404);
  assert.equal((await get(path(target.id))).unread,true);
  assert.equal((await f.owner.req('POST','/api/collab/read',{json:{messages:[target.id]}})).status,200);
  assert.deepEqual(await get(`/watch/cards/${card.id}`),cardBefore);
  for (const [i,id] of ids.entries()) { const m=await get(path(id)); assert.equal(m.kind,kinds[i]); assert.equal(m.unread,id!==target.id); }
});

test('watch notice pages keep same-timestamp rows distinct and omit retracted notices', async t => {
  const f=await hostFamily({now:()=>1730000000000}); t.after(f.close);
  const ids=[];
  for (let i=0;i<32;i++) {
    const r=await f.pm('POST','/messages',{opId:f.op(),kind:'info',text:'Same notice'});
    assert.equal(r.status,201); ids.push(r.body.message.id);
  }
  const cut=ids.splice(12,1)[0];
  assert.equal((await f.pm('POST',`/messages/${cut}/retract`,{opId:f.op()})).status,200);
  const root='/api/collab/watch/messages';
  assert.equal((await f.member.req('GET',root)).status,404);
  assert.equal((await f.owner.req('GET',`${root}/${cut}`)).status,404);
  const first=(await f.owner.req('GET',root)).body;
  assert.equal(first.messages.length,30); assert.ok(first.next);
  const last=(await f.owner.req('GET',`${root}?before=${first.next}`)).body;
  assert.equal(last.next,null); assert.deepEqual([...first.messages,...last.messages].map(m=>m.id),ids.toReversed());
});

test('watch PM hint follows the live typing lease, not a receipt or confirmation', async t => {
  const f = await hostFamily(); t.after(f.close);
  const {homeConvUid:conv} = (await f.owner.req('GET','/api/collab')).body;
  await f.pm('POST','/projects',{opId:f.op(),id:'test-build',name:'Build test'});
  const {ticket} = (await f.pm('POST','/tickets',{opId:f.op(),project:'test-build',title:'Typing test'})).body;
  const {message} = (await say(f.owner,conv,'A question',{collabRef:{kind:'ticket',id:ticket.id}})).body;
  const seq = (await f.owner.req('GET',`/api/collab/lines?msgs=${message.id}`)).body.lines[0].inboxSeq;
  const hint = async () => (await f.owner.req('GET',`/api/collab/watch/typing/${conv}`)).body.typing;
  assert.equal(await hint(),false);
  await f.pm('POST','/activity/typing',{seq,on:true}); assert.equal(await hint(),true);
  await f.pm('POST','/activity/typing',{seq,on:false}); assert.equal(await hint(),false);
  await f.pm('POST','/activity/typing',{seq,on:true}); assert.equal(await hint(),true);
  f.db.prepare("UPDATE nweb_collab_ticket SET step_key='build' WHERE id=?").run(ticket.id);
  assert.equal(await hint(),false);
});

test('project summary, result receipt and idea transitions use distinct durable IDs', async t => {
  const pool = await poolFamily(), f = pool.fam; t.after(pool.close);   // T-275: ideas are in the shared pool (Sora), not in the board
  const pm = async (path,data) => (await f.pm('POST',path,{ opId:f.op(), ...data })).body;
  const post = async (path,json) => (await f.owner.req('POST','/api/collab'+path,{json})).body;
  const get = async path => (await f.owner.req('GET','/api/collab'+path)).body;
  await pm('/projects',{id:'demo',name:'Demo'});
  const {ticket} = await pm('/tickets',{project:'demo',title:'Exact ticket',result:'Exact summary'});
  const {message} = await pm('/messages',{ticket:ticket.id,kind:'info',text:'Exact notice',advance:false});
  const {idea} = await post('/ideas',{clientId:f.op(),text:'Exact idea'});
  const board = await get('/watch/projects/demo');
  assert.ok(board.tickets.some(x=>x.id===ticket.id));
  assert.ok(board.messages.some(x=>x.id===message.id));
  assert.equal((await get(`/watch/messages/${message.id}`)).unread,true);
  assert.equal((await get(`/tickets/${ticket.id}`)).ticket.result,'Exact summary');
  await post('/read',{messages:[message.id]});
  assert.equal((await get(`/watch/messages/${message.id}`)).unread,false);
  const {idea:decoy} = await post('/ideas',{clientId:f.op(),text:'Exact idea'});
  const untouched = (await get(`/ideas/${decoy.id}`)).idea;
  const {homeConvUid:home}=await get('');
  const seed=(await pm('/say',{text:'Idea context'})).line;
  const added=await say(f.owner,home,'Supplement only this idea',{replyTo:seed.msgUid,collabRef:{kind:'idea',id:idea.id}});
  assert.equal(added.status,201); assert.equal((await get(`/ideas/${idea.id}`)).lines.at(-1).text,'Supplement only this idea');
  assert.deepEqual((await get(`/ideas/${decoy.id}`)).idea,untouched);
  for (const [action,state] of [['park','open'],['drop','dropped'],['restore','open'],['make_ticket','asked']]) {
    assert.equal((await post(`/ideas/${idea.id}/action`,{clientId:f.op(),action})).idea.state,state);
    assert.equal((await get(`/ideas/${idea.id}`)).idea.state,state);
    assert.deepEqual((await get(`/ideas/${decoy.id}`)).idea,untouched);
  }
  assert.equal((await f.member.req('GET','/api/collab/watch/projects/demo')).status,404);
});
