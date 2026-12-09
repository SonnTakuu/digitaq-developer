// T-156 第三期返修：设计文档生成的「不要了的灵感」页比 0.105.0 手写版退步的三处——行点不开、不按项目筛选、窄档项目胶囊被挤成「家.」。
// 这里查宿主胶水（frontend/nweb.tpl.html）：点按不被看板的全局点按吞掉、行的 go idea 打开灵感详情、项目参数随当前项目变、长页名在窄档让位。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createRequire as __cr } from 'node:module';
const __tplSource = __cr(import.meta.url)('../../frontend/test/tpl-source.cjs');

const source = __tplSource();
const fn = name => {
  const m = source.match(new RegExp(`^function ${name}\\([^\\n]*(?:\\n[ \\t]+[^\\n]*)*(?:\\n})?`, 'm'));
  assert.ok(m, name);
  return m[0];
};

test('the board\'s window click handler lets taps inside a DQRender page through (rows open, restore runs)', () => {
  const at = source.indexOf('/* ---- clicks (window capture, like b64) ---- */');
  assert.ok(at > 0);
  const body = source.slice(at, source.indexOf('},true);', at));
  const pass = body.indexOf('if(tg.closest(".dqr-host"))return;');
  const firstEat = body.indexOf('var b=tg.closest("button,a,[role=button]")');
  assert.ok(pass > 0 && pass < firstEat, 'the .dqr-host pass-through comes before the generic button handling that ends in eat()');
});

function host(pj) {
  const opened = [], went = [], mounts = [], updates = [];
  const slot = { children: [], appendChild(h) { h.parentNode = slot; this.children.push(h) } };
  const ctx = vm.createContext({
    CB: { page: 'ideas-dropped', pj }, DQDESIGN: { pages: { 'ideas-dropped': { root: { id: 'page' } } }, mods: {} },
    DQModules: { create: () => ({}) }, LANGS: {}, LANG: 'zh', DQIC: {}, t: k => k, toast() {}, dqrSub() {},
    cbOpen: id => opened.push(id), cbPageGo: p => went.push(p),
    $: id => (id === 'dqrPage' ? slot : null),
    document: { createElement: () => ({ className: '', parentNode: null }) },
    window: {},
  });
  ctx.window.DQRender = { mount: (h, doc, env) => { mounts.push({ route: { ...env.route }, env }); return { destroy() {}, update: d => updates.push({ doc: d, route: { ...env.route } }) } } };
  ctx.DQRender = ctx.window.DQRender;
  vm.runInContext(['dqrEnv', 'dqrRoute'].map(fn).join('\n') + '\nvar DQP={k:null,host:null,app:null,env:null,pj:null};\n' + fn('dqrPlace'), ctx);
  return { ctx, opened, went, mounts, updates };
}

test('a row\'s go idea opens that idea\'s detail (same as the hand-written card\'s data-cbtix="idea:<id>")', () => {
  const h = host('all');
  const env = h.ctx.dqrEnv();
  env.navigate('idea', { id: 'I-7' });
  assert.deepEqual(h.opened, ['idea:I-7']);
  env.navigate('ideas-dropped', {});
  assert.deepEqual(h.went, ['ideas-dropped']);
  env.navigate('idea', {});
  env.navigate('nowhere', { id: 'x' });
  assert.deepEqual(h.opened, ['idea:I-7'], 'no id, unknown page: nothing opens');
});

test('the page gets the chosen project as its route parameter; switching project redraws with the new one', () => {
  const h = host('app');
  h.ctx.dqrPlace();
  assert.equal(h.mounts.length, 1);
  assert.deepEqual(h.mounts[0].route, { project: 'app' });
  h.ctx.dqrPlace();
  assert.equal(h.updates.length, 0, 'same project: no redraw');
  h.ctx.CB.pj = 'board';
  h.ctx.dqrPlace();
  assert.equal(h.mounts.length, 1, 'not mounted again');
  assert.deepEqual(h.updates.map(u => u.route), [{ project: 'board' }]);
  h.ctx.CB.pj = 'all';
  h.ctx.dqrPlace();
  assert.deepEqual(h.updates.at(-1).route, { project: undefined }, 'all projects: no project parameter');
});

function fitCase({ page, mode, cut }) {
  const attrs = {};
  const v = {
    hasAttribute: k => k in attrs, setAttribute: (k, x) => { attrs[k] = x }, removeAttribute: k => { delete attrs[k] },
    querySelector: () => ({ dataset: { vs: mode } }),
  };
  const span = { getClientRects: () => [1], get scrollWidth() { return 'data-iconly' in attrs ? 90 : cut ? 120 : 90 }, clientWidth: 90 };
  const ctx = vm.createContext({ SC: { vh: v }, CB: { page }, DQDESIGN: { pages: { 'ideas-dropped': {} } }, document: { querySelector: () => span } });
  vm.runInContext(fn('scFit'), ctx);
  ctx.scFit();
  return 'data-iconly' in attrs;
}

test('narrow: on a design-document page the view capsule drops its long name when the project name would be cut; hand-written pages unchanged', () => {
  assert.equal(fitCase({ page: 'ideas-dropped', mode: 'menu', cut: true }), true);
  assert.equal(fitCase({ page: 'ideas-dropped', mode: 'menu', cut: false }), false, 'project name fits: keep the page name');
  assert.equal(fitCase({ page: 'ideas-dropped', mode: 'icon', cut: true }), false, 'not the fallback capsule');
  assert.equal(fitCase({ page: 'board', mode: 'menu', cut: true }), false, 'hand-written page: as in 0.105.0');
  assert.match(source, /\.cbscvs\[data-iconly\] \.dq-vs-mbtn>span\{display:none\}/);
});
