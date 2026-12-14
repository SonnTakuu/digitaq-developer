// Start with an empty process, reopen the same test DB, and substitute only
// the HTTP transport destination. Never contact the configured LAN endpoint.
import { openDb } from '../../../../server/db.mjs';
import { parseCollabConfig } from '../../server/collab/config.mjs';
import { createCollabStore } from '../../server/collab/store.mjs';
import { readDirectOwners } from '../../server/collab/direct-owners.mjs';

process.once('message', async ({ dbPath, env, port }) => {
  const db = openDb(dbPath);
  try {
    const config = parseCollabConfig(env).directOwners;
    const reader = { ...config, url: `http://127.0.0.1:${port}/owners.json` };
    const snapshot = await readDirectOwners(reader, createCollabStore({ db }));
    process.send(snapshot.lookup('T-001').seat);
  } catch (error) {
    if (error.code !== 'owners_unavailable') throw error;
    process.send(error.extra.reason);
  } finally { db.close(); }
});
