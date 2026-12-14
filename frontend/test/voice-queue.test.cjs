const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

// T-511: refused recordings queue per card (never overwrite) and come back one at a time, in order.
const src = fs.readFileSync(path.join(__dirname, '../pages/board-home.js'), 'utf8');
const cut = (a, b) => { const i = src.indexOf(a); assert.ok(i >= 0, a); const j = src.indexOf(b, i); assert.ok(j >= 0, b); return src.slice(i, j + b.length); };
const wrapper = cut('var cb0pin=imPaintIn;', 'finally{CH.rec=Rc}};');
const queue = cut('var CFV={};', 'imPaintIn()}}');

function env() {
  const ctx = { CH: { rec: null }, CB: { det: 'T1', vw: null }, paints: 0, $: () => null, document: { querySelectorAll: () => [] },
    cbRecOwn: () => !!(ctx.CH.rec && ctx.CB.vw), cbRecEl: () => null,
    imPaintIn() { ctx.paints++; } };
  vm.createContext(ctx);
  vm.runInContext(wrapper + '\n' + queue + '\nfunction cbRecClear(){}', ctx);
  return ctx;
}
const rv = n => ({ rec: { n }, window: { w: n } });

test('two refused recordings while the recorder is busy: neither is lost, returned in order', () => {
  const c = env(); const busy = { n: 'busy' }; c.CH.rec = busy; c.CB.vw = { w: 'busy' };
  vm.runInContext('cfVoiceBack("T1",' + JSON.stringify(rv('A')) + ');cfVoiceBack("T1",' + JSON.stringify(rv('B')) + ')', c);
  assert.equal(c.CH.rec, busy);                                  // occupying recording untouched
  assert.equal(vm.runInContext('CFV.T1.length', c), 2);          // both queued
  c.CH.rec = null; c.CB.vw = null; vm.runInContext('imPaintIn()', c);   // occupying one deleted
  assert.equal(c.CH.rec.n, 'A');                                 // earliest first
  assert.equal(vm.runInContext('CFV.T1.length', c), 1);          // B still waiting
  c.CH.rec = null; c.CB.vw = null; vm.runInContext('imPaintIn()', c);   // A sent or deleted
  assert.equal(c.CH.rec.n, 'B');
  assert.equal(vm.runInContext('typeof CFV.T1', c), 'undefined');
  c.CH.rec = null; c.CB.vw = null; vm.runInContext('imPaintIn()', c);
  assert.equal(c.CH.rec, null);                                  // nothing left, nothing invented
});

test('card closed: recordings wait, then the first returns on open, the second after it clears', () => {
  const c = env(); c.CB.det = null;
  vm.runInContext('cfVoiceBack("T1",' + JSON.stringify(rv('A')) + ');cfVoiceBack("T1",' + JSON.stringify(rv('B')) + ')', c);
  assert.equal(c.CH.rec, null);
  c.CB.det = 'T1'; vm.runInContext('cfVoiceOpen("T1")', c);
  assert.equal(c.CH.rec.n, 'A');
  vm.runInContext('cfVoiceOpen("T1")', c);                       // busy: no overwrite
  assert.equal(c.CH.rec.n, 'A');
  c.CH.rec = null; c.CB.vw = null; vm.runInContext('imPaintIn()', c);
  assert.equal(c.CH.rec.n, 'B');
});

test('another card open: queue of this card is not touched', () => {
  const c = env(); c.CB.det = 'T2';
  vm.runInContext('cfVoiceBack("T1",' + JSON.stringify(rv('A')) + ')', c);
  vm.runInContext('imPaintIn()', c);
  assert.equal(c.CH.rec, null);
  assert.equal(vm.runInContext('CFV.T1.length', c), 1);
});
