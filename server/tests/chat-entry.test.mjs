import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createRequire as __cr } from 'node:module';
const __tplSource = __cr(import.meta.url)('../../frontend/test/tpl-source.cjs');

const source = __tplSource();
const words = JSON.parse(readFileSync(new URL('../../frontend/dict/zh.json', import.meta.url)));
function section(start, end) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  assert.ok(from >= 0 && to > from, start);
  return source.slice(from, to);
}

function fixture(counts) {
  const conversations = {};
  for (const [id, [attentionUnreadCount, quietUnreadCount]] of Object.entries(counts)) {
    conversations[id] = { id, attentionUnreadCount, quietUnreadCount };
  }
  const calls = [];
  const c = vm.createContext({
    CB: { chat: false }, CH: { cur: 'home' }, CFL: { sv: 'ops' },
    cbDlConv: () => 'home', imc: id => conversations[id],
    svAvPM: () => '', svAvSV: () => '', svName: () => 'Supervisor',
    advList: () => [{ id: 'expert' }], advName: () => '顾问', advAv: () => '', advSub: () => '',
    t: (key, params = {}) => words[key]?.replace('{n}', params.n) ?? key, imesc: String,
    CBI: { chat: '', board: '' }, $: id => ({ id }), dqMorph: (_, html) => { c.button = html; },
    mrow: (attributes, _icon, label) => '<button ' + attributes + '>' + label + '</button>',
    svOpen: id => calls.push(id), svMenu: () => calls.push('menu'),
    NWEB_NATIVE: { caps: { chrome: { menuBadges: true } } }, chrMinor: () => true,
    chrRow: (id, label) => ({ id, label }), natChatOn: () => false,
  });
  vm.runInContext([
    section('function svUn(', '/* the avatar'), section('function svRows(', 'function svMenu(b)'),
    section('var adv0rows=', 'function advMenuTail('), section('function svCb()', 'var svEat='),
    section('function cbPaintChat()', '/* 11-22 T-073'), section('function svNatRows()', 'var sv0decl='),
  ].join('\n'), c);
  c.cbPaintChat();
  return { c, calls, row: key => c.svMenuRow(c.svRows().find(r => r[0] === key)) };
}

test('silent messages show only a gray menu dot and the default tap opens PM', () => {
  const { c, row, calls } = fixture({ ops: [0, 2] });
  assert.doesNotMatch(c.button, /pjn|pjdot|cbud/);
  assert.match(row('sv'), /class="pjdot".*有静默未读消息/);
  assert.doesNotMatch(row('sv'), /class="pjn"/);
  assert.doesNotMatch(row('pm'), /class="pjn|class="pjdot/);
  assert.equal(c.svNatRows().find(r => r.id === 'cv:sv').quiet, true);
  c.svCb();
  assert.deepEqual(calls, ['pm']);
});

test('each counted conversation is reachable by tapping the chat button', () => {
  for (const [key, id] of [['pm', 'home'], ['sv', 'ops'], ['adv:expert', 'expert']]) {
    const { c, row, calls } = fixture({ [id]: [2, 3] });
    assert.match(c.button, /class="pjn svn"[^>]*>2</);
    assert.match(row(key), /class="pjn"[^>]*>2</);
    assert.doesNotMatch(row(key), /class="pjdot"/);
    c.svCb();
    assert.deepEqual(calls, [key]);
  }
});

test('two non-PM recipients open the picker and the total uses exact counts', () => {
  const { c, row, calls } = fixture({ home: [0, 4], ops: [99, 2], expert: [1, 0] });
  assert.match(c.button, /100 条/);
  assert.match(c.button, />99\+</);
  assert.match(row('sv'), />99</);
  assert.match(row('adv:expert'), />1</);
  assert.equal(c.svNatRows().find(r => r.id === 'cv:sv').badge, 99);
  c.svCb();
  assert.deepEqual(calls, ['menu']);
});

test('PM gets the first tap when several conversations include PM', () => {
  const { c, calls } = fixture({ home: [1, 0], ops: [2, 0] });
  c.svCb();
  assert.deepEqual(calls, ['pm']);
});
