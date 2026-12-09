import { createHash } from 'node:crypto';
import { createApns, createApnsStub } from './apns.mjs';

export const MAX_DEVICES_PER_USER = 20;
export const MAX_FAILS = 5;
export const SEND_TIMEOUT_MS = 10_000;
export const SEND_CONCURRENCY = 10;
export const TEST_LIMIT = 3;
export const TEST_WINDOW_MS = 60_000;
export const MAX_ENDPOINT = 2048;
export const MAX_UA = 512;
export const MAX_TITLE = 80;
export const MAX_BODY = 140;
export const TEST_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

// The source application's allow-list is intentionally kept here so a host
// cannot turn the subscription endpoint into an arbitrary outbound proxy.
export const DEFAULT_PUSH_HOSTS = Object.freeze([
  'fcm.googleapis.com',
  '*.push.apple.com',
  'updates.push.services.mozilla.com',
  '*.notify.windows.com',
]);

const APP_PATH_RE = /^\/(?![\/\\])\S{0,500}$/;
const DEFAULT_KIND = 'test';
const DEFAULT_SERVICE = Object.freeze({ en: 'Notifications', zh: '通知', ja: '通知' });
const BOARD_TEXT = Object.freeze({
  en: { title: 'Cards', hidden: 'You have a new card', testTitle: 'Test notification', testBody: 'Notifications are working on this device.' },
  zh: { title: '协作卡片', hidden: '你有新的协作卡片', testTitle: '测试通知', testBody: '这台设备已经能收到推送了。' },
  ja: { title: 'カード', hidden: '新しいカードがあります', testTitle: 'テスト通知', testBody: 'このデバイスで通知を受け取れます。' },
});

const digest = (value) => createHash('sha256').update(String(value)).digest('hex');
const clean = (value) => String(value ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
const clip = (value, max) => {
  const text = String(value ?? '');
  const chars = [...text];
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : text;
};
const hasOwn = (value, key) => Object.prototype.hasOwnProperty.call(value, key);

export class PushError extends Error {
  constructor(code, status, message) {
    super(message);
    this.name = 'PushError';
    this.code = code;
    this.status = status;
  }
}

// Native-device preferences are capability registration data, not arbitrary
// JSON.  Keep the source validation so an old device can be re-registered
// without silently changing its wake-up window.
export function parseUploadReminder(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new PushError('bad_subscription', 400, '上传提醒设置不完整');
  if (typeof value.enabled !== 'boolean' || !Number.isInteger(value.startMinute) || !Number.isInteger(value.endMinute)
    || value.startMinute < 0 || value.startMinute >= value.endMinute || value.endMinute > 1440
    || typeof value.timeZone !== 'string' || !/^[A-Za-z]/.test(value.timeZone) || value.timeZone.length > 128) {
    throw new PushError('bad_subscription', 400, '上传提醒设置不完整');
  }
  try { new Intl.DateTimeFormat('en-US', { timeZone: value.timeZone }).format(); }
  catch { throw new PushError('bad_subscription', 400, '上传提醒时区无效'); }
  return { enabled: value.enabled, startMinute: value.startMinute, endMinute: value.endMinute, timeZone: value.timeZone };
}

export function hostAllowed(hostname, allowHosts = DEFAULT_PUSH_HOSTS) {
  const host = String(hostname ?? '').toLowerCase();
  return [...allowHosts].some((pattern) => {
    const normalized = String(pattern).toLowerCase();
    return normalized.startsWith('*.')
      ? host.endsWith(normalized.slice(1)) && host.length > normalized.length - 1
      : host === normalized;
  });
}

export function checkEndpoint(endpoint, allowHosts = DEFAULT_PUSH_HOSTS) {
  if (typeof endpoint !== 'string' || !endpoint || endpoint.length > MAX_ENDPOINT) return 'bad_subscription';
  let parsed;
  try { parsed = new URL(endpoint); } catch { return 'bad_subscription'; }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || (parsed.port && parsed.port !== '443')) return 'push_host_not_allowed';
  if (!hostAllowed(parsed.hostname, allowHosts)) return 'push_host_not_allowed';
  return null;
}

const base64Bytes = (value, length) => {
  if (typeof value !== 'string' || (!/^[A-Za-z0-9_-]+={0,2}$/.test(value) && !/^[A-Za-z0-9+/]+={0,2}$/.test(value))) return null;
  const normalized = value.replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  const bytes = Buffer.from(normalized, 'base64url');
  return bytes.length === length ? bytes : null;
};

export function parseSubscription(body, allowHosts = DEFAULT_PUSH_HOSTS) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new PushError('bad_subscription', 400, '订阅信息不完整');
  const problem = checkEndpoint(body.endpoint, allowHosts);
  if (problem === 'push_host_not_allowed') throw new PushError(problem, 400, '不支持这个推送服务');
  if (problem) throw new PushError(problem, 400, '订阅信息不完整');
  const p256dh = base64Bytes(body.keys?.p256dh, 65);
  const auth = base64Bytes(body.keys?.auth, 16);
  if (!p256dh || p256dh[0] !== 0x04 || !auth) throw new PushError('bad_subscription', 400, '订阅信息不完整');
  return { endpoint: body.endpoint, p256dh: p256dh.toString('base64url'), auth: auth.toString('base64url') };
}

export function uaSummary(userAgent) {
  const value = String(userAgent ?? '');
  const os = /iPad/.test(value) ? 'iPad' : /iPhone|iPod/.test(value) ? 'iPhone' : /Android/.test(value) ? 'Android'
    : /CrOS/.test(value) ? 'ChromeOS' : /Windows/.test(value) ? 'Windows' : /Macintosh|Mac OS X/.test(value) ? 'macOS' : /Linux/.test(value) ? 'Linux' : null;
  const browser = /Edg(A|iOS)?\//.test(value) ? 'Edge' : /OPR\//.test(value) ? 'Opera' : /SamsungBrowser\//.test(value) ? 'Samsung Internet'
    : /Firefox\/|FxiOS\//.test(value) ? 'Firefox' : /Chrome\/|CriOS\//.test(value) ? 'Chrome' : /Safari\//.test(value) ? 'Safari' : null;
  return os || browser ? [os, browser].filter(Boolean).join(' · ') : null;
}

/** Generic payload builder retaining the source response/push shape. */
export function buildPayload({ kind = DEFAULT_KIND, lang = 'en', preview = true, services = {}, event = {}, now = Date.now, title, body } = {}) {
  const service = services?.[kind] ?? services?.notifications ?? DEFAULT_SERVICE;
  const serviceName = typeof service === 'string' ? service : service?.[lang] || service?.en || DEFAULT_SERVICE[lang] || DEFAULT_SERVICE.en;
  const sender = clip(clean(event.senderName) || (lang === 'zh' ? '有人' : lang === 'ja' ? 'だれか' : 'Someone'), 64);
  const words = BOARD_TEXT[lang] ?? BOARD_TEXT.en;
  const nextTitle = title ?? (kind === 'test' ? words.testTitle : kind === 'collab.card' ? (preview ? words.title : serviceName) : (preview && event.title ? event.title : serviceName));
  const nextBody = body ?? (kind === 'test' ? words.testBody : kind === 'collab.card' ? (preview ? clean(event.text) : words.hidden) : (preview ? clean(event.text) : (lang === 'zh' ? `${sender} 有新通知` : lang === 'ja' ? `${sender}から通知があります` : `You have a new notification`)));
  if (!event.url || !APP_PATH_RE.test(event.url)) throw new PushError('bad_request', 400, '通知地址必须是站内前端路径');
  const payload = {
    kind,
    title: clip(nextTitle, MAX_TITLE),
    body: clip(nextBody || (lang === 'zh' ? '[附件]' : '[Attachment]'), MAX_BODY),
    url: event.url,
    tag: event.tag || kind,
    ts: event.ts ?? now(),
  };
  if (event.testId !== undefined) payload.testId = event.testId;
  // Native-only extras (APNs category, card buttons, reply target); web push drops them.
  if (event.native !== undefined) payload.native = event.native;
  return payload;
}

export const defaultSend = (...args) => import('web-push').then((module) => {
  const sender = module.sendNotification ?? module.default?.sendNotification;
  if (typeof sender !== 'function') throw new Error('web-push sender unavailable');
  return sender(...args);
});

/** Local Web Push replacement. It never resolves an endpoint or opens a socket. */
export function createWebPushStub({ outcome = { statusCode: 201 }, now = Date.now } = {}) {
  const calls = [];
  let closed = false;
  return {
    calls,
    async send(subscription, payload, options) {
      if (closed) throw new Error('web push stub closed');
      const record = { endpoint: subscription?.endpoint, payload: JSON.parse(String(payload)), options: { ...options }, at: now() };
      calls.push(record);
      const result = typeof outcome === 'function' ? await outcome(record) : outcome;
      if (result?.statusCode && result.statusCode >= 400) throw Object.assign(new Error('stub provider response'), result);
      return result;
    },
    close() { closed = true; },
  };
}

function createLimiter(max) {
  let active = 0;
  const queue = [];
  const pump = () => {
    while (active < max && queue.length) {
      active++;
      const job = queue.shift();
      Promise.resolve().then(job.fn).then(job.resolve, job.reject).finally(() => { active--; pump(); });
    }
  };
  return (fn) => new Promise((resolve, reject) => { queue.push({ fn, resolve, reject }); pump(); });
}

function withTimeout(promise, timeoutMs) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Error('timeout'), { timeout: true })), timeoutMs); }),
  ]).finally(() => clearTimeout(timer));
}

function safeNow(now) { return Math.floor(now() / 1000); }
const rowId = (row) => Number(row.id);
const rowTime = (value) => value ? new Date(Number(value) * 1000).toISOString() : null;

function makeDevice(row, native = false) {
  if (native) {
    return {
      id: `apns:${rowId(row)}`,
      transport: 'apns',
      device: row.device || null,
      createdAt: rowTime(row.created_at),
      lastOkAt: rowTime(row.last_ok_at),
    };
  }
  return { id: rowId(row), device: uaSummary(row.user_agent ?? row.ua), createdAt: rowTime(row.created_at), lastOkAt: rowTime(row.last_ok_at) };
}

function runTransaction(db, fn) {
  if (!db?.exec) return fn();
  db.exec('BEGIN IMMEDIATE');
  try {
    const value = fn();
    db.exec('COMMIT');
    return value;
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch {}
    throw error;
  }
}

/**
 * Push delivery service for the new host.  It owns only the two original
 * `nweb_push_*` tables; accounts, settings and authentication stay in the
 * worker.  `settings.getAll` is the only host callback used here and may
 * return just `{lang}`.
 */
export function createPush({
  db,
  config = {},
  settings = { getAll: () => ({ lang: 'en' }) },
  send = defaultSend,
  apns = null,
  now = Date.now,
  log = () => {},
  concurrency = SEND_CONCURRENCY,
  timeoutMs = SEND_TIMEOUT_MS,
} = {}) {
  if (!db?.prepare) throw new TypeError('createPush requires a database connection');
  const webProvider = config.push?.mock ? createWebPushStub({ now }) : null;
  const nativeProvider = apns ?? (config.apns?.mock
    ? createApnsStub({ now })
    : config.apns?.enabled ? createApns({ config: () => config.apns, now, timeoutMs }) : null);
  const limit = createLimiter(Math.max(1, Number(concurrency) || SEND_CONCURRENCY));
  const pending = new Set();
  const testHits = new Map();
  const pushConfig = () => config.push ?? { enabled: false, allowHosts: DEFAULT_PUSH_HOSTS };
  const apnsConfig = () => config.apns ?? { enabled: false, topics: [] };
  const webEnabled = () => Boolean(pushConfig().enabled || pushConfig().mock);
  const nativeEnabled = () => Boolean((apnsConfig().enabled || apnsConfig().mock) && nativeProvider);
  const enabled = () => webEnabled() || nativeEnabled();
  const langFor = (accountId) => settings.getAll?.(accountId)?.lang || 'en';
  const allowHosts = () => pushConfig().allowHosts?.length ? pushConfig().allowHosts : DEFAULT_PUSH_HOSTS;
  const tableExists = (table) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table));
  // A short-lived developer_* fallback keeps fixtures made before the NWEB
  // schema migration readable.  Real/imported databases always use nweb_*.
  const webTable = tableExists('nweb_push_sub') ? 'nweb_push_sub' : 'developer_push_web';
  const nativeTable = tableExists('nweb_push_apns') ? 'nweb_push_apns' : 'developer_push_apns';
  const webOwner = webTable === 'nweb_push_sub' ? 'user_id' : 'account_id';
  const webUa = webTable === 'nweb_push_sub' ? 'ua' : 'user_agent';
  const nativeOwner = nativeTable === 'nweb_push_apns' ? 'user_id' : 'account_id';
  const nativeEnv = nativeTable === 'nweb_push_apns' ? 'env' : 'environment';
  const dbHasColumn = (table, column) => db.prepare(`PRAGMA table_info(${table})`).all().some((row) => row.name === column);
  const hasNativeRevision = dbHasColumn(nativeTable, 'revision');
  const hasNativeCooldown = dbHasColumn(nativeTable, 'next_attempt_at');
  const hasNativeSora = dbHasColumn(nativeTable, 'sora_enabled');
  const hasNativeUpload = dbHasColumn(nativeTable, 'upload_enabled');

  const disabledError = () => new PushError('push_disabled', 503, '推送功能没有开启');
  const requireEnabled = () => { if (!enabled()) throw disabledError(); };

  function countDevices(accountId) {
    const web = Number(db.prepare(`SELECT count(*) AS n FROM ${webTable} WHERE ${webOwner}=?`).get(Number(accountId)).n);
    const native = Number(db.prepare(`SELECT count(*) AS n FROM ${nativeTable} WHERE ${nativeOwner}=?`).get(Number(accountId)).n);
    return web + native;
  }

  function subscribe(accountId, body, { ua = '' } = {}) {
    if (!webEnabled()) throw disabledError();
    const subscription = parseSubscription(body, allowHosts());
    const userAgent = clean(ua).slice(0, MAX_UA);
    const timestamp = safeNow(now);
    const lang = langFor(accountId);
    const result = runTransaction(db, () => {
      const existing = db.prepare(`SELECT id,${webOwner} AS owner_id FROM ${webTable} WHERE endpoint=?`).get(subscription.endpoint);
      if (existing && Number(existing.owner_id) === Number(accountId)) {
        db.prepare(`UPDATE ${webTable} SET p256dh=?,auth=?,${webUa}=?,lang=?,fail_count=0 WHERE id=?`).run(subscription.p256dh, subscription.auth, userAgent, lang, existing.id);
        return { id: Number(existing.id), created: false };
      }
      if (countDevices(accountId) >= MAX_DEVICES_PER_USER) throw new PushError('push_device_limit', 409, `最多只能在 ${MAX_DEVICES_PER_USER} 台设备上接收推送，请先在设备列表里删掉不用的`);
      if (existing) {
        db.prepare(`UPDATE ${webTable} SET ${webOwner}=?,p256dh=?,auth=?,${webUa}=?,lang=?,created_at=?,last_ok_at=NULL,fail_count=0 WHERE id=?`)
          .run(Number(accountId), subscription.p256dh, subscription.auth, userAgent, lang, timestamp, existing.id);
        return { id: Number(existing.id), created: true };
      }
      const inserted = db.prepare(`INSERT INTO ${webTable}(${webOwner},endpoint,p256dh,auth,${webUa},lang,created_at,fail_count) VALUES(?,?,?,?,?,?,?,0)`)
        .run(Number(accountId), subscription.endpoint, subscription.p256dh, subscription.auth, userAgent, lang, timestamp);
      return { id: Number(inserted.lastInsertRowid), created: true };
    });
    return { device: makeDevice(db.prepare(`SELECT * FROM ${webTable} WHERE id=?`).get(result.id)), created: result.created };
  }

  function unsubscribe(accountId, endpoint) {
    if (!webEnabled()) throw disabledError();
    if (typeof endpoint !== 'string' || !endpoint || endpoint.length > MAX_ENDPOINT) throw new PushError('bad_subscription', 400, '订阅信息不完整');
    const removed = db.prepare(`DELETE FROM ${webTable} WHERE endpoint=? AND ${webOwner}=?`).run(endpoint, Number(accountId)).changes > 0;
    return { removed };
  }

  const validNativeToken = (value) => typeof value === 'string' && value.length >= 2 && value.length <= 512 && /^(?:[0-9a-fA-F]{2})+$/.test(value);
  const nativeTopics = () => apnsConfig().topics ?? [];

  function subscribeApns(accountId, body) {
    if (!nativeEnabled()) throw new PushError('apns_disabled', 503, '原生推送没有开启');
    if (!body || !validNativeToken(body.token) || !['sandbox', 'production'].includes(body.env)
      || !nativeTopics().includes(body.topic) || (body.device !== undefined && (typeof body.device !== 'string' || body.device.length > 128))) {
      throw new PushError('bad_subscription', 400, '订阅信息不完整');
    }
    if (body.soraEnabled !== undefined && typeof body.soraEnabled !== 'boolean') throw new PushError('bad_subscription', 400, '订阅信息不完整');
    const uploadProvided = hasOwn(body, 'uploadReminder');
    const uploadReminder = uploadProvided && body.uploadReminder !== null ? parseUploadReminder(body.uploadReminder) : null;
    const token = body.token.toLowerCase();
    const timestamp = safeNow(now);
    const result = runTransaction(db, () => {
      const existing = db.prepare(`SELECT *,${nativeOwner} AS owner_id FROM ${nativeTable} WHERE token=? AND topic=? AND ${nativeEnv}=?`).get(token, body.topic, body.env);
      if (!existing && countDevices(accountId) >= MAX_DEVICES_PER_USER) throw new PushError('push_device_limit', 409, '设备数量已达上限');
      if (existing) {
        const changedOwner = Number(existing.owner_id) !== Number(accountId);
        const set = [`${nativeOwner}=?`, `${nativeEnv}=?`, 'device=?', 'lang=?'];
        const values = [Number(accountId), body.env, clean(body.device).slice(0, 128), langFor(accountId)];
        if (hasNativeSora) { set.push('sora_enabled=?'); values.push(body.soraEnabled === undefined ? (changedOwner ? null : existing.sora_enabled) : (body.soraEnabled ? 1 : 0)); }
        if (hasNativeUpload) {
          const old = !changedOwner && existing.upload_enabled !== undefined && existing.upload_enabled !== null ? { enabled: existing.upload_enabled === 1, startMinute: existing.upload_start_minute, endMinute: existing.upload_end_minute, timeZone: existing.upload_time_zone } : null;
          const next = uploadProvided ? uploadReminder : old;
          set.push('upload_enabled=?', 'upload_start_minute=?', 'upload_end_minute=?', 'upload_time_zone=?');
          values.push(next?.enabled === undefined ? null : (next.enabled ? 1 : 0), next?.startMinute ?? null, next?.endMinute ?? null, next?.timeZone ?? null);
        }
        set.push(`created_at=CASE WHEN ${nativeOwner} != ? THEN ? ELSE created_at END`, `last_ok_at=CASE WHEN ${nativeOwner} != ? THEN NULL ELSE last_ok_at END`, 'fail_count=0');
        values.push(Number(accountId), timestamp, Number(accountId));
        if (hasNativeCooldown) set.push('next_attempt_at=0');
        if (hasNativeRevision) set.push('revision=revision+1');
        values.push(existing.id);
        db.prepare(`UPDATE ${nativeTable} SET ${set.join(',')} WHERE id=?`).run(...values);
        return { id: Number(existing.id), created: changedOwner };
      }
      const columns = [nativeOwner, 'token', nativeEnv, 'topic', 'device', 'lang'];
      const values = [Number(accountId), token, body.env, body.topic, clean(body.device).slice(0, 128), langFor(accountId)];
      if (hasNativeSora) { columns.push('sora_enabled'); values.push(body.soraEnabled === undefined ? null : (body.soraEnabled ? 1 : 0)); }
      if (hasNativeUpload) {
        columns.push('upload_enabled', 'upload_start_minute', 'upload_end_minute', 'upload_time_zone');
        values.push(uploadReminder?.enabled === undefined ? null : (uploadReminder.enabled ? 1 : 0), uploadReminder?.startMinute ?? null, uploadReminder?.endMinute ?? null, uploadReminder?.timeZone ?? null);
      }
      columns.push('created_at'); values.push(timestamp);
      const inserted = db.prepare(`INSERT INTO ${nativeTable}(${columns.join(',')}) VALUES(${columns.map(() => '?').join(',')})`).run(...values);
      return { id: Number(inserted.lastInsertRowid), created: true };
    });
    return { device: makeDevice(db.prepare(`SELECT * FROM ${nativeTable} WHERE id=?`).get(result.id), true), created: result.created };
  }

  function unsubscribeApns(accountId, body) {
    if (!body || !validNativeToken(body.token) || (body.env !== undefined && !['sandbox', 'production'].includes(body.env))
      || (body.topic !== undefined && (typeof body.topic !== 'string' || !body.topic || body.topic.length > 255))) {
      throw new PushError('bad_subscription', 400, '订阅信息不完整');
    }
    const removed = db.prepare(`DELETE FROM ${nativeTable} WHERE ${nativeOwner}=? AND token=? AND (? IS NULL OR ${nativeEnv}=?) AND (? IS NULL OR topic=?)`)
      .run(Number(accountId), body.token.toLowerCase(), body.env ?? null, body.env ?? null, body.topic ?? null, body.topic ?? null).changes > 0;
    return { removed };
  }

  function listDevices(accountId) {
    const web = db.prepare(`SELECT * FROM ${webTable} WHERE ${webOwner}=? ORDER BY created_at DESC,id DESC`).all(Number(accountId)).map((row) => makeDevice(row));
    const native = db.prepare(`SELECT * FROM ${nativeTable} WHERE ${nativeOwner}=? ORDER BY created_at DESC,id DESC`).all(Number(accountId)).map((row) => makeDevice(row, true));
    return [...web, ...native];
  }

  function removeDevice(accountId, id) {
    const native = typeof id === 'string' && /^apns:[1-9]\d{0,15}$/.test(id);
    const numericId = native ? Number(id.slice(5)) : id;
    const table = native ? nativeTable : webTable;
    const owner = native ? nativeOwner : webOwner;
    const result = db.prepare(`DELETE FROM ${table} WHERE id=? AND ${owner}=?`).run(numericId, Number(accountId));
    if (!result.changes) throw new PushError('device_not_found', 404, '没有这台设备');
  }

  async function sendWeb(row, payload, meta) {
    if (checkEndpoint(row.endpoint, allowHosts())) {
      db.prepare(`DELETE FROM ${webTable} WHERE id=?`).run(row.id);
      return 'removed';
    }
    const { native, ...webPayload } = payload;
    try {
      await withTimeout((webProvider?.send ?? send)(
        { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
        JSON.stringify(webPayload),
        { TTL: meta.ttl ?? 3600, urgency: meta.urgency ?? 'normal', timeout: timeoutMs, vapidDetails: pushConfig().enabled ? { subject: pushConfig().subject, publicKey: pushConfig().publicKey, privateKey: pushConfig().privateKey } : null },
      ), timeoutMs);
      db.prepare(`UPDATE ${webTable} SET fail_count=0,last_ok_at=? WHERE id=?`).run(safeNow(now), row.id);
      return 'ok';
    } catch (error) {
      const status = error?.statusCode;
      // Retry an explicit temporary refusal only for this destination, never an ambiguous timeout.
      if (meta.retryRefusal && status === 503) {
        await new Promise(resolve => setTimeout(resolve, 1000));
        const same = db.prepare(`SELECT 1 FROM ${webTable} WHERE id=? AND ${webOwner}=? AND endpoint=? AND auth=? AND p256dh=?`).get(row.id, row[webOwner], row.endpoint, row.auth, row.p256dh);
        if (!same) return 'skipped';
        return sendWeb(row, payload, { ...meta, retryRefusal: false });
      }
      if (status === 404 || status === 410) {
        db.prepare(`DELETE FROM ${webTable} WHERE id=?`).run(row.id);
        return 'removed';
      }
      db.prepare(`UPDATE ${webTable} SET fail_count=fail_count+1 WHERE id=?`).run(row.id);
      const deleted = db.prepare(`DELETE FROM ${webTable} WHERE id=? AND fail_count>=?`).run(row.id, MAX_FAILS).changes > 0;
      return deleted ? 'removed' : 'failed';
    }
  }

  async function sendNative(row, payload, meta) {
    if (!nativeEnabled() || !nativeTopics().includes(row.topic)) return 'skipped';
    const current = db.prepare(`SELECT * FROM ${nativeTable} WHERE id=? AND ${nativeOwner}=?${hasNativeRevision ? ` AND revision=?` : ''}${hasNativeCooldown ? ' AND next_attempt_at<=?' : ''}`)
      .get(row.id, row[nativeOwner], ...(hasNativeRevision ? [row.revision] : []), ...(hasNativeCooldown ? [safeNow(now)] : []));
    if (!current) return 'skipped';
    row = current;
    let result;
    try {
      result = await nativeProvider.send({ token: row.token, env: row[nativeEnv], topic: row.topic }, {
        ...payload,
        ...(meta.silent ? { silent: true, pushType: 'background', collapseId: meta.collapseId } : {}),
        priority: meta.urgency === 'high' ? 10 : 5,
      });
    } catch {
      result = { result: 'retry', status: null, reason: 'TransportError' };
    }
    if (result.result !== 'ok' && result.result !== 'disabled') {
      log(JSON.stringify({ time: new Date(now()).toISOString(), event: 'apns_error', kind: payload.kind, userId: row[nativeOwner], status: Number.isInteger(result.status) ? result.status : null, reason: result.reason === 'Unregistered' ? 'Unregistered' : result.reason === 'BadDeviceToken' ? 'BadDeviceToken' : result.reason === 'InvalidProviderToken' ? 'InvalidProviderToken' : result.reason === 'Timeout' ? 'Timeout' : 'Unknown' }));
    }
    const key = [row.id, row[nativeOwner], row.token, row.topic, row[nativeEnv], ...(hasNativeRevision ? [row.revision] : [])];
    const where = `id=? AND ${nativeOwner}=? AND token=? AND topic=? AND ${nativeEnv}=?${hasNativeRevision ? ' AND revision=?' : ''}`;
    if (result.result === 'remove') {
      const removed = db.prepare(`DELETE FROM ${nativeTable} WHERE ${where}`).run(...key).changes > 0;
      return removed ? 'removed' : 'failed';
    }
    if (result.result === 'ok') {
      const corrected = ['sandbox', 'production'].includes(result.env) ? result.env : row[nativeEnv];
      if (corrected !== row[nativeEnv] && db.prepare(`SELECT 1 FROM ${nativeTable} WHERE token=? AND topic=? AND ${nativeEnv}=? AND id<>?`).get(row.token, row.topic, corrected, row.id)) {
        const removed = db.prepare(`DELETE FROM ${nativeTable} WHERE ${where}`).run(...key).changes > 0;
        return removed ? 'removed' : 'failed';
      }
      db.prepare(`UPDATE ${nativeTable} SET ${nativeEnv}=?,fail_count=0,last_ok_at=?${hasNativeCooldown ? ',next_attempt_at=0' : ''} WHERE ${where}`).run(corrected, safeNow(now), ...key);
      return 'ok';
    }
    if (hasNativeCooldown) {
      const isAppleFailure = result.status === 429 || (result.status >= 500 && result.status < 600);
      const failures = Number(row.fail_count ?? 0) + (isAppleFailure ? 1 : 0);
      const delay = !isAppleFailure ? 60 : result.status >= 500 ? 900 : Math.min(900, 60 * 2 ** Math.min(4, failures - 1));
      db.prepare(`UPDATE ${nativeTable} SET fail_count=?,next_attempt_at=? WHERE ${where}`).run(failures, safeNow(now) + delay, ...key);
    } else {
      db.prepare(`UPDATE ${nativeTable} SET fail_count=fail_count+1 WHERE ${where}`).run(...key);
    }
    return 'failed';
  }

  async function deliver(accountId, payload, { webAllowed = true, nativeAllowed = true, nativeFilter = () => true, meta = {} } = {}) {
    const nativeRows = nativeAllowed && nativeEnabled() ? db.prepare(`SELECT * FROM ${nativeTable} WHERE ${nativeOwner}=?`).all(Number(accountId)) : [];
    const web = webAllowed && webEnabled() && !(config.pushDeliveryPolicy === 'native_only' && nativeRows.length)
      ? db.prepare(`SELECT * FROM ${webTable} WHERE ${webOwner}=?`).all(Number(accountId)) : [];
    const native = nativeRows.filter(nativeFilter);
    const tasks = [
      ...web.map((row) => limit(() => sendWeb(row, payload, meta))),
      ...native.map((row) => limit(() => sendNative(row, payload, meta))),
    ];
    const results = await Promise.all(tasks);
    const count = (value) => results.filter((result) => result === value).length;
    const output = { sent: count('ok'), failed: count('failed'), removed: count('removed') };
    if (tasks.length) log(JSON.stringify({ time: new Date(now()).toISOString(), event: 'push', kind: payload.kind, userId: Number(accountId), ...output }));
    return output;
  }

  function checkEvent(event) {
    if (!event || typeof event.url !== 'string' || !APP_PATH_RE.test(event.url)) throw new PushError('bad_request', 400, '通知地址必须是站内前端路径');
    if (event.tag !== undefined && (typeof event.tag !== 'string' || event.tag.length > 128)) throw new PushError('bad_request', 400, '通知标签不合法');
  }

  async function notify(accountId, kindOrPayload, event = {}, options = {}) {
    const payload = typeof kindOrPayload === 'object'
      ? { ...kindOrPayload }
      : buildPayload({ kind: kindOrPayload, lang: langFor(accountId), services: config.services, event });
    checkEvent({ url: payload.url, tag: payload.tag });
    if (!enabled()) return { status: 'disabled' };
    const senderId = options.senderId ?? event?.senderId ?? payload.senderId;
    if (senderId !== undefined && Number(senderId) === Number(accountId)) return { status: 'self' };
    const preferences = settings.getAll?.(accountId) ?? {};
    if (preferences[`push.${payload.kind}`] === false) return { status: 'off' };
    const devices = countDevices(accountId);
    if (devices === 0) return { status: 'no_devices' };
    return { status: 'sent', kind: payload.kind, ...(await deliver(accountId, payload, options)) };
  }

  async function sendTest(accountId, { testId } = {}) {
    requireEnabled();
    if (testId !== undefined && !(typeof testId === 'string' && TEST_ID_RE.test(testId))) throw new PushError('bad_request', 400, 'testId 只能是 8–64 位字母、数字、下划线或连字符');
    const timestamp = now();
    const hits = (testHits.get(Number(accountId)) ?? []).filter((value) => timestamp - value < TEST_WINDOW_MS);
    if (hits.length >= TEST_LIMIT) {
      testHits.set(Number(accountId), hits);
      throw new PushError('rate_limited', 429, '测试通知发得太频繁了，请一分钟后再试');
    }
    hits.push(timestamp);
    testHits.set(Number(accountId), hits);
    for (const [key, values] of testHits) if (values.every((value) => timestamp - value >= TEST_WINDOW_MS)) testHits.delete(key);
    const payload = buildPayload({ kind: DEFAULT_KIND, lang: langFor(accountId), services: config.services, event: { url: '/settings', tag: 'test' } });
    if (testId !== undefined) payload.testId = testId;
    return deliver(accountId, payload);
  }

  // Live Activity push (ActivityKit). The caller owns the activity tokens and
  // acts on the provider result (`remove` = token gone); nothing is retried here.
  async function sendLive(device, aps, { priority = 5 } = {}) {
    if (!nativeEnabled() || !nativeTopics().includes(device?.topic)) return { result: 'disabled' };
    try {
      return await nativeProvider.send({ token: device.token, env: device.env, topic: device.topic },
        { pushType: 'liveactivity', aps, priority: priority === 10 ? 10 : 5 });
    } catch {
      return { result: 'retry', status: null, reason: 'TransportError' };
    }
  }

  function background(fn) {
    const promise = Promise.resolve().then(fn).catch(() => {
      log(JSON.stringify({ time: new Date(now()).toISOString(), event: 'push_error' }));
    });
    pending.add(promise);
    promise.finally(() => pending.delete(promise));
    return promise;
  }

  async function idle() {
    while (pending.size) await Promise.allSettled([...pending]);
  }

  return {
    get enabled() { return enabled(); },
    get publicKey() { return webEnabled() ? pushConfig().publicKey ?? null : null; },
    apnsConfigError() { return apnsConfig().configError ?? null; },
    subscribe,
    unsubscribe,
    subscribeApns,
    unsubscribeApns,
    listDevices,
    removeDevice,
    notify,
    sendTest,
    sendLive,
    deliver,
    background,
    idle,
    mockEvidence() {
      return {
        web: webProvider?.calls ? webProvider.calls.map(({ payload, options, at }) => ({ payload: structuredClone(payload), options: { TTL: options?.TTL, urgency: options?.urgency }, at })) : [],
        apns: nativeProvider?.calls ? structuredClone(nativeProvider.calls) : [],
      };
    },
    close() { webProvider?.close?.(); nativeProvider?.close?.(); },
  };
}

export const DELIVERY_CONFIG_KEYS = Object.freeze([
  'NWEB_VAPID_PUBLIC', 'NWEB_VAPID_PRIVATE', 'NWEB_VAPID_SUBJECT', 'NWEB_PUSH_ALLOW_HOSTS', 'NWEB_PUSH_DELIVERY_POLICY',
  'NWEB_APNS_MOCK', 'NWEB_APNS_TEAM_ID', 'NWEB_APNS_KEY_ID', 'NWEB_APNS_KEY_FILE', 'NWEB_APNS_KEY', 'NWEB_APNS_TOPICS',
  'NWEB_APNS_PRODUCTION_KEY_ID', 'NWEB_APNS_PRODUCTION_KEY', 'NWEB_APNS_PRODUCTION_KEY_FILE',
  'NWEB_STT_URL', 'NWEB_STT_TOKEN', 'NWEB_STT_MODEL', 'NWEB_STT_TIMEOUT_MS', 'NWEB_STT_MAX_SECONDS', 'NWEB_STT_MOCK',
]);

