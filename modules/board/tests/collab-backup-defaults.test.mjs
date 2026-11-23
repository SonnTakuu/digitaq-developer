import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collabCore } from './fixtures/collab.mjs';

test('export preserves raw card after values so restore does not turn defaults into explicit jumps', () => {
  const source = collabCore();
  try {
    source.writer.project('nweb', { name: 'NWEB' }, true);
    const ticket = source.writer.ticket(null, { project: 'nweb', title: '测试' }, true).ticket;
    source.writer.step(ticket.id, { to: 'research' });
    source.writer.card(null, { ticket: ticket.id, kind: 'plan', todo: '确认', ifNot: '暂停', try: { none: '不用试' } }, true);
    const backup = source.transfer.exportData();
    assert.equal(backup.cards[0].after, null);

    const restored = collabCore();
    try {
      assert.equal(restored.transfer.importData(backup).ok, true);
      for (const core of [source, restored]) {
        core.writer.step(ticket.id, { to: 'build' });
        const card = core.service.list('cards', { ticket: ticket.id }, true).cards[0];
        const reply = core.service.replyCard(card.id, { clientId: `reply-${card.id}-backup`, rev: card.rev, ok: true });
        assert.equal(reply.ticket.step, 'build');
      }
    } finally {
      restored.close();
    }
  } finally {
    source.close();
  }
});

