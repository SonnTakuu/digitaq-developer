import { randomUUID } from 'node:crypto';
import { badField, missing } from './views.mjs';

function snapshot(messages) {
  if (!Array.isArray(messages) || messages.some(id => typeof id !== 'string' || !/^M-\d{3,16}$/.test(id))) throw badField('messages');
  return JSON.stringify([...new Set(messages)]);
}

// Receipts survive a server restart, but only recent page actions are undoable.
// Keep them out of the public board view and bind both the page nonce and the authenticated principal.
export function applyResultBatch({ store, service, hub, now }, userId, body) {
  const { db } = store;
  const { page, receipt } = body;
  if (typeof page !== 'string' || !page.trim() || page.length > 128) throw badField('page');
  const undo = Object.hasOwn(body, 'receipt');
  if (undo === Object.hasOwn(body, 'messages')) throw badField('messages');
  if (undo && (typeof receipt !== 'string' || !/^[a-f0-9-]{36}$/.test(receipt))) throw badField('receipt');
  return store.tx(() => {
    const prefix = `resultUndo:${userId}:`;
    const target = 'id IN (SELECT value FROM json_each(?)) AND retracted_ms IS NULL';
    let rows, issued;
    if (undo) {
      const key = prefix + receipt, saved = store.getState(key);
      if (!saved || saved.page !== page) throw missing();
      rows = db.prepare(`UPDATE nweb_collab_message SET read_ms=NULL WHERE ${target} AND read_ms=? RETURNING id,ticket_id`)
        .all(JSON.stringify(saved.ids), saved.at);
      db.prepare('DELETE FROM nweb_collab_state WHERE key=?').run(key);
    } else {
      const at = now();
      rows = db.prepare(`UPDATE nweb_collab_message SET read_ms=? WHERE ${target} AND read_ms IS NULL RETURNING id,ticket_id`)
        .all(at, snapshot(body.messages));
      if (rows.length) {
        issued = randomUUID();
        store.setState(prefix + issued, { page, ids: rows.map(r => r.id), at });
        db.prepare('DELETE FROM nweb_collab_state WHERE rowid IN (SELECT rowid FROM nweb_collab_state WHERE key GLOB ? ORDER BY rowid DESC LIMIT -1 OFFSET 64)').run(prefix + '*');
      }
    }
    const read = rows.map(r => r.id), version = read.length ? store.bumpVersion() : store.version();
    if (read.length) {
      const changed = { projects: [], ideas: [], tickets: [...new Set(rows.map(r => r.ticket_id).filter(Boolean))], cards: [], messages: read };
      store.afterCommit(() => {
        store.noteChange(version, changed);
        hub.publish([userId], 'collab.update', { version, reasons: ['read'], changed, counts: service.counts() });
      });
    }
    return { ...(issued ? { receipt: issued } : {}), read, count: read.length, version };
  });
}
