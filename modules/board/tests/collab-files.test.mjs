import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCollabFiles } from '../server/collab/files.mjs';
import { collabCore } from './fixtures/collab.mjs';

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 1, 2, 3, 4]);

test('collab file storage bounds content, replays by operation, and reads only owned files', () => {
  const core = collabCore();
  const dataDir = mkdtempSync(join(tmpdir(), 'digitaq-board-files-'));
  const files = createCollabFiles({
    store: core.store,
    config: { dataDir },
    inbox: { get() { throw new Error('attachment path not used'); } },
    chatStore: null,
  });
  try {
    const first = files.put(png, 'image/png', 'shot.png');
    assert.match(first.fileId, /^cf_/);
    assert.deepEqual(new Uint8Array(files.owner(first.fileId).bytes), png);
    assert.equal(files.owner(first.fileId).type, 'image/png');
    assert.throws(() => files.put(new TextEncoder().encode('not an image'), 'image/png', 'bad.png'), (error) => error.code === 'bad_field');
    assert.throws(() => files.put(png, 'image/jpeg', 'wrong.png'), (error) => error.code === 'bad_field');
    assert.throws(() => files.owner('cf_missing'), (error) => error.code === 'not_found');
    assert.equal(files.hash(png).length, 64);
    const row = core.db.prepare('SELECT path,size,type FROM nweb_collab_file WHERE id=?').get(first.fileId);
    assert.equal(row.size, png.length);
    assert.equal(row.type, 'image/png');
    assert.deepEqual(new Uint8Array(readFileSync(row.path)), png);
  } finally {
    core.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('seven-day sweep removes unreferenced files but retains card-referenced files', () => {
  let now = Date.parse('2026-11-20T00:00:00Z');
  const core = collabCore({ now });
  const dataDir = mkdtempSync(join(tmpdir(), 'digitaq-board-files-'));
  const files = createCollabFiles({ store: core.store, config: { dataDir }, inbox: null, chatStore: null });
  try {
    const old = files.put(png, 'image/png', 'old.png');
    const kept = files.put(png, 'image/png', 'kept.png');
    core.db.prepare('UPDATE nweb_collab_file SET created_ms=?').run(now - 8 * 86400_000);
    core.db.prepare("INSERT INTO nweb_collab_project(id,name,created_ms,updated_ms) VALUES ('nweb','NWEB',?,?)").run(now, now);
    const ticket = core.writer.ticket(null, { project: 'nweb', title: '文件引用', result: '已完成' }, true).ticket;
    core.db.prepare('UPDATE nweb_collab_card SET body=? WHERE id=?').run(JSON.stringify({ see: { images: [{ fileId: kept.fileId }] }, try: { none: '无需试' }, todo: '看', ifNot: '停', reply: { mode: 'pass' } }), 'missing-card');
    const card = core.writer.card(null, { ticket: ticket.id, kind: 'plan', todo: '看', ifNot: '停', see: { images: [{ fileId: kept.fileId }] }, try: { none: '无需试' } }, true).card;
    assert.ok(card.id);
    files.sweep();
    assert.equal(core.db.prepare('SELECT 1 FROM nweb_collab_file WHERE id=?').get(old.fileId), undefined);
    assert.ok(core.db.prepare('SELECT 1 FROM nweb_collab_file WHERE id=?').get(kept.fileId));
  } finally {
    core.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

