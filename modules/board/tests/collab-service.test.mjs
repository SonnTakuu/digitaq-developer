import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collabCore } from './fixtures/collab.mjs';

test('owner idea actions are transactional, idempotent, audited, and secret-redacted in the inbox', () => {
  const core = collabCore({ now: 1000 });
  try {
    const body = { clientId: 'idea-12345678', text: '密码: abcd1234' };
    const first = core.service.createIdea(body);
    assert.equal(first.idea.state, 'raw');
    assert.equal(first.idea.id, 'I-001');
    assert.deepEqual(core.service.createIdea(body), first);
    assert.equal(core.db.prepare('SELECT count(*) AS n FROM nweb_collab_idea').get().n, 1);
    assert.ok(!core.db.prepare('SELECT payload FROM nweb_collab_inbox').get().payload.includes('abcd1234'));
    const result = core.service.ideaAction(first.idea.id, { clientId: 'action-12345678', action: 'make_ticket' });
    assert.equal(result.idea.state, 'asked');
    assert.equal(core.events.length, 2);
    assert.ok(!JSON.stringify(core.events).includes('abcd1234'));
    assert.throws(
      () => core.service.ideaAction(first.idea.id, { clientId: 'action-23456789', action: 'restore' }),
      (error) => error.code === 'bad_transition',
    );
  } finally {
    core.close();
  }
});

