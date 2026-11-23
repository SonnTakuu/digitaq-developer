import test from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import {
  createPush,
  checkEndpoint,
  createPush as createPushService,
  parseSubscription,
} from '../delivery/push.mjs';
import { createApnsStub } from '../delivery/apns.mjs';

function schema(db) {
  db.exec(`
    CREATE TABLE nweb_push_sub (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL,
      endpoint TEXT NOT NULL UNIQUE,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      ua TEXT NOT NULL DEFAULT '',
      lang TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      last_ok_at INTEGER,
      fail_count INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE nweb_push_apns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      token TEXT NOT NULL,
      env TEXT NOT NULL,
      topic TEXT NOT NULL,
      device TEXT,
      lang TEXT,
      sora_enabled INTEGER,
      upload_enabled INTEGER,
      upload_start_minute INTEGER,
      upload_end_minute INTEGER,
      upload_time_zone TEXT,
      created_at INTEGER NOT NULL,
      last_ok_at INTEGER,
      fail_count INTEGER NOT NULL DEFAULT 0,
      next_attempt_at INTEGER NOT NULL DEFAULT 0,
      revision INTEGER NOT NULL DEFAULT 1,
      UNIQUE(token, topic, env)
    );
    CREATE TABLE nweb_push_apns_upload_slot (device_id INTEGER, user_id INTEGER, local_date TEXT, slot INTEGER, sent_at INTEGER, PRIMARY KEY(device_id,user_id,local_date,slot));
  `);
}

function subscription(host = 'push.example.test') {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  return {
    endpoint: `https://${host}/send/${randomBytes(8).toString('hex')}`,
    keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') },
  };
}

test('subscription validation preserves endpoint shape and rejects non-allowlisted hosts', () => {
  const sub = subscription();
  assert.deepEqual(parseSubscription(sub, ['push.example.test']).endpoint, sub.endpoint);
  assert.equal(checkEndpoint('https://other.example.test/x', ['push.example.test']), 'push_host_not_allowed');
  assert.throws(() => parseSubscription({ ...sub, keys: { ...sub.keys, auth: 'short' } }, ['push.example.test']), (error) => error.code === 'bad_subscription');
});

test('local Web Push and APNs replacements prove delivery without opening a socket', async () => {
  const db = new DatabaseSync(':memory:');
  schema(db);
  const webCalls = [];
  const native = createApnsStub();
  const push = createPushService({
    db,
    config: {
      push: { enabled: true, allowHosts: ['push.example.test'], publicKey: 'public-test-key', privateKey: 'private-test-key', subject: 'mailto:test@example.invalid' },
      apns: { enabled: true, topics: ['com.example.app'] },
    },
    settings: { getAll: () => ({ lang: 'en' }) },
    send: async (sub, text, options) => { webCalls.push({ endpoint: sub.endpoint, payload: JSON.parse(text), options }); },
    apns: native,
    now: () => 1_700_000_000_000,
  });

  const web = push.subscribe(7, subscription(), { ua: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/1 Safari/1' });
  const apns = push.subscribeApns(7, { token: 'ab'.repeat(32), env: 'sandbox', topic: 'com.example.app', device: 'test device' });
  assert.equal(web.created, true);
  assert.match(apns.device.id, /^apns:/);

  const result = await push.sendTest(7, { testId: 'receipt_123' });
  assert.deepEqual(result, { sent: 2, failed: 0, removed: 0 });
  assert.equal(webCalls.length, 1);
  assert.equal(webCalls[0].payload.testId, 'receipt_123');
  assert.equal(native.calls.length, 1);
  assert.equal(native.calls[0].message.testId, 'receipt_123');

  const devices = push.listDevices(7);
  assert.equal(devices.length, 2);
  const serialized = JSON.stringify(devices);
  assert.equal(serialized.includes('push.example.test'), false);
  assert.equal(serialized.includes('abababab'), false);
  push.close();
  db.close();
});

test('delivery removes a Web Push endpoint after a provider 410', async () => {
  const db = new DatabaseSync(':memory:');
  schema(db);
  const push = createPush({
    db,
    config: { push: { enabled: true, allowHosts: ['push.example.test'] }, apns: { enabled: false } },
    settings: { getAll: () => ({ lang: 'en' }) },
    send: async () => { throw Object.assign(new Error('gone'), { statusCode: 410 }); },
  });
  push.subscribe(3, subscription());
  const result = await push.sendTest(3);
  assert.deepEqual(result, { sent: 0, failed: 0, removed: 1 });
  assert.equal(push.listDevices(3).length, 0);
  db.close();
});

test('notify keeps disabled and self statuses compatible with the source service', async () => {
  const db = new DatabaseSync(':memory:');
  schema(db);
  const off = createPush({ db, config: { push: { enabled: false }, apns: { enabled: false } } });
  assert.deepEqual(await off.notify(1, 'collab.card', { url: '/settings', senderId: 1 }), { status: 'disabled' });
  const enabled = createPush({ db, config: { push: { enabled: true, allowHosts: ['push.example.test'] }, apns: { enabled: false } }, send: async () => {} });
  assert.deepEqual(await enabled.notify(1, 'collab.card', { url: '/settings', senderId: 1 }), { status: 'self' });
  db.close();
});

test('config mock flags select local transports and expose sanitized evidence', async () => {
  const db = new DatabaseSync(':memory:');
  schema(db);
  const push = createPush({
    db,
    config: {
      push: { enabled: true, mock: true, allowHosts: ['push.example.test'] },
      apns: { enabled: true, mock: true, topics: ['com.example.app'] },
    },
    settings: { getAll: () => ({ lang: 'en' }) },
    now: () => 1_700_000_000_000,
  });
  push.subscribe(9, subscription());
  push.subscribeApns(9, { token: 'cd'.repeat(32), env: 'sandbox', topic: 'com.example.app' });
  const result = await push.sendTest(9, { testId: 'mock_1234' });
  assert.deepEqual(result, { sent: 2, failed: 0, removed: 0 });
  const evidence = push.mockEvidence();
  assert.equal(evidence.web.length, 1);
  assert.equal(evidence.web[0].payload.testId, 'mock_1234');
  assert.equal(evidence.apns.length, 1);
  assert.equal(evidence.apns[0].device.tokenLength, 64);
  assert.equal(JSON.stringify(evidence).includes('private'), false);
  push.close();
  db.close();
});

test('NWEB APNs rows retain cooldown and revision guards after an explicit provider retry', async () => {
  const db = new DatabaseSync(':memory:');
  schema(db);
  let calls = 0;
  const native = {
    calls: [],
    async send() { calls++; return { result: 'retry', status: 500, reason: 'InternalServerError' }; },
    close() {},
  };
  let clock = 1_700_000_000_000;
  const push = createPush({
    db,
    config: { push: { enabled: false }, apns: { enabled: true, topics: ['com.example.app'] } },
    settings: { getAll: () => ({ lang: 'en' }) },
    apns: native,
    now: () => clock,
  });
  push.subscribeApns(11, { token: 'ef'.repeat(32), env: 'sandbox', topic: 'com.example.app' });
  const first = await push.notify(11, { kind: 'test', title: 'Test', body: 'Body', url: '/settings', tag: 'test' });
  assert.equal(first.failed, 1);
  assert.equal(calls, 1);
  const row = db.prepare('SELECT fail_count,next_attempt_at,revision FROM nweb_push_apns').get();
  assert.equal(row.fail_count, 1);
  assert.equal(row.next_attempt_at, 1_700_000_900);
  const second = await push.notify(11, { kind: 'test', title: 'Test', body: 'Body', url: '/settings', tag: 'test' });
  assert.deepEqual(second, { status: 'sent', kind: 'test', sent: 0, failed: 0, removed: 0 });
  assert.equal(calls, 1);
  clock += 901_000;
  await push.notify(11, { kind: 'test', title: 'Test', body: 'Body', url: '/settings', tag: 'test' });
  assert.equal(calls, 2);
  assert.equal(db.prepare('SELECT revision FROM nweb_push_apns').get().revision, row.revision);
  db.close();
});

test('native registration keeps device-level notification and upload-window preferences', () => {
  const db = new DatabaseSync(':memory:');
  schema(db);
  const push = createPush({
    db,
    config: { push: { enabled: false }, apns: { enabled: true, mock: true, topics: ['com.example.app'] } },
    settings: { getAll: () => ({ lang: 'ja' }) },
  });
  const input = { token: 'aa'.repeat(32), env: 'sandbox', topic: 'com.example.app', device: 'phone', soraEnabled: false, uploadReminder: { enabled: true, startMinute: 60, endMinute: 120, timeZone: 'Asia/Tokyo' } };
  push.subscribeApns(4, input);
  const stored = { ...db.prepare('SELECT user_id,env,lang,sora_enabled,upload_enabled,upload_start_minute,upload_end_minute,upload_time_zone FROM nweb_push_apns').get() };
  assert.deepEqual(stored, { user_id: 4, env: 'sandbox', lang: 'ja', sora_enabled: 0, upload_enabled: 1, upload_start_minute: 60, upload_end_minute: 120, upload_time_zone: 'Asia/Tokyo' });
  push.subscribeApns(4, { token: input.token, env: input.env, topic: input.topic });
  assert.equal(db.prepare('SELECT sora_enabled FROM nweb_push_apns').get().sora_enabled, 0);
  assert.equal(db.prepare('SELECT upload_time_zone FROM nweb_push_apns').get().upload_time_zone, 'Asia/Tokyo');
  db.close();
});

