#!/usr/bin/env node

// Project the collaboration data from an OFFLINE NWEB SQLite backup.
//
// This tool deliberately does not copy the source database or its whole files
// tree. It attaches the source read-only to a new SQLite database, projects a
// fixed table allowlist with SQL INSERT ... SELECT statements, and copies only
// binary files referenced by projected collaboration cards/chat messages.
// Account rows and PM token rows are preserved as-is in the projection; no
// credential value is selected into JavaScript or printed.

import {
  existsSync,
  lstatSync,
  mkdirSync,
  statSync,
} from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  aggregateFileDigest,
  assertDifferentNonNested,
  copyFileAtomic,
  ensureEmptyOutput,
  ensureRegularFile,
  integrity,
  MigrationError,
  openReadOnly,
  openWritable,
  parseArgs,
  quoteIdentifier,
  rowCount,
  sha256File,
  schemaSnapshot,
  tableExists,
  tableNames,
  usageError,
  walkFiles,
  writeJson,
} from './lib/sqlite.mjs';

const FORMAT_VERSION = 1;
const DB_NAME = 'nweb.db';
const FILES_DIR = 'files';
const MANIFEST_NAME = 'migration-manifest.json';
const USAGE = 'usage: node tools/migration/export.mjs --source <offline-backup-dir> --out <empty-dir> --target-data-dir <absolute-path> --pm-agent <bot> (--user-ids <id,id,...> | --all-users) [--all-collab-files]';

// Keep this list intentionally narrow. If a new collaboration feature adds a
// table, the backend must extend this list and the projection tests together.
const TABLE_ALLOWLIST = Object.freeze([
  'user',
  'nweb_instance_setting',
  'system_setting',
  'nweb_user_setting',
  'nweb_session',
  'nweb_push_sub',
  'nweb_push_apns',
  'nweb_collab_state',
  'nweb_collab_project',
  'nweb_collab_idea',
  'nweb_collab_ticket',
  'nweb_collab_step',
  'nweb_collab_card',
  'nweb_collab_message',
  'nweb_collab_line',
  'nweb_collab_inbox',
  'nweb_collab_event',
  'nweb_collab_op',
  'nweb_collab_client_op',
  'nweb_collab_file',
  'nweb_collab_token',
  'nweb_chat_conv',
  'nweb_chat_member',
  'nweb_chat_msg',
  'nweb_chat_hidden',
  'nweb_chat_file',
  'nweb_chat_heard',
  'nweb_chat_agent_update',
  'nweb_chat_agent_state',
]);

const REQUIRED_TABLES = Object.freeze([
  'user',
  'nweb_collab_state',
  'nweb_collab_project',
  'nweb_collab_idea',
  'nweb_collab_ticket',
  'nweb_collab_step',
  'nweb_collab_card',
  'nweb_collab_message',
  'nweb_collab_line',
  'nweb_collab_inbox',
  'nweb_collab_event',
  'nweb_collab_op',
  'nweb_collab_client_op',
  'nweb_collab_file',
  'nweb_collab_token',
  'nweb_chat_conv',
  'nweb_chat_member',
  'nweb_chat_msg',
  'nweb_chat_file',
]);

function parseIds(value) {
  const items = String(value ?? '').split(',').map((item) => item.trim()).filter(Boolean);
  const ids = items.map((item) => Number(item));
  if (!ids.length || ids.some((id) => !Number.isSafeInteger(id) || id < 1)) throw usageError('--user-ids must be comma-separated positive integer ids');
  return [...new Set(ids)];
}

function pathIsSafeRelative(value) {
  if (typeof value !== 'string' || !value || isAbsolute(value) || value.includes('\0')) return false;
  return value.split(/[\\/]+/).every((part) => part && part !== '.' && part !== '..');
}

function tableSchema(source, table) {
  const row = source.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name=?").get(table);
  if (!row?.sql) throw new MigrationError(`source table has no creatable schema: ${table}`);
  return row.sql;
}

function sourceSchemaVersion(source) {
  if (!tableExists(source, 'nweb_meta')) return null;
  const row = source.prepare("SELECT value FROM nweb_meta WHERE key='schema_version'").get();
  const value = Number(row?.value);
  return Number.isSafeInteger(value) ? value : null;
}

function selectedChatPredicate(sourceAlias = 'source', outerAlias = '') {
  const state = `${sourceAlias}.nweb_collab_state`;
  const lines = `${sourceAlias}.nweb_collab_line`;
  const projects = `${sourceAlias}.nweb_collab_project`;
  const uid = outerAlias ? `${outerAlias}.uid` : 'uid';
  return `(${uid} IN (SELECT json_extract(value,'$') FROM ${state} WHERE key='homeConvUid') OR ${uid} IN (SELECT conv_uid FROM ${projects} WHERE conv_uid IS NOT NULL) OR ${uid} IN (SELECT conv_uid FROM ${lines} WHERE conv_uid IS NOT NULL))`;
}

function projectionWhere(table, sourceAlias, userIds, { allCollabFiles = false, allUsers = false, pmAgent = 'pm' } = {}) {
  const ids = userIds.map(() => '?').join(', ');
  const chatConvs = `SELECT id FROM ${sourceAlias}.nweb_chat_conv WHERE ${selectedChatPredicate(sourceAlias)}`;
  const chatMessages = `SELECT id FROM ${sourceAlias}.nweb_chat_msg WHERE conv_id IN (${chatConvs})`;
  const chatFiles = `SELECT file_id FROM ${sourceAlias}.nweb_chat_msg WHERE conv_id IN (${chatConvs}) AND file_id IS NOT NULL`;
  switch (table) {
    case 'user': return allUsers
      ? null
      : `id IN (${ids}) OR id IN (SELECT user_id FROM ${sourceAlias}.nweb_chat_member WHERE conv_id IN (${chatConvs})) OR id IN (SELECT sender_id FROM ${sourceAlias}.nweb_chat_msg WHERE conv_id IN (${chatConvs}) AND sender_id IS NOT NULL) OR id IN (SELECT created_by FROM ${sourceAlias}.nweb_collab_token WHERE created_by IS NOT NULL)`;
    case 'nweb_user_setting':
    case 'nweb_session':
    case 'nweb_push_sub':
    case 'nweb_push_apns': return allUsers ? null : `user_id IN (${ids})`;
    case 'nweb_instance_setting': return `key IN ('instance.nweb','instance.appearance','instance.defaults','instance.push','instance.stt','chat.bots.pm.allow')`;
    case 'system_setting': return `name IN ('BASIC','GENERAL','STORAGE','MEMO_RELATED')`;
    case 'nweb_chat_conv': return selectedChatPredicate(sourceAlias);
    case 'nweb_chat_member': return `conv_id IN (${chatConvs})`;
    case 'nweb_chat_msg': return `conv_id IN (${chatConvs})`;
    case 'nweb_chat_hidden': return `msg_id IN (${chatMessages})`;
    case 'nweb_chat_file': return allCollabFiles
      ? `conv_id IN (${chatConvs})`
      : `id IN (${chatFiles}) AND conv_id IN (${chatConvs})`;
    case 'nweb_chat_heard': return `msg_id IN (${chatMessages})`;
    case 'nweb_chat_agent_update':
    case 'nweb_chat_agent_state': return 'bot = ?';
    case 'nweb_collab_file': return allCollabFiles
      ? null
      : `id IN (SELECT DISTINCT j.value FROM ${sourceAlias}.nweb_collab_card c, json_tree(c.body) j WHERE json_valid(c.body) AND j.key='fileId' AND typeof(j.value)='text')`;
    default: return null;
  }
}

function ensureForeignKeyClosure(source, presentTables) {
  for (const table of presentTables) {
    const refs = source.prepare(`PRAGMA foreign_key_list(${quoteIdentifier(table)})`).all();
    for (const ref of refs) {
      if (!presentTables.includes(ref.table)) throw new MigrationError(`allowlist omits foreign-key target ${table} -> ${ref.table}`);
    }
  }
}

function createProjectedSchema(source, target, tables) {
  target.exec('PRAGMA foreign_keys = OFF');
  for (const table of tables) target.exec(tableSchema(source, table));
  // Copy only indexes/triggers attached to projected tables. Virtual-table
  // internals and indexes for omitted modules are intentionally excluded.
  for (const object of source.prepare("SELECT type, name, tbl_name, sql FROM sqlite_master WHERE type IN ('index','trigger') AND sql IS NOT NULL ORDER BY type, name").all()) {
    if (tables.includes(object.tbl_name)) target.exec(object.sql);
  }
}

function projectRows(source, target, tables, userIds, options = {}) {
  const counts = {};
  const userScoped = new Set(['user', 'nweb_user_setting', 'nweb_session', 'nweb_push_sub', 'nweb_push_apns']);
  for (const table of tables) {
    const where = projectionWhere(table, 'source', userIds, options);
    const sql = `INSERT INTO main.${quoteIdentifier(table)} SELECT * FROM source.${quoteIdentifier(table)}${where ? ` WHERE ${where}` : ''}`;
    const args = userScoped.has(table) && !options.allUsers
      ? userIds
      : table === 'nweb_chat_agent_update' || table === 'nweb_chat_agent_state'
        ? [options.pmAgent]
        : [];
    target.prepare(sql).run(...args);
    counts[table] = rowCount(target, table);
  }
  return counts;
}

function rewriteCollabPaths(target, targetDataDir) {
  if (!tableExists(target, 'nweb_collab_file')) return 0;
  return target.prepare("UPDATE nweb_collab_file SET path=rtrim(?, '/') || '/collab/' || id").run(targetDataDir).changes;
}

function collectReferencedFiles(source, sourceFiles, targetFiles, { allCollabFiles = false } = {}) {
  const files = [];
  const copiedTargets = new Set();
  const add = (sourcePath, targetPath, size) => {
    if (!sourcePath || !targetPath || !pathIsSafeRelative(targetPath)) throw new MigrationError('attachment reference is not a safe relative path');
    const sourceFile = resolve(sourceFiles, sourcePath);
    const sourceRoot = resolve(sourceFiles);
    const rel = relative(sourceRoot, sourceFile);
    if (rel.startsWith('..') || isAbsolute(rel) || !existsSync(sourceFile) || !lstatSync(sourceFile).isFile()) throw new MigrationError('referenced attachment is missing from the offline files directory');
    if (statSync(sourceFile).size !== Number(size)) throw new MigrationError('referenced attachment size differs from its metadata');
    if (!copiedTargets.has(targetPath)) {
      copyFileAtomic(sourceFile, join(targetFiles, targetPath));
      copiedTargets.add(targetPath);
      files.push({ sourceFile, targetPath, size: Number(size) });
    }
  };

  // Formal Developer cutover uses every collaboration file row so uploads
  // that are not yet referenced by a card, or are referenced only by history,
  // remain recoverable. A bounded rehearsal may omit those rows explicitly.
  const cardIds = allCollabFiles
    ? source.prepare('SELECT id FROM source.nweb_collab_file').all().map((row) => row.id)
    : source.prepare(`SELECT DISTINCT j.value AS id
      FROM source.nweb_collab_card c, json_tree(c.body) j
      WHERE json_valid(c.body) AND j.key='fileId' AND typeof(j.value)='text'`).all().map((row) => row.id);
  const seen = new Set();
  for (const id of cardIds) {
    if (seen.has(`collab:${id}`)) continue;
    const row = source.prepare('SELECT id, size FROM source.nweb_collab_file WHERE id=?').get(id);
    if (!row) throw new MigrationError('a collaboration card references a missing screenshot row');
    add(join('collab', row.id), join('collab', row.id), row.size);
    seen.add(`collab:${id}`);
  }

  const chatRows = allCollabFiles
    ? source.prepare(`SELECT DISTINCT f.reference, f.size
      FROM source.nweb_chat_file f
      JOIN source.nweb_chat_conv c ON c.id=f.conv_id
      WHERE ${selectedChatPredicate('source', 'c')}`).all()
    : source.prepare(`SELECT DISTINCT f.reference, f.size
      FROM source.nweb_chat_file f
      JOIN source.nweb_chat_msg m ON m.file_id=f.id
      JOIN source.nweb_chat_conv c ON c.id=m.conv_id
      WHERE ${selectedChatPredicate('source', 'c')}`).all();
  for (const row of chatRows) add(row.reference, row.reference, row.size);
  return files;
}

function validateProjectedReferences(target, targetFiles) {
  let checked = 0;
  for (const row of target.prepare("SELECT reference, size FROM nweb_chat_file WHERE reference<>''").all()) {
    checked += 1;
    const file = join(targetFiles, row.reference);
    if (!pathIsSafeRelative(row.reference) || !existsSync(file) || statSync(file).size !== Number(row.size)) throw new MigrationError('projected chat attachment is missing or has the wrong size');
  }
  for (const row of target.prepare('SELECT id, size FROM nweb_collab_file').all()) {
    checked += 1;
    const file = join(targetFiles, 'collab', row.id);
    if (!existsSync(file) || statSync(file).size !== Number(row.size)) throw new MigrationError('projected collaboration attachment is missing or has the wrong size');
  }
  return checked;
}

function validateOptions(args) {
  if (!args.source || !args.out || !args['target-data-dir'] || !args['pm-agent'] || (!args['user-ids'] && !args['all-users'])) throw usageError(USAGE);
  if (!isAbsolute(args['target-data-dir'])) throw usageError('--target-data-dir must be an absolute path');
  return {
    source: resolve(args.source),
    out: resolve(args.out),
    targetDataDir: resolve(args['target-data-dir']),
    pmAgent: String(args['pm-agent']),
    userIds: args['user-ids'] ? parseIds(args['user-ids']) : [],
    allUsers: Boolean(args['all-users']),
    allCollabFiles: Boolean(args['all-collab-files']),
  };
}

function readOnlyDatabaseUri(path) {
  // An immutable URI is safe only for a compact offline copy. If a WAL/SHM
  // sidecar is present, let SQLite read the sidecar in read-only mode instead
  // of silently ignoring committed pages.
  const sidecar = existsSync(`${path}-wal`) || existsSync(`${path}-shm`);
  const query = sidecar ? 'mode=ro' : 'mode=ro&immutable=1';
  return { uri: `${pathToFileURL(path).href}?${query}`, immutable: !sidecar };
}

async function sourceDatabaseEvidence(path) {
  const entries = [];
  for (const suffix of ['', '-wal', '-shm']) {
    const candidate = `${path}${suffix}`;
    if (!existsSync(candidate)) continue;
    entries.push({ suffix, size: statSync(candidate).size, sha256: await sha256File(candidate) });
  }
  return entries;
}

function copySequences(target, tables) {
  if (!tables.length) return;
  const marks = tables.map(() => '?').join(', ');
  target.prepare(`INSERT OR REPLACE INTO main.sqlite_sequence(name,seq)
    SELECT name,seq FROM source.sqlite_sequence WHERE name IN (${marks})`).run(...tables);
}

async function main() {
  const args = parseArgs(process.argv.slice(2), {
    source: 'string',
    out: 'string',
    'target-data-dir': 'string',
    'user-ids': 'string',
    'pm-agent': 'string',
    'all-users': 'boolean',
    'all-collab-files': 'boolean',
  }, USAGE);
  const options = validateOptions(args);
  const sourceDbPath = join(options.source, DB_NAME);
  const sourceFiles = join(options.source, FILES_DIR);
  ensureRegularFile(sourceDbPath, 'source database');
  if (!existsSync(sourceFiles) || !lstatSync(sourceFiles).isDirectory()) throw usageError('source files directory not found');
  options.out = ensureEmptyOutput(options.out);
  assertDifferentNonNested(options.source, options.out);
  const outFiles = join(options.out, FILES_DIR);
  mkdirSync(outFiles, { recursive: true });

  const sourceBefore = await sourceDatabaseEvidence(sourceDbPath);
  const source = openReadOnly(sourceDbPath);
  const started = Date.now();
  let target;
  try {
    const sourceCheck = integrity(source);
    if (sourceCheck.foreignKeyViolations) throw new MigrationError(`source has ${sourceCheck.foreignKeyViolations} foreign-key violation(s); refusing to project`);
    const available = tableNames(source);
    const sourceVersion = sourceSchemaVersion(source);
    const missingRequired = REQUIRED_TABLES.filter((table) => !available.includes(table));
    if (missingRequired.length) throw new MigrationError(`source is missing required collaboration table(s): ${missingRequired.join(', ')}`);
    const tables = TABLE_ALLOWLIST.filter((table) => available.includes(table));
    ensureForeignKeyClosure(source, tables);

    const outDbPath = join(options.out, DB_NAME);
    target = openWritable(outDbPath);
    const sourceAttach = readOnlyDatabaseUri(sourceDbPath);
    target.prepare('ATTACH DATABASE ? AS source').run(sourceAttach.uri);
    createProjectedSchema(source, target, tables);
    const rowCounts = projectRows(source, target, tables, options.userIds, options);
    copySequences(target, tables);
    const pathRows = rewriteCollabPaths(target, options.targetDataDir);
    const copiedFiles = collectReferencedFiles(target, sourceFiles, outFiles, options);
    const checkedReferences = validateProjectedReferences(target, outFiles);
    target.exec('PRAGMA foreign_keys = ON');
    const targetCheck = integrity(target);
    if (targetCheck.foreignKeyViolations) throw new MigrationError(`projection has ${targetCheck.foreignKeyViolations} foreign-key violation(s)`);
    const projectedSchema = schemaSnapshot(target);
    target.exec('DETACH DATABASE source');
    target.close();
    target = null;

    const sourceAfter = await sourceDatabaseEvidence(sourceDbPath);
    if (JSON.stringify(sourceBefore) !== JSON.stringify(sourceAfter)) {
      throw new MigrationError('source database or WAL/SHM content changed during projection');
    }

    const fileEvidence = await aggregateFileDigest(outFiles, walkFiles(outFiles));
    const manifest = {
      format: 'digitaq-developer-collaboration-projection',
      formatVersion: FORMAT_VERSION,
      createdAt: new Date(started).toISOString(),
      source: {
        database: { size: statSync(sourceDbPath).size, sha256: sourceBefore.find((item) => item.suffix === '')?.sha256 ?? null },
        sidecars: sourceBefore.filter((item) => item.suffix !== ''),
        schemaVersion: sourceVersion,
        readOnly: true,
        networkUsed: false,
        fullDatabaseCopied: false,
        fullFilesTreeCopied: false,
        attachedReadOnly: true,
        immutableAttach: sourceAttach.immutable,
      },
      projection: {
        tables,
        omittedAllowlistTables: TABLE_ALLOWLIST.filter((table) => !tables.includes(table)),
        selectedUserCount: options.userIds.length,
        allUsers: options.allUsers,
        pmAgent: options.pmAgent,
        rowCounts,
        schema: projectedSchema,
        accountRowsPreserved: rowCounts.user ?? 0,
        pmTokenRowsPreserved: rowCounts.nweb_collab_token ?? 0,
        collabPathRowsRewritten: pathRows,
        referencedFilesChecked: checkedReferences,
        collabFilePolicy: options.allCollabFiles ? 'all-collab-and-pm-chat-rows' : 'card-and-chat-referenced',
        migrationLedgerProjected: false,
        hostSchemaStrategy: 'fresh-service-migrations-before-import',
      },
      files: fileEvidence,
      compatibility: {
        schemaMetadataCopied: true,
        primaryKeysAndIndexesCopied: true,
        foreignKeyMetadataChecked: true,
        relationsProjected: true,
        attachmentMetadataProjected: true,
        accountRowsProjected: true,
        pmTokensUnchanged: true,
        boundedInstanceStateProjected: tables.includes('nweb_instance_setting'),
        boundedSessionPushStateProjected: ['nweb_session', 'nweb_push_sub', 'nweb_push_apns'].every((table) => !available.includes(table) || tables.includes(table)),
        sourceValuesPrinted: false,
      },
      limits: [
        'Only the explicit collaboration/PM-chat allowlist plus bounded instance/user/session/push state is projected; posts, media, family conversations, and other modules are omitted.',
        options.allCollabFiles
          ? 'All nweb_collab_file binaries plus projected chat binaries are copied.'
          : 'Only card/chat binary files referenced by projected rows are copied. Unreferenced collaboration files remain in the source backup; use --all-collab-files for formal handoff.',
        'nweb_meta is intentionally omitted. The new service must run its own complete migrations and must not reuse the source migration ledger.',
        'Instance settings, selected-user settings, sessions, and push registrations are preserved as bounded rows when their source tables exist; they may remain origin/app-bound and require backend readback.',
        'The caller must provide the target process data-directory path so absolute collaboration file paths can be rewritten in the output copy.',
      ],
    };
    writeJson(join(options.out, MANIFEST_NAME), manifest);
    console.log(`projection ok: ${tables.length} tables, ${Object.values(rowCounts).reduce((a, b) => a + b, 0)} rows, ${fileEvidence.files} referenced files, ${fileEvidence.bytes} bytes`);
  } finally {
    if (target) {
      try { target.exec('ROLLBACK'); } catch {}
      try { target.close(); } catch {}
    }
    source.close();
  }
}

main().catch((error) => {
  console.error(error instanceof MigrationError ? `migration export: ${error.message}` : `migration export failed: ${error.stack ?? error.message}`);
  process.exitCode = error instanceof MigrationError ? 2 : 1;
});
