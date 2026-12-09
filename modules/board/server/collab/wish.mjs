import { badField, iso } from './views.mjs';
import { object, text, oneOf } from './validate.mjs';

// T-350 (产品决定「从许愿到上线一条线」): the program part of the wish pipeline.
// Classify / dedupe / fast-or-standard are rules only (no model); the five stations are read from the
// ticket's own steps, so the list and the detail come from one function (wishView).

export const STATIONS = Object.freeze([
  ['wish', '许愿'], ['decide', '定案'], ['build', '开发'], ['check', '验收'], ['ship', '上线'],
].map(([key, name]) => ({ key, name })));
// workflow-v1 step keys -> station. Custom x-* steps belong to the station of the step before them.
const STEP_STATION = {
  ask: 'wish', intake: 'wish',
  research: 'decide', plan: 'decide', proto: 'decide', trial: 'decide',
  split: 'build', build: 'build', review: 'build', merge: 'build',
  toProto: 'check', toCanary: 'check', canary: 'check', integ: 'check',
  toDev: 'ship', release: 'ship', close: 'ship',
};
const KINDS = { ui: { name: '界面', type: 'change' }, feature: { name: '功能', type: 'feature' }, bug: { name: '缺陷', type: 'bug' }, rule: { name: '制度', type: 'rule' } };
// Order matters: a broken thing is a defect even when it names a button; a standing rule is a rule even when it names a page.
const KIND_WORDS = [
  ['bug', ['坏了', '报错', '出错', '错误', '打不开', '点不了', '点不动', '没反应', '不显示', '显示不出', '闪退', '崩', '卡死', '白屏', '黑屏', '闪', '跳', '丢了', '不见了', '失败', '不能用', '用不了', '不工作', '重叠', '截断', '溢出', '挡住', '盖住', '遮住', '看不到', '看不见', 'bug', 'crash', 'error']],
  ['rule', ['规则', '制度', '规矩', '流程', '以后都', '以后一律', '一律', '不许', '必须', '每次都要', '今后', '约定']],
  ['ui', ['圆角', '颜色', '配色', '字号', '字体', '间距', '留白', '对齐', '居中', '阴影', '透明', '图标', '按钮', '胶囊', '位置', '布局', '排版', '样式', '大一点', '小一点', '宽一点', '窄一点', '高一点', '矮一点', '亮一点', '暗一点', '粗一点', '细一点', '深色', '浅色', '暗色', '亮色', '文案', '文字', '措辞', '改名', '标题', '边框', '动效', '动画', '玻璃']],
];
// 快线 = 微调、文案、单页缺陷、已有组件重排；any of these three facts makes it 标准线.
const NEW_COMPONENT = ['新增', '新加', '加一个', '加个', '新建', '新组件', '新页面', '新的页面', '新功能', '做一个', '做个', '增加一个', '想要一个', '要一个', '加上'];
const DATA_WORDS = ['数据', '数据库', '迁移', '导入', '导出', '备份', '删除', '字段', '接口', '后端', '同步', '存储', '账号', '权限', '推送'];
const APPS = [['Developer', /developer|看板|协作/i], ['NWEB', /nweb/i], ['TYDD', /tydd/i], ['MINI', /\bmini\b/i], ['Sora', /sora/i], ['Kit', /素材库|\bkit\b/i], ['手表', /手表|watch/i], ['眼镜', /眼镜|rokid/i]];
// A leading「许愿：」is still accepted and dropped before judging.
const WISH_PREFIX = /^\s*许愿\s*[：:]\s*/;
const hits = (s, words) => words.filter(w => s.toLowerCase().includes(w.toLowerCase()));
const FILLER = /把|将|请|帮我|一下|一点|一些|稍微|有点|再|吧|呢|啊|了|的/g;
function bigrams(s) {
  const t = [...String(s).replace(FILLER, '').toLowerCase()].filter(ch => /[\p{L}\p{N}]/u.test(ch));
  const out = new Set();
  for (let i = 0; i < t.length - 1; i += 1) out.add(t[i] + t[i + 1]);
  return out;
}
export function similarity(a, b) {
  const x = bigrams(a), y = bigrams(b);
  if (!x.size || !y.size) return 0;
  let n = 0;
  for (const g of x) if (y.has(g)) n += 1;
  return (2 * n) / (x.size + y.size);
}

// No model: keyword rules; `sure` says whether a rule fired (false = the PM decides in the 30-second restatement).
export function classify(said, { files = [] } = {}) {
  const s = String(said ?? '');
  for (const [kind, words] of KIND_WORDS) {
    const found = hits(s, words);
    if (found.length) return { kind, name: KINDS[kind].name, type: KINDS[kind].type, sure: true, why: found.slice(0, 3) };
  }
  // A bare screenshot with a sentence that names no change is most often about what he sees.
  if (files.some(f => f?.kind === 'image')) return { kind: 'ui', name: KINDS.ui.name, type: KINDS.ui.type, sure: false, why: ['附了截图'] };
  return { kind: 'feature', name: KINDS.feature.name, type: KINDS.feature.type, sure: false, why: [] };
}

export function judgeTrack(said, kind) {
  const s = String(said ?? '');
  const apps = APPS.filter(([, re]) => re.test(s)).map(([name]) => name);
  const facts = {
    newComponent: hits(s, NEW_COMPONENT),
    crossApp: apps.length > 1 ? apps : [],
    touchesData: kind === 'rule' ? [] : hits(s, DATA_WORDS),
  };
  const why = [];
  if (facts.newComponent.length) why.push(`新增组件（${facts.newComponent[0]}）`);
  if (facts.crossApp.length) why.push(`跨 App（${facts.crossApp.join('、')}）`);
  if (facts.touchesData.length) why.push(`动数据（${facts.touchesData[0]}）`);
  // A feature the rules were never sure about is not a quick tweak: default to 标准线, not 快线.
  if (kind === 'feature' && !why.length) why.push('功能类没把握，默认标准线');
  const lane = why.length ? 'standard' : 'fast';
  return { lane, name: lane === 'fast' ? '快线' : '标准线', by: 'program', why: why.length ? why.join('；') : '不新增组件、不跨 App、不动数据',
    newComponent: facts.newComponent.length > 0, crossApp: facts.crossApp.length > 0, touchesData: facts.touchesData.length > 0 };
}

export function stationOf(key, steps = []) {
  if (STEP_STATION[key]) return STEP_STATION[key];
  const i = steps.findIndex(s => s.key === key);
  for (let j = i - 1; j >= 0; j -= 1) if (STEP_STATION[steps[j].key]) return STEP_STATION[steps[j].key];
  return 'wish';
}
export const packPath = id => `kit-staging/handoff/${id}/定案包/`;

export function createWishes({ store, service, writer }) {
  const { db, now } = store;
  const trackKey = id => `wishTrack:${id}`;
  const backKey = id => `wishBack:${id}`;

  // The one ticket dedupe (writer.similarOpen) with near-same titles on: the same wish, an open ticket, the same project.
  function triage({ text: said, project = null, files = [] }) {
    const kind = classify(said, { files });
    const track = judgeTrack(said, kind.kind);
    // Without a project (the wish box on the home conversation) every open project is searched.
    const projects = project ? [project] : db.prepare('SELECT id FROM nweb_collab_project WHERE archived_ms IS NULL ORDER BY sort,id').all().map(r => r.id);
    const dup = projects.flatMap(p => writer.similarOpen(p, said, { near: true }));
    return { kind, track, dup: dup.map(d => ({ ticket: d.id, title: d.title, why: d.why })) };
  }
  function setTrack(id, value, actor = 'program') {
    const prior = store.getState(trackKey(id));
    const next = { lane: value.lane, why: value.why, by: actor, at: iso(now()), ...(prior && prior.lane !== value.lane ? { was: prior.lane } : {}) };
    store.setState(trackKey(id), next);
    writer.audit('ticket', id, 'wish_track', { lane: next.lane, by: actor, why: next.why }, actor === 'program' ? 'system' : 'pm');
    return next;
  }
  // Design Lead (DES) or PM re-judges: one sentence of reason is required.
  function retrack(id, b) {
    object(b);
    service.row('ticket', id);
    const lane = oneOf(b.lane, ['fast', 'standard'], 'lane');
    const by = oneOf(b.by ?? 'proto', ['proto', 'pm'], 'by');
    const why = text(b.why, 'why', 200, true);
    if (!why.trim()) throw badField('why', '改判要写一句理由');
    return store.tx(() => {
      const track = setTrack(id, { lane, why }, by);
      return { ticket: id, track: view(track), version: writer.changed('tickets', id, 'ticket_changed', { fields: ['track'] }, null) };
    });
  }
  const view = t => t && { lane: t.lane, name: t.lane === 'fast' ? '快线' : '标准线', why: t.why, by: t.by, at: t.at, ...(t.was ? { was: t.was } : {}) };

  // Hook from lines.created / a voice transcript: every word of his to the PM (产品决定, no「许愿：」needed)
  // gets the program's first judgement before the PM sees it; whether it is a wish at all is the PM's call.
  function intake({ seq, text, project, files }) {
    const said = String(text ?? '').replace(WISH_PREFIX, '');
    if (seq == null || !said.trim()) return null;
    const row = db.prepare('SELECT payload FROM nweb_collab_inbox WHERE seq=?').get(seq);
    if (!row) return null;
    const t = triage({ text: said, project, files });
    let merged = null;
    for (const d of t.dup) {
      try {
        writer.ticket(d.ticket, { askAdd: [[...said].slice(0, 200).join('')] }, false, { actor: 'system' });
        writer.audit('ticket', d.ticket, 'wish_merged', { seq }, 'system');
        merged = d.ticket;
        break;
      } catch { /* e.g. a close card is waiting: leave it to the PM, the dup is still reported */ }
    }
    const wish = { kind: t.kind, track: t.track, dup: t.dup, merged, restate: restateLine(t, merged) };
    const payload = JSON.parse(row.payload);
    payload.say.wish = wish;
    db.prepare('UPDATE nweb_collab_inbox SET payload=? WHERE seq=?').run(JSON.stringify(payload), seq);
    store.setState(`wishSeq:${seq}`, wish);
    return wish;
  }
  // A starting point for the PM's 30-second restatement; the PM still writes the reply.
  function restateLine(t, merged) {
    const kind = `${t.kind.name}${t.kind.sure ? '' : '（待 PM 定）'}`;
    return merged ? `收到，归为${kind}；和 ${merged}「${t.dup.find(d => d.ticket === merged).title}」是同一件，已并进去，走${t.track.name}。`
      : `收到，归为${kind}，走${t.track.name}（${t.track.why}）。`;
  }
  // Hook from writer.ticket(create): a ticket made from a wish keeps the program's judgement; others are judged from title + words.
  function created(id, { title, said = [], fromInbox = [] }) {
    if (store.getState(trackKey(id))) return;
    const fromWish = (fromInbox ?? []).map(seq => store.getState(`wishSeq:${seq}`)).find(Boolean);
    const words = [title, ...said].join('\n');
    const track = fromWish?.track ?? judgeTrack(words, classify(words).kind);
    setTrack(id, { lane: track.lane, why: track.why });
  }

  // ---- one-line progress -------------------------------------------------------------------
  // Typical time a station takes, from the facts on closed steps (median of the last 50 finished passes).
  function typical(station) {
    const rows = db.prepare(`SELECT t.id,t.created_ms,s.pos,s.key,s.done_ms FROM nweb_collab_ticket t JOIN nweb_collab_step s ON s.ticket_id=t.id
      WHERE s.done_ms IS NOT NULL AND t.state!='dropped' ORDER BY t.id,s.pos`).all();
    const byTicket = new Map();
    for (const r of rows) (byTicket.get(r.id) ?? byTicket.set(r.id, { created: r.created_ms, steps: [] }).get(r.id)).steps.push(r);
    const spans = [];
    for (const { created, steps } of byTicket.values()) {
      const mine = steps.filter(s => stationOf(s.key, steps) === station);
      if (!mine.length) continue;
      const before = steps.filter(s => s.pos < mine[0].pos).map(s => s.done_ms);
      const start = before.length ? Math.max(...before) : created;
      const end = Math.max(...mine.map(s => s.done_ms));
      if (end > start) spans.push({ at: end, ms: end - start });
    }
    const last = spans.sort((a, b) => a.at - b.at).slice(-50).map(s => s.ms).sort((a, b) => a - b);
    return last.length ? { ms: last[Math.floor(last.length / 2)], n: last.length } : null;
  }
  function wishView(id, cache = new Map()) {
    const t = service.ticketView(id, { detail: true, pm: true });
    const steps = t.steps.filter(s => s.state !== 'skipped');
    const done = t.state === 'done';
    const current = done ? 'ship' : stationOf(t.step, t.steps);
    const ci = STATIONS.findIndex(s => s.key === current);
    const stations = STATIONS.map((s, i) => {
      const has = steps.some(x => stationOf(x.key, t.steps) === s.key);
      return { ...s, state: !has ? 'skipped' : done || i < ci ? 'done' : i === ci ? 'cur' : 'todo' };
    });
    const pending = t.pendingCards.length > 0;
    const waiting = done ? null : pending ? { who: 'owner', note: '有待你答复的卡', since: t.waitingOn?.since ?? null } : t.waitingOn ?? null;
    let eta = null;
    if (!done && t.state !== 'dropped') {
      const next = stations.slice(ci + 1).find(s => s.state !== 'skipped') ?? null;
      const passed = t.steps.filter(s => s.doneAt && stationOf(s.key, t.steps) !== current && STATIONS.findIndex(x => x.key === stationOf(s.key, t.steps)) < ci).map(s => Date.parse(s.doneAt));
      const entered = passed.length ? Math.max(...passed) : Date.parse(t.createdAt);
      if (!cache.has(current)) cache.set(current, typical(current));
      const typ = cache.get(current);
      const resume = t.lanes.map(l => Date.parse(l.resumeAt)).filter(Number.isFinite);
      let at = typ ? entered + typ.ms : null;
      if (at != null && resume.length) at = Math.max(at, ...resume);
      eta = { next: next ? { key: next.key, name: next.name } : { key: 'done', name: '完成' }, at: at == null ? null : iso(at),
        overdue: at != null && at < now(), basis: typ ? `同站已走完 ${typ.n} 件的中位用时` : '还没有同站走完的工单，算不出' };
    }
    const back = store.getState(backKey(id));
    return { ticket: t.id, title: t.title, project: t.project, type: t.type, state: t.state,
      station: { key: current, name: STATIONS[ci].name, since: t.stepSince }, stations, waiting, eta,
      track: view(store.getState(trackKey(id))), ...(back ? { back } : {}), pack: packPath(t.id) };
  }
  function list(q = {}) {
    const states = q.state === 'all' ? ['run', 'queue', 'done'] : q.state === 'done' ? ['done'] : ['run', 'queue'];
    if (q.project) service.project(q.project);
    const limit = q.limit == null ? 100 : Number(q.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 300) throw badField('limit');
    const rows = db.prepare(`SELECT id FROM nweb_collab_ticket WHERE state IN (${states.map(() => '?').join(',')}) ${q.project ? 'AND project_id=?' : ''}
      ORDER BY updated_ms DESC LIMIT ?`).all(...states, ...(q.project ? [q.project] : []), limit);
    const cache = new Map();
    return { version: store.version(), wishes: rows.map(r => wishView(r.id, cache)) };
  }
  function detail(id) {
    service.row('ticket', id);
    return { version: store.version(), wish: wishView(id) };
  }

  // ---- 「不满意」：his words on an「已上线」card send each wish on it back to 定案 with its 定案包 -----------------
  const DECIDE_STEPS = ['proto', 'plan', 'research'];
  function onHold({ card, text: said, first }) {
    if (card.kind !== 'release' || !first) return null;
    const body = JSON.parse(card.body);
    const ids = [...new Set([...(body.releaseLog?.changes ?? []).map(c => c.ticket), ...(body.wishes ?? [])])];
    if (!ids.length) ids.push(card.ticket_id);
    const back = [];
    for (const id of ids) {
      const row = db.prepare('SELECT id,state FROM nweb_collab_ticket WHERE id=?').get(id);
      if (!row || row.state === 'dropped') continue;
      const steps = service.ticketView(id, { detail: true, pm: true }).steps;
      const to = DECIDE_STEPS.map(k => steps.find(s => s.key === k && s.state !== 'skipped')).find(Boolean)?.key;
      if (!to) continue;
      if (row.state === 'done') db.prepare("UPDATE nweb_collab_ticket SET state='run',closed_ms=NULL WHERE id=?").run(id);
      writer.shift(id, to);
      const info = { at: iso(now()), card: card.id, said: [...String(said ?? '')].slice(0, 200).join(''), pack: packPath(id), step: to };
      store.setState(backKey(id), info);
      writer.update('ticket', id, { waiting: JSON.stringify({ who: 'pm', note: `已上线卡上不满意，回到定案；原定案包 ${info.pack}`, since: info.at }) });
      writer.audit('ticket', id, 'wish_back_to_decide', info, 'owner');
      back.push({ ticket: id, ...info });
    }
    return back.length ? back : null;
  }

  return { triage, intake, created, retrack, list, detail, wishView, onHold };
}
