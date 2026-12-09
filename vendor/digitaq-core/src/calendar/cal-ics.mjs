// 外部日历（.ics）解析与重复展开，外加时区换算。只读：把 VEVENT 展开成区间内的一次次发生。
//
// 时间写法：带 Z 的是 UTC；带 TZID 的按那个时区的墙上时间换算（Intl，含夏令时）；都不带（浮动时间）按默认时区。
// 全天（VALUE=DATE）：start_at／end_at 是 YYYY-MM-DD，end_at 是最后一天（含），与 events 表的约定一致（DTEND 是次日，不含）。
// 重复：RRULE 的 FREQ=DAILY|WEEKLY|MONTHLY|YEARLY，INTERVAL、COUNT、UNTIL、BYDAY（可带序号 2MO、-1FR）、BYMONTHDAY、BYMONTH；
//   EXDATE 去掉；同 UID 带 RECURRENCE-ID 的那条替换对应的一次。BYSETPOS 等其余部分忽略（照基础规则展开）。
import { parseComponents } from './ical.mjs';

const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const pad = (n, w = 2) => String(n).padStart(w, '0');
const ymd = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
const dayNum = (y, m, d) => Math.floor(Date.UTC(y, m - 1, d) / 864e5);
const fromDayNum = (n) => { const t = new Date(n * 864e5); return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() }; };
const monthLen = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** webcal:// → https://；只接受 http(s)。不合法抛错。 */
export function normalizeFeedUrl(text) {
  let s = String(text || '').trim();
  if (/^webcals?:\/\//i.test(s)) s = 'https://' + s.replace(/^webcals?:\/\//i, '');
  let u;
  try { u = new URL(s); } catch { throw new Error('链接格式不对'); }
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('只支持 http、https 或 webcal 链接');
  return u.href;
}

const validTz = (tz) => { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; } };
const fmtCache = new Map();
function offsetMs(ms, tz) {
  let f = fmtCache.get(tz);
  if (!f) { f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }); fmtCache.set(tz, f); }
  const p = Object.fromEntries(f.formatToParts(ms).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
}
/** 某时区的墙上时间 → UTC 毫秒。 */
export function zonedToUtc(y, m, d, h, mi, s, tz) {
  const wall = Date.UTC(y, m - 1, d, h, mi, s);
  let t = wall - offsetMs(wall, tz);
  t = wall - offsetMs(t, tz); // 第二遍修正夏令时边界
  return t;
}
/** UTC 毫秒 → 某时区的 {y,m,d,h,mi}。 */
export function utcToZoned(ms, tz) {
  const t = new Date(ms + offsetMs(ms, tz));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), h: t.getUTCHours(), mi: t.getUTCMinutes() };
}

/** events 表里的时间写法 → 毫秒。YYYY-MM-DD 取当地零点；不带时区的按 tz。 */
export function toMs(v, tz = 'Asia/Tokyo') {
  if (!v) return NaN;
  const s = String(v);
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) return zonedToUtc(+m[1], +m[2], +m[3], 0, 0, 0, tz);
  if (/(Z|[+-]\d{2}:?\d{2})$/.test(s)) return Date.parse(s);
  m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/.exec(s);
  return m ? zonedToUtc(+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] || 0), tz) : NaN;
}

function parseDateProp(p, defTz) {
  if (!p) return null;
  const v = String(p.value || '').trim();
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(v);
  if (!m) return null;
  const [y, mo, d] = [+m[1], +m[2], +m[3]];
  const isDate = (p.params?.VALUE?.[0] || '').toUpperCase() === 'DATE' || m[4] === undefined;
  if (isDate) return { allDay: true, y, m: mo, d };
  const h = +m[4], mi = +m[5], s = +(m[6] || 0);
  let tz = m[7] ? 'UTC' : (p.params?.TZID?.[0] || defTz);
  tz = String(tz).replace(/^\//, '');
  if (!validTz(tz)) tz = defTz;
  return { allDay: false, y, m: mo, d, h, mi, s, tz };
}
const textOf = (comp, name) => {
  const p = comp.props.find((x) => x.name === name);
  return p ? String(p.value).replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1') : '';
};
const propsOf = (comp, name) => comp.props.filter((x) => x.name === name);

function parseDuration(v) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(String(v || '').trim());
  if (!m) return null;
  const sign = m[1] === '-' ? -1 : 1;
  return sign * ((+(m[2] || 0) * 7 + +(m[3] || 0)) * 864e5 + (+(m[4] || 0) * 3600 + +(m[5] || 0) * 60 + +(m[6] || 0)) * 1000);
}

export function parseRRule(text) {
  const kv = {};
  for (const part of String(text || '').replace(/^RRULE:/i, '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) kv[part.slice(0, i).trim().toUpperCase()] = part.slice(i + 1).trim();
  }
  const freq = (kv.FREQ || '').toUpperCase();
  if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(freq)) return null;
  const byday = kv.BYDAY ? kv.BYDAY.split(',').map((x) => { const mm = /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/i.exec(x.trim()); return mm ? { n: mm[1] ? Number(mm[1]) : 0, wd: DAYS.indexOf(mm[2].toUpperCase()) } : null; }).filter(Boolean) : [];
  const nums = (v) => (v ? v.split(',').map(Number).filter((n) => Number.isInteger(n) && n !== 0) : []);
  let until = null;
  if (kv.UNTIL) {
    const u = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(kv.UNTIL);
    if (u) until = u[4] === undefined ? { date: dayNum(+u[1], +u[2], +u[3]) } : { ms: u[7] ? Date.UTC(+u[1], +u[2] - 1, +u[3], +u[4], +u[5], +u[6]) : null, date: dayNum(+u[1], +u[2], +u[3]) };
  }
  return { freq, interval: Math.max(1, Number(kv.INTERVAL) || 1), count: kv.COUNT ? Math.max(1, Number(kv.COUNT) || 1) : null, until, byday, bymonthday: nums(kv.BYMONTHDAY), bymonth: nums(kv.BYMONTH) };
}

// 这一天是不是本月（或本年）第 n 个星期几（n<0 从末尾数）。
function nthOk(y, m, d, n, scopeYear) {
  if (!n) return true;
  if (!scopeYear) {
    const k = Math.floor((d - 1) / 7) + 1;
    const kBack = Math.floor((monthLen(y, m) - d) / 7) + 1;
    return n > 0 ? k === n : kBack === -n;
  }
  const doy = dayNum(y, m, d) - dayNum(y, 1, 1);
  const len = dayNum(y + 1, 1, 1) - dayNum(y, 1, 1);
  return n > 0 ? Math.floor(doy / 7) + 1 === n : Math.floor((len - 1 - doy) / 7) + 1 === -n;
}

/**
 * 重复规则下的发生日（当地日期序号，自 1970-01-01 起的天数），从 start 那天起，到 lastDay（含）为止。
 * 返回 [dayNum...]；COUNT 从第一次算起（区间之前的也计数）。
 */
export function expandDays(rule, start, lastDay, { maxYears = 60 } = {}) {
  const r = typeof rule === 'string' ? parseRRule(rule) : rule;
  const s0 = dayNum(start.y, start.m, start.d);
  if (!r) return [s0];
  const out = [];
  const stop = Math.min(lastDay, r.until?.date ?? Infinity, s0 + maxYears * 366);
  const sw = new Date(s0 * 864e5).getUTCDay();
  const mon0 = s0 - ((sw + 6) % 7);
  let count = 0;
  for (let n = s0; n <= stop; n++) {
    const { y, m, d } = fromDayNum(n);
    const wd = new Date(n * 864e5).getUTCDay();
    let ok = true;
    if (r.bymonth.length && !r.bymonth.includes(m)) ok = false;
    if (ok && r.freq === 'DAILY') {
      ok = (n - s0) % r.interval === 0;
      if (ok && r.bymonthday.length) ok = r.bymonthday.some((x) => (x > 0 ? x : monthLen(y, m) + 1 + x) === d);
      if (ok && r.byday.length) ok = r.byday.some((b) => b.wd === wd);
    } else if (ok && r.freq === 'WEEKLY') {
      const mon = n - ((wd + 6) % 7);
      ok = ((mon - mon0) / 7) % r.interval === 0 && (r.byday.length ? r.byday.some((b) => b.wd === wd) : wd === sw);
    } else if (ok && (r.freq === 'MONTHLY' || r.freq === 'YEARLY')) {
      // YEARLY 没写 BYMONTH：有 BYDAY 时按全年数序号（如每年第 20 个星期一），否则限 DTSTART 那个月
      const yearScope = r.freq === 'YEARLY' && !r.bymonth.length && r.byday.length > 0 && !r.bymonthday.length;
      if (r.freq === 'MONTHLY') ok = ((y - start.y) * 12 + (m - start.m)) % r.interval === 0;
      else ok = (y - start.y) % r.interval === 0 && (r.bymonth.length > 0 || yearScope || m === start.m);
      if (ok) {
        const mdOk = () => r.bymonthday.some((x) => (x > 0 ? x : monthLen(y, m) + 1 + x) === d);
        if (r.byday.length) ok = r.byday.some((b) => b.wd === wd && nthOk(y, m, d, b.n, yearScope)) && (!r.bymonthday.length || mdOk());
        else if (r.bymonthday.length) ok = mdOk();
        else ok = d === start.d;
      }
    }
    if (!ok) continue;
    count++;
    out.push(n);
    if (r.count && count >= r.count) break;
  }
  return out;
}

/**
 * .ics 文本 → 区间 [fromMs, toMs) 内的发生列表。
 * 每条：{uid, title, location, notes, all_day, start_at, end_at, start_ms, end_ms, recurring}
 */
export function parseIcs(text, { from, to, tz = 'Asia/Tokyo' } = {}) {
  const fromMs = from ?? Date.now() - 90 * 864e5;
  const toMsV = to ?? Date.now() + 400 * 864e5;
  const cals = parseComponents(text).filter((c) => c.name === 'VCALENDAR');
  if (!cals.length) throw new Error('不是日历文件（没有 VCALENDAR）');
  const out = [];
  const calName = textOf(cals[0], 'X-WR-CALNAME');
  for (const cal of cals) {
    const calTzRaw = textOf(cal, 'X-WR-TIMEZONE');
    const defTz = calTzRaw && validTz(calTzRaw) ? calTzRaw : tz;
    const vevents = cal.comps.filter((c) => c.name === 'VEVENT');
    const overrides = new Map(); // uid → Set(原始开始毫秒)
    for (const ev of vevents) {
      const rid = parseDateProp(propsOf(ev, 'RECURRENCE-ID')[0], defTz);
      if (!rid) continue;
      const uid = textOf(ev, 'UID');
      if (!overrides.has(uid)) overrides.set(uid, new Set());
      overrides.get(uid).add(rid.allDay ? `D${dayNum(rid.y, rid.m, rid.d)}` : zonedToUtc(rid.y, rid.m, rid.d, rid.h, rid.mi, rid.s, rid.tz));
    }
    for (const ev of vevents) {
      if (textOf(ev, 'STATUS').toUpperCase() === 'CANCELLED') continue;
      const st = parseDateProp(propsOf(ev, 'DTSTART')[0], defTz);
      if (!st) continue;
      const uid = textOf(ev, 'UID') || `${st.y}${st.m}${st.d}-${out.length}`;
      const en = parseDateProp(propsOf(ev, 'DTEND')[0], defTz);
      const durRaw = propsOf(ev, 'DURATION')[0]?.value;
      const base = { uid, title: textOf(ev, 'SUMMARY') || '（无标题）', location: textOf(ev, 'LOCATION'), notes: textOf(ev, 'DESCRIPTION').slice(0, 4000) };
      const isOverride = Boolean(propsOf(ev, 'RECURRENCE-ID')[0]);
      const rruleText = !isOverride ? propsOf(ev, 'RRULE')[0]?.value : null;
      const rule = rruleText ? parseRRule(rruleText) : null;
      const ex = new Set();
      for (const p of propsOf(ev, 'EXDATE')) {
        for (const v of String(p.value).split(',')) {
          const e = parseDateProp({ ...p, value: v }, defTz);
          if (e) ex.add(e.allDay || st.allDay ? `D${dayNum(e.y, e.m, e.d)}` : zonedToUtc(e.y, e.m, e.d, e.h, e.mi, e.s, e.tz));
        }
      }
      const ov = overrides.get(uid) || new Set();
      if (st.allDay) {
        const s0 = dayNum(st.y, st.m, st.d);
        let len = 1;
        if (en) len = Math.max(1, dayNum(en.y, en.m, en.d) - s0);
        else if (durRaw) len = Math.max(1, Math.round((parseDuration(durRaw) || 864e5) / 864e5));
        const lastDay = Math.floor(toMsV / 864e5) + 1;
        const days = rule ? expandDays(rule, st, lastDay) : [s0];
        for (const n of days) {
          if (!isOverride && (ex.has(`D${n}`) || (rule && ov.has(`D${n}`)))) continue;
          const a = fromDayNum(n), b = fromDayNum(n + len - 1);
          const sMs = zonedToUtc(a.y, a.m, a.d, 0, 0, 0, tz), eMs = zonedToUtc(b.y, b.m, b.d, 0, 0, 0, tz) + 864e5;
          if (eMs <= fromMs || sMs >= toMsV) continue;
          out.push({ ...base, all_day: 1, start_at: ymd(a.y, a.m, a.d), end_at: ymd(b.y, b.m, b.d), start_ms: sMs, end_ms: eMs, recurring: Boolean(rule) });
        }
        continue;
      }
      const sMs0 = zonedToUtc(st.y, st.m, st.d, st.h, st.mi, st.s, st.tz);
      let dur = 0;
      if (en) dur = (en.allDay ? zonedToUtc(en.y, en.m, en.d, 0, 0, 0, st.tz) : zonedToUtc(en.y, en.m, en.d, en.h, en.mi, en.s, en.tz)) - sMs0;
      else if (durRaw) dur = parseDuration(durRaw) || 0;
      dur = Math.max(0, dur);
      // 在 DTSTART 的时区里按墙上时间展开（夏令时前后钟点不变）
      const lastDay = (() => { const z = utcToZoned(toMsV, st.tz); return dayNum(z.y, z.m, z.d); })();
      const days = rule ? expandDays(rule, st, lastDay) : [dayNum(st.y, st.m, st.d)];
      for (const n of days) {
        const a = fromDayNum(n);
        const sMs = zonedToUtc(a.y, a.m, a.d, st.h, st.mi, st.s, st.tz);
        if (rule?.until?.ms != null && sMs > rule.until.ms) break;
        if (!isOverride && (ex.has(sMs) || (rule && ov.has(sMs)))) continue;
        const eMs = sMs + dur;
        if ((dur ? eMs <= fromMs : sMs < fromMs) || sMs >= toMsV) continue;
        out.push({ ...base, all_day: 0, start_at: new Date(sMs).toISOString(), end_at: dur ? new Date(eMs).toISOString() : null, start_ms: sMs, end_ms: eMs, recurring: Boolean(rule) });
      }
    }
  }
  out.sort((a, b) => a.start_ms - b.start_ms);
  return { name: calName, items: out };
}
