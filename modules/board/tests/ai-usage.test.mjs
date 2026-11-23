import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readAiUsage } from '../server/collab/ai-usage.mjs';

const NOW = 1_800_000_000;
const NAMES = ['Example Max', 'Example Ultra'];
const win = (key, used, reset = NOW + 3600) => ({ key, seconds: { '5h': 18000 }[key] ?? 604800, used, reset_at: reset });
const snapshot = (over = {}) => ({
  updated_at: NOW - 60,
  accounts: [
    { id: 'a', username: 'one@example.test', windows: [{ key: '604800', seconds: 604800, used: 40, reset_at: NOW + 86400 }], reset_credits: { available_count: 2 }, auto_reset: 'enabled' },
    { id: 'b', username: 'two@example.test', windows: [{ key: '604800', seconds: 604800, used: 100, reset_at: NOW + 86400 }], reset_credits: { available_count: 0 }, auto_reset: 'disabled' },
  ],
  claude: { attempted_at: NOW - 60, accounts: [
    { id: 'pro', fetched_at: NOW - 100, windows: [win('5h', 3), win('weekly', 0, null)] },
    { id: 'ultra', fetched_at: NOW - 100, windows: [win('weekly', 82), win('fable_weekly', 94)] },
  ] },
  ...over,
});
const file = (data) => {
  const path = join(mkdtempSync(join(tmpdir(), 'aiu-')), 'codex-pool-data.php');
  writeFileSync(path, `<?php return json_decode(base64_decode('${Buffer.from(JSON.stringify(data)).toString('base64')}'), true);\n`);
  return path;
};
const names = (r) => r.rows.map((x) => x.name);
const live = (r) => r.rows.map((x) => x.windows !== null);

test('fresh snapshot: OpenAI rows first, then Max and Ultra, with the snapshot numbers', () => {
  const r = readAiUsage(file(snapshot()), NAMES, NOW);
  assert.deepEqual(names(r), ['one@example.test', 'two@example.test', 'Example Max', 'Example Ultra']);
  assert.deepEqual(r.rows[0].windows, [{ k: 'weekly', left: 60, resetAt: NOW + 86400 }]);
  assert.equal(r.rows[0].sub, 'Reset=2 · Auto=ON');
  assert.deepEqual(r.rows[2].windows.map((w) => [w.k, w.left, w.resetAt]), [['5h', 97, NOW + 3600], ['weekly', 100, null]]);
  assert.deepEqual(r.rows[3].windows.map((w) => [w.k, w.left]), [['weekly', 18], ['fable_weekly', 6]]);
});

test('rows go unknown after their own limit, never showing old numbers', () => {
  const old = readAiUsage(file(snapshot({ updated_at: NOW - 601 })), NAMES, NOW);
  assert.deepEqual(live(old), [false, false, true, true]);
  assert.deepEqual(names(old).slice(0, 2), ['one@example.test', 'two@example.test']);
  const c = snapshot(); c.claude.accounts[0].fetched_at = NOW - 901;
  assert.deepEqual(live(readAiUsage(file(c), NAMES, NOW)), [true, true, false, true]);
  assert.equal(readAiUsage(file(c), NAMES, NOW).rows[2].windows, null);
});

test('missing, corrupt or oversized snapshot: unknown, no error', () => {
  for (const path of ['/nonexistent/x.php', file({ nope: 1 }), (() => { const p = file(snapshot()); writeFileSync(p, 'not php'); return p; })()]) {
    const r = readAiUsage(path, NAMES, NOW);
    assert.equal(r.rows.length, 4);
    assert.deepEqual(live(r), [false, false, false, false]);
  }
});

test('invalid window values make that row unknown', () => {
  const s = snapshot(); s.claude.accounts[1].windows[0].used = 101;
  assert.deepEqual(live(readAiUsage(file(s), NAMES, NOW)), [true, true, true, false]);
});
