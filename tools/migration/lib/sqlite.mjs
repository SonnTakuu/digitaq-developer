import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  renameSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';

export class MigrationError extends Error {}

export function usageError(message) {
  return new MigrationError(message);
}

/**
 * Small, deliberately strict argument parser.  Migration commands are local
 * tools; accepting unknown flags would make a typo look like a successful
 * export.
 */
export function parseArgs(argv, spec, usage) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      console.log(usage);
      process.exit(0);
    }
    if (!arg.startsWith('--')) throw usageError(`unexpected argument: ${arg}\n${usage}`);
    const key = arg.slice(2);
    if (!(key in spec)) throw usageError(`unknown option: --${key}\n${usage}`);
    const kind = spec[key];
    if (kind === 'boolean') {
      out[key] = true;
      continue;
    }
    const value = argv[++i];
    if (value === undefined || value.startsWith('--')) throw usageError(`missing value for --${key}\n${usage}`);
    out[key] = kind === 'number' ? Number(value) : value;
  }
  return out;
}

export function isInside(child, parent) {
  const rel = relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

export function assertDifferentNonNested(source, target) {
  const sourceReal = realpathSyncSafe(source);
  const targetReal = realpathSyncSafe(target);
  if (sourceReal === targetReal || isInside(sourceReal, targetReal) || isInside(targetReal, sourceReal)) {
    throw usageError('source and output must be different, non-nested directories');
  }
}

export function realpathSyncSafe(path) {
  const absolute = resolve(path);
  if (existsSync(absolute)) {
    const st = lstatSync(absolute);
    if (st.isSymbolicLink()) throw usageError(`symbolic-link path is not allowed: ${absolute}`);
    return requireFsRealpath(absolute);
  }
  const parent = dirname(absolute);
  if (parent === absolute) return absolute;
  return join(realpathSyncSafe(parent), absolute.slice(parent.length + 1));
}

// Keep the import surface small while still supporting Node's ESM mode.
import { realpathSync as requireFsRealpath } from 'node:fs';

export function isEmptyDir(path) {
  return existsSync(path) && lstatSync(path).isDirectory() && readdirSync(path).length === 0;
}

export function ensureEmptyOutput(path) {
  const absolute = resolve(path);
  if (existsSync(absolute)) {
    if (!lstatSync(absolute).isDirectory()) throw usageError('output must be a directory');
    if (readdirSync(absolute).length !== 0) throw usageError('output directory must be empty');
  } else {
    mkdirSync(absolute, { recursive: true });
  }
  return absolute;
}

export function ensureRegularFile(path, label) {
  if (!existsSync(path)) throw usageError(`${label} not found`);
  const st = lstatSync(path);
  if (!st.isFile()) throw usageError(`${label} must be a regular file`);
}

/** Return regular files and reject symlinks anywhere below root. */
export function walkFiles(root) {
  const absoluteRoot = resolve(root);
  if (!existsSync(absoluteRoot) || !lstatSync(absoluteRoot).isDirectory()) {
    throw usageError(`data directory not found: ${absoluteRoot}`);
  }
  const files = [];
  const visit = (directory, prefix) => {
    for (const name of readdirSync(directory).sort()) {
      const abs = join(directory, name);
      const st = lstatSync(abs);
      const rel = prefix ? join(prefix, name) : name;
      if (st.isSymbolicLink()) throw usageError(`symbolic link in data directory: ${rel}`);
      if (st.isDirectory()) visit(abs, rel);
      else if (st.isFile()) files.push({ abs, rel, size: st.size, mode: st.mode & 0o777, atime: st.atime, mtime: st.mtime });
      else throw usageError(`unsupported file type in data directory: ${rel}`);
    }
  };
  visit(absoluteRoot, '');
  return files;
}

export async function sha256File(path) {
  const hash = createHash('sha256');
  const stream = (await import('node:fs')).createReadStream(path);
  for await (const chunk of stream) hash.update(chunk);
  return hash.digest('hex');
}

export async function aggregateFileDigest(root, files = walkFiles(root)) {
  const hash = createHash('sha256');
  let bytes = 0;
  for (const file of files) {
    const fileHash = await sha256File(file.abs);
    // Relative names are part of the aggregate so a rename cannot silently
    // pass the binary-tree check.  The digest is evidence, not a credential.
    hash.update(`${file.rel}\0${file.size}\0${fileHash}\n`);
    bytes += file.size;
  }
  return { files: files.length, bytes, sha256: hash.digest('hex') };
}

export function copyFileAtomic(source, destination) {
  mkdirSync(dirname(destination), { recursive: true });
  const partial = `${destination}.migration-partial`;
  copyFileSync(source, partial);
  const st = statSync(source);
  utimesSync(partial, st.atime, st.mtime);
  renameSync(partial, destination);
}

export function copyTree(sourceRoot, targetRoot) {
  const files = walkFiles(sourceRoot);
  for (const file of files) copyFileAtomic(file.abs, join(targetRoot, file.rel));
  return files;
}

export function openReadOnly(path) {
  ensureRegularFile(path, 'database');
  const db = new DatabaseSync(resolve(path), { readOnly: true, timeout: 10_000 });
  db.exec('PRAGMA query_only = ON');
  db.exec('PRAGMA foreign_keys = ON');
  return db;
}

export function openWritable(path) {
  const db = new DatabaseSync(resolve(path), { timeout: 10_000 });
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 10000');
  return db;
}

export function quoteIdentifier(value) {
  if (typeof value !== 'string' || !value || value.includes('\0')) throw usageError('invalid SQLite identifier');
  return `"${value.replaceAll('"', '""')}"`;
}

export function tableNames(db) {
  return db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all().map((row) => row.name);
}

export function tableExists(db, name) {
  return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name));
}

export function tableColumns(db, schema, table) {
  const prefix = schema ? `${quoteIdentifier(schema)}.` : '';
  return db.prepare(`PRAGMA ${prefix}table_info(${quoteIdentifier(table)})`).all().map((row) => row.name);
}

export function rowCount(db, table, where = null, args = []) {
  const sql = `SELECT count(*) AS n FROM ${quoteIdentifier(table)}${where ? ` WHERE ${where}` : ''}`;
  return Number(db.prepare(sql).get(...args).n);
}

export function schemaSnapshot(db) {
  const tables = [];
  for (const name of tableNames(db)) {
    const identifier = quoteIdentifier(name);
    const columns = db.prepare(`PRAGMA table_info(${identifier})`).all().map((row) => ({
      name: row.name,
      type: row.type,
      notNull: Boolean(row.notnull),
      default: row.dflt_value,
      primaryKey: row.pk,
    }));
    const foreignKeys = db.prepare(`PRAGMA foreign_key_list(${identifier})`).all().map((row) => ({
      id: row.id,
      sequence: row.seq,
      table: row.table,
      from: row.from,
      to: row.to,
      onUpdate: row.on_update,
      onDelete: row.on_delete,
    }));
    const indexes = db.prepare(`PRAGMA index_list(${identifier})`).all().map((row) => ({
      name: row.name,
      unique: Boolean(row.unique),
      partial: Boolean(row.partial),
      columns: db.prepare(`PRAGMA index_info(${quoteIdentifier(row.name)})`).all().map((item) => item.name),
    }));
    tables.push({ name, rows: rowCount(db, name), columns, foreignKeys, indexes });
  }
  return { tables };
}

export function integrity(db) {
  const checks = db.prepare('PRAGMA integrity_check').all().map((row) => Object.values(row)[0]);
  if (checks.length !== 1 || checks[0] !== 'ok') throw new MigrationError('database integrity_check failed');
  const foreignKeys = db.prepare('PRAGMA foreign_key_check').all();
  return { integrity: 'ok', foreignKeyViolations: foreignKeys.length };
}

export function schemaVersion(db) {
  const userVersion = Number(db.prepare('PRAGMA user_version').get().user_version ?? 0);
  let appVersion = null;
  if (tableExists(db, 'nweb_meta')) {
    const row = db.prepare("SELECT value FROM nweb_meta WHERE key='schema_version'").get();
    if (row && /^\d+$/.test(String(row.value))) appVersion = Number(row.value);
  }
  return { userVersion, appVersion };
}

export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
}

export function writeJson(path, value) {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
}
