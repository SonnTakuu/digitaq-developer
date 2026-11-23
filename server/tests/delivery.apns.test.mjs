import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { generateKeyPairSync, randomBytes, verify } from 'node:crypto';
import { classify, createApnsStub, parseApnsConfig, toApns } from '../delivery/apns.mjs';
import { createApns } from '../delivery/apns.mjs';

test('APNs payload and result classification preserve the native contract', () => {
  const converted = toApns({ kind: 'test', title: 'Title', body: 'Body', url: '/settings', tag: 'device:1', testId: 'receipt_123' });
  assert.deepEqual(converted.payload, {
    aps: { alert: { title: 'Title', body: 'Body' }, sound: 'default', 'thread-id': 'device:1' },
    kind: 'test', url: '/settings', tag: 'device:1', testId: 'receipt_123',
  });
  assert.equal(classify(200, null).result, 'ok');
  assert.equal(classify(410, 'Unregistered').result, 'remove');
  assert.equal(classify(503, 'provider-secret').reason, 'Unknown');
});

test('APNs parser accepts a local P-256 fixture and does not read incomplete key files', () => {
  const key = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ type: 'pkcs8', format: 'pem' });
  const env = { NWEB_APNS_TEAM_ID: 'TEAM123456', NWEB_APNS_KEY_ID: 'KEY1234567', NWEB_APNS_TOPICS: 'com.example.app', NWEB_APNS_KEY: key };
  assert.equal(parseApnsConfig(env).enabled, true);
  assert.deepEqual(parseApnsConfig({ NWEB_APNS_KEY_FILE: 'fixture-not-read' }, { read() { throw new Error('must not read'); } }), { enabled: false, configError: 'NWEB_APNS_TEAM_ID' });
});

test('local APNs replacement records a delivery and can model provider removal', async () => {
  const calls = [];
  const stub = createApnsStub({ outcome: async (device, message) => { calls.push({ device, message }); return { result: 'remove', status: 410, reason: 'Unregistered' }; } });
  const result = await stub.send({ token: randomBytes(32).toString('hex'), env: 'sandbox', topic: 'com.example.app' }, { kind: 'test', title: 'Test', body: 'Body', url: '/settings' });
  assert.deepEqual(result, { result: 'remove', env: 'sandbox', status: 410, reason: 'Unregistered' });
  assert.equal(stub.calls.length, 1);
  assert.equal(stub.calls[0].device.tokenLength, 64);
  assert.equal(calls.length, 1);
  stub.close();
  assert.equal((await stub.send({ token: 'aa', env: 'sandbox', topic: 'com.example.app' }, {})).result, 'disabled');
});

test('real APNs sender signs a JWT and emits the native request through an injected local transport', async () => {
  const keyPair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pem = keyPair.privateKey.export({ type: 'pkcs8', format: 'pem' });
  const env = { NWEB_APNS_TEAM_ID: 'TEAM123456', NWEB_APNS_KEY_ID: 'KEY1234567', NWEB_APNS_TOPICS: 'com.example.app', NWEB_APNS_KEY: pem };
  const config = parseApnsConfig(env);
  const requests = [];
  const apns = createApns({
    config: () => config,
    now: () => 1_700_000_000_000,
    connect: () => {
      const session = new EventEmitter();
      session.request = (headers) => {
        const stream = new EventEmitter();
        stream.end = (body) => {
          requests.push({ headers, body: JSON.parse(body) });
          queueMicrotask(() => { stream.emit('response', { ':status': 200 }); stream.emit('end'); });
        };
        return stream;
      };
      session.destroy = () => { session.destroyed = true; };
      return session;
    },
  });
  const device = { token: randomBytes(32).toString('hex'), env: 'sandbox', topic: 'com.example.app' };
  try {
    const result = await apns.send(device, { kind: 'test', title: 'Title', body: 'Body', url: '/settings', tag: 'test:1' });
    assert.equal(result.result, 'ok');
    assert.equal(requests.length, 1);
    const token = requests[0].headers.authorization.slice('bearer '.length);
    const [header, claims, signature] = token.split('.');
    assert.deepEqual(JSON.parse(Buffer.from(header, 'base64url')), { alg: 'ES256', kid: 'KEY1234567' });
    assert.equal(JSON.parse(Buffer.from(claims, 'base64url')).iss, 'TEAM123456');
    assert.equal(verify('sha256', Buffer.from(`${header}.${claims}`), { key: keyPair.publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url')), true);
    assert.equal(requests[0].headers['apns-topic'], 'com.example.app');
    assert.equal(requests[0].headers['apns-collapse-id'], 'test:1');
    assert.equal(requests[0].body.aps.alert.title, 'Title');
  } finally {
    apns.close();
  }
});

