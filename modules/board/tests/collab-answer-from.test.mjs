import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collabCore } from './fixtures/collab.mjs';

// T-186: the activity page lists handled cards with where they were answered (card, conversation, watch, system notification).
function setup() {
  const core = collabCore({ now: 1000 });
  core.writer.project('nweb', { name: 'NWEB' }, true);
  const id = core.writer.ticket(null, { project: 'nweb', title: '测试', result: '完成' }, true).ticket.id;
  const card = () => core.writer.card(null, { ticket: id, kind: 'plan', todo: '确认', ifNot: '暂停', try: { none: '不用试' }, reply: { mode: 'pass' } }, true).card;
  return { ...core, card };
}

test('answer.from says where the Owner answered', () => {
  const t = setup();
  try {
    for (const [cid, from] of [['r-abcdef12345678', 'board'], ['watchapp-0123456789abcdef', 'watch'], ['watch-0123456789abcdef', 'notice']]) {
      const c = t.card();
      const done = t.service.replyCard(c.id, { clientId: cid, rev: c.rev, ok: true });
      assert.equal(done.card.answer.from, from, cid);
      assert.equal(t.service.board({}).cards.find(x => x.id === c.id).answer.from, from);
    }
  } finally { t.close(); }
});

test('a card finalized by the PM after an Owner message counts as answered in the conversation', () => {
  const t = setup();
  try {
    const c = t.card();
    t.service.holdCard(c.id, { clientId: 'hold-12345678', rev: c.rev, text: '先等等', input: 'text', msgUid: 'm1' });
    const done = t.service.finalizeCard(c.id, { opId: 'final-12345678', decision: 'pass' });
    assert.equal(done.card.answer.source, 'pm_final');
    assert.equal(done.card.answer.from, 'chat');
  } finally { t.close(); }
});
