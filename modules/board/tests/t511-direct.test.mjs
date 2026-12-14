import { fork } from 'node:child_process';
import test from 'node:test';
import { generateKeyPairSync, sign } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { hostFamily } from './fixtures/host.mjs';
import { parseCollabConfig } from '../server/collab/config.mjs';

test('unconfigured source preserves the board without implying unassigned or acknowledged', async t => {
  const { directOwners } = parseCollabConfig({});
  const fam = await hostFamily({ collabExtra: { directOwners } });
  t.after(() => fam.close());
  for (const route of ['glasses-board', 'glance', 'watch']) {
    assert.equal((await fam.owner.req('GET', `/api/collab/${route}`)).status, 200);
  }
  for (const res of [await fam.owner.req('GET', '/api/collab/board?since=0', { headers: { 'if-none-match': '"0"' } }),
    await fam.pm('GET', '/board')]) {
    assert.equal(res.status, 200);
    assert.equal(res.body.releaseOwnersStatus, 'unavailable');
    assert.equal(res.body.releaseOwnersReason, '未配置');
    assert.ok(Array.isArray(res.body.tickets));
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.ok(!Object.hasOwn(res.body, 'releaseOwners'));
  }
});

function profile(mode) {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const formal = mode === 'formal';
  const url = `http://10.0.0.1:${formal ? 4481 : 4480}/owners.json`;
  const kid = formal ? 'bo-f1' : 'bo-w1';
  const source = formal ? 'dxp-bo-fwriter' : 'dxp-bo-writer';
  const prefix = `NWEB_BOARD_OWNERS_${mode.toUpperCase()}_`;
  const env = { NWEB_BOARD_OWNERS: mode, [prefix + 'URL']: url, [prefix + 'KID']: kid,
    [prefix + 'SOURCE']: source,
    [prefix + 'PUBLIC']: Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url').toString('base64') };
  return { privateKey, publicKey, env, url, kid, source, prefix };
}
const config = env => parseCollabConfig(env).directOwners;

test('only a complete, exclusive, pinned profile enables a reader', () => {
  const a = profile('formal'), b = profile('isolated');
  for (const [selected, other] of [[a, b], [b, a]]) {
    const { env, prefix, publicKey, url, kid, source } = selected;
    const reader = config(env);
    assert.equal(reader.url, url);
    assert.equal(reader.kid, kid);
    assert.equal(reader.source, source);
    assert.ok(publicKey.equals(reader.publicKey));
    for (const field of ['URL', 'KID', 'SOURCE', 'PUBLIC']) {
      const name = prefix + field, foreign = other.prefix + field;
      const missing = { ...env };
      delete missing[name];
      for (const invalid of [missing, { ...env, [foreign]: other.env[foreign] },
        { ...env, [name]: field === 'PUBLIC' ? 'bad' : other.env[foreign] }]) {
        assert.deepEqual(config(invalid), { reason: '配置错误' });
      }
    }
    for (const mode of ['direct', 'off', '', 'unknown']) {
      assert.deepEqual(config({ ...env, NWEB_BOARD_OWNERS: mode }), { reason: '配置错误' });
    }
    assert.deepEqual(config({ ...env, NWEB_BOARD_OWNERS_PUBLIC: 'legacy' }), { reason: '配置错误' });
  }
  assert.deepEqual(config({}), { reason: '未配置' });
  assert.deepEqual(config({ NWEB_BOARD_OWNERS: 'off' }), { reason: '未配置' });
});

test('owner, delta and PM require a fresh signed snapshot; watermark survives reopen', async t => {
  const { privateKey, env } = profile('isolated');
  const now = Math.floor(Date.now() / 1000);
  function packet(seq, owners, extra = {}) {
    const payload = JSON.stringify({ expires_at: now + 600, issued_at: now, owners,
      schema: 'board-owners/1', seq, source: 'dxp-bo-writer', ...extra });
    return JSON.stringify({ kid: 'bo-w1', payload, sig: sign(null, Buffer.from(payload), privateKey).toString('base64') });
  }
  let body = packet(1, { 'T-001': 'vl-2', 'T-999': 'vl-1' });
  let pending;
  const server = createServer((req, res) => {
    if (pending) { const hold = pending; pending = null; hold(res); return; }
    res.end(body);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const directOwners = { ...config(env), url: `http://127.0.0.1:${server.address().port}/owners.json` };
  const fam = await hostFamily({ collabExtra: { directOwners } });
  t.after(() => fam.close());
  assert.equal((await fam.pm('POST', '/projects', { opId: fam.op(), id: 'dev-test', name: 'Developer' })).status, 201);
  for (const title of ['one', 'two']) assert.equal((await fam.pm('POST', '/tickets', {
    opId: fam.op(), project: 'dev-test', title, result: '测试' })).status, 201);
  const get = () => fam.owner.req('GET', '/api/collab/board');
  const a = await get();
  assert.equal(a.status, 200);
  assert.deepEqual(a.body.releaseOwners, { 'T-001': 'vl-2' });
  const delta = () => fam.owner.req('GET', `/api/collab/board?since=${a.body.version}`,
    { headers: { 'if-none-match': a.headers.get('etag') } });
  assert.equal((await delta()).status, 304);
  assert.equal(a.body.releaseOwnersStatus, 'available');
  const original = body;
  body = '{';
  const failed = await delta();
  assert.equal(failed.status, 200);
  assert.equal(failed.body.releaseOwnersStatus, 'unavailable');
  assert.equal(failed.body.delta, true);
  assert.notEqual(failed.headers.get('etag'), a.headers.get('etag'));
  const cold = await get();
  assert.equal(cold.body.tickets.length, 2);
  assert.ok(!Object.hasOwn(cold.body, 'releaseOwners'));
  body = original;
  const restored = await fam.owner.req('GET', '/api/collab/board', { headers: { 'if-none-match': failed.headers.get('etag') } });
  assert.equal(restored.status, 200);
  assert.notEqual(restored.headers.get('etag'), failed.headers.get('etag'));
  assert.deepEqual(restored.body.releaseOwners, a.body.releaseOwners);
  assert.equal((await delta()).status, 200); // even a pre-failure tag must refresh
  body = packet(2, { 'T-001': 'vl-3' });
  const b = await delta();
  assert.equal(b.body.delta, true);
  assert.deepEqual(b.body.releaseOwners, { 'T-001': 'vl-3' });
  fam.reopen();
  async function reject(data, reason) {
    body = data;
    const res = await delta();
    assert.equal(res.status, 200, reason);
    assert.equal(res.body.releaseOwnersStatus, 'unavailable');
    assert.equal(res.body.releaseOwnersReason, reason);
    assert.ok(!Object.hasOwn(res.body, 'releaseOwners'));
  }
  await reject(packet(1, {}), '旧版重放');
  await reject(packet(4, {}).replace('bo-w1', 'bo-w2'), '错源');
  await reject(packet(4, {}, { source: 'other' }), '错源');
  await reject(packet(4, {}, { issued_at: now - 601, expires_at: now - 1 }), '过期');
  await reject(packet(4, {}, { issued_at: now + 100, expires_at: now + 700 }), '过期');
  await reject(packet(4, {}).replace('board-owners/1', 'board-owners/2'), '验签失败');
  await reject(packet(4, {}).replace('{', '{"kid":"wrong",'), '坏包');
  for (const bad of ['{', '{}', 'x'.repeat(65537), packet(4, []), packet(4, undefined),
    packet(4, { 'T-999': 'ops' }), packet(4, { 'T-999': ['vl-1'] }), packet(4, { other: 'vl-1' }),
    packet(4, {}, { schema: 'board-owners/2' }), packet(4, {}, { expires_at: now + 601 }), packet(1.5, {})]) {
    await reject(bad, '坏包');
  }
  await reject(packet(2, {}), '版本冲突');
  body = packet(3, {});
  assert.deepEqual((await fam.pm('GET', '/board')).body.releaseOwners, {});

  // A later request may finish first. The delayed response must not undo it.
  const waiting = new Promise(resolve => { pending = resolve; });
  const slow = get();
  const held = await waiting;
  body = packet(6, { 'T-001': 'vl-1' });
  assert.deepEqual((await get()).body.releaseOwners, { 'T-001': 'vl-1' });
  held.end(packet(5, { 'T-001': 'vl-2' }));
  assert.equal((await slow).body.releaseOwnersReason, '旧版重放');
  pending = res => res.writeHead(302, { location: '/' }).end();
  assert.equal((await get()).body.releaseOwnersStatus, 'unavailable');
  pending = res => res.write('{');
  assert.equal((await get()).body.releaseOwnersReason, '超时');
  assert.deepEqual((await get()).body.releaseOwners, { 'T-001': 'vl-1' });
});
test('formal and isolated: upgrade, restart, conflict, cross-signing and switch-back', async t => {
  const f = profile('formal'), i = profile('isolated');
  const now = Math.floor(Date.now() / 1000);
  const packet = (p, seq, seat, signer = p) => {
    const payload = JSON.stringify({ expires_at: now + 600, issued_at: now, owners: { 'T-001': seat },
      schema: 'board-owners/1', seq, source: p.source });
    return JSON.stringify({ kid: p.kid, payload,
      sig: sign(null, Buffer.from(payload), signer.privateKey).toString('base64') });
  };
  let body, requests = 0;
  const server = createServer((req, res) => { requests++; res.end(body); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const port = server.address().port;
  const fam = await hostFamily({ collabExtra: { directOwners: config({}) } });
  t.after(() => fam.close());
  const oldKey = 'releaseOwnerWatermark';
  const newKey = `releaseOwnerWatermark:${f.url}:${f.kid}:${f.source}`;
  const mark = key => JSON.parse(fam.db.prepare('SELECT value FROM nweb_collab_state WHERE key=?').get(key).value);
  const legacy = { seq: 80, hash: 'a'.repeat(64) };
  fam.db.prepare('INSERT INTO nweb_collab_state(key,value) VALUES(?,?)').run(oldKey, JSON.stringify(legacy));
  async function restart(p, data, expected) {
    body = data;
    const child = fork(new URL('./fixtures/t511-reader.mjs', import.meta.url), [], { execArgv: [] });
    let result;
    child.once('message', msg => { result = msg; });
    const done = once(child, 'close');
    child.send({ dbPath: fam.config.dbPath, env: p.env, port });
    assert.equal((await done)[0], 0);
    assert.equal(result, expected);
    t.diagnostic(`fresh process ${child.pid} ${p.kid} seq=${JSON.parse(JSON.parse(data).payload).seq}: ${result}`);
  }
  await restart(i, packet(i, 79, 'vl-1'), '旧版重放');
  await restart(f, packet(f, 1, 'vl-2'), 'vl-2');
  assert.deepEqual(mark(oldKey), legacy);
  await restart(i, packet(i, 81, 'vl-1'), 'vl-1');
  await restart(f, packet(f, 2, 'vl-3'), 'vl-3');
  for (const [p, other, seq, seat] of [[i, f, 81, 'vl-1'], [f, i, 2, 'vl-3']]) {
    await restart(p, packet(p, seq - 1, seat), '旧版重放');
    await restart(p, packet(p, seq, 'vl-2'), '版本冲突');
    await restart(p, packet(other, 100, seat), '错源');
    await restart(p, packet({ ...p, source: other.source }, 100, seat), '错源');
    await restart(p, packet(p, 100, seat, other), '验签失败');
    const mixed = { ...p, env: { ...p.env, [p.prefix + 'PUBLIC']: other.env[other.prefix + 'PUBLIC'] } };
    const count = requests;
    await restart(mixed, packet(p, 100, seat, other), '配置错误');
    assert.equal(requests, count);
    await restart(p, packet(p, seq, seat), seat);
  }
  assert.deepEqual([mark(oldKey).seq, mark(newKey).seq], [81, 2]);

  assert.equal((await fam.pm('POST', '/projects', { opId: fam.op(), id: 'dev-test', name: 'Developer' })).status, 201);
  for (const title of ['one', 'two', 'three']) assert.equal((await fam.pm('POST', '/tickets', {
    opId: fam.op(), project: 'dev-test', title, result: '测试' })).status, 201);
  const switchTo = env => {
    fam.config.collab.directOwners = { ...config(env), url: `http://127.0.0.1:${port}/owners.json` };
    fam.reopen();
  };
  switchTo(f.env);
  body = packet(f, 3, 'vl-2');
  const get = () => fam.owner.req('GET', '/api/collab/board');
  assert.deepEqual((await get()).body.releaseOwners, { 'T-001': 'vl-2' });
  for (const [data, reason] of [[packet(i, 110, 'vl-1'), '错源'], [packet(f, 110, 'vl-1', i), '验签失败'],
    [packet(f, 3, 'vl-3'), '版本冲突'], [packet(f, 2, 'vl-3'), '旧版重放']]) {
    body = data;
    const res = await get();
    assert.equal(res.status, 200);
    assert.equal(res.body.tickets.length, 3);
    assert.equal(res.body.releaseOwnersReason, reason);
    assert.ok(!Object.hasOwn(res.body, 'releaseOwners'));
  }
  const before = requests;
  for (const env of [{}, { ...f.env, NWEB_BOARD_OWNERS_ISOLATED_PUBLIC: i.env[i.prefix + 'PUBLIC'] },
    { ...f.env, NWEB_BOARD_OWNERS_FORMAL_PUBLIC: i.env[i.prefix + 'PUBLIC'] }, { NWEB_BOARD_OWNERS: 'formal' }]) {
    switchTo(env);
    for (const res of [await get(), await fam.pm('GET', '/board')]) {
      assert.equal(res.status, 200);
      assert.equal(res.body.tickets.length, 3);
      assert.equal(res.body.releaseOwnersStatus, 'unavailable');
      assert.ok(!Object.hasOwn(res.body, 'releaseOwners'));
    }
  }
  assert.equal(requests, before);
  switchTo(f.env);
  body = packet(f, 4, 'vl-3');
  assert.deepEqual((await get()).body.releaseOwners, { 'T-001': 'vl-3' });
  assert.deepEqual([mark(oldKey).seq, mark(newKey).seq], [81, 4]);
  t.diagnostic('Owner + PM: missing/mixed/incomplete = 200, 3 tickets, no mapping, 0 requests; recovered vl-3; isolated/formal = 81/4');
});
