import { createHash } from 'node:crypto';
import { AppError } from '../../../../server/errors.mjs';
import { workflowV1 } from './workflow-v1.mjs';
import { iso, missing } from './views.mjs';
import { cardDisposition } from './card-display.mjs';

// T-092 progress digest, fact layer. No model is called here: facts come from the append-only change log
// (nweb_collab_change, filled by observe() after every version bump) plus the tickets' current state.
const DAY = 86400_000, JST = 9 * 3600_000;
const REUSE_MS = 10 * 60_000, STALE_MS = 2 * 60_000;
const PROJECTS = [['nweb', 'NWEB'], ['developer', 'Developer'], ['tydd', 'SolarDot Home'], ['mini', 'MINI'], ['hermes', 'Hermes 团队']];
const KINDS = ['done', 'advanced', 'started', 'waiting', 'soon'];
const SELF_CHECK = 'done:team-self-check';
const OTHER_CHECKS = `${SELF_CHECK}:other`;
const BOARD_LINE = '团队自查：修正了看板上几处浅色小字、项目标签和关闭按钮不够清楚的问题，不用你逐项确认。';
const BOARD_TICKETS = new Set(['T-239', 'T-241', 'T-242']);
const DRAFT_FORMAT = 2; // Recompute cached drafts that grouped the trio with unrelated checks.
const SOON_STEPS = new Set(['merge', 'toCanary']);
const SOON_PHASES = { merge: '合并', canary: '测试通道' };
const cut = (s, n) => [...String(s ?? '')].slice(0, n).join('');
export const jstDayStart = ms => Math.floor((ms + JST) / DAY) * DAY - JST;
export const jstDay = ms => new Date(ms + JST).toISOString().slice(0, 10);
const bad = reason => new AppError(422, 'bad_prose', '文字不合规', undefined, { reason });

export function createDigest({ store, ownerId, now = store.now, debounceMs = STALE_MS, judgments = null, log = () => {} }) {
  const { db } = store;
  const stepNames = Object.fromEntries(workflowV1.steps.map(s => [s.key, s.name]));
  const acctOf = id => id == null ? 'pm' : `u${id}`;
  const ownerAcct = acctOf(ownerId);
  let timer = null;

  // ---- change log ----
  const lanesOf = r => Object.fromEntries(JSON.parse(r.lanes).map(l => [l.id, { state: l.state, phase: l.phase ?? null }]));
  function observe() {
    // Only tickets whose revision or state differs from the snapshot are looked at.
    const rows = db.prepare('SELECT t.id,t.project_id,t.step_key,t.state,t.lanes,t.rev,t.source,t.reach FROM nweb_collab_ticket t LEFT JOIN nweb_collab_snap s ON s.ticket_id=t.id WHERE s.ticket_id IS NULL OR s.rev!=t.rev OR s.state!=t.state').all();
    const getSnap = db.prepare('SELECT data FROM nweb_collab_snap WHERE ticket_id=?');
    const seed = store.silent === true || store.getState('digestBaseline') == null;
    const put = db.prepare('INSERT INTO nweb_collab_snap(ticket_id,rev,state,data) VALUES(?,?,?,?) ON CONFLICT(ticket_id) DO UPDATE SET rev=excluded.rev,state=excluded.state,data=excluded.data');
    const add = db.prepare('INSERT INTO nweb_collab_change(at_ms,ticket_id,project_id,kind,lane_id,from_v,to_v) VALUES(?,?,?,?,?,?,?)');
    let logged = 0;
    const t = now();
    const row = (r, kind, lane, from, to) => { add.run(t, r.id, r.project_id, kind, lane, from ?? null, to ?? null); logged++; };
    for (const r of rows) {
      const cur = { step: r.step_key, state: r.state, lanes: lanesOf(r), source: r.source, prod: JSON.parse(r.reach).prod ?? null };
      const old = getSnap.get(r.id) && JSON.parse(getSnap.get(r.id).data);
      if (old && JSON.stringify(old) === JSON.stringify(cur)) { put.run(r.id, r.rev, r.state, JSON.stringify(cur)); continue; }
      if (!seed) {
        if (cur.source !== old?.source || cur.prod?.at !== old?.prod?.at) logged++;
        if (!old) row(r, 'created', null, null, cur.step);
        else {
          if (old.step !== cur.step) row(r, 'step', null, old.step, cur.step);
          if (old.state !== cur.state) row(r, cur.state === 'done' ? 'close' : 'state', null, old.state, cur.state);
        }
        for (const [id, l] of Object.entries(cur.lanes)) {
          const o = old?.lanes[id];
          if (!o) row(r, 'lane_new', id, null, l.state);
          else {
            if (o.state !== l.state) row(r, 'lane_state', id, o.state, l.state);
            if (o.phase !== l.phase) row(r, 'lane_phase', id, o.phase, l.phase);
          }
        }
      }
      put.run(r.id, r.rev, r.state, JSON.stringify(cur));
    }
    if (store.silent !== true) store.setState('digestBaseline', 1);
    if (logged) store.afterCommit(schedule);
  }
  store.onBump = () => { try { observe(); } catch (error) { log(`digest observe failed: ${error.message}`); } };
  observe();

  // ---- facts ----
  function compute(fromMs, toMs, range) {
    const tickets = db.prepare("SELECT id,project_id,title,said,state,step_key,step_since_ms,waiting,lanes,created_ms,source,reach FROM nweb_collab_ticket WHERE state!='dropped'").all();
    const names = new Map();
    for (const s of db.prepare('SELECT ticket_id,key,name FROM nweb_collab_step').all()) {
      if (!names.has(s.ticket_id)) names.set(s.ticket_id, {});
      names.get(s.ticket_id)[s.key] = s.name;
    }
    const cards = new Map();
    for (const c of db.prepare("SELECT id,ticket_id,kind,body,issued_ms FROM nweb_collab_card WHERE state='pending' ORDER BY issued_ms,num").all()) {
      if (!cardDisposition(JSON.parse(c.body)).waitsForOwner) continue;
      if (!cards.has(c.ticket_id)) cards.set(c.ticket_id, []);
      cards.get(c.ticket_id).push(c);
    }
    const changes = new Map();
    for (const c of db.prepare('SELECT * FROM nweb_collab_change WHERE at_ms>? AND at_ms<=? ORDER BY id').all(fromMs, toMs)) {
      if (!changes.has(c.ticket_id)) changes.set(c.ticket_id, []);
      changes.get(c.ticket_id).push(c);
    }
    // State at the window's end: the first later change's from_v, else the current value.
    const later = new Map();
    for (const c of db.prepare("SELECT ticket_id,kind,lane_id,from_v FROM nweb_collab_change WHERE at_ms>? AND kind IN ('step','state','close','lane_phase','lane_state') ORDER BY id").all(toMs)) {
      const k = `${c.ticket_id}|${c.kind === 'close' ? 'state' : c.kind}|${c.lane_id}`;
      if (!later.has(k)) later.set(k, c.from_v);
    }
    const atEnd = (id, kind, laneId, cur) => { const k = `${id}|${kind}|${laneId}`; return later.has(k) ? later.get(k) : cur; };
    const earlier = db.prepare('SELECT 1 FROM nweb_collab_change WHERE ticket_id=? AND id<? AND kind=? AND to_v=?');
    const firstDoing = db.prepare("SELECT 1 FROM nweb_collab_change WHERE ticket_id=? AND id<? AND kind IN ('lane_new','lane_state') AND to_v='doing'");
    const blocks = new Map(PROJECTS.map(([key, label]) => [key, { key, label, groups: Object.fromEntries(KINDS.map(k => [k, []])) }]));
    let linesDoing = 0;
    const selfChecks = [];
    for (const t of tickets) {
      const lanes = JSON.parse(t.lanes), open = t.state !== 'done';
      const stepName = key => names.get(t.id)?.[key] ?? stepNames[key] ?? key;
      const title = cut(t.title, 24);
      if (!blocks.has(t.project_id)) blocks.set(t.project_id, { key: t.project_id, label: t.project_id, groups: Object.fromEntries(KINDS.map(k => [k, []])) });
      const g = blocks.get(t.project_id).groups;
      const fact = (kind, suffix, text, at, extra = {}) => g[kind].push({ id: `${kind}:${t.id}${suffix}`, ticket: t.id, kind, text, ...extra, at: iso(at) });
      const ch = changes.get(t.id) ?? [];
      const close = ch.find(c => c.kind === 'close');
      if (t.source === 'internal') {
        const prod = JSON.parse(t.reach).prod, live = prod?.state === 'on' ? Date.parse(prod.at) : 0;
        const at = Math.max(close?.at_ms ?? 0, Number.isFinite(live) ? live : 0);
        if (at > fromMs && at <= toMs) selfChecks.push({ id: t.id, title: cut(t.title.replace(/\s+/g, ' '), 40), at });
        continue;
      }
      if (close) fact('done', '', cut((t.source === 'owner' && JSON.parse(t.said)[0]) || t.title, 40), close.at_ms);
      const steps = ch.filter(c => c.kind === 'step');
      if (!close && steps.length && steps[0].from_v !== steps.at(-1).to_v) {
        const a = steps[0].from_v, b = steps.at(-1).to_v;
        fact('advanced', '', `${title}：${stepName(a)}→${stepName(b)}`, steps.at(-1).at_ms, { fromStep: a, toStep: b });
      }
      const created = ch.find(c => c.kind === 'created');
      const build = steps.find(c => c.to_v === 'build' && !earlier.get(t.id, c.id, 'step', 'build'));
      const doing = ch.find(c => ['lane_new', 'lane_state'].includes(c.kind) && c.to_v === 'doing' && !firstDoing.get(t.id, c.id));
      const start = created ? [created, '新建'] : build ? [build, '开始制作'] : doing ? [doing, '第一条执行线开做'] : null;
      if (start) fact('started', '', `${title}：${start[1]}`, start[0].at_ms, start[0].lane_id ? { laneRef: start[0].lane_id } : {});
      // soon: judged on the state at the window's end, entered by an in-window event.
      const soonLanes = [];
      for (const l of lanes) {
        const phase = atEnd(t.id, 'lane_phase', l.id, l.phase ?? null), state = atEnd(t.id, 'lane_state', l.id, l.state);
        if (!SOON_PHASES[phase] || ['done', 'dropped'].includes(state)) continue;
        const lc = ch.filter(c => c.lane_id === l.id), moved = lc.findLast(c => c.kind === 'lane_phase');
        const entry = moved ? (moved.to_v === phase ? moved : null) : lc.find(c => c.kind === 'lane_new');
        if (entry) soonLanes.push({ id: l.id, title: l.title, phase, at: entry.at_ms });
      }
      const stepEnd = atEnd(t.id, 'step', null, t.step_key);
      const stepChange = SOON_STEPS.has(stepEnd) && !['done', 'dropped'].includes(atEnd(t.id, 'state', null, t.state))
        && (steps.length ? (steps.at(-1).to_v === stepEnd ? steps.at(-1) : null) : created?.to_v === stepEnd ? created : null);
      if (stepChange || soonLanes.length) {
        const parts = [];
        if (stepChange) parts.push(`到「${stepName(stepEnd)}」了`);
        for (const l of soonLanes) parts.push(`${cut(l.title, 16)}在${SOON_PHASES[l.phase]}`);
        const at = Math.max(stepChange?.at_ms ?? 0, ...soonLanes.map(l => l.at));
        fact('soon', '', `${title}：${parts.join('；')}`, at, !stepChange && soonLanes.length === 1 ? { laneRef: soonLanes[0].id } : {});
      }
      if (!open) continue;
      const pending = cards.get(t.id) ?? [];
      for (const c of pending) fact('waiting', `:${c.id}`, `${title}：待回复「${cut(JSON.parse(c.body).todo, 30)}」`, c.issued_ms, { cardId: c.id });
      // T-482: owner-wait counts only through a pending card (a bare waitingOn=owner is reverted to PM by the writer sweep).
      for (const l of lanes) {
        const at = Date.parse(l.changedAt ?? l.updatedAt);
        if (l.state === 'doing') linesDoing++;
        if (l.state === 'blocked') fact('waiting', `:${l.id}`, `阻塞：${cut(l.note || l.title, 40)}`, at, { laneRef: l.id });
      }

    }
    if (selfChecks.length) {
      selfChecks.sort((a, b) => a.at - b.at);
      const done = blocks.get('hermes').groups.done;
      const board = selfChecks.filter(s => BOARD_TICKETS.has(s.id));
      const trio = board.length === BOARD_TICKETS.size;
      if (trio) done.push({ id: SELF_CHECK, kind: 'done', text: BOARD_LINE, at: iso(board.at(-1).at) });
      const rest = trio ? selfChecks.filter(s => !BOARD_TICKETS.has(s.id)) : selfChecks;
      if (rest.length) {
        const titles = rest.slice(0, 3).map(s => s.title).join('、');
        const extra = rest.length > 3 ? `等 ${rest.length} 项` : '';
        done.push({ id: trio ? OTHER_CHECKS : SELF_CHECK, kind: 'done',
          text: `团队自查：${titles}${extra}，不用你逐项确认。`, at: iso(rest.at(-1).at) });
      }
    }
    const projects = [...blocks.values()].map(b => {
      for (const k of KINDS) b.groups[k].sort((x, y) => y.at.localeCompare(x.at) || x.id.localeCompare(y.id));
      return { ...b, empty: KINDS.every(k => !b.groups[k].length) };
    }).filter((b, i) => i < PROJECTS.length || !b.empty).sort((a, b) => {
      const ia = PROJECTS.findIndex(p => p[0] === a.key), ib = PROJECTS.findIndex(p => p[0] === b.key);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.key.localeCompare(b.key);
    }).map(b => ({ key: b.key, label: b.label, empty: b.empty, groups: b.groups }));
    const totals = Object.fromEntries(KINDS.map(k => [k, projects.reduce((n, p) => n + p.groups[k].length, 0)]));
    return { id: null, from: iso(fromMs), to: iso(toMs), range, generatedAt: iso(toMs), factsRev: 0, projects, totals: { ...totals, linesDoing }, prose: null };
  }
  const factsHash = d => createHash('sha1').update(JSON.stringify([d.projects, d.totals])).digest('hex');
  const factIds = d => d.projects.flatMap(p => KINDS.flatMap(k => p.groups[k].map(f => f.id)));

  // ---- storage ----
  function persist(acct, d) {
    db.prepare('DELETE FROM nweb_collab_digest WHERE seen_ms IS NULL AND gen_ms<?').run(now() - 2 * DAY);
    db.prepare(`INSERT INTO nweb_collab_digest(id,acct,range,from_ms,to_ms,gen_ms,body) VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET to_ms=excluded.to_ms,gen_ms=excluded.gen_ms,body=excluded.body`)
      .run(d.id, acct, d.range, Date.parse(d.from), Date.parse(d.to), now(), JSON.stringify(d));
  }
  const stored = id => db.prepare('SELECT * FROM nweb_collab_digest WHERE id=?').get(id);
  const fromOf = acct => store.getState(`digestSeen:${acct}`) ?? jstDayStart(now());

  // ---- draft (owner's "since" window, precomputed, debounced) ----
  function recomputeDraft() {
    const from = fromOf(ownerAcct), old = store.getState('digestDraft');
    const d = compute(from, now(), 'since'), hash = factsHash(d);
    const same = old && old.from === from && old.hash === hash;
    const rev = same ? old.rev : (store.getState('digestRev') ?? 0) + 1;
    if (!same) store.setState('digestRev', rev);
    d.factsRev = rev;
    d.id = `dr-${from}-${rev}`;
    d.prose = same ? old.body.prose : null;
    if (!same && old?.from === from && old.format == null && old.body.prose) {
      // Apply the wording upgrade to the cached facts; reuse prose only if the entire result matches.
      const check = old.body.projects.find(p => p.key === 'hermes')?.groups.done.find(f => f.id === SELF_CHECK);
      if (check && check.text !== BOARD_LINE) {
        check.text = BOARD_LINE;
        if (factsHash(old.body) === hash) {
          const prose = old.body.prose;
          d.prose = { ...prose, items: { ...prose.items, [SELF_CHECK]: BOARD_LINE } };
        }
      }
    }
    store.setState('digestDraft', { format: DRAFT_FORMAT, from, hash, rev, computedAt: now(), body: d });
    persist(ownerAcct, d);
    return d;
  }
  function draft() {
    const cur = store.getState('digestDraft');
    return cur?.format === DRAFT_FORMAT && !timer && cur.from === fromOf(ownerAcct) && now() - cur.computedAt <= STALE_MS ? cur.body : recomputeDraft();
  }
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => { timer = null; try { store.tx(recomputeDraft); } catch (error) { log(`digest draft failed: ${error.message}`); } }, debounceMs);
    timer.unref?.();
  }

  // ---- T-095: judgments the Supervisor made inside the window, read live (answer state is never frozen into the stored digest) ----
  const withJudgments = (d, to = d.to) => !judgments ? d : { ...d, judgments: judgments({ from: d.from, to: iso(Math.max(Date.parse(to), Date.parse(d.to)) + 1) }).items };

  // ---- API ----
  function get(acct, range) {
    if (!['since', 'today', '24h'].includes(range)) throw new AppError(400, 'bad_field', '字段不合规', undefined, { field: 'range', reason: '须为 since、today 或 24h' });
    const n = now();
    if (range === 'since') {
      const seen = store.getState(`digestSeen:${acct}`), last = store.getState(`digestLast:${acct}`);
      const row = last && stored(last);
      if (seen != null && n - seen < REUSE_MS && row) return withJudgments({ ...JSON.parse(row.body), stale: false, reused: true });
      if (acct === ownerAcct) {
        const d = store.tx(draft);
        return withJudgments({ ...d, stale: false, reused: false }, iso(n));
      }
    }
    const from = range === 'since' ? fromOf(acct) : range === 'today' ? jstDayStart(n) : n - DAY;
    const d = compute(from, n, range);
    d.id = `d-${acct}-${range}-${n}`;
    store.tx(() => persist(acct, d));
    return withJudgments({ ...d, stale: false, reused: false }, iso(n));
  }
  function seen(acct, id) {
    return store.tx(() => {
      const row = typeof id === 'string' ? stored(id) : null;
      if (!row || row.acct !== acct) throw missing();
      if (row.seen_ms == null) db.prepare('UPDATE nweb_collab_digest SET seen_ms=? WHERE id=?').run(now(), id);
      if (row.to_ms > (store.getState(`digestSeen:${acct}`) ?? 0)) {
        store.setState(`digestSeen:${acct}`, row.to_ms);
        store.setState(`digestLast:${acct}`, id);
      }
      return { ok: true, lastSeenDigestAt: iso(store.getState(`digestSeen:${acct}`)) };
    });
  }
  const seenView = r => withJudgments({ ...JSON.parse(r.body), seenAt: iso(r.seen_ms) });
  function history(acct, day) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day ?? '') || Number.isNaN(Date.parse(day))) throw new AppError(400, 'bad_field', '字段不合规', undefined, { field: 'day', reason: '形如 2026-11-22' });
    const start = Date.parse(day) - JST;
    return { day, items: db.prepare('SELECT * FROM nweb_collab_digest WHERE acct=? AND seen_ms>=? AND seen_ms<? ORDER BY seen_ms DESC,id DESC').all(acct, start, start + DAY).map(seenView) };
  }
  function days(acct) {
    const set = new Set(db.prepare('SELECT seen_ms FROM nweb_collab_digest WHERE acct=? AND seen_ms IS NOT NULL').all(acct).map(r => jstDay(r.seen_ms)));
    return { days: [...set].sort().reverse() };
  }
  function putProse(id, body) {
    return store.tx(() => {
      const d = draft();
      if (!stored(id)) throw missing();
      if (id !== d.id) throw bad('草稿已更新，请重新取草稿');
      const keys = Object.keys(body ?? {}).sort().join();
      if (keys !== 'factsRev,items,model,summary') throw bad('字段须正好是 factsRev、summary、items、model');
      if (body.factsRev !== d.factsRev) throw bad('factsRev 与当前不一致');
      if (typeof body.model !== 'string' || !body.model.trim() || [...body.model].length > 80) throw bad('model 须为 1–80 字');
      if (typeof body.summary !== 'string' || [...body.summary].length > 160) throw bad('summary 须为不超过 160 字的文字');
      if (!body.items || typeof body.items !== 'object' || Array.isArray(body.items)) throw bad('items 须为对象');
      const want = factIds(d).sort(), got = Object.keys(body.items).sort();
      if (want.length !== got.length || want.some((k, i) => k !== got[i])) throw bad('items 的键必须与事实条目一一对应');
      const checks = d.projects.find(p => p.key === 'hermes').groups.done.filter(f => f.id === SELF_CHECK || f.id === OTHER_CHECKS);
      for (const [k, v] of Object.entries(body.items)) {
        const max = checks.some(f => f.id === k) ? 160 : 60;
        if (typeof v !== 'string' || !v.trim() || [...v].length > max) throw bad(`items.${k} 须为 1–${max} 字`);
      }
      // This deterministic fact is already owner-facing; prose must not turn it into a quotation or a request.
      const items = { ...body.items };
      for (const f of checks) items[f.id] = f.text;
      const allowed = new Set(Object.values(d.totals).map(String));
      for (const m of body.summary.match(/\d+/g) ?? []) if (!allowed.has(m)) throw bad(`summary 里的数字 ${m} 不在 totals 里`);
      d.prose = { summary: body.summary, items, model: body.model.trim(), at: iso(now()) };
      const cur = store.getState('digestDraft');
      store.setState('digestDraft', { ...cur, body: d });
      persist(ownerAcct, d);
      return { ok: true, id: d.id, factsRev: d.factsRev, prose: d.prose };
    });
  }
  const stop = () => { clearTimeout(timer); timer = null; };
  return { acctOf, get, seen, history, days, draft: () => store.tx(draft), putProse, recomputeDraft, compute, stop };
}
