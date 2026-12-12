import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hostFamily } from './fixtures/host.mjs';

const audio = readFileSync(new URL('./fixtures/watch-tone.m4a', import.meta.url));

test('two voice annotations leave the card answerable and travel with choice A, even before STT', async t => {
  const f = await hostFamily();
  t.after(() => f.close());
  const pm = async (method, path, json, status = 201) => {
    const res = await f.pm(method, path, json);
    assert.equal(res.status, status, JSON.stringify(res.body));
    return res.body;
  };
  const get = async path => {
    const res = await f.owner.req('GET', `/api/collab${path}`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body;
  };
  await pm('POST', '/projects', { opId: f.op(), id: 'nweb', name: 'Test' });
  const { ticket } = await pm('POST', '/tickets', { opId: f.op(), project: 'nweb', title: 'Test plan' });
  const options = [{ key: 'a', title: 'A' }, { key: 'b', title: 'B' }];
  const { card } = await pm('POST', '/cards', { opId: f.op(), ticket: ticket.id, kind: 'plan', todo: 'Review', ifNot: 'Wait', try: { none: 'None' }, advance: false, reply: { mode: 'choice', options } });
  const { conv } = await get('/watch');
  let finish, index = 0;
  const sttGate = new Promise(resolve => { finish = resolve; });
  t.after(finish);
  f.app.chat.setBridges({ stt: { available: true, transcribe: async () => {
    const n = ++index;
    await sttGate;
    return { text: `原话 ${n}` };
  } } });
  const ref = { kind: 'card', id: card.id, intent: 'annotation' };
  const send = (clientId, collabRef = ref) => {
    const form = new FormData();
    form.set('message', JSON.stringify({ clientId, collabRef, voice: { durationMs: 1000 } }));
    form.set('file', new File([audio], 'voice.m4a', { type: 'audio/mp4' }));
    return f.owner.req('POST', `/api/chat/conversations/${conv}/voice`, { form });
  };
  const clients = [f.op(), f.op()];
  const ids = [];
  for (const client of clients) {
    const res = await send(client);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    ids.push(res.body.message.id);
    const detail = await get(`/tickets/${ticket.id}`);
    const waiting = detail.cards.find(c => c.id === card.id);
    assert.equal(waiting.state, 'pending');
    assert.equal(waiting.rev, card.rev);
    assert.deepEqual(waiting.reply.options, card.reply.options);
    assert.deepEqual(detail.annotations.map(l => l.msgUid), ids);
  }
  assert.equal((await send(clients[0])).body.message.id, ids[0]);
  assert.equal((await send(clients[0], { kind: 'card', id: card.id })).status, 409);
  const lines = (await get(`/lines?card=${card.id}`)).lines;
  assert.deepEqual(new Set(lines.map(l => l.msgUid)), new Set(ids));
  const says = (await pm('GET', '/inbox', undefined, 200)).items.filter(i => i.kind === 'say');
  assert.deepEqual(says.map(i => [i.say.intent, i.say.msgUid]), ids.map(id => ['annotation', id]));
  for (const i of says) {
    const raw = await f.app.request(`/api/collab/pm/inbox/${i.seq}/files/0`, { headers: { authorization: `Bearer ${f.token}` } });
    assert.equal(raw.status, 200);
    assert.deepEqual(Buffer.from(await raw.arrayBuffer()), audio);
  }
  const answer = await f.owner.req('POST', `/api/collab/cards/${card.id}/reply`, { json: { clientId: f.op(), rev: card.rev, ok: true, choice: 'a' } });
  assert.equal(answer.status, 200, JSON.stringify(answer.body));
  assert.equal(answer.body.card.state, 'answered');
  assert.equal(answer.body.card.answer.choice, 'a');
  const annotations = says.map(i => ({ msgUid: i.say.msgUid, inboxSeq: i.seq }));
  assert.deepEqual(answer.body.card.answer.annotations, annotations);
  const reply = (await pm('GET', '/inbox', undefined, 200)).items.find(i => i.kind === 'card_reply');
  assert.deepEqual(reply.reply.annotations, annotations);
  finish();
  await f.app.chat.transcriber.idle();
  const updated = (await pm('GET', '/inbox', undefined, 200)).items.filter(i => i.kind === 'say');
  assert.deepEqual(updated.map(i => i.say.text), ['原话 1', '原话 2']);
  assert.deepEqual((await pm('GET', '/cards/' + card.id, undefined, 200)).card.answer.annotations, annotations);
});
