// T-275：灵感页读写 Sora 上的共用池子（对端是 digitaq-core 的灵感宿主，在进程里、走真的 HTTP 请求形状）；方案卡「再想想」；PM 记灵感。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { poolFamily } from './fixtures/idea-pool.mjs';

test('灵感页读写共用池子；方案卡再想想放回池子；PM 记灵感、按工单放回', async () => {
  const pool = await poolFamily(), fam = pool.fam, sora = pool;
  try {
    const get = (path) => fam.owner.req('GET', path);

    // ① 空池子
    let r = await get('/api/collab/ideas');
    assert.equal(r.status, 200);
    assert.deepEqual([r.body.ideas, r.body.droppedIdeas], [[], []]);

    // Sora 网页记一条 → Developer 看到同一条（id 对得上）
    const fromSora = sora.ideas.create('1', { body: '周末去看海' });
    r = await get('/api/collab/ideas');
    assert.equal(r.body.ideas.length, 1);
    assert.equal(r.body.ideas[0].poolId, fromSora.id);
    assert.equal(r.body.ideas[0].state, 'raw');
    assert.equal(r.body.ideas[0].text, '周末去看海');

    // Developer 记一条 → 池子里有，不写本地旧表
    r = await fam.owner.req('POST', '/api/collab/ideas', { json: { clientId: 'cid-dev-0001', text: '手表上少一个控件' } });
    assert.equal(r.status, 201);
    assert.equal(sora.ideas.list('1').length, 2);
    assert.equal(fam.db.prepare('SELECT count(*) n FROM nweb_collab_idea').get().n, 0);
    const devId = r.body.idea.id;

    // 动作：先放着／不要了／恢复
    r = await fam.owner.req('POST', `/api/collab/ideas/${devId}/action`, { json: { clientId: 'cid-act-0001', action: 'park' } });
    assert.equal(r.body.idea.state, 'open');
    assert.equal(sora.ideas.get('1', r.body.idea.poolId).status, 'kept');
    r = await fam.owner.req('POST', `/api/collab/ideas/${devId}/action`, { json: { clientId: 'cid-act-0002', action: 'drop' } });
    assert.equal(sora.ideas.get('1', r.body.idea.poolId).status, 'archived');
    r = await get('/api/collab/ideas');
    assert.equal(r.body.droppedIdeas.length, 1);
    r = await fam.owner.req('POST', `/api/collab/ideas/${devId}/action`, { json: { clientId: 'cid-act-0003', action: 'restore' } });
    assert.equal(r.body.idea.state, 'open');

    // ② PM 把 Sora 那条做成工单（plan 记工单号）→ 方案卡 → 再想想 → 池子里改回 kept，记从哪张工单放回
    await fam.pm('POST', '/projects', { opId: fam.op(), id: 'nweb', name: 'NWEB' });
    const sid = `I-${100000 + fromSora.id}`;
    const conv = await fam.pm('POST', `/ideas/${sid}/convert`, { opId: fam.op(), tickets: [{ project: 'nweb', title: '看海计划', said: ['周末去看海'], result: '定个方案' }] });
    assert.equal(conv.status, 201, JSON.stringify(conv.body));
    const ticket = conv.body.tickets[0].id;
    assert.equal(sora.ideas.get('1', fromSora.id).status, 'planned');
    assert.equal(sora.ideas.get('1', fromSora.id).plan_ref, ticket);
    const card = await fam.pm('POST', '/cards', { opId: fam.op(), ticket, kind: 'plan', todo: '定方案', ifNot: '先放着', try: { none: '无需试' }, reply: { mode: 'pass' } });
    assert.equal(card.status, 201, JSON.stringify(card.body));
    const cardId = card.body.card.id;
    r = await fam.owner.req('POST', `/api/collab/cards/${cardId}/rethink`, { json: { clientId: 'cid-rethink-1' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const back = sora.ideas.get('1', fromSora.id);
    assert.equal(back.status, 'kept');
    assert.equal(back.returned_from, ticket);
    assert.equal(fam.db.prepare('SELECT state FROM nweb_collab_card WHERE id=?').get(cardId).state, 'withdrawn');
    assert.equal(fam.db.prepare('SELECT state FROM nweb_collab_ticket WHERE id=?').get(ticket).state, 'dropped');
    // 已不在待批状态的卡再点：409
    r = await fam.owner.req('POST', `/api/collab/cards/${cardId}/rethink`, { json: { clientId: 'cid-rethink-2' } });
    assert.equal(r.status, 409);
    // 非方案卡不能再想想
    const t2 = await fam.pm('POST', '/tickets', { opId: fam.op(), project: 'nweb', title: '另一件事', said: ['x'], result: 'y' });
    const c2 = await fam.pm('POST', '/cards', { opId: fam.op(), ticket: t2.body.ticket.id, kind: 'proto', todo: 't', ifNot: 'n', try: { none: 'n' }, reply: { mode: 'pass' } });
    r = await fam.owner.req('POST', `/api/collab/cards/${c2.body.card.id}/rethink`, { json: {} });
    assert.equal(r.status, 409);
    // 没有灵感记着这张工单号的方案卡：新记一条
    const p2 = await fam.pm('POST', '/cards', { opId: fam.op(), ticket: t2.body.ticket.id, kind: 'plan', todo: 't', ifNot: 'n', try: { none: 'n' }, reply: { mode: 'pass' } });
    const before = sora.ideas.list('1', { status: 'all' }).length;
    r = await fam.owner.req('POST', `/api/collab/cards/${p2.body.card.id}/rethink`, { json: { clientId: 'cid-rethink-3' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(sora.ideas.list('1', { status: 'all' }).length, before + 1);

    // ③ PM：idea add 记一条（标题可不给）；idea return <T> 按工单放回；idea list 看池子
    let pr = await fam.pm('POST', '/ideas', { opId: fam.op(), text: '给 PM 的一句话' });
    assert.equal(pr.status, 201, JSON.stringify(pr.body));
    assert.equal(sora.ideas.list('1').some((x) => x.body === '给 PM 的一句话'), true);
    const t3 = await fam.pm('POST', '/tickets', { opId: fam.op(), project: 'nweb', title: '第三件事', said: ['x'], result: 'y' });
    const planned = sora.ideas.create('1', { body: '还没想好的事' });
    sora.ideas.plan('1', planned.id, { ref: t3.body.ticket.id });
    pr = await fam.pm('POST', '/ideas/return', { opId: fam.op(), ticket: t3.body.ticket.id });
    assert.equal(pr.status, 200, JSON.stringify(pr.body));
    assert.equal(sora.ideas.get('1', planned.id).status, 'kept');
    assert.equal(sora.ideas.get('1', planned.id).returned_from, t3.body.ticket.id);
    pr = await fam.pm('GET', '/ideas');
    assert.equal(pr.status, 200);
    assert.ok(pr.body.items.some((x) => x.poolId === planned.id));

    // 池子连不上：回 503 带一句话
    pool.state.down = true;
    r = await get('/api/collab/ideas');
    assert.equal(r.status, 503);
    assert.equal(r.body.error.code, 'ideas_down');
  } finally {
    pool.close();
  }
});
