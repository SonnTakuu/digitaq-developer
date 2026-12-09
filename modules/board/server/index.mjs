import { parseCollabConfig } from './collab/config.mjs';
import { migrations } from './schema.mjs';
import { createCollab } from './collab/index.mjs';
import { collabRoutes, ideasV1Routes, adminCollabRoutes, ticketReleaseRoutes } from './routes/collab.mjs';
import { pmCollabRoutes } from './routes/collab-pm.mjs';
import { ascRoutes } from './routes/asc.mjs';
import { digestRoutes } from './routes/digest.mjs';
import { createIdeasClient } from '#digitaq-core/ideas/client.mjs';
import { createIdeaPool } from './collab/idea-pool.mjs';

export const id = 'board';
export const name = id;
export { migrations };

/**
 * Register the extracted app-107 collaboration backend with the host.
 *
 * The host owns the account/session/database/attachment/chat services. This
 * module only owns nweb_collab_* tables and the three route groups. The
 * single registration entry is intentionally small so config/modules.json is
 * the only module manifest a host needs to maintain.
 */
export function register(host) {
  const {
    app, db, config = {}, store, sessions, chat, chatStore, hub, push,
    workAccess = { allowed: () => true }, log = () => {}, now = Date.now,
  } = host;
  if (!app || !db || !store || !chat || !chatStore) {
    throw new Error('board module requires host app, db, store, chat and chatStore services');
  }
  const env = host.env ?? config.env ?? (Object.hasOwn(config, 'NWEB_COLLAB') ? config : {});
  const collabConfig = config.collab ?? parseCollabConfig(env);
  const moduleConfig = {
    ...config,
    collab: collabConfig,
    // app-107 collab reuses the PM display name and chat slug from work.
    work: config.work ?? { pm: { names: { zh: 'PM' } } },
    dataDir: config.dataDir ?? host.dataDir,
  };
  if (!moduleConfig.dataDir) throw new Error('board module requires host dataDir');
  const deps = {
    ...host,
    config: moduleConfig,
    sessions,
    store,
    chat,
    chatStore,
    hub,
    push,
    workAccess,
    now,
    log,
  };
  const collab = createCollab({ db, config: moduleConfig, workAccess, chat, chatStore, hub, push, now, log });
  // T-275：灵感池在 Sora 服务端（DEV_IDEAS_URL，默认正式站），用他的宇点令牌读写；令牌来自 server/tydd-login.mjs 挂在 host 上的 links（挂得比本模块晚，所以每次现取）。
  // T-275 返修：1 号（看板主人）没连宇点令牌也要能用灵感（搬到 Sora 前不需要这一步连接）：没连时改用 Sora 发的 sora:ideas 令牌（DEV_IDEAS_PM_TOKEN，只能到主人自己的灵感池）。别的人不借，没连照旧回 409。
  const pmToken = () => String(env.DEV_IDEAS_PM_TOKEN || process.env.DEV_IDEAS_PM_TOKEN || '').trim() || null;
  const tokenFor = Object.assign(async (uid) => (await host.tyddLinks?.accessToken(uid)) || (uid === collabConfig.ownerId ? pmToken() : null), { forget: (uid) => host.tyddLinks?.accessToken.forget(uid) });
  let ideasClient = null;
  const ideaPool = createIdeaPool({
    client: () => (ideasClient ??= createIdeasClient({ baseUrl: env.DEV_IDEAS_URL || process.env.DEV_IDEAS_URL || 'https://example.com', tokenFor, fetchImpl: host.ideasFetch })),
    ownerId: () => collabConfig.ownerId, store: collab.store });
  const routeDeps = { ...deps, collab, ideaPool };
  app.route('/api/ideas/v1', ideasV1Routes(routeDeps));
  app.route('/api/asc', ascRoutes(routeDeps));
  app.route('/api/digest', digestRoutes(routeDeps));
  app.route('/api/collab/pm', pmCollabRoutes(routeDeps));
  const ticketRelease = ticketReleaseRoutes(routeDeps);
  app.route('/api', ticketRelease);
  app.route('/api/collab', ticketRelease);
  app.route('/api/collab', collabRoutes(routeDeps));
  app.route('/api/admin/collab', adminCollabRoutes(routeDeps));
  return { id, collab, ideaPool, migrations, stop: collab.stop };
}

export function createModule() {
  return { id, migrations, register };
}

export default { id, migrations, register };

