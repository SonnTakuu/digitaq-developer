import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collabCore } from './fixtures/collab.mjs';

test('PM ideas convert transactionally, reach and lanes are validated, and secrets are rejected', () => {
  const core = collabCore();
  const { writer, service, store } = core;
  try {
    writer.project('nweb', { name: 'NWEB' }, true);
    const idea = writer.idea(null, { title: '灵感', text: '以后做', said: ['原话'] }, true).idea;
    const result = store.tx(() => writer.convert(idea.id, { tickets: [{ project: 'nweb', title: '工单' }] }));
    assert.equal(result.idea.state, 'converted');
    assert.equal(result.tickets[0].source, 'unknown');
    assert.deepEqual(result.tickets[0].said, []);
    assert.equal(result.tickets[0].fromIdea, idea.id);
    assert.throws(() => writer.convert(idea.id, { tickets: [] }), (error) => error.code === 'bad_transition');
    const ticketId = result.tickets[0].id;
    assert.throws(() => writer.reach(ticketId, 'dev', { state: 'partial' }), (error) => error.code === 'bad_field');
    writer.reach(ticketId, 'dev', { state: 'on', look: { text: '去看', link: { channel: 'dev', query: 'go=board' } } });
    assert.equal(service.board({ channel: 'dev' }).tickets.length, 1);
    writer.lane(ticketId, 'L1', { kind: 'hermes', ref: 't_example', title: '执行线', state: 'doing', note: '内部信息' });
    assert.equal(service.ticketView(ticketId).lanes[0].ref, undefined);
    assert.equal(service.ticketView(ticketId, { pm: true }).lanes[0].ref, 't_example');
    assert.throws(() => writer.message({ kind: 'info', text: '密码：abcdefg' }), (error) => error.code === 'looks_like_secret' && error.extra.field === 'text');
    assert.throws(() => writer.card(null, { ticket: ticketId, kind: 'plan', todo: '请看', ifNot: '不动', see: { link: { url: 'http://example.invalid' } }, try: { none: '无需试' } }, true), (error) => error.code === 'bad_field');
  } finally {
    core.close();
  }
});

