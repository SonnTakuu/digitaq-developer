// 灵感池的远程客户端（T-275）：Developer 用，读写 Sora 宿主上的同一个池子。方法名、参数、返回同 service.mjs，
// 只是第一个参数换成本 App 的本地用户 id（由 tokenFor 换成这个人的宇点令牌访问令牌，宿主据令牌认出 sub），且都是 async。
// tokenFor(userId) → 访问令牌（同 connect 的 createConnectClient：core oidc createOidcLinks 的 links.accessToken，过期自动刷新）。
import { AppError } from '../errors.mjs';
import { IDEAS_V1 } from './routes.mjs';

export function createIdeasClient({ baseUrl, tokenFor, fetchImpl = globalThis.fetch, timeoutMs = 10_000 }) {
  const base = String(baseUrl || '').replace(/\/+$/, '');
  if (!/^https?:\/\//.test(base)) throw new Error('灵感宿主地址（Sora）要是 http(s) 地址');
  async function call(userId, method, path, { json, bytes, mime, raw = false } = {}) {
    const token = await tokenFor(userId);
    if (!token) throw new AppError(409, 'connect_not_linked', '这个账号还没连宇点令牌（用宇点令牌登录一次就好）');
    const headers = { authorization: `Bearer ${token}`, accept: raw ? '*/*' : 'application/json' };
    let body;
    if (json !== undefined) { headers['content-type'] = 'application/json'; body = JSON.stringify(json); }
    if (bytes) { headers['content-type'] = mime; body = bytes; }
    let res;
    try { res = await fetchImpl(base + IDEAS_V1 + path, { method, headers, body, redirect: 'error', signal: AbortSignal.timeout(timeoutMs) }); }
    catch { throw new AppError(503, 'ideas_down', '现在连不上灵感池（Sora）'); }
    if (res.status === 401) { tokenFor.forget?.(userId); throw new AppError(409, 'connect_auth', '授权失效了，请重新用宇点令牌登录'); }
    if (raw && res.ok) return { bytes: new Uint8Array(await res.arrayBuffer()), mime: res.headers.get('content-type') || 'application/octet-stream' };
    const data = await res.json().catch(() => null);
    // 宿主的 4xx 原样转成同码的 AppError（找不到、状态不对、参数不对），App 照本地服务一样处理。
    if (!res.ok) {
      if (res.status >= 400 && res.status < 500 && data?.error?.code) throw new AppError(res.status, data.error.code, data.error.message || '');
      throw new AppError(502, 'ideas_failed', `灵感池没处理成功（${res.status}）`);
    }
    return data;
  }
  const q = (v) => encodeURIComponent(v);
  return {
    list: async (uid, { status = 'active' } = {}) => (await call(uid, 'GET', `?status=${q(status)}`)).items ?? [],
    get: (uid, id) => call(uid, 'GET', `/${q(id)}`),
    create: (uid, b = {}) => call(uid, 'POST', '', { json: b }),
    createVoice: (uid, { bytes, mime, clientId } = {}) => call(uid, 'POST', `/voice${clientId ? `?client_id=${q(clientId)}` : ''}`, { bytes, mime }),
    update: (uid, id, b = {}) => call(uid, 'PATCH', `/${q(id)}`, { json: b }),
    remove: (uid, id) => call(uid, 'DELETE', `/${q(id)}`),
    plan: (uid, id, { ref } = {}) => call(uid, 'POST', `/${q(id)}/plan`, { json: { ref } }),
    returnIdea: (uid, id, { note = '' } = {}) => call(uid, 'POST', `/${q(id)}/return`, { json: { note } }),
    retry: (uid, id) => call(uid, 'POST', `/${q(id)}/retry`),
    audio: (uid, id) => call(uid, 'GET', `/${q(id)}/audio`, { raw: true }),
    meta: (uid) => call(uid, 'GET', '/meta'),
  };
}
