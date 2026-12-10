// T-431 规则库页验证夹具：隔离的回环看板（hostFamily），规则目录用复制来的真规则（含图解与图），不碰正式看板。
// 用法：node tools/rules-fixture.mjs <out.json> <web index.html> <规则目录>
import { serve } from '@hono/node-server';
import { hostFamily } from '../modules/board/tests/fixtures/host.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
const f = await hostFamily();
f.config.collab.rulesDir = process.argv[4];
const web = readFileSync(process.argv[3]);
const server = serve({ fetch: request => {
  const u = new URL(request.url);
  if (request.method === 'GET' && u.pathname === '/') return new Response(web, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  return f.app.fetch(request);
}, port: 0, hostname: '127.0.0.1' });
await new Promise(r => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;
f.app.config.publicOrigin = base; f.app.config.extraOrigins = [`http://localhost:${server.address().port}`];
writeFileSync(process.argv[2], JSON.stringify({ base, port: server.address().port, ...f.users.owner, token: f.token }), { mode: 0o600 });
writeFileSync(process.argv[2].replace(/\.json$/, '.cookie'), f.owner.cookie, { mode: 0o600 });
console.log('ready', base);
process.on('SIGTERM', () => { f.close(); server.closeAllConnections(); server.close(); process.exit(0); });
