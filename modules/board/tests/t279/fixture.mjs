// T-279 fixture: real Developer HTTP/SQLite on 127.0.0.1 with a fresh DB, synthetic tickets,
// and the REAL quota snapshot (NWEB_AI_USAGE_FILE) plus a board-pulse snapshot file built by tools/board-pulse/snapshot.py.
// usage: node fixture.mjs <build dir> <quota snapshot .php> <pulse.json>
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { resolve, relative } from 'node:path';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { hostFamily } from '../fixtures/host.mjs';

const root = resolve(process.argv[2]);
assert(statSync(resolve(root, 'index.html')).isFile());
const f = await hostFamily({ collabExtra: { aiUsageFile: resolve(process.argv[3]), aiUsageNames: null } });
const ok = (r, s = 200) => { assert.equal(r.status, s, JSON.stringify(r.body)); return r.body; };
ok(await f.pm('POST', '/projects', { opId: f.op(), id: 'developer', name: 'Developer' }), 201);
for (let i = 1; i <= 4; i++) ok(await f.pm('POST', '/tickets', { opId: f.op(), project: 'developer', title: `合成：示例事项 ${i}` }), 201);
const pulseToken = ok(await f.owner.req('POST', '/api/admin/collab/tokens', { json: { label: 'pulse' } }), 201).token;
const snap = JSON.parse(readFileSync(resolve(process.argv[4]), 'utf8'));
snap.generatedAt = new Date().toISOString();
const put = await f.app.request('/api/collab/pm/pulse', { method: 'PUT', headers: { authorization: 'Bearer ' + pulseToken, 'content-type': 'application/json' }, body: JSON.stringify(snap) });
assert.equal(put.status, 200, await put.text());
const app = new Hono();
app.post('/__fixture/login', c => { c.header('Set-Cookie', f.owner.cookie + '; Path=/; HttpOnly; SameSite=Lax'); return c.json({ ok: true }); });
app.all('/api/*', c => f.app.fetch(c.req.raw));
app.use('*', serveStatic({ root: relative(process.cwd(), root) }));
app.get('/chat/*', c => c.html(readFileSync(resolve(root, 'index.html'), 'utf8')));
const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 0 }, a => {
  f.config.publicOrigin = `http://127.0.0.1:${a.port}`;
  f.config.extraOrigins = [];
  f.reopen();
  console.log(`READY ${a.port}`);
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { f.close(); server.closeAllConnections(); server.close(); process.exit(0); });
