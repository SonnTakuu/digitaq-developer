import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createRequire as __cr } from 'node:module';
const __tplSource = __cr(import.meta.url)('../../frontend/test/tpl-source.cjs');
const source = __tplSource();
function fixture() {
  const sc = { dataset: { cv: 'test' }, scrollHeight: 500, clientHeight: 700, scrollTop: 0 };
  const d = { hidden: true, dataset: {} }, box = {};
  const v = { id: 'test', unread: true, unreadCount: 2, attentionUnreadCount: 1, quietUnreadCount: 1, readSeq: 0 };
  const m = { ok: true, after: false };
  const ctx = { $: id => ({ imms: sc, immi: box, imdn: d })[id],
    CH: { cur: 'test', mode: 'w', rd: {} }, imc: () => v, imM: () => m,
    imMsgs: () => '', imSwap: () => {}, imlastSeq: () => 2,
    document: { visibilityState: 'visible' }, imPaintRowsSoon() {},
    setTimeout: () => 1, clearTimeout() {},
  };
  for (const name of ['imms','imAtB','imBottom','imPaintMsgs','imDnSync','imClearUnread','imseen']) {
    const start = source.indexOf('function '+name+'(');
    // These declarations end at the next declaration or section comment.
    const next = source.indexOf('\nfunction ', start + 1);
    const comment = source.indexOf('\n/*', start + 1);
    vm.runInNewContext(source.slice(start, Math.min(next < 0 ? Infinity : next, comment < 0 ? Infinity : comment)), ctx);
  }
  return { sc, d, v, m, ctx };
}
test('fold repaint without a scroll event hides bottom button and clears badge', () => {
  const f = fixture(); f.d.dataset.n = '2';
  f.ctx.imPaintMsgs(false, true);
  assert.equal(f.d.hidden, true); assert.equal(f.d.dataset.n, undefined);
  assert.equal(f.v.unreadCount, 0);
  assert.equal(f.v.attentionUnreadCount, 0);
  assert.equal(f.v.quietUnreadCount, 0);
});
test('near-bottom threshold and unread clearing use final geometry', () => {
  const f = fixture(); f.sc.scrollHeight = 1000; f.sc.scrollTop = 261;
  f.ctx.imseen(); assert.equal(f.d.hidden, true); assert.equal(f.d.dataset.n, undefined);
  assert.equal(f.v.unreadCount, 0);
});
test('away from bottom retains button and unread badge', () => {
  const f = fixture(); f.sc.scrollHeight = 1000;
  f.ctx.imseen(); assert.equal(f.d.hidden, false); assert.equal(f.d.dataset.n, '2');
  assert.equal(f.v.unreadCount, 2);
});
test('newer-page gap still offers load-latest and is not marked read', () => {
  const f = fixture(); f.m.after = true;
  f.ctx.imseen(); assert.equal(f.d.hidden, false); assert.equal(f.d.dataset.n, '2');
  assert.equal(f.v.unreadCount, 2);
});
test('a hidden viewport or a stale conversation viewport preserves both unread counts', () => {
  const f = fixture();
  f.sc.clientHeight = 0;
  f.ctx.imseen();
  assert.equal(f.v.attentionUnreadCount, 1);
  f.sc.clientHeight = 700;
  f.sc.dataset.cv = 'previous-conversation';
  f.ctx.imseen();
  assert.equal(f.v.quietUnreadCount, 1);
  assert.equal(f.v.readSeq, 0);
});

test('send-complete repaint follows imStk; only enqueue forces bottom', () => {
  assert.match(source, /if\(CH\.cur===m\._k\)imPaintMsgs\(imStk\);imPaintRowsSoon\(\);fin\(\)/);
  assert.match(source, /CH\.out\.push\(m\);imPaintRp\(\);if\(CH\.cur===k\)imPaintMsgs\(true\);imkick\(\)/);
});
