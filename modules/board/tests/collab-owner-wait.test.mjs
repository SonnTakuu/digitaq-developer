import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collabCore } from './fixtures/collab.mjs';

// t_a03e2cf6: a ticket waiting on the Owner is in 「等我」 (column wait) in list, detail and counts,
// whether he owes a card on it or he is waited on elsewhere (e.g. a release card on another ticket).
test('ticket waiting on the Owner without its own card is in the wait column', () => {
  const core = collabCore({ now: 1000 });
  try {
    core.writer.project('nweb', { name: 'NWEB' }, true);
    const a = core.writer.ticket(null, { project: 'nweb', title: '甲', result: '完成' }, true).ticket.id;
    const b = core.writer.ticket(null, { project: 'nweb', title: '乙', result: '完成' }, true).ticket.id;
    assert.notEqual(core.service.ticketView(a).column, 'wait');
    core.writer.ticket(a, { waitingOn: { who: 'owner', note: '等你在别的放出卡上选' } });
    core.writer.ticket(b, { waitingOn: { who: 'dev', note: null } });
    assert.equal(core.service.ticketView(a).column, 'wait');
    assert.equal(core.service.ticketView(a, { detail: true }).column, 'wait');
    assert.notEqual(core.service.ticketView(b).column, 'wait');
    const board = core.service.board({}, true);
    assert.equal(board.tickets.find(t => t.id === a).column, 'wait');
    assert.equal(board.counts.wait, 1);
    // an automatic "owner" from a step with no note and no card yet is not 「等我」
    core.writer.ticket(b, { waitingOn: { who: 'owner', note: null } });
    assert.notEqual(core.service.ticketView(b).column, 'wait');
    // waited on someone else again: back out of 「等我」
    core.writer.ticket(a, { waitingOn: { who: 'pm', note: null } });
    assert.notEqual(core.service.ticketView(a).column, 'wait');
  } finally {
    core.close?.();
  }
});
