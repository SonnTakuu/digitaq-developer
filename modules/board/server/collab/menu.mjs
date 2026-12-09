import { AppError } from '../../../../server/errors.mjs';
import { badField, missing } from './views.mjs';
import { object } from './validate.mjs';

// T-183: tappable options under one agent message, in any of the three conversations (PM, Supervisor, advisor).
// The gateway's slash-command pickers (/model, /reasoning ...) draw with these. One tap per message; the tap goes into
// that conversation's inbox as kind 'pick' with pick.menu = true, so the listener (devboard plugin or advisor bridge)
// handles it itself instead of handing it to the agent. State: nweb_collab_state "menu:<msgUid>".
export const MAX_OPTIONS = 12;
const key = uid => `menu:${uid}`;

export function parseOptions(v) {
  if (v == null) return null;
  if (!Array.isArray(v) || v.length < 1 || v.length > MAX_OPTIONS) throw new AppError(422, 'bad_options', `选项须为 1–${MAX_OPTIONS} 个`);
  const seen = new Set();
  return v.map((o, i) => {
    object(o, `options[${i}]`);
    if (typeof o.key !== 'string' || !/^[A-Za-z0-9_.:-]{1,64}$/.test(o.key) || seen.has(o.key)) throw new AppError(422, 'bad_options', `选项 ${i + 1} 的 key 不对或重复`);
    if (typeof o.label !== 'string' || !o.label.trim() || [...o.label].length > 40) throw new AppError(422, 'bad_options', `选项 ${i + 1} 的 label 须为 1–40 字`);
    if (o.on != null && typeof o.on !== 'boolean') throw badField(`options[${i}].on`);
    seen.add(o.key);
    return { key: o.key, label: o.label, ...(o.on ? { on: true } : {}) };
  });
}

export function createMenu({ store, hub, ownerId, now = Date.now }) {
  // ctx: the inbox ctx a tap is filed under ({ kind:'none' } + conv / adv for the Supervisor and advisor conversations)
  const save = (msgUid, options, ctx) => store.setState(key(msgUid), { options, ctx, picked: null, atMs: now() });
  const view = (msgUid, m = store.getState(key(msgUid))) => (!m ? null : { msgUid, options: m.options, picked: m.picked });
  function pick(msgUid, body) {
    object(body);
    if (typeof msgUid !== 'string') throw missing();
    return store.tx(() => {
      const m = store.getState(key(msgUid));
      if (!m) throw missing();
      const opt = typeof body.optionKey === 'string' ? m.options.find(o => o.key === body.optionKey) : null;
      if (!opt) throw badField('optionKey');
      if (m.picked) {
        if (m.picked === opt.key) return { changed: false, menu: view(msgUid, m) };
        throw new AppError(409, 'already_picked', '这条消息的选项已经点过了');
      }
      m.picked = opt.key;
      store.setState(key(msgUid), m);
      const { seq } = store.enqueue({ kind: 'pick', dedupe: `menu:${msgUid}`, ctx: m.ctx,
        payload: { pick: { msgId: msgUid, optionKey: opt.key, optionLabel: opt.label, ...(m.ctx.conv === 'review' ? { itemId:m.ctx.itemId } : { menu:true }) } } });
      store.bumpVersion();
      const out = view(msgUid, m);
      store.afterCommit(() => hub?.publish([ownerId], 'collab.menu', { msgUid, picked: m.picked }, { durable: false }));
      return { changed: true, seq, menu: out };
    });
  }
  return { save, view, pick };
}
