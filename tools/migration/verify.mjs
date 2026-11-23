#!/usr/bin/env node

// Read-only verification for a collaboration projection produced by
// export.mjs. It checks the allowlist, schema/row-count evidence, SQLite
// integrity, rewritten absolute paths, and the copied binary digest. It never
// prints row values, token material, account names, paths, or file names.

import { readFileSync, statSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import {
  aggregateFileDigest,
  canonical,
  ensureRegularFile,
  integrity,
  MigrationError,
  openReadOnly,
  parseArgs,
  rowCount,
  schemaSnapshot,
  tableNames,
  usageError,
  walkFiles,
} from './lib/sqlite.mjs';

const USAGE = 'usage: node tools/migration/verify.mjs --export <projection-dir> --target-data-dir <absolute-path>';
const MANIFEST_NAME = 'migration-manifest.json';

function pathIsSafeRelative(value) {
  if (typeof value !== 'string' || !value || isAbsolute(value) || value.includes('\0')) return false;
  return value.split(/[\\/]+/).every((part) => part && part !== '.' && part !== '..');
}

function check(condition, message) {
  if (!condition) throw new MigrationError(message);
}

async function main() {
  const args = parseArgs(process.argv.slice(2), { export: 'string', 'target-data-dir': 'string' }, USAGE);
  if (!args.export || !args['target-data-dir'] || !isAbsolute(args['target-data-dir'])) throw usageError(USAGE);
  const root = resolve(args.export);
  const targetDataDir = resolve(args['target-data-dir']);
  const manifestPath = join(root, MANIFEST_NAME);
  const dbPath = join(root, 'nweb.db');
  const filesPath = join(root, 'files');
  ensureRegularFile(manifestPath, 'manifest');
  ensureRegularFile(dbPath, 'projection database');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  check(manifest.format === 'digitaq-developer-collaboration-projection', 'unsupported migration manifest format');
  check(manifest.source?.fullDatabaseCopied === false && manifest.source?.fullFilesTreeCopied === false && manifest.source?.attachedReadOnly === true, 'projection manifest claims an unsafe source access');
  check(manifest.projection?.migrationLedgerProjected === false && manifest.projection?.hostSchemaStrategy === 'fresh-service-migrations-before-import', 'projection does not declare the fresh-host-schema strategy');
  check(Array.isArray(manifest.projection?.tables), 'manifest has no projected table allowlist');

  const db = openReadOnly(dbPath);
  try {
    const dbCheck = integrity(db);
    check(dbCheck.foreignKeyViolations === 0, 'projection has foreign-key violations');
    const tables = tableNames(db);
    check(canonical(tables) === canonical([...manifest.projection.tables].sort()), 'projection table set differs from the manifest allowlist');
    const expectedSchema = manifest.projection.schema;
    if (expectedSchema) check(canonical(schemaSnapshot(db)) === canonical(expectedSchema), 'projection schema/count evidence differs from the manifest');
    for (const [table, expected] of Object.entries(manifest.projection.rowCounts ?? {})) check(rowCount(db, table) === Number(expected), `row count differs for ${table}`);

    let references = 0;
    if (tables.includes('nweb_collab_file')) {
      for (const row of db.prepare('SELECT id, size, path FROM nweb_collab_file').all()) {
        references += 1;
        const expected = `${targetDataDir.replace(/\/$/, '')}/collab/${row.id}`;
        check(row.path === expected, 'collaboration attachment path is not mapped to the target data directory');
        const file = join(filesPath, 'collab', row.id);
        check(pathIsSafeRelative(`collab/${row.id}`) && statSync(file).size === Number(row.size), 'collaboration attachment binary does not match metadata');
      }
    }
    if (tables.includes('nweb_chat_file')) {
      for (const row of db.prepare("SELECT reference, size FROM nweb_chat_file WHERE reference<>''").all()) {
        references += 1;
        check(pathIsSafeRelative(row.reference), 'chat attachment reference is not relative and safe');
        check(statSync(join(filesPath, row.reference)).size === Number(row.size), 'chat attachment binary does not match metadata');
      }
    }
    check(references === Number(manifest.projection.referencedFilesChecked), 'referenced-file count differs from the manifest');
  } finally {
    db.close();
  }

  const files = walkFiles(filesPath);
  const evidence = await aggregateFileDigest(filesPath, files);
  check(canonical(evidence) === canonical(manifest.files), 'copied binary digest differs from the manifest');
  console.log(`projection verify: PASS (${manifest.projection.tables.length} tables, ${Object.values(manifest.projection.rowCounts).reduce((a, b) => a + b, 0)} rows, ${evidence.files} files)`);
}

main().catch((error) => {
  console.error(error instanceof MigrationError ? `migration verify: ${error.message}` : `migration verify failed: ${error.stack ?? error.message}`);
  process.exitCode = error instanceof MigrationError ? 2 : 1;
});
