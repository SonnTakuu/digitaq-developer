// T-364 adv fixture: isolated loopback board with PM on (hostFamily). Seeds a ticket+card, old EMPTY assistant conversations
// (untitled, can.send=false - what the old "+" produced), and a TITLED assistant conversation that is also can.send=false.
// Usage: node tools/adv-chat-fixture.mjs <out.json> <web index.html>
import { serve } from '@hono/node-server';
import { hostFamily } from '../modules/board/tests/fixtures/host.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
const f = await hostFamily();
const ok = (r, s) => { if (r.status !== s) throw new Error(`${r.status} ${JSON.stringify(r.body)}`); return r.body; };
const boot = ok(await f.owner.req('GET', '/api/collab'), 200);
ok(await f.pm('POST', '/projects', { opId: f.op(), id: 'developer', name: 'Developer 测试项目' }), 201);
const { ticket } = ok(await f.pm('POST', '/tickets', { opId: f.op(), project: 'developer', type: 'feature', title: '顾问验证卡', result: '验证新开顾问' }), 201);
ok(await f.pm('POST', '/cards', { opId: f.op(), ticket: ticket.id, kind: 'plan', todo: '请看看对话', ifNot: '先调整', try: { none: '看就行' } }), 201);
const legacy = [];
for (let i = 0; i < 3; i++) { const r = await f.owner.req('POST', '/api/chat/conversations', { json: { type: 'assistant' } }); legacy.push(r.body?.conversation?.id ?? r.status); }
const titled = await f.owner.req('POST', '/api/chat/conversations', { json: { type: 'assistant', title: '不可用的助手' } });
const web = readFileSync(process.argv[3]);
const server = serve({ fetch: request => {
  if (request.method === 'GET' && ['/', '/chat/list'].includes(new URL(request.url).pathname)) return new Response(web, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  const u = new URL(request.url); return Promise.resolve(f.app.fetch(request)).then(async r => { if (process.env.ADV_LOG && u.pathname.startsWith('/api/')) { console.log(request.method, u.pathname, r.status, r.status === 401 ? await r.clone().text() : '', 'cookie=' + (request.headers.get('cookie') || '').slice(0, 14), 'ua=' + (request.headers.get('user-agent') || '').slice(0, 30)); } return r; });
}, port: 0, hostname: '127.0.0.1' });
await new Promise(r => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;
f.app.config.publicOrigin = base; f.app.config.extraOrigins = [`http://localhost:${server.address().port}`];
writeFileSync(process.argv[2], JSON.stringify({ base, home: boot.homeConvUid, ticket: ticket.id, legacy, titled: titled.body?.conversation?.id, ...f.users.owner, token: f.token }), { mode: 0o600 });
console.log('ready', base);
process.on('SIGTERM', () => { f.close(); server.closeAllConnections(); server.close(); process.exit(0); });
