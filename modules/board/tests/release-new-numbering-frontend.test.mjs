import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import products from '../product-versions.json' with { type: 'json' };
import { createRequire as __cr } from 'node:module';
const __tplSource = __cr(import.meta.url)('../../../frontend/test/tpl-source.cjs');

// T-395: old numbers (to 0.138.0) and new ones (0.2.0 on) overlap numerically; the version list sorts by era, not by number.
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'frontend');
const src = __tplSource();
const grab = name => {
  const lines = src.split('\n'), i = lines.findIndex(l => l.startsWith(`function ${name}(`));
  assert.ok(i >= 0, name);
  let j = i + 1;
  while (j < lines.length && /^\s/.test(lines[j])) j++;
  return lines.slice(i, j).join('\n');
};
const names = ['rvV', 'rvRel', 'rvProd', 'rvCmp', 'rvIsNew', 'rvAlive', 'rvHot', 'rvCarried', 'rvLgSt', 'rvLgGroups', 'cbPuShipped'];
function load(prods, tickets = []) {
  const ctx = { cbS: () => ({ products: prods, tickets }) };
  vm.createContext(ctx);
  vm.runInContext(names.map(grab).join('\n'), ctx);
  return ctx;
}
const T = (id, release, o = {}) => ({ id, p: 'developer', release, g: 'run', step: 'build', ...o });
const dev = o => [{ id: 'developer', prodVersion: '0.138.0', era: 'old', legacyMax: '0.138.0', ...o }];

test('new-era product: next feature, the one after, next SDK number', () => {
  const R = load([{ id: 'sdk', prodVersion: '0.2.6', era: 'new' }]).rvRel('sdk');
  assert.deepEqual([...R.seq], ['0.2.7', '0.2.8', '0.3.0']);
});
test('old-era product (T-393): boundary first, so next is 0.2.0, then 0.2.1, then 0.3.0', () => {
  assert.deepEqual([...load(dev()).rvRel('developer').seq], ['0.2.0', '0.2.1', '0.3.0']);
});
test('versions list: new numbers first, then the old ones, each newest to oldest', () => {
  const L = [T('T-1', '0.2.1'), T('T-2', '0.2.0'), T('T-3', '0.138.0', { g: 'done' }), T('T-4', '0.100.0', { g: 'done' }), T('T-5', '0.139.0')];
  const G = load(dev(), L).rvLgGroups(dev()[0]);
  assert.deepEqual([...G.map(g => g.v)], ['0.2.1', '0.2.0', '0.139.0', '0.138.0', '0.100.0']);
  assert.deepEqual([...G.map(g => g.nw)], [true, true, false, false, false]);
});
test('after the live number turned new, finished 0.2.x stay new and old 0.138.0 stays old', () => {
  const x = dev({ prodVersion: '0.2.1', era: 'new' })[0];
  const L = [T('T-1', '0.2.1', { g: 'done' }), T('T-2', '0.2.2'), T('T-3', '0.138.0', { g: 'done' })];
  const G = load([x], L).rvLgGroups(x);
  assert.deepEqual([...G.map(g => g.v)], ['0.2.2', '0.2.1', '0.138.0']);
  assert.deepEqual([...G.map(g => g.nw)], [true, true, false]);
});
test('T-395 fix: an old number with an open ticket stays old; 0.2.x on top, divider, old newest to oldest; divider says up to the live 0.141.0', () => {
  const sdk = { id: 'sdk', prodVersion: '0.2.6', era: 'new' };
  const d = { id: 'developer', prodVersion: '0.141.0', era: 'old', legacyMax: '0.138.0' };
  const n = { id: 'nweb', prodVersion: '0.16.0', era: 'old', legacyMax: '0.16.0' };
  const L = [T('T-1', '0.135.0'), T('T-2', '0.121.0'), T('T-3', '0.128.0', { g: 'done' }), T('T-4', '0.2.0'), T('T-5', '0.2.1'), T('T-6', '0.2.2'),
    T('N-1', '0.15.0', { p: 'nweb' }), T('N-2', '0.16.0', { p: 'nweb' }), T('N-3', '0.17.0', { p: 'nweb' }), T('N-4', '0.2.0', { p: 'nweb' })];
  const c = load([sdk, d, n], L);
  assert.deepEqual([...c.rvLgGroups(d).map(g => g.v)], ['0.2.2', '0.2.1', '0.2.0', '0.135.0', '0.128.0', '0.121.0']);
  assert.deepEqual([...c.rvLgGroups(n).map(g => g.v)], ['0.2.0', '0.17.0', '0.16.0', '0.15.0']);
  assert.deepEqual([...c.rvLgGroups(n).map(g => g.nw)], [true, false, false, false]);
  assert.equal(c.rvIsNew('developer', '0.3.1', []), true);
  assert.equal(c.rvIsNew('developer', '0.4.0', []), false);
});
test('SDK and SDGs have no old numbers', () => {
  const x = { id: 'sdgs', prodVersion: null, era: 'new' };
  assert.equal(load([x]).rvIsNew('sdgs', '0.2.0', []), true);
});
test('a new-number ticket is not "shipped" while the live number is still old; old ones are once live turns new', () => {
  const c = load(dev());
  assert.equal(c.cbPuShipped(T('T-1', '0.2.1')), false);
  assert.equal(c.cbPuShipped(T('T-2', '0.138.0', { g: 'done' })), true);
  const n = load(dev({ prodVersion: '0.2.1', era: 'new' }));
  assert.equal(n.cbPuShipped(T('T-3', '0.130.0', { g: 'done' })), true);
  assert.equal(n.cbPuShipped(T('T-4', '0.2.2')), false);
});
test('state of a ticket: shipped / in progress / planned', () => {
  const c = load(dev());
  assert.deepEqual([c.rvLgSt(T('a', '0.2.0', { g: 'done' })), c.rvLgSt(T('b', '0.2.0')), c.rvLgSt(T('c', '0.2.0', { g: 'queue' }))], ['live', 'run', 'plan']);
});
test('product list has SDK and SDGs as new-era file sources; old products keep three-part urls', () => {
  for (const id of ['sdk', 'sdgs']) assert.equal(products.find(p => p.id === id).era, 'new');
  assert.equal(products.find(p => p.id === 'developer').legacyMax, '0.138.0');
  assert.ok(products.filter(p => p.url).length >= 4);
});
test('dictionaries carry the list strings', () => {
  for (const l of ['zh', 'en', 'ja']) {
    const d = JSON.parse(readFileSync(join(root, 'dict', `${l}.json`), 'utf8'));
    for (const k of ['live', 'run', 'plan', 'now', 'nolive', 'old']) assert.ok(d[`rv.lg.${k}`], `${l} ${k}`);
  }
});
