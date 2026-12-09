// T-393: the version page picks next / the one after across the old/new number boundary.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

const source = require('./tpl-source.cjs')();   // template with the pages/ files put back (version page code lives in pages/release-page.js)
const start = source.indexOf('function rvV(s)');
const end = source.indexOf('function rvSug(');
const code = source.slice(start, end);
// era / legacyMax come from the board server (T-395): an old live number reads era old with legacyMax = the last old number; a new one reads era new.
function load(prodVersion, tickets = []) {
  const era = /^0\.2\./.test(prodVersion) ? 'new' : 'old';
  const ctx = { cbS: () => ({ products: [{ id: 'p', prodVersion, era, legacyMax: '0.138.0' }], tickets }), console };
  vm.createContext(ctx);
  vm.runInContext(code + '\n;this.api={rvRel,rvHot,rvCarried,rvCmp,rvIsNew,rvV,rvShown,rvMembers}', ctx);
  return ctx.api;
}

test('live is an old number: next 0.2.0, the one after 0.2.1', () => {
  const a = load('0.138.0');
  assert.deepEqual([...a.rvRel('p').seq.slice(0, 2)], ['0.2.0', '0.2.1']);
});

test('live is a new number 0.2.n: next 0.2.(n+1), then 0.2.(n+2), including 0.2.9 -> 0.2.10', () => {
  assert.deepEqual([...load('0.2.3').rvRel('p').seq.slice(0, 2)], ['0.2.4', '0.2.5']);
  assert.deepEqual([...load('0.2.9').rvRel('p').seq.slice(0, 2)], ['0.2.10', '0.2.11']);
});

test('boundary first: a number above legacyMax is old, a card on 0.2.x is new; hot only within one old line', () => {
  const a = load('0.138.0', [{ p: 'p', release: '0.138.1' }, { p: 'p', release: '0.139.0' }, { p: 'p', g: 'run', release: '0.2.0' }]);
  assert.equal(a.rvIsNew('p', '0.139.0', []), false);
  assert.equal(a.rvIsNew('p', '0.2.0', [{ g: 'run' }]), true);
  assert.equal(a.rvCmp(a.rvV('0.2.9'), a.rvV('0.2.10')), -1);
  assert.equal(a.rvHot({ p: 'p', release: '0.138.1' }), true);
  assert.equal(a.rvHot({ p: 'p', release: '0.2.1' }), false);
  assert.equal(load('0.2.3').rvHot({ p: 'p', release: '0.2.4' }), false);
});

test('an open card registered under an old number is carried to the new next release', () => {
  const tk = { id: 'a', p: 'p', g: 'run', release: '0.139.0' };
  const a = load('0.138.0', [tk]);
  assert.equal(a.rvCarried(tk), true);
  assert.equal(a.rvShown(tk), '0.2.0');
  assert.deepEqual([...a.rvMembers('p', '0.2.0')].map(x => x.id), ['a']);
  const n = { id: 'b', p: 'p', g: 'run', release: '0.2.5' };
  assert.equal(load('0.2.3', [n]).rvCarried(n), false);
});

// T-393 rework: the old/new test is the same one as the server's (only 0.2.x is a new number), so on an old live number 0.25.1 an open ticket on 0.26.0 still carries to 0.2.0 and the version page keeps its row.
test('old live 0.25.1, legacyMax 0.138.0: an open ticket on 0.26.0 shows in the 0.2.0 row', () => {
  const tk = { id: 'T-009', p: 'p', g: 'run', release: '0.26.0' };
  const rowsEnd = source.indexOf('function rvPkg(');
  const rowsCode = source.slice(start, rowsEnd);
  const ctx = {
    cbS: () => ({ products: [{ id: 'p', prodVersion: '0.25.1', era: 'old', legacyMax: '0.138.0' }], projects: [{ id: 'p' }], tickets: [tk] }),
    cbPj: () => ({ name: 'P', color: '#000' }), CB: { pj: 'all' }, RV: { f: null }, console,
  };
  vm.createContext(ctx);
  vm.runInContext(rowsCode + '\n;this.rvInfo=()=>null;this.api={rvRows,rvIsNew,rvCarried}', ctx);
  assert.equal(ctx.api.rvIsNew('p', '0.26.0', [tk]), false);
  assert.equal(ctx.api.rvCarried(tk), true);
  const rows = ctx.api.rvRows();
  assert.equal(rows[0].v, '0.2.0');
  assert.deepEqual([...rows[0].L].map(x => x.id), ['T-009']);
});
