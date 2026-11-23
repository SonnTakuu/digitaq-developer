import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { randomBytes } from 'node:crypto';
import { chmodSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';

import { migrate } from '../../../server/db.mjs';
import { apiError, AppError } from '../../../server/errors.mjs';
import { register, migrations } from '../../../modules/board/server/index.mjs';

const tokenFile = process.env.NWEB_TEST_TOKEN_FILE;
if (!tokenFile) throw new Error('NWEB_TEST_TOKEN_FILE is required');

const dataDir = process.env.NWEB_TEST_DATA_DIR || join(tmpdir(), 'nweb-pm-http-contract');
mkdirSync(dataDir, { recursive: true });
const token = `nwcp_${randomBytes(32).toString('base64url')}`;
writeFileSync(tokenFile, `${token}\n`, { encoding: 'utf8', mode: 0o600 });
chmodSync(tokenFile, 0o600);

const db = new DatabaseSync(':memory:');
migrate(db, migrations);

const app = new Hono();
app.onError((error, context) => error instanceof AppError
  ? apiError(context, error.status, error.code, error.message, error.headers, error.extra)
  : apiError(context, 500, 'internal', '服务器出错了'));
const conversations = new Map();
let messageNumber = 0;
const chatStore = {
  getConv(id) { return conversations.get(id) ?? null; },
  member() { return { hidden: 0 }; },
  getMsgById() { return null; },
  getMsgByUid() { return null; },
  openFile() { return null; },
};
const chat = {
  projectBot() { return 'pm'; },
  setCollab() {},
  createAssistantConv(ownerId, options = {}) {
    const id = 'fixture-conversation';
    conversations.set(id, { id, uid: id, type: 'assistant', agent_bot: options.bot || 'pm', ownerId });
    return { conversation: conversations.get(id) };
  },
  agentFor() {
    return {
      send({ conversationId, clientId, text }) {
        messageNumber += 1;
        return { message: { id: `fixture-message-${messageNumber}`, conversationId, clientId, text } };
      },
    };
  },
};
const hostStore = {
  users: {
    getById(id) { return { id, username: 'fixture-owner', displayName: 'Fixture Owner' }; },
  },
};
const hub = { publish() {} };
const workAccess = { allowed() { return true; } };
const config = {
  dataDir,
  collab: {
    enabled: true,
    ownerId: 1,
    intake: 'inbox',
    tokens: [token],
    leaseSec: 60,
    pushMergeSec: 1,
  },
};

const registered = register({
  app,
  db,
  config,
  store: hostStore,
  sessions: {},
  chat,
  chatStore,
  hub,
  push: null,
  workAccess,
  dataDir,
  env: {},
});

// These are disposable Owner-say items for exercising the real inbox claim,
// release, reopen and ack HTTP routes. They are deliberately not part of
// export/import, just like production inbox rows.
for (let i = 1; i <= 4; i += 1) {
  registered.collab.store.enqueue({
    kind: 'say',
    dedupe: `http-contract-say-${i}`,
    ctx: { kind: 'none' },
    payload: {
      say: {
        msgUid: `fixture-owner-message-${i}`,
        convUid: 'fixture-conversation',
        input: 'text',
        text: 'synthetic inbox item',
        intent: null,
        files: [],
        voice: null,
        replyTo: null,
      },
    },
  });
}

const server = serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' }, (info) => {
  process.stdout.write(`READY ${info.port}\n`);
});

function stop() {
  registered.stop();
  server.close();
  db.close();
  try { rmSync(dataDir, { recursive: true, force: true }); } catch {}
}
process.on('SIGTERM', () => { stop(); process.exit(0); });
process.on('SIGINT', () => { stop(); process.exit(130); });
