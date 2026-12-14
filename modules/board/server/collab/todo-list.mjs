import { readFileSync, lstatSync } from 'node:fs';
import { cardDisposition } from './card-display.mjs';

// T-395: the owner's to-do list. Everything comes from the board's own tickets (source owner, not closed; the development order
// 1-10 = tickets whose title starts with 第N步, step 10 = the goal text 第10步 ...), and the estimated times come from ONE file
// written by the scheduler (sched-eta.json, tickets.<id> = {kind eta|owner|noest|blocked, at, used, late, why}). Nothing is
// recomputed here; a missing, unreadable or older-than-30-minutes file gives eta: null ("estimate unavailable"), never an error.
const MAX_AGE_MS = 30 * 60 * 1000, SKEW_MS = 60 * 1000;
const TRAIN = new Set(['merge', 'toProto', 'toCanary', 'canary', 'integ', 'toDev', 'release']);
const RANK = { running: 0, 'pending-release': 1, blocked: 2, pending: 3, queued: 4 };
const md = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tokyo', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
const jst = ms => { const p = Object.fromEntries(md.formatToParts(ms).map(x => [x.type, x.value])); return `${p.month}-${p.day} ${p.hour}:${p.minute}`; };

// The scheduler's file: { updated: ISO, tickets: { 'T-001': {...} } } -> { tickets, updated } or null.
export function readSchedEta(file, nowMs = Date.now()) {
  if (!file) return null;
  try {
    const st = lstatSync(file);
    if (!st.isFile() || st.size > 2_000_000) return null;
    const d = JSON.parse(readFileSync(file, 'utf8'));
    const at = Date.parse(d?.updated);
    if (!d || typeof d.tickets !== 'object' || d.tickets === null || Array.isArray(d.tickets) || !Number.isFinite(at)) return null;
    if (nowMs - at > MAX_AGE_MS || at - nowMs > SKEW_MS) return null;
    // 12-11 AUD: the release list on the 待处理 page, computed by the clerk from the version sheets (clerk_rows.py); null = not written
    return { tickets: d.tickets, updated: at, rows: Array.isArray(d.releaseRows) ? d.releaseRows : null };
  } catch { return null; }
}

const etaOf = (eta, id) => {
  const e = eta?.tickets[id];
  if (!e || typeof e !== 'object') return null;
  const out = { kind: e.kind };
  if (typeof e.at === 'string') out.at = e.at;
  if (typeof e.why === 'string') out.why = e.why;
  if (Array.isArray(e.used)) out.used = e.used.filter(x => typeof x === 'string');
  if (e.late && Number.isFinite(e.late.byMin)) out.late = { byMin: e.late.byMin, promised: String(e.late.promised ?? '') };
  return out;
};
const clean = title => String(title).replace(/^第\d+步[·\s]*/, '').replace(/[（(][^）)]*[）)]/g, '').trim();
const status = (t, eta) => eta?.kind === 'blocked' ? 'blocked' : t.ownerWait ? 'pending'
  : t.state === 'queue' ? 'queued' : TRAIN.has(t.step_key) ? 'pending-release' : 'running';
const lastEta = L => L.map(x => x.eta).filter(e => e?.kind === 'eta').sort((a, b) => b.at.localeCompare(a.at))[0] ?? L.find(x => x.eta)?.eta ?? null;

function rowOf(t, eta) {
  return { id: t.id, project: t.project_id, release: t.release || null, title: clean(t.title), state: status(t, eta), eta,
    doneAt: t.state === 'done' && t.closed_ms ? jst(t.closed_ms) : null };
}

export function readTodoList(cfg, db, nowMs = Date.now()) {
  const eta = readSchedEta(cfg.schedEtaFile, nowMs);
  const all = db.prepare(`SELECT t.id,t.num,t.project_id,t.title,t.goal,t.release,t.source,t.state,t.step_key,t.waiting,t.closed_ms,
      (SELECT json_group_array(json(c.body)) FROM nweb_collab_card c WHERE c.ticket_id=t.id AND c.state='pending') AS pending_bodies
    FROM nweb_collab_ticket t WHERE t.state!='dropped' AND t.source='owner' ORDER BY t.num`).all();
  // T-482: 待处理只认待他处理的卡（与看板「等我」列同一来源）；标了等产品负责人却没卡的，由写入端清扫改回等 PM。
  for (const t of all) t.ownerWait = JSON.parse(t.pending_bodies).some(body => cardDisposition(body).waitsForOwner);
  // development order: tickets named 第N步..., grouped by N; a step whose tickets are partly closed shows the closed ones as the step and the rest as 「第 N 步续」
  const byStep = new Map(), stepIds = new Set();
  for (const t of all) {
    const m = /^第(\d+)步/.exec(t.title);
    if (!m) continue;
    stepIds.add(t.id);
    const n = Number(m[1]);
    if (!byStep.has(n)) byStep.set(n, []);
    byStep.get(n).push(t);
  }
  const stepRows = all.filter(t => stepIds.has(t.id));
  const last = Math.max(0, ...stepRows.map(t => Number(/^第(\d+)步/.exec(t.goal ?? '')?.[1] ?? 0)), ...byStep.keys());
  const steps = [];
  for (let n = 1; n <= last; n++) {
    const T = byStep.get(n) ?? [];
    const open = T.filter(t => t.state !== 'done'), done = T.filter(t => t.state === 'done');
    const group = (L, cont) => {
      const R = L.map(t => rowOf(t, etaOf(eta, t.id)));
      const best = R.slice().sort((a, b) => RANK[a.state] - RANK[b.state])[0];
      const lead = R[0];
      return { step: n, cont, ids: R.map(r => r.id), projects: [...new Set(R.map(r => r.project))], releases: [...new Set(R.map(r => r.release).filter(Boolean))],
        title: lead.title, state: L === done ? 'completed' : best.state, eta: L === done ? null : lastEta(R),
        doneAt: L === done ? jst(Math.max(...L.map(t => t.closed_ms ?? 0))) : null };
    };
    if (done.length) steps.push(group(done, false));
    if (open.length) steps.push(group(open, done.length > 0));
    if (!T.length) {
      const g = stepRows.map(t => /^第(\d+)步\s*(.*)$/.exec(t.goal ?? '')).find(m => m && Number(m[1]) === n);
      if (g) steps.push({ step: n, cont: false, ids: [], projects: [], releases: [], title: g[2].trim(), state: 'queued', eta: null, doneAt: null, end: true });
    }
  }
  const main = steps.filter(s => !s.cont), endAt = lastEta(steps.filter(s => !s.end))?.at ?? null;
  const fin = steps.find(s => s.end);
  if (fin) {
    const before = main.filter(s => !s.end);
    fin.state = before.every(s => s.state === 'completed') ? 'completed' : 'queued';
    fin.eta = endAt ? { kind: 'eta', at: endAt } : null;
  }
  const rest = all.filter(t => !stepIds.has(t.id) && t.state !== 'done').map(t => rowOf(t, etaOf(eta, t.id)));
  const pending = rest.filter(r => r.state === 'pending'), others = rest.filter(r => r.state !== 'pending');
  const order = r => r.eta?.kind === 'eta' ? [0, r.eta.at] : [r.state === 'blocked' ? 1 : 2, r.id];
  others.sort((a, b) => { const x = order(a), y = order(b); return x[0] - y[0] || String(x[1]).localeCompare(String(y[1])) || a.id.localeCompare(b.id); });
  return { asof: eta ? jst(eta.updated) : null, etaOk: Boolean(eta), total: all.filter(t => t.state !== 'done').length, pending, steps, stepsTotal: last,
    stepsDone: main.filter(s => s.state === 'completed').length, endAt, rest: others };
}
