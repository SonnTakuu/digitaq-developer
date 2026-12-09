import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily } from './fixtures/host.mjs';

// T-156 返工五：新建原型（不挂工单）；agent（令牌标签 advisor）两个路径都能开，匿名不行，别的标签的令牌不行。
test('new prototype without a ticket: Owner session, advisor token on both paths; anonymous and other labels refused', async () => {
  const family = await hostFamily();
  try {
    const mint = async label => (await family.owner.req('POST', '/api/admin/collab/tokens', { json: { label } })).body.token;
    const advTok = await mint('advisor'), svTok = await mint('supervisor');
    const post = (path, tok, body) => family.app.request(path, { method: 'POST', headers: { ...(tok ? { authorization: 'Bearer ' + tok } : {}), 'content-type': 'application/json' }, body: JSON.stringify(body) })
      .then(async r => ({ status: r.status, body: await r.json().catch(() => null) }));
    const own = await family.owner.req('POST', '/api/collab/adv/polish', { json: { title: '我画的' } });
    assert.equal(own.status, 200, JSON.stringify(own.body));
    assert.equal(own.body.created, true); assert.equal(own.body.advisor.kind, 'polish'); assert.equal(own.body.advisor.title, '我画的'); assert.equal(own.body.advisor.ticket, undefined);
    const a1 = await post('/api/collab/adv/polish', advTok, { title: 'agent 画的' });
    assert.equal(a1.status, 200, JSON.stringify(a1.body)); assert.equal(a1.body.advisor.title, 'agent 画的');
    const a2 = await post('/api/collab/pm/adv/polish', advTok, { title: '走命令的路' });
    assert.equal(a2.status, 200, JSON.stringify(a2.body));
    assert.notEqual(a1.body.advisor.id, a2.body.advisor.id);
    assert.equal((await post('/api/collab/adv/polish', null, { title: 'x' })).status, 401);   // 匿名：登录那一关
    assert.equal((await post('/api/collab/adv/polish', 'nwcp_wrong', { title: 'x' })).status, 401);
    assert.equal((await post('/api/collab/adv/polish', svTok, { title: 'x' })).status, 403);
    assert.equal((await post('/api/collab/pm/adv/polish', svTok, { title: 'x' })).status, 403);
    assert.equal((await post('/api/collab/adv/polish', advTok, {})).status, 400);   // 没标题
    // 起点写成第一版文档；改一处字；出图的文件路径格式不对＝404
    const put = await family.app.request(`/api/collab/pm/adv/${a2.body.advisor.id}/doc`, { method: 'PUT', headers: { authorization: 'Bearer ' + advTok, 'content-type': 'application/json' },
      body: JSON.stringify({ opId: 'test-doc-0001', baseRev: 0, root: { id: 'n1', t: 'NavigationStack', p: { title: '新页面' }, c: [] }, notes: [], title: '走命令的路' }) });
    assert.equal(put.status, 200, await put.clone().text());
    const bad = await family.app.request(`/api/collab/pm/adv/${a2.body.advisor.id}/doc/shot/1/..%2Fx.png`, { headers: { authorization: 'Bearer ' + advTok } });
    assert.equal(bad.status, 404);
  } finally { family.close(); }
});
