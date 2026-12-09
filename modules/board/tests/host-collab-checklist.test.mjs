import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily, say } from './fixtures/host.mjs';

// T-144 over HTTP: tick as the Owner, reply in the card's chat, the PM reads the unticked steps from the inbox.
test('Owner ticks 3 of 5 steps, replies "没勾的有问题": PM inbox shows the 2 unticked; card stays unanswered', async () => {
  const family = await hostFamily();
  try {
    const boot = (await family.owner.req('GET', '/api/collab')).body;
    await family.pm('POST', '/projects', { opId: family.op(), id: 'nweb', name: 'NWEB' });
    const ticket = (await family.pm('POST', '/tickets', { opId: family.op(), project: 'nweb', type: 'feature', title: '测试', result: '完成' })).body.ticket;
    const steps = [1, 2, 3, 4, 5].map(n => ({ do: `步骤${n}`, expect: `看到${n}` }));
    const card = (await family.pm('POST', '/cards', { opId: family.op(), ticket: ticket.id, kind: 'plan', todo: '确认', ifNot: '暂停', try: { steps } })).body.card;
    assert.equal(card.checklist.length, 5);
    for (const n of [0, 1, 2]) {
      const r = await family.owner.req('POST', `/api/collab/cards/${card.id}/check`, { json: { item: `step:${n}`, checked: true } });
      assert.equal(r.status, 200, JSON.stringify(r.body));
    }
    assert.equal((await family.owner.req('POST', `/api/collab/cards/${card.id}/check`, { json: { item: 'step:7', checked: true } })).status, 400);
    // another session of the Owner sees the same three
    const seen = (await family.owner.req('GET', `/api/collab/tickets/${ticket.id}`)).body.cards.find(c => c.id === card.id);
    assert.deepEqual(seen.checklist.filter(i => i.checked).map(i => i.n), [1, 2, 3]);
    assert.equal(seen.state, 'pending');
    assert.equal((await say(family.owner, boot.homeConvUid, '没勾的有问题', { collabRef: { kind: 'card', id: card.id } })).status, 201);
    const items = (await family.pm('GET', '/inbox?state=all&limit=50')).body.items;
    for (const [kind, key] of [['card_hold', 'hold'], ['say', 'say']]) {
      const item = items.find(i => i.kind === kind && i.ctx.id === card.id);
      assert.deepEqual(item[key].checklist.unchecked.map(i => [i.n, i.text]), [[4, '步骤4 → 看到4'], [5, '步骤5 → 看到5']], kind);
      assert.deepEqual(item[key].checklist.checked.map(i => i.n), [1, 2, 3], kind);
    }
    // held: the boxes are read-only now
    const late = await family.owner.req('POST', `/api/collab/cards/${card.id}/check`, { json: { item: 'step:3', checked: true } });
    assert.equal(late.status, 409);
    assert.equal(late.body.error.code, 'card_held');
  } finally {
    family.close();
  }
});
