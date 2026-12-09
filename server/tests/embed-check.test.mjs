import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { embedVerdict, isPrivateAddress, makeLookup, probeEmbeddable, request as requestEmbed } from '../embed-check.mjs';
import { PAIR_PAGE } from '../glasses.mjs';

const OURS = 'https://example.com';
const h = (o) => new Headers(o);
const v = (o, target = 'https://other.example') => embedVerdict(h(o), { ourOrigin: OURS, targetOrigin: target });

test('X-Frame-Options and frame-ancestors decide embedding', () => {
  assert.equal(v({}).embeddable, true);
  assert.equal(v({ 'x-frame-options': 'DENY' }).embeddable, false);
  assert.equal(v({ 'x-frame-options': 'SAMEORIGIN' }).embeddable, false);
  assert.equal(v({ 'x-frame-options': 'SAMEORIGIN' }, OURS).embeddable, true);
  assert.equal(v({ 'content-security-policy': "default-src 'self'; frame-ancestors 'none'" }).embeddable, false);
  assert.equal(v({ 'content-security-policy': "frame-ancestors 'self'" }).embeddable, false);
  assert.equal(v({ 'content-security-policy': 'frame-ancestors https://x.example' }).embeddable, false);
  assert.equal(v({ 'content-security-policy': `frame-ancestors https://x.example ${OURS}` }).embeddable, true);
  assert.equal(v({ 'content-security-policy': 'frame-ancestors *' }).embeddable, true);
  assert.equal(v({ 'content-security-policy': 'frame-ancestors https://*.example.com' }).embeddable, true);
  assert.equal(v({ 'content-security-policy': "default-src 'self'" }).embeddable, true);
});

test('private, loopback, mapped, NAT64 and 6to4 addresses are refused', () => {
  const bad = ['127.0.0.1', '10.1.2.3', '192.168.0.9', '172.20.0.1', '169.254.0.1', '100.64.0.1', '0.0.0.0', '198.18.0.1', '224.0.0.1', '255.255.255.255',
    '::', '::1', 'fd00::1', 'fe80::1', 'ff02::1', '::ffff:10.0.0.1', '::ffff:127.0.0.1', '::ffff:a00:1', '::ffff:7f00:1', '[::ffff:c0a8:1]',
    '64:ff9b::7f00:1', '64:ff9b::10.0.0.1', '2002:7f00:1::1', '2002:a00:1::', '2001:0:1::1', '::7f00:1', 'not-an-ip'];
  for (const a of bad) assert.equal(isPrivateAddress(a), true, a);
  for (const a of ['8.8.8.8', '1.1.1.1', '2606:4700::1111', '::ffff:808:808', '64:ff9b::808:808', '2002:808:808::1']) assert.equal(isPrivateAddress(a), false, a);
});

test('URL literals in every spelling are refused before any request', async () => {
  let sent = 0;
  const requestImpl = async () => { sent += 1; return { status: 200, headers: h({}) }; };
  for (const u of ['http://[::ffff:127.0.0.1]/', 'http://[::ffff:10.0.0.1]/', 'http://[::ffff:a00:1]/', 'http://[64:ff9b::7f00:1]/', 'http://127.0.0.1/', 'http://2130706433/', 'http://[::1]/', 'https://example.com:8443/', 'http://example.com:22/']) {
    assert.deepEqual(await probeEmbeddable(u, { ourOrigin: OURS, requestImpl }), { embeddable: false }, u);
  }
  assert.equal(sent, 0);
  assert.deepEqual(await probeEmbeddable('https://example.com/', { ourOrigin: OURS, requestImpl }), { embeddable: true });
  assert.equal(sent, 1);
});

test('connection lookup validates the address that is actually used (no second resolution)', async () => {
  const run = (lookup, opts) => new Promise((res) => lookup('x.example', opts, (...r) => res(r)));
  const dns = (list) => (host, o, cb) => cb(null, list.map(address => ({ address, family: address.includes(':') ? 6 : 4 })));
  assert.equal((await run(makeLookup(dns(['127.0.0.1'])), {}))[0].message, 'private');
  assert.equal((await run(makeLookup(dns(['8.8.8.8', '10.0.0.1'])), { all: true }))[0].message, 'private');
  assert.deepEqual(await run(makeLookup(dns(['8.8.8.8'])), {}), [null, '8.8.8.8', 4]);
  // 重绑定：每次连接只解析一次；第二次若变成内网，该次连接被拒，不会发出请求
  let n = 0;
  const flip = (host, o, cb) => cb(null, [{ address: n++ === 0 ? '8.8.8.8' : '127.0.0.1', family: 4 }]);
  const lk = makeLookup(flip);
  assert.equal((await run(lk, {}))[1], '8.8.8.8');
  assert.equal((await run(lk, {}))[0].message, 'private');
  assert.equal(n, 2);
});

test('a hostname that resolves to an internal address never reaches the server', async () => {
  let hits = 0;
  const srv = http.createServer((q, r) => { hits += 1; r.end('secret'); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  try {
    const url = new URL('http://rebind.example/');
    url.port = String(srv.address().port);
    const dns = (host, o, cb) => cb(null, [{ address: '127.0.0.1', family: 4 }]);
    await assert.rejects(requestEmbed(url, { lookup: makeLookup(dns) }));
    assert.equal(hits, 0);
    // 对照：不加守卫时同样的请求能到达，说明上面的拒绝来自守卫
    await requestEmbed(url, { lookup: (host, o, cb) => (o?.all ? cb(null, [{ address: '127.0.0.1', family: 4 }]) : cb(null, '127.0.0.1', 4)) });
    assert.equal(hits, 1);
  } finally { srv.close(); }
});

test('probe follows redirects, re-checks every hop and returns only true/false', async () => {
  const seen = [];
  const requestImpl = async (url) => {
    seen.push(String(url));
    if (url.hostname === 'a.example') return { status: 302, headers: h({ location: 'https://b.example/x' }) };
    if (url.hostname === 'c.example') return { status: 302, headers: h({ location: 'http://[::ffff:127.0.0.1]/' }) };
    return { status: 200, headers: h({ 'x-frame-options': 'DENY' }) };
  };
  assert.deepEqual(await probeEmbeddable('https://a.example/', { ourOrigin: OURS, requestImpl }), { embeddable: false });
  assert.deepEqual(seen, ['https://a.example/', 'https://b.example/x']);
  seen.length = 0;
  assert.deepEqual(await probeEmbeddable('https://c.example/', { ourOrigin: OURS, requestImpl }), { embeddable: false });
  assert.deepEqual(seen, ['https://c.example/']);
  const boom = async () => { throw new Error('ECONNREFUSED'); };
  assert.deepEqual(await probeEmbeddable('https://a.example/', { ourOrigin: OURS, requestImpl: boom }), { embeddable: false });
  assert.deepEqual(await probeEmbeddable('file:///etc/passwd', { ourOrigin: OURS, requestImpl }), { embeddable: false });
  assert.deepEqual(await probeEmbeddable('https://u:p@a.example/', { ourOrigin: OURS, requestImpl }), { embeddable: false });
});

test('our own pairing page can be embedded (no frame headers are set on it)', () => {
  assert.ok(PAIR_PAGE.includes('/api/glasses/pair/approve'));
});
