import { Hono } from 'hono';
import { Readable } from 'node:stream';
import { FILE_LIMIT } from '../collab/files.mjs';
import { bodyLimit } from 'hono/body-limit';
import { AppError, apiError } from '../../../../server/errors.mjs';
import { createLimiter, clientAddr } from '../../../../server/ratelimit.mjs';
import { badField } from '../collab/views.mjs';
import { vaultDrops, vaultDropDone } from '../collab/owner-text.mjs';

const json = async c => {
  const value = await c.req.json().catch(() => null);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AppError(400, 'bad_request', '请求格式不对');
  return value;
};

const fields = (names, nested = {}) => ({ names: new Set(names.split(' ')), nested });
const stepItem = fields('key name owners');
const tryItem = fields('do expect');
const releaseLog = fields('version changes', { changes: [fields('ticket source change pain kind steps', { steps: [tryItem] })] });
const link = fields('url channel query hash');
const look = fields('text path link label report images', { link, images: [fields('fileId caption')] });
const reachValue = fields('state version at look howto lock', { look, howto: [tryItem] });
const reply = fields('mode items options accept max secret label ticket', {
  items: [fields('key q rec image')], options: [fields('key title sub rec image')],
});
// t_25034c45: a card step may carry one picture (an uploaded file) or a one-line reason why it has none.
const cardStep = fields('do expect image noShot', { image: fields('fileId caption') });
const cardParts = { see: look, try: fields('steps none', { steps: [cardStep] }), reply, releaseLog,
  after: fields('ok fix', { ok: fields('step'), fix: fields('step') }) };
const releaseFields = 'release releaseFrom workload releaseRequest releaseSuggest goal appBuild app screen';   // T-333: app/screen = where a report is about
const releaseParts = { workload: fields('size text done total stuck'), releaseRequest: fields('action at state note'), releaseSuggest: fields('to reason') };
const ticketCreate = `project type title said source understanding added flow state fromIdea fromInbox asks result ${releaseFields}`;
const askItem = fields('n text state note at');   // export / import shape only
const cardCreate = 'ticket kind notify advance todo ifNot see try reply more after notVerified releaseLog';
const schemas = {
  'POST /projects': fields('opId id name note sort'),
  'PATCH /projects/:id': fields('opId name note sort archived convUid'),
  'POST /tickets': fields(`opId ${ticketCreate} separateReason`, releaseParts),
  'PATCH /tickets/:id': fields(`opId ifRev title type project understanding said source fromInbox added nextNote waitingOn dependsOn state askAdd askMark result via ${releaseFields}`, { ...releaseParts, waitingOn: fields('who note'), askMark: [fields('n state note')] }),
  'POST /tickets/:id/step': fields('opId ifRev done to skip unskip close via', { done: fields('key by summary') }),
  'PUT /tickets/:id/steps': fields('opId steps', { steps: [stepItem] }),
  'PUT /tickets/:id/track': fields('opId lane why by'),
  'POST /wishes/triage': fields('opId text project files', { files: [fields('kind')] }),
  'PUT /tickets/:id/reach/:channel': fields('opId state version look howto lock', { look, howto: [tryItem] }),
  'PUT /tickets/:id/lanes/:laneId': fields('opId kind ref title assignee state model run servedModel servedRun servedAt note deliverable startedAt heartbeatAt queueAhead pause resumeAt phase synced'),
  'PUT /tickets/:id/lanes/:laneId/activity': fields('opId items', { items: [fields('at kind who text')] }),
  'POST /ideas': fields('opId title text said project fromInbox'),
  'POST /ideas/return': fields('opId ticket note'),
  'PATCH /ideas/:id': fields('opId ifRev title text said project state'),
  'POST /ideas/:id/convert': fields('opId tickets', { tickets: [fields(ticketCreate, releaseParts)] }),
  'POST /cards': fields(`opId ${cardCreate}`, cardParts),
  'PATCH /cards/:id': fields('opId ifRev notice todo ifNot see try reply more after notVerified undoReleaseCopy releaseLog', cardParts),
  'PATCH /cards/:id/historical-copy': fields('opId ifRev todo ifNot see try more notVerified undoReleaseCopy', cardParts),
  'POST /cards/:id/withdraw': fields('opId reason'),
  'POST /cards/:id/settle': fields('opId ok picks choice decision'),
  'POST /messages': fields('opId kind ticket project text advance notice'),
  'POST /messages/:id/retract': fields('opId'),
  'POST /say': fields('opId text replyTo ctx options silent restate notice files actionResult', {
    actionResult: fields('seq ticket result'), ctx: fields('kind id'), options: [fields('key label on')],
  }),
  'PUT /channels/:key': fields('opId name what base addr note empty'),
  'POST /import': fields('opId dryRun projects ideas tickets cards messages', {
    projects: [fields('id name note sort convUid archived createdAt')],
    ideas: [fields('id project title text said state receipt tickets unread createdBy createdAt updatedAt rev fromInbox')],
    tickets: [fields(`${ticketCreate} id step doneSteps reach lanes laneChangedAt closedAt createdAt column stepSince stepIndex stepCount steps waitingOn blocked dependsOn nextNote pendingCards heldCards files unread lastMessage updatedAt startedAt rev newLines progressMax`, {
      ...releaseParts,
      files: [fields('id name type')],
      asks: [askItem],
      steps: [fields('key name owners state doneAt doneBy summary artifact', { artifact: fields('type id kind') })],
      doneSteps: [fields('key at by summary')],
      waitingOn: fields('who note since'),
      reach: { dictionary: reachValue },
      lanes: [fields('id kind ref title assignee state model run servedModel servedRun servedAt note deliverable updatedAt syncedAt changedAt startedAt heartbeatAt queueAhead pause resumeAt phase synced activity', { activity: [fields('at kind who text')] })],
    })],
    cards: [fields(`${cardCreate} id project state rev issuedAt seenAt pushedAt answer hold withdrawReason createdAt checklist ownerSaid`, {
      ownerSaid: fields('text at revisions'),
      hold: fields('at text label items intent decision picks choice notes', { items: [fields('text input msgUid at transcribed')] }),
      ...cardParts, checklist: [fields('n id source text checked')], answer: fields('source heldText heldAt decision label via quote heldItems ok picks choice text notes summary files at receipt applied imported', {
        heldItems: [fields('text input msgUid at transcribed')],
        applied: fields('from to', { from: fields('step column'), to: fields('step column waitingOn') }),
      }),
    })],
    messages: [fields('id kind ticket project text advance at unread readAt')],
  }),
  'POST /review/report': fields('opId runKey checkedAt result changes verification ruleRef item', { item: fields('itemId requiresOwner notify sourceCard impact options', { options: [fields('key label')] }) }),
  'POST /review/reply': fields('opId replyId reportMsgId text'),
  'POST /sv/say': fields('opId kind text options topic ticket bounce link refs replyTo silent restate', { options: [fields('key label on')] }),
  'POST /adv/say': fields('opId adv text buttons summary branch previewUrl replyTo options silent', { options: [fields('key label on')] }),
  'POST /adv/meta': fields('opId adv branch previewUrl'),
  'PUT /adv/:id/doc': fields('opId baseRev root notes ops title live agent'),
  'PUT /commands/:conv': fields('commands', { commands: [fields('name args desc')] }),
  'POST /inbox/ack': fields('seqs result', { result: fields('tickets ideas cards messages note') }),
  'POST /inbox/release': fields('seqs'),
  'POST /inbox/joined': fields('opId runId'),
  'POST /inbox/transcript': fields('opId text lang source'),
  'POST /activity/typing': fields('seq on ttlSec'),
  'POST /activity/progress': fields('opId seq text'),
  'POST /activity/steps': fields('opId seq step', { step: fields('id label tool command output error durationMs state') }),
  'POST /activity/end': fields('opId seq state'),
};
function checkFields(value, schema, prefix = '') {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  if (schema.dictionary) {
    for (const [key, item] of Object.entries(value)) {
      checkFields(item, schema.dictionary, prefix ? `${prefix}.${key}` : key);
    }
    return;
  }
  for (const [key, item] of Object.entries(value)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (!schema.names.has(key)) throw badField(path, '不认识的字段');
    const child = schema.nested[key];
    if (Array.isArray(child) && Array.isArray(item)) {
      item.forEach((entry, index) => checkFields(entry, child[0], `${path}[${index}]`));
    } else if (child && !Array.isArray(child)) {
      checkFields(item, child, path);
    }
  }
}

export function pmCollabRoutes(deps) {
  const { collab, config } = deps;
  const { access, service, store, writer: w, inbox, operations } = collab;
  const r = new Hono();
  const regular = createLimiter({ max: 600, windowMs: 60000, now: store.now });
  const polling = createLimiter({ max: 240, windowMs: 60000, now: store.now });
  r.use('*', async (c, next) => {
    if (!access.enabled()) return apiError(c, 404, 'not_found', '没有这个接口');
    const limiter = c.req.path.endsWith('/inbox') && c.req.method === 'GET' ? polling : regular;
    const key = clientAddr(c, config.trustProxy);
    const wait = limiter.blocked(key);
    if (wait) return apiError(c, 429, 'rate_limited', '请求太频繁了', { 'retry-after': String(Math.ceil(wait / 1000)) });
    limiter.hit(key);
    const token = access.matchToken(c.req.header('authorization'));
    if (!token.ok) return apiError(c, 401, 'bad_token', '令牌不对');
    c.set('collabToken', token);
    await next();

  });
  r.use('*', bodyLimit({ maxSize: FILE_LIMIT, onError: c => apiError(c, 413, 'too_large', '请求太大了') }));
  const jsonLimit = bodyLimit({ maxSize: 256 * 1024, onError: c => apiError(c, 413, 'too_large', '请求太大了') });
  r.use('*', (c, next) => c.req.method === 'POST' && c.req.path.endsWith('/pm/files') ? next() : jsonLimit(c, next));
  const writeHandler = (status, fn, schema, onReplay) => async c => {
    const body = ['POST', 'PUT', 'PATCH'].includes(c.req.method) ? await json(c) : { opId: c.req.query('opId') };
    if (schema) checkFields(body, schema);
    const result = operations.run(`${c.req.method} ${c.req.path}`, body, status, c.get('collabToken'), () => fn(c, body));
    if (result.replayed) {
      onReplay?.(body, result.body);
      c.header('x-collab-replayed', '1');
    }
    return c.json(result.body, result.status);
  };
  const write = (method, path, status, fn, onReplay) => r.on(method, path, jsonLimit, writeHandler(status, fn, schemas[`${method} ${path}`], onReplay));
  r.post('/files', async c => {
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    const name = c.req.query('name') ?? 'screenshot.png';
    const kind = c.req.query('kind') ?? 'image';   // tg-parity：kind=file 收 PDF 等非图片（PM 回话带文件）
    if (!['image', 'file'].includes(kind)) return c.json({ error: { code: 'bad_field', message: '字段不合规', field: 'kind' } }, 400);
    const body = { opId: c.req.query('opId'), name, type: c.req.header('content-type'), fileHash: collab.files.hash(bytes), ...(kind === 'file' ? { kind } : {}) };
    const result = operations.run('POST /files', body, 201, c.get('collabToken'), () => collab.files.put(bytes, body.type, name, null, kind), { scan: false });
    if (result.replayed) c.header('x-collab-replayed', '1');
    collab.files.sweep();
    return c.json(result.body, result.status);
  });
  const isOps = c => ['supervisor','ops'].includes(c.get('collabToken').label);
  const guardSeq = (c,seq) => {
    if (!isOps(c) && /^\d+$/.test(String(seq)) && store.db.prepare("SELECT 1 FROM nweb_collab_inbox WHERE seq=? AND json_extract(ctx,'$.conv')='review'").get(Number(seq))) throw new AppError(403,'not_ops','需要运维令牌');
  };
  r.use('/inbox/:seq/*', (c,next) => { guardSeq(c,c.req.param('seq')); return next(); });
  r.get('/inbox/:seq/files/:n', c => {
    const f = collab.files.attachment(c.req.param('seq'), c.req.param('n'));
    return new Response(Readable.toWeb(f.opened.read(0, f.opened.size - 1)), { headers: { 'content-type': f.type, 'cache-control': 'private', 'x-content-type-options': 'nosniff' } });
  });
  r.get('/me', c => {
    const user = deps.store.users.getById(config.collab.ownerId);
    const token = c.get('collabToken');
    return c.json({ ok: true, version: store.version(), owner: { id: user.id, name: user.displayName ?? user.username }, token: { id: token.id, label: token.label },
      intake: config.collab.intake, leaseSec: config.collab.leaseSec, workflowVersion: service.workflow.version, serverTime: new Date(store.now()).toISOString() });
  });
  r.get('/board', async c => {
    if (deps.config.collab.directOwners) c.header('cache-control', 'no-store');
    return c.json(await service.board(c.req.query(), true));
  });
  r.get('/projects', c => c.json({ projects: service.projects({ archived: true, pm: true }) }));
  r.get('/tickets', c => c.json(service.list('tickets', c.req.query(), true)));
  r.get('/tickets/:id', c => c.json(collab.detail(c.req.param('id'), true)));
  r.get('/cards', c => c.json(service.list('cards', c.req.query(), true)));
  r.get('/cards/:id', c => c.json({ version: store.version(), card: service.cardView(service.row('card', c.req.param('id'))) }));
  // T-275：灵感都在共用池子里（Sora 服务端）；PM 记一条、看一条、做成工单时记下工单号、按工单打回，都走池子。
  const { ideaPool } = deps;
  const wanted = (b, schemaKey) => { if (!b || typeof b !== 'object' || Array.isArray(b)) throw badField('body'); checkFields(b, schemas[schemaKey]); return b; };
  r.get('/ideas', async c => {
    const { ideas, droppedIdeas } = await ideaPool.list(ideaPool.owner()), st = c.req.query('state');
    const items = [...ideas, ...droppedIdeas].filter(x => !st || x.state === st);
    return c.json({ version: store.version(), items });
  });
  r.get('/ideas/:id', async c => c.json({ version: store.version(), idea: await ideaPool.get(ideaPool.owner(), c.req.param('id')) }));
  r.post('/ideas', jsonLimit, async c => {
    const b = wanted(await json(c), 'POST /ideas');
    const text = typeof b.text === 'string' ? b.text.trim() : '';
    if (!text || [...text].length > 2000) throw badField('text');
    return c.json({ idea: await ideaPool.create(ideaPool.owner(), { text, clientId: b.opId ? `pm-${b.opId}` : null }), version: store.version() }, 201);
  });
  r.patch('/ideas/:id', jsonLimit, async c => {
    const b = wanted(await json(c), 'PATCH /ideas/:id');
    const action = { dropped: 'drop', open: 'restore', talking: 'restore' }[b.state];
    if (!action) throw badField('state');
    return c.json({ idea: (await ideaPool.act(ideaPool.owner(), c.req.param('id'), action)).idea, version: store.version() });
  });
  r.post('/ideas/:id/convert', jsonLimit, async c => {
    const b = wanted(await json(c), 'POST /ideas/:id/convert'), id = c.req.param('id');
    const i = await ideaPool.get(ideaPool.owner(), id);
    if (['converted', 'dropped'].includes(i.state)) throw new AppError(409, 'bad_transition', '不能执行这个动作');
    const tickets = (b.tickets ?? []).map(t => w.ticket(null, { ...t, said: t.said ?? [i.text] }, true).ticket);
    if (!tickets.length) throw badField('tickets');
    return c.json({ idea: await ideaPool.plan(ideaPool.owner(), id, tickets[0].id), tickets, version: store.version(), warnings: [] }, 201);
  });
  // 按工单打回：PM 听出这件事还没想好，把工单放回灵感（同 App 里方案卡的「放回灵感」）
  r.post('/ideas/return', jsonLimit, async c => {
    const b = wanted(await json(c), 'POST /ideas/return');
    const t = service.row('ticket', b.ticket);
    return c.json({ idea: await ideaPool.returnTicket(ideaPool.owner(), t.id, { title: t.title, note: String(b.note ?? `从 ${t.id} 放回`).slice(0, 200), clientId: `return-${t.id}` }), version: store.version() });
  });
  r.get('/messages', c => c.json(service.list('messages', c.req.query(), true)));
  r.get('/export', c => c.json(collab.transfer.exportData()));
  write('POST', '/import', 200, (c, b) => collab.transfer.importData(b));
  r.get('/workflow', c => c.json(service.workflow));
  r.get('/channels', c => c.json({ channels: service.channels() }));
  write('POST', '/projects', 201, (c, b) => w.project(b.id, b, true));
  write('PATCH', '/projects/:id', 200, (c, b) => w.project(c.req.param('id'), b));
  write('POST', '/tickets', 201, (c, b) => w.ticket(null, b, true, { checkSurface: true }));
  write('PATCH', '/tickets/:id', 200, (c, b) => w.ticket(c.req.param('id'), b));
  write('POST', '/tickets/:id/step', 200, (c, b) => w.step(c.req.param('id'), b));
  write('PUT', '/tickets/:id/steps', 200, (c, b) => w.replaceSteps(c.req.param('id'), b));
  // T-350: Design Lead (DES) / PM re-judge 快线／标准线 with one sentence of reason.
  write('PUT', '/tickets/:id/track', 200, (c, b) => collab.wishes.retrack(c.req.param('id'), b));
  // T-350: one-line progress per wish (list and detail are the same function), and the program's first judgement (read only).
  r.get('/wishes', c => c.json(collab.wishes.list(c.req.query())));
  r.get('/wishes/:id', c => c.json(collab.wishes.detail(c.req.param('id'))));
  r.post('/wishes/triage', async c => {
    const b = await json(c);
    checkFields(b, schemas['POST /wishes/triage']);
    if (typeof b.text !== 'string' || !b.text.trim() || b.text.length > 4000) throw badField('text');
    if (b.project != null) collab.service.project(b.project);
    return c.json({ triage: collab.wishes.triage({ text: b.text, project: b.project ?? null, files: b.files ?? [] }) });
  });
  write('PUT', '/tickets/:id/reach/:channel', 200, (c, b) => w.reach(c.req.param('id'), c.req.param('channel'), b));
  write('PUT', '/tickets/:id/lanes/:laneId', 200, (c, b) => w.lane(c.req.param('id'), c.req.param('laneId'), b));
  r.delete('/tickets/:id/lanes/:laneId', jsonLimit, writeHandler(200, (c, b) => w.lane(c.req.param('id'), c.req.param('laneId'), b, true), fields('opId')));
  // 线的最新动态：秘密样式的条目由 writer 丢弃（不是整个请求拒绝），所以这里不预扫。
  r.put('/tickets/:id/lanes/:laneId/activity', jsonLimit, async c => {
    const body = await json(c);
    checkFields(body, schemas['PUT /tickets/:id/lanes/:laneId/activity']);
    const result = operations.run(`PUT ${c.req.path}`, body, 200, c.get('collabToken'), () => w.laneActivity(c.req.param('id'), c.req.param('laneId'), body), { scan: false });
    if (result.replayed) c.header('x-collab-replayed', '1');
    return c.json(result.body, result.status);
  });
  r.get('/feed', c => c.json(collab.feed.list(c.req.query())));
  write('POST', '/cards', 201, (c, b) => w.card(null, b, true), (b, result) => {
    if (b.kind === 'release' && b.releaseLog) {
      result.card = w.replayVersionedRelease(b);
      result.ticket = service.ticketView(b.ticket, { pm: true });
      result.version = store.version();
    }
  });
  write('PATCH', '/cards/:id', 200, (c, b) => w.card(c.req.param('id'), b));
  write('PATCH', '/cards/:id/historical-copy', 200, (c, b) => w.card(c.req.param('id'), b, false, true));
  write('POST', '/cards/:id/withdraw', 200, (c, b) => w.withdraw(c.req.param('id'), b));
  write('POST', '/cards/:id/settle', 200, (c, b) => service.settleCard(c.req.param('id'), b));
  write('POST', '/messages', 201, (c, b) => w.message(b));
  write('POST', '/messages/:id/retract', 200, c => w.retract(c.req.param('id')));
  write('POST', '/say', 201, (c, b) => collab.say(b));
  write('PUT', '/channels/:key', 200, (c, b) => w.channel(c.req.param('key'), b));
  r.use('/review/*', (c,next) => isOps(c) ? next() : apiError(c,403,'not_ops','需要运维令牌'));
  r.get('/review/reports/:runKey', c => c.json(collab.review.readReport(c.req.param('runKey'))));
  r.get('/review/replies/:replyId', c => c.json(collab.review.readReply(c.req.param('replyId'))));
  write('POST','/review/report',201,(_,b)=>collab.review.report(b));
  write('POST','/review/reply',201,(_,b)=>collab.review.reply(b));
  // Supervisor (T-095): only a token labelled "supervisor" may speak as the Supervisor.
  r.post('/sv/say', jsonLimit, async c => {
    if (c.get('collabToken').label !== 'supervisor') return apiError(c, 403, 'not_supervisor', '这个令牌不是 Supervisor 的');
    const body = await json(c);
    checkFields(body, schemas['POST /sv/say']);
    const result = operations.run(`POST ${c.req.path}`, body, 201, c.get('collabToken'), () => collab.supervisor.say(body));
    if (result.replayed) c.header('x-collab-replayed', '1');
    return c.json(result.body, result.status);
  });
  r.get('/sv/judgments', c => c.json(collab.supervisor.judgments(c.req.query())));
  // Board pulse v2: the Mac running the Hermes kanban pushes its newest snapshot; only a "pulse" or "supervisor" token may write it.
  r.put('/pulse', jsonLimit, async c => {
    if (!['pulse', 'supervisor'].includes(c.get('collabToken').label)) return apiError(c, 403, 'not_pulse', '这个令牌不能写运行状况');
    return c.json(collab.pulse.put(await json(c)));
  });
  r.get('/pulse', c => c.json({ pulse: collab.pulse.view() }));
  // T-120: only a token labelled "advisor" may speak in the advisor / polishing conversations.
  r.get('/adv', c => c.json({ advisors: collab.advisor.list(), advCont: { projects: collab.advisor.contProjects() } }));
  r.post('/adv/say', jsonLimit, async c => {
    if (c.get('collabToken').label !== 'advisor') return apiError(c, 403, 'not_advisor', '这个令牌不是顾问的');
    const body = await json(c);
    checkFields(body, schemas['POST /adv/say']);
    const result = operations.run(`POST ${c.req.path}`, body, 201, c.get('collabToken'), () => collab.advisor.say(body), { scan: false });
    if (result.replayed) c.header('x-collab-replayed', '1');
    return c.json(result.body, result.status);
  });
  r.post('/adv/polish', jsonLimit, async c => {
    if (c.get('collabToken').label !== 'advisor') return apiError(c, 403, 'not_advisor', '这个令牌不是顾问的');
    return c.json(collab.advisor.polish(await json(c)));
  });
  r.post('/adv/meta', jsonLimit, async c => {
    if (c.get('collabToken').label !== 'advisor') return apiError(c, 403, 'not_advisor', '这个令牌不是顾问的');
    const body = await json(c);
    checkFields(body, schemas['POST /adv/meta']);
    const result = operations.run(`POST ${c.req.path}`, body, 200, c.get('collabToken'), () => collab.advisor.meta(body), { scan: false });
    return c.json(result.body, result.status);
  });
  // T-163: the prototype document of a polishing conversation; only the advisor token writes it (whole tree or ops by id).
  r.get('/adv/:id/doc', c => c.json(collab.advdoc.get(c.req.param('id'))));
  r.put('/adv/:id/doc', jsonLimit, async c => {
    if (c.get('collabToken').label !== 'advisor') return apiError(c, 403, 'not_advisor', '这个令牌不是顾问的');
    const body = await json(c);
    checkFields(body, schemas['PUT /adv/:id/doc']);
    const result = operations.run(`PUT ${c.req.path}`, body, 200, c.get('collabToken'), () => collab.advdoc.put(c.req.param('id'), body, { by: 'agent', agent: c.get('collabToken').label }), { scan: false });
    if (result.replayed) c.header('x-collab-replayed', '1');
    return c.json(result.body, result.status);
  });
  // T-371 品牌表：agent（advisor、pm 令牌）读写；写法同 /api/collab/brand/:ticket。
  r.get('/brand/:ticket', c => c.json({ doc: collab.brand.get(c.req.param('ticket')) }));
  r.patch('/brand/:ticket', jsonLimit, async c => {
    const label = c.get('collabToken').label;
    if (['supervisor', 'pulse'].includes(label)) return apiError(c, 403, 'not_agent', '这个令牌不能改品牌表');
    return c.json(collab.brand.patch(c.req.param('ticket'), await json(c), { by: label ?? 'pm' }));
  });
  // T-156: the warning list of the latest rev (?wait=SECONDS, up to 60, waits for the render checks), and five tiers × light/dark shots.
  r.get('/adv/:id/doc/check', async c => c.json(await collab.advdoc.check(c.req.param('id'), { waitMs: Math.min(60, Math.max(0, Number(c.req.query('wait')) || 0)) * 1000 })));
  r.get('/adv/:id/doc/shot/:rev/:name', c => c.body(collab.advdoc.shotFile(c.req.param('id'), c.req.param('rev'), c.req.param('name')), 200, { 'content-type': 'image/png', 'cache-control': 'no-store' }));
  r.post('/adv/:id/doc/shots', jsonLimit, async c => c.json(await collab.advdoc.shots(c.req.param('id'), await json(c))));
  // T-156 第二期：设计器「提交」出的最新一版方案（各档图的附件编号、组件清单、验收条目、要／不要、定案包）
  r.get('/adv/:id/doc/plan', c => c.json(collab.advplan.read(c.req.param('id'))));
  // T-183 follow-up: a listener reports the slash commands of its conversation; Supervisor / advisor lists only with their own token.
  r.put('/commands/:conv', jsonLimit, async c => {
    const conv = c.req.param('conv'), label = c.get('collabToken').label;
    if ((conv === 'supervisor' || conv === 'advisor') && label !== conv) return apiError(c, 403, `not_${conv}`, '这个令牌不能报这个对话的命令');
    if (conv === 'pm' && (label === 'supervisor' || label === 'advisor')) return apiError(c, 403, 'not_pm', '这个令牌不能报 PM 对话的命令');
    const body = await json(c);
    checkFields(body, schemas['PUT /commands/:conv']);
    return c.json(collab.commands.put(conv, body));
  });
  // T-248: secrets in the Owner's own words, for the Mac connector to store in the shared vault (PM token only).
  // Each drop is deleted when the connector reports it stored; nothing else serves or keeps the values.
  const pmOnly = c => ['supervisor', 'advisor', 'pulse'].includes(c.get('collabToken').label) ? apiError(c, 403, 'not_pm', '这个令牌不能取') : null;
  r.get('/vault-drops', c => {
    const denied = pmOnly(c);
    if (denied) return denied;
    c.header('cache-control', 'no-store');
    return c.json({ drops: vaultDrops(store) });
  });
  r.post('/vault-drops/:id/done', c => pmOnly(c) ?? c.json({ ok: true, deleted: vaultDropDone(store, c.req.param('id')) }));
  // T-196: the bridge that words the result summary (model on the host) takes one request at a time and puts the sentences back.
  r.get('/result-summary/pending', c => {
    const denied = pmOnly(c);
    if (denied) return denied;
    c.header('cache-control', 'no-store');
    return collab.resultSummary.pending(Number(c.req.query('wait')) || 0, c.req.raw.signal).then(x => c.json(x));
  });
  r.put('/result-summary/:key', async c => pmOnly(c) ?? c.json(collab.resultSummary.put(c.req.param('key'), await json(c))));
  r.get('/inbox', async c => c.req.query('conv') === 'review' && !isOps(c) ? apiError(c,403,'not_ops','需要运维令牌') : c.json(await inbox.poll(c.req.query(), c.req.raw.signal)));
  r.post('/inbox/ack', async c => { const b = await json(c); checkFields(b, schemas['POST /inbox/ack']); if (Array.isArray(b.seqs)) b.seqs.forEach(s => guardSeq(c,s)); return c.json(inbox.ack(b)); });
  r.post('/inbox/release', async c => { const b = await json(c); checkFields(b, schemas['POST /inbox/release']); if (Array.isArray(b.seqs)) b.seqs.forEach(s => guardSeq(c,s)); return c.json(inbox.release(b)); });
  r.post('/inbox/:seq/joined', jsonLimit, async c => {
    const body = await json(c);
    checkFields(body, schemas['POST /inbox/joined']);
    const result = operations.run(`POST ${c.req.path}`, body, 200, c.get('collabToken'), () => inbox.joined(c.req.param('seq'), body));
    if (result.replayed) c.header('x-collab-replayed', '1');
    return c.json(result.body, result.status);
  });
  // T-357: the PM bridge transcribed a voice item itself (board STT slow or down) and writes that one copy back to the message;
  // the board's own STT for it is dropped. A transcript the board already finished wins (applied=false). Repeating is harmless.
  r.post('/inbox/:seq/transcript', jsonLimit, async c => {
    const body = await json(c);
    checkFields(body, schemas['POST /inbox/transcript']);
    if (typeof body.text !== 'string' || body.text.length > 20000) throw badField('text');
    if (body.lang != null && typeof body.lang !== 'string') throw badField('lang');
    const { item } = inbox.get(c.req.param('seq'));
    const say = item.say ?? {};
    if (item.kind !== 'say' || say.input !== 'voice' || !say.msgUid) throw new AppError(409, 'not_voice', '这条收件不是语音');
    const msg = deps.chatStore.getMsgByUid(say.msgUid);
    if (!msg || msg.kind !== 'voice' || msg.recalled_ms != null) throw new AppError(409, 'voice_gone', '这条语音已经撤回');
    const res = deps.chat.externalTranscript(msg.id, { text: body.text, lang: body.lang ?? null, source: body.source ?? 'pm_bridge' });
    const fresh = deps.chatStore.getMsgByUid(say.msgUid);
    return c.json({ applied: res.applied, transcript: fresh?.stt_state === 'done' ? (fresh.transcript ?? '') : null, item: inbox.get(c.req.param('seq')).item });
  });
  r.post('/inbox/:seq/reopen', async c => {
    if (c.req.raw.body) checkFields(await json(c), fields(''));
    return c.json(inbox.reopen(c.req.param('seq')));
  });
  r.get('/inbox/:seq', c => { guardSeq(c,c.req.param('seq')); return c.json(inbox.get(c.req.param('seq'))); });
  // PM activity (2026-11-22): dots, progress sentences, steps. Command / output text is shown verbatim to the Owner, so these
  // writes skip the secret scan; they never reach a push or a chat message.
  const activity = collab.activity;
  r.post('/activity/typing', jsonLimit, async c => { const b = await json(c); checkFields(b, schemas['POST /activity/typing']); return c.json({ ok: true, ...activity.setTyping(b) }); });
  const actWrite = (path, fn) => r.post(path, jsonLimit, async c => {
    const body = await json(c);
    checkFields(body, schemas[`POST ${path}`]);
    const result = operations.run(`POST ${c.req.path}`, body, 201, c.get('collabToken'), () => fn(body), { scan: false });
    if (result.replayed) c.header('x-collab-replayed', '1');
    return c.json(result.body, result.status);
  });
  actWrite('/activity/progress', b => activity.addProgress(b));
  actWrite('/activity/steps', b => activity.addStep(b));
  actWrite('/activity/end', b => activity.end(b));
  r.get('/activity/:seq', c => c.json(activity.detail(c.req.param('seq'))));
  r.all('/*', c => apiError(c, 404, 'not_found', '没有这个接口'));
  return r;
}
