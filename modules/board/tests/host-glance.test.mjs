import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily } from './fixtures/host.mjs';

// T-491: GET /api/collab/glance, what the Apple Watch face complications read (small view of the board pulse + board).
async function setup() {
  const clock = { t: Date.parse('2026-12-11T09:00:00Z') };
  const family = await hostFamily({ now: () => clock.t });
  const minted = await family.owner.req('POST', '/api/admin/collab/tokens', { json: { label: 'pulse' } });
  const put = async body => {
    const r = await family.app.request('/api/collab/pm/pulse', { method: 'PUT',
      headers: { authorization: `Bearer ${minted.body.token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  assert.equal((await family.pm('POST', '/projects', { opId: family.op(), id: 'sdgs', name: 'SDGs' })).status, 201);
  assert.equal((await family.pm('POST', '/projects', { opId: family.op(), id: 'dev', name: 'Developer' })).status, 201);
  const mk = async (project, title) => (await family.pm('POST', '/tickets', { opId: family.op(), project, title })).body.ticket;
  const a = await mk('sdgs', '日历'), b = await mk('dev', '手表'), c = await mk('dev', '另一张');
  const snap = (extra = {}) => ({ v: 1, generatedAt: new Date(clock.t).toISOString(), source: 'hermes-kanban',
    tickets: [
      { ticket: a.id, state: 'running', via: 'train', eta: null, ownerAt: '2026-12-11T18:00:00Z', late: { byMin: 360, reason: 'over_median' }, cards: [] },
      { ticket: b.id, state: 'running', via: 'train', eta: null, ownerAt: '2026-12-11T06:30:00Z', late: null, cards: [] },
      { ticket: c.id, state: 'ready', via: 'train', eta: null, ownerAt: '2026-12-11T10:00:00Z', late: null, cards: [] },
    ],
    quota: { accounts: [
      { provider: 'claude', id: 'c1', name: 'a@x.com', windows: [{ key: 'weekly', leftPct: 29, resetAt: null }, { key: '5h', leftPct: 80, resetAt: null }] },
      { provider: 'claude', id: 'c2', name: 'b@x.com', windows: [{ key: 'weekly', leftPct: 12, resetAt: null }] },
      { provider: 'openai', id: 'gpt1', name: 'g@x.com', windows: [{ key: 'weekly', leftPct: 64.4, resetAt: null }] },
      { provider: 'openai', id: 'gpt2', name: 'h@x.com', windows: null },
    ] },
    hosts: [{ name: 'CS', load: 49 }, { name: 'DXP', load: 30 }, { name: 'DS', load: null }],
    closedHourly: [9, 12, 8, 14, 11, 15, 13, 10, 16, 12, 18, 14, 15, 19, 17],
    system: { ok: true }, alerts: [], unavailable: [], ...extra });
  return { family, clock, put, snap, tickets: { a, b, c } };
}
const glance = family => family.owner.req('GET', '/api/collab/glance');

test('glance: with no pulse yet only the counts are there, everything else is null', async () => {
  const { family } = await setup();
  try {
    const r = await glance(family);
    assert.equal(r.status, 200);
    assert.equal(typeof r.body.waiting, 'number');
    for (const k of ['providers', 'releases', 'closed', 'hosts']) assert.equal(r.body[k], null, k);
  } finally { family.close(); }
});

test('glance: every vendor on its own, one release per project (latest ETA, worst lateness), closed per hour, machines with an unreachable one as null', async () => {
  const { family, put, snap } = await setup();
  try {
    assert.equal((await put(snap())).status, 200);
    const { body } = await glance(family);
    assert.deepEqual(body.providers.map(p => [p.id, p.left]), [['claude', 29], ['gpt', 64]]);   // each vendor: the account with most room, its lowest window
    assert.deepEqual(body.releases.map(r => [r.project, r.etaAt, r.lateMin]), [
      ['SDGs', '2026-12-11T18:00:00.000Z', 360], ['Developer', '2026-12-11T10:00:00.000Z', 0]]);
    assert.equal(body.closed.length, 15);
    assert.equal(body.closed.at(-1), 17);
    assert.deepEqual(body.hosts, [{ name: 'CS', load: 49 }, { name: 'DXP', load: 30 }, { name: 'DS', load: null }]);
    assert.ok(JSON.stringify(body).length < 1500, 'a small view');
  } finally { family.close(); }
});

test('glance: a forecast makes the vendor row carry the day it runs out and the two-letter account that comes back', async () => {
  const { family, put, snap } = await setup();
  try {
    const start = Date.parse('2026-12-11T09:00:00Z');
    const forecast = { at: 'x', start, horizon: 168, providers: [
      { id: 'claude', name: 'Claude', nowPct: 29, lines: { '*': { enabled: true, values: [], verdict: { ok: false, at: 60, gap: 8, who: 'SG' } } } },
      { id: 'gpt', name: 'GPT', nowPct: 64, lines: { '*': { enabled: true, values: [], verdict: { ok: true, min: 10, at: 100 } } } }] };
    const s = snap(); s.quota.forecast = forecast;
    assert.equal((await put(s)).status, 200);
    const { body } = await glance(family);
    assert.deepEqual(body.providers, [
      { id: 'claude', name: 'Claude', left: 29, emptyAt: new Date(start + 60 * 3600_000).toISOString(), who: 'SG' },
      { id: 'gpt', name: 'GPT', left: 64, emptyAt: null, who: null }]);
  } finally { family.close(); }
});

test('glance: a snapshot older than 30 minutes shows nothing, and bad hosts / closed lists are refused', async () => {
  const { family, clock, put, snap } = await setup();
  try {
    assert.equal((await put(snap({ hosts: [{ name: 'CS', load: 140 }] }))).status, 400);
    assert.equal((await put(snap({ hosts: [{ load: 1 }] }))).status, 400);
    assert.equal((await put(snap({ closedHourly: [1, -2] }))).status, 400);
    assert.equal((await put(snap({ closedHourly: {} }))).status, 400);
    assert.equal((await put(snap())).status, 200);
    clock.t += 31 * 60_000;
    const { body } = await glance(family);
    for (const k of ['providers', 'releases', 'closed', 'hosts']) assert.equal(body[k], null, k);
  } finally { family.close(); }
});

test('glance: live pulse forecast shape uses the enabled line and its short account, not the provider verdict or full name', async () => {
  const { family, put, snap, clock } = await setup();
  try {
    const forecast = { at: new Date(clock.t).toISOString(), start: clock.t, horizon: 168, providers: [
      { id: 'claude', name: 'Claude', nowPct: 17.8, verdict: { kind: 'unknown', bottom_at: null, line: null }, lines: {
        a: { enabled: false, verdict: { ok: false, at: 12, who: 'TT' } },
      } },
      { id: 'gpt', name: 'GPT', nowPct: 29, lines: {
        '*': { enabled: true, verdict: { ok: false, at: 25, gap: 10, who: 'SG', whoFull: 'synthetic@example.invalid' } },
      } },
    ] };
    assert.equal((await put(snap({ quota: { forecast } }))).status, 200);
    const { status, body } = await glance(family);
    assert.equal(status, 200);
    assert.deepEqual(body.providers, [
      { id: 'claude', name: 'Claude', left: 18, emptyAt: null, who: null },
      { id: 'gpt', name: 'GPT', left: 29, emptyAt: '2026-12-12T10:00:00.000Z', who: 'SG' },
    ]);
  } finally { family.close(); }
});

test('glance: a fresh null hourly block does not discard the other available blocks', async () => {
  const { family, put, snap } = await setup();
  try {
    assert.equal((await put(snap({ closedHourly: null }))).status, 200);
    const { status, body } = await glance(family);
    assert.equal(status, 200);
    assert.equal(body.closed, null);
    assert.equal(body.hosts.length, 3);
    assert.equal(body.hosts.at(-1).load, null);
    assert.equal(body.providers.length, 2);
    assert.equal(body.releases.length, 2);
  } finally { family.close(); }
});
