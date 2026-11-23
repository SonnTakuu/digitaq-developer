#!/usr/bin/env node
// Start the complete application host for the nweb-pm HTTP contract harness.
// The process owns only an in-memory/temporary test database and a synthetic
// PM token; it never reads deployment credentials.

import { serve } from '@hono/node-server';
import { randomBytes } from 'node:crypto';
import { chmodSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { createApp } from '../../../server/index.mjs';
import { HOST_MIGRATION, migrate, openDb } from '../../../server/db.mjs';
import { DEFAULT_CHAT_CONFIG } from '../../../server/chat/config.mjs';
import { migrations } from '../../../modules/board/server/schema.mjs';

const tokenFile = process.env.NWEB_TEST_TOKEN_FILE;
if (!tokenFile) throw new Error('NWEB_TEST_TOKEN_FILE is required');

const root = process.env.NWEB_TEST_ROOT || join(tmpdir(), 'nweb-pm-full-service');
const dataDir = process.env.NWEB_TEST_DATA_DIR || join(root, 'data');
const dbPath = process.env.NWEB_TEST_DB_PATH || join(root, 'service.db');
mkdirSync(dataDir, { recursive: true });
mkdirSync(join(root, 'web'), { recursive: true });

const token = `nwcp_${randomBytes(32).toString('base64url')}`;
writeFileSync(tokenFile, `${token}\n`, { encoding: 'utf8', mode: 0o600 });
chmodSync(tokenFile, 0o600);

const db = openDb(dbPath);
migrate(db, [HOST_MIGRATION, ...migrations]);

const config = {
  port: 0,
  publicOrigin: 'http://board.test',
  cookieSecure: false,
  dbPath,
  dataDir,
  secretKey: randomBytes(32),
  defaultLang: 'zh',
  postVisibility: 'workspace',
  webDir: join(root, 'web'),
  slugs: { chat: 'chat' },
  services: { chat: null },
  push: { enabled: false, publicKey: null, privateKey: null, subject: null, allowHosts: [] },
  chat: DEFAULT_CHAT_CONFIG,
  work: { pm: { agent: 'pm', names: { zh: 'PM', en: 'PM', ja: 'PM' }, allowDefault: [1] } },
  collab: { enabled: true, ownerId: 1, intake: 'inbox', tokens: [token], leaseSec: 600, pushMergeSec: 1 },
};

const app = createApp({ config, db, webDir: config.webDir });
const server = serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' }, (info) => {
  process.stdout.write(`READY ${info.port}\n`);
});

function stop() {
  try { app.chat?.transcriber?.stop?.(); } catch {}
  try { app.chatModule?.closeAll?.(); } catch {}
  try { app.collab?.stop?.(); } catch {}
  try { app.hub?.stop?.(); } catch {}
  try { server.close(); } catch {}
  try { db.close(); } catch {}
  if (!process.env.NWEB_TEST_KEEP_ROOT) {
    try { rmSync(root, { recursive: true, force: true }); } catch {}
  }
}
process.on('SIGTERM', () => { stop(); process.exit(0); });
process.on('SIGINT', () => { stop(); process.exit(130); });
