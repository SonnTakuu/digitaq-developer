import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collabCore } from './fixtures/collab.mjs';

// T-271: the priority grouping of 进行中 reads ticket.priority, derived from the Owner's own answers and 加急 on every read.
test('ticket priority: sent back > 加急 > plan or prototype passed and not built yet > none', () => {
  const core = collabCore({ now: 1000 });
  try {
    core.db.prepare(`INSERT INTO nweb_collab_project(id,name,created_ms,updated_ms) VALUES ('nweb','NWEB',1000,1000)`).run();
    const make = title => { core.writer.ticket(null, { project: 'nweb', title, said: [], result: '完成' }, true); return core.service.list('tickets', { project: 'nweb' }, true).tickets.find(t => t.title === title).id; };
    const card = (ticket, kind, mode = 'pass') => {
      core.writer.card(null, { ticket, kind, todo: '确认', ifNot: '暂停', try: { none: '无需试' }, reply: { mode } }, true);
      return core.service.list('cards', { ticket }, true).cards.find(c => c.state === 'pending' && c.kind === kind);
    };
    const answer = (c, ok, n) => {
      core.tick(10);
      const first = core.service.replyCard(c.id, { clientId: `reply-t271-${n}`, rev: c.rev, ok, ...(ok ? {} : { text: '要改' }) });
      return ok ? first : core.service.settleCard(c.id, { opId: `settle-t271-${n}`, ok: false });
    };
    const prio = id => core.service.ticketView(id).priority;

    const a = make('甲');
    assert.equal(prio(a), null);
    answer(card(a, 'plan'), true, 1);
    assert.equal(prio(a), 'ok', 'plan passed, not built yet');
    answer(card(a, 'proto'), false, 2);
    assert.equal(prio(a), 'back', 'his latest answer sent it back');
    answer(card(a, 'proto'), true, 3);
    assert.equal(prio(a), 'ok', 'passed again: no longer sent back');
    core.db.prepare("UPDATE nweb_collab_ticket SET step_key='canary' WHERE id=?").run(a);
    assert.equal(prio(a), null, 'already in the test channel: not waiting to be built');

    const b = make('乙');
    const rush = state => core.db.prepare('UPDATE nweb_collab_ticket SET release_request=? WHERE id=?').run(JSON.stringify({ action: 'urgent', at: '2026-11-29T00:00:00.000Z', state, note: null }), b);
    rush('pending');
    assert.equal(prio(b), 'hot');
    rush('refused');
    assert.equal(prio(b), null, 'a refused 加急 does not count');
    rush('done');
    answer(card(b, 'unblock'), false, 4);
    assert.equal(prio(b), 'hot', 'an unblock answer is not a send-back');

    const board = core.service.board({ project: 'all' });
    assert.deepEqual(Object.fromEntries(board.tickets.map(t => [t.title, t.priority])), { 甲: null, 乙: 'hot' });
  } finally {
    core.close();
  }
});
