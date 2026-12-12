import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poolFamily } from './fixtures/idea-pool.mjs';

// Half a second of valid mono PCM, without using anyone's recording.
function wav() {
  const b = Buffer.alloc(44 + 8000);
  b.write('RIFF'); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(8000, 40);
  return b;
}

test('T-491 saves original idea audio in the shared pool and a repeat returns the same idea', async t => {
  const p = await poolFamily(); t.after(p.close);
  const audio = wav(), clientId = 'phone-T491-test-take';
  const url = `/api/collab/ideas/voice?client_id=${clientId}`;
  const submit = bytes => p.fam.app.request(url, { method: 'POST', headers: {
    cookie: p.fam.owner.cookie, 'content-type': 'audio/wav',
  }, body: bytes });
  const bad = await submit(Buffer.from('not a recording'));
  assert.equal(bad.status, 400);
  const first = await submit(audio);
  assert.equal(first.status, 201);
  const { idea } = await first.json();
  const retry = await submit(audio);
  assert.equal(retry.status, 201);
  assert.equal((await retry.json()).idea.id, idea.id);
  const list = await p.fam.owner.req('GET', '/api/collab/ideas');
  assert.deepEqual(list.body.ideas.map(i => i.id), [idea.id]);
  assert.deepEqual(Buffer.from(p.ideas.audio('1', idea.poolId).bytes), audio);
  const inbox = await p.fam.owner.req('GET', '/api/collab/inbox');
  assert.equal(inbox.body.items.filter(i => i.kind === 'idea_new' && i.ctx.id === idea.id).length, 1);
});
