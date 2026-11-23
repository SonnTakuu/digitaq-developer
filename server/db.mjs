import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname } from 'node:path';

export class DbError extends Error {}
export const DEFAULT_REACTIONS = Object.freeze(['👍', '👎', '❤️', '🎉', '😄', '😕', '😢', '😡']);

// The host keeps the original account/session/attachment names so an app-107
// snapshot can be opened without a projection-specific account copy. Product
// tables outside this independent Developer host (memo/reaction/media/geo)
// are deliberately not created here.
export const HOST_MIGRATION = Object.freeze({
  version: 0,
  statements: [
    `CREATE TABLE IF NOT EXISTS system_setting (name TEXT NOT NULL UNIQUE, value TEXT NOT NULL, description TEXT NOT NULL DEFAULT '')`,
    `CREATE TABLE IF NOT EXISTS user (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      created_ts BIGINT NOT NULL DEFAULT (strftime('%s','now')),
      updated_ts BIGINT NOT NULL DEFAULT (strftime('%s','now')),
      row_status TEXT NOT NULL CHECK (row_status IN ('NORMAL','ARCHIVED')) DEFAULT 'NORMAL',
      username TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL DEFAULT 'USER',
      email TEXT NOT NULL DEFAULT '',
      nickname TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      avatar_url TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT ''
    )`,
    `CREATE TABLE IF NOT EXISTS user_setting (user_id INTEGER NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, UNIQUE(user_id,key))`,
    `CREATE TABLE IF NOT EXISTS attachment (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      uid TEXT NOT NULL UNIQUE,
      creator_id INTEGER NOT NULL,
      created_ts BIGINT NOT NULL DEFAULT (strftime('%s','now')),
      updated_ts BIGINT NOT NULL DEFAULT (strftime('%s','now')),
      filename TEXT NOT NULL DEFAULT '', blob BLOB DEFAULT NULL, type TEXT NOT NULL DEFAULT '',
      size INTEGER NOT NULL DEFAULT 0, memo_id INTEGER, storage_type TEXT NOT NULL DEFAULT '',
      reference TEXT NOT NULL DEFAULT '', payload TEXT NOT NULL DEFAULT '{}'
    )`,
    `CREATE TABLE IF NOT EXISTS nweb_session (
      id_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL, role TEXT, last_seen_at INTEGER, ua TEXT, addr_prefix TEXT, kind TEXT
    )`,
    `CREATE INDEX IF NOT EXISTS nweb_session_expires ON nweb_session(expires_at)`,
    `CREATE TABLE IF NOT EXISTS nweb_user_setting (
      user_id INTEGER NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL,
      updated_ts INTEGER NOT NULL, PRIMARY KEY(user_id,key)
    )`,
    `CREATE TABLE IF NOT EXISTS nweb_attachment_meta (
      attachment_id INTEGER PRIMARY KEY, width INTEGER NOT NULL, height INTEGER NOT NULL, created_ts INTEGER NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS nweb_instance_setting (
      key TEXT PRIMARY KEY, value_json TEXT NOT NULL, updated_at INTEGER NOT NULL, updated_by INTEGER
    )`,
  ],
  tables: ['system_setting', 'user', 'attachment', 'nweb_session', 'nweb_user_setting', 'nweb_attachment_meta', 'nweb_instance_setting'],
  // Columns added to existing tables after they first shipped. A database that
  // already has every table is only "satisfied" when these are present too,
  // otherwise run() must add them (old DBs without nweb_session.kind made a
  // correct-password sign-in fail with 500).
  columns: { nweb_session: ['role', 'last_seen_at', 'ua', 'addr_prefix', 'kind'], nweb_user_setting: ['updated_ts'] },
  run: (db) => {
    const columns = (table) => new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((column) => column.name));
    const add = (table, name, definition) => { if (!columns(table).has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`); };
    if (Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='nweb_session'").get())) {
      add('nweb_session', 'role', 'TEXT'); add('nweb_session', 'last_seen_at', 'INTEGER');
      add('nweb_session', 'ua', 'TEXT'); add('nweb_session', 'addr_prefix', 'TEXT');
      add('nweb_session', 'kind', 'TEXT');
    }
    if (Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='nweb_user_setting'").get())) add('nweb_user_setting', 'updated_ts', 'INTEGER NOT NULL DEFAULT 0');
  },
  verify: (db) => {
    const table = (name) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name));
    return ['system_setting', 'user', 'attachment', 'nweb_session', 'nweb_user_setting', 'nweb_attachment_meta', 'nweb_instance_setting'].every(table)
      && columnsPresent(db, HOST_MIGRATION.columns);
  },
});
export const MIGRATIONS = Object.freeze([HOST_MIGRATION]);

export function openDb(path) {
  const dir = dirname(path);
  if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new DbError('NWEB_DB_PATH 所在的目录不存在，请确认数据卷已挂载、路径写对');
  const db = new DatabaseSync(path);
  db.exec('PRAGMA busy_timeout = 10000; PRAGMA journal_mode = WAL;');
  return db;
}

export function writeTx(db, fn) {
  if (db.isTransaction) return fn();
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch {}
    throw error;
  }
}

function appliedVersions(db) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='nweb_meta'").get()) return new Set();
  const rows = db.prepare("SELECT key,value FROM nweb_meta WHERE key='schema_version' OR key LIKE 'migration:%'").all();
  const applied = new Set();
  let legacy = 0;
  for (const row of rows) {
    if (row.key === 'schema_version') legacy = Math.max(legacy, Number(row.value) || 0);
    else {
      const version = Number(String(row.key).slice('migration:'.length));
      if (Number.isInteger(version) && version >= 0) applied.add(version);
    }
  }
  // Early NWEB databases only wrote schema_version. Treat those versions as
  // applied for compatibility, but keep the explicit ledger as the source of
  // truth after the first additive migration is recorded.
  if (!applied.size && legacy > 0) for (let version = 1; version <= legacy; version++) applied.add(version);
  return applied;
}

function schemaVersion(db) {
  const row = db.prepare("SELECT value FROM nweb_meta WHERE key='schema_version'").get();
  return Number(row?.value) || 0;
}
export { schemaVersion };

function columnsPresent(db, columns) {
  if (!columns) return true;
  return Object.entries(columns).every(([table, names]) => {
    const have = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((column) => column.name));
    return names.every((name) => have.has(name));
  });
}

function migrationSatisfied(db, migration, applied) {
  if (migration.version === 0 && Array.isArray(migration.tables)) {
    const tablesPresent = migration.tables.every((table) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table)));
    if (tablesPresent && columnsPresent(db, migration.columns)) return true;
  }
  if (!applied.has(migration.version)) return false;
  if (typeof migration.verify === 'function') return Boolean(migration.verify(db));
  if (Array.isArray(migration.tables)) {
    return migration.tables.every((table) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table)));
  }
  return true;
}

/** Additive host migration runner; modules supply their own versioned entries. */
export function migrate(db, migrations = []) {
  db.exec('CREATE TABLE IF NOT EXISTS nweb_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  for (const migration of [...migrations].sort((a, b) => a.version - b.version)) {
    if (!Number.isInteger(migration.version)) continue;
    const done = appliedVersions(db);
    if (migrationSatisfied(db, migration, done)) continue;
    try {
      writeTx(db, () => {
        if (migration.run) migration.run(db);
        for (const statement of migration.statements ?? []) db.exec(statement);
        const put = db.prepare('INSERT INTO nweb_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
        put.run(`migration:${migration.version}`, String(Math.floor(Date.now() / 1000)));
        // Never lower a legacy schema_version when a late low-numbered module
        // migration is plugged back in. The ledger records the exact version;
        // the summary is monotonic only.
        put.run('schema_version', String(Math.max(schemaVersion(db), migration.version)));
      });
    } catch (error) {
      throw new DbError(`数据表升级到第 ${migration.version} 版失败，已回滚：${error.message}`);
    }
  }
  return Math.max(0, ...appliedVersions(db));
}
