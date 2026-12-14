const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

// T-511: ticked options (pick / multi / choiceRev) are stored with the text draft and come back after a reload; a changed card rev clears them.
const src = fs.readFileSync(path.join(__dirname, '../pages/board-home.js'), 'utf8');
const cut = (a, b) => { const i = src.indexOf(a); assert.ok(i >= 0, a); const j = src.indexOf(b, i); assert.ok(j >= 0, b); return src.slice(i, j + b.length); };
const dqd = cut('var DQD={', 'catch(_){}}\n');
const draftFn = cut('function cbDraft(id)', 'conf:false})}');
const choiceFn = cut('function cbChoiceDraft(c)', 'return D}');

function env(store) {
  const ls = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: k => { delete store[k]; } };
  const API = { me: () => ({ id: 7 }) }; const ctx = { CB: { draft: {} }, localStorage: ls, API, window: { API }, cbKeySync() {}, setTimeout, clearTimeout };
  vm.createContext(ctx);
  vm.runInContext(dqd + '\n' + draftFn + '\n' + choiceFn, ctx);
  return ctx;
}
const run = (c, code) => vm.runInContext(code, c);

test('single pick alone (no text) is stored and read back after reload', () => {
  const store = {}; const a = env(store);
  run(a, 'var D=cbDraft("C1");D.pick="b";D.choiceRev=3;dqdSave()');
  assert.ok(store['dq-drafts.7'], 'saved');
  const b = env(store);                                   // reload
  const D = run(b, 'cbChoiceDraft({id:"C1",rev:3})');
  assert.equal(D.pick, 'b');
});

test('multi picks and text note are restored together', () => {
  const store = {}; const a = env(store);
  run(a, 'var D=cbDraft("C2");D.multi=[true,null,false];D.choiceRev=5;cbDraft("C2#0").text="why";dqdSave()');
  const b = env(store);
  const D = run(b, 'cbChoiceDraft({id:"C2",rev:5})');
  assert.deepEqual(JSON.parse(JSON.stringify(D.multi)), [true, null, false]);
  assert.equal(run(b, 'CB.draft["C2#0"].text'), 'why');
});

test('card revised (rev changed): old picks are not restored', () => {
  const store = {}; const a = env(store);
  run(a, 'var D=cbDraft("C3");D.pick="a";D.multi=[true];D.choiceRev=1;dqdSave()');
  const b = env(store);
  const D = run(b, 'cbChoiceDraft({id:"C3",rev:2})');
  assert.equal(D.pick, null); assert.equal(D.multi, null);
});

test('clearing the picks removes the stored entry; no picks and no text stores nothing', () => {
  const store = {}; const a = env(store);
  run(a, 'var D=cbDraft("C4");D.pick="a";D.choiceRev=1;dqdSave()');
  assert.ok(store['dq-drafts.7']);
  run(a, 'CB.draft.C4.pick=null;dqdSave()');
  assert.equal(store['dq-drafts.7'], undefined);
});
