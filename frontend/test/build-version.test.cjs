// T-393: build.py accepts only the three-part X.Y.Z version and no longer writes iosVersion.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { spawnSync } = require('node:child_process');

const dir = join(__dirname, '..');
const src = readFileSync(join(dir, 'build.py'), 'utf8');

test('build.py has no iosVersion / IOS_VER left', () => {
  assert.doesNotMatch(src, /iosVersion|IOS_VER/);
});

test('a four-part version is refused', () => {
  const r = spawnSync('python3', ['build.py'], { cwd: dir, env: { ...process.env, NWEB_VERSION: '0.2.0.1' }, encoding: 'utf8' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr + r.stdout, /不是三位 X\.Y\.Z/);
});

test('xcconfig comments no longer talk about taking the last three of four', () => {
  for (const f of ['App', 'Extension', 'Watch']) {
    const t = readFileSync(join(dir, '../ios/Config', f + '.xcconfig'), 'utf8');
    assert.doesNotMatch(t, /后三位|四位/);
    assert.match(t, /苹果显示版本直接用三位新编号/);
  }
});
