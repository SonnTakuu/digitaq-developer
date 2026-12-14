import { AppError } from '../../../../server/errors.mjs';
import { redactText } from '../work/redact.mjs';
import { ownerSplit, addVaultDrop } from './owner-text.mjs';
import { createViews } from './views.mjs';

const missing = () => new AppError(404, 'not_found', '没有这个对象');
const bad = (field, reason) =>
  new AppError(400, 'bad_field', '字段不合规', undefined, { field, reason });
const iso = (n) => n == null ? null : new Date(n).toISOString();
const clientId = (value) => {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{8,64}$/.test(value)) {
    throw new AppError(400, 'bad_client_id', 'clientId 不合规');
  }
};

export const CARD_LABELS = ['fix', 'stuck', 'lack', 'neither', 'hold'];
export function createCollabService({ store, config, hub, cardAnnotations = () => [] }) {
  const { db, now } = store;
  const views = createViews({ store, config });
  const project = (id) =>
    db.prepare(
      'SELECT * FROM nweb_collab_project WHERE id=? AND archived_ms IS NULL',
    ).get(id);
  const { ideaView, cardView, ticketView, cardChecklist, checkSnapshot } = views;
  const checksOf = id => {
    const row = db.prepare('SELECT * FROM nweb_collab_card WHERE id=?').get(id);
    return row ? checkSnapshot(row) : null;
  };
  const getIdea = (id) =>
    ideaView(db.prepare('SELECT * FROM nweb_collab_idea WHERE id=?').get(id));
  function publish(version, reason, kind, id) {
    const changed = {
      projects: [],
      ideas: [],
      tickets: [],
      cards: [],
      messages: [],
    };
    if (kind) changed[kind].push(id);
    if (kind === 'cards' || kind === 'messages') {
      const c = kind === 'cards'
        ? db.prepare('SELECT ticket_id FROM nweb_collab_card WHERE id=?').get(
          id,
        )
        : db.prepare('SELECT ticket_id FROM nweb_collab_message WHERE id=?')
          .get(id);
      if (c?.ticket_id) changed.tickets.push(c.ticket_id);
    }
    // T-122: a ticket's percentage never goes back; remember the highest one every time it changes
    for (const t of changed.tickets) {
      const r = db.prepare('SELECT progress_max FROM nweb_collab_ticket WHERE id=?').get(t);
      const max = r && ticketView(t, { lines: false }).progressMax;
      if (r && max != null && max !== r.progress_max) db.prepare('UPDATE nweb_collab_ticket SET progress_max=? WHERE id=?').run(max, t);
    }
    store.noteChange(version, changed);
    const event = {
      version,
      reasons: [reason],
      changed,
      counts: views.counts(),
    };
    store.afterCommit(() =>
      hub?.publish([config.collab.ownerId], 'collab.update', event)
    );
  }
  function ownerOperation(route, id, fn) {
    clientId(id);
    let fresh = false;
    const result = store.tx(() => {
      const prior = db.prepare(
        'SELECT route,response FROM nweb_collab_client_op WHERE client_id=?',
      ).get(id);
      if (prior) {
        if (prior.route !== route) {
          throw new AppError(409, 'client_id_reused', 'clientId 已用于其他接口');
        }
        return JSON.parse(prior.response);
      }
      const value = fn();
      db.prepare(
        'INSERT INTO nweb_collab_client_op (client_id,route,status,response,created_ms) VALUES (?,?,?,?,?)',
      ).run(id, route, 200, JSON.stringify(value), now());
      fresh = true;
      return value;
    });
    if (fresh) {
      publish(
        result.version,
        result.reason,
        result.card ? 'cards' : 'ideas',
        (result.card ?? result.idea).id,
      );
    }
    const { reason, ...visible } = result;
    return visible;
  }
  function audit(id, action) {
    db.prepare(
      "INSERT INTO nweb_collab_event (at_ms,actor,obj_kind,obj_id,action) VALUES (?,'owner','idea',?,?)",
    ).run(now(), id, action);
  }
  function createIdea(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new AppError(400, 'bad_request', '请求格式不对');
    }
    return ownerOperation('ideas.create', body.clientId, () => {
      if (
        typeof body.text !== 'string' || !body.text.trim() ||
        [...body.text].length > 2000
      ) throw bad('text', '长度须为 1–2000');
      if (body.project != null && !project(body.project)) throw missing();
      const { id, num } = store.nextId('I');
      // T-248: a secret in it goes to the vault on the Mac; the board keeps and the PM gets it masked.
      const split = ownerSplit(body.text);
      const said = split.secrets.length ? split.text : body.text;
      const title = [...said.trim()].slice(0, 18).join('');
      const t = now();
      db.prepare(
        "INSERT INTO nweb_collab_idea (id,num,project_id,title,text,said,state,created_by,rev,created_ms,updated_ms) VALUES (?,?,?,?,?,?,'raw','owner',1,?,?)",
      ).run(
        id,
        num,
        body.project ?? null,
        title,
        said,
        JSON.stringify([said]),
        t,
        t,
      );
      const { seq } = store.enqueue({
        kind: 'idea_new',
        dedupe: `idea_new:${id}`,
        ctx: { kind: 'idea', id, project: body.project ?? null },
        payload: {
          idea: {
            id,
            text: split.text, // T-270: as typed for the PM (T-248: secrets masked); masked on ack
            project: body.project ?? null,
          },
        },
      });
      addVaultDrop(store, split.secrets, { ctx: { kind: 'idea', id }, seq, source: 'idea_new' });
      audit(id, 'created');
      return {
        version: store.bumpVersion(),
        idea: getIdea(id),
        reason: 'idea_created',
      };
    });
  }
  function ideaAction(id, body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new AppError(400, 'bad_request', '请求格式不对');
    }
    return ownerOperation(`ideas.${id}.action`, body.clientId, () => {
      const current = getIdea(id);
      const target = {
        make_ticket: 'asked',
        park: 'open',
        drop: 'dropped',
        restore: 'open',
      }[body.action];
      if (!target) throw bad('action', '不认识的动作');
      if (
        current.state === 'converted' ||
        (body.action === 'restore'
          ? current.state !== 'dropped'
          : current.state === 'dropped')
      ) throw new AppError(409, 'bad_transition', '不能执行这个动作');
      db.prepare(
        'UPDATE nweb_collab_idea SET state=?,rev=rev+1,updated_ms=? WHERE id=?',
      ).run(target, now(), id);
      if (body.action === 'park') store.setState(`read:${id}`, now());
      store.enqueue({
        kind: 'idea_action',
        dedupe: `idea_action:${body.clientId}`,
        ctx: { kind: 'idea', id, project: current.project },
        payload: {
          action: body.action,
          idea: { id, title: redactText(current.title) },
        },
      });
      audit(id, body.action);
      return {
        version: store.bumpVersion(),
        idea: getIdea(id),
        reason: 'idea_changed',
      };
    });
  }
  // T-103: the Owner's chat message on a pending card does not decide it. The card is held (state 'held'): the Owner is no
  // longer waited on, the PM is, and the card keeps its options and the Owner's own words. Only the PM finalizes it.
  const holdKey = (id) => `hold:${id}`;
  const holdOf = (id) => store.getState(holdKey(id)) ?? null;
  function answerBody(id, body, pmFinal) {
    {
      const row = db.prepare('SELECT * FROM nweb_collab_card WHERE id=?').get(
          id,
        ),
        card = cardView(row);
      if (row.state === 'held' && !pmFinal) {
        throw new AppError(409, 'card_held', '这张卡待对接人处理', undefined, { card });
      }
      if (pmFinal && row.state !== 'held') {
        throw new AppError(409, 'card_not_held', '这张卡没有被暂时退回', undefined, { card });
      }
      if (row.state === 'answered') {
        throw new AppError(409, 'already_replied', '已经回复', undefined, {
          card,
        });
      }
      if (row.state !== 'pending' && !pmFinal) {
        throw new AppError(409, 'card_not_pending', '卡已收回', undefined, {
          card,
        });
      }
      if (!pmFinal && body.rev !== row.rev) {
        throw new AppError(409, 'card_changed', '卡已改变', undefined, {
          card,
        });
      }
      if (Object.hasOwn(body, 'ok') && typeof body.ok !== 'boolean') throw bad('ok', '必须为布尔值');
      if (
        body.text != null &&
        (typeof body.text !== 'string' || [...body.text].length > 600)
      ) throw bad('text', '长度不合规');
      const mode = card.reply?.mode;
      if (
        !['pass', 'approve', 'done', 'close', 'yesno', 'choice', 'upload', 'brand'].includes(mode)
      ) throw bad('reply.mode', '不认识的回法');
      let uploaded = null;
      if (body.files != null && mode !== 'upload') throw bad('files', '这张卡不收文件');
      if (body.ok && mode === 'upload') {
        if (!Array.isArray(body.files) || !body.files.length || body.files.length > card.reply.max) throw bad('files', `需要 1–${card.reply.max} 个文件`);
        uploaded = body.files.map((fid) => {
          const f = db.prepare('SELECT id,name,size,secret FROM nweb_collab_file WHERE id=? AND card_id=?').get(fid, id);
          if (!f) throw bad('files', '文件不存在');
          return { id: f.id, name: f.name, size: f.size, secret: f.secret === 1 };
        });
      }
      const { picks, choice } = replySelections(card, body);
      // T-136: one optional note per yesno item: { <item key>: { text?, voice?: <file id of the recording> } }.
      let notes = null;
      if (body.notes != null) {
        if (mode !== 'yesno' || typeof body.notes !== 'object' || Array.isArray(body.notes)) throw bad('notes', '只有逐项回答可以带意见');
        const keys = new Set((card.reply.items ?? []).map((item) => item.key));
        let n = 0;
        notes = Object.create(null);
        for (const [k, v] of Object.entries(body.notes)) {
          if (!keys.has(k) || !v || typeof v !== 'object' || Array.isArray(v)) throw bad('notes', '不认识的项');
          if (v.text != null && (typeof v.text !== 'string' || [...v.text].length > 600)) throw bad('notes', '长度不合规');
          let voice = null;
          if (v.voice != null) {
            const f = typeof v.voice === 'string' ? db.prepare('SELECT id,name,size,type FROM nweb_collab_file WHERE id=? AND card_id=? AND type LIKE ?').get(v.voice, id, 'audio/%') : null;
            if (!f) throw bad('notes', '录音不存在');
            voice = { n: n++, id: f.id, type: f.type, size: f.size };
          }
          const text = v.text?.trim() ? v.text : null;
          if (text || voice) notes[k] = { text, voice };
        }
        if (!Object.keys(notes).length) notes = null;
      }
      // T-248: his own reply — what looks like a secret goes to the vault on the Mac (addVaultDrop after the enqueue);
      // the card keeps and the PM gets it masked.
      const secrets = [];
      const own = (v) => {
        if (pmFinal || typeof v !== 'string' || !v) return v;
        const split = ownerSplit(v);
        for (const x of split.secrets) if (!secrets.some(y => y.value === x.value)) secrets.push(x);
        return split.text;
      };
      const replyText = own(body.text);
      if (notes) for (const v of Object.values(notes)) v.text = own(v.text);
      if (!pmFinal && mode !== 'upload' && (body.text?.trim() || notes)) {
        // Older yes/no and choice clients sent an aggregate ok even when no action button was pressed.
        const decision = ['yesno', 'choice'].includes(mode) || typeof body.ok !== 'boolean' ? null : body.ok ? 'pass' : 'fix';
        return holdBody(id, { clientId: body.clientId,
          input: Object.values(notes ?? {}).some(n => n.voice) ? 'voice' : 'text',
          comment: { text: replyText?.trim() ? replyText : null, picks, choice, notes, decision }, secrets });
      }
      if (mode === 'yesno' && !picks && !(pmFinal && !body.ok)) throw bad('picks', '还没选');
      if (typeof body.ok !== 'boolean') throw bad('ok', '必须为布尔值');
      if (pmFinal && body.ok && mode === 'yesno' && Object.keys(picks).length !== card.reply.items.length) throw bad('picks', '定案需要完整的逐项决定');
      if (pmFinal?.notes) notes = pmFinal.notes;
      if (mode === 'choice' && body.ok && !choice) throw bad('choice', '选项不存在');
      if (!body.ok && !body.text?.trim() && !(mode === 'yesno' && Object.values(picks ?? {}).includes(false))) throw bad('text', '请说明原因');
      const ticket = db.prepare('SELECT * FROM nweb_collab_ticket WHERE id=?')
        .get(row.ticket_id);
      if (!ticket) throw missing();
      if (ticket.state === 'done' || ticket.state === 'dropped') {
        throw new AppError(409, 'card_not_pending', '工单已结束', undefined, { card });
      }
      const steps = db.prepare(
        'SELECT * FROM nweb_collab_step WHERE ticket_id=? ORDER BY pos',
      ).all(ticket.id);
      const before = ticketView(ticket.id),
        t = now();
      // Partial picks are recorded for the liaison without advancing the workflow.
      const partial = mode === 'yesno' && picks && Object.keys(picks).length < card.reply.items.length;
      const overrides = JSON.parse(row.body).after?.[body.ok ? 'ok' : 'fix'];
      const defaultFix = {
        plan: 'research',
        proto: 'proto',
        canary: 'build',
        close: 'build',
      };
      let target = overrides && Object.hasOwn(overrides, 'step')
        ? overrides.step
        : (!body.ok ? defaultFix[row.kind] ?? null : null);
      // A plan card can be issued while the ticket is still at the intake
      // step (for example when the PM intentionally keeps automatic advance
      // off).  An immediate approval still completes the plan hand-off and
      // opens the prototype step; otherwise the card would be answered but
      // leave the workflow waiting forever at intake.
      if (body.ok && row.kind === 'plan' && ticket.step_key === 'intake' && !overrides) {
        target = steps.some((step) => step.key === 'proto') ? 'proto' : target;
      }
      if (
        body.ok &&
        ({ plan: 'plan', proto: 'trial', canary: 'canary' }[row.kind]) ===
          ticket.step_key &&
        !overrides
      ) {
        const pos = steps.findIndex((s) => s.key === ticket.step_key);
        target = steps.slice(pos + 1).find((s) => s.state !== 'skipped')?.key ??
          null;
      }
      if (partial || (target && !steps.some((s) => s.key === target))) target = null;
      if (target) {
        const pos = steps.findIndex((s) => s.key === target);
        for (const s of steps) {
          let state = s.state;
          if (s.pos === pos) state = 'cur';
          else if (s.key === ticket.step_key && body.ok) state = 'done';
          else if (s.pos > pos && state !== 'skipped') state = 'todo';
          db.prepare(
            'UPDATE nweb_collab_step SET state=? WHERE ticket_id=? AND pos=?',
          ).run(state, ticket.id, s.pos);
        }
      }
      const closed = !partial && row.kind === 'close' && body.ok;
      if (closed) {
        db.prepare(
          "UPDATE nweb_collab_step SET state='done',done_ms=coalesce(done_ms,?),done_by=coalesce(done_by,'owner') WHERE ticket_id=? AND state!='skipped'",
        ).run(t, ticket.id);
      }
      if (target && body.ok) {
        db.prepare(
          "UPDATE nweb_collab_step SET done_ms=?,done_by='owner',artifact=? WHERE ticket_id=? AND key=? AND state='done'",
        ).run(
          t,
          JSON.stringify({ type: 'card', id, kind: row.kind }),
          ticket.id,
          ticket.step_key,
        );
      }
      const who = closed
        ? null
        : target
        ? JSON.parse(steps.find((s) => s.key === target).owners)[0]
        : 'pm';
      db.prepare(
        'UPDATE nweb_collab_ticket SET step_key=?,step_since_ms=?,waiting=?,state=?,closed_ms=?,rev=rev+1,updated_ms=? WHERE id=?',
      )
        .run(
          target ?? ticket.step_key,
          target ? t : ticket.step_since_ms,
          JSON.stringify({ who, note: null, since: iso(t) }),
          closed ? 'done' : ticket.state,
          closed ? t : ticket.closed_ms,
          t,
          ticket.id,
        );
      const summary = mode === 'yesno' && picks
        ? Object.entries(picks).map(([k, v]) => `${k} ${v ? '是' : '否'}`).join('；')
        : body.ok
        ? (mode === 'upload' ? `已上传：${uploaded.map((f) => f.name).join('、')}`
          : mode === 'choice' ? choice : '通过')
        : replyText;
      const annotations = cardAnnotations(id).map(l => ({ msgUid: l.msg_uid, inboxSeq: l.inbox_seq }));
      const answer = {
        source: pmFinal ? 'pm_final' : 'owner',
        ...(pmFinal ? { heldText: pmFinal.heldText, heldAt: pmFinal.heldAt, decision: pmFinal.decision, label: pmFinal.label, via: 'pm', quote: pmFinal.heldText, heldItems: pmFinal.items } : {}),
        ok: body.ok,
        picks,
        choice,
        text: replyText ?? null,
        ...(notes ? { notes } : {}),
        ...(annotations.length ? { annotations } : {}),
        summary,
        ...(uploaded ? { files: uploaded } : {}),
        at: iso(t),
      };
      db.prepare(
        "UPDATE nweb_collab_card SET state='answered',answer=?,answered_ms=?,reply_client_id=? WHERE id=?",
      )
        .run(
          JSON.stringify(answer),
          t,
          body.clientId,
          id,
        );
      const after = ticketView(ticket.id);
      answer.applied = {
        from: { step: before.step, column: before.column },
        to: {
          step: after.step,
          column: after.column,
          waitingOn: after.waitingOn?.who ?? null,
        },
      };
      db.prepare('UPDATE nweb_collab_card SET answer=? WHERE id=?').run(
        JSON.stringify(answer),
        id,
      );
      // T-156 第二期：原型设计器出的方案卡，回答（看板上点或设计器里点）同一事务里写回那份设计文档
      store.onCardAnswered?.(row, answer);
      const { seq: replySeq } = store.enqueue({
        kind: 'card_reply',
        dedupe: `reply:${id}:${body.clientId}`,
        ctx: {
          kind: 'card',
          id,
          cardKind: row.kind,
          ticket: ticket.id,
          project: ticket.project_id,
          title: ticket.title,
        },
        payload: {
          reply: {
            ok: body.ok,
            mode,
            picks,
            choice,
            // T-270: his reply reaches the PM as typed (masked on ack); a PM-finalised card keeps the masked copy.
            text: replyText ? (pmFinal ? redactText(replyText) : replyText) : null,
            ...(notes ? { notes: Object.fromEntries(Object.entries(notes).map(([k, v]) => [k, { text: v.text ? (pmFinal ? redactText(v.text) : v.text) : null, voice: v.voice }])) } : {}),
            summary: uploaded || !pmFinal ? summary : redactText(summary),
            source: pmFinal ? 'pm_final' : 'owner',
            ...(pmFinal ? { heldText: pmFinal.heldText ? redactText(pmFinal.heldText) : null } : {}),
            ...(uploaded ? { files: uploaded.map((f, n) => ({ n, ...f })) } : {}),
            cardRev: row.rev,
            checklist: checksOf(id),
            ...(annotations.length ? { annotations } : {}),
          },
          applied: answer.applied,
        },
      });
      addVaultDrop(store, secrets, { ctx: { kind: 'card', id }, seq: replySeq, source: 'card_reply' });
      db.prepare(
        "INSERT INTO nweb_collab_event (at_ms,actor,obj_kind,obj_id,action,detail) VALUES (?,?,'card',?,?,?)",
      ).run(t, pmFinal ? 'pm' : 'owner', id, pmFinal ? 'card_finalized' : 'answered', JSON.stringify({ clientId: body.clientId, ok: body.ok, ...(pmFinal ? { decision: pmFinal.decision } : {}) }));
      const next = db.prepare(
        "SELECT id,ticket_id FROM nweb_collab_card WHERE state='pending' ORDER BY issued_ms,id LIMIT 1",
      ).get();
      return {
        version: store.bumpVersion(),
        card: cardView(
          db.prepare('SELECT * FROM nweb_collab_card WHERE id=?').get(id),
        ),
        ticket: after,
        next: next
          ? {
            card: next.id,
            ticket: next.ticket_id,
            left: db.prepare(
              "SELECT count(*) n FROM nweb_collab_card WHERE state='pending'",
            ).get().n,
          }
          : null,
        reason: 'card_answered',
      };

    }
  }
  function replyCard(id, body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new AppError(400, 'bad_request', '请求格式不对');
    }
    return ownerOperation(`cards.${id}.reply`, body.clientId, () => answerBody(id, body, null));
  }
  function replySelections(card, body) {
    const mode = card.reply?.mode;
    let picks = null, choice = null;
    if (body.picks != null) {
      const keys = new Set((card.reply?.items ?? []).map(item => item.key));
      if (mode !== 'yesno' || typeof body.picks !== 'object' || Array.isArray(body.picks) ||
          Object.entries(body.picks).some(([k, v]) => !keys.has(k) || typeof v !== 'boolean')) throw bad('picks', '选项不存在');
      if (Object.keys(body.picks).length) picks = body.picks;
    }
    if (body.choice != null) {
      if (mode !== 'choice' || !(card.reply.options ?? []).some(o => o.key === body.choice)) throw bad('choice', '选项不存在');
      choice = body.choice;
    }
    return { picks, choice };
  }
  function holdCard(id, body) {
    return ownerOperation(`cards.${id}.hold`, body.clientId, () => holdBody(id, body));
  }
  function holdBody(id, body) {
    const row = db.prepare('SELECT * FROM nweb_collab_card WHERE id=?').get(id);
    if (!row) throw missing();
    if (!['pending', 'held'].includes(row.state)) throw new AppError(409, 'card_not_pending', '卡不在待批状态', undefined, { card: cardView(row) });
    if (body.label != null && !CARD_LABELS.includes(body.label)) throw bad('label', '标签不对');
    // T-248: kept masked; a secret goes to the vault on the Mac (here when no chat line carries it, else via the line).
    let comment = body.comment;
    const split = comment ? { text: comment.text, secrets: body.secrets } : ownerSplit(typeof body.text === 'string' && body.text.trim() ? body.text : '［内容］');
    if (!comment && body.selection) {
      // T-511: a late/cached selection (picks/choice) is never silently dropped or applied against a moved card:
      // a rev mismatch is refused (409 selection_stale) and an option that no longer exists is refused (400 bad_field);
      // the card, its hold, the chat line and the event queue stay untouched, so the caller can re-submit against the current card.
      // A pure comment (no picks/choice) stays neutral whatever the rev.
      let selected = {};
      const sel = body.selection, wants = (sel.picks && Object.keys(sel.picks).length > 0) || sel.choice != null;
      if (wants && sel.rev !== row.rev) throw new AppError(409, 'selection_stale', '卡已更新，选择未保存，请刷新后重选', undefined, { card: cardView(row) });
      if (wants) selected = replySelections(cardView(row), sel);
      comment = { text: split.text, ...selected };
    }
    const text = split.text;
    const ticket = db.prepare('SELECT * FROM nweb_collab_ticket WHERE id=?').get(row.ticket_id);
    if (['done', 'dropped'].includes(ticket.state)) throw new AppError(409, 'card_not_pending', '工单已结束');
    const t = now();
    const prior = holdOf(id);
    const decision = prior?.decision ?? comment?.decision ?? (!prior && body.label === 'fix' ? 'fix' : null);
    const neutral = !decision && Boolean(comment || prior?.intent === 'comment');
    const label = decision ?? (neutral ? null : body.label ?? prior?.label ?? 'fix');
    const item = { text, input: body.input ?? 'text', msgUid: body.msgUid ?? null, at: iso(t) };
    const details = { ...(decision ? { decision } : neutral ? { intent: 'comment' } : {}), ...(comment?.picks ? { picks: comment.picks } : {}), ...(comment?.choice ? { choice: comment.choice } : {}), ...(comment?.notes ? { notes: comment.notes } : {}) };
    const hold = prior ? { ...prior, label, items: [...prior.items, item], ...details } : { at: iso(t), text, label, items: [item], ...details };
    store.setState(holdKey(id), hold);
    if (!prior) {
      db.prepare("UPDATE nweb_collab_card SET state='held',rev=rev+1 WHERE id=?").run(id);
      db.prepare('UPDATE nweb_collab_ticket SET waiting=?,rev=rev+1,updated_ms=? WHERE id=?')
        .run(JSON.stringify({ who: 'pm', note: '已回复，PM 处理中', since: iso(t) }), t, ticket.id);
    }
    if (!body.withSay) addVaultDrop(store, split.secrets, { ctx: { kind: 'card', id }, source: 'card_hold' });
    // T-350: an explicit fix (or the legacy hold path) sends released wishes back to 定案.
    const wishBack = label !== 'pass' && !neutral ? store.onCardHold?.({ card: row, text, first: !prior }) : null;
    if (!body.withSay) store.enqueue({
      kind: 'card_hold',
      dedupe: `hold:${id}:${body.clientId}`,
      ctx: { kind: 'card', id, cardKind: row.kind, ticket: ticket.id, project: ticket.project_id, title: ticket.title },
      payload: { hold: { text: comment ? text : redactText(text, { max: 600 }), label: hold.label, input: item.input, first: !prior, cardRev: row.rev, checklist: checksOf(id), ...details, ...(wishBack ? { wishBack } : {}) } },
    });
    db.prepare("INSERT INTO nweb_collab_event (at_ms,actor,obj_kind,obj_id,action,detail) VALUES (?,'owner','card',?,'held',?)")
      .run(t, id, JSON.stringify({ clientId: body.clientId, ...(decision ? { decision } : neutral ? { intent: 'comment' } : {}) }));
    return {
      version: store.bumpVersion(),
      card: cardView(db.prepare('SELECT * FROM nweb_collab_card WHERE id=?').get(id)),
      ticket: ticketView(ticket.id),
      reason: 'card_held',
    };
  }
  // T-144: the Owner's tick on one item of a card. Only a mark for himself: it never answers the card and does not change its rev.
  function checkCard(id, body) {
    return store.tx(() => {
      const row = db.prepare('SELECT * FROM nweb_collab_card WHERE id=?').get(id);
      if (!row) throw missing();
      if (row.state !== 'pending') throw new AppError(409, row.state === 'held' ? 'card_held' : 'card_not_pending', '这张卡不能再勾选', undefined, { card: cardView(row) });
      const item = cardChecklist(row).find(i => i.id === body?.item);
      if (!item) throw bad('item', '没有这一项');
      if (typeof body.checked !== 'boolean') throw bad('checked', '必须为布尔值');
      const marks = { ...(store.getState(`checks:${id}`) ?? {}) };
      if (body.checked) marks[item.id] = item.text; else delete marks[item.id];
      store.setState(`checks:${id}`, marks);
      const version = store.bumpVersion();
      publish(version, 'card_changed', 'cards', id);
      return { version, card: cardView(row) };
    });
  }
  // A voice message holds the card at once with a placeholder; when the transcript arrives the Owner's words are replaced in place,
  // the item keeps its msgUid (link to the original voice message).
  function updateHoldText(msgUid, text) {
    if (!text) return;
    for (const r of db.prepare("SELECT key,value FROM nweb_collab_state WHERE key LIKE 'hold:%'").all()) {
      const hold = JSON.parse(r.value);
      const item = hold.items?.find(i => i.msgUid === msgUid);
      if (!item || item.text === text) continue;
      const first = hold.items[0] === item;
      item.text = text; item.transcribed = true;
      if (first) hold.text = text;
      store.setState(r.key, hold);
      store.bumpVersion();
    }
  }
  // CLI contract: POST /cards/:id/settle {opId, ok}; ok true = pass, false = rework.
  function settleCard(id, body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new AppError(400, 'bad_request', '请求格式不对');
    // decision=reopen (nweb-pm card settle --reopen) goes to finalizeCard as is; without it ok decides, as before.
    if (body.decision !== undefined) {
      if (body.decision !== 'reopen' || body.ok !== undefined) throw bad('decision', '只能是 reopen，且不能同时带 ok');
      return finalizeCard(id, body);
    }
    if (typeof body.ok !== 'boolean') throw bad('ok', '需要 true 或 false');
    const { ok, ...rest } = body;
    return finalizeCard(id, { ...rest, decision: ok ? 'pass' : 'rework' });
  }
  // PM-only (the route lives on the PM API). decision: pass = the Owner's words recorded as an original pass; rework = the
  // reject path; reopen = back to the Owner. A held card is the only thing it accepts.
  function finalizeCard(id, body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new AppError(400, 'bad_request', '请求格式不对');
    const decision = body.decision;
    if (!['pass', 'rework', 'reopen'].includes(decision)) throw bad('decision', 'pass / rework / reopen');
    if (body.text != null && (typeof body.text !== 'string' || [...body.text].length > 600)) throw bad('text', '长度不合规');
    return store.tx(() => {
      const row = db.prepare('SELECT * FROM nweb_collab_card WHERE id=?').get(id);
      if (!row) throw missing();
      if (row.state !== 'held') throw new AppError(409, 'card_not_held', '这张卡没有被暂时退回', undefined, { card: cardView(row) });
      const hold = holdOf(id) ?? { at: null, text: null, items: [] };
      let result;
      if (decision === 'reopen') {
        const t = now();
        db.prepare("UPDATE nweb_collab_card SET state='pending',rev=rev+1 WHERE id=?").run(id);
        const ticket = db.prepare('SELECT * FROM nweb_collab_ticket WHERE id=?').get(row.ticket_id);
        db.prepare('UPDATE nweb_collab_ticket SET waiting=?,rev=rev+1,updated_ms=? WHERE id=?')
          .run(JSON.stringify({ who: 'owner', note: null, since: iso(t) }), t, ticket.id);
        db.prepare("INSERT INTO nweb_collab_event (at_ms,actor,obj_kind,obj_id,action,detail) VALUES (?,'pm','card',?,'card_finalized',?)")
          .run(t, id, JSON.stringify({ decision }));
        result = { version: store.bumpVersion(), card: cardView(db.prepare('SELECT * FROM nweb_collab_card WHERE id=?').get(id)), ticket: ticketView(ticket.id), reason: 'card_changed' };
      } else {
        const pass = decision === 'pass';
        const picks = body.picks ?? hold.picks, choice = body.choice ?? hold.choice;
        const answer = { clientId: body.opId, rev: row.rev, ok: pass, picks, choice };
        const card = cardView(row);
        // The Owner's selection is never replaced by a recommended value: a pass on yesno/choice needs picks/choice from the caller.
        if (pass && body.text != null) answer.text = body.text;
        if (!pass) answer.text = body.text?.trim() ? body.text : hold.text ?? '需要修改';
        result = answerBody(id, answer, { decision, heldText: hold.text, heldAt: hold.at, label: hold.label ?? (pass ? 'pass' : 'fix'), items: hold.items ?? [], notes: hold.notes });
        result.reason = 'card_answered';
      }
      db.prepare('DELETE FROM nweb_collab_state WHERE key=?').run(holdKey(id));
      publish(result.version, result.reason, 'cards', id);
      const { reason, ...visible } = result;
      return visible;
    });
  }
  return {
    ...views,
    createIdea,
    ideaAction,
    getIdea,
    replyCard,
    holdCard,
    checkCard,
    checksOf,
    updateHoldText,
    finalizeCard,
    settleCard,
    publish,
  };
}
