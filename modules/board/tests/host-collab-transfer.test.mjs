import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily } from './fixtures/host.mjs';

test('raw HTTP export with lane activity preflights without writes and restores business data', async () => {
  const now = () => Date.parse('2026-11-24T00:00:00Z');
  const source = await hostFamily({ now });
  const target = await hostFamily({ now });
  try {
    await source.pm('POST', '/projects', { opId: source.op(), id: 'nweb', name: 'NWEB' });
    const ticket = (await source.pm('POST', '/tickets', { opId: source.op(), project: 'nweb', title: '含活动往返', asks: ['保留说明'], result: '已完成契约' })).body.ticket;
    const lane = { kind: 'hermes', ref: 'synthetic-card', title: '执行', assignee: 'dev', state: 'doing', note: '保留执行说明', deliverable: '测试回执', startedAt: '2026-11-23T00:00:00.000Z', heartbeatAt: '2026-11-23T01:00:00.000Z', queueAhead: 0, phase: 'build' };
    assert.equal((await source.pm('PUT', `/tickets/${ticket.id}/lanes/L1`, { opId: source.op(), ...lane })).status, 200);
    const items = [
      { at: '2026-11-23T02:00:00.000Z', kind: 'comment', who: 'dev', text: '测试通过，保留原文' },
      { at: '2026-11-23T01:00:00.000Z', kind: 'status', who: 'pm', text: '开始执行' },
    ];
    assert.equal((await source.pm('PUT', `/tickets/${ticket.id}/lanes/L1/activity`, { opId: source.op(), items })).status, 200);
    const backup = (await source.pm('GET', '/export')).body;
    assert.deepEqual(backup.tickets[0].lanes[0].activity, items);
    const before = (await target.pm('GET', '/export')).body;
    const dry = await target.pm('POST', '/import', { opId: target.op(), ...backup, dryRun: true });
    assert.equal(dry.status, 200, JSON.stringify(dry.body));
    assert.equal(dry.body.ok, true, JSON.stringify(dry.body));
    assert.deepEqual((await target.pm('GET', '/export')).body, before);
    assert.equal(target.db.prepare("SELECT count(*) AS n FROM nweb_collab_state WHERE key LIKE 'laneact:%'").get().n, 0);
    const malformed = structuredClone(backup);
    malformed.tickets[0].lanes[0].activity[1].kind = 'unknown';
    const badKind = await target.pm('POST', '/import', { opId: target.op(), ...malformed });
    assert.equal(badKind.body.ok, false);
    assert.equal(badKind.body.problems[0].code, 'bad_field');
    assert.deepEqual((await target.pm('GET', '/export')).body, before);
    assert.equal(target.db.prepare("SELECT count(*) AS n FROM nweb_collab_state WHERE key LIKE 'laneact:%'").get().n, 0);
    const restored = await target.pm('POST', '/import', { opId: target.op(), ...backup });
    assert.equal(restored.body.ok, true, JSON.stringify(restored.body));
    target.reopen();
    const after = (await target.pm('GET', '/export')).body;
    // Restore generates a new local revision; all exported business fields stay identical.
    const withoutRev = data => ({ ...data, tickets: data.tickets.map(({ rev, ...t }) => t) });
    assert.deepEqual(withoutRev(after), withoutRev(backup));
    const invalid = structuredClone(backup);
    invalid.tickets[0].lanes[0].activity[0].unexpected = 'must reject';
    const rejected = await source.pm('POST', '/import', { opId: source.op(), ...invalid, dryRun: true });
    assert.equal(rejected.status, 400);
    assert.equal(rejected.body.error.field, 'tickets[0].lanes[0].activity[0].unexpected');
  } finally {
    target.close();
    source.close();
  }
});
