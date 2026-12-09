// 日程的提醒（可以多个）与出发提醒：数据形状、到点时刻的计算、与 iCalendar VALARM 的互转。
// 表 sora_event_alarms（迁移 1061）：minutes＝开始前多少分钟（负数＝开始后），或 at＝指定时刻（二选一）。
// sent_for＝已按哪个触发时刻发过（ISO）；重复日程每一次都会再发，以触发时刻比大小，不会重发同一次。
import { AppError } from '../errors.mjs';
import { durationMs, readDate, param, prop } from './ical.mjs';
import { expandEvent, parseInstant } from './event-recur.mjs';

export const MAX_ALARMS = 20;
export const GRACE_MS = 6 * 3600_000; // 到点后 6 小时内还没发就补发（服务重启等），再晚不发
const bad = (m) => new AppError(400, 'bad_request', m);

/** 接口交来的一条提醒 → {minutes, at}。 */
export function normAlarm(x) {
  if (x == null || typeof x !== 'object' || Array.isArray(x)) throw bad('提醒要写成 {minutes}（开始前几分钟）或 {at}（指定时刻）');
  if (x.at != null && x.at !== '') {
    if (typeof x.at !== 'string' || parseInstant(x.at, 'UTC') == null) throw bad('提醒的 at 要是日期时间');
    return { minutes: null, at: x.at };
  }
  const m = Number(x.minutes ?? x.minutes_before);
  if (!Number.isFinite(m) || Math.abs(m) > 525600) throw bad('提醒的 minutes 要是一年以内的分钟数（正数＝开始前）');
  return { minutes: Math.round(m), at: null };
}
export function normAlarms(list) {
  if (!Array.isArray(list)) throw bad('alarms 要是数组');
  if (list.length > MAX_ALARMS) throw bad(`一个日程最多 ${MAX_ALARMS} 个提醒`);
  const seen = new Set(); const out = [];
  for (const a of list.map(normAlarm)) { const k = a.at ?? `m${a.minutes}`; if (!seen.has(k)) { seen.add(k); out.push(a); } }
  return out;
}

/** 一条提醒在 [fromMs, toMs] 内的触发时刻（重复日程按实例展开；被单独改过、被删掉的那几次不算）。 */
export function alarmFires(ev, alarm, { tz, fromMs, toMs, skipKeys = new Set() }) {
  if (alarm.at) { const t = parseInstant(alarm.at, ev.tz || tz); return t != null && t >= fromMs && t <= toMs ? [{ fire: t, start: null }] : []; }
  return startsBetween(ev, { tz, fromMs: fromMs + alarm.minutes * 60000, toMs: toMs + alarm.minutes * 60000, skipKeys })
    .map((s) => ({ fire: s.ms - alarm.minutes * 60000, start: s }));
}
/** 开始时刻落在 [fromMs, toMs] 的实例。 */
export function startsBetween(ev, { tz, fromMs, toMs, skipKeys = new Set() }) {
  return expandEvent(ev, { tz, fromMs: fromMs - 400 * 864e5, toMs: toMs + 1 })
    .filter((i) => i.ms >= fromMs && i.ms <= toMs && !skipKeys.has(i.key));
}
/** 下一次触发（给前端看）。 */
export function nextFire(ev, alarm, { tz, now }) {
  const f = alarmFires(ev, alarm, { tz, fromMs: now, toMs: now + 400 * 864e5 });
  return f.length ? new Date(f[0].fire).toISOString() : null;
}

/** 出发提醒用的路程：用户填的优先；没填用估算；都没有返回 null。 */
export const travelEffective = (row) => (row.travel_minutes ?? row.travel_estimate ?? null);
export const DEFAULT_TRAVEL_BUFFER = 5;
export const travelLead = (row) => { const t = travelEffective(row); return t == null || !String(row.location || '').trim() ? null : t + (row.travel_buffer ?? DEFAULT_TRAVEL_BUFFER); };

// ---------------- VALARM ----------------
/** 分钟（正＝之前）→ TRIGGER 值。 */
export function triggerValue(minutes) {
  if (!minutes) return 'PT0S';
  const a = Math.abs(minutes); const sign = minutes > 0 ? '-' : '';
  const d = Math.floor(a / 1440), h = Math.floor((a % 1440) / 60), m = a % 60;
  if (!h && !m) return `${sign}P${d}D`;
  return `${sign}P${d ? d + 'D' : ''}T${h ? h + 'H' : ''}${m ? m + 'M' : ''}`;
}
/** VEVENT 里的 VALARM → [{minutes}|{at}]；durMs 用来换算 RELATED=END。 */
export function readAlarms(vevent, { tz, durMs = 0 } = {}) {
  const out = [];
  for (const a of (vevent?.comps || []).filter((c) => c.name === 'VALARM')) {
    const t = prop(a, 'TRIGGER');
    if (!t) continue;
    if ((param(t, 'VALUE') || '').toUpperCase() === 'DATE-TIME' || /^\d{8}T\d{6}Z?$/.test(t.value.trim())) {
      const d = readDate(t, tz);
      if (d?.ms != null) out.push({ minutes: null, at: new Date(d.ms).toISOString() });
      continue;
    }
    const ms = durationMs(t.value);
    if (ms == null) continue;
    const rel = (param(t, 'RELATED') || 'START').toUpperCase();
    out.push({ minutes: Math.round(-(rel === 'END' ? ms + durMs : ms) / 60000), at: null });
  }
  return out;
}
/** 原文里与这条提醒同一个触发的 VALARM（保留它的私有字段，例如 Apple 的 X-WR-ALARMUID）。 */
export function sameAlarm(comp, alarm, { tz, durMs = 0 }) {
  const [x] = readAlarms({ comps: [comp] }, { tz, durMs });
  if (!x) return false;
  return alarm.at ? Boolean(x.at) && Date.parse(x.at) === parseInstant(alarm.at, tz) : x.minutes === alarm.minutes;
}
export const alarmComp = (alarm, title, P) => ({ name: 'VALARM', comps: [], props: [
  P('ACTION', 'DISPLAY'), P('DESCRIPTION', String(title || '提醒').replace(/[\\;,]/g, (c) => '\\' + c).replace(/\n/g, '\\n')),
  alarm.at ? P('TRIGGER', new Date(parseInstant(alarm.at, 'UTC')).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, ''), { VALUE: ['DATE-TIME'] }) : P('TRIGGER', triggerValue(alarm.minutes)),
] });
