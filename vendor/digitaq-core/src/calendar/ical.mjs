// iCalendar（RFC 5545）与 vCard（RFC 6350／2426）共用的「内容行」解析与输出，外加日期换算。
// 组件树：{ name, props: [{ group, name, params: {KEY: [值]}, value }], comps: [...] }。

/** 文本 → 组件列表（通常只有一个 VCALENDAR 或若干 VCARD）。 */
export function parseComponents(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  const top = { comps: [] };
  const stack = [top];
  for (const raw of lines) {
    if (!raw.trim()) continue;
    const p = parseLine(raw);
    if (!p) continue;
    if (p.name === 'BEGIN') { const c = { name: p.value.toUpperCase(), props: [], comps: [] }; stack.at(-1).comps.push(c); stack.push(c); continue; }
    if (p.name === 'END') { if (stack.length > 1) stack.pop(); continue; }
    if (stack.length > 1) stack.at(-1).props.push(p);
  }
  return top.comps;
}

function parseLine(line) {
  let i = 0; let quoted = false;
  // 名字（可带分组 item1.TEL）到第一个 ; 或 :
  while (i < line.length && line[i] !== ';' && line[i] !== ':') i++;
  if (i >= line.length) return null;
  let full = line.slice(0, i);
  let group = '';
  const dot = full.lastIndexOf('.');
  if (dot > 0) { group = full.slice(0, dot); full = full.slice(dot + 1); }
  const params = {};
  while (line[i] === ';') {
    i++;
    const start = i;
    while (i < line.length && line[i] !== '=' && line[i] !== ';' && line[i] !== ':') i++;
    const key = line.slice(start, i).toUpperCase();
    const vals = [];
    if (line[i] === '=') {
      i++;
      let cur = '';
      for (; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') { quoted = !quoted; continue; }
        if (!quoted && (ch === ',' || ch === ';' || ch === ':')) {
          vals.push(cur); cur = '';
          if (ch === ',') continue;
          break;
        }
        cur += ch;
      }
      if (i >= line.length) vals.push(cur);
    } else vals.push(key); // vCard 2.1 式的裸参数（TEL;CELL:）
    (params[key] ||= []).push(...vals);
  }
  if (line[i] !== ':') return null;
  return { group, name: full.toUpperCase(), params, value: line.slice(i + 1) };
}

const needsQuote = (v) => /[:;,]/.test(v);
function formatLine(p) {
  let s = (p.group ? p.group + '.' : '') + p.name;
  for (const [k, vals] of Object.entries(p.params || {})) {
    if (!vals.length) continue;
    s += ';' + k + '=' + vals.map((v) => needsQuote(v) ? `"${v.replace(/"/g, '')}"` : v).join(',');
  }
  return fold(s + ':' + p.value);
}
// 每行最多 75 字节，按 UTF-8 计，不拆开多字节字符。
function fold(line) {
  const out = [];
  let cur = ''; let bytes = 0; let limit = 75;
  for (const ch of line) {
    const b = Buffer.byteLength(ch);
    if (bytes + b > limit) { out.push(cur); cur = ' '; bytes = 1; limit = 75; }
    cur += ch; bytes += b;
  }
  out.push(cur);
  return out.join('\r\n');
}

export function serialize(comp) {
  const out = [`BEGIN:${comp.name}`];
  for (const p of comp.props) out.push(formatLine(p));
  for (const c of comp.comps || []) out.push(serialize(c));
  out.push(`END:${comp.name}`);
  return out.join('\r\n');
}
export const serializeAll = (comps) => comps.map(serialize).join('\r\n') + '\r\n';

export const prop = (comp, name) => comp?.props.find((p) => p.name === name);
export const props = (comp, name) => (comp?.props || []).filter((p) => p.name === name);
export const param = (p, key) => p?.params?.[key]?.[0];

// TEXT 值的转义
export const unescapeText = (v) => String(v ?? '').replace(/\\([\\;,nN])/g, (_, c) => (c === 'n' || c === 'N') ? '\n' : c);
export const escapeText = (v) => String(v ?? '').replace(/\r\n?/g, '\n').replace(/[\\;,]/g, (c) => '\\' + c).replace(/\n/g, '\\n');
/** 结构化值（N、ADR）：按未转义的 ; 拆开，再逐段反转义。 */
export function splitStructured(v) {
  const parts = []; let cur = '';
  for (let i = 0; i < v.length; i++) {
    if (v[i] === '\\' && i + 1 < v.length) { cur += v[i] + v[i + 1]; i++; continue; }
    if (v[i] === ';') { parts.push(cur); cur = ''; continue; }
    cur += v[i];
  }
  parts.push(cur);
  return parts.map(unescapeText);
}
export const joinStructured = (parts) => parts.map((x) => escapeText(x || '')).join(';');

// ---------------- 时间 ----------------
const pad = (n, w = 2) => String(n).padStart(w, '0');

export function validTz(tz) {
  if (!tz) return null;
  const cands = [tz, tz.split('/').slice(-2).join('/')];
  for (const c of cands) { try { new Intl.DateTimeFormat('en-US', { timeZone: c }); return c; } catch { /* 试下一个 */ } }
  return null;
}
const WALL_FMT = new Map(); // 每个时区一个格式器（新建很慢，重复规则展开、VTIMEZONE 要调很多次）
export function wallParts(ms, tz) {
  let f = WALL_FMT.get(tz);
  if (!f) { f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }); WALL_FMT.set(tz, f); }
  const o = {};
  for (const p of f.formatToParts(ms)) o[p.type] = p.value;
  return { y: +o.year, mo: +o.month, d: +o.day, h: +o.hour % 24, mi: +o.minute, s: +o.second };
}
/** 某时区在该时刻的偏移（毫秒，东为正）。 */
export function tzOffset(ms, tz) {
  const w = wallParts(ms, tz);
  return Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s) - Math.floor(ms / 1000) * 1000;
}
export function zonedToMs(y, mo, d, h, mi, s, tz) {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  let t = guess - tzOffset(guess, tz);
  const t2 = guess - tzOffset(t, tz);
  if (t2 !== t) t = t2;
  return t;
}
/** 毫秒 → 该时区带偏移的 ISO（2026-11-29T10:00:00+09:00）。 */
export function msToZonedIso(ms, tz) {
  const w = wallParts(ms, tz);
  const off = Math.round(tzOffset(ms, tz) / 60000);
  const sign = off >= 0 ? '+' : '-';
  const a = Math.abs(off);
  return `${w.y}-${pad(w.mo)}-${pad(w.d)}T${pad(w.h)}:${pad(w.mi)}:${pad(w.s)}${sign}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
}
export const msToUtcStamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');

/** DTSTART／DUE 等属性 → {date:'YYYY-MM-DD'} 或 {ms}；读不懂返回 null。 */
export function readDate(p, defaultTz) {
  if (!p) return null;
  const v = p.value.trim();
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(v);
  if (!m) return null;
  if (!m[4] || param(p, 'VALUE') === 'DATE') return { date: `${m[1]}-${m[2]}-${m[3]}` };
  const [y, mo, d, h, mi, s] = [m[1], m[2], m[3], m[4], m[5], m[6] || '0'].map(Number);
  if (m[7]) return { ms: Date.UTC(y, mo - 1, d, h, mi, s) };
  const tz = validTz(param(p, 'TZID')) || defaultTz;
  return { ms: zonedToMs(y, mo, d, h, mi, s, tz) };
}
/** vCard 的 BDAY：19900102、1990-01-02、--0102、--01-02 → YYYY-MM-DD 或 --MM-DD。 */
export function readBirthday(v) {
  const s = String(v || '').trim().split('T')[0];
  let m = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^--(\d{2})-?(\d{2})$/.exec(s);
  return m ? `--${m[1]}-${m[2]}` : null;
}

export const addDays = (date, n) => { const t = new Date(date + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
export const dateStamp = (date) => date.replace(/-/g, '');

/** Sora 里存的时间（YYYY-MM-DD 或 ISO）→ 毫秒；没带偏移的按 tz 解释。 */
export function soraToMs(value, tz) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/.exec(value || '');
  if (!m) return null;
  if (m[7]) return Date.parse(value.replace(' ', 'T'));
  return zonedToMs(+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] || 0), tz);
}

/** ISO 8601 时长（P1D、PT1H30M、-PT15M）→ 毫秒。 */
export function durationMs(v) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(String(v || '').trim());
  if (!m) return null;
  const ms = (((+(m[2] || 0) * 7 + +(m[3] || 0)) * 24 + +(m[4] || 0)) * 60 + +(m[5] || 0)) * 60000 + +(m[6] || 0) * 1000;
  return m[1] === '-' ? -ms : ms;
}

/** 毫秒 → 该时区的墙上时间 20261209T100000（配 TZID 用）。 */
export function msToLocalStamp(ms, tz) {
  const w = wallParts(ms, tz);
  return `${w.y}${pad(w.mo)}${pad(w.d)}T${pad(w.h)}${pad(w.mi)}${pad(w.s)}`;
}

// ---------------- VTIMEZONE ----------------
const WD2 = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const offStr = (ms) => { const m = Math.round(ms / 60000); const a = Math.abs(m); return `${m >= 0 ? '+' : '-'}${pad(Math.floor(a / 60))}${pad(a % 60)}`; };
function transitions(tz, fromMs, toMs) {
  const out = []; const week = 7 * 864e5;
  let prev = tzOffset(fromMs, tz);
  for (let t = fromMs; t < toMs; t += week) {
    const off = tzOffset(t + week, tz);
    if (off === prev) continue;
    let lo = t, hi = t + week; // 找到变化的那一分钟
    while (hi - lo > 60000) { const mid = lo + Math.floor((hi - lo) / 120000) * 60000; if (tzOffset(mid, tz) === prev) lo = mid; else hi = mid; }
    out.push({ ms: hi, from: prev, to: off });
    prev = off;
  }
  return out;
}
/** 由 Intl 的时区数据生成 VTIMEZONE（RFC 5545 3.6.5）：能归纳成「每年第 N 个周几」的写 RRULE，否则逐年列出。 */
export function vtimezone(tz, aroundMs = Date.now()) {
  const P = (name, value, params = {}) => ({ group: '', name, params, value });
  const y = new Date(aroundMs).getUTCFullYear();
  const list = transitions(tz, Date.UTC(y - 1, 0, 1), Date.UTC(y + 2, 0, 1));
  const comp = { name: 'VTIMEZONE', props: [P('TZID', tz)], comps: [] };
  if (!list.length) {
    const off = offStr(tzOffset(aroundMs, tz));
    comp.comps.push({ name: 'STANDARD', comps: [], props: [P('DTSTART', '19700101T000000'), P('TZOFFSETFROM', off), P('TZOFFSETTO', off)] });
    return comp;
  }
  const local = (t) => { const d = new Date(t.ms + t.from); return d; };
  const ruleOf = (t) => { const d = local(t); const day = d.getUTCDate(); const dimv = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    return { month: d.getUTCMonth() + 1, n: day + 7 > dimv ? -1 : Math.ceil(day / 7), wd: d.getUTCDay(), hm: d.getUTCHours() * 60 + d.getUTCMinutes() }; };
  const same = (a, b) => a.month === b.month && a.n === b.n && a.wd === b.wd && a.hm === b.hm;
  const kinds = new Map();
  for (const t of list) { const k = t.to > t.from ? 'DAYLIGHT' : 'STANDARD'; if (!kinds.has(k)) kinds.set(k, []); kinds.get(k).push(t); }
  for (const [k, ts] of kinds) {
    const r0 = ruleOf(ts[0]);
    const regular = ts.length >= 2 && ts.every((t) => same(ruleOf(t), r0) && t.from === ts[0].from && t.to === ts[0].to);
    const stamp = (t) => { const d = local(t); return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00`; };
    for (const t of regular ? [ts[0]] : ts) {
      const props = [P('DTSTART', stamp(t)), P('TZOFFSETFROM', offStr(t.from)), P('TZOFFSETTO', offStr(t.to))];
      if (regular) props.push(P('RRULE', `FREQ=YEARLY;BYMONTH=${r0.month};BYDAY=${r0.n}${WD2[r0.wd]}`));
      comp.comps.push({ name: k, comps: [], props });
    }
  }
  return comp;
}
