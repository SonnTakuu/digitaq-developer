import { createECDH } from 'node:crypto';
import { parseApnsConfig } from './apns.mjs';
import { DEFAULT_PUSH_HOSTS } from './push.mjs';

export class DeliveryConfigError extends Error {}

const bool = (value, fallback = false) => {
  if (value === undefined || value === null || String(value).trim() === '') return fallback;
  const text = String(value).trim().toLowerCase();
  if (['1', 'true', 'on', 'yes'].includes(text)) return true;
  if (['0', 'false', 'off', 'no'].includes(text)) return false;
  throw new DeliveryConfigError('布尔配置必须是 on/off');
};
const present = (env, key) => env[key] !== undefined && env[key] !== null && String(env[key]).trim() !== '';

function parseHosts(raw) {
  const extra = String(raw ?? '').split(',').map((item) => item.trim().toLowerCase()).filter(Boolean);
  for (const value of extra) {
    const host = value.startsWith('*.') ? value.slice(2) : value;
    if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(host)) {
      throw new DeliveryConfigError('NWEB_PUSH_ALLOW_HOSTS 写法不对');
    }
  }
  return [...new Set([...DEFAULT_PUSH_HOSTS, ...extra])];
}

function parseVapid(env) {
  const keys = ['NWEB_VAPID_PUBLIC', 'NWEB_VAPID_PRIVATE', 'NWEB_VAPID_SUBJECT'];
  const given = keys.filter((key) => present(env, key));
  const allowHosts = parseHosts(env.NWEB_PUSH_ALLOW_HOSTS);
  const mock = bool(env.NWEB_PUSH_MOCK, false);
  if (given.length === 0) return { enabled: mock, mock, publicKey: null, privateKey: null, subject: null, allowHosts };
  if (given.length !== keys.length) throw new DeliveryConfigError(`推送配置必须同时设置 ${keys.join('、')}，或全部留空`);
  const publicKey = String(env.NWEB_VAPID_PUBLIC).trim();
  const privateKey = String(env.NWEB_VAPID_PRIVATE).trim();
  const subject = String(env.NWEB_VAPID_SUBJECT).trim();
  if (!/^[A-Za-z0-9_-]+={0,2}$/.test(publicKey)) throw new DeliveryConfigError('NWEB_VAPID_PUBLIC 不是有效的 VAPID 公钥');
  if (!/^[A-Za-z0-9_-]+={0,2}$/.test(privateKey)) throw new DeliveryConfigError('NWEB_VAPID_PRIVATE 不是有效的 VAPID 私钥');
  const pub = Buffer.from(publicKey, 'base64url');
  const priv = Buffer.from(privateKey, 'base64url');
  if (pub.length !== 65 || pub[0] !== 4) throw new DeliveryConfigError('NWEB_VAPID_PUBLIC 不是有效的 VAPID 公钥');
  if (priv.length !== 32) throw new DeliveryConfigError('NWEB_VAPID_PRIVATE 不是有效的 VAPID 私钥');
  try {
    const ecdh = createECDH('prime256v1');
    ecdh.setPrivateKey(priv);
    if (!ecdh.getPublicKey().equals(pub)) throw new DeliveryConfigError('NWEB_VAPID_PUBLIC 和 NWEB_VAPID_PRIVATE 不是同一对密钥');
  } catch (error) {
    if (error instanceof DeliveryConfigError) throw error;
    throw new DeliveryConfigError('NWEB_VAPID_PRIVATE 不是有效的 VAPID 私钥');
  }
  if (!/^mailto:[^\s@]+@[^\s@]+$/.test(subject) && !/^https:\/\//.test(subject)) throw new DeliveryConfigError('NWEB_VAPID_SUBJECT 必须是 mailto: 或 https: 地址');
  return { enabled: true, mock, publicKey, privateKey, subject, allowHosts };
}

function parseStt(env) {
  const mock = bool(env.NWEB_STT_MOCK, false);
  const urlText = String(env.NWEB_STT_URL ?? '').trim();
  const model = String(env.NWEB_STT_MODEL ?? 'whisper-1').trim() || 'whisper-1';
  const timeoutMs = Number(env.NWEB_STT_TIMEOUT_MS ?? 900_000);
  const maxSeconds = Number(env.NWEB_STT_MAX_SECONDS ?? 300);
  if (!/^[A-Za-z0-9._:/-]{1,128}$/.test(model)) throw new DeliveryConfigError('NWEB_STT_MODEL 写法不对');
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 1_800_000) throw new DeliveryConfigError('NWEB_STT_TIMEOUT_MS 必须是 1000–1800000 之间的整数');
  if (!Number.isInteger(maxSeconds) || maxSeconds < 1 || maxSeconds > 300) throw new DeliveryConfigError('NWEB_STT_MAX_SECONDS 必须是 1–300 之间的整数');
  if (!urlText) return { bridge: mock ? 'stub' : 'off', mock, url: null, token: null, model, timeoutMs, maxSeconds };
  let url;
  try { url = new URL(urlText); } catch { throw new DeliveryConfigError('NWEB_STT_URL 必须是 http:// 或 https:// 基地址'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new DeliveryConfigError('NWEB_STT_URL 必须是 http:// 或 https:// 基地址');
  const token = String(env.NWEB_STT_TOKEN ?? '').trim();
  if (!token && !mock) throw new DeliveryConfigError('设置 NWEB_STT_URL 时必须同时设置 NWEB_STT_TOKEN');
  return { bridge: mock ? 'stub' : 'http', mock, url: `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, '')}`, token: token || null, model, timeoutMs, maxSeconds };
}

/** Parse only delivery-owned environment; the host can merge this result. */
export function parseDeliveryConfig(env = {}, { read } = {}) {
  const push = parseVapid(env);
  const apnsMock = bool(env.NWEB_APNS_MOCK, false);
  const apnsEnv = { ...env };
  const apnsCredentialKeys = ['NWEB_APNS_TEAM_ID', 'NWEB_APNS_KEY_ID', 'NWEB_APNS_KEY', 'NWEB_APNS_KEY_FILE', 'NWEB_APNS_PRODUCTION_KEY_ID', 'NWEB_APNS_PRODUCTION_KEY', 'NWEB_APNS_PRODUCTION_KEY_FILE'];
  if (apnsMock && !apnsCredentialKeys.some((key) => present(apnsEnv, key))) {
    var apns = { enabled: true, mock: true, topics: String(env.NWEB_APNS_TOPICS ?? '').split(',').map((value) => value.trim()).filter(Boolean) };
  } else {
    apns = { ...parseApnsConfig(apnsEnv, read ? { read } : {}), mock: apnsMock };
  }
  return { push, apns, stt: parseStt(env) };
}

