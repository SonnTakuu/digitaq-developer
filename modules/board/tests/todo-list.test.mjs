import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readSchedEta, readTodoList } from '../server/collab/todo-list.mjs';
import { hostFamily } from './fixtures/host.mjs';

const dir = mkdtempSync(join(tmpdir(), 'todo-'));
const NOW = Date.parse('2026-12-06T12:40:00+09:00');
let n = 0;
const file = (d, raw) => { const p = join(dir, `e${++n}.json`); writeFileSync(p, raw ?? JSON.stringify(d)); return p; };
const sched = (over = {}) => ({ updated: '2026-12-06T12:35:00.815248+09:00', tickets: {
  'T-2': { kind: 'eta', at: '2026-12-06 13:20', used: ['下一趟发车 12-06 13:00'], late: { byMin: 30, promised: '12-06 12:50' } },
  'T-3': { kind: 'noest', why: '方案还要你确认' }, 'T-4': { kind: 'owner', why: '有待你答复的卡' } }, ...over });

test('sched-eta file: fresh is read as written; missing, corrupt, stale or from the future gives null', () => {
  assert.deepEqual(Object.keys(readSchedEta(file(sched()), NOW).tickets), ['T-2', 'T-3', 'T-4']);
  assert.equal(readSchedEta(null, NOW), null);
  assert.equal(readSchedEta('/nonexistent/sched-eta.json', NOW), null);
  assert.equal(readSchedEta(file(null, 'not json'), NOW), null);
  assert.equal(readSchedEta(file(sched({ tickets: [] })), NOW), null);
  assert.equal(readSchedEta(file(sched({ updated: '2026-12-06T12:09:00+09:00' })), NOW), null);   // 31 minutes
  assert.notEqual(readSchedEta(file(sched({ updated: '2026-12-06T12:11:00+09:00' })), NOW), null);   // 29 minutes
  assert.equal(readSchedEta(file(sched({ updated: '2026-12-06T13:40:00+09:00' })), NOW), null);
});

test('route: steps come from the tickets, times only from the file; stale file = no times, no error; a member is refused', async t => {
  const f = await hostFamily({ collabExtra: { schedEtaFile: file(sched({ updated: new Date().toISOString() })) } });
  t.after(f.close);
  assert.equal((await f.pm('POST', '/projects', { opId: f.op(), id: 'sdk', name: 'SDK' })).status, 201);
  const mk = async (title, extra = {}) => (await f.pm('POST', '/tickets', { opId: f.op(), project: 'sdk', title, source: 'owner', said: ['他说的话'], ...extra })).body.ticket;
  const a = await mk('第1步 先做底座（演练）');
  const b = await mk('第2步 迁首页');
  const c = await mk('别的事');
  assert.ok(a && b && c);
  for (const x of [a, b]) assert.equal((await f.pm('PATCH', `/tickets/${x.id}`, { opId: f.op(), goal: '第3步 终点：全部迁完' })).status, 200);
  const res = await f.owner.req('GET', '/api/collab/todo-list');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.stepsTotal, 3);
  assert.deepEqual(res.body.steps.map(s => [s.step, s.title]), [[1, '先做底座'], [2, '迁首页'], [3, '终点：全部迁完']]);
  assert.equal(res.body.etaOk, true);
  assert.equal((await f.member.req('GET', '/api/collab/todo-list')).status, 404);
  const off = await hostFamily();
  t.after(off.close);
  const none = await off.owner.req('GET', '/api/collab/todo-list');
  assert.equal(none.status, 200);
  assert.deepEqual([none.body.etaOk, none.body.asof, none.body.endAt], [false, null, null]);
});

test('T-511: an optional card does not hide a blocking card on the same ticket', async t => {
  const f = await hostFamily();
  t.after(f.close);
  assert.equal((await f.pm('POST', '/projects', { opId: f.op(), id: 'sdk', name: 'SDK' })).status, 201);
  const created = await f.pm('POST', '/tickets', { opId: f.op(), project: 'sdk', title: '待定的一处', source: 'owner', said: ['请验这件事'] });
  assert.equal(created.status, 201);
  const { id } = created.body.ticket;
  const issue = async (kind, ifNot) => {
    const r = await f.pm('POST', '/cards', { opId: f.op(), ticket: id, kind, advance: false, notify: 'silent',
      todo: '请看一眼', ifNot, try: { none: '无需试' }, reply: { mode: 'pass' } });
    assert.equal(r.status, 201);
    return r.body.card;
  };
  const optional = await issue('plan', '不回也照做');
  // Imports preserve existing parallel pending cards instead of replacing the first.
  f.app.collab.store.silent = true;
  let blocking;
  try { blocking = await issue('proto', '不回就暂停'); }
  finally { f.app.collab.store.silent = false; }
  const read = path => f.owner.req('GET', '/api/collab/' + path);
  const board = await read('board');
  const ticket = board.body.tickets.find(x => x.id === id);
  assert.deepEqual(ticket.pendingCards, [optional.id, blocking.id]);
  assert.equal(ticket.column, 'wait');
  const todo = await read('todo-list');
  assert.equal(todo.status, 200);
  assert.deepEqual(todo.body.pending.map(x => x.id), [id]);

  assert.equal((await f.pm('POST', `/cards/${blocking.id}/withdraw`, { opId: f.op(), reason: '合成测试结束' })).status, 200);
  assert.deepEqual((await read('todo-list')).body.pending, []);
});

test('readTodoList: step rows, 续 row, owner section, late and unavailable estimates (fake db)', () => {
  const row = (id, num, title, o = {}) => ({ id, num, project_id: 'sdk', title, goal: '第4步 终点：全完', release: '0.2.0', source: 'owner', state: 'run', step_key: 'build', waiting: null, closed_ms: null, pending_bodies: '[]', ...o });
  const rows = [row('T-1', 1, '第1步 底座', { state: 'done', closed_ms: Date.parse('2026-12-05T07:00:00Z') }), row('T-2', 2, '第1步·底座续', {}),
    row('T-3', 3, '第2步 首页（含窗口）', { step_key: 'release' }), row('T-4', 4, '第3步 其余', { state: 'queue' }),
    row('T-5', 5, '一件事', { pending_bodies: JSON.stringify([{ ifNot: '不回也照做', reply: { mode: 'pass' } }]) }),
    row('T-6', 6, '等你的事', { pending_bodies: JSON.stringify([{ ifNot: '不回就暂停', reply: { mode: 'pass' } }]) })];
  const db = { prepare: () => ({ all: () => rows.map(r => ({ ...r })) }) };
  const cfg = { schedEtaFile: file({ updated: new Date().toISOString(), tickets: { 'T-2': { kind: 'eta', at: '2026-12-06 14:00' }, 'T-3': { kind: 'eta', at: '2026-12-06 13:20', late: { byMin: 5, promised: '12-06 13:15' } }, 'T-4': { kind: 'noest', why: 'x' }, 'T-5': { kind: 'eta', at: '2026-12-06 15:00' } } }) };
  const r = readTodoList(cfg, db, Date.now());
  assert.deepEqual(r.steps.map(s => [s.step, s.cont, s.state]), [[1, false, 'completed'], [1, true, 'running'], [2, false, 'pending-release'], [3, false, 'queued'], [4, false, 'queued']]);
  assert.equal(r.steps[0].doneAt, '12-05 16:00');
  assert.equal(r.steps[2].title, '首页');
  assert.equal(r.steps[2].eta.late.byMin, 5);
  assert.equal(r.stepsDone, 1);
  assert.equal(r.endAt, '2026-12-06 14:00');
  assert.deepEqual(r.pending.map(x => x.id), ['T-6']);
  assert.deepEqual(r.rest.map(x => x.id), ['T-5']);
  const gone = readTodoList({ schedEtaFile: '/nope' }, db, Date.now());
  assert.equal(gone.etaOk, false);
  assert.ok(gone.steps.every(s => s.eta === null));
});
