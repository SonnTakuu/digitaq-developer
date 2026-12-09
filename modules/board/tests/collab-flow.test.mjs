import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collabCore, releaseCopy } from './fixtures/collab.mjs';

test('full 17-step path with card modes, internal steps, channels, and Owner close', () => {
  const core = collabCore();
  const { writer: writer, service, db } = core;
  try {
    writer.project('nweb', { name: 'NWEB' }, true);
    let ticket = writer.ticket(null, {
      project: 'nweb',
      title: '编辑协作流程',
      source: 'owner',
      said: ['请做编辑'],
      result: '已完成，在 Proto 上看',
    }, true).ticket;
    assert.equal(ticket.steps.length, 17);
    assert.equal(ticket.step, 'intake');
    assert.equal(ticket.waitingOn.who, 'pm');
    writer.message({ ticket: ticket.id, kind: 'intake', text: '收到了' });
    assert.equal(service.ticketView(ticket.id).step, 'research');
    for (const [kind, mode, extra, result] of [
      ['plan', 'yesno', { items: [{ q: '第一期这样做', rec: true }] }, { picks: { 1: true } }],
      ['proto', 'choice', { options: [{ key: 'A', title: '方案A', rec: true }] }, { choice: 'A' }],
    ]) {
      const { card } = writer.card(null, {
        ticket: ticket.id,
        kind,
        todo: '请确认',
        ifNot: '暂停',
        see: { text: '在这里看' },
        try: { none: '不用试' },
        reply: { mode, ...extra },
      }, true);
      assert.equal(service.ticketView(ticket.id).column, 'wait');
      service.replyCard(card.id, { clientId: `reply-${card.id}-ok`, rev: card.rev, ok: true, ...result });
      core.tick(15001);
    }
    assert.equal(service.ticketView(ticket.id).step, 'split');
    writer.message({ ticket: ticket.id, kind: 'start', text: '开工' });
    for (const key of ['build', 'review', 'merge']) writer.step(ticket.id, { done: { key, by: 'pm', summary: '内部说明' } });
    writer.message({ ticket: ticket.id, kind: 'ready', text: '已做好' });
    const canary = writer.card(null, {
      ticket: ticket.id,
      kind: 'canary',
      todo: '请试',
      ifNot: '不放出',
      see: {},
      try: { steps: [{ do: '打开', expect: '能用', noShot: '测试卡' }] },
    }, true).card;
    service.replyCard(canary.id, { clientId: 'canary-reply-ok', rev: 1, ok: true });
    writer.message({ ticket: ticket.id, kind: 'integ', text: '测试过了' });
    for (const key of ['toDev', 'release']) {
      const card = writer.card(null, {
        ticket: ticket.id,
        kind: key === 'toDev' ? 'dev' : 'release',
        todo: '批准',
        ifNot: '不放',
        see: {},
        try: { none: '不用试' },
        ...(key === 'release' ? releaseCopy(core) : {}),
      }, true).card;
      service.replyCard(card.id, { clientId: `reply-${card.id}-ok`, rev: 1, ok: true });
      writer.step(ticket.id, { done: { key } });
    }
    const closeCard = writer.card(null, {
      ticket: ticket.id,
      kind: 'close',
      todo: '结单',
      ifNot: '不结单',
      see: {},
      try: { none: '不用试' },
    }, true).card;
    service.replyCard(closeCard.id, { clientId: 'close-reply-ok', rev: 1, ok: true });
    ticket = service.ticketView(ticket.id);
    assert.equal(ticket.state, 'done');
    assert.equal(ticket.column, 'done');
    assert.ok(ticket.steps.every((step) => step.state === 'done'));
    assert.equal(service.ticketView(ticket.id, { detail: true }).steps.find((step) => step.key === 'build').summary, undefined);
    assert.equal(service.ticketView(ticket.id, { detail: true, pm: true }).steps.find((step) => step.key === 'build').summary, '内部说明');
  } finally {
    db.close();
  }
});

