// 网页版「内置浏览器」弹窗用：问一句「这个网址允许被我们的页面内嵌吗」。
// 浏览器读不到跨域页面的响应头，只能由服务端去看 X-Frame-Options 和 CSP frame-ancestors。
// 只回一个布尔值，不转发页面内容。要登录；目标不能是内网地址；每个用户限频。

import { Hono } from 'hono';
import http from 'node:http';
import https from 'node:https';
import { lookup as dnsLookup } from 'node:dns';
import { BlockList, isIP } from 'node:net';
import { requireLogin } from './routes/auth.mjs';
import { apiError } from './errors.mjs';
import { createLimiter } from './ratelimit.mjs';

const MAX_REDIRECTS = 4;
const TIMEOUT_MS = 5000;
const CACHE_MS = 10 * 60 * 1000;

const BLOCKED = new BlockList();
for (const [a, p] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]]) BLOCKED.addSubnet(a, p, 'ipv4');
// ::/96 含 :: 和 ::1；64:ff9b:1::/48 为本地用 NAT64；2001::/32 Teredo；2001:db8::/32 文档；ff00::/8 组播
for (const [a, p] of [['::', 96], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['2001::', 32], ['2001:db8::', 32], ['64:ff9b:1::', 48], ['100::', 64]]) BLOCKED.addSubnet(a, p, 'ipv6');

function v6Groups(text) {
  let t = text.toLowerCase();
  const dot = t.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (dot) {
    if (isIP(dot[1]) !== 4) return null;
    const n = dot[1].split('.').map(Number);
    t = t.slice(0, -dot[1].length) + ((n[0] << 8) | n[1]).toString(16) + ':' + ((n[2] << 8) | n[3]).toString(16);
  }
  const halves = t.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const fill = halves.length === 2 ? 8 - head.length - tail.length : 0;
  if (fill < 0 || (halves.length === 1 && head.length !== 8)) return null;
  const g = [...head, ...Array(fill).fill('0'), ...tail].map(x => (/^[0-9a-f]{1,4}$/.test(x) ? parseInt(x, 16) : NaN));
  return g.length === 8 && g.every(Number.isInteger) ? g : null;
}

// 内网、环回、链路本地、保留段一律拒绝；无法解析也拒绝。IPv4 映射、NAT64、6to4 先还原出内嵌的 IPv4 再判。
export function isPrivateAddress(addr) {
  const a = String(addr).replace(/^\[|\]$/g, '').replace(/%.*$/, '');
  const kind = isIP(a);
  if (kind === 4) return BLOCKED.check(a, 'ipv4');
  if (kind !== 6) return true;
  const g = v6Groups(a);
  if (!g) return true;
  const v4 = (hi, lo) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  if (g.slice(0, 5).every(x => x === 0) && g[5] === 0xffff) return isPrivateAddress(v4(g[6], g[7]));
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every(x => x === 0)) return isPrivateAddress(v4(g[6], g[7]));
  if (g[0] === 0x2002) return isPrivateAddress(v4(g[1], g[2]));
  return BLOCKED.check(g.map(x => x.toString(16)).join(':'), 'ipv6');
}

// 连接时才解析、才校验，并把校验过的地址直接交给这次连接，不会再解析第二次（防 DNS 重绑定）。
export function makeLookup(resolve = dnsLookup) {
  return (hostname, options, cb) => {
    resolve(hostname, { all: true, verbatim: true }, (err, list) => {
      if (err) return cb(err);
      if (!list?.length || list.some(x => isPrivateAddress(x.address))) return cb(new Error('private'));
      return options?.all ? cb(null, list) : cb(null, list[0].address, list[0].family);
    });
  };
}

export function request(url, { lookup }) {
  return new Promise((resolve, reject) => {
    const lib = url.protocol === 'https:' ? https : http;
    const req = lib.request(url, { method: 'GET', lookup, agent: false, timeout: TIMEOUT_MS, headers: { 'user-agent': 'Mozilla/5.0 DigitaqEmbedCheck' } }, (res) => {
      const headers = new Headers();
      for (const [k, v] of Object.entries(res.headers)) headers.set(k, Array.isArray(v) ? v.join(', ') : String(v));
      res.destroy();
      resolve({ status: res.statusCode, headers });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end();
  });
}

// 只看和「能不能被别人内嵌」有关的两个头。返回 { embeddable }。
export function embedVerdict(headers, { ourOrigin, targetOrigin }) {
  const xfo = (headers.get('x-frame-options') || '').trim();
  if (xfo) {
    const v = xfo.toLowerCase();
    // SAMEORIGIN 只在目标就是我们自己时放行；DENY、ALLOW-FROM 和其他写法都不放行。
    if (!(v === 'sameorigin' && targetOrigin === ourOrigin)) return { embeddable: false };
  }
  const csps = (headers.get('content-security-policy') || '').split(',');
  for (const csp of csps) {
    const dir = csp.split(';').map(s => s.trim()).find(s => /^frame-ancestors(\s|$)/i.test(s));
    if (!dir) continue;
    const sources = dir.split(/\s+/).slice(1).map(s => s.toLowerCase());
    const ours = new URL(ourOrigin);
    const ok = sources.some(s => s === '*' || s === ourOrigin.toLowerCase() || (s === "'self'" && targetOrigin === ourOrigin)
      || s === `${ours.protocol}` || s === `${ours.protocol}//${ours.host}`
      || (s.startsWith('*.') && ours.hostname.endsWith(s.slice(1)))
      || (s.startsWith(`${ours.protocol}//*.`) && ours.hostname.endsWith(s.slice(ours.protocol.length + 3))));
    if (!ok) return { embeddable: false };
  }
  return { embeddable: true };
}

// 只回 embeddable 真／假，不区分失败原因（否则可被当作端口探测器）。只放行 80/443 端口，每一跳重定向同样处理。
export async function probeEmbeddable(text, { ourOrigin, requestImpl = request, lookup = makeLookup() }) {
  const no = { embeddable: false };
  let url;
  try { url = new URL(text); } catch { return no; }
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return no;
    if (!['', '80', '443'].includes(url.port)) return no;
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (isIP(host) && isPrivateAddress(host)) return no;
    let res;
    try { res = await requestImpl(url, { lookup }); } catch { return no; }
    const loc = res.status >= 300 && res.status < 400 && res.headers.get('location');
    if (loc) {
      try { url = new URL(loc, url); } catch { return no; }
      continue;
    }
    if (res.status < 200 || res.status >= 300) return no;
    return embedVerdict(res.headers, { ourOrigin, targetOrigin: url.origin });
  }
  return no;
}

export function embedCheckRoutes(host, { requestImpl, lookup } = {}) {
  const { config, now = Date.now } = host;
  const r = new Hono();
  const byUser = createLimiter({ max: 30, windowMs: 60 * 1000, now });
  const cache = new Map();
  r.use('*', requireLogin(host));
  r.get('/', async (c) => {
    const key = String(c.get('userId'));
    const wait = byUser.blocked(key);
    if (wait) return apiError(c, 429, 'rate_limited', '请求太频繁，请稍后再试', { 'retry-after': String(Math.ceil(wait / 1000)) });
    byUser.hit(key);
    const target = c.req.query('url') || '';
    const hit = cache.get(target);
    if (hit && now() - hit.at < CACHE_MS) return c.json(hit.value);
    const value = await probeEmbeddable(target, { ourOrigin: config.publicOrigin, requestImpl, lookup });
    if (cache.size > 500) cache.clear();
    cache.set(target, { at: now(), value });
    return c.json(value);
  });
  return r;
}
