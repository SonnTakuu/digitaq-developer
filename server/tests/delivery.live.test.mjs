// T-088: actionable card notifications and Live Activity pushes at the APNs layer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { createApns, createApnsStub, parseApnsConfig, toApns } from '../delivery/apns.mjs';
import { createPush, DELIVERY_SCHEMA_STATEMENTS } from '../delivery/index.mjs';

function fakeApns(statuses = [200]) {
  const keyPair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const config = parseApnsConfig({ NWEB_APNS_TEAM_ID: 'TEAM123456', NWEB_APNS_KEY_ID: 'KEY1234567', NWEB_APNS_TOPICS: 'com.example.app',
    NWEB_APNS_KEY: keyPair.privateKey.export({ type: 'pkcs8', format: 'pem' }) });
  const requests = [];
  const apns = createApns({
    config: () => config,
    connect: () => {
      const session = new EventEmitter();
      session.request = (headers) => {
        const stream = new EventEmitter();
        stream.end = (body) => {
          requests.push({ headers, body: JSON.parse(body) });
          const status = statuses[Math.min(requests.length - 1, statuses.length - 1)];
          queueMicrotask(() => {
            stream.emit('response', { ':status': status });
            if (status !== 200) stream.emit('data', Buffer.from(JSON.stringify({ reason: 'BadDeviceToken' })));
            stream.emit('end');
          });
        };
        return stream;
      };
      session.destroy = () => { session.destroyed = true; };
      return session;
    },
  });
  return { apns, requests };
}

test('card notification carries its category, mutable-content and the card buttons; web push drops them', () => {
  const native = { category: 'dd.reply', mutable: true, card: { id: 'C-1', rev: 2, acts: [{ id: 'C-1:0', t: '通过', ok: true }] }, reply: { conv: 'conv1', ref: { kind: 'card', id: 'C-1', noteOnly: true } } };
  const { payload } = toApns({ kind: 'collab.card', title: '协作卡片', body: 'x', url: '/chat/list', tag: 'collab:cards', native });
  assert.equal(payload.aps.category, 'dd.reply');
  assert.equal(payload.aps['mutable-content'], 1);
  assert.deepEqual(payload.card, native.card);
  assert.deepEqual(payload.reply, native.reply);
  assert.equal(payload.native, undefined);
  const plain = toApns({ kind: 'test', title: 'T', body: 'B', url: '/settings' }).payload;
  assert.equal(plain.aps.category, undefined);
  assert.equal(plain.aps['mutable-content'], undefined);
});

test('Live Activity push uses the liveactivity topic and push type, keeps the priority and never retries the other environment', async () => {
  const { apns, requests } = fakeApns([400]);
  const device = { token: randomBytes(32).toString('hex'), env: 'sandbox', topic: 'com.example.app' };
  try {
    const aps = { timestamp: 1, event: 'update', 'content-state': { running: 2, waiting: 1, latest: 'T-1', at: 1 } };
    const result = await apns.send(device, { pushType: 'liveactivity', aps, priority: 5 });
    assert.equal(result.result, 'remove');
    assert.equal(requests.length, 1, 'no BadDeviceToken fallback for activity tokens');
    assert.equal(requests[0].headers['apns-topic'], 'com.example.app.push-type.liveactivity');
    assert.equal(requests[0].headers['apns-push-type'], 'liveactivity');
    assert.equal(requests[0].headers['apns-priority'], '5');
    assert.deepEqual(requests[0].body, { aps });
  } finally {
    apns.close();
  }
});

test('push.sendLive goes through the native provider only for configured topics', async () => {
  const db = new DatabaseSync(':memory:');
  for (const sql of DELIVERY_SCHEMA_STATEMENTS) db.exec(sql);
  const stub = createApnsStub();
  const push = createPush({ db, config: { push: { enabled: false }, apns: { enabled: true, topics: ['com.example.app'] } }, apns: stub });
  const token = randomBytes(32).toString('hex');
  assert.equal((await push.sendLive({ token, env: 'sandbox', topic: 'other.app' }, { event: 'update' })).result, 'disabled');
  const sent = await push.sendLive({ token, env: 'sandbox', topic: 'com.example.app' }, { event: 'update' }, { priority: 10 });
  assert.equal(sent.result, 'ok');
  assert.equal(stub.calls.length, 1);
  assert.deepEqual(stub.calls[0].message, { pushType: 'liveactivity', aps: { event: 'update' }, priority: 10 });
  db.close();
});
