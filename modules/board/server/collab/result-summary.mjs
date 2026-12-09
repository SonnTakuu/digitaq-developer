import { createHash } from 'node:crypto';
import { badField, missing } from './views.mjs';

// T-196 「一眼看总结」: the result notices of one snapshot, told as what happened, one sentence per matter.
// Fact layer (here, deterministic): group by ticket; a ticket with a card waiting on the Owner → need, a closed ticket → done,
// otherwise doing; a notice without a ticket is its own matter until the model merges it with the others about the same thing.
// Wording layer: no model runs in the server. A host bridge (kit-staging/tools/pm-bridge*/result_prose.py, `hermes -z`, the team's
// existing quota) long-polls GET /api/collab/pm/result-summary/pending and PUTs the sentences back; they are checked against the
// stored facts. Until then (or when it fails) the sheet shows the facts as a plain grouped list, so nothing is ever lost.
const GROUPS = ['need', 'done', 'doing'];
const MAX_MSGS = 80;               // larger snapshots skip the model and stay a plain list
const LEAD_MAX = 120, LINE_MAX = 60;
const LEASE_MS = 180_000;          // a taken request is offered again when the bridge goes quiet
const KEEP = 32;                   // prose / requests kept
const AUTO_QUIET_MS = 30_000;      // precompute only once a burst of notices has settled
const MSG_RE = /^M-\d{3,16}$/;
const cut = (s, n) => [...String(s ?? '')].slice(0, n).join('');

function snapshot(messages) {
  if (!Array.isArray(messages) || messages.some(id => typeof id !== 'string' || !MSG_RE.test(id))) throw badField('messages');
  return JSON.stringify([...new Set(messages)]);
}

export function createResultSummary({ store, now = store.now }) {
  const { db } = store;
  let waiters = [];
  const wake = () => { const w = waiters; waiters = []; w.forEach(f => f()); };

  const selectRows = db.prepare(`SELECT m.id, m.num, m.text, m.created_ms at, m.ticket_id ticket, t.title, t.state,
      (SELECT c.id FROM nweb_collab_card c WHERE c.ticket_id=m.ticket_id AND c.state='pending' ORDER BY c.issued_ms DESC LIMIT 1) card
    FROM nweb_collab_message m LEFT JOIN nweb_collab_ticket t ON t.id=m.ticket_id
    WHERE m.id IN (SELECT value FROM json_each(?)) AND m.retracted_ms IS NULL AND m.read_ms IS NULL
    ORDER BY m.created_ms DESC, m.num DESC`);

  // One matter per ticket (all its notices, newest first) and one per untied notice; each group newest first.
  function facts(ids) {
    const rows = selectRows.all(ids);
    const byKey = new Map();
    for (const r of rows) {
      const key = r.ticket ? r.ticket : `m:${r.id}`;
      let it = byKey.get(key);
      if (!it) {
        const group = r.card ? 'need' : r.state === 'done' || r.state === 'dropped' ? 'done' : 'doing';
        it = { key, group, ticket: r.ticket ?? null, title: r.title ?? null, state: r.state ?? null, card: r.card ?? null, at: r.at, msgs: [] };
        byKey.set(key, it);
      }
      it.msgs.push({ id: r.id, text: r.text, at: r.at });
    }
    const items = [...byKey.values()];
    items.sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) || b.at - a.at);
    const key = createHash('sha256').update(JSON.stringify(items.map(i => [i.key, i.group, i.state, i.card, i.msgs.map(m => [m.id, m.text])]))).digest('hex').slice(0, 32);
    return { key, count: rows.length, from: rows.length ? rows[rows.length - 1].at : null, to: rows.length ? rows[0].at : null, items };
  }

  const proseKey = k => `resultProse:${k}`, reqKey = k => `resultProseReq:${k}`;
  const trim = prefix => db.prepare('DELETE FROM nweb_collab_state WHERE rowid IN (SELECT rowid FROM nweb_collab_state WHERE key GLOB ? ORDER BY rowid DESC LIMIT -1 OFFSET ?)').run(`${prefix}:*`, KEEP);

  // The facts as rows of the three groups; with prose, untied notices about one thing become one row.
  function view(f, prose) {
    const sections = Object.fromEntries(GROUPS.map(g => [g, []]));
    const byKey = new Map(f.items.map(i => [i.key, i]));
    const row = (items, group, text) => {
      const msgs = items.flatMap(i => i.msgs).sort((a, b) => b.at - a.at);
      const t = items[0];
      sections[group].push({ ticket: t.ticket, title: t.title, card: t.card, msgs: msgs.map(m => m.id), open: msgs[0].id, at: msgs[0].at, text });
    };
    if (prose) {
      for (const th of prose.things) {
        const items = th.refs.map(r => byKey.get(r.startsWith('T-') ? r : `m:${r}`));
        row(items, items[0].ticket ? items[0].group : th.group, th.text);
      }
      GROUPS.forEach(g => sections[g].sort((a, b) => b.at - a.at));
    } else for (const i of f.items) row([i], i.group, i.msgs[0].text);
    const matters = GROUPS.reduce((n, g) => n + sections[g].length, 0);
    return { key: f.key, count: f.count, matters, from: f.from, to: f.to, lead: prose?.lead ?? null, model: prose?.model ?? null, sections };
  }

  function request(f, { retry = false, auto = false } = {}) {
    const k = reqKey(f.key), old = store.getState(k);
    if (old && !(retry && old.state === 'failed')) return old;
    const req = { key: f.key, facts: f, state: 'wait', at: now(), tries: 0, auto };
    store.tx(() => { store.setState(k, req); trim('resultProseReq'); });
    wake();
    return req;
  }

  // Owner: POST /api/collab/result-summary {messages, retry?}
  function open(body = {}) {
    const f = facts(snapshot(body.messages));
    if (!f.count) return { ...view(f, null), status: 'empty' };
    const prose = store.getState(proseKey(f.key));
    if (prose) return { ...view(f, prose), status: 'ready' };
    if (f.count > MAX_MSGS) return { ...view(f, null), status: 'plain' };
    const req = request(f, { retry: body.retry === true });
    return { ...view(f, null), status: req.state === 'failed' ? 'failed' : 'pending' };
  }

  // The bridge also precomputes the set the Owner is most likely to open: every unread notice, once new ones have settled.
  function autoRequest() {
    const top = db.prepare('SELECT max(num) n, max(created_ms) at FROM nweb_collab_message WHERE retracted_ms IS NULL AND read_ms IS NULL').get();
    if (!top?.n || store.getState('resultProseAuto') === top.n || now() - top.at < AUTO_QUIET_MS) return;
    const ids = db.prepare('SELECT id FROM nweb_collab_message WHERE retracted_ms IS NULL AND read_ms IS NULL AND created_ms>=? ORDER BY num DESC LIMIT ?').all(now() - 14 * 86400_000, MAX_MSGS + 1).map(r => r.id);
    store.setState('resultProseAuto', top.n);
    if (!ids.length || ids.length > MAX_MSGS) return;
    const f = facts(JSON.stringify(ids));
    if (!store.getState(proseKey(f.key))) request(f, { auto: true });
  }

  function takeOne() {
    autoRequest();
    const rows = db.prepare("SELECT key,value FROM nweb_collab_state WHERE key GLOB 'resultProseReq:*' ORDER BY rowid DESC").all();
    for (const { key, value } of rows) {
      const req = JSON.parse(value);
      if (req.state === 'failed' || (req.state === 'taken' && now() - req.takenAt < LEASE_MS)) continue;
      if (req.tries >= 2) { store.setState(key, { ...req, state: 'failed', reason: 'lease' }); continue; }
      const taken = { ...req, state: 'taken', takenAt: now(), tries: req.tries + 1 };
      store.setState(key, taken);
      const { facts: f } = taken;
      return { key: f.key, count: f.count, items: f.items.map(i => ({ key: i.key, group: i.group, ticket: i.ticket, title: i.title, state: i.state, card: i.card, msgs: i.msgs.map(m => ({ id: m.id, text: m.text, at: new Date(m.at).toISOString() })) })) };
    }
    return null;
  }

  // PM (bridge): GET /api/collab/pm/result-summary/pending?wait=25 → { request | null }
  async function pending(waitSec = 0, signal) {
    let r = store.tx(takeOne);
    if (r || !(waitSec > 0)) return { request: r };
    await new Promise(resolve => {
      const done = () => { clearTimeout(timer); signal?.removeEventListener?.('abort', done); waiters = waiters.filter(w => w !== done); resolve(); };
      const timer = setTimeout(done, Math.min(waitSec, 50) * 1000);
      signal?.addEventListener?.('abort', done);
      waiters.push(done);
    });
    if (signal?.aborted) return { request: null };
    return { request: store.tx(takeOne) };
  }

  // Checked against the stored facts: every ticket exactly once on its own; every untied notice exactly once, only with untied ones.
  function check(f, body) {
    const bad = reason => badField('prose', reason);
    const { lead, things, model } = body ?? {};
    if (typeof model !== 'string' || !model.trim() || model.length > 80) throw bad('model');
    if (typeof lead !== 'string' || !lead.trim() || [...lead].length > LEAD_MAX) throw bad('lead');
    if (!Array.isArray(things) || !things.length) throw bad('things');
    const keys = new Set(f.items.map(i => i.key)), seen = new Set(), out = [];
    for (const th of things) {
      if (!th || !Array.isArray(th.refs) || !th.refs.length || typeof th.text !== 'string' || !th.text.trim() || [...th.text].length > LINE_MAX) throw bad('thing');
      const ks = th.refs.map(r => (typeof r === 'string' && r.startsWith('T-') ? r : `m:${r}`));
      if (ks.some(k => !keys.has(k) || seen.has(k))) throw bad('refs');
      const tied = ks.filter(k => !k.startsWith('m:'));
      if (tied.length && ks.length > 1) throw bad('ticket_alone');
      if (!tied.length && !['done', 'doing'].includes(th.group)) throw bad('group');
      ks.forEach(k => seen.add(k));
      out.push({ refs: th.refs, group: tied.length ? undefined : th.group, text: th.text.trim() });
    }
    if (seen.size !== keys.size) throw bad('missing');
    return { lead: lead.trim(), things: out, model: model.trim(), at: now() };
  }

  // PM (bridge): PUT /api/collab/pm/result-summary/:key  {lead, things, model} | {failed: reason}
  function put(key, body = {}) {
    if (!/^[a-f0-9]{32}$/.test(key)) throw missing();
    return store.tx(() => {
      const req = store.getState(reqKey(key));
      if (!req) throw missing();
      if (typeof body.failed === 'string') {
        store.setState(reqKey(key), { ...req, state: 'failed', reason: cut(body.failed, 200) });
        return { ok: true, state: 'failed' };
      }
      const prose = check(req.facts, body);
      store.setState(proseKey(key), prose);
      db.prepare('DELETE FROM nweb_collab_state WHERE key=?').run(reqKey(key));
      trim('resultProse');
      return { ok: true, state: 'ready' };
    });
  }

  return { facts: ids => facts(snapshot(ids)), open, pending, put, stop: () => wake() };
}
