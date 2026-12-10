import { AppError } from '../../../../server/errors.mjs';
import surfaceWords from './ticket-surfaces.json' with { type: 'json' };

const surfaces = surfaceWords.map(group => group.map(word => {
  const literal = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(/^[\x00-\x7f]+$/.test(word) ? `(?<![a-z0-9])${literal}(?![a-z0-9])` : literal, 'i');
}));
import { makeSteps, workflowV1 } from './workflow-v1.mjs';
import { similarity } from './wish.mjs';

const NEAR_MIN = 0.6;
import { iso, badField } from './views.mjs';
import { redactLine } from '../work/redact.mjs';
import { object, text, array, oneOf, scanSecrets, look, releaseVersion, isReleaseVersion, versionLaterOrSame } from './validate.mjs';

const LANE_ACTIVITY_MAX = 30, LANE_ACTIVITY_DAYS = 14;
// Same secret rule as every PM write (scanSecrets), but an offending item is dropped instead of refusing the whole sync.
const clean = x => { try { scanSecrets({ text: x.text, who: x.who }); return true; } catch { return false; } };

const transitionError = () => new AppError(409, 'bad_transition', '当前状态不能执行这个动作');
const stringify = JSON.stringify;
const own = (b, k) => Object.hasOwn(b, k);
const RELEASE_RECEIPT = ['结论', '验过什么、在什么环境', '没验到', '三步'];
// t_0fdf4f68: a release card may add one optional fifth section listing what the UX acceptance still found unresolved
// (Owner: unresolved items listed honestly on the card may ship). The four receipt sections stay mandatory and in order.
const RELEASE_OPEN = '还没改好的';
const BUTTON_REPLIES = ['照这样做', '可以', '通过', '同意', '确认'];
const RELEASE_COPY = ['todo', 'ifNot', 'see', 'try', 'more', 'notVerified'];

function workload(value) {
  const { size, text: estimate, done, total, stuck } = object(value, 'workload');
  if (!Number.isSafeInteger(total) || total < 0) throw badField('workload.total');
  if (!Number.isSafeInteger(done) || done < 0 || done > total) throw badField('workload.done');
  return { size: oneOf(size, ['s', 'm', 'l'], 'workload.size'), text: text(estimate, 'workload.text', 200, true),
    done, total, stuck: text(stuck, 'workload.stuck') };
}
function releaseRequest(value) {
  const { action, at, state, note } = object(value, 'releaseRequest');
  if (typeof at !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(at) || !Number.isFinite(Date.parse(at))) throw badField('releaseRequest.at');
  return { action: oneOf(action, ['urgent', 'defer'], 'releaseRequest.action'), at,
    state: oneOf(state, ['pending', 'done', 'refused'], 'releaseRequest.state'), note: text(note, 'releaseRequest.note') };
}
function releaseSuggest(value) {
  const { to, reason } = object(value, 'releaseSuggest');
  return { to: releaseVersion(to, 'releaseSuggest.to'), reason: text(reason, 'releaseSuggest.reason', 2000, true) };
}

export function createCollabWriter({ store, service, chat, chatStore, ownerId, cardPush, messagePush }) {
  const { db, now } = store;
  const channels = () => service.channels().map(c => c.key);
  function audit(kind, id, action, detail = null, actor = 'pm') {
    db.prepare('INSERT INTO nweb_collab_event(at_ms,actor,actor_ref,obj_kind,obj_id,action,detail) VALUES (?,?,?,?,?,?,?)')
      .run(now(), actor, store.actorRef ?? null, kind, id, action, detail ? stringify(detail) : null);
  }
  // act = the audit action (defaults to the publish reason); null writes no audit row (lane heartbeats).
  function changed(kind, id, reason, detail = null, act = reason, actor = 'pm') {
    const version = store.bumpVersion();
    if (act) audit(kind.slice(0, -1), id, act, detail, actor);
    if (!store.silent) service.publish(version, reason, kind, id);
    return version;
  }
  function revision(row, body, current) {
    if (body.ifRev != null && body.ifRev !== row.rev) throw new AppError(409, 'rev_conflict', '对象已改变', undefined, { current });
  }
  function update(table, id, fields) {
    const entries = Object.entries(fields);
    if (!entries.length) return;
    db.prepare(`UPDATE nweb_collab_${table} SET ${entries.map(([key]) => `${key}=?`).join(',')} WHERE id=?`).run(...entries.map(([, value]) => value), id);
  }
  function project(id, b, create = false) {
    object(b); scanSecrets(b);
    if (create && !/^[a-z0-9][a-z0-9-]{1,31}$/.test(id)) throw badField('id');
    if (create && db.prepare('SELECT 1 FROM nweb_collab_project WHERE id=?').get(id)) throw new AppError(409, 'id_taken', '编号已存在');
    const r = create ? null : service.row('project', id);
    const name = text(b.name ?? r?.name, 'name', 80, true);
    const note = own(b, 'note') ? text(b.note, 'note') : r?.note ?? null;
    const sort = b.sort ?? r?.sort ?? 0;
    if (!Number.isSafeInteger(sort) || Math.abs(sort) > 1_000_000) throw badField('sort');
    if (own(b, 'archived') && typeof b.archived !== 'boolean') throw badField('archived');
    const convUid = own(b, 'convUid') ? b.convUid : r?.conv_uid ?? null;
    if (convUid != null) {
      const conv = chatStore?.getConv(convUid);
      if (!conv || conv.agent_bot !== chat.projectBot() || !chatStore.member(conv.id, ownerId)) throw badField('convUid');
      const other = db.prepare('SELECT id FROM nweb_collab_project WHERE conv_uid=? AND id!=?').get(convUid, id);
      if (other) throw badField('convUid', '会话已绑定项目');
    }
    if (create) db.prepare('INSERT INTO nweb_collab_project(id,name,note,sort,conv_uid,created_ms,updated_ms) VALUES(?,?,?,?,?,?,?)').run(id, name, note, sort, convUid, now(), now());
    else update('project', id, { name, note, sort, conv_uid: convUid, archived_ms: own(b, 'archived') ? b.archived ? now() : null : r.archived_ms, updated_ms: now() });
    return { project: service.projects({ archived: true }).find(p => p.id === id), version: changed('projects', id, 'project_changed'), warnings: [] };
  }
  function saveSteps(id, steps) {
    db.prepare('DELETE FROM nweb_collab_step WHERE ticket_id=?').run(id);
    const stmt = db.prepare('INSERT INTO nweb_collab_step(ticket_id,pos,key,name,owners,state,done_ms,done_by,summary,artifact) VALUES(?,?,?,?,?,?,?,?,?,?)');
    steps.forEach((s, pos) => stmt.run(id, pos, s.key, s.name, stringify(s.owners), s.state, s.doneAt ? Date.parse(s.doneAt) : null, s.doneBy ?? null, s.summary ?? null, s.artifact ? stringify(s.artifact) : null));
  }
  function shift(id, to, { done = false, artifact = null, summary = null, by = 'pm' } = {}) {
    const t = service.ticketView(id, { detail: true, pm: true });
    const steps = t.steps;
    const current = steps.find(s => s.key === t.step);
    if (done && current) Object.assign(current, { state: 'done', doneAt: iso(now()), doneBy: by, artifact, summary });
    const cleared = [];
    if (to) {
      const i = steps.findIndex(s => s.key === to);
      if (i < 0) throw badField('to', '这张工单没有这一步');
      steps.forEach((s, pos) => {
        if (pos > i && s.state === 'done') cleared.push({ ...s });
        if (pos === i) s.state = 'cur';
        else if (pos > i && s.state !== 'skipped') Object.assign(s, { state: 'todo', doneAt: null, doneBy: null, artifact: null, summary: null });
        else if (s.state === 'cur') s.state = 'todo';
      });
    }
    const target = steps.find(s => s.key === (to ?? t.step));
    saveSteps(id, steps);
    update('ticket', id, { step_key: target?.key ?? null, step_since_ms: now(), waiting: stringify({ who: target?.owners[0] ?? 'pm', note: null, since: iso(now()) }), updated_ms: now(), rev: t.rev + 1 });
    return cleared;
  }
  function next(id, key, opts) {
    const t = service.ticketView(id, { detail: true, pm: true });
    const i = t.steps.findIndex(s => s.key === key);
    const target = t.steps.slice(i + 1).find(s => s.state !== 'skipped');
    shift(id, target?.key ?? null, { done: true, ...opts });
  }
  // The ticket's list of asks (BT1): {n, text, state: open|done|dropped, note, at}. note = the result (done) or the reason (dropped).
  // Created as plain strings (open); askMark settles one as done or dropped, with a note. Settled asks are not reopened (drop + add instead).
  const askText = (v, field) => text(v, field, 200, true);
  function askList(current, b, closing) {
    const asks = current.map(a => ({ ...a }));
    if (own(b, 'askAdd')) {
      const add = array(b.askAdd, 'askAdd', 20);
      if (add.length && closing) throw closePending();
      add.forEach((v, i) => asks.push({ n: asks.reduce((m, x) => Math.max(m, x.n), 0) + 1, text: askText(v, `askAdd[${i}]`), state: 'open', note: null, at: null }));
    }
    if (own(b, 'askMark')) for (const [i, m] of array(b.askMark, 'askMark', 20).entries()) {
      object(m, `askMark[${i}]`);
      const a = asks.find(x => x.n === m.n);
      if (!a) throw badField(`askMark[${i}].n`, '这张工单没有这一条');
      Object.assign(a, { state: oneOf(m.state, ['done', 'dropped'], `askMark[${i}].state`), note: text(m.note, `askMark[${i}].note`, 200, true), at: iso(now()) });
    }
    if (asks.length > 20) throw badField('asks', '最多 20 条');
    return asks;
  }
  // While a close card waits for the Owner, the PM may not make the close incomplete again (S2): adding an ask is refused.
  const closePending = () => new AppError(409, 'close_pending', '这张工单有一张《结单 卡》在等他批：先收回那张卡，再加新的事');
  const hasCloseCard = id => Boolean(db.prepare("SELECT 1 FROM nweb_collab_card WHERE ticket_id=? AND kind='close' AND state='pending'").get(id));
  // Closing (PM direct close, or issuing the close card) needs the one-sentence result and every ask done or dropped (BT1).
  function closeReady(id) {
    const r = service.row('ticket', id);
    const openAsks = JSON.parse(r.asks ?? '[]').filter(a => a.state === 'open').map(a => a.n);
    const needResult = !r.result?.trim();
    if (needResult || openAsks.length) throw new AppError(409, 'close_incomplete', '结单前要写一句结果，清单里每条都要完成或写明不做的原因', undefined, { needResult, openAsks });
  }
  // T-196: one inbox item counts as the Owner's own words for an existing ticket only when it is his
  // unrecalled message and its recorded result points at that ticket, directly or through one of its cards.
  function ownerInboxFor(ticketId, seq, field) {
    const row = Number.isSafeInteger(seq) && db.prepare(`SELECT i.kind,i.state,i.result,l.text FROM nweb_collab_inbox i
      LEFT JOIN nweb_collab_line l ON l.inbox_seq=i.seq AND l.who='owner' AND l.recalled_ms IS NULL WHERE i.seq=?`).get(seq);
    if (!row) throw badField(field, '没有这条收件');
    if (row.kind !== 'say' || !row.text?.trim()) throw badField(field, `收件 ${seq} 不是他本人未撤回的原话`);
    let result = null;
    try { result = row.state === 'done' && row.result ? JSON.parse(row.result) : null; } catch { result = null; }
    const list = v => Array.isArray(v) ? v : [];
    const points = list(result?.tickets).includes(ticketId) || list(result?.cards).some(c =>
      typeof c === 'string' && db.prepare('SELECT 1 FROM nweb_collab_card WHERE id=? AND ticket_id=?').get(c, ticketId));
    if (!points) throw badField(field, `收件 ${seq} 的处理结果没有指向 ${ticketId}`);
    return row.text;
  }
  // The one ticket dedupe: open tickets of the project on the same surface (ticket-surfaces.json). T-350's wish intake
  // also passes near=true: an open ticket whose title is nearly the same words (same wish said again) counts too.
  function similarOpen(projectId, title, { near = false } = {}) {
    const matching = surfaces.filter(group => group.some(pattern => pattern.test(title))).flat();
    if (!matching.length && !near) return [];
    const active = db.prepare("SELECT id,title FROM nweb_collab_ticket WHERE project_id=? AND state IN ('run','queue') ORDER BY num").all(projectId);
    return active.flatMap(row => matching.some(pattern => pattern.test(row.title)) ? [{ ...row, why: 'surface' }]
      : near && similarity(row.title, title) >= NEAR_MIN ? [{ ...row, why: 'near' }] : []);
  }
  function ticket(id, b, create = false, { actor = 'pm', checkSurface = false } = {}) {
    object(b); scanSecrets(b);
    const r = create ? null : service.row('ticket', id);
    if (r) revision(r, b, service.ticketView(id, { pm: true }));
    if (own(b, 'via')) oneOf(b.via, ['system'], 'via');   // the lane sync marks its own writes
    const projectId = b.project ?? r?.project_id;
    service.project(projectId);
    const title = text(b.title ?? r?.title, 'title', 80, true);
    const splitReason = create && own(b, 'separateReason') ? text(b.separateReason, 'separateReason', 500, true) : null;
    if (create && checkSurface && !splitReason) {
      const ids = similarOpen(projectId, title).map(row => row.id);
      if (ids.length) throw new AppError(409, 'surface_in_progress', `是否并进 ${ids.join('、')}？用 ticket set ${ids[0]} --ask "新增事项"；确需单独建单，请加 --separate-ok "理由"。`);
    }
    const type = oneOf(b.type ?? r?.type ?? 'feature', workflowV1.types.map(t => t.key), 'type');
    const state = b.state !== undefined ? oneOf(b.state, ['queue', 'run', 'dropped'], 'state') : r?.state ?? 'run';
    const strings = (v, field) => array(v, field, 20).map((s, i) => text(s, `${field}[${i}]`, field === 'added' ? 200 : 2000, true));
    const supplied = own(b, 'said') ? strings(b.said, 'said') : [];
    const inbox = create && b.fromInbox != null ? array(b.fromInbox, 'fromInbox', 100).map(seq => {
      const row = Number.isSafeInteger(seq) && db.prepare(`SELECT i.seq,l.text FROM nweb_collab_inbox i
        LEFT JOIN nweb_collab_line l ON l.inbox_seq=i.seq AND l.who='owner' AND l.recalled_ms IS NULL WHERE i.seq=?`).get(seq);
      if (!row) throw badField('fromInbox');
      return row.text;
    }).filter(Boolean) : [];
    // T-196: an existing ticket's source is verified later from one Owner inbox item, never from PM-supplied words.
    const verified = !create && b.fromInbox != null ? array(b.fromInbox, 'fromInbox', 20).map((seq, i) => ownerInboxFor(id, seq, `fromInbox[${i}]`)) : [];
    if (verified.length && (own(b, 'said') || (own(b, 'source') && b.source !== 'owner'))) throw badField('fromInbox', '补核来源时原话只取自收件');
    const idea = create && b.fromIdea ? service.row('idea', b.fromIdea) : null;
    const fromOwnerIdea = idea?.created_by === 'owner';
    const linked = create && Boolean(b.fromInbox?.length);
    const fromOwnerInbox = inbox.length && (!supplied.length || supplied.every(s => inbox.includes(s)));
    if (linked && b.source === 'owner' && !fromOwnerInbox) throw badField('fromInbox', '所附收件未能核实本人原话');
    const inferred = actor === 'owner' || fromOwnerIdea || fromOwnerInbox || verified.length > 0;
    const source = own(b, 'source') ? oneOf(b.source, ['owner', 'internal', 'external', 'unknown'], 'source')
      : verified.length ? 'owner' : r?.source ?? (inferred ? 'owner' : 'unknown');
    const oldSaid = r ? JSON.parse(r.said) : [];
    // Do not turn an unverified report into an Owner quote. Preserve legacy raw data unless PM explicitly corrects it.
    let said = oldSaid;
    if (source === 'owner' || store.silent) {
      const quoted = verified.map(s => [...s].slice(0, 2000).join(''));
      said = verified.length ? [...new Set([...(r.source === 'owner' ? oldSaid : []), ...quoted])].slice(0, 20) :
        own(b, 'said') && (!fromOwnerIdea || own(b, 'source')) ? supplied : r ? oldSaid :
        fromOwnerIdea ? JSON.parse(idea.said) : inbox.slice(0, 20).map(s => [...s].slice(0, 2000).join(''));
      if (source === 'owner' && r?.source !== 'owner' && !inferred && !supplied.length && !store.silent) throw badField('said', '请附已经核实的本人原话');
    }
    const added = own(b, 'added') ? strings(b.added, 'added') : r ? JSON.parse(r.added) : [];
    const understanding = own(b, 'understanding') ? text(b.understanding, 'understanding') : r?.understanding ?? '';
    const asks = create ? array(b.asks ?? [], 'asks', 20).map((v, i) => ({ n: i + 1, text: askText(v, `asks[${i}]`), state: 'open', note: null, at: null }))
      : askList(JSON.parse(r.asks ?? '[]'), b, hasCloseCard(id));
    const result = own(b, 'result') ? text(b.result, 'result', 200, true) : r?.result ?? null;   // can be rewritten, never cleared
    const schedule = {};
    const scheduleChanged = [];
    const set = (key, column, validate) => {
      if (!own(b, key)) return;
      const value = b[key] == null ? null : validate(b[key]);
      if (value !== (r?.[column] ?? null)) {
        schedule[column] = value;
        scheduleChanged.push(key);
      }
    };
    set('release', 'release', v => releaseVersion(v, 'release', true));
    set('releaseFrom', 'release_from', v => releaseVersion(v, 'releaseFrom', true));
    set('workload', 'workload', v => stringify(workload(v)));
    set('releaseRequest', 'release_request', v => stringify(releaseRequest(v)));
    set('releaseSuggest', 'release_suggest', v => stringify(releaseSuggest(v)));
    set('goal', 'goal', v => text(v, 'goal', 40, true).trim());
    // T-333: which App / screen the report is about (optional, '' clears; masked like other free text).
    const place = (key, max) => set(key, key, v => { const s = redactLine(text(v, key, max), { max }); return s || null; });
    place('app', 40); place('screen', 120);
    set('appBuild', 'app_build', v => { if (typeof v !== 'boolean') throw badField('appBuild', '须为 true／false'); return v ? 1 : 0; });
    if (create) {
      const flow = oneOf(b.flow ?? workflowV1.types.find(t => t.key === type).flow, Object.keys(workflowV1.flows), 'flow');
      const fromIdea = b.fromIdea ?? null;
      const number = store.nextId('T'); id = number.id;
      const steps = makeSteps(flow);
      if (steps[0]?.key === 'ask') Object.assign(steps[0], { doneAt: iso(now()), doneBy: 'owner' });
      const current = steps.find(s => s.state === 'cur');
      db.prepare(`INSERT INTO nweb_collab_ticket(id,num,project_id,type,flow,title,said,understanding,added,state,step_key,step_since_ms,waiting,depends,from_idea,reach,lanes,rev,created_ms,updated_ms,started_ms,asks,result)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,?,?,?)`).run(id, number.num, projectId, type, flow, title, stringify(said), understanding ?? '', stringify(added), state, current.key, now(),
        stringify({ who: current.owners[0], note: null, since: iso(now()) }), '[]', fromIdea, '{}', '[]', now(), now(), state === 'run' ? now() : null, stringify(asks), result);
      update('ticket', id, { ...schedule, source });
      saveSteps(id, steps);
      if (b.fromInbox) audit('ticket', id, 'from_inbox', { seqs: b.fromInbox });
      store.onTicketCreated?.(id, { title, said: supplied.length ? supplied : inbox, fromInbox: b.fromInbox ?? [] });
    } else {
      const fields = { project_id: projectId, title, type, state, source, said: stringify(said), added: stringify(added), understanding: understanding ?? '', asks: stringify(asks), result, updated_ms: now(), rev: r.rev + 1, ...schedule };
      if (r.state === 'done' && ['run', 'queue'].includes(state)) fields.closed_ms = null;   // reopening clears the close time
      if (own(b, 'nextNote')) fields.next_note = text(b.nextNote, 'nextNote');
      if (b.waitingOn) {
        object(b.waitingOn, 'waitingOn');
        oneOf(b.waitingOn.who, ['owner', 'pm', 'dev', 'ops', 'review', 'ticket', 'external'], 'waitingOn.who');
        fields.waiting = stringify({ who: b.waitingOn.who, note: text(b.waitingOn.note, 'waitingOn.note', 200), since: iso(now()) });
      }
      if (b.dependsOn) fields.depends = stringify(array(b.dependsOn, 'dependsOn', 100).map(t => { service.row('ticket', t); if (t === id) throw badField('dependsOn'); return t; }));
      update('ticket', id, fields);
      if (source === 'owner' && said.some(x => !oldSaid.includes(x))) withdrawStaleCards(id);
      if (scheduleChanged.some(key => ['release', 'releaseFrom', 'releaseSuggest'].includes(key))) {
        db.prepare('DELETE FROM nweb_collab_state WHERE key=?').run(`releaseUndo:${id}`);
      }
      if (projectId !== r.project_id) {
        db.prepare('UPDATE nweb_collab_card SET project_id=? WHERE ticket_id=?').run(projectId, id);
        db.prepare('UPDATE nweb_collab_message SET project_id=? WHERE ticket_id=?').run(projectId, id);
      }
      if (state === 'dropped') db.prepare("UPDATE nweb_collab_card SET state='withdrawn',withdrawn_ms=?,withdraw_reason='工单已取消' WHERE ticket_id=? AND state IN ('pending','held')").run(now(), id);
    }
    let detail;
    if (create) detail = { title, source, ...(splitReason ? { separateReason: splitReason } : {}) };
    else {
      const was = { title: r.title, type: r.type, project: r.project_id, state: r.state, source: r.source, understanding: r.understanding, said: r.said, added: r.added, asks: r.asks, result: r.result };
      const after = { title, type, project: projectId, state, source, understanding: understanding ?? '', said: stringify(said), added: stringify(added), asks: stringify(asks), result };
      const fieldsChanged = [...Object.keys(was).filter(k => (was[k] ?? null) !== (after[k] ?? null)), ...scheduleChanged];
      if (own(b, 'nextNote')) fieldsChanged.push('nextNote');
      if (b.dependsOn) fieldsChanged.push('dependsOn');
      detail = { fields: fieldsChanged, ...(verified.length ? { sourceInbox: b.fromInbox } : {}), ...(b.waitingOn ? { waitingOn: { who: b.waitingOn.who, note: b.waitingOn.note ?? null } } : {}), ...(state !== r.state ? { state: { from: r.state, to: state } } : {}), ...(b.via ? { via: b.via } : {}) };
    }
    const reason = create ? 'ticket_created' : 'ticket_changed';
    const version = changed('tickets', id, reason, detail, reason, actor);
    return { ticket: service.ticketView(id, { pm: true }), version, warnings: [] };
  }
  const dayOf = ms => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
  function ownerSaidOf(ticketId, said) {
    const row = db.prepare(`SELECT at_ms FROM nweb_collab_event WHERE obj_kind='ticket' AND obj_id=? AND action='ticket_changed'
      AND detail LIKE '%"said"%' ORDER BY at_ms DESC,id DESC LIMIT 1`).get(ticketId);
    const at = row?.at_ms ?? service.row('ticket', ticketId).created_ms;
    // A pure button reply (照这样做 / 可以 / 通过) is not what he asked for: the card carries the latest real saying.
    const real = said.findLast(w => !BUTTON_REPLIES.includes(String(w).trim())) ?? said[said.length - 1];
    return { text: [...real].slice(0, 40).join(''), at: dayOf(at), revisions: said.length - 1 };
  }
  // T-378: he said something new on a ticket, so a plan / prototype card still waiting from before it is out of date.
  function withdrawStaleCards(ticketId) {
    const at = now();
    const [, m, d] = dayOf(at).split('-');
    const reason = `因为你 ${Number(m)} 月 ${Number(d)} 日改了说法，这张不用看了`;
    const stale = db.prepare("SELECT id FROM nweb_collab_card WHERE ticket_id=? AND state='pending' AND kind IN ('plan','proto') AND issued_ms<?").all(ticketId, at);
    if (!stale.length) return;
    db.prepare("UPDATE nweb_collab_card SET state='withdrawn',withdrawn_ms=?,withdraw_reason=? WHERE ticket_id=? AND state='pending' AND kind IN ('plan','proto') AND issued_ms<?").run(at, reason, ticketId, at);
    for (const old of stale) audit('card', old.id, 'card_withdrawn', { reason, staleSaid: true });
  }
  function step(id, b) {
    object(b); scanSecrets(b);
    const t = service.ticketView(id, { detail: true, pm: true });
    if (['done', 'dropped'].includes(t.state)) throw transitionError();
    revision(service.row('ticket', id), b, t);
    if (own(b, 'via')) oneOf(b.via, ['system'], 'via');
    if (b.close === true) closeReady(id);
    const steps = t.steps;
    for (const action of ['skip', 'unskip']) if (b[action]) {
      for (const key of array(b[action], action, 100)) {
        const s = steps.find(s => s.key === key);
        if (!s) throw badField(action);
        if (action === 'skip' && ['done', 'cur'].includes(s.state)) throw transitionError();
        if (action === 'skip' || s.state === 'skipped') s.state = action === 'skip' ? 'skipped' : 'todo';
      }
    }
    saveSteps(id, steps);
    if (b.done) {
      object(b.done, 'done');
      const key = b.done.key ?? t.step;
      const s = steps.find(s => s.key === key);
      if (!s) throw badField('done.key');
      const by = oneOf(b.done.by ?? 'pm', ['pm', 'dev', 'ops', 'review', 'owner'], 'done.by');
      if (key === t.step) next(id, key, { by, summary: text(b.done.summary, 'done.summary') });
      else {
        Object.assign(s, { state: 'done', doneAt: iso(now()), doneBy: by, summary: text(b.done.summary, 'done.summary') });
        saveSteps(id, steps);
      }
    }
    const cleared = b.to != null ? shift(id, text(b.to, 'to', 64, true)) : [];
    if (b.close === true) {
      const finalSteps = service.ticketView(id, { detail: true, pm: true }).steps;
      finalSteps.forEach(s => { if (s.state !== 'skipped') Object.assign(s, { state: 'done', doneAt: iso(now()), doneBy: 'pm' }); });
      saveSteps(id, finalSteps);
      update('ticket', id, { state: 'done', closed_ms: now(), waiting: null });
      db.prepare("UPDATE nweb_collab_card SET state='withdrawn',withdrawn_ms=?,withdraw_reason='工单已结单' WHERE ticket_id=? AND state IN ('pending','held')").run(now(), id);
      audit('ticket', id, 'pm_direct_close');
    }
    db.prepare('UPDATE nweb_collab_ticket SET rev=rev+1,updated_ms=? WHERE id=?').run(now(), id);
    const detail = { from: t.step, to: service.row('ticket', id).step_key, ...(b.done ? { done: { key: b.done.key ?? t.step, by: b.done.by ?? 'pm', summary: b.done.summary ?? null } } : {}),
      ...(b.via ? { via: b.via } : {}), ...(cleared.length ? { clearedSteps: cleared } : {}) };
    const version = changed('tickets', id, b.close ? 'ticket_closed' : 'ticket_moved', detail);
    return { ticket: service.ticketView(id, { pm: true }), version, warnings: [] };
  }
  function replaceSteps(id, b) {
    object(b); scanSecrets(b);
    const t = service.ticketView(id, { detail: true, pm: true });
    if (['done', 'dropped'].includes(t.state)) throw transitionError();
    const keys = new Set();
    const steps = array(b.steps, 'steps', 100).map((s, i) => {
      object(s, `steps[${i}]`);
      const existing = t.steps.find(e => e.key === s.key);
      if (!existing && !/^x-[a-z0-9-]{1,50}$/.test(s.key)) throw badField(`steps[${i}].key`);
      if (keys.has(s.key)) throw badField('steps', '步骤不能重复');
      keys.add(s.key);
      const name = text(s.name ?? existing?.name, `steps[${i}].name`, 80, true);
      const owners = array(s.owners ?? existing?.owners ?? ['pm'], `steps[${i}].owners`, 7).map(o => oneOf(o, ['owner', 'pm', 'dev', 'ops', 'review', 'ticket', 'external'], 'owners'));
      if (!owners.length) throw badField('owners');
      if (existing?.state === 'done' && (name !== existing.name || stringify(owners) !== stringify(existing.owners))) throw transitionError();
      return existing ? { ...existing, name, owners } : { key: s.key, name, owners, state: 'todo' };
    });
    if (!keys.has(t.step) || t.steps.some(s => s.state === 'done' && !keys.has(s.key))) throw transitionError();
    saveSteps(id, steps);
    db.prepare('UPDATE nweb_collab_ticket SET rev=rev+1,updated_ms=? WHERE id=?').run(now(), id);
    return { ticket: service.ticketView(id, { pm: true }), version: changed('tickets', id, 'ticket_changed', { fields: ['steps'] }), warnings: [] };
  }
  function trySteps(value, field, shots = false) {
    return array(value ?? [], field, 12).map((s, i) => {
      object(s, `${field}[${i}]`);
      const step = { do: text(s.do, `${field}[${i}].do`, 200, true), expect: text(s.expect, `${field}[${i}].expect`, 200, true) };
      if (!shots) return step;
      // t_25034c45 (产品决定): each step of a card he tries can show where to tap with one real screenshot,
      // or say in one line why that step has none. Never both.
      if (s.image != null) {
        object(s.image, `${field}[${i}].image`);
        step.image = { fileId: text(s.image.fileId, `${field}[${i}].image.fileId`, 80, true) };
        const caption = text(s.image.caption, `${field}[${i}].image.caption`, 200);
        if (caption) step.image.caption = caption;
      }
      if (s.noShot != null) step.noShot = text(s.noShot, `${field}[${i}].noShot`, 200, true);
      if (step.image && step.noShot) throw badField(`${field}[${i}]`, `第 ${i + 1} 步的截图和「没有截图」只能写一样`);
      return step;
    });
  }
  // Cards the Owner tries by hand: every step needs its picture or its reason (t_25034c45).
  const SHOT_KINDS = workflowV1.stepShots;
  function stepShots(steps, ticketId, required) {
    steps.forEach((s, i) => {
      if (s.image) {
        const ok = db.prepare(`SELECT 1 FROM nweb_collab_file WHERE id=? AND secret=0 AND (card_id IS NULL) AND (ticket_id IS NULL OR ticket_id=?)
          AND type IN ('image/png','image/jpeg','image/webp')`).get(s.image.fileId, ticketId);
        if (!ok && !(store.silent === true && /^cf_[a-f0-9]{32}$/.test(s.image.fileId))) throw badField(`try.steps[${i}].image`, `第 ${i + 1} 步的图不是这件工单可用的已收号图片`);
      } else if (required && !s.noShot) {
        throw badField(`try.steps[${i}]`, `第 ${i + 1} 步缺截图：配一张已收号的图（image.fileId），拍不到就写 noShot「这一步没有截图：原因」`);
      }
    });
  }
  function versionLog(value, ticketId, verifyOrigins = !store.silent) {
    const { version, changes } = object(value, 'releaseLog');
    releaseVersion(version, 'releaseLog.version');
    const rows = array(changes, 'releaseLog.changes', 100).map(row => {
      const { ticket, source, change, kind, pain, steps } = object(row, 'releaseLog.changes');
      if (typeof ticket !== 'string' || !/^T-\d{3,}$/.test(ticket)) throw badField('releaseLog.ticket');
      oneOf(source, ['owner', 'internal', 'external', 'unknown'], 'releaseLog.source');
      oneOf(kind, ['feature', 'change'], 'releaseLog.kind');
      text(change, 'releaseLog.change', 500, true);
      if (source === 'owner') text(pain, 'releaseLog.pain', 500, true);
      else if (pain != null) throw badField('releaseLog.pain');
      const trial = trySteps(steps, 'releaseLog.steps');
      if (kind === 'feature' && !trial.length) throw badField('releaseLog.steps');
      if (verifyOrigins) {
        const origin = service.ticketView(ticket, { pm: true });
        if (origin.source !== source || (source === 'owner' && !origin.said.some(s => s.includes(pain)))) {
          throw badField('releaseLog.source', '事项来源或原话不符');
        }
      }
      return { ticket, source, change, kind, ...(pain == null ? {} : { pain }), steps: trial };
    });
    if (!rows.some(row => row.ticket === ticketId)) throw badField('releaseLog.changes', '缺少本卡事项');
    const log = { version, changes: rows };
    if (verifyOrigins) {
      // T-230: this card's own item must be live in exactly this version. Other items only had to ship
      // with it: a later release of one of them (T-125 0.76.0 → 0.80.0) must not strand the rest of the
      // version, whose cards have to repeat the same list. An identical same-version list already on a
      // card is the record of what shipped.
      let shipped;
      const recorded = () => shipped ??= (prior => !!prior && stringify(JSON.parse(prior.log)) === stringify(log))(
        db.prepare(`SELECT json_extract(c.body,'$.releaseLog') AS log FROM nweb_collab_card c JOIN nweb_collab_ticket t ON t.id=?
          WHERE c.project_id=t.project_id AND c.kind='release' AND json_extract(c.body,'$.releaseLog.version')=? LIMIT 1`).get(ticketId, version));
      const laterOrSame = (a, b) => versionLaterOrSame(a, b);
      // Only the leading affirmative clause is evidence; the remainder describes unverified work.
      const partialLive = (prod, change) => prod?.state === 'partial' && prod.version === version
        && /^本版仅确认 ([^；。\r\n]+?)已上线；/.exec(prod.lock)?.[1] === change;
      for (const { ticket, change } of rows) {
        const prod = service.ticketView(ticket, { pm: true }).reach?.prod;
        const live = prod?.state === 'on' && isReleaseVersion(prod.version);
        if (ticket === ticketId ? live && prod.version === version
          : (live && laterOrSame(prod.version, version)) || recorded() || partialLive(prod, change)) continue;
        throw badField('releaseLog.version');
      }
    }
    return log;
  }
  // T-243's queue records the version in its operation ID and the production
  // reach read back at dispatch. A later dedupe receipt is not a dispatch.
  function legacyReleaseVersion(row, body) {
    const report = /^正式版本 ((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))（提交 [0-9a-f]{12}），已读回/.exec(body.see?.report ?? '')?.[1];
    const versions = new Set(report ? [report] : []);
    for (const op of db.prepare(`SELECT op_id,response FROM nweb_collab_op
      WHERE route='POST /api/collab/pm/cards' AND status=201 AND op_id GLOB 'release-card-*'
      AND json_extract(response,'$.card.id')=?`).all(row.id)) {
      const match = /^release-card-(0|[1-9]\d*)-(0|[1-9]\d*)-(0|[1-9]\d*)-(T-\d{3,})$/.exec(op.op_id);
      if (!match || match[4] !== row.ticket_id) continue;
      const version = match.slice(1, 4).join('.');
      const receipt = JSON.parse(op.response), { card, ticket } = receipt;
      if (receipt.ok === true && Array.isArray(receipt.warnings) && !receipt.warnings.includes('已有原放出卡，没有重发') &&
          card?.kind === 'release' && card.ticket === row.ticket_id && card.project === row.project_id &&
          card.rev === 1 && card.state === 'pending' && Date.parse(card.issuedAt) === row.issued_ms &&
          ticket?.id === row.ticket_id && ticket.reach?.prod?.state === 'on' && ticket.reach.prod.version === version) {
        versions.add(version);
      }
    }
    // Never infer from the current ticket or pick between conflicting evidence.
    return versions.size === 1 ? [...versions][0] : undefined;
  }
  function versionedOriginal(ticketId, log) {
    const rows = db.prepare("SELECT * FROM nweb_collab_card WHERE ticket_id=? AND kind='release' ORDER BY num DESC").all(ticketId)
      .map(row => ({ row, body: JSON.parse(row.body) }));
    const exact = rows.find(({body}) => body.releaseLog?.version === log.version);
    if (exact) {
      if (stringify(exact.body.releaseLog) !== stringify(log)) throw badField('releaseLog', '同版放出卡须使用同一份清单');
      return exact.row;
    }
    const legacy = rows.filter(({body}) => !body.releaseLog)
      .map(({row,body}) => ({ row, version: legacyReleaseVersion(row, body) }));
    const same = legacy.find(({version}) => version === log.version);
    if (same) throw new AppError(409, 'release_log_required', '本版已有原放出卡，请先静默补齐整版说明', undefined, { card: same.row.id });
    // An unverified version blocks only if the card could still be this release's original.
    // Only a still-pending card can be this release's unanswered original. A held card was sent back by the Owner
    // (replaced below); an answered or withdrawn one is settled history that is never touched again.
    const unknown = legacy.find(({row,version}) => !version && row.state === 'pending');
    if (unknown) throw new AppError(409, 'release_version_unverified', '旧放出卡的版本待核，未发新卡', undefined, { card: unknown.row.id });
    // T-196: a held card was sent back by the Owner and waits for the reworked version; the new card replaces it
    // (see the replacement step in card()). A pending card he has not answered still blocks.
    if (rows.some(({row}) => row.state === 'pending')) {
      throw new AppError(409, 'release_previous_open', '上一版放出卡尚未答复，保留原卡');
    }
    return null;
  }
  function replayVersionedRelease(b) {
    // A cached response can predate the version check or a silent correction.
    const row = versionedOriginal(b.ticket, versionLog(b.releaseLog, b.ticket, false));
    if (!row) throw new AppError(409, 'release_replay_mismatch', '原投递回执与本版放出卡不符，请核对');
    return service.cardView(row);
  }
  function cardBody(b, kind) {
    const todo = text(b.todo, 'todo', 200, true), ifNot = text(b.ifNot, 'ifNot', 200, true);
    const see = look(b.see ?? {}, 'see', channels());
    // JSON imports retain image IDs as external references; never invent file rows.
    // Live PM writes still require a real uploaded file.
    for (const f of see.images) if (!db.prepare('SELECT 1 FROM nweb_collab_file WHERE id=?').get(f.fileId)
      && !(store.silent === true && /^cf_[a-f0-9]{32}$/.test(f.fileId))) throw badField('see.images');
    const trial = object(b.try, 'try');
    // Exported app-107 cards normalize the mutually-exclusive form as
    // `steps: []` plus a non-empty `none` string. Keep that representation
    // import-compatible while rejecting the same ambiguous shape on live PM
    // writes.
    const importEmptySteps = store.silent === true && Array.isArray(trial.steps) && trial.steps.length === 0 && Object.hasOwn(trial, 'none');
    const hasSteps = Object.hasOwn(trial, 'steps') && !importEmptySteps;
    const hasNone = Object.hasOwn(trial, 'none');
    if (hasSteps === hasNone) throw badField('try', 'steps 和 none 必须二选一');
    const steps = trySteps(trial.steps, 'try.steps', true);
    const none = text(trial.none, 'try.none');
    if (hasSteps && !steps.length) throw badField('try.steps', '至少需要一个步骤');
    if (hasNone && !none?.trim()) throw badField('try.none', '说明不能为空');
    const reply = structuredClone(b.reply ?? { mode: workflowV1.cardKinds.find(k => k.key === kind).mode });
    object(reply, 'reply');
    oneOf(reply.mode, ['pass', 'yesno', 'choice', 'approve', 'done', 'close', 'upload', 'brand'], 'reply.mode');
    if (reply.mode === 'brand') reply.ticket = text(reply.ticket, 'reply.ticket', 32, true);   // T-371: the ticket whose brand table this card hands over
    if (reply.mode === 'upload') {
      reply.accept = array(reply.accept ?? [], 'reply.accept', 8).map((v, i) => {
        if (typeof v !== 'string' || !/^\.[A-Za-z0-9]{1,10}$/.test(v)) throw badField(`reply.accept[${i}]`, '形如 .p8');
        return v.toLowerCase();
      });
      reply.max = reply.max ?? 1;
      if (!Number.isInteger(reply.max) || reply.max < 1 || reply.max > 10) throw badField('reply.max', '1–10');
      reply.secret = oneOf(reply.secret ?? false, [true, false], 'reply.secret');
      reply.label = text(reply.label, 'reply.label', 200);
    }
    // T-136: an item / option may carry one uploaded picture (file id); cards without it are unchanged.
    const itemImage = (v, field) => {
      if (v == null) return {};
      const fileId = text(v, field, 80, true);
      if (!db.prepare('SELECT 1 FROM nweb_collab_file WHERE id=?').get(fileId) && !(store.silent === true && /^cf_[a-f0-9]{32}$/.test(fileId))) throw badField(field);
      return { image: fileId };
    };
    if (reply.mode === 'yesno') {
      reply.items = array(reply.items, 'reply.items', 8).map((item, i) => ({ key: text(item.key ?? String(i + 1), `reply.items[${i}].key`, 32, true),
        q: text(item.q, `reply.items[${i}].q`, 200, true), rec: oneOf(item.rec ?? null, [null, true, false], 'rec'), ...itemImage(item.image, `reply.items[${i}].image`) }));
      if (!reply.items.length || new Set(reply.items.map(i => i.key)).size !== reply.items.length) throw badField('reply.items');
    }
    if (reply.mode === 'choice') {
      reply.options = array(reply.options, 'reply.options', 6).map((o, i) => ({ key: text(o.key, `reply.options[${i}].key`, 32, true), title: text(o.title, `reply.options[${i}].title`, 200, true), sub: text(o.sub, 'sub'), rec: oneOf(o.rec ?? false, [true, false], 'rec'), ...itemImage(o.image, `reply.options[${i}].image`) }));
      if (!reply.options.length || new Set(reply.options.map(o => o.key)).size !== reply.options.length || reply.options.filter(o => o.rec).length > 1) throw badField('reply.options');
    }
    const more = array(b.more ?? [], 'more', 6).map((pair, i) => {
      if (!Array.isArray(pair) || pair.length !== 2) throw badField(`more[${i}]`);
      return [text(pair[0], `more[${i}][0]`, 200, true), text(pair[1], `more[${i}][1]`, 2000, true)];
    });
    if (b.after != null) {
      object(b.after, 'after');
      for (const key of Object.keys(b.after)) {
        if (!['ok', 'fix'].includes(key)) throw badField('after');
        object(b.after[key], `after.${key}`);
        if (b.after[key].step != null) text(b.after[key].step, `after.${key}.step`, 64, true);
      }
    }
    const notVerified = text(b.notVerified, 'notVerified', 2000);
    return { todo, ifNot, see, try: { steps, none }, reply, more, after: b.after ?? null,
      ...(notVerified == null ? {} : { notVerified }) };
  }
  function card(id, b, create = false, historical = false) {
    object(b); scanSecrets(b);
    if (b.notice != null && typeof b.notice !== 'boolean') throw badField('notice');
    const r = create ? null : service.row('card', id);
    if (r && r.state !== 'pending' && !(r.kind === 'release' && r.state === 'held')) throw new AppError(409, 'card_not_pending', '卡不在待批状态');
    if (r) revision(r, b, service.cardView(r));
    const ticketId = r?.ticket_id ?? b.ticket;
    const t = service.ticketView(ticketId, { pm: true });
    const kind = oneOf(r?.kind ?? b.kind, workflowV1.cardKinds.map(c => c.key), 'kind');
    if (create && kind === 'close' && !store.silent) closeReady(ticketId);
    const release = kind === 'release' && !store.silent;
    const previous = r ? JSON.parse(r.body) : null;
    const undoKey = `releaseCopyUndo:${id}`;
    const logOnly = release && r && own(b, 'releaseLog') && Object.keys(b).every(k => ['opId', 'ifRev', 'releaseLog'].includes(k));
    // The verified 0.52.0 legacy card has no verified Owner quote. Append the log only,
    // without opening the other release-copy permissions or changing any historical fields.
    const legacy052 = logOnly && id === 'C-237' && ticketId === 'T-196' && r.project_id === 'developer' &&
      r.state === 'held' && r.notify === 'silent' && r.answer == null && /^正式版本 0\.52\.0（提交 715840a4a33d）/.test(previous.see?.report ?? '');
    const log = own(b, 'releaseLog') ? versionLog(b.releaseLog, ticketId) : previous?.releaseLog;
    if (own(b, 'releaseLog')) {
      if (kind !== 'release') throw badField('releaseLog');
      if (release && r && (!logOnly || previous.releaseLog || !Number.isSafeInteger(b.ifRev))) throw badField('releaseLog');
      if (legacy052 && (log.version !== '0.52.0' || log.changes.length !== 1 || log.changes[0].source !== 'unknown')) throw badField('releaseLog');
      if (logOnly) {
        const version = legacyReleaseVersion(r, previous);
        if (!version) throw new AppError(409, 'release_version_unverified', '旧放出卡的版本待核，未补正');
        if (version !== log.version) throw new AppError(409, 'release_version_mismatch', '补正版本与原放出卡不符');
      }
      if (release) {
        // T-417: only live (not withdrawn) cards hold a version; the newest one is the shared list.
        // A later card may append items but must carry every item already on the list, verbatim.
        const prior = db.prepare(`SELECT json_extract(body,'$.releaseLog') AS log FROM nweb_collab_card
          WHERE project_id=? AND kind='release' AND state<>'withdrawn' AND json_extract(body,'$.releaseLog.version')=?
          ORDER BY num DESC LIMIT 1`).get(t.project, log.version);
        if (prior) {
          const have = new Set(log.changes.map(c => stringify(c)));
          if (!JSON.parse(prior.log).changes.every(c => have.has(stringify(c)))) {
            throw badField('releaseLog', '同版放出卡的清单须原样包含该版已有清单的每一条');
          }
        }
      }
    }
    if (release && create) {
      if (t.source !== 'owner') throw new AppError(409, 'release_source', '未核实为本人提出，不发放出卡');
      // Atomically share the original card across manual issue, queue settlement, and retry, even after an answer/withdrawal.
      const original = log
        ? versionedOriginal(ticketId, log)
        : db.prepare("SELECT * FROM nweb_collab_card WHERE ticket_id=? AND kind='release' ORDER BY num DESC LIMIT 1").get(ticketId);
      if (original) return { card: service.cardView(original), ticket: t, version: store.version(), warnings: ['已有原放出卡，没有重发'] };
    }
    const restoring = release && r && b.undoReleaseCopy === true;
    if (historical) {
      // PM-verified legacy merge. Neither the caller nor a mention in copy can choose a source ticket.
      if (!release || id !== 'C-230' || ticketId !== 'T-238' || r.project_id !== 'developer' ||
          t.project !== 'developer' || r.state !== 'held' || r.notify !== 'silent' || r.answer != null || own(b, 'notice'))
        throw new AppError(409, 'historical_copy_mismatch', '原卡与已核实的合并记录不一致');
      if (!restoring && store.getState(undoKey)) throw new AppError(409, 'historical_copy_revised', '已有修正，不能覆盖回退点');
      if (!restoring && (!/\bT-229\b/.test(r.body) || !db.prepare(`SELECT 1 FROM nweb_collab_inbox i
        JOIN nweb_collab_line l ON l.inbox_seq=i.seq AND l.who='owner' AND l.recalled_ms IS NULL
        JOIN json_each(i.result,'$.tickets') dest ON dest.value='T-229'
        JOIN nweb_collab_ticket src ON src.id=dest.value AND src.project_id=?
        WHERE i.seq=462 AND i.kind='say' AND i.state='done' AND length(trim(l.text))>0`).get(t.project)))
        throw new AppError(409, 'release_source', '合并卡没有可核实的本人收件去处');
    } else if (['done', 'dropped'].includes(t.state)) throw transitionError();
    let content;
    if (logOnly) {
      if (t.source !== 'owner' && !legacy052) throw new AppError(409, 'release_source', '先核实为本人提出');
      if (store.getState(undoKey)) throw new AppError(409, 'release_copy_revised', '已有修正，不能覆盖回退点');
      content = { ...previous, releaseLog: log };
      store.setState(undoKey, { rev: r.rev + 1, body: previous });
    } else if (release && r) {
      if (own(b, 'undoReleaseCopy') && !restoring) throw badField('undoReleaseCopy');
      if (!Number.isSafeInteger(b.ifRev)) throw badField('ifRev', '请先读回原卡版本');
      const undo = restoring;
      if (Object.keys(b).some(k => !['opId', 'ifRev', ...(undo ? ['undoReleaseCopy'] : ['notice', ...RELEASE_COPY])].includes(k))) throw badField('releaseCopy');
      if (undo) {
        const prior = store.getState(undoKey);
        if (!prior || prior.rev !== r.rev || Boolean(prior.historical) !== historical) throw new AppError(409, 'release_copy_no_undo', '这版没有可回退的修正');
        content = prior.body;
        db.prepare('DELETE FROM nweb_collab_state WHERE key=?').run(undoKey);
      } else {
        if (!historical && t.source !== 'owner') throw new AppError(409, 'release_source', '先核实为本人提出');
        const trial = previous.try?.steps?.length ? { steps: previous.try.steps } : { none: previous.try?.none };
        content = cardBody({ ...previous, try: trial, ...b }, kind);
        store.setState(undoKey, { rev: r.rev + 1, body: previous, ...(historical ? { historical: true } : {}) });
      }
    } else content = cardBody(r ? { ...previous, ...b } : b, kind);
    if (log && !restoring && !logOnly) content.releaseLog = log;
    // T-378: the card carries the Owner's latest words (first 40 characters, the day, how many times he changed his mind).
    // A ticket without his words (a team self-check) carries nothing; a revision keeps what the card was issued with.
    if (create && !store.silent && t.said?.length) content.ownerSaid = ownerSaidOf(ticketId, t.said);
    else if (previous?.ownerSaid && !content.ownerSaid) content.ownerSaid = previous.ownerSaid;
    if (release && !restoring && !logOnly) {
      text(content.see.text, 'see.text', 2000, true);
      text(content.notVerified, 'notVerified', 2000, true);
      if (content.see.report) throw badField('see.report', '内部回执请放在细节');
      if (content.see.images.length !== 1 || !db.prepare(`SELECT 1 FROM nweb_collab_file
        WHERE id=? AND secret=0 AND card_id IS NULL AND (ticket_id IS NULL OR ticket_id=?)
        AND type IN ('image/png','image/jpeg','image/webp')`).get(content.see.images[0].fileId, ticketId)) throw badField('see.images', '需要一张同场景前后对照图');
      if (!content.try.steps.length || content.try.steps.some(s => !s.expect?.trim())) throw badField('try.steps', '请填写怎么点、要看什么');
      const extra = content.more.slice(RELEASE_RECEIPT.length);
      if (content.more.length < RELEASE_RECEIPT.length || RELEASE_RECEIPT.some((label, i) => content.more[i][0] !== label)
        || extra.length > 1 || extra.some(([label]) => label !== RELEASE_OPEN)) throw badField('more', '验收回执四栏需齐全（可另加一栏「还没改好的」）');
    }
    // Only steps written in this request are held to the rule; a revision that leaves the steps alone keeps older cards valid.
    if (!restoring && (create || own(b, 'try'))) stepShots(content.try.steps, ticketId, SHOT_KINDS.includes(kind) && !store.silent);
    if (content.after) for (const v of Object.values(content.after)) if (v.step != null && !t.steps.some(s => s.key === v.step)) throw badField('after');
    const warnings = [];
    if (create) {
      const n = store.nextId('C'); id = n.id;
      const notify = oneOf(b.notify ?? 'default', ['default', 'silent'], 'notify');
      db.prepare("INSERT INTO nweb_collab_card(id,num,ticket_id,project_id,kind,body,state,rev,notify,issued_ms,push_handled_ms) VALUES(?,?,?,?,?,?,'pending',1,?,?,?)").run(id, n.num, ticketId, t.project, kind, stringify(content), notify, now(), store.silent || notify === 'silent' ? now() : null);
      const def = workflowV1.cardKinds.find(c => c.key === kind);
      if (b.advance !== false && def.opensStep) {
        if (kind === 'close') shift(ticketId, 'close');
        else if (t.step === def.producerStep) shift(ticketId, def.opensStep, { done: true, artifact: { type: 'card', id, kind } });
        else warnings.push(`当前步是 ${t.step}，不是 ${def.producerStep}；没有自动推进`);
      }
      const moved = service.row('ticket', ticketId).step_key;
      if (moved !== t.step) audit('ticket', ticketId, 'ticket_moved', { from: t.step, to: moved, via: 'card', card: id });
      // A ticket can have only one current "waiting for Owner" card.  Keep
      // older pending cards in history, but withdraw them atomically before
      // the new card becomes visible.  The PM CLI uses this same writer path.
      // Imports use this writer in silent mode to reconstruct the exact
      // historical card set; do not apply the live replacement policy there.
      if (!store.silent) {
        const replaced = db.prepare("SELECT id,kind FROM nweb_collab_card WHERE ticket_id=? AND state IN ('pending','held') AND id<>? ORDER BY issued_ms,id").all(ticketId, id);
        if (replaced.length) {
          const at = now();
          // T-378: the same kind on the same ticket is the same thing said again: only the newest stays, and he is told so.
          const reasonOf = old => old.kind === kind ? '已换成新的一张' : '同一工单已发出新卡，旧卡作废';
          const upd = db.prepare("UPDATE nweb_collab_card SET state='withdrawn',withdrawn_ms=?,withdraw_reason=? WHERE id=?");
          for (const old of replaced) {
            upd.run(at, reasonOf(old), old.id);
            audit('card', old.id, 'card_withdrawn', { reason: reasonOf(old), replacedBy: id });
          }
        }
      }
    } else update('card', id, { body: stringify(content), rev: r.rev + 1,
      ...(b.notice === true && !store.silent && r.notify !== 'silent' ? { push_handled_ms: null } : {}) });
    // Release copy edits do not make the ticket look newly active. The card still refreshes via its delta.
    if (!release || create) db.prepare('UPDATE nweb_collab_ticket SET rev=rev+1,updated_ms=? WHERE id=?').run(now(), ticketId);
    const version = changed('cards', id, create ? 'card_issued' : 'card_revised', { rev: create ? 1 : r.rev + 1,
      ...(historical ? { hostTicket: ticketId, sourceTicket: 'T-229', sourceInbox: 462, undo: restoring } : {}) });
    if ((create || b.notice === true) && !store.silent && (r?.notify ?? b.notify) !== 'silent') {
      const card = { id, ticket: ticketId, kind, title: t.title, todo: content.todo, ts: now() };
      store.afterCommit(() => cardPush?.(card, b.notice === true));
    }
    return { card: service.cardView(service.row('card', id)), ticket: service.ticketView(ticketId, { pm: true }), version, warnings };
  }
  function withdraw(id, b) {
    object(b); scanSecrets(b);
    const r = service.row('card', id);
    if (!['pending', 'held'].includes(r.state)) throw new AppError(409, 'card_not_pending', '卡不在待批状态');
    const reason = text(b.reason, 'reason', 2000, true);
    update('card', id, { state: 'withdrawn', withdrawn_ms: now(), withdraw_reason: reason });
    db.prepare('UPDATE nweb_collab_ticket SET rev=rev+1,updated_ms=? WHERE id=?').run(now(), r.ticket_id);
    return { card: service.cardView(service.row('card', id)), ticket: service.ticketView(r.ticket_id, { pm: true }), version: changed('cards', id, 'card_withdrawn', { reason }), warnings: [] };
  }
  function message(b) {
    object(b); scanSecrets(b);
    if (b.notice != null && typeof b.notice !== 'boolean') throw badField('notice');
    const kind = oneOf(b.kind, workflowV1.messageKinds.map(k => k.key), 'kind');
    const body = text(b.text, 'text', 2000, true);
    const t = b.ticket ? service.ticketView(b.ticket, { pm: true }) : null;
    const project = t?.project ?? b.project ?? null;
    if (project) service.project(project);
    const n = store.nextId('M');
    db.prepare('INSERT INTO nweb_collab_message(id,num,kind,ticket_id,project_id,text,created_ms) VALUES(?,?,?,?,?,?,?)').run(n.id, n.num, kind, t?.id ?? null, project, body, now());
    const complete = workflowV1.messageKinds.find(k => k.key === kind).completes;
    const warnings = [];
    if (t && complete && b.advance !== false) {
      if (t.step === complete) next(t.id, complete, { artifact: { type: 'message', id: n.id, kind } });
      else warnings.push(`当前步是 ${t.step}，不是 ${complete}；没有自动推进`);
    }
    if (t && service.row('ticket', t.id).step_key !== t.step) audit('ticket', t.id, 'ticket_moved', { from: t.step, to: service.row('ticket', t.id).step_key, via: 'message', message: n.id });
    const version = changed('messages', n.id, 'message_posted');
    if (b.notice === true && !store.silent) store.afterCommit(() => messagePush?.(n.id, body, now()));
    return { message: service.messageView(service.row('message', n.id)), ...(t ? { ticket: service.ticketView(t.id, { pm: true }) } : {}), version, warnings };
  }
  function idea(id, b, create = false) {
    object(b); scanSecrets(b);
    const r = create ? null : service.row('idea', id);
    if (r) revision(r, b, service.getIdea(id));
    const title = text(b.title ?? r?.title, 'title', 80, true);
    const body = text(b.text ?? r?.text, 'text', 2000, true);
    const projectId = own(b, 'project') ? b.project : r?.project_id ?? null;
    if (projectId != null) service.project(projectId);
    const said = own(b, 'said') ? array(b.said, 'said', 20).map((v, i) => text(v, `said[${i}]`, 2000, true)) : r ? JSON.parse(r.said) : [];
    const state = create ? 'open' : own(b, 'state')
      ? oneOf(b.state, ['open', 'talking', 'dropped'], 'state')
      : r.state === 'raw' ? 'open' : r.state;
    if (create) {
      const n = store.nextId('I'); id = n.id;
      db.prepare("INSERT INTO nweb_collab_idea(id,num,project_id,title,text,said,state,created_by,rev,created_ms,updated_ms) VALUES(?,?,?,?,?,?,?,'pm',1,?,?)")
        .run(id, n.num, projectId, title, body, stringify(said), state, now(), now());
    } else update('idea', id, { project_id: projectId, title, text: body, said: stringify(said), state, rev: r.rev + 1, updated_ms: now() });
    return { idea: service.getIdea(id), version: changed('ideas', id, create ? 'idea_created' : 'idea_changed'), warnings: [] };
  }
  function convert(id, b) {
    object(b); scanSecrets(b);
    const i = service.getIdea(id);
    if (['converted', 'dropped'].includes(i.state)) throw transitionError();
    const requests = array(b.tickets, 'tickets', 20);
    if (!requests.length) throw badField('tickets');
    const tickets = requests.map(t => ticket(null, { ...t, fromIdea: id, said: t.said ?? i.said }, true).ticket);
    const row = service.row('idea', id);
    update('idea', id, { state: 'converted', rev: row.rev + 1, updated_ms: now() });
    return { idea: service.getIdea(id), tickets, version: changed('ideas', id, 'idea_converted'), warnings: [] };
  }
  function reach(id, channel, b) {
    object(b); scanSecrets(b);
    oneOf(channel, channels(), 'channel');
    const r = service.row('ticket', id), value = JSON.parse(r.reach);
    const state = oneOf(b.state, ['on', 'partial', 'off'], 'state');
    if (state === 'off') delete value[channel];
    else {
      const lock = text(b.lock, 'lock', 2000, state === 'partial');
      value[channel] = { state, version: text(b.version, 'version', 80), at: iso(now()), look: b.look == null ? null : look(b.look, 'look', channels()), howto: trySteps(b.howto, 'howto'), lock };
    }
    update('ticket', id, { reach: stringify(value), rev: r.rev + 1, updated_ms: now() });
    return { ticket: service.ticketView(id, { pm: true }), version: changed('tickets', id, 'reach_changed'), warnings: [] };
  }
  function laneTime(b, key, old) {
    if (!own(b, key)) return old ?? null;
    if (b[key] === null) return null;
    if (typeof b[key] !== 'string' || !Number.isFinite(Date.parse(b[key]))) throw badField(key);
    return iso(Date.parse(b[key]));
  }
  function lane(id, laneId, b, remove = false) {
    if (!/^L[1-9]\d{0,5}$/.test(laneId)) throw badField('laneId');
    object(b); scanSecrets(b);
    const r = service.row('ticket', id);
    const all = JSON.parse(r.lanes);
    const old = all.find(l => l.id === laneId);
    const rows = all.filter(l => l.id !== laneId);
    let heartbeatOnly = false;
    if (!remove) {
      if (own(b, 'queueAhead') && b.queueAhead !== null && !(Number.isInteger(b.queueAhead) && b.queueAhead >= 0 && b.queueAhead <= 999)) throw badField('queueAhead');
      if (own(b, 'synced') && b.synced !== true) throw badField('synced');
      if (own(b, 'pause') && b.pause !== null) oneOf(b.pause, ['manual', 'quota'], 'pause');
      const next = { id: laneId, kind: oneOf(b.kind, ['hermes', 'claude', 'ops', 'other'], 'kind'), ref: text(b.ref, 'ref', 200),
        title: text(b.title, 'title', 80, true), assignee: text(b.assignee, 'assignee', 200), state: oneOf(b.state, ['todo', 'doing', 'review', 'done', 'blocked', 'dropped'], 'state'),
        model: own(b, 'model') ? text(b.model, 'model', 200) : old?.model ?? null,
        run: own(b, 'run') ? text(b.run, 'run', 40) : old?.run ?? null,
        servedModel: own(b, 'servedModel') ? text(b.servedModel, 'servedModel', 200) : old?.servedModel ?? null,
        servedRun: own(b, 'servedRun') ? text(b.servedRun, 'servedRun', 40) : old?.servedRun ?? null,
        servedAt: laneTime(b, 'servedAt', old?.servedAt),
        note: text(b.note, 'note'), deliverable: text(b.deliverable, 'deliverable', 200), updatedAt: iso(now()),
        syncedAt: b.synced ? iso(now()) : old?.syncedAt ?? null,
        startedAt: laneTime(b, 'startedAt', old?.startedAt), heartbeatAt: laneTime(b, 'heartbeatAt', old?.heartbeatAt),
        queueAhead: own(b, 'queueAhead') ? b.queueAhead : old?.queueAhead ?? null,
        pause: own(b, 'pause') ? b.pause : old?.pause ?? null, resumeAt: own(b, 'resumeAt') ? (b.resumeAt === null ? null : laneTime(b, 'resumeAt')) : old?.resumeAt ?? null,
        phase: own(b, 'phase') ? (b.phase === null ? null : oneOf(b.phase, ['plan', 'build', 'review', 'merge', 'canary', 'release', 'other'], 'phase')) : old?.phase ?? null };
      const same = k => (next[k] ?? null) === (old?.[k] ?? null);
      const substantive = ['kind', 'title', 'assignee', 'state', 'note', 'phase', 'pause'].some(k => !same(k));
      if (old && old.ref !== next.ref) db.prepare('DELETE FROM nweb_collab_state WHERE key=?').run(activityKey(id, laneId));   // the number now belongs to another card
      next.changedAt = !old ? iso(now()) : substantive ? iso(now()) : old.changedAt ?? old.updatedAt;
      heartbeatOnly = Boolean(old) && !substantive && same('ref') && same('deliverable') && ['model', 'run', 'servedModel', 'servedRun'].every(same);
      rows.push(next);
    }
    if (rows.length > 20) throw badField('lanes', '最多20条');
    update('ticket', id, { lanes: stringify(rows), rev: r.rev + 1, ...(heartbeatOnly ? {} : { updated_ms: now() }) });
    let act = 'lane_changed', detail;
    if (remove) {
      act = 'lane_removed';
      detail = { laneId, ref: old?.ref ?? null, title: old?.title ?? null };
      db.prepare('DELETE FROM nweb_collab_state WHERE key=?').run(activityKey(id, laneId));
    } else if (heartbeatOnly) act = null;
    else {
      const l = rows.find(x => x.id === laneId);
      detail = { laneId, ref: l.ref, title: l.title, assignee: l.assignee, state: l.state, prevState: old?.state ?? null, phase: l.phase, note: l.note };
    }
    return { ticket: service.ticketView(id, { pm: true }), version: changed('tickets', id, 'ticket_changed', detail, act), warnings: [] };
  }
  // Latest comments / status events of the Hermes card behind a lane (T-096). Written by the sync as the full latest list; items that look like
  // secrets are dropped (not refused), at most 30 items and 14 days are kept. No audit row, no ticket rev change.
  const activityKey = (id, laneId) => `laneact:${id}:${laneId}`;
  function laneActivity(id, laneId, b) {
    if (!/^L[1-9]\d{0,5}$/.test(laneId)) throw badField('laneId');
    object(b);
    const r = service.row('ticket', id);
    if (!JSON.parse(r.lanes).some(l => l.id === laneId)) throw badField('laneId', '这张工单没有这条线');
    const floor = now() - LANE_ACTIVITY_DAYS * 86400_000;
    const items = array(b.items, 'items', 200).map((x, i) => {
      object(x, `items[${i}]`);
      const at = Date.parse(x.at);
      if (!Number.isFinite(at)) throw badField(`items[${i}].at`);
      return { at: iso(at), kind: oneOf(x.kind, ['comment', 'status'], `items[${i}].kind`), who: text(x.who, `items[${i}].who`, 40), text: text(x.text, `items[${i}].text`, 2000, true) };
    }).filter(x => Date.parse(x.at) >= floor && clean(x))
      .map(x => ({ ...x, text: [...x.text].length > 500 ? [...x.text].slice(0, 500).join('') + '…' : x.text }))
      .sort((a, c) => c.at.localeCompare(a.at)).slice(0, LANE_ACTIVITY_MAX);
    const key = activityKey(id, laneId);
    const same = stringify(store.getState(key) ?? []) === stringify(items);
    if (!same) store.setState(key, items);
    return { items: items.length, version: same ? store.version() : changed('tickets', id, 'ticket_changed', null, null), warnings: [] };
  }
  function channel(key, b) {
    object(b); scanSecrets(b);
    const list = service.channels();
    const c = list.find(c => c.key === key);
    if (!c) throw badField('channel');
    for (const k of ['name', 'what', 'note', 'empty']) if (own(b, k)) c[k] = text(b[k], k, k === 'name' ? 80 : 2000, k === 'name');
    if (own(b, 'base')) {
      if (b.base != null) look({ link: { url: b.base } }, 'base', channels());
      c.base = b.base;
    }
    if (own(b, 'addr')) c.addr = array(b.addr, 'addr', 20).map(a => text(a, 'addr', 200, true));
    store.setState('channels', list);
    return { channel: c, version: changed('projects', key, 'project_changed'), warnings: [] };
  }
  function retract(id) {
    service.row('message', id);
    update('message', id, { retracted_ms: now() });
    return { version: changed('messages', id, 'message_retracted'), warnings: [] };
  }
  // T-482: "waiting on the Owner" must come from a pending card. A live ticket marked owner-wait with no pending card is
  // put back to PM (system action) and the PM inbox gets one reminder. graceMs lets a PM set the wait first and issue the card right after.
  function reconcileOwnerWaits({ graceMs = 300_000 } = {}) {
    const out = [];
    for (const r of db.prepare("SELECT id,waiting,rev FROM nweb_collab_ticket WHERE state IN ('queue','run') AND waiting IS NOT NULL").all()) {
      const w = JSON.parse(r.waiting);
      if (w?.who !== 'owner') continue;
      if (now() - (Date.parse(w.since) || 0) < graceMs) continue;
      if (db.prepare("SELECT 1 FROM nweb_collab_card WHERE ticket_id=? AND state='pending' LIMIT 1").get(r.id)) continue;
      store.tx(() => {
        const note = '原先标了要产品负责人回，但没有待他处理的卡，已自动转回 PM 名下';
        update('ticket', r.id, { waiting: stringify({ who: 'pm', note, since: iso(now()) }), rev: r.rev + 1, updated_ms: now() });
        changed('tickets', r.id, 'ticket_changed', { fields: [], waitingOn: { who: 'pm', note }, auto: 'owner_wait_without_card' }, 'owner_wait_reverted', 'system');
        store.enqueue({ kind: 'say', dedupe: `owner_wait_reverted:${r.id}:${w.since}`, ctx: { kind: 'ticket', id: r.id },
          payload: { say: { msgUid: null, convUid: null, input: 'system', intent: 'owner_wait_reverted', replyTo: null, source: 'system', userAuthorized: false,
            text: `系统提醒：${r.id} 标了要产品负责人回，但没有待他处理的卡，已自动转回 PM 名下。要他回的事请发卡；不需要他回就按原计划往下做。`, files: [], voice: null } } });
      });
      out.push(r.id);
    }
    return out;
  }
  return { similarOpen, reconcileOwnerWaits, project, ticket, step, replaceSteps, card, replayVersionedRelease, withdraw, message, idea, convert, reach, lane, laneActivity, channel, retract, update, saveSteps, audit, changed, shift, trySteps };
}
