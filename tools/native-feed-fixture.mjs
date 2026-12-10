// T-431 原生动态页／总结页验证夹具：本机回环的看板实例（临时库），播种像样的数据（两个项目、多张工单、待回复卡、已回答卡、结果通知、
// 动态记录、简报事实）。只连回环地址，不碰正式看板。用法：node tools/native-feed-fixture.mjs <out.json>
// out.json（0600）写入地址与合成 Owner 账号，供模拟器登录。
import { serve } from '@hono/node-server';
import { hostFamily } from '../modules/board/tests/fixtures/host.mjs';
import { writeFileSync } from 'node:fs';
const f = await hostFamily();
const ok = (r, s) => { if (r.status !== s) throw new Error(`${r.status} ${JSON.stringify(r.body)}`); return r.body; };
const boot = ok(await f.owner.req('GET', '/api/collab'), 200);
for (const [id, name] of [['developer', 'Developer'], ['nweb', 'NWEB']]) ok(await f.pm('POST', '/projects', { opId: f.op(), id, name }), 201);
const mk = async (project, title, result) => ok(await f.pm('POST', '/tickets', { opId: f.op(), project, type: 'feature', title, result }), 201).ticket;
const t1 = await mk('developer', '工单窗口原生化', '工单窗口改成原生页');
const t2 = await mk('developer', '版本页加待办清单', '版本页多一块待办清单');
const t3 = await mk('nweb', '顶栏圆钮对齐', '顶栏圆钮对齐');
const t4 = await mk('nweb', '修复登录页空白', '登录页不再空白');
const card = async (t, kind, todo) => ok(await f.pm('POST', '/cards', { opId: f.op(), ticket: t.id, kind, todo, ifNot: '先按现状', try: { none: '看就行' } }), 201).card;
const c1 = await card(t1, 'plan', '请确认工单窗口原生化的方案：先做只读，再做回复。');
const c2 = await card(t2, 'plan', '待办清单按工单号排序，已完成的折叠，可以吗？');
const c3 = await card(t3, 'canary', '测试通道已放出，请看顶栏圆钮是否对齐。');
const c4 = await card(t4, 'plan', '登录页空白的修法：补一个兜底文案。');
for (const c of [c3, c4]) ok(await f.owner.req('POST', `/api/collab/cards/${c.id}/reply`, { json: { clientId: `fx-${c.id}`, rev: c.rev ?? 1, ok: true, text: '通过' } }), 200);
for (const [t, text] of [[t1, '工单窗口只读版已做完，等你确认方案。'], [t2, '版本页清单改好，已放到测试通道。'], [t3, '顶栏圆钮已对齐，可以验收。']])
  ok(await f.pm('POST', '/messages', { opId: f.op(), ticket: t.id, kind: 'info', text, advance: false }), 201);
ok(await f.pm('POST', `/tickets/${t4.id}/step`, { opId: f.op(), close: true }), 200);
const server = serve({ fetch: f.app.fetch, port: Number(process.env.PORT || 0), hostname: '127.0.0.1' });
await new Promise(r => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;
f.app.config.publicOrigin = base; f.app.config.extraOrigins = [`http://localhost:${server.address().port}`];
writeFileSync(process.argv[2], JSON.stringify({ base, home: boot.homeConvUid, tickets: [t1, t2, t3, t4].map(t => t.id), ...f.users.owner, token: f.token }), { mode: 0o600 });
console.log('ready', base);
process.on('SIGTERM', () => { f.close(); server.closeAllConnections(); server.close(); process.exit(0); });
