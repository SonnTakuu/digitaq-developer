import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { collabCore, seedProject, seedTicket, issueCard } from './fixtures/collab.mjs';
import { jstDay } from '../server/collab/digest.mjs';

const OWNER = 'u1';
const MIN = 60_000;
const lane = (core, id, laneId, extra = {}) => core.writer.lane(id, laneId, { kind: 'claude', ref: null, title: '做后端', assignee: null, state: 'doing', note: null, deliverable: null, ...extra });
const facts = (d, key) => d.projects.find(p => p.key === key);
const all = d => d.projects.flatMap(p => Object.values(p.groups).flat());
function setup(config = {}) {
  const core = collabCore({ config });
  for (const [id, name] of [['nweb', 'NWEB'], ['developer', 'Developer'], ['tydd', 'TYDD']]) seedProject(core, id, name);
  core.tick(MIN);
  return core;
}

const selfCheck = 'done:team-self-check';
const boardLine = '团队自查：修正了看板上几处浅色小字、项目标签和关闭按钮不够清楚的问题，不用你逐项确认。';
test('T-239/241/242: the internal trio keeps its own line when another check closes', () => {
  const core = setup();
  try {
    core.store.setState('counter:T', 238);
    const make = (title, source = 'internal') => seedTicket(core, { title, source, said: ['本人原话'] });
    const a = make('浅色小字'), owner = make('本人事项', 'owner'), b = make('项目标签'), c = make('关闭按钮');
    assert.deepEqual([a.id, b.id, c.id], ['T-239', 'T-241', 'T-242']);
    const unknown = make('来源不明事项', 'unknown'), other = make('另一项检查');
    const done = t => core.writer.step(t.id, { close: true });
    [a, b, owner, unknown].forEach(done);
    const checkLine = (d, text) => assert.deepEqual(facts(d, 'hermes').groups.done.map(f => [f.id, f.text]), [[selfCheck, text]]);
    const before = core.digest.draft();
    checkLine(before, '团队自查：浅色小字、项目标签，不用你逐项确认。');
    const original = facts(before, 'nweb').groups.done;
    assert.deepEqual(original.map(f => f.text), ['本人原话', '来源不明事项']);
    done(c);
    const d = core.digest.draft();
    checkLine(d, boardLine);
    assert.deepEqual(facts(d, 'nweb').groups.done, original);
    core.digest.putProse(d.id, { factsRev: d.factsRev, summary: '', model: 'test', items: Object.fromEntries(all(d).map(f => [f.id, '改写'])) });
    const stored = core.store.getState('digestDraft').body;
    assert.equal(stored.prose.items[selfCheck], boardLine);
    assert.deepEqual(core.digest.get(OWNER, 'since').prose, stored.prose);
    done(other);
    core.digest.stop();
    const cache = core.store.getState('digestDraft');
    core.store.setState('digestDraft', { ...cache, format: 1 }); // Fresh pre-upgrade cache: no timer to force a read-through.
    const four = core.digest.draft();
    const lines = Object.fromEntries(facts(four, 'hermes').groups.done.map(f => [f.id, f.text]));
    assert.deepEqual(lines, { [selfCheck]: boardLine, [`${selfCheck}:other`]: '团队自查：另一项检查，不用你逐项确认。' });
    core.digest.putProse(four.id, { factsRev: four.factsRev, summary: '', model: 'test', items: Object.fromEntries(all(four).map(f => [f.id, '改写'])) });
    const items = core.digest.draft().prose.items;
    for (const [id, text] of Object.entries(lines)) assert.equal(items[id], text);
    assert.equal(four.prose, null);
  } finally { core.close(); }
});

for (const otherChanged of [false, true]) test(`fresh legacy draft: migrate only the self-check copy (other fact changed: ${otherChanged})`, () => {
  const core = setup();
  try {
    core.store.setState('counter:T', 238);
    for (const source of ['internal', 'owner', 'internal', 'internal']) {
      const t = seedTicket(core, { source });
      core.writer.step(t.id, { close: true });
    }
    core.digest.stop();
    core.digest.recomputeDraft();
    const { from, rev, computedAt, body } = core.store.getState('digestDraft');
    const original = facts(body, 'nweb').groups.done;
    const check = facts(body, 'hermes').groups.done[0];
    check.text = '团队自查：旧拼接标题，不用你逐项确认。';
    body.prose = { summary: '已整理好本期进展。', items: Object.fromEntries(all(body).map(f => [f.id, f.id === selfCheck ? check.text : `已润色 ${f.id}`])), model: 'test', at: body.to };
    if (otherChanged) facts(body, 'nweb').groups.started[0].text = '不同的事实';
    const hash = createHash('sha1').update(JSON.stringify([body.projects, body.totals])).digest('hex');
    core.store.setState('digestDraft', { from, rev, computedAt, body, hash });
    const d = core.digest.draft();
    assert.deepEqual(facts(d, 'hermes').groups.done.map(f => f.text), [boardLine]);
    assert.deepEqual(d.prose, otherChanged ? null : { ...body.prose, items: { ...body.prose.items, [selfCheck]: boardLine } });
    assert.deepEqual(facts(d, 'nweb').groups.done, original);
    assert.deepEqual(core.store.getState('digestDraft').body, d);
  } finally { core.close(); }
});

test('five fact groups, project blocks in fixed order, totals', () => {
  const core = setup();
  try {
    const t0 = core.now();
    core.tick(MIN);
    const a = seedTicket(core, { project: 'nweb', title: '新功能甲' });
    const b = seedTicket(core, { project: 'nweb', title: '推进乙', said: ['乙的原话'] });
    const c = seedTicket(core, { project: 'developer', title: '结单丙', said: ['丙当初这样说的'] });
    const e = seedTicket(core, { project: 'nweb', title: '快合并戊' });
    const f = seedTicket(core, { project: 'developer', title: '卡住己' });
    core.tick(MIN);
    core.writer.step(b.id, { done: { summary: '收到' } });
    core.writer.step(c.id, { close: true });
    core.writer.step(e.id, { to: 'merge' });
    lane(core, f.id, 'L1', { state: 'blocked', note: '等密钥' });
    lane(core, a.id, 'L1', { state: 'doing' });
    core.writer.ticket(b.id, { waitingOn: { who: 'owner', note: '定方向' } });
    const card = issueCard(core, e.id, 'dev');
    core.tick(MIN);
    const d = core.digest.get(OWNER, 'since');
    assert.deepEqual(d.projects.map(p => p.key), ['nweb', 'developer', 'tydd', 'mini', 'hermes']);
    assert.equal(facts(d, 'tydd').empty, true);
    assert.equal(facts(d, 'mini').empty, true);
    assert.equal(facts(d, 'nweb').empty, false);
    // done: said[0] of the ticket, in his own words
    assert.equal(facts(d, 'developer').groups.done[0].text, '丙当初这样说的');
    // advanced: first step → last step, Chinese names, once per ticket
    const adv = facts(d, 'nweb').groups.advanced;
    assert.equal(adv.length, 2);
    const advB = adv.find(x => x.ticket === b.id);
    assert.equal(advB.text, '推进乙：收单与复述→调查');
    assert.deepEqual([advB.fromStep, advB.toStep], ['intake', 'research']);
    assert.equal(adv.find(x => x.ticket === e.id).text, '快合并戊：收单与复述→合并');
    // started: created in the window (+ the lane doing on a created ticket does not add a second one)
    const started = facts(d, 'nweb').groups.started.map(x => x.ticket).sort();
    assert.deepEqual(started, [a.id, b.id, e.id].sort());
    // waiting: pending card with cardId, blocked lane; a bare owner wait with no card is NOT counted (T-482)
    assert.ok(!facts(d, 'nweb').groups.waiting.some(x => x.ticket === b.id));
    assert.ok(facts(d, 'nweb').groups.waiting.some(x => x.cardId === card.id));
    assert.ok(facts(d, 'developer').groups.waiting.some(x => x.text === '阻塞：等密钥' && x.laneRef === 'L1'));
    // soon: step merge
    assert.ok(facts(d, 'nweb').groups.soon.some(x => x.ticket === e.id && x.text.includes('合并')));
    assert.deepEqual(d.totals, { done: 1, advanced: 2, started: 5, waiting: 2, soon: 1, linesDoing: 1 });
    assert.equal(d.prose, null);
    assert.equal(new Set(all(d).map(x => x.id)).size, all(d).length);
    assert.equal(d.from, new Date(Date.parse('2026-11-17T15:00:00Z')).toISOString());
    assert.ok(t0 < Date.parse(d.to));
  } finally { core.close(); }
});

test('started by first build / first doing lane, soon by lane phase, ids stable across recompute', () => {
  const core = setup();
  try {
    const a = seedTicket(core, { project: 'tydd', title: '老工单', flow: 'rule' });
    const g = core.digest.get(OWNER, 'since');
    core.digest.seen(OWNER, g.id);
    core.tick(11 * MIN);
    core.writer.step(a.id, { done: { summary: 'ok' } });      // intake -> build
    lane(core, a.id, 'L1', { state: 'doing', phase: 'merge' });
    core.tick(MIN);
    const d = core.digest.get(OWNER, 'since');
    const tydd = facts(d, 'tydd').groups;
    assert.equal(tydd.started.length, 1);
    assert.equal(tydd.started[0].text, '老工单：开始制作');
    assert.ok(tydd.soon.some(x => x.laneRef === 'L1' && x.text === '老工单：做后端在合并'));
    const before = all(d).map(x => x.id).sort();
    core.tick(3 * MIN);                                       // pure time passing: recompute, same ids, same revision
    const again = core.digest.draft();
    assert.deepEqual(all(again).map(x => x.id).sort(), before);
    assert.equal(again.factsRev, d.factsRev);
    // a later doing lane does not count as "first" again once the first one existed
    core.digest.seen(OWNER, again.id);
    core.tick(11 * MIN);
    lane(core, a.id, 'L2', { state: 'doing' });
    core.tick(MIN);
    assert.equal(facts(core.digest.get(OWNER, 'since'), 'tydd').groups.started.length, 0);
  } finally { core.close(); }
});

test('soon combines a ticket and two merge lanes into one entry', () => {
  const core = setup();
  try {
    const t = seedTicket(core, { project: 'nweb', title: '合并工单' });
    core.tick(MIN);
    core.writer.step(t.id, { to: 'merge' });
    lane(core, t.id, 'L1', { phase: 'merge' });
    lane(core, t.id, 'L2', { phase: 'merge' });
    core.tick(MIN);
    const soon = facts(core.digest.get(OWNER, 'since'), 'nweb').groups.soon;
    assert.equal(soon.length, 1);
    assert.equal(soon[0].ticket, t.id);
  } finally { core.close(); }
});

test('soon uses latest in-window phase event, not later lane note edits', () => {
  const core = setup();
  try {
    const t = seedTicket(core, { project: 'nweb', title: '合并工单' });
    const from = core.now();
    core.tick(MIN);
    core.writer.step(t.id, { to: 'merge' });
    lane(core, t.id, 'L1', { phase: 'merge' });
    core.tick(MIN);
    lane(core, t.id, 'L2', { phase: 'merge' });
    const expected = core.now();
    const end = core.now();
    core.tick(MIN);
    lane(core, t.id, 'L1', { phase: 'merge', note: '窗口后修改' });
    lane(core, t.id, 'L2', { phase: 'merge', note: '窗口后修改' });
    const soon = facts(core.digest.compute(from, end, 'since'), 'nweb').groups.soon;
    assert.equal(soon.length, 1);
    assert.equal(soon[0].at, new Date(expected).toISOString());
  } finally { core.close(); }
});

test('soon timestamp follows latest ticket step when it is newer than lane phase', () => {
  const core = setup();
  try {
    const t = seedTicket(core, { project: 'nweb', title: '阶段变更' });
    lane(core, t.id, 'L1');
    const from = core.now();
    core.tick(MIN);
    lane(core, t.id, 'L1', { phase: 'merge' });
    core.tick(MIN);
    core.writer.step(t.id, { to: 'merge' });
    const end = core.now();
    core.tick(MIN);
    lane(core, t.id, 'L1', { phase: 'merge', note: '之后备注' });
    const soon = facts(core.digest.compute(from, end, 'since'), 'nweb').groups.soon;
    assert.equal(soon.length, 1);
    assert.equal(soon[0].at, new Date(end).toISOString());
  } finally { core.close(); }
});

test('soon ignores a lane created as build that reaches merge only after the window', () => {
  const core = setup();
  try {
    const t = seedTicket(core, { project: 'nweb', title: '晚合并' });
    const from = core.now();
    core.tick(MIN);
    lane(core, t.id, 'L1', { phase: 'build' });
    const end = core.now();
    core.tick(MIN);
    lane(core, t.id, 'L1', { phase: 'merge' });
    assert.equal(facts(core.digest.compute(from, end, 'since'), 'nweb').groups.soon.length, 0);
    assert.equal(facts(core.digest.compute(end, core.now(), 'since'), 'nweb').groups.soon.length, 1);
  } finally { core.close(); }
});

test('soon shows a lane created directly in merge', () => {
  const core = setup();
  try {
    const t = seedTicket(core, { project: 'nweb', title: '直接合并' });
    const from = core.now();
    core.tick(MIN);
    lane(core, t.id, 'L1', { phase: 'merge' });
    const end = core.now();
    core.tick(MIN);
    const soon = facts(core.digest.compute(from, end, 'since'), 'nweb').groups.soon;
    assert.equal(soon.length, 1);
    assert.equal(soon[0].text, '直接合并：做后端在合并');
    assert.equal(soon[0].at, new Date(end).toISOString());
  } finally { core.close(); }
});

test('soon reports merge, in window, when the lane moves on to Canary after the window', () => {
  const core = setup();
  try {
    const t = seedTicket(core, { project: 'nweb', title: '先合并' });
    lane(core, t.id, 'L1', { phase: 'build' });
    const from = core.now();
    core.tick(MIN);
    lane(core, t.id, 'L1', { phase: 'merge' });
    const end = core.now();
    core.tick(MIN);
    lane(core, t.id, 'L1', { phase: 'canary' });
    const soon = facts(core.digest.compute(from, end, 'since'), 'nweb').groups.soon;
    assert.equal(soon.length, 1);
    assert.equal(soon[0].text, '先合并：做后端在合并');
    assert.equal(soon[0].at, new Date(end).toISOString());
  } finally { core.close(); }
});

test('soon ignores a ticket step that reaches merge only after the window', () => {
  const core = setup();
  try {
    const t = seedTicket(core, { project: 'nweb', title: '晚到合并' });
    const from = core.now();
    core.tick(MIN);
    core.writer.step(t.id, { done: { summary: '收到' } });
    const end = core.now();
    core.tick(MIN);
    core.writer.step(t.id, { to: 'merge' });
    assert.equal(facts(core.digest.compute(from, end, 'since'), 'nweb').groups.soon.length, 0);
  } finally { core.close(); }
});

test('soon reports the ticket merge step even after it moves on to Canary', () => {
  const core = setup();
  try {
    const t = seedTicket(core, { project: 'nweb', title: '工单先合并' });
    const from = core.now();
    core.tick(MIN);
    core.writer.step(t.id, { to: 'merge' });
    const end = core.now();
    core.tick(MIN);
    core.writer.step(t.id, { to: 'toCanary' });
    const soon = facts(core.digest.compute(from, end, 'since'), 'nweb').groups.soon;
    assert.equal(soon.length, 1);
    assert.equal(soon[0].text, '工单先合并：到「合并」了');
  } finally { core.close(); }
});

test('soon excludes unchanged old Canary', () => {
  const core = setup();
  try {
    const t = seedTicket(core, { project: 'nweb', title: '老 Canary' });
    core.tick(MIN);
    core.writer.step(t.id, { to: 'toCanary' });
    const end = core.now();
    core.tick(11 * MIN);
    const d = core.digest.compute(end, core.now(), 'since');
    assert.equal(facts(d, 'nweb').groups.soon.length, 0);
  } finally { core.close(); }
});

test('10 minute reuse, seen moves the start point, today and 24h ranges', () => {
  const core = setup();
  try {
    const a = seedTicket(core, { project: 'nweb', title: '甲' });
    core.tick(MIN);
    const d1 = core.digest.get(OWNER, 'since');
    assert.equal(d1.reused, false);
    assert.equal(d1.stale, false);
    assert.equal(all(d1).length > 0, true);
    core.digest.seen(OWNER, d1.id);
    core.tick(5 * MIN);
    seedTicket(core, { project: 'nweb', title: '乙' });
    const reused = core.digest.get(OWNER, 'since');
    assert.equal(reused.reused, true);
    assert.equal(reused.id, d1.id);
    assert.equal(reused.to, d1.to);
    core.tick(6 * MIN);                                       // 11 minutes after seen: a new digest from d1.to
    const d2 = core.digest.get(OWNER, 'since');
    assert.equal(d2.reused, false);
    assert.equal(d2.from, d1.to);
    assert.deepEqual(all(d2).filter(x => x.kind === 'started').map(x => x.text), ['乙：新建']);
    // another account is independent
    assert.equal(core.digest.get('u2', 'since').from, new Date(Date.parse('2026-11-17T15:00:00Z')).toISOString());
    const today = core.digest.get(OWNER, 'today');
    assert.equal(today.range, 'today');
    assert.equal(all(today).filter(x => x.kind === 'started').length, 2);
    core.tick(25 * 3600_000);
    const h24 = core.digest.get(OWNER, '24h');
    assert.equal(Date.parse(h24.to) - Date.parse(h24.from), 24 * 3600_000);
    assert.equal(all(h24).filter(x => x.kind === 'started').length, 0);
    assert.throws(() => core.digest.get(OWNER, 'week'), { code: 'bad_field' });
    assert.throws(() => core.digest.seen(OWNER, 'nope'), { code: 'not_found' });
    assert.throws(() => core.digest.seen('u2', d1.id), { code: 'not_found' });
    void a;
  } finally { core.close(); }
});

test('history by day, newest first, only seen ones', () => {
  const core = setup();
  try {
    seedTicket(core, { project: 'nweb', title: '甲' });
    core.tick(MIN);
    const d1 = core.digest.get(OWNER, 'since');
    core.digest.seen(OWNER, d1.id);
    core.tick(11 * MIN);
    seedTicket(core, { project: 'nweb', title: '乙' });
    const d2 = core.digest.get(OWNER, 'since');
    core.digest.seen(OWNER, d2.id);
    core.digest.get(OWNER, 'today');                          // never marked seen: not in history
    const day = jstDay(core.now());
    const h = core.digest.history(OWNER, day);
    assert.deepEqual(h.items.map(x => x.id), [d2.id, d1.id]);
    assert.ok(h.items[0].seenAt);
    assert.deepEqual(core.digest.days(OWNER), { days: [day] });
    core.tick(24 * 3600_000);
    assert.deepEqual(core.digest.history(OWNER, day).items.length, 2);
    assert.equal(core.digest.history(OWNER, jstDay(core.now())).items.length, 0);
    assert.throws(() => core.digest.history(OWNER, '2026/11/22'), { code: 'bad_field' });
  } finally { core.close(); }
});

test('draft: debounced background recompute, factsRev, stale draft recomputed on read', async () => {
  const core = setup({ digestDebounceMs: 30 });
  try {
    const first = core.digest.draft();
    assert.equal(first.factsRev, 1);
    seedTicket(core, { project: 'nweb', title: '甲' });
    // nobody asked yet: the stored draft is still the old one until the debounce fires
    assert.equal(core.store.getState('digestDraft').body.totals.started, 0);
    await new Promise(r => setTimeout(r, 120));
    const stored = core.store.getState('digestDraft');
    assert.equal(stored.body.totals.started, 1);
    assert.equal(stored.rev, 2);
    // within 2 minutes GET returns the stored one without recomputing
    assert.equal(core.digest.draft().id, stored.body.id);
    // older than 2 minutes: recomputed on the spot, same facts keep the revision
    core.tick(3 * MIN);
    const re = core.digest.draft();
    assert.equal(re.factsRev, 2);
    assert.ok(Date.parse(re.to) > Date.parse(stored.body.to));
    // pure compute stays well inside 300 ms even with a few hundred tickets
    for (let i = 0; i < 300; i++) seedTicket(core, { project: i % 2 ? 'nweb' : 'developer', title: `批量 ${i}` });
    const t = performance.now();
    core.digest.compute(Date.parse('2026-11-17T15:00:00Z'), core.now(), 'since');
    assert.ok(performance.now() - t < 300, `compute took ${performance.now() - t} ms`);
  } finally { core.close(); }
});

test('prose validation: key set, length, numbers, factsRev; valid prose is kept until facts change', () => {
  const core = setup();
  try {
    seedTicket(core, { project: 'nweb', title: '甲' });
    seedTicket(core, { project: 'developer', title: '乙' });
    core.tick(MIN);
    const d = core.digest.draft();
    const ids = all(d).map(x => x.id);
    assert.equal(ids.length, 2);
    const ok = () => ({ factsRev: d.factsRev, summary: '新开了 2 件', items: Object.fromEntries(ids.map(i => [i, `一句话 ${i}`])), model: 'test' });
    const bad = body => assert.throws(() => core.digest.putProse(d.id, body), { status: 422, code: 'bad_prose' });
    bad({ ...ok(), items: { ...ok().items, 'started:T-999': '多一条' } });                       // one too many
    bad({ ...ok(), items: Object.fromEntries(ids.slice(1).map(i => [i, 'x'])) });                // one too few
    bad({ ...ok(), summary: '新开了 3 件' });                                                    // number not in totals
    bad({ ...ok(), summary: '字'.repeat(161) });
    bad({ ...ok(), items: Object.fromEntries(ids.map(i => [i, '字'.repeat(61)])) });
    bad({ ...ok(), factsRev: d.factsRev + 1 });
    bad({ ...ok(), extra: 1 });
    assert.equal(core.digest.draft().prose, null);                                              // nothing stored by the failed attempts
    const done = core.digest.putProse(d.id, ok());
    assert.equal(done.prose.model, 'test');
    assert.equal(core.digest.draft().prose.summary, '新开了 2 件');
    assert.equal(core.digest.get(OWNER, 'since').prose.summary, '新开了 2 件');
    core.tick(3 * MIN);
    assert.equal(core.digest.draft().prose.summary, '新开了 2 件');                              // time only: prose survives
    seedTicket(core, { project: 'tydd', title: '丙' });
    core.digest.recomputeDraft();
    const next = core.digest.draft();
    assert.equal(next.factsRev, d.factsRev + 1);
    assert.equal(next.prose, null);                                                             // facts changed: old prose void
    assert.throws(() => core.digest.putProse(d.id, ok()), { status: 422 });                    // old digest id
    assert.throws(() => core.digest.putProse('dr-nothing', ok()), { code: 'not_found' });
  } finally { core.close(); }
});

test('digest never queues a push, a chat message, an inbox item or an unread count', () => {
  const core = setup();
  try {
    seedTicket(core, { project: 'nweb', title: '甲' });
    const before = [core.db.prepare('SELECT count(*) n FROM nweb_collab_inbox').get().n, core.db.prepare('SELECT count(*) n FROM nweb_collab_message').get().n,
      core.service.counts().unread, core.events.length];
    const d = core.digest.get(OWNER, 'since');
    core.digest.seen(OWNER, d.id);
    core.digest.draft();
    core.digest.recomputeDraft();
    core.digest.putProse(core.digest.draft().id, { factsRev: core.digest.draft().factsRev, summary: '一件', items: Object.fromEntries(all(core.digest.draft()).map(x => [x.id, '句'])), model: 'm' });
    assert.deepEqual([core.db.prepare('SELECT count(*) n FROM nweb_collab_inbox').get().n, core.db.prepare('SELECT count(*) n FROM nweb_collab_message').get().n,
      core.service.counts().unread, core.events.length], before);
  } finally { core.close(); }
});

test('change log is append-only and records step, state, close and lane changes; import is baseline, not history', () => {
  const core = setup();
  try {
    const a = seedTicket(core, { project: 'nweb', title: '甲' });
    core.tick(MIN);
    core.writer.step(a.id, { done: { summary: 'x' } });
    lane(core, a.id, 'L1', { state: 'doing' });
    lane(core, a.id, 'L1', { state: 'done', phase: 'merge' });
    core.writer.step(a.id, { close: true });
    const rows = core.db.prepare('SELECT kind,lane_id,from_v,to_v FROM nweb_collab_change ORDER BY id').all();
    assert.deepEqual(rows.map(r => [r.kind, r.lane_id, r.from_v, r.to_v]), [
      ['created', null, null, 'intake'], ['step', null, 'intake', 'research'], ['lane_new', 'L1', null, 'doing'],
      ['lane_state', 'L1', 'doing', 'done'], ['lane_phase', 'L1', null, 'merge'], ['close', null, 'run', 'done'],
    ]);
  } finally { core.close(); }
  const core2 = setup();
  try {
    const now = core2.db.prepare('SELECT count(*) n FROM nweb_collab_change').get().n;
    core2.store.silent = true;
    core2.writer.ticket(null, { project: 'nweb', title: '导入的', said: ['x'], result: 'r' }, true);
    core2.store.silent = false;
    core2.store.bumpVersion();
    assert.equal(core2.db.prepare('SELECT count(*) n FROM nweb_collab_change').get().n, now);
    assert.equal(core2.db.prepare('SELECT count(*) n FROM nweb_collab_snap').get().n, 1);
  } finally { core2.close(); }
});
