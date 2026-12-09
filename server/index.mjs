import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { readFileSync, mkdirSync, writeFileSync, linkSync, unlinkSync } from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { modules } from '../config/env.mjs';
import { loadRuntime } from '../config/runtime.mjs';
import { openDb, migrate, HOST_MIGRATION } from './db.mjs';
import { createSessions, GLASSES_HEADER } from './session.mjs';
import { glassesRoutes, PAIR_PAGE } from './glasses.mjs';
import { embedCheckRoutes } from './embed-check.mjs';
import { createStore } from './store/index.mjs';
import { CHAT_MIGRATIONS } from './store/chat-schema.mjs';
import { AppError, apiError } from './errors.mjs';
import { createPush, deliveryMigration, deliveryRoutes } from './delivery/index.mjs';
import { mountAccounts, userSettings } from './accounts.mjs';
import { attachmentRoutes } from './routes/files.mjs';
import { createBoardChat } from './chat/index-board.mjs';
import { boardChatRoutes } from './routes/chat-board.mjs';
import { requireAdmin, requireLogin } from './auth.mjs';
import { mountStatic } from './static.mjs';
import { MAX_VIDEO_BYTES } from './chat/config.mjs';
import { prepareInstance, INSTANCE_MIGRATION } from './instance.mjs';
import { mountTyddLogin, tyddLoginConfig, TYDD_LOGIN_MIGRATION } from './tydd-login.mjs';

const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version;
const registered = await Promise.all(modules.map(name => import(`../modules/${name}/server/index.mjs`)));
function instanceKey(config) {
  if (config.secretKey) return config.secretKey;
  const path = resolve(dirname(config.dbPath), '.developer-key');
  try { return readFileSync(path); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const staging = path + '.' + randomUUID();
  writeFileSync(staging, randomBytes(32), { flag: 'wx', mode: 0o600 });
  try {
    try { linkSync(staging, path); } catch (error) { if (error.code !== 'EEXIST') throw error; }
  } finally { unlinkSync(staging); }
  return readFileSync(path);
}

export function createApp({ config = loadRuntime(), db = openDb(config.dbPath), now = Date.now, pushSend, ...chatOptions } = {}) {
  mkdirSync(config.dataDir, { recursive: true });
  migrate(db, [HOST_MIGRATION, INSTANCE_MIGRATION, ...CHAT_MIGRATIONS, deliveryMigration(59), TYDD_LOGIN_MIGRATION, ...registered.flatMap(m => m.migrations)]);
  const instance = prepareInstance(db, { ...config, secretKey: instanceKey(config) }, { now,
    ...(config.env ? {} : { loadRuntime: () => config }),
  });
  config = instance.config;
  const app = new Hono();
  const store = createStore({ db, dataDir: config.dataDir, now });
  const settings = userSettings(store, config);
  const sessions = createSessions({ db, cookieSecure: config.cookieSecure, trustProxy: config.trustProxy });
  const push = createPush({ db, config, settings, now, ...(pushSend && { send: pushSend }) });
  const workAccess = { allowed(id) {
    const user = store.users.getById(id);
    if (!user || user.disabled) return false;
    const allow = store.instanceSettings.get('chat.bots.pm.allow')?.value ?? config.work?.pm?.allowDefault ?? [];
    return allow === 'admins' ? user.role === 'admin' : Array.isArray(allow) && allow.includes(id);
  } };
  const chatModule = createBoardChat({ db, config, store, settings, push, now, workAccess, ...chatOptions });
  const requireViewer = c => {
    const viewer = sessions.current(c);
    if (!viewer) throw new AppError(401, 'unauthenticated', '请先登录');
    return viewer;
  };
  const host = { app, db, config, store, settings, sessions, push, now, workAccess, requireViewer, ...chatModule };
  app.onError((err, c) => {
    if (err instanceof AppError) return apiError(c, err.status, err.code, err.message, err.headers, err.extra);
    console.error('Request failed', c.req.method, c.req.routePath, err.name);
    return apiError(c, 500, 'internal_error', '服务暂时无法处理请求');
  });
  app.use('/api/*', async (c, next) => {
    c.header('cache-control', 'no-store');
    const origin = c.req.header('origin');
    // 带眼镜令牌请求头的请求不靠 Cookie，跨站页面也设不了这个头，不做来源检查（眼镜运行时发的 Origin 不确定）。
    if (!['GET','HEAD','OPTIONS'].includes(c.req.method) && origin && !c.req.header(GLASSES_HEADER)
        && origin !== config.publicOrigin && !config.extraOrigins.includes(origin)) {
      return apiError(c, 403, 'origin_denied', '请求来源不匹配');
    }
    if ((c.req.header('content-type') || '').startsWith('application/json')) {
      return bodyLimit({ maxSize: 4 * 1024 * 1024 })(c, next);
    }
    return next();
  });
  const running = registered.map(m => m.register(host));
  app.get('/version.json', c => c.json({ version, product: 'Digitaq Developer' }));
  app.get('/api/health', c => {
    try { return c.json({ ok: true, version, dbOk: true, needsSetup: !store.users.count() }); }
    catch { return c.json({ ok: false, version, dbOk: false }, 503); }
  });
  app.get('/api/config', c => c.json({ version, langs: ['en','zh','ja'], defaultLang: config.defaultLang,
    needsSetup: !store.users.count(), push: { enabled: push.enabled, vapidPublicKey: config.push?.publicKey },
    theme: (t => ({ ...t, name: t.name ?? t.theme ?? 'default' }))(store.instanceSettings.get('instance.appearance')?.value ?? { theme: 'default', glass: 5 }),
    // Fields the original single-file web client reads at start-up to decide it is talking to a real backend.
    routing: 'path',
    services: Object.fromEntries(['photos','videos','posts','chat'].map(id => [id, { slug: id, names: null }])),
    product: { modules: ['chat','collab'], home: 'collab' },
    workspace: { name: { en: '', zh: '', ja: '' } }, nav: { order: ['posts','photos','videos','chat'] },
    posts: { reactions: [], allowComments: true, allowReactions: true, contentLengthLimit: 8192, disallowPublicVisibility: true, enableDoubleClickEdit: false, imgProxy: false },
    geo: { enabled: false, map: false }, publicMedia: { photos: false, videos: false },
    video: { upload: { enabled: false }, clip: { enabled: false }, capture: { enabled: false, capsuleSec: 0 }, embed: { enabled: false } },
    instance: { description: '', logoUrl: '', weekStartDayOffset: 0, disallowChangeUsername: false, disallowChangeNickname: false },
    auth: { idps: host.authIdps ?? [], passwordAuthForUsers: true, rss: false }, // 「用 TYDD 登录」：配了才有（server/tydd-login.mjs）
    chat: { enabled: true, stt: { enabled: Boolean(config.stt?.url || config.stt?.mock) },
      transcription: Boolean(config.stt?.url || config.stt?.mock),
      assistant: { icons: [], iconColors: [], enabled: false, available: false, name: { en: '', zh: '', ja: '' }, avatarUrl: '', intro: { en: '', zh: '', ja: '' }, mode: 'off' },
      maxVoiceSec: Number(config.stt?.maxSeconds) || 300, maxVoiceBytes: 25 * 1024 * 1024, maxUploadBytes: store.instance.storage().uploadSizeLimitMb * 1024 * 1024, maxVideoBytes: MAX_VIDEO_BYTES,
      voiceMimes: ['audio/webm','audio/mp4','audio/mpeg','audio/ogg','audio/wav'], notifyInbound: false, liveLocation: false, liveLocationMap: null } }));
  app.route('/api/chat', boardChatRoutes(host));
  app.route('/api/attachments', attachmentRoutes(host));
  app.route('/api/push', deliveryRoutes(host));
  app.route('/api/glasses', glassesRoutes(host));
  app.get('/glasses', c => c.html(PAIR_PAGE));
  app.route('/api/embed-check', embedCheckRoutes(host));
  instance.mount(app, { requireLoginMiddleware: requireLogin(host), requireAdminMiddleware: requireAdmin() });
  instance.onChange(() => chatModule.reconfigure?.());
  // 用 TYDD 登录＋跨 App 的 /api/connect/v1/my-due（login-hub）；没配就什么都不挂。
  mountTyddLogin(host, { cfg: tyddLoginConfig(process.env, { publicOrigin: config.publicOrigin }), log: (l) => console.log(l) });
  mountAccounts(app, host);
  mountStatic(app, modules);
  const { app: routeApp, ...services } = host;
  Object.assign(app, services, { chatModule, collab: running.find(m => m.id === 'board')?.collab });
  app.close = () => {
    for (const module of running) module.stop?.();
    chatModule.chat.transcriber?.stop?.();
    chatModule.closeAll?.();
    chatModule.hub.stop();
    push.close?.();
  };
  return app;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const config = loadRuntime();
  // T-357: the per-request STT lines (message id, attempt, ok/reason, source; never the words) go to the container log,
  // so "this voice was transcribed once" can be read back. Other chat log lines stay off as before.
  const app = createApp({ config, log: line => { if (String(line).includes('"event":"chat_stt')) console.log(line); } });
  const server = serve({ fetch: app.fetch, port: config.port });
  console.log(`Digitaq Developer ${version} listening on port ${config.port}`);
  const stop = () => { app.close(); server.close(() => { app.db.close(); process.exit(0); }); };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}
