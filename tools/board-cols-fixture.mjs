// Isolated loopback board with synthetic tickets in every column (进行中／待处理／已完成), for the board column-count check.
// Usage: node tools/board-cols-fixture.mjs <out.json> <web index.html>   (nothing live is touched)
import { serve } from '@hono/node-server';
import { hostFamily } from '../modules/board/tests/fixtures/host.mjs';
import { readFileSync, writeFileSync } from 'node:fs';

const f = await hostFamily();
const ok = (r, s) => { if (r.status !== s) throw new Error(`${r.status} ${JSON.stringify(r.body)}`); return r.body; };
ok(await f.owner.req('GET', '/api/collab'), 200);
ok(await f.pm('POST', '/projects', { opId: f.op(), id: 'developer', name: 'Developer 测试项目' }), 201);
ok(await f.pm('POST', '/projects', { opId: f.op(), id: 'album', name: '相册测试项目' }), 201);   // two projects: the project side list is drawn (T-382)
const mk = async (title, type = 'feature') => ok(await f.pm('POST', '/tickets', { opId: f.op(), project: 'developer', type, title, said: [title], understanding: title + '（测试数据）' }), 201).ticket.id;
for (const t of ['横排两栏：进行中一', '横排两栏：进行中二']) { const id = await mk(t); ok(await f.pm('PATCH', `/tickets/${id}`, { opId: f.op(), state: 'run' }), 200); }
for (const t of ['待处理一：卡片版式不变', '待处理二', '待处理三']) {   // waiting on the owner puts the ticket in 待处理
  const id = await mk(t, 'bug');
  ok(await f.pm('PATCH', `/tickets/${id}`, { opId: f.op(), waitingOn: { who: 'owner', note: '等你看一眼：' + t } }), 200);
}
for (const t of ['已完成一', '已完成二']) { const id = await mk(t); ok(await f.pm('PATCH', `/tickets/${id}`, { opId: f.op(), result: '完成' }), 200); await f.pm('POST', `/tickets/${id}/step`, { opId: f.op(), close: true }); }
const web = readFileSync(process.argv[3]);
const server = serve({ fetch: request => {
  if (request.method === 'GET' && ['/', '/chat/list'].includes(new URL(request.url).pathname)) return new Response(web, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  return f.app.fetch(request);
}, port: 0, hostname: '127.0.0.1' });
await new Promise(r => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;
f.app.config.publicOrigin = base; f.app.config.extraOrigins = [];
writeFileSync(process.argv[2], JSON.stringify({ base, ...f.users.owner, token: f.token }), { mode: 0o600 });
console.log('ready', base);
process.on('SIGTERM', () => { f.close(); server.closeAllConnections(); server.close(); process.exit(0); });
