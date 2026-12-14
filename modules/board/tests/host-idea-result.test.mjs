import { test } from 'node:test';
import assert from 'node:assert/strict';
import { poolFamily } from './fixtures/idea-pool.mjs';

const stop = '你点了放回灵感，这件事已经停下，没有人在做';
const back = '点错的已经恢复';

async function scenario(t, actions, restore = true) {
  const pool = await poolFamily();
  t.after(pool.close);
  const f = pool.fam;
  async function ok(request) {
    const { status, body } = await request;
    assert.ok(status < 300, JSON.stringify(body));
    return body;
  }
  const post = (path, data) => ok(f.pm('POST', path, { opId: f.op(), ...data }));
  const owner = (path, json) => ok(f.owner.req(json ? 'POST' : 'GET', '/api/collab' + path, json ? { json } : undefined));
  const snapshot = () => f.db.prepare('SELECT * FROM nweb_collab_ticket ORDER BY id').all();
  const feed = async () => (await owner('/feed?limit=100')).items.filter(i => i.action === 'pm_say').reverse().map(i => i.body);
  const tickets = {}, ideas = {}, requests = [];
  await post('/projects', { id: 'nweb', name: 'NWEB' });
  for (const a of actions) {
    const key = a.toUpperCase(), returning = a === key;
    if (!tickets[key]) {
      const raw = pool.ideas.create('1', { body: '合成同名计划' });
      const ticket = { project: 'nweb', title: '合成同名计划', said: ['合成请求'], result: '定方案' };
      tickets[key] = (await post(`/ideas/I-${100000 + raw.id}/convert`, { tickets: [ticket] })).tickets[0].id;
    }
    const ticket = tickets[key];
    if (returning) {
      const { card } = await post('/cards', { ticket, kind: 'plan', todo: '定方案', ifNot: '先放着', try: { none: '无需试' }, reply: { mode: 'pass' } });
      ideas[key] = (await owner(`/cards/${card.id}/rethink`, { clientId: f.op() })).idea.id;
    } else {
      const { idea } = await owner(`/ideas/${ideas[key]}/action`, { clientId: f.op(), action: 'make_ticket' });
      assert.equal(idea.state, 'asked');
      const row = snapshot().find(r => r.id === ticket);
      assert.equal(row.state, 'dropped');
      if (restore) await ok(f.pm('PATCH', `/tickets/${ticket}`, { opId: f.op(), state: 'run', ifRev: row.rev }));
    }
    const { items } = await ok(f.pm('GET', '/inbox?state=all&limit=100'));
    const item = items.filter(i => i.kind === 'idea_action').sort((a, b) => b.seq - a.seq)[0];
    assert.equal(item.idea.id, ideas[key]);
    assert.equal(item.action, returning ? 'rethink' : 'make_ticket');
    requests.push({ text: returning ? stop : back, ctx: { kind: item.ctx.kind, id: item.ctx.id },
      actionResult: { seq: item.seq, ticket, result: returning ? 'stopped' : 'restored' } });
  }
  assert.deepEqual(await feed(), []);
  const before = snapshot();
  const lastMessage = f.db.prepare('SELECT coalesce(max(id), 0) AS id FROM nweb_chat_msg').get().id;
  const send = data => post('/say', data);
  async function verify(expected) {
    assert.deepEqual(snapshot(), before);
    const lines = f.db.prepare("SELECT msg_uid,ctx_kind,ctx_id,text FROM nweb_collab_line WHERE who='pm' ORDER BY rowid").all();
    assert.deepEqual(lines.map(r => [r.ctx_kind, r.ctx_id, r.text]), expected.map(r => ['ticket', r.actionResult.ticket, r.text]));
    const out = f.db.prepare('SELECT uid FROM nweb_chat_msg WHERE id>? ORDER BY id').all(lastMessage);
    assert.deepEqual(out.map(m => m.uid), lines.map(l => l.msg_uid));
    for (const line of lines) assert.equal((await owner('/lines?msgs=' + line.msg_uid)).lines[0].text, line.text);
    assert.deepEqual(await feed(), expected.map(r => r.text));
  }
  return { f, requests, send, verify, ok };
}

// Original eight traces: upper case returns, lower case asks for the same ticket.
for (const [name, actions, order, statuses] of [
  ['延迟放回', 'Aa', [1, 0], ['sent', 'stale']],
  ['反向', 'AaA', [2, 1, 0], ['sent', 'stale', 'stale']],
  ['单放', 'A', [0], ['sent']],
  ['同向积压', 'Aa', [0, 1], ['stale', 'sent']],
  ['重复', 'Aa', [1, 1, 0, 0], ['sent', 'duplicate', 'stale', 'stale']],
  ['两单交错', 'ABa', [2, 1, 0, 1], ['sent', 'sent', 'stale', 'duplicate']],
  ['跨轮', 'AaAa', [1, 0, 3, 2], ['stale', 'stale', 'sent', 'stale']],
  ['待恢复', 'Aa', [0, 1], ['stale', 'uncertain']],
]) test(name, async t => {
  const { requests, send, verify } = await scenario(t, actions, name !== '待恢复');
  const expected = [];
  for (const [i, index] of order.entries()) {
    const request = requests[index];
    const response = await send(request);
    assert.equal(response.actionStatus, statuses[i]);
    if (statuses[i] === 'sent') {
      expected.push(request);
      assert.ok(response.line.msgUid);
      assert.equal(response.line.text, request.text);
    } else assert.equal(response.line, undefined);
  }
  await verify(expected);
});

test('并发换 opId、重启、普通收据过期仍只出一条', async t => {
  const { f, requests: [request], send, verify, ok } = await scenario(t, 'A');
  await ok(f.pm('POST', '/inbox/ack', { seqs: [request.actionResult.seq] }));
  const burst = Array.from({ length: 12 }, () => ({ ...request, opId: f.op() }));
  const results = await Promise.all(burst.map(send));
  assert.equal(results.filter(r => r.actionStatus === 'sent').length, 1);
  assert.equal(results.filter(r => r.actionStatus === 'duplicate').length, 11);
  const i = results.findIndex(r => r.line);
  f.reopen();
  const replay = await f.pm('POST', '/say', burst[i]);
  assert.equal(replay.headers.get('x-collab-replayed'), '1');
  assert.equal(replay.body.line.msgUid, results[i].line.msgUid);
  f.db.prepare('UPDATE nweb_collab_op SET created_ms=0 WHERE op_id=?').run(burst[i].opId);
  assert.equal((await send(burst[i])).actionStatus, 'duplicate');
  assert.equal((await send({ ...request, text: '不同措辞' })).actionStatus, 'duplicate');
  await verify([request]);
});

test('错单、缺来源、错误类别、无关联和不确定均不退回普通发送', async t => {
  const { f, requests: [a, b, take], send, verify, ok } = await scenario(t, 'ABa');
  const source = take.actionResult;
  for (const data of [
    { actionResult: null }, { actionResult: {} }, { actionResult: { ...source, seq: '3' } },
    { actionResult: { ...source, seq: 99999 } }, { actionResult: { ...source, ticket: b.ctx.id } },
    { actionResult: { ...source, result: 'stopped' } }, { actionResult: { ...source, result: 'unknown' } },
    { ...take, ctx: b.ctx }, { ...take, replyTo: source.seq }, { ...take, files: [] },
  ]) {
    const response = await send({ text: back, ...data });
    assert.equal(response.actionStatus, 'uncertain');
    assert.equal(response.line, undefined);
  }
  // No prior rethink for this fresh, unrelated idea.
  const fresh = await ok(f.pm('POST', '/ideas', { opId: f.op(), text: '合成同名计划' }));
  await ok(f.owner.req('POST', `/api/collab/ideas/${fresh.idea.id}/action`, { json: { clientId: f.op(), action: 'make_ticket' } }));
  const seq = f.db.prepare("SELECT max(seq) AS seq FROM nweb_collab_inbox WHERE kind='idea_action'").get().seq;
  assert.equal((await send({ text: back, actionResult: { ...source, seq } })).actionStatus, 'uncertain');
  await verify([]);
  const ordinary = await send({ text: stop, ctx: a.ctx });
  assert.equal(ordinary.actionStatus, undefined);
  assert.equal(ordinary.line.text, stop);
  await verify([a]);
});

test('动作和消息同事务：收据写入失败回滚，再试才发', async t => {
  const { f, requests: [request], send, verify } = await scenario(t, 'A');
  f.db.exec("CREATE TRIGGER fail_result BEFORE INSERT ON nweb_collab_op BEGIN SELECT RAISE(ABORT, 'synthetic failure'); END");
  t.mock.method(console, 'error', () => {});
  const body = { opId: f.op(), ...request };
  assert.equal((await f.pm('POST', '/say', body)).status, 500);
  await verify([]);
  f.db.exec('DROP TRIGGER fail_result');
  assert.equal((await send(body)).actionStatus, 'sent');
  await verify([request]);
});

test('收件灵感号缺失或与上下文冲突时，不把旧放回当成最后动作', async t => {
  const { f, requests: [stopRequest, take], send, verify } = await scenario(t, 'Aa', false);
  f.db.prepare("UPDATE nweb_collab_inbox SET payload=json_remove(payload,'$.idea.id') WHERE seq=?").run(take.actionResult.seq);
  assert.equal((await send(stopRequest)).actionStatus, 'uncertain');
  await verify([]);
});

test('同一灵感关联两单不猜归属', async t => {
  const { f, requests: [a, b], send, verify } = await scenario(t, 'AB');
  f.db.prepare(`UPDATE nweb_collab_inbox SET payload=json_set(payload,'$.idea.id',
    (SELECT json_extract(payload,'$.idea.id') FROM nweb_collab_inbox WHERE seq=?)) WHERE seq=?`).run(a.actionResult.seq, b.actionResult.seq);
  for (const request of [a, b]) assert.equal((await send(request)).actionStatus, 'uncertain');
  await verify([]);
});
