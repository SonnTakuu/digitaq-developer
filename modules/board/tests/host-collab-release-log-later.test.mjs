// T-230: a release list keeps naming items that later shipped again in a newer version
// (0.76.0 listed T-125, which is now live in 0.80.0). The card's own item must still be
// live in exactly this version; the other items only had to ship with it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { releaseFixture } from './t257-fixture.mjs';

const rejected = async (ctx, ticket, log, field, reason) => {
  const res = await ctx.f.pm('POST', '/cards', { opId: ctx.f.op(), ...ctx.copy, ticket, releaseLog: log });
  assert.equal(res.status, 400, JSON.stringify(res.body));
  assert.equal(res.body.error.code, 'bad_field');
  assert.equal(res.body.error.field ?? res.body.error.details?.field, field, JSON.stringify(res.body));
  if (reason) assert.match(JSON.stringify(res.body), new RegExp(reason));
};

test('another item shipped again in a newer version: this card still issues with the same list', async t => {
  const ctx = await releaseFixture();
  const { f, issue, reach, read, log, a, b, team } = ctx;
  t.after(() => f.close());
  // No card for this version yet: an item now live in a newer version still counts as shipped with it.
  await reach(team.id, '0.72.0');
  const first = await issue(a.id, log);
  assert.deepEqual((await read(first.id)).releaseLog, log);
  // Later a second item moves on too; the rest of the version keeps issuing with the identical list.
  await reach(a.id, '0.71.0');
  const second = await issue(b.id, log);
  assert.notEqual(second.id, first.id);
  assert.deepEqual((await read(second.id)).releaseLog, log);
});

test('an identical list already on a same-version card stands even if another item is no longer live', async t => {
  const ctx = await releaseFixture();
  const { f, issue, reach, pm, log, a, b, team } = ctx;
  t.after(() => f.close());
  // Without a recorded list, an item that is not live in this version or newer is still refused.
  await reach(team.id, '0.69.0');
  await rejected(ctx, a.id, log, 'releaseLog.version');
  await reach(team.id, '0.70.0');
  await issue(a.id, log);
  await pm('PUT', `/tickets/${team.id}/reach/prod`, { state: 'off' });
  const second = await issue(b.id, log);
  assert.deepEqual(second.releaseLog, log);
});

test("this card's own item is no longer in that version: still refused", async t => {
  const ctx = await releaseFixture();
  const { f, issue, reach, pm, log, a, b } = ctx;
  t.after(() => f.close());
  await issue(a.id, log);
  await reach(b.id, '0.72.0');
  await rejected(ctx, b.id, log, 'releaseLog.version');
  // Older than the version is refused as well.
  await reach(b.id, '0.69.0');
  await rejected(ctx, b.id, log, 'releaseLog.version');
  assert.deepEqual((await pm('GET', `/cards?ticket=${b.id}`)).cards, []);
});

test('a list different from the issued same-version card is still refused after another item moved on', async t => {
  const ctx = await releaseFixture();
  const { f, issue, reach, pm, log, a, b, team } = ctx;
  t.after(() => f.close());
  const edited = fn => { const clone = structuredClone(log); fn(clone); return clone; };
  await issue(a.id, log);
  await reach(team.id, '0.72.0');
  for (const bad of [
    edited(x => x.changes.pop()),
    edited(x => x.changes[2].change = '改过的说明'),
  ]) await rejected(ctx, b.id, bad, 'releaseLog', '同版放出卡的清单须原样包含该版已有清单的每一条'); // T-417: new wording
  // Source and quote checks still apply to every item.
  await rejected(ctx, b.id, edited(x => x.changes[2].source = 'owner'), 'releaseLog.pain');
  await rejected(ctx, b.id, edited(x => x.changes[0].pain = '没有说过这句'), 'releaseLog.source');
  assert.deepEqual((await pm('GET', `/cards?ticket=${b.id}`)).cards, []);
  // T-417: order is free as long as every listed item is carried verbatim.
  assert.equal((await issue(b.id, edited(x => x.changes.reverse()))).ticket, b.id);
});

test('T-332: partial production reach confirms only the named change for another card', async t => {
  const ctx = await releaseFixture();
  const { f, pm, issue, read, reach, a, b, log } = ctx;
  t.after(() => f.close());
  const version = '0.14.0', name = 'TYDD 家庭中心统一登录';
  const lock = '本版仅确认 TYDD 家庭中心统一登录已上线；玻璃改动未核实随本版上线。';
  const draft = change => ({ version, changes: [log.changes[0], { ...log.changes[1], change }] });
  const partial = (v, note) => pm('PUT', `/tickets/${b.id}/reach/prod`,
    { state: 'partial', version: v, lock: note, look: null, howto: [] });
  await reach(a.id, version);
  for (const note of [`不能说本版仅确认 ${name}已上线；仍待核实。`, `本版仅确认 ${name}已上线的说法未经核实。`]) {
    await partial(version, note);
    await rejected(ctx, a.id, draft(name), 'releaseLog.version');
  }
  await partial('0.15.0', lock);
  await rejected(ctx, a.id, draft(name), 'releaseLog.version');
  const before = (await partial(version, lock)).ticket.reach.prod;
  for (const change of ['玻璃改动', '玻璃改动未核实随本版上线。', '任意内容', '统一登录', name + ' ']) {
    await rejected(ctx, a.id, draft(change), 'releaseLog.version');
  }
  const card = await issue(a.id, draft(name));
  assert.deepEqual((await read(card.id)).releaseLog, draft(name));
  await rejected(ctx, b.id, draft(name), 'releaseLog.version'); // even with the list recorded
  assert.deepEqual((await pm('GET', `/tickets/${b.id}`)).ticket.reach.prod, before);
});
