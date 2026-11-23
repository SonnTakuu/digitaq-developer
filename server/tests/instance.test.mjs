import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { Hono } from 'hono';
import { generateVAPIDKeys } from 'web-push';
import { loadRuntime } from '../../config/runtime.mjs';
import { decrypt } from '../crypto.mjs';
import { seal } from '../secret-box.mjs';
import { INSTANCE_MIGRATION, prepareInstance } from '../instance.mjs';

const SECRET = Buffer.alloc(32, 7).toString('base64');

function makeConfig() {
  return loadRuntime({ NWEB_SECRET_KEY: SECRET });
}

function makeDb() {
  const db = new DatabaseSync(':memory:');
  for (const statement of INSTANCE_MIGRATION.statements) db.exec(statement);
  return db;
}

function mountFixture(instance) {
  const app = new Hono();
  instance.mount(app, { requireAdminMiddleware: async (c, next) => { c.set('userId', 42); await next(); } });
  return app;
}

test('instance migration and schema expose the four supported groups', () => {
  const db = makeDb();
  const instance = prepareInstance(db, makeConfig());
  assert.deepEqual(instance.schema().groups.map((group) => group.group), ['appearance', 'defaults', 'push', 'stt']);
  assert.ok(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='nweb_instance_setting'").get());
  db.close();
});

test('group updates become effective, preserve unrelated raw keys, and reset through the original routes', async () => {
  const db = makeDb();
  const instance = prepareInstance(db, makeConfig());
  let changes = 0;
  const unsubscribe = instance.onChange(() => { changes++; });
  db.prepare('INSERT INTO nweb_instance_setting(key,value_json,updated_at,updated_by) VALUES(?,?,?,?)')
    .run('instance.appearance', JSON.stringify({ unrelated: 'keep', theme: 'default', glass: 15 }), 1, 1);
  instance.refresh();
  const app = mountFixture(instance);

  const put = await app.request('/api/admin/instance/appearance', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ theme: 'mint', glass: 70 }) });
  assert.equal(put.status, 200);
  assert.deepEqual((await put.json()).values, { theme: 'mint', glass: 70 });
  assert.equal(instance.config.appearance.theme, 'mint');
  assert.equal(changes, 2); // explicit refresh above and the PUT refresh
  assert.equal(JSON.parse(db.prepare("SELECT value_json FROM nweb_instance_setting WHERE key='instance.appearance'").get().value_json).unrelated, 'keep');
  unsubscribe();

  const reset = await app.request('/api/admin/instance/appearance/theme', { method: 'DELETE' });
  assert.equal(reset.status, 200);
  assert.equal((await reset.json()).values.theme, 'default');
  assert.equal(JSON.parse(db.prepare("SELECT value_json FROM nweb_instance_setting WHERE key='instance.appearance'").get().value_json).unrelated, 'keep');

  const bad = await app.request('/api/admin/instance/appearance', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ glass: 101 }) });
  assert.equal(bad.status, 400);
  db.close();
});

test('secret fields are sealed in storage and never returned by group GET', async () => {
  const db = makeDb();
  const config = makeConfig();
  const instance = prepareInstance(db, config);
  const app = mountFixture(instance);
  const vapid = generateVAPIDKeys();
  const vapidPut = await app.request('/api/admin/instance/push', {
    method: 'PUT', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ vapidPublic: vapid.publicKey, vapidPrivate: vapid.privateKey, vapidSubject: 'mailto:test@example.invalid' }),
  });
  assert.equal(vapidPut.status, 200);
  const pushBody = await vapidPut.json();
  assert.equal(pushBody.values.vapidPublic, vapid.publicKey);
  assert.equal(pushBody.secrets.vapidPrivate.set, true);
  assert.equal(JSON.stringify(pushBody).includes(vapid.privateKey), false);
  const stored = db.prepare("SELECT value_json FROM nweb_instance_setting WHERE key='instance.push'").get().value_json;
  assert.equal(stored.includes('nweb:v1.'), true);
  assert.equal(decrypt(config.secretKey, JSON.parse(stored).vapidPrivate.slice('nweb:'.length), 'instance:push:vapidPrivate'), vapid.privateKey);
  assert.equal(instance.config.push.privateKey, vapid.privateKey);

  const sttPut = await app.request('/api/admin/instance/stt', {
    method: 'PUT', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sttUrl: 'https://stt.example.test/v1', sttToken: 'synthetic-token-123456', sttModel: 'whisper-1', sttTimeoutMs: 1000 }),
  });
  assert.equal(sttPut.status, 200);
  const sttBody = await sttPut.json();
  assert.equal(sttBody.secrets.sttToken.set, true);
  assert.equal(JSON.stringify(sttBody).includes('synthetic-token-123456'), false);
  assert.equal(instance.config.stt.token, 'synthetic-token-123456');
  db.close();
});

test('saving an unrelated field reseals an imported plaintext secret', async () => {
  const db = makeDb();
  const config = makeConfig();
  db.prepare('INSERT INTO nweb_instance_setting(key,value_json,updated_at,updated_by) VALUES(?,?,?,?)')
    .run('instance.stt', JSON.stringify({ sttToken: 'legacy-synthetic-token', sttModel: 'whisper-1' }), 1, 1);
  const instance = prepareInstance(db, config);
  const app = mountFixture(instance);
  const result = await app.request('/api/admin/instance/stt', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sttMaxSeconds: 120 }) });
  assert.equal(result.status, 200);
  const raw = db.prepare("SELECT value_json FROM nweb_instance_setting WHERE key='instance.stt'").get().value_json;
  assert.match(JSON.parse(raw).sttToken, /^nweb:v1\./);
  assert.equal(JSON.stringify(await result.json()).includes('legacy-synthetic-token'), false);
  db.close();
});

test('an unreadable stored secret keeps the runtime alive and marks the setting unusable', () => {
  const db = makeDb();
  const wrongKey = Buffer.alloc(32, 9);
  db.prepare('INSERT INTO nweb_instance_setting(key,value_json,updated_at,updated_by) VALUES(?,?,?,?)')
    .run('instance.stt', JSON.stringify({ sttToken: seal(wrongKey, 'wrong-secret', 'instance:stt:sttToken') }), 1, 1);
  const instance = prepareInstance(db, makeConfig());
  assert.equal(instance.view('stt').secrets.sttToken.unusable, true);
  db.close();
});

