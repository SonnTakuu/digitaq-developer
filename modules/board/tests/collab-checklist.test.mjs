import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collabCore } from './fixtures/collab.mjs';
import { checklistOf } from '../server/collab/checklist.mjs';

// T-144: tick boxes on a card. Ticks are the Owner's own marks: they never answer the card; the PM reads them with his words.
function setup(extra = {}) {
  const core = collabCore({ now: 1000 });
  core.writer.project('nweb', { name: 'NWEB' }, true);
  const id = core.writer.ticket(null, { project: 'nweb', title: '测试', result: '完成' }, true).ticket.id;
  const steps = [1, 2, 3, 4, 5].map(n => ({ do: `步骤${n}`, expect: `看到${n}`, noShot: '测试卡' }));
  const card = core.writer.card(null, { ticket: id, kind: 'proto', todo: '验一下', ifNot: '告诉我', try: { steps }, reply: { mode: 'pass' }, ...extra }, true).card;
  const check = (item, checked) => core.service.checkCard(card.id, { item, checked });
  const inbox = () => core.db.prepare('SELECT kind,payload FROM nweb_collab_inbox ORDER BY seq').all().map(r => ({ kind: r.kind, payload: JSON.parse(r.payload) }));
  return { ...core, id, card, check, inbox };
}

test('checklist numbers the task lines and steps in the order they appear on the card', () => {
  const list = checklistOf({ todo: '先看\n- [ ] 甲\n- [x] 乙', try: { steps: [{ do: 'A', expect: 'B' }] }, see: { text: '* [ ] 丙' }, more: [['标题', '- [ ] 丁\n普通行']] });
  assert.deepEqual(list.map(i => [i.n, i.id, i.text]), [[1, 'todo:0', '甲'], [2, 'todo:1', '乙'], [3, 'see:0', '丙'], [4, 'step:0', 'A → B'], [5, 'more0:0', '丁']]);
  assert.deepEqual(checklistOf({ try: { none: '无' } }), []);
});

test('ticking is stored on the server, shows in the card view, and does not change rev or answer the card', () => {
  const t = setup();
  try {
    assert.equal(t.service.cardView(t.service.row('card', t.card.id)).checklist.length, 5);
    for (const i of ['step:0', 'step:2', 'step:4']) t.check(i, true);
    t.check('step:2', false);
    const view = t.service.cardView(t.service.row('card', t.card.id));
    assert.deepEqual(view.checklist.filter(i => i.checked).map(i => i.n), [1, 5]);
    assert.equal(view.rev, t.card.rev);
    assert.equal(view.state, 'pending');
    // survives a restart: only the database holds it
    assert.deepEqual(t.service.list('cards', { ticket: t.id }, true).cards[0].checklist.filter(i => i.checked).map(i => i.n), [1, 5]);
    assert.throws(() => t.check('step:9', true), e => e.code === 'bad_field');
    assert.throws(() => t.check('step:1', 'yes'), e => e.code === 'bad_field');
  } finally { t.close(); }
});

test('Owner reply (hold) carries which steps were ticked and which were not', () => {
  const t = setup();
  try {
    for (const i of ['step:0', 'step:1', 'step:2']) t.check(i, true);
    t.service.holdCard(t.card.id, { clientId: 'hold-12345678', rev: t.card.rev, text: '没勾的有问题', input: 'text', msgUid: 'm1' });
    const hold = t.inbox().at(-1);
    assert.equal(hold.kind, 'card_hold');
    const c = hold.payload.hold.checklist;
    assert.equal(c.total, 5);
    assert.deepEqual(c.checked.map(i => i.n), [1, 2, 3]);
    assert.deepEqual(c.unchecked.map(i => [i.n, i.text]), [[4, '步骤4 → 看到4'], [5, '步骤5 → 看到5']]);
    // a held card is read-only
    assert.throws(() => t.check('step:3', true), e => e.code === 'card_held');
  } finally { t.close(); }
});

test('a pass answer carries the snapshot and an answered card is read-only; all ticked does not answer', () => {
  const t = setup();
  try {
    for (let i = 0; i < 5; i++) t.check(`step:${i}`, true);
    assert.equal(t.service.cardView(t.service.row('card', t.card.id)).state, 'pending');
    t.service.replyCard(t.card.id, { clientId: 'reply-12345678', rev: t.card.rev, ok: true });
    assert.equal(t.inbox().at(-1).payload.reply.checklist.unchecked.length, 0);
    assert.throws(() => t.check('step:0', false), e => e.code === 'card_not_pending');
    assert.equal(t.service.cardView(t.service.row('card', t.card.id)).checklist.filter(i => i.checked).length, 5);
  } finally { t.close(); }
});

test('a tick is dropped when the card step is rewritten', () => {
  const t = setup();
  try {
    t.check('step:0', true);
    t.db.prepare('UPDATE nweb_collab_card SET body=? WHERE id=?').run(JSON.stringify({ ...JSON.parse(t.db.prepare('SELECT body FROM nweb_collab_card WHERE id=?').get(t.card.id).body), try: { steps: [{ do: '改过了', expect: 'x' }] } }), t.card.id);
    assert.equal(t.service.cardView(t.service.row('card', t.card.id)).checklist[0].checked, false);
  } finally { t.close(); }
});

test('cards without steps or task lines have no checklist and refuse a tick', () => {
  const t = setup({ try: { none: '不用试' } });
  try {
    assert.equal(t.service.cardView(t.service.row('card', t.card.id)).checklist, undefined);
    assert.throws(() => t.check('step:0', true), e => e.code === 'bad_field');
  } finally { t.close(); }
});
