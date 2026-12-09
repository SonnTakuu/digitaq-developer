import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createRequire as __cr } from 'node:module';
const __tplSource = __cr(import.meta.url)('../../frontend/test/tpl-source.cjs');

const source = __tplSource();
const start = source.indexOf('(function(){', source.indexOf('/* 轻量弹层（'));
const end = source.indexOf('})();', start) + '})();'.length;

function fixture() {
  const listeners = {};
  const anchor = { contains: t => t === anchor || t === child };
  const child = { closest: () => null };
  const outside = { closest: () => null };
  const els = Object.fromEntries(['menu', 'vqm', 'chm', 'watch', 'mlist'].map(id => [id, {
    hidden: true, contains: t => t === els[id], closest: () => null,
    classList: { contains: () => false },
  }]));
  els.chm._anchor = anchor;
  let downstream = 0, hit;
  const context = {
    $: id => els[id], document: { elementFromPoint: () => hit },
    menu: () => { els.menu.hidden = true; },
    vmenu: () => { els.vqm.hidden = true; },
    mlist: () => {},
    chmenu: () => { els.chm.hidden = true; },
    addEventListener: (type, fn) => (listeners[type] ??= []).push(fn),
  };
  vm.runInNewContext(source.slice(start, end), context);
  // The board also listens on window capture. stopPropagation cannot stop this.
  listeners.click.push(() => { downstream++; els.chm.hidden = false; });
  function dispatch(type, target, key) {
    const e = { target, key, pointerId: type === 'click' ? 1 : 7, isPrimary: true, button: 0,
      isTrusted: true, detail: 1, immediate: false, defaultPrevented: false,
      stopPropagation() {}, stopImmediatePropagation() { this.immediate = true; },
      preventDefault() { this.defaultPrevented = true; } };
    for (const fn of listeners[type] || []) { fn(e); if (e.immediate) break; }
    return e;
  }
  return { els, anchor, child, outside, dispatch, downstream: () => downstream,
    release(target, actual = target) { hit = actual; dispatch('pointerup', target); } };
}

for (const kind of ['cbpj', 'cbch', 'aiu', 'flt', 'pjnew', 'post', 'plus', 'fg', 'rx', 'cm', 'coedit', 'ib', 'tg', 'vb4', 'reco', 'voff', 'set', 'loc', 'pc', 'msg']) {
  test(`shared popup ${kind}: same anchor closes before later window listeners`, () => {
    const f = fixture(); f.els.chm.hidden = false; f.els.chm.dataset = { k: kind };
    f.dispatch('pointerdown', f.child);
    assert.equal(f.els.chm.hidden, false);
    f.release(f.child);
    assert.equal(f.dispatch('click', f.child).defaultPrevented, true);
    assert.equal(f.els.chm.hidden, true);
    assert.equal(f.downstream(), 0);
  });
}
test('outside pointer/click closes without activating a later window listener', () => {
  const f = fixture(); f.els.chm.hidden = false;
  f.dispatch('pointerdown', f.outside);
  assert.equal(f.els.chm.hidden, false);
  f.release(f.outside); f.dispatch('click', f.outside);
  assert.equal(f.els.chm.hidden, true); assert.equal(f.downstream(), 0);
});
test('menu content is not treated as a second anchor click', () => {
  const f = fixture(); f.els.chm.hidden = false;
  f.dispatch('pointerdown', f.els.chm); f.release(f.els.chm); f.dispatch('click', f.els.chm);
  assert.equal(f.downstream(), 1);
});
test('Escape closes a shared popup', () => {
  const f = fixture(); f.els.chm.hidden = false;
  const e = f.dispatch('keydown', f.outside, 'Escape'); assert.equal(f.els.chm.hidden, true);
  assert.equal(e.defaultPrevented, true); assert.equal(e.immediate, true);
});
test('subtitle menu trigger is not mistaken for an outside click', () => {
  const f = fixture(); f.els.vqm.hidden = false;
  const subtitles = { closest: sel => sel.includes('[data-w=subs]') ? subtitles : null };
  f.dispatch('pointerdown', subtitles); f.release(subtitles); assert.equal(f.els.vqm.hidden, false);
});

test('captured release outside eats the retargeted click, but the next tap still works', () => {
  const f = fixture(), row = f.els.chm; row.hidden = false;
  f.dispatch('pointerdown', row); f.release(row, f.outside);
  assert.equal(f.dispatch('click', row).defaultPrevented, true);
  assert.equal(row.hidden, false);
  assert.equal(f.downstream(), 0);
  f.dispatch('pointerdown', row); f.release(row); f.dispatch('click', row);
  assert.equal(f.downstream(), 1);
});

test('an outside press that ends inside or is canceled does not close the popup', () => {
  const f = fixture(); f.els.chm.hidden = false;
  f.dispatch('pointerdown', f.outside); f.release(f.outside, f.els.chm);
  assert.equal(f.els.chm.hidden, false);
  f.dispatch('pointerdown', f.outside); f.dispatch('pointercancel', f.outside); f.release(f.outside);
  assert.equal(f.els.chm.hidden, false);
});
