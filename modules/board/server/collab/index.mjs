import { readFile } from 'node:fs/promises';
import { AppError } from '../../../../server/errors.mjs';
import { createCollabStore } from './store.mjs';
import { createCollabAccess } from './access.mjs';
import { createCollabService, CARD_LABELS } from './service.mjs';
import { createCollabLines } from './lines.mjs';
import { createInbox } from './inbox.mjs';
import { createCollabWriter } from './writer.mjs';
import { createWishes } from './wish.mjs';
import { sayIdeaResult } from './idea-result.mjs';
import { createOperations } from './operations.mjs';
import { createTransfer } from './transfer.mjs';
import { createCollabFiles } from './files.mjs';
import { createActivity } from './activity.mjs';
import { createFeedback } from './feedback.mjs';
import { createDigest } from './digest.mjs';
import { createResultSummary } from './result-summary.mjs';
import { createSupervisor } from './supervisor.mjs';
import { createReview } from './review.mjs';
import { createAdvisor } from './advisor.mjs';
import { createAdvDoc } from './advdoc.mjs';
import { createBrand } from './brand.mjs';
import { createAdvPlan } from './advplan.mjs';
import { createMenu, parseOptions } from './menu.mjs';
import { createPulse } from './pulse.mjs';
import { createCommands } from './commands.mjs';
import { createRestates } from './restate.mjs';
import { applyResultBatch } from './result-batch.mjs';
import { createFeed } from './feed.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { text, scanSecrets, oneOf, isReleaseVersion } from './validate.mjs';
import { redactText, redactLine, maskSecrets } from '../work/redact.mjs';
import { appUrl } from '../../../../server/app-url.mjs';
import { workflowV1 } from './workflow-v1.mjs';
import { iso, missing, badField } from './views.mjs';
import { batchNative, cardNative } from './push-actions.mjs';
import { createLive } from './live.mjs';
import { isPoolIdea } from './idea-pool.mjs';

export function createCollab({ db, config, workAccess, chat, chatStore, hub: rawHub, push, now = Date.now, log = () => {} }) {
  // Every board change also refreshes the Owner's Live Activity (T-088).
  let live = null;
  const hub = rawHub && Object.assign(Object.create(rawHub), {
    publish(...args) { rawHub.publish(...args); if (args[1] === 'collab.update') live?.changed(); },
  });
  const store = createCollabStore({ db, now });
  const access = createCollabAccess({ config, store, workAccess });
  const restates = createRestates({ store, chat, enabled: access.enabled, log });
  // The board owns line references; the host's chat store owns message metadata and audio.
  const cardAnnotations = id => db.prepare(`SELECT * FROM nweb_collab_line
    WHERE ctx_kind='card' AND ctx_id=? AND who='owner' AND recalled_ms IS NULL ORDER BY rowid`).all(id)
    .filter(l => JSON.parse(chatStore.getMsgByUid(l.msg_uid)?.meta ?? '{}')?.collabRef?.intent === 'annotation');
  const service = createCollabService({ store, config, hub, cardAnnotations });
  const lines = createCollabLines({ store, config });
  const cfg = () => config.collab ?? {};
  const active = (id, conv) => access.allowed(id) && conv?.type === 'assistant' && Boolean(conv.agent_bot) && conv.agent_bot === chat.projectBot();
  function validateRef(ref) {
    const bad = () => new AppError(400, 'bad_collab_ref', '协作引用不对');
    if (!ref || typeof ref !== 'object' || Array.isArray(ref) || Object.keys(ref).some(k => !['kind', 'id', 'intent', 'noteOnly', 'label', 'comment'].includes(k)) ||
        !['none', 'project', 'ticket', 'card', 'idea'].includes(ref.kind) || (ref.intent != null && !['ticket', 'idea', 'wish', 'annotation'].includes(ref.intent))) throw bad();
    if (ref.intent === 'annotation' && (ref.kind !== 'card' || ref.label !== undefined || ref.noteOnly !== undefined || ref.comment !== undefined)) throw bad();
    if (ref.comment !== undefined) {
      const v = ref.comment;
      if (ref.kind !== 'card' || ref.label !== undefined || !v || typeof v !== 'object' || Array.isArray(v) ||
          Object.keys(v).some(k => !['rev', 'picks', 'choice'].includes(k)) || !Number.isSafeInteger(v.rev) ||
          (v.picks !== undefined && (!v.picks || typeof v.picks !== 'object' || Array.isArray(v.picks) ||
            Object.keys(v.picks).length > 100 || Object.entries(v.picks).some(([k, b]) => k.length > 80 || typeof b !== 'boolean'))) ||
          (v.choice !== undefined && (typeof v.choice !== 'string' || v.choice.length > 80))) throw bad();
    }
    if (ref.label !== undefined && (ref.kind !== 'card' || !CARD_LABELS.includes(ref.label))) throw bad();
    if (ref.noteOnly !== undefined && (ref.kind !== 'card' || ref.noteOnly !== true)) throw bad();
    if (ref.kind === 'none') {
      if (ref.id != null) throw bad();
    } else {
      if (typeof ref.id !== 'string') throw bad();
      try { ref.kind === 'project' ? service.project(ref.id) : isPoolIdea(ref.kind, ref.id) || service.row(ref.kind, ref.id); } catch { throw bad(); }
    }
    return { kind: ref.kind, ...(ref.id != null ? { id: ref.id } : {}), ...(ref.intent ? { intent: ref.intent } : {}),
      ...(ref.noteOnly ? { noteOnly: true } : {}), ...(ref.label ? { label: ref.label } : {}), ...(ref.comment ? { comment: ref.comment } : {}) };
  }
  function context(ref = { kind: 'none' }) {
    const ctx = validateRef(ref);
    let project = null;
    if (ctx.kind === 'project') project = ctx.id;
    else if (ctx.kind !== 'none') {
      const r = isPoolIdea(ctx.kind, ctx.id) ? { project_id: null } : service.row(ctx.kind, ctx.id);
      project = r.project_id;
    }
    return { ctx, project };
  }
  function home() {
    const id = store.getState('homeConvUid');
    const r = id && chatStore.getConv(id);
    if (r && chatStore.member(r.id, cfg().ownerId)?.hidden === 0) return id;
    const res = chat.createAssistantConv(cfg().ownerId, { title: config.work?.pm?.names?.zh ?? 'PM', bot: chat.projectBot(), suppressCollab: true });
    store.setState('homeConvUid', res.conversation.id);
    return res.conversation.id;
  }
  function convView(uid) {
    const p = db.prepare('SELECT id FROM nweb_collab_project WHERE conv_uid=? AND archived_ms IS NULL').get(uid);
    const c = service.counts({ project: p?.id ?? 'all' });
    return { home: uid === store.getState('homeConvUid'), project: p?.id ?? null, waiting: c.cards, running: c.run, ideas: c.idea, unread: c.unread, version: store.version() };
  }
  function bootstrap() {
    const homeConvUid = home();
    return { enabled: true, version: store.version(), owner: { id: cfg().ownerId }, homeConvUid, supervisorConvUid: supervisor.convUid(), svPresence: supervisor.presence(), reviewConvUid: review.convUid(), advisors: advisor.list(), pmName: config.work?.pm?.names?.zh ?? 'PM',
      intake: cfg().intake ?? 'inbox', pm: service.pmStatus(), projects: service.projects(), products: service.products(), counts: service.counts(), channels: service.channels(), workflow: service.workflow };
  }
  function detail(id, pm = false) {
    const ticket = service.ticketView(id, { detail: true, pm });
    const cards = db.prepare('SELECT * FROM nweb_collab_card WHERE ticket_id=? ORDER BY issued_ms DESC,num DESC').all(id).map(service.cardView);
    const messages = db.prepare('SELECT * FROM nweb_collab_message WHERE ticket_id=? AND retracted_ms IS NULL ORDER BY created_ms DESC,num DESC').all(id).map(service.messageView);
    const result = { version: store.version(), ticket, cards, messages, lines: listLines({ ticket: id, limit: 50 }).lines,
      idea: ticket.fromIdea ? service.getIdea(ticket.fromIdea) : null };
    const annotations = cards.flatMap(card => cardAnnotations(card.id).map(lineView));
    if (annotations.length) result.annotations = annotations;
    if (pm) result.events = db.prepare(`
      SELECT e.at_ms,e.actor,e.actor_ref,e.obj_kind,e.obj_id,e.action,e.detail
      FROM nweb_collab_event e
      WHERE (e.obj_id=? OR (e.obj_kind='card' AND e.obj_id IN
        (SELECT id FROM nweb_collab_card WHERE ticket_id=?)))
      ORDER BY e.id DESC LIMIT 500`).all(id, id)
      .map(e => ({ at: iso(e.at_ms), actor: e.actor, actorRef: e.actor_ref, kind: e.obj_kind, id: e.obj_id, action: e.action, detail: e.detail ? JSON.parse(e.detail) : null }));
    return result;
  }
  function listLines(q) {
    if (q.msgs != null) {
      // BT1: his own lines by chat message id (the chat bubble asks for receipt + where it went after a reload).
      const ids = [...new Set(String(q.msgs).split(',').filter(Boolean))];
      if (!ids.length || ids.length > 100 || ids.some(x => x.length > 64)) throw badField('msgs');
      if (['ticket', 'card', 'idea', 'project'].some(k => q[k] != null)) throw badField('context');
      const rows = ids.map(id => db.prepare('SELECT * FROM nweb_collab_line WHERE msg_uid=?').get(id)).filter(Boolean);
      return { lines: rows.map(lineView), more: false };
    }
    const keys = ['ticket', 'card', 'idea', 'project'].filter(k => q[k] != null);
    if (keys.length !== 1) throw badField('context');
    const kind = keys[0], id = q[kind];
    kind === 'project' ? service.project(id) : isPoolIdea(kind, id) || service.row(kind, id);
    const limit = q.limit == null ? 50 : Number(q.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw badField('limit');
    const before = q.before ? Date.parse(q.before) : Number.MAX_SAFE_INTEGER;
    if (!Number.isFinite(before)) throw badField('before');
    const where = kind === 'ticket' ? "(ctx_kind='ticket' AND ctx_id=? OR ctx_kind='card' AND ctx_id IN (SELECT id FROM nweb_collab_card WHERE ticket_id=?))" : kind === 'project' ? '(project_id=?)' : '(ctx_kind=? AND ctx_id=?)';
    const args = kind === 'ticket' ? [id, id] : kind === 'project' ? [id] : [kind, id];
    const rows = db.prepare(`SELECT * FROM nweb_collab_line WHERE ${where} AND created_ms<? ORDER BY created_ms DESC,msg_uid DESC LIMIT ?`).all(...args, before, limit + 1);
    return { lines: rows.slice(0, limit).map(lineView), more: rows.length > limit };
  }
  function lineView(r) {
    const i = r.inbox_seq == null ? null : db.prepare('SELECT state,result,done_ms FROM nweb_collab_inbox WHERE seq=?').get(r.inbox_seq);
    const msg = r.recalled_ms == null ? chatStore.getMsgByUid(r.msg_uid) : null;
    const group = msg && JSON.parse(msg.meta ?? '{}').attachmentIds;
    const media = group ?? (msg?.file_id != null && ['file', 'image'].includes(msg.kind) ? [msg.file_id] : []);
    const attachments = media.length ? chatStore.filesByIds(media) : null;
    return { msgUid: r.msg_uid, convUid: r.conv_uid, who: r.who, ctx: { kind: r.ctx_kind, ...(r.ctx_id ? { id: r.ctx_id } : {}) }, project: r.project_id,
      // The line's chat message in the ordinary chat's own view (voice + transcript, images, quote): the card window draws it with the chat's message component.
      message: r.recalled_ms == null ? chat.messageView?.(r.msg_uid, cfg().ownerId) ?? null : null,
      ...(attachments ? { attachments: media.map(id => chat.fileView(attachments.get(id))).filter(Boolean), caption: group && msg.body ? redactText(msg.body) : null } : {}),
      input: r.input, text: r.text, at: iso(r.created_ms), recalled: r.recalled_ms != null, receipt: i ? (i.state !== 'done' && r.inbox_seq != null && store.getState(`joined:${r.inbox_seq}`) != null ? 'joined' : { new: 'queued', taken: 'seen', done: 'handled' }[i.state]) : null,
      ...(r.who === 'review' ? { review: review.view(r.msg_uid) } : {}), result: shownResult(i), inboxSeq: r.inbox_seq, ...(r.who !== 'owner' ? restates.view(r.msg_uid) : {}), ...(r.who === 'supervisor' ? { sv: supervisor.view(r.msg_uid) } : {}), ...(advisor.msgView(r.msg_uid) ? { adv: advisor.msgView(r.msg_uid) } : {}), ...(menu.view(r.msg_uid) ? { menu: menu.view(r.msg_uid) } : {}) };
  }
  // BT1: where the PM said it went, for acks made after v60 only (older results were internal notes); always arrays of ids + a string note.
  function shownResult(i) {
    if (i?.state !== 'done' || !i.result || i.done_ms == null || i.done_ms < (store.getState('resultsShownFrom') ?? 0)) return null;
    let v;
    try { v = JSON.parse(i.result); } catch { return null; }
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
    const out = {};
    for (const k of ['tickets', 'ideas', 'cards', 'messages']) if (Array.isArray(v[k])) {
      const ids = v[k].filter(x => typeof x === 'string' && /^[TICM]-\d{3,}$/.test(x));
      if (ids.length) out[k] = ids;
    }
    if (typeof v.note === 'string' && v.note.trim()) out.note = v.note;
    return Object.keys(out).length ? out : null;
  }
  function ideaDetail(id) {
    const idea = service.getIdea(id);
    return { version: store.version(), idea, lines: listLines({ idea: id }).lines, tickets: idea.tickets.map(t => service.ticketView(t)) };
  }
  function read(body) {
    const keys = ['ticket', 'idea', 'messages', 'scope'].filter(k => Object.hasOwn(body, k));
    if (keys.length !== 1) throw badField('read');
    const result = store.tx(() => {
      let count = 0;
      if (body.ticket) {
        service.row('ticket', body.ticket);
        count += db.prepare('UPDATE nweb_collab_message SET read_ms=? WHERE ticket_id=? AND read_ms IS NULL AND retracted_ms IS NULL').run(now(), body.ticket).changes;
        count += db.prepare("UPDATE nweb_collab_card SET seen_ms=? WHERE ticket_id=? AND state='pending' AND seen_ms IS NULL").run(now(), body.ticket).changes;
        count += service.ticketView(body.ticket).newLines;
        store.setState(`read:${body.ticket}`, now());
      } else if (body.idea) {
        const idea = service.getIdea(body.idea);
        count = idea.unread;
        store.setState(`read:${body.idea}`, now());
      } else if (body.messages) {
        if (!Array.isArray(body.messages) || body.messages.length > 100) throw badField('messages');
        for (const id of body.messages) {
          service.row('message', id);
          count += db.prepare('UPDATE nweb_collab_message SET read_ms=? WHERE id=? AND read_ms IS NULL AND retracted_ms IS NULL').run(now(), id).changes;
        }
      } else {
        if (body.scope !== 'project') throw badField('scope');
        if (body.project != null) service.project(body.project);
        count += db.prepare('UPDATE nweb_collab_message SET read_ms=? WHERE project_id IS ? AND ticket_id IS NULL AND read_ms IS NULL AND retracted_ms IS NULL').run(now(), body.project ?? null).changes;
      }
      return { version: count ? store.bumpVersion() : store.version(), counts: service.counts(), read: count };
    });
    const changed = { projects: [], ideas: body.idea ? [body.idea] : [], tickets: body.ticket ? [body.ticket] : [], cards: [], messages: body.messages ?? [] };
    // scope:project marks messages read that the request does not name: the board fetches them whole.
    if (result.read) store.noteChange(result.version, changed, Boolean(body.scope));
    if (result.read) hub.publish([cfg().ownerId], 'collab.update', { version: result.version, reasons: ['read'], changed, counts: result.counts });
    return result;
  }
  const isReview = uid => uid != null && uid === store.getState('reviewConvUid');
  const voiceTimers = new Map();
  function pendingCard(ctx) {
    // The UI binds the composer to an explicit card reference while a card
    // window is open.  A plain ticket reference is intentionally not enough:
    // a new card may have superseded the card the Owner meant to discuss.
    if (!ctx || ctx.kind !== 'card') return null;
    const ticketId = db.prepare('SELECT ticket_id FROM nweb_collab_card WHERE id=?').get(ctx.id)?.ticket_id;
    if (!ticketId) return null;
    const ticket = db.prepare('SELECT state FROM nweb_collab_ticket WHERE id=?').get(ticketId);
    if (!ticket || ['done', 'dropped'].includes(ticket.state)) return null;
    return db.prepare("SELECT * FROM nweb_collab_card WHERE id=? AND ticket_id=? AND state IN ('pending','held')")
      .get(ctx.id, ticketId) ?? null;
  }
  function rejectCardFromMessage(ctx, msg, messageText) {
    // T-103: every message on a waiting card holds it; noteOnly from pages loaded before T-103 is accepted but no longer exempts.
    if (ctx.intent === 'annotation' || !['text', 'voice', 'image'].includes(msg.kind)) return;
    const card = pendingCard(ctx);
    if (!card) return;
    const fallback = msg.kind === 'voice' ? '［语音］' : msg.kind === 'image' ? '［图片］' : '［文字］';
    const text = redactText(messageText || fallback, { max: 600 }) || fallback;
    const clientId = `auto-${createHash('sha256').update(`${card.id}:${msg.uid}`).digest('hex').slice(0, 48)}`;
    const withSay = !!JSON.parse(msg.meta ?? '{}').attachmentIds;
    service.holdCard(card.id, { clientId, rev: card.rev, text, input: msg.kind, msgUid: msg.uid, label: ctx.label, selection: ctx.comment, withSay });
  }
  function record({ conv, msg, ref }, timeout = false) {
    const meta = msg.meta ? JSON.parse(msg.meta) : {};
    const anchor = isReview(conv.uid) ? review.view(chatStore.getMsgById(msg.reply_to_id)?.uid) : null;
    const reviewCtx = anchor && { conv:'review', runKey:anchor.runKey, reportMsgId:anchor.reportMsgId, replyId:msg.uid };
    const { ctx, project } = context(ref ?? meta.collabRef ?? { kind: 'none' });
    const ids = meta.attachmentIds ?? (msg.file_id == null ? [] : [msg.file_id]);
    const rows = chatStore.filesByIds(ids);
    const files = ids.flatMap((id, n) => {
      const f = rows.get(id);
      return f ? [{ n, kind: f.kind, name: redactText(f.filename), size: f.size, type: f.mime }] : [];
    });
    const text = msg.kind === 'text' ? msg.body : msg.kind === 'voice' ? [msg.body, msg.transcript].filter(Boolean).join('\n') || null : `［${msg.kind === 'image' ? '图片' : '文件'}］${rows.get(msg.file_id)?.filename ?? ''}`;
    const voiceState = msg.stt_state === 'done' ? (msg.transcript ? 'done' : 'empty') : msg.stt_state === 'failed' ? 'failed'
      : timeout ? 'timeout' : ['pending', 'running'].includes(msg.stt_state) ? 'pending' : 'off';
    const prior = db.prepare('SELECT * FROM nweb_collab_line WHERE msg_uid=?').get(msg.uid);
    // A card-bound message holds the card (T-103); late voice transcription edits only update the held words.
    if (!prior && !meta.restateMessageId) rejectCardFromMessage(ctx, msg, text);
    const annotation = ctx.intent === 'annotation';
    if (!annotation && msg.kind === 'voice' && text) service.updateHoldText(msg.uid, redactText(text, { max: 600 }));
    const line = prior ? lines.edited(msg.uid, text ?? '', `${msg.stt_state}:${msg.edited_ms ?? now()}`, (meta.attachmentIds || reviewCtx || annotation) && msg.kind === 'voice' ? voiceState : null) : lines.created({ msgUid: msg.uid, convUid: conv.uid, reviewCtx, ctx, project, input: msg.kind,
      text, intent: meta.restateMessageId ? 'confirm_restate' : ctx.intent ?? null, restateMessageId: meta.restateMessageId, files, voice: msg.kind === 'voice' ? { durationMs: msg.voice_ms, transcript: voiceState } : null,
      checklist: ctx.kind === 'card' ? service.checksOf(ctx.id) : null,
      replyTo: msg.reply_to_id ? chatStore.getMsgById(msg.reply_to_id)?.uid ?? null : null,
      from: meta.advRef ? { adv: meta.advRef.adv, kind: meta.advRef.kind } : null, // T-120 hand-over: which advisor / polishing conversation it came from
      doc: advdoc?.take(conv.uid) ?? null }); // T-163: the Owner's ✓ on the canvas carries its ops into the inbox item
    if (ctx.kind === 'idea') db.prepare("UPDATE nweb_collab_idea SET state='talking',rev=rev+1,updated_ms=? WHERE id=? AND state='open'").run(now(), ctx.id);
    if (!prior && !annotation && msg.kind === 'text') advisor.ownerLine({ convUid: conv.uid, text, inboxSeq: line.inboxSeq });
    if (!prior || prior.text !== line.text) lineChanged(ctx);
    return maskChat(msg) ? { ...line, masked: true } : line;
  }
  // T-248: his own text message keeps the secret only until it is handed to the vault drop (lines.created/edited);
  // the stored chat message (and its search index) gets the masked text.
  function maskChat(msg) {
    if (msg.kind !== 'text' || typeof msg.body !== 'string' || msg.sender_id !== cfg().ownerId) return false;
    const { text, secrets } = maskSecrets(msg.body, { max: Infinity });
    if (!secrets.length) return false;
    chatStore.maskBody(msg.id, text);
    return true;
  }
  function lineChanged(ctx) {
    if (ctx.kind === 'none') { store.bumpVersion(); return; }
    const kind = { project: 'projects', ticket: 'tickets', card: 'cards', idea: 'ideas' }[ctx.kind];
    service.publish(store.bumpVersion(), ctx.kind === 'idea' ? 'idea_changed' : ctx.kind === 'project' ? 'project_changed' : 'ticket_changed', kind, ctx.id);
  }
  function releaseRequest(id, action) {
    oneOf(action, ['urgent', 'defer', 'cancel'], 'action');
    const labels = { urgent: '加急，下一版就发', defer: '缓发' };
    return store.tx(() => {
      const row = service.row('ticket', id);
      const prior = JSON.parse(row.release_request);
      if (action === 'cancel' && prior?.state !== 'pending') throw new AppError(409, 'bad_transition', '没有待处理的发版请求');
      const value = action === 'cancel' ? null : { action, at: iso(now()), state: 'pending', note: null };
      writer.update('ticket', id, { release_request: value && JSON.stringify(value), updated_ms: now(), rev: row.rev + 1 });
      const ctx = { kind: 'ticket', id, project: row.project_id, title: redactText(row.title) };
      const label = action === 'cancel' ? `撤回${labels[prior.action]}` : labels[action];
      // Same PM inbox event as a spoken ticket message, but no fake chat message ID.
      const { seq } = store.enqueue({ kind: 'say', dedupe: `release:${randomUUID()}`, ctx,
        payload: { say: { input: 'text', text: `${id}：${label}`, intent: null, voice: null, files: [], replyTo: null } } });
      lineChanged(ctx);
      return { ticket: service.ticketView(id), version: store.version(), inboxSeq: seq };
    });
  }
  function releaseSuggestion(id, undo) {
    return store.tx(() => {
      const row = service.row('ticket', id);
      const key = `releaseUndo:${id}`;
      const result = () => ({ ticket: service.ticketView(id), version: store.version() });
      const suggest = JSON.parse(row.release_suggest);
      let release, releaseFrom;
      if (undo) {
        const previous = store.getState(key);
        if (!previous) throw new AppError(409, 'bad_transition', '没有可撤回的发版建议');
        ({ release, releaseFrom } = previous);
        db.prepare('DELETE FROM nweb_collab_state WHERE key=?').run(key);
      } else {
        if (!suggest) throw new AppError(409, 'bad_transition', '没有待接受的发版建议');
        if (suggest.to === row.release) return result();
        store.setState(key, { release: row.release, releaseFrom: row.release_from });
        release = suggest.to;
        releaseFrom = row.release;
      }
      writer.update('ticket', id, { release, release_from: releaseFrom, updated_ms: now(), rev: row.rev + 1 });
      lineChanged({ kind: 'ticket', id });
      return result();
    });
  }
  function scheduleVoice(args, due) {
    clearTimeout(voiceTimers.get(args.msg.uid));
    const timer = setTimeout(() => {
      voiceTimers.delete(args.msg.uid);
      const msg = chatStore.getMsgByUid(args.msg.uid);
      store.tx(() => {
        if (msg && msg.recalled_ms == null && access.enabled()) record({ ...args, msg }, true);
        db.prepare('DELETE FROM nweb_collab_state WHERE key=?').run(`voice:${args.msg.uid}`);
      });
    }, Math.max(1, due - now()));
    timer.unref?.();
    voiceTimers.set(args.msg.uid, timer);
  }
  function created(args) {
    const meta = JSON.parse(args.msg.meta ?? '{}');
    // Store an annotation (including its original audio) before acknowledging it. An answer can follow before STT finishes.
    if ((args.ref ?? meta.collabRef)?.intent === 'annotation') return record(args);
    if (isReview(args.conv.uid)) return record(args);
    const id = meta.restateMessageId;
    if (id) args.ref = restates.confirmation(args.conv.uid, id);
    else if (['text', 'voice'].includes(args.msg.kind)) restates.respond(args.conv.uid);
    // Send the grouped original once. STT updates that same item, never a second delivery.
    if (meta.attachmentIds) return record(args);
    if (args.msg.kind === 'voice' && ['pending', 'running'].includes(args.msg.stt_state)) {
      const { ctx } = context(args.ref ?? meta.collabRef ?? { kind: 'none' });
      // Reject immediately on message creation.  STT is only needed for the
      // searchable line/inbox copy and must not delay the card transition.
      rejectCardFromMessage(ctx, args.msg, args.msg.body || args.msg.transcript || null);
      if (!store.getState(`voice:${args.msg.uid}`) && db.prepare("SELECT count(*) n FROM nweb_collab_state WHERE key LIKE 'voice:%'").get().n >= 1000) throw new AppError(429, 'rate_limited', '语音等待队列已满');
      const due = store.getState(`voice:${args.msg.uid}`) ?? now() + 90_000;
      store.setState(`voice:${args.msg.uid}`, due);
      store.afterCommit(() => scheduleVoice(args, due));
    } else return record(args);
  }
  function transcribed({ conv, msg }) {
    if (!active(msg.sender_id, conv)) return;
    store.tx(() => {
      record({ conv, msg });
      db.prepare('DELETE FROM nweb_collab_state WHERE key=?').run(`voice:${msg.uid}`);
      store.afterCommit(() => { clearTimeout(voiceTimers.get(msg.uid)); voiceTimers.delete(msg.uid); });
    });
  }
  function recoverVoices() {
    const rows = db.prepare("SELECT key,value FROM nweb_collab_state WHERE key LIKE 'voice:%' ORDER BY key LIMIT 1000").all();
    for (const r of rows) {
      const msg = chatStore.getMsgByUid(r.key.slice(6));
      const conv = msg && chatStore.getConvById(msg.conv_id);
      if (!msg || msg.recalled_ms != null || !active(msg.sender_id, conv)) continue;
      if (!['pending', 'running'].includes(msg.stt_state)) transcribed({ conv, msg });
      else if (JSON.parse(r.value) <= now()) {
        store.tx(() => {
          record({ conv, msg }, true);
          db.prepare('DELETE FROM nweb_collab_state WHERE key=?').run(r.key);
        });
      } else scheduleVoice({ conv, msg }, JSON.parse(r.value));
    }
  }
  function conversation({ action, conv }) {
    store.tx(() => {
      const p = db.prepare('SELECT * FROM nweb_collab_project WHERE conv_uid=?').get(conv.uid);
      if (action === 'create') {
        const id = `project-${store.getState('projectCounter') ?? 1}`;
        store.setState('projectCounter', (store.getState('projectCounter') ?? 1) + 1);
        db.prepare('INSERT INTO nweb_collab_project (id,name,conv_uid,sort,created_ms,updated_ms) VALUES (?,?,?,0,?,?)').run(id, conv.title || '项目', conv.uid, now(), now());
        store.enqueue({ kind: 'project_new', dedupe: `project:${conv.uid}`, ctx: { kind: 'project', id }, payload: { project: { id, name: redactText(conv.title || '项目'), convUid: conv.uid } } });
        service.publish(store.bumpVersion(), 'project_changed', 'projects', id);
      } else if (p) {
        if (action === 'rename') db.prepare('UPDATE nweb_collab_project SET name=?,updated_ms=? WHERE id=?').run(conv.title, now(), p.id);
        else db.prepare('UPDATE nweb_collab_project SET conv_uid=NULL,updated_ms=? WHERE id=?').run(now(), p.id);
        service.publish(store.bumpVersion(), 'project_changed', 'projects', p.id);
      }
      if (action === 'delete' && store.getState('homeConvUid') === conv.uid) store.setState('homeConvUid', null);
    });
  }
  if (cfg().enabled) chat.setCollab({ isReview, reviewReport: id => review.view(id)?.kind === 'report', tx: store.tx, afterCommit: store.afterCommit, active, view: convView, restateView: restates.view, validateRef, cardConv, intake: cfg().intake, created, transcribed, advRef: raw => advisor.ref(raw),
    edited: ({ msg }) => { if (db.prepare('SELECT 1 FROM nweb_collab_line WHERE msg_uid=?').get(msg.uid)) { const line = lines.edited(msg.uid, msg.body, msg.edited_ms); lineChanged(line.ctx); return { masked: maskChat(msg) }; } },
    recalled: ({ msg }) => { db.prepare('DELETE FROM nweb_collab_state WHERE key=?').run(`voice:${msg.uid}`); clearTimeout(voiceTimers.get(msg.uid)); voiceTimers.delete(msg.uid); if (db.prepare('SELECT 1 FROM nweb_collab_line WHERE msg_uid=?').get(msg.uid)) { const line = lines.recalled(msg.uid, msg.recalled_ms); lineChanged(line.ctx); } }, conversation });
  store.onCardReceipt = id => service.publish(store.version(), 'card_answered', 'cards', id);
  let supervisor = null;
  const activity = createActivity({ store, hub, ownerId: cfg().ownerId, now, convOf: c => {
    if (c?.conv === 'review') return review.convUid();
    if (c?.conv === 'supervisor') return supervisor.convUid();
    const p = c?.project ? db.prepare('SELECT conv_uid FROM nweb_collab_project WHERE id=?').get(c.project) : null;
    return p?.conv_uid ?? home();
  } });
  const inbox = createInbox({ store, config, hub, activity, onSupervisorPoll: () => supervisor?.seen() });
  function cardPush(card, explicit = false) {
    if (!push?.enabled) return;
    const claimed = db.prepare("UPDATE nweb_collab_card SET push_handled_ms=? WHERE id=? AND (state='pending' OR (? AND kind='release' AND state='held')) AND notify<>'silent' AND push_handled_ms IS NULL").run(now(), card.id, Number(explicit));
    if (!claimed.changes) return;
    const view = pushCardView(card);
    const current = service.cardView(service.row('card', card.id));
    push.background(() => push.notify(cfg().ownerId, 'collab.card', {
      text: `${view.kind} · ${view.title} · ${view.todo}`, ts: card.ts,
      url: `${appUrl(config.slugs, 'chat', 'list')}?collab=card&card=${encodeURIComponent(card.id)}&ticket=${encodeURIComponent(card.ticket)}`,
      tag: `collab:${card.id}:${current.rev}`, native: current.state === 'pending' ? cardNative(current, cardConv(card.id)) : batchNative(cardConv(card.id)),
    }, { meta: { retryRefusal: true } }));
  }
  function messagePush(id, text, ts) {
    if (!push?.enabled) return;
    push.background(() => push.notify(cfg().ownerId, 'collab.card', { text: redactLine(text, { max: 120 }),
      url: appUrl(config.slugs, 'chat', 'list'), ts, tag: `collab:${id}` }, { meta: { retryRefusal: true } }));
  }
  // Use recorded provenance only. Multiple original inputs remain independently selectable.
  function watchSources(card) {
    return db.prepare(`SELECT DISTINCT l.conv_uid AS conv,l.msg_uid AS id,m.seq FROM nweb_collab_line l
      JOIN nweb_chat_msg m ON m.uid=l.msg_uid JOIN nweb_chat_conv c ON c.id=m.conv_id AND c.uid=l.conv_uid
      JOIN nweb_chat_member a ON a.conv_id=c.id AND a.user_id=? AND a.left_ms IS NULL
      WHERE l.recalled_ms IS NULL AND m.recalled_ms IS NULL AND m.seq>max(a.clear_seq,a.joined_seq)
      AND NOT EXISTS (SELECT 1 FROM nweb_chat_hidden h WHERE h.msg_id=m.id AND h.user_id=a.user_id) AND
      ((l.ctx_kind='card' AND l.ctx_id=?) OR l.inbox_seq IN
       (SELECT j.value FROM nweb_collab_event e,json_each(e.detail,'$.seqs') j
        WHERE e.obj_kind='ticket' AND e.obj_id=? AND e.action='from_inbox')) ORDER BY m.seq`).all(cfg().ownerId, card.id, card.ticket);
  }
  function cardConv(cardId) {
    const p = db.prepare('SELECT p.conv_uid FROM nweb_collab_card c JOIN nweb_collab_project p ON p.id=c.project_id WHERE c.id=?').get(cardId);
    return p?.conv_uid ?? home();
  }
  function pushCardView(card) {
    return { ...card,
      kind: redactLine(workflowV1.cardKinds.find(k => k.key === card.kind)?.name ?? '', { max: 40 }),
      title: redactLine(card.title, { max: 80 }), todo: redactLine(card.todo, { max: 120 }) };
  }
  const writer = createCollabWriter({ store, service, chat, chatStore, ownerId: cfg().ownerId, cardPush, messagePush });
  // T-350: the wish pipeline's program part (classify, dedupe, fast/standard, progress, 不满意 back to 定案).
  const wishes = createWishes({ store, service, writer });
  store.onWish = wishes.intake;
  store.onTicketCreated = wishes.created;
  store.onCardHold = wishes.onHold;
  const operations = createOperations({ store });
  const files = createCollabFiles({ store, config, inbox, chatStore });
  const transfer = createTransfer({ store, service, writer, hub, ownerId: cfg().ownerId });
  let advisor = null;
  let advdoc = null;
  const menu = createMenu({ store, hub, ownerId: cfg().ownerId, now });
  const review = createReview({ store, chat, lines, menu, ownerId: cfg().ownerId });
  const pulse = createPulse({ store, publish: (v, reason) => service.publish(v, reason) });
  const commands = createCommands({ store, now });
  supervisor = createSupervisor({ store, chat, chatStore, lines, inbox, activity, hub, push, config, menu, restates, ownerId: cfg().ownerId, now });
  advisor = createAdvisor({ store, chat, chatStore, lines, inbox, activity, hub, service, writer, menu, ownerId: cfg().ownerId, home, contProjects: () => cfg().advCont?.projects ?? [], now });
  advdoc = createAdvDoc({ store, chat, hub, advisor, ownerId: cfg().ownerId, config });
  const brand = createBrand({ store, hub, advisor, ownerId: cfg().ownerId, now });
  const advplan = createAdvPlan({ store, advdoc, advisor, writer, service, files, hub, ownerId: cfg().ownerId, config, now });
  function say(body) {
    if (Object.hasOwn(body, 'actionResult')) return sayIdeaResult(store, body, sendLine);
    return sendLine(body);
  }
  function sendLine(body) {
    restates.validate(body.restate);
    scanSecrets(body);
    text(body.text, 'text', 4000, true);
    const opts = parseOptions(body.options);
    if (body.silent != null && typeof body.silent !== 'boolean') throw badField('silent');
    if (body.notice != null && typeof body.notice !== 'boolean') throw badField('notice');
    const fileIds = body.files == null ? [] : body.files;
    if (!Array.isArray(fileIds) || fileIds.length > 10 || fileIds.some(f => typeof f !== 'string' || !/^cf_[0-9a-f]{32}$/.test(f)) || new Set(fileIds).size !== fileIds.length) throw badField('files', '最多 10 个不同的 fileId（POST /files 返回的）');
    const reply = body.replyTo == null ? null : inbox.get(body.replyTo).item;
    if (reply && (reply.kind !== 'say' || reply.ctx.conv)) throw missing();
    const replyRef = reply ? { kind: reply.ctx.kind, ...(reply.ctx.id ? { id: reply.ctx.id } : {}), ...(reply.ctx.intent ? { intent: reply.ctx.intent } : {}) } : null;
    const { ctx, project } = context(body.ctx ?? replyRef ?? { kind: 'none' });
    const p = project ? service.row('project', project) : null;
    const convUid = reply?.say?.convUid ?? p?.conv_uid ?? home();
    const clientId = `cb-${createHash('sha256').update(body.opId).digest('hex').slice(0, 48)}`;
    const result = chat.agentFor(chat.projectBot()).send({ conversationId: convUid, type: 'text', text: body.text, clientId,
      replyToMessageId: reply?.say?.msgUid ?? reply?.say?.restateMessageId, collabRef: ctx, quiet: body.silent === true }, body.notice === true);
    const msgUid = result.message.id;
    // tg-parity：随回话附上的图片或文件（PM 先用 POST /pm/files 传，再在这里给 fileId；最多 10 个），各发一条，挂在同一句下面；
    // 图片发成图片消息，PDF 等其余文件发成文件消息（对话里是下载卡片）。
    const attached = [];
    for (const [i, fid] of fileIds.entries()) {
      const f = files.owner(fid);
      const up = chat.agentFor(chat.projectBot()).attachBytes(convUid, { bytes: new Uint8Array(f.bytes), mime: f.type, name: f.name });
      const sent = chat.agentFor(chat.projectBot()).send({ conversationId: convUid, type: up.kind, fileId: up.id, clientId: `${clientId.slice(0, 56)}-f${i}`,
        replyToMessageId: reply?.say?.msgUid ?? reply?.say?.restateMessageId, collabRef: ctx, quiet: true });
      attached.push(sent.message.id);
    }
    if (opts) menu.save(msgUid, opts, { kind: 'none' });
    if (body.restate && result.created) restates.open(convUid, msgUid, ctx);
    const line = lines.created({ msgUid, convUid, who: 'pm', ctx, project, text: body.text, input: 'text' });
    writer.audit('line', msgUid, 'pm_say');
    activity.answered({ seq: reply ? reply.seq : null, convUid, msgUid });
    lineChanged(ctx);
    return { line: { ...line, ...restates.view(msgUid), ...(attached.length ? { files: attached } : {}) } };
  }
  // Owner upload on a card: store the files, then reply; files not attached to the answer (failed or replayed request) are dropped again.
  function uploadReply(cardId, { clientId, rev, files: list, text: note }) {
    // A retry of an already applied upload replays the stored result without storing the files again.
    if (db.prepare('SELECT 1 FROM nweb_collab_client_op WHERE client_id=?').get(clientId)) return service.replyCard(cardId, { clientId, rev, ok: true, files: [] });
    const ids = files.saveUploads(cardId, list);
    try {
      const result = service.replyCard(cardId, { clientId, rev, ok: true, text: note, files: ids });
      const attached = new Set(JSON.parse(db.prepare('SELECT answer FROM nweb_collab_card WHERE id=?').get(cardId).answer).files?.map(f => f.id));
      files.discard(ids.filter(id => !attached.has(id)));
      return result;
    } catch (error) { files.discard(ids); throw error; }
  }
  const feed = createFeed({ store, service });
  const feedback = createFeedback({ store, writer, files, config, log, now });
  if (cfg().enabled) live = createLive({ store, service, push, config, ownerId: cfg().ownerId, now, log });
  const maintenance = cfg().enabled ? setInterval(() => {
    try { files.sweep(); operations.sweep(); activity.sweep(); }
    catch { log('collab maintenance failed'); }
  }, 3600_000) : null;
  maintenance?.unref?.();
  const ownerWaitSweep = cfg().enabled ? setInterval(() => { try { writer.reconcileOwnerWaits(); } catch { log('owner-wait sweep failed'); } }, 60_000) : null;
  ownerWaitSweep?.unref?.();
  const digest = createDigest({ store, ownerId: cfg().ownerId, now, judgments: supervisor.judgments, debounceMs: cfg().digestDebounceMs, log });
  const versionSources = cfg().productVersions ?? [];
  const versionPoll = new AbortController();
  // T-395: new numbers (0.<SDK>.<feature>) are numerically below the old ones (Developer up to 0.138.0), so each product also carries
  // an era: 'old' until its live version first drops below the last one seen (or the config says 'new'); legacyMax = the last old number.
  const vcmp = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1; return 0; };
  async function readVersion(src, signal) {
    const file = src.fileEnv ? process.env[src.fileEnv] : null;   // SDK / SDGs: a version.json on disk (tools/sdk-version.py writes it), not a website
    if (src.fileEnv) { if (!file) throw new Error('no version file'); return JSON.parse(await readFile(file, 'utf8')); }
    const res = await fetch(src.url, { signal });
    return res.ok ? res.json() : null;
  }
  async function refreshProductVersions() {
    const prior = store.getState('productVersions') ?? {};
    const cache = Object.fromEntries(await Promise.all(versionSources.map(async src => {
      const { id } = src, was = prior[id] ?? {};
      try {
        const data = await readVersion(src, AbortSignal.any([versionPoll.signal, AbortSignal.timeout(5000)]));
        if (isReleaseVersion(data?.version)) {
          const era = src.era === 'new' || was.era === 'new' || (was.prodVersion && vcmp(data.version, was.prodVersion) < 0) ? 'new' : 'old';
          return [id, { prodVersion: data.version, stale: false, era, legacyMax: src.legacyMax ?? was.legacyMax ?? (era === 'old' ? data.version : null) }];
        }
      } catch { /* unreachable or invalid JSON: keep the last verified version */ }
      return [id, { prodVersion: was.prodVersion ?? null, stale: true, era: src.era ?? was.era ?? 'old', legacyMax: src.legacyMax ?? was.legacyMax ?? null }];
    })));
    if (versionPoll.signal.aborted || JSON.stringify(prior) === JSON.stringify(cache)) return;
    store.tx(() => {
      store.setState('productVersions', cache);
      service.publish(store.bumpVersion(), 'product_versions_changed');
    });
  }
  const poll = () => refreshProductVersions().catch(() => log('product version cache update failed'));
  const versionTimer = cfg().enabled && versionSources.length ? setInterval(poll, 600_000) : null;
  if (versionTimer) { versionTimer.unref?.(); void poll(); }
  const stop = () => { resultSummary.stop(); versionPoll.abort(); clearInterval(versionTimer); restates.stop(); digest.stop(); supervisor.stop(); live?.stop(); feedback.stop(); activity.stop(); clearInterval(maintenance); clearInterval(ownerWaitSweep); advdoc.stop(); inbox.stop(); for (const t of voiceTimers.values()) clearTimeout(t); voiceTimers.clear(); };
  function recoverCardPushes() {
    if (!push?.enabled) return;
    const batch = db.prepare(`SELECT c.*,t.title FROM nweb_collab_card c
      JOIN nweb_collab_ticket t ON t.id=c.ticket_id
      WHERE c.state='pending' AND c.notify<>'silent' AND c.push_handled_ms IS NULL
      ORDER BY c.issued_ms,c.num`).all().map(c => ({ id: c.id, ticket: c.ticket_id,
        kind: c.kind, title: c.title, todo: JSON.parse(c.body).todo, ts: c.issued_ms }));
    batch.forEach(cardPush);
  }
  if (access.enabled()) { restates.recover(); recoverVoices(); recoverCardPushes(); supervisor.start(); supervisor.sweep(); }
  const resultSummary = createResultSummary({ store, now });
  const resultBatch = (userId, body) => applyResultBatch({ store, service, hub, now }, userId, body);
  return { resultBatch, resultSummary, digest, store, access, service, lines, inbox, writer, wishes, operations, files, transfer, activity, feedback, feed, live, supervisor, advisor, review, advdoc, brand, advplan, menu, commands, pulse, say, releaseRequest, releaseSuggestion, uploadReply, watchSources, cardConv, home, context, bootstrap, detail, listLines, ideaDetail, read, lineView, recoverVoices, stop };
}
