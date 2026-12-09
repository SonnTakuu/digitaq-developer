import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily, sendVoice } from './fixtures/host.mjs';

const bytes = new Uint8Array(4000).fill(7);
bytes.set([0x1a, 0x45, 0xdf, 0xa3]);
bytes.set([119, 101, 98, 109], 20);

function upload(session, conv, meta, audio = bytes) {
  const form = new FormData();
  form.set('message', JSON.stringify({ voice: { durationMs: 2000 }, ...meta }));
  form.set('file', new Blob([audio], { type: 'audio/webm' }), 'synthetic.webm');
  return session.req('POST', `/api/chat/conversations/${encodeURIComponent(conv)}/voice`, { form });
}

async function setup(t) {
  const f = await hostFamily();
  t.after(() => f.close());
  const { conv } = (await f.owner.req('GET', '/api/collab/watch')).body;
  return { f, conv };
}

function fileCount(f) {
  return f.db.prepare('SELECT count(*) AS n FROM nweb_chat_file').get().n;
}

test('one-step watch voice stores the original file and returns one receipt for concurrent uploads and after restart', async t => {
  const { f, conv } = await setup(t);
  const meta = { clientId: 'watchapp-home-0001' };
  const results = await Promise.all([upload(f.owner, conv, meta), upload(f.owner, conv, meta)]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 201]);
  const message = results[0].body.message;
  assert.equal(results[1].body.message.id, message.id);
  assert.equal(message.kind, 'voice');
  assert.equal(fileCount(f), 1);
  const file = f.db.prepare('SELECT uid, msg_id FROM nweb_chat_file').get();
  assert.ok(file.msg_id);
  assert.deepEqual((await f.owner.req('GET', `/api/chat/files/${file.uid}`)).bytes, Buffer.from(bytes));
  f.reopen();
  const replay = await upload(f.owner, conv, meta);
  assert.equal(replay.status, 200);
  assert.equal(replay.body.message.id, message.id);
  assert.equal(fileCount(f), 1);
  const history = await f.owner.req('GET', `/api/chat/conversations/${conv}/messages`);
  assert.equal(history.status, 200);
  assert.deepEqual(history.body.items.map(m => m.id), [message.id]);
});

test('one-step watch voice holds only its recorded card once and rejects reusing the number for a different target', async t => {
  const { f, conv } = await setup(t);
  assert.equal((await f.pm('POST', '/projects', { opId: f.op(), id: 'nweb', name: 'NWEB' })).status, 201);
  const { ticket } = (await f.pm('POST', '/tickets', { opId: f.op(), project: 'nweb', title: '合成工单' })).body;
  const { card } = (await f.pm('POST', '/cards', { opId: f.op(), ticket: ticket.id, kind: 'plan', todo: '确认', ifNot: '暂停', try: { none: '无需试' } })).body;
  const meta = { clientId: 'watchapp-card-0001', collabRef: { kind: 'card', id: card.id, label: 'fix' } };
  const sent = await upload(f.owner, conv, meta);
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  assert.equal((await upload(f.owner, conv, meta)).status, 200);
  assert.equal((await upload(f.owner, conv, { clientId: meta.clientId })).status, 409);
  const hold = f.app.collab.store.getState(`hold:${card.id}`);
  assert.deepEqual(hold.items.map(i => [i.input, i.msgUid]), [['voice', sent.body.message.id]]);
  assert.equal(fileCount(f), 1);
});

test('one-step watch voice rejects invalid recordings, targets and unauthorized users without storing a file', async t => {
  const { f, conv } = await setup(t);
  const meta = { clientId: 'watchapp-bad-0001' };
  assert.equal((await upload(f.member, conv, meta)).status, 404);
  assert.equal((await upload(f.owner, conv, meta, new Uint8Array(4000))).status, 400);
  assert.equal((await upload(f.owner, conv, { ...meta, collabRef: { kind: 'card', id: 'missing' } })).status, 400);
  assert.equal((await upload(f.owner, conv, { ...meta, voice: { durationMs: 10 } })).status, 400);
  assert.equal(fileCount(f), 0);
  assert.equal((await upload(f.owner, conv, meta)).status, 201);
});

test('watch upgrade reuses the receipt of a recording accepted by the old two-step API', async t => {
  const { f, conv } = await setup(t);
  const clientId = 'watchapp-before-upgrade-0001';
  const legacy = await sendVoice(f.owner, conv, { bytes, extra: { clientId } });
  assert.equal(legacy.status, 201);
  const pending = await upload(f.owner, conv, { clientId });
  assert.equal(pending.status, 200);
  assert.equal(pending.body.message.id, legacy.body.message.id);
  assert.equal(fileCount(f), 1);
});
