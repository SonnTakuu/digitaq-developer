import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire as __cr } from 'node:module';
const __tplSource = __cr(import.meta.url)('../../frontend/test/tpl-source.cjs');

const source = __tplSource();

// T-139: the rings are fixed inside #imth (z-index 6); #cbT (status lines, z-index 6) is later in the DOM and
// would paint over them, so on wide native-chrome boards every tap on the rings landed on a status line.
test('native-chrome rings layer sits above the board status block', () => {
  const rule = /html\.natchrome\[data-nc~=project\] #chat\.cbc:not\(\.cbchat\) #imth\{z-index:(\d+)\}/.exec(source);
  assert.ok(rule, 'rule that lifts #imth is missing');
  const base = /html\.prodnl #chat\.cbc \.cbT\{z-index:(\d+)\}/.exec(source);
  assert.ok(base);
  assert.ok(Number(rule[1]) > Number(base[1]));
});
