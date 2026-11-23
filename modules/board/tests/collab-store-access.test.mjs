import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCollabAccess } from '../server/collab/access.mjs';
import { collabCore } from './fixtures/collab.mjs';

test('inbox enqueues in sequence, deduplicates, and rolls back with the store transaction', () => {
  const core = collabCore({ now: 1000 });
  try {
    const first = core.store.enqueue({ kind: 'card_reply', dedupe: 'reply-1', ctx: { kind: 'card', id: 'C-001' }, payload: {} });
    const second = core.store.enqueue({ kind: 'say', dedupe: 'say-1', ctx: { kind: 'none' }, payload: { text: 'hello' } });
    assert.equal(second.deliverAt, 1000);
    assert.ok(first.seq < second.seq);
    assert.equal(core.store.enqueue({ kind: 'say', dedupe: 'say-1', ctx: {}, payload: {} }).seq, second.seq);
    assert.throws(() => core.store.tx(() => {
      core.store.enqueue({ kind: 'say', dedupe: 'say-2', ctx: {}, payload: {} });
      throw new Error('rollback');
    }));
    assert.equal(core.db.prepare('SELECT count(*) AS n FROM nweb_collab_inbox').get().n, 2);
  } finally {
    core.close();
  }
});

test('access fails closed, isolates tokens, and stores only a minted digest', () => {
  const core = collabCore();
  try {
    let permitted = false;
    const access = createCollabAccess({
      config: { collab: { enabled: true, ownerId: 1, tokens: [] } },
      store: core.store,
      workAccess: { allowed: (id) => id === 1 && permitted },
    });
    assert.equal(access.enabled(), false);
    permitted = true;
    assert.equal(access.allowed(2), false);
    assert.equal(access.allowed(1), true);
    const minted = access.mint('test', 1);
    assert.match(minted.token, /^nwcp_/);
    assert.equal(access.matchToken(`Bearer ${minted.token}`).ok, true);
    assert.equal(access.matchToken('Bearer nwpm_invalid').ok, false);
    assert.equal(JSON.stringify(access.listTokens()).includes(minted.token), false);
    access.revoke(minted.id);
    assert.equal(access.matchToken(`Bearer ${minted.token}`).ok, false);
  } finally {
    core.close();
  }
});

