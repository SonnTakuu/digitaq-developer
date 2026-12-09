import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily } from './fixtures/host.mjs';

const pmGet = (family, path, token = family.token) => family.app.request(path, { headers: { authorization: `Bearer ${token}` } });

test('digest HTTP: Owner session and PM token reach it, others do not; prose and draft are PM-only; 422 stores nothing', async () => {
  const family = await hostFamily();
  try {
    assert.equal((await family.pm('POST', '/projects', { opId: family.op(), id: 'nweb', name: 'NWEB' })).status, 201);
    const made = await family.pm('POST', '/tickets', { opId: family.op(), project: 'nweb', title: '简报测试', said: ['说的话'], flow: 'rule' });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const id = made.body.ticket.id;
    // access
    assert.equal((await family.app.request('/api/digest')).status, 401);
    assert.equal((await family.member.req('GET', '/api/digest')).status, 404);
    assert.equal((await pmGet(family, '/api/digest', 'nwcp_wrong-token-value-1234')).status, 401);
    const own = await family.owner.req('GET', '/api/digest?range=today');
    assert.equal(own.status, 200, JSON.stringify(own.body));
    assert.deepEqual(own.body.projects.map(p => p.key), ['nweb', 'developer', 'tydd', 'mini', 'hermes']);
    assert.equal(own.body.totals.started, 1);
    assert.equal((await family.owner.req('GET', '/api/digest?range=week')).status, 400);
    // draft / prose are PM only
    assert.equal((await family.owner.req('GET', '/api/digest/draft')).status, 404);
    const draftRes = await pmGet(family, '/api/digest/draft');
    assert.equal(draftRes.status, 200);
    const draft = await draftRes.json();
    const put = (body, token = family.token) => family.app.request(`/api/digest/${draft.id}/prose`, { method: 'PUT', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const factId = draft.projects[0].groups.started[0].id;
    const good = { factsRev: draft.factsRev, summary: '新开了 1 件', items: { [factId]: '新开一件' }, model: 'test' };
    assert.equal((await family.app.request(`/api/digest/${draft.id}/prose`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(good) })).status, 401);
    assert.equal((await family.owner.req('PUT', `/api/digest/${draft.id}/prose`, { json: good })).status, 404);
    assert.equal((await put({ ...good, items: { ...good.items, extra: 'x' } })).status, 422);
    assert.equal((await put({ ...good, items: {} })).status, 422);
    assert.equal((await put({ ...good, summary: '新开了 9 件' })).status, 422);
    assert.equal((await (await pmGet(family, '/api/digest/draft')).json()).prose, null);
    assert.equal((await put(good)).status, 200);
    assert.equal((await (await pmGet(family, '/api/digest/draft')).json()).prose.summary, '新开了 1 件');
    // seen + history; PM token keeps its own account
    const since = await family.owner.req('GET', '/api/digest?range=since');
    assert.equal(since.body.prose.summary, '新开了 1 件');
    assert.equal((await family.owner.req('POST', '/api/digest/seen', { json: { id: since.body.id } })).status, 200);
    const again = await family.owner.req('GET', '/api/digest?range=since');
    assert.equal(again.body.reused, true);
    assert.equal(again.body.id, since.body.id);
    const days = await family.owner.req('GET', '/api/digest/history/days');
    assert.equal(days.body.days.length, 1);
    const hist = await family.owner.req('GET', `/api/digest/history?day=${days.body.days[0]}`);
    assert.equal(hist.body.items[0].id, since.body.id);
    assert.equal((await (await pmGet(family, '/api/digest/history/days')).json()).days.length, 0);
    assert.equal((await family.owner.req('POST', '/api/digest/seen', { json: { id: 'nope' } })).status, 404);
    // no push, no unread, nothing in chat or the PM inbox
    assert.equal(family.db.prepare('SELECT count(*) n FROM nweb_collab_message').get().n, 0);
    assert.equal(family.db.prepare("SELECT count(*) n FROM nweb_collab_inbox WHERE kind NOT IN ('project_new')").get().n, 0);
    assert.equal(family.db.prepare('SELECT count(*) n FROM nweb_collab_change').get().n >= 1, true);
    void id;
  } finally {
    family.close();
  }
});
