import { readFileSync } from 'node:fs';
import { createHash, createPrivateKey, randomUUID, sign } from 'node:crypto';
import http2 from 'node:http2';

// APNs has two hosts, but the protocol is identical on both.  Keeping the
// transport behind `connect` makes the real sender deterministic in tests and
// prevents tests from ever opening an Apple connection.
export const APNS_ENDPOINTS = Object.freeze({
  sandbox: 'https://api.sandbox.push.apple.com',
  production: 'https://api.push.apple.com',
});

const APNS_REASONS = new Set([
  'BadDeviceToken', 'DeviceTokenNotForTopic', 'Unregistered', 'TopicDisallowed',
  'BadTopic', 'BadCertificate', 'BadCertificateEnvironment', 'ExpiredProviderToken',
  'InvalidProviderToken', 'MissingProviderToken', 'TooManyProviderTokenUpdates',
  'TooManyRequests', 'InternalServerError', 'ServiceUnavailable', 'Shutdown',
  'PayloadTooLarge', 'BadPriority', 'BadExpirationDate', 'MissingTopic',
  'BadMessageId', 'BadCollapseId', 'Timeout', 'TransportError',
]);

const digest = (value) => createHash('sha256').update(value).digest('hex');
const b64json = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const safeReason = (reason) => APNS_REASONS.has(reason) ? reason : 'Unknown';

const invalid = (field) => ({ enabled: false, configError: field });
const has = (env, key) => typeof env?.[key] === 'string' && env[key].trim() !== '';
const topicPattern = /^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;
const idPattern = /^[A-Z0-9]{10}$/;

function parseKey(value) {
  const key = createPrivateKey(String(value).replace(/\\n/g, '\n'));
  if (key.type !== 'private' || key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') {
    throw new Error('APNs key must be P-256');
  }
  return key;
}

/**
 * Parse APNs settings without leaking key material.  A partially configured
 * or unreadable setup is represented as disabled with a safe configError;
 * callers can expose that state to an administrator without exposing values.
 */
export function parseApnsConfig(env = {}, { read = (path) => readFileSync(path, 'utf8') } = {}) {
  const fields = [
    'NWEB_APNS_TEAM_ID', 'NWEB_APNS_KEY_ID', 'NWEB_APNS_TOPICS',
    'NWEB_APNS_KEY', 'NWEB_APNS_KEY_FILE', 'NWEB_APNS_PRODUCTION_KEY_ID',
    'NWEB_APNS_PRODUCTION_KEY', 'NWEB_APNS_PRODUCTION_KEY_FILE',
  ];
  if (!fields.some((key) => has(env, key))) return { enabled: false };

  const teamId = String(env.NWEB_APNS_TEAM_ID ?? '').trim();
  const keyId = String(env.NWEB_APNS_KEY_ID ?? '').trim();
  const topics = String(env.NWEB_APNS_TOPICS ?? '').split(',').map((value) => value.trim()).filter(Boolean);
  const productionKeyId = String(env.NWEB_APNS_PRODUCTION_KEY_ID ?? '').trim();
  const productionKeyFile = String(env.NWEB_APNS_PRODUCTION_KEY_FILE ?? '').trim();
  const productionPem = String(env.NWEB_APNS_PRODUCTION_KEY ?? '').trim();

  if (!idPattern.test(teamId)) return invalid('NWEB_APNS_TEAM_ID');
  if (!idPattern.test(keyId)) return invalid('NWEB_APNS_KEY_ID');
  if (!topics.length || topics.some((topic) => topic.length > 255 || !topicPattern.test(topic))) return invalid('NWEB_APNS_TOPICS');
  if (!has(env, 'NWEB_APNS_KEY') && !has(env, 'NWEB_APNS_KEY_FILE')) return invalid('NWEB_APNS_KEY / NWEB_APNS_KEY_FILE');
  if (Boolean(productionKeyId) !== Boolean(productionKeyFile || productionPem)
    || (productionKeyId && !idPattern.test(productionKeyId))) {
    return invalid('NWEB_APNS_PRODUCTION_KEY_ID / NWEB_APNS_PRODUCTION_KEY / NWEB_APNS_PRODUCTION_KEY_FILE');
  }

  let mainKey;
  try {
    mainKey = parseKey(has(env, 'NWEB_APNS_KEY') ? env.NWEB_APNS_KEY : read(env.NWEB_APNS_KEY_FILE));
  } catch {
    return invalid('NWEB_APNS_KEY / NWEB_APNS_KEY_FILE');
  }

  let production = { keyId, key: mainKey };
  if (productionKeyId) {
    try {
      production = {
        keyId: productionKeyId,
        key: parseKey(productionPem || read(productionKeyFile)),
      };
    } catch {
      return invalid('NWEB_APNS_PRODUCTION_KEY / NWEB_APNS_PRODUCTION_KEY_FILE');
    }
  }
  return { enabled: true, teamId, topics, sandbox: { keyId, key: mainKey }, production };
}

// New-project config uses strings rather than the parsed key objects.  Accept
// both forms so the delivery service can be mounted before or after config
// parsing is centralized in the host.
function normalizeConfig(raw) {
  if (!raw?.enabled) return raw;
  if (raw.sandbox?.key && raw.production?.key) return raw;
  const keyId = String(raw.keyId ?? '').trim();
  let keyValue = raw.key;
  if (!keyValue && raw.keyFile) {
    try { keyValue = readFileSync(raw.keyFile, 'utf8'); } catch { return { enabled: false, configError: 'NWEB_APNS_KEY / NWEB_APNS_KEY_FILE' }; }
  }
  try {
    const key = parseKey(keyValue);
    return { ...raw, teamId: String(raw.teamId ?? ''), topics: [...(raw.topics ?? [])], sandbox: { keyId, key }, production: { keyId, key } };
  } catch {
    return { enabled: false, configError: 'NWEB_APNS_KEY / NWEB_APNS_KEY_FILE' };
  }
}

function tagId(tag) {
  if (tag === undefined || tag === null || tag === '') return undefined;
  const value = String(tag);
  if (/^[\x20-\x7e]+$/.test(value) && Buffer.byteLength(value) <= 64 && !value.startsWith('sha256:')) return value;
  return `sha256:${digest(value).slice(0, 57)}`;
}

/** Convert the delivery payload to the native APNs payload and headers. */
export function toApns(message = {}) {
  const silent = message.silent === true || message.pushType === 'background';
  const collapseId = tagId(silent ? (message.collapseId ?? message.tag) : message.tag);
  if (silent) {
    return { payload: { aps: { 'content-available': 1 }, kind: message.kind }, collapseId };
  }
  const aps = {
    alert: { title: message.title || '', body: message.body || '' },
    sound: 'default',
  };
  if (collapseId) aps['thread-id'] = String(message.tag);
  // Actionable notifications (T-088): `native.category` names the registered
  // UNNotificationCategory; `native.mutable` lets the service extension build
  // per-card buttons from `card`; `reply` tells the app where a typed reply goes.
  const native = message.native;
  if (native?.category) aps.category = String(native.category);
  if (native?.mutable) aps['mutable-content'] = 1;
  const payload = { aps };
  for (const key of ['kind', 'url', 'tag', 'ts', 'testId']) {
    if (message[key] !== undefined) payload[key] = message[key];
  }
  for (const key of ['card', 'reply', 'watchMessage', 'watchCards']) {
    if (native?.[key] !== undefined) payload[key] = native[key];
  }
  return { payload, collapseId };
}

/** Map an APNs response to the delivery state used by the host. */
export function classify(status, reason) {
  const safe = safeReason(reason);
  let result = 'error';
  if (status === 200) result = 'ok';
  else if (status === 403) result = 'config';
  else if (status === 410 || (status === 400 && ['BadDeviceToken', 'DeviceTokenNotForTopic', 'TopicDisallowed'].includes(reason))) result = 'remove';
  else if (status === 429 || status >= 500 || status == null) result = 'retry';
  return { result, status: status ?? null, reason: status === 200 ? null : safe };
}

/**
 * Create the real APNs provider.  `connect` is intentionally injectable and
 * defaults to the Apple HTTP/2 endpoints only when this provider is actually
 * used by a configured deployment.
 */
export function createApns({ config, now = Date.now, connect = (origin) => http2.connect(origin, { minVersion: 'TLSv1.2' }), timeoutMs = 10_000 } = {}) {
  const sessions = new Map();
  const allSessions = new Set();
  const jwtCache = new Map();
  let closed = false;

  const readConfig = () => normalizeConfig(typeof config === 'function' ? config() : config);

  function getJwt(c, credential) {
    const fingerprint = digest(credential.key.export({ format: 'der', type: 'pkcs8' }));
    const cacheKey = `${c.teamId}:${credential.keyId}:${fingerprint}`;
    const timestamp = now();
    const cached = jwtCache.get(cacheKey);
    if (cached && timestamp >= cached.timestamp && timestamp - cached.timestamp < 50 * 60 * 1000) return cached.jwt;
    const input = `${b64json({ alg: 'ES256', kid: credential.keyId })}.${b64json({ iss: c.teamId, iat: Math.floor(timestamp / 1000) })}`;
    const signature = sign('sha256', Buffer.from(input), { key: credential.key, dsaEncoding: 'ieee-p1363' }).toString('base64url');
    const jwt = `${input}.${signature}`;
    jwtCache.set(cacheKey, { timestamp, jwt });
    return jwt;
  }

  function sessionFor(environment) {
    let session = sessions.get(environment);
    if (session && !session.closed && !session.destroyed) return session;
    session = connect(APNS_ENDPOINTS[environment]);
    sessions.set(environment, session);
    allSessions.add(session);
    const evict = () => {
      if (sessions.get(environment) === session) sessions.delete(environment);
    };
    session.on?.('error', evict);
    session.on?.('close', () => { evict(); allSessions.delete(session); });
    session.on?.('goaway', () => { evict(); session.close?.(); });
    return session;
  }

  async function request(environment, headers, data) {
    return new Promise((resolve) => {
      let session;
      let stream;
      let timer;
      let finished = false;
      let status = null;
      let body = '';
      const finish = (result) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        resolve(result);
      };
      const fail = (reason) => {
        if (finished) return;
        finish({ status: null, reason });
        if (session) {
          if (sessions.get(environment) === session) sessions.delete(environment);
          session.destroy?.();
        }
      };
      try {
        session = sessionFor(environment);
        stream = session.request(headers);
        stream.on('response', (responseHeaders) => { status = Number(responseHeaders[':status']); });
        stream.on('data', (chunk) => {
          if (body.length < 8192) body += chunk.toString().slice(0, 8192 - body.length);
        });
        stream.on('end', () => {
          let reason;
          try { reason = JSON.parse(body).reason; } catch {}
          finish({ status, reason });
        });
        stream.on('error', () => fail('TransportError'));
        stream.on('close', () => fail('TransportError'));
        timer = setTimeout(() => fail('Timeout'), timeoutMs);
        stream.end(data);
      } catch {
        fail('TransportError');
      }
    });
  }

  async function send(device, message = {}) {
    const environment = device?.env ?? device?.environment;
    const output = (result, status = null, reason = null, env = environment) => ({ result, env, status, reason });
    const c = readConfig();
    if (!c?.enabled || closed) return output('disabled');
    if (!APNS_ENDPOINTS[environment] || !/^[a-fA-F0-9]+$/.test(device?.token ?? '') || !c.topics.includes(device?.topic)) {
      return output('config', null, 'InvalidDevice');
    }
    // Live Activity updates (ActivityKit push): the caller builds the `aps`
    // dictionary; the topic gets the `.push-type.liveactivity` suffix.
    const live = message?.pushType === 'liveactivity';
    let converted;
    try {
      converted = live ? { payload: { aps: message.aps } } : toApns(message);
      converted.payload = JSON.stringify(converted.payload);
    } catch {
      return output('error', null, 'InvalidPayload');
    }
    if (Buffer.byteLength(converted.payload) > 4096) return output('error', null, 'PayloadTooLarge');

    const attempt = async (env) => {
      const credential = c[env];
      const headers = {
        ':method': 'POST',
        ':path': `/3/device/${device.token}`,
        authorization: `bearer ${getJwt(c, credential)}`,
        'apns-topic': live ? `${device.topic}.push-type.liveactivity` : device.topic,
        'apns-push-type': live ? 'liveactivity' : message?.silent === true || message?.pushType === 'background' ? 'background' : 'alert',
        'apns-priority': String(message?.silent === true || message?.pushType === 'background' ? 5 : (message?.priority === 5 ? 5 : 10)),
        'apns-expiration': String(message?.expiration ?? 0),
        'apns-id': randomUUID(),
        ...(converted.collapseId ? { 'apns-collapse-id': converted.collapseId } : {}),
        [http2.sensitiveHeaders]: [':path', 'authorization'],
      };
      return request(env, headers, converted.payload);
    };

    const first = await attempt(environment);
    if (message?.silent !== true && message?.pushType !== 'background' && !live && !message?.noFallback
      && first.status === 400 && first.reason === 'BadDeviceToken') {
      const opposite = environment === 'sandbox' ? 'production' : 'sandbox';
      const second = await attempt(opposite);
      const result = classify(second.status, second.reason);
      return output(result.result, result.status, result.reason, result.result === 'ok' ? opposite : environment);
    }
    const result = classify(first.status, first.reason);
    return output(result.result, result.status, result.reason);
  }

  function close() {
    closed = true;
    for (const session of allSessions) session.destroy?.();
    sessions.clear();
    allSessions.clear();
    jwtCache.clear();
  }

  return { send, close };
}

/**
 * In-process APNs replacement for tests and offline development.  It records
 * only sanitized arguments and never opens a socket.  `outcome` may be a
 * result object or a function receiving `(device, message)`.
 */
export function createApnsStub({ outcome = { result: 'ok', status: 200, reason: null }, now = Date.now } = {}) {
  const calls = [];
  let closed = false;
  return {
    calls,
    async send(device, message = {}) {
      if (closed) return { result: 'disabled', env: device?.env ?? device?.environment, status: null, reason: null };
      calls.push({ device: { env: device?.env ?? device?.environment, topic: device?.topic, tokenLength: String(device?.token ?? '').length }, message: structuredClone(message), at: now() });
      const value = typeof outcome === 'function' ? await outcome(device, message) : outcome;
      const result = typeof value === 'string' ? { result: value } : { ...value };
      return { result: result.result ?? 'ok', env: result.env ?? (device?.env ?? device?.environment), status: result.status ?? (result.result === 'ok' ? 200 : null), reason: result.reason ?? null };
    },
    close() { closed = true; },
  };
}

