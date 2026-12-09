// 宿主依赖：npm 包 hono（hono/cookie）；宿主库表 nweb_session（含 kind 列）、user、nweb_isolated_user。
// 登录状态：NWeb 自己的会话 Cookie（库表 nweb_session，SQL 在 store/sessions.mjs）。
//
// - 登录成功后生成 32 字节随机 ID，放进 HttpOnly Cookie；库里只存它的 SHA-256。
// - Cookie：HttpOnly、SameSite=Lax（挡跨站 POST）、Secure 由 NWEB_PUBLIC_ORIGIN 是否 https 决定、Path=/。
// - 固定 30 天过期，不续期；登出时删掉这一行，Cookie 也清掉。
// - 每次请求都连 user 表查一次角色和状态：被停用、被删、被降级立即生效（会话里记的角色只作记录，不用来判断权限）。
// - 不签发 Memos 式的 access token。

import { createHash, randomBytes } from 'node:crypto';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { createSessionStore, publicSessionId } from './sessions-store.mjs';
import { isAdminRole } from './codec.mjs';
import { isolatedIds as cachedIds } from './isolation.mjs';
import { clientAddr, addrPrefixOf } from './ratelimit.mjs';

const iso = (s) => new Date(s * 1000).toISOString();

// User-Agent → { browser, os, type: mobile|tablet|desktop|unknown }（只做常见的几种，给「已登录设备」显示用；认不出是 null / unknown）。
export function parseUserAgent(ua) {
  const s = String(ua ?? '');
  const browser = /Edg(e|A|iOS)?\//.test(s) ? 'Edge' : /OPR\/|Opera/.test(s) ? 'Opera' : /SamsungBrowser\//.test(s) ? 'Samsung Internet'
    : /Firefox\/|FxiOS\//.test(s) ? 'Firefox' : /Chrome\/|CriOS\//.test(s) ? 'Chrome' : /Safari\//.test(s) && /Version\//.test(s) ? 'Safari' : null;
  const os = /iPad|iPhone|iPod/.test(s) ? 'iOS' : /Android/.test(s) ? 'Android' : /Windows NT/.test(s) ? 'Windows'
    : /Mac OS X|Macintosh/.test(s) ? 'macOS' : /CrOS/.test(s) ? 'ChromeOS' : /Linux/.test(s) ? 'Linux' : null;
  const type = !s ? 'unknown' : /iPad|Tablet/.test(s) || (/Android/.test(s) && !/Mobile/.test(s)) ? 'tablet' : /Mobi|iPhone|Android/.test(s) ? 'mobile' : 'desktop';
  return { browser, os, type };
}

export const COOKIE_NAME = 'nweb_sid';
const TTL_SECONDS = 30 * 24 * 3600;
export const GLASSES_HEADER = 'x-glasses-token';
const GLASSES_TTL_SECONDS = 365 * 24 * 3600;
const GLASSES_UA = 'Rokid Glasses (AIUI 眼镜看板)';

const hashId = (id) => createHash('sha256').update(id).digest('hex');
const now = () => Math.floor(Date.now() / 1000);

// 登录时记下的设备信息（第三批「已登录设备」）：User-Agent 截到 256 字；来源地址只记前缀（IPv4 /24、IPv6 /48）。
export function sessionClientInfo(c, trustProxy) {
  const ua = String(c.req.header('user-agent') ?? '').replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 256);
  return { ua, addrPrefix: addrPrefixOf(clientAddr(c, trustProxy)) };
}

export function createSessions({ db, cookieSecure, trustProxy = false }) {
  const store = createSessionStore(db);
  const cookieOpts = { httpOnly: true, sameSite: 'Lax', secure: cookieSecure, path: '/' };

  function start(c, userId, role = null) {
    const id = randomBytes(32).toString('base64url');
    const t = now();
    store.insert({ idHash: hashId(id), userId, role, createdAt: t, expiresAt: t + TTL_SECONDS, ...sessionClientInfo(c, trustProxy) });
    setCookie(c, COOKIE_NAME, id, { ...cookieOpts, maxAge: TTL_SECONDS });
  }

  // 眼镜令牌：nweb_session 里 kind='glasses' 的一行，一年有效；在「已登录设备」里能看到、能退出（DELETE /api/auth/sessions/:id）。
  // 令牌原文只交给眼镜一次，库里只存 SHA-256。
  function startGlasses(c, userId, role = null) {
    const token = `nwgl_${randomBytes(32).toString('base64url')}`;
    const t = now();
    const { addrPrefix } = sessionClientInfo(c, trustProxy);
    store.insert({ idHash: hashId(token), userId, role, createdAt: t, expiresAt: t + GLASSES_TTL_SECONDS, ua: GLASSES_UA, addrPrefix, kind: 'glasses' });
    return token;
  }

  function lookup(id, kind) {
    if (!id || id.length > 128) return null;
    const idHash = hashId(id);
    const s = store.find(idHash, now());
    if (!s || s.kind !== kind) return null;
    if (s.userRole === null || s.rowStatus !== 'NORMAL') {
      store.remove(idHash);
      return null;
    }
    return { userId: s.userId, isAdmin: isAdminRole(s.userRole), idHash };
  }

  // 读请求里的 Cookie → { userId, isAdmin, idHash }。眼镜令牌放进 Cookie 不认。
  // 没有 Cookie → null；会话无效 → null；用户已停用或不存在 → 删掉这个会话、返回 null。
  const current = (c) => lookup(getCookie(c, COOKIE_NAME), null);
  // 读请求头 X-Glasses-Token → 同上（只认 kind='glasses'）。
  const glasses = (c) => lookup(c.req.header(GLASSES_HEADER), 'glasses');

  // 隔离账号（示例账号）的 id 集合；每个请求读一次，表很小。
  const isolatedIds = () => cachedIds(db);

  const hasCookie = (c) => Boolean(getCookie(c, COOKIE_NAME));

  function end(c) {
    const id = getCookie(c, COOKIE_NAME);
    if (id && id.length <= 128) store.remove(hashId(id));
    deleteCookie(c, COOKIE_NAME, cookieOpts);
  }

  const endAllForUser = (userId, { except } = {}) => store.removeForUser(userId, except ?? null);
  const countForUser = (userId) => store.countForUser(userId);

  // 已登录设备（第三批）：本人的全部有效会话。currentHash：当前请求的会话（标 current）。
  // → [{ id（publicSessionId）, current, createdAt, lastSeenAt, expiresAt, device: {browser, os, type}, userAgent, addrPrefix }]
  function listForUser(userId, currentHash) {
    return store.listForUser(userId, now()).map((r) => ({
      id: publicSessionId(r.idHash), current: r.idHash === currentHash,
      createdAt: iso(r.createdAt), lastSeenAt: iso(r.lastSeenAt), expiresAt: iso(r.expiresAt),
      device: parseUserAgent(r.ua), userAgent: r.ua, addrPrefix: r.addrPrefix,
    }));
  }
  // 按对外 id 退出一台设备。→ { removed, wasCurrent }（不是这个用户的 / 不存在 → removed = false）。
  function endById(userId, publicId, currentHash) {
    const hit = store.listForUser(userId, now()).find((r) => publicSessionId(r.idHash) === publicId);
    if (!hit) return { removed: false, wasCurrent: false };
    store.remove(hit.idHash);
    return { removed: true, wasCurrent: hit.idHash === currentHash };
  }

  return { isolatedIds, start, startGlasses, current, glasses, hasCookie, end, endAllForUser, countForUser, listForUser, endById, cookieOpts };
}
