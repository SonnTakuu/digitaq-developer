import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Hono } from 'hono';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { register, migrations } from '../server/index.mjs';
import { migrate } from '../../../server/db.mjs';

test('board module registers its routes and migrations through the host contract', async () => {
  const app = new Hono();
  const db = new DatabaseSync(':memory:');
  const dataDir = mkdtempSync(join(tmpdir(), 'digitaq-board-test-'));
  try {
    migrate(db, migrations);
    const registered = register({
      app,
      db,
      config: {
        collab: { enabled: false, ownerId: null, intake: 'inbox', tokens: [], leaseSec: 600, pushMergeSec: 60 },
        dataDir,
      },
      store: {},
      sessions: {},
      chat: {},
      chatStore: {},
      hub: null,
      push: null,
      workAccess: { allowed: () => false },
    });
    assert.equal(registered.id, 'board');
    assert.deepEqual(registered.migrations.map((migration) => migration.version), [57, 60, 61, 62, 63, 64, 65, 66, 67, 71]);
    assert.equal((await app.request('/api/collab')).status, 404);
    registered.stop();
  } finally {
    db.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

