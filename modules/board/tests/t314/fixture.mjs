// T-314 fixture: real Developer HTTP/SQLite on 127.0.0.1 (fresh DB) with synthetic projects, tickets and cards,
// so the board project bar, the page switch, the feed project filter and the chat list filter all have real data.
// usage: node fixture.mjs <build dir>   -> prints "READY <port>"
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
const ok = (r, s = 200) => { assert.equal(r.status, s, JSON.stringify(r.body)); return r.body; };
const projects = [['developer', 'Developer'], ['nweb', 'NWEB'], ['sora', 'Sora'], ['tydd', 'TYDD'], ['mini', 'MINI']];
let n = 0;
for (const [id, name] of projects) {
  ok(await f.pm('POST', '/projects', { opId: f.op(), id, name }), 201);
  for (let i = 1; i <= 2; i++) {
    const t = ok(await f.pm('POST', '/tickets', { opId: f.op(), project: id, title: `合成：${name} 示例事项 ${i}` }), 201).ticket;
    const c = ok(await f.pm('POST', '/cards', { opId: f.op(), ticket: t.id, kind: 'plan', todo: `合成：请确认 ${name} 方案 ${i}`, ifNot: '暂停', see: {}, try: { none: '无需试' } }), 201).card;
    if (++n % 2 === 0) ok(await f.owner.req('POST', `/api/collab/cards/${c.id}/reply`, { json: { clientId: `reply-t314-${String(n).padStart(4, '0')}`, rev: c.rev, ok: true, text: '可以' } }));
  }
}
const app = new Hono();
app.post('/__fixture/login', c => { c.header('Set-Cookie', f.owner.cookie + '; Path=/; HttpOnly; SameSite=Lax'); return c.json({ ok: true }); });
app.all('/api/*', c => f.app.fetch(c.req.raw));
app.use('*', serveStatic({ root: relative(process.cwd(), root) }));
app.get('/chat/*', c => c.html(readFileSync(resolve(root, 'index.html'), 'utf8')));
const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: Number(process.env.T314_PORT || 0) }, a => {
  f.config.publicOrigin = `http://127.0.0.1:${a.port}`;
  f.config.extraOrigins = [];
  f.reopen();
  console.log(`READY ${a.port}`);
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { f.close(); server.closeAllConnections(); server.close(); process.exit(0); });
