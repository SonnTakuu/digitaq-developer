import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../index.mjs';
import { loadRuntime } from '../../config/runtime.mjs';
import { openDb } from '../db.mjs';

// 真实的应用（临时数据库）：管理员 + 两个成员，成员之间一个单聊。
async function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'viewpos-'));
  const config = loadRuntime({ NWEB_DB_PATH: join(dir, 'd.db'), NWEB_DATA_DIR: join(dir, 'files'), NWEB_SECRET_KEY: '11'.repeat(32) });
  const app = createApp({ config, db: openDb(config.dbPath) });
  const json = (cookie, method, path, body) => app.request(path, {
    method, headers: { 'content-type': 'application/json', origin: config.publicOrigin, ...(cookie ? { cookie } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const cookieOf = (res) => res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const first = await json(null, 'POST', '/api/setup', { username: 'admin', displayName: 'Admin', password: 'Test-pass-12345' });
  assert.equal(first.status, 201);
  const adminCookie = cookieOf(first);
  const ids = {};
  for (const name of ['amy', 'bob', 'cat']) {
    const r = await json(adminCookie, 'POST', '/api/admin/users', { username: name, displayName: name, password: 'Test-pass-12345' });
    assert.equal(r.status, 201, name);
    ids[name] = (await r.json()).user.id;
  }
  const login = async (name) => cookieOf(await json(null, 'POST', '/api/auth/signin', { username: name, password: 'Test-pass-12345' }));
  const cookies = { amy: await login('amy'), bob: await login('bob'), cat: await login('cat') };
  const chat = app.chatModule.chat;
  for (let i = 1; i <= 12; i++) await chat.sendToPeer(ids.amy, ids.bob, { kind: 'text', text: `m${i}`, clientId: `client-${i}-abcdefgh` });
  const conv = chat.dmWith(ids.amy, ids.bob);
  return { app, json, cookies, ids, cid: conv.id, config };
}

test('PUT view stores seq, GET returns viewSeq, bottom deletes it, others get 404', async () => {
  const { app, json, cookies, ids, cid } = await setup();
  try {
    const readBefore = (await (await json(cookies.bob, 'GET', `/api/chat/conversations/${cid}/messages?limit=5`)).json()).conversation.readSeq;
    const put = await json(cookies.amy, 'PUT', `/api/chat/conversations/${cid}/view`, { seq: 5 });
    assert.equal(put.status, 200);
    assert.deepEqual(await put.json(), { conversationId: cid, viewSeq: 5 });

    const stored = JSON.parse(app.store.settings.get(ids.amy, `chat.view.${cid}`));
    assert.equal(stored.seq, 5);
    assert.equal(typeof stored.at, 'number');

    const msgs = await (await json(cookies.amy, 'GET', `/api/chat/conversations/${cid}/messages?limit=5`)).json();
    assert.equal(msgs.conversation.viewSeq, 5);
    const detail = await (await json(cookies.amy, 'GET', `/api/chat/conversations/${cid}`)).json();
    assert.equal(detail.conversation.viewSeq, 5);
    const list = await (await json(cookies.amy, 'GET', '/api/chat/conversations?section=people')).json();
    assert.equal(list.items.find((c) => c.id === cid).viewSeq, 5);

    // 位置按用户存：对方看不到
    const peer = await (await json(cookies.bob, 'GET', `/api/chat/conversations/${cid}/messages?limit=5`)).json();
    assert.equal(peer.conversation.viewSeq, null);
    // 已读规则不受影响：写位置不动对方的已读
    assert.equal(peer.conversation.readSeq, readBefore);

    // 覆盖写
    await json(cookies.amy, 'PUT', `/api/chat/conversations/${cid}/view`, { seq: 9 });
    assert.equal(JSON.parse(app.store.settings.get(ids.amy, `chat.view.${cid}`)).seq, 9);

    const bottom = await json(cookies.amy, 'PUT', `/api/chat/conversations/${cid}/view`, { bottom: true });
    assert.deepEqual(await bottom.json(), { conversationId: cid, viewSeq: null });
    assert.equal(app.store.settings.get(ids.amy, `chat.view.${cid}`), null);
    const after = await (await json(cookies.amy, 'GET', `/api/chat/conversations/${cid}/messages?limit=5`)).json();
    assert.equal(after.conversation.viewSeq, null);

    // 不是这个会话的成员：和 /read 一样回 404，也不写任何东西
    const denied = await json(cookies.cat, 'PUT', `/api/chat/conversations/${cid}/view`, { seq: 3 });
    assert.equal(denied.status, 404);
    assert.equal(app.store.settings.get(ids.cat, `chat.view.${cid}`), null);
    const deniedRead = await json(cookies.cat, 'PUT', `/api/chat/conversations/${cid}/read`, { seq: 3 });
    assert.equal(deniedRead.status, 404);
  } finally { app.close(); }
});
