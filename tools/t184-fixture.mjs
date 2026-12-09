import { serve } from '@hono/node-server';
import { hostFamily } from '../modules/board/tests/fixtures/host.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
const f = await hostFamily();
const checked = (r, status) => { if (r.status !== status) throw new Error(JSON.stringify(r.body)); return r.body; };
const boot = checked(await f.owner.req('GET', '/api/collab'), 200);
const advisor = checked(await f.owner.req('POST', '/api/collab/adv/new', { json: { clientId: f.op(), text: 'Begin advisor fixture' } }), 201).advisor;
checked(await f.pm('POST', '/projects', { opId: f.op(), id: 'developer', name: 'Developer 测试项目' }), 201);
for (const label of ['手机', '电脑', '视觉']) {
  const { ticket } = checked(await f.pm('POST', '/tickets', { opId: f.op(), project: 'developer', type: 'feature', title: `${label}测试：卡片回复`, result: '验证文字和图片归属' }), 201);
  checked(await f.pm('POST', '/cards', { opId: f.op(), ticket: ticket.id, kind: 'plan', todo: '请检查卡片回复', ifNot: '先调整方案', try: { none: '验证回复即可' } }), 201);
}
const web = process.argv[3] && readFileSync(process.argv[3]);
const server = serve({ fetch: request => {
  if (web && request.method === 'GET' && ['/', '/chat/list'].includes(new URL(request.url).pathname)) {
    return new Response(web, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  }
  return f.app.fetch(request);
}, port: 0, hostname: '127.0.0.1' });
await new Promise(r => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;
f.app.config.publicOrigin = base;
f.app.config.extraOrigins = [];
writeFileSync(process.argv[2], JSON.stringify({ base, home: boot.homeConvUid, advisor: advisor.id, ...f.users.owner, token: f.token }), { mode: 0o600 });
process.on('SIGTERM', () => { f.close(); server.closeAllConnections(); server.close(); });
