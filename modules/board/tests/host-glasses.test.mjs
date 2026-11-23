import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily } from './fixtures/host.mjs';

async function pair(family, who = family.owner) {
  const start = await family.app.request('/api/glasses/pair', { method: 'POST' });
  assert.equal(start.status, 200);
  const { code, pairId } = await start.json();
  assert.match(code, /^\d{6}$/);
  const poll = () => family.app.request('/api/glasses/pair/poll', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pairId }) });
  assert.deepEqual(await (await poll()).json(), { status: 'pending' });
  const approved = await who.req('POST', '/api/glasses/pair/approve', { json: { code } });
  const done = await poll();
  return { approved, done, code, pairId, poll };
}
const glassesReq = (family, token, method, path, json) => family.app.request(path, {
  method, headers: { 'x-glasses-token': token, origin: 'null', ...(json ? { 'content-type': 'application/json' } : {}) },
  body: json ? JSON.stringify(json) : undefined,
});

test('glasses pairing: Owner approves the code once, the token reads the board and answers a card, nothing else', async () => {
  const family = await hostFamily();
  try {
    const { approved, done, poll } = await pair(family);
    assert.equal(approved.status, 200, JSON.stringify(approved.body));
    const { status, token } = await done.json();
    assert.equal(status, 'ok');
    assert.match(token, /^nwgl_/);
    assert.equal((await poll()).status, 404, 'the token is handed out only once');

    assert.equal((await glassesReq(family, token, 'GET', '/api/collab')).status, 200);
    assert.equal((await glassesReq(family, token, 'GET', '/api/collab/board?project=all')).status, 200);
    for (const [m, p] of [['GET', '/api/auth/sessions'], ['GET', '/api/settings'], ['GET', '/api/admin/collab/tokens'], ['GET', '/api/collab/tickets'], ['POST', '/api/glasses/pair/approve']]) {
      assert.equal((await glassesReq(family, token, m, p)).status, 403, `${m} ${p}`);
    }
    assert.equal((await glassesReq(family, 'nwgl_wrong', 'GET', '/api/collab')).status, 401);
    // The token is not accepted as a cookie.
    assert.equal((await family.app.request('/api/collab', { headers: { cookie: `nweb_sid=${token}` } })).status, 401);

    assert.equal((await family.pm('POST', '/projects', { opId: family.op(), id: 'nweb', name: 'NWEB' })).status, 201);
    const ticket = (await family.pm('POST', '/tickets', { opId: family.op(), project: 'nweb', title: '眼镜合成工单' })).body.ticket;
    const card = (await family.pm('POST', '/cards', { opId: family.op(), ticket: ticket.id, kind: 'unblock', todo: '选一个', ifNot: '暂停', see: {}, try: { none: '无需试' },
      reply: { mode: 'choice', options: [{ key: 'A', title: '甲' }, { key: 'B', title: '乙', rec: true }] } })).body.card;
    const reply = await glassesReq(family, token, 'POST', `/api/collab/cards/${card.id}/reply`, { clientId: 'glasses-synthetic-1', rev: card.rev, ok: true, choice: 'B' });
    assert.equal(reply.status, 200, await reply.clone().text());
    const board = await (await glassesReq(family, token, 'GET', '/api/collab/board?project=all')).json();
    assert.equal(board.cards.find(c => c.id === card.id).answer.choice, 'B');

    // Listed among the Owner's devices; signing it out there revokes the token.
    const devices = (await family.owner.req('GET', '/api/auth/sessions')).body.items;
    const g = devices.find(d => /Rokid Glasses/.test(d.userAgent));
    assert.ok(g);
    assert.equal((await family.owner.req('DELETE', `/api/auth/sessions/${g.id}`)).status, 200);
    assert.equal((await glassesReq(family, token, 'GET', '/api/collab')).status, 401);
  } finally {
    family.close();
  }
});

test('glasses pairing: a wrong code is refused and only a browser session can approve', async () => {
  const family = await hostFamily();
  try {
    assert.equal((await family.owner.req('POST', '/api/glasses/pair/approve', { json: { code: '12345' } })).status, 404);
    assert.equal((await family.app.request('/api/glasses/pair/approve', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"code":"000000"}' })).status, 401);
    const probe = await family.app.request('/api/glasses/probe?from=test&net=bluetooth&evil=<x>');
    assert.equal(probe.status, 200);
    const recent = (await family.owner.req('GET', '/api/glasses/probe/recent')).body.items;
    assert.equal(recent[0].net, 'bluetooth');
    assert.equal(recent[0].evil, undefined);
    assert.equal((await family.app.request('/api/glasses/probe/recent')).status, 401);
  } finally {
    family.close();
  }
});
