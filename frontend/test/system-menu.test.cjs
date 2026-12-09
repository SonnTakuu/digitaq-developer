const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = require('./tpl-source.cjs')();
const bridge = source.slice(source.indexOf('function chrSystemMenu()'), source.indexOf('function chrSync()'));

function fixture() {
  const calls = [];
  const projects = [{ id: 'all', name: 'All Projects' }, { id: 'nweb', name: 'NWEB' }];
  const el = {
    cbB: {}, cbProjects: { hidden: false }, imta: { focus: () => calls.push('focus') },
  };
  const c = {
    URL, location: { href: 'https://example.test/chat/list?lang=ja' },
    history: { replaceState: (_state, _unused, url) => { c.location.href = url.href; } },
    window: { NWEB_NATIVE: { caps: { systemMenu: true } } }, LANG: 'ja',
    CB: { k: 'home', page: 'board', pj: 'all' }, CH: { cur: 'home' },
    CFS: { loaded: true },
    CFL: { sv: 'ops' }, JB: {}, FZM: [0.92, 1, 1.12, 1.25], size: 1,
    meU: () => ({ id: 'tester' }), $: id => el[id], chrLx: () => null,
    document: { querySelector: () => null },
    cbDlConv: () => 'home', cbS: () => ({}), cbProj: () => true, cfOn: () => true,
    cbProjectOptions: () => projects, cbPages: () => ['board', 'feed', 'digest'].map(k => ({ k })),
    cbGlobs: () => [{ k: 'kit' }, { k: 'rules' }], cbGlob: k => ['kit', 'rules'].includes(k),
    imc: () => true, prodNoList: () => true, jbOn: () => true,
    svRows: () => [['pm', 'home'], ['sv', 'ops'], ['adv:a', 'a', null, 'Advisor A']],
    fzGet: () => c.size, fzSet: n => { c.size = n; },
    chmenu: () => {}, advNew: () => calls.push('newAdvisor'), svOpen: k => calls.push(k),
    settingsPage: p => calls.push(p.at(-1) || 'settings'),
    cbOpen: id => calls.push(id), cbPageGo: k => calls.push(k), cbPaint: () => calls.push('paint'),
    cbSelectProject: k => calls.push(k), jbPh: () => calls.push('jumpHint'),
    rhref: segs => '/' + segs.join('/'), rsegs: () => ['chat', 'list'],
    cfNorm: id => id === 'C-187' ? 'T-187' : null,
    cbPj: id => id === 'nweb', cbTix: id => id === 'T-187',
  };
  vm.runInNewContext(bridge, c);
  return { c, calls, el };
}

test('system menu advertises only real pages, maintains project and conversation choices, never routes an unavailable item', () => {
  const { c, calls } = fixture();
  const s = c.chrSystemMenu();
  assert.equal(s.language, 'ja');
  assert.equal(s.projects[0].id, 'nweb');
  assert.equal(s.advisors[0].id, 'adv:a');
  assert(s.checked.includes('project:all'));
  for (const key of ['page:health', 'column:done', 'global:proto', 'feedback', 'list', 'project:missing']) {
    assert(!s.enabled.includes(key), key);
    c.chrSystemAction(key);
  }
  assert.deepEqual(calls, []);
  c.chrSystemAction('project:nweb');
  c.chrSystemAction('global:kit');
  c.chrSystemAction('page:feed');
  assert.deepEqual(calls, ['nweb', 'paint', 'kit', 'feed']);
});

test('System Status opens the existing board sheet only when the board entry is available', () => {
  const { c, calls } = fixture();
  c.document.querySelector = q => q === '#chat [data-cbpu="open"]' ? { click: () => calls.push('status sheet') } : null;
  assert(c.chrSystemMenu().enabled.includes('page:health'));
  c.chrSystemAction('page:health');
  assert.deepEqual(calls, ['status sheet']);
  c.CB.page = 'feed';
  assert(!c.chrSystemMenu().enabled.includes('page:health'));
  c.chrSystemAction('page:health');
  assert.deepEqual(calls, ['status sheet']);
});

test('system menu reuses routes without sending a draft, and can be triggered only by a capable shell', () => {
  const { c, calls } = fixture();
  c.window.NWEB_NATIVE.caps.systemMenu = false;
  c.chrSystemAction('newAdvisor');
  assert.deepEqual(calls, []);
  c.window.NWEB_NATIVE.caps.systemMenu = true;
  for (const key of ['newAdvisor', 'idea', 'previous', 'next', 'jump', 'message', 'about']) c.chrSystemAction(key);
  assert.deepEqual(calls, ['newAdvisor', 'idea:+', 'adv:a', 'sv', 'jumpHint', 'focus', 'pm', 'focus', 'about']);
});

test('system menu uses existing font levels, disables both unshipped and unusable column commands', () => {
  const { c, el } = fixture();
  c.chrSystemAction('zoomIn');
  c.chrSystemAction('zoomIn');
  c.chrSystemAction('zoomIn');
  assert.equal(c.size, 3);
  c.chrSystemAction('actualSize');
  assert.equal(c.size, 1);
  c.cbFoldCalc = () => {};
  let clicked = 0;
  const fakeButton = (name, expanded) => ({ dataset: { cbkfold: name }, getAttribute: () => expanded });
  const idea = fakeButton('idea', 'true');
  const wait = fakeButton('wait', 'false');
  el.cbk = { classList: { contains: () => false }, querySelectorAll: q => q.includes('aria-expanded') ? [idea] : [idea, wait] };
  c.document.querySelector = q => q === '#cbk [data-cbkfold="wait"]' ? { click: () => clicked++ } : null;
  const s = c.chrSystemMenu();
  assert(s.checked.includes('column:idea'));
  assert(!s.enabled.includes('column:idea'));
  assert(s.enabled.includes('column:wait'));
  c.chrSystemAction('column:wait');
  assert.equal(clicked, 1);
});

test('window routes carry only the requested target and preserve local project and ticket state', () => {
  const { c } = fixture();
  c.CB.pj = 'nweb';
  c.CB.det = 'T-187';
  assert.equal(c.chrScenePath('current'), '/chat/list?ticket=T-187&dqproject=nweb');
  assert.equal(c.chrScenePath('card', 'C-187'), '/chat/list?collab=card&ticket=T-187&card=C-187');
  assert.equal(c.chrScenePath('card', 'C-999'), null);
  assert.equal(c.chrScenePath('conversation', 'adv:a'), '/chat/list?dqconversation=adv%3Aa');
  c.CB.det = null;
  c.CB.page = 'rules';
  assert.equal(c.chrScenePath('current'), '/chat/list?cbpage=rules');
});

test('each registered board page is declared to the shell and matches the menu contract', () => {
  // Command IDs from the reviewed native candidate; this web release does not ship its Swift source.
  const menu = new Set(['page:board', 'page:feed', 'page:digest', 'page:health', 'page:rel', 'global:kit', 'global:rules', 'global:proto']);
  const { c } = fixture();
  const base = source.match(/function cbPages\(\)\{return\[[^\n]+\](?:\.concat\(dqdTabs\(\)\))?\}/)[0];
  const globalPages = [...source.matchAll(/^CBGLOB\.push\(\{k:"([^"]+)"/gm)].map(([, key]) => key);
  const boardPages = [...base.matchAll(/\{k:"([^"]+)"/g)].map(([, key]) => key);
  for (const [extension] of source.matchAll(/^cbPages\s*=\s*function[^\n]*/gm)) {
    boardPages.push(...[...extension.matchAll(/\{k:"([^"]+)"/g)].map(([, key]) => key));
  }
  assert(boardPages.length && globalPages.length);
  c.cbPages = () => boardPages.map(k => ({ k }));
  c.cbGlobs = () => globalPages.map(k => ({ k }));
  const enabled = c.chrSystemMenu().enabled;
  for (const id of [...boardPages.map(k => 'page:' + k), ...globalPages.map(k => 'global:' + k)]) {
    assert(enabled.includes(id), id + ' must be declared to UIKit');
    assert(menu.has(id), id + ' must be in the system menu contract');
  }
});

test('window restoration waits for the mounted board, reuses existing actions once, and leaves notification deep links alone', () => {
  const { c, calls } = fixture();
  c.location.href = 'https://example.test/chat/list?ticket=T-187&dqproject=nweb';
  c.CB.k = 'other';
  c.chrRestoreScene();
  assert.deepEqual(calls, []);
  c.CB.k = 'home';
  c.chrRestoreScene();
  c.chrRestoreScene();
  assert.deepEqual(calls, ['nweb', 'paint', 'T-187']);
  const deepLink = 'https://example.test/chat/list?collab=card&ticket=T-187&card=C-187';
  c.location.href = deepLink;
  c.chrRestoreScene();
  assert.equal(c.location.href, deepLink);
  assert.deepEqual(calls, ['nweb', 'paint', 'T-187']);
});
