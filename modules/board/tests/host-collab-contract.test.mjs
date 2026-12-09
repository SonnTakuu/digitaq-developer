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


// T-378: the card carries his words; a new saying withdraws the stale plan card; the same kind issued again replaces the old one.
async function ownerSeeded(family, said) {
  assert.equal((await family.pm('POST', '/projects', { opId: family.op(), id: 'nweb', name: 'NWEB' })).status, 201);
  const made = await family.pm('POST', '/tickets', { opId: family.op(), project: 'nweb', title: '合成工单', source: 'owner', said });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const ticket = made.body.ticket;
  const issue = async (kind, extra = {}) => (await family.pm('POST', '/cards', {
    opId: family.op(), ticket: ticket.id, kind, todo: '请确认', ifNot: '暂停', see: {}, try: { none: '无需试' }, ...extra,
  })).body.card;
  return { ticket, issue };
}

test('A card carries the Owner latest words and a changed-mind count; a ticket without his words carries none', async () => {
  const family = await hostFamily();
  try {
    const long = '想要一个能把今天的装扮直接换掉的按钮，最好放在首页右上角，点一下就换，不要再进二级页面了，谢谢';
    const { ticket, issue } = await ownerSeeded(family, ['先做个按钮', long]);
    const card = await issue('plan');
    assert.equal(card.ownerSaid.text, [...long].slice(0, 40).join(''));
    assert.equal(card.ownerSaid.revisions, 1);
    assert.match(card.ownerSaid.at, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal((await family.pm('GET', `/cards/${card.id}`)).body.card.ownerSaid.text, card.ownerSaid.text);
    const { issue: issuePlain } = await (async () => {
      const t = (await family.pm('POST', '/tickets', { opId: family.op(), project: 'nweb', title: '自查工单', result: '已完成' })).body.ticket;
      return { issue: async kind => (await family.pm('POST', '/cards', { opId: family.op(), ticket: t.id, kind, todo: '请确认', ifNot: '暂停', see: {}, try: { none: '无需试' } })).body.card };
    })();
    assert.equal(Object.hasOwn(await issuePlain('unblock'), 'ownerSaid'), false);
    assert.ok(ticket.id);
  } finally {
    family.close();
  }
});

test('A pure button reply at the end of said is skipped: the card carries the latest real saying', async () => {
  const family = await hostFamily();
  try {
    const { issue } = await ownerSeeded(family, ['先做个按钮', '照这样做']);
    assert.equal((await issue('plan')).ownerSaid.text, '先做个按钮');
  } finally {
    family.close();
  }
});

test('New Owner words withdraw the waiting plan card with the reason; and the same kind issued again replaces the old one', async () => {
  const family = await hostFamily();
  try {
    const { ticket, issue } = await ownerSeeded(family, ['先做个按钮']);
    const plan = await issue('plan');
    const unblock = await issue('unblock');   // issuing another kind withdraws the first with the old wording (history unchanged)
    assert.equal((await family.pm('GET', `/cards/${plan.id}`)).body.card.withdrawReason, '同一工单已发出新卡，旧卡作废');
    const again = await issue('unblock');
    assert.equal((await family.pm('GET', `/cards/${unblock.id}`)).body.card.withdrawReason, '已换成新的一张');
    assert.equal(again.state, 'pending');
    const fresh = await issue('proto');
    await new Promise(r => setTimeout(r, 5));
    const cur = (await family.pm('GET', `/tickets/${ticket.id}`)).body.ticket;
    const patched = await family.pm('PATCH', `/tickets/${ticket.id}`, { opId: family.op(), ifRev: cur.rev, said: ['先做个按钮', '改成放在设置里'] });
    assert.equal(patched.status, 200, JSON.stringify(patched.body));
    const after = (await family.pm('GET', `/cards/${fresh.id}`)).body.card;
    assert.equal(after.state, 'withdrawn');
    assert.match(after.withdrawReason, /^因为你 \d{1,2} 月 \d{1,2} 日改了说法，这张不用看了$/);
  } finally {
    family.close();
  }
});
