import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInbox } from '../server/collab/inbox.mjs';
import { collabCore } from './fixtures/collab.mjs';

test('inbox ordering, take/lease/ack/release/reopen, dedupe, and bounded parameters', async () => {
  const core = collabCore({ now: 100000 });
  const events = [];
  const inbox = createInbox({
    store: core.store,
    config: { collab: { ownerId: 1, leaseSec: 60 } },
    hub: { publish: (...args) => events.push(args) },
  });
  try {
    core.store.enqueue({ kind: 'card_reply', dedupe: 'reply-1', ctx: { kind: 'card', id: 'C-001' }, payload: {} });
    core.store.enqueue({ kind: 'say', dedupe: 'say-2', ctx: { kind: 'none' }, payload: { say: { msgUid: 'm-2' } } });
    let result = await inbox.poll({ take: '1', consumer: 'pm', limit: '1' });
    assert.equal(result.items[0].seq, 1);
    assert.equal(result.pending, 1);
    core.tick(60001);
    result = await inbox.poll({ take: '1', consumer: 'pm' });
    assert.equal(result.items[0].attempts, 1);
    assert.equal(result.items[0].state, 'taken');
    assert.deepEqual(inbox.ack({ seqs: [1, 99] }), { ok: true, acked: [1], already: [], unknown: [99] });
    assert.deepEqual(inbox.ack({ seqs: [1] }).already, [1]);
    inbox.release({ seqs: [2] });
    assert.equal(inbox.get(2).item.state, 'new');
    inbox.reopen(1);
    assert.equal(inbox.get(1).item.state, 'new');
    assert.equal(core.store.enqueue({ kind: 'say', dedupe: 'say-2', ctx: {}, payload: {} }).seq, 2);
    for (const query of [{ limit: '101' }, { wait: '51' }, { lease: '59' }, { consumer: 'with space' }]) {
      await assert.rejects(inbox.poll(query), (error) => error.code === 'bad_field');
    }
    assert.equal(events.filter((event) => event[1] === 'collab.receipt').length, 4);
  } finally {
    inbox.stop();
    core.close();
  }
});

test('new enqueue wakes one long poll and abort frees the listener', async () => {
  const core = collabCore();
  const inbox = createInbox({ store: core.store, config: { collab: { ownerId: 1 } } });
  try {
    const first = inbox.poll({ wait: '1', consumer: 'first' });
    const second = inbox.poll({ wait: '1', consumer: 'second' });
    assert.equal((await first).closed, 'superseded');
    setTimeout(() => core.store.enqueue({ kind: 'say', dedupe: 'wake', ctx: {}, payload: {} }), 5);
    assert.equal((await second).items.length, 1);
    const controller = new AbortController();
    inbox.ack({ seqs: [1], result: { note: '已回答' } });
    const waiting = inbox.poll({ wait: '50' }, controller.signal);
    controller.abort();
    assert.equal((await waiting).closed, 'aborted');
  } finally {
    inbox.stop();
    core.close();
  }
});


test('joined publishes a collab.receipt event once and never after done', () => {
  const core = collabCore({ now: 100000 });
  const events = [];
  const inbox = createInbox({ store: core.store, config: { collab: { ownerId: 1 } }, hub: { publish: (...args) => events.push(args) } });
  try {
    core.store.enqueue({ kind: 'say', dedupe: 'say-j', ctx: { kind: 'none' }, payload: { say: { msgUid: 'm-j' } } });
    assert.equal(inbox.joined(1, { runId: 'run_x' }).receipt, 'joined');
    assert.equal(inbox.joined(1, {}).changed, false);
    assert.equal(events.filter(e => e[1] === 'collab.receipt' && e[2].state === 'joined').length, 1);
    inbox.ack({ seqs: [1], result: { note: 'ok' } });
    assert.equal(inbox.joined(1, {}).receipt, 'handled');
    assert.equal(events.filter(e => e[1] === 'collab.receipt').length, 2);
    assert.throws(() => inbox.joined(99, {}), e => e.status === 404);
  } finally {
    inbox.stop();
    core.close();
  }
});
