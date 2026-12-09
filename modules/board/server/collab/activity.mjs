import { AppError } from '../../../../server/errors.mjs';
import { badField, missing, iso } from './views.mjs';

// PM activity on one inbox item (产品决定): "PM is working" (typing dots, expires unless renewed), progress sentences and
// the steps it ran (label + full command + output). Never a chat message: no push, no unread. Kept per inbox seq in
// nweb_collab_state ("act:<seq>") so a reload can show the folded history; swept after KEEP_DAYS.
// The command / output text is shown verbatim (Owner: no masking) but only to the signed-in Owner, never in a push.
const KEEP_DAYS = 14;
const TTL_DEFAULT = 90, TTL_MAX = 180;
const MAX_PROGRESS = 100, MAX_STEPS = 200;
const LIMITS = { text: 1000, label: 160, tool: 64, command: 20000, output: 20000, error: 400 };
const STATES = ['running', 'answered', 'completed', 'failed'];

const cut = (v, n) => {
  const a = [...v];
  return a.length > n ? { s: a.slice(0, n).join(''), cut: true } : { s: v, cut: false };
};

export function createActivity({ store, hub, ownerId, convOf, now = Date.now }) {
  const { db } = store;
  const typing = new Map();   // seq -> { until, convUid, timer, fromInbox }
  const key = seq => `act:${seq}`;
  const seqOf = v => {
    if (!/^\d+$/.test(String(v ?? '')) || !Number.isSafeInteger(Number(v)) || Number(v) < 1) throw badField('seq');
    return Number(v);
  };
  const str = (v, name, max, required = false) => {
    if (v == null || v === '') {
      if (required) throw badField(name, '不能为空');
      return null;
    }
    if (typeof v !== 'string') throw badField(name);
    return cut(v, max);
  };
  function inboxRow(seq) {
    const r = db.prepare('SELECT seq,kind,ctx,payload FROM nweb_collab_inbox WHERE seq=?').get(seq);
    if (!r) throw missing();
    return r;
  }
  function load(seq) { return store.getState(key(seq)); }
  function create(seq) {
    const r = inboxRow(seq);
    const ctx = JSON.parse(r.ctx), payload = JSON.parse(r.payload);
    const say = payload.say ?? (payload.of ? JSON.parse(db.prepare('SELECT payload FROM nweb_collab_inbox WHERE seq=?').get(payload.of)?.payload ?? '{}').say : null);
    return { seq, kind: r.kind, convUid: say?.convUid ?? convOf(ctx), msgUid: say?.msgUid ?? null, state: 'running',
      startedMs: now(), endedMs: null, replyMsgUid: null, progress: [], steps: [] };
  }
  function get(seq, make) {
    const n = seqOf(seq);
    const a = load(n);
    if (a) return a;
    if (!make) throw missing();
    return create(n);
  }
  const save = a => store.setState(key(a.seq), a);
  const typingView = seq => {
    const t = typing.get(seq);
    return t && t.until > now() ? iso(t.until) : null;
  };
  const stepSummary = s => ({ id: s.id, at: s.at, label: s.label, tool: s.tool, state: s.state, error: s.error, durationMs: s.durationMs });
  const summary = a => ({ seq: a.seq, kind: a.kind, convUid: a.convUid, msgUid: a.msgUid, state: a.state, startedAt: iso(a.startedMs),
    endedAt: iso(a.endedMs), replyMsgUid: a.replyMsgUid, typing: typingView(a.seq), progress: a.progress, steps: a.steps.map(stepSummary) });
  const full = a => ({ ...summary(a), steps: a.steps });
  function publish(a, change, extra = {}) {
    const event = { seq: a.seq, convUid: a.convUid, msgUid: a.msgUid, state: a.state, typing: typingView(a.seq), now: iso(now()), change, ...extra };
    store.afterCommit(() => hub?.publish([ownerId], 'collab.activity', event, { durable: false }));
  }
  function stopTyping(seq) {
    const t = typing.get(seq);
    if (!t) return false;
    clearTimeout(t.timer);
    typing.delete(seq);
    return true;
  }

  // POST /typing {seq, on, ttlSec}: on = renew for ttl seconds (default 90); off = clear now. Ignored once the PM has answered.
  function setTyping(body, fromInbox = false) {
    const seq = seqOf(body.seq);
    if (typeof body.on !== 'boolean') throw badField('on');
    let ttl = TTL_DEFAULT;
    if (body.ttlSec != null) {
      if (!Number.isInteger(body.ttlSec) || body.ttlSec < 5 || body.ttlSec > TTL_MAX) throw badField('ttlSec', `须为 5–${TTL_MAX}`);
      ttl = body.ttlSec;
    }
    return store.tx(() => {
      if (!body.on) {
        const cur = load(seq);
        if (!cur) { inboxRow(seq); return { activity: null }; }
        if (stopTyping(seq)) publish(cur, 'typing');
        return { activity: summary(cur) };
      }
      const a = get(seq, true);
      if (a.state === 'answered') return { activity: summary(a), ignored: 'answered' };
      if (a.state !== 'running') { a.state = 'running'; a.endedMs = null; }
      save(a);
      stopTyping(seq);
      const until = now() + ttl * 1000;
      const timer = setTimeout(() => {
        if (typing.get(seq)?.until !== until) return;
        typing.delete(seq);
        const cur = load(seq);
        if (cur) hub?.publish([ownerId], 'collab.activity', { seq, convUid: cur.convUid, msgUid: cur.msgUid, state: cur.state, typing: null, change: 'expired' }, { durable: false });
      }, ttl * 1000 + 50);
      timer.unref?.();
      typing.set(seq, { until, convUid: a.convUid, timer, fromInbox });
      publish(a, 'typing');
      return { activity: summary(a) };
    });
  }
  // Start on committed intake, before the PM polls. Show the same indicator
  // once per conversation and let the processing hook take over its lifetime.
  function startOnEnqueue({ seq, say }) {
    if (!say?.msgUid || !say.convUid || say.source === 'system' || load(seq)) return;
    const text = (say.text ?? '').trim();
    if (say.input === 'text' && !say.files?.length && !say.voice && text.startsWith('/') && text.length > 1) return;
    for (const t of typing.values()) if (t.convUid === say.convUid && t.until > now()) return;
    setTyping({ seq, on: true }, true);
  }
  function clearInboxTyping(seq) {
    if (typing.get(seq)?.fromInbox) setTyping({ seq, on: false });
  }
  function addProgress(body) {
    const t = str(body.text, 'text', LIMITS.text, true);
    if (!t.s.trim()) throw badField('text', '不能为空');
    const a = get(body.seq, true);
    if (a.progress.length >= MAX_PROGRESS) throw new AppError(409, 'too_many', '进度句太多了');
    const item = { at: iso(now()), text: t.s };
    a.progress.push(item);
    save(a);
    publish(a, 'progress', { progress: item });
    return { activity: summary(a) };
  }
  // POST /steps {seq, step}: upsert by step.id (started -> done carries the output). Text is verbatim, only length-capped.
  function addStep(body) {
    const s = body.step;
    if (!s || typeof s !== 'object' || Array.isArray(s)) throw badField('step');
    const id = s.id == null ? null : String(s.id);
    if (id != null && !/^[A-Za-z0-9_.:-]{1,80}$/.test(id)) throw badField('step.id');
    if (s.state != null && !['running', 'done', 'error'].includes(s.state)) throw badField('step.state');
    if (s.durationMs != null && (!Number.isFinite(s.durationMs) || s.durationMs < 0)) throw badField('step.durationMs');
    const label = str(s.label, 'step.label', LIMITS.label);
    const tool = str(s.tool, 'step.tool', LIMITS.tool);
    const command = str(s.command, 'step.command', LIMITS.command);
    const output = str(s.output, 'step.output', LIMITS.output);
    const error = str(s.error, 'step.error', LIMITS.error);
    const a = get(body.seq, true);
    let step = id != null ? a.steps.find(x => x.id === id) : null;
    if (!step) {
      if (a.steps.length >= MAX_STEPS) throw new AppError(409, 'too_many', '步骤太多了');
      step = { id: id ?? `s${a.steps.length + 1}`, at: iso(now()), label: null, tool: null, command: null, output: null, outputCut: false, error: null, durationMs: null, state: 'running' };
      a.steps.push(step);
    }
    if (label) step.label = label.s;
    if (tool) step.tool = tool.s;
    if (command) step.command = command.s;
    if (output) { step.output = output.s; step.outputCut = output.cut; }
    if (error) step.error = error.s;
    if (s.durationMs != null) step.durationMs = Math.round(s.durationMs);
    if (s.state) step.state = s.state;
    if (!step.label) step.label = step.tool ?? '';
    save(a);
    publish(a, 'step', { step: stepSummary(step) });
    return { activity: summary(a), step: { id: step.id } };
  }
  function end(body) {
    if (!['completed', 'failed'].includes(body.state)) throw badField('state');
    const a = get(body.seq, true);
    stopTyping(a.seq);
    if (a.state !== 'answered' || body.state === 'completed') {
      if (a.state !== 'answered') a.state = body.state;
      a.endedMs = now();
    }
    save(a);
    publish(a, 'end');
    return { activity: summary(a) };
  }
  // The PM's reply went out (POST /say): dots off for that conversation; with replyTo the item is answered.
  function answered({ seq = null, convUid, msgUid }) {
    for (const [s, t] of [...typing]) {
      if (s !== seq && t.convUid !== convUid) continue;
      stopTyping(s);
      const a = load(s);
      if (a && s !== seq) publish(a, 'typing');
    }
    if (seq == null) return;
    const a = load(seq);
    if (!a) return;
    a.state = 'answered';
    a.replyMsgUid = msgUid;
    a.endedMs = a.endedMs ?? now();
    save(a);
    publish(a, 'answered');
  }
  function forConv(q = {}) {
    const conv = q.conv;
    if (typeof conv !== 'string' || !conv || conv.length > 64) throw badField('conv');
    const limit = q.limit == null ? 20 : Number(q.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw badField('limit');
    const rows = db.prepare("SELECT value FROM nweb_collab_state WHERE key LIKE 'act:%' AND json_extract(value,'$.convUid')=? ORDER BY json_extract(value,'$.startedMs') DESC LIMIT ?").all(conv, limit);
    return { runs: rows.map(r => summary(JSON.parse(r.value))).reverse(), serverTime: iso(now()) };
  }
  const detail = seq => ({ activity: full(get(seq, false)) });
  function sweep() {
    db.prepare("DELETE FROM nweb_collab_state WHERE key LIKE 'act:%' AND json_extract(value,'$.startedMs')<?").run(now() - KEEP_DAYS * 86400_000);
  }
  function stop() { for (const t of typing.values()) clearTimeout(t.timer); typing.clear(); }
  // Only a live typing lease is evidence that a reply is on its way. Stop showing it once the
  // associated ticket has reached development; an inbox receipt by itself promises no reply.
  function typingBeforeBuild(conv) {
    for (const [seq, t] of typing) {
      // The board's own receipt indicator (T-231) is not a PM lease; the watch keeps its rule.
      if (t.convUid !== conv || t.until <= now() || t.fromInbox) continue;
      const r = inboxRow(seq), ctx = JSON.parse(r.ctx);
      if (r.state === 'done' || ctx.conv) continue;
      const id = ctx.kind === 'card' ? db.prepare('SELECT ticket_id FROM nweb_collab_card WHERE id=?').get(ctx.id)?.ticket_id : ctx.kind === 'ticket' ? ctx.id : null;
      const building = db.prepare(`SELECT 1 FROM nweb_collab_ticket t
        JOIN nweb_collab_step cur ON cur.ticket_id=t.id AND cur.key=t.step_key
        JOIN nweb_collab_step b ON b.ticket_id=t.id AND b.key='build'
        WHERE cur.pos >= b.pos AND (t.id=? OR t.id IN (SELECT e.obj_id FROM nweb_collab_event e,json_each(e.detail,'$.seqs') j WHERE e.obj_kind='ticket' AND e.action='from_inbox' AND j.value=?)) LIMIT 1`).get(id ?? null,seq);
      if (!building) return true;
    }
    return false;
  }
  return { typingBeforeBuild, setTyping, startOnEnqueue, clearInboxTyping, addProgress, addStep, end, answered, forConv, detail, sweep, stop, STATES };
}
