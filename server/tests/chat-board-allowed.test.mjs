import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../index.mjs';
import { loadRuntime } from '../../config/runtime.mjs';
import { openDb } from '../db.mjs';

test('board chat whitelist: /view and /search pass, /dm stays 404', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'allowed-'));
  const config = loadRuntime({ NWEB_DB_PATH: join(dir, 'd.db'), NWEB_DATA_DIR: join(dir, 'files'), NWEB_SECRET_KEY: '11'.repeat(32) });
  const app = createApp({ config, db: openDb(config.dbPath) });
  try {
    const req = (cookie, method, path, body) => app.request(path, {
      method, headers: { 'content-type': 'application/json', origin: config.publicOrigin, ...(cookie ? { cookie } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const cookieOf = (res) => res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    const setup = await req(null, 'POST', '/api/setup', { username: 'admin', displayName: 'Admin', password: 'Test-pass-12345' });
    assert.equal(setup.status, 201);
    const cookie = cookieOf(setup);
    const search = await req(cookie, 'GET', '/api/chat/search?q=hello');
    assert.equal(search.status, 200);
    const view = await req(cookie, 'PUT', '/api/chat/conversations/nope/view', { seq: 1 });
    // 路由放行：即便会话不存在，也不是白名单挡下的「没有这个接口」
    assert.notEqual((await view.json()).error?.message, '没有这个接口');
    const dm = await req(cookie, 'GET', '/api/chat/dm/x');
    assert.equal(dm.status, 404);
    assert.equal((await dm.json()).error.code, 'not_found');
  } finally {
    app.close?.();
  }
});
