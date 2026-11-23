import { resolve } from 'node:path';
import { withDefaults, modules } from './env.mjs';
import { parseDeliveryConfig } from '../server/delivery/config.mjs';

const extensions = await Promise.all(modules.map(name => import(`../modules/${name}/server/settings.mjs`)));

function integer(env, key, min, max) {
  const n = Number(env[key]);
  if (!/^\d+$/.test(env[key]) || !Number.isSafeInteger(n) || n < min || n > max) {
    throw Error(`${key} must be an integer between ${min} and ${max}`);
  }
  return n;
}
function oneOf(env, key, allowed) {
  if (!allowed.includes(env[key])) throw Error(`${key} must be one of ${allowed.join(', ')}`);
  return env[key];
}
function urlSetting(text, key, origin = false) {
  let url;
  try { url = new URL(text); } catch { throw Error(`Invalid ${key}`); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash ||
      (origin && url.pathname !== '/')) throw Error(`Invalid ${key}`);
  return url;
}
export function loadRuntime(input = process.env) {
  const env = withDefaults(input);
  const enabled = key => oneOf(env, key, ['on', 'off']) === 'on';
  const origin = urlSetting(env.NWEB_PUBLIC_ORIGIN, 'NWEB_PUBLIC_ORIGIN', true);
  let secretKey = null;
  const secret = env.NWEB_SECRET_KEY;
  if (secret) {
    if (/^[\da-f]{64}$/i.test(secret)) secretKey = Buffer.from(secret, 'hex');
    else if (/^[A-Za-z0-9+/]{43}=?$/.test(secret)) secretKey = Buffer.from(secret, 'base64');
    if (!secretKey || secretKey.length !== 32) throw Error('NWEB_SECRET_KEY must encode 32 bytes');
  }
  const delivery = parseDeliveryConfig(env);
  if (delivery.apns.configError) throw Error(`Invalid APNs configuration: ${delivery.apns.configError}`);
  return {
    env, port: integer(env, 'NWEB_PORT', 1, 65535), publicOrigin: origin.origin,
    // Additional browser origins that may write (same service reached under another domain).
    extraOrigins: String(env.NWEB_EXTRA_ORIGINS || '').split(',').map(v => v.trim()).filter(Boolean)
      .map(v => urlSetting(v, 'NWEB_EXTRA_ORIGINS', true).origin),
    cookieSecure: origin.protocol === 'https:', trustProxy: enabled('NWEB_TRUST_PROXY'),
    dbPath: resolve(env.NWEB_DB_PATH), dataDir: resolve(env.NWEB_DATA_DIR), secretKey,
    defaultLang: oneOf(env, 'NWEB_DEFAULT_LANG', ['zh','ja','en']), slugs: { chat: 'chat' },
    ...delivery,
    pushDeliveryPolicy: oneOf(env, 'NWEB_PUSH_DELIVERY_POLICY', ['both', 'native_only']),
    ...Object.assign({}, ...extensions.map(module => module.configure(env))),
  };
}
