// T-393: the new numbers (0.<SDK gen>.<feature>) read smaller than the old ones, so comparing
// versions recognises the boundary first.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { versionLaterOrSame as later } from '../server/collab/validate.mjs';

test('a new number is later than any old number', () => {
  assert.equal(later('0.2.0', '0.138.0'), true);
  assert.equal(later('0.138.0', '0.2.0'), false);
  assert.equal(later('0.2.0', '0.15.0'), true);
  assert.equal(later('0.6.9', '0.2.0'), false);
});

test('inside one line it compares numerically, not as text', () => {
  assert.equal(later('0.2.10', '0.2.9'), true);
  assert.equal(later('0.2.9', '0.2.10'), false);
  assert.equal(later('0.139.0', '0.138.0'), true);
  assert.equal(later('0.2.3', '0.2.3'), true);
});
