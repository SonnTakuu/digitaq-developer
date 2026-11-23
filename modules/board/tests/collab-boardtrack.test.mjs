// BT1: asks, close gates, inbox receipts, and server-side unread state.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCollabLines } from '../server/collab/lines.mjs';
import { createInbox } from '../server/collab/inbox.mjs';
import { COLLAB_MIGRATION, COLLAB_MIGRATION_2 } from '../server/collab/schema.mjs';
import { openCollabDb, collabCore } from './fixtures/collab.mjs';

test('asks can be added and settled, while invalid state changes are refused', () => {
  const core = collabCore();
  try {
    core.writer.project('nweb', { name: 'NWEB' }, true);
    const ticket = core.writer.ticket(null, { project: 'nweb', title: '两件事', asks: ['照片能编辑', '视频也能'] }, true).ticket;
    assert.deepEqual(ticket.asks.map((ask) => [ask.n, ask.text, ask.state, ask.note]), [[1, '照片能编辑', 'open', null], [2, '视频也能', 'open', null]]);
    assert.equal(ticket.result, null);
    let updated = core.writer.ticket(ticket.id, { askAdd: ['顺便修闪烁'], askMark: [{ n: 1, state: 'done', note: '已上 Proto' }] }).ticket;
    assert.deepEqual(updated.asks.map((ask) => [ask.n, ask.state]), [[1, 'done'], [2, 'open'], [3, 'open']]);
    assert.ok(updated.asks[0].at);
    updated = core.writer.ticket(ticket.id, { askMark: [{ n: 2, state: 'dropped', note: '并入另一项' }, { n: 1, state: 'dropped', note: '改主意了' }] }).ticket;
    assert.deepEqual(updated.asks.map((ask) => [ask.n, ask.state, ask.note]), [[1, 'dropped', '改主意了'], [2, 'dropped', '并入另一项'], [3, 'open', null]]);
    for (const bad of [
      { askMark: [{ n: 1, state: 'done' }] },
      { askMark: [{ n: 9, state: 'done', note: 'x' }] },
      { askMark: [{ n: 1, state: 'finished', note: 'x' }] },
      { askAdd: ['字'.repeat(201)] },
      { result: '   ' },
      { result: null },
      { askMark: [{ n: 3, state: 'open' }] },
    ]) {
      assert.throws(() => core.writer.ticket(ticket.id, bad), (error) => error.code === 'bad_field');
    }
    const old = core.writer.ticket(null, { project: 'nweb', title: '老样子' }, true).ticket;
    assert.deepEqual(old.asks, []);
  } finally {
    core.close();
  }
});

test('close requires a result and settled asks for direct close and close cards', () => {
  const core = collabCore();
  try {
    core.writer.project('nweb', { name: 'NWEB' }, true);
    const ticket = core.writer.ticket(null, { project: 'nweb', title: '结单闸门', asks: ['一', '二'] }, true).ticket;
    assert.throws(() => core.writer.step(ticket.id, { close: true }), (error) => error.code === 'close_incomplete' && error.extra.needResult === true);
    assert.throws(() => core.writer.card(null, { ticket: ticket.id, kind: 'close', todo: '结单', ifNot: '不结', try: { none: '不用试' } }, true), (error) => error.code === 'close_incomplete');
    core.writer.ticket(ticket.id, { result: '照片编辑上了 Proto', askMark: [{ n: 1, state: 'done', note: '好了' }] });
    assert.throws(() => core.writer.step(ticket.id, { close: true }), (error) => error.code === 'close_incomplete' && error.extra.needResult === false && error.extra.openAsks.length === 1);
    core.writer.ticket(ticket.id, { askMark: [{ n: 2, state: 'dropped', note: '他说不要了' }] });
    const card = core.writer.card(null, { ticket: ticket.id, kind: 'close', todo: '结单', ifNot: '不结', try: { none: '不用试' } }, true).card;
    const answered = core.service.replyCard(card.id, { clientId: 'close-boardtrack', rev: card.rev, ok: true });
    assert.equal(answered.ticket.state, 'done');
    assert.equal(answered.ticket.result, '照片编辑上了 Proto');
  } finally {
    core.close();
  }
});

test('inbox ack requires a valid destination and exposes the result in the line receipt', () => {
  const core = collabCore();
  const inbox = createInbox({ store: core.store, config: { collab: { ownerId: 1 } } });
  try {
    core.writer.project('nweb', { name: 'NWEB' }, true);
    const first = core.writer.ticket(null, { project: 'nweb', title: '照片编辑' }, true).ticket;
    const second = core.writer.ticket(null, { project: 'nweb', title: '视频编辑' }, true).ticket;
    const lines = createCollabLines({ store: core.store, config: { collab: { intake: 'inbox' } } });
    const line = lines.created({ msgUid: 'owner-say-1', convUid: 'conv', ctx: { kind: 'project', id: 'nweb' }, project: 'nweb', text: '拆成两张' });
    const item = inbox.get(line.inboxSeq).item;
    assert.throws(() => inbox.ack({ seqs: [item.seq] }), (error) => error.code === 'bad_field');
    assert.throws(() => inbox.ack({ seqs: [item.seq], result: { tickets: ['T-999'] } }), (error) => error.code === 'bad_field');
    const result = inbox.ack({ seqs: [item.seq], result: { tickets: [first.id, second.id, first.id], note: '拆成两张' } });
    assert.deepEqual(result.acked, [item.seq]);
    assert.equal(inbox.get(item.seq).item.result.note, '拆成两张');
    assert.deepEqual(inbox.get(item.seq).item.result.tickets, [first.id, second.id]);
  } finally {
    inbox.stop();
    core.close();
  }
});

test('v60 migration adds asks and result and records upgrade read markers', () => {
  const db = openCollabDb({ upgrade: false });
  try {
    db.prepare(`INSERT INTO nweb_collab_ticket (id,num,project_id,type,flow,title,said,understanding,added,state,depends,reach,lanes,rev,created_ms,updated_ms)
      VALUES ('T-001',1,'nweb','feature','full','old','[]','','[]','run','[]','{}','[]',1,1,1)`).run();
    const before = Date.now();
    for (const statement of COLLAB_MIGRATION_2.statements) db.exec(statement);
    const row = db.prepare('SELECT asks, result FROM nweb_collab_ticket').get();
    assert.equal(row.asks, '[]');
    assert.equal(row.result, null);
    const readMark = Number(JSON.parse(db.prepare("SELECT value FROM nweb_collab_state WHERE key='read:T-001'").get().value));
    assert.ok(readMark >= Math.floor(before / 1000) * 1000);
    const shownFrom = Number(JSON.parse(db.prepare("SELECT value FROM nweb_collab_state WHERE key='resultsShownFrom'").get().value));
    assert.ok(shownFrom >= Math.floor(before / 1000) * 1000 && shownFrom <= Date.now());
  } finally {
    db.close();
  }
});

test('export and import preserve settled asks and the result sentence', () => {
  const source = collabCore();
  try {
    source.writer.project('nweb', { name: 'NWEB' }, true);
    const ticket = source.writer.ticket(null, { project: 'nweb', title: '搬家', asks: ['一', '二', '三'] }, true).ticket;
    source.writer.ticket(ticket.id, { result: '好了', askMark: [{ n: 1, state: 'done', note: '做了' }, { n: 3, state: 'dropped', note: '不要了' }] });
    const data = source.transfer.exportData();
    const target = collabCore();
    try {
      assert.equal(target.transfer.importData(data).ok, true);
      const restored = target.service.ticketView(data.tickets[0].id);
      assert.deepEqual(restored.asks.map((ask) => [ask.n, ask.text, ask.state, ask.note]), [[1, '一', 'done', '做了'], [2, '二', 'open', null], [3, '三', 'dropped', '不要了']]);
      assert.equal(restored.result, '好了');
    } finally {
      target.close();
    }
  } finally {
    source.close();
  }
});

