import test from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily } from './fixtures/host.mjs';

// T-196: owner's own example — gateway stuck then recovered (no ticket), two tickets moving, one closed, one waiting on him.
async function nightOf(t) {
  let clock = Date.parse('2026-11-29T13:00:00Z');
  const f = await hostFamily({ now: () => clock });
  t.after(f.close);
  const tick = (ms = 60_000) => { clock += ms; };
  const pm = async (path, body) => {
    const r = await f.pm('POST', path, { opId: f.op(), ...body });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return r.body;
  };
  await pm('/projects', { id: 'developer', name: 'Developer' });
  const ticket = async title => (await pm('/tickets', { project: 'developer', title })).ticket.id;
  const say = async (body) => { tick(); return (await pm('/messages', { kind: 'info', ...body })).message.id; };
  const tA = await ticket('看板列表滚动'), tB = await ticket('语音转文字'), tDone = await ticket('设置页字号'), tWait = await ticket('照片地图');
  const m = {};
  m.gw1 = await say({ project: 'developer', text: '主网关卡住了，正在处理' });
  m.a1 = await say({ ticket: tA, text: '开发开始修滚动跳动' });
  m.done1 = await say({ ticket: tDone, text: '字号改好，已上测试通道' });
  m.gw2 = await say({ project: 'developer', text: '主网关已恢复，原因是证书续期' });
  m.b1 = await say({ ticket: tB, text: '转写接口已接好，正在自验' });
  m.wait1 = await say({ ticket: tWait, text: '原型做好了，请你试一下' });
  m.done2 = await say({ ticket: tDone, text: '字号已上线，工单结单' });
  m.a2 = await say({ ticket: tA, text: '滚动不再跳，等复核' });
  f.db.prepare("UPDATE nweb_collab_ticket SET state='done' WHERE id=?").run(tDone);
  f.db.prepare(`INSERT INTO nweb_collab_card(id,num,ticket_id,project_id,kind,body,state,rev,notify,issued_ms) VALUES('C-901',901,?,'developer','proto','{}','pending',1,'silent',?)`).run(tWait, clock);
  const ids = Object.values(m);
  const open = (body = {}, who = f.owner) => who.req('POST', '/api/collab/result-summary', { json: { messages: ids, ...body } });
  return { f, m, ids, open, tick, t: { tA, tB, tDone, tWait } };
}

const rowsOf = v => Object.fromEntries(Object.entries(v.sections).map(([g, L]) => [g, L.map(r => r.ticket ?? r.msgs.join('+'))]));

test('facts: three groups, every notice kept (closed ticket too), counts match the rows; owner only; read-only', async t => {
  const { f, m, open, t: T } = await nightOf(t);
  assert.equal((await open({}, f.member)).status, 404);
  const r = await open();
  assert.equal(r.status, 200);
  const v = r.body;
  assert.equal(v.status, 'pending');
  assert.equal(v.count, 8);
  assert.deepEqual(rowsOf(v), { need: [T.tWait], done: [T.tDone], doing: [T.tA, T.tB, m.gw2, m.gw1] });
  assert.equal(v.matters, 6);
  assert.equal(v.sections.need[0].card, 'C-901');
  assert.deepEqual(v.sections.done[0].msgs, [m.done2, m.done1]);
  assert.equal(v.sections.doing[0].text, '滚动不再跳，等复核');
  assert.equal(f.db.prepare('SELECT count(*) n FROM nweb_collab_message WHERE read_ms IS NOT NULL').get().n, 0);
});

test('bridge words it: gateway notices become one sentence in done; ticket rows keep their group; prose served from cache', async t => {
  const { f, m, open, t: T } = await nightOf(t);
  const first = (await open()).body;
  const got = await f.pm('GET', '/result-summary/pending');
  assert.equal(got.status, 200);
  const req = got.body.request;
  assert.equal(req.key, first.key);
  assert.equal(req.items.length, 6);
  assert.equal((await f.pm('GET', '/result-summary/pending')).body.request, null, 'a taken request is not handed out twice');
  const put = body => f.pm('PUT', `/result-summary/${req.key}`, body);
  const things = [
    { refs: [m.gw1, m.gw2], group: 'done', text: '晚上主网关卡过一次，已恢复（证书续期）' },
    { refs: [T.tA], text: '滚动跳动已修好，等复核' },
    { refs: [T.tB], text: '转写接口接好了，正在自验' },
    { refs: [T.tDone], text: '设置页字号已上线，结单' },
    { refs: [T.tWait], text: '照片地图原型做好，等你试' },
  ];
  const lead = '晚上主网关卡过一次，已恢复；1 件等你试，1 张结单，2 张在推进。';
  assert.equal((await put({ lead, things: things.slice(1), model: 'm' })).status, 400, 'every matter exactly once');
  assert.equal((await put({ lead, things: [{ refs: [m.gw1, T.tA], text: 'x' }, ...things.slice(2)], model: 'm' })).status, 400, 'a ticket stays on its own');
  assert.equal((await put({ lead, things: [{ ...things[0], group: 'need' }, ...things.slice(1)], model: 'm' })).status, 400);
  assert.equal((await put({ lead, things: [{ ...things[0], text: '长'.repeat(61) }, ...things.slice(1)], model: 'm' })).status, 400);
  const ok = await put({ lead, things, model: 'claude-sonnet-5-5' });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  const v = (await open()).body;
  assert.equal(v.status, 'ready');
  assert.equal(v.lead, lead);
  assert.deepEqual(rowsOf(v), { need: [T.tWait], done: [T.tDone, `${m.gw2}+${m.gw1}`], doing: [T.tA, T.tB] });
  const gw = v.sections.done.find(r => !r.ticket);
  assert.equal(gw.text, '晚上主网关卡过一次，已恢复（证书续期）');
  assert.equal(gw.open, m.gw2);
  assert.equal(v.sections.done.length, 2);
  assert.equal(v.matters, 5);
  assert.equal(v.count, 8);
});

test('AI unavailable: failure keeps the plain grouped list, and 再试一次 queues it again', async t => {
  const { f, open } = await nightOf(t);
  const key = (await open()).body.key;
  const req = (await f.pm('GET', '/result-summary/pending')).body.request;
  assert.equal((await f.pm('PUT', `/result-summary/${req.key}`, { failed: '模型超时' })).status, 200);
  const v = (await open()).body;
  assert.equal(v.status, 'failed');
  assert.equal(v.lead, null);
  assert.equal(v.matters, 6);
  assert.equal(v.sections.doing.length, 4, 'the plain list still shows each notice');
  assert.equal((await open({ retry: true })).body.status, 'pending');
  assert.equal((await f.pm('GET', '/result-summary/pending')).body.request.key, key);
});

test('a bridge that goes quiet: the request is offered again after the lease, then marked failed', async t => {
  const { f, open, tick } = await nightOf(t);
  await open();
  assert.ok((await f.pm('GET', '/result-summary/pending')).body.request);
  tick(181_000);
  assert.ok((await f.pm('GET', '/result-summary/pending')).body.request, 'offered again');
  tick(181_000);
  assert.equal((await f.pm('GET', '/result-summary/pending')).body.request, null);
  assert.equal((await open()).body.status, 'failed');
});

test('precompute: once new notices settle, the bridge gets the all-unread set without the Owner asking', async t => {
  const { f, ids, open, tick } = await nightOf(t);
  assert.equal((await f.pm('GET', '/result-summary/pending')).body.request, null, 'still settling');
  tick(31_000);
  const req = (await f.pm('GET', '/result-summary/pending')).body.request;
  assert.ok(req);
  assert.equal(req.key, (await open()).body.key, 'the same set the Owner opens');
  tick(31_000);
  assert.equal((await f.pm('GET', '/result-summary/pending')).body.request, null, 'no new notice → no new request');
});

test('long poll wakes when the Owner asks', async t => {
  const { f, open } = await nightOf(t);
  const waiting = f.pm('GET', '/result-summary/pending?wait=5');
  await new Promise(r => setTimeout(r, 50));
  await open();
  const r = await waiting;
  assert.ok(r.body.request);
});
