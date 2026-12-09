// 宿主依赖：npm 包 hono。用法：app.route('/api/admin', adminRoutes({ store, sessions, settings, config, push }))。
import { Hono } from 'hono';
const LANGS = ['zh', 'ja', 'en'];
import { writeTx } from '../db.mjs';
import { ROLES, isValidUsername } from './codec.mjs';
import { apiError } from '../errors.mjs';
import { hashPassword, checkNewPassword } from './password.mjs';
import { requireLogin, requireAdmin, passwordError } from './routes-auth.mjs';

export const MAX_DISPLAY_NAME = 64;
export const USERNAME_RULE = '用户名只能用字母、数字和连字符（不能以连字符开头或结尾），最多 32 位';
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// 显示名：去掉首尾空白后 1–64 个字，不能有控制字符。
export function cleanDisplayName(v) {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  if (!t || [...t].length > MAX_DISPLAY_NAME || /[\u0000-\u001f\u007f]/.test(t)) return null;
  return t;
}

const parseId = (text) => (/^[1-9]\d{0,9}$/.test(text) ? Number(text) : null);

export function adminRoutes({ store, sessions, settings, config, push }) {
  const r = new Hono();
  r.use('*', requireLogin({ sessions }));
  r.use('*', requireAdmin());

  // push.apnsConfigError() is an optional runtime signal from the delivery layer.
  r.get('/diagnostics', (c) => {
    const invalid = Boolean(config.apns?.configError) || push?.apnsConfigError?.() === true;
    return c.json({ items: invalid ? [{ code: 'apns_config_invalid', message: '苹果推送：配置无效' }] : [] });
  });

  const present = (u) => ({ id: u.id, username: u.username, displayName: u.displayName, role: u.role, disabled: u.disabled, lang: settings.getAll(u.id).lang });
  const userNotFound = (c) => apiError(c, 404, 'user_not_found', '没有这个用户');

  r.get('/users', (c) => c.json({ items: store.users.list().map(present), nextCursor: null }));

  r.post('/users', async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!isPlainObject(body)) return apiError(c, 400, 'bad_request', '请提交要新建的用户信息');
    const { username, password } = body;
    if (!isValidUsername(username)) return apiError(c, 400, 'bad_username', USERNAME_RULE);
    const displayName = cleanDisplayName(body.displayName);
    if (!displayName) return apiError(c, 400, 'bad_display_name', `显示名不能是空的，最多 ${MAX_DISPLAY_NAME} 个字`);
    const problem = checkNewPassword(password);
    if (problem) throw passwordError(problem);
    const role = body.role === undefined ? 'user' : body.role;
    if (!ROLES.includes(role)) return apiError(c, 400, 'bad_role', '角色只能是 admin 或 user');
    const lang = body.lang === undefined || body.lang === null || body.lang === '' ? config.defaultLang : body.lang;
    if (!LANGS.includes(lang)) return apiError(c, 400, 'bad_lang', `界面语言只能是 ${LANGS.join('、')}`);

    const passwordHash = await hashPassword(password);
    // 用户行和 lang 在同一个事务里写：不会出现「用户建好了、语言没写上」。
    const id = writeTx(store.db, () => {
      const uid = store.users.insertInTx({ username, displayName, passwordHash, role });
      settings.update(uid, { lang }, { inTx: true });
      return uid;
    });
    return c.json({ user: present(store.users.getById(id)) }, 201);
  });

  r.patch('/users/:id', async (c) => {
    const id = parseId(c.req.param('id'));
    if (id === null) return userNotFound(c);
    const body = await c.req.json().catch(() => null);
    if (!isPlainObject(body)) return apiError(c, 400, 'bad_request', '请提交要修改的内容');
    const allowed = ['displayName', 'lang', 'role', 'disabled'];
    const keys = Object.keys(body);
    if (keys.length === 0) return apiError(c, 400, 'bad_request', '请提交要修改的内容');
    const unknown = keys.find((k) => !allowed.includes(k));
    if (unknown) return apiError(c, 400, 'bad_request', `不能修改「${String(unknown).slice(0, 40)}」`);

    // 先全部校验，再动手：一个不对就什么都不改。
    const changes = {};
    if (Object.hasOwn(body, 'displayName')) {
      changes.displayName = cleanDisplayName(body.displayName);
      if (!changes.displayName) return apiError(c, 400, 'bad_display_name', `显示名不能是空的，最多 ${MAX_DISPLAY_NAME} 个字`);
    }
    if (Object.hasOwn(body, 'lang') && !LANGS.includes(body.lang)) return apiError(c, 400, 'bad_lang', `界面语言只能是 ${LANGS.join('、')}`);
    if (Object.hasOwn(body, 'role')) {
      if (!ROLES.includes(body.role)) return apiError(c, 400, 'bad_role', '角色只能是 admin 或 user');
      changes.role = body.role;
    }
    if (Object.hasOwn(body, 'disabled')) {
      if (typeof body.disabled !== 'boolean') return apiError(c, 400, 'bad_request', '请说明是停用还是启用');
      changes.disabled = body.disabled;
    }
    if (!store.users.getById(id)) return userNotFound(c);

    const { user, disabledChanged } = store.users.update(id, changes, { actorId: c.get('userId') });
    if (Object.hasOwn(body, 'lang')) settings.update(id, { lang: body.lang });
    // 停用：已有会话立即失效（修 §4.1-8；requireLogin 每次也会查状态，这里是把行删干净）。
    if (disabledChanged && user.disabled) {
      sessions.endAllForUser(id);
    }
    return c.json({ user: present(user) });
  });

  r.post('/users/:id/password', async (c) => {
    const id = parseId(c.req.param('id'));
    if (id === null || !store.users.getById(id)) return userNotFound(c);
    const body = await c.req.json().catch(() => null);
    const problem = checkNewPassword(body?.password);
    if (problem) throw passwordError(problem);
    store.users.setPasswordHash(id, await hashPassword(body.password));
    // 被重置的人要用新密码重新登录；管理员给自己重置时保留当前这台设备。
    const viewer = c.get('viewer');
    sessions.endAllForUser(id, id === viewer.userId ? { except: viewer.sessionHash } : {});
    return c.json({ ok: true });
  });

  return r;
}
