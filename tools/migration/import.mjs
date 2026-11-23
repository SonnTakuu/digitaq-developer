#!/usr/bin/env node

// Import a collaboration projection into a fresh Digitaq Developer host.
//
// The host schema is created by server/index.mjs (HOST_MIGRATION plus the
// registered modules). The transfer database is attached read-only, copied by
// common column names inside SQLite, and never used as the runtime database.
// The command also performs a read-only app.request() smoke check with a
// synthetic session and removes that probe row before returning.

import { createHash, randomBytes } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  statSync,
} from 'node:fs';
import { join, isAbsolute, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  aggregateFileDigest,
  assertDifferentNonNested,
  copyFileAtomic,
  ensureRegularFile,
  integrity,
  MigrationError,
  openReadOnly,
  parseArgs,
  quoteIdentifier,
  rowCount,
  sha256File,
  tableColumns,
  tableExists,
  usageError,
  walkFiles,
  writeJson,
} from './lib/sqlite.mjs';

const FORMAT = 'digitaq-developer-collaboration-projection';
const PROJECTION_DB_NAME = 'nweb.db';
const TARGET_DB_NAME = 'developer.db';
const FILES_DIR = 'files';
const IMPORT_MANIFEST = 'migration-import-manifest.json';
const USAGE = 'usage: node tools/migration/import.mjs --projection <projection-dir> --target <host-data-dir> --owner-id <positive-user-id> [--no-session-readback]  # writes <target>/developer.db and <target>/files/';

function readOnlyUri(path) {
  return `${pathToFileURL(path).href}?mode=ro&immutable=1`;
}

function parseOwner(value) {
  const owner = Number(value);
  if (!Number.isSafeInteger(owner) || owner < 1) throw usageError('--owner-id must be a positive integer');
  return owner;
}

function ensureTargetRoot(path) {
  const root = resolve(path);
  if (!existsSync(root)) {
    mkdirSync(root, { recursive: true });
    return root;
  }
  if (!lstatSync(root).isDirectory()) throw usageError('target must be a directory');
  for (const entry of readdirSync(root)) {
    if (entry !== FILES_DIR) throw usageError('target must be empty, or contain only an empty files/ directory');
  }
  const files = join(root, FILES_DIR);
  if (existsSync(files)) {
    if (!lstatSync(files).isDirectory() || readdirSync(files).length) throw usageError('target files/ directory must be empty');
  } else mkdirSync(files, { recursive: true });
  return root;
}

function safeRelative(path) {
  if (typeof path !== 'string' || !path || isAbsolute(path) || path.includes('\0')) return false;
  return path.split(/[\\/]+/).every((part) => part && part !== '.' && part !== '..');
}

function sqlColumns(columns) {
  return columns.map(quoteIdentifier).join(', ');
}

function sourceTables(db, manifest) {
  const tables = manifest.projection?.tables;
  if (!Array.isArray(tables) || tables.length === 0) throw new MigrationError('projection manifest has no table allowlist');
  for (const table of tables) {
    if (!tableExists(db, table)) throw new MigrationError(`projection is missing table ${table}`);
  }
  return tables;
}

function copyRowsAndSequences(db, tables, targetDataDir) {
  const comparisons = [];
  try {
    db.exec('BEGIN IMMEDIATE');
    for (const table of tables) {
      if (!tableExists(db, table)) throw new MigrationError(`host schema is missing projected table ${table}`);
      const sourceColumns = tableColumns(db, 'projection', table);
      const targetColumns = tableColumns(db, 'main', table);
      if (sourceColumns.some((column) => !targetColumns.includes(column))) {
        throw new MigrationError(`host schema is missing a projected column in ${table}`);
      }
      // The host is deliberately fresh, but clearing each projected table
      // makes the import deterministic if the caller accidentally pre-created
      // one of the tables with defaults.
      db.exec(`DELETE FROM main.${quoteIdentifier(table)}`);
      const columns = sqlColumns(sourceColumns);
      db.exec(`INSERT INTO main.${quoteIdentifier(table)} (${columns})
        SELECT ${columns} FROM projection.${quoteIdentifier(table)}`);
      const compareColumns = table === 'nweb_collab_file'
        ? sourceColumns.filter((column) => column !== 'path')
        : sourceColumns;
      comparisons.push({ table, columns: compareColumns });
    }
    if (schemaTableExists(db, 'main', 'sqlite_sequence') && schemaTableExists(db, 'projection', 'sqlite_sequence')) {
      const marks = tables.map(() => '?').join(', ');
      db.prepare(`INSERT OR REPLACE INTO main.sqlite_sequence(name,seq)
        SELECT name,seq FROM projection.sqlite_sequence WHERE name IN (${marks})`).run(...tables);
    }
    if (tableExists(db, 'nweb_collab_file')) {
      db.prepare("UPDATE main.nweb_collab_file SET path=rtrim(?, '/') || '/collab/' || id").run(targetDataDir);
    }
    db.exec('COMMIT');
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch {}
    throw error;
  }
  return comparisons;
}

function schemaTableExists(db, schema, table) {
  return Boolean(db.prepare(`SELECT 1 FROM ${quoteIdentifier(schema)}.sqlite_master WHERE type='table' AND name=?`).get(table));
}

function differenceCount(db, left, right, table, columns) {
  if (!columns.length) return { missing: 0, extra: 0 };
  const selected = sqlColumns(columns);
  const missing = Number(db.prepare(`SELECT count(*) AS n FROM
    (SELECT ${selected} FROM ${left}.${quoteIdentifier(table)}
     EXCEPT SELECT ${selected} FROM ${right}.${quoteIdentifier(table)})`).get().n);
  const extra = Number(db.prepare(`SELECT count(*) AS n FROM
    (SELECT ${selected} FROM ${right}.${quoteIdentifier(table)}
     EXCEPT SELECT ${selected} FROM ${left}.${quoteIdentifier(table)})`).get().n);
  return { missing, extra };
}

function compareProjectedRows(db, comparisons) {
  const rows = [];
  for (const item of comparisons) {
    const diff = differenceCount(db, 'projection', 'main', item.table, item.columns);
    if (diff.missing || diff.extra) {
      throw new MigrationError(`row set differs for ${item.table} (missing ${diff.missing}, extra ${diff.extra})`);
    }
    rows.push({ table: item.table, missing: 0, extra: 0, rows: rowCount(db, item.table) });
  }
  return rows;
}

function compareSequences(db, tables) {
  if (!schemaTableExists(db, 'main', 'sqlite_sequence') || !schemaTableExists(db, 'projection', 'sqlite_sequence')) return { rows: 0, equal: true };
  const marks = tables.map(() => '?').join(', ');
  const missing = Number(db.prepare(`SELECT count(*) AS n FROM
    (SELECT name,seq FROM projection.sqlite_sequence WHERE name IN (${marks})
     EXCEPT SELECT name,seq FROM main.sqlite_sequence WHERE name IN (${marks}))`).get(...tables, ...tables).n);
  const extra = Number(db.prepare(`SELECT count(*) AS n FROM
    (SELECT name,seq FROM main.sqlite_sequence WHERE name IN (${marks})
     EXCEPT SELECT name,seq FROM projection.sqlite_sequence WHERE name IN (${marks}))`).get(...tables, ...tables).n);
  const rows = Number(db.prepare(`SELECT count(*) AS n FROM projection.sqlite_sequence WHERE name IN (${marks})`).get(...tables).n);
  if (missing || extra) throw new MigrationError(`sqlite_sequence differs (missing ${missing}, extra ${extra})`);
  return { rows, equal: true };
}

function copyProjectionFiles(projectionFiles, targetFiles) {
  const files = walkFiles(projectionFiles);
  for (const file of files) copyFileAtomic(file.abs, join(targetFiles, file.rel));
  return files;
}

function validateFiles(db, targetFiles) {
  let references = 0;
  if (tableExists(db, 'nweb_collab_file')) {
    for (const row of db.prepare('SELECT id,size,path FROM nweb_collab_file').all()) {
      references += 1;
      const expected = `${targetFiles.replace(/\/$/, '')}/collab/${row.id}`;
      const file = join(targetFiles, 'collab', row.id);
      if (row.path !== expected || !existsSync(file) || statSync(file).size !== Number(row.size)) {
        throw new MigrationError('collaboration attachment does not match its target metadata');
      }
    }
  }
  if (tableExists(db, 'nweb_chat_file')) {
    for (const row of db.prepare("SELECT reference,size FROM nweb_chat_file WHERE reference<>''").all()) {
      references += 1;
      const file = join(targetFiles, row.reference);
      if (!safeRelative(row.reference) || !existsSync(file) || statSync(file).size !== Number(row.size)) {
        throw new MigrationError('chat attachment does not match its target metadata');
      }
    }
  }
  return references;
}

async function buildHost({ targetDbPath, targetDataDir, ownerId }) {
  const [{ createApp }, { loadRuntime }, { openDb }] = await Promise.all([
    import(pathToFileURL(resolve('server/index.mjs')).href),
    import(pathToFileURL(resolve('config/runtime.mjs')).href),
    import(pathToFileURL(resolve('server/db.mjs')).href),
  ]);
  const env = {
    NWEB_PORT: '18746',
    NWEB_PUBLIC_ORIGIN: 'http://127.0.0.1:18746',
    NWEB_DB_PATH: targetDbPath,
    NWEB_DATA_DIR: targetDataDir,
    NWEB_SECRET_KEY: randomBytes(32).toString('hex'),
    NWEB_DEFAULT_LANG: 'zh',
    NWEB_TRUST_PROXY: 'off',
    NWEB_COLLAB: 'on',
    NWEB_COLLAB_OWNER: String(ownerId),
    NWEB_PM_AGENT: 'pm',
    NWEB_PM_NAME: 'PM',
    NWEB_PM_ALLOW_USERS: String(ownerId),
    NWEB_PUSH_MOCK: 'off',
    NWEB_APNS_MOCK: 'off',
    NWEB_STT_MOCK: 'off',
  };
  const config = loadRuntime(env);
  const db = openDb(targetDbPath);
  const app = createApp({ config, db, log: () => {} });
  app.close?.();
  return { config, db, appFactory: createApp };
}

async function healthOnlyReadback({ config, db, appFactory, targetDataDir }) {
  // --no-session-readback: never creates a login session; board/attachment checks are done afterwards through the PM API.
  let app;
  try {
    app = appFactory({ config, db, log: () => {} });
    const health = await app.request(new Request('http://127.0.0.1:18746/api/health'));
    if (health.status !== 200) throw new MigrationError('server/index.mjs readback did not open health');
    const ticketRows = db.prepare("SELECT count(*) AS n FROM nweb_collab_ticket WHERE state <> 'dropped'").get().n;
    const cardRows = db.prepare("SELECT count(*) AS n FROM nweb_collab_card WHERE state IN ('pending','answered')").get().n;
    return { healthStatus: health.status, boardStatus: 'skipped', ticketRows: Number(ticketRows), cardRows: Number(cardRows), attachmentStatus: 'skipped', targetDataDir };
  } finally {
    try { app?.close?.(); } catch {}
  }
}

async function appReadback({ config, db, appFactory, ownerId, targetDataDir }) {
  const sessionId = randomBytes(32).toString('base64url');
  const sessionHash = createHash('sha256').update(sessionId).digest('hex');
  const now = Math.floor(Date.now() / 1000);
  db.prepare(`INSERT INTO nweb_session (id_hash,user_id,created_at,expires_at,role,last_seen_at,ua,addr_prefix)
    VALUES (?,?,?,?,?,?,?,?)`).run(sessionHash, ownerId, now, now + 600, null, now, 'migration-probe', null);
  let app;
  try {
    app = appFactory({ config, db, log: () => {} });
    const cookie = `nweb_sid=${sessionId}`;
    const health = await app.request(new Request('http://127.0.0.1:18746/api/health'));
    const board = await app.request(new Request('http://127.0.0.1:18746/api/collab/board', { headers: { cookie } }));
    const boardBody = await board.json().catch(() => ({}));
    if (health.status !== 200 || board.status !== 200) throw new MigrationError('server/index.mjs readback did not open health and board');
    const ticketRows = db.prepare("SELECT count(*) AS n FROM nweb_collab_ticket WHERE state <> 'dropped'").get().n;
    const cardRows = db.prepare("SELECT count(*) AS n FROM nweb_collab_card WHERE state IN ('pending','answered')").get().n;
    const attachment = db.prepare('SELECT id,size FROM nweb_collab_file ORDER BY id LIMIT 1').get();
    let attachmentStatus = null;
    let attachmentBytes = 0;
    if (attachment) {
      const response = await app.request(new Request(`http://127.0.0.1:18746/api/collab/files/${attachment.id}`, { headers: { cookie } }));
      attachmentStatus = response.status;
      attachmentBytes = (await response.arrayBuffer()).byteLength;
      if (attachmentStatus !== 200 || attachmentBytes !== Number(attachment.size)) throw new MigrationError('server/index.mjs attachment readback failed');
    }
    return {
      healthStatus: health.status,
      boardStatus: board.status,
      boardTickets: Array.isArray(boardBody.tickets) ? boardBody.tickets.length : 0,
      boardCards: Array.isArray(boardBody.cards) ? boardBody.cards.length : 0,
      ticketRows: Number(ticketRows),
      cardRows: Number(cardRows),
      attachmentStatus,
      attachmentBytes,
      targetDataDir,
    };
  } finally {
    try { app?.close?.(); } catch {}
    db.prepare('DELETE FROM nweb_session WHERE id_hash=?').run(sessionHash);
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2), { projection: 'string', target: 'string', 'owner-id': 'string', 'no-session-readback': 'boolean' }, USAGE);
  if (!args.projection || !args.target || !args['owner-id']) throw usageError(USAGE);
  const projectionRoot = resolve(args.projection);
  const targetRoot = ensureTargetRoot(args.target);
  assertDifferentNonNested(projectionRoot, targetRoot);
  const ownerId = parseOwner(args['owner-id']);
  const manifestPath = join(projectionRoot, 'migration-manifest.json');
  const projectionDbPath = join(projectionRoot, PROJECTION_DB_NAME);
  const projectionFiles = join(projectionRoot, FILES_DIR);
  ensureRegularFile(manifestPath, 'projection manifest');
  ensureRegularFile(projectionDbPath, 'projection database');
  if (!existsSync(projectionFiles) || !lstatSync(projectionFiles).isDirectory()) throw usageError('projection files directory not found');
  const manifest = JSON.parse(await (await import('node:fs/promises')).readFile(manifestPath, 'utf8'));
  if (manifest.format !== FORMAT) throw new MigrationError('unsupported projection format');
  const projectionHashBefore = await sha256File(projectionDbPath);
  const targetFiles = join(targetRoot, FILES_DIR);
  mkdirSync(targetFiles, { recursive: true });
  const targetDbPath = join(targetRoot, TARGET_DB_NAME);
  const host = await buildHost({ targetDbPath, targetDataDir: targetFiles, ownerId });
  const db = host.db;
  let comparison;
  let sequence;
  let fileEvidence;
  let readback;
  try {
    const projection = openReadOnly(projectionDbPath);
    const tables = sourceTables(projection, manifest);
    projection.close();
    db.prepare('ATTACH DATABASE ? AS projection').run(readOnlyUri(projectionDbPath));
    comparison = copyRowsAndSequences(db, tables, targetFiles);
    fileEvidence = copyProjectionFiles(projectionFiles, targetFiles);
    try {
      const rows = compareProjectedRows(db, comparison);
      sequence = compareSequences(db, tables);
      const references = validateFiles(db, targetFiles);
      const integrityResult = integrity(db);
      if (integrityResult.foreignKeyViolations) throw new MigrationError('target host has foreign-key violations after import');
      const digest = await aggregateFileDigest(targetFiles, walkFiles(targetFiles));
      const projectionDigest = await aggregateFileDigest(projectionFiles, walkFiles(projectionFiles));
      if (JSON.stringify(digest) !== JSON.stringify(projectionDigest)) throw new MigrationError('target attachment tree differs from projection');
      db.exec('DETACH DATABASE projection');
      readback = args['no-session-readback']
        ? await healthOnlyReadback({ ...host, targetDataDir: targetFiles })
        : await appReadback({ ...host, ownerId, targetDataDir: targetFiles });
      const projectionHashAfter = await sha256File(projectionDbPath);
      if (projectionHashAfter !== projectionHashBefore) throw new MigrationError('projection database changed during host import/readback');
      writeJson(join(targetRoot, IMPORT_MANIFEST), {
        format: 'digitaq-developer-migration-import',
        formatVersion: 1,
        hostSchemaStrategy: 'fresh-server-index-migrations-before-import',
        sourceProjectionSha256: projectionHashBefore,
        tables,
        rows,
        sequence,
        referencedFiles: references,
        files: digest,
        sourceProjectionUnchanged: true,
        readback,
      });
      console.log(`import ok: ${tables.length} tables, ${rows.reduce((sum, row) => sum + row.rows, 0)} rows, ${digest.files} files; health ${readback.healthStatus}, board ${readback.boardStatus}, attachment ${readback.attachmentStatus ?? 'none'}`);
    } finally {
      try { db.exec('DETACH DATABASE projection'); } catch {}
    }
  } finally {
    try { db.close(); } catch {}
  }
}

main().catch((error) => {
  console.error(error instanceof MigrationError ? `migration import: ${error.message}` : `migration import failed: ${error.stack ?? error.message}`);
  process.exitCode = error instanceof MigrationError ? 2 : 1;
});
