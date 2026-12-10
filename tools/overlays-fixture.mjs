// T-431 弹层组验图夹具：回环看板（接灵感池）＋ 3 条灵感（记着／先放着／拿掉）＋ 2 张工单（T 号提示用）。只在本机，不碰正式看板。
// 用法：node tools/overlays-fixture.mjs <out.json> <web index.html>（out.json 写 base、账号；owner 密码见 f.users.owner）
import { serve } from '@hono/node-server';
import { poolFamily } from '../modules/board/tests/fixtures/idea-pool.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
const pool = await poolFamily(), f = pool.fam;
const ok = (r, s) => { if (r.status !== s) throw new Error(`${r.status} ${JSON.stringify(r.body)}`); return r.body; };
ok(await f.pm('POST', '/projects', { opId: f.op(), id: 'developer', name: 'Developer 测试项目' }), 201);
const tickets = [];
for (const title of ['弹层组验证工单一', '手表上少一个控件']) tickets.push(ok(await f.pm('POST', '/tickets', { opId: f.op(), project: 'developer', type: 'feature', title, result: title }), 201).ticket.id);
const a = ok(await f.owner.req('POST', '/api/collab/ideas', { json: { clientId: 'ov-i-0001', text: '周末把看板的灵感页做成原生的，先看弹层' } }), 201).idea;
const b = ok(await f.owner.req('POST', '/api/collab/ideas', { json: { clientId: 'ov-i-0002', text: '想让通知条在系统设置里关掉时给一个去设置的按钮' } }), 201).idea;
const c = ok(await f.owner.req('POST', '/api/collab/ideas', { json: { clientId: 'ov-i-0003', text: '这条是不要了的' } }), 201).idea;
await f.owner.req('POST', `/api/collab/ideas/${b.id}/action`, { json: { clientId: 'ov-a-0001', action: 'park' } });
await f.owner.req('POST', `/api/collab/ideas/${c.id}/action`, { json: { clientId: 'ov-a-0002', action: 'drop' } });
const web = readFileSync(process.argv[3]);
const server = serve({ fetch: request => {
  const u = new URL(request.url);
  if (request.method === 'GET' && ['/', '/chat/list'].includes(u.pathname)) return new Response(web, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  return f.app.fetch(request);
}, port: 0, hostname: '127.0.0.1' });
await new Promise(r => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;
f.app.config.publicOrigin = base; f.app.config.extraOrigins = [`http://localhost:${server.address().port}`];
writeFileSync(process.argv[2], JSON.stringify({ base, tickets, ideas: [a.id, b.id, c.id], ...f.users.owner }), { mode: 0o600 });
console.log('ready', base);
process.on('SIGTERM', () => { pool.close(); server.closeAllConnections(); server.close(); process.exit(0); });
