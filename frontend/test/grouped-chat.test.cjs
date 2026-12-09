const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const src = require('./tpl-source.cjs')();

test('text and icon avatars share a foreground that meets 4.5:1 for every conversation color', () => {
  const palette = src.match(/SESC=(\{[^}]+\}),SESK=/)[1];
  const glyph = '<svg stroke="currentColor"></svg>';
  const c = vm.createContext({ SIC: { star: glyph }, imesc: x => x });
  vm.runInContext('var SESC=' + palette + ';\n' +
    src.slice(src.indexOf('function sesCol('), src.indexOf('function imav(')), c);
  const luma = hex => [0.2126, 0.7152, 0.0722].reduce((l, w, i) => {
    const x = parseInt(hex.slice(i * 2, i * 2 + 2), 16) / 255;
    return l + w * (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
  }, 0);
  const colors = markup => markup.match(/style="background:#([0-9a-f]{6})(?:;color:#([0-9a-f]+))?"/).slice(1);
  assert.equal(Object.keys(c.SESC).length, 8);
  for (const color of Object.keys(c.SESC)) {
    const text = c.sesAv({ title: 'PM', icon: { color } });
    const icon = c.sesAv({ title: 'PM', icon: { color, name: 'star' } });
    assert.match(text, />PM<\/i>$/);
    assert.ok(icon.includes(glyph), color);
    const [bg, fg] = colors(text);
    assert.deepEqual(colors(icon), [bg, fg], color);
    assert.equal(fg, color === 'indigo' ? 'fff' : '000', color);
    const [dark, light] = [luma(bg), luma(fg.replace(/./g, x => x + x))].sort((a,b) => a-b);
    assert.ok((light + 0.05) / (dark + 0.05) >= 4.5, color);
  }
});

test('one card send queues both images, the video, the file and text together', () => {
  const sent = [];
  const key = 'w:conv:T-001';
  const entries = ['image', 'image', 'video', 'file'].map((kind, i) => ({
    kind: kind === 'video' ? 'file' : kind, video: kind === 'video',
    fid: 'file-' + i, k: 'conv', url: 'blob:' + i, f: { name: kind, size: 100, type: kind + '/sample' },
  }));
  const ref = { kind: 'card', id: 'C-001', label: 'fix' };
  const c = { BA: { T: { [key]: entries } }, CB: { det: 'T-001' }, CH: { cur: 'advisor' }, DQD: {}, imc: () => ({ id: 'conv' }),
    baCur: () => key, baText: () => '说明', baSetText() {}, baPaint() {}, cbSyBtn() {},
    cbMessageRef: () => ref, cfOn: () => true, cbDraft: () => ({}), dqdWKey: () => key, dqdPut() {},
    imsend: (k, b) => sent.push([k, b]), baTok: () => 'token', toast() {}, t: x => x, pjPmName: () => 'PM',
  };
  vm.createContext(c);
  vm.runInContext(src.slice(src.indexOf('function baDo('), src.indexOf('function baSendRecorded(')), c);
  c.baDo('cbsy', key, '说明', 'T-001', ref);
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], 'conv');
  assert.equal(sent[0][1].text, '说明');
  assert.deepEqual(sent[0][1]._cr, ref);
  assert.deepEqual(Array.from(sent[0][1].fileIds), entries.map(a => a.fid));
});

test('one recording upload adds its ID to the photo group, then sends exactly one message', async () => {
  const sent = [];
  const c = { imc: () => ({ id: 'conv' }), imupprog() {}, API: { chat: {
    upload: (id, file, kind) => {
      assert.equal(id, 'conv');
      assert.equal(kind, 'voice');
      return { p: Promise.resolve({ file: { id: 'voice-id' } }) };
    },
    send: (id, body) => { sent.push(body); return Promise.resolve({ message: { id: 'one' } }); },
  } } };
  vm.createContext(c);
  vm.runInContext(src.slice(src.indexOf('function imdeliver('), src.indexOf('function imupprog(')), c);
  await c.imdeliver({ _k: 'conv', _file: { name: 'recording.webm' }, kind: 'voice', clientId: 'stable-send-id',
    _b: { kind: 'voice', text: '录音说明', fileIds: ['image-id'], voice: { durationMs: 1800 } } });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].text, '录音说明');
  assert.deepEqual(sent[0].fileIds, ['image-id', 'voice-id']);
  assert.equal(sent[0].fileId, undefined);
});
