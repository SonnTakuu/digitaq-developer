// T-431 简报／运行状况／额度面板 夹具：本机回环上的独立看板（不连正式看板），带像样的数据：
//   · 几个项目和工单（有在跑、阻塞、等 Owner、暂缓）
//   · 运行状况快照（PUT /api/collab/pm/pulse：车道、各工单的卡片与预计时间、额度、系统、他最近的话）
//   · 额度快照文件（config.collab.aiUsageFile，Claude 三个账户＋GPT 两个，有一个周窗口用完）
//   · 简报（/api/digest 由工单变更日志算出）
// 用法：node tools/panels-fixture.mjs <out.json> <web index.html>   （起服务后一直开着，SIGTERM 退出）
// out.json 里写 base、owner 用户名与密码（0600，只在 .local 或 scratch 里放）。
import { serve } from '@hono/node-server';
import { hostFamily } from '../modules/board/tests/fixtures/host.mjs';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const nowS = Math.floor(Date.now() / 1000);
// 额度快照：与 modules/board/collab/ai-usage.mjs 的读法一致（PHP 包一层 base64 JSON）。
const win = (key, seconds, used, resetIn) => ({ key, seconds, used, reset_at: nowS + resetIn });
const snapshot = {
  updated_at: nowS,
  accounts: [
    { id: 'o1', username: 'plan-main@example.com', auto_reset: 'enabled', reset_credits: { available_count: 2 }, windows: [{ seconds: 18000, used: 22, reset_at: nowS + 9000 }, { seconds: 604800, used: 41, reset_at: nowS + 300000 }] },
  ],
  claude: {
    accounts: [
      { id: 'c1', name: 'team-a@example.com', fetched_at: nowS - 30, windows: [win('5h', 18000, 35, 7000), win('weekly', 604800, 52, 250000)] },
      { id: 'c2', name: 'team-b@example.com', fetched_at: nowS - 30, windows: [win('5h', 18000, 100, 3600), win('weekly', 604800, 71, 200000)] },
      { id: 'c3', name: 'a-rather-long-account-name.for-the-ellipsis@example.org', fetched_at: nowS - 30, windows: [win('5h', 18000, 5, 12000), win('weekly', 604800, 100, 90000)] },
    ],
  },
};
const dir = mkdtempSync(join(tmpdir(), 'panels-fixture-'));
const usageFile = join(dir, 'codex-pool-data.php');
writeFileSync(usageFile, `<?php return json_decode(base64_decode('${Buffer.from(JSON.stringify(snapshot)).toString('base64')}'), true);\n`);

const f = await hostFamily({ collabExtra: { aiUsageFile: usageFile } });
const ok = (r, s) => { if (r.status !== s) throw new Error(`${r.status} ${JSON.stringify(r.body)}`); return r.body; };
await f.owner.req('GET', '/api/collab');
ok(await f.pm('POST', '/projects', { opId: f.op(), id: 'developer', name: 'Developer' }), 201);
ok(await f.pm('POST', '/projects', { opId: f.op(), id: 'tydd', name: 'SolarDot Home' }), 201);
const mk = async (project, type, title, result) => ok(await f.pm('POST', '/tickets', { opId: f.op(), project, type, title, result }), 201).ticket;
const T = [
  await mk('developer', 'feature', '运行状况弹层在 Duo 内屏竖屏下贴行弹出', '弹层不挡页首按钮'),
  await mk('developer', 'feature', '额度面板第 4 版：结论、合计条、五级', '额度一眼看清'),
  await mk('developer', 'bug', '简报卡折叠后再展开丢滚动位置', '展开后回到原位置'),
  await mk('tydd', 'feature', '日历周视图的事件块窄档收成标题', '窄档只留标题'),
  await mk('developer', 'feature', '版本页待办清单预计时间', '预计时间对得上'),
];
for (const [i, t] of T.entries()) ok(await f.pm('POST', '/cards', { opId: f.op(), ticket: t.id, kind: 'plan', todo: `请看看第 ${i + 1} 项`, ifNot: '先调整', try: { none: '看就行' } }), 201);

const iso = ms => new Date(ms).toISOString();
// 执行线：T0 在跑（有心跳）、T1/T2/T4 阻塞（备注是团队写的话）、T3 排队
const lane = async (t, id, body) => ok(await f.pm('PUT', `/tickets/${t.id}/lanes/${id}`, { opId: f.op(), kind: 'hermes', ref: `t_${t.id}`, title: `${t.id} 执行`, assignee: 'dev', ...body }), 200);
await lane(T[0], 'L1', { state: 'doing', startedAt: iso(Date.now() - 40 * 60_000), heartbeatAt: iso(Date.now() - 60_000), model: 'claude-sonnet-5-5' });
await lane(T[1], 'L1', { state: 'blocked', note: '等产品负责人回复：额度面板的颜色定稿' });
await lane(T[2], 'L1', { state: 'blocked', note: '环境故障：测试环境未就绪', assignee: 'ops' });
await lane(T[3], 'L1', { state: 'todo', assignee: 'proto' });
await lane(T[4], 'L1', { state: 'blocked', note: `先等 ${T[0].id} 完成` });
const pulse = {
  v: 1, generatedAt: iso(Date.now() - 20_000), source: 'hermes-kanban',
  lanes: { running: 7, ready: 3, target: 8, max: 10, doneLastHour: 5, roles: [{ role: 'dev', running: 3 }, { role: 'proto', running: 2 }, { role: 'ops', running: 1 }, { role: 'pm', running: 1 }], notFull: { reason: 'quota_limited' } },
  paused: { tickets: [], projects: [] },
  tickets: [
    { ticket: T[0].id, state: 'running', via: 'train', eta: iso(Date.now() + 3 * 3600_000), noEta: null, cards: [{ status: 'running', role: 'dev', startedAt: iso(Date.now() - 40 * 60_000), eta: iso(Date.now() + 50 * 60_000), basis: { medianMin: 90, samples: 12 } }] },
    { ticket: T[1].id, state: 'blocked', noEta: 'blocked', blockedSince: iso(Date.now() - 3 * 3600_000), blockedWhy: '等产品负责人回复：额度面板的颜色定稿', blockedClass: { k: 'you', act: 'reply', obj: 'design' }, cards: [{ status: 'blocked', role: 'dev' }] },
    { ticket: T[2].id, state: 'blocked', noEta: 'blocked', blockedSince: iso(Date.now() - 5 * 3600_000), blockedWhy: '环境故障：测试环境未就绪', blockedClass: { k: 'stuck' }, cards: [{ status: 'blocked', role: 'ops' }] },
    { ticket: T[3].id, state: 'ready', noEta: 'no_history', cards: [{ status: 'ready', role: 'proto', queuePos: 2 }] },
    { ticket: T[4].id, state: 'blocked', noEta: 'blocked', blockedSince: iso(Date.now() - 2 * 3600_000), blockedWhy: `先等 ${T[0].id} 完成`, blockedClass: { k: 'park', to: 'dep', dep: T[0].id }, cards: [{ status: 'blocked', role: 'dev' }] },
  ],
  trains: {},
  quota: {
    accounts: [
      { id: 'c1', name: 'team-a@example.com', windows: [{ key: '5h', leftPct: 65, resetAt: iso(Date.now() + 7000_000) }, { key: 'weekly', leftPct: 48, resetAt: iso(Date.now() + 250_000_000) }] },
      { id: 'c2', name: 'team-b@example.com', windows: [{ key: '5h', leftPct: 0, resetAt: iso(Date.now() + 3600_000) }, { key: 'weekly', leftPct: 29, resetAt: iso(Date.now() + 200_000_000) }] },
    ],
    gptBalance: { credits: 1280 },
    budget: {
      at: iso(Date.now() - 60_000), capacity: 500, remaining: 262, remainingPct: 52.4, reserve: 75, available: 187, need: 142, enough: true, stop: false, needMin: 380, pctPerMin: 0.0374,
      pools: { claude: { accounts: 3, capacity: 300, remaining: 150 }, gpt: { accounts: 1, capacity: 200, remaining: 112 } },
      pace: { claude: { burnPerHour: 18.5, runsOutAt: iso(Date.now() + 8 * 3600_000), nextReset: iso(Date.now() + 5 * 3600_000) }, gpt: { burnPerHour: 6, runsOutAt: iso(Date.now() + 30 * 3600_000), nextReset: iso(Date.now() + 70 * 3600_000) } },
      est: { tier: { small: 4, normal: 11, newui: 28 }, lane: { dev: 12, proto: 9, ops: 5 }, samples: { small: 20, normal: 31, newui: 8 } },
      cards: [
        { title: '运行状况弹层贴行弹出', level: 0, needPct: 12, status: 'running' }, { title: '额度面板第 4 版', level: 1, needPct: 30, status: 'ready' },
        { title: '版本页待办清单预计时间', level: 2, needPct: 40, status: 'todo', held: true }, { title: '规则库只读页', level: 3, needPct: 20, status: 'ready' },
        { title: '夜间备份检查', level: 4, needPct: 10, status: 'ready', ops: true },
      ],
    },
  },
  system: { ok: true, problems: [], gateway: { state: 'up' }, board: { state: 'up' } },
  alerts: [], unavailable: [],
};
// T-486 往后七天：PANELS_FORECAST 指向一个 JSON（tools/board-pulse/snapshot.py 的 forecast() 在真读数上的输出），原样放进脉搏 quota.forecast；不给就不画这一块
if (process.env.PANELS_FORECAST) pulse.quota.forecast = JSON.parse(readFileSync(process.env.PANELS_FORECAST, 'utf8'));
const minted = await f.owner.req('POST', '/api/admin/collab/tokens', { json: { label: 'pulse' } });
const put = await f.app.request('/api/collab/pm/pulse', { method: 'PUT', headers: { authorization: `Bearer ${minted.body.token}`, 'content-type': 'application/json' }, body: JSON.stringify(pulse) });
if (put.status !== 200) throw new Error(`pulse ${put.status} ${await put.text()}`);
// 保持快照新鲜（运行状况 5 分钟不更新就变成「HH:MM 更新」）
const keep = setInterval(async () => { pulse.generatedAt = iso(Date.now() - 5000); pulse.quota.budget.at = iso(Date.now() - 20_000); if (pulse.quota.forecast) pulse.quota.forecast.at = iso(Date.now() - 20_000); await f.app.request('/api/collab/pm/pulse', { method: 'PUT', headers: { authorization: `Bearer ${minted.body.token}`, 'content-type': 'application/json' }, body: JSON.stringify(pulse) }); }, 90_000);

const web = process.argv[3] ? readFileSync(process.argv[3]) : Buffer.from('<!doctype html><title>fixture</title>');
const server = serve({ fetch: request => {
  const u = new URL(request.url);
  if (request.method === 'GET' && u.pathname === '/') return new Response(web, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  return f.app.fetch(request);
}, port: Number(process.env.PANELS_PORT || 0), hostname: '127.0.0.1' });
await new Promise(r => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;
f.app.config.publicOrigin = base; f.app.config.extraOrigins = [`http://localhost:${server.address().port}`];
writeFileSync(process.argv[2], JSON.stringify({ base, tickets: T.map(t => t.id), ...f.users.owner, token: f.token }), { mode: 0o600 });
console.log('ready', base);
process.on('SIGTERM', () => { clearInterval(keep); f.close(); server.closeAllConnections(); server.close(); process.exit(0); });
