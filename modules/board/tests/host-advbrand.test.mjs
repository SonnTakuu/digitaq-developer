import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily } from './fixtures/host.mjs';

// T-371 品牌卡顾问：一张卡一个顾问对话；顾问令牌写表和贴图；用户定一行，顾问对话收件里出现这一行和当前表摘要
test('brand advisor: one per card, advisor token sets and adds image, owner decision lands in its inbox', async () => {
  const family = await hostFamily();
  try {
    const minted = await family.owner.req('POST', '/api/admin/collab/tokens', { json: { label: 'advisor' } });
    const agent = async (method, path, body) => {
      const r = await family.app.request(`/api/collab${path}`, { method, headers: { authorization: `Bearer ${minted.body.token}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) };
    };
    assert.equal((await family.pm('POST', '/projects', { opId: family.op(), id: 'nweb', name: 'NWEB' })).status, 201);
    const t = (await family.pm('POST', '/tickets', { opId: family.op(), project: 'nweb', title: '品牌', flow: 'full', said: ['定品牌'] })).body.ticket;
    const card = (await family.pm('POST', '/cards', { opId: family.op(), ticket: t.id, kind: 'unblock', todo: '请定品牌', ifNot: '先按现状', see: {}, try: { none: '无需试' }, reply: { mode: 'brand', ticket: t.id } })).body.card;
    const open = () => family.owner.req('POST', '/api/collab/adv/brand', { json: { card: card.id } });
    const first = await open();
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.equal(first.body.created, true);
    assert.equal(first.body.advisor.kind, 'brand');
    assert.equal(first.body.advisor.ticket, t.id);
    const second = await open();
    assert.equal(second.body.created, false);
    assert.equal(second.body.advisor.id, first.body.advisor.id);
    // 不是品牌卡 → 422
    const plain = (await family.pm('POST', '/cards', { opId: family.op(), ticket: t.id, kind: 'unblock', todo: '别的', ifNot: '无', see: {}, try: { none: '无需试' }, reply: { mode: 'pass' } })).body.card;
    assert.equal((await family.owner.req('POST', '/api/collab/adv/brand', { json: { card: plain.id } })).status, 422);
    // 顾问令牌：brand set（建议）和 brand img add
    assert.equal((await agent('PATCH', `/brand/${t.id}`, { baseRev: 0, product: 'SolarDot', ops: [{ key: 'invite', field: 'suggest', value: '来我们的小太阳家坐坐' }] })).status, 200);
    const img = await agent('PATCH', `/brand/${t.id}`, { baseRev: 1, ops: [{ key: 'cf_invite', field: 'image', value: { caption: '邀请页草图', rowKey: 'invite' } }] });
    assert.equal(img.status, 200, JSON.stringify(img.body));
    assert.equal(img.body.doc.images[0].rowKey, 'invite');
    // 用户在表里定一行 → 顾问对话收件里出现这一行，且带表摘要和「他刚改的」
    const r = await family.owner.req('PATCH', `/api/collab/brand/${t.id}`, { json: { baseRev: 2, ops: [{ key: 'invite', field: 'decision', value: '来我们的小太阳家坐坐' }, { key: 'invite', field: 'decided', value: true }] } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const inbox = await family.pm('GET', '/inbox?state=all&conv=advisor');
    assert.equal(inbox.status, 200, JSON.stringify(inbox.body));
    const item = inbox.body.items.find(i => i.kind === 'brand');
    assert.deepEqual(item.brand, { ticket: t.id, key: 'invite', decision: '来我们的小太阳家坐坐' });
    assert.equal(item.ctx.adv, first.body.advisor.id);
    assert.equal(item.brandTable.rev, 3);
    assert.deepEqual(item.brandTable.changed, ['invite']);
    assert.equal(item.brandTable.rows.find(x => x.key === 'invite').suggest, '来我们的小太阳家坐坐');
  } finally { family.close(); }
});
