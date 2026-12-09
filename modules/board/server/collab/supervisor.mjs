import { createHash } from 'node:crypto';
import { AppError } from '../../../../server/errors.mjs';
import { appUrl } from '../../../../server/app-url.mjs';
import { redactLine } from '../work/redact.mjs';
import { badField, missing, iso } from './views.mjs';
import { object, text, array, scanSecrets } from './validate.mjs';
import { parseOptions } from './menu.mjs';

// Supervisor conversation (conv = "supervisor", T-095). Messages live in a second chat conversation of the project bot;
// the kind / options / topic / ticket / bounce / link and the Owner's answer are kept per message in nweb_collab_state
// ("sv:<msgUid>") so no table changes. The Owner's replies reach the Supervisor through the same inbox, items tagged
// ctx.conv = 'supervisor' (see inbox.mjs).
export const KINDS = ['reply', 'ask', 'judgment', 'progress'];
export const REPUSH_MS = 12 * 3600_000;
export const BOUNCE_PUSH = 3;
export const SV_ONLINE_MS = 90_000;       // the long poll re-arms every <= 50 s; a gap longer than this = offline
export const SV_ALERT_MS = 5 * 60_000;     // offline longer than this = one push to the Owner (and one when it is back)
const CARD_NO = /^[CT]-\d{3,}$/;
const key = uid => `sv:${uid}`;
const bad = (code, message) => new AppError(422, code, message);

export function createSupervisor({ store, chat, chatStore, lines, inbox, activity, hub, push, config, menu, restates, ownerId, now = Date.now }) {
  const { db } = store;
  const cfg = () => config.collab ?? {};

  function convUid() {
    const id = store.getState('supervisorConvUid');
    const r = id && chatStore.getConv(id);
    if (r && chatStore.member(r.id, ownerId)?.hidden === 0) return id;
    const res = chat.createAssistantConv(ownerId, { title: 'Supervisor', bot: chat.projectBot(), suppressCollab: true });
    store.setState('supervisorConvUid', res.conversation.id);
    return res.conversation.id;
  }

  function options(kind, v) {
    if (kind !== 'judgment') {
      if (v != null) throw bad('bad_options', '只有 judgment 带选项');
      return null;
    }
    if (!Array.isArray(v) || v.length < 2 || v.length > 4) throw bad('bad_options', '选项须为 2–4 个');
    const seen = new Set();
    return v.map((o, i) => {
      object(o, `options[${i}]`);
      if (typeof o.key !== 'string' || !/^[A-Za-z0-9_-]{1,32}$/.test(o.key) || seen.has(o.key)) throw bad('bad_options', `选项 ${i + 1} 的 key 不对或重复`);
      if (typeof o.label !== 'string' || !o.label.trim() || [...o.label].length > 20) throw bad('bad_options', `选项 ${i + 1} 的 label 须为 1–20 字`);
      seen.add(o.key);
      return { key: o.key, label: o.label };
    });
  }

  function say(body) {
    object(body);
    scanSecrets(body);
    if (!KINDS.includes(body.kind)) throw badField('kind');
    const kind = body.kind;
    restates.validate(body.restate, kind);
    const msgText = text(body.text, 'text', 4000, true);
    // T-183: a reply may carry tappable options (gateway command pickers); they are a menu, not a judgment
    const menuOpts = kind === 'reply' ? parseOptions(body.options) : null;
    const opts = kind === 'reply' ? null : options(kind, body.options);
    if (body.silent != null && typeof body.silent !== 'boolean') throw badField('silent');
    if (kind !== 'judgment' && (body.topic != null || body.bounce != null)) throw badField(body.topic != null ? 'topic' : 'bounce', '只有 judgment 用');
    if (body.topic != null && (typeof body.topic !== 'string' || !/^[a-z0-9-]{1,40}$/.test(body.topic))) throw badField('topic');
    if (body.ticket != null && (typeof body.ticket !== 'string' || !/^T-\d{3,}$/.test(body.ticket))) throw badField('ticket');
    if (body.bounce != null && (!Number.isInteger(body.bounce) || body.bounce < 0 || body.bounce > 99)) throw badField('bounce');
    if (body.link != null) {
      if (kind !== 'ask') throw badField('link', '只有 ask 带链接');
      if (typeof body.link !== 'string' || !CARD_NO.test(body.link)) throw badField('link', '须为 C-/T- 号');
    }
    const refs = body.refs == null ? [] : array(body.refs, 'refs', 10);
    refs.forEach((r, i) => { if (typeof r !== 'string' || !CARD_NO.test(r)) throw badField(`refs[${i}]`, '须为 C-/T- 号'); });
    const reply = body.replyTo == null ? null : inbox.get(body.replyTo).item;
    if (reply && (reply.ctx.conv !== 'supervisor' || !['say', 'pick'].includes(reply.kind))) throw missing();
    const bounce = body.bounce ?? 0;
    // Push rule (server side): ask and reply push (reply = the chat's own rule), progress never, judgment only from the 3rd bounce.
    const quiet = kind === 'progress' || (kind === 'judgment' && bounce < BOUNCE_PUSH) || body.silent === true;
    const uid = convUid();
    const clientId = `sv-${createHash('sha256').update(body.opId).digest('hex').slice(0, 48)}`;
    const result = chat.agentFor(chat.projectBot()).send({ conversationId: uid, type: 'text', text: msgText, clientId,
      replyToMessageId: reply?.say?.msgUid ?? reply?.say?.restateMessageId, quiet });
    const msgUid = result.message.id;
    const sv = { kind, ...(opts ? { options: opts } : {}), ...(body.topic ? { topic: body.topic } : {}), ...(body.ticket ? { ticket: body.ticket } : {}),
      ...(kind === 'judgment' ? { bounce } : {}), ...(body.link ? { link: body.link } : {}), ...(refs.length ? { refs } : {}),
      atMs: now(), excerpt: [...msgText.trim()].slice(0, 80).join(''), answer: null, repushedMs: null };
    store.tx(() => {
      if (body.restate && result.created) restates.open(uid, msgUid, { kind: 'none' }, 'supervisor');
      store.setState(key(msgUid), sv);
      if (menuOpts) menu.save(msgUid, menuOpts, { kind: 'none', conv: 'supervisor' });
      lines.created({ msgUid, convUid: uid, who: 'supervisor', ctx: { kind: 'none' }, project: null, text: msgText, input: 'text' });
      activity.answered({ seq: reply ? reply.seq : null, convUid: uid, msgUid });
      store.bumpVersion();
    });
    return { msgUid, ...restates.view(msgUid), sv: view(msgUid, sv) };
  }

  const view = (msgUid, s = store.getState(key(msgUid))) => !s ? null : ({ msgUid, kind: s.kind, ...(s.options ? { options: s.options } : {}),
    ...(s.topic ? { topic: s.topic } : {}), ...(s.ticket ? { ticket: s.ticket } : {}), ...(s.bounce != null ? { bounce: s.bounce } : {}),
    ...(s.link ? { link: s.link } : {}), ...(s.refs ? { refs: s.refs } : {}), at: iso(s.atMs),
    ...(s.kind === 'judgment' ? { answer: s.answer ? { optionKey: s.answer.optionKey, optionLabel: s.answer.optionLabel, at: iso(s.answer.atMs) } : null } : {}) });

  // The Owner taps an option. One answer per judgment (same key again = no change); he can still say more in the chat.
  function pick(msgUid, body) {
    object(body);
    if (typeof msgUid !== 'string') throw missing();
    return store.tx(() => {
      const s = store.getState(key(msgUid));
      if (!s || s.kind !== 'judgment') throw missing();
      const opt = typeof body.optionKey === 'string' ? s.options.find(o => o.key === body.optionKey) : null;
      if (!opt) throw badField('optionKey');
      if (s.answer) {
        if (s.answer.optionKey === opt.key) return { changed: false, sv: view(msgUid, s) };
        throw new AppError(409, 'already_answered', '这条判断已经答过了');
      }
      s.answer = { optionKey: opt.key, optionLabel: opt.label, atMs: now() };
      store.setState(key(msgUid), s);
      const { seq } = store.enqueue({ kind: 'pick', dedupe: `pick:${msgUid}`, ctx: { kind: 'none', conv: 'supervisor' },
        payload: { pick: { msgId: msgUid, ticket: s.ticket ?? null, topic: s.topic ?? null, optionKey: opt.key, optionLabel: opt.label, excerpt: s.excerpt } } });
      store.bumpVersion();
      const out = view(msgUid, s);
      store.afterCommit(() => hub?.publish([ownerId], 'collab.sv', { msgUid, answer: out.answer }));
      return { changed: true, seq, sv: out };
    });
  }

  // Briefing reader (the briefing card uses it): judgment messages in [from, to) with their answer state, oldest first.
  function judgments({ from, to } = {}) {
    const f = from == null ? 0 : Date.parse(from), t = to == null ? Number.MAX_SAFE_INTEGER : Date.parse(to);
    if (!Number.isFinite(f)) throw badField('from');
    if (!Number.isFinite(t)) throw badField('to');
    const rows = db.prepare("SELECT key,value FROM nweb_collab_state WHERE key LIKE 'sv:%' AND json_extract(value,'$.kind')='judgment' AND json_extract(value,'$.atMs')>=? AND json_extract(value,'$.atMs')<? ORDER BY json_extract(value,'$.atMs'),key").all(f, t);
    return { items: rows.map(r => ({ ...view(r.key.slice(3), JSON.parse(r.value)), text: db.prepare('SELECT text FROM nweb_collab_line WHERE msg_uid=?').get(r.key.slice(3))?.text ?? null })) };
  }

  // Unanswered judgment older than 12 hours: one more push, once (flag kept in the row, so a restart never repeats it).
  function sweep() {
    if (!push?.enabled) return 0;
    const due = db.prepare("SELECT key,value FROM nweb_collab_state WHERE key LIKE 'sv:%' AND json_extract(value,'$.kind')='judgment' AND json_extract(value,'$.answer') IS NULL AND json_extract(value,'$.repushedMs') IS NULL AND json_extract(value,'$.atMs')<=?").all(now() - REPUSH_MS);
    let n = 0;
    for (const r of due) {
      const uid = r.key.slice(3), s = JSON.parse(r.value);
      s.repushedMs = now();
      store.setState(r.key, s);
      const url = `${appUrl(config.slugs, 'chat', `list/~c/${convUid()}`)}`;
      push.background(() => push.notify(ownerId, 'chat.assistant', { senderName: 'Supervisor', text: `待决定：${redactLine(s.excerpt, { max: 80 })}`, url, tag: `chat:${convUid()}`, ts: now() }));
      n++;
    }
    return n;
  }

  // ---- presence (T-413): the gateway's inbox long poll (conv=supervisor) is the heartbeat; the board keeps the last time it was seen ----
  const lastSeen = () => store.getState('svLastSeen') ?? null;
  const presence = () => {
    const last = lastSeen();
    return { online: last != null && (inbox.listening('supervisor') || now() - last <= SV_ONLINE_MS), lastSeenAt: iso(last) };
  };
  let published = null, offlineTimer = null;
  const publish = () => {
    const p = presence();
    if (published === p.online) return;
    published = p.online;
    hub?.publish([ownerId], 'collab.svp', p, { durable: false });
  };
  const pushOwner = text => {
    if (!push?.enabled) return false;
    const url = appUrl(config.slugs, 'chat', `list/~c/${convUid()}`);
    push.background(() => push.notify(ownerId, 'chat.assistant', { senderName: 'Supervisor', title: 'Supervisor', text, url, tag: 'sv-presence', ts: now() }));
    return true;
  };
  // Called on every poll start and end of the Supervisor's inbox. An outage that was pushed ends with exactly one "recovered" push.
  function seen() {
    store.setState('svLastSeen', now());
    const out = store.getState('svOutage');
    if (out?.alertedMs && !out.recoveredMs) {
      store.setState('svOutage', { ...out, recoveredMs: now() });
      pushOwner('Supervisor 已恢复在线');
    }
    clearTimeout(offlineTimer);
    offlineTimer = setTimeout(() => { if (!inbox.listening('supervisor')) publish(); }, SV_ONLINE_MS + 1);
    offlineTimer.unref?.();
    publish();
  }
  // Offline for more than 5 minutes: one push per outage (the outage is identified by the last time it was seen, so a board restart never repeats it).
  function watch() {
    const last = lastSeen();
    if (last == null || inbox.listening('supervisor') || now() - last <= SV_ALERT_MS) return false;
    const out = store.getState('svOutage');
    if (out?.since === last) return false;
    if (!pushOwner(`Supervisor 已离线超过 ${Math.floor((now() - last) / 60_000)} 分钟`)) return false;
    store.setState('svOutage', { since: last, alertedMs: now(), recoveredMs: null });
    return true;
  }
  let timer = null;
  const start = () => { timer = setInterval(() => { try { sweep(); watch(); } catch {} }, 20_000); timer.unref?.(); };
  const stop = () => { clearInterval(timer); clearTimeout(offlineTimer); };

  return { convUid, say, pick, view, judgments, sweep, start, stop, seen, presence, watch };
}
