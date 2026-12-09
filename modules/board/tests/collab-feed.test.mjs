import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collabCore, seedProject, seedTicket } from './fixtures/collab.mjs';
import { createFeed } from '../server/collab/feed.mjs';

function setup() {
  const core = collabCore();
  seedProject(core);
  const feed = createFeed({ store: core.store, service: core.service });
  return { ...core, feed };
}
const card = { kind: 'plan', todo: '确认方案', ifNot: '暂停', try: { none: '无需试' }, reply: { mode: 'pass' } };
const lane = { kind: 'hermes', ref: 't_1', title: '开发', assignee: '开发', state: 'todo', note: null };

test('feed lists card issue / answer with full card text and his answer, newest first', () => {
  const core = setup();
  try {
    const { writer, service, feed } = core;
    const t = seedTicket(core);
    writer.step(t.id, { to: 'research' });
    const c = writer.card(null, { ticket: t.id, ...card }, true).card;
    core.tick(1000);
    service.replyCard(c.id, { clientId: 'reply-12345678', rev: c.rev, ok: false, text: '不行，重写' });
    const { items } = feed.list({ ticket: t.id });
    const answered = items.find(i => i.action === 'answered');
    assert.equal(answered.who, 'owner');
    assert.match(answered.text, /^退回了方案 卡/);
    assert.equal(answered.cardFull.todo, '确认方案');
    assert.equal(answered.cardFull.answer.text, '不行，重写');
    assert.equal(answered.cardFull.answer.ok, false);
    const issued = items.find(i => i.action === 'card_issued');
    assert.equal(issued.who, 'pm');
    assert.equal(issued.card, 'C-001');
    assert.equal(issued.ticket, t.id);
    assert.equal(issued.cardFull.todo, '确认方案');
    assert.ok(items.indexOf(answered) < items.indexOf(issued), 'newest first');
    const moved = items.find(i => i.action === 'ticket_moved');
    assert.match(moved.text, /（发了方案 卡）/, 'issuing the card moved the step: logged');
    assert.match(answered.text, /工单进到「/, 'answer shows where the ticket went');
    for (let i = 1; i < items.length; i++) assert.ok(items[i - 1].id > items[i].id);
  } finally { core.close(); }
});

test('revise and withdraw events carry the card; withdraw has the reason', () => {
  const core = setup();
  try {
    const { writer, feed } = core;
    const t = seedTicket(core);
    const c = writer.card(null, { ticket: t.id, ...card }, true).card;
    writer.card(c.id, { todo: '改过的待办', try: { none: '无需试' } });
    writer.withdraw(c.id, { reason: '写错了' });
    const { items } = feed.list({});
    assert.match(items.find(i => i.action === 'card_withdrawn').text, /^撤回了方案 卡：写错了/);
    assert.match(items.find(i => i.action === 'card_revised').text, /第 2 版/);
    assert.equal(items.find(i => i.action === 'card_revised').cardFull.todo, '改过的待办');
  } finally { core.close(); }
});

test('step moves, waiting-on changes and direct close are logged; project and ticket filters', () => {
  const core = setup();
  try {
    const { writer, feed } = core;
    seedProject(core, 'other', 'Other');
    const a = seedTicket(core, { title: '甲' });
    const b = seedTicket(core, { title: '乙', project: 'other' });
    writer.step(a.id, { to: 'build', via: 'system' });
    writer.ticket(a.id, { waitingOn: { who: 'owner', note: '看一下' } });
    writer.ticket(a.id, { waitingOn: { who: 'dev', note: null }, via: 'system' });
    assert.throws(() => writer.ticket(a.id, { via: 'bogus' }), e => e.code === 'bad_field');
    writer.step(b.id, { close: true });
    const all = feed.list({}).items;
    const moved = all.find(i => i.action === 'ticket_moved' && i.ticket === a.id);
    assert.equal(moved.who, 'system');
    assert.match(moved.text, /推到「/);
    const waits = all.filter(i => i.action === 'ticket_changed');
    assert.match(waits[1].text, /改为待产品负责人处理：看一下/);
    assert.equal(waits[1].who, 'pm');
    assert.match(waits[0].text, /改为待开发处理$/);
    assert.equal(waits[0].who, 'system');
    assert.ok(all.some(i => i.action === 'ticket_closed' && i.ticket === b.id));
    assert.ok(feed.list({ ticket: a.id }).items.every(i => i.ticket === a.id));
    assert.ok(feed.list({ project: 'other' }).items.every(i => i.project === 'other'));
    assert.throws(() => feed.list({ project: 'nope' }), e => e.status === 404 || e.code === 'not_found');
    assert.throws(() => feed.list({ limit: 0 }), e => e.code === 'bad_field');
  } finally { core.close(); }
});

test('lane changes are logged with who by assignee; heartbeat-only writes are not', () => {
  const core = setup();
  try {
    const { writer, feed, tick } = core;
    const t = seedTicket(core);
    writer.lane(t.id, 'L1', lane);
    tick(1000);
    writer.lane(t.id, 'L1', { ...lane, state: 'doing', heartbeatAt: '2026-11-18T00:00:00Z' });
    tick(1000);
    writer.lane(t.id, 'L1', { ...lane, state: 'doing', heartbeatAt: '2026-11-18T00:05:00Z', synced: true });
    tick(1000);
    writer.lane(t.id, 'L1', { ...lane, state: 'review' });
    tick(1000);
    writer.lane(t.id, 'L1', { ...lane, state: 'doing' });
    tick(1000);
    writer.lane(t.id, 'L2', { ...lane, assignee: '运维', title: '运维线', state: 'blocked', note: '等权限' });
    writer.lane(t.id, 'L2', {}, true);
    const laneItems = feed.list({}).items.filter(i => i.action.startsWith('lane_'));
    assert.deepEqual(laneItems.map(i => i.action), ['lane_removed', 'lane_changed', 'lane_changed', 'lane_changed', 'lane_changed', 'lane_changed']);
    assert.match(laneItems[1].text, /阻塞：等权限/);
    assert.equal(laneItems[1].who, 'ops');
    assert.match(laneItems[2].text, /返工／继续执行/);
    assert.match(laneItems[3].text, /交回待审/);
    assert.match(laneItems[4].text, /开工/);
    assert.equal(laneItems[4].who, 'dev');
    assert.match(laneItems[5].text, /执行线「开发」/);
    assert.equal(laneItems[0].who, 'system');
  } finally { core.close(); }
});

test('feed keeps 14 days, hides undetailed legacy ticket_changed, pages with before', () => {
  const core = setup();
  try {
    const { db, writer, feed } = core;
    const t = seedTicket(core);
    db.prepare("INSERT INTO nweb_collab_event(at_ms,actor,obj_kind,obj_id,action) VALUES (?,'pm','ticket',?,'ticket_changed')").run(core.now(), t.id);
    db.prepare("INSERT INTO nweb_collab_event(at_ms,actor,obj_kind,obj_id,action,detail) VALUES (?,'pm','ticket',?,'ticket_changed','{\"fields\":[\"title\"]}')").run(core.now() - 15 * 86400_000, t.id);
    for (let i = 0; i < 5; i++) { core.tick(1000); writer.ticket(t.id, { title: `改${i}` }); }
    const first = feed.list({ limit: 2 });
    assert.equal(first.items.length, 2); assert.equal(first.more, true);
    const second = feed.list({ limit: 2, before: first.next });
    assert.ok(second.items[0].id < first.items[1].id);
    const all = feed.list({ limit: 100 }).items;
    assert.ok(all.every(i => Date.parse(i.at) >= core.now() - 14 * 86400_000));
    assert.ok(all.every(i => i.action !== 'ticket_changed' || /改了工单/.test(i.text) && i.text.includes('标题')));
    assert.equal(all.filter(i => i.action === 'ticket_changed').length, 5);
  } finally { core.close(); }
});

test('lane activity: stored newest first, max 30, 14 days, secret-looking items dropped, same write bumps no version', () => {
  const core = setup();
  try {
    const { writer, service, tick, db } = core;
    const t = seedTicket(core);
    writer.lane(t.id, 'L1', lane);
    const at = n => new Date(core.now() - n * 60_000).toISOString();
    const items = Array.from({ length: 35 }, (_, i) => ({ at: at(i), kind: 'comment', who: 'dev', text: `评论 ${i}` }));
    items.push({ at: at(3), kind: 'status', who: 'default', text: 'password=hunter2abc 不该入库' });
    items.push({ at: new Date(core.now() - 15 * 86400_000).toISOString(), kind: 'status', who: 'dev', text: '太旧了' });
    const r1 = writer.laneActivity(t.id, 'L1', { items });
    assert.equal(r1.items, 30);
    const got = service.ticketView(t.id, { detail: true }).lanes[0].activity;
    assert.equal(got.length, 30);
    assert.equal(got[0].text, '评论 0');
    assert.ok(!JSON.stringify(got).includes('hunter2'));
    assert.ok(!JSON.stringify(got).includes('太旧'));
    assert.equal(service.ticketView(t.id).lanes[0].activity, undefined, 'list view carries no activity');
    assert.equal(service.ticketView(t.id, { detail: true, pm: true }).lanes[0].activity.length, 30);
    const v = core.store.version(), n = db.prepare('SELECT count(*) n FROM nweb_collab_event').get().n;
    assert.equal(writer.laneActivity(t.id, 'L1', { items }).version, v, 'unchanged write keeps version');
    assert.equal(db.prepare('SELECT count(*) n FROM nweb_collab_event').get().n, n, 'activity writes are not events');
    tick(15 * 86400_000);
    assert.equal(service.ticketView(t.id, { detail: true }).lanes[0].activity.length, 0, 'expired on read');
    assert.throws(() => writer.laneActivity(t.id, 'L9', { items: [] }), e => e.code === 'bad_field');
    assert.throws(() => writer.laneActivity(t.id, 'L1', { items: [{ at: 'x', kind: 'comment', text: 'a' }] }), e => e.code === 'bad_field');
    writer.lane(t.id, 'L1', {}, true);
    assert.equal(db.prepare("SELECT count(*) n FROM nweb_collab_state WHERE key LIKE 'laneact:%'").get().n, 0, 'removing the lane removes its activity');
  } finally { core.close(); }
});

test('pm_say and message events carry their text', () => {
  const core = setup();
  try {
    const { writer, db, feed } = core;
    const t = seedTicket(core);
    writer.message({ kind: 'info', ticket: t.id, text: '一条消息' });
    db.prepare("INSERT INTO nweb_collab_line (msg_uid,conv_uid,who,ctx_kind,ctx_id,project_id,input,text,created_ms) VALUES ('m1','c1','pm','ticket',?,'nweb','text','PM 说的话',?)").run(t.id, core.now());
    writer.audit('line', 'm1', 'pm_say');
    const items = feed.list({ ticket: t.id }).items;
    assert.equal(items.find(i => i.action === 'pm_say').body, 'PM 说的话');
    assert.equal(items.find(i => i.action === 'message_posted').body, '一条消息');
  } finally { core.close(); }
});

test('a lane number taken over by another card drops the old activity', () => {
  const core = setup();
  try {
    const { writer, db } = core;
    const t = seedTicket(core);
    writer.lane(t.id, 'L1', lane);
    writer.laneActivity(t.id, 'L1', { items: [{ at: new Date(core.now()).toISOString(), kind: 'comment', who: 'dev', text: '旧卡的话' }] });
    writer.lane(t.id, 'L1', { ...lane, state: 'doing' });
    assert.equal(db.prepare("SELECT count(*) n FROM nweb_collab_state WHERE key LIKE 'laneact:%'").get().n, 1, 'same card keeps it');
    writer.lane(t.id, 'L1', { ...lane, ref: 't_2' });
    assert.equal(db.prepare("SELECT count(*) n FROM nweb_collab_state WHERE key LIKE 'laneact:%'").get().n, 0);
  } finally { core.close(); }
});

// T-193: sentences shown to him carry no card / message numbers, no internal action names and no 「等某人」 wording.
test('feed sentences use the glossary wording: held, finalized, replaced cards and unknown actions', () => {
  const core = setup();
  try {
    const { writer, service, feed, db } = core;
    const t = seedTicket(core);
    writer.step(t.id, { to: 'research' });
    const c1 = writer.card(null, { ticket: t.id, ...card }, true).card;
    writer.card(null, { ticket: t.id, ...card, todo: '新方案' }, true);
    const c3 = writer.card(null, { ticket: t.id, ...card, todo: '第三版' }, true).card;
    service.holdCard(c3.id, { clientId: 'hold-12345678', rev: c3.rev, text: '先等等' });
    service.finalizeCard(c3.id, { opId: 'final-12345678', decision: 'reopen' });
    db.prepare("INSERT INTO nweb_collab_event(at_ms,actor,obj_kind,obj_id,action) VALUES (?,'pm','card',?,'mystery_action')").run(core.now(), c1.id);
    const items = feed.list({ limit: 100 }).items;
    assert.equal(items.find(i => i.action === 'held').text, '回复了方案 卡，已退回 PM 待确认');
    assert.equal(items.find(i => i.action === 'held').who, 'owner');
    assert.equal(items.find(i => i.action === 'card_finalized').text, '重新发出了方案 卡');
    assert.match(items.find(i => i.action === 'card_withdrawn').text, /^撤回了方案 卡：已换成新的一张$/);
    assert.equal(items.find(i => i.action === 'mystery_action').text, '更新了方案 卡');
    for (const i of items) {
      assert.doesNotMatch(i.text, /\b[CM]-\d|\bt_\w|Owner|owner|held|mystery|card_|改成等/, i.text);
      assert.ok(i.card === null || typeof i.card === 'string', 'links stay as data, not in the sentence');
    }
  } finally { core.close(); }
});
