import { createHash } from 'node:crypto';
import { AppError } from '../../../../server/errors.mjs';
import { text } from './validate.mjs';
import { parseOptions } from './menu.mjs';
import { badField, missing } from './views.mjs';

const conflict = () => new AppError(409, 'review_conflict', '编号已用于另一份内容');
const identifier = (value, field) => {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_.:-]{1,128}$/.test(value)) throw badField(field);
  return value;
};
export function createReview({ store, chat, lines, menu, ownerId }) {
  const view = id => store.getState(`review:msg:${id}`);
  const convUid = () => store.tx(() => {
    const prior = store.getState('reviewConvUid');
    if (prior) return prior;
    const id = chat.createAssistantConv(ownerId, { title: '运行效率外部审查', bot: chat.projectBot(), suppressCollab: true }).conversation.id;
    store.setState('reviewConvUid', id);
    return id;
  });
  function send(key, body, anchor) {
    const conv = convUid();
    const { message } = chat.sendReview({ conversationId: conv, type: 'text', text: body,
      quiet: true, replyToMessageId: anchor, clientId: `rv-${createHash('sha256').update(key).digest('hex').slice(0,48)}` });
    lines.created({ msgUid: message.id, convUid: conv, who: 'review', text: body });
    store.bumpVersion();
    return message.id;
  }
  // Called within the operations transaction. Persistent run and item keys outlive expiring HTTP receipts.
  function report(b) {
    const runKey = identifier(b.runKey, 'runKey');
    if (typeof b.checkedAt !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(b.checkedAt) || !Number.isFinite(Date.parse(b.checkedAt))) throw badField('checkedAt');
    const data = { runKey, checkedAt: b.checkedAt };
    for (const k of ['result','changes','verification','ruleRef']) data[k] = text(b[k], k, 1500, true);
    if (b.item != null) {
      const i = b.item;
      if (i.requiresOwner !== true || typeof i.sourceCard !== 'string' || !/^(?:C-\d{3,}|t_[a-z0-9]{8})$/.test(i.sourceCard)) throw badField('item');
      // Ops attests eligibility (original business card, §7, quiet period, and any prior external ask).
      // Keeping an actionable report does not itself authorize a notification.
      if (i.notify != null && typeof i.notify !== 'boolean') throw badField('item.notify');
      data.item = { notify:i.notify === true, itemId: identifier(i.itemId,'itemId'), requiresOwner: true, sourceCard: i.sourceCard,
        impact: text(i.impact,'impact',500,true), options: parseOptions(i.options) };
    }
    const prior = store.getState(`review:run:${runKey}`);
    if (prior) {
      if (JSON.stringify(view(prior).report) !== JSON.stringify(data)) throw conflict();
      return { reportMsgId: prior, review: view(prior) };
    }
    const body = [`检查时间：${data.checkedAt}`, data.result, `实际改动：${data.changes}`, `验回：${data.verification}`, `制度依据：${data.ruleRef}`,
      ...(data.item ? [`需本人处理（${data.item.sourceCard}）：${data.item.impact}`] : [])].join('\n');
    const reportMsgId = send(`run:${runKey}`, body);
    const review = { kind: 'report', runKey, reportMsgId, report: data };
    store.setState(`review:run:${runKey}`, reportMsgId);
    store.setState(`review:msg:${reportMsgId}`, review);
    if (data.item) {
      const { itemId, options } = data.item;
      if (options) menu.save(reportMsgId, options, { kind:'none', conv:'review', runKey, reportMsgId, itemId, replyId:`pick:${reportMsgId}` });
      if (data.item.notify && !store.getState(`review:item:${itemId}`)) {
        store.setState(`review:item:${itemId}`, reportMsgId);
        store.afterCommit(() => chat.notifyReview(convUid(), reportMsgId));
      }
    }
    return { reportMsgId, review };
  }
  function reply(b) {
    const replyId = identifier(b.replyId,'replyId');
    const msgText = text(b.text,'text',4000,true);
    const row = store.db.prepare("SELECT ctx FROM nweb_collab_inbox WHERE dedupe=?").get(replyId.startsWith('pick:') ? `menu:${replyId.slice(5)}` : `say:${replyId}`);
    const ctx = row && JSON.parse(row.ctx);
    if (ctx?.conv !== 'review' || ctx.replyId !== replyId || ctx.reportMsgId !== b.reportMsgId) throw missing();
    const key = `review:answer:${replyId}`, prior = store.getState(key);
    if (prior) { if (prior.text !== msgText) throw conflict(); return { msgUid: prior.msgUid, reportMsgId: ctx.reportMsgId }; }
    const msgUid = send(`reply:${replyId}`,msgText,ctx.reportMsgId);
    store.setState(key,{ msgUid, text:msgText });
    store.setState(`review:msg:${msgUid}`, { kind:'reply', runKey:ctx.runKey, reportMsgId:ctx.reportMsgId, replyId });
    return { msgUid, reportMsgId:ctx.reportMsgId };
  }
  function readReport(runKey) {
    const reportMsgId = store.getState(`review:run:${identifier(runKey,'runKey')}`);
    if (!reportMsgId) throw missing();
    const review = view(reportMsgId), itemId = review.report.item?.itemId;
    // A claim proves at-most-once scheduling, not device delivery. Never retry an unknown effect.
    return { reportMsgId, review, notificationClaim: itemId && store.getState(`review:item:${itemId}`) ? { itemId, reportMsgId:store.getState(`review:item:${itemId}`) } : null };
  }
  function readReply(replyId) {
    const answer = store.getState(`review:answer:${identifier(replyId,'replyId')}`);
    if (!answer) throw missing();
    const row = store.db.prepare('SELECT m.body,m.recalled_ms,p.uid AS anchor FROM nweb_chat_msg m JOIN nweb_chat_msg p ON p.id=m.reply_to_id WHERE m.uid=?').get(answer.msgUid);
    if (!row || row.recalled_ms != null || row.anchor !== view(answer.msgUid)?.reportMsgId) throw missing();
    return { replyId, msgUid:answer.msgUid, reportMsgId:row.anchor, text:row.body };
  }
  return { convUid, view, report, reply, readReport, readReply };
}
