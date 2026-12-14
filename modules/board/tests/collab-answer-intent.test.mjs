import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily, sendVoice } from './fixtures/host.mjs';

const yesno = { mode: 'yesno', items: [{ key: 'a', q: '一', rec: false }, { key: 'b', q: '二', rec: true }, { key: 'c', q: '三' }] };
const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x42, 0x82, 0x84, ...new TextEncoder().encode('webm'), 0, 0, 0, 0]);
async function setup(t, reply = yesno, kind = 'plan') {
  const family = await hostFamily();
  t.after(() => family.close());
  assert.equal((await family.pm('POST', '/projects', { opId: family.op(), id: 'dev-test', name: 'Developer' })).status, 201);
  const { body: { ticket } } = await family.pm('POST', '/tickets', { opId: family.op(), project: 'dev-test', title: '答题测试', result: '已完成测试事项' });
  assert.ok(ticket);
  const { body: { card } } = await family.pm('POST', '/cards', { opId: family.op(), ticket: ticket.id, kind, todo: '请确认', ifNot: '暂停', try: { none: '无需试' }, reply, advance: false });
  assert.ok(card);
  const post = (value, clientId = family.op()) => family.owner.req('POST', `/api/collab/cards/${card.id}/reply`, { json: { clientId, rev: card.rev, ...value } });
  const detail = async () => (await family.owner.req('GET', `/api/collab/tickets/${ticket.id}`)).body;
  const holds = () => family.db.prepare("SELECT seq,payload FROM nweb_collab_inbox WHERE kind='card_hold'").all();
  return { family, card, post, detail, holds };
}

test('unchecked recommendations are not answers; sparse picks keep only the explicit row', async t => {
  const { card, post, detail } = await setup(t);
  assert.equal((await post({ ok: true, picks: {} })).status, 400);
  assert.equal((await detail()).cards.find(c => c.id === card.id).state, 'pending');
  const r = await post({ ok: true, picks: { b: false } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.card.answer.picks, { b: false });
});

test('voice alone holds the card, delivers the original bytes and records no answer', async t => {
  const { family, card, post, detail, holds } = await setup(t);
  const upload = await family.app.request(`/api/collab/cards/${card.id}/voice`, { method: 'POST', body: webm, headers: { cookie: family.owner.cookie, 'content-type': 'audio/webm' } });
  assert.equal(upload.status, 200, JSON.stringify(upload.body));
  const { voice } = await upload.json();
  const body = { ok: false, notes: { a: { voice } } };
  const client = family.op();
  const r = await post(body, client);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await post(body, client)).status, 200);
  const d = await detail();
  const saved = d.cards.find(c => c.id === card.id);
  assert.equal(saved.state, 'held');
  assert.equal(saved.answer ?? null, null);
  assert.equal(saved.hold.picks ?? null, null);
  assert.equal(d.ticket.waitingOn.who, 'pm');
  const events = holds();
  assert.equal(events.length, 1);
  const receipt = JSON.parse(events[0].payload).hold;
  assert.equal(receipt.intent, 'comment');
  assert.equal(receipt.label, null);
  assert.equal(receipt.decision, undefined);
  assert.equal(receipt.notes.a.voice.id, voice);
  const raw = await family.app.request(`/api/collab/pm/inbox/${events[0].seq}/files/${receipt.notes.a.voice.n}`, { headers: { authorization: `Bearer ${family.token}` } });
  assert.equal(raw.status, 200);
  assert.deepEqual(new Uint8Array(await raw.arrayBuffer()), webm);
});

test('two explicit picks plus an unedited comment are held, not approved or returned', async t => {
  const { card, post, detail, holds } = await setup(t);
  const text = '  这个是在哪个场景？\n请举例。  ';
  const result = await post({ picks: { a: true, b: false }, notes: { c: { text } } });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  const d = await detail();
  const saved = d.cards.find(c => c.id === card.id);
  assert.equal(saved.state, 'held');
  assert.equal(saved.answer ?? null, null);
  assert.deepEqual(saved.hold.picks, { a: true, b: false });
  assert.equal(d.ticket.waitingOn.who, 'pm');
  assert.equal(saved.hold.decision, undefined);
  assert.deepEqual(JSON.parse(holds()[0].payload).hold.picks, { a: true, b: false });
  assert.equal(JSON.parse(holds()[0].payload).hold.notes.c.text, text);
});

for (const [mode, reply, fields] of [
  ['choice', { mode: 'choice', options: [{ key: 'a', title: 'A', rec: true }, { key: 'b', title: 'B' }] }, { choice: 'b' }],
  ['approve', { mode: 'approve' }, {}],
  ['close', { mode: 'close' }, {}],
]) test(`${mode}: words take precedence over approval and explicit choices are retained`, async t => {
  const { post, holds } = await setup(t, reply, mode === 'approve' ? 'dev' : mode === 'close' ? 'close' : 'plan');
  const r = await post({ text: '这是什么？', ...fields });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.card.state, 'held');
  assert.equal(r.body.ticket.waitingOn.who, 'pm');
  const receipt = JSON.parse(holds()[0].payload).hold;
  assert.equal(receipt.choice, fields.choice);
  assert.equal(receipt.label, null);
  assert.equal(receipt.decision, undefined);
  assert.notEqual(r.body.ticket.state, 'done');
});

test('card composer voice uses its original chat message and keeps explicit picks', async t => {
  const { family, card, detail } = await setup(t);
  const { body: boot } = await family.owner.req('GET', '/api/collab');
  const bytes = new Uint8Array(4000).fill(7);
  bytes.set(webm);
  const sent = await sendVoice(family.owner, boot.homeConvUid, { bytes, extra: {
    clientId: family.op(), collabRef: { kind: 'card', id: card.id, comment: { rev: card.rev, picks: { a: true, b: false } } },
  } });
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  const d = await detail(), saved = d.cards.find(c => c.id === card.id);
  assert.equal(saved.state, 'held');
  assert.equal(saved.answer, null);
  assert.equal(saved.hold.intent, 'comment');
  assert.deepEqual(saved.hold.picks, { a: true, b: false });
  assert.equal(saved.hold.items[0].msgUid, sent.body.message.id);
  assert.equal(d.ticket.waitingOn.who, 'pm');
});
