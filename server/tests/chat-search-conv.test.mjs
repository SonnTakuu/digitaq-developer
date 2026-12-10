import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../index.mjs';
import { loadRuntime } from '../../config/runtime.mjs';
import { openDb } from '../db.mjs';

async function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'searchconv-'));
  const config = loadRuntime({ NWEB_DB_PATH: join(dir, 'd.db'), NWEB_DATA_DIR: join(dir, 'files'), NWEB_SECRET_KEY: '11'.repeat(32) });
  const app = createApp({ config, db: openDb(config.dbPath) });
  const json = (cookie, method, path, body) => app.request(path, {
    method, headers: { 'content-type': 'application/json', origin: config.publicOrigin, ...(cookie ? { cookie } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const cookieOf = (res) => res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const first = await json(null, 'POST', '/api/setup', { username: 'admin', displayName: 'Admin', password: 'Test-pass-12345' });
  const adminCookie = cookieOf(first);
  const ids = {};
  for (const name of ['amy', 'bob', 'cat']) {
    const r = await json(adminCookie, 'POST', '/api/admin/users', { username: name, displayName: name, password: 'Test-pass-12345' });
    ids[name] = (await r.json()).user.id;
  }
  const login = async (name) => cookieOf(await json(null, 'POST', '/api/auth/signin', { username: name, password: 'Test-pass-12345' }));
  const cookies = { amy: await login('amy'), bob: await login('bob'), cat: await login('cat') };
  const chat = app.chatModule.chat;
  await chat.sendToPeer(ids.amy, ids.bob, { kind: 'text', text: 'pineapple with bob', clientId: 'client-1-abcdefgh' });
  await chat.sendToPeer(ids.amy, ids.cat, { kind: 'text', text: 'pineapple with cat', clientId: 'client-2-abcdefgh' });
  const ab = chat.dmWith(ids.amy, ids.bob).id;
  const ac = chat.dmWith(ids.amy, ids.cat).id;
  return { chat, ids, ab, ac };
}

// 白名单（BE-1 片）还没放行 /search，所以直接测服务层（路由只是把 conv 查询参数原样传进来）。
test('conv 参数：命中 / 无结果 / 非成员 404 / 不带 conv 回归', async () => {
  const { chat, ids, ab, ac } = await setup();

  const hit = chat.search(ids.amy, { q: 'pineapple', conv: ab });
  assert.deepEqual(hit.conversations, []);
  assert.equal(hit.messages.items.length, 1);
  assert.equal(hit.messages.items[0].conversationId, ab);
  assert.ok(hit.messages.items[0].hit.snippet.includes('bob'));
  assert.equal(hit.messages.nextCursor, null);

  const none = chat.search(ids.amy, { q: 'zzzzzz', conv: ab });
  assert.deepEqual(none.messages.items, []);
  assert.deepEqual(none.conversations, []);

  // cat 不在 amy-bob 的会话里
  assert.throws(() => chat.search(ids.cat, { q: 'pineapple', conv: ab }), (e) => e.status === 404);

  // 不带 conv：跨会话，两条都在
  const all = chat.search(ids.amy, { q: 'pineapple' });
  assert.deepEqual(new Set(all.messages.items.map((m) => m.conversationId)), new Set([ab, ac]));
});
