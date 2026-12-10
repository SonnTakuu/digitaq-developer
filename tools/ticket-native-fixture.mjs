// T-431 工单窗口原生版验收夹具：本机回环的独立看板（合成数据，不碰正式看板）。
// 造 3 张工单：A＝带「方案卡」（要你做什么／看什么／怎么试／怎么回）、有两条执行线、消息、PM 回话；
//              B＝带「选一个」卡（choice）；C＝没有卡、标题很长（三行）。
// 用法：node tools/ticket-native-fixture.mjs <out.json> <web index.html> [port] [host]
import { serve } from '@hono/node-server';
import { hostFamily, say } from '../modules/board/tests/fixtures/host.mjs';
import { readFileSync, writeFileSync } from 'node:fs';

const f = await hostFamily();
const ok = (r, s) => { if (r.status !== s) throw new Error(`${r.status} ${JSON.stringify(r.body)}`); return r.body; };
const boot = ok(await f.owner.req('GET', '/api/collab'), 200);
ok(await f.pm('POST', '/projects', { opId: f.op(), id: 'developer', name: 'Developer 测试项目' }), 201);

const A = ok(await f.pm('POST', '/tickets', { opId: f.op(), project: 'developer', type: 'feature', title: '工单窗口做成原生版',
  said: ['把工单窗口也做成 iOS 原生的，和网页同一套结构。'], understanding: '把工单窗口在 App 里改成系统容器搭的原生页，网页版保留。', result: '原生页与网页同数据并排一致' }), 201).ticket;
ok(await f.pm('POST', '/cards', { opId: f.op(), ticket: A.id, kind: 'plan', todo: '请看方案，决定是否按这个做', ifNot: '原生版先不动，继续用网页版',
  see: { text: '方案写在下面几条里：窗口头、卡片、步骤、留言条。', path: ['看板', '工单', A.id] },
  try: { steps: [{ do: '打开这张工单', expect: '看到大标题和三个小节' }, { do: '往下滑到「步骤进度」', expect: '看到六段进度条' }] },
  more: [['风险', '键盘弹出时留言条要上移，不能盖住内容。'], ['顺序', '先做详情，再做执行线。']] }), 201);
for (const [i, st] of ['todo', 'doing'].entries()) {
  ok(await f.pm('PUT', `/tickets/${A.id}/lanes/L${i + 1}`, { opId: f.op(), kind: 'claude', ref: `ref-${i}`, title: i ? '写原生页' : '读网页源码', assignee: 'apl', state: st === 'todo' ? 'done' : 'doing', model: 'claude', phase: 'build', startedAt: new Date(Date.now() - 3600e3).toISOString(), heartbeatAt: new Date().toISOString() }), 200);
}
ok(await f.pm('POST', '/messages', { opId: f.op(), kind: 'info', ticket: A.id, text: 'PM 已收单，开始读网页源码。' }), 201);
ok(await f.pm('POST', '/messages', { opId: f.op(), kind: 'info', ticket: A.id, text: '执行线 L1 读完了，L2 在写原生页。' }), 201);
const ref = { collabRef: { kind: 'ticket', id: A.id } };
ok(await say(f.owner, boot.homeConvUid, '先在这张工单上留一句话', ref), 201);

const B = ok(await f.pm('POST', '/tickets', { opId: f.op(), project: 'developer', type: 'change', title: '选一个颜色方案', understanding: '两个方案选一个。' }), 201).ticket;
ok(await f.pm('POST', '/cards', { opId: f.op(), ticket: B.id, kind: 'plan', todo: '选一个颜色方案', ifNot: '用默认配色',
  see: { text: '甲偏冷，乙偏暖。' }, try: { none: '看就行' },
  reply: { mode: 'choice', options: [{ key: 'a', title: '甲：偏冷', sub: '蓝灰', rec: true }, { key: 'b', title: '乙：偏暖', sub: '米黄', rec: false }] } }), 201);

const C = ok(await f.pm('POST', '/tickets', { opId: f.op(), project: 'developer', type: 'bug', title: '工单窗口的大标题很长很长，在手机上要排三行，往下滚的时候收成一行小标题，滚回顶上再恢复成原来的样子，这条用来验这个', understanding: '看标题收放' }), 201).ticket;

const web = readFileSync(process.argv[3]);
const port = Number(process.argv[4] || 0), host = process.argv[5] || '127.0.0.1';
const server = serve({ fetch: request => {
  if (request.method === 'GET' && ['/', '/chat/list'].includes(new URL(request.url).pathname)) return new Response(web, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  return f.app.fetch(request);
}, port, hostname: host });
await new Promise(r => server.once('listening', r));
const base = `http://${host}:${server.address().port}`;
f.app.config.publicOrigin = base;
f.app.config.extraOrigins = [];
writeFileSync(process.argv[2], JSON.stringify({ base, home: boot.homeConvUid, ticketA: A.id, ticketB: B.id, ticketC: C.id, ...f.users.owner }), { mode: 0o600 });
writeFileSync(process.argv[2].replace(/\.json$/, '.cookie'), f.owner.cookie, { mode: 0o600 });
console.log('ready', base, A.id, B.id, C.id);
process.on('SIGTERM', () => { f.close(); server.closeAllConnections(); server.close(); process.exit(0); });
