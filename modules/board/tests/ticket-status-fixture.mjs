// Isolated WebKit fixture server: real Developer HTTP/SQLite, a separate DB per run.
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { resolve, relative } from 'node:path';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { hostFamily } from './fixtures/host.mjs';

const [snapshot, build] = process.argv.slice(2);
const records = JSON.parse(readFileSync(snapshot)).tickets;
const root = resolve(build);
assert(statSync(resolve(root, 'index.html')).isFile());
const f = await hostFamily();
const js = JSON.stringify;
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==', 'base64');
const ms = x => x ? Date.parse(x) : null;
function insert(table, row) {
  const keys = Object.keys(row);
  f.db.prepare(`INSERT INTO nweb_collab_${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...Object.values(row));
}
for (const project of new Set(records.map(x => x.project))) {
  if (!f.db.prepare('SELECT 1 FROM nweb_collab_project WHERE id=?').get(project)) {
    insert('project', { id: project, name: project === 'developer' ? 'Developer' : 'NWEB', created_ms: 0, updated_ms: 0 });
  }
}
for (const [i, t] of records.entries()) {
  assert.equal(t.pendingCount, 0, 'this snapshot loader expects tickets without pending cards');
  insert('ticket', { id: t.id, num: Number(t.id.slice(2)), project_id: t.project, type: t.type, flow: t.flow,
    title: `工单 ${t.id}（脱敏）`, said: '[]', understanding: t.understandingPresent ? '历史收单复述（脱敏）' : '', added: '[]',
    state: t.state, step_key: t.step, step_since_ms: ms(t.stepSince), waiting: js(t.waitingOn), depends: js(t.dependsOn),
    reach: js(t.reach), lanes: js(t.lanes), rev: t.rev, created_ms: ms(t.createdAt), updated_ms: ms(t.updatedAt),
    started_ms: ms(t.startedAt), closed_ms: ms(t.closedAt), release: t.release });
  for (const [pos, s] of t.steps.entries()) insert('step', { ticket_id: t.id, pos, key: s.key, name: s.key, state: s.state, owners: '[]', done_ms: ms(s.doneAt) });
  if (t.lastMessage) insert('message', { id: `M-${i+1}`, num: i+1, ticket_id: t.id, project_id: t.project,
    kind: t.lastMessage.kind, text: '历史消息（脱敏）', created_ms: ms(t.lastMessage.at), read_ms: ms(t.lastMessage.at) });
}
const app = new Hono();
app.post('/__fixture/login', c => {
  c.header('Set-Cookie', f.owner.cookie + '; Path=/; HttpOnly; SameSite=Lax');
  return c.json({ ok: true });
});
app.post('/__fixture/:scenario', async c => {
  const { id } = await c.req.json();
  assert(records.some(t => t.id === id));
  const scenario = c.req.param('scenario');
  if (scenario === 'queue') {
    // Simulate acceptance/queue, not publication. Keep the release execution lane done.
    f.db.prepare("UPDATE nweb_collab_ticket SET state='queue', step_key='release', rev=rev+1 WHERE id=?").run(id);
    return c.json({ ok: true });
  }
  if (scenario === 'partial' || scenario === 'live' || scenario === 'wrong-version' || scenario === 'withdraw') {
    const body = { opId: f.op(), state: { partial: 'partial', withdraw: 'off' }[scenario] ?? 'on' };
    if (scenario !== 'withdraw') body.version = scenario === 'wrong-version' ? '9.9.10' : '9.9.9';
    if (scenario === 'partial') body.lock = '隔离测试：尚未放出';
    const r = await f.pm('PUT', `/tickets/${id}/reach/prod`, body);
    assert.equal(r.status, 200);
    return c.json({ reach: r.body.ticket.reach, verification: r.body.ticket.verification });
  }
  if (scenario === 'issue') {
    const row = f.db.prepare('SELECT project_id FROM nweb_collab_ticket WHERE id=?').get(id);
    f.db.prepare("UPDATE nweb_collab_ticket SET source='owner',said=? WHERE id=?").run(js(['隔离测试原话']), id);
    const image = f.app.collab.store.tx(() => f.app.collab.files.put(png, 'image/png', 'isolated.png'));
    const r = await f.pm('POST', '/cards', { opId: f.op(), ticket: id, kind: 'release', notify: 'silent', advance: false,
      todo: '隔离验证', ifNot: '可稍后检查', notVerified: '无', see: { text: '隔离验证', images: [{ fileId: image.fileId }] },
      try: { steps: [{ do: '打开工单', expect: '两处状态一致' }] }, reply: { mode: 'pass' },
      more: [['结论','隔离测试'],['验过什么、在什么环境','回环'],['没验到','真机'],['三步','复核']],
      releaseLog: { version: '9.9.9', changes: [{ ticket: id, source: 'owner', kind: 'change', change: '隔离验证', pain: '隔离测试原话', steps: [] }] } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.card.project, row.project_id);
    return c.json({ verification: r.body.ticket.verification });
  }
  return c.notFound();
});
app.all('/api/*', c => f.app.fetch(c.req.raw));
app.use('*', serveStatic({ root: relative(process.cwd(), root) }));
app.get('/chat/*', c => c.html(readFileSync(resolve(root, 'index.html'), 'utf8')));
const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 0 }, a => {
  f.config.publicOrigin = `http://127.0.0.1:${a.port}`;
  f.config.extraOrigins = [];
  f.reopen();
  console.log(`READY ${a.port}`);
});
for (const signal of ['SIGINT','SIGTERM']) process.on(signal, () => { f.close(); server.closeAllConnections(); server.close(); });
