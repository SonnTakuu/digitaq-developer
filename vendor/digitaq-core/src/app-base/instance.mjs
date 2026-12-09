// 宿主依赖：npm 包 hono；宿主库表 system_setting、nweb_instance_setting。
// 与 Sora/Developer 的 server/instance.mjs 一致，只有一处不同：宿主的 loadRuntime（原来读 ../config/runtime.mjs）改由
// prepareInstance(db, config, { loadRuntime }) 的 options 传入（必给）。
import { Hono } from 'hono';
import { apiError } from '../errors.mjs';
import { createInstanceSettings } from './instance-settings-store.mjs';
import { seal, open as openSecret, isSealed, SecretUnavailable } from './secret-box.mjs';

// Instance-level settings deliberately stay in the original nweb table. The
// host can add this migration alongside its existing migrations; no request
// path creates or alters tables.
export const INSTANCE_MIGRATION = Object.freeze({
  version: 70,
  statements: [
    `CREATE TABLE IF NOT EXISTS nweb_instance_setting (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      updated_by INTEGER
    )`,
  ],
  tables: ['nweb_instance_setting'],
  verify: (db) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='nweb_instance_setting'").get()),
});

export const INSTANCE_MIGRATIONS = Object.freeze([INSTANCE_MIGRATION]);
export const INSTANCE_GROUPS = Object.freeze(['appearance', 'defaults', 'push', 'stt']);
export const INSTANCE_SECRET_AAD = Object.freeze({
  push: 'instance:push:vapidPrivate',
  stt: 'instance:stt:sttToken',
});

const LANGS = Object.freeze(['en', 'zh', 'ja']);
const THEMES = Object.freeze(['default', 'pink', 'sky', 'lavender', 'bluepurple', 'mint', 'peach', 'cream', 'pinkblue']);
const TOKEN_RE = /^[\x21-\x7e]{16,512}$/;
const URL_RE = /^https?:\/\/[^\s]+$/i;

const FIELD_DEFS = Object.freeze({
  appearance: [
    { key: 'theme', type: 'enum', default: 'default', options: THEMES, env: null },
    // kind/step/stops: the web client's own continuous slider (最通透 ↔ 色调更浓, schema kind "range"); without them it falls back to a number box.
    { key: 'glass', type: 'int', default: 5, min: 0, max: 100, kind: 'range', step: 1, stops: [0, 100], env: null },
  ],
  defaults: [
    { key: 'defaultLang', type: 'enum', default: 'en', options: LANGS, env: 'NWEB_DEFAULT_LANG' },
  ],
  push: [
    { key: 'vapidPublic', type: 'string', default: '', maxLength: 128, env: 'NWEB_VAPID_PUBLIC', check: (v) => v === '' || /^[A-Za-z0-9_-]{60,120}$/.test(v) },
    { key: 'vapidPrivate', type: 'string', default: '', maxLength: 128, env: 'NWEB_VAPID_PRIVATE', secret: true, check: (v) => v === '' || /^[A-Za-z0-9_-]{30,80}$/.test(v) },
    { key: 'vapidSubject', type: 'string', default: '', maxLength: 300, env: 'NWEB_VAPID_SUBJECT', check: (v) => v === '' || /^mailto:[^\s@]+@[^\s@]+$/.test(v) || /^https:\/\/\S+$/.test(v) },
    { key: 'pushAllowHosts', type: 'stringList', default: [], maxItems: 50, maxLength: 200, env: 'NWEB_PUSH_ALLOW_HOSTS' },
    { key: 'pushMock', type: 'bool', default: false, env: 'NWEB_PUSH_MOCK' },
  ],
  stt: [
    { key: 'sttUrl', type: 'string', default: '', maxLength: 2048, env: 'NWEB_STT_URL', check: (v) => v === '' || URL_RE.test(v) },
    { key: 'sttToken', type: 'string', default: '', maxLength: 600, env: 'NWEB_STT_TOKEN', secret: true, check: (v) => v === '' || TOKEN_RE.test(v) },
    { key: 'sttModel', type: 'string', default: 'whisper-1', maxLength: 128, env: 'NWEB_STT_MODEL', check: (v) => /^[A-Za-z0-9._:/-]{1,128}$/.test(v) },
    { key: 'sttTimeoutMs', type: 'int', default: 900_000, min: 1000, max: 1_800_000, env: 'NWEB_STT_TIMEOUT_MS' },
    { key: 'sttMaxSeconds', type: 'int', default: 300, min: 1, max: 300, env: 'NWEB_STT_MAX_SECONDS' },
    { key: 'sttMock', type: 'bool', default: false, env: 'NWEB_STT_MOCK' },
  ],
});

const fieldsOf = (group) => FIELD_DEFS[group] ?? [];
const fieldOf = (group, key) => fieldsOf(group).find((field) => field.key === key) ?? null;
export const INSTANCE_FIELDS = Object.freeze(INSTANCE_GROUPS.flatMap((group) => fieldsOf(group).map((field) => ({ group, ...field }))));
export { fieldsOf, fieldOf };
const hasOwn = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const clone = (value) => JSON.parse(JSON.stringify(value ?? {}));

function getPath(object, path) {
  return path.split('.').reduce((current, key) => (current && typeof current === 'object' ? current[key] : undefined), object);
}

function setPath(object, path, value) {
  const parts = path.split('.');
  let current = object;
  for (const part of parts.slice(0, -1)) {
    current[part] = isPlainObject(current[part]) ? { ...current[part] } : {};
    current = current[part];
  }
  current[parts.at(-1)] = Array.isArray(value) ? [...value] : value;
}

function deletePath(object, path) {
  const parts = path.split('.');
  let current = object;
  for (const part of parts.slice(0, -1)) {
    if (!isPlainObject(current?.[part])) return;
    current = current[part];
  }
  if (current && typeof current === 'object') delete current[parts.at(-1)];
}

function boolValue(value) {
  if (typeof value === 'boolean') return value;
  const text = String(value ?? '').trim().toLowerCase();
  return ['1', 'true', 'on', 'yes'].includes(text);
}

function parseEnvValue(field, value) {
  if (field.type === 'bool') return boolValue(value);
  if (field.type === 'int') return Number(value);
  if (field.type === 'stringList') return String(value ?? '').split(',').map((item) => item.trim()).filter(Boolean);
  return String(value ?? '');
}

function envValue(field, value) {
  if (field.type === 'bool') return value ? 'on' : 'off';
  if (field.type === 'stringList') return value.join(',');
  return String(value ?? '');
}

function validateValue(field, value) {
  const label = `「${field.key}」`;
  if (field.type === 'bool' && typeof value !== 'boolean') return `${label}只能是 true 或 false`;
  if (field.type === 'enum' && !field.options.includes(value)) return `${label}取值不合法`;
  if (field.type === 'int' && (!Number.isInteger(value) || value < field.min || value > field.max)) return `${label}要是 ${field.min} 到 ${field.max} 之间的整数`;
  if (field.type === 'stringList') {
    if (!Array.isArray(value) || value.length > field.maxItems) return `${label}要是数组，最多 ${field.maxItems} 个`;
    const seen = new Set();
    for (const item of value) {
      if (typeof item !== 'string' || item !== item.trim() || !item || item.length > field.maxLength || /[\u0000-\u001f\u007f\s]/.test(item)) return `${label}每项写法不对`;
      if (seen.has(item)) return `${label}里有重复项`;
      seen.add(item);
    }
  }
  if (field.type === 'string') {
    if (typeof value !== 'string') return `${label}要是文字`;
    if (value.length > field.maxLength) return `${label}太长了`;
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) return `${label}里有控制字符`;
    if (field.check && !field.check(value)) return `${label}格式不对`;
  }
  return null;
}

function aadFor(group, field) {
  return `instance:${group}:${field.key}`;
}

function groupSchema(group) {
  return {
    group,
    storedAs: `nweb_instance_setting:instance.${group}`,
    titleKey: `settings.instance.${group}.title`,
    read: 'admin',
    write: 'admin',
    items: fieldsOf(group).map((field) => ({
      key: field.key,
      group,
      type: field.type,
      ...(field.options ? { options: field.options.map((value) => ({ value, labelKey: `settings.instance.${group}.${field.key}.option.${value}`, effective: true })) } : {}),
      ...(field.min !== undefined ? { min: field.min, max: field.max } : {}),
      ...(field.kind ? { kind: field.kind, step: field.step, stops: field.stops.map((value) => ({ value, labelKey: `settings.instance.${group}.${field.key}.stop.${value}` })) } : {}),
      ...(field.maxLength !== undefined ? { maxLength: field.maxLength } : {}),
      ...(field.maxItems !== undefined ? { maxItems: field.maxItems } : {}),
      default: field.secret ? null : (Array.isArray(field.default) ? [...field.default] : field.default),
      secret: Boolean(field.secret),
      effective: true,
      scope: 'backend',
      labelKey: `settings.instance.${group}.${field.key}.label`,
      helpKey: `settings.instance.${group}.${field.key}.help`,
      resettable: true,
      ...(field.env ? { env: field.env } : {}),
    })),
  };
}

export function checkGroupChanges(group, body) {
  if (!INSTANCE_GROUPS.includes(group)) return { error: { code: 'not_found', message: '没有这组设置' } };
  if (!isPlainObject(body) || Object.keys(body).length === 0) return { error: { code: 'bad_request', message: '请提交要修改的设置' } };
  const changes = {};
  for (const [key, value] of Object.entries(body)) {
    const field = fieldOf(group, key);
    if (!field) return { error: { code: 'bad_setting', message: `没有「${String(key).slice(0, 60)}」这个设置项` } };
    const message = validateValue(field, value);
    if (message) return { error: { code: 'bad_setting', message } };
    changes[key] = value;
  }
  return { changes };
}

export function instanceSchema() {
  return { groups: INSTANCE_GROUPS.map(groupSchema) };
}

class InstanceSettingError extends Error {
  constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; }
}

export function prepareInstance(db, inputConfig = {}, options = {}) {
  if (!db?.prepare) throw new TypeError('prepareInstance requires a database connection');
  const now = options.now ?? (() => Date.now());
  const settings = options.settings ?? createInstanceSettings(db, { now });
  // The host passes the already normalized runtime environment. Do not read
  // process.env here: this keeps tests and embedded callers from bypassing
  // the single loadRuntime/configuration boundary.
  const baseEnv = { ...(inputConfig.env ?? {}) };
  const secretKey = inputConfig.secretKey ?? null;
  const logger = options.log ?? (() => {});
  const envProvided = new Set(Object.entries(baseEnv).filter(([, value]) => value !== undefined && value !== null && String(value) !== '').map(([key]) => key));
  const initialConfig = inputConfig;
  const live = Object.isFrozen(initialConfig) ? { ...initialConfig } : initialConfig;
  let unusable = new Set();
  const listeners = new Set();

  const rawOf = (group) => {
    const value = settings.get(`instance.${group}`)?.value;
    return isPlainObject(value) ? value : {};
  };

  function sourceOf(field, raw) {
    if (hasOwn(raw, field.key) || getPath(raw, field.key) !== undefined) return 'settings';
    if (field.env && envProvided.has(field.env)) return 'env';
    return 'default';
  }

  function readStored(group, field, raw, { throwUnavailable = false } = {}) {
    const stored = getPath(raw, field.key);
    if (stored === undefined) return { value: undefined, source: sourceOf(field, raw) };
    if (!field.secret) return { value: stored, source: 'settings' };
    if (stored === '') return { value: '', source: 'settings' };
    if (!secretKey) {
      if (throwUnavailable) throw new InstanceSettingError('secret_unavailable', '实例密钥不可用，请重新设置密钥', 503);
      return { value: '', source: 'settings', unusable: true };
    }
    try {
      return { value: openSecret(secretKey, stored, aadFor(group, field)), source: 'settings' };
    } catch (error) {
      if (!(error instanceof SecretUnavailable)) throw error;
      if (throwUnavailable) throw new InstanceSettingError('secret_unavailable', error.message, 503);
      return { value: '', source: 'settings', unusable: true };
    }
  }

  function effectiveField(group, field, raw) {
    const stored = readStored(group, field, raw);
    if (stored.value !== undefined) return stored;
    if (field.env && baseEnv[field.env] !== undefined && baseEnv[field.env] !== '') return { value: parseEnvValue(field, baseEnv[field.env]), source: 'env' };
    return { value: Array.isArray(field.default) ? [...field.default] : field.default, source: 'default' };
  }

  function flattenEnv(rawByGroup) {
    const env = { ...baseEnv };
    for (const group of INSTANCE_GROUPS) {
      const raw = rawByGroup[group] ?? {};
      for (const field of fieldsOf(group)) {
        if (!field.env) continue;
        const stored = getPath(raw, field.key);
        if (stored === undefined) continue;
        let value = stored;
        if (field.secret) {
          if (!secretKey) throw new InstanceSettingError('secret_unavailable', '实例密钥不可用，请重新设置密钥', 503);
          try { value = openSecret(secretKey, stored, aadFor(group, field)); }
          catch { throw new InstanceSettingError('secret_unavailable', '实例密钥不可用，请重新设置密钥', 503); }
        }
        env[field.env] = envValue(field, value);
      }
    }
    return env;
  }

  function runtimeWith(rawByGroup, { keepOnError = true } = {}) {
    let env;
    try { env = flattenEnv(rawByGroup); }
    catch (error) {
      if (!keepOnError) throw error;
      logger(JSON.stringify({ time: new Date(now()).toISOString(), event: 'instance_settings_invalid', message: String(error.message || 'invalid secret') }));
      return live;
    }
    try {
      const runtime = options.loadRuntime(env);
      return runtime;
    } catch (error) {
      if (!keepOnError) throw error;
      logger(JSON.stringify({ time: new Date(now()).toISOString(), event: 'instance_settings_invalid', message: String(error.message || 'invalid settings') }));
      return live;
    }
  }

  function applyRuntime(runtime, rawByGroup) {
    Object.assign(live, runtime, { secretKey });
    const appearance = {};
    const defaults = {};
    for (const field of fieldsOf('appearance')) appearance[field.key] = effectiveField('appearance', field, rawByGroup.appearance).value;
    for (const field of fieldsOf('defaults')) defaults[field.key] = effectiveField('defaults', field, rawByGroup.defaults).value;
    live.appearance = Object.freeze(appearance);
    live.defaults = Object.freeze(defaults);
    live.instance = Object.freeze({ appearance: live.appearance, defaults: live.defaults });
    return live;
  }

  function refresh() {
    const rawByGroup = Object.fromEntries(INSTANCE_GROUPS.map((group) => [group, rawOf(group)]));
    unusable = new Set();
    for (const group of INSTANCE_GROUPS) for (const field of fieldsOf(group)) {
      const result = readStored(group, field, rawByGroup[group]);
      if (result.unusable) unusable.add(`${group}:${field.key}`);
    }
    const runtime = runtimeWith(rawByGroup);
    const result = applyRuntime(runtime, rawByGroup);
    for (const listener of listeners) {
      try { listener(result); } catch (error) { logger(JSON.stringify({ time: new Date(now()).toISOString(), event: 'instance_settings_listener_error', message: String(error.message || 'listener failed') })); }
    }
    return result;
  }

  const onChange = (listener) => {
    if (typeof listener !== 'function') throw new TypeError('instance settings listener must be a function');
    listeners.add(listener);
    return () => listeners.delete(listener);
  };

  function view(group) {
    if (!INSTANCE_GROUPS.includes(group)) throw new InstanceSettingError('not_found', '没有这组设置', 404);
    const raw = rawOf(group);
    const values = {};
    const secrets = {};
    const defaults = {};
    const sources = {};
    for (const field of fieldsOf(group)) {
      const result = effectiveField(group, field, raw);
      sources[field.key] = result.source;
      if (field.secret) {
        secrets[field.key] = { set: Boolean(result.value), source: result.source, ...(result.unusable ? { unusable: true } : {}) };
      } else {
        values[field.key] = result.value;
      }
      defaults[field.key] = Array.isArray(field.default) ? [...field.default] : field.default;
    }
    return { group, values, secrets, defaults, sources };
  }

  function stage(group, changes, remove = []) {
    if (!INSTANCE_GROUPS.includes(group)) throw new InstanceSettingError('not_found', '没有这组设置', 404);
    if (!isPlainObject(changes) || Object.keys(changes).some((key) => !fieldOf(group, key))) throw new InstanceSettingError('bad_setting', '设置项不认识');
    const next = clone(rawOf(group));
    // Legacy imported values may be plaintext. Any successful save of the
    // group upgrades those values in place, without ever returning them.
    for (const field of fieldsOf(group).filter((item) => item.secret)) {
      const old = getPath(next, field.key);
      if (old && !isSealed(old)) {
        if (!secretKey) throw new InstanceSettingError('secret_unavailable', '实例密钥不可用，请先配置 NWEB_SECRET_KEY', 503);
        setPath(next, field.key, seal(secretKey, old, aadFor(group, field)));
      }
    }
    for (const [key, value] of Object.entries(changes)) {
      const field = fieldOf(group, key);
      const problem = validateValue(field, value);
      if (problem) throw new InstanceSettingError('bad_setting', problem);
      if (field.secret && !secretKey) throw new InstanceSettingError('secret_unavailable', '实例密钥不可用，请先配置 NWEB_SECRET_KEY', 503);
      const stored = field.secret ? seal(secretKey, value, aadFor(group, field)) : value;
      setPath(next, key, stored);
    }
    for (const key of remove) {
      if (!fieldOf(group, key)) throw new InstanceSettingError('bad_setting', '设置项不认识');
      deletePath(next, key);
    }
    const candidate = Object.fromEntries(INSTANCE_GROUPS.map((name) => [name, rawOf(name)]));
    candidate[group] = next;
    runtimeWith(candidate, { keepOnError: false });
    return next;
  }

  function write(group, changes, remove, updatedBy) {
    const next = stage(group, changes, remove);
    settings.set(`instance.${group}`, next, updatedBy ?? null);
    refresh();
    return view(group);
  }

  function mount(app, deps = {}) {
    if (!app?.route) throw new TypeError('instance.mount requires a Hono app');
    const router = new Hono();
    const guards = [deps.requireLoginMiddleware, deps.requireAdminMiddleware, deps.requireAdmin].filter((guard) => typeof guard === 'function');
    for (const guard of guards) router.use('*', guard);
    const fail = (c, error) => apiError(c, error.status ?? 400, error.code ?? 'bad_setting', error.message ?? '设置不合法');
    const viewerId = (c) => c.get('userId') ?? c.get('viewer')?.id ?? c.get('viewer')?.userId ?? null;
    const known = (group) => INSTANCE_GROUPS.includes(group);
    const handle = (fn) => async (c) => {
      try { return await fn(c); } catch (error) { if (error instanceof InstanceSettingError) return fail(c, error); throw error; }
    };
    router.get('/instance/schema', (c) => c.json(instanceSchema()));
    router.get('/instance/:group', handle((c) => c.json(view(c.req.param('group')))));
    router.put('/instance/:group', handle(async (c) => {
      const group = c.req.param('group');
      if (!known(group)) throw new InstanceSettingError('not_found', '没有这组设置', 404);
      const body = await c.req.json().catch(() => null);
      if (!isPlainObject(body) || Object.keys(body).length === 0) throw new InstanceSettingError('bad_request', '请提交要修改的设置');
      return c.json(write(group, body, [], viewerId(c)));
    }));
    router.delete('/instance/:group/:key', handle((c) => {
      const group = c.req.param('group');
      const key = c.req.param('key');
      if (!known(group)) throw new InstanceSettingError('not_found', '没有这组设置', 404);
      if (!fieldOf(group, key)) throw new InstanceSettingError('bad_setting', `没有「${key.slice(0, 60)}」这个设置项`, 404);
      return c.json(write(group, {}, [key], viewerId(c)));
    }));
    app.route(deps.prefix ?? '/api/admin', router);
    return router;
  }

  refresh();
  return { config: live, settings, migration: INSTANCE_MIGRATION, migrations: INSTANCE_MIGRATIONS, mount, refresh, onChange, view, stage, write, schema: instanceSchema };
}

