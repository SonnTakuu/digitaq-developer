import { AppError } from '../../../../server/errors.mjs';
import { badField, iso } from './views.mjs';
import { scanSecrets } from './validate.mjs';

// Board pulse v2 ("运行状况", kit-staging/handover/design-board-pulse/DESIGN.md sections 2 and 4).
// The Mac that runs the Hermes kanban pushes one snapshot (tools/board-pulse/snapshot.py) every 1-2 minutes; only the newest is kept.
// "Your recent instructions" are joined here at read time: the Owner's inbox items of the last 2 hours (this server's own table)
// against the snapshot's per-ticket execution state. Nothing is estimated here; a missing basis stays null.
const KEYS = new Set(['v', 'generatedAt', 'source', 'lanes', 'tickets', 'trains', 'paused', 'quota', 'system', 'alerts', 'unavailable', 'hosts', 'closedHourly']);   // T-491: hosts[] and closedHourly[] feed the watch-face complications
const RECENT_MS = 2 * 3600_000;
const REFRESH_MS = 240_000;            // re-announce an unchanged snapshot at least this often, so the page can tell it is fresh
const KINDS = ['say', 'card_reply', 'card_hold', 'idea_new'];

export function createPulse({ store, publish }) {
  const { db, now } = store;
  let lastBump = 0;
  function put(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new AppError(400, 'bad_request', '请求格式不对');
    for (const k of Object.keys(body)) if (!KEYS.has(k)) throw badField(k, '不认识的字段');
    if (body.v !== 1) throw badField('v');
    const at = typeof body.generatedAt === 'string' ? Date.parse(body.generatedAt) : NaN;
    if (!Number.isFinite(at) || at > now() + 300_000 || at < now() - 86_400_000) throw badField('generatedAt');
    for (const k of ['lanes', 'quota', 'system', 'trains', 'paused']) {
      if (body[k] != null && (typeof body[k] !== 'object' || Array.isArray(body[k]))) throw badField(k);
    }
    for (const k of ['tickets', 'alerts', 'unavailable', 'hosts', 'closedHourly']) if (body[k] != null && !Array.isArray(body[k])) throw badField(k);
    if (body.hosts && (body.hosts.length > 6 || body.hosts.some(h => !h || typeof h.name !== 'string' || h.name.length > 20 || (h.load != null && !(typeof h.load === 'number' && h.load >= 0 && h.load <= 100))))) throw badField('hosts');
    if (body.closedHourly && (body.closedHourly.length > 48 || body.closedHourly.some(n => !Number.isInteger(n) || n < 0))) throw badField('closedHourly');
    scanSecrets(body);
    const prior = store.getState('pulse');
    const { generatedAt: _a, ...content } = body;
    const { generatedAt: _b, ...priorContent } = prior?.snap ?? {};
    const changed = !prior || JSON.stringify(content) !== JSON.stringify(priorContent);
    const announce = changed || now() - lastBump >= REFRESH_MS;
    store.tx(() => {
      store.setState('pulse', { snap: body, receivedAt: now() });
      if (announce) { lastBump = now(); publish(store.bumpVersion(), 'pulse_changed'); }
    });
    return { ok: true, announced: announce, receivedAt: iso(now()) };
  }
  // The Owner's own words of the last 2 hours and whether someone has taken them up.
  function instructions(tickets) {
    const byTicket = new Map((Array.isArray(tickets) ? tickets : []).filter(t => t && typeof t.ticket === 'string').map(t => [t.ticket, t]));
    const rows = db.prepare(`SELECT * FROM nweb_collab_inbox WHERE created_ms>=? AND kind IN (${KINDS.map(() => '?').join(',')})
      AND COALESCE(json_extract(ctx,'$.conv'),'pm')='pm' ORDER BY seq DESC LIMIT 12`).all(now() - RECENT_MS, ...KINDS);
    const out = [];
    for (const r of rows) {
      const ctx = JSON.parse(r.ctx), p = JSON.parse(r.payload), result = r.result ? JSON.parse(r.result) : null;
      if (r.kind === 'say' && p.say?.msgUid && db.prepare('SELECT recalled_ms FROM nweb_collab_line WHERE msg_uid=?').get(p.say.msgUid)?.recalled_ms) continue;
      const kind = r.kind === 'card_reply' ? (p.reply?.ok === false ? 'reject' : 'reply') : r.kind === 'card_hold' ? 'hold' : r.kind === 'idea_new' ? 'idea' : 'request';
      const text = String(p.say?.text ?? p.reply?.text ?? p.reply?.summary ?? p.hold?.text ?? p.idea?.text ?? '').replace(/\s+/g, ' ').trim();
      const ticket = ctx.ticket ?? (ctx.kind === 'ticket' ? ctx.id : null);
      const linked = [...new Set([...(result?.tickets ?? []), ...(ticket ? [ticket] : [])])];
      const item = { seq: r.seq, kind, at: iso(r.created_ms), text: text.length > 40 ? `${text.slice(0, 40)}…` : text,
        ticket: linked[0] ?? null, card: ctx.kind === 'card' ? ctx.id : null, state: 'waiting', role: null, queuePos: null, waitingMin: null };
      if (r.state === 'new') item.waitingMin = Math.max(0, Math.floor((now() - r.created_ms) / 60_000));
      else if (r.state === 'taken') Object.assign(item, { state: 'running', role: 'pm' });
      else {
        item.state = 'accepted';
        for (const id of linked) {
          const cards = byTicket.get(id)?.cards ?? [];
          const run = cards.find(c => c?.status === 'running');
          const queued = cards.filter(c => c?.status === 'ready').sort((a, b) => (a.queuePos ?? 99) - (b.queuePos ?? 99))[0];
          if (run) { Object.assign(item, { state: 'running', role: run.role ?? null, ticket: id }); break; }
          if (queued && item.state !== 'queued') Object.assign(item, { state: 'queued', role: queued.role ?? null, queuePos: queued.queuePos ?? null, ticket: id });
        }
      }
      out.push(item);
      if (out.length === 8) break;
    }
    return out;
  }
  function view() {
    const s = store.getState('pulse');
    if (!s?.snap) return null;
    return { ...s.snap, receivedAt: iso(s.receivedAt), instructions: instructions(s.snap.tickets) };
  }
  return { put, view };
}
