// Visual-check fixture: named projects, tickets and cards for the Developer board.
//
//   import { seedBoard } from './board.mjs';
//   const out = await seedBoard(app, { baseUrl, user, password });
//
// `app` is the Hono app of server/index.mjs (createApp) — calls then go through app.request(), no socket needed.
// Pass `null` and a `baseUrl` to talk to a running instance over HTTP instead (loopback only).
// `user`/`password` is an existing administrator (it signs in, mints one PM token labelled "visual-check", and
// answers cards as that user). Nothing is read from or written to a credential store; the token never leaves memory.
//
// Everything goes through the same HTTP APIs as tools/nweb-pm and tools/dev-seed/seed.py (PM API + owner session);
// only test timestamps are written directly to the isolated database.
// Idempotent: a board that already has any ticket is left alone ({ seeded: false }).
import { deflateSync } from 'node:zlib';
import { randomBytes } from 'node:crypto';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Hono } from 'hono';
import { createIdeas, ideasRoutes, ideasAuth, IDEAS_V1 } from '../../../../vendor/digitaq-core/src/ideas/index.mjs';

export const LIVE_VERSION = '0.25.1';

// This app has no external services; give the real release poller an offline version response.
// T-275: ideas live in the shared pool on the Sora host, read and written with the person's 宇点令牌 token. The fixture
// brings an in-process stand-in pool (the same digitaq-core ideas routes the real host mounts) at https://sora.test and
// links the test account to token tok-1 (see seedBoard), so the candidate's real client code path runs without a network.
// Older bases ignore these settings (their ideas are local).
const SORA = 'https://sora.test';
export function mockVersions() {
  const sources = JSON.parse(readFileSync('./modules/board/product-versions.json', 'utf8'));
  const urls = new Set(sources.map(({ url }) => url));
  const ideas = createIdeas({ db: new DatabaseSync(':memory:'), dataDir: mkdtempSync(join(tmpdir(), 'vc-sora-pool-')), page: async () => null });
  const sora = new Hono();
  const verifyAccessToken = async raw => { if (!raw.startsWith('tok-')) throw new Error('bad token'); return { sub: raw.slice(4) }; };
  sora.route(IDEAS_V1, ideasRoutes({ ideas, auth: ideasAuth({ verifyAccessToken, sessionSub: () => null }) }));
  Object.assign(process.env, { DEV_IDEAS_URL: SORA, DEV_TYDD_URL: 'https://tydd.test', DEV_TYDD_LOGIN: 'on', DEV_TYDD_CLIENT_ID: 'vc', DEV_TYDD_CLIENT_SECRET: 'vc' });
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    if (u.origin === SORA) { const { signal, ...rest } = init; return sora.request(u.pathname + u.search, rest); }
    if (!urls.has(String(url))) throw new Error('Network is unavailable in the isolated visual fixture');
    return Response.json({ version: LIVE_VERSION });
  };
}

const PM = '/api/collab/pm';

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

// 402x874 portrait PNG that looks like a phone screenshot (header bar in `accent`, four grey cards). Same drawing as seed.py.
export function phonePng(accent) {
  const w = 402, h = 874, rows = [];
  for (let y = 0; y < h; y++) {
    let px = [255, 255, 255];
    if (y < 96) px = accent;
    else for (let i = 0; i < 4; i++) if (y >= 120 + i * 150 && y < 246 + i * 150) px = [236, 236, 240];
    const row = Buffer.alloc(1 + w * 3);
    for (let x = 0; x < w; x++) row.set(px, 1 + x * 3);
    for (let i = 0; i < 4; i++) if (y >= 140 + i * 150 && y < 152 + i * 150) for (let x = 24; x < 224; x++) row.set([60, 60, 67], 1 + x * 3);
    rows.push(row);
  }
  const chunk = (kind, data) => {
    const k = Buffer.from(kind), len = Buffer.alloc(4), crc = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    crc.writeUInt32BE(crc32(Buffer.concat([k, data])));
    return Buffer.concat([len, k, data, crc]);
  };
  return encodePng(w, h, rows, chunk);
}

function encodePng(w, h, rows, chunk) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat(rows), { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// 720x400 landscape line sketch (the "示意" picture of a plan card): two boxes joined by a line in `accent`, on white.
export function sketchPng(accent) {
  const w = 720, h = 400, rows = [];
  const inBox = (x, y, x0, y0, x1, y1) => x >= x0 && x < x1 && y >= y0 && y < y1;
  for (let y = 0; y < h; y++) {
    const row = Buffer.alloc(1 + w * 3);
    for (let x = 0; x < w; x++) {
      let px = [255, 255, 255];
      const edge = (x0, y0, x1, y1) => inBox(x, y, x0, y0, x1, y1) && !inBox(x, y, x0 + 4, y0 + 4, x1 - 4, y1 - 4);
      if (edge(60, 90, 300, 310) || edge(420, 90, 660, 310)) px = accent;
      if (inBox(x, y, 300, 196, 420, 204)) px = accent;
      if (inBox(x, y, 90, 130, 270, 142) || inBox(x, y, 450, 130, 630, 142)) px = [60, 60, 67];
      row.set(px, 1 + x * 3);
    }
    rows.push(row);
  }
  const chunk = (kind, data) => {
    const k = Buffer.from(kind), len = Buffer.alloc(4), crc = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    crc.writeUInt32BE(crc32(Buffer.concat([k, data])));
    return Buffer.concat([len, k, data, crc]);
  };
  return encodePng(w, h, rows, chunk);
}

function client(app, baseUrl) {
  let cookie = '';
  const origin = baseUrl ? baseUrl.replace(/\/$/, '') : null;
  if (!app) {
    if (!origin) throw new Error('seedBoard needs an app or a baseUrl');
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(origin).hostname)) throw new Error('seedBoard only runs against a loopback address');
  }
  return async function call(method, path, { json, raw, type, headers = {} } = {}) {
    const h = { ...headers };
    if (cookie) h.cookie = cookie;
    let body;
    if (json !== undefined) { h['content-type'] = 'application/json'; body = JSON.stringify(json); }
    else if (raw instanceof FormData) body = raw;
    else if (raw !== undefined) { h['content-type'] = type; body = raw; }
    if (origin && method !== 'GET') h.origin = origin;
    const res = app ? await app.request(path, { method, headers: h, body }) : await fetch(origin + path, { method, headers: h, body });
    for (const line of res.headers.getSetCookie?.() ?? []) {
      const [pair] = line.split(';'); const [name, value] = pair.split('=');
      if (name === 'nweb_sid') cookie = value ? `nweb_sid=${value}` : '';
    }
    let value = null;
    try { value = await res.json(); } catch {}
    return { status: res.status, body: value };
  };
}

export async function seedBoard(app, { baseUrl, user, password } = {}) {
  const call = client(app, baseUrl);
  let seq = 0;
  const run = randomBytes(4).toString('hex');
  const op = () => `vc-${run}-${++seq}`;
  const must = (r, ok, what) => { if (!ok.includes(r.status)) throw new Error(`board seed: ${what} -> ${r.status} ${JSON.stringify(r.body)?.slice(0, 200)}`); return r.body; };

  must(await call('POST', '/api/auth/signin', { json: { username: user, password } }), [200], 'sign in');
  // The shared ideas need the account linked to a 宇点令牌 token; link the test account to the stand-in pool's token.
  if (app?.tyddLinks) {
    const row = app.db.prepare('SELECT id FROM user WHERE username = ?').get(user);
    app.tyddLinks.link(row.id, '1', { accessToken: 'tok-1', refreshToken: null, expiresAt: Math.floor(Date.now() / 1000) + 86400 });
  }
  const { token } = must(await call('POST', '/api/admin/collab/tokens', { json: { label: 'visual-check' } }), [201], 'mint PM token');
  const auth = { authorization: `Bearer ${token}` };
  const pm = async (method, path, body, ok = [200, 201]) => must(await call(method, PM + path, { json: body && { opId: op(), ...body }, headers: auth }), ok, `${method} ${path}`);

  const existing = must(await call('GET', `${PM}/board`, { headers: auth }), [200], 'read board');
  if ((existing.tickets ?? existing.items ?? []).length) return { seeded: false };

  const ago = minutes => new Date(Date.now() - minutes * 60000).toISOString();
  const out = { seeded: true, tickets: {}, cards: {}, files: [] };
  const ticket = async (key, body) => { const t = (await pm('POST', '/tickets', body)).ticket; out.tickets[key] = t.id; return t.id; };
  // 0.89.0+ refuses a step of the stepShots kinds with neither a picture nor a noShot reason (第 N 步缺截图); older
  // servers refuse noShot as an unknown field. Ask the server which kinds need it (ops t_25dda05e).
  const shotKinds = (await call('GET', `${PM}/workflow`, { headers: auth })).body?.stepShots ?? [];
  const shotless = body => !shotKinds.includes(body.kind) || !body.try?.steps ? body
    : { ...body, try: { ...body.try, steps: body.try.steps.map(s => (s.image || s.noShot) ? s : { ...s, noShot: '这一步没有截图：演示卡' }) } };
  const card = async (key, body) => { const c = (await pm('POST', '/cards', shotless(body))).card; out.cards[key] = c.id; return c; };
  const run_ = (id, extra = {}) => pm('PATCH', `/tickets/${id}`, { state: 'run', ...extra });
  const lane = (id, laneId, body) => pm('PUT', `/tickets/${id}/lanes/${laneId}`, body);
  const png = async (accent, name, make = phonePng) => {
    const r = must(await call('POST', `${PM}/files?opId=${op()}&name=${encodeURIComponent(name)}`, { raw: make(accent), type: 'image/png', headers: auth }), [200, 201], 'upload picture');
    out.files.push(r.fileId); return r.fileId;
  };

  for (const [id, name, note] of [
    ['app', '家庭相册 App', '照片、视频、动态'], ['board', '协作看板', '工单、卡片、聊天'],
    ['developer', 'Developer', '看板自己的改进'], ['hermes', 'Hermes 团队', '助手团队自己的事（这里没有工单，用来看空项目）'],
  ]) await pm('POST', '/projects', { id, name, note });

  // --- running / waiting tickets ---------------------------------------------------------------------------------
  const t1 = await ticket('flash', { project: 'app', type: 'bug', flow: 'full', title: '照片详情页：左右滑动切换时不要闪白', said: ['翻照片的时候中间会白一下，很晃眼'], understanding: '相邻两张切换时先清空再加载，出现一帧空白', added: ['顺带预加载前后各一张'], asks: ['切换不闪白', '快速连翻十张不卡'] });
  const t2 = await ticket('subtitle', { project: 'app', type: 'bug', title: '视频播放：横屏后控制条挡住字幕', said: ['横过来看字幕被进度条盖住了'], understanding: '横屏时字幕没有给控制条让位', asks: ['控制条出现时字幕上移'] });
  const t3 = await ticket('voice', { project: 'board', type: 'feature', flow: 'full', title: '卡片可以直接用语音回复', said: ['我在外面走路的时候想直接说话回卡'], understanding: '卡片底部加长按说话，松手出文字，可改后发送', asks: ['长按说话', '发送前能改字', '嘈杂环境给出重录'] });
  const t4 = await ticket('grouping', { project: 'board', type: 'feature', title: '工单列表按「在等谁」分组', said: ['我想一眼看出哪些在等我'], understanding: '列表顶部固定一组「等你」，其余按进行中、排队', state: 'queue' });
  const t5 = await ticket('longimg', { project: 'app', type: 'feature', title: '动态里长图自动折叠', said: ['长截图把整屏都占了'], understanding: '超过两屏高的图默认折叠，点开看全图' });
  for (const [t, text] of [[t1, '收到，按「切换不闪白＋连翻不卡」两项做，今天下午出原型。'], [t2, '收到，先在模拟器上复现横屏字幕遮挡。'], [t3, '收到，三项诉求都记下了，先出一版给你试手感。']])
    await pm('POST', '/messages', { kind: 'intake', ticket: t, text });

  await run_(t1, { waitingOn: { who: 'owner', note: '等你在手机上试一下' }, nextNote: '你确认后上线' });
  await lane(t1, 'L1', { kind: 'claude', title: '预加载前后各一张', state: 'done', deliverable: '原型已更新' });
  await lane(t1, 'L2', { kind: 'hermes', title: '回归测试', state: 'doing', assignee: '运维', phase: 'merge', startedAt: ago(41), heartbeatAt: ago(0) });
  await card('flash', { ticket: t1, kind: 'proto', todo: '在手机上连续左右翻十张照片，看还有没有闪白', ifNot: '不确认的话这项先不上线，停在原型', see: { text: '原型已更新：切换时保留上一张直到新图就绪' }, try: { steps: [{ do: '打开任意相册，点开一张照片', expect: '进入详情页' }, { do: '快速左右滑动十次', expect: '中间不出现白屏' }] }, reply: { mode: 'yesno', items: [{ q: '切换不闪白', rec: null }, { q: '连翻十张不卡', rec: null }] } });

  await run_(t2, { waitingOn: { who: 'dev', note: '正在改横屏布局' } });
  await lane(t2, 'L1', { kind: 'hermes', title: '字幕让位', state: 'doing', assignee: '开发', phase: 'build', note: '改完横屏布局，正在跑检查', synced: true, startedAt: ago(23), heartbeatAt: ago(3) });
  await lane(t2, 'L2', { kind: 'hermes', title: '字幕样式', state: 'doing', assignee: '开发', phase: 'build', startedAt: ago(5), heartbeatAt: ago(1) });
  await lane(t2, 'L3', { kind: 'hermes', title: '控制条自动隐藏', state: 'done', assignee: '开发', phase: 'build' });
  await pm('PUT', `/tickets/${t2}/lanes/L1/activity`, { items: [
    [95, 'status', '开工'], [80, 'comment', '先在模拟器上复现横屏遮挡，控制条出现时字幕没有上移。'],
    [52, 'comment', '找到原因：字幕容器按竖屏的安全区算底边距，横屏时没有加控制条高度。改成取两者较大值。'],
    [12, 'status', '交回待审：横屏字幕让位已改，附横屏前后对比图'], [4, 'status', '要求返工：日文长句折行后第三行被控制条盖住'], [1, 'status', '开工'],
  ].map(([m, kind, text]) => ({ at: ago(m), kind, who: '开发', text })) });

  await run_(t3, { waitingOn: { who: 'owner', note: '等你选方案' } });
  await lane(t3, 'L1', { kind: 'hermes', title: '语音回复方案', state: 'review', assignee: 'PM', phase: 'review' });
  await card('decide', { ticket: t3, kind: 'plan', todo: '选一个语音回复的做法', ifNot: '不选的话按推荐方案做', try: { none: '方案阶段，暂时没有可试的' },
    reply: { mode: 'choice', options: [{ key: 'hold', title: '长按说话，松手出文字', sub: '和聊天里一样，最顺手', rec: true }, { key: 'tap', title: '点一下开始，再点一下结束', sub: '适合说很长的话', rec: false }] },
    more: [['为什么推荐长按', '和聊天输入框的习惯一致，不用再学一遍']] });

  await lane(t4, 'L1', { kind: 'hermes', title: '分组列表', state: 'blocked', assignee: '开发', note: '等后端新字段先上线' });

  // --- the three attachment variants -----------------------------------------------------------------------------
  await run_(t5, { waitingOn: { who: 'pm', note: '排在照片详情页之后' } });
  await lane(t5, 'L1', { kind: 'hermes', title: '长图折叠', state: 'todo', assignee: '开发', queueAhead: 2 });
  const long = [];
  for (const [name, accent] of [['动态 · 折叠前', [10, 132, 255]], ['动态 · 折叠后', [48, 164, 108]], ['点开看全图', [94, 92, 230]]]) long.push({ fileId: await png(accent, `${name}.png`), caption: name });
  await card('longimg', { ticket: t5, kind: 'proto', notify: 'silent', todo: '看三张手机截图，确认长图折叠后的样子', ifNot: '不确认就先按现在的样子做',
    see: { text: 'iPhone 17 Pro 上的三个画面：折叠前、折叠后、点开看全图。', images: long }, try: { steps: [{ do: '点开第一张图', expect: '查看窗居中弹出，左右滑动换图' }] }, reply: { mode: 'pass' } });

  const accents = [[10, 132, 255], [48, 164, 108], [255, 149, 0], [175, 82, 222], [60, 60, 67]];
  const pics = [];
  for (const [i, a] of accents.entries()) pics.push(await png(a, `item${i}.png`));
  const ta = await ticket('itemYesNo', { project: 'board', type: 'feature', title: '逐项配图：五项要不要做', said: ['每项配自己的图'], understanding: '五项逐项答' });
  const tb = await ticket('itemChoice', { project: 'board', type: 'feature', title: '逐项配图：三选一', said: ['每个选项配自己的图'], understanding: '三选一' });
  for (const t of [ta, tb]) await run_(t, { waitingOn: { who: 'owner', note: '等你逐项选' } });
  const names = ['视频离线', '实况照片', '动态长图', '设置页字号', '深色模式'];
  await card('itemYesNo', { ticket: ta, kind: 'proto', notify: 'silent', todo: '五项逐项选：要做的点要，不做的点不要', ifNot: '不选就都不做', see: { text: '每一项的画面见各项左边的图。' }, try: { none: '看图即可' },
    reply: { mode: 'yesno', items: names.map((n, i) => ({ q: `${n}：按图做`, rec: i < 4 ? true : null, image: pics[i] })) } });
  await card('itemChoice', { ticket: tb, kind: 'plan', notify: 'silent', todo: '三选一：选一个做法', ifNot: '不选按推荐做', see: { text: '每个选项左边是它的图。' }, try: { none: '看图即可' },
    reply: { mode: 'choice', options: [
      { key: 'A', title: '方案 A 紧凑', sub: '第一张图', rec: false, image: pics[0] },
      { key: 'B', title: '方案 B 宽松', sub: '第二张图', rec: false, image: pics[1] },
      { key: 'C', title: '方案 C 大字', sub: '第三张图', rec: true, image: pics[2] }] } });

  // --- checklist card: five numbered steps -> tick boxes ---------------------------------------------------------
  const tl = await ticket('checklist', { project: 'developer', type: 'feature', title: '勾选框检查：试用清单', said: ['试用时想一项项打勾'], understanding: '卡片上的步骤可以勾' });
  await run_(tl, { waitingOn: { who: 'owner', note: '等你试用并打勾' } });
  await card('checklist', { ticket: tl, kind: 'proto', todo: '按清单试一遍，每做完一项就打勾\n\n- [ ] 打开看板\n- [ ] 点开一张卡', ifNot: '没勾完的写在回复里', see: { text: '- [ ] 看顶部简报卡' },
    try: { steps: [1, 2, 3].map(n => ({ do: `第 ${n} 步：试一项`, expect: `看到第 ${n} 项的结果` })) }, reply: { mode: 'pass' } });


  // --- T-378: cards written like a product page: his sentence on top, a main picture, three lines, the rest folded ------------------
  const ts1 = await ticket('saidPlan', { project: 'developer', type: 'feature', source: 'owner', title: '看板卡面：卡顶放他自己的原话', said: ['卡太乱，看不懂在干什么', '我想一眼看出这是我哪句话', '卡上的字最多三行，其余折叠起来'], understanding: '卡顶一行放他的原话，主图在上，字三行' });
  const ts2 = await ticket('saidProto', { project: 'developer', type: 'feature', source: 'owner', title: '卡片主图随阶段换：方案示意、原型画面', said: ['卡的主体应该是一张图，不是字'], understanding: '同一位置：方案阶段示意图，原型好了换原型画面' });
  const ts3 = await ticket('saidNone', { project: 'developer', type: 'change', title: '团队自查：卡面不出现内部卡号', understanding: '团队自己发现的，没有他的原话' });
  // a release card is only issued for a ticket that really is his (see t10 below): his sentence comes in through the chat
  const sayReal = '卡上要有设备上的实际截图';
  const { homeConvUid: convReal } = must(await call('GET', '/api/collab'), [200], 'read test conversation');
  must(await call('POST', `/api/chat/conversations/${encodeURIComponent(convReal)}/messages`, { json: { clientId: op(), kind: 'text', text: sayReal } }), [201], 'send test request');
  const sourceReal = (await pm('GET', '/inbox?limit=50')).items.find(item => item.say?.text === sayReal);
  if (!sourceReal) throw new Error('test request missing from inbox');
  const ts4 = await ticket('saidReal', { project: 'developer', type: 'feature', title: '看板卡面照官网介绍作品写：做好了', fromInbox: [sourceReal.seq], understanding: '做好后主图换成设备实拍' });
  for (const t of [ts1, ts2, ts3, ts4]) await run_(t, { waitingOn: { who: 'owner', note: '等你看一眼' } });
  const sketch = await png([10, 132, 255], '示意 · 卡面.png', sketchPng);
  const shot = await png([48, 164, 108], '原型 · 卡面.png');
  await card('saidPlan', { ticket: ts1, kind: 'plan', todo: '看一眼这张示意图：卡顶放你自己的话，下面是图，再下面只有三行字。', ifNot: '已照推荐做了，明天中午前到手。',
    see: { text: '卡顶一行：T 编号加你说过的那句话；主图固定在标题下；这段字会收进「详细」。', images: [{ fileId: sketch, caption: '卡面示意' }] }, try: { none: '方案阶段，暂时没有可试的' }, reply: { mode: 'pass' },
    more: [['为什么这样排', '他看卡最大的困难是忘了当时想要什么，所以把原话放在卡顶。']] });
  await card('saidProto', { ticket: ts2, kind: 'proto', todo: '点进原型上手试一下，主图是不是一眼能看懂。', ifNot: '不回就先按原型做。', see: { text: '原型已更新：主图在原型好了之后换成原型画面。', images: [{ fileId: shot, caption: '原型画面' }] },
    try: { steps: [{ do: '打开原型', expect: '主图在标题下面' }] }, reply: { mode: 'pass' } });
  await card('saidNone', { ticket: ts3, kind: 'plan', todo: '看一眼：卡面里的内部卡号已去掉。', ifNot: '不回就按现在的做。', see: { text: '只留 T 编号。' }, try: { none: '方案阶段，暂时没有可试的' }, reply: { mode: 'pass' } });
  await card('saidReal', { ticket: ts4, kind: 'release', notify: 'silent', todo: '看一眼设备上的实拍，确认这样可以放出。', ifNot: '不确认就先不放出。', see: { text: '设备实拍：iPhone 17 Pro，亮色。', images: [{ fileId: shot, caption: 'iPhone 17 Pro 实拍' }] },
    try: { steps: [{ do: '打开看板', expect: '卡顶有你的原话' }] }, notVerified: '还没改好：Duo 内屏横屏的折叠样式。', more: [['结论', '卡面已按新写法显示'], ['验过什么、在什么环境', '隔离测试看板'], ['没验到', 'Duo 内屏横屏'], ['三步', '打开看板、点开卡、展开详细']], reply: { mode: 'close' } });
  // he changes what he said: the plan card still waiting from before is withdrawn by the server
  const ts5 = await ticket('saidStale', { project: 'developer', type: 'feature', title: '卡片放在设置里还是首页', source: 'owner', said: ['先做个按钮'], understanding: '按钮放首页' });
  await run_(ts5, { waitingOn: { who: 'owner', note: '等你看一眼' } });
  await card('saidStale', { ticket: ts5, kind: 'plan', todo: '看一眼：按钮放首页。', ifNot: '不回就按推荐做。', see: { text: '按钮放在首页右上角。' }, try: { none: '方案阶段，暂时没有可试的' }, reply: { mode: 'pass' } });
  const cur5 = (await pm('GET', `/tickets/${ts5}`)).ticket;
  await pm('PATCH', `/tickets/${ts5}`, { ifRev: cur5.rev, said: ['先做个按钮', '改成放在设置里'] });

  // --- developer project: long titles, one closed ------------------------------------------------------------------
  const t7 = await ticket('brief', { project: 'developer', type: 'feature', flow: 'full', title: '进度简报卡：这一条的标题故意写得很长很长很长很长很长很长很长很长很长，用来检查省略号不会撑出卡片', said: ['你不在的时候发生了什么，一进看板就能看到，而且这句话也故意写得很长很长很长很长很长很长'], understanding: '看板顶部加一张可收起的简报卡' });
  await pm('PATCH', `/tickets/${t7}`, { release: '0.26.0' });
  await run_(t7, { waitingOn: { who: 'owner', note: '等你看一眼手感' } });
  await card('brief', { ticket: t7, kind: 'proto', todo: '打开看板，看顶部的简报卡好不好读', ifNot: '不确认就不上线', see: { text: '简报卡已出原型' }, try: { none: '没有要试的' }, reply: { mode: 'pass' } });
  const t8 = await ticket('fontsize', { project: 'developer', type: 'change', title: '设置页字号调整', said: ['设置里的字有点小'], understanding: '字号提高一档' });
  await pm('PATCH', `/tickets/${t8}`, { result: '字号已调大一档' });
  await pm('POST', `/tickets/${t8}/step`, { close: true });

  // --- done + answered ----------------------------------------------------------------------------------------------
  const t6 = await ticket('expiry', { project: 'app', type: 'feature', title: '分享链接可以设有效期', said: ['分享出去的链接想设个过期时间'], understanding: '分享时可选 1 天／7 天／永久' });
  const c6 = await card('expiry', { ticket: t6, kind: 'proto', todo: '试一下分享时选有效期', ifNot: '不确认就不上线', see: { text: '原型已更新' }, try: { none: '没有要试的' }, reply: { mode: 'pass' } });
  must(await call('POST', `/api/collab/cards/${c6.id}/reply`, { json: { clientId: `vc-${run}-ans1`, rev: c6.rev, ok: true } }), [200, 201], 'answer card');
  await pm('PATCH', `/tickets/${t6}`, { result: '分享时可选有效期，已在原型确认' });
  await pm('POST', `/tickets/${t6}/step`, { close: true });

  const t9 = await ticket('stale', { project: 'app', type: 'bug', title: '字幕多语言回归：补验日文与英文字幕换行', said: ['日文字幕换行位置不对'], understanding: '已修，等补验确认日文和英文都不再错行' });
  await pm('POST', '/messages', { kind: 'info', ticket: t9, text: '修复已经提交，补验卡排上了，验完回你。日文、英文两种字幕都会各跑一遍，确认换行位置和断词都正常。' });
  await run_(t9, { waitingOn: { who: 'dev', note: '补验在跑' } });
  await lane(t9, 'L1', { kind: 'hermes', title: '补验日文英文字幕', state: 'doing', assignee: '开发', phase: 'build', startedAt: ago(14), heartbeatAt: ago(2) });

  const quote = '我刚打回一张结单卡，想再看一遍它写了什么、我回了什么';
  const {homeConvUid: conv} = must(await call('GET', '/api/collab'), [200], 'read test conversation');
  must(await call('POST', `/api/chat/conversations/${encodeURIComponent(conv)}/messages`, {json: {clientId: op(), kind: 'text', text: quote}}), [201], 'send test request');
  const {items: inbox} = await pm('GET', '/inbox?limit=50');
  const source = inbox.find(item => item.say?.text === quote);
  if (!source) throw new Error('test request missing from inbox');
  const t10 = await ticket('release', { project: 'board', type: 'feature', title: '结单：把答过的卡留在动态里', fromInbox: [source.seq], understanding: '动态页里能点开每一张答过的卡' });
  const linked = (await pm('GET', `/tickets/${t10}`)).ticket;
  if (linked.source !== 'owner' || linked.said[0] !== quote) throw new Error('test request not linked');
  const c10 = await card('release', { ticket: t10, kind: 'release', notify: 'silent', todo: '确认这张工单可以结单', ifNot: '不确认就继续留在进行中', see: { text: '动态页按天分组。配图为测试示意。', images: [{fileId: pics[0]}] }, try: { steps: [{do: '打开动态，点开答过的卡', expect: '能看到卡片原文和回答'}] }, notVerified: '未在真机验证。', more: [['结论','测试示例'],['验过什么、在什么环境','隔离测试看板'],['没验到','真机'],['三步','发测试消息、关联工单、回复结单卡']], reply: { mode: 'close' } });
  must(await call('POST', `/api/collab/cards/${c10.id}/reply`, { json: { clientId: `vc-${run}-ans2`, rev: c10.rev, ok: false, text: '不能结。点开答过的卡看不到我当时写的回答，只看到「已回复」三个字。' } }), [200, 201], 'answer release card');

  // --- ideas, PM chat lines, feed -----------------------------------------------------------------------------------
  await pm('POST', '/ideas', { title: '看板首页放一个「今天要我做的」', text: '早上打开就知道今天要回哪几张卡', said: ['早上打开就知道今天要回哪几张卡'], project: 'board' });
  await pm('POST', '/ideas', { title: '照片按人物自动成册', text: '想把孩子的照片自动归到一起', said: ['想把孩子的照片自动归到一起'], project: 'app' });
  await pm('POST', '/say', { text: '早。昨晚把照片详情页的闪白修了，原型已更新，卡在看板上等你试。' });
  await pm('POST', '/say', { text: '另外语音回卡有两种做法，我发了一张选择卡，你有空看一眼。' });
  await pm('POST', '/say', { text: '横屏遮挡已复现，今天内给你一版。', ctx: { kind: 'ticket', id: t2 } });

  const {advisor} = must(await call('POST', '/api/collab/adv/polish', { json: { ticket: t1 } }), [200], 'open polish conversation');
  // Keep the greeting's rendered minute identical when the two fixtures are seeded at different times.
  app.db.prepare(`UPDATE nweb_chat_msg SET created_ms = ?
    WHERE conv_id = (SELECT id FROM nweb_chat_conv WHERE uid = ?) AND seq = 1`)
    .run(Date.UTC(2024, 0, 2, 0, 5), advisor.id);
  app.collab.advdoc.put(advisor.id, {baseRev: 0, title: '照片详情原型', root: {
    id: 'root', t: 'NavigationStack', p: {title: '照片详情'}, c: [{id: 'body', t: 'Placeholder', p: {text: '合成预览内容'}}],
  }});
  const { homeConvUid } = must(await call('GET', '/api/collab'), [200], 'read PM conversation');
  const chat = `/api/chat/conversations/${encodeURIComponent(homeConvUid)}`;
  const send = async value => must(await call('POST', chat + '/messages', { json: { clientId: op(), ...value } }), [201], 'send fixture message');
  for (const completed of [true, false]) {
    const text = completed ? '请把上一次的检查记录折叠起来。' : '请量一下窄屏顶部有没有重叠。';
    await send({kind: 'text', text});
  }
  const {items} = await pm('GET', '/inbox?limit=50');
  const runs = items.filter(i => i.say?.text === '请把上一次的检查记录折叠起来。' || i.say?.text === '请量一下窄屏顶部有没有重叠。');
  if (runs.length !== 2) throw new Error(`expected two chat activity inputs, got ${runs.length}`);
  for (const {seq, say} of runs) {
    const completed = say.text === '请把上一次的检查记录折叠起来。';
    await pm('POST', '/activity/progress', {seq, text: '先收集两种窗口大小的显示记录。'});
    await pm('POST', '/activity/steps', {seq, step: {id: 'sample', label: '核对标题与按钮位置', tool: 'read_file',
      output: '标题与按钮在同一屏上。\n第二行是窄屏的测量结果。', state: completed ? 'done' : 'running'}});
    if (completed) await pm('POST', '/activity/end', {seq, state: 'completed'});
    else {
      const renew = () => app.collab.activity.setTyping({seq, on: true, ttlSec: 180});
      renew();
      // The synthetic run stays active across the profile batches, just as a live agent renews it.
      setInterval(renew, 60_000).unref();
    }
  }
  const upload = async (name, mime, kind) => {
    const form = new FormData();
    form.set('kind', kind);
    form.set('file', new File([readFileSync(new URL(name, import.meta.url))], name, {type: mime}));
    return must(await call('POST', chat + '/files', {raw: form}), [201], `upload ${name}`).file.id;
  };
  await send({kind: 'voice', fileId: await upload('voice.wav', 'audio/wav', 'voice'),
    voice: {durationMs: 3000, waveform: Array.from({length: 48}, (_, i) => Math.round(200 * Math.abs(Math.sin(i / 2))))}});
  await send({kind: 'file', fileId: await upload('clip.webm', 'video/webm', 'file')});

  // --- optional: make the ticket t9 message look 25 h old, spread the event log over three days (best effort) -------
  try {
    const db = app?.db;
    if (db?.prepare) {
      db.prepare('UPDATE nweb_collab_message SET created_ms = created_ms - ? WHERE ticket_id = ?').run(25 * 3600 * 1000, t9);
      const max = db.prepare('SELECT MAX(id) m FROM nweb_collab_event').get()?.m ?? 0;
      const day = 86400000, d2 = Math.floor(max / 3), d1 = Math.floor(max * 2 / 3);
      db.prepare('UPDATE nweb_collab_event SET at_ms = at_ms - ? WHERE id <= ?').run(2 * day, d2);
      db.prepare('UPDATE nweb_collab_event SET at_ms = at_ms - ? WHERE id > ? AND id <= ?').run(day, d2, d1);
      out.backdated = true;
    }
  } catch (error) { out.backdated = false; out.backdateError = String(error.message ?? error).slice(0, 120); }
  return out;
}
