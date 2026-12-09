// T-275 返修：灵感按当前登录人读写，不取看板主人的令牌。两个隔离测试身份（sub 1＝owner、sub 2＝member）各有不同的池子。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { poolFamily } from './fixtures/idea-pool.mjs';

test('GET /api/ideas/v1 按当前会话身份读各自完整池；未登录拒绝；未绑定不借主人令牌；空池返回空集；本人写入只进本人池', async () => {
  const pool = await poolFamily(), { fam, ideas } = pool;
  try {
    const ids = (r) => r.body.items.map((x) => x.id).sort((a, b) => a - b);
    const a1 = ideas.create('1', { body: '主人的一' }), a2 = ideas.create('1', { body: '主人的二' });
    const memberId = fam.users.member.id;

    // 未登录：拒绝
    const anon = await fam.app.request('/api/ideas/v1?status=all');
    assert.equal(anon.status, 401);

    // member 还没连令牌：不借 owner 的，回 409
    let r = await fam.member.req('GET', '/api/ideas/v1?status=all');
    assert.equal(r.status, 409);
    assert.equal(r.body.error.code, 'connect_not_linked');

    // member 连上、池子是空的：空集
    fam.app.tyddLinks.link(memberId, '2', { accessToken: 'tok-2', refreshToken: null, expiresAt: Math.floor(Date.now() / 1000) + 3600 });
    r = await fam.member.req('GET', '/api/ideas/v1?status=all');
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.items, []);

    // 各有不同非空样本：各读各的完整 ID 集
    const b1 = ideas.create('2', { body: '成员的一' }), b2 = ideas.create('2', { body: '成员的二' }), b3 = ideas.create('2', { body: '成员的三' });
    ideas.update('2', b3.id, { status: 'archived' });
    r = await fam.member.req('GET', '/api/ideas/v1?status=all');
    assert.deepEqual(ids(r), [b1.id, b2.id, b3.id].sort((a, b) => a - b));
    assert.deepEqual(r.body.items.map((x) => x.body).sort(), ['成员的一', '成员的三', '成员的二']);
    r = await fam.owner.req('GET', '/api/ideas/v1?status=all');
    assert.deepEqual(ids(r), [a1.id, a2.id].sort((a, b) => a - b));

    // 本人写入：owner 在看板记一条 → 进 sub 1 的池，不进 sub 2 的
    const w = await fam.owner.req('POST', '/api/collab/ideas', { json: { clientId: 'cid-per-user-1', text: '主人新记的' } });
    assert.equal(w.status, 201);
    assert.equal(ideas.list('1', { status: 'all' }).length, 3);
    assert.equal(ideas.list('2', { status: 'all' }).length, 3);
    // 看板原接口仍是原格式
    r = await fam.owner.req('GET', '/api/collab/ideas');
    assert.deepEqual(r.body.ideas.map((x) => x.poolId).sort(), [a1.id, a2.id, w.body.idea.poolId].sort());
    assert.equal(r.body.ideas[0].state !== undefined, true);

    // 主人的看板读取不会读到成员的池
    assert.equal(r.body.ideas.some((x) => [b1.id, b2.id].includes(x.poolId) && x.text.startsWith('成员')), false);
  } finally {
    pool.close();
  }
});
