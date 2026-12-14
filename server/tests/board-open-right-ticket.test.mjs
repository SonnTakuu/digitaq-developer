// 11-26: on the Duo outer screen a tap on the T-155 row opened T-115. A deep link had moved the board's one-column scroller to the
// "done" column while a ticket window covered it; the screen kept showing "waiting", so the first row's spot hit the first card of
// the hidden "done" column (T-115). These checks keep the board from moving under a window and keep every lookup exact.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createRequire as __cr } from 'node:module';
const __tplSource = __cr(import.meta.url)('../../frontend/test/tpl-source.cjs');

const source = __tplSource();
const zh = JSON.parse(readFileSync(new URL('../../frontend/dict/zh.json', import.meta.url), 'utf8'));
const fn = name => {
  const m = source.match(new RegExp(`^function ${name}\\([^\\n]*(?:\\n[ \\t]+[^\\n]*)*(?:\\n})?`, 'm'));
  assert.ok(m, name);
  return m[0];
};

function board(det) {
  const scrolls = [];
  const k = { _col: 'wait', clientWidth: 466, classList: { contains: c => c === 'one' }, scrollTo: o => scrolls.push(o.left) };
  const ctx = vm.createContext({
    CB: { col: 'wait', det }, $: id => (id === 'cbk' ? k : null), cbCols: () => ['idea', 'run', 'wait', 'done'],
    cbSegSync() {}, matchMedia: () => ({ matches: false }),
  });
  vm.runInContext(fn('cbGoCol'), ctx);
  return { ctx, k, scrolls };
}

test('the board does not change column while a ticket window covers it', () => {
  const covered = board('T-115');
  covered.ctx.cbGoCol('done', true);
  assert.equal(covered.ctx.CB.col, 'done');
  assert.deepEqual(covered.scrolls, [], 'no scroll under the window');
  assert.equal(covered.k._col, 'wait', 'the paint after closing still sees the move as pending');

  const open = board(null);
  open.ctx.cbGoCol('done', true);
  assert.deepEqual(open.scrolls, [3 * 466]);
});

test('the paint only lines the one-column board up when no window covers it', () => {
  const paint = fn('cbPaint');
  const line = paint.split('\n').find(l => l.includes('if(md==="one")'));
  assert.ok(line, 'one-column branch');
  assert.match(line, /if\(!CB\.det&&\(fresh\|\|k1\._col!==CB\.col\|\|k1\._w!==k1\.clientWidth\)\)\{k1\.scrollLeft=/);
});

test('a ticket number opens that ticket or "not there", never a neighbour', () => {
  const tk = source.match(/ function tk\(s,id\)\{[^\n]*\}/);
  assert.ok(tk, 'CBD.tk');
  const ctx = vm.createContext({});
  vm.runInContext(tk[0], ctx);
  const s = { tickets: [{ id: 'T-115' }, { id: 'T-151' }, { id: 'T-1550' }] };
  assert.equal(ctx.tk(s, 'T-155'), null);
  assert.equal(ctx.tk(s, 'T-115').id, 'T-115');

  // the page for a number the board does not have says so
  assert.match(fn('cbPage'), /if\(!tk\)return'<div class="cbempty"><b id="cbwt">'\+t\("cb\.gone"\)/);
  assert.ok(zh['cb.gone']);

  // a tap goes to the row's own number: the delegated click opens d.cbtix as it is
  assert.match(source, /if\(d\.cbtix\)\{cbOpen\(d\.cbtix\);return\}/);
  // the card row carries its own ticket number, the same one it shows
  assert.match(fn('cbCardRow'), /data-cbtix="'\+imesc\(c\.ticket\)\+'"/);
  // T-378: the number leads the row as the first line (his T number, a tap copies it), above the kind chip and the title
  assert.match(source, /h\.replace\('<div class="cbc1h">',function\(\)\{return cbSaidLine\(c\)\+'<div class="cbc1h">'\}\)/);
  assert.match(fn('cbSaidLine'), /var id=jbUp\(c\.ticket\)/);
});

test('typed numbers match exactly (leading zeros aside)', () => {
  const ctx = vm.createContext({});
  vm.runInContext(fn('jbKey'), ctx);
  assert.equal(ctx.jbKey('T-155'), 't155');
  assert.equal(ctx.jbKey('t0155'), 't155');
  assert.notEqual(ctx.jbKey('T-115'), ctx.jbKey('T-155'));
});
