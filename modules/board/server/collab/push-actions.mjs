// T-088: buttons for a card notification, answerable from the lock screen or Apple Watch.
//
// Apple Watch shows at most four custom actions in a notification's long look
// (HIG Notifications, watchOS), and a double tap on Series 9 / Ultra 2 and later
// runs the first nondestructive action (UNNotificationCategory). So the list is
// capped at four, the recommended answer goes first, and the last slot is the
// typed/dictated reply to the PM chat. Labels match the card in the web client
// (dict cb.r.*). The app's notification service extension turns `acts` into a
// per-card UNNotificationCategory; the app answers with the existing
// POST /api/collab/cards/:id/reply using the shell's login session.
import { redactLine } from '../work/redact.mjs';

export const MAX_ACTIONS = 4;
const REPLY = { t: '回复', ph: '说给 PM…' };
const OPEN = { t: '打开看板', open: true };
const LABELS = {
  pass: ['通过', '要修改…', '一句话说哪里要改'],
  approve: ['批准放出', '先别放…', '为什么先别放、要先改什么'],
  done: ['已完成', '无法继续：阻塞…', '请说明阻塞的步骤及具体现象'],
  close: ['用上了，结单', '还差…', '还差什么'],
};
const clip = (value, max) => {
  const chars = [...redactLine(String(value ?? ''), { max: 200 }).replace(/\s+/g, ' ').trim()];
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : chars.join('');
};

/** Answer buttons for one card view (service.cardView), without the reply slot. `room`: how many fit (notification default). */
export function cardButtons(card, { room = MAX_ACTIONS - 1 } = {}) {
  const reply = card.reply ?? {};
  const mode = reply.mode;
  if (mode === 'choice') {
    const options = [...(reply.options ?? [])].sort((a, b) => Number(Boolean(b.rec)) - Number(Boolean(a.rec)));
    const buttons = options.map(o => ({ t: clip(o.title, 24), ok: true, choice: o.key }));
    return buttons.length <= room ? buttons : [...buttons.slice(0, room - 1), OPEN];
  }
  if (card.kind === 'release' && mode === 'approve') return labelled('pass');
  if (card.kind === 'dev' && mode === 'pass') return labelled('approve');
  if (LABELS[mode]) return labelled(mode);
  return [OPEN]; // yesno (several questions) and upload need the board
}
function labelled(mode) {
  const [yes, no, ph] = LABELS[mode];
  return [{ t: yes, ok: true }, { t: no, ok: false, input: true, ph }];
}

/**
 * The `native` part of a card notification: category, the card's buttons with
 * stable ids, and where a reply goes (the card's PM conversation, as a note on
 * the card, so it does not count as a "fix" answer).
 */
export function cardNative(card, convUid) {
  const acts = cardButtons(card).map((a, i) => ({ id: `${card.id}:${i}`, ...a }));
  acts.push({ id: `${card.id}:r`, input: true, ...REPLY });
  return {
    category: 'dd.reply',
    mutable: true,
    card: { id: card.id, rev: card.rev, acts },
    reply: { conv: convUid, ref: { kind: 'card', id: card.id, noteOnly: true } },
  };
}

/**
 * T-088 step 2, the Apple Watch app: the board numbers, every card waiting for him with its
 * buttons (the app has room for all choices; yesno and upload cards still say "open the board"),
 * and the home PM conversation its dictated messages go to.
 */
export function watchActions(c) {
  if (c.state !== 'pending') return [];
  return cardButtons(c, { room: Infinity }).map((a, i) => ({ id: `${c.id}:${i}`, ...a,
    ...(a.choice ? { t: c.reply.options.find(o => o.key === a.choice).title } : {}),
    ...(a.ok === false ? { label: revisionLabel(c) } : {}) }));
}
export function watchView({ state, board, conv }) {
  const titles = new Map(board.tickets.map(t => [t.id, t.title]));
  const cards = board.cards.filter(c => c.state === 'pending').map(c => ({
    id: c.id, rev: c.rev, kind: c.kind, ticket: c.ticket, title: clip(titles.get(c.ticket) ?? '', 80), todo: clip(c.todo ?? '', 200),
    // T-137: the watch sends the "no" answer as a voice message bound to the card, the same collabRef the web sends.
    acts: watchActions(c),
  }));
  return { state, conv, cards };
}
/** Same as the web card's 「要修改」 label (frontend cbRevisionLabel). */
function revisionLabel(c) {
  const mode = c.reply?.mode;
  return mode === 'done' ? 'stuck' : mode === 'close' ? 'lack' : mode === 'choice' ? 'neither' : c.kind === 'dev' || c.kind === 'release' ? 'hold' : 'fix';
}

/** Several cards in one notification: no answer buttons, only a reply to the home PM chat. */
export function batchNative(convUid) {
  return { category: 'dd.reply', reply: { conv: convUid } };
}
