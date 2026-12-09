import { AppError } from '../../../../server/errors.mjs';
import { badField } from './views.mjs';

// The conversation pointer and per-message history change inside the caller's write transaction.
export function createRestates({ store, chat, enabled, log }) {
  const timers = new Map();
  const pending = conv => store.getState(`pendingRestate:${conv}`);
  const stateOf = id => store.getState(`restate:${id}`);
  function view(id, conv) {
    const state = stateOf(id);
    if (!state) return {};
    return { restateState: state, ...(state === 'executed' && conv && pending(conv)?.id === id ? { restateCanConfirm: true } : {}) };
  }
  function validate(value, kind = 'reply') {
    if (value !== undefined && (typeof value !== 'boolean' || kind !== 'reply')) throw badField('restate');
  }
  function finish(p, state, keep = false) {
    store.setState(`restate:${p.id}`, state);
    if (!keep) store.db.prepare('DELETE FROM nweb_collab_state WHERE key=?').run(`pendingRestate:${p.conv}`);
    store.afterCommit(() => { clearTimeout(timers.get(p.id)); timers.delete(p.id); chat.refreshMessage(p.id); });
  }
  function notifyTimeout(p) {
    // No owner message, fake confirmation or authorization. Only notify the original listener.
    store.enqueue({ kind: 'say', dedupe: `restate_timeout:${p.id}`, ctx: { ...p.ctx, ...(p.route ? { conv: p.route } : {}) },
      payload: { say: { msgUid: null, convUid: p.conv, input: 'system', intent: 'restate_timeout', restateMessageId: p.id,
        replyTo: p.id, source: 'system', userAuthorized: false, text: '系统：5 分钟未回应。仅按复述中已获授权的范围执行；超时不是本人确认。删除或覆盖用户数据、花钱、对外发布、改变已确认范围等须本人明确授权的事项，不因超时自动执行。', files: [], voice: null } } });
  }
  function check(p) {
    store.tx(() => {
      const current = pending(p.conv);
      if (current?.id !== p.id || stateOf(p.id) !== 'pending') return;
      if (enabled() && current.due <= store.now()) {
        notifyTimeout(current);
        // Stop the deadline without removing the latest confirmation target.
        finish(current, 'executed', true);
      } else store.afterCommit(() => schedule(current, Math.max(1000, current.due - store.now())));
    });
  }
  function schedule(p, delay = Math.max(1, p.due - store.now())) {
    clearTimeout(timers.get(p.id));
    const timer = setTimeout(() => {
      timers.delete(p.id);
      try { check(p); } catch { log('restate timeout failed; retrying'); schedule(p, 1000); }
    }, delay);
    timer.unref?.(); timers.set(p.id, timer);
  }
  function recover() {
    // Older releases cleared the pointer at timeout. Rank ALL restatements first:
    // even a later confirmed, answered or recalled one supersedes the old button.
    store.tx(() => {
      const rows = store.db.prepare(`WITH ranked AS (
        SELECT m.uid AS id, m.conv_id, m.recalled_ms, s.value,
          row_number() OVER (PARTITION BY m.conv_id ORDER BY m.seq DESC) AS position
        FROM nweb_collab_state s JOIN nweb_chat_msg m ON m.uid=substr(s.key,9)
        WHERE s.key GLOB 'restate:*'
      ) SELECT r.id, c.uid AS conv, i.ctx FROM ranked r
        JOIN nweb_chat_conv c ON c.id=r.conv_id
        JOIN nweb_collab_inbox i ON i.dedupe='restate_timeout:' || r.id
        WHERE r.position=1 AND r.value='"executed"' AND r.recalled_ms IS NULL
          AND NOT EXISTS (SELECT 1 FROM nweb_collab_state p WHERE p.key='pendingRestate:' || c.uid)`).all();
      for (const row of rows) {
        const { conv: route, ...ctx } = JSON.parse(row.ctx);
        store.setState(`pendingRestate:${row.conv}`, { conv: row.conv, id: row.id, ctx, route: route ?? null });
      }
    });
    for (const row of store.db.prepare("SELECT value FROM nweb_collab_state WHERE key GLOB 'pendingRestate:*'").all()) {
      const p = JSON.parse(row.value);
      if (stateOf(p.id) !== 'pending') continue;
      if (p.due <= store.now()) check(p); else schedule(p);
    }
  }
  function open(conv, id, ctx, route = null) {
    respond(conv, true);
    const p = { conv, id, ctx, route, due: store.now() + 5 * 60_000 };
    store.setState(`pendingRestate:${conv}`, p);
    store.setState(`restate:${id}`, 'pending');
    store.afterCommit(() => schedule(p));
  }
  function confirmation(conv, id) {
    const p = pending(conv);
    if (!p || p.id !== id) throw new AppError(409, 'restate_not_pending', '这条复述已不待确认');
    // A click at the deadline can reach the server before the timer callback.
    if (stateOf(id) === 'pending' && p.due <= store.now()) notifyTimeout(p);
    finish(p, 'confirmed');
    return p.ctx;
  }
  function respond(conv, replaced = false) {
    const p = pending(conv);
    if (!p) return;
    if (stateOf(p.id) === 'executed') {
      if (replaced) finish(p, 'executed');
    } else if (p.due <= store.now()) {
      notifyTimeout(p);
      finish(p, 'executed', !replaced);
    } else finish(p, 'responded');
  }
  const stop = () => { for (const timer of timers.values()) clearTimeout(timer); timers.clear(); };
  return { validate, view, open, confirmation, respond, recover, stop };
}
