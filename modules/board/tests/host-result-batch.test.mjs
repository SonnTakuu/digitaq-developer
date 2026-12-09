import test from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily } from './fixtures/host.mjs';

async function setup(t) {
  const f = await hostFamily();
  t.after(f.close);
  const pm = async (path, body) => {
    const r = await f.pm('POST', path, { opId: f.op(), ...body });
    assert.equal(r.status, 201);
    return r.body;
  };
  await pm('/projects', { id: 'demo', name: 'Demo' });
  const { ticket } = await pm('/tickets', { project: 'demo', title: 'Example' });
  const msg = async text => (await pm('/messages', { ticket: ticket.id, kind: 'info', text })).message.id;
  const post = (path, json, who = f.owner) => who.req('POST', `/api/collab/${path}`, { json });
  return { f, post, ticket, msg };
}

test('batch and one-use undo change only the snapshot IDs actually transitioned on that page', async t => {
  const { f, post, msg } = await setup(t);
  const old = await msg('already opened'), a = await msg('a'), b = await msg('b'), later = await msg('outside snapshot');
  await post('read', { messages: [old] });
  const batch = body => post('result-batch', body);
  const page = 'page-A';
  const res = await batch({ page, messages: [a, b, old, a] });
  assert.equal(res.status, 200);
  const { receipt, read, count, version } = res.body;
  assert.deepEqual(read.sort(), [a,b]);
  assert.equal(count, 2);
  assert.ok(receipt);
  assert.deepEqual((await batch({ page, messages: [a] })).body, { read: [], count: 0, version });
  assert.equal((await batch({ page: 'other', receipt })).status, 404);
  assert.equal((await post('result-batch', { page, receipt }, f.member)).status, 404);
  assert.equal((await batch({ page, receipt, messages: [old] })).status, 400);
  f.reopen();
  const undo = await batch({ page, receipt });
  assert.equal(undo.status, 200);
  assert.deepEqual(undo.body.read.sort(), [a,b]);
  assert.equal(undo.body.version, version + 1);
  assert.equal((await batch({ page, receipt })).status, 404);
  const unread = f.db.prepare('SELECT id FROM nweb_collab_message WHERE read_ms IS NULL ORDER BY num').all().map(x => x.id);
  assert.deepEqual(unread, [a,b,later]);
});
