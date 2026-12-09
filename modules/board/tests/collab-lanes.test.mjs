import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collabCore, seedProject, seedTicket } from './fixtures/collab.mjs';

function setup() {
  const core = collabCore();
  seedProject(core);
  const id = seedTicket(core).id;
  return { ...core, id };
}
const lane = (core, id) => core.service.ticketView(id, { pm: true }).lanes[0];
const base = { kind: 'hermes', ref: 't_1', title: '开发', assignee: '开发', state: 'doing', note: '做着' };

test('lane new fields round-trip, heartbeat does not touch ticket updatedAt, changedAt only on real change', () => {
  const core = setup();
  try {
    const { writer, service, id, setClock } = core;
    writer.lane(id, 'L1', { ...base, startedAt: '2026-11-18T00:00:00Z', heartbeatAt: '2026-11-18T00:00:00Z', queueAhead: 2, phase: 'build', model: 'gpt-6.2-sol' });
    let l = lane(core, id);
    assert.equal(l.startedAt, '2026-11-18T00:00:00.000Z');
    assert.equal(l.queueAhead, 2); assert.equal(l.phase, 'build'); assert.equal(l.syncedAt, null);
    const t0 = service.ticketView(id, { pm: true });
    assert.equal(t0.laneChangedAt, l.changedAt);
    core.tick(60_000);
    writer.lane(id, 'L1', { ...base, heartbeatAt: '2026-11-18T00:01:00Z', queueAhead: 1, synced: true });
    l = lane(core, id);
    const t1 = service.ticketView(id, { pm: true });
    assert.equal(l.changedAt, t0.laneChangedAt, 'heartbeat keeps changedAt');
    assert.equal(t1.updatedAt, t0.updatedAt, 'heartbeat keeps ticket updatedAt');
    assert.equal(t1.rev, t0.rev + 1);
    assert.equal(l.queueAhead, 1); assert.equal(l.phase, 'build'); assert.equal(l.startedAt, '2026-11-18T00:00:00.000Z');
    assert.equal(l.model, 'gpt-6.2-sol', 'heartbeat keeps model');
    assert.ok(l.syncedAt);
    const synced = l.syncedAt;
    core.tick(60_000);
    writer.lane(id, 'L1', { ...base, heartbeatAt: '2026-11-18T00:02:00Z' });
    assert.equal(lane(core, id).syncedAt, synced, 'no synced flag keeps syncedAt');
    core.tick(60_000);
    writer.lane(id, 'L1', { ...base, phase: 'review' });
    const t2 = service.ticketView(id, { pm: true });
    assert.notEqual(lane(core, id).changedAt, t0.laneChangedAt);
    assert.equal(t2.laneChangedAt, lane(core, id).changedAt);
    assert.notEqual(t2.updatedAt, t0.updatedAt);
    assert.equal(service.ticketView(id).lanes[0].phase, 'review');
    assert.equal(service.ticketView(id).lanes[0].note, '做着', 'owner view carries the lane note');
    assert.equal(service.ticketView(id).lanes[0].ref, undefined, 'owner view hides ref');
  } finally { core.close(); }
});

test('lane new fields are validated; no lanes means laneChangedAt null', () => {
  const core = setup();
  try {
    const { writer, service, id } = core;
    assert.equal(service.ticketView(id, { pm: true }).laneChangedAt, null);
    for (const bad of [{ phase: 'x' }, { queueAhead: 1000 }, { queueAhead: 1.5 }, { synced: false }, { heartbeatAt: 'nope' }, { model: 1 }])
      assert.throws(() => writer.lane(id, 'L1', { ...base, ...bad }), e => e.code === 'bad_field');
  } finally { core.close(); }
});

test('T-151: pause and resumeAt round-trip, validate, and a pause change is a real change', () => {
  const core = setup();
  try {
    const { writer, service, id } = core;
    writer.lane(id, 'L1', { ...base, state: 'todo', pause: 'manual', resumeAt: '2026-11-24T09:10:00Z' });
    let l = lane(core, id);
    assert.equal(l.pause, 'manual'); assert.equal(l.resumeAt, '2026-11-24T09:10:00.000Z');
    assert.equal(service.ticketView(id).lanes[0].pause, 'manual', 'owner view carries pause');
    const at = l.changedAt;
    core.tick(60_000);
    writer.lane(id, 'L1', { ...base, state: 'todo', pause: 'manual', resumeAt: '2026-11-24T09:20:00Z' });
    assert.equal(lane(core, id).changedAt, at, 'resume time moving is not a change');
    core.tick(60_000);
    writer.lane(id, 'L1', { ...base, state: 'todo', pause: 'quota' });
    l = lane(core, id);
    assert.notEqual(l.changedAt, at); assert.equal(l.pause, 'quota'); assert.equal(l.resumeAt, '2026-11-24T09:20:00.000Z', 'omitted keeps the old resume time');
    writer.lane(id, 'L1', { ...base, pause: null, resumeAt: null });
    l = lane(core, id);
    assert.equal(l.pause, null); assert.equal(l.resumeAt, null);
    for (const bad of [{ pause: 'x' }, { pause: true }, { resumeAt: 'nope' }])
      assert.throws(() => writer.lane(id, 'L1', { ...base, ...bad }), e => e.code === 'bad_field');
  } finally { core.close(); }
});

test('T-151: served-model receipt round-trips beside the pinned model and reaches the owner view', () => {
  const core = setup();
  try {
    const { writer, service, id } = core;
    writer.lane(id, 'L1', { ...base, model: 'gpt-6.2-sol', run: '41', servedModel: 'claude-opus-5-5', servedRun: '41', servedAt: '2026-11-25T10:00:00Z' });
    let l = service.ticketView(id).lanes[0];
    assert.equal(l.model, 'gpt-6.2-sol', 'pinned model kept as is');
    assert.equal(l.servedModel, 'claude-opus-5-5'); assert.equal(l.run, '41'); assert.equal(l.servedRun, '41');
    assert.equal(l.servedAt, '2026-11-25T10:00:00.000Z');
    writer.lane(id, 'L1', { ...base, run: '42' });
    l = lane(core, id);
    assert.equal(l.run, '42'); assert.equal(l.servedRun, '41', 'old receipt is kept but no longer matches the run');
    writer.lane(id, 'L1', { ...base, servedModel: null, servedRun: null, servedAt: null });
    l = lane(core, id);
    assert.equal(l.servedModel, null); assert.equal(l.servedAt, null);
    for (const bad of [{ servedModel: 1 }, { run: 1 }, { servedAt: 'nope' }])
      assert.throws(() => writer.lane(id, 'L1', { ...base, ...bad }), e => e.code === 'bad_field');
  } finally { core.close(); }
});

test('writing lanes sends no push and adds no unread/chat message', () => {
  const core = setup();
  try {
    const { writer, service, id, db } = core;
    const cnt = () => ['message', 'line', 'card', 'inbox'].map(t => db.prepare(`SELECT count(*) n FROM nweb_collab_${t}`).get().n);
    const before = cnt(); const unread = service.ticketView(id, { pm: true }).unread;
    writer.lane(id, 'L1', { ...base, heartbeatAt: '2026-11-18T00:00:00Z' });
    writer.lane(id, 'L1', { ...base, state: 'done' });
    assert.deepEqual(cnt(), before);
    assert.equal(service.ticketView(id, { pm: true }).unread, unread);
  } finally { core.close(); }
});
