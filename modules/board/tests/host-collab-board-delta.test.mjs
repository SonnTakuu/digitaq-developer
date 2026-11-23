import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily } from './fixtures/host.mjs';

// T-097 over HTTP: the Owner's board fetch with ?since=<version> carries only the changed ticket; same version -> 304.
test('Owner GET /api/collab/board?since= returns a delta for a PM ticket edit and 304 when nothing changed', async () => {
  const family = await hostFamily();
  try {
    assert.equal((await family.owner.req('GET', '/api/collab')).status, 200);
    assert.equal((await family.pm('POST', '/projects', { opId: family.op(), id: 'nweb', name: 'NWEB' })).status, 201);
    const a = (await family.pm('POST', '/tickets', { opId: family.op(), project: 'nweb', title: 'A', result: '已完成' })).body.ticket;
    const b = (await family.pm('POST', '/tickets', { opId: family.op(), project: 'nweb', title: 'B', result: '已完成' })).body.ticket;
    const full = await family.owner.req('GET', '/api/collab/board?project=all');
    assert.equal(full.status, 200);
    const v = full.body.version, tag = full.headers.get('etag');
    const same = await family.owner.req('GET', `/api/collab/board?project=all&since=${v}`, { headers: { 'if-none-match': tag } });
    assert.equal(same.status, 304);
    assert.equal((await family.pm('PATCH', `/tickets/${b.id}`, { opId: family.op(), title: 'B2' })).status, 200);
    const d = await family.owner.req('GET', `/api/collab/board?project=all&since=${v}`, { headers: { 'if-none-match': tag } });
    assert.equal(d.status, 200);
    assert.equal(d.body.delta, true);
    assert.deepEqual(d.body.tickets.map(t => t.id), [b.id]);
    assert.equal(d.body.tickets[0].title, 'B2');
    assert.ok(d.body.order.tickets.includes(a.id));
    assert.equal(d.body.version, v + 1);
    const bad = await family.owner.req('GET', '/api/collab/board?project=all&since=x');
    assert.equal(bad.body.delta, undefined, 'not a version: the whole board');
    assert.equal(bad.body.tickets.length, 2);
  } finally {
    family.close();
  }
});
