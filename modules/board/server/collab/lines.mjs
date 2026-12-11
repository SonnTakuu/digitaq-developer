import { redactText } from '../work/redact.mjs';
import { ownerSplit, addVaultDrop } from './owner-text.mjs';
import { AppError } from '../../../../server/errors.mjs';

// Process-local chat hooks. Integration must validate membership and conversation type.
export function createCollabLines({ store, config }) {
  const { db, now } = store;
  const view = (r) => ({
    msgUid: r.msg_uid,
    convUid: r.conv_uid,
    who: r.who,
    ctx: { kind: r.ctx_kind, ...(r.ctx_id ? { id: r.ctx_id } : {}) },
    project: r.project_id,
    input: r.input,
    text: r.text,
    at: new Date(r.created_ms).toISOString(),
    recalled: r.recalled_ms != null,
    inboxSeq: r.inbox_seq,
  });
  // The Supervisor conversation's inbox items carry ctx.conv = 'supervisor' (PM items stay untouched).
  const convTag = convUid => (convUid != null && convUid === store.getState('reviewConvUid') ? { conv: 'review' } : convUid != null && convUid === store.getState('supervisorConvUid') ? { conv: 'supervisor' } : convUid != null && store.getState(`adv:${convUid}`) ? { conv: 'advisor', adv: convUid } : {});
  // T-350: his words to the PM go through the wish intake — not card replies (card_reply / card_hold), not the
  // restate confirmation, not the Supervisor or advisor conversations. An explicit wish intent always does.
  const wishable = ({ ctx, convUid, intent }) => intent === 'wish' || (intent !== 'confirm_restate'
    && ctx.kind !== 'card' && !convTag(convUid).conv);
  function created(
    {
      msgUid,
      convUid,
      ctx = { kind: 'none' },
      project = null,
      input = 'text',
      text = null,
      who = 'owner',
      intent = null,
      restateMessageId,
      files = [],
      voice = null,
      replyTo = null,
      reviewCtx = null,
      from = null,
      doc = null,
      checklist = null,
    },
  ) {
    return store.tx(() => {
      const existing = db.prepare(
        'SELECT * FROM nweb_collab_line WHERE msg_uid=?',
      ).get(msgUid);
      if (existing) return view(existing);
      const clean = text == null ? null : who === 'owner'
        ? redactText(text, { max: 2000 }) : [...text].slice(0, 2000).join('');
      // T-270: the PM gets his words as typed (masked on ack); the stored line stays masked.
      // T-248: except what looks like a secret — that goes only to the vault on the Mac (addVaultDrop below).
      const split = text != null && who === 'owner' ? ownerSplit(text, { max: 2000 }) : null;
      const said = text == null ? null : split ? split.text : clean;
      let seq = null;
      if (who === 'owner' && (reviewCtx || config.collab.intake === 'inbox')) {
        let contextRow = null;
        if (ctx.kind === 'project') {
          contextRow = db.prepare('SELECT id AS project, name AS title FROM nweb_collab_project WHERE id=?').get(ctx.id);
        } else if (ctx.kind === 'ticket') {
          contextRow = db.prepare('SELECT project_id AS project, title FROM nweb_collab_ticket WHERE id=?').get(ctx.id);
        } else if (ctx.kind === 'idea') {
          contextRow = db.prepare('SELECT project_id AS project, title FROM nweb_collab_idea WHERE id=?').get(ctx.id);
        } else if (ctx.kind === 'card') {
          contextRow = db.prepare('SELECT t.project_id AS project, t.title FROM nweb_collab_card c JOIN nweb_collab_ticket t ON t.id=c.ticket_id WHERE c.id=?').get(ctx.id);
        }
        seq = store.enqueue({
          kind: 'say',
          dedupe: `say:${msgUid}`,
          ctx: { ...ctx, project: contextRow?.project ?? null, title: contextRow?.title == null ? null : redactText(contextRow.title), ...convTag(convUid), ...reviewCtx, ...(from ? { from } : {}) },
          payload: {
            say: {
              msgUid,
              convUid,
              input,
              text: said,
              intent,
              ...(restateMessageId ? { restateMessageId } : {}),
              voice,
              files,
              replyTo,
              ...(doc ? { doc } : {}),
              ...(checklist ? { checklist } : {}),
            },
          },
        }).seq;
        addVaultDrop(store, split?.secrets, { ctx, conv: convTag(convUid).conv ?? null, seq, msgUid, source: 'say' });
        // T-350: a wish gets the program's classify / dedupe / track before the PM restates it.
        // 产品决定: no「许愿：」needed — every word of his to the PM is judged; the PM decides if it is a wish.
        if (wishable({ ctx, convUid, intent })) store.onWish?.({ seq, text: said, project: contextRow?.project ?? project, files });
      }
      db.prepare(
        'INSERT INTO nweb_collab_line (msg_uid,conv_uid,who,ctx_kind,ctx_id,project_id,input,text,created_ms,inbox_seq) VALUES (?,?,?,?,?,?,?,?,?,?)',
      )
        .run(
          msgUid,
          convUid,
          who,
          ctx.kind,
          ctx.id ?? null,
          project,
          input,
          clean,
          now(),
          seq,
        );
      return view(
        db.prepare('SELECT * FROM nweb_collab_line WHERE msg_uid=?').get(
          msgUid,
        ),
      );
    });
  }
  // Keep the original review binding on edit/recall events rather than retargeting the latest report.
  function changeContext(row) {
    if (row.conv_uid === store.getState('reviewConvUid')) return JSON.parse(db.prepare('SELECT ctx FROM nweb_collab_inbox WHERE seq=?').get(row.inbox_seq).ctx);
    return { kind: row.ctx_kind, id: row.ctx_id, ...convTag(row.conv_uid) };
  }
  function edited(msgUid, text, changeId, groupedVoiceState = null) {
    return store.tx(() => {
      const row = db.prepare('SELECT * FROM nweb_collab_line WHERE msg_uid=?')
        .get(msgUid);
      if (!row) throw new AppError(404, 'not_found', '没有这条对话');
      const clean = redactText(text, { max: 2000 });
      const split = row.who === 'owner' ? ownerSplit(text, { max: 2000 }) : null;
      const said = split ? split.text : clean;
      if (row.inbox_seq != null) addVaultDrop(store, split?.secrets, { ctx: { kind: row.ctx_kind, id: row.ctx_id }, conv: convTag(row.conv_uid).conv ?? null, seq: row.inbox_seq, msgUid, source: 'say_edit' });
      db.prepare('UPDATE nweb_collab_line SET text=? WHERE msg_uid=?').run(
        clean,
        msgUid,
      );
      // T-350: a voice line is judged once its transcript arrives (it had no words when it was sent).
      const lateWish = () => {
        if (row.who !== 'owner' || row.input !== 'voice' || row.inbox_seq == null || !said?.trim()) return;
        const first = JSON.parse(db.prepare('SELECT payload FROM nweb_collab_inbox WHERE seq=?').get(row.inbox_seq)?.payload ?? '{}').say;
        if (!first || first.wish || !wishable({ ctx: { kind: row.ctx_kind }, convUid: row.conv_uid, intent: first.intent })) return;
        store.onWish?.({ seq: row.inbox_seq, text: said, project: row.project_id, files: first.files ?? [] });
      };
      // AUD 12-11 (seq=931): a grouped voice item is rewritten in place only while it is still unread ('new').
      // Once the PM has taken or finished it (it saw the voice without words), the late transcript must reach
      // the PM as its own say_edit -- an in-place rewrite of a finished item is never read again.
      const groupedRow = groupedVoiceState && row.inbox_seq != null
        ? db.prepare('SELECT state,payload FROM nweb_collab_inbox WHERE seq=?').get(row.inbox_seq) : null;
      if (groupedRow) {
        const payload = JSON.parse(groupedRow.payload);
        payload.say.text = said;
        payload.say.voice.transcript = groupedVoiceState;
        db.prepare('UPDATE nweb_collab_inbox SET payload=? WHERE seq=?').run(JSON.stringify(payload), row.inbox_seq);
        lateWish();
      }
      if (groupedRow && (groupedRow.state === 'new' || !['done', 'empty'].includes(groupedVoiceState))) {
        // still unread (the PM will read the rewritten item itself), or no words arrived (failed / timeout): nothing to send
      } else if (row.who === 'owner' && row.inbox_seq != null) {
        if (!groupedRow) lateWish();
        store.enqueue({
          kind: 'say_edit',
          dedupe: `say_edit:${msgUid}:${changeId}`,
          ctx: changeContext(row),
          payload: {
            of: row.inbox_seq,
            say: {
              ...JSON.parse(
                db.prepare('SELECT payload FROM nweb_collab_inbox WHERE seq=?')
                  .get(row.inbox_seq)?.payload ?? '{}',
              ).say,
              msgUid,
              convUid: row.conv_uid,
              input: row.input,
              text: said,
              ...(row.input === 'voice'
                ? {
                  voice: {
                    durationMs: JSON.parse(
                      db.prepare(
                        'SELECT payload FROM nweb_collab_inbox WHERE seq=?',
                      ).get(row.inbox_seq)?.payload ?? '{}',
                    ).say?.voice?.durationMs,
                    transcript: clean ? 'done' : 'empty',
                  },
                }
                : {}),
            },
          },
        });
      }
      return view(
        db.prepare('SELECT * FROM nweb_collab_line WHERE msg_uid=?').get(
          msgUid,
        ),
      );
    });
  }
  function recalled(msgUid, changeId) {
    return store.tx(() => {
      const row = db.prepare('SELECT * FROM nweb_collab_line WHERE msg_uid=?')
        .get(msgUid);
      if (!row) throw new AppError(404, 'not_found', '没有这条对话');
      db.prepare('UPDATE nweb_collab_line SET recalled_ms=? WHERE msg_uid=?')
        .run(now(), msgUid);
      if (row.who === 'owner' && row.inbox_seq != null) {
        store.enqueue({
          kind: 'say_recall',
          dedupe: `say_recall:${msgUid}:${changeId}`,
          ctx: changeContext(row),
          payload: { of: row.inbox_seq },
        });
      }
      return view(
        db.prepare('SELECT * FROM nweb_collab_line WHERE msg_uid=?').get(
          msgUid,
        ),
      );
    });
  }
  function list({ kind, id, before = null, limit = 50 }) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new AppError(400, 'bad_field', 'limit 不合规');
    }
    const beforeMs = before == null
      ? Number.MAX_SAFE_INTEGER
      : Date.parse(before);
    if (!Number.isFinite(beforeMs)) {
      throw new AppError(400, 'bad_field', 'before 不合规');
    }
    const rows = db.prepare(
      'SELECT * FROM nweb_collab_line WHERE ctx_kind=? AND ctx_id IS ? AND created_ms<? ORDER BY created_ms DESC,msg_uid DESC LIMIT ?',
    ).all(kind, id, beforeMs, limit + 1);
    return { lines: rows.slice(0, limit).map(view), more: rows.length > limit };
  }
  return { created, edited, recalled, list };
}
