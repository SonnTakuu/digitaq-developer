import { progressOf } from './progress.mjs';
import { readSchedEta } from './todo-list.mjs';
import { AppError } from '../../../../server/errors.mjs';
import { workflowV1 } from './workflow-v1.mjs';
import { checklistOf, withMarks, snapshot } from './checklist.mjs';
import { cardDisposition } from './card-display.mjs';
import { readDirectOwners } from './direct-owners.mjs';
import { readReleaseOwners } from './release-owners.mjs';

export const iso = n => n == null ? null : new Date(n).toISOString();
export const missing = () => new AppError(404, 'not_found', '没有这个对象');
export const badField = (field, reason = '字段不合规') => new AppError(400, 'bad_field', '字段不合规', undefined, { field, reason });
export const CHANNELS = [
  { key: 'proto', name: '原型', what: '原型通道：演示数据，不用登录。', base: 'https://proto.example.invalid', addr: ['proto.example.invalid'], note: null, empty: null },
  { key: 'canary', name: '测试通道', what: '接真实数据，最快体验刚写好的功能；可能不稳。', base: 'https://canary.example.invalid', addr: [], note: null, empty: '暂无新东西。' },
  { key: 'dev', name: 'Dev', what: '稳定测试 / 发布候选，正式服务从这一版衍生。', base: 'https://developer.example.invalid', addr: ['developer.example.invalid'], note: null, empty: null },
  { key: 'prod', name: '正式服务', what: '日常使用的正式版本。', base: null, addr: [], note: null, empty: '还没衍生。' },
];

export function createViews({ store, config = {} }) {
  const { db, now } = store;
  function rows(sql, ...args) {
    const result = db.prepare(`${sql} LIMIT 10001`).all(...args);
    if (result.length > 10000) throw new AppError(413, 'too_large', '协作视图超过单次一万条上限，请归档后再取');
    return result;
  }
  const configuredChannels = config.channels ?? config.brand?.channels ?? CHANNELS;
  const channels = () => store.getState('channels') ?? structuredClone(configuredChannels);
  const row = (table, id) => {
    const r = db.prepare(`SELECT * FROM nweb_collab_${table} WHERE id=?`).get(id);
    if (!r) throw missing();
    return r;
  };
  const project = id => {
    const p = row('project', id);
    if (p.archived_ms != null) throw missing();
    return p;
  };
  const cardChecklist = r => withMarks(checklistOf(JSON.parse(r.body)), store.getState(`checks:${r.id}`));
  const checkSnapshot = r => snapshot(cardChecklist(r));
  function cardView(r) {
    if (!r) throw missing();
    const answer = r.answer ? JSON.parse(r.answer) : null;
    let claim;
    if (answer && !answer.imported && !store.getState(`imported-answer:${r.id}`)) {
      const item = db.prepare("SELECT seq,state,taken_ms FROM nweb_collab_inbox WHERE kind='card_reply' AND json_extract(ctx,'$.id')=? AND dedupe=?").get(r.id, `reply:${r.id}:${r.reply_client_id}`);
      answer.receipt = item?.state === 'done' ? 'handled' : item?.state === 'taken' ? 'seen' : 'queued';
      if (answer.ok === false && item) claim = { seq: item.seq, role: item.taken_ms == null ? null : 'pm', startedAt: iso(item.taken_ms) };
    }
    // T-186: where the answer was given, for the "handled" list on the activity page. Read from what is already stored:
    // the PM's finalize after an Owner message = the conversation; the native clients' reply ids (ios NotificationActions "watch-",
    // the Watch app "watchapp-"); any other reply id = the card itself (web or App board). Restored or imported answers have no reply id and say nothing.
    // Derived on every read, never stored: the export leaves it out (transfer.mjs) so a backup restores to the same answer.
    const cid = r.reply_client_id ?? '';
    const from = answer?.source === 'pm_final' ? 'chat' : !cid ? null : cid.startsWith('watchapp-') ? 'watch' : cid.startsWith('watch-') ? 'notice' : 'board';
    if (answer && !answer.imported && from) answer.from = from;
    if (answer?.files) answer.files = answer.files.map(f => f.secret ? { name: f.name, size: f.size, secret: true, deleted: Boolean(f.deleted) } : f);
    const body = JSON.parse(r.body);
    const checks = cardChecklist(r);
    const t = row('ticket', r.ticket_id);
    const steps = rows('SELECT key,state FROM nweb_collab_step WHERE ticket_id=? ORDER BY pos', r.ticket_id);
    const current = steps.findIndex(s => s.key === t.step_key);
    const advances = ({ plan: 'plan', proto: 'trial', canary: 'canary' }[r.kind]) === t.step_key;
    const ok = advances ? steps.slice(current + 1).find(s => s.state !== 'skipped')?.key ?? null : null;
    const fix = ({ plan: 'research', proto: 'proto', canary: 'build', close: 'build' })[r.kind] ?? null;
    const effective = step => steps.some(s => s.key === step) ? step : null;
    const after = { ok: body.after?.ok ?? { step: effective(ok) }, fix: body.after?.fix ?? { step: effective(fix) } };
    return { id: r.id, ticket: r.ticket_id, project: r.project_id, kind: r.kind, state: r.state, rev: r.rev, notify: r.notify,
      issuedAt: iso(r.issued_ms), seenAt: iso(r.seen_ms), pushedAt: iso(r.push_handled_ms), ...body, ...cardDisposition(body), after, answer,
      ...(claim ? { claim } : {}),
      ...(checks.length ? { checklist: checks } : {}),
      ...(r.state === 'held' ? { hold: store.getState(`hold:${r.id}`) } : {}),
      ...(r.withdrawn_ms != null ? { withdrawReason: r.withdraw_reason } : {}) };
  }
  const messageView = r => ({ id: r.id, kind: r.kind, ticket: r.ticket_id, project: r.project_id, text: r.text,
    at: iso(r.created_ms), unread: r.read_ms == null, readAt: iso(r.read_ms) });
  function ideaView(r) {
    if (!r) throw missing();
    const latest = db.prepare("SELECT state FROM nweb_collab_inbox WHERE json_extract(ctx,'$.id')=? ORDER BY seq DESC LIMIT 1").get(r.id);
    return { id: r.id, project: r.project_id, title: r.title, text: r.text, said: JSON.parse(r.said), state: r.state,
      receipt: latest ? ({ new: 'queued', taken: 'seen', done: 'handled' }[latest.state]) : null,
      tickets: rows('SELECT id FROM nweb_collab_ticket WHERE from_idea=? ORDER BY num', r.id).map(t => t.id),
      unread: db.prepare("SELECT count(*) n FROM nweb_collab_line WHERE ctx_kind='idea' AND ctx_id=? AND who='pm' AND created_ms>?").get(r.id, store.getState(`read:${r.id}`) ?? 0).n,
      createdBy: r.created_by, createdAt: iso(r.created_ms), updatedAt: iso(r.updated_ms), rev: r.rev };
  }
  // PM lines about a ticket (or one of its cards) after the Owner last opened its window (read:T-…, set by O10 read {ticket}).
  // newLinesAll = the same for every ticket in ONE query (board / lists); newLines(id) = one ticket (detail, read).
  const NEW_LINES = `SELECT t.id id, count(l.msg_uid) n FROM nweb_collab_ticket t
    LEFT JOIN nweb_collab_state s ON s.key='read:'||t.id
    JOIN nweb_collab_line l ON l.who='pm' AND l.recalled_ms IS NULL AND l.created_ms>coalesce(CAST(s.value AS INTEGER),0)
      AND (l.ctx_kind='ticket' AND l.ctx_id=t.id OR l.ctx_kind='card' AND l.ctx_id IN (SELECT id FROM nweb_collab_card WHERE ticket_id=t.id))`;
  const newLinesAll = () => new Map(db.prepare(`${NEW_LINES} GROUP BY t.id`).all().map(r => [r.id, r.n]));
  const newLines = id => db.prepare(`${NEW_LINES} WHERE t.id=? GROUP BY t.id`).get(id)?.n ?? 0;
  // T-096: latest Hermes-card comments / status events of a lane (written by the sync), newest first, 14 days; detail view only.
  const laneActivity = (id, laneId) => (store.getState(`laneact:${id}:${laneId}`) ?? []).filter(x => Date.parse(x.at) >= now() - 14 * 86400_000);
  // T-271: the Owner's own signal that puts an open ticket first in the board's "进行中" priority grouping, derived on every read
  // from what is already stored (never written, not exported): 'back' = his latest card answer on it sent it back for changes
  // (unblock answers say something else); 'hot' = he pressed 加急 on it (his release request, unless the PM refused it);
  // 'ok' = he passed its plan or prototype card and it has not reached the test channel yet; null = none of these.
  // First match wins, in that order.
  const BUILT = new Set(['toCanary', 'canary', 'integ', 'toDev', 'release', 'close']);
  function priorityOf(r) {
    if (['done', 'dropped'].includes(r.state)) return null;
    const last = db.prepare("SELECT json_extract(answer,'$.ok') ok FROM nweb_collab_card WHERE ticket_id=? AND state='answered' AND kind!='unblock' ORDER BY answered_ms DESC,num DESC LIMIT 1").get(r.id);
    if (last?.ok === 0) return 'back';
    const rush = JSON.parse(r.release_request);
    if (rush?.action === 'urgent' && rush.state !== 'refused') return 'hot';
    const passed = db.prepare("SELECT 1 FROM nweb_collab_card WHERE ticket_id=? AND state='answered' AND kind IN ('plan','proto') AND json_extract(answer,'$.ok')=1 LIMIT 1").get(r.id);
    return passed && !BUILT.has(r.step_key) ? 'ok' : null;
  }
  function ticketView(id, { detail = false, pm = false, lines } = {}) {
    const r = row('ticket', id);
    const steps = rows('SELECT * FROM nweb_collab_step WHERE ticket_id=? ORDER BY pos', id);
    const pending = rows("SELECT id,kind,issued_ms,body,CASE WHEN kind='release' THEN json_extract(body,'$.releaseLog.version') END AS release_version FROM nweb_collab_card WHERE ticket_id=? AND state='pending' ORDER BY issued_ms,num", id);
    const held = rows("SELECT id FROM nweb_collab_card WHERE ticket_id=? AND state='held' ORDER BY issued_ms,id", id);
    const priority = priorityOf(r);
    const lastUnblock = db.prepare("SELECT json_extract(answer,'$.ok') ok FROM nweb_collab_card WHERE ticket_id=? AND kind='unblock' AND state='answered' ORDER BY answered_ms DESC,num DESC LIMIT 1").get(id);
    const failedUnblock = lastUnblock?.ok === 0;
    const messages = rows('SELECT * FROM nweb_collab_message WHERE ticket_id=? AND retracted_ms IS NULL ORDER BY created_ms DESC,num DESC', id);
    const lanes = JSON.parse(r.lanes), reach = JSON.parse(r.reach);
    // T-482：「等我」只由名下待答的卡带出来（取代 t_a03e2cf6 的「明写在等他」）。标了等产品负责人却没卡的工单，由写入端的清扫
    // （writer.reconcileOwnerWaits）宽限后改回等 PM。列表、详情、计数同一来源。
    const ownerWait = pending.some(c => cardDisposition(JSON.parse(c.body)).waitsForOwner);
    const prod = reach.prod, card = pending.at(-1), deployedAt = Date.parse(prod?.at);
    // A verifiable deployment is a current, version-matched release card, not
    // the completion of an execution lane or a previously published version.
    const verification = !['done', 'dropped'].includes(r.state) && prod?.state === 'on' && prod.version &&
      Number.isFinite(deployedAt) && card?.release_version === prod.version
      ? { version: prod.version, at: iso(Math.max(deployedAt, card.issued_ms)) } : null;
    const v = { id: r.id, project: r.project_id, title: r.title, type: r.type, flow: r.flow,
      release: r.release, releaseFrom: r.release_from, workload: JSON.parse(r.workload),
      releaseRequest: JSON.parse(r.release_request), releaseSuggest: JSON.parse(r.release_suggest),
      goal: r.goal ?? null, app: r.app ?? null, screen: r.screen ?? null, appBuild: r.app_build == null ? null : r.app_build === 1,
      source: r.source, said: r.source === 'owner' ? JSON.parse(r.said) : [], understanding: r.understanding, added: JSON.parse(r.added),
      state: r.state, column: ownerWait ? 'wait' : r.state, step: r.step_key, stepSince: iso(r.step_since_ms),
      stepIndex: steps.findIndex(s => s.key === r.step_key) + 1, stepCount: steps.length,
      steps: steps.map(s => detail ? { key: s.key, name: s.name, owners: JSON.parse(s.owners), state: s.state,
        doneAt: iso(s.done_ms), doneBy: s.done_by, artifact: s.artifact ? JSON.parse(s.artifact) : null,
        ...(!pm && ['build', 'review', 'merge'].includes(s.key) ? {} : { summary: s.summary }) } : { key: s.key, state: s.state }),
      waitingOn: r.waiting ? JSON.parse(r.waiting) : null, blocked: pending.some(c => c.kind === 'unblock') || Boolean(failedUnblock),
      dependsOn: JSON.parse(r.depends), nextNote: r.next_note, fromIdea: r.from_idea, reach, verification,
      lanes: lanes.map(l => {
        const v = { ...l, changedAt: l.changedAt ?? l.updatedAt, startedAt: l.startedAt ?? null, heartbeatAt: l.heartbeatAt ?? null, queueAhead: l.queueAhead ?? null, pause: l.pause ?? null, resumeAt: l.resumeAt ?? null, phase: l.phase ?? null,
          ...(detail ? { activity: laneActivity(id, l.id) } : {}) };
        return pm ? v : { title: v.title, assignee: v.assignee, state: v.state, model: v.model ?? null, run: v.run ?? null, servedModel: v.servedModel ?? null, servedRun: v.servedRun ?? null, servedAt: v.servedAt ?? null, note: v.note ?? null, changedAt: v.changedAt, startedAt: v.startedAt, heartbeatAt: v.heartbeatAt, queueAhead: v.queueAhead, pause: v.pause, resumeAt: v.resumeAt, phase: v.phase, ...(detail ? { activity: v.activity } : {}) };
      }),
      laneChangedAt: lanes.reduce((m, l) => { const t = l.changedAt ?? l.updatedAt; return !m || t > m ? t : m; }, null),
      planSubmitted: Boolean(db.prepare("SELECT 1 FROM nweb_collab_card WHERE ticket_id=? AND kind='plan' LIMIT 1").get(id)),
      pendingCards: pending.map(c => c.id), heldCards: held.map(c => c.id), unread: messages.filter(m => m.read_ms == null).length,
      priority, asks: JSON.parse(r.asks ?? '[]'), result: r.result ?? null, newLines: lines === false ? 0 : lines instanceof Map ? lines.get(id) ?? 0 : newLines(id),
      files: detail ? [...rows('SELECT id,name,type FROM nweb_collab_file WHERE ticket_id=? ORDER BY created_ms,id', id),
        ...(store.getState(`external-files:${id}`) ?? []).filter(f => !db.prepare('SELECT 1 FROM nweb_collab_file WHERE id=?').get(f.id))] : [],
      lastMessage: messages[0] ? messageView(messages[0]) : null,
      createdAt: iso(r.created_ms), updatedAt: iso(r.updated_ms), startedAt: iso(r.started_ms), closedAt: r.state === 'done' ? iso(r.closed_ms) : null, rev: r.rev };
    // the highest percentage it has reached (kept by service.publish); the board shows this and marks rework when the live one is lower
    const p = progressOf(v);
    v.progressMax = p == null ? r.progress_max ?? null : Math.max(r.progress_max ?? 0, p);
    return v;
  }
  function scope(q = {}) {
    const p = q.project || 'all';
    if (p !== 'all') project(p);
    if (q.channel && !channels().some(c => c.key === q.channel)) throw badField('channel');
    return { project: p, channel: q.channel || null };
  }
  function selected(q = {}, pm = false, { withLines = false } = {}) {
    const lines = withLines ? newLinesAll() : false;
    const s = scope(q);
    const archived = new Set(rows('SELECT id FROM nweb_collab_project WHERE archived_ms IS NOT NULL').map(p => p.id));
    const belongs = r => (s.project === 'all' || r.project_id === s.project) && !archived.has(r.project_id);
    const tickets = rows("SELECT * FROM nweb_collab_ticket WHERE state!='dropped' ORDER BY closed_ms DESC,num DESC")
      .filter(belongs).map(r => ticketView(r.id, { lines })).filter(t => !s.channel || Object.hasOwn(t.reach, s.channel));
    const ids = new Set(tickets.map(t => t.id));
    const ideas = rows("SELECT * FROM nweb_collab_idea WHERE state IN ('raw','open','talking','asked') ORDER BY num DESC").filter(belongs).map(ideaView);
    const cards = rows("SELECT * FROM nweb_collab_card WHERE state IN ('pending','held','answered') ORDER BY answered_ms DESC,issued_ms DESC,num DESC").filter(r => ids.has(r.ticket_id)).map(cardView);
    const messages = rows('SELECT * FROM nweb_collab_message WHERE retracted_ms IS NULL ORDER BY created_ms DESC,num DESC')
      .filter(r => belongs(r) && (r.ticket_id == null || ids.has(r.ticket_id))).map(messageView);
    return { s, tickets, ideas, cards, messages };
  }
  function counts(q = {}, pm = false) {
    const { tickets, ideas, cards, messages } = selected(q, pm);
    const c = { idea: ideas.length, queue: 0, run: 0, wait: 0, done: 0, cards: cards.filter(x => x.state === 'pending' && x.waitsForOwner).length,
      unread: messages.filter(m => m.unread).length, look: Object.fromEntries(channels().map(c => [c.key, 0])) };
    for (const t of tickets) {
      if (Object.hasOwn(c, t.column)) c[t.column]++;
      if (t.state !== 'done') for (const key of Object.keys(c.look)) if (t.reach[key]) c.look[key]++;
    }
    return c;
  }
  function pmStatus() {
    const last = store.getState('pmLastSeen');
    const r = db.prepare("SELECT count(*) n,min(created_ms) oldest FROM nweb_collab_inbox WHERE state='new' AND COALESCE(json_extract(ctx,'$.conv'),'pm')='pm'").get();
    const write = db.prepare("SELECT at_ms FROM nweb_collab_event WHERE actor='pm' ORDER BY id DESC LIMIT 1").get()?.at_ms;
    const inbox = db.prepare('SELECT max(taken_ms) taken,max(done_ms) done FROM nweb_collab_inbox').get();
    const lastAction = Math.max(write ?? 0, store.getState('pmLastTakeAt') ?? 0, inbox.taken ?? 0, inbox.done ?? 0);
    return { listening: last != null && now() - last <= 90_000, lastSeenAt: iso(last), inboxPending: r.n, oldestPendingAt: iso(r.oldest),
      lastActionAt: iso(lastAction || null) };
  }
  function projects({ archived = false, pm = false } = {}) {
    return rows('SELECT * FROM nweb_collab_project ORDER BY sort,id').filter(p => archived || p.archived_ms == null)
      .map(p => ({ id: p.id, name: p.name, note: p.note, convUid: p.conv_uid, archived: p.archived_ms != null,
        sort: p.sort, createdAt: iso(p.created_ms), counts: p.archived_ms == null ? counts({ project: p.id }, pm) : null }));
  }
  function products() {
    const cache = store.getState('productVersions') ?? {};
    return (config.collab?.productVersions ?? []).map(({ id, name }) => ({ id, name, prodVersion: null, stale: true, era: 'old', legacyMax: null, ...cache[id] }));
  }
  function board(q = {}, pm = false, since = null) {
    const render = resolve => {
      const b = boardContent(q, pm, resolve);
      return since === null ? b : delta(b, since);
    };
    const direct = config.collab?.directOwners;
    if (!direct) return render(ids => readReleaseOwners(config.collab?.clerkRoot, ids));
    return readDirectOwners(direct, store).then(snapshot => {
      const b = render(ids => {
        const owners = Object.create(null);
        for (const id of ids) {
          const result = snapshot.lookup(id);
          if (result.status === 'owner') owners[id] = result.seat;
        }
        return owners;
      });
      return { ...b, releaseOwnersStatus: 'available' };
    }, error => {
      // Suppress only source errors. Other board failures retain their semantics.
      if (!(error instanceof AppError) || error.code !== 'owners_unavailable') throw error;
      const b = render();
      delete b.releaseOwners;
      return { ...b, releaseOwnersStatus: 'unavailable', releaseOwnersReason: error.extra.reason };
    });
  }
  // Watch/glasses summaries consume no ownership data.
  function boardContent(q = {}, pm = false, resolve) {
    const { s, tickets, ideas, cards, messages } = selected(q, pm, { withLines: true });
    const done = tickets.filter(t => t.state === 'done');
    const answered = cards.filter(c => c.state === 'answered');
    const global = messages.filter(m => m.ticket == null).slice(0, 20);
    const keep = new Set(global.map(m => m.id));
    // 12-11 AUD: one row per product, from the version sheets (the clerk writes them into sched-eta.json; stale or missing = null, the page then shows no list)
    const releaseRows = readSchedEta(config.collab?.schedEtaFile)?.rows ?? null;
    const releaseOwners = resolve?.(tickets.map(t => t.id));
    return { version: store.version(), generatedAt: iso(now()), scope: s, pm: pmStatus(), counts: counts(q, pm), products: products(), releaseRows, releaseOwners, ideas,
      tickets: tickets.filter(t => t.state !== 'done').concat(done.slice(0, 20)), doneMore: Math.max(0, done.length - 20),
      cards: cards.filter(c => ['pending', 'held'].includes(c.state)).concat(answered.slice(0, 20)), answeredMore: Math.max(0, answered.length - 20),
      messages: messages.filter(m => m.unread || keep.has(m.id)),
      ...(!pm ? ownerArchive(s) : {}) };
  }
  // T-097: the board after version `since` as a delta: every list keeps its full order as ids, objects only for what changed
  // (a ticket brings its cards, messages and idea along; an idea its tickets). Unknown or too old a version -> the whole board.
  const LISTS = ['tickets', 'ideas', 'cards', 'messages', 'droppedTickets', 'droppedIdeas', 'withdrawnCards'];
  function boardSince(q = {}, since) {
    return board(q, false, since);
  }
  function delta(b, since) {
    const ch = store.changesSince(since);
    if (!ch) return b;
    const T = ch.tickets, I = ch.ideas;
    const hit = {
      tickets: t => T.has(t.id) || I.has(t.fromIdea), droppedTickets: t => T.has(t.id) || I.has(t.fromIdea),
      ideas: i => I.has(i.id) || i.tickets.some(id => T.has(id)), droppedIdeas: i => I.has(i.id) || i.tickets.some(id => T.has(id)),
      cards: c => ch.cards.has(c.id) || T.has(c.ticket), withdrawnCards: c => ch.cards.has(c.id) || T.has(c.ticket),
      messages: m => ch.messages.has(m.id) || T.has(m.ticket),
    };
    const out = { ...b, delta: true, since, order: {} };
    for (const k of LISTS) {
      if (!b[k]) continue;
      out.order[k] = b[k].map(x => x.id);
      out[k] = b[k].filter(hit[k]);
    }
    return out;
  }
  function ownerArchive({ project: projectId, channel }) {
    const scopeArgs = projectId === 'all' ? [] : [projectId];
    const projectFilter = scopeArgs.length ? ' AND x.project_id=?' : '';
    const activeProject = 'NOT EXISTS (SELECT 1 FROM nweb_collab_project p WHERE p.id=x.project_id AND p.archived_ms IS NOT NULL)';
    const channelFilter = channel ? ' AND EXISTS (SELECT 1 FROM json_each(x.reach) WHERE key=?)' : '';
    const droppedTickets = rows(`SELECT x.id FROM nweb_collab_ticket x
      WHERE x.state='dropped' AND ${activeProject}${projectFilter}${channelFilter}
      ORDER BY x.updated_ms DESC,x.num DESC`, ...scopeArgs, ...(channel ? [channel] : []))
      .map(({ id }) => ticketView(id));
    const droppedIdeas = channel ? [] : rows(`SELECT x.* FROM nweb_collab_idea x
      WHERE x.state='dropped' AND ${activeProject}${projectFilter}
      ORDER BY x.updated_ms DESC,x.num DESC`, ...scopeArgs).map(ideaView);
    const withdrawnCards = channel ? [] : db.prepare(`SELECT x.* FROM nweb_collab_card x
      JOIN nweb_collab_ticket t ON t.id=x.ticket_id
      WHERE x.state='withdrawn' AND t.state NOT IN ('done','dropped') AND ${activeProject}${projectFilter}
      ORDER BY x.withdrawn_ms DESC,x.num DESC LIMIT 20`).all(...scopeArgs)
      .map(row => ({ ...cardView(row), withdrawnAt: iso(row.withdrawn_ms) }));
    return { droppedTickets, droppedIdeas, withdrawnCards };
  }
  function list(kind, q = {}, pm = false) {
    const limit = q.limit == null ? 20 : Number(q.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > (kind === 'lines' ? 100 : 50)) throw badField('limit');
    const before = q.before ? Date.parse(q.before) : Infinity;
    if (Number.isNaN(before)) throw badField('before');
    if (q.project && q.project !== 'all') project(q.project);
    let items;
    if (kind === 'tickets') {
      const lines = newLinesAll();
      items = rows('SELECT id FROM nweb_collab_ticket ORDER BY coalesce(closed_ms,created_ms) DESC,num DESC').map(r => ticketView(r.id, { pm, lines }));
      items = items.filter(t => (!q.project || q.project === 'all' || t.project === q.project) && (!q.state || t.state === q.state) &&
        (!q.column || t.column === q.column) && (!q.step || t.step === q.step) && (!q.q || t.title.includes(q.q) || t.id.includes(q.q)) && Date.parse(t.closedAt ?? t.createdAt) < before);
    } else if (kind === 'cards') {
      items = rows('SELECT * FROM nweb_collab_card ORDER BY coalesce(answered_ms,issued_ms) DESC,num DESC').map(cardView)
        .filter(c => (!q.state || c.state === q.state) && (!q.ticket || c.ticket === q.ticket) && (!q.project || q.project === 'all' || c.project === q.project) && Date.parse(c.answer?.at ?? c.issuedAt) < before);
    } else if (kind === 'ideas') {
      items = rows('SELECT * FROM nweb_collab_idea ORDER BY updated_ms DESC,num DESC').map(ideaView)
        .filter(i => (!q.state || i.state === q.state) && (!q.project || q.project === 'all' || i.project === q.project) && Date.parse(i.updatedAt) < before);
    } else if (kind === 'messages') {
      items = rows('SELECT * FROM nweb_collab_message WHERE retracted_ms IS NULL ORDER BY created_ms DESC,num DESC').map(messageView)
        .filter(m => (!q.ticket || m.ticket === q.ticket) && Date.parse(m.at) < before);
    } else throw badField('kind');
    return { [kind]: items.slice(0, limit), more: items.length > limit };
  }
  return { row, project, channels, workflow: workflowV1, cardView, cardChecklist, checkSnapshot, messageView, ideaView, ticketView, scope, counts, pmStatus, projects, products, board, boardSince, boardContent: q => boardContent(q), list };
}
