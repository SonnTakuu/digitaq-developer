import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collabCore } from './fixtures/collab.mjs';

// T-103: an Owner message on a pending card holds it (temporary send-back); only the PM finalizes.
function setup(kind = 'plan', reply = { mode: 'pass' }) {
  const core = collabCore({ now: 1000 });
  core.writer.project('nweb', { name: 'NWEB' }, true);
  const id = core.writer.ticket(null, { project: 'nweb', title: '测试', result: '完成' }, true).ticket.id;
  const card = core.writer.card(null, { ticket: id, kind, todo: '确认', ifNot: '暂停', try: { none: '不用试' }, reply }, true).card;
  const hold = (extra = {}) => core.service.holdCard(card.id, { clientId: 'hold-12345678', rev: card.rev, text: '先等等，我再想想', input: 'text', msgUid: 'm1', ...extra });
  const inbox = () => core.db.prepare('SELECT kind,payload FROM nweb_collab_inbox ORDER BY seq').all().map(r => ({ kind: r.kind, payload: JSON.parse(r.payload) }));
  return { ...core, id, card, hold, inbox };
}

test('Owner message holds the card: kept with options and words, Owner no longer waited on, PM notified', () => {
  const t = setup('proto', { mode: 'choice', options: [{ key: 'A', title: 'A', rec: true }, { key: 'B', title: 'B' }] });
  try {
    const before = t.service.ticketView(t.id);
    const held = t.hold();
    assert.equal(held.card.state, 'held');
    assert.equal(held.card.hold.text, '先等等，我再想想');
    assert.equal(held.card.hold.items.length, 1);
    assert.deepEqual(held.card.reply.options.map(o => o.key), ['A', 'B']);
    const ticket = t.service.ticketView(t.id);
    assert.equal(ticket.step, before.step);
    assert.deepEqual(ticket.pendingCards, []);
    assert.deepEqual(ticket.heldCards, [t.card.id]);
    assert.equal(ticket.waitingOn.who, 'pm');
    assert.notEqual(ticket.column, 'wait');
    assert.equal(t.service.board({}, true).counts.cards, 0);
    assert.ok(t.service.board({}, true).cards.some(c => c.id === t.card.id && c.state === 'held'));
    const items = t.inbox();
    assert.equal(items.at(-1).kind, 'card_hold');
    assert.equal(items.at(-1).payload.hold.text, '先等等，我再想想');
    // replay is idempotent; a second message is appended, not a second hold
    assert.deepEqual(t.hold().card, held.card);
    const more = t.service.holdCard(t.card.id, { clientId: 'hold-87654321', rev: t.card.rev, text: '补一句', input: 'voice', msgUid: 'm2' });
    assert.deepEqual(more.card.hold.items.map(i => i.text), ['先等等，我再想想', '补一句']);
    assert.equal(more.card.hold.text, '先等等，我再想想');
  } finally { t.close(); }
});

test('Owner cannot answer a held card', () => {
  const t = setup();
  try {
    t.hold();
    assert.throws(() => t.service.replyCard(t.card.id, { clientId: 'reply-12345678', rev: t.card.rev, ok: true }), e => e.status === 409 && e.code === 'card_held');
  } finally { t.close(); }
});

test('PM finalize as pass equals an original pass, marked pm_final with the original words', () => {
  const direct = setup();
  const held = setup();
  try {
    const original = direct.service.replyCard(direct.card.id, { clientId: 'reply-12345678', rev: direct.card.rev, ok: true });
    held.hold();
    const done = held.service.finalizeCard(held.card.id, { opId: 'final-12345678', decision: 'pass' });
    assert.equal(done.card.state, 'answered');
    assert.equal(done.card.answer.ok, true);
    assert.equal(done.card.answer.source, 'pm_final');
    assert.equal(done.card.answer.heldText, '先等等，我再想想');
    assert.equal(original.card.answer.source, 'owner');
    assert.equal(done.ticket.step, original.ticket.step);
    assert.equal(done.ticket.column, original.ticket.column);
    assert.equal(done.ticket.waitingOn.who, original.ticket.waitingOn.who);
    const reply = held.inbox().at(-1);
    assert.equal(reply.kind, 'card_reply');
    assert.equal(reply.payload.reply.ok, true);
    assert.equal(reply.payload.reply.source, 'pm_final');
    assert.deepEqual(held.service.ticketView(held.id).heldCards, []);
    assert.equal(held.db.prepare("SELECT actor FROM nweb_collab_event WHERE action='card_finalized'").get().actor, 'pm');
  } finally { direct.close(); held.close(); }
});

test('PM finalize as rework follows the reject path; reopen returns the card to the Owner', () => {
  const rework = setup();
  const reopen = setup();
  try {
    rework.hold();
    const done = rework.service.finalizeCard(rework.card.id, { opId: 'final-12345678', decision: 'rework' });
    assert.equal(done.card.answer.ok, false);
    assert.equal(done.card.answer.text, '先等等，我再想想');
    assert.equal(done.card.answer.source, 'pm_final');
    assert.equal(done.ticket.step, 'research');
    reopen.hold();
    const back = reopen.service.finalizeCard(reopen.card.id, { opId: 'final-87654321', decision: 'reopen' });
    assert.equal(back.card.state, 'pending');
    assert.equal(reopen.service.ticketView(reopen.id).waitingOn.who, 'owner');
    assert.deepEqual(reopen.service.ticketView(reopen.id).pendingCards, [reopen.card.id]);
  } finally { rework.close(); reopen.close(); }
});

test('finalize needs a held card and a known decision; pass on yesno/choice follows the same answer checks', () => {
  const t = setup();
  const yn = setup('plan', { mode: 'yesno', items: [{ key: '1', q: '第一期', rec: true }] });
  try {
    assert.throws(() => t.service.finalizeCard(t.card.id, { opId: 'final-12345678', decision: 'pass' }), e => e.status === 409 && e.code === 'card_not_held');
    t.hold();
    assert.throws(() => t.service.finalizeCard(t.card.id, { opId: 'final-12345678', decision: 'maybe' }), e => e.status === 400);
    yn.hold();
    assert.equal(yn.service.finalizeCard(yn.card.id, { opId: 'final-12345678', decision: 'pass', picks: { 1: true } }).card.answer.summary, '1 是');
  } finally { t.close(); yn.close(); }
});

test('held cards are withdrawn with the ticket close, and replaced by a newer card', () => {
  const t = setup();
  try {
    t.hold();
    const next = t.writer.card(null, { ticket: t.id, kind: 'plan', todo: '新的', ifNot: '暂停', try: { none: '不用试' }, advance: false }, true).card;
    assert.equal(t.service.cardView(t.service.row('card', t.card.id)).state, 'withdrawn');
    assert.equal(next.state, 'pending');
    const u = setup();
    try {
      u.hold();
      u.writer.step(u.id, { close: true });
      assert.equal(u.service.cardView(u.service.row('card', u.card.id)).state, 'withdrawn');
    } finally { u.close(); }
  } finally { t.close(); }
});

test('selected label persists on the hold, shows in card view, defaults to fix, rejects unknown', () => {
  const t = setup(); const d = setup(); const u = setup();
  try {
    assert.equal(t.hold({ label: 'lack' }).card.hold.label, 'lack');
    assert.equal(t.service.cardView(t.service.row('card', t.card.id)).hold.label, 'lack');
    assert.equal(d.hold().card.hold.label, 'fix');
    assert.throws(() => u.hold({ label: 'bogus' }), e => e.status === 400);
    const done = t.service.finalizeCard(t.card.id, { opId: 'final-12345678', decision: 'rework' });
    assert.equal(done.card.answer.label, 'lack');
  } finally { t.close(); d.close(); u.close(); }
});

test('settle maps ok to pass/rework; PM-recorded answers keep the original words', () => {
  const a = setup(); const b = setup();
  try {
    a.hold(); b.hold();
    const pass = a.service.settleCard(a.card.id, { opId: 'settle-12345678', ok: true });
    assert.equal(pass.card.answer.ok, true);
    assert.equal(pass.card.answer.via, 'pm');
    assert.equal(pass.card.answer.quote, '先等等，我再想想');
    const rw = b.service.settleCard(b.card.id, { opId: 'settle-12345678', ok: false });
    assert.equal(rw.card.answer.ok, false);
    assert.equal(rw.card.answer.text, '先等等，我再想想');
    assert.throws(() => b.service.settleCard(b.card.id, { opId: 'settle-87654321', ok: 'yes' }), e => e.status === 400);
  } finally { a.close(); b.close(); }
});

test('settle decision=reopen sends the held card back to the Owner; not-held and mixed bodies are refused', () => {
  const a = setup(); const b = setup();
  try {
    assert.throws(() => a.service.settleCard(a.card.id, { opId: 'settle-12345678', decision: 'reopen' }), e => e.status === 409 && /没有被暂时退回/.test(e.message));
    assert.equal(a.service.cardView(a.service.row('card', a.card.id)).state, 'pending');
    a.hold(); b.hold();
    assert.throws(() => b.service.settleCard(b.card.id, { opId: 'settle-12345678', decision: 'reopen', ok: true }), e => e.status === 400);
    assert.throws(() => b.service.settleCard(b.card.id, { opId: 'settle-12345678', decision: 'pass' }), e => e.status === 400);
    const r = a.service.settleCard(a.card.id, { opId: 'settle-12345678', decision: 'reopen' });
    assert.equal(r.card.state, 'pending');
    assert.equal(r.ticket.waiting?.who ?? r.ticket.waitingOn?.who, 'owner');
    assert.equal(r.card.answer ?? null, null);
  } finally { a.close(); b.close(); }
});

test('pass never substitutes the recommended value for the Owner selection', () => {
  const c = setup('proto', { mode: 'choice', options: [{ key: 'A', title: 'A', rec: true }, { key: 'B', title: 'B' }] });
  const y = setup('plan', { mode: 'yesno', items: [{ key: '1', q: 'q', rec: true }] });
  try {
    c.hold(); y.hold();
    assert.throws(() => c.service.settleCard(c.card.id, { opId: 'settle-12345678', ok: true }), e => e.status === 400);
    assert.throws(() => y.service.settleCard(y.card.id, { opId: 'settle-12345678', ok: true }), e => e.status === 400);
    assert.equal(c.service.cardView(c.service.row('card', c.card.id)).state, 'held');
    assert.equal(c.service.settleCard(c.card.id, { opId: 'settle-87654321', ok: true, choice: 'B' }).card.answer.choice, 'B');
    const yes = y.service.settleCard(y.card.id, { opId: 'settle-87654321', ok: true, picks: { 1: false } });
    assert.equal(yes.card.state, 'answered');
    assert.deepEqual(yes.card.answer.picks, { 1: false });
    assert.equal(yes.card.answer.via, 'pm');
  } finally { c.close(); y.close(); }
});

test('voice transcript replaces the placeholder in the hold and keeps the voice message link', () => {
  const t = setup();
  try {
    t.hold({ text: '［语音］', input: 'voice', msgUid: 'v1' });
    t.service.updateHoldText('v1', '改一下标题');
    const hold = t.service.cardView(t.service.row('card', t.card.id)).hold;
    assert.equal(hold.text, '改一下标题');
    assert.equal(hold.items[0].msgUid, 'v1');
    const done = t.service.settleCard(t.card.id, { opId: 'settle-12345678', ok: false });
    assert.equal(done.card.answer.quote, '改一下标题');
  } finally { t.close(); }
});
