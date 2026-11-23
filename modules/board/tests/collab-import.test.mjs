import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collabCore } from './fixtures/collab.mjs';

test('import is atomic, validates the whole batch, preserves IDs and histories, supports dry run, and round-trips export', () => {
  const core = collabCore();
  try {
    const seed = {
      projects: [{ id: 'nweb', name: 'NWEB' }],
      tickets: [{ id: 'T-014', project: 'nweb', title: '导入工单', step: 'build', doneSteps: ['ask', 'intake', 'research', 'plan'], reach: { dev: { state: 'on', version: '0.6.28' } }, result: '已完成' }],
      cards: [{ id: 'C-042', ticket: 'T-014', kind: 'plan', todo: '请确认', ifNot: '不开工', see: { text: '说明' }, try: { none: '无需试' }, answer: { ok: true, at: '2026-11-18T00:00:00Z' } }],
    };
    const dry = core.transfer.importData({ dryRun: true, ...seed });
    assert.equal(dry.ok, true, JSON.stringify(dry));
    assert.deepEqual(dry.problems, []);
    assert.equal(core.db.prepare('SELECT count(*) AS n FROM nweb_collab_ticket').get().n, 0);
    const broken = core.transfer.importData({ ...seed, messages: [{ kind: 'bad', text: '不合规' }] });
    assert.equal(broken.ok, false);
    assert.equal(core.db.prepare('SELECT count(*) AS n FROM nweb_collab_project').get().n, 0);
    const real = core.transfer.importData(seed);
    assert.equal(real.ok, true, JSON.stringify(real));
    assert.equal(real.created.cards, 1);
    assert.equal(core.service.ticketView('T-014').step, 'build');
    assert.equal(core.service.cardView(core.service.row('card', 'C-042')).state, 'answered');
    const next = core.writer.ticket(null, { project: 'nweb', title: '下一张' }, true).ticket;
    assert.equal(next.id, 'T-015');
    const backup = core.transfer.exportData();
    assert.equal(backup.tickets.length, 2);
    assert.equal(backup.cards[0].id, 'C-042');

    const restored = collabCore();
    try {
      const result = restored.transfer.importData(backup);
      assert.equal(result.ok, true, JSON.stringify(result));
      assert.equal(restored.service.ticketView('T-014').step, 'build');
    } finally {
      restored.close();
    }
  } finally {
    core.close();
  }
});

