import { appUrl } from '../../../../server/app-url.mjs';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { createHash, randomUUID } from 'node:crypto';
import { apiError, AppError } from '../../../../server/errors.mjs';
import { requireLogin, requireAdmin, requireSession } from '../../../../server/auth.mjs';
import { MAX_VOICE_BYTES, sniffVoice } from '../../../../server/chat/voice.mjs';
import { glassesSummary } from '../../../../server/glasses.mjs';
import { FILE_LIMIT } from '../collab/files.mjs';
import { readAiUsage } from '../collab/ai-usage.mjs';
import { opsArgs, callOps } from '../collab/ops.mjs';
import { listRules, readRule, readGuide, readGuideAsset } from '../collab/rules.mjs';
import { readBoardNotice } from '../collab/board-notice.mjs';
import { readTodoList } from '../collab/todo-list.mjs';
import { watchActions, watchView } from '../collab/push-actions.mjs';
import { glanceView } from '../collab/glance.mjs';
import { array, object, scanSecrets, text } from '../collab/validate.mjs';
import { badField } from '../collab/views.mjs';
import { ownerSplit, addVaultDrop } from '../collab/owner-text.mjs';

const json = async c => {
  const b = await c.req.json().catch(() => null);
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw new AppError(400, 'bad_request', '请求格式不对');
  return b;
};
const enabled = access => async (c, next) => {
  if (!access.enabled()) return apiError(c, 404, 'not_found', '没有这个接口');
  await next();
};
const ownerAccess = access => async (c, next) => {
  if (!access.allowed(c.get('userId'))) return apiError(c, 404, 'not_found', '没有这个接口');
  if (!['GET', 'HEAD'].includes(c.req.method)) return requireSession()(c, next);
  await next();
};

export function ticketReleaseRoutes(deps) {
  const { collab } = deps;
  const r = new Hono();
  const guards = [enabled(collab.access), bodyLimit({ maxSize: 256 * 1024 }), requireLogin(deps), ownerAccess(collab.access)];
  r.post('/tickets/:id/release-request', ...guards, async c => c.json(collab.releaseRequest(c.req.param('id'), (await json(c)).action)));
  r.post('/tickets/:id/release-suggest/accept', ...guards, c => c.json(collab.releaseSuggestion(c.req.param('id'), false)));
  r.post('/tickets/:id/release-suggest/undo', ...guards, c => c.json(collab.releaseSuggestion(c.req.param('id'), true)));
  return r;
}

// T-275：用户读灵感池：当前会话的人经远程客户端读他自己连着的宇点令牌的池子（完整池 ID，Sora 原格式）；没连令牌的回 409，不借 owner 的。
export function ideasV1Routes(deps) {
  const r = new Hono();
  r.use('*', requireLogin(deps));
  r.get('/', async c => c.json(await deps.ideaPool.raw(c.get('userId'), c.req.query('status') || 'active')));
  return r;
}

export function collabRoutes(deps) {
  const { collab } = deps;
  const { access, store, service } = collab;
  const r = new Hono();
  r.use('*', enabled(access));
  const regularBody = bodyLimit({ maxSize: 256 * 1024, onError: c => apiError(c, 413, 'too_large', '请求太大了') });
  const uploadBody = bodyLimit({ maxSize: 4 * FILE_LIMIT, onError: c => apiError(c, 413, 'too_large', '文件太大了') });
  const draftAudio = bodyLimit({ maxSize: MAX_VOICE_BYTES, onError: c => apiError(c, 413, 'too_large', '录音太大了') });
  const advisorMedia = bodyLimit({ maxSize: 100 * 1024 * 1024, onError: c => apiError(c, 413, 'too_large', '文件太大了') });
  const advisorMultipart = c => /^multipart\/form-data\b/i.test(c.req.header('content-type') ?? '');
  r.use('*', (c, next) => {
    const { method, path } = c.req;
    if (method !== 'POST') return regularBody(c, next);
    if (path === '/api/collab/adv/new' && advisorMultipart(c)) return advisorMedia(c, next);
    if (path === '/api/collab/draft-transcription' || path === '/api/collab/ideas/voice' || /^\/api\/collab\/cards\/[^/]+\/voice$/.test(path)) return draftAudio(c, next);
    return (path.endsWith('/upload') ? uploadBody : regularBody)(c, next);
  });
  // T-371 品牌表：agent 令牌（advisor、pm）带 Authorization 读写；没带令牌就是 Owner 的会话（只能写 decision、decided、pick）。
  const brandWho = c => {
    if (!c.req.header('authorization')) return null;
    const token = access.matchToken(c.req.header('authorization'));
    if (!token.ok) return apiError(c, 401, 'bad_token', '令牌不对');
    if (['supervisor', 'pulse'].includes(token.label)) return apiError(c, 403, 'not_agent', '这个令牌不能改品牌表');
    return { by: token.label ?? 'pm' };
  };
  r.get('/brand/:ticket', (c, next) => {
    const who = brandWho(c);
    return !who ? next() : who instanceof Response ? who : c.json({ doc: collab.brand.get(c.req.param('ticket')) });
  });
  r.patch('/brand/:ticket', async (c, next) => {
    const who = brandWho(c);
    if (!who) return next();
    return who instanceof Response ? who : c.json(collab.brand.patch(c.req.param('ticket'), await json(c), who));
  });
  // The team's agent (token labelled "advisor") may open a prototype conversation too; without a token it is the Owner's session as before.
  r.post('/adv/polish', async (c, next) => {
    if (!c.req.header('authorization')) return next();
    const token = access.matchToken(c.req.header('authorization'));
    if (!token.ok) return apiError(c, 401, 'bad_token', '令牌不对');
    if (token.label !== 'advisor') return apiError(c, 403, 'not_advisor', '这个令牌不是顾问的');
    return c.json(collab.advisor.polish(await json(c)));
  });
  r.use('*', requireLogin(deps));
  r.use('*', ownerAccess(access));
  r.get('/brand/:ticket', c => c.json({ doc: collab.brand.get(c.req.param('ticket')) }));
  r.patch('/brand/:ticket', async c => c.json(collab.brand.patch(c.req.param('ticket'), await json(c), { by: 'owner' })));
  // A caller may retry with its last successful tag after a source failure.
  // Rotate on transitions, without retaining a map or changing board.version.
  let ownerStatus, ownerEpoch;
  const etag = (c, fn) => {
    const value = fn();
    // The clerk can reassign a version without a board mutation.
    const owners = value.releaseOwners;
    const state = value.releaseOwnersStatus;
    if (state && state !== ownerStatus) {
      ownerStatus = state;
      ownerEpoch = randomUUID();
    }
    const identity = state ? [ownerEpoch, state, value.releaseOwnersReason, owners] : owners;
    const extra = state || (owners && Object.keys(owners).length)
      ? `-${createHash('sha256').update(JSON.stringify(identity)).digest('hex')}` : '';
    const tag = `"${state || owners ? value.version : store.version()}${extra}"`;
    c.header('etag', tag);
    if (state !== 'unavailable' && c.req.header('if-none-match') === tag) return c.body(null, 304);
    return c.json(value);
  };
  r.get('/', c => c.json(collab.bootstrap()));
  r.get('/ai-usage', c => deps.config.collab.aiUsageFile ? c.json(readAiUsage(deps.config.collab.aiUsageFile, deps.config.collab.aiUsageNames)) : apiError(c, 404, 'not_found', '没有这个接口'));
  // T-414 运行管理：只转发到本机 ops-ctl（与菜单栏小工具同一个入口），不在这里写启停逻辑。
  const opsRun = async (c, args) => {
    const url = deps.config.collab.opsUrl;
    if (!url) return apiError(c, 404, 'not_found', '没有这个接口');
    try { return c.json(await callOps(url, args)); } catch { return apiError(c, 502, 'ops_unreachable', '运行管理的命令接口连不上'); }
  };
  r.get('/ops', c => opsRun(c, ['status', '--json']));
  r.post('/ops', async c => {
    const args = opsArgs(await json(c));
    return args ? opsRun(c, args) : apiError(c, 400, 'bad_request', '这条命令不在运行管理允许的范围内');
  });
  r.get('/rules', c => c.json(listRules(deps.config.collab.rulesDir)));
  r.get('/rules/:file', c => c.json(readRule(deps.config.collab.rulesDir, c.req.param('file'))));
  r.get('/rules/:file/guide', c => c.json(readGuide(deps.config.collab.rulesDir, c.req.param('file'))));
  // Pictures of the illustrated layer: /rules-guide-assets/<名>/<文件>. Served as plain images, never as a page.
  r.get('/rules-guide-assets/*', c => {
    let rel;
    try { rel = decodeURIComponent(new URL(c.req.url).pathname.replace(/^.*?\/rules-guide-assets\//, '')); } catch { return apiError(c, 400, 'bad_request', '图片路径不对'); }
    const a = readGuideAsset(deps.config.collab.rulesDir, rel);
    const headers = { 'content-type': a.type, 'x-content-type-options': 'nosniff', 'cache-control': 'private, no-cache', 'last-modified': new Date(a.mtime).toUTCString() };
    if (a.svg) headers['content-security-policy'] = "default-src 'none'; style-src 'unsafe-inline'";
    return c.body(new Uint8Array(a.data), 200, headers);
  });
  r.get('/board-notice', c => c.json(readBoardNotice(deps.config.collab, store.db)));
  r.get('/todo-list', c => c.json(readTodoList(deps.config.collab, store.db)));   // T-395: the Owner's open items + development order 1-10, read only; times come from the scheduler's file
  // ?since=<version>: only what changed after that version (T-097); without it, or when it cannot be told, the whole board.
  r.get('/board', async c => {
    if (deps.config.collab.directOwners) c.header('cache-control', 'no-store');
    const q = c.req.query();
    const b = q.since != null && /^\d{1,15}$/.test(q.since) ? await service.boardSince(q, Number(q.since)) : await service.board(q);
    return etag(c, () => ({ ...b, pulse: collab.pulse.view() }));
  });
  // T-081: what the Rokid glasses show, and nothing else. Over the phone's Bluetooth relay the whole board (~530 KB, not
  // gzipped for the glasses' client) timed out; this is a few KB: pending cards, the tickets they belong to, the newest progress line.
  r.get('/glasses-board', c => etag(c, () => {
    const b = service.boardContent({ project: 'all' });
    const cards = (b.cards ?? []).filter(x => x.state === 'pending')
      .map(({ id, ticket, state, rev, notify, issuedAt, todo, reply }) => ({ id, ticket, state, rev, notify, issuedAt, todo, reply }));
    const want = new Set(cards.map(x => x.ticket));
    const latest = (b.tickets ?? []).filter(t => t.lastMessage)
      .sort((x, y) => String(y.lastMessage.at).localeCompare(String(x.lastMessage.at)))[0];
    if (latest) want.add(latest.id);
    const clip = s => [...String(s ?? '')].slice(0, 240).join('');
    const tickets = (b.tickets ?? []).filter(t => want.has(t.id)).map(t => ({ id: t.id, title: clip(t.title),
      ...(t.lastMessage ? { lastMessage: { text: clip(t.lastMessage.text), at: t.lastMessage.at } } : {}) }));
    // T-081 next: the one-screen summary (pending → running → nearest ETA → alert only when something is wrong), built in server/glasses.mjs.
    const summary = glassesSummary({ cards: b.cards ?? [], tickets: b.tickets ?? [], counts: b.counts ?? {}, pulse: collab.pulse.view(), now: store.now() });
    return { version: b.version, counts: { run: b.counts?.run ?? 0 }, cards, tickets, summary };
  }));
  r.get('/tickets/:id', c => etag(c, () => collab.detail(c.req.param('id'))));
  r.post('/kit/apply', async c => {
    const body = await json(c);
    const component = text(body.component, 'component', 80, true);
    if (!/^(?:ui|token)\.[a-z0-9-]+(?:\.[a-z0-9-]+)*$/.test(component)) throw badField('component');
    const changes = array(body.changes, 'changes', 20).map((entry, i) => {
      object(entry, `changes[${i}]`);
      const read = (key, limit) => text(entry[key], `changes[${i}].${key}`, limit, true);
      const change = { id: read('id', 80), variable: read('variable', 100), label: read('label', 60), before: read('before', 60), after: read('after', 60) };
      if (change.before === change.after) throw badField(`changes[${i}]`, '改前和改后的值相同');
      return change;
    });
    if (!changes.length || new Set(changes.map(x => x.id)).size !== changes.length) throw badField('changes');
    const proposal = { component, changes };
    scanSecrets(proposal);
    // Labels and row order are presentation only; use the durable PM inbox key to deduplicate.
    const identity = [component, changes.map(x => JSON.stringify([x.id, x.variable, x.before, x.after])).sort()];
    const dedupe = `kit_apply:${createHash('sha256').update(JSON.stringify(identity)).digest('hex')}`;
    const project = 'developer';
    const result = store.tx(() => {
      const prior = store.db.prepare('SELECT ctx FROM nweb_collab_inbox WHERE dedupe=?').get(dedupe);
      if (prior) return { id: JSON.parse(prior.ctx).id, created: false };
      const { label, before, after } = changes[0];
      const title = [...`用到全站：${label} ${before}→${after}${changes.length > 1 ? ` 等 ${changes.length} 项` : ''}`].slice(0, 80).join('');
      const understanding = `请 PM 核对这些设计变量并排期，本工单不会直接改动全站。\n\n\`\`\`json\n${JSON.stringify(proposal).replaceAll('`', '\\u0060')}\n\`\`\``;
      const { ticket: { id } } = collab.writer.ticket(null, { project, type: 'feature', state: 'queue', title, understanding }, true, { actor: 'owner' });
      store.enqueue({ kind: 'kit_apply', dedupe, ctx: { kind: 'ticket', id, ticket: id, project }, payload: { proposal } });
      return { id, created: true };
    });
    return c.json({ id: result.id }, result.created ? 201 : 200);
  });
  r.get('/tickets', c => c.json(service.list('tickets', { ...c.req.query(), state: 'done' })));
  // T-350: the same one-line progress the PM reads (display follows the redesign card).
  r.get('/wishes', c => c.json(collab.wishes.list(c.req.query())));
  r.get('/wishes/:id', c => c.json(collab.wishes.detail(c.req.param('id'))));
  r.get('/cards', c => c.json(service.list('cards', { ...c.req.query(), state: 'answered' })));
  r.post('/draft-transcription', async c => {
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    return c.json(await deps.chat.transcribeDraft(c.get('userId'), bytes, c.req.raw.signal));
  });
  // T-136: the recording of one item's note on a yesno card (raw audio body); the reply then names it in notes.<key>.voice.
  r.post('/cards/:id/voice', async c => {
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    return c.json({ voice: collab.files.saveVoice(c.req.param('id'), bytes) });
  });
  r.post('/cards/:id/check', async c => c.json(service.checkCard(c.req.param('id'), await json(c))));
  r.post('/cards/:id/reply', async c => c.json(service.replyCard(c.req.param('id'), await json(c))));
  // Upload reply: multipart with clientId, rev, optional text and one or more `file` parts.
  r.post('/cards/:id/upload', async c => {
    const form = await c.req.parseBody({ all: true });
    const parts = [form.file].flat().filter(f => f && typeof f === 'object' && 'arrayBuffer' in f);
    const files = await Promise.all(parts.map(async f => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })));
    return c.json(collab.uploadReply(c.req.param('id'), { clientId: form.clientId, rev: Number(form.rev), files, text: form.text || undefined }));
  });
  // T-275：灵感都在共用池子里（Sora 服务端），这里只是转手；池子连不上就回 503／409，前端显示「灵感暂时取不到，稍后再试」。
  const { ideaPool } = deps;
  const ideaOut = idea => ({ version: store.version(), idea });
  // Keep the original on the idea itself. The shared pool deduplicates that same upload by take ID.
  r.post('/ideas/voice', async c => {
    const clientId = c.req.query('client_id');
    if (typeof clientId !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(clientId)) throw badField('client_id');
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    const mime = sniffVoice(bytes);
    if (!mime) throw badField('audio');
    const idea = await ideaPool.createVoice(c.get('userId'), { bytes, mime, clientId });
    store.enqueue({ kind: 'idea_new', dedupe: `idea_new:${idea.id}`, ctx: { kind: 'idea', id: idea.id, project: null }, payload: { idea: { id: idea.id, text: '一段录音', project: null } } });
    return c.json(ideaOut(idea), 201);
  });
  r.post('/ideas', async c => {
    const b = await json(c);
    const text = typeof b.text === 'string' ? b.text.trim() : '';
    if (!text || [...text].length > 2000) throw badField('text');
    // T-248：看着像密码的部分进 Mac 上的保险库，池子和 PM 拿到的是遮住的
    const split = ownerSplit(text), masked = split.secrets.length ? split.text : text;
    const idea = await ideaPool.create(c.get('userId'), { text: masked, clientId: typeof b.clientId === 'string' ? b.clientId : null });
    store.tx(() => {
      const { seq } = store.enqueue({ kind: 'idea_new', dedupe: `idea_new:${idea.id}`, ctx: { kind: 'idea', id: idea.id, project: null }, payload: { idea: { id: idea.id, text: split.text, project: null } } });
      addVaultDrop(store, split.secrets, { ctx: { kind: 'idea', id: idea.id }, seq, source: 'idea_new' });
    });
    return c.json(ideaOut(idea), 201);
  });
  r.get('/ideas/:id', async c => {
    const idea = await ideaPool.get(c.get('userId'), c.req.param('id'));
    return c.json({ version: store.version(), idea, lines: collab.listLines({ idea: idea.id }).lines, tickets: [] });
  });
  r.get('/ideas', async c => c.json({ version: store.version(), ...(await ideaPool.list(c.get('userId'))) }));
  r.post('/ideas/:id/action', async c => {
    const id = c.req.param('id'), b = await json(c);
    const out = await ideaPool.act(c.get('userId'), id, b.action);
    if (out.asked) {
      store.enqueue({ kind: 'idea_action', dedupe: `idea_action:${b.clientId}`, ctx: { kind: 'idea', id, project: null },
        payload: { action: 'make_ticket', idea: { id, title: out.idea.title, text: out.idea.text } } });
      service.publish(store.bumpVersion(), 'idea_changed', 'ideas', id);
    }
    return c.json({ ...ideaOut(out.idea) });
  });
  // T-275 放回灵感：方案卡上「放回灵感」＝把这件事放回灵感池，卡撤下、工单取消。
  r.post('/cards/:id/rethink', async c => c.json(await rethinkCard(c.get('userId'), c.req.param('id'), await json(c))));
  async function rethinkCard(uid, cardId, b) {
    const row = service.row('card', cardId);
    if (row.kind !== 'plan' || !['pending', 'held'].includes(row.state)) throw new AppError(409, 'card_not_pending', '这张卡现在不能放回灵感');
    const t = service.row('ticket', row.ticket_id);
    const note = `从 ${t.id} 放回`;
    const idea = await ideaPool.returnTicket(uid, t.id, { title: t.title, note, clientId: `rethink-${cardId}` });
    store.tx(() => {
      const { db } = store, now = Date.now();
      db.prepare("UPDATE nweb_collab_card SET state='withdrawn',withdrawn_ms=?,withdraw_reason='放回灵感' WHERE ticket_id=? AND state IN ('pending','held')").run(now, t.id);
      db.prepare("UPDATE nweb_collab_ticket SET state='dropped',waiting=?,rev=rev+1,updated_ms=? WHERE id=?").run(JSON.stringify({ who: 'pm', note: '放回灵感', since: new Date(now).toISOString() }), now, t.id);
      store.enqueue({ kind: 'idea_action', dedupe: `rethink-${cardId}`, ctx: { kind: 'ticket', id: t.id, project: t.project_id },
        payload: { action: 'rethink', ticket: t.id, idea: { id: idea.id, title: idea.title } } });
      service.publish(store.bumpVersion(), 'ticket_changed', 'tickets', t.id);
    });
    return { version: store.version(), idea, ticket: service.ticketView(t.id), card: service.cardView(service.row('card', cardId)) };
  }
  r.get('/files/:fileId', c => {
    const f = collab.files.owner(c.req.param('fileId'));
    const attach = f.upload && !f.type.startsWith('image/') ? { 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}` } : {};
    return new Response(f.bytes, { headers: { 'content-type': f.type, 'cache-control': 'private', 'x-content-type-options': 'nosniff', ...attach } });
  });
  // Owner can see intake progress without changing the PM listener lease.
  r.get('/inbox', c => {
    const rows = store.db.prepare('SELECT seq, kind, ctx, state, created_ms FROM nweb_collab_inbox ORDER BY seq DESC LIMIT 100').all();
    return c.json({ items: rows.map(row => ({ seq: row.seq, kind: row.kind, ctx: JSON.parse(row.ctx),
      state: row.state, createdAt: new Date(row.created_ms).toISOString() })) });
  });
  r.get('/lines', c => c.json(collab.listLines(c.req.query())));
  // T-096 动态：操作日志（只读，不推送、不算未读）。
  r.get('/feed', c => { c.header('cache-control', 'no-store'); return c.json(collab.feed.list(c.req.query())); });
  // PM activity for the Owner's chat (dots, progress, steps): summaries per conversation, full steps per inbox item.
  r.get('/activity', c => { c.header('cache-control', 'no-store'); return c.json(collab.activity.forConv(c.req.query())); });
  r.get('/activity/:seq', c => { c.header('cache-control', 'no-store'); return c.json(collab.activity.detail(c.req.param('seq'))); });
  // Supervisor (T-095): the Owner taps an option; the briefing reads the judgments of a time range.
  r.post('/sv/:msgUid/pick', async c => c.json(collab.supervisor.pick(c.req.param('msgUid'), await json(c))));
  r.get('/sv/judgments', c => c.json(collab.supervisor.judgments(c.req.query())));
  // T-183 options under an agent message (any conversation)
  r.post('/menu/:msgUid/pick', async c => c.json(collab.menu.pick(c.req.param('msgUid'), await json(c))));
  // T-183 follow-up: the slash commands each conversation accepts (hint list in the input box)
  r.get('/commands', c => { c.header('cache-control', 'no-store'); return c.json(collab.commands.all()); });
  // T-120 advisor / polishing conversations
  r.get('/adv', c => c.json({ advisors: collab.advisor.list() }));
  r.post('/adv/new', async c => {
    let body, file;
    if (advisorMultipart(c)) {
      try {
        const form = await c.req.formData();
        body = JSON.parse(form.get('message'));
        file = form.get('file');
        if (!file || typeof file === 'string') throw new Error();
      } catch { throw new AppError(400, 'bad_request', '请求格式不对'); }
    } else body = await json(c);
    const result = await collab.advisor.newAdvisor(body, file);
    return c.json(result, result.created ? 201 : 200);
  });
  r.post('/adv/polish', async c => c.json(collab.advisor.polish(await json(c))));
  r.post('/adv/brand', async c => c.json(collab.advisor.brand(await json(c))));
  r.post('/adv/msg/:msgUid/act', async c => c.json(await collab.advisor.act(c.req.param('msgUid'), await json(c))));
  r.post('/adv/:id/archive', c => c.json(collab.advisor.archive(c.req.param('id'))));
  r.post('/adv/:id/restore', c => c.json(collab.advisor.restore(c.req.param('id'))));
  // T-163 原型设计器：读文档；Owner 点 ✓ 提交改动（存新树并往这条对话发改动清单）
  r.get('/adv/:id/doc', c => { c.header('cache-control', 'no-store'); return c.json(collab.advdoc.get(c.req.param('id'))); });
  // T-156 第二期：提交＝第一期的提交（改动清单发进对话）＋从同一份文档出方案（各档图、组件清单、验收条目，方案卡上看板），回包多一个 plan
  r.post('/adv/:id/doc/commit', async c => c.json(await collab.advplan.submit(c.req.param('id'), await json(c))));
  // 方案：读；要／不要（全部点完＝定案，写回文档）；验收条目打勾；出图没成时重出
  r.get('/adv/:id/doc/plan', c => { c.header('cache-control', 'no-store'); return c.json(collab.advplan.read(c.req.param('id'))); });
  r.post('/adv/:id/doc/plan/pick', async c => c.json(collab.advplan.pick(c.req.param('id'), await json(c))));
  r.post('/adv/:id/doc/plan/accept', async c => c.json(collab.advplan.accept(c.req.param('id'), await json(c))));
  r.post('/adv/:id/doc/plan/retry', async c => c.json(collab.advplan.retry(c.req.param('id'), await json(c))));
  // T-156 自动存：Owner 每一步改动（{baseRev, ops} 或整棵 {baseRev, root, notes, live}）直接存一版（by=owner），不发消息；提交仍走 commit。
  r.put('/adv/:id/doc', async c => c.json(collab.advdoc.put(c.req.param('id'), await json(c), { by: 'owner' })));
  r.get('/adv/:id/doc/check', async c => { c.header('cache-control', 'no-store'); return c.json(await collab.advdoc.check(c.req.param('id'), { waitMs: Math.min(60, Math.max(0, Number(c.req.query('wait')) || 0)) * 1000 })); });
  r.post('/result-batch', async c => c.json(collab.resultBatch(c.get('userId'), await json(c))));
  r.post('/result-summary', async c => c.json(collab.resultSummary.open(await json(c))));
  r.post('/read', async c => c.json(collab.read(await json(c))));
  // T-088 Live Activity: the current numbers (the app starts the activity with them) and its push tokens.
  r.get('/live', c => { c.header('cache-control', 'no-store'); return c.json({ state: collab.live.state() }); });
  r.post('/live/tokens', async c => c.json(collab.live.register(c.get('userId'), await json(c))));
  r.post('/live/tokens/remove', async c => c.json(collab.live.unregister(c.get('userId'), await json(c))));
  // T-088 step 2: everything the Apple Watch app shows, in one small response.
  r.get('/watch/typing/:conv', c => {
    c.header('cache-control', 'no-store');
    const conv = c.req.param('conv'), info = deps.chat.get(c.get('userId'), conv);
    if (!info.collab || (!info.collab.home && !info.collab.project)) return apiError(c, 404, 'not_found', '没有这个会话');
    return c.json({ typing: collab.activity.typingBeforeBuild(conv) });
  });
  r.get('/watch/source/:conv/:id', c => {
    c.header('cache-control', 'no-store');
    const conv = c.req.param('conv'), id = c.req.param('id'), seq = Number(c.req.query('seq'));
    if (!Number.isSafeInteger(seq) || seq < 1) throw badField('seq');
    const user = c.get('userId');
    const exact = (conv, id, seq) => {
      const m = deps.chat.messages(user, conv, { after: seq - 1, limit: 1 }).items[0];
      return m?.conversationId === conv && m.id === id && m.seq === seq && !m.recalled && m.kind !== 'system' ? m : null;
    };
    const m = exact(conv, id, seq);
    const info = m && deps.chat.get(user, conv);
    if (!info?.collab) return apiError(c, 404, 'not_found', '找不到原话');
    const line = collab.listLines({ msgs: id }).lines.find(l => l.convUid === conv && !l.recalled) ?? null;
    const adv = collab.advisor.isAdv(conv) ? collab.advisor.view(collab.advisor.get(conv)) : null;
    let origin = store.getState(`watchAdvSource:${id}`) ?? null;
    if (origin) {
      try { if (m.advRef?.adv !== origin.conv || !exact(origin.conv, origin.id, origin.seq)) origin = null; }
      catch { origin = null; }
    }
    return c.json({ line, origin, advisor: adv, canSend: info.can.send && adv?.state !== 'archived', project: line?.project ?? info.collab.project,
      ideasEnabled: info.collab.home || info.collab.project != null });
  });
  r.get('/watch/messages', c => {
    c.header('cache-control', 'no-store');
    const before = Number(c.req.query('before') ?? Number.MAX_SAFE_INTEGER);
    if (!Number.isSafeInteger(before) || before < 1) throw badField('before');
    const rows = store.db.prepare('SELECT * FROM nweb_collab_message WHERE retracted_ms IS NULL AND num<? ORDER BY num DESC LIMIT 31').all(before);
    return c.json({ messages: rows.slice(0, 30).map(service.messageView), next: rows.length > 30 ? rows[29].num : null });
  });
  r.get('/watch/messages/:id', c => {
    c.header('cache-control', 'no-store');
    const row = service.row('message', c.req.param('id'));
    if (row.retracted_ms != null) return apiError(c, 404, 'not_found', '这条通知已收回');
    const p = row.project_id && service.row('project', row.project_id);
    // Board notices are M-rows, not chat messages. Use the board's own project conversation mapping.
    const conv = p?.conv_uid ?? store.getState('homeConvUid');
    let replyConv = null;
    if (conv && !p?.archived_ms) {
      try { const info = deps.chat.get(c.get('userId'), conv); if (info.collab && info.can.send) replyConv = conv; }
      catch (e) { if (![403,404].includes(e.status)) throw e; }
    }
    // Only surface a completion note if its exact source is still visible to this owner.
    const results = store.db.prepare(`SELECT l.conv_uid conv,l.msg_uid id,c.seq,json_extract(i.result,'$.note') note
      FROM nweb_collab_inbox i JOIN nweb_collab_line l ON l.inbox_seq=i.seq JOIN nweb_chat_msg c ON c.uid=l.msg_uid
      WHERE i.state='done' AND i.done_ms>=? AND l.recalled_ms IS NULL AND json_valid(i.result)
      AND EXISTS (SELECT 1 FROM json_each(i.result,'$.messages') m WHERE m.value=?) ORDER BY i.seq`)
      .all(store.getState('resultsShownFrom') ?? 0, row.id).filter(({conv,id,seq}) => {
        try { const m = deps.chat.messages(c.get('userId'),conv,{after:seq-1,limit:1}).items[0];
          return m?.conversationId===conv && m.id===id && m.seq===seq && !m.recalled; }
        catch (e) { if ([403,404].includes(e.status)) return false; throw e; }
      });
    return c.json({ ...service.messageView(row), replyConv, isResult: results.length > 0,
      resultNotes: [...new Set(results.map(r=>r.note).filter(n=>typeof n==='string' && n.trim()))],
      origins: results.map(({conv,id,seq})=>({conv,id,seq})) });
  });
  r.get('/watch/projects/:id', c => {
    c.header('cache-control', 'no-store');
    const id = c.req.param('id'), p = service.project(id), b = service.boardContent({ project: id });
    return c.json({ id, name: p.name, note: p.note, tickets: b.tickets.filter(x => x.project === id).map(({id,title}) => ({id,title})),
      ideas: [...b.ideas, ...(b.droppedIdeas ?? [])].filter(x => x.project === id).map(({id,title}) => ({id,title})),
      messages: b.messages.filter(x => x.project === id) });
  });
  r.get('/watch/cards/:id', c => {
    c.header('cache-control', 'no-store');
    const card = service.cardView(service.row('card', c.req.param('id')));
    const ticket = service.row('ticket', card.ticket);
    const channel = { release: 'prod', dev: 'dev', canary: 'canary' }[card.kind];
    const reach = channel && JSON.parse(ticket.reach)[channel];
    const link = card.see?.link;
    const origin = link?.channel && service.channels().find(c => c.key === link.channel)?.base;
    const trialURL = link?.url ?? (origin ? `${origin}/${link.query ? `?${link.query}` : ''}${link.hash ? `#${link.hash}` : ''}` : null);
    return c.json({ ...card, trialURL, title: ticket.title, acts: watchActions(card), sources: collab.watchSources(card),
      phonePath: `${appUrl(deps.config.slugs, 'chat', 'list')}?collab=card&card=${encodeURIComponent(card.id)}&ticket=${encodeURIComponent(card.ticket)}`,
      conv: collab.cardConv(card.id), ...(channel ? { channel, version: reach?.version ?? null } : {}) });
  });
  r.get('/watch', c => {
    c.header('cache-control', 'no-store');
    const view = watchView({ state: collab.live.state(), board: service.boardContent(), conv: collab.home() });
    for (const card of view.cards) card.sources = collab.watchSources(card);
    return c.json(view);
  });
  // T-491: the watch-face complications (pending, quota, next release, closed per hour, machines) in one small view.
  r.get('/glance', c => {
    c.header('cache-control', 'no-store');
    const b = service.boardContent({ project: 'all' });
    return c.json(glanceView({ state: collab.live.state(), pulse: collab.pulse.view(), tickets: b.tickets, projects: service.projects(), now: store.now() }));
  });
  return r;
}

export function adminCollabRoutes(deps) {
  const r = new Hono();
  const access = deps.collab.access;
  r.use('*', bodyLimit({ maxSize: 256 * 1024, onError: c => apiError(c, 413, 'too_large', '请求太大了') }));
  r.use('*', async (c, next) => {
    if (!access.enabled()) return apiError(c, 404, 'not_found', '没有这个接口');
    await next();
  });
  r.use('*', requireLogin(deps));
  r.use('*', requireAdmin());
  r.get('/tokens', c => c.json({ items: access.listTokens(), env: { pm: deps.config.collab?.tokens?.length ?? 0 } }));
  r.post('/tokens', requireSession(), async c => {
    const result = access.mint((await json(c)).label, c.get('userId'));
    c.header('cache-control', 'no-store');
    return c.json(result, 201);
  });
  r.delete('/tokens/:id', requireSession(), c => c.json(access.revoke(Number(c.req.param('id')))));
  return r;
}
