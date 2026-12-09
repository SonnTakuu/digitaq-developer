// T-275 返修（t_162f759e）：1 号（看板主人）没连宇点令牌，灵感页和 PM 命令照样能用（改用 DEV_IDEAS_PM_TOKEN，只到主人自己的池子）；别的人没连仍回 409，不借。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { poolFamily } from './fixtures/idea-pool.mjs';

test('主人没连令牌：灵感页与 PM 命令走 PM 令牌；没配 PM 令牌则 409；成员不借', async () => {
  const pool = await poolFamily(), { fam, ideas } = pool;
  try {
    const ownerId = fam.db.prepare("SELECT id FROM user WHERE username='owner'").get().id;
    fam.app.tyddLinks.unlink(ownerId);
    ideas.create('1', { body: '搬迁前就在的一条' });
    // 没配 PM 令牌：照旧 409
    let r = await fam.owner.req('GET', '/api/collab/ideas');
    assert.equal(r.status, 409);
    process.env.DEV_IDEAS_PM_TOKEN = 'tok-1';
    // 灵感页
    r = await fam.owner.req('GET', '/api/collab/ideas');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.ideas.length, 1);
    // PM 命令：list / add
    r = await fam.pm('GET', '/ideas');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.items.length, 1);
    r = await fam.pm('POST', '/ideas', { opId: fam.op(), text: 'PM 记的一条' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(ideas.list('1').length, 2);
    // 成员没连：不借主人的 PM 令牌
    r = await fam.member.req('GET', '/api/ideas/v1?status=all');
    assert.equal(r.status, 409);
    assert.equal(r.body.error.code, 'connect_not_linked');
  } finally { delete process.env.DEV_IDEAS_PM_TOKEN; pool.close(); }
});
