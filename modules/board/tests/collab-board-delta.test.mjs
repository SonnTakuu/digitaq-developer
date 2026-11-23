import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collabCore, seedProject, seedTicket, issueCard, replyCard } from './fixtures/collab.mjs';
import { createCollabStore } from '../server/collab/store.mjs';

// T-097: GET /board?since=<version> returns only what changed after that version, with every list's order as ids.
const ids = (list) => list.map((x) => x.id);

test('board since a version: only the changed ticket comes back, with its cards; order keeps every id', () => {
  const core = collabCore();
  try {
    seedProject(core);
    const a = seedTicket(core, { title: 'A' });
    const b = seedTicket(core, { title: 'B' });
    const card = issueCard(core, b);
    const v = core.store.version();
    const full = core.service.board({ project: 'all' });
    assert.equal(core.service.boardSince({ project: 'all' }, v).delta, true);
    assert.deepEqual(core.service.boardSince({ project: 'all' }, v).tickets, []);

    core.writer.ticket(b.id, { title: 'B2' });
    const d = core.service.boardSince({ project: 'all' }, v);
    assert.equal(d.delta, true);
    assert.equal(d.version, core.store.version());
    assert.deepEqual(ids(d.tickets), [b.id]);
    assert.equal(d.tickets[0].title, 'B2');
    assert.deepEqual(ids(d.cards), [card.id], 'a changed ticket brings its cards (their view depends on its steps)');
    assert.deepEqual(d.order.tickets, ids(full.tickets));
    assert.ok(d.order.tickets.includes(a.id));
    assert.deepEqual(d.counts, core.service.board({ project: 'all' }).counts);
  } finally {
    core.close();
  }
});

test('a card answer names the card and its ticket; several versions are merged', () => {
  const core = collabCore();
  try {
    seedProject(core);
    const a = seedTicket(core, { title: 'A' });
    const b = seedTicket(core, { title: 'B' });
    const ca = issueCard(core, a);
    const v = core.store.version();
    replyCard(core, ca);
    core.writer.ticket(b.id, { title: 'B2' });
    const d = core.service.boardSince({ project: 'all' }, v);
    assert.deepEqual(ids(d.tickets).sort(), [a.id, b.id].sort());
    assert.deepEqual(ids(d.cards), [ca.id]);
    assert.equal(d.cards[0].state, 'answered');
  } finally {
    core.close();
  }
});

test('unknown, future or pre-process versions and project changes fall back to the whole board', () => {
  const core = collabCore();
  try {
    seedProject(core);
    seedTicket(core);
    const v = core.store.version();
    assert.equal(core.service.boardSince({ project: 'all' }, v + 5).delta, undefined, 'a version from the future');
    assert.equal(core.service.boardSince({ project: 'all' }, 0).delta, undefined, 'the project was created after version 0');
    assert.equal(core.service.boardSince({ project: 'all' }, v - 1).delta, true, 'only the ticket after v-1');
    core.writer.project('nweb', { name: 'NWEB 2' });
    const d = core.service.boardSince({ project: 'all' }, v);
    assert.equal(d.delta, undefined, 'a project change can move anything in or out');
    assert.equal(d.tickets.length, 1);
  } finally {
    core.close();
  }
});

test('a restarted process (empty change log) cannot tell; after its first change it can from the version it started at', () => {
  const core = collabCore();
  try {
    seedProject(core);
    seedTicket(core);
    const v = core.store.version();
    const restarted = createCollabStore({ db: core.db, now: () => core.now() });   // a second store over the same database
    assert.equal(restarted.changesSince(v), null);
    const n = restarted.bumpVersion();
    restarted.noteChange(n, { tickets: ['T-001'] });
    assert.deepEqual([...restarted.changesSince(v).tickets], ['T-001'], 'nothing changed between the old process and this bump');
    assert.equal(restarted.changesSince(v - 1), null, 'before this process');
    assert.equal(core.store.changesSince(-1), null);
  } finally {
    core.close();
  }
});

test('the log is contiguous: a version bump that names nothing still counts, and old entries roll off', () => {
  const core = collabCore();
  try {
    seedProject(core);
    const t = seedTicket(core);
    const v = core.store.version();
    core.store.bumpVersion();
    const ch = core.store.changesSince(v);
    assert.ok(ch);
    assert.equal(ch.tickets.size, 0);
    for (let i = 0; i < 520; i++) core.writer.ticket(t.id, { title: `T${i}` });
    assert.equal(core.store.changesSince(v), null, 'older than the last 500 versions');
    assert.ok(core.store.changesSince(core.store.version() - 10));
  } finally {
    core.close();
  }
});
