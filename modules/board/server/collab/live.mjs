import { AppError } from '../../../../server/errors.mjs';
import { redactLine } from '../work/redact.mjs';

// T-088: the Owner's 「看板进度」 Live Activity on iPhone (and in the Apple Watch Smart Stack).
//
// Apple (ActivityKit push notifications): topic `<bundle>.push-type.liveactivity`,
// push type `liveactivity`; priority 5 does not count toward the hourly budget,
// 10 does; content-state is decoded with the default JSON strategy (so plain
// numbers and strings only). Remote start requires a visible alert, so it is
// reserved for new pending work when there is no live activity to update.
export const LIVE_ATTRIBUTES_TYPE = 'BoardActivityAttributes';
export const LIVE_PROGRESS_MS = 60_000;
export const LIVE_RENEW_AFTER_MS = 8 * 3600_000;   // don't restart while the old activity can still be active
export const LIVE_SWEEP_MS = 10 * 60_000;
const TOKEN_RE = /^(?:[0-9a-fA-F]{2}){8,256}$/;
const ACTIVITY_RE = /^[A-Za-z0-9-]{1,64}$/;

export function createLive({ store, service, push, config, ownerId, now = Date.now, log = () => {} }) {
  const { db } = store;
  const topics = () => config.apns?.topics ?? [];
  let timer = null;
  let last = null;
  let sentAt = -Infinity;
  let startSentAt = -Infinity;
  const newTokens = new Set();
  const bad = (field) => new AppError(400, 'bad_field', '字段不合规', undefined, { field });

  // Same scope as views.counts(): non-dropped tickets in non-archived projects.
  const pendingCards = () => db.prepare(`SELECT c.id,t.title FROM nweb_collab_card c
    JOIN nweb_collab_ticket t ON t.id=c.ticket_id JOIN nweb_collab_project p ON p.id=t.project_id
    WHERE c.state='pending' AND t.state!='dropped' AND p.archived_ms IS NULL ORDER BY c.issued_ms DESC,c.num DESC`).all();
  let pending = new Set(pendingCards().map(c => c.id));

  /** What the Live Activity shows: running / waiting-for-you counts and the latest moved ticket. */
  function state() {
    const c = service.counts();
    const t = db.prepare("SELECT id,title,step_key FROM nweb_collab_ticket WHERE state NOT IN ('done','dropped') ORDER BY updated_ms DESC,num DESC LIMIT 1").get();
    const step = t?.step_key ? db.prepare('SELECT name FROM nweb_collab_step WHERE ticket_id=? AND key=?').get(t.id, t.step_key)?.name : null;
    const latest = t ? redactLine(`${t.id} ${step ? `${step}：` : ''}${t.title}`, { max: 80 }) : '';
    const card = t ? db.prepare("SELECT id FROM nweb_collab_card WHERE ticket_id=? AND state='pending'").get(t.id) : null;   // a ticket has at most one pending card
    return { running: c.run, waiting: c.cards, latest, at: Math.floor(now() / 1000), ...(card ? { cardId: card.id } : {}) };
  }

  function register(userId, body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw bad('body');
    const { kind, token, env, topic, activityId } = body;
    if (!['start', 'activity'].includes(kind)) throw bad('kind');
    if (typeof token !== 'string' || !TOKEN_RE.test(token)) throw bad('token');
    if (!['sandbox', 'production'].includes(env)) throw bad('env');
    if (!topics().includes(topic)) throw bad('topic');
    if (activityId != null && (typeof activityId !== 'string' || !ACTIVITY_RE.test(activityId))) throw bad('activityId');
    const t = now();
    const value = token.toLowerCase();
    const alreadyRegistered = kind === 'activity' && db.prepare("SELECT 1 FROM nweb_collab_live WHERE kind='activity' AND user_id=? AND topic=? AND env=? AND token=?").get(Number(userId), topic, env, value);
    const superseded = store.tx(() => {
      // One activity id has one live token: a rotated token replaces the old one and keeps the
      // activity's start time, so the 8-hour renewal still counts from when the activity began.
      let started = t;
      if (kind === 'activity' && activityId) {
        const prev = db.prepare("SELECT min(started_ms) s FROM nweb_collab_live WHERE kind='activity' AND user_id=? AND topic=? AND env=? AND activity_id=?").get(Number(userId), topic, env, activityId);
        if (prev?.s != null) started = prev.s;
        db.prepare("DELETE FROM nweb_collab_live WHERE kind='activity' AND user_id=? AND topic=? AND env=? AND activity_id=? AND token<>?").run(Number(userId), topic, env, activityId, value);
      }
      if (kind === 'start') db.prepare("DELETE FROM nweb_collab_live WHERE kind='start' AND user_id=? AND topic=? AND env=? AND token<>?").run(Number(userId), topic, env, value);
      db.prepare(`INSERT INTO nweb_collab_live (user_id,kind,token,env,topic,activity_id,started_ms,updated_ms) VALUES (?,?,?,?,?,?,?,?)
        ON CONFLICT(kind,token) DO UPDATE SET user_id=excluded.user_id,env=excluded.env,topic=excluded.topic,activity_id=coalesce(excluded.activity_id,activity_id),updated_ms=excluded.updated_ms`)
        .run(Number(userId), kind, value, env, topic, activityId ?? null, started, t);
      if (kind !== 'activity') return [];
      return db.prepare("DELETE FROM nweb_collab_live WHERE kind='activity' AND user_id=? AND topic=? AND env=? AND token<>? RETURNING *").all(Number(userId), topic, env, value);
    });
    // A fresh activity gets the current numbers straight away (it may have been started by a push).
    if (kind === 'activity') {
      startSentAt = -Infinity;
      if (superseded.length && push?.sendLive) {
        const s = state();
        for (const row of superseded) {
          newTokens.delete(row.token);
          end(row, s).catch(() => log('live end failed'));
        }
      }
      if (!alreadyRegistered) {
        newTokens.add(value);
        changed();
      }
    }
    return { ok: true };
  }

  function unregister(userId, body) {
    if (typeof body?.token !== 'string' || !TOKEN_RE.test(body.token)) throw bad('token');
    const removed = db.prepare('DELETE FROM nweb_collab_live WHERE user_id=? AND token=?').run(Number(userId), body.token.toLowerCase()).changes;
    return { ok: true, removed };
  }

  const rows = (kind) => db.prepare('SELECT * FROM nweb_collab_live WHERE user_id=? AND kind=? ORDER BY updated_ms DESC,id DESC').all(Number(ownerId), kind);
  async function send(row, aps, priority) {
    const r = await push.sendLive({ token: row.token, env: row.env, topic: row.topic }, aps, { priority });
    if (r.result === 'remove') db.prepare('DELETE FROM nweb_collab_live WHERE id=? AND token=?').run(row.id, row.token);
    else if (r.result !== 'ok' && r.result !== 'disabled') log(JSON.stringify({ event: 'live_error', kind: row.kind, status: r.status ?? null, reason: r.reason ?? null }));
    return r.result;
  }

  const end = (row, s) => send(row, { timestamp: s.at, event: 'end', 'content-state': s, 'dismissal-date': s.at - 1 }, 5);

  /** Publish pending-count changes now; coalesce routine progress to once a minute. */
  async function flush({ force = false } = {}) {
    clearTimeout(timer);
    timer = null;
    if (!push?.sendLive) return;
    const s = state();
    const t = now();
    const cards = pendingCards();
    const waitingChanged = cards.length !== pending.size;
    const added = cards.length > pending.size ? cards.find(c => !pending.has(c.id)) : null;
    const alert = added ? { title: '待处理', body: redactLine(added.title, { max: 80 }) } : null;
    pending = new Set(cards.map(c => c.id));
    const activities = rows('activity');
    const old = activities.filter(r => t - r.started_ms >= LIVE_RENEW_AFTER_MS);
    const fresh = activities.filter(r => t - r.started_ms < LIVE_RENEW_AFTER_MS);
    const same = last && last.running === s.running && last.waiting === s.waiting && last.latest === s.latest && last.cardId === s.cardId;
    const broadcast = waitingChanged || force || (!same && t - sentAt >= LIVE_PROGRESS_MS);
    const targets = broadcast ? fresh : fresh.filter(r => newTokens.has(r.token));
    newTokens.clear();
    if (targets.length && broadcast) { last = s; sentAt = t; }
    if (fresh.length && !broadcast && !same) schedule(LIVE_PROGRESS_MS - (t - sentAt));

    const sending = [];
    for (const r of old) {
      db.prepare('DELETE FROM nweb_collab_live WHERE id=?').run(r.id);
      sending.push(end(r, s));
    }
    for (const [i, r] of targets.entries()) {
      sending.push(send(r, { timestamp: s.at, event: 'update', 'content-state': s,
        ...(i === 0 && alert ? { alert } : {}) }, waitingChanged ? 10 : 5));
    }
    if (!fresh.length && alert && t - startSentAt >= LIVE_RENEW_AFTER_MS) {
      const r = rows('start')[0];
      if (r) {
        startSentAt = t; // no second start while this activity's update token is still outstanding
        sending.push(send(r, { timestamp: s.at, event: 'start', 'content-state': s,
          'attributes-type': LIVE_ATTRIBUTES_TYPE, attributes: { startedAt: s.at }, 'input-push-token': 1, alert }, 10));
      }
    }
    await Promise.all(sending);
  }

  /** Board changed: coalesce bursts into one update. */
  function schedule(delay) {
    timer = setTimeout(() => { flush().catch(() => log('live flush failed')); }, delay);
    timer.unref?.();
  }

  function changed() {
    if (!push?.sendLive) return;
    if (newTokens.size || pendingCards().length !== pending.size) {
      clearTimeout(timer);
      schedule(0);
    } else if (!timer) schedule(Math.max(0, LIVE_PROGRESS_MS - (now() - sentAt)));
  }

  const sweep = setInterval(() => { flush().catch(() => log('live sweep failed')); }, LIVE_SWEEP_MS);
  sweep.unref?.();
  const stop = () => { clearTimeout(timer); timer = null; clearInterval(sweep); };
  return { state, register, unregister, changed, flush, stop };
}
