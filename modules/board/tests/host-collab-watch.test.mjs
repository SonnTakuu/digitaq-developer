// T-088: card notifications with answer buttons (lock screen / Apple Watch) and the board Live Activity.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily, say, sendVoice } from './fixtures/host.mjs';
import { cardButtons, MAX_ACTIONS } from '../server/collab/push-actions.mjs';
import { LIVE_RENEW_AFTER_MS } from '../server/collab/live.mjs';

const TOKEN = 'ab'.repeat(32);
const TOPIC = 'life.example.app';

async function setup({ now } = {}) {
  const family = await hostFamily(now ? { now } : {});
  const calls = [];
  const live = [];
  const enable = (outcome = () => ({ result: 'ok' })) => {
    Object.defineProperty(family.app.push, 'enabled', { value: true, configurable: true });
    family.app.push.background = (fn) => fn();
    family.app.push.notify = (...args) => { calls.push(args); };
    family.app.push.sendLive = async (device, aps, options) => { live.push({ device, aps, options }); return outcome(device, aps); };
  };
  family.config.apns = { enabled: true, topics: [TOPIC] };
  family.reopen();
  enable();
  assert.equal((await family.pm('POST', '/projects', { opId: family.op(), id: 'nweb', name: 'NWEB' })).status, 201);
  const ticket = (await family.pm('POST', '/tickets', { opId: family.op(), project: 'nweb', title: '手表合成工单' })).body.ticket;
  const issue = (extra = {}) => family.pm('POST', '/cards', { opId: family.op(), ticket: ticket.id, kind: 'plan', todo: '请确认', ifNot: '暂停', try: { none: '无需试' }, advance: false, ...extra });
  return { family, calls, live, ticket, issue, enable };
}

test('a single pending card is pushed with its buttons: recommended answer first, reply last, at most four', async (t) => {
  const { family, calls, issue } = await setup();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const card = (await issue()).body.card;
    t.mock.timers.tick(60_000);
    assert.equal(calls.length, 1);
    const native = calls[0][2].native;
    assert.equal(native.category, 'dd.reply');
    assert.equal(native.mutable, true);
    assert.equal(native.card.id, card.id);
    assert.equal(native.card.rev, card.rev);
    assert.deepEqual(native.card.acts.map(a => [a.id, a.t, a.ok, Boolean(a.input)]), [
      [`${card.id}:0`, '通过', true, false],
      [`${card.id}:1`, '要修改…', false, true],
      [`${card.id}:r`, '回复', undefined, true],
    ]);
    assert.deepEqual(native.reply.ref, { kind: 'card', id: card.id, noteOnly: true });
    assert.equal(typeof native.reply.conv, 'string');
  } finally {
    family.close();
  }
});

test('choice buttons put the PM recommendation first and send the rest to the board when they do not fit', () => {
  const options = ['甲', '乙', '丙', '丁'].map((title, i) => ({ key: `k${i}`, title, rec: i === 2 }));
  const buttons = cardButtons({ kind: 'plan', reply: { mode: 'choice', options } });
  assert.deepEqual(buttons.map(b => b.t), ['丙', '甲', '打开看板']);
  assert.equal(buttons[0].choice, 'k2');
  assert.ok(buttons.length <= MAX_ACTIONS - 1);
  const three = cardButtons({ kind: 'plan', reply: { mode: 'choice', options: options.slice(0, 3) } });
  assert.deepEqual(three.map(b => b.t), ['丙', '甲', '乙']);
  assert.deepEqual(cardButtons({ kind: 'release', reply: { mode: 'pass' } }).map(b => b.t), ['通过', '要修改…']);
  assert.deepEqual(cardButtons({ kind: 'release', reply: { mode: 'approve' } }).map(b => b.t), ['通过', '要修改…']);
  assert.deepEqual(cardButtons({ kind: 'dev', reply: { mode: 'approve' } }).map(b => b.t), ['批准放出', '先别放…']);
  assert.deepEqual(cardButtons({ kind: 'close', reply: { mode: 'close' } }).map(b => b.t), ['用上了，结单', '还差…']);
  assert.deepEqual(cardButtons({ kind: 'plan', reply: { mode: 'yesno', items: [] } }).map(b => b.t), ['打开看板']);
});

test('consecutive cards each carry their own answer buttons without waiting', async (t) => {
  const { family, calls, issue } = await setup();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const other = (await family.pm('POST', '/tickets', { opId: family.op(), project: 'nweb', title: '第二张工单' })).body.ticket;
    const first = (await issue()).body.card;
    const second = (await issue({ ticket: other.id })).body.card;
    assert.deepEqual(calls.map(call => call[2].native.card.id), [first.id, second.id]);
    assert.notEqual(calls[0][2].tag, calls[1][2].tag);
    t.mock.timers.tick(60_000);
    assert.equal(calls.length, 2);
  } finally {
    family.close();
  }
});

test('a pushed button answers through the existing reply route', async (t) => {
  const { family, calls, issue } = await setup();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const first = (await issue()).body.card;
    t.mock.timers.tick(60_000);
    const { card } = calls[0][2].native;
    // The first (recommended) button: ok=true with the card revision from the push.
    const ok = card.acts[0];
    const answered = await family.owner.req('POST', `/api/collab/cards/${card.id}/reply`, { json: { clientId: 'watch-answer-0001', rev: card.rev, ok: ok.ok } });
    assert.equal(answered.status, 200, JSON.stringify(answered.body));
    const state = family.db.prepare('SELECT state FROM nweb_collab_card WHERE id=?').get(first.id).state;
    assert.equal(state, 'answered');
    // A second press on another device sees the existing conflict answer (the app turns it into a failure notice).
    const again = await family.owner.req('POST', `/api/collab/cards/${card.id}/reply`, { json: { clientId: 'watch-answer-0002', rev: card.rev, ok: true } });
    assert.equal(again.status, 409);
  } finally {
    family.close();
  }
});

test('a reply typed on the watch is a message bound to the card and holds it for the PM (T-103); buttons then answer card_held', async (t) => {
  const { family, calls, issue } = await setup();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const first = (await issue()).body.card;
    t.mock.timers.tick(60_000);
    const { card, reply } = calls[0][2].native;
    const note = await say(family.owner, reply.conv, '手表上说的一句', { collabRef: reply.ref });
    assert.equal(note.status, 201, JSON.stringify(note.body));
    const state = family.db.prepare('SELECT state FROM nweb_collab_card WHERE id=?').get(first.id).state;
    assert.equal(state, 'held');
    const line = family.db.prepare('SELECT ctx_kind,ctx_id,text FROM nweb_collab_line WHERE msg_uid=?').get(note.body.message.id);
    assert.deepEqual({ ...line }, { ctx_kind: 'card', ctx_id: first.id, text: '手表上说的一句' });
    const press = await family.owner.req('POST', `/api/collab/cards/${card.id}/reply`, { json: { clientId: 'watch-answer-0003', rev: card.rev, ok: card.acts[0].ok } });
    assert.equal(press.status, 409);
    assert.equal(press.body.error.code, 'card_held');
  } finally {
    family.close();
  }
});

test('Live Activity tokens: owner registers them, invalid ones are refused, updates carry counts and the latest ticket', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { family, live, issue } = await setup();
  t.mock.timers.tick(5_000);   // setup's own board changes
  await new Promise(r => setImmediate(r));
  try {
    const bad = await family.owner.req('POST', '/api/collab/live/tokens', { json: { kind: 'activity', token: 'zz', env: 'sandbox', topic: TOPIC } });
    assert.equal(bad.status, 400);
    const wrongTopic = await family.owner.req('POST', '/api/collab/live/tokens', { json: { kind: 'activity', token: TOKEN, env: 'sandbox', topic: 'other.app' } });
    assert.equal(wrongTopic.status, 400);
    const member = await family.member.req('POST', '/api/collab/live/tokens', { json: { kind: 'activity', token: TOKEN, env: 'sandbox', topic: TOPIC } });
    assert.equal(member.status, 404);
    const current = await family.owner.req('GET', '/api/collab/live');
    assert.equal(current.status, 200);
    assert.deepEqual(Object.keys(current.body.state).sort(), ['at', 'latest', 'running', 'waiting']);
    const ok = await family.owner.req('POST', '/api/collab/live/tokens', { json: { kind: 'activity', token: TOKEN, env: 'sandbox', topic: TOPIC, activityId: 'A1B2' } });
    assert.equal(ok.status, 200);
    t.mock.timers.tick(5_000);
    await new Promise(r => setImmediate(r));
    assert.equal(live.length, 1);
    assert.equal(live[0].aps.event, 'update');
    assert.equal(live[0].device.topic, TOPIC);
    assert.equal(live[0].options.priority, 5);
    // Pending count changes bypass any routine update delay.
    const other = (await family.pm('POST', '/tickets', { opId: family.op(), project: 'nweb', title: '第二张工单' })).body.ticket;
    await issue();
    await issue({ ticket: other.id });
    t.mock.timers.tick(0);
    await new Promise(r => setImmediate(r));
    assert.equal(live.length, 2);
    assert.equal(live[1].aps['content-state'].waiting, 2);
    assert.equal(live[1].options.priority, 10);
    assert.deepEqual(live[1].aps.alert, { title: '待处理', body: '第二张工单' });
    assert.match(live[1].aps['content-state'].latest, /^T-\d+ .*(手表合成工单|第二张工单)$/);
    // Nothing changed: no extra push.
    await family.app.collab.live.flush();
    assert.equal(live.length, 2);
  } finally {
    family.close();
  }
});

test('the Live Activity carries the latest ticket\'s pending card id (watch deep link) and none when that ticket has no card', async () => {
  let clock = Date.now();
  const { family, ticket, issue } = await setup({ now: () => (clock += 1000) });
  try {
    assert.equal(family.app.collab.live.state().cardId, undefined);
    const card = (await issue()).body.card;
    assert.equal(family.app.collab.live.state().cardId, card.id);
    await family.pm('POST', '/tickets', { opId: family.op(), project: 'nweb', title: '没有卡的新工单' });
    assert.equal(family.app.collab.live.state().cardId, undefined);
    assert.equal(ticket.id, card.ticket);
  } finally {
    family.close();
  }
});

test('a rotated activity token keeps the activity start time, so the 8-hour renewal is not reset', async () => {
  let clock = Date.now();
  const { family, live } = await setup({ now: () => clock });
  try {
    const reg = (token) => family.owner.req('POST', '/api/collab/live/tokens', { json: { kind: 'activity', token, env: 'sandbox', topic: TOPIC, activityId: 'A1B2' } });
    assert.equal((await reg(TOKEN)).status, 200);
    const first = family.db.prepare("SELECT started_ms FROM nweb_collab_live WHERE kind='activity'").get().started_ms;
    clock += 3600_000;
    assert.equal((await reg('ef'.repeat(32))).status, 200);
    const rows = family.db.prepare("SELECT token,started_ms FROM nweb_collab_live WHERE kind='activity'").all();
    assert.deepEqual(rows.map(r => ({ ...r })), [{ token: 'ef'.repeat(32), started_ms: first }]);
    // The token rotation does not extend the original activity's lifetime.
    clock = first + LIVE_RENEW_AFTER_MS;
    live.length = 0;
    await family.app.collab.live.flush();
    assert.deepEqual(live.map(c => c.aps.event), ['end']);
    assert.equal(live[0].device.token, 'ef'.repeat(32));
  } finally {
    family.close();
  }
});

test('the watch view: board numbers, every waiting card with all of its buttons, and the PM chat to talk to', async () => {
  const { family, issue } = await setup();
  try {
    const plan = (await issue()).body.card;
    const options = ['甲', '乙', '丙', '丁', '戊'].map((title, i) => ({ key: `k${i}`, title, rec: i === 3 }));
    const other = (await family.pm('POST', '/tickets', { opId: family.op(), project: 'nweb', title: '第二张工单' })).body.ticket;
    const issued = await issue({ ticket: other.id, reply: { mode: 'choice', options } });
    assert.equal(issued.status, 201, JSON.stringify(issued.body));
    const choice = issued.body.card;
    const r = await family.owner.req('GET', '/api/collab/watch');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.state.waiting, 2);
    assert.equal(r.body.cards.length, 2);
    assert.equal(typeof r.body.conv, 'string');
    const byId = Object.fromEntries(r.body.cards.map(c => [c.id, c]));
    assert.equal(byId[plan.id].title, '手表合成工单');
    assert.equal(byId[plan.id].todo, '请确认');
    assert.equal(byId[plan.id].rev, plan.rev);
    assert.deepEqual(byId[plan.id].acts.map(a => [a.id, a.t, a.ok, Boolean(a.input)]), [[`${plan.id}:0`, '通过', true, false], [`${plan.id}:1`, '要修改…', false, true]]);
    // All five choices fit on the watch (the notification shows two plus "open the board"); recommended first.
    assert.deepEqual(byId[choice.id].acts.map(a => a.t), ['丁', '甲', '乙', '丙', '戊']);
    assert.equal(byId[choice.id].acts[0].choice, 'k3');
    // Answering one through the existing route takes it off the watch list.
    const done = await family.owner.req('POST', `/api/collab/cards/${choice.id}/reply`, { json: { clientId: 'watch-app-0001', rev: choice.rev, ok: true, choice: 'k3' } });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    const after = await family.owner.req('GET', '/api/collab/watch');
    assert.deepEqual(after.body.cards.map(c => c.id), [plan.id]);
    assert.equal(after.body.state.waiting, 1);
    // Other users do not see it.
    assert.equal((await family.member.req('GET', '/api/collab/watch')).status, 404);
  } finally {
    family.close();
  }
});

test('exact watch card is owner-only, complete, and read-only after answer or withdrawal', async () => {
  const { family, issue } = await setup();
  try {
    const options = Array.from({ length: 6 }, (_, i) => ({ key: `k${i}`, title: `Option ${i} with a title longer than a notification`, sub: `Reason ${i}`, rec: i === 5 }));
    const card = (await issue({ reply: { mode: 'choice', options } })).body.card;
    const path = `/api/collab/watch/cards/${card.id}`;
    const get = () => family.owner.req('GET', path);
    const initial = await get();
    assert.equal(initial.status, 200);
    assert.equal(initial.body.id, card.id);
    assert.deepEqual(initial.body.reply.options, options);
    assert.equal((await family.member.req('GET', path)).status, 404);
    assert.equal((await family.owner.req('GET', path + '0')).status, 404);
    assert.equal((await family.owner.req('POST', `/api/collab/cards/${card.id}/reply`, { json: { clientId: 'watchapp-choice-test', rev: card.rev, ok: true, choice: 'k5' } })).status, 200);
    const answered = (await get()).body;
    assert.equal(answered.state, 'answered'); assert.deepEqual(answered.acts, []); assert.equal(answered.answer.choice, 'k5');
    const other = (await issue()).body.card;
    assert.equal((await family.pm('POST', `/cards/${other.id}/withdraw`, { opId: family.op(), reason: '合成测试收回' })).status, 200);
    const withdrawn = (await family.owner.req('GET', `/api/collab/watch/cards/${other.id}`)).body;
    assert.equal(withdrawn.state, 'withdrawn'); assert.deepEqual(withdrawn.acts, []); assert.equal(withdrawn.withdrawReason, '合成测试收回');
  } finally { family.close(); }
});

test('T-137: the watch 打回 button carries the web label, and a voice message with that card ref holds the card at once', async () => {
  const { family, issue } = await setup();
  try {
    const plan = (await issue()).body.card;
    const other = (await family.pm('POST', '/tickets', { opId: family.op(), project: 'nweb', title: '第二张工单' })).body.ticket;
    const done = (await issue({ ticket: other.id, reply: { mode: 'done' } })).body.card;
    const view = (await family.owner.req('GET', '/api/collab/watch')).body;
    const no = (id) => view.cards.find(c => c.id === id).acts.find(a => a.ok === false);
    assert.equal(no(plan.id).label, 'fix');
    assert.equal(no(done.id).label, 'stuck');
    assert.equal(view.cards.find(c => c.id === plan.id).acts.find(a => a.ok === true).label, undefined);
    const sent = await sendVoice(family.owner, view.conv, { extra: { clientId: 'watchapp-t137-voice-0001', collabRef: { kind: 'card', id: plan.id, label: no(plan.id).label } } });
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    assert.equal(family.db.prepare('SELECT state FROM nweb_collab_card WHERE id=?').get(plan.id).state, 'held');
    const hold = family.app.collab.store.getState(`hold:${plan.id}`);
    assert.equal(hold.label, 'fix');
    assert.deepEqual(hold.items.map(i => [i.input, i.msgUid]), [['voice', sent.body.message.id]]);
    // The same clientId again (a watch retry after a lost reply) does not add a second hold item.
    const again = await sendVoice(family.owner, view.conv, { extra: { clientId: 'watchapp-t137-voice-0001', collabRef: { kind: 'card', id: plan.id, label: 'fix' } } });
    assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.equal(family.app.collab.store.getState(`hold:${plan.id}`).items.length, 1);
    assert.deepEqual((await family.owner.req('GET', '/api/collab/watch')).body.cards.map(c => c.id), [done.id]);
  } finally {
    family.close();
  }
});

test('expiry alone ends the old activity without starting another; dead tokens are dropped', async () => {
  let clock = Date.now();
  const { family, live, enable } = await setup({ now: () => clock });
  try {
    for (const kind of ['activity', 'start']) {
      const r = await family.owner.req('POST', '/api/collab/live/tokens', { json: { kind, token: kind === 'start' ? 'cd'.repeat(32) : TOKEN, env: 'sandbox', topic: TOPIC } });
      assert.equal(r.status, 200);
    }
    clock += LIVE_RENEW_AFTER_MS;
    live.length = 0;
    await family.app.collab.live.flush();
    assert.deepEqual(live.map(c => c.aps.event), ['end']);
    assert.equal('alert' in live[0].aps, false);
    assert.equal(family.db.prepare("SELECT count(*) n FROM nweb_collab_live WHERE kind='activity'").get().n, 0);
    // APNs says the start token is gone: it is removed.
    enable(() => ({ result: 'remove', status: 410 }));
    const again = await family.owner.req('POST', '/api/collab/live/tokens', { json: { kind: 'activity', token: TOKEN, env: 'sandbox', topic: TOPIC } });
    assert.equal(again.status, 200);
    await family.app.collab.live.flush({ force: true });
    assert.equal(family.db.prepare("SELECT count(*) n FROM nweb_collab_live WHERE kind='activity'").get().n, 0);
    const removed = await family.owner.req('POST', '/api/collab/live/tokens/remove', { json: { token: 'cd'.repeat(32) } });
    assert.deepEqual(removed.body, { ok: true, removed: 1 });
  } finally {
    family.close();
  }
});

test('pending growth without a live activity sends at most one start, with the card title and no sound', async () => {
  const { family, live, issue } = await setup();
  try {
    for (const [env, token] of [['sandbox', TOKEN], ['production', 'cd'.repeat(32)]]) {
      await family.owner.req('POST', '/api/collab/live/tokens', { json: { kind: 'start', token, env, topic: TOPIC } });
    }
    await issue();
    await family.app.collab.live.flush();
    await family.app.collab.live.flush();
    const other = (await family.pm('POST', '/tickets', { opId: family.op(), project: 'nweb', title: '第二张工单' })).body.ticket;
    await issue({ ticket: other.id });
    await family.app.collab.live.flush();
    assert.equal(live.length, 1);
    const { aps } = live[0];
    assert.equal(aps.event, 'start');
    assert.equal(aps['attributes-type'], 'BoardActivityAttributes');
    assert.equal(aps.attributes.startedAt, aps.timestamp);
    assert.equal(aps['input-push-token'], 1);
    assert.deepEqual(aps.alert, { title: '待处理', body: '手表合成工单' });
    assert.equal('sound' in aps, false);
  } finally { family.close(); }
});

test('a new activity ends and removes only its same-topic, same-environment predecessor', async () => {
  const { family, live } = await setup();
  try {
    const reg = (token, activityId, env = 'sandbox') => family.owner.req('POST', '/api/collab/live/tokens', { json: { kind: 'activity', env, topic: TOPIC, token, activityId } });
    const newest = '01'.repeat(32), production = '02'.repeat(32);
    assert.equal((await reg(TOKEN, 'old')).status, 200);
    assert.equal((await reg(production, 'other', 'production')).status, 200);
    assert.equal((await reg(newest, 'new')).status, 200);
    const rows = family.db.prepare("SELECT token FROM nweb_collab_live WHERE kind='activity' ORDER BY id").all();
    assert.deepEqual(rows.map(r => r.token), [production, newest]);
    const ends = live.filter(p => p.aps.event === 'end');
    assert.deepEqual(ends.map(p => p.device.token), [TOKEN]);
    assert.ok(ends[0].aps['dismissal-date'] <= ends[0].aps.timestamp);
  } finally { family.close(); }
});

test('expiry of a legacy duplicate does not cause a start while a fresh activity exists', async () => {
  const clock = Date.now();
  const { family, live, issue } = await setup({ now: () => clock });
  try {
    const reg = (kind, token) => family.owner.req('POST', '/api/collab/live/tokens', { json: { kind, token, env: 'sandbox', topic: TOPIC } });
    await reg('start', 'cd'.repeat(32));
    await reg('activity', TOKEN);
    await family.app.collab.live.flush();
    family.db.prepare(`INSERT INTO nweb_collab_live (user_id, kind, token, env, topic, started_ms, updated_ms)
      SELECT user_id, kind, ?, env, topic, ?, ? FROM nweb_collab_live WHERE token=?`).run('ef'.repeat(32), clock - LIVE_RENEW_AFTER_MS, clock, TOKEN);
    live.length = 0;
    await issue();
    await family.app.collab.live.flush();
    assert.deepEqual(live.map(p => p.aps.event).sort(), ['end', 'update']);
    assert.equal(live.find(p => p.aps.event === 'update').device.token, TOKEN);
    assert.equal(live.find(p => p.aps.event === 'update').aps.alert?.body, '手表合成工单');
  } finally { family.close(); }
});

test('pending changes bypass the throttle; a decrease and routine progress are quiet', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let clock = Date.now();
  const { family, live, issue } = await setup({ now: () => clock });
  try {
    const board = family.app.collab.live;
    await family.owner.req('POST', '/api/collab/live/tokens', { json: { kind: 'activity', token: TOKEN, env: 'sandbox', topic: TOPIC } });
    await board.flush();
    live.length = 0;
    clock += 1000;
    const first = (await issue()).body.card;
    await board.flush();
    assert.equal(live[0].aps.alert?.body, '手表合成工单');
    clock += 1000;
    await family.owner.req('POST', `/api/collab/cards/${first.id}/reply`, { json: { clientId: 'live-quiet-reply', rev: first.rev, ok: true } });
    await board.flush();
    assert.equal(live[1].aps['content-state'].waiting, 0);
    assert.equal('alert' in live[1].aps || 'sound' in live[1].aps, false);
    await family.pm('POST', '/tickets', { opId: family.op(), project: 'nweb', title: '普通进度' });
    clock += 59_999;
    t.mock.timers.tick(59_999);
    assert.equal(live.length, 2);
    clock += 1;
    t.mock.timers.tick(1);
    assert.equal(live.length, 3);
    assert.match(live[2].aps['content-state'].latest, /普通进度/);
    assert.equal('alert' in live[2].aps || 'sound' in live[2].aps, false);
  } finally { family.close(); }
});
