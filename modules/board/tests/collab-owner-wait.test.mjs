import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collabCore } from './fixtures/collab.mjs';

// T-482 (replaces t_a03e2cf6): 「等我」 comes only from a pending card; a bare waitingOn=owner is not counted
// and is put back to PM by reconcileOwnerWaits after a 5-minute grace, with one PM reminder.
import { seedProject, seedTicket, issueCard } from './fixtures/collab.mjs';
const MIN = 60_000;
test('T-482: owner-wait without a pending card is not counted, goes back to PM, PM gets a reminder', () => {
  const core = collabCore();
  try {
    seedProject(core, 'nweb', 'NWEB'); core.tick(MIN);
    const bare = seedTicket(core, { project: 'nweb', title: '标了等产品负责人没有卡' });
    const withCard = seedTicket(core, { project: 'nweb', title: '有卡的' });
    core.writer.ticket(bare.id, { waitingOn: { who: 'owner', note: '他叫停后' } });
    core.writer.ticket(withCard.id, { waitingOn: { who: 'owner', note: '要他定' } });
    issueCard(core, withCard.id, 'dev');
    core.tick(MIN);
    assert.notEqual(core.service.ticketView(bare.id).column, 'wait');
    assert.equal(core.service.ticketView(withCard.id).column, 'wait');
    assert.equal(core.service.counts().wait, 1);
    assert.deepEqual(core.writer.reconcileOwnerWaits(), []);
    core.tick(6 * MIN);
    assert.deepEqual(core.writer.reconcileOwnerWaits(), [bare.id]);
    assert.equal(core.service.ticketView(bare.id).waitingOn.who, 'pm');
    assert.equal(core.service.ticketView(withCard.id).waitingOn.who, 'owner');
    const msg = core.db.prepare("SELECT ctx,payload FROM nweb_collab_inbox WHERE dedupe LIKE 'owner_wait_reverted:%'").all();
    assert.equal(msg.length, 1);
    assert.equal(JSON.parse(msg[0].ctx).id, bare.id);
    assert.deepEqual(core.writer.reconcileOwnerWaits(), []);
    assert.equal(core.service.counts().wait, 1);
  } finally { core.close?.(); }
});
