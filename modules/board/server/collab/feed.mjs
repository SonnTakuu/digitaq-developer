import { badField, iso } from './views.mjs';
import { workflowV1 } from './workflow-v1.mjs';

// T-096 动态：把 nweb_collab_event 读成按时间倒序的日志（只读，不推送、不算未读）。
// 事件表只存「谁、对象、动作、细节」；这里补上工单／项目／卡片，并生成一句话。保留 14 天。
export const FEED_DAYS = 14;
const SCAN_MAX = 5000;
const WHO_NAME = { owner: '产品负责人', pm: 'PM', dev: '开发', ops: '运维', system: '系统' };
const ASSIGNEE_WHO = { 开发: 'dev', 运维: 'ops', PM: 'pm' };
// 《用词与图标》：不写「等某人」，写「待…处理」。
const WAIT_TEXT = { owner: '待产品负责人处理', pm: '待 PM 处理', dev: '待开发处理', ops: '待运维处理', review: '待审查', ticket: '待其他工单完成', external: '待外部处理' };
// 灵感的动作名只在库里；动态里写成中文。
const IDEA_ACT = { created: '记下了', make_ticket: '申请转工单：', park: '暂放了', drop: '放弃了', restore: '恢复了' };
const FINAL_ACT = { pass: '确认通过了', rework: '确认退回了', reopen: '重新发出了' };
const LANE_STATE = { todo: '排队', doing: '执行中', review: '待审', done: '完成', blocked: '阻塞', dropped: '放弃' };
const FIELD_NAME = { title: '标题', type: '类型', project: '项目', state: '状态', understanding: '理解', said: '他的原话', added: '补充', asks: '几件事清单', result: '结果', nextNote: '下一步说明', dependsOn: '依赖', steps: '步骤' };
const cut = (v, n) => { const a = [...String(v ?? '')]; return a.length > n ? `${a.slice(0, n).join('')}…` : a.join(''); };

export function createFeed({ store, service }) {
  const { db, now } = store;
  const ticketRow = id => db.prepare('SELECT id,title,project_id FROM nweb_collab_ticket WHERE id=?').get(id);
  const cardRow = id => db.prepare('SELECT * FROM nweb_collab_card WHERE id=?').get(id);
  const stepName = (ticket, key) => key == null ? null : db.prepare('SELECT name FROM nweb_collab_step WHERE ticket_id=? AND key=?').get(ticket, key)?.name ?? key;
  const kindName = key => workflowV1.cardKinds.find(k => k.key === key)?.name ?? key;
  const tk = t => t ? `${t.id}「${cut(t.title, 24)}」` : '';
  // 卡号、消息号、灵感号不写进句子（对他只说 T 编号）；卡片和消息用种类名，灵感用标题。
  const ideaName = id => { const r = db.prepare('SELECT title FROM nweb_collab_idea WHERE id=?').get(id); return r ? `「${cut(r.title, 24)}」` : ''; };
  const cardKind = row => kindName(row?.kind) ?? '卡片';

  // 事件 → { ticket, project, idea, card, line... } 关联。找不到的对象留 null（事件不会因此丢）。
  function link(e) {
    const out = { ticket: null, card: null, project: null, idea: null, message: null, row: null, line: null };
    if (e.obj_kind === 'ticket') out.ticket = e.obj_id;
    else if (e.obj_kind === 'card') {
      out.card = e.obj_id;
      out.row = cardRow(e.obj_id);
      out.ticket = out.row?.ticket_id ?? null;
    } else if (e.obj_kind === 'message') {
      out.message = e.obj_id;
      const m = db.prepare('SELECT ticket_id,project_id,text,kind FROM nweb_collab_message WHERE id=?').get(e.obj_id);
      out.ticket = m?.ticket_id ?? null; out.project = m?.project_id ?? null; out.row = m;
    } else if (e.obj_kind === 'idea') {
      out.idea = e.obj_id;
      out.project = db.prepare('SELECT project_id FROM nweb_collab_idea WHERE id=?').get(e.obj_id)?.project_id ?? null;
    } else if (e.obj_kind === 'project') {
      out.project = db.prepare('SELECT 1 FROM nweb_collab_project WHERE id=?').get(e.obj_id) ? e.obj_id : null;
    } else if (e.obj_kind === 'line') {
      const l = db.prepare('SELECT ctx_kind,ctx_id,project_id,text FROM nweb_collab_line WHERE msg_uid=?').get(e.obj_id);
      out.row = l; out.line = l;
      if (l?.ctx_kind === 'ticket') out.ticket = l.ctx_id;
      else if (l?.ctx_kind === 'card') { out.card = l.ctx_id; out.ticket = cardRow(l.ctx_id)?.ticket_id ?? null; }
      else if (l?.ctx_kind === 'idea') out.idea = l.ctx_id;
      else if (l?.ctx_kind === 'project') out.project = l.ctx_id;
      out.project ??= l?.project_id ?? null;
    }
    const t = out.ticket ? ticketRow(out.ticket) : null;
    out.ticketRow = t;
    out.project ??= t?.project_id ?? null;
    return out;
  }

  function laneText(d) {
    // 执行线的内部卡号（ref）不写进句子：对他只说 T 编号。
    const name = `执行线「${cut(d.title, 24)}」`;
    if (d.state === 'doing') return d.prevState && d.prevState !== 'todo' ? `${name}返工／继续执行` : `${name}开工`;
    if (d.state === 'review') return `${name}交回待审`;
    if (d.state === 'done') return `${name}完成交回`;
    if (d.state === 'blocked') return `${name}阻塞${d.note ? `：${cut(d.note, 60)}` : ''}`;
    return `${name}${LANE_STATE[d.state] ? `改为${LANE_STATE[d.state]}` : '有变化'}`;
  }

  // who 取值：owner | pm | dev | ops | system
  function describe(e, k, d) {
    const t = tk(k.ticketRow);
    const base = { who: e.actor === 'owner' ? 'owner' : 'pm', text: null, body: null };
    switch (e.action) {
      case 'ticket_created': return { ...base, text: `发了工单 ${t || e.obj_id}` };
      case 'ticket_changed': {
        if (d?.via === 'system') base.who = 'system';
        if (d?.waitingOn) return { ...base, text: `把 ${t} 改为${WAIT_TEXT[d.waitingOn.who] ?? '待处理'}${d.waitingOn.note ? `：${cut(d.waitingOn.note, 60)}` : ''}` };
        if (d?.state) return { ...base, text: `把 ${t} 的状态从「${d.state.from}」改成「${d.state.to}」` };
        return { ...base, text: `改了工单 ${t}${d?.fields?.length ? `（${d.fields.map(f => FIELD_NAME[f] ?? f).join('、')}）` : ''}` };
      }
      case 'ticket_moved': {
        const from = stepName(e.obj_id, d?.from), to = stepName(e.obj_id, d?.to);
        const what = from !== to ? `从「${from}」推到「${to}」` : '调整了步骤';
        return { ...base, who: d?.via === 'system' ? 'system' : 'pm', text: `${t} ${what}${d?.via === 'card' ? `（发了${cardKind(d.card ? cardRow(d.card) : null)}）` : d?.via === 'message' ? '（发了消息）' : ''}`, body: d?.done?.summary ?? null };
      }
      case 'ticket_closed': case 'pm_direct_close': return { ...base, text: `结了单 ${t}` };
      case 'from_inbox': return { ...base, text: `把收件转成了工单 ${t}` };
      case 'lane_changed': return { ...base, who: ASSIGNEE_WHO[d?.assignee] ?? 'system', text: `${t}：${laneText(d ?? {})}` };
      case 'lane_removed': return { ...base, who: 'system', text: `${t}：移走了执行线${d?.title ? `「${cut(d.title, 24)}」` : ''}` };
      case 'reach_changed': return { ...base, text: `改了 ${t} 在测试通道的可见状态` };
      case 'card_issued': return { ...base, text: `发了${cardKind(k.row)}：${cut(k.row ? JSON.parse(k.row.body).todo : '', 80)}` };
      case 'card_revised': return { ...base, text: `改了${cardKind(k.row)}（第 ${d?.rev ?? '?'} 版）` };
      case 'card_withdrawn': return { ...base, text: `撤回了${cardKind(k.row)}${d?.reason ? `：${cut(d.reason, 80)}` : ''}` };
      case 'held': return { ...base, who: 'owner', text: d?.intent === 'comment' || d?.decision ? `在${cardKind(k.row)}留言，待对接人处理` : `回复了${cardKind(k.row)}，已退回 PM 待确认` };
      case 'card_finalized': return { ...base, who: 'pm', text: `${FINAL_ACT[d?.decision] ?? '处理了'}${cardKind(k.row)}` };
      case 'answered': {
        const a = k.row?.answer ? JSON.parse(k.row.answer) : null;
        const verb = a?.ok === false || d?.ok === false ? '退回了' : '批复了';
        const to = a?.applied?.to?.step, from = a?.applied?.from?.step;
        const moved = to && to !== from ? `（工单进到「${stepName(k.ticket, to)}」）` : '';
        return { ...base, who: 'owner', text: `${verb}${cardKind(k.row)}${a?.summary ? `：${cut(a.summary, 80)}` : ''}${moved}`, body: a?.text ?? null };
      }
      case 'imported_answer': return { ...base, who: 'owner', text: `（导入）答了${cardKind(k.row)}` };
      case 'pm_say': return { ...base, text: '回了他一句', body: k.line?.text ?? null };
      case 'message_posted': return { ...base, text: `发了${kindName2(k.row?.kind)}${t ? `（${t}）` : ''}`, body: k.row?.text ?? null };
      case 'message_retracted': return { ...base, text: '收回了一条消息' };
      case 'idea_created': return { ...base, text: `记了灵感${ideaName(e.obj_id)}` };
      case 'idea_changed': return { ...base, text: `改了灵感${ideaName(e.obj_id)}` };
      case 'idea_converted': return { ...base, text: `把灵感${ideaName(e.obj_id)}转成了工单` };
      case 'project_changed': {
        const p = db.prepare('SELECT name FROM nweb_collab_project WHERE id=?').get(e.obj_id);
        return { ...base, text: p ? `改了项目「${p.name}」` : '改了一个测试通道' };
      }
      default:
        // 内部动作名不露给他：认不出的动作只写对象有变化。
        if (e.obj_kind === 'idea') return { ...base, who: 'owner', text: `${IDEA_ACT[e.action] ?? '改了'}灵感${ideaName(e.obj_id)}` };
        return { ...base, text: `更新了${{ ticket: `工单 ${t}`, card: cardKind(k.row), message: '一条消息', project: '项目' }[e.obj_kind] ?? '一项记录'}` };
    }
  }
  const kindName2 = key => workflowV1.messageKinds.find(m => m.key === key)?.name ?? '消息';

  // 旧版把线心跳也记成不带细节的 ticket_changed：没有细节的工单改动不进日志。
  const hidden = e => e.action === 'ticket_changed' && e.obj_kind === 'ticket' && e.detail == null;

  // q: { project?, ticket?, before? (事件 id，取比它更早的), limit? (1–100，默认 30) }
  function list(q = {}) {
    const limit = q.limit == null ? 30 : Number(q.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw badField('limit');
    const before = q.before == null || q.before === '' ? Number.MAX_SAFE_INTEGER : Number(q.before);
    if (!Number.isInteger(before) || before < 1) throw badField('before');
    if (q.project && q.project !== 'all') service.project(q.project);
    if (q.ticket) service.row('ticket', q.ticket);
    const floor = now() - FEED_DAYS * 86400_000;
    const stmt = db.prepare('SELECT * FROM nweb_collab_event WHERE id<? AND at_ms>=? ORDER BY id DESC LIMIT 500');
    const items = [];
    let cursor = before, scanned = 0, more = false, capped = false;
    scan: for (;;) {
      const batch = stmt.all(cursor, floor);
      if (!batch.length) break;
      for (const e of batch) {
        cursor = e.id; scanned++;
        if (!hidden(e)) {
          const k = link(e);
          if ((!q.ticket || k.ticket === q.ticket) && (!q.project || q.project === 'all' || k.project === q.project)) {
            if (items.length === limit) { more = true; break scan; }
            const d = e.detail ? JSON.parse(e.detail) : null;
            const { who, text, body } = describe(e, k, d);
            items.push({ id: e.id, at: iso(e.at_ms), who, whoName: WHO_NAME[who], action: e.action, text, body,
              ticket: k.ticket, ticketTitle: k.ticketRow?.title ?? null, card: k.card, project: k.project, idea: k.idea, message: k.message,
              // 卡片的发出、改版、作答、撤回：带卡片现在的全文和产品负责人的回答（改版前的旧版本不留）
              cardFull: e.obj_kind === 'card' && k.row ? service.cardView(k.row) : null });
          }
        }
        if (scanned >= SCAN_MAX) { more = capped = true; break scan; }
      }
    }
    return { items, more, next: !more ? null : capped ? cursor : items[items.length - 1].id, keepDays: FEED_DAYS };
  }
  return { list };
}
