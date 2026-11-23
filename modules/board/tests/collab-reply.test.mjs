import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collabCore } from './fixtures/collab.mjs';

test('card reply takes effect immediately and replay is idempotent', () => {
  const core = collabCore({ now: 1000 });
  try {
    core.db.prepare(`INSERT INTO nweb_collab_project(id,name,created_ms,updated_ms) VALUES ('nweb','NWEB',1000,1000)`).run();
    core.writer.ticket(null, { project: 'nweb', title: '测试', said: [], result: '完成' }, true);
    const ticket = core.service.list('tickets', { project: 'nweb' }, true).tickets[0];
    const ticketId = ticket.id;
    core.writer.card(null, { ticket: ticketId, kind: 'plan', todo: '确认', ifNot: '暂停', try: { none: '无需试' }, reply: { mode: 'pass' } }, true);
    const card = core.service.list('cards', { ticket: ticketId }, true).cards[0];
    const first = core.service.replyCard(card.id, { clientId: 'reply-12345678', rev: card.rev, ok: true });
    assert.equal(first.card.state, 'answered');
    assert.equal(first.ticket.step, 'proto');
    assert.equal(core.db.prepare('SELECT deliver_ms FROM nweb_collab_inbox').get().deliver_ms, 1000);
    assert.deepEqual(core.service.replyCard(card.id, { clientId: 'reply-12345678', rev: card.rev, ok: true }), first);
    assert.equal(core.db.prepare('SELECT count(*) AS n FROM nweb_collab_inbox').get().n, 1);
  } finally {
    core.close();
  }
});

