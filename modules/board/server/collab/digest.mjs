import { createHash } from 'node:crypto';
import { AppError } from '../../../../server/errors.mjs';
import { workflowV1 } from './workflow-v1.mjs';
import { iso, missing } from './views.mjs';

// T-092 progress digest, fact layer. No model is called here: facts come from the append-only change log
// (nweb_collab_change, filled by observe() after every version bump) plus the tickets' current state.
const DAY = 86400_000, JST = 9 * 3600_000;
const REUSE_MS = 10 * 60_000, STALE_MS = 2 * 60_000;
const KINDS = ['done', 'advanced', 'started', 'waiting', 'soon'];
const SOON_STEPS = new Set(['review', 'merge', 'toProto', 'toCanary']);
const SOON_PHASES = { merge: '合并', canary: 'Canary' };
const cut = (s, n) => [...String(s ?? '')].slice(0, n).join('');
export const jstDayStart = ms => Math.floor((ms + JST) / DAY) * DAY - JST;
export const jstDay = ms => new Date(ms + JST).toISOString().slice(0, 10);
const bad = reason => new AppError(422, 'bad_prose', '文字不合规', undefined, { reason });

export function createDigest({ store, ownerId, projects: PROJECTS = [], now = store.now, debounceMs = STALE_MS, log = () => {} }) {
  const { db } = store;
  const stepNames = Object.fromEntries(workflowV1.steps.map(s => [s.key, s.name]));
  const acctOf = id => id == null ? 'pm' : `u${id}`;
  const ownerAcct = acctOf(ownerId);
  let timer = null;

  // ---- change log ----
  const lanesOf = r => Object.fromEntries(JSON.parse(r.lanes).map(l => [l.id, { state: l.state, phase: l.phase ?? null }]));
  function observe() {
    // Only tickets whose revision or state differs from the snapshot are looked at.
    const rows = db.prepare('SELECT t.id,t.project_id,t.step_key,t.state,t.lanes,t.rev FROM nweb_collab_ticket t LEFT JOIN nweb_collab_snap s ON s.ticket_id=t.id WHERE s.ticket_id IS NULL OR s.rev!=t.rev OR s.state!=t.state').all();
    const getSnap = db.prepare('SELECT data FROM nweb_collab_snap WHERE ticket_id=?');
    const seed = store.silent === true || store.getState('digestBaseline') == null;
    const put = db.prepare('INSERT INTO nweb_collab_snap(ticket_id,rev,state,data) VALUES(?,?,?,?) ON CONFLICT(ticket_id) DO UPDATE SET rev=excluded.rev,state=excluded.state,data=excluded.data');
    const add = db.prepare('INSERT INTO nweb_collab_change(at_ms,ticket_id,project_id,kind,lane_id,from_v,to_v) VALUES(?,?,?,?,?,?,?)');
    let logged = 0;
    const t = now();
    const row = (r, kind, lane, from, to) => { add.run(t, r.id, r.project_id, kind, lane, from ?? null, to ?? null); logged++; };
    for (const r of rows) {
      const cur = { step: r.step_key, state: r.state, lanes: lanesOf(r) };
      const old = getSnap.get(r.id) && JSON.parse(getSnap.get(r.id).data);
      if (old && JSON.stringify(old) === JSON.stringify(cur)) { put.run(r.id, r.rev, r.state, JSON.stringify(cur)); continue; }
      if (!seed) {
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
    const tickets = db.prepare("SELECT id,project_id,title,said,state,step_key,step_since_ms,waiting,lanes,created_ms FROM nweb_collab_ticket WHERE state!='dropped'").all();
    const names = new Map();
    for (const s of db.prepare('SELECT ticket_id,key,name FROM nweb_collab_step').all()) {
      if (!names.has(s.ticket_id)) names.set(s.ticket_id, {});
      names.get(s.ticket_id)[s.key] = s.name;
    }
    const cards = new Map();
    for (const c of db.prepare("SELECT id,ticket_id,kind,body,issued_ms FROM nweb_collab_card WHERE state='pending' ORDER BY issued_ms,num").all()) {
      if (!cards.has(c.ticket_id)) cards.set(c.ticket_id, []);
      cards.get(c.ticket_id).push(c);
    }
    const changes = new Map();
    for (const c of db.prepare('SELECT * FROM nweb_collab_change WHERE at_ms>? AND at_ms<=? ORDER BY id').all(fromMs, toMs)) {
      if (!changes.has(c.ticket_id)) changes.set(c.ticket_id, []);
      changes.get(c.ticket_id).push(c);
    }
    const earlier = db.prepare('SELECT 1 FROM nweb_collab_change WHERE ticket_id=? AND id<? AND kind=? AND to_v=?');
    const firstDoing = db.prepare("SELECT 1 FROM nweb_collab_change WHERE ticket_id=? AND id<? AND kind IN ('lane_new','lane_state') AND to_v='doing'");
    const blocks = new Map(PROJECTS.map(([key, label]) => [key, { key, label, groups: Object.fromEntries(KINDS.map(k => [k, []])) }]));
    let linesDoing = 0;
    for (const t of tickets) {
      const lanes = JSON.parse(t.lanes), open = t.state !== 'done';
      const stepName = key => names.get(t.id)?.[key] ?? stepNames[key] ?? key;
      const title = cut(t.title, 24);
      if (!blocks.has(t.project_id)) blocks.set(t.project_id, { key: t.project_id, label: t.project_id, groups: Object.fromEntries(KINDS.map(k => [k, []])) });
      const g = blocks.get(t.project_id).groups;
      const fact = (kind, suffix, text, at, extra = {}) => g[kind].push({ id: `${kind}:${t.id}${suffix}`, ticket: t.id, kind, text, ...extra, at: iso(at) });
      const ch = changes.get(t.id) ?? [];
      const close = ch.find(c => c.kind === 'close');
      if (close) fact('done', '', cut(JSON.parse(t.said)[0] || t.title, 40), close.at_ms);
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
      if (!open) continue;
      const pending = cards.get(t.id) ?? [];
      const w = t.waiting ? JSON.parse(t.waiting) : null;
      for (const c of pending) fact('waiting', `:${c.id}`, `${title}：等你回「${cut(JSON.parse(c.body).todo, 30)}」`, c.issued_ms, { cardId: c.id });
      if (!pending.length && w?.who === 'owner') fact('waiting', '', `${title}：等你${w.note ? `：${cut(w.note, 30)}` : '定'}`, Date.parse(w.since) || t.step_since_ms);
      for (const l of lanes) {
        const at = Date.parse(l.changedAt ?? l.updatedAt);
        if (l.state === 'doing') linesDoing++;
        if (l.state === 'blocked') fact('waiting', `:${l.id}`, `卡住：${cut(l.note || l.title, 40)}`, at, { laneRef: l.id });
        if (SOON_PHASES[l.phase] && !['done', 'dropped'].includes(l.state)) fact('soon', `:${l.id}`, `${title}：${cut(l.title, 16)}在${SOON_PHASES[l.phase]}`, at, { laneRef: l.id });
      }
      if (SOON_STEPS.has(t.step_key)) fact('soon', '', `${title}：到「${stepName(t.step_key)}」了`, t.step_since_ms);
    }
    const projects = [...blocks.values()].map(b => {
      for (const k of KINDS) b.groups[k].sort((x, y) => y.at.localeCompare(x.at) || x.id.localeCompare(y.id));
      return { ...b, empty: KINDS.every(k => !b.groups[k].length) };
    }).filter((b, i) => i < PROJECTS.length || !b.empty).sort((a, b) => {
      const ia = PROJECTS.findIndex(p => p[0] === a.key), ib = PROJECTS.findIndex(p => p[0] === b.key);
      return (ia < 0 ? PROJECTS.length : ia) - (ib < 0 ? PROJECTS.length : ib) || a.key.localeCompare(b.key);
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
    store.setState('digestDraft', { from, hash, rev, computedAt: now(), body: d });
    persist(ownerAcct, d);
    return d;
  }
  function draft() {
    const cur = store.getState('digestDraft');
    return cur && cur.from === fromOf(ownerAcct) && now() - cur.computedAt <= STALE_MS ? cur.body : recomputeDraft();
  }
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => { timer = null; try { store.tx(recomputeDraft); } catch (error) { log(`digest draft failed: ${error.message}`); } }, debounceMs);
    timer.unref?.();
  }

  // ---- API ----
  function get(acct, range) {
    if (!['since', 'today', '24h'].includes(range)) throw new AppError(400, 'bad_field', '字段不合规', undefined, { field: 'range', reason: '须为 since、today 或 24h' });
    const n = now();
    if (range === 'since') {
      const seen = store.getState(`digestSeen:${acct}`), last = store.getState(`digestLast:${acct}`);
      const row = last && stored(last);
      if (seen != null && n - seen < REUSE_MS && row) return { ...JSON.parse(row.body), stale: false, reused: true };
      if (acct === ownerAcct) {
        const d = store.tx(draft);
        return { ...d, stale: false, reused: false };
      }
    }
    const from = range === 'since' ? fromOf(acct) : range === 'today' ? jstDayStart(n) : n - DAY;
    const d = compute(from, n, range);
    d.id = `d-${acct}-${range}-${n}`;
    store.tx(() => persist(acct, d));
    return { ...d, stale: false, reused: false };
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
  const seenView = r => ({ ...JSON.parse(r.body), seenAt: iso(r.seen_ms) });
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
      for (const [k, v] of Object.entries(body.items)) if (typeof v !== 'string' || !v.trim() || [...v].length > 60) throw bad(`items.${k} 须为 1–60 字`);
      const allowed = new Set(Object.values(d.totals).map(String));
      for (const m of body.summary.match(/\d+/g) ?? []) if (!allowed.has(m)) throw bad(`summary 里的数字 ${m} 不在 totals 里`);
      d.prose = { summary: body.summary, items: body.items, model: body.model.trim(), at: iso(now()) };
      const cur = store.getState('digestDraft');
      store.setState('digestDraft', { ...cur, body: d });
      persist(ownerAcct, d);
      return { ok: true, id: d.id, factsRev: d.factsRev, prose: d.prose };
    });
  }
  const stop = () => { clearTimeout(timer); timer = null; };
  return { acctOf, get, seen, history, days, draft: () => store.tx(draft), putProse, recomputeDraft, compute, stop };
}
