import { isPoolIdea } from './idea-pool.mjs';

// Only a rethink establishes a ticket ↔ idea link. Keep acknowledged events and
// all rounds: the pool can allocate a different idea on the next return.
function resolve(db, ticket, seq) {
  const rows = db.prepare(`SELECT seq, json_extract(payload,'$.action') AS action,
    json_extract(payload,'$.ticket') AS ticket, json_extract(payload,'$.idea.id') AS idea,
    json_extract(ctx,'$.kind') AS kind, json_extract(ctx,'$.id') AS id
    FROM nweb_collab_inbox WHERE kind='idea_action' ORDER BY seq`).iterate();
  const links = new Map();
  let latest, source;
  for (const row of rows) {
    if (row.action === 'rethink') {
      if (links.has(row.idea) && links.get(row.idea) !== row.ticket &&
          (row.ticket === ticket || links.get(row.idea) === ticket)) return null;
      links.set(row.idea, row.ticket);
      if (row.ticket !== ticket && row.id !== ticket) continue;
      if (row.kind !== 'ticket' || row.ticket !== ticket || row.id !== ticket || !isPoolIdea('idea', row.idea)) return null;
    } else if (row.action === 'make_ticket') {
      if (links.get(row.idea) !== ticket && links.get(row.id) !== ticket) continue;
      if (row.kind !== 'idea' || row.id !== row.idea || row.ticket != null) return null;
    } else continue;
    latest = row;
    if (row.seq === seq) source = row;
  }
  return source && { source, latest };
}

export function sayIdeaResult(store, body, sendLine) {
  const { seq, ticket, result } = body.actionResult ?? {};
  const uncertain = { actionStatus: 'uncertain' };
  if (!Number.isSafeInteger(seq) || seq <= 0 || typeof ticket !== 'string' ||
      body.replyTo != null || body.options != null || body.files != null || body.restate != null || body.notice) return uncertain;
  return store.tx(() => {
    const match = resolve(store.db, ticket, seq);
    if (!match) return uncertain;
    const { source, latest } = match;
    const ctx = body.ctx;
    if (ctx !== undefined && !(ctx?.kind === 'ticket' && ctx.id === ticket) &&
        !(ctx?.kind === 'idea' && ctx.id === source.idea)) return uncertain;
    if (latest.seq !== seq) return { actionStatus: 'stale' };
    const stop = source.action === 'rethink';
    if (result !== (stop ? 'stopped' : 'restored')) return uncertain;
    const row = store.db.prepare('SELECT state FROM nweb_collab_ticket WHERE id=?').get(ticket);
    if (row?.state !== (stop ? 'dropped' : 'run')) return uncertain;
    // A high-water mark per ticket survives the 30-day opId sweep. Both this
    // receipt and the chat/feed writes commit under operations.run's write lock.
    const key = `idea-result:${ticket}`;
    if (store.getState(key) >= seq) return { actionStatus: 'duplicate' };
    // Separate chat clientId namespace from caller-supplied opIds (no colon).
    const sent = sendLine({ ...body, opId: `${key}:${seq}`, ctx: { kind: 'ticket', id: ticket } });
    store.setState(key, seq);
    return { actionStatus: 'sent', ...sent };
  });
}
