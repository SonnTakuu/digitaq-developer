import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collabCore } from './fixtures/collab.mjs';

test('asked idea accepts a non-state patch', () => {
  const core = collabCore();
  try {
    core.writer.project('nweb', { name: 'NWEB' }, true);
    const idea = core.service.createIdea({ clientId: 'idea-12345678', text: 'idea' }).idea;
    core.service.ideaAction(idea.id, { clientId: 'action-12345678', action: 'make_ticket' });
    const result = core.writer.idea(idea.id, { project: 'nweb' });
    assert.equal(result.idea.state, 'asked');
  } finally {
    core.close();
  }
});

test('direct close withdraws pending cards and permits non-state ticket edits', () => {
  const core = collabCore();
  try {
    core.writer.project('nweb', { name: 'NWEB' }, true);
    const ticket = core.writer.ticket(null, { project: 'nweb', title: 'Ticket', result: 'Done' }, true).ticket;
    const card = core.writer.card(null, { ticket: ticket.id, kind: 'unblock', todo: 'Do', ifNot: 'Blocked', try: { none: 'None' } }, true).card;
    const closed = core.writer.step(ticket.id, { close: true });
    assert.equal(closed.ticket.pendingCards.length, 0);
    assert.equal(core.service.cardView(core.service.row('card', card.id)).state, 'withdrawn');
    assert.equal(core.writer.ticket(ticket.id, { title: 'Updated' }).ticket.title, 'Updated');
  } finally {
    core.close();
  }
});

test('ordinary pid text is accepted', () => {
  const core = collabCore();
  try {
    assert.equal(core.writer.message({ kind: 'info', text: 'pid 1234' }).message.kind, 'info');
  } finally {
    core.close();
  }
});

test('rewinding keeps erased completion details in the audit', () => {
  const core = collabCore();
  try {
    core.writer.project('nweb', { name: 'NWEB' }, true);
    const ticket = core.writer.ticket(null, { project: 'nweb', title: 'Ticket', result: 'Done' }, true).ticket;
    core.writer.step(ticket.id, { done: { summary: 'completed intake' } });
    core.writer.step(ticket.id, { to: 'ask' });
    const events = core.db.prepare('SELECT detail FROM nweb_collab_event WHERE obj_id=? AND detail IS NOT NULL').all(ticket.id);
    assert.ok(events.some((event) => event.detail.includes('completed intake')));
  } finally {
    core.close();
  }
});

test('writer validates workflow values and nested step input', () => {
  const core = collabCore();
  try {
    core.writer.project('nweb', { name: 'NWEB' }, true);
    const ticket = core.writer.ticket(null, { project: 'nweb', title: 'Ticket', result: 'Done' }, true).ticket;
    assert.throws(() => core.writer.ticket(ticket.id, { type: 'not-a-workflow-type' }), (error) => error.code === 'bad_field');
    assert.throws(() => core.writer.step(ticket.id, { skip: ['missing-step'] }), (error) => error.code === 'bad_field');
    assert.throws(() => core.writer.card(null, { ticket: ticket.id, kind: 'plan', todo: '确认', ifNot: '暂停', try: { steps: [], none: '同时给出' } }, true), (error) => error.code === 'bad_field');
  } finally {
    core.close();
  }
});

