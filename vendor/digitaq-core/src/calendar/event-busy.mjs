// 忙闲与共同空档：只给时段（开始、结束），不给标题、地点、备注或任何别的内容。
//
// 谁的忙时段：本人的日程（有钟点的；全天日程默认不算忙，?allDay=1 才算整天忙）、本人已回「去／待定」的受邀日程、本人订阅的外部日历里有钟点的日程。
// 重复日程按区间展开后再算（按服务端①的 rrule／exdates，单独改过的那几次按改后的算；订阅日历在拉取时已展开）。
// 可见度：calendarVisibility(db, 日程行) 是本卡读可见度的唯一入口——
//   'private'（看不到的日历）不计入；'busy'（只能看忙闲）和 'public' 在这里一律只出时段。
//   ②的日历实体（sora_calendars.visibility，events.calendar_id）存在时按它读；还没有时一律当 'busy'。family 日历按 'public'。
// 只有本人，或同在家庭里的家人（sharing.isMember）之间才能查。
//
// 接口（已登录，挂在 /api/sora/busy）：
//   GET /?users=2,3&date=YYYY-MM-DD&days=3     → 所选日期前后各 days 天（默认 3，最多 31）
//   GET /?users=2,3&from=YYYY-MM-DD&to=YYYY-MM-DD（to 不含，最多 62 天）
//      → {from, to, tz, people:[{user:{id, displayName}, busy:[{start, end}]}]}
//   GET /free?users=2,3&minutes=60&from&to（或 date&days）&dayStart=09:00&dayEnd=21:00&limit=5&me=1
//      → {slots:[{start, end, gapEnd}]}：大家都空、够 minutes 分钟的最近几段（从现在起，按 15 分钟取整；me=0 不算自己）
import { Hono } from 'hono';
import { AppError } from '../errors.mjs';
import { requireLogin } from '../app-base/routes-auth.mjs';
import { toMs, utcToZoned, zonedToUtc } from './cal-ics.mjs';
import { expandEvent, instanceKey } from './event-recur.mjs';
import { validTz } from './ical.mjs';

const bad = (m) => new AppError(400, 'bad_request', m);
const forbidden = (m) => new AppError(403, 'forbidden', m);
const HM = /^([01]\d|2[0-3]):[0-5]\d$|^24:00$/;
const DAY = 864e5;
const hasTable = (db, t) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t));
const hasCol = (db, t, c) => hasTable(db, t) && db.prepare(`PRAGMA table_info(${t})`).all().some((x) => x.name === c);

/**
 * 一条日程所在日历对家人的可见度：'private' | 'busy' | 'public'。
 * ②合入前（没有 sora_calendars 或日程没有 calendar_id）一律 'busy'。
 */
export function calendarVisibility(db, ev) {
  if (ev?.calendar_id != null && hasTable(db, 'sora_calendars')) {
    const c = db.prepare('SELECT * FROM sora_calendars WHERE id=?').get(ev.calendar_id);
    if (c) {
      if (c.kind === 'family') return 'public';
      return ['private', 'busy', 'public'].includes(c.visibility) ? c.visibility : 'busy';
    }
  }
  return 'busy';
}

/** 区间合并：[[s,e],...] → 排好序、不重叠。 */
export function mergeIntervals(list) {
  const xs = list.filter(([s, e]) => e > s).sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const [s, e] of xs) { const last = out.at(-1); if (last && s <= last[1]) last[1] = Math.max(last[1], e); else out.push([s, e]); }
  return out;
}

/** 一条 events 行在 [lo, hi) 里的每次发生 → [[s,e],...]。allDay 不算时全天日程返回空。
 *  重复日程按服务端①的 rrule／exdates 展开（event-recur.mjs 的 expandEvent，与 GET /events 同一套）；
 *  skip 是被单独改过的那几次（子行的 recurrence_id 键），子行自己当普通日程算。 */
export function occurrences(ev, lo, hi, { tz = 'Asia/Tokyo', allDay = false, skip = null } = {}) {
  const isAll = Boolean(ev.all_day) || String(ev.start_at).length === 10;
  if (isAll && !allDay) return [];
  if (ev.rrule && ev.recur_parent_id == null) {
    const out = [];
    for (const i of expandEvent(ev, { tz, fromMs: lo, toMs: hi, limit: 1000 })) {
      if (skip && skip.has(i.key)) continue;
      const e = i.endMs > i.ms ? i.endMs : i.ms + 30 * 60e3; // 没写结束的按 30 分钟算
      if (i.ms < hi && e > lo) out.push([i.ms, e]);
    }
    return out;
  }
  const s0 = toMs(ev.start_at, validTz(ev.tz) || tz);
  if (Number.isNaN(s0)) return [];
  let dur;
  if (isAll) { const last = ev.end_at ? toMs(String(ev.end_at).slice(0, 10), tz) : s0; dur = Math.max(DAY, last - s0 + DAY); }
  else { const e0 = ev.end_at ? toMs(ev.end_at, validTz(ev.tz) || tz) : NaN; dur = Number.isNaN(e0) || e0 <= s0 ? 30 * 60e3 : e0 - s0; }
  return s0 < hi && s0 + dur > lo ? [[s0, s0 + dur]] : [];
}

/** 一组 events 行里，每条重复日程被单独改过的那几次 → Map(主行 id → Set(键))。 */
function overrideKeys(rows, byId, tz) {
  const m = new Map();
  for (const o of rows) {
    if (o.recur_parent_id == null || !o.recurrence_id) continue;
    const master = byId(o.recur_parent_id);
    if (!master) continue;
    const k = instanceKey(o.recurrence_id, { allDay: Boolean(master.all_day) || String(master.start_at).length === 10, tz: validTz(master.tz) || tz });
    if (!m.has(master.id)) m.set(master.id, new Set());
    m.get(master.id).add(k);
  }
  return m;
}

export function createBusy({ db, sharing, users, invites = null, subscriptions = null, tz = 'Asia/Tokyo', now = () => Date.now(), extra = null }) {
  const person = (id) => { const u = users.getById(id); return u ? { id: u.id, displayName: u.displayName || u.username } : { id }; };

  function range(q = {}) {
    let lo, hi;
    if (q.date) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(q.date)) throw bad('date 要写成 YYYY-MM-DD');
      const days = q.days === undefined || q.days === '' ? 3 : Number(q.days);
      if (!Number.isInteger(days) || days < 0 || days > 31) throw bad('days 要是 0～31 的整数');
      const base = toMs(q.date, tz);
      lo = base - days * DAY; hi = base + (days + 1) * DAY;
    } else {
      if (!q.from || !q.to) throw bad('要给 date（可带 days），或 from 和 to');
      lo = toMs(q.from, tz); hi = toMs(q.to, tz);
    }
    if (Number.isNaN(lo) || Number.isNaN(hi) || hi <= lo) throw bad('日期区间不对');
    if (hi - lo > 63 * DAY) throw bad('区间最长 62 天');
    return [lo, hi];
  }
  function targets(viewer, users_) {
    const ids = String(users_ ?? '').split(',').map((x) => x.trim()).filter(Boolean).map(Number);
    if (!ids.length || ids.some((x) => !Number.isSafeInteger(x) || x <= 0)) throw bad('users 要写成账号 ID，逗号分隔');
    if (ids.length > 20) throw bad('一次最多查 20 人');
    for (const id of ids) if (id !== viewer && !(sharing.isMember(viewer) && sharing.isMember(id))) throw forbidden('只能查家庭成员的忙闲');
    return [...new Set(ids)];
  }

  /** 一个人在 [lo,hi) 的忙时段（毫秒对，已合并、已裁到区间）。viewer 是本人时也不出私密以外的差别——只出时段。 */
  function busyOf(viewer, uid, lo, hi, { allDay = false } = {}) {
    const iv = [];
    const self = viewer === uid;
    const rows = db.prepare('SELECT * FROM events WHERE owner_user_id=?').all(uid);
    const byId = (id) => rows.find((r) => r.id === id) || db.prepare('SELECT * FROM events WHERE id=?').get(id);
    const skips = overrideKeys(rows, byId, tz);
    for (const ev of rows) {
      if (!self && calendarVisibility(db, ev) === 'private') continue;
      iv.push(...occurrences(ev, lo, hi, { tz, allDay, skip: skips.get(ev.id) }));
    }
    if (invites) {
      // 受邀日程按组织者那条原行展开（含重复）；只算回了「去／待定」的
      const accepted = invites.eventsFor(uid, {}).filter((ev) => ev.my_status === 'yes' || ev.my_status === 'maybe');
      for (const a of accepted) {
        const ev = db.prepare('SELECT * FROM events WHERE id=?').get(a.id);
        if (!ev) continue;
        const kids = ev.rrule ? db.prepare('SELECT * FROM events WHERE recur_parent_id=?').all(ev.id) : [];
        iv.push(...occurrences(ev, lo, hi, { tz, allDay, skip: overrideKeys(kids, () => ev, tz).get(ev.id) }));
        for (const k of kids) iv.push(...occurrences(k, lo, hi, { tz, allDay }));
      }
    }
    // 排了钟点的要完成事项（自己的、指派给他的、他答应一起做的）也算忙（shared-items.mjs busyIntervals；产品决定 两种事项能力对齐）
    if (extra) { try { iv.push(...extra(viewer, uid, lo, hi)); } catch { /* 少算一块不挡忙闲 */ } }
    if (subscriptions) {
      for (const e of subscriptions.events(uid, { from: new Date(lo).toISOString(), to: new Date(hi).toISOString() })) {
        if (e.all_day && !allDay) continue;
        iv.push([e.start_ms, e.end_ms > e.start_ms ? e.end_ms : e.start_ms + 30 * 60e3]);
      }
    }
    return mergeIntervals(iv.map(([s, e]) => [Math.max(s, lo), Math.min(e, hi)]));
  }
  const iso = (ms) => new Date(ms).toISOString();

  const service = {
    busy(viewer, q = {}) {
      const [lo, hi] = range(q);
      const people = targets(viewer, q.users).map((uid) => ({ user: person(uid), busy: busyOf(viewer, uid, lo, hi, { allDay: q.allDay === '1' || q.allDay === true }).map(([s, e]) => ({ start: iso(s), end: iso(e) })) }));
      return { from: iso(lo), to: iso(hi), tz, people };
    },
    free(viewer, q = {}) {
      const [lo0, hi] = range(q);
      const ids = targets(viewer, q.users);
      if (q.me !== '0' && q.me !== false && !ids.includes(viewer)) ids.push(viewer);
      const minutes = q.minutes === undefined ? 60 : Number(q.minutes);
      if (!Number.isInteger(minutes) || minutes < 5 || minutes > 24 * 60) throw bad('minutes 要是 5～1440 的整数');
      const dayStart = q.dayStart || '09:00', dayEnd = q.dayEnd || '21:00';
      if (!HM.test(dayStart) || !HM.test(dayEnd) || dayStart >= dayEnd) throw bad('dayStart／dayEnd 要写成 HH:MM，且开始早于结束');
      const limit = q.limit === undefined ? 5 : Number(q.limit);
      if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw bad('limit 要是 1～50 的整数');
      const step = 15 * 60e3;
      const lo = Math.max(lo0, Math.ceil(now() / step) * step);
      const busy = mergeIntervals(ids.flatMap((uid) => busyOf(viewer, uid, lo0, hi, { allDay: q.allDay === '1' })));
      const need = minutes * 60e3;
      const slots = [];
      const z0 = utcToZoned(lo0, tz);
      for (let n = Math.floor(Date.UTC(z0.y, z0.m - 1, z0.d) / DAY); slots.length < limit; n++) {
        const t = new Date(n * DAY);
        const [y, m, d] = [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()];
        const ws = zonedToUtc(y, m, d, Number(dayStart.slice(0, 2)), Number(dayStart.slice(3)), 0, tz);
        const we = zonedToUtc(y, m, d, Number(dayEnd.slice(0, 2)), Number(dayEnd.slice(3)), 0, tz);
        if (ws >= hi) break;
        let cur = Math.max(ws, lo);
        const end = Math.min(we, hi);
        const gaps = [];
        for (const [s, e] of busy) {
          if (e <= cur || s >= end) continue;
          if (s > cur) gaps.push([cur, s]);
          cur = Math.max(cur, e);
        }
        if (cur < end) gaps.push([cur, end]);
        for (const [gs, ge] of gaps) {
          const s = Math.ceil(gs / step) * step;
          if (ge - s >= need) slots.push({ start: iso(s), end: iso(s + need), gapEnd: iso(ge) });
          if (slots.length >= limit) break;
        }
      }
      return { minutes, dayStart, dayEnd, tz, people: ids.map(person), slots };
    },
  };
  return service;
}

export function busyRoutes(host, busy) {
  const r = new Hono();
  r.use('*', requireLogin(host));
  const me = (c) => c.get('userId');
  r.get('/', (c) => c.json(busy.busy(me(c), c.req.query())));
  r.get('/free', (c) => c.json(busy.free(me(c), c.req.query())));
  return r;
}
