// 日历补齐（T-316）：在 store 的日程读写外面包一层——地点、链接、时区、重复（展开与 scope 改删）、多个提醒、
// 出发提醒、附件。store.mjs 原来的 events 函数不动，只在 createSoraStore 末尾调 installEventExt。
//
// 接口约定（详表见 kit-staging/evidence/T-316/api-a1.md）：
//   日程多出的字段：location、geo{lat,lon}、url、tz（IANA，null＝按服务器时区）、rrule、exdates、alarms[{minutes}|{at}]、
//     travel_minutes、travel_buffer、attach_links；读出另带 recurring、series_id、recurrence_id、instance_id、
//     travel{minutes,buffer,estimate,effective,leave_at}、zoned{event:{tz,start,end},user:{tz,start,end}}、attachment_count。
//   GET /events?from&to&tz=<用户时区>：重复日程按区间展开成一次一条（id＝整条的 id，instance_id 唯一）。
//   PATCH／DELETE /events/:id?scope=this|following|all&recurrence_id=<这一次原来的开始>。
//   附件：GET/POST /events/:id/attachments，GET/DELETE /events/:id/attachments/:aid。
//   路程估算：POST /events/:id/travel-estimate {from_lat, from_lon}（OSRM 公共接口；失败退回用户填的值）。
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { Readable } from 'node:stream';
import { AppError } from '../errors.mjs';
import { requireLogin } from '../app-base/routes-auth.mjs';
import { isInlineType } from '../app-base/filetype.mjs';
import { ensureEventSchema } from './event-schema.mjs';
import { validTz, msToZonedIso, zonedToMs } from './ical.mjs';
import { normalizeRRule, expandEvent, instanceKey, instanceStamp, parseInstant, truncateBefore, remainderRule, countBefore, dayNum, dayStr } from './event-recur.mjs';
import { normAlarms, alarmFires, nextFire, travelEffective, travelLead, startsBetween, GRACE_MS, DEFAULT_TRAVEL_BUFFER } from './event-alarms.mjs';
import { createEventAttachments, attachmentView, MAX_EVENT_ATTACHMENT } from './event-attach.mjs';

const iso = () => new Date().toISOString();
const bad = (m) => new AppError(400, 'bad_request', m);
const notFound = () => new AppError(404, 'not_found', '找不到这一项');
const json = (t, d) => { try { return JSON.parse(t); } catch { return d; } };
const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
const NAIVE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/;
const SCOPES = ['this', 'following', 'all'];
// 拆规则／单次改时复制整行，这些列不跟着走（别的模块加在 events 上的列照样复制，例如日历归属）。
const NO_COPY = ['id', 'created_at', 'updated_at', 'rrule', 'exdates', 'recur_parent_id', 'recurrence_id', 'travel_sent_for', 'source_ref'];
const SERIES_ONLY = ['rrule', 'exdates'];

/** 只读的辅助：DAV 生成 ics、算内容指纹时用（不经 store）。 */
export function eventExtras(db, row) {
  if (!row) return row;
  const alarms = (id) => db.prepare('SELECT minutes, at FROM sora_event_alarms WHERE event_id=? ORDER BY id').all(id).map((a) => ({ minutes: a.minutes, at: a.at }));
  const out = { ...row, alarms: alarms(row.id), attachments: db.prepare('SELECT id, filename, type FROM sora_event_attachments WHERE event_id=? ORDER BY id').all(row.id) };
  out.overrides = row.rrule ? db.prepare('SELECT * FROM events WHERE recur_parent_id=? AND owner_user_id=? ORDER BY id').all(row.id, row.owner_user_id).map((o) => ({ ...o, alarms: alarms(o.id) })) : [];
  return out;
}
/** 内容指纹里补上新字段：都为空时返回 null（老日程的指纹不变，设备不会全部重下一遍）。 */
export function eventHashExtra(r) {
  const ov = (r.overrides || []).map((o) => [o.recurrence_id, o.title, o.start_at, o.end_at, o.all_day, o.notes, o.location, o.url, o.alarms]);
  const x = [r.location || '', r.geo_lat ?? null, r.geo_lon ?? null, r.url || '', r.tz ?? null, r.rrule ?? null, r.exdates && r.exdates !== '[]' ? r.exdates : null,
    r.travel_minutes ?? null, r.travel_buffer ?? null, r.attach_links && r.attach_links !== '[]' ? r.attach_links : null,
    (r.alarms || []).length ? r.alarms : null, (r.attachments || []).length ? r.attachments.map((a) => a.id) : null, ov.length ? ov : null];
  return x.some((v) => v !== null && v !== '') ? x : null;
}

export function installEventExt(store, db, { tz = 'Asia/Tokyo', now = () => Date.now(), fetchImpl = (...a) => globalThis.fetch(...a) } = {}) {
  ensureEventSchema(db);
  const base = { list: store.listEvents, get: store.getEvent, create: store.createEvent, update: store.updateEvent, remove: store.deleteEvent };
  const rowOf = (owner, id) => { const r = db.prepare('SELECT * FROM events WHERE id=? AND owner_user_id=?').get(id, owner); if (!r) throw notFound(); return r; };
  const zoneOf = (r) => validTz(r?.tz) || tz;
  const allDayOf = (r) => Boolean(r.all_day) || isDay(r.start_at);
  const exOf = (r) => json(r.exdates, []);
  const files = { current: null };
  const attachments = createEventAttachments({ db, files: () => files.current, ownEvent: (o, id) => rowOf(o, id) });
  const overridesOf = (id) => db.prepare('SELECT * FROM events WHERE recur_parent_id=? ORDER BY start_at, id').all(id);
  const keyFor = (master, v) => instanceKey(v, { allDay: allDayOf(master), tz: zoneOf(master) });
  const keyMs = (master, key) => (allDayOf(master) ? parseInstant(key, zoneOf(master)) : Number(key));
  const findInstance = (master, key) => {
    const ms = keyMs(master, key);
    if (ms == null || Number.isNaN(ms)) return null;
    return expandEvent({ ...master, exdates: [] }, { tz, fromMs: ms - 2 * 864e5, toMs: ms + 2 * 864e5, includeExcluded: true }).find((i) => i.key === key) || null;
  };

  // ---------- 校验 ----------
  const text = (v, name, max) => { if (v === null) return ''; if (typeof v !== 'string') throw bad(`${name} 要是文字`); if (v.length > max) throw bad(`${name} 太长了`); return v.trim(); };
  const intIn = (v, name, lo, hi) => { if (v === null || v === '') return null; const n = Number(v); if (!Number.isInteger(n) || n < lo || n > hi) throw bad(`${name} 要是 ${lo} 到 ${hi} 的整数`); return n; };
  const uri = (v, name) => { const s = text(v, name, 2000); if (s && !/^[a-z][a-z0-9+.-]*:\S+$/i.test(s)) throw bad(`${name} 要是完整链接（例如 https://…）`); return s; };
  const ianaOf = (v) => { if (v === null || v === '') return null; if (typeof v !== 'string') throw bad('tz 要是时区名'); const z = validTz(v.trim()); if (!z || z !== v.trim()) throw bad('tz 要是 IANA 时区名，例如 Asia/Tokyo'); return z; };
  /** 带时区建／改时，没写偏移的时刻按那个时区解释，存成带偏移的写法。 */
  const normTimes = (b, zoneName) => {
    const z = validTz(zoneName);
    if (!z) return b;
    const out = { ...b };
    for (const k of ['start_at', 'end_at']) if (typeof out[k] === 'string' && NAIVE.test(out[k])) out[k] = msToZonedIso(parseInstant(out[k], z), z);
    return out;
  };
  /** 新字段的校验与换算（在写库之前做完，出错时什么都不写）。 */
  function extFields(b, row) {
    const f = {};
    if (b.tz !== undefined) f.tz = ianaOf(b.tz);
    const zone = validTz(f.tz !== undefined ? f.tz : row?.tz) || tz;
    const start = b.start_at !== undefined ? b.start_at : row?.start_at;
    const allDay = b.all_day !== undefined ? (b.all_day === true || b.all_day === 1 || b.all_day === '1') : row ? (b.start_at !== undefined ? isDay(start) : allDayOf(row)) : isDay(start);
    if (b.location !== undefined) f.location = text(b.location, 'location', 500);
    const geo = b.geo !== undefined ? b.geo : (b.geo_lat !== undefined || b.geo_lon !== undefined ? { lat: b.geo_lat, lon: b.geo_lon } : undefined);
    if (geo !== undefined) {
      if (geo === null || (geo.lat == null && geo.lon == null)) { f.geo_lat = null; f.geo_lon = null; }
      else {
        const lat = Number(geo.lat), lon = Number(geo.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) throw bad('geo 要是 {lat: -90～90, lon: -180～180}');
        f.geo_lat = lat; f.geo_lon = lon;
      }
    }
    if (b.url !== undefined) f.url = uri(b.url, 'url');
    if (b.rrule !== undefined) {
      if (b.rrule === null || b.rrule === '') f.rrule = null;
      else { const r = typeof b.rrule === 'string' ? normalizeRRule(b.rrule, { allDay, tz: zone }) : null; if (!r) throw bad('rrule 只支持 FREQ（DAILY／WEEKLY／MONTHLY／YEARLY）、INTERVAL、BYDAY（可带序数，如 2WE）、BYMONTHDAY、BYMONTH、BYSETPOS、COUNT、UNTIL'); f.rrule = r; }
    }
    if (b.exdates !== undefined) {
      if (b.exdates !== null && !Array.isArray(b.exdates)) throw bad('exdates 要是数组');
      const list = (b.exdates || []).map((x) => { const k = typeof x === 'string' ? instanceKey(x, { allDay, tz: zone }) : null; if (!k) throw bad('exdates 里的时间格式不对'); return allDay ? k : msToZonedIso(Number(k), zone); });
      f.exdates = JSON.stringify([...new Set(list)]);
    }
    if (b.travel_minutes !== undefined) f.travel_minutes = intIn(b.travel_minutes, 'travel_minutes', 0, 1440);
    if (b.travel_buffer !== undefined) f.travel_buffer = intIn(b.travel_buffer, 'travel_buffer', 0, 240);
    if (b.attach_links !== undefined) {
      if (b.attach_links !== null && !Array.isArray(b.attach_links)) throw bad('attach_links 要是链接数组');
      if ((b.attach_links || []).length > 20) throw bad('外部附件链接最多 20 个');
      f.attach_links = JSON.stringify((b.attach_links || []).map((u) => uri(u, 'attach_links')).filter(Boolean));
    }
    const alarms = b.alarms === undefined ? undefined : normAlarms(b.alarms ?? []);
    return { f, alarms };
  }
  const setCols = (id, f) => { const k = Object.keys(f); if (k.length) db.prepare(`UPDATE events SET ${k.map((x) => `${x}=?`).join(',')}, updated_at=? WHERE id=?`).run(...k.map((x) => f[x]), iso(), id); };
  /** 整组替换提醒；同一个触发的保留「已发过」记录，改标题等不会把刚发过的再发一遍。 */
  function setAlarms(owner, id, list, source = 'manual') {
    const old = new Map(db.prepare('SELECT * FROM sora_event_alarms WHERE event_id=?').all(id).map((a) => [a.at ?? `m${a.minutes}`, a]));
    db.prepare('DELETE FROM sora_event_alarms WHERE event_id=?').run(id);
    for (const a of list) db.prepare('INSERT INTO sora_event_alarms (owner_user_id,event_id,minutes,at,sent_for,source) VALUES (?,?,?,?,?,?)').run(owner, id, a.minutes, a.at, old.get(a.at ?? `m${a.minutes}`)?.sent_for ?? null, source);
    db.prepare('UPDATE events SET updated_at=? WHERE id=?').run(iso(), id);
  }
  const cloneRow = (fromId, over) => {
    const cols = db.prepare('PRAGMA table_info(events)').all().map((c) => c.name).filter((c) => !NO_COPY.includes(c));
    const r = db.prepare(`INSERT INTO events (${cols.join(',')}) SELECT ${cols.join(',')} FROM events WHERE id=?`).run(fromId);
    const id = Number(r.lastInsertRowid);
    setCols(id, over);
    db.prepare('INSERT INTO sora_event_alarms (owner_user_id,event_id,minutes,at,sent_for,source) SELECT owner_user_id, ?, minutes, at, sent_for, source FROM sora_event_alarms WHERE event_id=?').run(id, fromId);
    return id;
  };

  // ---------- 输出 ----------
  const zoned = (start, end, allDay, zone, userTz) => {
    if (allDay) return { event: { tz: zone, start, end }, user: { tz: userTz, start, end } };
    const conv = (v, z) => { const ms = v ? parseInstant(v, zone) : null; return ms == null ? null : msToZonedIso(ms, z); };
    return { event: { tz: zone, start: conv(start, zone), end: conv(end, zone) }, user: { tz: userTz, start: conv(start, userTz), end: conv(end, userTz) } };
  };
  const travelView = (row, start) => {
    const lead = travelLead(row);
    const ms = start && lead != null ? parseInstant(start, zoneOf(row)) : null;
    return { minutes: row.travel_minutes ?? null, buffer: row.travel_buffer ?? DEFAULT_TRAVEL_BUFFER, estimate: row.travel_estimate ?? null, effective: travelEffective(row),
      leave_at: ms != null ? new Date(ms - lead * 60000).toISOString() : null };
  };
  const alarmView = (a, row, start) => {
    const ms = start ? parseInstant(start, zoneOf(row)) : null;
    const fire = a.at ? parseInstant(a.at, zoneOf(row)) : ms != null ? ms - a.minutes * 60000 : null;
    return { id: a.id, minutes: a.minutes, at: a.at, fire_at: fire == null ? null : new Date(fire).toISOString() };
  };
  function decorate(item, row, { userTz, inst = null, master = null, alarms = [], attCount = 0 }) {
    const allDay = allDayOf(row);
    const zone = zoneOf(row.recur_parent_id != null && !row.tz && master ? master : row);
    const start = inst ? inst.start : item.start_at;
    const end = inst ? inst.end : item.end_at;
    const series = row.rrule ? row.id : row.recur_parent_id ?? null;
    const rid = inst ? inst.start : row.recurrence_id ?? null;
    const masterAllDay = master ? allDayOf(master) : allDay;
    const stamp = rid ? instanceStamp(rid, { allDay: masterAllDay, tz: zone }) : null;
    return { ...item, start_at: start, end_at: end, location: row.location || '', geo: row.geo_lat != null && row.geo_lon != null ? { lat: row.geo_lat, lon: row.geo_lon } : null,
      url: row.url || '', tz: row.tz ?? null, rrule: row.rrule ?? null, exdates: row.rrule ? exOf(row) : [], recurring: series != null, series_id: series,
      recurrence_id: series != null ? rid : null, instance_id: series != null ? `${series}:${stamp}` : String(row.id),
      travel_minutes: row.travel_minutes ?? null, travel_buffer: row.travel_buffer ?? null, travel: travelView(row, start),
      attach_links: json(row.attach_links, []), alarms: alarms.map((a) => alarmView(a, row, start)), attachment_count: attCount, zoned: zoned(start, end, allDay, zone, userTz) };
  }
  const alarmMap = (ids) => {
    const m = new Map(); if (!ids.length) return m;
    for (const a of db.prepare(`SELECT * FROM sora_event_alarms WHERE event_id IN (${ids.map(() => '?').join(',')}) ORDER BY id`).all(...ids)) { if (!m.has(a.event_id)) m.set(a.event_id, []); m.get(a.event_id).push(a); }
    return m;
  };
  const attCountMap = (ids) => new Map(ids.length ? db.prepare(`SELECT event_id, count(*) n FROM sora_event_attachments WHERE event_id IN (${ids.map(() => '?').join(',')}) GROUP BY event_id`).all(...ids).map((r) => [r.event_id, r.n]) : []);

  // ---------- 读 ----------
  function listEvents(owner, q = {}) {
    const items = base.list(owner, q);
    const userTz = validTz(q.tz) || tz;
    const lo = q.from ? store.localDay(q.from) : null; const hi = q.to ? store.localDay(q.to) : null;
    const dayMs = (d) => zonedToMs(+d.slice(0, 4), +d.slice(5, 7), +d.slice(8, 10), 0, 0, 0, tz);
    const fromMs = lo ? dayMs(lo) : -Infinity;
    const toMs = hi ? dayMs(hi) : now() + 400 * 864e5;
    const ids = items.filter((x) => typeof x.id === 'number' && x.kind !== 'task').map((x) => x.id);
    const masters = db.prepare('SELECT * FROM events WHERE owner_user_id=? AND rrule IS NOT NULL AND recur_parent_id IS NULL').all(owner);
    const allIds = [...ids, ...masters.map((m) => m.id)];
    const rows = new Map(ids.length ? db.prepare(`SELECT * FROM events WHERE id IN (${ids.map(() => '?').join(',')})`).all(...ids).map((r) => [r.id, r]) : []);
    const am = alarmMap(allIds); const ac = attCountMap(allIds);
    const masterById = new Map(masters.map((m) => [m.id, m]));
    const out = [];
    for (const it of items) {
      const row = typeof it.id === 'number' && it.kind !== 'task' ? rows.get(it.id) : null;
      if (!row) { out.push(it); continue; }
      if (row.rrule && row.recur_parent_id == null) continue; // 整条重复：下面按区间展开
      const master = row.recur_parent_id != null ? masterById.get(row.recur_parent_id) || db.prepare('SELECT * FROM events WHERE id=?').get(row.recur_parent_id) : null;
      out.push(decorate(it, row, { userTz, master, alarms: am.get(row.id) || [], attCount: ac.get(row.id) || 0 }));
    }
    for (const m of masters) {
      const skip = new Set(overridesOf(m.id).map((o) => keyFor(m, o.recurrence_id)));
      const shape = base.get(owner, m.id);
      for (const inst of expandEvent({ ...m, exdates: exOf(m) }, { tz, fromMs, toMs, limit: 1000 })) {
        if (skip.has(inst.key)) continue;
        out.push(decorate(shape, m, { userTz, inst, master: m, alarms: am.get(m.id) || [], attCount: ac.get(m.id) || 0 }));
      }
    }
    const t = (x) => parseInstant(String(x.start_at), tz) ?? 0;
    return out.sort((a, b) => t(a) - t(b) || String(a.start_at).localeCompare(String(b.start_at)));
  }
  function getEvent(owner, id, q = {}) {
    const row = rowOf(owner, id);
    const master = row.recur_parent_id != null ? db.prepare('SELECT * FROM events WHERE id=?').get(row.recur_parent_id) : null;
    const alarms = db.prepare('SELECT * FROM sora_event_alarms WHERE event_id=? ORDER BY id').all(id);
    const out = decorate(base.get(owner, id), row, { userTz: validTz(q.tz) || tz, master, alarms, attCount: 0 });
    const n = now();
    out.alarms = alarms.map((a) => ({ ...alarmView(a, row, row.start_at), next_fire_at: nextFire({ ...row, exdates: exOf(row) }, a, { tz, now: n }) }));
    out.attachments = attachments.list(owner, id);
    out.attachment_count = out.attachments.length;
    out.overrides = row.rrule ? overridesOf(id).map((o) => ({ id: o.id, recurrence_id: o.recurrence_id, start_at: o.start_at, end_at: o.end_at, title: o.title })) : [];
    return out;
  }

  // ---------- 写 ----------
  function createEvent(owner, b = {}, q = {}) {
    const b2 = normTimes(b, b.tz);
    const { f, alarms } = extFields(b2, null);
    const ev = base.create(owner, b2);
    setCols(ev.id, f);
    if (alarms) setAlarms(owner, ev.id, alarms, b2.source === 'caldav' ? 'caldav' : 'manual');
    return getEvent(owner, ev.id, q);
  }
  function plainUpdate(owner, id, b, q = {}) {
    const row = rowOf(owner, id);
    const b2 = normTimes(row.recur_parent_id != null ? Object.fromEntries(Object.entries(b).filter(([k]) => !SERIES_ONLY.includes(k))) : b, b.tz !== undefined ? b.tz : row.tz);
    const { f, alarms } = extFields(b2, row);
    base.update(owner, id, b2);
    setCols(id, f);
    if (alarms) setAlarms(owner, id, alarms);
    return getEvent(owner, id, q);
  }
  const scopeOf = (q, b) => { const s = q.scope ?? b.scope; if (s == null || s === '') return null; if (!SCOPES.includes(s)) throw bad('scope 只能是 this、following、all'); return s; };
  const ridOf = (q, b) => { const v = q.recurrence_id ?? b.recurrence_id; return v == null || v === '' ? null : String(v); };
  const body = (b) => { const o = { ...b }; delete o.scope; delete o.recurrence_id; return o; };

  function updateEvent(owner, id, b = {}, q = {}) {
    let row = rowOf(owner, id);
    const scope = scopeOf(q, b); let rid = ridOf(q, b); const data = body(b);
    if (row.recur_parent_id != null) {
      const master = db.prepare('SELECT * FROM events WHERE id=? AND owner_user_id=?').get(row.recur_parent_id, owner);
      if (!master || !scope || scope === 'this') return plainUpdate(owner, row.id, data, q);
      rid = row.recurrence_id; row = master;
    }
    if (!row.rrule || (!scope && rid == null)) return plainUpdate(owner, row.id, data, q);
    const key = keyFor(row, rid ?? row.start_at);
    if (!key) throw bad('recurrence_id 的格式不对');
    if (scope === 'this' || (!scope && rid != null)) return thisOnly(owner, row, key, data, q);
    if (scope === 'following') return following(owner, row, key, data, q);
    return allWithShift(owner, row, key, data, q);
  }
  function overrideAt(owner, master, key) { return overridesOf(master.id).find((o) => o.owner_user_id === owner && keyFor(master, o.recurrence_id) === key) || null; }
  function thisOnly(owner, master, key, data, q) {
    const ex = overrideAt(owner, master, key);
    if (ex) return plainUpdate(owner, ex.id, data, q);
    const inst = findInstance(master, key);
    if (!inst) throw bad('这一次不在这条重复里');
    const id = cloneRow(master.id, { start_at: inst.start, end_at: inst.end, recur_parent_id: master.id, recurrence_id: inst.start, rrule: null, exdates: '[]', source_ref: null });
    attachments.copy(owner, master.id, id);
    return plainUpdate(owner, id, data, q);
  }
  /** 这次及以后：原规则截到这次之前，从这次起另成一条（例外日、单次改过的实例按时间分给两边）。 */
  function following(owner, master, key, data, q) {
    if (countBefore({ ...master, exdates: [] }, key, { tz }) === 0) return allWithShift(owner, master, key, data, q);
    const inst = findInstance(master, key);
    if (!inst) throw bad('这一次不在这条重复里');
    const split = keyMs(master, key);
    const ms = (v) => keyMs(master, keyFor(master, v));
    const ex = exOf(master);
    const rest = remainderRule(master, key, { tz });
    const id = cloneRow(master.id, { start_at: inst.start, end_at: inst.end, rrule: rest, exdates: JSON.stringify(ex.filter((x) => ms(x) >= split)), source_ref: null, travel_sent_for: master.travel_sent_for });
    setCols(master.id, { rrule: truncateBefore(master, key, { tz }), exdates: JSON.stringify(ex.filter((x) => ms(x) < split)) });
    for (const o of overridesOf(master.id)) if (ms(o.recurrence_id) >= split) db.prepare('UPDATE events SET recur_parent_id=? WHERE id=?').run(id, o.id);
    attachments.copy(owner, master.id, id);
    return plainUpdate(owner, id, data, q);
  }
  /** 整条：如果是从某一次改的时间，按这一次挪了多少把整条一起挪（例外日、单次实例的原时刻跟着挪）。 */
  function allWithShift(owner, master, key, data, q) {
    const d = { ...data };
    const inst = key ? findInstance(master, key) : null;
    if (inst && d.start_at !== undefined && d.all_day === undefined && isDay(d.start_at) === allDayOf(master)) {
      const zone = zoneOf(master);
      let shift;
      if (allDayOf(master)) {
        const dd = dayNum(...d.start_at.split('-').map(Number)) - dayNum(...inst.start.split('-').map(Number));
        shift = (v) => (v ? dayStr(dayNum(...String(v).slice(0, 10).split('-').map(Number)) + dd) : v);
        const len = d.end_at !== undefined && d.end_at ? dayNum(...d.end_at.split('-').map(Number)) - dayNum(...d.start_at.split('-').map(Number)) : null;
        d.start_at = shift(master.start_at);
        d.end_at = len != null ? dayStr(dayNum(...d.start_at.split('-').map(Number)) + len) : shift(master.end_at);
      } else {
        const dz = validTz(d.tz) || zone;
        const delta = parseInstant(d.start_at, dz) - inst.ms;
        shift = (v) => (v ? msToZonedIso(parseInstant(v, zone) + delta, zone) : v);
        const len = d.end_at ? parseInstant(d.end_at, dz) - parseInstant(d.start_at, dz) : null;
        d.start_at = shift(master.start_at);
        d.end_at = len != null ? msToZonedIso(parseInstant(d.start_at, zone) + len, zone) : shift(master.end_at);
      }
      if (shift && d.exdates === undefined) setCols(master.id, { exdates: JSON.stringify(exOf(master).map(shift)) });
      for (const o of overridesOf(master.id)) db.prepare('UPDATE events SET recurrence_id=? WHERE id=?').run(shift(o.recurrence_id), o.id);
    }
    return plainUpdate(owner, master.id, d, q);
  }

  function removeRow(owner, id) {
    db.prepare('DELETE FROM sora_event_alarms WHERE event_id=?').run(id);
    attachments.removeAll(owner, id);
    base.remove(owner, id);
  }
  function removeSeries(owner, master) { for (const o of overridesOf(master.id)) removeRow(owner, o.id); removeRow(owner, master.id); }
  function addExdate(master, key) {
    const inst = findInstance(master, key);
    const v = inst ? inst.start : (allDayOf(master) ? key : msToZonedIso(Number(key), zoneOf(master)));
    const list = exOf(master).filter((x) => keyFor(master, x) !== key);
    setCols(master.id, { exdates: JSON.stringify([...list, v]) });
  }
  function deleteEvent(owner, id, q = {}) {
    let row = rowOf(owner, id);
    const scope = scopeOf(q, {}); let rid = ridOf(q, {});
    if (row.recur_parent_id != null) {
      const master = db.prepare('SELECT * FROM events WHERE id=? AND owner_user_id=?').get(row.recur_parent_id, owner);
      if (!master) { removeRow(owner, row.id); return { ok: true }; }
      if (!scope || scope === 'this') { addExdate(master, keyFor(master, row.recurrence_id)); removeRow(owner, row.id); return { ok: true, scope: 'this' }; }
      rid = row.recurrence_id; row = master;
    }
    if (!row.rrule || scope === 'all' || (!scope && rid == null)) { removeSeries(owner, row); return { ok: true, scope: 'all' }; }
    const key = keyFor(row, rid ?? row.start_at);
    if (!key) throw bad('recurrence_id 的格式不对');
    if (!scope || scope === 'this') {
      addExdate(row, key);
      const ov = overrideAt(owner, row, key); if (ov) removeRow(owner, ov.id);
      return { ok: true, scope: 'this' };
    }
    const rule = truncateBefore({ ...row, exdates: [] }, key, { tz });
    if (!rule) { removeSeries(owner, row); return { ok: true, scope: 'all' }; }
    const split = keyMs(row, key);
    const ms = (v) => keyMs(row, keyFor(row, v));
    setCols(row.id, { rrule: rule, exdates: JSON.stringify(exOf(row).filter((x) => ms(x) < split)) });
    for (const o of overridesOf(row.id)) if (ms(o.recurrence_id) >= split) removeRow(owner, o.id);
    return { ok: true, scope: 'following' };
  }

  /** CalDAV 交来的「单次改过的实例」整组对齐：有的建／改，交来的里没有的删掉。 */
  function syncOverrides(owner, masterId, list = []) {
    const master = rowOf(owner, masterId);
    const existing = overridesOf(masterId);
    const keep = new Set();
    for (const ov of list) {
      const key = keyFor(master, ov.recurrence_id);
      if (!key) continue;
      const fields = { title: ov.title, start_at: ov.start_at, end_at: ov.end_at, all_day: ov.all_day, notes: ov.notes, location: ov.location || '', url: ov.url || '', geo: ov.geo || null, alarms: ov.alarms || [], ...(ov.tz ? { tz: ov.tz } : {}) };
      let ex = existing.find((o) => keyFor(master, o.recurrence_id) === key);
      if (!ex) {
        const id = cloneRow(master.id, { start_at: ov.start_at, end_at: ov.end_at, recur_parent_id: master.id, recurrence_id: ov.recurrence_id, rrule: null, exdates: '[]', source_ref: null });
        ex = { id };
      }
      plainUpdate(owner, ex.id, fields);
      keep.add(ex.id);
    }
    for (const o of existing) if (!keep.has(o.id)) removeRow(owner, o.id);
  }

  // ---------- 到点提醒与出发提醒 ----------
  const when = (ms, zone) => new Intl.DateTimeFormat('zh-CN', { timeZone: zone, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ms);
  async function tick(ms = now(), notify) {
    const sent = [];
    const cache = new Map();
    const evOf = (id) => { if (!cache.has(id)) { const r = db.prepare('SELECT * FROM events WHERE id=?').get(id); cache.set(id, r ? { row: { ...r, exdates: exOf(r) }, skip: r.rrule ? new Set(overridesOf(id).map((o) => keyFor(r, o.recurrence_id))) : new Set() } : null); } return cache.get(id); };
    const fire = async (owner, payload, meta) => {
      try { sent.push({ userId: owner, ...meta, ...((notify && await notify(owner, payload)) || {}) }); }
      catch (e) { sent.push({ userId: owner, ...meta, error: e.message }); }
    };
    for (const a of db.prepare('SELECT * FROM sora_event_alarms ORDER BY id').all()) {
      const e = evOf(a.event_id); if (!e) continue;
      const { row, skip } = e;
      const fires = alarmFires(row, a, { tz, fromMs: ms - GRACE_MS, toMs: ms, skipKeys: skip });
      const last = fires.at(-1);
      if (!last || (a.sent_for && Date.parse(a.sent_for) >= last.fire)) continue;
      db.prepare('UPDATE sora_event_alarms SET sent_for=? WHERE id=?').run(new Date(last.fire).toISOString(), a.id); // 先记再发，不重复
      const zone = zoneOf(row);
      const startMs = last.start ? last.start.ms : parseInstant(row.start_at, zone);
      const body = [allDayOf(row) ? (last.start ? last.start.start : row.start_at) : when(startMs, zone), row.location].filter(Boolean).join(' · ');
      await fire(row.owner_user_id, { kind: 'sora.event.reminder', title: `提醒：${row.title}`, body, url: `/#calendar?event=${row.recur_parent_id ?? row.id}`, tag: `sora-event-${row.id}-${a.id}`, ts: ms },
        { eventId: row.id, alarmId: a.id, fireAt: new Date(last.fire).toISOString() });
    }
    for (const r of db.prepare("SELECT * FROM events WHERE location<>'' AND (travel_minutes IS NOT NULL OR travel_estimate IS NOT NULL)").all()) {
      const lead = travelLead(r); if (lead == null) continue;
      const e = evOf(r.id); const { row, skip } = e;
      if (allDayOf(row)) continue;
      const starts = startsBetween(row, { tz, fromMs: ms - GRACE_MS + lead * 60000, toMs: ms + lead * 60000, skipKeys: skip });
      const last = starts.at(-1); if (!last) continue;
      const leave = last.ms - lead * 60000;
      if (r.travel_sent_for && Date.parse(r.travel_sent_for) >= leave) continue;
      db.prepare('UPDATE events SET travel_sent_for=? WHERE id=?').run(new Date(leave).toISOString(), r.id);
      const zone = zoneOf(row);
      await fire(r.owner_user_id, { kind: 'sora.event.leave', title: `该出发了：${r.title}`, body: `路程约 ${travelEffective(r)} 分钟，${when(last.ms, zone)} 开始 · ${r.location}`, url: `/#calendar?event=${r.recur_parent_id ?? r.id}`, tag: `sora-leave-${r.id}`, ts: ms },
        { eventId: r.id, leaveAt: new Date(leave).toISOString(), kind: 'leave' });
    }
    return sent;
  }

  // ---------- 路程估算（免费：OSRM 公共接口；地点没有经纬度时先用 OpenStreetMap Nominatim 查） ----------
  async function travelEstimate(owner, id, b = {}) {
    const row = rowOf(owner, id);
    const fallback = (error) => ({ ok: false, estimate: row.travel_estimate ?? null, travel_minutes: row.travel_minutes ?? null, effective: row.travel_minutes ?? null, error });
    const lat = Number(b.from_lat), lon = Number(b.from_lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) throw bad('要给出发地 from_lat、from_lon');
    let dest = row.geo_lat != null ? { lat: row.geo_lat, lon: row.geo_lon } : null;
    const get = async (url) => { const r = await fetchImpl(url, { headers: { 'user-agent': 'Sora-calendar/1.0 (family self-hosted)', accept: 'application/json' }, signal: AbortSignal.timeout(8000) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); };
    try {
      if (!dest) {
        if (!row.location) return fallback('这个日程没有地点');
        const g = await get(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(row.location)}`);
        if (!Array.isArray(g) || !g[0]) return fallback('查不到这个地点的位置');
        dest = { lat: Number(g[0].lat), lon: Number(g[0].lon) };
      }
      const j = await get(`https://router.project-osrm.org/route/v1/driving/${lon},${lat};${dest.lon},${dest.lat}?overview=false`);
      const sec = j?.routes?.[0]?.duration;
      if (j?.code !== 'Ok' || !Number.isFinite(sec)) return fallback(`估算失败：${j?.code || '没有路线'}`);
      const minutes = Math.max(1, Math.ceil(sec / 60));
      db.prepare('UPDATE events SET travel_estimate=?, updated_at=? WHERE id=?').run(minutes, iso(), id);
      return { ok: true, estimate: minutes, travel_minutes: row.travel_minutes ?? null, effective: row.travel_minutes ?? minutes, dest, source: 'osrm' };
    } catch (e) { return fallback(`估算失败：${e.message}`); }
  }

  Object.assign(store, { listEvents, getEvent, createEvent, updateEvent, deleteEvent });
  const ext = { attachments, tick, travelEstimate, syncOverrides, setFiles: (f) => { files.current = f || null; }, files: () => files.current };
  store.eventExt = ext;
  return ext;
}

// ---------- 路由（挂在 /api/sora 下） ----------
const PATHS = ['/events/:id/attachments', '/events/:id/attachments/*', '/events/:id/travel-estimate'];
export function eventExtRoutes(host, store) {
  const ext = store.eventExt;
  const r = new Hono();
  const login = requireLogin(host);
  for (const p of PATHS) r.use(p, login);
  const me = (c) => c.get('userId');
  const id = (c, k = 'id') => { const v = Number(c.req.param(k)); if (!Number.isSafeInteger(v) || v <= 0) throw notFound(); return v; };
  const upload = bodyLimit({ maxSize: MAX_EVENT_ATTACHMENT + 64 * 1024, onError: (c) => c.json({ error: { code: 'too_large', message: '附件太大了（最多 30MB）' } }, 413) });
  r.get('/events/:id/attachments', (c) => c.json({ items: ext.attachments.list(me(c), id(c)) }));
  r.post('/events/:id/attachments', upload, async (c) => {
    const ct = c.req.header('content-type') || '';
    const form = ct.toLowerCase().startsWith('multipart/form-data') ? await c.req.formData().catch(() => null) : null;
    const item = form?.get('file');
    const bytes = item && typeof item.arrayBuffer === 'function' ? Buffer.from(await item.arrayBuffer()) : Buffer.from(await c.req.arrayBuffer());
    const filename = item?.name || decodeURIComponent(c.req.header('x-filename') || '') || 'file.bin';
    return c.json(ext.attachments.add(me(c), id(c), { bytes, filename, claimed: item?.type || ct.split(';', 1)[0], template: host.store?.instance?.storage?.().filepathTemplate }), 201);
  });
  r.get('/events/:id/attachments/:aid', (c) => {
    const row = ext.attachments.get(me(c), id(c), id(c, 'aid'));
    const f = ext.files();
    const a = f?.get(row.attachment_uid);
    const file = a && f.open(a);
    if (!file) throw new AppError(404, 'not_found', '附件文件不在了');
    const headers = { 'content-type': a.type || 'application/octet-stream', 'content-length': String(file.size), 'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store', 'content-security-policy': "default-src 'none'" };
    if (!isInlineType(a.type)) headers['content-disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(a.filename)}`;
    const data = file.size ? file.read(0, file.size - 1) : null;
    return new Response(data && Buffer.isBuffer(data) ? data : data ? Readable.toWeb(data) : null, { status: 200, headers });
  });
  r.delete('/events/:id/attachments/:aid', (c) => c.json(ext.attachments.remove(me(c), id(c), id(c, 'aid'))));
  r.post('/events/:id/travel-estimate', async (c) => c.json(await ext.travelEstimate(me(c), id(c), await c.req.json().catch(() => ({})) || {})));
  return r;
}
export { attachmentView };
