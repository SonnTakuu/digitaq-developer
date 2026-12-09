import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCollabLines } from '../server/collab/lines.mjs';
import { collabCore } from './fixtures/collab.mjs';

test('owner chat lines are masked when stored and for the PM (secret to the vault drop), are deduplicated, and audited through the inbox', () => {
  const core = collabCore({ now: 1000 });
  try {
    const lines = createCollabLines({ store: core.store, config: { collab: { intake: 'inbox' } } });
    const input = { msgUid: 'm-1', convUid: 'c-1', ctx: { kind: 'none' }, input: 'text', text: '密码: abcdef12' };
    lines.created(input);
    lines.created(input);
    assert.equal(core.db.prepare('SELECT count(*) AS n FROM nweb_collab_line').get().n, 1);
    assert.equal(core.db.prepare('SELECT count(*) AS n FROM nweb_collab_inbox').get().n, 1);
    assert.ok(!core.db.prepare('SELECT text FROM nweb_collab_line').get().text.includes('abcdef12'));
    // T-248: the secret goes only to the vault drop (the Mac connector stores it); the PM gets it masked.
    assert.equal(core.db.prepare('SELECT payload FROM nweb_collab_inbox').get().payload.includes('abcdef12'), false);
    assert.ok(core.db.prepare("SELECT value FROM nweb_collab_state WHERE key LIKE 'vaultdrop:%'").get().value.includes('abcdef12'));
    lines.edited('m-1', '修改文字', 'edit-1');
    lines.recalled('m-1', 'recall-1');
    assert.deepEqual(
      core.db.prepare('SELECT kind FROM nweb_collab_inbox ORDER BY seq').all().map((row) => row.kind),
      ['say', 'say_edit', 'say_recall'],
    );
    assert.equal(lines.list({ kind: 'none', id: null }).lines[0].recalled, true);
  } finally {
    core.close();
  }
});

