// T-206 isolated fixture: real Developer HTTP/SQLite on 127.0.0.1, a fresh DB per run, synthetic tickets only.
// A: execution lanes finished and production reach on, but no release card (no publication credential).
// B: production reach on and a version-matched release card (released). C: running. D: not started.
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { resolve, relative } from 'node:path';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { hostFamily } from '../fixtures/host.mjs';

const root = resolve(process.argv[2]);
assert(statSync(resolve(root, 'index.html')).isFile());
const f = await hostFamily();
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==', 'base64');
const ok = (r, s = 200) => { assert.equal(r.status, s, JSON.stringify(r.body)); return r.body; };
ok(await f.pm('POST', '/projects', { opId: f.op(), id: 'developer', name: 'Developer' }), 201);
const make = async title => ok(await f.pm('POST', '/tickets', { opId: f.op(), project: 'developer', title }), 201).ticket.id;
const lane = (id, state, phase) => f.pm('PUT', `/tickets/${id}/lanes/L1`, { opId: f.op(), kind: 'hermes', ref: `t_${id}`, title: '开发', assignee: 'dev', state, phase });
const ids = {};
ids.A = await make('合成：执行线做完但没有发布凭证');
ids.B = await make('合成：已发版的事项');
ids.C = await make('合成：正在做的事项');
ids.D = await make('合成：还没开始的事项');
for (const k of ['A', 'B']) {
  ok(await f.pm('POST', `/tickets/${ids[k]}/step`, { opId: f.op(), to: 'build' }));
  ok(await lane(ids[k], 'done', 'release'));
  ok(await f.pm('PUT', `/tickets/${ids[k]}/reach/prod`, { opId: f.op(), state: 'on', version: '9.9.9' }));
}
ok(await f.pm('POST', `/tickets/${ids.C}/step`, { opId: f.op(), to: 'build' }));
ok(await lane(ids.C, 'doing', 'build'));
// Filler rows so the report scrolls and "back to the same place" is measurable.
for (let i = 1; i <= 14; i++) ok(await lane(await make(`合成：填充事项 ${i}`), 'doing', 'build'));
// B only: the release card the release queue issues once the version is out.
f.db.prepare("UPDATE nweb_collab_ticket SET source='owner',said=? WHERE id=?").run(JSON.stringify(['合成原话']), ids.B);
const image = f.app.collab.store.tx(() => f.app.collab.files.put(png, 'image/png', 'synthetic.png'));
const card = ok(await f.pm('POST', '/cards', { opId: f.op(), ticket: ids.B, kind: 'release', notify: 'silent', advance: false,
  todo: '合成验证', ifNot: '可稍后检查', notVerified: '无', see: { text: '合成验证', images: [{ fileId: image.fileId }] },
  try: { steps: [{ do: '打开工单', expect: '能看到' }] }, reply: { mode: 'pass' },
  more: [['结论', '合成'], ['验过什么、在什么环境', '回环'], ['没验到', '真机'], ['三步', '复核']],
  releaseLog: { version: '9.9.9', changes: [{ ticket: ids.B, source: 'owner', kind: 'change', change: '合成验证', pain: '合成原话', steps: [] }] } }), 201);
assert.equal(card.ticket.verification?.version, '9.9.9');
const app = new Hono();
app.post('/__fixture/login', c => { c.header('Set-Cookie', f.owner.cookie + '; Path=/; HttpOnly; SameSite=Lax'); return c.json({ ok: true, ids }); });
app.all('/api/*', c => f.app.fetch(c.req.raw));
app.use('*', serveStatic({ root: relative(process.cwd(), root) }));
app.get('/chat/*', c => c.html(readFileSync(resolve(root, 'index.html'), 'utf8')));
const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 0 }, a => {
  f.config.publicOrigin = `http://127.0.0.1:${a.port}`;
  f.config.extraOrigins = [];
  f.reopen();
  console.log(`READY ${a.port} ${JSON.stringify(ids)}`);
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { f.close(); server.closeAllConnections(); server.close(); process.exit(0); });
