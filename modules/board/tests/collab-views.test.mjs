import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collabCore } from './fixtures/collab.mjs';

test('board and counts use persisted projects and reject unknown scope values', () => {
  const core = collabCore();
  try {
    assert.equal(core.service.board({ project: 'all' }).counts.idea, 0);
    assert.deepEqual(core.service.projects(), []);
    assert.throws(() => core.service.board({ channel: 'unknown' }), (error) => error.code === 'bad_field');
    assert.throws(() => core.service.board({ project: 'missing' }), (error) => error.code === 'not_found');
  } finally {
    core.close();
  }
});

