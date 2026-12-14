// T-156 原型设计器第二期：提交即出方案、要／不要在设计器里点、定案包。不调用模型。
//
// 提交（POST /api/collab/adv/:id/doc/commit，Owner）＝第一期的提交（改动清单发进对话，advdoc.commit）＋从同一份设计文档出方案：
//   1. 上次提交的那一版（advsub:<对话>；第一次提交用前端带来的 before）和这次提交的这一版，各按五档 × 亮暗出图（advcheck 的渲染，同一个检查模块）；
//   2. tools/advcheck/compose.py 逐档比：没变化的档位不出方案图；有变化的圈出改动处，拼改前｜改后并排图（一图一开关）；
//   3. 组件清单（只含素材库编号）、验收条目（可勾）由文档推出来；
//   4. 工单还开着就照常发一张「原型设计方案」卡（逐项是／否，每项一张并排图）到看板——同一张卡，设计器里点和看板上点哪边都算。
// 方案存 nweb_collab_state 的 advplan:<对话>（只留最新一版），每次变化推 collab.adv.plan {adv, n, state}。
// 全部点完＝定案：经那张卡回答（看板上点的直接走 service 的回答），store.onCardAnswered 同一事务里把结果写回设计文档
// （advdoc.decide：decisions 末尾加一条，带定案包：各档定案图、组件清单、验收条目），图从这次出图的临时目录收进附件后删掉目录。
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import AdvDoc from '../../shared/advdoc.cjs';
import { TIERS, THEMES, settings } from './advcheck.mjs';
import { AppError } from '../../../../server/errors.mjs';
import { badField } from './views.mjs';
import { object, text } from './validate.mjs';

const REPO = fileURLToPath(new URL('../../../../', import.meta.url));
const COMPOSE_PY = join(REPO, 'tools', 'advcheck', 'compose.py');
const KIT_CATALOG = join(REPO, 'web', 'kit-catalog.json');
const COMPOSE_TIMEOUT_MS = 60_000;
// 五档的叫法与尺寸（同设计器的 DZ.TIERS）
export const TIER_INFO = {
  narrow: { n: '窄档', dev: 'iPhone 17 Pro', w: 402, h: 874 },
  medium: { n: '中档', dev: 'iPad 竖放', w: 820, h: 1180 },
  wide: { n: '宽档', dev: '电脑窗口', w: 1440, h: 900 },
  short: { n: '矮档', dev: 'iPhone 横放', w: 874, h: 402 },
  rail: { n: '竖轴', dev: 'iPhone Duo 外屏（右侧竖排按钮栏）', w: 466, h: 678 },
};
// 没过的检查：同一块同一条规则只差在档位字样的合成一条（和设计器右栏、「提交」上的数字同一个口径），没跑成的「check」不算
const TW = /(窄档|中档|宽档|矮档|竖轴)(?:[、＋+和](窄档|中档|宽档|矮档|竖轴))*/, TWO = ['窄档', '中档', '宽档', '矮档', '竖轴'];
export function failedChecks(warns) {
  const by = new Map();
  for (const w of warns ?? []) {
    if (!w?.message || w.rule === 'check') continue;
    const m = TW.exec(w.message), base = m ? w.message.replace(TW, '\u0001') : w.message;
    const ids = (w.nodeIds?.length ? w.nodeIds : w.nodeId ? [w.nodeId] : []).slice().sort().join(',');
    const k = `${w.rule}|${ids}|${base}`;
    const h = by.get(k) ?? by.set(k, { rule: w.rule, severity: w.severity, base, tiers: new Set(), message: w.message }).get(k);
    if (w.severity === 'error') h.severity = 'error';
    for (const x of m ? m[0].split(/[、＋+和]/) : []) h.tiers.add(x);
  }
  return [...by.values()].map(h => ({ rule: h.rule, severity: h.severity, message: h.tiers.size ? h.base.replace('\u0001', TWO.filter(x => h.tiers.has(x)).join('、')) : h.message }));
}
const dims = t => `${TIER_INFO[t].dev} ${TIER_INFO[t].w}×${TIER_INFO[t].h}`;
const pkey = id => `advplan:${id}`;
const skey = id => `advsub:${id}`;
const hkey = id => `advplanold:${id}`;   // 更早的几版方案（新的在前），只读       // 上次提交的那一版（下一次方案的「改前」）
const ckey = card => `advplanCard:${card}`;

function runCompose(python, input) {
  return new Promise((resolve, reject) => {
    const p = spawn(python, [COMPOSE_PY], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { p.kill('SIGKILL'); reject(new Error('拼方案图超过 60 秒没跑完')); }, COMPOSE_TIMEOUT_MS);
    p.stdout.on('data', d => { out += d; });
    p.stderr.on('data', d => { err += d; if (err.length > 20000) err = err.slice(-20000); });
    p.on('error', e => { clearTimeout(timer); reject(e); });
    p.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`拼方案图退出 ${code}：${err.trim().split('\n').slice(-3).join(' ').slice(0, 400)}`));
      try { resolve(JSON.parse(out)); } catch { reject(new Error(`拼方案图输出读不了：${out.slice(0, 200)}`)); }
    });
    p.stdin.end(JSON.stringify(input));
  });
}

export function createAdvPlan({ store, advdoc, advisor, writer, service, files, hub, ownerId, config, composer = null, now = Date.now }) {
  let compose = composer ?? (input => runCompose(settings(config).python, input));
  const iso = (t = now()) => new Date(t).toISOString();
  const get = id => store.getState(pkey(id));
  const running = new Map();   // 对话 id → 正在出的方案号（进程内；重启后 building 的那版标「没出完」）
  let answering = null;        // 设计器里点完、经卡回答时为 'designer'（看板上点的是 'board'）
  function put(id, plan) {
    store.setState(pkey(id), plan);
    store.afterCommit(() => hub?.publish([ownerId], 'collab.adv.plan', { adv: id, n: plan.n, state: plan.state }, { durable: false }));
  }
  const shotsRoot = () => config.collab?.advShotsDir ?? join(config.dataDir ?? '.', 'advshots');

  // ---- 组件清单：只含素材库编号。容器、占位块按目录里的版式／组件条目对回编号（目录 usage 里的 t、data-t） ----
  let cat = null;
  function catalog() {
    const path = config.collab?.kitCatalog ?? KIT_CATALOG;
    if (cat?.path === path) return cat.map;
    const map = new Map();
    try {
      for (const e of JSON.parse(readFileSync(path, 'utf8')).entries ?? []) {
        if (!e || typeof e.id !== 'string') continue;
        const name = e.name?.zh || e.id;
        if (e.kind === 'ui') { map.set(e.id, { id: e.id, name }); const m = /data-t="(\w+)"/.exec(e.usage ?? ''); if (m && !map.has(m[1])) map.set(m[1], { id: e.id, name }); }
        else if (e.kind === 'layout') { try { const t = JSON.parse(e.usage).t; if (t && !map.has(t)) map.set(t, { id: e.id, name }); } catch { /* not a layout usage */ } }
      }
    } catch { /* no catalog: every type is unmapped */ }
    cat = { path, map };
    return map;
  }
  function components(doc) {
    const map = catalog(), seen = new Map(), missing = new Set();
    (function w(n) {
      if (!n || typeof n !== 'object') return;
      const hit = map.get(n.t);
      if (hit) { const c = seen.get(hit.id) ?? { id: hit.id, name: hit.name, count: 0 }; c.count++; seen.set(hit.id, c); }
      else if (n.t !== 'Spacer') missing.add(String(n.t));
      for (const c of Array.isArray(n.c) ? n.c : []) w(c);
    })(doc.root);
    return { list: [...seen.values()], missing: [...missing] };
  }

  // 这张工单已有的原型卡张数（看板上「第 N 版」就是它在这一串原型卡里的次序）
  const protoCards = ticket => store.db.prepare("SELECT COUNT(*) AS c FROM nweb_collab_card WHERE ticket_id=? AND kind='proto'").get(ticket).c;

  // ---- 读 ----
  // 给页面和 agent 的样子：去掉服务端自用的路径和源文档
  function view(p) {
    if (!p) return null;
    const { dir, src, raw, ...v } = p;
    return v;
  }
  function read(id) {
    const a = advisor.get(id);
    const p = get(a.id);
    if (p?.state === 'building' && running.get(a.id) !== p.n) {
      // 进程重启时还没出完：照实标出来，可以重出（源文档还在）
      p.state = 'failed'; p.error = '服务重启时这一版还没出完，点「重出」再出一次';
      store.tx(() => put(a.id, p));
    }
    return { plan: view(p), older: store.getState(hkey(a.id)) ?? [] };
  }

  // ---- 提交 ----
  async function submit(id, body) {
    object(body);
    const a = advisor.get(id);
    const kit = advdoc.kit();
    let before = store.getState(skey(a.id));
    if (!before && body.before != null) {
      const b = body.before;
      if (b && typeof b === 'object' && b.root && !AdvDoc.check({ root: b.root, notes: b.notes ?? [] }, kit).length) before = { rev: null, root: b.root, notes: b.notes ?? [] };
    }
    const { before: _drop, ...rest } = body;
    const r = await advdoc.commit(id, rest);
    const after = r.doc;
    const failed = new Set((r.failed ?? []).map(o => JSON.stringify(o)));
    // 改动清单：每项 {kind: 新增｜删除｜挪动｜改, name, from, to, text}；页面和验收条目显示 text，agent 拿整份结构
    const changes = (Array.isArray(rest.ops) ? rest.ops : []).filter(o => o && typeof o === 'object' && !failed.has(JSON.stringify(o)))
      .map(o => { try { return AdvDoc.opItem(o, before ?? after, after, kit); } catch { return null; } }).filter(Boolean).slice(0, 40);
    const plan = start(a, before, { rev: after.rev, root: after.root, notes: after.notes ?? [], live: after.live ?? [] }, changes);
    return { ...r, plan: view(plan) };
  }

  function start(a, before, after, changes) {
    const prev = get(a.id);
    if (prev?.dir && prev.state !== 'decided') rmSync(prev.dir, { recursive: true, force: true });
    // 上一版留作回看（只读）：方案页顶上的版本切换从这里取
    if (prev) store.setState(hkey(a.id), [{ ...view(prev), old: true }, ...(store.getState(hkey(a.id)) ?? [])]);
    // 版本号只用一个：和看板上那张方案卡同一个号（看板按这张工单的原型卡先后数，包括 PM 发的那张）；没有工单就用方案自己的序号
    const n = (prev?.n ?? 0) + 1, ver = a.ticket ? protoCards(a.ticket) + 1 : n;
    const plan = { n, ver, rev: after.rev, baseRev: before?.rev ?? null, first: !before, state: 'building', at: iso(), ticket: a.ticket ?? null,
      changes, lines: changes.map(c => c.text), items: [], components: [], componentsMissing: [], accept: [], warnings: 0, picks: {}, reasons: {}, card: null, src: { before, after } };
    store.tx(() => { store.setState(skey(a.id), { rev: after.rev, root: after.root, ...(after.pages?.length ? { pages: after.pages } : {}), ...(after.homeTitle ? { homeTitle: after.homeTitle } : {}), notes: after.notes }); put(a.id, plan); });
    running.set(a.id, plan.n);
    build(a, plan.n).catch(e => fail(a.id, plan.n, e)).finally(() => { if (running.get(a.id) === plan.n) running.delete(a.id); });
    return plan;
  }
  // 出图在后台跑：跑的时候进程在关库（测试收尾、服务停）就算了，不再抛
  function fail(id, n, e) {
    try { failNow(id, n, e); } catch { /* store already closed */ }
  }
  function failNow(id, n, e) {
    const p = get(id);
    if (!p || p.n !== n || p.state !== 'building') return;
    p.state = 'failed'; p.error = String(e?.message ?? e).slice(0, 400);
    store.tx(() => put(id, p));
  }
  const upload = (path, name, ticket) => files.put(readFileSync(path), 'image/png', name, ticket).fileId;

  async function build(a, n) {
    const p0 = get(a.id);
    const { before, after } = p0.src;
    const checker = advdoc.checker(), kit = advdoc.kit();
    const dir = join(shotsRoot(), a.id, `plan-${n}`);
    rmSync(dir, { recursive: true, force: true });
    store.tx(() => { const p = get(a.id); if (p?.n === n) { p.dir = dir; put(a.id, p); } });
    const ra = await checker.render({ v: 1, ...after }, { adv: a.id, rev: after.rev, kit, tiers: TIERS, themes: THEMES, shots: true, outDir: join(dir, 'after') });
    const rb = before ? await checker.render({ v: 1, root: before.root, notes: before.notes ?? [], live: [] }, { adv: a.id, rev: before.rev ?? 0, kit, tiers: TIERS, themes: THEMES, shots: true, outDir: join(dir, 'before') }) : null;
    if (get(a.id)?.n !== n) return;   // 又提交了一版：这一版作废
    const shot = (r, t, th) => r?.shots?.find(s => s.tier === t && s.theme === th)?.path ?? null;
    const pairs = [];
    for (const t of TIERS) for (const th of THEMES) if (shot(ra, t, th)) pairs.push({ key: `${t}-${th}`, before: shot(rb, t, th), after: shot(ra, t, th) });
    const comp = await compose({ pairs, outDir: join(dir, 'cmp') });
    if (get(a.id)?.n !== n) return;
    const by = Object.fromEntries((comp.pairs ?? []).map(x => [x.key, x]));
    const comps = components(after);
    const warns = [...(checker.structural(after, { kit }) ?? []), ...(ra.warnings ?? [])];
    store.tx(() => {
      const p = get(a.id);
      if (!p || p.n !== n) return;
      const tag = `${a.ticket ?? 'adv'}-方案${n}`;
      p.raw = {};   // 原图路径（定案时按要／不要收进定案包），只在服务端
      for (const t of TIERS) p.raw[t] = { after: Object.fromEntries(THEMES.map(th => [th, shot(ra, t, th)])), before: Object.fromEntries(THEMES.map(th => [th, shot(rb, t, th)])) };
      p.items = TIERS.filter(t => THEMES.some(th => by[`${t}-${th}`]?.changed)).map(t => {
        const images = {};
        for (const th of THEMES) {
          const c = by[`${t}-${th}`];
          if (!c?.changed) continue;
          images[th] = { pair: upload(c.pair, `${tag}-${t}-${th}-并排.png`, a.ticket), after: upload(c.after, `${tag}-${t}-${th}-改后.png`, a.ticket),
            ...(c.before ? { before: upload(c.before, `${tag}-${t}-${th}-改前.png`, a.ticket) } : {}), bbox: c.bbox };
        }
        return { key: t, tier: t, name: TIER_INFO[t].n, dims: dims(t), w: TIER_INFO[t].w, h: TIER_INFO[t].h, images };
      });
      p.components = comps.list; p.componentsMissing = comps.missing;
      const failed = failedChecks(warns);
      p.warnings = failed.length;   // 没过的处数：和设计器「提交」上的数字同一个口径
      let k = 0;
      const acc = [], add = (s, extra = {}) => acc.push({ id: `a${++k}`, text: s, checked: false, ...extra });
      for (const it of p.items) add(`${it.name}（${it.dims}）：做出来和定案图一致，亮色、暗色各看一张`, { tier: it.tier });
      for (const l of p.lines) add(`做到：${l}`);
      // 照实写：有没过的就列出没过的，不写「0 条」
      if (failed.length) {
        add(`五档亮暗显示检查还有 ${failed.length} 处没过，逐条处理`);
        for (const w of failed.slice(0, 10)) add(`${w.severity === 'error' ? '修掉' : '留意'}：${w.message}`);
        if (failed.length > 10) add(`另有 ${failed.length - 10} 处没过，在设计器右栏「检查」里看`);
      } else add('五档亮暗显示检查：没有未过的');
      add(`只用素材库组件：${p.components.map(c => c.name).join('、') || '（无）'}`);
      p.accept = acc;
      p.state = p.items.length ? 'ready' : 'nochange';
      p.builtAt = iso();
      delete p.src;
      put(a.id, p);
    });
    const p = get(a.id);
    if (p?.n !== n || p.state !== 'ready' || !a.ticket) return;
    // 方案卡：同一张卡也上看板；工单已结束等发不出去时照实记下，设计器里照样能点
    try {
      store.tx(() => {
        const res = writer.card(null, cardBody(a, p), true);
        const q = get(a.id);
        q.card = res.card.id;
        store.setState(ckey(res.card.id), a.id);
        put(a.id, q);
      });
    } catch (e) {
      store.tx(() => { const q = get(a.id); if (q?.n === n) { q.cardError = String(e?.message ?? e).slice(0, 200); put(a.id, q); } });
    }
  }
  function cardBody(a, p) {
    const acc = p.accept.map(x => `· ${x.text}`).join('\n');
    return {
      ticket: a.ticket, kind: 'proto', notify: 'default',
      todo: `设计器出了 ${p.items.length} 张改前改后图（左改前、右改后，改动处圈出），逐张点要／不要`,
      ifNot: '设计停在这一版，不进开发',
      see: { text: `第 ${p.ver} 版方案（设计文档第 ${p.rev} 版）。这张卡在设计器里点和在看板上点都算。` },
      try: { none: '方案卡不用上手试，看图点要／不要' },
      reply: { mode: 'yesno', items: p.items.map(it => ({ key: it.key, q: `${it.name}（${it.dims}）：要这样改吗？`, rec: true, ...(it.images.light?.pair || it.images.dark?.pair ? { image: it.images.light?.pair ?? it.images.dark.pair } : {}) })) },
      more: [['用到的组件', p.components.map(c => c.name).join('、').slice(0, 2000) || '（无）'],
        ['验收条目（定案后在设计器里勾）', acc.length > 2000 ? acc.slice(0, 1990) + '……' : acc]],
    };
  }

  // ---- 要／不要 ----
  function pick(id, body) {
    object(body);
    const a = advisor.get(id);
    return store.tx(() => {
      const p = get(a.id);
      if (!p || p.n !== body.n) throw new AppError(409, 'plan_changed', '方案已经换成新的一版，先刷新', undefined, { plan: view(p) });
      if (p.state !== 'ready') throw new AppError(409, 'plan_not_open', p.state === 'decided' ? '这一版已经定案' : '这一版方案现在不能点', undefined, { plan: view(p) });
      const it = p.items.find(i => i.key === body.key);
      if (!it) throw badField('key', '没有这一项');
      if (![true, false, null].includes(body.pick)) throw badField('pick', '要 true（要）、false（不要）或 null（还没定）');
      const reason = text(body.reason, 'reason', 200);
      if (body.pick === null) delete p.picks[it.key]; else p.picks[it.key] = body.pick;
      if (body.pick === false && reason?.trim()) p.reasons[it.key] = reason.trim(); else if (body.pick !== false || reason != null) delete p.reasons[it.key];
      put(a.id, p);
      if (!p.items.every(i => typeof p.picks[i.key] === 'boolean')) return { plan: view(p) };
      // 全部点完＝定案。有卡就经卡回答（看板那张同时变成已回），卡已不在待回（收回、退回 PM）就直接在设计器里定
      const row = p.card ? service.row('card', p.card) : null;
      if (row && row.state === 'pending') {
        answering = 'designer';
        try { service.replyCard(p.card, { clientId: `advplan-${a.id}-${p.n}-${now()}`, rev: row.rev, ok: true, picks: { ...p.picks } }); }
        finally { answering = null; }
      } else finalize(a.id, get(a.id), p.picks, p.reasons, 'designer');
      return { plan: view(get(a.id)) };
    });
  }
  // 看板上（或设计器经卡）回答了方案卡：service 的同一事务里调到这里
  function cardAnswered(row, answer) {
    const advId = store.getState(ckey(row.id));
    if (!advId) return;
    const p = get(advId);
    if (!p || p.card !== row.id || p.state !== 'ready') return;
    const via = answering ?? 'board';
    // Salient distinction: only a complete set of answers or the liaison's explicit resolution decides the document. A hold never reaches this hook.
    const all = answer.picks && p.items.every(i => typeof answer.picks[i.key] === 'boolean');
    if (all && answer.decision !== 'rework') {
      const reasons = Object.fromEntries(Object.entries(answer.notes ?? {}).filter(([k, v]) => v?.text && answer.picks[k] === false).map(([k, v]) => [k, v.text]));
      finalize(advId, p, answer.picks, { ...p.reasons, ...reasons }, via);
    } else if (!answer.picks || answer.decision === 'rework') {
      p.state = 'returned'; p.returned = { text: answer.text ?? null, at: iso(), via };
      put(advId, p);
      advdoc.decide(advId, { n: p.n, at: iso(), by: 'owner', via, result: 'returned', text: answer.text ?? null, rev: p.rev, card: row.id });
    }
  }
  function finalize(id, p, picks, reasons, via) {
    const keep = Object.fromEntries(p.items.map(i => [i.key, picks[i.key] === true]));
    const changed = new Set(p.items.map(i => i.key));
    const shots = [], tag = `${p.ticket ?? 'adv'}-定案${p.n}`;
    for (const t of TIERS) for (const th of THEMES) {
      const from = changed.has(t) && !keep[t] ? 'before' : 'after';
      const path = p.raw?.[t]?.[from]?.[th];
      if (path && existsSync(path)) shots.push({ tier: t, theme: th, from, fileId: upload(path, `${tag}-${t}-${th}.png`, p.ticket) });
    }
    const accept = p.accept.map(x => x.tier && !keep[x.tier] ? { ...x, text: `${TIER_INFO[x.tier].n}（${dims(x.tier)}）：保持改前的样子（这一档不要）` } : x);
    const pack = { shots, components: p.components.map(c => c.id), accept: accept.map(({ id, text: s }) => ({ id, text: s })) };
    const why = Object.fromEntries(Object.entries(reasons ?? {}).filter(([k, v]) => v && keep[k] === false));
    advdoc.decide(id, { n: p.n, at: iso(), by: 'owner', via, result: 'decided', rev: p.rev, card: p.card ?? null, picks: keep, reasons: why, pack });
    const dir = p.dir;
    Object.assign(p, { state: 'decided', decidedAt: iso(), via, picks: keep, reasons: why, pack, accept });
    delete p.raw; delete p.dir;
    put(id, p);
    if (dir) store.afterCommit(() => rmSync(dir, { recursive: true, force: true }));
  }

  // 验收条目打勾（方案出好以后，定案前后都能勾）
  function accept(id, body) {
    object(body);
    const a = advisor.get(id);
    return store.tx(() => {
      const p = get(a.id);
      if (!p || p.n !== body.n) throw new AppError(409, 'plan_changed', '方案已经换成新的一版，先刷新', undefined, { plan: view(p) });
      if (!['ready', 'decided'].includes(p.state)) throw new AppError(409, 'plan_not_open', '这一版方案现在不能勾');
      const x = p.accept.find(i => i.id === body.item);
      if (!x) throw badField('item', '没有这一项');
      if (typeof body.checked !== 'boolean') throw badField('checked', '必须为布尔值');
      x.checked = body.checked;
      put(a.id, p);
      return { plan: view(p) };
    });
  }
  // 出图没成（检查环境缺、服务重启）：用同一份源文档再出一次
  function retry(id, body) {
    object(body);
    const a = advisor.get(id);
    const p = get(a.id);
    if (!p || p.n !== body.n) throw new AppError(409, 'plan_changed', '方案已经换成新的一版，先刷新', undefined, { plan: view(p) });
    if (p.state !== 'failed' || !p.src) throw new AppError(409, 'plan_not_failed', '这一版不用重出');
    p.state = 'building'; delete p.error;
    store.tx(() => put(a.id, p));
    running.set(a.id, p.n);
    build(a, p.n).catch(e => fail(a.id, p.n, e)).finally(() => { if (running.get(a.id) === p.n) running.delete(a.id); });
    return { plan: view(p) };
  }
  // 测试用：等这条对话正在出的那版出完
  async function idle(id, ms = 30_000) {
    const end = Date.now() + ms;
    while (running.has(id) && Date.now() < end) await new Promise(r => setTimeout(r, 20));
  }

  store.onCardAnswered = cardAnswered;
  return { submit, read, pick, accept, retry, idle, components, useComposer: c => { compose = c; } };
}
