import { parseCollabConfig } from './collab/config.mjs';
import { COLLAB_MIGRATION, COLLAB_MIGRATION_2, COLLAB_MIGRATION_3, COLLAB_MIGRATION_4, COLLAB_MIGRATION_6 } from './collab/schema.mjs';
import { createCollab } from './collab/index.mjs';
import { collabRoutes, adminCollabRoutes } from './routes/collab.mjs';
import { pmCollabRoutes } from './routes/collab-pm.mjs';
import { ascRoutes } from './routes/asc.mjs';
import { digestRoutes } from './routes/digest.mjs';

export const id = 'board';
export const name = id;
export const migrations = Object.freeze([COLLAB_MIGRATION, COLLAB_MIGRATION_2, COLLAB_MIGRATION_3, COLLAB_MIGRATION_4, COLLAB_MIGRATION_6]);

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
  const routeDeps = { ...deps, collab };
  app.route('/api/asc', ascRoutes(routeDeps));
  app.route('/api/digest', digestRoutes(routeDeps));
  app.route('/api/collab/pm', pmCollabRoutes(routeDeps));
  app.route('/api/collab', collabRoutes(routeDeps));
  app.route('/api/admin/collab', adminCollabRoutes(routeDeps));
  return { id, collab, migrations, stop: collab.stop };
}

export function createModule() {
  return { id, migrations, register };
}

export default { id, migrations, register };

