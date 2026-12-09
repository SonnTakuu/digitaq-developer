// 灵感的整理：读网页兜底、交给助手的话、收回答。从 Sora 的 ideas.mjs 原样搬来（T-275），只去掉了两样：
// 「挂哪个项目」（项目是各 App 自己的，不进共用池）、「和开发有没有关」（Sora→Developer 自动转灵感已作废）。
import http from 'node:http';
import https from 'node:https';
import { lookup as dnsLookup } from 'node:dns';
import { isIP } from 'node:net';
import { checkPublicIp } from '../app-base/net-guard.mjs';

const clip = (s, n) => [...String(s ?? '')].slice(0, n).join('');
export const isPrivateAddress = (addr) => checkPublicIp(String(addr).replace(/^\[|\]$/g, '').replace(/%.*$/, '')) !== null;

// 连接时才解析、才校验，并把校验过的地址直接交给这次连接（防 DNS 重绑定）。同 Sora 的 embed-check.makeLookup。
export function makeLookup(resolve = dnsLookup) {
  return (hostname, options, cb) => {
    resolve(hostname, { all: true, verbatim: true }, (err, list) => {
      if (err) return cb(err);
      if (!list?.length || list.some((x) => isPrivateAddress(x.address))) return cb(new Error('private'));
      return options?.all ? cb(null, list) : cb(null, list[0].address, list[0].family);
    });
  };
}

const PAGE_TIMEOUT = 8000;
const PAGE_MAX = 768 * 1024;

function getOnce(url, lookup) {
  return new Promise((resolveP, reject) => {
    const lib = url.protocol === 'https:' ? https : http;
    const req = lib.request(url, { method: 'GET', lookup, agent: false, timeout: PAGE_TIMEOUT,
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; DigitaqIdeas/0.1)', accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5', 'accept-language': 'zh-CN,zh;q=0.9,ja;q=0.8,en;q=0.7' } }, (res) => {
      const status = res.statusCode || 0;
      if (status >= 300 && status < 400 && res.headers.location) { res.destroy(); resolveP({ status, location: res.headers.location }); return; }
      const type = String(res.headers['content-type'] || '');
      if (status < 200 || status >= 300 || !/html|text\/plain/i.test(type)) { res.destroy(); resolveP({ status, type, text: '' }); return; }
      const chunks = []; let size = 0;
      res.on('data', (c) => { size += c.length; if (size > PAGE_MAX) { res.destroy(); return; } chunks.push(c); });
      const done = () => resolveP({ status, type, text: Buffer.concat(chunks).toString('utf8') });
      res.on('end', done); res.on('close', done); res.on('error', done);
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end();
  });
}

const decode = (s) => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
const strip = (s) => decode(s.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

export function extractPage(html) {
  const meta = (name) => html.match(new RegExp(`<meta[^>]+(?:name|property)=["']${name}["'][^>]*content=["']([^"']*)["']`, 'i'))?.[1]
    || html.match(new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:name|property)=["']${name}["']`, 'i'))?.[1] || '';
  const title = strip(meta('og:title') || html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '');
  const description = strip(meta('og:description') || meta('description'));
  const scope = html.match(/<article[\s\S]*?<\/article>/i)?.[0] || html.match(/<main[\s\S]*?<\/main>/i)?.[0] || html;
  const paras = [];
  for (const m of scope.matchAll(/<(p|h1|h2|h3|li)[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const t = strip(m[2]);
    if (t.length >= 12) paras.push(t);
    if (paras.join('\n').length > 1800 || paras.length >= 14) break;
  }
  return { title: clip(title, 200), description: clip(description, 400), text: clip(paras.join('\n'), 1800) };
}

/** 只抓公网的 http(s) 页面，内网、环回一律不去；最多跟 4 次跳转。 */
export async function fetchPage(text, { lookup = makeLookup(), get = getOnce } = {}) {
  let url = new URL(text);
  for (let hop = 0; hop <= 4; hop += 1) {
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
    if (!['', '80', '443'].includes(url.port)) return null;
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (isIP(host) && isPrivateAddress(host)) return null;
    let res;
    try { res = await get(url, lookup); } catch { return null; }
    if (res.location) { try { url = new URL(res.location, url); } catch { return null; } continue; }
    if (!res.text) return null;
    const page = extractPage(res.text);
    return page.title || page.text || page.description ? { ...page, url: url.toString() } : null;
  }
  return null;
}

const KIND_LABEL = { voice: '一段语音（下面是转写）', text: '一句文字', link: '一个网址' };

export function ideaPrompt(idea, page) {
  const lines = [
    `这是本人刚记下的${KIND_LABEL[idea.kind] || '一条灵感'}。灵感偏日常的灵光一现，请帮他整理。`,
    '只回一个 JSON 对象，字段：',
    '  "title": 不超过 16 个字的标题（用他的语言，说清是什么，不要书名号）',
    '  "summary": 一两句话的摘要（不超过 80 字）',
    '  "tags": 2 到 4 个短标签（每个不超过 6 个字）',
  ];
  if (idea.kind === 'link') {
    lines.push('  "what": 这是什么（一两句）',
      '  "why": 为什么可能和他有关（结合你对他的了解，一两句）',
      '  "worth": 值不值得以后细看（先给结论，再一句理由）',
      '  "worth_level": "high"、"medium" 或 "low"',
      '  "read_by": 你自己打开读过网页就写 "sora"，只看了下面服务器抓到的内容就写 "excerpt"');
  }
  lines.push('');
  if (idea.kind === 'link') {
    lines.push(`网址：${idea.url}`, '请先自己打开这个网址读一读（能用工具就用）；打不开就根据下面服务器抓到的标题和开头几段判断。');
    if (page) lines.push('', '服务器抓到的内容：', `标题：${page.title || '（无）'}`, page.description ? `简介：${page.description}` : null, page.text ? `开头几段：\n${page.text}` : null);
    else lines.push('（服务器也没抓到页面内容）');
    if (idea.body) lines.push('', `他附的话："""${clip(idea.body, 2000)}"""`);
  } else {
    lines.push(`灵感原文："""${clip(idea.body, 6000)}"""`);
  }
  return lines.filter((l) => l != null).join('\n');
}

export function cleanIdeaReply(data, { kind }) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const s = (v, n) => (typeof v === 'string' ? clip(v.trim(), n) : '');
  const title = s(data.title, 40);
  if (!title) return null;
  const tags = Array.isArray(data.tags) ? [...new Set(data.tags.filter((t) => typeof t === 'string').map((t) => clip(t.trim().replace(/^#/, ''), 12)).filter(Boolean))].slice(0, 5) : [];
  const out = { title, summary: s(data.summary, 300), tags, insight: {} };
  if (kind === 'link') {
    out.insight = { what: s(data.what, 400), why: s(data.why, 400), worth: s(data.worth, 400),
      worth_level: ['high', 'medium', 'low'].includes(data.worth_level) ? data.worth_level : '', read_by: data.read_by === 'sora' ? 'sora' : 'excerpt' };
  }
  return out;
}
