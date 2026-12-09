import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createRequire as __cr } from 'node:module';
const __tplSource = __cr(import.meta.url)('../../frontend/test/tpl-source.cjs');

const source = __tplSource();

function lineContaining(text) {
  const line = source.split('\n').find(item => item.includes(text));
  assert.ok(line, text);
  return line.trim();
}

function section(startText, endText) {
  const start = source.indexOf(startText);
  const end = source.indexOf(endText, start);
  assert.notEqual(start, -1, startText);
  assert.notEqual(end, -1, endText);
  return source.slice(start, end);
}

test('activity count remains the pending-plus-unread count used by the dynamic entry', () => {
  const state = {
    cards: [
      { ans: null, held: false, wd: false },
      { ans: {}, held: false, wd: false },
      { ans: null, held: true, wd: false },
      { ans: null, held: false, wd: true },
    ],
    msgs: [{ unread: 1 }, { unread: 0 }],
  };
  const context = { cbS: () => state };
  vm.runInNewContext(lineContaining('function fdnCount()'), context);
  assert.equal(context.fdnCount(), 2);
});

test('opening the global activity badge reveals pending rows hidden by a previous project filter', () => {
  const state = {
    tickets: [{ id: 'T-A', p: 'a' }, { id: 'T-B', p: 'b' }],
    cards: [
      { id: 'C-A', ticket: 'T-A', kind: 'plan', todo: 'A', at: Date.now(), wd: false, ans: null, held: false },
      { id: 'C-B', ticket: 'T-B', kind: 'plan', todo: 'B', at: Date.now(), wd: false, ans: null, held: false },
    ],
    msgs: [
      { id: 'M-A', p: 'a', ticket: null, text: 'A', at: Date.now(), unread: 1 },
      { id: 'M-B', p: 'b', ticket: null, text: 'B', at: Date.now(), unread: 1 },
    ],
  };
  const context = {
    FEED: { pj: 'a' }, CB: {}, CH: {}, advDraft: () => false, cbPaint() {}, fdLoad() {}, $: () => null,
    URL, location: { href: 'https://example.test/' }, history: { pushState() {} },
    cbS: () => state,
    cbTix: id => state.tickets.find(ticket => ticket.id === id),
    cbKind: () => 'Plan',
    LANG: 'en',
    t: key => key,
  };
  vm.runInNewContext(section('function fdnKind', 'function fdnCount'), context);
  assert.equal(JSON.stringify(context.fdnList().todo.map(item => item.id).sort()), JSON.stringify(['c-C-A', 'm-M-A']));
  vm.runInNewContext([lineContaining('function fdnCount()'), lineContaining('function fdProject('),
    section('function cbPageGo(', '\naddEventListener("popstate"')].join('\n'), context);
  context.cbPageGo('feed');
  assert.equal(context.FEED.pj, 'all');
  assert.equal(JSON.stringify(context.fdnList().todo.map(item => item.id).sort()), JSON.stringify(['c-C-A', 'c-C-B', 'm-M-A', 'm-M-B']));
});

test('a one-column board puts the existing unread dot on the matching tab', () => {
  const context = {
    CB: { page: 'board', col: 'idea' },
    cbS: () => ({}),
    CBD: { count: () => ({}) },
    cbCols: () => ['idea', 'wait'],
    cbColList: () => [],
    cbColName: key => key,
    CBI: { idea: 'I', wait: 'W', doneTab: 'D' },
    t: key => key,
    imesc: value => String(value),
    cbStatusLine: () => '',
    btColNew: key => key === 'idea',
    btCols: undefined,
  };
  vm.runInNewContext(section('function cbTop(md)', 'function cbBoard'), context);
  const html = context.cbTop('one');
  assert.match(html, /data-cbcol="idea"[\s\S]*class="cbnew"/);
  assert.doesNotMatch(html, /data-cbcol="wait"[\s\S]*class="cbnew"/);
});

test('the column unread state still marks the visible column for wide boards', () => {
  const elements = [{
    classes: new Set(),
    attrs: {},
    classList: {
      toggle(name, value) {
        if (value) this.owner.classes.add(name);
        else this.owner.classes.delete(name);
      },
      owner: null,
    },
    setAttribute(name, value) { this.attrs[name] = value; },
    removeAttribute(name) { delete this.attrs[name]; },
  }];
  elements[0].classList.owner = elements[0];
  const context = {
    cbOn: () => true,
    $: () => ({}),
    cbCols: () => ['wait'],
    btColNew: () => true,
    t: key => key,
    document: { querySelectorAll: () => elements },
  };
  vm.runInNewContext(section('function btCols()', 'var bt0paint=cbPaint'), context);
  context.btCols();
  assert.ok(elements[0].classes.has('btnew'));
  assert.equal(elements[0].attrs['aria-description'], 'bt.colNew');
});

test('the execution column counts its project summary row as unread', () => {
  const context = {
    CB: { pj: 'all' },
    cbS: () => ({ self: 'self', live: true, cards: [] }),
    cbColList: () => [],
    cbUnread: () => 1,
  };
  vm.runInNewContext(section('function btColNew(g)', 'function btDot'), context);
  assert.equal(context.btColNew('run'), true);
});

test('activity rows read a message before opening its ticket and clear message-only rows', () => {
  const calls = [];
  const context = {
    CH: { cur: 'home' },
    CB: { chat: false },
    CBD: { read: (...args) => calls.push(['read', ...args]) },
    cbPaint: () => calls.push(['paint']),
    cbOpen: id => calls.push(['open', id]),
    cbSplitOk: () => false,
    cbChat: value => calls.push(['chat', value]),
    addEventListener: () => {},
    fdnFind: id => id === 'm-1'
      ? { id, msg: 'M-1', ticket: null, done: null }
      : { id, ticket: 'T-1', done: null },
    document: { querySelector: () => null, addEventListener: () => {} },
  };
  vm.runInNewContext(section('function fdnGo(id)', 'cbOpen(n.ticket)}\n') + 'cbOpen(n.ticket)}', context);

  context.fdnGo('m-1');
  assert.deepEqual(calls, [['read', 'home', 'M-1'], ['paint']]);
  calls.length = 0;
  context.fdnGo('c-1');
  assert.deepEqual(calls, [['open', 'T-1']]);
});

test('the execution-column project summary opens the project read target', () => {
  const calls = [];
  const context = {
    CB: { det: null, hist: 0, flash: null, ret: null, newm: {} },
    CH: { cur: 'home' },
    cbTix: () => null,
    cbSnSee: () => {},
    cbMsgsOf: () => [],
    CBD: { read: (...args) => { calls.push(args); return 1; } },
    history: { pushState: () => {}, back: () => {} },
    cbPaint: () => {},
    cbPaintWin: () => {},
    clearTimeout: () => {},
    $: id => id === 'cbwv' ? { scrollTop: 4 } : id === 'cbwx' ? { focus: () => {} } : null,
  };
  vm.runInNewContext(section('function cbOpen(', 'function cbClose'), context);
  context.cbOpen('proj');
  assert.deepEqual(calls, [['home', null, null]]);
});
