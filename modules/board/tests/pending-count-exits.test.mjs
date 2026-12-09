// t_b641f004: 12 pending cards → every exit of the same data says 12 (board counts = watch/widget/left rail,
// Live Activity state + push content-state, glasses board + summary), and the native widget has no 9-cap.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hostFamily } from './fixtures/host.mjs';

const TOPIC = 'life.example.app';
const N = 12;

test(`${N} pending cards: board, Live Activity (state and push), glasses all give ${N}`, async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const family = await hostFamily();
  const live = [];
  Object.defineProperty(family.app.push, 'enabled', { value: true, configurable: true });
  family.app.push.background = (fn) => fn();
  family.app.push.notify = () => {};
  family.app.push.sendLive = async (device, aps) => { live.push(aps); return { result: 'ok' }; };
  family.config.apns = { enabled: true, topics: [TOPIC] };
  family.reopen();
  Object.defineProperty(family.app.push, 'enabled', { value: true, configurable: true });
  family.app.push.background = (fn) => fn();
  family.app.push.notify = () => {};
  family.app.push.sendLive = async (device, aps) => { live.push(aps); return { result: 'ok' }; };
  try {
    assert.equal((await family.pm('POST', '/projects', { opId: family.op(), id: 'nweb', name: 'NWEB' })).status, 201);
    assert.equal((await family.owner.req('POST', '/api/collab/live/tokens', { json: { kind: 'activity', token: 'ab'.repeat(32), env: 'sandbox', topic: TOPIC, activityId: 'A1' } })).status, 200);
    for (let i = 0; i < N; i++) {
      const ticket = (await family.pm('POST', '/tickets', { opId: family.op(), project: 'nweb', title: `合成工单 ${i}` })).body.ticket;
      const card = await family.pm('POST', '/cards', { opId: family.op(), ticket: ticket.id, kind: 'plan', todo: '请确认', ifNot: '暂停', try: { none: '无需试' }, advance: false });
      assert.equal(card.status, 201);
    }
    t.mock.timers.tick(60_000);
    await new Promise(r => setImmediate(r));
    await family.app.collab.live.flush({ force: true });

    const board = (await family.owner.req('GET', '/api/collab/board?project=all')).body;
    assert.equal(board.counts.cards, N, 'board counts.cards (left rail, watch snapshot, widgets)');
    assert.equal(board.cards.filter(c => c.state === 'pending').length, N, 'board pending list');
    assert.equal(family.app.collab.live.state().waiting, N, 'GET /live state (what the app seeds the Live Activity with)');
    assert.equal(live.at(-1)['content-state'].waiting, N, 'APNs content-state (lock screen, Dynamic Island)');
    const slim = (await family.owner.req('GET', '/api/collab/glasses-board')).body;
    assert.equal(slim.cards.length, N, 'glasses cards');
    assert.equal(slim.summary.pending, N, 'glasses summary');
  } finally {
    family.close();
  }
});

test('native Live Activity: every view prints the real count; only width-limited views cap at 99+', () => {
  const src = readFileSync(new URL('../../../ios/DigitaqDevWidgets/BoardActivityWidget.swift', import.meta.url), 'utf8');
  const from = src.indexOf('private struct BoardCount');
  const to = src.indexOf('private struct SnapshotTime');
  assert.ok(from > 0 && to > from);
  assert.doesNotMatch(src.slice(from, to), /9\+|> ?9\b/, 'BoardCount / BoardActivityView / BoardDetails must not cap the number');
  assert.doesNotMatch(src, /waiting > 9 \? "9\+"/, 'no 9+ cap remains anywhere');
  assert.match(src, /state\.waiting > 99 \? "99\+"/, 'the island mark caps at 99+ (two digits print real, 99+ only past 99)');
});
