import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily, say } from './fixtures/host.mjs';

const HOUR = 3600_000;

async function setup({ withPush = false } = {}) {
  const clock = { t: Date.parse('2026-11-23T00:00:00Z') };
  const family = await hostFamily({ now: () => clock.t });
  const calls = [];
  if (withPush) {
    Object.defineProperty(family.app.push, 'enabled', { value: true, configurable: true });
    family.app.push.background = fn => fn();
    family.app.push.notify = (...args) => { calls.push(args); };
  }
  const minted = await family.owner.req('POST', '/api/admin/collab/tokens', { json: { label: 'supervisor' } });
  assert.equal(minted.status, 201);
  const sv = async (method, path, body) => {
    const r = await family.app.request(`/api/collab/pm${path}`, { method,
      headers: { authorization: `Bearer ${minted.body.token}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const boot = (await family.owner.req('GET', '/api/collab')).body;
  const judge = (extra = {}) => sv('POST', '/sv/say', { opId: family.op(), kind: 'judgment', text: '这张卡第二次被打回，要放宽审查吗？',
    options: [{ key: 'keep', label: '照旧严格' }, { key: 'loosen', label: '放宽一档' }, { key: 'drop', label: '这张直接过' }], topic: 'review-strictness', ticket: 'T-095', bounce: 1, ...extra });
  const inbox = (conv, query = '') => family.pm('GET', `/inbox?state=all${conv ? `&conv=${conv}` : ''}${query}`).then(r => r.body.items);
  return { family, clock, calls, sv, boot, judge, inbox };
}

test('judgment needs 2-4 options (422), only judgment takes options, only the supervisor token speaks', async () => {
  const { family, sv, judge } = await setup();
  try {
    for (const options of [[{ key: 'a', label: '一个' }], [], undefined, ...[5].map(n => Array.from({ length: n }, (_, i) => ({ key: `k${i}`, label: `选项${i}` })))]) {
      const r = await judge({ options });
      assert.equal(r.status, 422, JSON.stringify(r.body));
    }
    assert.equal((await judge({ options: [{ key: 'a', label: '甲' }, { key: 'a', label: '乙' }] })).status, 422);
    assert.equal((await judge({ options: [{ key: 'a', label: '甲' }, { key: 'b', label: '一二三四五六七八九十一二三四五六七八九十一' }] })).status, 422);
    for (const n of [2, 4]) {
      const r = await judge({ options: Array.from({ length: n }, (_, i) => ({ key: `k${i}`, label: `选项${i}` })) });
      assert.equal(r.status, 201, JSON.stringify(r.body));
    }
    // T-183: a reply may carry options (a menu, see host-menu.test.mjs); ask / progress still may not
    const noOpts = await sv('POST', '/sv/say', { opId: family.op(), kind: 'progress', text: '好', options: [{ key: 'a', label: 'a' }, { key: 'b', label: 'b' }] });
    assert.equal(noOpts.status, 422);
    assert.equal((await sv('POST', '/sv/say', { opId: family.op(), kind: 'nope', text: 'x' })).status, 400);
    // PM's own token cannot speak as the Supervisor
    const pmTry = await family.pm('POST', '/sv/say', { opId: family.op(), kind: 'reply', text: '冒充' });
    assert.equal(pmTry.status, 403);
  } finally { family.close(); }
});

test('watch quoted answer does not pick; choosing the last option leaves the adjacent judgment untouched', async t => {
  const {family:f, boot, judge} = await setup(); t.after(f.close);
  const conv=boot.supervisorConvUid;
  const make=async()=>{
    const {msgUid:id}=(await judge()).body;
    const {seq}=(await f.owner.req('GET',`/api/chat/conversations/${conv}/messages`)).body.items.find(m=>m.id===id);
    return {id,read:async()=>(await f.owner.req('GET',`/api/collab/watch/source/${conv}/${id}?seq=${seq}`)).body};
  };
  const a=await make(), b=await make(), before=await b.read();
  assert.equal((await say(f.owner,conv,'A question, not a choice',{replyTo:a.id})).status,201);
  const shown=await a.read(); assert.equal(shown.ideasEnabled,false); assert.equal(shown.line.sv.answer,null);
  const last=shown.line.sv.options.at(-1);
  assert.equal((await f.owner.req('POST',`/api/collab/sv/${a.id}/pick`,{json:{optionKey:last.key}})).status,200);
  assert.equal((await a.read()).line.sv.answer.optionKey,last.key); assert.deepEqual(await b.read(),before);
});

test('pick records the answer, hands the supervisor an inbox item, repeats are harmless, saying more still works', async () => {
  const { family, sv, judge, boot, inbox } = await setup();
  try {
    const sent = await judge();
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    const { msgUid } = sent.body;
    assert.equal(sent.body.sv.answer, null);
    assert.deepEqual(sent.body.sv.options.map(o => o.key), ['keep', 'loosen', 'drop']);
    const lines = (await family.owner.req('GET', `/api/collab/lines?msgs=${msgUid}`)).body.lines;
    assert.equal(lines[0].sv.kind, 'judgment');
    assert.equal(lines[0].convUid, boot.supervisorConvUid);

    assert.equal((await family.owner.req('POST', `/api/collab/sv/${msgUid}/pick`, { json: { optionKey: 'nope' } })).status, 400);
    const picked = await family.owner.req('POST', `/api/collab/sv/${msgUid}/pick`, { json: { optionKey: 'loosen' } });
    assert.equal(picked.status, 200, JSON.stringify(picked.body));
    assert.equal(picked.body.sv.answer.optionKey, 'loosen');
    assert.equal(picked.body.sv.answer.optionLabel, '放宽一档');
    assert.equal((await family.owner.req('POST', `/api/collab/sv/${msgUid}/pick`, { json: { optionKey: 'loosen' } })).body.changed, false);
    assert.equal((await family.owner.req('POST', `/api/collab/sv/${msgUid}/pick`, { json: { optionKey: 'keep' } })).status, 409);

    const items = await inbox('supervisor');
    assert.equal(items.length, 1);
    assert.equal(items[0].kind, 'pick');
    assert.equal(items[0].conv, 'supervisor');
    assert.deepEqual(items[0].pick, { msgId: msgUid, ticket: 'T-095', topic: 'review-strictness', optionKey: 'loosen', optionLabel: '放宽一档', excerpt: '这张卡第二次被打回，要放宽审查吗？' });

    // "I'll say one": ordinary chat message replying to the judgment, also after answering
    const chatMsg = await say(family.owner, boot.supervisorConvUid, '这次可以，但下次别再放', { replyTo: msgUid });
    assert.equal(chatMsg.status, 201, JSON.stringify(chatMsg.body));
    const second = await say(family.owner, boot.supervisorConvUid, '再补一句', { replyTo: msgUid });
    assert.equal(second.status, 201);
    const all = await inbox('supervisor');
    assert.deepEqual(all.map(i => i.kind), ['pick', 'say', 'say']);
    assert.equal(all[1].say.replyTo, msgUid);
    assert.equal(all[1].say.text, '这次可以，但下次别再放');
    assert.equal(all[1].ctx.conv, 'supervisor');

    // the briefing reader shows the same answer state
    const range = (await family.owner.req('GET', '/api/collab/sv/judgments')).body.items;
    assert.equal(range.length, 1);
    assert.equal(range[0].answer.optionKey, 'loosen');
    assert.equal((await family.owner.req('GET', '/api/collab/sv/judgments?from=2030-01-01T00:00:00Z')).body.items.length, 0);
  } finally { family.close(); }
});

test('inbox is split by conversation: no --conv gives only the PM items', async () => {
  const { family, boot, inbox } = await setup();
  try {
    const pmSay = await say(family.owner, boot.homeConvUid, '给 PM 的话');
    assert.equal(pmSay.status, 201);
    const svSay = await say(family.owner, boot.supervisorConvUid, '给 Supervisor 的话');
    assert.equal(svSay.status, 201);
    assert.deepEqual((await inbox(null)).map(i => i.say.text), ['给 PM 的话']);
    assert.deepEqual((await inbox('pm')).map(i => i.say.text), ['给 PM 的话']);
    const forSv = await inbox('supervisor');
    assert.deepEqual(forSv.map(i => i.say.text), ['给 Supervisor 的话']);
    // taking the PM's items does not take the Supervisor's, and each side has its own long poll
    const taken = (await family.pm('GET', '/inbox?take=1')).body;
    assert.equal(taken.items.length, 1);
    assert.equal(taken.items[0].say.text, '给 PM 的话');
    const svTaken = (await family.pm('GET', '/inbox?take=1&conv=supervisor')).body;
    assert.equal(svTaken.items[0].say.text, '给 Supervisor 的话');
    assert.equal((await family.pm('GET', '/inbox?conv=other')).status, 400);
    // the PM status does not count the Supervisor's waiting items
    await say(family.owner, boot.supervisorConvUid, '又一句');
    assert.equal((await family.pm('GET', '/me')).status, 200);
  } finally { family.close(); }
});

test('activity (dots / progress / steps) works for supervisor items on the same endpoints, keyed by the supervisor conversation', async () => {
  const { family, boot, inbox, sv } = await setup();
  try {
    await say(family.owner, boot.supervisorConvUid, '在吗');
    const [item] = await inbox('supervisor');
    assert.equal((await sv('POST', '/activity/typing', { seq: item.seq, on: true })).status, 200);
    assert.equal((await sv('POST', '/activity/progress', { opId: family.op(), seq: item.seq, text: '正在看看板' })).status, 201);
    const act = (await family.owner.req('GET', `/api/collab/activity?conv=${boot.supervisorConvUid}`)).body.runs;
    assert.equal(act.length, 1);
    assert.equal(act[0].convUid, boot.supervisorConvUid);
    assert.equal((await family.owner.req('GET', `/api/collab/activity?conv=${boot.homeConvUid}`)).body.runs.length, 0);
    const reply = await sv('POST', '/sv/say', { opId: family.op(), kind: 'reply', text: '在的', replyTo: item.seq });
    assert.equal(reply.status, 201, JSON.stringify(reply.body));
    const done = (await family.owner.req('GET', `/api/collab/activity/${item.seq}`)).body.activity;
    assert.equal(done.state, 'answered');
    // the PM cannot answer a supervisor item through its own /say
    const bad = await family.pm('POST', '/say', { opId: family.op(), text: 'x', replyTo: item.seq });
    assert.equal(bad.status, 404);
  } finally { family.close(); }
});

test('push rules: ask and reply push, progress never, judgment only from the 3rd bounce', async () => {
  const { family, calls, sv, judge } = await setup({ withPush: true });
  try {
    const kinds = {};
    const send = async (label, body) => {
      const before = calls.length;
      const r = await sv('POST', '/sv/say', { opId: family.op(), ...body });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      kinds[label] = calls.length - before;
    };
    await send('ask', { kind: 'ask', text: '请你看 T-095', link: 'T-095' });
    await send('reply', { kind: 'reply', text: '收到' });
    await send('progress', { kind: 'progress', text: '正在整理' });
    const opts = [{ key: 'a', label: '甲' }, { key: 'b', label: '乙' }];
    await send('judgment1', { kind: 'judgment', text: '判断一', options: opts, bounce: 1 });
    await send('judgment2', { kind: 'judgment', text: '判断二', options: opts, bounce: 2 });
    await send('judgment3', { kind: 'judgment', text: '判断三', options: opts, bounce: 3 });
    await send('judgment5', { kind: 'judgment', text: '判断五', options: opts, bounce: 5 });
    assert.deepEqual(kinds, { ask: 1, reply: 1, progress: 0, judgment1: 0, judgment2: 0, judgment3: 1, judgment5: 1 });
    await judge(); // keep the helper used
  } finally { family.close(); }
});

test('an unanswered judgment is pushed again once after 12 hours, never twice, not after a restart', async () => {
  const { family, clock, calls, judge, sv } = await setup({ withPush: true });
  try {
    const open = (await judge()).body.msgUid;
    const answered = (await judge()).body.msgUid;
    await family.owner.req('POST', `/api/collab/sv/${answered}/pick`, { json: { optionKey: 'keep' } });
    assert.equal(calls.length, 0);
    clock.t += 12 * HOUR - 1;
    assert.equal(family.app.collab.supervisor.sweep(), 0);
    clock.t += 1;
    assert.equal(family.app.collab.supervisor.sweep(), 1);
    assert.equal(calls.length, 1);
    assert.equal(calls[0][1], 'chat.assistant');
    assert.match(calls[0][2].text, /^待决定：/);
    clock.t += 5 * HOUR;
    assert.equal(family.app.collab.supervisor.sweep(), 0);
    // restart: the flag is stored, so nothing repeats
    family.reopen();
    Object.defineProperty(family.app.push, 'enabled', { value: true, configurable: true });
    family.app.push.background = fn => fn();
    family.app.push.notify = (...args) => { calls.push(args); };
    assert.equal(family.app.collab.supervisor.sweep(), 0);
    assert.equal(calls.length, 1);
    assert.ok(open);
    void sv;
  } finally { family.close(); }
});

test('briefing carries the judgments of its window with options and the live answer state; empty window has none; no model, no unread', async () => {
  const { family, clock, sv, judge, boot } = await setup();
  try {
    const empty = await family.owner.req('GET', '/api/digest?range=today');
    assert.equal(empty.status, 200, JSON.stringify(empty.body));
    assert.deepEqual(empty.body.judgments, []);
    clock.t += HOUR;
    const four = [{ key: 'a', label: '照旧严格' }, { key: 'b', label: '放宽一档，只这一次' }, { key: 'c', label: '这张直接过' }, { key: 'd', label: '先停下来我看看' }];
    const j1 = (await judge()).body.msgUid;
    clock.t += 60_000;
    const j2 = (await judge({ text: '第二条', options: four, topic: 'scope-cut', ticket: 'T-096' })).body.msgUid;
    await sv('POST', '/sv/say', { opId: family.op(), kind: 'progress', text: '纯进度，不进简报' });
    const unreadBefore = JSON.stringify((await family.owner.req('GET', '/api/collab')).body.unread ?? null);
    const d = (await family.owner.req('GET', '/api/digest?range=today')).body;
    assert.deepEqual(d.judgments.map(x => x.msgUid), [j1, j2]);
    assert.deepEqual(d.judgments[1].options, four);
    assert.equal(d.judgments[1].text, '第二条');
    assert.equal(d.judgments[1].ticket, 'T-096');
    assert.equal(d.judgments[0].answer, null);
    assert.equal(d.prose, null);
    // answering in the conversation shows in the briefing; answering in the briefing is the same endpoint and shows in the chat line
    assert.equal((await family.owner.req('POST', `/api/collab/sv/${j1}/pick`, { json: { optionKey: 'keep' } })).status, 200);
    const d2 = (await family.owner.req('GET', '/api/digest?range=today')).body;
    assert.equal(d2.judgments[0].answer.optionKey, 'keep');
    assert.equal(d2.judgments[1].answer, null);
    const line = (await family.owner.req('GET', `/api/collab/lines?msgs=${j1}`)).body.lines[0];
    assert.equal(line.sv.answer.optionKey, d2.judgments[0].answer.optionKey);
    // the stored/seen digest does not freeze the answer: history re-reads it
    assert.equal((await family.owner.req('POST', '/api/digest/seen', { json: { id: d2.id } })).status, 200);
    assert.equal((await family.owner.req('POST', `/api/collab/sv/${j2}/pick`, { json: { optionKey: 'd' } })).status, 200);
    const day = (await family.owner.req('GET', '/api/digest/history/days')).body.days[0];
    const hist = (await family.owner.req('GET', `/api/digest/history?day=${day}`)).body.items[0];
    assert.equal(hist.judgments.length, 2);
    assert.equal(hist.judgments[1].answer.optionKey, 'd');
    // outside the window: none; PM draft has none; unread unchanged
    assert.equal(JSON.stringify((await family.owner.req('GET', '/api/collab')).body.unread ?? null), unreadBefore);
    assert.equal((await family.pm('GET', '/digest/draft')).body?.judgments, undefined);
    void boot;
  } finally { family.close(); }
});
