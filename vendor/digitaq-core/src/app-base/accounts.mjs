import { authRoutes, requireLogin } from './routes-auth.mjs';
import { adminRoutes } from './routes-admin.mjs';
import { setupRoutes } from './routes-setup.mjs';
import { AppError } from '../errors.mjs';

export function userSettings(store, config) {
  const defaults = () => ({
    lang: config.defaultLang, theme: 'system', 'push.collab.card': true,
    'push.chat.message': true, 'push.preview': true,
  });
  function getAll(id) {
    const values = defaults();
    for (const { key, value } of store.settings.rows(id)) {
      if (Object.hasOwn(values, key)) values[key] = JSON.parse(value);
    }
    return values;
  }
  function update(id, body, options) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new AppError(400, 'bad_setting', '请提交设置');
    const changes = {};
    for (const [key, value] of Object.entries(body)) {
      const valid = key === 'lang' ? ['zh', 'ja', 'en'].includes(value)
        : key === 'theme' ? ['system', 'light', 'dark'].includes(value)
        : Object.hasOwn(defaults(), key) && typeof value === 'boolean';
      if (!valid) throw new AppError(400, 'bad_setting', '设置项或值无效');
      changes[key] = JSON.stringify(value);
    }
    store.settings.put(id, changes, options);
    return getAll(id);
  }
  return { getAll, update };
}

export function mountAccounts(app, deps) {
  app.route('/api/setup', setupRoutes(deps));
  app.route('/api/auth', authRoutes(deps));
  app.route('/api/admin', adminRoutes(deps));
  app.get('/api/settings', requireLogin(deps), c => c.json({ settings: deps.settings.getAll(c.get('userId')) }));
  app.put('/api/settings', requireLogin(deps), async c => {
    const updates = await c.req.json().catch(() => null);
    return c.json({ settings: deps.settings.update(c.get('userId'), updates) });
  });
}
