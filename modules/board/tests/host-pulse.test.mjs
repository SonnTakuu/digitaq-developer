import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily, say } from './fixtures/host.mjs';

// Board pulse v2: the Mac pushes the newest "运行状况" snapshot with a pulse (or supervisor) token; the Owner's board read carries it,
// and "your recent instructions" are joined from this server's own inbox at read time.
async function setup() {
  const clock = { t: Date.parse('2026-11-26T00:00:00Z') };
  const family = await hostFamily({ now: () => clock.t });
  const minted = await family.owner.req('POST', '/api/admin/collab/tokens', { json: { label: 'pulse' } });
  assert.equal(minted.status, 201);
  const put = async (body, token = minted.body.token) => {
    const r = await family.app.request('/api/collab/pm/pulse', { method: 'PUT',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const snap = (extra = {}) => ({ v: 1, generatedAt: new Date(clock.t).toISOString(), source: 'hermes-kanban',
    lanes: { max: 24, maxPerRole: 10, target: 16, running: 3, ready: 1, roles: [{ role: 'dev', running: 2, ready: 1 }, { role: 'proto', running: 1, ready: 0 }] },
    tickets: [{ ticket: 'T-001', state: 'running', via: 'train', eta: null, ownerAt: null, late: null, noEta: 'over_median',
      cards: [{ id: 't_aaaa0001', role: 'dev', status: 'running' }] }],
    trains: { hours: [7, 13, 19], next: '2026-11-25T22:00:00Z' }, quota: { accounts: [] }, system: { ok: true }, alerts: [], unavailable: [], ...extra });
  return { family, clock, put, snap, token: minted.body.token };
}

test('pulse: only a pulse / supervisor token writes it, bad shapes are refused, secrets are refused', async () => {
  const { family, put, snap } = await setup();
  try {
    assert.equal((await family.owner.req('GET', '/api/collab/board')).body.pulse, null);
    assert.equal((await put(snap(), family.token)).status, 403);   // the PM's token may read but not write it
    assert.equal((await put({ ...snap(), extra: 1 })).status, 400);
    assert.equal((await put({ ...snap(), v: 2 })).status, 400);
    assert.equal((await put({ ...snap(), generatedAt: '2026-11-20T00:00:00Z' })).status, 400);
    assert.equal((await put({ ...snap(), tickets: {} })).status, 400);
    assert.equal((await put(snap({ unavailable: [{ block: 'x', why: 'token nwcp_abcdefghijklmnopqrstuv' }] }))).status, 422);
    const ok = await put(snap());
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.announced, true);
    const read = await family.pm('GET', '/pulse');
    assert.equal(read.status, 200);
    assert.equal(read.body.pulse.lanes.target, 16);
    // without a token: nothing
    const anon = await family.app.request('/api/collab/pm/pulse');
    assert.equal(anon.status, 401);
    // a supervisor token may write it too
    const sv = await family.owner.req('POST', '/api/admin/collab/tokens', { json: { label: 'supervisor' } });
    assert.equal((await put(snap(), sv.body.token)).status, 200);
  } finally { family.close(); }
});

test('pulse: rides on the Owner board read, bumps the version only when it changed or every 4 minutes', async () => {
  const { family, clock, put, snap } = await setup();
  try {
    const v0 = (await family.owner.req('GET', '/api/collab/board')).body.version;
    assert.equal((await put(snap())).body.announced, true);
    const b1 = (await family.owner.req('GET', '/api/collab/board')).body;
    assert.equal(b1.version, v0 + 1);
    assert.equal(b1.pulse.lanes.running, 3);
    assert.equal(b1.pulse.receivedAt, new Date(clock.t).toISOString());
    clock.t += 60_000;
    assert.equal((await put(snap())).body.announced, false);   // same content a minute later: stored, not announced
    assert.equal((await family.owner.req('GET', '/api/collab/board')).body.version, v0 + 1);
    clock.t += 200_000;
    assert.equal((await put(snap())).body.announced, true);    // unchanged but 4+ minutes since the last announcement
    clock.t += 1000;
    assert.equal((await put(snap({ lanes: { max: 24, running: 4 } }))).body.announced, true);
    const delta = (await family.owner.req('GET', `/api/collab/board?since=${v0 + 1}`)).body;
    assert.equal(delta.delta, true);
    assert.equal(delta.pulse.lanes.running, 4);
    // a member never sees the board, pulse or not
    assert.equal((await family.member.req('GET', '/api/collab/board')).status, 404);
  } finally { family.close(); }
});

test('pulse: his recent words show not taken (minutes), taken by the PM, then the executing role from the snapshot', async () => {
  const { family, clock, put, snap } = await setup();
  try {
    assert.equal((await family.pm('POST', '/projects', { opId: family.op(), id: 'developer', name: 'Developer' })).status, 201);
    const t = (await family.pm('POST', '/tickets', { opId: family.op(), project: 'developer', title: '栏头收起', flow: 'full', said: ['栏头点一下收起'] })).body.ticket;
    assert.equal(t.id, 'T-001');
    const boot = (await family.owner.req('GET', '/api/collab')).body;
    assert.equal((await say(family.owner, boot.homeConvUid, '看板栏头点一下要能收起这一栏，其余栏加宽，四种宽度都要试过，手机竖屏和横屏也都要截图给我看')).status, 201);
    await put(snap({ tickets: [] }));
    clock.t += 6 * 60_000;
    let ins = (await family.owner.req('GET', '/api/collab/board')).body.pulse.instructions;
    assert.equal(ins.length, 1);
    assert.equal(ins[0].kind, 'request');
    assert.equal(ins[0].state, 'waiting');
    assert.equal(ins[0].waitingMin, 6);
    assert.ok(ins[0].text.endsWith('…') && ins[0].text.length === 41);

    const item = (await family.pm('GET', '/inbox?take=1')).body.items[0];
    ins = (await family.owner.req('GET', '/api/collab/board')).body.pulse.instructions;
    assert.deepEqual([ins[0].state, ins[0].role], ['running', 'pm']);

    assert.equal((await family.pm('POST', '/inbox/ack', { seqs: [item.seq], result: { tickets: ['T-001'] } })).status, 200);
    ins = (await family.owner.req('GET', '/api/collab/board')).body.pulse.instructions;
    assert.equal(ins[0].state, 'accepted');            // the snapshot has no card for T-001 yet
    await put(snap());                                 // now a dev card is running on T-001
    ins = (await family.owner.req('GET', '/api/collab/board')).body.pulse.instructions;
    assert.deepEqual([ins[0].state, ins[0].role, ins[0].ticket], ['running', 'dev', 'T-001']);
    await put(snap({ tickets: [{ ticket: 'T-001', state: 'ready', cards: [{ id: 't_b', role: 'proto', status: 'ready', queuePos: 2 }] }] }));
    ins = (await family.owner.req('GET', '/api/collab/board')).body.pulse.instructions;
    assert.deepEqual([ins[0].state, ins[0].role, ins[0].queuePos], ['queued', 'proto', 2]);
    clock.t += 2 * 3600_000;                           // older than 2 hours: gone
    await put(snap());
    assert.equal((await family.owner.req('GET', '/api/collab/board')).body.pulse.instructions.length, 0);
  } finally { family.close(); }
});
