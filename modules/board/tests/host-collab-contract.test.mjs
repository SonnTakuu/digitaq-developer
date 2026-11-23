import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily } from './fixtures/host.mjs';

async function seeded(family) {
  assert.equal((await family.pm('POST', '/projects', { opId: family.op(), id: 'nweb', name: 'NWEB' })).status, 201);
  const ticket = (await family.pm('POST', '/tickets', { opId: family.op(), project: 'nweb', title: '合成工单', result: '已完成' })).body.ticket;
  const issue = async (kind) => (await family.pm('POST', '/cards', {
    opId: family.op(), ticket: ticket.id, kind, todo: '请确认', ifNot: '暂停', see: {}, try: { none: '无需试' },
  })).body.card;
  return { ticket, issue };
}

test('Owner card replies validate revisions, become visible immediately, and replay without duplicate inbox rows', async () => {
  const family = await hostFamily();
  try {
    const { ticket, issue } = await seeded(family);
    assert.equal((await family.pm('POST', `/tickets/${ticket.id}/step`, { opId: family.op(), to: 'research' })).status, 200);
    const card = await issue('plan');
    const url = `/api/collab/cards/${card.id}/reply`;
    const changed = await family.owner.req('POST', url, { json: { clientId: 'owner-rev-123456', rev: 2, ok: true } });
    assert.equal(changed.status, 409);
    assert.equal(changed.body.error.code, 'card_changed');
    const invalid = await family.owner.req('POST', url, { json: { clientId: 'owner-bad-123456', rev: 1, ok: false } });
    assert.equal(invalid.status, 400);
    const clientId = 'owner-good-123456';
    const first = await family.owner.req('POST', url, { json: { clientId, rev: 1, ok: true } });
    assert.equal(first.status, 200, JSON.stringify(first.body));
    const retry = await family.owner.req('POST', url, { json: { clientId, rev: 1, ok: true } });
    assert.equal(retry.status, 200);
    assert.deepEqual(retry.body, first.body);
    assert.equal((await family.pm('GET', '/inbox?state=all')).body.items.length, 1);
    assert.equal((await family.owner.req('POST', `/api/collab/cards/${card.id}/undo`, { json: { clientId: 'undo-12345678' } })).status, 404);
  } finally {
    family.close();
  }
});

test('Owner and PM use separate write contracts and a withdrawn card cannot be answered', async () => {
  const family = await hostFamily();
  try {
    const { ticket, issue } = await seeded(family);
    const card = await issue('unblock');
    assert.equal((await family.pm('POST', `/cards/${card.id}/withdraw`, { opId: family.op(), reason: '合成测试收回' })).status, 200);
    const answer = await family.owner.req('POST', `/api/collab/cards/${card.id}/reply`, { json: { clientId: 'withdrawn-123456', rev: card.rev, ok: true } });
    assert.equal(answer.status, 409);
    assert.equal(answer.body.error.code, 'card_not_pending');
    const closed = await family.pm('POST', `/tickets/${ticket.id}/step`, { opId: family.op(), close: true });
    assert.equal(closed.status, 200);
    assert.equal(closed.body.ticket.state, 'done');
  } finally {
    family.close();
  }
});

