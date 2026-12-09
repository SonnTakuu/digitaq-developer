import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCollabFiles } from '../server/collab/files.mjs';
import { collabCore } from './fixtures/collab.mjs';

// T-136: a yesno item / choice option may carry a picture; a yesno answer may carry one note (text and / or recording) per item.
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 1, 2, 3, 4]);
const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x42, 0x82, 0x84, ...new TextEncoder().encode('webm'), 0, 0, 0, 0]);

function setup() {
  const core = collabCore();
  const dataDir = mkdtempSync(join(tmpdir(), 'digitaq-item-images-'));
  const files = createCollabFiles({ store: core.store, config: { dataDir }, inbox: null, chatStore: null });
  core.writer.project('nweb', { name: 'NWEB' }, true);
  const ticket = core.writer.ticket(null, { project: 'nweb', title: '逐项', result: 'x' }, true).ticket;
  const issue = (reply) => core.writer.card(null, { ticket: ticket.id, kind: 'plan', todo: '请逐项选', ifNot: '暂停', see: {}, try: { none: '无' }, reply }, true).card;
  const close = () => { core.close(); rmSync(dataDir, { recursive: true, force: true }); };
  return { core, files, issue, close };
}

test('items and options keep their picture; unknown files are refused; cards without pictures are unchanged', () => {
  const { core, files, issue, close } = setup();
  try {
    const a = files.put(png, 'image/png', 'a.png').fileId, b = files.put(png, 'image/png', 'b.png').fileId;
    const yn = issue({ mode: 'yesno', items: [{ q: '一', rec: true, image: a }, { q: '二', image: b }, { q: '三' }] });
    assert.deepEqual(yn.reply.items.map((i) => i.image), [a, b, undefined]);
    const ch = issue({ mode: 'choice', options: [{ key: 'A', title: 'A 版', image: a }, { key: 'B', title: 'B 版' }] });
    assert.deepEqual(ch.reply.options.map((o) => o.image), [a, undefined]);
    assert.throws(() => issue({ mode: 'yesno', items: [{ q: '坏', image: 'cf_nope' }] }), (e) => e.code === 'bad_field');
    assert.throws(() => issue({ mode: 'choice', options: [{ key: 'A', title: 'x', image: 7 }] }), (e) => e.code === 'bad_field');
    const old = issue({ mode: 'yesno', items: [{ q: '老卡' }] });
    assert.deepEqual(Object.keys(old.reply.items[0]).sort(), ['key', 'q', 'rec']);
  } finally { close(); }
});

test('the sweep keeps pictures used by an item or an option', () => {
  const { core, files, issue, close } = setup();
  try {
    const a = files.put(png, 'image/png', 'a.png').fileId, b = files.put(png, 'image/png', 'b.png').fileId, gone = files.put(png, 'image/png', 'c.png').fileId;
    issue({ mode: 'yesno', items: [{ q: '一', image: a }] });
    issue({ mode: 'choice', options: [{ key: 'A', title: 'A', image: b }] });
    core.db.prepare('UPDATE nweb_collab_file SET created_ms=?').run(core.now() - 8 * 86400_000);
    files.sweep();
    const left = core.db.prepare('SELECT id FROM nweb_collab_file').all().map((r) => r.id).sort();
    assert.deepEqual(left, [a, b].sort());
    assert.ok(!left.includes(gone));
  } finally { close(); }
});

test('a yesno answer carries a note per item: text and the original recording, handed to the PM by item', () => {
  const { core, files, issue, close } = setup();
  try {
    const card = issue({ mode: 'yesno', items: [{ key: '1', q: '一' }, { key: '2', q: '二' }, { key: '3', q: '三' }] });
    const voice = files.saveVoice(card.id, webm);
    const reply = (extra, n = 'reply-note-0001') => core.service.replyCard(card.id, { clientId: n, rev: card.rev, ok: true, picks: { 1: true, 2: false, 3: true }, ...extra });
    assert.throws(() => files.saveVoice(card.id, new Uint8Array(20)), (e) => e.code === 'bad_field');
    assert.throws(() => reply({ notes: { 9: { text: 'x' } } }), (e) => e.code === 'bad_field');
    assert.throws(() => reply({ notes: { 1: { voice: 'cf_nope' } } }), (e) => e.code === 'bad_field');
    assert.throws(() => reply({ notes: { 1: { text: 'x'.repeat(601) } } }), (e) => e.code === 'bad_field');
    const done = reply({ notes: { 2: { text: '  这项不要，因为太花  ' }, 3: { text: '可以', voice }, 1: { text: '  ' } } });
    assert.deepEqual(done.card.answer.picks, { 1: true, 2: false, 3: true });
    assert.deepEqual(Object.keys(done.card.answer.notes), ['2', '3']);
    assert.equal(done.card.answer.notes[2].text, '这项不要，因为太花');
    assert.equal(done.card.answer.notes[3].voice.id, voice);
    assert.equal(done.card.answer.notes[3].voice.n, 0);
    const item = core.db.prepare("SELECT payload FROM nweb_collab_inbox WHERE kind='card_reply'").get();
    const p = JSON.parse(item.payload).reply;
    assert.deepEqual(p.picks, { 1: true, 2: false, 3: true });
    assert.equal(p.notes[2].text, '这项不要，因为太花');
    assert.equal(p.notes[3].voice.id, voice);
  } finally { close(); }
});

test('notes are only for yesno answers; an answer without notes is unchanged', () => {
  const { core, issue, close } = setup();
  try {
    const ch = issue({ mode: 'choice', options: [{ key: 'A', title: 'A' }] });
    assert.throws(() => core.service.replyCard(ch.id, { clientId: 'reply-choice-0001', rev: ch.rev, ok: true, choice: 'A', notes: { A: { text: 'x' } } }), (e) => e.code === 'bad_field');
    const yn = issue({ mode: 'yesno', items: [{ key: '1', q: '一' }] });
    const done = core.service.replyCard(yn.id, { clientId: 'reply-plain-0001', rev: yn.rev, ok: true, picks: { 1: false } });
    assert.equal('notes' in done.card.answer, false);
  } finally { close(); }
});

test('sent back for changes, a yesno reply keeps its per-item answers and notes (ok/picks meaning unchanged)', () => {
  const { core, files, issue, close } = setup();
  try {
    const card = issue({ mode: 'yesno', items: [{ key: '1', q: '一' }, { key: '2', q: '二' }] });
    const voice = files.saveVoice(card.id, webm);
    assert.throws(() => core.service.replyCard(card.id, { clientId: 'reply-fix-0000', rev: card.rev, ok: false, text: '改', picks: { 1: true } }), (e) => e.code === 'bad_field');
    const done = core.service.replyCard(card.id, { clientId: 'reply-fix-0001', rev: card.rev, ok: false, text: '1 是；2 否', picks: { 1: true, 2: false }, notes: { 2: { text: '字太小', voice } } });
    assert.equal(done.card.answer.ok, false);
    assert.deepEqual(done.card.answer.picks, { 1: true, 2: false });
    assert.equal(done.card.answer.notes[2].voice.id, voice);
    const p = JSON.parse(core.db.prepare("SELECT payload FROM nweb_collab_inbox WHERE kind='card_reply'").get().payload).reply;
    assert.equal(p.ok, false);
    assert.equal(p.notes[2].text, '字太小');
  } finally { close(); }
});
