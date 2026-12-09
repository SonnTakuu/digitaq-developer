// 日程重复规则（RFC 5545 RRULE 的常用子集）：FREQ=DAILY|WEEKLY|MONTHLY|YEARLY、INTERVAL、COUNT、UNTIL、
// BYDAY（含序数：2WE＝第二个周三，-1FR＝最后一个周五）、BYMONTHDAY（可负）、BYMONTH、BYSETPOS、WKST。
// 不支持的部分（BYHOUR、BYWEEKNO…）normalizeRRule 返回 null：接口拒收；CalDAV 交来的原文照留、库里不记重复。
//
// 时刻按日程所在时区（IANA）的「墙上时间」展开：纽约每周一 10:00 在夏令时前后都是当地 10:00。
// 全天日程只按日期展开，与时区无关。DTSTART 总是第一次（与 Apple／Google 一致），COUNT 把它算在内；
// EXDATE 在按 COUNT 数完之后再去掉（RFC 5545 3.8.5.1）。
import { zonedToMs, msToZonedIso, wallParts, validTz } from './ical.mjs';

export const WEEKDAYS = Object.freeze(['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']);
const FREQS = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'];
const SUPPORTED = new Set(['FREQ', 'INTERVAL', 'COUNT', 'UNTIL', 'BYDAY', 'BYMONTHDAY', 'BYMONTH', 'BYSETPOS', 'WKST']);
const MAX_INSTANCES = 5000;
const MAX_YEARS = 200;

// ---------- 民用日期（自 1970-01-01 起的天数） ----------
export const dayNum = (y, mo, d) => Math.floor(Date.UTC(y, mo - 1, d) / 864e5);
export const fromDayNum = (n) => { const t = new Date(n * 864e5); return { y: t.getUTCFullYear(), mo: t.getUTCMonth() + 1, d: t.getUTCDate() }; };
export const weekday = (n) => ((n % 7) + 7 + 4) % 7; // 0＝周日
const dim = (y, mo) => new Date(Date.UTC(y, mo, 0)).getUTCDate();
const pad = (n, w = 2) => String(n).padStart(w, '0');
export const dayStr = (n) => { const { y, mo, d } = fromDayNum(n); return `${y}-${pad(mo)}-${pad(d)}`; };
const parseDayStr = (s) => { const m = /^(\d{4})-?(\d{2})-?(\d{2})/.exec(s || ''); return m ? dayNum(+m[1], +m[2], +m[3]) : null; };

// ---------- 解析与规范化 ----------
/** 'FREQ=MONTHLY;BYDAY=2WE' → 对象；读不懂返回 null。unsupported 列出不认识的部分。 */
export function parseRRule(input) {
  const s = String(input || '').trim().replace(/^RRULE:/i, '');
  if (!s) return null;
  const r = { freq: null, interval: 1, count: null, until: null, byday: [], bymonthday: [], bymonth: [], bysetpos: [], wkst: 'MO', unsupported: [] };
  for (const part of s.split(';')) {
    if (!part) continue;
    const [k0, v = ''] = part.split('=');
    const k = k0.toUpperCase().trim(); const val = v.toUpperCase().trim();
    if (!SUPPORTED.has(k)) { r.unsupported.push(k); continue; }
    const ints = () => val.split(',').map((x) => Number(x)).filter((x) => Number.isInteger(x));
    if (k === 'FREQ') { if (!FREQS.includes(val)) return null; r.freq = val; }
    else if (k === 'INTERVAL') { const n = Number(val); if (!Number.isInteger(n) || n < 1 || n > 1000) return null; r.interval = n; }
    else if (k === 'COUNT') { const n = Number(val); if (!Number.isInteger(n) || n < 1 || n > MAX_INSTANCES) return null; r.count = n; }
    else if (k === 'UNTIL') { if (!/^\d{8}(T\d{6}Z?)?$/.test(val)) return null; r.until = val; }
    else if (k === 'BYDAY') {
      for (const x of val.split(',')) {
        const m = /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/.exec(x.trim());
        if (!m) return null;
        const n = m[1] ? Number(m[1]) : 0;
        if (Math.abs(n) > 53) return null;
        r.byday.push({ n, wd: WEEKDAYS.indexOf(m[2]) });
      }
    } else if (k === 'BYMONTHDAY') { r.bymonthday = ints(); if (r.bymonthday.some((x) => !x || Math.abs(x) > 31)) return null; }
    else if (k === 'BYMONTH') { r.bymonth = ints(); if (r.bymonth.some((x) => x < 1 || x > 12)) return null; }
    else if (k === 'BYSETPOS') { r.bysetpos = ints(); if (r.bysetpos.some((x) => !x || Math.abs(x) > 366)) return null; }
    else if (k === 'WKST') { if (!WEEKDAYS.includes(val)) return null; r.wkst = val; }
  }
  if (!r.freq) return null;
  if (r.count && r.until) return null; // RFC：两者不能同时出现
  return r;
}

/** 规范写法（键的顺序固定，便于比较）。 */
export function formatRRule(r) {
  const out = [`FREQ=${r.freq}`];
  if (r.interval > 1) out.push(`INTERVAL=${r.interval}`);
  if (r.bymonth.length) out.push(`BYMONTH=${r.bymonth.join(',')}`);
  if (r.bymonthday.length) out.push(`BYMONTHDAY=${r.bymonthday.join(',')}`);
  if (r.byday.length) out.push(`BYDAY=${r.byday.map((b) => (b.n ? b.n : '') + WEEKDAYS[b.wd]).join(',')}`);
  if (r.bysetpos.length) out.push(`BYSETPOS=${r.bysetpos.join(',')}`);
  if (r.wkst && r.wkst !== 'MO') out.push(`WKST=${r.wkst}`);
  if (r.count) out.push(`COUNT=${r.count}`);
  else if (r.until) out.push(`UNTIL=${r.until}`);
  return out.join(';');
}

/** 接口与 CalDAV 用：合法且只用支持的部分 → 规范字符串；否则 null。
 *  allDay／tz 给了就顺便把 UNTIL 改成与 DTSTART 同类（全天＝日期；有时刻＝UTC），RFC 5545 要求如此。 */
export function normalizeRRule(input, { allDay, tz } = {}) {
  const r = parseRRule(input);
  if (!r || r.unsupported.length) return null;
  if (r.until && allDay === true && r.until.length > 8) r.until = r.until.slice(0, 8);
  else if (r.until && allDay === false && r.until.length === 8) {
    const y = +r.until.slice(0, 4), mo = +r.until.slice(4, 6), d = +r.until.slice(6, 8);
    r.until = utcStamp(zonedToMs(y, mo, d, 23, 59, 59, validTz(tz) || 'UTC'));
  } else if (r.until && allDay === false && !r.until.endsWith('Z')) {
    const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})$/.exec(r.until);
    r.until = utcStamp(zonedToMs(+m[1], +m[2], +m[3], +m[4], +m[5], +m[6], validTz(tz) || 'UTC'));
  }
  return formatRRule(r);
}

export const utcStamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');

// ---------- 实例的「键」 ----------
/** 实例原始开始时刻（Sora 写法或 iCal 写法）→ 比较用的键：全天＝YYYY-MM-DD，有时刻＝毫秒数字串。 */
export function instanceKey(value, { allDay, tz } = {}) {
  if (value == null || value === '') return null;
  const v = String(value).trim();
  if (allDay) { const n = parseDayStr(v); return n == null ? null : dayStr(n); }
  const ms = parseInstant(v, tz);
  return ms == null ? null : String(ms);
}
/** 'YYYY-MM-DD'（当地 0 点）、ISO（带或不带偏移）、20261209T100000Z、20261209T100000（按 tz） → 毫秒。 */
export function parseInstant(v, tz) {
  const zone = validTz(tz) || 'UTC';
  let m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/.exec(v);
  if (m) return m[7] ? Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : zonedToMs(+m[1], +m[2], +m[3], +m[4], +m[5], +m[6], zone);
  m = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(v);
  if (m) return zonedToMs(+m[1], +m[2], +m[3], 0, 0, 0, zone);
  m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/.exec(v);
  if (!m) return null;
  if (m[7]) { const t = Date.parse(v.replace(' ', 'T')); return Number.isNaN(t) ? null : t; }
  return zonedToMs(+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] || 0), zone);
}
/** 实例给前端／CalDAV 的短标识：全天 20261209，有时刻 20261209T010000Z（UTC）。 */
export const instanceStamp = (start, { allDay, tz } = {}) => {
  if (allDay) return String(start).slice(0, 10).replace(/-/g, '');
  const ms = parseInstant(String(start), tz);
  return ms == null ? null : utcStamp(ms);
};

// ---------- 展开 ----------
function periodDays(r, p, start) {
  const { y, mo, d } = fromDayNum(start);
  const wkst = WEEKDAYS.indexOf(r.wkst || 'MO');
  const monthDays = (yy, mm) => {
    const n = dim(yy, mm); const first = dayNum(yy, mm, 1);
    let days = null;
    if (r.bymonthday.length) days = r.bymonthday.map((x) => (x > 0 ? x : n + x + 1)).filter((x) => x >= 1 && x <= n).map((x) => first + x - 1);
    if (r.byday.length) {
      const set = [];
      for (const b of r.byday) {
        const all = []; for (let i = 0; i < n; i++) if (weekday(first + i) === b.wd) all.push(first + i);
        if (!b.n) set.push(...all); else { const pick = b.n > 0 ? all[b.n - 1] : all[all.length + b.n]; if (pick != null) set.push(pick); }
      }
      days = days ? days.filter((x) => set.includes(x)) : set;
    }
    if (!days) days = d <= n ? [first + d - 1] : [];
    return days;
  };
  let days;
  if (r.freq === 'DAILY') {
    const day = start + p * r.interval;
    days = [day];
    const wds = r.byday.map((b) => b.wd);
    days = days.filter((x) => (!wds.length || wds.includes(weekday(x))));
    if (r.bymonthday.length) days = days.filter((x) => { const f = fromDayNum(x); const n = dim(f.y, f.mo); return r.bymonthday.some((md) => (md > 0 ? md : n + md + 1) === f.d); });
  } else if (r.freq === 'WEEKLY') {
    const ws = start - ((weekday(start) - wkst + 7) % 7) + p * 7 * r.interval;
    const wds = r.byday.length ? r.byday.map((b) => b.wd) : [weekday(start)];
    days = wds.map((wd) => ws + ((wd - wkst + 7) % 7));
  } else if (r.freq === 'MONTHLY') {
    const idx = (y * 12 + mo - 1) + p * r.interval;
    days = monthDays(Math.floor(idx / 12), (idx % 12) + 1);
  } else {
    const yy = y + p * r.interval;
    if (r.byday.some((b) => b.n) && !r.bymonth.length && !r.bymonthday.length) {
      // 每年第 N 个周几（按整年数）
      const first = dayNum(yy, 1, 1); const n = dayNum(yy + 1, 1, 1) - first; const set = [];
      for (const b of r.byday) {
        const all = []; for (let i = 0; i < n; i++) if (weekday(first + i) === b.wd) all.push(first + i);
        if (!b.n) set.push(...all); else { const pick = b.n > 0 ? all[b.n - 1] : all[all.length + b.n]; if (pick != null) set.push(pick); }
      }
      days = set;
    } else {
      const months = r.bymonth.length ? r.bymonth : [mo];
      days = months.flatMap((mm) => (!r.bymonthday.length && !r.byday.length ? (d <= dim(yy, mm) ? [dayNum(yy, mm, d)] : []) : monthDays(yy, mm)));
    }
  }
  if (r.bymonth.length && r.freq !== 'YEARLY') days = days.filter((x) => r.bymonth.includes(fromDayNum(x).mo));
  days = [...new Set(days)].sort((a, b) => a - b);
  if (r.bysetpos.length && r.freq !== 'DAILY') days = r.bysetpos.map((sp) => (sp > 0 ? days[sp - 1] : days[days.length + sp])).filter((x) => x != null).sort((a, b) => a - b);
  return days;
}

/**
 * 展开一条重复日程。
 * ev: { start_at, end_at, all_day, rrule, exdates?: [...] }，tz＝日程时区。
 * 返回 [{ start, end, key, stamp, index }]，start/end 用 Sora 写法（全天 YYYY-MM-DD，否则日程时区带偏移的 ISO）。
 * 只返回与 [fromMs, toMs) 有交集的；index 是这一次在整个序列里的序号（0 起，含被 EXDATE 去掉的）。
 */
export function expandEvent(ev, { tz, fromMs = -Infinity, toMs = Infinity, limit = MAX_INSTANCES, includeExcluded = false } = {}) {
  const zone = validTz(ev.tz) || validTz(tz) || 'UTC';
  const allDay = Boolean(ev.all_day) || /^\d{4}-\d{2}-\d{2}$/.test(ev.start_at);
  const r = parseRRule(ev.rrule);
  const out = [];
  const startMs = allDay ? null : parseInstant(ev.start_at, zone);
  const startDay = allDay ? parseDayStr(ev.start_at) : (() => { const w = wallParts(startMs, zone); return dayNum(w.y, w.mo, w.d); })();
  if (startDay == null || (!allDay && startMs == null)) return out;
  const wall = allDay ? null : wallParts(startMs, zone);
  // 时长：全天按天数（end_at 是最后一天，含）；有时刻按毫秒
  const durDays = allDay ? Math.max(0, (parseDayStr(ev.end_at || ev.start_at) ?? startDay) - startDay) : 0;
  const durMs = allDay ? 0 : (() => { const e = ev.end_at ? parseInstant(ev.end_at, zone) : null; return e != null && e > startMs ? e - startMs : 0; })();
  const exList = Array.isArray(ev.exdates) ? ev.exdates : (() => { try { return JSON.parse(ev.exdates || '[]'); } catch { return []; } })();
  const ex = new Set(exList.map((x) => instanceKey(x, { allDay, tz: zone })).filter(Boolean));
  const untilLimit = (() => {
    if (!r?.until) return null;
    if (r.until.length === 8) return allDay ? parseDayStr(r.until) : zonedToMs(+r.until.slice(0, 4), +r.until.slice(4, 6), +r.until.slice(6, 8), 23, 59, 59, zone);
    const ms = parseInstant(r.until, zone);
    if (!allDay) return ms;
    const w = wallParts(ms, zone); return dayNum(w.y, w.mo, w.d);
  })();
  const mk = (day, index) => {
    const ms = allDay ? zonedToMs(...Object.values(fromDayNum(day)), 0, 0, 0, zone) : zonedToMs(...Object.values(fromDayNum(day)), wall.h, wall.mi, wall.s, zone);
    const start = allDay ? dayStr(day) : msToZonedIso(ms, zone);
    const end = allDay ? dayStr(day + durDays) : (durMs ? msToZonedIso(ms + durMs, zone) : null);
    const endMs = allDay ? zonedToMs(...Object.values(fromDayNum(day + durDays + 1)), 0, 0, 0, zone) : ms + durMs;
    const key = allDay ? start : String(ms);
    return { start, end, key, stamp: allDay ? start.replace(/-/g, '') : utcStamp(ms), index, ms, endMs, excluded: ex.has(key) };
  };
  const push = (inst) => {
    if (inst.excluded && !includeExcluded) return;
    if (inst.endMs > fromMs || (inst.endMs === inst.ms && inst.ms >= fromMs)) out.push(inst);
  };
  // 不重复：只有自己
  if (!r) { const one = mk(startDay, 0); if (one.ms < toMs) push(one); return out; }
  let index = 0;
  const first = mk(startDay, index++);
  if (first.ms >= toMs) return out;
  push(first);
  if (r.count === 1) return out;
  const lastDay = startDay + MAX_YEARS * 366;
  for (let p = 0; ; p++) {
    const days = periodDays(r, p, startDay);
    let stop = false;
    for (const day of days) {
      if (day <= startDay) continue;
      if (day > lastDay) { stop = true; break; }
      const inst = mk(day, index);
      if (untilLimit != null && (allDay ? day > untilLimit : inst.ms > untilLimit)) { stop = true; break; }
      if (inst.ms >= toMs) { stop = true; break; }
      index++;
      push(inst);
      if ((r.count && index >= r.count) || out.length >= limit || index >= MAX_INSTANCES) { stop = true; break; }
    }
    if (stop) break;
    // 周期里一个候选都没有也要往前走；但要防止规则永远不出实例（例如 2 月 30 日）
    const step = { DAILY: 1, WEEKLY: 7, MONTHLY: 28, YEARLY: 365 }[r.freq] * r.interval;
    if (startDay + p * step > lastDay) break;
  }
  return out;
}

/** 这条规则在某一次（key）之前一共有多少次（含被 EXDATE 去掉的）。scope=following 拆规则时用来改 COUNT。 */
export function countBefore(ev, key, { tz } = {}) {
  const all = expandEvent(ev, { tz, includeExcluded: true });
  const zone = validTz(ev.tz) || validTz(tz) || 'UTC';
  const allDay = Boolean(ev.all_day) || /^\d{4}-\d{2}-\d{2}$/.test(ev.start_at);
  const target = allDay ? key : Number(key);
  let n = 0;
  for (const i of all) { if ((allDay ? i.key : i.ms) >= target) break; n++; }
  void zone;
  return n;
}

/** 规则截到某一次之前（不含这次）：返回新的规则字符串；这一次就是第一次时返回 null（整条都该没了）。 */
export function truncateBefore(ev, key, { tz } = {}) {
  const r = parseRRule(ev.rrule);
  if (!r) return null;
  const zone = validTz(ev.tz) || validTz(tz) || 'UTC';
  const allDay = Boolean(ev.all_day) || /^\d{4}-\d{2}-\d{2}$/.test(ev.start_at);
  const n = countBefore(ev, key, { tz: zone });
  if (n === 0) return null;
  if (r.count) { r.count = n; r.until = null; }
  else {
    r.count = null;
    if (allDay) r.until = dayStr(parseDayStr(key) - 1).replace(/-/g, '');
    else r.until = utcStamp(Number(key) - 1000);
  }
  return formatRRule(r);
}

/** 拆出来的后半段：COUNT 改成剩下的次数；UNTIL 不变。 */
export function remainderRule(ev, key, { tz } = {}) {
  const r = parseRRule(ev.rrule);
  if (!r) return null;
  if (r.count) r.count = Math.max(1, r.count - countBefore(ev, key, { tz }));
  return formatRRule(r);
}
