import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createRequire as __cr } from 'node:module';
const __tplSource = __cr(import.meta.url)('../../frontend/test/tpl-source.cjs');

const source = __tplSource();
const between = (first, next) => source.slice(source.indexOf(first), source.indexOf(next, source.indexOf(first)));
const declarations = between('function cbProjectOptions(', '/* project picker menu') +
  between('var CBGLOB=', 'function cbPages(') + between('function chrDecl(', 'var CHRSEL=');

test('native project menu selects only the current global page or project', () => {
  for (const minor of [false, true]) {
    const CB = { page: 'kit', pj: 'example', k: 'demo' };
    const ctx = vm.createContext({
      CB, CH: { cur: 'demo' },
      $: id => id === 'cbB' || id === 'cbProjectName' ? { getAttribute: () => '' } : null,
      chrSx: () => null, chrMinor: () => minor, chrTint: () => null,
      chrLx: () => null, chrPl: () => 'verticalBar', chrVis: () => false,
      document: { querySelector: () => null, querySelectorAll: () => [], documentElement: { classList: { contains: () => false } } },
      cbProj: () => true, cbPj: () => null, cfOn: () => false, t: key => key,
      cbS: () => ({ projects: [{ id: 'example', name: 'Example App' }] }),
    });
    vm.runInContext(declarations, ctx);
    for (const k of ['kit', 'rules']) ctx.CBGLOB.push({ k, name: () => k });
    const selected = () => Array.from(ctx.chrDecl().items.find(i => i.id === 'project').menu
      .filter(i => i.checked || i.icon === 'checkmark'), i => i.id);
    assert.deepEqual(selected(), ['glob:kit']);
    CB.page = 'rules';
    assert.deepEqual(selected(), ['glob:rules']);
    CB.page = 'board';
    assert.deepEqual(selected(), ['pj:example']);
    CB.pj = 'all';
    assert.deepEqual(selected(), ['pj:all']);
  }
});
