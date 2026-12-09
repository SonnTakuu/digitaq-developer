import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { COLLAB_MIGRATION, COLLAB_MIGRATION_2 } from '../server/collab/schema.mjs';
import { migrations } from '../server/schema.mjs';
import { migrate } from '../../../server/db.mjs';
import { openCollabDb } from './fixtures/collab.mjs';

test('collab migration creates the required tables, indexes, and v60 columns', () => {
  const db = openCollabDb();
  try {
    const names = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'nweb_collab_%' ORDER BY name")
      .all()
      .map((row) => row.name);
    assert.deepEqual(
      names,
      ['card', 'change', 'client_op', 'digest', 'event', 'file', 'idea', 'inbox', 'line', 'message', 'op', 'project', 'snap', 'state', 'step', 'ticket', 'token']
        .map((name) => `nweb_collab_${name}`),
    );
    const columns = db.prepare('PRAGMA table_info(nweb_collab_inbox)').all().map((column) => column.name);
    assert.ok(columns.includes('dedupe') && columns.includes('deliver_ms') && columns.includes('lease_until_ms'));
    const ticketColumns = db.prepare('PRAGMA table_info(nweb_collab_ticket)').all().map((column) => column.name);
    assert.ok(ticketColumns.includes('asks') && ticketColumns.includes('result'));
    assert.equal(COLLAB_MIGRATION.version, 57);
    assert.equal(COLLAB_MIGRATION_2.version, 60);
    const indexes = db.prepare("PRAGMA index_list('nweb_collab_event')").all();
    assert.ok(indexes.some((index) => index.name === 'nweb_collab_event_obj_id'));
  } finally {
    db.close();
  }
});

test('host migration entry applies the board module migrations once and reads the same version on replay', () => {
  const db = new DatabaseSync(':memory:');
  try {
    assert.equal(migrate(db, migrations.filter(m => m.version <= 64)), 64);
    db.exec(`INSERT INTO nweb_collab_ticket (id,num,project_id,type,flow,title,said,understanding,added,state,depends,reach,lanes,rev,created_ms,updated_ms)
      VALUES ('T-001',1,'nweb','feature','feature','旧工单','[]','','[]','run','[]','{}','[]',3,1,2)`);
    const oldRow = { ...db.prepare('SELECT * FROM nweb_collab_ticket').get() };
    assert.equal(migrate(db, migrations), 71);
    assert.equal(migrate(db, migrations), 71);
    assert.deepEqual({ ...db.prepare('SELECT * FROM nweb_collab_ticket').get() }, {
      ...oldRow, release: null, release_from: null, workload: null, release_request: null, release_suggest: null, goal: null, app_build: null, progress_max: null, source: 'unknown', app: null, screen: null,
    });
    for (const version of [57, 60, 61, 62, 63, 64, 65, 66, 67, 71]) {
      const value = Number(db.prepare('SELECT value FROM nweb_meta WHERE key=?').get(`migration:${version}`).value);
      assert.ok(Number.isInteger(value) && value > 0 && value <= Math.floor(Date.now() / 1000));
    }
  } finally {
    db.close();
  }
});

