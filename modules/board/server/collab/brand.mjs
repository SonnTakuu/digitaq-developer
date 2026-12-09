import { AppError } from '../../../../server/errors.mjs';
import { badField } from './views.mjs';
import { object, array, text } from './validate.mjs';

// T-371 品牌卡：每张工单一张品牌表，存在 nweb_collab_state 的 "brand:<工单号>"，每次写 rev 加一、记 by。
// 写法照 advdoc.mjs：{baseRev, ops:[{key, field, value}]}，baseRev 落后 → 409 带当前表。
// 用户（owner）只能写 decision、decided 和图片的 pick；其余字段只有 agent 令牌（advisor、pm）能写。
// 某一行第一次变成 decided=true：同一事务里往这张卡绑的品牌顾问对话（没有就往 PM 收件箱）投一条收件 {brand:{ticket, key, decision}}。
export const BRAND_ROWS = [
  ['family', '家族名'], ['mark-text', '标识上的字'], ['account', '账户叫法'], ['login-lines', '登录入口两行'],
  ['signup-signout', '注册与退出'], ['member-admin', '成员与管理员'], ['assistant-name', '助理名字'], ['assistant-voice', '助理性格口吻'],
  ['page-names', '各功能页叫法'], ['tagline', '口号或副标题'], ['logo-color', '标识与主题色'], ['i18n', '各语言写法'],
  ['invite', '邀请的话'], ['empty-state', '空白页的话'], ['notify-sign', '通知署名'], ['app-name-icon', 'App 名与图标'],
];
const ROW_FIELDS = ['label', 'current', 'suggest', 'reason', 'decision', 'decided'];
const OWNER_FIELDS = ['decision', 'decided', 'pick'];
const MAX_OPS = 200;
const key = ticket => `brand:${ticket}`;

export function createBrand({ store, hub, advisor, ownerId, now = Date.now }) {
  const read = ticket => store.getState(key(ticket));
  const stale = cur => new AppError(409, 'stale_rev', '表已经被别人改过了，刷新后再改', undefined, { doc: cur });

  function get(ticket) {
    const doc = read(ticket);
    if (!doc) throw new AppError(404, 'brand_not_found', '这张品牌表还没建');
    return doc;
  }

  // who = { by: 'owner' | <agent 名> }。表不存在时 baseRev 0 的 agent 写入即建表（seed，可带 product）。
  function patch(ticket, body, who) {
    object(body);
    const owner = who.by === 'owner';
    let cur = read(ticket);
    if (!Number.isSafeInteger(body.baseRev) || body.baseRev < 0) throw badField('baseRev', '要是不小于 0 的整数');
    if (!cur) {
      if (owner) throw new AppError(404, 'brand_not_found', '这张品牌表还没建');
      if (body.baseRev !== 0) throw stale(cur);
      cur = { rev: 0, ticket, product: text(body.product, 'product', 80) ?? null, rows: BRAND_ROWS.map(([k, label]) => ({ key: k, label, current: '', suggest: '', reason: '', decision: '', decided: false, by: null, at: null })), images: [], by: null, at: null };
    } else if (body.baseRev !== cur.rev) throw stale(cur);
    const ops = array(body.ops ?? [], 'ops', MAX_OPS).map((o, i) => object(o, `ops[${i}]`));
    const doc = structuredClone(cur);
    const at = new Date(now()).toISOString();
    const changed = [], decided = [];
    if (body.product != null && !owner) doc.product = text(body.product, 'product', 80);
    for (const [i, o] of ops.entries()) {
      const field = o.field;
      if (owner && !OWNER_FIELDS.includes(field)) throw new AppError(403, 'not_allowed', '这一项只有顾问能改，你可以写你的决定');
      if (field === 'pick') {
        const img = doc.images.find(x => x.fileId === o.key);
        if (!img) throw badField(`ops[${i}].key`, '没有这张图');
        if (![true, false, null].includes(o.value)) throw badField(`ops[${i}].value`, '要 true、false 或 null');
        Object.assign(img, { pick: o.value, by: who.by, at });
      } else if (field === 'image') {
        const v = object(o.value, `ops[${i}].value`);
        const img = { fileId: text(o.key, `ops[${i}].key`, 80, true), caption: text(v.caption, 'caption', 200) ?? '', rowKey: v.rowKey ?? null, pick: null, by: who.by, at };
        const old = doc.images.findIndex(x => x.fileId === img.fileId);
        if (old >= 0) doc.images[old] = img; else doc.images.push(img);
      } else {
        const row = doc.rows.find(r => r.key === o.key);
        if (!row) throw badField(`ops[${i}].key`, '没有这一行');
        if (!ROW_FIELDS.includes(field)) throw badField(`ops[${i}].field`, `只能是 ${[...ROW_FIELDS, 'pick', 'image'].join('／')}`);
        if (field === 'decided') {
          if (typeof o.value !== 'boolean') throw badField(`ops[${i}].value`, '要 true 或 false');
          if (o.value && !row.decided) decided.push(row);
        } else row[field] = text(o.value, field, 2000) ?? '';
        if (field === 'decided') row.decided = o.value;
        Object.assign(row, { by: who.by, at });
      }
      changed.push({ key: o.key, field, by: who.by });
    }
    doc.rev = cur.rev + 1; doc.by = who.by; doc.at = at;
    return store.tx(() => {
      store.setState(key(ticket), doc);
      for (const row of decided) {
        const bound = advisor.list().find(a => a.kind === 'brand' && a.ticket === ticket && a.state === 'open');
        store.enqueue({ kind: 'brand', dedupe: `brand:${ticket}:${row.key}:${doc.rev}`,
          ctx: bound ? { kind: 'none', conv: 'advisor', adv: bound.id } : { kind: 'ticket', id: ticket },
          payload: { brand: { ticket, key: row.key, decision: row.decision } } });
      }
      store.afterCommit(() => hub?.publish([ownerId], 'collab.brand', { ticket, rev: doc.rev, changed }, { durable: false }));
      store.bumpVersion();
      return { doc };
    });
  }

  return { get, patch };
}
