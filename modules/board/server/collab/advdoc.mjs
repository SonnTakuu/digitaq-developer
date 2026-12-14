import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import AdvDoc from '../../shared/advdoc.cjs';
import { createAdvCheck, TIERS, THEMES } from './advcheck.mjs';
import { AppError } from '../../../../server/errors.mjs';
import { badField } from './views.mjs';
import { object, array, text } from './validate.mjs';
import { readModules, readPages, kitMap, pageIds } from '../../../../server/design.mjs';

// T-163 原型设计器：每条打磨对话一份原型文档（容器—组件树），存在 nweb_collab_state 的 "advdoc:<对话 id>"，每次写 rev 加一、记 by。
// agent 用 PUT（整棵树，或 ops 按 id 改）；Owner 点 ✓ 用 commit：存新树（by=owner），同一事务里以 Owner 身份往这条对话发一条
// 改动清单消息，ops 跟着这条消息进收件箱（payload.say.doc），收件桥把它写进给 agent 的提示。合法性规则在 ../../shared/advdoc.cjs，前端用同一份。
const KIT_CATALOG = fileURLToPath(new URL('../../../../web/kit-catalog.json', import.meta.url));   // T-162 素材库的目录快照，前端读的也是它
const key = id => `advdoc:${id}`;
const ckey = id => `advcheck:${id}`;
const skey = id => `advsub:${id}`;   // 上次提交的那一版（整棵树）：提交清单＝它和当前版的差，所以换浏览器、换设备也一样；doc.subRev 记它的版本号   // T-156 最新一次检查的警告清单（按 rev），见 ./advcheck.mjs
const MAX_OPS = 500;
const MAX_TEXT = 4000;
const MAX_WAIT_MS = 60_000;
const RETRY_MS = 60_000;
// 写入被拒时，库外组件这一条也按警告清单的格式带回去（共同约定：kit-only）。
const kitWarnings = problems => problems.filter(p => p.code === 'not_in_kit')
  .map(p => ({ nodeId: p.id ?? null, tier: 'all', rule: 'kit-only', kind: 'not-in-kit', message: p.message, severity: 'error' }));

export function createAdvDoc({ store, chat, hub, advisor, ownerId, config, checker = createAdvCheck({ config }) }) {
  let cache = null;
  // Kit 组件编号 → { name 中文名, api 积木接口 }（目录里 kind=ui 的条目）；目录文件不在就是空的（那时只有容器和占位块能过）。
  function kit() {
    const path = config.collab?.kitCatalog ?? KIT_CATALOG;
    let st;
    try { st = statSync(path); } catch { return new Map(); }
    if (cache?.path === path && cache.mtime === st.mtimeMs) return cache.map;
    let map = new Map();
    try {
      const entries = JSON.parse(readFileSync(path, 'utf8')).entries;
      map = kitMap(entries);
      if (entries.some(e => e.designer)) AdvDoc.setCatalog(entries);   // 容器表（名字、档位、能放哪）跟着目录走，目录换了版本这里不用改（T-474 第 6 路）
    } catch { /* unreadable catalog = no Kit ids */ }
    cache = { path, mtime: st.mtimeMs, map };
    return map;
  }
  const read = id => store.getState(key(id));
  // T-156 第三期：校验的 ctx（约定 3.5）＝积木接口＋本 App 模块目录＋design/pages 页面清单；只拦错误，警告（warn）不拦
  const ctx = () => ({ kit: kit(), mods: readModules(), pages: pageIds(readPages()) });
  // 第一期存下的老文档可能本来就带接口不认的属性（旧属性名、p.hidden）：只拦这一步新出的错（同一节点同一种错已经在了就不拦），不替他改文档
  const errorsOf = (doc, c, cur) => {
    const old = new Set(cur?.root ? AdvDoc.check(cur, c).map(p => `${p.code}|${p.id}`) : []);
    return AdvDoc.check(doc, c).filter(p => !p.warn && !old.has(`${p.code}|${p.id}`));
  };
  // 库外组件优先报 not_in_kit（写入不生效），同一条进 warnings。
  const unfit = (problems, extra = {}) => {
    const first = problems.find(p => p.code === 'not_in_kit') ?? problems[0];
    const warnings = kitWarnings(problems);
    return new AppError(422, first?.code ?? 'ops_failed', first?.message ?? '有改动套不上', undefined, { problems, ...(warnings.length ? { warnings } : {}), ...extra });
  };
  const stale = cur => new AppError(409, 'stale_rev', '文档已经被改过了，先重读再写', undefined, { doc: cur });
  function rev(body, cur) {
    if (!Number.isSafeInteger(body.baseRev) || body.baseRev < 0) throw badField('baseRev', '要是不小于 0 的整数');
    if (body.baseRev > (cur?.rev ?? 0)) throw stale(cur);
    return body.baseRev;
  }
  const opsOf = v => array(v, 'ops', MAX_OPS).map((o, i) => object(o, `ops[${i}]`));
  // 逐条按 id 套；某条套上去以后整棵树不合法，就当它没套上（不改树）。
  function applyChecked(doc, ops, k) {
    let next = doc;
    const failed = [], problems = [], reasons = [];
    for (const o of ops) {
      const trial = AdvDoc.clone(next);
      const left = AdvDoc.apply(trial, [o]).length;
      const bad = left ? [] : errorsOf(trial, k, doc);
      if (left || bad.length) { failed.push(o); problems.push(...bad); reasons.push(AdvDoc.opWhy(o, next) || bad.find(p => p.code !== 'not_in_kit')?.message || ''); }
      else next = trial;
    }
    return { doc: next, failed, problems, reasons };
  }
  // 12-10 多页：第一页以外的各页（pages）和第一页的页名（homeTitle），没有就不写这两个字段（老文档原样）
  const pagesPart = d => ({ ...(Array.isArray(d?.pages) && d.pages.length ? { pages: d.pages } : {}), ...(typeof d?.homeTitle === 'string' && d.homeTitle ? { homeTitle: d.homeTitle } : {}) });
  // 整棵写（doc put、提交）：body 带了 pages／homeTitle 就用它的，没带就留着原来的（和 live 一样），免得只换第一页时把别的页弄丢
  const wholeOf = (body, cur) => ({ root: body.root, pages: body.pages !== undefined ? body.pages : cur?.pages, homeTitle: body.homeTitle !== undefined ? body.homeTitle : cur?.homeTitle, notes: body.notes ?? [], live: body.live ?? cur?.live ?? [] });
  // who = { by: 'owner' | 'agent', agent?: 写入的 agent 名 }
  function save(a, cur, next, who, title, committed = false) {
    const by = who.by;
    const doc = { v: 1, ticket: a.ticket ?? null, title: title ?? cur?.title ?? a.title ?? null, rev: (cur?.rev ?? 0) + 1, by, ...(by === 'agent' && who.agent ? { agent: who.agent } : {}),
      root: next.root, ...pagesPart(next), notes: next.notes ?? [], live: next.live ?? cur?.live ?? [] };
    // 上次提交的版本号：提交时记下这一版；第一版（还没提交过）就以它为起点
    const subRev = committed || !cur ? doc.rev : cur.subRev ?? (store.getState(skey(a.id)) ? undefined : doc.rev);
    if (subRev != null) { doc.subRev = subRev; if (subRev === doc.rev) store.setState(skey(a.id), { rev: doc.rev, root: doc.root, ...pagesPart(doc), notes: doc.notes, live: doc.live }); }
    // T-156 第二期：要／不要的定案记录跟着文档走（写树、写 ops、提交都不丢）；只有 decide() 往里加
    const decisions = next.decisions ?? cur?.decisions;
    if (Array.isArray(decisions) && decisions.length) doc.decisions = decisions;
    store.setState(key(a.id), doc);
    store.setState(ckey(a.id), structural(doc));
    store.afterCommit(() => {
      hub?.publish([ownerId], 'collab.adv.doc', { adv: a.id, rev: doc.rev, by, ...(doc.agent ? { agent: doc.agent } : {}) }, { durable: false });
      schedule(a.id);
    });
    return doc;
  }

  // ---- T-156 检查：结构类写入时同步判；渲染类在后台按 rev 跑（同一条对话一次只跑一份，跑完发现文档又变了就再跑最新的）。
  function structural(doc) {
    let warnings = [];
    try { warnings = checker.structural(doc, { kit: kit() }) ?? []; } catch (e) { warnings = [crashed('结构检查', e)]; }
    return { warnings, rev: doc.rev, ranAt: new Date().toISOString(), done: false, engine: checker.engine ?? null };
  }
  // 检查程序自己没跑成：给人看的只有这一句大白话（不带报错原文、路径），原文只记日志
  const crashed = (what, e) => {
    console.error(`[advcheck] ${what}没跑成：${String(e?.message ?? e).slice(0, 500)}`);
    return { nodeId: null, tier: 'all', rule: 'check', kind: 'spec', message: '检查这次没跑成，不影响编辑，已记下', severity: 'warn' };
  };
  const jobs = new Map();
  function schedule(id) {
    let j = jobs.get(id);
    if (!j) jobs.set(id, j = { running: null, timer: null });
    if (j.running) return j.running;   // 跑完会看文档是不是又变了
    const fresh = () => { const doc = read(id), c = store.getState(ckey(id)); return !doc || (c?.done && c.rev === doc.rev); };
    j.running = (async () => { while (!fresh()) await runOnce(id); })()
      .catch(() => {}).finally(() => { j.running = null; });
    return j.running;
  }
  async function runOnce(id) {
    const doc = read(id);
    if (!doc) return;
    const base = structural(doc);
    let warnings, failed = false;
    try { warnings = (await checker.render(doc, { adv: id, rev: doc.rev, kit: kit(), tiers: TIERS, themes: THEMES, shots: false }))?.warnings ?? []; }
    catch (e) { warnings = [crashed('显示检查', e)]; failed = true; }
    if (read(id)?.rev !== doc.rev) return;   // 跑的时候又写过：schedule 会再跑最新的那版
    const result = { ...base, warnings: [...base.warnings, ...warnings], ranAt: new Date().toISOString(), done: true };
    const j = jobs.get(id);
    if (!failed) j.fails = 0;
    else if ((j.fails = (j.fails ?? 0) + 1) <= 3) {   // 稍后自动重试（最多三次，隔一分钟）：到点那一版还没变就再跑一遍
      j.timer = setTimeout(() => { const c = store.getState(ckey(id)); if (c?.rev === result.rev && read(id)?.rev === c.rev) { store.setState(ckey(id), { ...c, done: false }); schedule(id); } }, RETRY_MS);
      j.timer.unref?.();
    }
    store.setState(ckey(id), result);
    const errors = result.warnings.filter(w => w.severity === 'error').length;
    hub?.publish([ownerId], 'collab.adv.check', { adv: id, rev: doc.rev, count: result.warnings.length, errors }, { durable: false });
  }
  // 关闭时清掉还没到点的重试计时器（RETRY_MS 的 setTimeout 登记在 j.timer）：到点后 store 已关，不能再碰。
  function stop() {
    for (const j of jobs.values()) if (j.timer) { clearTimeout(j.timer); j.timer = null; }
  }
  // 读警告清单；waitMs > 0 时等这条对话最新那版的检查跑完（最多 60 秒），超时就给手上有的（done: false）。
  async function check(id, { waitMs = 0 } = {}) {
    const a = advisor.get(id);
    const deadline = Date.now() + Math.min(Math.max(0, waitMs | 0), MAX_WAIT_MS);
    for (;;) {
      const doc = read(a.id);
      if (!doc) return { check: null };
      const cur = store.getState(ckey(a.id));
      if (cur?.done && cur.rev === doc.rev) return { check: cur };
      const job = schedule(a.id);   // 进程重启后没跑完的那版在这里补跑
      const left = deadline - Date.now();
      if (left <= 0) return { check: cur?.rev === doc.rev ? cur : structural(doc) };
      let timer;
      await Promise.race([job, new Promise(r => { timer = setTimeout(r, Math.min(left, 250)); })]);
      clearTimeout(timer);
    }
  }
  // 五档 × 亮暗出图（D 的检查模块出图，这里只给它路径），顺带返回同一次的警告。
  async function shots(id, body = {}) {
    object(body);
    const a = advisor.get(id);
    const doc = read(a.id);
    if (!doc) throw new AppError(404, 'no_doc', '这条对话还没有原型文档');
    const pick = (v, all, name) => {
      if (v == null || v === 'all' || (Array.isArray(v) && v.includes('all'))) return all;
      const list = array(v, name, all.length);
      for (const x of list) if (!all.includes(x)) throw badField(name, `只能是 ${all.join('／')} 或 all`);
      return list;
    };
    const tiers = pick(body.tiers, TIERS, 'tiers'), themes = pick(body.themes, THEMES, 'themes');
    const outDir = join(config.collab?.advShotsDir ?? join(config.dataDir ?? '.', 'advshots'), a.id, String(doc.rev));
    const r = await checker.render(doc, { adv: a.id, rev: doc.rev, kit: kit(), tiers, themes, shots: true, outDir });
    return { rev: doc.rev, tiers, themes, engine: checker.engine ?? null, shots: r?.shots ?? [], warnings: r?.warnings ?? [] };
  }

  // One picture that shots() made (the command line downloads them, so the paths it returns are on the caller's own disk).
  function shotFile(id, rev, name) {
    const a = advisor.get(id);
    if (!/^\d{1,9}$/.test(rev) || !/^(narrow|medium|wide|short|rail)-(light|dark)\.png$/.test(name)) throw new AppError(404, 'no_shot', '没有这张图');
    try { return readFileSync(join(config.collab?.advShotsDir ?? join(config.dataDir ?? '.', 'advshots'), a.id, rev, name)); }
    catch { throw new AppError(404, 'no_shot', '没有这张图'); }
  }

  function get(id) { const doc = read(advisor.get(id).id); return doc ? { doc, sub: store.getState(skey(doc ? advisor.get(id).id : id)) ?? null } : { doc: null }; }

  // 写一版：{baseRev, root, notes[, live][, title]} 整棵换（不带 live 就留着原来的 live），或 {baseRev, ops} 按 id 改；baseRev 落后 → 409 带当前文档。
  // agent（令牌标签 advisor）和 Owner 的自动存都走这里；who = { by: 'agent', agent } 或 { by: 'owner' }。
  // 返回 { doc, check }：check 是这一版的结构类警告（done: false，渲染类在后台跑，用 check() 等）。
  function put(id, body, who = { by: 'agent' }) {
    object(body);
    const a = advisor.get(id);
    const cur = read(a.id);
    if (rev(body, cur) !== (cur?.rev ?? 0)) throw stale(cur);
    const title = text(body.title, 'title', 80);
    const agent = who.by === 'agent' ? (text(body.agent, 'agent', 40) || who.agent || null) : null;
    const k = ctx();
    let next;
    if (body.ops != null) {
      if (body.root != null || body.notes != null || body.live != null || body.pages != null) throw badField('ops', '给 ops 时不带 root、pages、notes、live');
      if (!cur) throw new AppError(404, 'no_doc', '这条对话还没有原型文档，先用整棵树写一版');
      const ops = opsOf(body.ops);
      // 字段缺了、写错了先说清（第 N 条改动缺字段 X）；不再等套不上才报成「节点不在」，更不能把缺了 to 的 set 悄悄当成删属性
      const lead = m => (/^(缺字段|字段|应为)/.test(m) ? '' : '：') + m;
      for (let i = 0; i < ops.length; i++) { const m = AdvDoc.opWhy(ops[i], null); if (m) throw unfit([{ code: 'ops_failed', id: null, message: `第 ${i + 1} 条改动${lead(m)}` }], { failed: [ops[i]] }); }
      const r = applyChecked(cur, ops, k);
      if (r.failed.length) {
        const kitBad = r.problems.filter(p => p.code === 'not_in_kit');
        const at = i => `第 ${ops.indexOf(r.failed[i]) + 1} 条改动`, rest = r.failed.length - 1;
        const msg = r.reasons[0] ? `${at(0)}${lead(r.reasons[0])}${rest ? `（另有 ${rest} 条也没套上）` : ''}` : `${r.failed.length} 处改动套不上（改完放错位置）`;
        throw unfit([...kitBad, { code: 'ops_failed', id: null, message: msg }], { failed: r.failed });
      }
      next = r.doc;
    } else {
      next = wholeOf(body, cur);
      const problems = errorsOf(next, k, cur);
      if (problems.length) throw unfit(problems);
    }
    return store.tx(() => { const doc = save(a, cur, next, { by: who.by, agent }, title); store.bumpVersion(); return { doc, check: store.getState(ckey(a.id)) }; });
  }

  // 正在发的那条 ✓ 消息：record() 在同一事务里取走，放进收件箱条目。
  let pending = null;
  const take = convUid => {
    if (!pending || pending.adv !== convUid || pending.used) return null;
    pending.used = true;
    return pending.doc;
  };

  // Owner 点 ✓：{baseRev, ops, root, notes[, failed]}。baseRev 是最新版就存他的树；落后（agent 又改过）就把 ops 按 id 套到最新版上，
  // 套不上的和前端带来的 failed 一起原样写进清单。存树和发消息在一个事务里，消息发不出去树也不存。
  async function commit(id, body) {
    object(body);
    const a = advisor.get(id);
    const cur = read(a.id);
    if (!cur) throw new AppError(404, 'no_doc', '这条对话还没有原型文档');
    const base = rev(body, cur);
    const ops = opsOf(body.ops ?? []);
    const carried = body.failed == null ? [] : opsOf(body.failed);
    const k = ctx();
    let next, failed;
    if (base === cur.rev) {
      next = wholeOf(body, cur);
      const problems = errorsOf(next, k, cur);
      if (problems.length) throw unfit(problems);
      failed = carried;
    } else {
      const r = applyChecked(cur, ops, k);
      next = r.doc;
      failed = [...carried, ...r.failed];
    }
    const applied = ops.filter(o => !failed.includes(o));
    if (!applied.length && !failed.length) throw new AppError(400, 'no_changes', '没有改动');
    const changes = applied.map(o => AdvDoc.opItem(o, cur, next, k.kit));   // 给 agent 的结构：{kind, name, from, to, text}
    const lines = changes.map((c, i) => `${i + 1}. ${c.text}`);
    for (const o of failed) lines.push(`（没接上，请你看着办）${AdvDoc.opText(o, cur, cur, k.kit)}`);
    const tail = `\n（整棵新树已随这条提交）`;
    let said = `【画布改动 ${lines.length} 处】\n${lines.join('\n')}`;
    if ([...said].length + [...tail].length > MAX_TEXT) said = [...said].slice(0, MAX_TEXT - [...tail].length - 20).join('') + '\n……（后面的见 ops）';
    const clientId = `advdoc-${createHash('sha256').update(`${a.id}:${cur.rev}:${JSON.stringify(ops)}:${Math.random()}`).digest('hex').slice(0, 40)}`;
    let sent = null;
    const FAILED = Symbol('send failed');
    let doc;
    try {
      doc = store.tx(() => {
        const saved = save(a, cur, next, { by: 'owner' }, undefined, true);
        pending = { adv: a.id, used: false, doc: { rev: saved.rev, baseRev: base, ops: applied, changes, failed } };
        sent = chat.send(ownerId, a.id, { clientId, kind: 'text', text: said + tail });
        sent.catch(() => {});
        if (!pending.used) throw FAILED;
        store.bumpVersion();
        return saved;
      });
    } catch (e) {
      if (e !== FAILED) throw e;
      await sent;   // send failed before the message reached the inbox: this rethrows its reason
      throw new AppError(409, 'not_sent', '改动清单没能发进这条对话，文档没有改');
    } finally { pending = null; }
    return { doc, failed, msgUid: (await sent).message.id };
  }

  // T-156 第二期：方案定案（要／不要）写回同一份文档：decisions 末尾加一条，by=owner 新一版（画面不变，rev 加一、推 collab.adv.doc）。
  function decide(id, entry) {
    const a = advisor.get(id);
    return store.tx(() => {
      const cur = read(a.id);
      if (!cur) throw new AppError(404, 'no_doc', '这条对话还没有原型文档');
      const doc = save(a, cur, { ...cur, decisions: [...(cur.decisions ?? []), entry] }, { by: 'owner' });
      store.bumpVersion();
      return doc;
    });
  }

  return { get, put, commit, take, kit, check, shots, shotFile, decide, read: id => read(advisor.get(id).id), checker: () => checker, useChecker: c => { checker = c; }, stop };
}
