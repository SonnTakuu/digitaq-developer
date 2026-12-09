import { writeTx } from '../../../../server/db.mjs';

// All methods are synchronous; callers can compose them in one SQLite transaction.
export function createCollabStore({ db, now = Date.now }) {
  // T-248: deleted or rewritten rows (vault drops, a masked chat message) leave no old bytes in the file.
  db.exec('PRAGMA secure_delete = ON');
  let effects = null;
  const afterCommit = (fn) => {
    if (effects) effects.push(fn);
    else fn();
  };
  const tx = (fn) => {
    if (effects || db.isTransaction) return fn();
    const pending = [];
    effects = pending;
    let result;
    try {
      result = writeTx(db, fn);
    } catch (error) {
      effects = null;
      throw error;
    }
    effects = null;
    for (const effect of pending) effect();
    return result;
  };
  const getState = (key) => {
    const row = db.prepare('SELECT value FROM nweb_collab_state WHERE key = ?')
      .get(key);
    return row ? JSON.parse(row.value) : null;
  };
  const setState = (key, value) =>
    db.prepare(`INSERT INTO nweb_collab_state (key,value) VALUES (?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value`).run(
      key,
      JSON.stringify(value),
    );
  const version = () => getState('version') ?? 0;
  // T-097: what changed at each version since this process started (memory only, last LOG_MAX versions).
  // Every bump opens an entry, so the versions are contiguous; a change the board cannot name as ids is marked full.
  const LOG_MAX = 500;
  const log = new Map();
  let logFrom = null;
  const KINDS = ['projects', 'ideas', 'tickets', 'cards', 'messages'];
  const entry = (v) => {
    let e = log.get(v);
    if (!e) {
      e = { full: false, ...Object.fromEntries(KINDS.map(k => [k, new Set()])) };
      log.set(v, e);
      while (log.size > LOG_MAX) { log.delete(log.keys().next().value); logFrom = log.keys().next().value; }
    }
    return e;
  };
  const bumpVersion = () => {
    const n = version() + 1;
    setState('version', n);
    if (logFrom == null) logFrom = n;
    entry(n);
    api.onBump?.();
    return n;
  };
  function noteChange(v, changed = {}, full = false) {
    if (logFrom == null || v < logFrom) return;
    const e = entry(v);
    if (full || changed.projects?.length) e.full = true;
    for (const k of KINDS) for (const id of changed[k] ?? []) e[k].add(id);
  }
  // Ids changed after version `since`, or null when that cannot be told (before this process, too old, unknown version).
  function changesSince(since) {
    const now = version();
    if (!Number.isSafeInteger(since) || since > now || logFrom == null || since < logFrom - 1) return null;
    const out = Object.fromEntries(KINDS.map(k => [k, new Set()]));
    for (let v = since + 1; v <= now; v++) {
      const e = log.get(v);
      if (!e || e.full) return null;
      for (const k of KINDS) for (const id of e[k]) out[k].add(id);
    }
    return out;
  }
  function nextId(prefix) {
    if (!['T', 'I', 'C', 'M'].includes(prefix)) {
      throw new RangeError('invalid prefix');
    }
    const key = `counter:${prefix}`;
    const n = (getState(key) ?? 0) + 1;
    setState(key, n);
    return { id: `${prefix}-${String(n).padStart(3, '0')}`, num: n };
  }
  function enqueue({ kind, dedupe, ctx, payload }) {
    return tx(() => {
      const prior = db.prepare(
        'SELECT seq, deliver_ms FROM nweb_collab_inbox WHERE dedupe=?',
      ).get(dedupe);
      if (prior) return { seq: Number(prior.seq), deliverAt: prior.deliver_ms };
      const deliver = now();
      const row = db.prepare(
        `INSERT INTO nweb_collab_inbox (kind,dedupe,ctx,payload,created_ms,deliver_ms,state)
        VALUES (?,?,?,?,?,?,'new')`,
      ).run(
        kind,
        dedupe,
        JSON.stringify(ctx),
        JSON.stringify(payload),
        now(),
        deliver,
      );
      afterCommit(() => queueMicrotask(() => api.onEnqueue?.(Number(row.lastInsertRowid), kind, ctx, payload)));
      return { seq: Number(row.lastInsertRowid), deliverAt: deliver };
    });
  }
  const insertToken = ({ digest, label, createdBy }) =>
    Number(
      db.prepare(
        'INSERT INTO nweb_collab_token (digest,label,created_ms,created_by) VALUES (?,?,?,?)',
      ).run(digest, label, now(), createdBy).lastInsertRowid,
    );
  const activeTokenDigests = () =>
    db.prepare(
      'SELECT id,digest,label FROM nweb_collab_token WHERE revoked_ms IS NULL ORDER BY id',
    ).all();
  const listTokens = () =>
    db.prepare(
      'SELECT id,label,created_ms,created_by,last_used_ms,revoked_ms FROM nweb_collab_token ORDER BY id',
    ).all();
  const touchToken = (id) =>
    db.prepare(
      'UPDATE nweb_collab_token SET last_used_ms=? WHERE id=? AND revoked_ms IS NULL',
    ).run(now(), id);
  const revokeToken = (id) =>
    db.prepare(
      'UPDATE nweb_collab_token SET revoked_ms=? WHERE id=? AND revoked_ms IS NULL',
    ).run(now(), id).changes > 0;
  const api = {
    db,
    now,
    tx,
    afterCommit,
    getState,
    setState,
    version,
    bumpVersion,
    noteChange,
    changesSince,
    nextId,
    enqueue,
    insertToken,
    activeTokenDigests,
    listTokens,
    touchToken,
    revokeToken,
  };
  return api;
}
