import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { hostFamily, say, sendVoice } from './fixtures/host.mjs';
import { EFFECTS } from '../../../server/chat/effects.mjs';

const audio = readFileSync(new URL('./fixtures/watch-tone.m4a', import.meta.url));
const effects = Object.entries(EFFECTS).flatMap(([kind, names]) => names.map(name => ({kind, name})));

async function start(config) {
  const child = fork(new URL('./fixtures/watch-http-host.mjs', import.meta.url), [], { serialization: 'advanced', execArgv: [] });
  const exit = once(child, 'exit');
  const ready = once(child, 'message');
  child.send(config);
  const port = await Promise.race([ready.then(([port]) => port), exit.then(() => { throw Error('backend exited before listening'); })]);
  return { origin: `http://127.0.0.1:${port}`, pid: child.pid, stop: () => { child.kill(); return exit; } };
}

for (const collab of [true, false]) test(`DM watch multipart only admits quoted screen replies (collab=${collab})`, async t => {
  const f = await hostFamily({ collab }); t.after(() => f.close());
  const { conversation: { id } } = f.app.chat.createDm(f.users.owner.id, f.users.member.id);
  const source = (await say(f.owner, id, 'Quote this')).body.message;
  const effect = { kind: 'screen', name: 'confetti' };
  const send = (extra = {}) => {
    const form = new FormData();
    form.set('message', JSON.stringify({ clientId: f.op(), voice: {durationMs: 1000}, replyTo: source.id, effect, ...extra }));
    form.set('file', new File([audio], 'watch.m4a', { type: 'audio/mp4' }));
    return f.member.req('POST', `/api/chat/conversations/${id}/voice`, { form });
  };
  const sent = await send(); assert.equal(sent.status, 201);
  const rows = (await f.owner.req('GET', `/api/chat/conversations/${id}/messages`)).body.items;
  const voice = rows.find(m => m.id === sent.body.message.id);
  assert.equal(voice.kind, 'voice'); assert.deepEqual(voice.effect, effect); assert.equal(voice.replyTo.id, source.id);
  for (const extra of [{ replyTo: undefined }, { effect: null }, { effect: { kind: 'bubble', name: 'slam' } },
    { collabRef: { kind: 'card', id: 'not-a-card' } }, { replyTo: 'missing-message' }]) {
    assert.equal((await send(extra)).status, 404);
  }
  assert.equal(f.db.prepare('SELECT count(*) n FROM nweb_chat_file').get().n, 1);
});

// Test scope, not client-supplied fields, determines which effect matrix applies.
test('ordinary two-step voice remains bubble-only even in a watch conversation', async t => {
  const f = await hostFamily(); t.after(() => f.close());
  const { conv } = (await f.owner.req('GET','/api/collab/watch')).body;
  for (const name of EFFECTS.screen) {
    const r = await sendVoice(f.owner, conv, { extra: { clientId: `watchapp-${name}`, watch: true, effect:{kind:'screen', name} } });
    assert.equal(r.status,400); assert.equal(r.body.error.code,'effect_not_allowed');
  }
  for (const effect of [null, ...effects.filter(e => e.kind === 'bubble')]) {
    const r = await sendVoice(f.owner,conv,{ extra:{ clientId:f.op(),effect } });
    assert.equal(r.status,201); assert.deepEqual(r.body.message.effect,effect);
  }
});

test('watch multipart voice retains all effects, original audio and reply in the selected conversation across process restart', async t => {
  const f = await hostFamily();
  let host;
  t.after(async () => { if(host) await host.stop(); f.close(); });
  const { conv: other } = (await f.owner.req('GET','/api/collab/watch')).body;
  const { conversation:{id:conv} } = f.app.chat.createAssistantConv(f.users.owner.id,{title:'Selected',bot:f.app.chat.projectBot(),suppressCollab:true});
  assert.notEqual(conv,other);
  const source = (await say(f.owner,conv,'Reply here')).body.message;
  const otherSource = (await say(f.owner,other,'Not here')).body.message;
  const messages = `/api/chat/conversations/${conv}/messages`;
  const get = path => fetch(host.origin + path,{headers:{cookie:f.owner.cookie}});
  const send = (meta,target=conv) => {
    const form = new FormData(); form.set('message',JSON.stringify({voice:{durationMs:1000},...meta}));
    form.set('file',new Blob([audio],{type:'audio/mp4'}),'watch.m4a');
    return fetch(`${host.origin}/api/chat/conversations/${target}/voice`,{method:'POST',headers:{cookie:f.owner.cookie},body:form});
  };
  host = await start(f.config); const firstPid = host.pid;
  const expected = new Map();
  for(const effect of effects) {
    const meta = {clientId:f.op(),replyTo:source.id,effect};
    const sent = await send(meta); assert.equal(sent.status,201);
    const {message} = await sent.json(); assert.deepEqual(message.effect,effect); assert.equal(message.replyTo.id,source.id);
    expected.set(message.id,meta);
  }
  const [id,meta] = expected.entries().next().value;
  assert.equal((await send({...meta,replyTo:otherSource.id})).status,409);
  assert.equal((await send(meta,other)).status,409);
  assert.equal((await send({...meta,clientId:f.op(),replyTo:otherSource.id})).status,404);
  assert.equal((await send({...meta,clientId:f.op(),effect:{kind:'screen',name:'unknown'}})).status,400);
  await host.stop(); host = null; host = await start(f.config); assert.notEqual(host.pid,firstPid);
  const replay = await send(meta); assert.equal(replay.status,200); assert.equal((await replay.json()).message.id,id);
  const rows = (await (await get(messages)).json()).items.filter(m => m.kind === 'voice');
  assert.deepEqual(new Set(rows.map(m=>m.id)),new Set(expected.keys())); assert.equal(rows.length,expected.size);
  for(const row of rows) {
    assert.deepEqual(row.effect,expected.get(row.id).effect); assert.equal(row.replyTo.id,source.id);
    const response = await get(row.voice.url); assert.equal(response.status,200);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()),audio);
  }
  const otherRows = (await (await get(`/api/chat/conversations/${other}/messages`)).json()).items;
  assert.equal(otherRows.filter(m=>m.kind==='voice').length,0);
  assert.equal(f.db.prepare('SELECT count(*) n FROM nweb_chat_file').get().n,rows.length);
  t.diagnostic(`backend ${firstPid} -> ${host.pid}; target=${conv}; reply=${source.id}; voices=${rows.length}; other=${other}:0; each file ${audio.length} bytes SHA256 ${createHash('sha256').update(audio).digest('hex')}`);
});
