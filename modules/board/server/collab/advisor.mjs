import { createHash } from 'node:crypto';
import { AppError } from '../../../../server/errors.mjs';
import { badField, missing, iso } from './views.mjs';
import { object, text, array, oneOf } from './validate.mjs';
import { parseOptions } from './menu.mjs';

// Advisor conversations (T-120): extra conversations of the project bot, each its own Hermes session (conv tag "advisor" in the inbox).
// kind 'advisor' = free discussion; kind 'polish' = the polishing conversation bound to one prototype ticket.
// T-371: kind 'brand' = the brand advisor bound to one brand card (reply mode brand); one per card's ticket, buttons as in-message buttons (D-0050).
// State lives in nweb_collab_state: "adv:<convUid>" (the conversation) and "advmsg:<msgUid>" (the buttons under one advisor message).
export const MAX_OPEN_ADVISORS = 3;
// T-272: 'cont' (advisor only, behind the pilot switch advCont.projects) turns this very conversation into a polishing conversation bound
// to a new ticket; 'planok' (only in a polishing conversation that came from 'cont') marks the ticket's plan step done.
const BUTTONS = ['hand', 'more', 'prev', 'arch', 'cont', 'planok'];
const LABELS = {
  advisor: { hand: '交 PM', more: '再聊聊', prev: '打开预览站', arch: '归档这个顾问', cont: '顾问继续做方案和原型' },
  brand: { hand: '先定到这，交 PM', more: '再聊聊', arch: '归档这个对话' },
  polish: { hand: '原型定了，交给 PM', more: '再改改', prev: '打开预览站', arch: '归档这个对话', planok: '方案可以，做原型' },
};
const CONFIRMED = '已确认，直接做';
const SAID_MAX_ITEMS = 20, SAID_MAX_LEN = 2000;   // writer.mjs: said is at most 20 entries of 2000 characters
const isWords = t => Boolean(t?.trim()) && !/^\/[A-Za-z][\w-]*(\s+\S+)*$/.test(t.trim());   // a bare slash command is not his words (owner_words.py)
// Fit his words into the ticket's said without dropping or changing text: long entries are cut into pieces, then neighbours joined by a blank line.
export function packSaid(entries) {
  const parts = [];
  for (let s of entries) { let c = [...s]; while (c.length > SAID_MAX_LEN) { parts.push(c.slice(0, SAID_MAX_LEN).join('')); c = c.slice(SAID_MAX_LEN); } parts.push(c.join('')); }
  if (parts.length <= SAID_MAX_ITEMS) return parts;
  const out = [];
  parts.forEach((s, i) => {
    if (out.length && out.length + parts.length - i > SAID_MAX_ITEMS && [...out.at(-1)].length + 2 + [...s].length <= SAID_MAX_LEN) out[out.length - 1] += `\n\n${s}`;
    else out.push(s);
  });
  return out.slice(0, SAID_MAX_ITEMS);
}
const ARCHIVE_WORDS = /^\s*(归档吧?|用完了|不聊了)[。.！!\s]*$/;
const advKey = u => `adv:${u}`;
const msgKey = u => `advmsg:${u}`;
const hash = s => createHash('sha256').update(s).digest('hex');
const bad = (code, message) => new AppError(422, code, message);

export function createAdvisor({ store, chat, chatStore, lines, inbox, activity, hub, service, writer, menu, ownerId, home, contProjects = () => [], now = Date.now }) {
  const { db } = store;
  const bot = () => chat.projectBot();

  const all = () => db.prepare("SELECT key,value FROM nweb_collab_state WHERE key LIKE 'adv:%'").all().map(r => ({ id: r.key.slice(4), ...JSON.parse(r.value) }));
  function get(id) {
    const a = typeof id === 'string' ? store.getState(advKey(id)) : null;
    if (!a) throw missing();
    return { id, ...a };
  }
  const save = a => { const { id, ...rest } = a; store.setState(advKey(id), rest); };
  const ticketState = t => { try { return db.prepare('SELECT state FROM nweb_collab_ticket WHERE id=?').get(t)?.state ?? null; } catch { return null; } };
  const view = a => ({ id: a.id, kind: a.kind, title: a.title ?? null, state: a.state, ...(a.ticket ? { ticket: a.ticket, ticketState: ticketState(a.ticket) } : {}),
    ...(a.via ? { via: a.via } : {}), branch: a.branch ?? null, previewUrl: a.previewUrl ?? null, handedAt: iso(a.handedMs ?? null), summary: a.summary ?? null, createdAt: iso(a.createdMs) });
  const hasMessages = a => (chatStore.getConv(a.id)?.last_seq ?? 0) > 0;
  const list = () => all().filter(a => a.kind !== 'advisor' || hasMessages(a)).sort((x, y) => x.createdMs - y.createdMs).map(view);
  const openAdvisors = () => all().filter(a => a.kind === 'advisor' && a.state === 'open' && hasMessages(a)).length;
  const publishList = () => store.afterCommit(() => hub?.publish([ownerId], 'collab.adv', { advisors: list() }, { durable: false }));

  function speak(a, textValue, keys = [], { summary = null, quiet = false, replyToMessageId, clientId } = {}) {
    const res = chat.agentFor(bot()).send({ conversationId: a.id, type: 'text', text: textValue, clientId: clientId ?? `adv-${hash(`${a.id}:${now()}:${Math.random()}`).slice(0, 40)}`, replyToMessageId, quiet });
    const msgUid = res.message.id;
    lines.created({ msgUid, convUid: a.id, who: 'advisor', ctx: { kind: 'none' }, project: null, text: textValue, input: 'text' });
    if (keys.length) {
      const labels = LABELS[a.kind];
      store.setState(msgKey(msgUid), { adv: a.id, kind: a.kind, buttons: keys.map(k => ({ key: k, label: labels[k], ...(k === 'hand' ? { primary: true } : {}) })), picked: null, summary });
    }
    return msgUid;
  }
  function create(kind, fields, greeting) {
    return store.tx(() => {
      const res = chat.createAssistantConv(ownerId, { title: fields.title, bot: bot(), suppressCollab: true });
      const a = { id: res.conversation.id, kind, state: 'open', createdMs: now(), ...fields };
      save(a);
      publishList();
      speak(a, greeting, [], { quiet: true });
      store.bumpVersion();
      return a;
    });
  }

  async function newAdvisor(body, file) {
    object(body);
    const { clientId, kind = 'text', text: said, voice, effect } = body;
    const upload = file == null ? null : await chat.prepareUpload(ownerId, file, kind);
    let savedFile;
    try {
      return store.tx(() => {
        // The normal outgoing queue may repeat a send with the same clientId after losing its receipt.
        const prior = typeof clientId === 'string' && chatStore.findByClientId(ownerId, clientId);
        let a;
        if (prior) {
          const uid = chatStore.getConvById(prior.conv_id)?.uid;
          if (prior.seq !== 1 || store.getState(advKey(uid))?.kind !== 'advisor') throw new AppError(409, 'client_id_reused', '这个 clientId 已经用在别的消息里了');
          a = get(uid);
        } else {
          if (openAdvisors() >= MAX_OPEN_ADVISORS) throw new AppError(409, 'adv_full', `顾问最多同时开 ${MAX_OPEN_ADVISORS} 个，先归档一个`);
          const { conversation } = chat.createAssistantConv(ownerId, { bot: bot(), suppressCollab: true, afterCommit: store.afterCommit });
          a = { id: conversation.id, kind: 'advisor', state: 'open', createdMs: now() };
          save(a);
          if (upload) savedFile = chatStore.createFile({ convId: chatStore.getConv(a.id).id, ...upload.fields });
        }
        const sent = chat.sendMessage(ownerId, a.id, { clientId, kind, text: said, voice, effect, fileId: savedFile?.uid }, store.afterCommit);
        if (sent.created) publishList();
        return { ...sent, advisor: view(get(a.id)), conversation: chat.get(ownerId, a.id) };
      });
    } catch (e) {
      if (savedFile && !chatStore.getFile(savedFile.uid)) chatStore.removeFiles([savedFile]);
      throw e;
    }
  }
  function polish(body) {
    object(body);
    // New prototype (no ticket): just a title; the designer document is written afterwards (blank or from an existing page).
    if (body.ticket === undefined) {
      const title = text(body.title, 'title', 120, true);
      const a = create('polish', { title }, `这里是「${title}」的设计器对话。点画面上的一块改它的属性，双击直接改字，从左边把素材拖进来；改完点右上角「提交」，我就收到改动清单。`);
      return { advisor: view(a), created: true };
    }
    if (typeof body.ticket !== 'string') throw badField('ticket');
    const t = service.ticketView(body.ticket, { detail: true, pm: true });
    const prior = all().find(a => a.kind === 'polish' && a.ticket === t.id);
    if (prior) {
      if (prior.state === 'archived') { prior.state = 'open'; save(prior); publishList(); }
      return { advisor: view(prior), created: false };
    }
    const protoCard = db.prepare("SELECT 1 FROM nweb_collab_card WHERE ticket_id=? AND kind='proto'").get(t.id);
    if (!protoCard && !['proto', 'trial'].includes(t.step)) throw bad('not_proto', '这张工单不在原型步骤，没有打磨对话');
    const a = create('polish', { title: `打磨：${t.title}`, ticket: t.id }, `这里是「${t.title}」的设计器对话。点画面上的一块改它的属性，双击直接改字，从左边把素材拖进来；改完点右上角「提交」，我就收到改动清单。`);
    return { advisor: view(a), created: true };
  }
  // T-371: open (or find again) the brand advisor of this brand card; one conversation per card.
  function brand(body) {
    object(body);
    if (typeof body.card !== 'string') throw badField('card');
    const row = db.prepare('SELECT ticket_id, body FROM nweb_collab_card WHERE id=?').get(body.card);
    if (!row) throw missing();
    const reply = JSON.parse(row.body).reply;
    if (reply?.mode !== 'brand') throw bad('not_brand', '这张卡不是品牌卡');
    const prior = all().find(a => a.kind === 'brand' && a.card === body.card);
    if (prior) {
      if (prior.state === 'archived') { prior.state = 'open'; save(prior); publishList(); }
      return { advisor: view(prior), created: false };
    }
    const t = service.ticketView(reply.ticket, { detail: true, pm: true });
    const a = create('brand', { title: t.title, ticket: reply.ticket, card: body.card }, `这里是「${t.title}」的品牌顾问。我会先把每一项的建议和理由填进表里，你只改「你的决定」；想要图我就出图贴回卡上。没定的项保持现状，不挡开发。`);
    return { advisor: view(a), created: true };
  }
  function setState(id, state) {
    const a = get(id);
    if (a.state === state) return { advisor: view(a), changed: false };
    if (state === 'open' && a.kind === 'advisor' && openAdvisors() >= MAX_OPEN_ADVISORS) throw new AppError(409, 'adv_full', `顾问最多同时开 ${MAX_OPEN_ADVISORS} 个，先归档一个`);
    a.state = state;
    store.tx(() => { save(a); store.bumpVersion(); publishList(); });
    return { advisor: view(a), changed: true };
  }

  function applyMeta(a, body) {
    if (body.branch != null) a.branch = text(body.branch, 'branch', 120, true);
    if (body.previewUrl != null) {
      text(body.previewUrl, 'previewUrl', 500, true);
      let u; try { u = new URL(body.previewUrl); } catch { throw badField('previewUrl'); }
      if ((u.protocol !== 'https:' && !['127.0.0.1', 'localhost'].includes(u.hostname)) || u.username || u.password) throw badField('previewUrl', '只接受 https（本机回环除外）');
      a.previewUrl = body.previewUrl;
    }
  }
  // The bridge reports the sandbox (branch + preview address) as soon as a polishing conversation is opened.
  function meta(body) {
    object(body);
    const a = get(body.adv);
    applyMeta(a, body);
    store.tx(() => { save(a); store.bumpVersion(); publishList(); });
    return { advisor: view(a) };
  }
  // The agent speaks (bridge, token labelled "advisor"): text, buttons by key, the conclusion behind "hand", optional sandbox facts.
  function say(body) {
    object(body);
    const a = get(body.adv);
    const msg = text(body.text, 'text', 4000, true);
    const keys = array(body.buttons ?? [], 'buttons', 4).map(k => oneOf(k, BUTTONS, 'buttons'));
    if (new Set(keys).size !== keys.length) throw badField('buttons');
    const summary = keys.includes('hand') || keys.includes('cont') ? text(body.summary, 'summary', 600, true) : null;
    // T-183: free options (the bridge's local /model ...); a tap comes back to this conversation's inbox as kind 'pick'
    const opts = parseOptions(body.options);
    if (opts && keys.length) throw badField('options', '不能和 buttons 一起用');
    if (body.silent != null && typeof body.silent !== 'boolean') throw badField('silent');
    applyMeta(a, body);
    const reply = body.replyTo == null ? null : inbox.get(body.replyTo).item;
    if (reply && reply.ctx.adv !== a.id) throw missing();
    const shown = keys.filter(k => (k !== 'prev' || a.previewUrl) && (k !== 'cont' || contOn(a)) && (k !== 'planok' || a.via === 'cont'));
    return store.tx(() => {
      save(a);
      const msgUid = speak(a, msg, shown, { summary, quiet: body.silent === true, replyToMessageId: reply?.say?.msgUid, clientId: `adv-${hash(body.opId).slice(0, 48)}` });
      if (opts) menu.save(msgUid, opts, { kind: 'none', conv: 'advisor', adv: a.id });
      activity.answered({ seq: reply ? reply.seq : null, convUid: a.id, msgUid });
      store.bumpVersion();
      publishList();
      return { msgUid, advisor: view(a), adv: msgView(msgUid) };
    });
  }

  const msgView = (msgUid, m = store.getState(msgKey(msgUid))) => {
    if (!m) return null;
    const a = store.getState(advKey(m.adv));
    return { msgUid, adv: m.adv, ...(m.kind ? { kind: m.kind } : {}), buttons: m.buttons.map(b => ({ ...b, ...(b.key === 'prev' && a?.previewUrl ? { url: a.previewUrl } : {}) })), picked: m.picked };
  };

  // The Owner taps a button under an advisor message.
  async function act(msgUid, body) {
    object(body);
    const m = store.getState(msgKey(msgUid));
    if (!m) throw missing();
    const a = get(m.adv);
    const btn = m.buttons.find(b => b.key === body.key);
    if (!btn) throw badField('key');
    if (btn.key === 'prev') return { changed: false, adv: msgView(msgUid) };
    if (m.picked) {
      if (m.picked === btn.key) return { changed: false, adv: msgView(msgUid) };
      throw new AppError(409, 'already_picked', '这条消息的按钮已经点过了');
    }
    if (btn.key === 'cont' && !contOn(a)) throw bad('cont_off', '这个对话现在不能转成方案和原型');
    if (btn.key === 'planok' && (a.kind !== 'polish' || a.via !== 'cont')) throw bad('not_cont', '这个对话不是由「顾问继续」转来的');
    if (['cont', 'planok'].includes(btn.key)) {
      return store.tx(() => {
        m.picked = btn.key;
        store.setState(msgKey(msgUid), m);
        store.afterCommit(() => hub?.publish([ownerId], 'collab.adv', { msgUid, picked: m.picked }, { durable: false }));
        if (btn.key === 'cont') cont(a, m.summary, msgUid); else planOk(a, msgUid);
        return { changed: true, adv: msgView(msgUid, m), advisor: view(get(a.id)) };
      });
    }
    m.picked = btn.key;
    store.setState(msgKey(msgUid), m);
    const out = msgView(msgUid, m);
    store.afterCommit(() => hub?.publish([ownerId], 'collab.adv', { msgUid, picked: m.picked }, { durable: false }));
    if (btn.key === 'hand') await handOver(a, m.summary, msgUid);
    else if (btn.key === 'arch') setState(a.id, 'archived');
    return { changed: true, adv: out };
  }

  // T-272 ---- the pilot: which project 'cont' creates its ticket in (first entry of advCont.projects; empty = no 'cont' at all)
  const contProject = () => (contProjects() ?? []).find(p => typeof p === 'string' && p) ?? null;
  const contOn = a => a.kind === 'advisor' && a.state === 'open' && Boolean(contProject());
  // his own words in this conversation, in order, as stored (owner lines, not recalled, slash commands left out)
  const ownerWords = id => db.prepare("SELECT text FROM nweb_collab_line WHERE conv_uid=? AND who='owner' AND recalled_ms IS NULL ORDER BY created_ms, rowid").all(id)
    .map(r => r.text).filter(isWords);
  const waitAdvisor = (ticket, note) => db.prepare('UPDATE nweb_collab_ticket SET waiting=? WHERE id=?').run(JSON.stringify({ who: 'advisor', note, since: iso(now()) }), ticket);
  // wake the advisor bridge: the tap goes into this conversation's inbox (kind 'pick', pick.adv = true; not a menu pick)
  const wake = (a, msgUid, key, ticket) => store.enqueue({ kind: 'pick', dedupe: `adv:${msgUid}:${key}`, ctx: { kind: 'none', conv: 'advisor', adv: a.id },
    payload: { pick: { msgId: msgUid, optionKey: key, optionLabel: LABELS[key === 'cont' ? 'advisor' : 'polish'][key], adv: true, ticket } } });
  // He taps "顾问继续做方案和原型": a ticket (source: him, his words verbatim) at the plan step waiting for the advisor; the same conversation
  // (same id, same history) becomes the polishing conversation of that ticket.
  function cont(a, summary, msgUid) {
    const title = [...(summary.split('\n').find(l => l.trim()) ?? summary).trim()].slice(0, 40).join('');
    const said = packSaid(ownerWords(a.id));
    const { ticket } = writer.ticket(null, { project: contProject(), type: 'feature', title, source: 'owner', said, understanding: summary }, true, { actor: 'owner' });
    writer.step(ticket.id, { skip: ['research'], done: { key: 'intake', by: 'owner', summary: `顾问对话里讨论并复述，他点「${LABELS.advisor.cont}」确认：${summary}`.slice(0, 500) } });
    const t = service.ticketView(ticket.id, { detail: true, pm: true });
    if (t.step !== 'plan') writer.step(ticket.id, { to: 'plan' });
    waitAdvisor(ticket.id, '顾问在打磨对话里做方案页');
    Object.assign(a, { kind: 'polish', ticket: ticket.id, via: 'cont', title: `打磨：${title}`, contMs: now(), contMsg: msgUid, summary });
    save(a);
    wake(a, msgUid, 'cont', ticket.id);
    speak(a, `已建工单 ${ticket.id}，就在这个对话里接着做：先出方案页给你看，你点「${LABELS.polish.planok}」后再做原型；原型定了再交 PM。`, [], { quiet: true });
    store.bumpVersion();
    publishList();
  }
  // He taps "方案可以，做原型": the plan step is done by him (with the message he nodded on), the ticket moves on to the prototype.
  function planOk(a, msgUid) {
    const t = service.ticketView(a.ticket, { detail: true, pm: true });
    if (t.step === 'plan') {
      const nod = chatStore.getMsgByUid(msgUid);
      writer.step(a.ticket, { done: { key: 'plan', by: 'owner', summary: `他点「${LABELS.polish.planok}」（打磨对话第 ${nod?.seq ?? '?'} 条消息 ${msgUid}）` } });
      if (service.ticketView(a.ticket, { detail: true, pm: true }).step === 'proto') waitAdvisor(a.ticket, '顾问在打磨对话里做原型');
    }
    wake(a, msgUid, 'planok', a.ticket);
    store.bumpVersion();
    publishList();
  }

  // Hand over: one ordinary message of the Owner in the PM conversation (so the PM gets a normal inbox "say"), carrying advRef so the
  // chat draws a quote block; a polish conversation also completes the ticket's prototype acceptance step.
  async function handOver(a, summary, msgUid) {
    const lines = a.kind === 'brand' ? [`品牌顾问「${a.title}」先定到这（工单 ${a.ticket}）：`, summary] : a.kind === 'polish' ? [`打磨对话「${a.title}」定稿，原型定了${a.ticket ? `（工单 ${a.ticket}）` : '（还没挂工单，请 PM 决定挂到哪张）'}：`, summary] : [`顾问「${a.title ?? chatStore.getConv(a.id)?.title ?? '顾问'}」的结论：`, summary];
    if (a.branch) lines.push(`分支：${a.branch}`);
    if (a.previewUrl) lines.push(`原型地址：${a.previewUrl}`);
    // T-272: from "顾问继续" — the PM gets the ticket number, "已确认，直接做" and all his words (whole, in order); what does not fit in one
    // message follows in continuation messages, nothing is cut (the PM inbox keeps 2000 characters of a line, so parts stay under that).
    const more = a.via === 'cont' ? contWords(a, lines) : [];
    a.handedMs = now(); a.summary = summary;
    save(a);
    const handoff = await chat.send(ownerId, home(), { clientId: `adv-hand-${hash(`${msgUid}`).slice(0, 40)}`, kind: 'text', text: lines.join('\n'), advRef: { adv: a.id } });
    // continuations: a refusal (e.g. the send rate limit) must not undo the handover; the ticket's said holds every word anyway
    try { for (const [i, part] of more.entries()) await chat.send(ownerId, home(), { clientId: `adv-hand-${hash(`${msgUid}:${i + 1}`).slice(0, 40)}`, kind: 'text', text: part }); } catch { /* see the ticket */ }
    const original = chatStore.getMsgByUid(msgUid);
    store.setState(`watchAdvSource:${handoff.message.id}`, { conv: a.id, id: msgUid, seq: original.seq });
    if (a.kind === 'polish' && a.ticket) finishProto(a, summary);
    speak(a, '已交给 PM，回音在 PM 对话里。这里还可以接着聊；用完了可以归档。', ['arch'], { quiet: true });
    store.bumpVersion();
    publishList();
  }
  function contWords(a, lines) {
    const words = ownerWords(a.id);
    try {   // his words said after the conversion join the ticket's said too (existing entries kept)
      const t = service.ticketView(a.ticket, { detail: true, pm: true });
      const merged = [...new Set([...words, ...(t.said ?? [])])];
      const said = packSaid(merged);
      if (JSON.stringify(said) !== JSON.stringify(t.said ?? [])) writer.ticket(a.ticket, { said }, false, { actor: 'owner' });
    } catch { /* the handover itself must not fail on this; owner_words.py fills in later */ }
    lines.splice(1, 0, `${CONFIRMED}（他在打磨对话里点了「原型定了」；工单 ${a.ticket}）`);
    const head = `他在这个对话里说的全部原话（${words.length} 条，按顺序，原文不改）：`;
    const items = words.map((w, i) => `${i + 1}. ${w}`);
    const LIMIT = 1950, len = s => [...s].length, tag = `（续，工单 ${a.ticket} 他的原话）`;
    const parts = [];
    let cur = [...lines, '', head];
    for (const it of items) {
      let rest = [...it];
      for (;;) {
        const room = LIMIT - len(cur.join('\n')) - 1;
        if (rest.length <= room) { cur.push(rest.join('')); break; }
        if (room > 200 || cur.length === 1) { cur.push(rest.slice(0, room).join('')); rest = rest.slice(room); }
        parts.push(cur.join('\n')); cur = [tag];
      }
    }
    parts.push(cur.join('\n'));
    lines.length = 0; lines.push(parts[0]);
    return parts.slice(1);
  }
  function finishProto(a, summary) {
    const t = service.ticketView(a.ticket, { detail: true, pm: true });
    if (['done', 'dropped'].includes(t.state)) return;
    const done = key => writer.step(a.ticket, { done: { key, by: 'owner', summary: `原型定了（打磨对话）：${summary}`.slice(0, 500) } });
    if (t.step === 'proto') done('proto');
    if (service.ticketView(a.ticket, { detail: true, pm: true }).step === 'trial') done('trial');
  }
  // what the chat shows for an advRef on a message: validated against the conversation state
  function ref(raw) {
    object(raw, 'advRef');
    if (Object.keys(raw).some(k => k !== 'adv')) throw badField('advRef');
    const a = get(raw.adv);
    return { adv: a.id, kind: a.kind, title: a.title ?? chatStore.getConv(a.id)?.title ?? '顾问', sum: a.summary ?? '' };
  }

  // The Owner says "归档吧" in an advisor conversation: archive right away, answer the inbox item here (no agent run needed).
  function ownerLine({ convUid, text: said, inboxSeq }) {
    const a = store.getState(advKey(convUid));
    if (!a || a.state !== 'open' || !ARCHIVE_WORDS.test(said ?? '')) return false;
    store.afterCommit(() => {
      setState(convUid, 'archived');
      if (inboxSeq != null) inbox.ack({ seqs: [inboxSeq], result: { note: '用户说归档，已直接归档' } });
      speak({ id: convUid, ...a }, '已归档。聊过的内容都留着，在「已归档的顾问」里能找回。', [], { quiet: true });
    });
    return true;
  }

  return { contProjects: () => (contProject() ? [...contProjects()] : []), list, view, get, newAdvisor, polish, brand, meta, archive: id => setState(id, 'archived'), restore: id => setState(id, 'open'), say, act, msgView, ref, ownerLine, isAdv: id => Boolean(store.getState(advKey(id))) };
}
