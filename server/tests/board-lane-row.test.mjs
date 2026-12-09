import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createRequire as __cr } from 'node:module';
const __tplSource = __cr(import.meta.url)('../../frontend/test/tpl-source.cjs');

const read = path => readFileSync(new URL(`../../frontend/${path}`, import.meta.url), 'utf8');
const source = __tplSource();
const zh = JSON.parse(read('dict/zh.json'));

test('paused execution rows use their own future resume time instead of the underlying lane state', () => {
  const context = vm.createContext({
    Date: class extends Date { static now() { return Date.parse('2026-11-25T10:00:00Z'); } },
    t: (key, values) => zh[key].replace(/\{(\w+)\}/g, (_, name) => values[name]),
  });
  for (const name of ['cbLnRow', 'cbLnFor', 'cbModelName', 'cbRsText', 'cbClock', 'cbDay', 'cfMs', 'tk_lane', 'imesc']) {
    const declaration = source.match(new RegExp(`^function ${name}\\([^\\n]*(?:\\n[ \\t]+[^\\n]*)*(?:\\n})?`, 'm'));
    assert.ok(declaration, name);
    vm.runInContext(declaration[0], context);
  }
  const blocked = { state: 'blocked', assignee: '开发', note: '人工暂停，等下一轮继续。' };
  const paused = context.cbLnRow({ ...blocked, pause: 'manual' });
  assert.doesNotMatch(paused, /阻塞/);
  assert.match(paused, /<span>开发 · 已暂停<\/span><span class="cflnn">人工暂停，等下一轮继续。<\/span>/);
  assert.match(context.cbLnRow({ state: 'todo', pause: 'manual', resumeAt: '2026-11-25T10:17:00Z' }), /<span>已暂停 · 19:17 恢复<\/span>/);
  assert.match(context.cbLnRow({ ...blocked, pause: 'manual', resumeAt: '2026-11-25T10:00:00Z' }), /<span>开发 · 已暂停<\/span>/);
  assert.match(context.cbLnRow(blocked), /<span>开发 · 阻塞<\/span>/);
  assert.match(context.cbLnRow({ state: 'todo' }), /<span>排队中<\/span>/);
});
