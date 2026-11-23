import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCollabLines } from '../server/collab/lines.mjs';
import { collabCore } from './fixtures/collab.mjs';

const seed = {
  projects: [{ id: 'nweb', name: 'NWEB' }],
  tickets: [{ id: 'T-014', project: 'nweb', title: '工单标题', result: '已完成' }],
  cards: [{ id: 'C-042', ticket: 'T-014', kind: 'release', todo: '确认', ifNot: '不放出', try: { none: '无需试' }, answer: { ok: true, at: '2026-11-18T00:00:00Z' } }],
};

test('imported answers are marked and audited; nonempty space rejects dry run', () => {
  const core = collabCore();
  try {
    const result = core.transfer.importData(seed);
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(core.service.cardView(core.service.row('card', 'C-042')).answer.imported, true);
    const audit = core.db.prepare("SELECT actor FROM nweb_collab_event WHERE obj_id='C-042' AND action='imported_answer'").get();
    assert.equal(audit?.actor, 'pm');
    for (const dryRun of [true, false]) {
      assert.throws(() => core.transfer.importData({ dryRun }), (error) => error.code === 'bad_transition');
    }
  } finally {
    core.close();
  }
});

test('owner clientId cannot cross routes', () => {
  const core = collabCore();
  try {
    const idea = core.service.createIdea({ clientId: 'same-client-123', text: '测试' }).idea;
    assert.throws(
      () => core.service.ideaAction(idea.id, { clientId: 'same-client-123', action: 'park' }),
      (error) => error.status === 409 && error.code === 'client_id_reused',
    );
  } finally {
    core.close();
  }
});

test('say inbox context includes project and title', () => {
  const core = collabCore();
  try {
    assert.equal(core.transfer.importData(seed).ok, true);
    const lines = createCollabLines({ store: core.store, config: { collab: { intake: 'inbox' } } });
    for (const [kind, id, title] of [['ticket', 'T-014', '工单标题'], ['card', 'C-042', '工单标题'], ['project', 'nweb', 'NWEB'], ['none', null, null]]) {
      lines.created({ msgUid: `ctx-${kind}`, convUid: 'conv', ctx: { kind, ...(id ? { id } : {}) }, text: '你好' });
      const row = core.db.prepare('SELECT ctx FROM nweb_collab_inbox WHERE dedupe=?').get(`say:ctx-${kind}`);
      const ctx = JSON.parse(row.ctx);
      assert.equal(ctx.title, title);
      assert.equal(ctx.project, kind === 'none' ? null : 'nweb');
    }
  } finally {
    core.close();
  }
});

test('pending cards on terminal tickets cannot be answered', () => {
  const core = collabCore();
  try {
    const pending = { ...seed, cards: [{ ...seed.cards[0], answer: undefined }] };
    assert.equal(core.transfer.importData(pending).ok, true);
    for (const state of ['done', 'dropped']) {
      core.db.prepare('UPDATE nweb_collab_ticket SET state=? WHERE id=?').run(state, 'T-014');
      assert.throws(
        () => core.service.replyCard('C-042', { clientId: `reply-${state}-123`, rev: 1, ok: true }),
        (error) => error.status === 409 && error.code === 'card_not_pending',
      );
    }
  } finally {
    core.close();
  }
});

test('parking an idea clears its PM-line unread count', () => {
  const core = collabCore();
  try {
    const idea = core.service.createIdea({ clientId: 'new-idea-123', text: '灵感' }).idea;
    const lines = createCollabLines({ store: core.store, config: { collab: { intake: 'inbox' } } });
    lines.created({ msgUid: 'pm-unread', convUid: 'conv', ctx: { kind: 'idea', id: idea.id }, who: 'pm', text: '回话' });
    assert.equal(core.service.getIdea(idea.id).unread, 1);
    assert.equal(core.service.ideaAction(idea.id, { clientId: 'park-idea-123', action: 'park' }).idea.unread, 0);
  } finally {
    core.close();
  }
});

test('the object event index is present for object lookups', () => {
  const core = collabCore();
  try {
    const indexes = core.db.prepare("PRAGMA index_list('nweb_collab_event')").all();
    assert.ok(indexes.some((index) => core.db.prepare(`PRAGMA index_info('${index.name}')`).all().some((column) => column.name === 'obj_id')));
  } finally {
    core.close();
  }
});

