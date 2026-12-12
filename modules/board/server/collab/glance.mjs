// T-491: what the Apple Watch face complications show, in one small JSON (a few hundred bytes; the whole board is ~500 KB).
// Nothing is estimated here: it reads the board pulse snapshot the Mac pushes (tools/board-pulse/snapshot.py) and the board's own
// tickets. A piece the snapshot does not have (or has but is stale) is null, and the watch writes "–" for it, never an old number.
//
//   waiting / running   cards waiting for him, tickets running (same numbers as GET /watch state)
//   providers[]         one entry per model vendor, counted on its own (T-486): { id, name, left %, emptyAt (ISO or null = lasts the week), who (2-letter account) }
//   releases[]          one entry per project that has an open ticket with an estimate: { project, etaAt, lateMin }
//   closed[]            cards closed in each of the last 15 hours, oldest first
//   hosts[]             the three machines { name, load % | null = can't reach }
const STALE_MS = 30 * 60_000;      // a snapshot older than this shows nothing (the Mac stopped pushing)
const num = n => typeof n === 'number' && Number.isFinite(n);
const pct = n => (num(n) ? Math.max(0, Math.min(100, Math.round(n))) : null);
const at = ms => (num(ms) ? new Date(ms).toISOString() : null);

function providerRows(quota, nowMs) {
  const fc = quota?.forecast;
  if (Array.isArray(fc?.providers) && fc.providers.length) {
    const start = num(fc.start) ? fc.start : null;
    return fc.providers.filter(p => p && typeof p.id === 'string').map(p => {
      const lines = Object.values(p.lines ?? {}).filter(l => l?.enabled !== false && l?.verdict);
      const v = lines.map(l => l.verdict).find(x => x.ok === false) ?? null;   // the first line that hits the bottom
      return { id: p.id, name: String(p.name ?? p.id), left: pct(p.nowPct),
        emptyAt: v && start != null && num(v.at) ? at(start + v.at * 3600_000) : null, who: typeof v?.who === 'string' ? v.who : null };
    });
  }
  // No forecast pushed yet: count each vendor on its own from the accounts, the lowest window of the account with the most room left.
  const by = new Map();
  for (const a of quota?.accounts ?? []) {
    const ws = Array.isArray(a?.windows) ? a.windows.filter(w => num(w?.leftPct)) : [];
    if (!ws.length) continue;
    const id = a.provider === 'openai' ? 'gpt' : String(a.provider);
    const left = Math.min(...ws.map(w => w.leftPct));
    by.set(id, Math.max(by.get(id) ?? -1, left));
  }
  return [...by].map(([id, left]) => ({ id, name: id === 'gpt' ? 'GPT' : id[0].toUpperCase() + id.slice(1), left: pct(left), emptyAt: null, who: null }));
}

function releaseRows(pulseTickets, boardTickets, projects) {
  const names = new Map((projects ?? []).map(p => [p.id, p.name]));
  const byTicket = new Map((boardTickets ?? []).filter(t => t.state !== 'done').map(t => [t.id, t]));
  const out = new Map();
  for (const row of pulseTickets ?? []) {
    const t = byTicket.get(row?.ticket);
    if (!t) continue;
    const when = Date.parse(row.ownerAt ?? row.eta ?? '');
    const late = num(row.late?.byMin) ? row.late.byMin : 0;
    if (!Number.isFinite(when) && !late) continue;
    const project = names.get(t.project) ?? t.project;
    const cur = out.get(project) ?? { project, etaAt: null, lateMin: 0 };
    if (Number.isFinite(when) && (cur.etaAt == null || when > Date.parse(cur.etaAt))) cur.etaAt = at(when);   // the version is out when its last ticket is
    cur.lateMin = Math.max(cur.lateMin, late);
    out.set(project, cur);
  }
  return [...out.values()].sort((a, b) => b.lateMin - a.lateMin || String(a.etaAt).localeCompare(String(b.etaAt)));
}

export function glanceView({ state, pulse, tickets, projects, now }) {
  const fresh = pulse && now - Date.parse(pulse.receivedAt ?? pulse.generatedAt ?? '') <= STALE_MS;
  const snap = fresh ? pulse : null;
  const hosts = Array.isArray(snap?.hosts) ? snap.hosts.filter(h => h && typeof h.name === 'string').map(h => ({ name: h.name, load: pct(h.load) })) : null;
  const closed = Array.isArray(snap?.closedHourly) && snap.closedHourly.every(n => Number.isInteger(n) && n >= 0) ? snap.closedHourly.slice(-15) : null;
  return {
    waiting: state?.waiting ?? null, running: state?.running ?? null,
    providers: snap ? providerRows(snap.quota, now) : null,
    releases: snap ? releaseRows(snap.tickets, tickets, projects) : null,
    closed: closed?.length ? closed : null,
    hosts: hosts?.length ? hosts : null,
    updatedAt: at(now),
  };
}
