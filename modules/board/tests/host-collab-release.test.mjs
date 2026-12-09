import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hostFamily } from './fixtures/host.mjs';

async function setup(t, options) {
  const f = await hostFamily(options);
  t.after(f.close);
  const project = await f.pm('POST', '/projects', { opId: f.op(), id: 'nweb', name: 'NWEB' });
  assert.equal(project.status, 201);
  return f;
}

test('PM can create and update release fields through the existing ticket API', async t => {
  const f = await setup(t);
  const values = {
    release: '0.13.0', releaseFrom: '0.12.1',
    workload: { size: 'm', text: '约 1 小时', done: 2, total: 3, stuck: '' },
    releaseRequest: { action: 'urgent', at: '2026-11-25T07:46:00.000Z', state: 'pending', note: null },
    releaseSuggest: { to: '0.14.0', reason: '另一组先做' },
  };
  const created = await f.pm('POST', '/tickets', { opId: f.op(), project: 'nweb', title: '排版', ...values });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const path = `/tickets/${created.body.ticket.id}`;
  const read = async () => (await f.owner.req('GET', `/api/collab${path}`)).body.ticket;
  for (const [key, value] of Object.entries(values)) assert.deepEqual((await read())[key], value);
  const invalid = await f.pm('PATCH', path, { opId: f.op(), workload: { ...values.workload, done: 4 } });
  assert.equal(invalid.status, 400);
  const cleared = Object.fromEntries(Object.keys(values).map(key => [key, null]));
  assert.equal((await f.pm('PATCH', path, { opId: f.op(), ...cleared })).status, 200);
  for (const key of Object.keys(values)) assert.equal((await read())[key], null);
});

test('Owner release requests reach the PM once each without moving the ticket', async t => {
  const f = await setup(t);
  const ticket = (await f.pm('POST', '/tickets', { opId: f.op(), project: 'nweb', title: '排版', release: '0.13.0' })).body.ticket;
  const path = `/api/tickets/${ticket.id}/release-request`;
  assert.equal((await f.member.req('POST', path, { json: { action: 'urgent' } })).status, 404);
  const want = ['加急，下一版就发', '缓发', '撤回缓发'];
  for (const [i, action] of ['urgent', 'defer', 'cancel'].entries()) {
    const res = await f.owner.req('POST', path, { json: { action } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const read = (await f.owner.req('GET', `/api/collab/tickets/${ticket.id}`)).body.ticket;
    assert.equal(read.release, '0.13.0');
    if (action === 'cancel') assert.equal(read.releaseRequest, null);
    else assert.deepEqual(read.releaseRequest, { action, state: 'pending', at: res.body.ticket.releaseRequest.at, note: null });
    const inbox = (await f.pm('GET', '/inbox')).body.items;
    assert.equal(inbox.length, i + 1);
    assert.deepEqual(inbox.map(e => [e.kind, e.ctx.id, e.say.text]).sort(), want.slice(0, i + 1).map(text => ['say', ticket.id, `${ticket.id}：${text}`]).sort());
  }
  assert.equal((await f.owner.req('POST', path, { json: { action: 'cancel' } })).status, 409);
  assert.equal((await f.pm('GET', '/inbox')).body.items.length, 3);
});

test('Accepting and undoing a suggestion restore the original schedule, including an unassigned version', async t => {
  const f = await setup(t);
  const tkt = (await f.pm('POST', '/tickets', { opId: f.op(), project: 'nweb', title: '排版', releaseFrom: '0.12.0', releaseSuggest: { to: '0.14.0', reason: '错峰' } })).body.ticket;
  const action = name => f.owner.req('POST', `/api/tickets/${tkt.id}/release-suggest/${name}`);
  const schedule = async () => {
    const { release, releaseFrom } = (await f.pm('GET', `/tickets/${tkt.id}`)).body.ticket;
    return [release, releaseFrom];
  };
  assert.equal((await action('undo')).status, 409);
  assert.equal((await action('accept')).status, 200);
  assert.deepEqual(await schedule(), ['0.14.0', null]);
  assert.equal((await action('accept')).status, 200);
  f.reopen();
  assert.equal((await action('undo')).status, 200);
  assert.deepEqual(await schedule(), [null, '0.12.0']);
  assert.equal((await action('accept')).status, 200);
  assert.equal((await f.pm('PATCH', `/tickets/${tkt.id}`, { opId: f.op(), release: '0.15.0' })).status, 200);
  assert.equal((await action('undo')).status, 409);
  assert.deepEqual(await schedule(), ['0.15.0', null]);
});

test('Board reads a real version endpoint every ten minutes and retains the last value when offline', async t => {
  const server = createServer((req, res) => {
    assert.equal(req.url, '/version.json');
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ version: '0.12.0' }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const stop = () => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
  t.after(() => server.listening && stop());
  const url = `http://127.0.0.1:${server.address().port}/version.json`;
  t.mock.timers.enable({ apis: ['setInterval'] });
  const f = await setup(t, { collabExtra: { productVersions: [{ id: 'developer', name: 'Developer', url }] } });
  const get = async () => (await f.owner.req('GET', '/api/collab/board')).body;
  const expected = stale => [{ id: 'developer', name: 'Developer', prodVersion: '0.12.0', stale, era: 'old', legacyMax: '0.12.0' }];
  async function until(stale) {
    for (let i = 0; i < 100; i++) {
      const data = await get();
      if (data.products?.[0]?.prodVersion && data.products[0].stale === stale) return data;
      await delay(10);
    }
    assert.fail(`Version cache did not reach stale=${stale}`);
  }
  const fresh = await until(false);
  assert.deepEqual(fresh.products, expected(false));
  assert.deepEqual((await f.owner.req('GET', '/api/collab')).body.products, expected(false));
  await stop(); // closed loopback socket, not a mocked fetch failure
  t.mock.timers.tick(599_999);
  assert.deepEqual((await get()).products, expected(false));
  t.mock.timers.tick(1);
  const stale = await until(true);
  assert.ok(stale.version > fresh.version);
  assert.deepEqual(stale.products, expected(true));
  const delta = (await f.owner.req('GET', `/api/collab/board?since=${fresh.version}`, { headers: { 'if-none-match': `"${fresh.version}"` } })).body;
  assert.equal(delta.delta, true);
  assert.deepEqual(delta.products, expected(true));
});
test('Goal and App build are PM fields; the highest percentage stays when the live one drops', async t => {
  const f = await setup(t);
  const tkt = (await f.pm('POST', '/tickets', { opId: f.op(), project: 'nweb', type: 'bug', title: '分组', goal: '素材库与原型设计器', appBuild: true })).body.ticket;
  const read = async () => (await f.owner.req('GET', `/api/collab/tickets/${tkt.id}`)).body.ticket;
  const lane = (id, state) => f.pm('PUT', `/tickets/${tkt.id}/lanes/${id}`, { opId: f.op(), kind: 'hermes', title: id, state, phase: 'build' });
  let r = await read();
  assert.equal(r.goal, '素材库与原型设计器');
  assert.equal(r.appBuild, true);
  assert.equal(r.progressMax, 0);
  for (const bad of [{ goal: ' ' }, { goal: 'x'.repeat(41) }, { appBuild: 'yes' }]) assert.equal((await f.pm('PATCH', `/tickets/${tkt.id}`, { opId: f.op(), ...bad })).status, 400);
  assert.equal((await lane('L1', 'doing')).status, 200);
  assert.equal((await lane('L2', 'done')).status, 200);
  assert.equal((await read()).progressMax, 38);   // no plan / prototype: build 75 × 1/2
  await lane('L1', 'done');
  assert.equal((await read()).progressMax, 75);
  await lane('L3', 'todo');                         // more work found: live 50, the highest stays
  r = await read();
  assert.equal(r.progressMax, 75);
  assert.equal(f.db.prepare('SELECT progress_max FROM nweb_collab_ticket WHERE id=?').get(tkt.id).progress_max, 75);   // kept, not only worked out on read
  assert.equal((await f.owner.req('GET', '/api/collab/board')).body.tickets.find(x => x.id === tkt.id).progressMax, 75);
  assert.equal((await f.pm('PATCH', `/tickets/${tkt.id}`, { opId: f.op(), goal: null, appBuild: false })).status, 200);
  r = await read();
  assert.equal(r.goal, null);
  assert.equal(r.appBuild, false);
});

test('T-395: SDK reads its version from a file as new-era; an old product turns new when its live number drops', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'sdkv-')), file = join(dir, 'version.json');
  t.after(() => rm(dir, { recursive: true, force: true }));
  process.env.NWEB_T395_FILE = file;
  t.after(() => { delete process.env.NWEB_T395_FILE; });
  let live = '0.138.0';
  const server = createServer((req, res) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ version: live })));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.close(); server.closeAllConnections(); });
  await writeFile(file, JSON.stringify({ version: '0.2.6' }));
  t.mock.timers.enable({ apis: ['setInterval'] });
  const url = `http://127.0.0.1:${server.address().port}/version.json`;
  const f = await setup(t, { collabExtra: { productVersions: [{ id: 'developer', name: 'Developer', url, legacyMax: '0.138.0' },
    { id: 'sdk', name: 'SDK', era: 'new', fileEnv: 'NWEB_T395_FILE' }, { id: 'sdgs', name: 'SDGs', era: 'new', fileEnv: 'NWEB_T395_NONE' }] } });
  const get = async () => Object.fromEntries((await f.owner.req('GET', '/api/collab/board')).body.products.map(p => [p.id, p]));
  async function until(check) {
    for (let i = 0; i < 100; i++) { const p = await get(); if (check(p)) return p; await delay(10); }
    assert.fail('version cache did not settle');
  }
  const a = await until(p => p.sdk.prodVersion && p.developer.prodVersion);
  assert.deepEqual([a.sdk.prodVersion, a.sdk.era, a.sdk.stale], ['0.2.6', 'new', false]);
  assert.deepEqual([a.developer.prodVersion, a.developer.era, a.developer.legacyMax], ['0.138.0', 'old', '0.138.0']);
  assert.deepEqual([a.sdgs.prodVersion, a.sdgs.era, a.sdgs.stale], [null, 'new', true]);
  live = '0.2.0';
  t.mock.timers.tick(600_000);
  const b = await until(p => p.developer.prodVersion === '0.2.0');
  assert.deepEqual([b.developer.era, b.developer.legacyMax], ['new', '0.138.0']);
});
