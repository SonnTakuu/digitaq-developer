import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createRequire as __cr } from 'node:module';
const __tplSource = __cr(import.meta.url)('../../../frontend/test/tpl-source.cjs');

// T-364 W1: Developer web entry points in the iOS shell. The real template functions are cut out of nweb.tpl.html
// and run against a fake bridge (NWEB_NATIVE_CALL); everything else is a stub.
const src = __tplSource();
const line = (re) => { const m = src.split('\n').find((l) => re.test(l)); assert.ok(m, String(re)); return m; };
const code = [
  /^function natChatMode\(\)/, /^function natChatOn\(\)/, /^function natChatOpen\(/, /^function natChatState\(/,
  /^function natBoardOpen\(/, /^function natChatModeToggle\(/, /^function cbChat\(on\)/, /^function svOpen\(which\)/,
].map(line).join('\n');

function world(nativeInfo) {
  const calls = [], attrs = {}, painted = [], opened = [], classes = new Set(), vars = {};
  const ctx = {
    window: {}, calls, painted, opened, vars, classes,
    NAT: { chat: { open: false, conv: null, unread: 0, columnWidth: 0 } },
    CH: { cur: 'conv-pm' }, CB: { chat: false, det: null }, CFL: { sv: 'conv-sv' },
    noop() {}, chmenu() {}, imc: () => true, imopen(k) { ctx.CH.cur = k; }, cbClose() {}, cbPaint() {},
    cbPaintChat() { painted.push({ ...ctx.NAT.chat }); }, cbOpen(c) { opened.push(c); }, cbDlConv: () => 'conv-ticket',
    imChatShow() {}, setTimeout() {}, dqTone: null,
    document: { documentElement: { classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) }, style: { setProperty: (k, v) => { vars[k] = v; } } } },
  };
  ctx.window = ctx;
  ctx.natCall = (type, payload) => { calls.push({ type, payload }); return Promise.resolve({ ok: true }); };
  if (nativeInfo) ctx.NWEB_NATIVE = nativeInfo;
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  return ctx;
}
const NATIVE = { platform: 'ios', chat: 'native' };

test('browser (no bridge): cbChat opens the web panel, nothing is sent', () => {
  const w = world(null);
  w.cbChat(true);
  assert.equal(w.CB.chat, true);
  assert.deepEqual(w.calls, []);
});

test('shell with chat:"web": web panel as before, nothing is sent', () => {
  const w = world({ platform: 'ios', chat: 'web' });
  w.cbChat(true);
  assert.equal(w.CB.chat, true);
  assert.deepEqual(w.calls, []);
});

test('shell with chat:"native": chat button / card "open chat" / flash "看对话" / ticket jump (cbChat) send chat.open with the current conv', () => {
  const w = world(NATIVE);
  w.cbChat(true);
  assert.equal(w.CB.chat, false, 'web chat panel is not drawn');
  assert.deepEqual(JSON.parse(JSON.stringify(w.calls)), [{ type: 'chat.open', payload: { conv: 'conv-pm' } }]);
  console.log('cbChat ->', JSON.stringify(w.calls));
});

test('shell with chat:"native": 对话 from a ticket (svOpen) sends chat.open for that conversation', () => {
  const w = world(NATIVE);
  w.svOpen('sv');
  w.svOpen('adv-x');
  assert.deepEqual(JSON.parse(JSON.stringify(w.calls)), [
    { type: 'chat.open', payload: { conv: 'conv-sv' } },
    { type: 'chat.open', payload: { conv: 'conv-ticket' } },
  ]);
  console.log('svOpen ->', JSON.stringify(w.calls));
});

test('shell with chat:"native": closing (cbChat(false)) still just clears the flag', () => {
  const w = world(NATIVE);
  w.cbChat(false);
  assert.deepEqual(w.calls, []);
});

test('chat.state: columnWidth gives width back, unread reaches the chat button; closed panel gives 0', () => {
  const w = world(NATIVE);
  w.natChatState({ open: true, conv: 'conv-pm', unread: 3, columnWidth: 380 });
  assert.equal(w.vars['--nat-chatw'], '380px');
  assert.ok(w.classes.has('natchatw'));
  assert.equal(w.painted.at(-1).unread, 3);
  w.natChatState({ open: true, conv: 'conv-pm', unread: 0, columnWidth: 0 });
  assert.equal(w.vars['--nat-chatw'], '0px');
  assert.ok(!w.classes.has('natchatw'));
  w.natChatState({ open: false, conv: null, unread: 2, columnWidth: 380 });
  assert.equal(w.vars['--nat-chatw'], '0px');
});

test('board.open opens the card', () => {
  const w = world(NATIVE);
  w.natBoardOpen({ card: 'T-364' });
  assert.deepEqual(w.opened, ['T-364']);
});

test('settings switch 对话用网页版 sends chat.mode.set {native}', () => {
  const w = world(NATIVE);
  const b = { v: 'false', getAttribute() { return this.v; }, setAttribute(_, x) { this.v = x; } };
  w.natChatModeToggle(b);           // off -> on = web
  assert.equal(b.v, 'true');
  w.natChatModeToggle(b);           // on -> off = native
  assert.equal(b.v, 'false');
  assert.deepEqual(JSON.parse(JSON.stringify(w.calls)), [
    { type: 'chat.mode.set', payload: { native: false } },
    { type: 'chat.mode.set', payload: { native: true } },
  ]);
  console.log('mode.set ->', JSON.stringify(w.calls));
});
