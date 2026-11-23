import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCollabLines } from '../server/collab/lines.mjs';
import { collabCore } from './fixtures/collab.mjs';

function seed(core) {
  core.writer.project('nweb', { name: 'NWEB' }, true);
  const ticket = core.writer.ticket(null, { project: 'nweb', title: '测试工单' }, true).ticket;
  const card = core.writer.card(null, { ticket: ticket.id, kind: 'plan', todo: '请确认', ifNot: '不开工', see: {}, try: { none: '无需试' } }, true).card;
  return { ticket, card };
}

test('secret masks cannot bypass refusal and card-context lines retain safe metadata', () => {
  const core = collabCore();
  try {
    assert.throws(() => core.writer.message({ kind: 'info', text: '［已隐藏］ 密码：abcdefg' }), (error) => error.code === 'looks_like_secret');
    const { card } = seed(core);
    const lines = createCollabLines({ store: core.store, config: { collab: { intake: 'inbox' } } });
    const line = lines.created({ msgUid: 'card-context-1', convUid: 'conv', ctx: { kind: 'card', id: card.id }, project: 'nweb', text: '关于这张卡' });
    const payload = JSON.parse(core.db.prepare('SELECT payload FROM nweb_collab_inbox WHERE seq=?').get(line.inboxSeq).payload);
    assert.equal(payload.say.text, '关于这张卡');
    assert.equal(JSON.stringify(payload).includes('abcdefg'), false);
  } finally {
    core.close();
  }
});

test('wrong-step card approval does not complete internal build; unblock success resolves blocked state', () => {
  const core = collabCore();
  try {
    const { ticket, card } = seed(core);
    core.writer.step(ticket.id, { to: 'build' });
    const answered = core.service.replyCard(card.id, { clientId: 'wrong-step-1234', rev: card.rev, ok: true });
    assert.equal(answered.ticket.step, 'build');
    for (const ok of [false, true]) {
      const unblock = core.writer.card(null, { ticket: ticket.id, kind: 'unblock', todo: '请解除', ifNot: '暂停', see: {}, try: { none: '无需试' } }, true).card;
      core.service.replyCard(unblock.id, { clientId: `unblock-${ok ? 'yes' : 'no'}-1234`, rev: unblock.rev, ok, ...(ok ? {} : { text: '做不了' }) });
    }
    assert.equal(core.service.ticketView(ticket.id).blocked, false);
    assert.throws(() => core.writer.ticket(null, { project: 'nweb', title: '边界', added: ['字'.repeat(201)] }, true), (error) => error.code === 'bad_field');
  } finally {
    core.close();
  }
});

