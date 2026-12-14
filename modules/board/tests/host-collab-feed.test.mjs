import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily } from './fixtures/host.mjs';

test('feed over HTTP: Owner reads the card full text and his answer; lane activity PUT drops secret-looking items and shows in the ticket detail', async () => {
  const family = await hostFamily();
  try {
    assert.equal((await family.pm('POST', '/projects', { opId: family.op(), id: 'nweb', name: 'NWEB' })).status, 201);
    const ticket = (await family.pm('POST', '/tickets', { opId: family.op(), project: 'nweb', title: '合成工单', result: '已完成' })).body.ticket;
    const card = (await family.pm('POST', '/cards', { opId: family.op(), ticket: ticket.id, kind: 'plan', todo: '请确认全文', ifNot: '暂停', see: {}, try: { none: '无需试' } })).body.card;
    const answered = await family.owner.req('POST', `/api/collab/cards/${card.id}/reply`, { json: { clientId: 'reply-feed-0001', rev: card.rev, ok: false, text: '打回：再改改' } });
    assert.equal(answered.status, 200, JSON.stringify(answered.body));
    const feed = await family.owner.req('GET', `/api/collab/feed?ticket=${ticket.id}`);
    assert.equal(feed.status, 200, JSON.stringify(feed.body));
    const item = feed.body.items.find(i => i.action === 'held');
    assert.equal(item.who, 'owner');
    assert.equal(item.cardFull.todo, '请确认全文');
    assert.equal(item.cardFull.answer, null);
    assert.equal(item.cardFull.hold.text, '打回：再改改');
    assert.match(item.text, /待对接人处理/);
    assert.equal(feed.headers.get('cache-control'), 'no-store');
    assert.equal((await family.pm('GET', `/feed?project=nweb&limit=2`)).body.items.length, 2);
    assert.equal((await family.member.req('GET', '/api/collab/feed')).status, 404);
    // step by the sync is a system event
    assert.equal((await family.pm('POST', `/tickets/${ticket.id}/step`, { opId: family.op(), to: 'build', via: 'system' })).status, 200);
    assert.equal((await family.pm('POST', `/tickets/${ticket.id}/step`, { opId: family.op(), to: 'review', via: 'bogus' })).status, 400);
    assert.equal((await family.owner.req('GET', `/api/collab/feed?ticket=${ticket.id}`)).body.items[0].who, 'system');
    // lane activity
    const fields = { model: 'gpt-6.2-sol', pause: 'quota', resumeAt: '2030-01-02T03:04:05.000Z' };
    const lane = await family.pm('PUT', `/tickets/${ticket.id}/lanes/L1`, { opId: family.op(), kind: 'hermes', ref: 't_1', title: '开发', state: 'blocked', ...fields });
    assert.equal(lane.status, 200, JSON.stringify(lane.body));
    for (const [key, value] of Object.entries(fields)) assert.equal(lane.body.ticket.lanes[0][key], value, key);
    const at = new Date().toISOString();
    const put = await family.pm('PUT', `/tickets/${ticket.id}/lanes/L1/activity`, { opId: family.op(), items: [
      { at, kind: 'comment', who: 'dev', text: '进展不错' }, { at, kind: 'comment', who: 'dev', text: 'token: sk-ant-abcdefghijklmnopqrstuvwx1234' }] });
    assert.equal(put.status, 200, JSON.stringify(put.body));
    assert.equal(put.body.items, 1);
    const detail = await family.owner.req('GET', `/api/collab/tickets/${ticket.id}`);
    assert.equal(detail.status, 200);
    for (const [key, value] of Object.entries(fields)) assert.equal(detail.body.ticket.lanes[0][key], value, key);
    assert.deepEqual(detail.body.ticket.lanes[0].activity.map(a => a.text), ['进展不错']);
    assert.equal((await family.pm('PUT', `/tickets/${ticket.id}/lanes/L1/activity`, { opId: family.op(), items: [], extra: 1 })).status, 400);
  } finally {
    family.close();
  }
});
