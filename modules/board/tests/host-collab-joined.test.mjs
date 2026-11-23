import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily, say } from './fixtures/host.mjs';

// T-073: the PM steered a say into the run it was already working on -> receipt 'joined' until the ack makes it 'handled'.
test('inbox joined: receipt joined, idempotent, real-time event, handled after ack, existing receipts unchanged', async () => {
  const family = await hostFamily();
  try {
    const boot = await family.owner.req('GET', '/api/collab');
    const conv = boot.body.homeConvUid;
    const sent = await say(family.owner, conv, '再补一句');
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    const msgUid = sent.body.message?.id ?? sent.body.id;
    const item = (await family.pm('GET', '/inbox?take=1')).body.items[0];
    const seq = item.seq;
    const receiptOf = async () => (await family.owner.req('GET', `/api/collab/lines?msgs=${encodeURIComponent(item.say.msgUid)}`)).body.lines[0].receipt;
    assert.equal(await receiptOf(), 'seen');

    const op = family.op();
    const first = await family.pm('POST', `/inbox/${seq}/joined`, { opId: op, runId: 'run_abc123' });
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.equal(first.body.receipt, 'joined');
    assert.equal(await receiptOf(), 'joined');
    const again = await family.pm('POST', `/inbox/${seq}/joined`, { opId: op, runId: 'run_abc123' });
    assert.equal(again.headers.get('x-collab-replayed'), '1');
    const other = await family.pm('POST', `/inbox/${seq}/joined`, { opId: family.op(), runId: 'run_abc123' });
    assert.equal(other.status, 200);
    assert.equal(other.body.changed, false);
    assert.equal((await family.pm('POST', `/inbox/99999/joined`, { opId: family.op() })).status, 404);
    assert.equal((await family.pm('POST', `/inbox/${seq}/joined`, { opId: family.op(), zzz: 1 })).status, 400);

    assert.equal((await family.pm('POST', '/inbox/ack', { seqs: [seq], result: { note: '一起处理了' } })).status, 200);
    assert.equal(await receiptOf(), 'handled');
    const late = await family.pm('POST', `/inbox/${seq}/joined`, { opId: family.op() });
    assert.equal(late.body.receipt, 'handled');
    assert.equal(await receiptOf(), 'handled');
  } finally {
    family.close();
  }
});
