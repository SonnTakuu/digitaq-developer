// T-431 登录与设置原生页夹具：本机回环上的隔离看板（真后端代码、临时库），带管理员与一个成员、设置页要看的数据。
// 用法：node tools/settings-fixture.mjs <out.json> <web index.html>   （web 缺省时 / 回一页空壳）
import { serve } from '@hono/node-server';
import { hostFamily } from '../modules/board/tests/fixtures/host.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
const f = await hostFamily();
const web = process.argv[3] ? readFileSync(process.argv[3]) : Buffer.from('<!doctype html><title>web</title><body>web</body>');
const server = serve({ fetch: request => {
  const u = new URL(request.url);
  if (request.method === 'GET' && (u.pathname === '/' || u.pathname.startsWith('/settings'))) return new Response(web, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  return Promise.resolve(f.app.fetch(request)).then(async r => { if (process.env.ADV_LOG && u.pathname.startsWith('/api/')) console.log(request.method, u.pathname, r.status); return r; });
}, port: Number(process.env.PORT || 0), hostname: process.env.HOST || '127.0.0.1' });
await new Promise(r => server.once('listening', r));
const base = `http://${process.env.PUBLIC_HOST || '127.0.0.1'}:${server.address().port}`;
f.app.config.publicOrigin = base; f.app.config.extraOrigins = [`http://localhost:${server.address().port}`];
writeFileSync(process.argv[2], JSON.stringify({ base, users: f.users }, null, 1), { mode: 0o600 });
console.log('ready', base);
process.on('SIGTERM', () => { f.close(); server.closeAllConnections(); server.close(); process.exit(0); });
