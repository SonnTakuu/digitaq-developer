import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../index.mjs';
import { HOST_MIGRATION, migrate, openDb } from '../db.mjs';
import { hashPassword } from '../password.mjs';
import { DEFAULT_CHAT_CONFIG } from '../chat/config.mjs';

// A database created before the glasses token shipped: every host table is
// there and migration 0 is recorded, but nweb_session has no `kind` column.
// Starting the current code on it must add the column so a correct-password
// sign-in works (it used to fail with 500).
test('old database without nweb_session.kind: startup adds the column and sign-in works', async () => {
  const root = mkdtempSync(join(tmpdir(), 'digitaq-session-kind-'));
  try {
    const dataDir = join(root, 'data');
    mkdirSync(dataDir);
    const dbPath = join(root, 'board.db');
    const db = openDb(dbPath);
    migrate(db, [HOST_MIGRATION]);
    db.exec('DROP TABLE nweb_session');
    db.exec(`CREATE TABLE nweb_session (
      id_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL, role TEXT, last_seen_at INTEGER, ua TEXT, addr_prefix TEXT
    )`);
    const cols = () => db.prepare('PRAGMA table_info(nweb_session)').all().map((c) => c.name);
    assert.ok(!cols().includes('kind'), 'fixture is an old database');
    assert.ok(db.prepare("SELECT 1 FROM nweb_meta WHERE key='migration:0'").get(), 'fixture has migration 0 recorded');

    const password = randomBytes(18).toString('base64url');
    db.prepare("INSERT INTO user (username, role, nickname, password_hash) VALUES ('owner', 'ADMIN', 'owner', ?)")
      .run(await hashPassword(password, 4));

    const config = {
      port: 0, publicOrigin: 'http://board.test', cookieSecure: false, dbPath, dataDir,
      secretKey: randomBytes(32), defaultLang: 'zh', postVisibility: 'workspace', webDir: dataDir,
      slugs: { chat: 'chat' }, services: { chat: null },
      push: { enabled: false, publicKey: null, privateKey: null, subject: null, allowHosts: [] },
      chat: DEFAULT_CHAT_CONFIG,
      work: { pm: { agent: 'pm', names: { zh: 'PM', en: 'PM', ja: 'PM' }, allowDefault: [1] } },
      collab: { enabled: false, ownerId: 1, intake: 'inbox', leaseSec: 600, tokens: [], pushMergeSec: 60 },
    };
    const app = createApp({ config, db, webDir: dataDir });
    assert.ok(cols().includes('kind'), 'startup added nweb_session.kind');

    const res = await app.request('/api/auth/signin', {
      method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://board.test' },
      body: JSON.stringify({ username: 'owner', password }),
    });
    assert.equal(res.status, 200, await res.clone().text());
    const cookie = (res.headers.getSetCookie?.() ?? []).map((raw) => raw.split(';')[0]).find((pair) => pair.startsWith('nweb_sid='));
    assert.ok(cookie, 'session cookie issued');
    const me = await app.request('/api/auth/me', { headers: { cookie } });
    assert.equal(me.status, 200);
    db.close();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('fresh and already-upgraded databases are left as they are', () => {
  const root = mkdtempSync(join(tmpdir(), 'digitaq-session-kind-'));
  try {
    const db = openDb(join(root, 'board.db'));
    migrate(db, [HOST_MIGRATION]);
    const stamp = db.prepare("SELECT value FROM nweb_meta WHERE key='migration:0'").get().value;
    migrate(db, [HOST_MIGRATION]);
    assert.equal(db.prepare("SELECT value FROM nweb_meta WHERE key='migration:0'").get().value, stamp);
    assert.ok(db.prepare('PRAGMA table_info(nweb_session)').all().some((c) => c.name === 'kind'));
    db.close();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
