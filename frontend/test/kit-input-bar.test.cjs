const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

// 素材库组件不在本仓库：按 KIT_PIN 取到 frontend/.kit（已取过就跳过）
execFileSync('python3', [path.join(__dirname, '../kit_fetch.py')]);

function kit() {
  const ctx = { t: x => x, IC: { plus: '+', wave: '~', up: '^' } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../.kit/input-bar.js'), 'utf8'), ctx);
  return ctx;
}

test('voice release: a tap under 1000ms stays recording, a longer hold sends', () => {
  const { kitVoiceRelease } = kit();
  assert.equal(kitVoiceRelease('pointerup', 999, .999), 'lock');
  assert.equal(kitVoiceRelease('pointerup', 1000, .5), 'send');
  assert.equal(kitVoiceRelease('pointerup', 1000, .499), 'short');
});

function liveVoice() {
  let now = 0;
  const ctx = Object.assign(kit(), {
    CH: { rec: null, hold: true, mic: 'ok' }, API: { live: false }, window: {},
    document: { addEventListener() {} }, addEventListener() {},
    setTimeout() {}, clearTimeout() {}, cancelAnimationFrame() {}, requestAnimationFrame() {},
    performance: { now: () => now }, imDraw() {}, $: () => null,
    imPaintIn() {}, imrel() {}, toast: x => notices.push(x),
  });
  const notices = [], sends = [];
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../.kit/voice-live.js'), 'utf8'), ctx);
  ctx.vlSay = () => {};
  ctx.imlvPaint = () => {};
  ctx.baSendRecorded = () => false;
  ctx.imrecSend = () => { sends.push('chat'); ctx.CH.rec = null; };
  ctx.cbRecSend = () => { sends.push('cb'); ctx.CH.rec = null; };
  ctx.dcwav = () => 'demo';
  ctx.VL.h = { pid: 1, t0: 0, src: 'chat' };
  return { ctx, notices, sends, lift(ms, type = 'pointerup') {
    now = ms;
    ctx.vlEnd({ pointerId: 1, type });
  } };
}

for (const ms of [100, 600, 999]) {
  test(`${ms}ms release keeps the same recording running hands-free`, () => {
    const { ctx, lift, notices, sends } = liveVoice();
    const recording = ctx.CH.rec = { ph: 'hold', on: true, t0: 0, acc: 0, lv: [] };
    lift(ms);
    assert.equal(ctx.CH.rec, recording);
    assert.equal(recording.ph, 'app');
    assert.equal(recording.on, true);
    assert.deepEqual(notices, []);
    assert.deepEqual(sends, []);
  });
}

for (const [ms, src] of [[1000, 'chat'], [1100, 'chat'], [3000, 'cb']]) {
  test(`${ms}ms hold sends once through ${src}`, () => {
    const { ctx, lift, sends } = liveVoice();
    ctx.VL.h.src = src;
    ctx.CH.rec = { ph: 'hold', on: true, t0: 0, acc: 0 };
    lift(ms);
    lift(ms);
    assert.deepEqual(sends, [src]);
  });
}

test('release during permission prompt starts locked when permission arrives', () => {
  const { ctx, lift, notices, sends } = liveVoice();
  ctx.CH.mic = 'asking';
  lift(100);
  assert.equal(ctx.CH.rec, null);
  ctx.CH.mic = 'sim'; // use the built-in demo recorder instead of a microphone
  ctx.vlGranted();
  assert.equal(ctx.CH.rec.ph, 'app');
  assert.equal(ctx.CH.rec.on, true);
  assert.deepEqual(notices, []);
  assert.deepEqual(sends, []);
});

test('release while recorder is opening locks the pending recording', () => {
  const { ctx, lift, notices, sends } = liveVoice();
  const recording = ctx.CH.rec = { ph: 'hold', pend: true, on: false, acc: 0, lv: [] };
  lift(100);
  assert.equal(recording.ph, 'app');
  ctx.imrecGo(recording); // recorder opened
  assert.equal(ctx.CH.rec, recording);
  assert.equal(recording.on, true);
  assert.deepEqual(notices, []);
  assert.deepEqual(sends, []);
});

test('pointercancel preserves short discard and long lock without sending', () => {
  for (const [ms, ph] of [[100, undefined], [800, 'app']]) {
    const { ctx, lift, notices, sends } = liveVoice();
    ctx.CH.rec = { ph: 'hold', on: true, t0: 0, acc: 0, lv: [] };
    lift(ms, 'pointercancel');
    assert.equal(ctx.CH.rec?.ph, ph);
    assert.deepEqual(notices, ph ? [] : ['chat.rec.tooShort']);
    assert.deepEqual(sends, []);
  }
});

test('demo markup shares production composer without global IDs or unescaped placeholder', () => {
  const { kitInputBar } = kit();
  const chat = kitInputBar({ placeholder: '说点什么' });
  const demo = kitInputBar({ demo: true, placeholder: '\"<>&' });
  assert.match(chat, /id="imgo"/);
  assert.match(demo, /data-im-part="imgo"/);
  assert.match(demo, /placeholder="&quot;&lt;&gt;&amp;"/);
  assert.doesNotMatch(demo, /\sid=/);
  for (const html of [chat, demo]) assert.match(html, /glass cap imbox/);
});

test('a tap on an already-locked-looking recorder repaints nothing and keeps recording', () => {
  const { ctx, lift, notices, sends } = liveVoice();
  let paints = 0; ctx.imPaintIn = () => { paints++; };
  const rec = ctx.CH.rec = { ph: 'app', on: true, t0: 0, acc: 0, lv: [] };
  lift(100);
  assert.equal(ctx.CH.rec, rec); assert.equal(rec.ph, 'app'); assert.equal(rec.lk, 1); assert.equal(ctx.CH.hold, false);
  assert.equal(paints, 0); assert.deepEqual(notices, []); assert.deepEqual(sends, []);
});

test('imrecStart shows the locked recorder until the long-press threshold has passed', () => {
  const { ctx } = liveVoice();
  ctx.CH.mic = 'sim'; ctx.VL.h = { pid: 1, t0: 0, lg: false }; ctx.imrecStart('hold');
  assert.equal(ctx.CH.rec.ph, 'app');
  const b = liveVoice(); b.ctx.CH.mic = 'sim'; b.ctx.VL.h = { pid: 1, t0: 0, lg: true }; b.ctx.imrecStart('hold');
  assert.equal(b.ctx.CH.rec.ph, 'hold');
});
