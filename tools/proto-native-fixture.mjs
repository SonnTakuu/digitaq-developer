// T-431 原型页原生版的验证夹具：本机回环上起一个隔离的看板（不碰正式看板），种几条打磨对话（原型）：
// 有图纸的、已提交出方案的（带改前改后并排图和验收条目）、已定案的、没有文档的、已归档的。
// 用法：node tools/proto-native-fixture.mjs <out.json> <kit-catalog.json>
// out.json 里有 base、owner 账号、cookie（仅本机测试号，写成 0600）。检查器和拼图用替身（不跑 Playwright）。
import { serve } from '@hono/node-server';
import { hostFamily } from '../modules/board/tests/fixtures/host.mjs';
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
const [outFile, catalog] = process.argv.slice(2);
const f = await hostFamily();
f.config.collab.kitCatalog = catalog;
const ok = (r, s, what = '') => { if (r.status !== s) throw new Error(`${what} ${r.status} ${JSON.stringify(r.body)}`); return r.body; };
const page = name => JSON.parse(readFileSync(new URL(`../frontend/lib/designer/pages/${name}.json`, import.meta.url), 'utf8')).root;

// 出图替身：写 PNG，旁边记下这一档画的是哪棵树；拼图替身：树不一样就算变了
f.app.collab.advdoc.useChecker({
  engine: 'stub', structural: () => [],
  render: async (doc, o) => {
    if (!o.shots) return { warnings: [] };
    mkdirSync(o.outDir, { recursive: true });
    const shots = o.tiers.flatMap(tier => o.themes.map(theme => {
      const path = join(o.outDir, `${tier}-${theme}.png`);
      writeFileSync(path, f.png); writeFileSync(path + '.json', JSON.stringify(doc.root));
      return { tier, theme, path };
    }));
    const first = doc.root?.c?.[0]?.c?.[0]?.id ?? 'n1';
    return { warnings: [{ nodeId: first, tier: 'narrow', rule: '附录A-九-6', kind: 'hit', message: '「全部项目」文字胶囊在窄档点按区小于 44×44', severity: 'error' },
      { nodeId: first, tier: 'rail', rule: '8.8', kind: 'rail', message: '竖轴档页首按钮没有竖排进竖轴', severity: 'warn' }], shots };
  },
});
f.app.collab.advplan.useComposer(async ({ pairs, outDir }) => {
  mkdirSync(outDir, { recursive: true });
  return { pairs: pairs.map(p => {
    const tier = p.key.split('-')[0];
    const changed = !p.before || (readFileSync(p.before + '.json', 'utf8') !== readFileSync(p.after + '.json', 'utf8') && !['short', 'rail'].includes(tier));
    if (!changed) return { key: p.key, changed: false, bbox: null, before: null, after: null, pair: null };
    const out = s => { const fl = join(outDir, `${p.key}-${s}.png`); copyFileSync(p.after, fl); return fl; };
    return { key: p.key, changed: true, bbox: [10, 10, 40, 20], before: p.before ? out('before') : null, after: out('after'), pair: out('pair') };
  }) };
});

ok(await f.pm('POST', '/projects', { opId: f.op(), id: 'developer', name: 'Developer' }), 201, 'project');
const mk = async title => {
  const t = ok(await f.pm('POST', '/tickets', { opId: f.op(), project: 'developer', title, flow: 'full', said: ['要一个原型：' + title] }), 201, 'ticket').ticket;
  ok(await f.pm('POST', `/tickets/${t.id}/step`, { opId: f.op(), to: 'proto' }), 200, 'step');
  return t;
};
const polish = async t => ok(await f.owner.req('POST', '/api/collab/adv/polish', { json: { ticket: t.id } }), 200, 'polish').advisor;
const putDoc = async (a, body) => ok(await f.owner.req('PUT', `/api/collab/adv/${a.id}/doc`, { json: body }), 200, 'put');
const doc = async a => ok(await f.owner.req('GET', `/api/collab/adv/${a.id}/doc`), 200, 'get').doc;
const commit = async (a, ops, before) => {
  const cur = await doc(a);
  const r = ok(await f.owner.req('POST', `/api/collab/adv/${a.id}/doc/commit`, { json: { baseRev: cur.rev, ops, root: cur.root, notes: cur.notes, live: cur.live, ...(before ? { before } : {}) } }), 200, 'commit');
  await f.app.collab.advplan.idle(a.id);
  return r;
};

// 1 看板首页改版：图纸 → 改一处 → 提交出方案（待选）
const t1 = await mk('看板首页：状态分段和阻塞横幅'), a1 = await polish(t1);
const board = page('developer-board-home');
await putDoc(a1, { baseRev: 0, root: board, notes: [], title: '看板首页' });
const before1 = { root: JSON.parse(JSON.stringify(board)), notes: [] };
const first = (await doc(a1)).root;
const capsule = JSON.stringify(first).match(/"id":"([^"]+)","t":"ui\.capsule","p":\{"text":"全部项目"/)?.[1];
const ops1 = capsule ? [{ op: 'set', id: capsule, key: 'text', from: '全部项目', to: '项目' }] : [];
if (ops1.length) { const cur = await doc(a1); ok(await f.owner.req('PUT', `/api/collab/adv/${a1.id}/doc`, { json: { baseRev: cur.rev, ops: ops1 } }), 200, 'edit'); }
await commit(a1, ops1, before1);

// 2 对话页：图纸 → 提交 → 全部点完＝定案
const t2 = await mk('对话页：气泡和输入条'), a2 = await polish(t2);
const chat = page('developer-chat');
await putDoc(a2, { baseRev: 0, root: chat, notes: [], title: '对话页' });
const ops2 = [{ op: 'set', id: 'dc-b1', key: 'text', from: '这是一个示例需求。', to: '先把原型列表做出来。' }];
{ const cur = await doc(a2); ok(await f.owner.req('PUT', `/api/collab/adv/${a2.id}/doc`, { json: { baseRev: cur.rev, ops: ops2 } }), 200, 'edit2'); }
await commit(a2, ops2, { root: JSON.parse(JSON.stringify(chat)), notes: [] });
const p2 = (await f.owner.req('GET', `/api/collab/adv/${a2.id}/doc/plan`)).body.plan;
for (const it of p2.items) ok(await f.owner.req('POST', `/api/collab/adv/${a2.id}/doc/plan/pick`, { json: { n: p2.n, key: it.key, pick: it.key !== 'wide', ...(it.key === 'wide' ? { reason: '宽档气泡太窄' } : {}) } }), 200, 'pick');
await f.owner.req('POST', `/api/collab/adv/${a2.id}/doc/plan/accept`, { json: { n: p2.n, item: p2.accept[0].id, checked: true } });

// 3 只有图纸、还没提交
const t3 = await mk('版本页：待办清单'), a3 = await polish(t3);
await putDoc(a3, { baseRev: 0, root: page('sora-tasks'), notes: [], title: '版本页待办' });

// 4 没有文档的新对话；5 无工单的新原型；6 已归档
const t4 = await mk('规则库页'), a4 = await polish(t4);
const a5 = ok(await f.owner.req('POST', '/api/collab/adv/polish', { json: { title: '设置页（空白起步）' } }), 200, 'blank').advisor;
await putDoc(a5, { baseRev: 0, root: { id: 'n1', t: 'NavigationStack', p: { title: '新页面' }, c: [] }, notes: [], title: '设置页（空白起步）' });
const t6 = await mk('活动页（已归档）'), a6 = await polish(t6);
await putDoc(a6, { baseRev: 0, root: page('sora-today'), notes: [], title: '活动页' });
ok(await f.owner.req('POST', `/api/collab/adv/${a6.id}/archive`, {}), 200, 'archive');

const server = serve({ fetch: r => Promise.resolve(f.app.fetch(r)), port: Number(process.env.PORT || 0), hostname: '127.0.0.1' });
await new Promise(r => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;
f.app.config.publicOrigin = base; f.app.config.extraOrigins = [`http://localhost:${server.address().port}`];
// 本机测试号登录一次，拿 nweb_sid（给 Debug 模拟器 -NWEBDevCookieFile 用）
const lg = await fetch(base + '/api/auth/signin', { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify({ username: f.users.owner.username, password: f.users.owner.password }) });
const sid = (lg.headers.getSetCookie?.() ?? []).map(c => c.split(';')[0]).find(c => c.startsWith('nweb_sid=')) ?? '';
writeFileSync(outFile, JSON.stringify({ base, advisors: { board: a1.id, chat: a2.id, tasks: a3.id, none: a4.id, blank: a5.id, archived: a6.id }, cookie: sid, token: f.token }), { mode: 0o600 });
console.log('ready', base, lg.status);
process.on('SIGTERM', () => { f.close(); server.closeAllConnections(); server.close(); process.exit(0); });
