import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily } from './fixtures/host.mjs';

const MIN = 60_000;

async function setup() {
  const clock = { t: Date.parse('2026-12-05T12:00:00Z') };
  const family = await hostFamily({ now: () => clock.t });
  const calls = [];
  Object.defineProperty(family.app.push, 'enabled', { value: true, configurable: true });
  family.app.push.background = fn => fn();
  family.app.push.notify = (...args) => { calls.push(args); };
  const svPoll = () => family.pm('GET', '/inbox?conv=supervisor&state=new');
  const presence = async () => (await family.owner.req('GET', '/api/collab')).body.svPresence;
  return { family, clock, calls, svPoll, presence };
}

test('never seen: offline without a time, and nothing is pushed', async () => {
  const { family, clock, calls, presence } = await setup();
  try {
    assert.deepEqual(await presence(), { online: false, lastSeenAt: null });
    clock.t += 30 * MIN;
    assert.equal(family.app.collab.supervisor.watch(), false);
    assert.equal(calls.length, 0);
  } finally { await family.close?.(); }
});

test('the Supervisor inbox poll is the heartbeat: online within 90 s, offline with the last time after', async () => {
  const { family, clock, svPoll, presence } = await setup();
  try {
    await svPoll();
    assert.equal((await presence()).online, true);
    clock.t += 89_000;
    assert.equal((await presence()).online, true);
    clock.t += 2_000;
    const p = await presence();
    assert.equal(p.online, false);
    assert.equal(p.lastSeenAt, '2026-12-05T12:00:00.000Z');
    // the PM's poll is not the Supervisor's heartbeat
    await family.pm('GET', '/inbox?state=new');
    assert.equal((await presence()).online, false);
  } finally { await family.close?.(); }
});

test('offline > 5 min: one push per outage; back: one "recovered" push; a second outage pushes again', async () => {
  const { family, clock, calls, svPoll, presence } = await setup();
  const sv = family.app.collab.supervisor;
  try {
    await svPoll();
    clock.t += 5 * MIN - 1000;
    assert.equal(sv.watch(), false, 'not yet 5 minutes');
    clock.t += 2000;
    assert.equal(sv.watch(), true);
    assert.equal(sv.watch(), false, 'same outage, once');
    clock.t += 30 * MIN;
    assert.equal(sv.watch(), false);
    assert.equal(calls.length, 1);
    assert.equal(calls[0][1], 'chat.assistant');
    assert.match(calls[0][2].text, /离线/);
    assert.equal(calls[0][2].senderName, 'Supervisor');
    assert.equal(calls[0][2].title, 'Supervisor');
    assert.equal((await presence()).online, false);

    await svPoll();
    assert.equal((await presence()).online, true);
    assert.equal(calls.length, 2);
    assert.match(calls[1][2].text, /已恢复/);
    await svPoll();
    assert.equal(calls.length, 2, 'recovered is pushed once');

    clock.t += 6 * MIN;
    assert.equal(sv.watch(), true);
    assert.equal(calls.length, 3);
  } finally { await family.close?.(); }
});

test('a short drop under 5 minutes pushes nothing, not even on recovery', async () => {
  const { family, clock, calls, svPoll } = await setup();
  try {
    await svPoll();
    clock.t += 4 * MIN;
    family.app.collab.supervisor.watch();
    await svPoll();
    assert.equal(calls.length, 0);
  } finally { await family.close?.(); }
});
