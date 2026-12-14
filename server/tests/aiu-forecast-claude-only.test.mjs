// T-252：额度面板的七天预测图只画 Claude，OpenAI／GPT 不算（他定的，T-486 之后）。
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createRequire as __cr } from 'node:module';
const source = __cr(import.meta.url)('../../frontend/test/tpl-source.cjs')();
const m = source.match(/function fcData\(\) \{[\s\S]*?\n  \}\n/);
const run = forecast => {
  const ctx = vm.createContext({ cbPuSnap: () => ({ p: { quota: { forecast } } }), cfMs: s => Date.parse(s), Date, Array, Object });
  vm.runInContext(m[0], ctx);
  return vm.runInContext('fcData()', ctx);
};
const at = new Date(Date.now() - 20000).toISOString();
const P = id => ({ id, name: id, lines: {} });
test('forecast chart drops the gpt provider and its marks', () => {
  assert.ok(m, 'fcData found');
  const F = run({ at, start: 0, horizon: 168, providers: [P('claude'), P('gpt')], marks: [{ p: 'claude', at: 3 }, { p: 'gpt', at: 5 }] });
  assert.deepEqual(F.providers.map(p => p.id), ['claude']);
  assert.deepEqual(F.marks.map(x => x.p), ['claude']);
  assert.ok(!JSON.stringify(F).includes('"gpt"'));
});
test('forecast with only gpt draws nothing; stale or missing stays null; claude-only passes through', () => {
  assert.equal(run({ at, providers: [P('gpt')], marks: [] }), null);
  assert.equal(run({ at: new Date(Date.now() - 3600e3).toISOString(), providers: [P('claude')] }), null);
  assert.equal(run(undefined), null);
  const F = { at, providers: [P('claude')], marks: [] };
  assert.equal(run(F).providers.length, 1);
});
