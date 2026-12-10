// T-431 版本页验证夹具：本机回环上的看板真后端（hostFamily），灌入像样的版本页数据：
// 三个产品（developer/tydd/sdk）的已上线版本、下一三个版本里的工单（含修复折叠、PM 建议缓发、待 PM 答复的加急请求、工作量）、
// 第 N 步开发顺序工单、排程预计完成文件（sched-eta.json）。不碰正式看板。
// 用法：node tools/release-fixture.mjs <out.json> <web index.html>
import { serve } from '@hono/node-server';
import { hostFamily } from '../modules/board/tests/fixtures/host.mjs';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'rel-fixture-'));
const etaFile = join(dir, 'sched-eta.json');
const f = await hostFamily({ collabExtra: { schedEtaFile: etaFile, productVersions: [{ id: 'developer', name: 'Developer' }, { id: 'tydd', name: 'TYDD' }, { id: 'sdk', name: 'SDK', era: 'new' }] } });
const ok = (r, s) => { if (r.status !== s) throw new Error(`${r.status} ${JSON.stringify(r.body)}`); return r.body; };
const boot = ok(await f.owner.req('GET', '/api/collab'), 200);
for (const [id, name] of [['developer', 'Developer'], ['tydd', 'TYDD'], ['sdk', 'SDK']]) ok(await f.pm('POST', '/projects', { opId: f.op(), id, name }), 201);
// 产品当前线上版本（正式环境由版本探测写入；这里直接写缓存）
f.db.prepare("INSERT INTO nweb_collab_state (key,value) VALUES ('productVersions',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify({
  developer: { prodVersion: '0.2.8', stale: false, era: 'new', legacyMax: '0.138.0' },
  tydd: { prodVersion: '0.2.3', stale: false, era: 'new', legacyMax: null },
  sdk: { prodVersion: '0.2.0', stale: false, era: 'new', legacyMax: null },
}));
const mk = async (b) => ok(await f.pm('POST', '/tickets', { opId: f.op(), type: 'feature', ...b }), 201).ticket;
const T = {};
T.a = await mk({ project: 'developer', title: '版本页原生化', release: '0.2.9', workload: { size: 'm', text: '约 3 小时', done: 2, total: 4, stuck: '' } });
T.b = await mk({ project: 'developer', title: '工单窗口检查器接入对话', release: '0.2.9', workload: { size: 's', text: '约 1 小时', done: 3, total: 3, stuck: '' } });
T.c = await mk({ project: 'developer', title: '看板首页顶部版本栏收成一行', release: '0.2.9', releaseSuggest: { to: '0.2.10', reason: '另一组先做' } });
T.d = await mk({ project: 'developer', title: '推送点开落到对应工单', release: '0.2.10' });
T.e = await mk({ project: 'developer', title: '素材库页原生化', release: '0.3.0' });
T.f = await mk({ project: 'developer', type: 'bug', title: '版本栏百分比偶尔显示 NaN', release: '0.2.9' });
T.g = await mk({ project: 'developer', type: 'bug', title: '深色模式下阶段条看不清', release: '0.2.9' });
T.h = await mk({ project: 'developer', title: '已过期的老号工单', release: '0.2.5' });
T.i = await mk({ project: 'developer', title: '上一版已上线的功能', release: '0.2.8' });
T.j = await mk({ project: 'tydd', title: '相册选图后上传进度', release: '0.2.4', workload: { size: 'l', text: '约 6 小时', done: 1, total: 5, stuck: '等素材库新组件' } });
T.k = await mk({ project: 'tydd', title: '消息已读回执', release: '0.2.5' });
T.l = await mk({ project: 'sdk', title: '底座加 visionOS 平台', release: '0.2.1' });
// 一张加急请求（待 PM 答复）
ok(await f.owner.req('POST', `/api/tickets/${T.d.id}/release-request`, { json: { action: 'urgent' } }), 200);
// 老板自己的开发顺序工单（待办清单用）
const o1 = await mk({ project: 'developer', title: '第1步 骨架卡', source: 'owner', said: ['原话：按顺序做'], release: '0.2.9' }).catch(() => null);
if (o1) { await mk({ project: 'developer', title: '第2步 版本页', source: 'owner', said: ['原话：按顺序做'], release: '0.2.9' }).catch(() => null); await mk({ project: 'tydd', title: '第3步 相册上传', source: 'owner', said: ['原话：按顺序做'], release: '0.2.4' }).catch(() => null); }
// 推进几张到不同阶段（done 一步＝走到下一步）
const adv = async (t, n) => { for (let i = 0; i < n; i++) ok(await f.pm('POST', `/tickets/${t.id}/step`, { opId: f.op(), done: {} }), 200); };
await adv(T.a, 8); await adv(T.b, 10); await adv(T.f, 4); await adv(T.j, 7); await adv(T.i, 16);
writeFileSync(etaFile, JSON.stringify({ updated: new Date().toISOString(), tickets: {
  [T.a.id]: { kind: 'eta', at: new Date(Date.now() + 4 * 3600e3).toISOString().replace('T', ' ').slice(0, 16) },
  [T.j.id]: { kind: 'noest', why: '等素材库新组件' },
} }));
const web = readFileSync(process.argv[3] ?? '/dev/null');
const server = serve({ fetch: request => {
  const u = new URL(request.url);
  if (request.method === 'GET' && ['/', '/chat/list'].includes(u.pathname)) return new Response(web, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  return Promise.resolve(f.app.fetch(request)).then(async r => { if (process.env.ADV_LOG && u.pathname.startsWith('/api/')) console.log(request.method, u.pathname, r.status); return r; });
}, port: 0, hostname: '127.0.0.1' });
await new Promise(r => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;
f.app.config.publicOrigin = base; f.app.config.extraOrigins = [`http://localhost:${server.address().port}`];
writeFileSync(process.argv[2], JSON.stringify({ base, home: boot.homeConvUid, tickets: Object.fromEntries(Object.entries(T).map(([k, v]) => [k, v.id])), ...f.users.owner, token: f.token }), { mode: 0o600 });
writeFileSync(process.argv[2].replace(/\.json$/, '.cookie'), f.owner.cookie, { mode: 0o600 });
console.log('ready', base);
process.on('SIGTERM', () => { f.close(); server.closeAllConnections(); server.close(); process.exit(0); });
