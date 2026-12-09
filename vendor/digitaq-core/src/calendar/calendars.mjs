// 日历实体（11-30）：名字、颜色、排序；个人日历对家人的可见度三档；家族共享日历；显示勾选存服务端。
//
// 表：sora_calendars（每个日历一行）、sora_calendar_prefs（每人对每个日历的「不显示」勾选）、
//     sora_calendar_alias（并入另一个日历后，旧的导入名仍落到新日历）；events 加 calendar_id。
// events.calendar 文本列保留：它是 Google 导入、旧数据写进来的名字，对上 sora_calendars.source_key；
// 真正的归属以 calendar_id 为准。导入等直接写库、没带 calendar_id 的行，由 backfill 按名字补上（缺日历就建）。
// 一个日历里的日程一律归日历主人（family 日历里家人建的日程也归建日历的人），这样同步、权限都只看主人。
//
// 可见度（个人日历对家人）：busy＝只显示有安排（家人看到同一时段的色块，没有标题与详情，默认）、
//   public＝完全公开（只读）、private＝不公开（家人的列表里也不出现）。
// 家族共享日历（kind=family）：家庭成员都看得到、都能改其中的日程，也能改名换色；只有主人能删日历。
//
// 接口（已登录，挂在 /api/sora 下）：
//   GET    /calendars                       → {mine, family, people:[{user, calendars}], isMember, colors}
//   POST   /calendars {name, color?, kind?, visibility?}
//   PATCH  /calendars/:id {name?, color?, order?, visibility?, kind?}
//   DELETE /calendars/:id?events=move&to=ID | ?events=delete
//   PUT    /calendars/:id/hidden {hidden}
//   GET    /calendars/feed?from&to          → 家人日历里我能看到的日程（busy 档只给时段）
//   POST   /calendars/:id/events            → 在我能改的日历里建日程（归日历主人）
//   PATCH  /calendars/events/:id            → 改我能改的日程；calendar_id 换到别人的家族日历时改归属
//   DELETE /calendars/events/:id
import { Hono } from 'hono';
import { AppError } from '../errors.mjs';
import { requireLogin } from '../app-base/routes-auth.mjs';
import { writeTx } from '../db.mjs';

// 默认色板：与项目颜色同一套（前端 SOCOL：--accent 蓝、等你橙、完成绿、方案紫，再加 Apple 系统的粉、青、棕、灰）。
export const CAL_COLORS = Object.freeze(['#0a84ff', '#ff9500', '#30a46c', '#5e5ce6', '#ff375f', '#64d2ff', '#ac8e68', '#8e8e93']);
export const DEFAULT_NAME = '日程';
export const KINDS = Object.freeze(['personal', 'family']);
export const VISIBILITY = Object.freeze(['busy', 'public', 'private']);

const now = () => new Date().toISOString();
const bad = (m) => new AppError(400, 'bad_request', m);
const notFound = () => new AppError(404, 'not_found', '找不到这个日历');
const forbidden = (m = '没有权限') => new AppError(403, 'forbidden', m);

const TABLES = [
  `CREATE TABLE IF NOT EXISTS sora_calendars (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_user_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#0a84ff',
    sort_order INTEGER NOT NULL DEFAULT 0,
    kind TEXT NOT NULL DEFAULT 'personal' CHECK (kind IN ('personal','family')),
    visibility TEXT NOT NULL DEFAULT 'busy' CHECK (visibility IN ('busy','public','private')),
    is_default INTEGER NOT NULL DEFAULT 0,
    source_key TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`,
  'CREATE UNIQUE INDEX IF NOT EXISTS sora_calendars_src ON sora_calendars(owner_user_id, source_key) WHERE source_key IS NOT NULL',
  'CREATE INDEX IF NOT EXISTS sora_calendars_owner ON sora_calendars(owner_user_id, sort_order)',
  `CREATE TABLE IF NOT EXISTS sora_calendar_prefs (
    user_id INTEGER NOT NULL,
    calendar_id INTEGER NOT NULL,
    hidden INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, calendar_id)
  )`,
  `CREATE TABLE IF NOT EXISTS sora_calendar_alias (
    owner_user_id INTEGER NOT NULL,
    source_key TEXT NOT NULL,
    calendar_id INTEGER NOT NULL,
    PRIMARY KEY (owner_user_id, source_key)
  )`,
];
const hasCol = (db, t, c) => db.prepare(`PRAGMA table_info(${t})`).all().some((x) => x.name === c);
const hasTable = (db, t) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t));

/** 建表、给 events 补 calendar_id 列。可重复调用。 */
export function ensureCalendarSchema(db) {
  for (const s of TABLES) db.exec(s);
  if (hasTable(db, 'events') && !hasCol(db, 'events', 'calendar_id')) {
    db.exec('ALTER TABLE events ADD COLUMN calendar_id INTEGER');
    db.exec('CREATE INDEX IF NOT EXISTS events_calendar ON events(calendar_id)');
  }
}

const nextColor = (db, owner) => {
  const used = db.prepare('SELECT color FROM sora_calendars WHERE owner_user_id=?').all(owner).map((r) => r.color);
  return CAL_COLORS.find((c) => !used.includes(c)) || CAL_COLORS[used.length % CAL_COLORS.length];
};
const nextOrder = (db, owner) => (db.prepare('SELECT MAX(sort_order) m FROM sora_calendars WHERE owner_user_id=?').get(owner)?.m ?? -1) + 1;

/** 这个人的默认日历（「日程」）；没有就建。 */
export function defaultCalendar(db, owner) {
  let c = db.prepare('SELECT * FROM sora_calendars WHERE owner_user_id=? AND is_default=1 ORDER BY id LIMIT 1').get(owner);
  if (c) return c;
  // 旧库里可能已经有一个名叫「日程」的（迁移时空名并进来的），直接把它当默认。
  c = db.prepare("SELECT * FROM sora_calendars WHERE owner_user_id=? AND kind='personal' AND (source_key='' OR name=?) ORDER BY id LIMIT 1").get(owner, DEFAULT_NAME);
  if (c) { db.prepare('UPDATE sora_calendars SET is_default=1 WHERE id=?').run(c.id); return { ...c, is_default: 1 }; }
  const taken = db.prepare("SELECT 1 FROM sora_calendars WHERE owner_user_id=? AND source_key=''").get(owner);
  const r = db.prepare('INSERT INTO sora_calendars (owner_user_id,name,color,sort_order,is_default,source_key) VALUES (?,?,?,?,1,?)')
    .run(owner, DEFAULT_NAME, CAL_COLORS[0], -1, taken ? null : '');
  return db.prepare('SELECT * FROM sora_calendars WHERE id=?').get(Number(r.lastInsertRowid));
}

/** 按旧的文字名找日历（导入名、别名、同名），找不到就建一个。'' 是默认日历。 */
export function calendarByKey(db, owner, key) {
  const k = String(key ?? '').trim();
  if (!k) return defaultCalendar(db, owner);
  let c = db.prepare('SELECT * FROM sora_calendars WHERE owner_user_id=? AND source_key=?').get(owner, k);
  if (c) return c;
  const alias = db.prepare('SELECT calendar_id FROM sora_calendar_alias WHERE owner_user_id=? AND source_key=?').get(owner, k);
  if (alias) { c = db.prepare('SELECT * FROM sora_calendars WHERE id=? AND owner_user_id=?').get(alias.calendar_id, owner); if (c) return c; }
  c = db.prepare('SELECT * FROM sora_calendars WHERE owner_user_id=? AND name=? ORDER BY id LIMIT 1').get(owner, k);
  if (c) return c;
  const r = db.prepare('INSERT INTO sora_calendars (owner_user_id,name,color,sort_order,source_key) VALUES (?,?,?,?,?)')
    .run(owner, k.slice(0, 120), nextColor(db, owner), nextOrder(db, owner), k);
  return db.prepare('SELECT * FROM sora_calendars WHERE id=?').get(Number(r.lastInsertRowid));
}

/** 没有 calendar_id 的日程按文字名对到已有的日历（导入名、别名）；对不上的留空，不替他建日历——
 *  按名字建日历是快速导入向导里的事（产品决定：用户数据的重组只在向导里发生）。空名的（Sora 里建的）进默认日历。可重复调用。 */
export function backfillCalendars(db, owner) {
  if (!hasTable(db, 'events') || !hasCol(db, 'events', 'calendar_id')) return 0;
  const rows = owner == null
    ? db.prepare('SELECT DISTINCT owner_user_id o, calendar k FROM events WHERE calendar_id IS NULL').all()
    : db.prepare('SELECT DISTINCT owner_user_id o, calendar k FROM events WHERE calendar_id IS NULL AND owner_user_id=?').all(owner);
  let n = 0;
  const upd = db.prepare('UPDATE events SET calendar_id=? WHERE owner_user_id=? AND calendar=? AND calendar_id IS NULL');
  for (const { o, k } of rows) {
    const key = String(k ?? '').trim();
    let c = null;
    if (!key) { const d = db.prepare('SELECT id FROM sora_calendars WHERE owner_user_id=? AND is_default=1 ORDER BY id LIMIT 1').get(o); c = d || null; }
    else c = db.prepare('SELECT id FROM sora_calendars WHERE owner_user_id=? AND source_key=?').get(o, key)
      || db.prepare('SELECT calendar_id id FROM sora_calendar_alias WHERE owner_user_id=? AND source_key=?').get(o, key);
    if (c) n += Number(upd.run(c.id, o, k).changes);
  }
  return n;
}

export const CALENDAR_MIGRATION = Object.freeze({
  version: 1050,
  tables: ['sora_calendars', 'sora_calendar_prefs', 'sora_calendar_alias'],
  // 只建表加列（产品决定）：以前这里按文字名替每个人建日历、改日程归属，改成在快速导入向导里由他定。
  run: (db) => ensureCalendarSchema(db),
  statements: [],
  verify: (db) => hasTable(db, 'sora_calendars') && hasTable(db, 'sora_calendar_prefs') && hasTable(db, 'sora_calendar_alias') && (!hasTable(db, 'events') || hasCol(db, 'events', 'calendar_id')),
});

/** 日历里有 Google 导入的日程：设备上只读，删除只能并入另一个日历（否则下次导入又回来）。 */
const googleIds = (db, owner) => new Set(db.prepare("SELECT DISTINCT calendar_id c FROM events WHERE owner_user_id=? AND source='google' AND calendar_id IS NOT NULL").all(owner).map((r) => r.c));

export function createCalendars({ db, store, sharing, users }) {
  ensureCalendarSchema(db);
  const row = (id) => db.prepare('SELECT * FROM sora_calendars WHERE id=?').get(id);
  const isMember = (uid) => (sharing ? sharing.isMember(uid) : false);
  const userInfo = (id) => { const u = users?.getById?.(id); return u ? { id: u.id, username: u.username, displayName: u.displayName } : { id }; };
  const hiddenSet = (viewer) => new Set(db.prepare('SELECT calendar_id FROM sora_calendar_prefs WHERE user_id=? AND hidden=1').all(viewer).map((r) => r.calendar_id));

  /** viewer 对这个日历的权限：owner | edit（家族日历）| read（公开）| busy（只看有安排）| null。 */
  function accessOf(viewer, c) {
    if (!c) return null;
    if (c.owner_user_id === viewer) return 'owner';
    if (!isMember(viewer) || !isMember(c.owner_user_id)) return null;
    if (c.kind === 'family') return 'edit';
    // 共享给指定家人的列表（shared-items.mjs 的 sora_calendar_members）：可编辑／只读
    const m = service.memberAccess?.(viewer, c);
    if (m) return m;
    if (c.visibility === 'public') return 'read';
    if (c.visibility === 'busy') return 'busy';
    return null;
  }
  const present = (viewer, c, hidden, ro) => ({
    id: c.id, name: c.name, color: c.color, order: c.sort_order, kind: c.kind, visibility: c.visibility, is_default: c.is_default ? 1 : 0,
    owner: userInfo(c.owner_user_id), access: accessOf(viewer, c), hidden: hidden.has(c.id), readonly: Boolean(ro?.has(c.id)),
    // 日程条数只给能改的人（删日历时问「这 N 个日程怎么办」用）；只看有安排的家人不给。
    // 列表＝日历（11-30）：条数含这个列表里的任务（要完成的事项）。
    ...(['owner', 'edit'].includes(accessOf(viewer, c)) ? (() => { const ev = db.prepare('SELECT COUNT(*) n FROM events WHERE calendar_id=?').get(c.id).n; const tk = tasksIn(c.id); return { count: ev + tk, event_count: ev, task_count: tk }; })() : {}),
    archived: c.archived ? 1 : 0, readonly_display: c.readonly ? 1 : 0,
    member_count: service.memberCount?.(c.id) ?? 0, // 共享给了几位指定的家人（shared-items.mjs）
  });
  const tasksIn = (id) => (hasCol(db, 'tasks', 'calendar_id') ? db.prepare('SELECT COUNT(*) n FROM tasks WHERE calendar_id=?').get(id).n : 0);
  const mustSee = (viewer, id) => { const c = row(id); const a = accessOf(viewer, c); if (!a) throw notFound(); return { c, a }; };
  const color = (v) => {
    if (v === undefined) return undefined;
    if (typeof v !== 'string' || !/^#[0-9a-f]{6}$/i.test(v.trim())) throw bad('颜色要写成 #rrggbb');
    return v.trim().toLowerCase();
  };
  const name = (v, required) => {
    if (v === undefined) { if (required) throw bad('日历要有名字'); return undefined; }
    if (typeof v !== 'string' || !v.trim()) throw bad('日历要有名字');
    if (v.trim().length > 60) throw bad('名字太长了');
    return v.trim();
  };
  const oneOf = (v, list, label) => { if (v === undefined) return undefined; if (!list.includes(v)) throw bad(`${label} 只能是 ${list.join('、')}`); return v; };

  // 日程的权限跟着日历走（日历没对上的老行按主人算）。
  const eventRow = (id) => db.prepare('SELECT * FROM events WHERE id=?').get(id);
  function eventAccess(viewer, e) {
    if (!e) return null;
    if (e.owner_user_id === viewer) return 'owner';
    const c = e.calendar_id != null ? row(e.calendar_id) : null;
    return c && c.owner_user_id === e.owner_user_id ? accessOf(viewer, c) : null;
  }
  const canEdit = (a) => a === 'owner' || a === 'edit';
  const hasTaskCal = () => db.prepare('PRAGMA table_info(tasks)').all().some((x) => x.name === 'calendar_id');
  /** 这个日历里主人排了钟点、没做完的要完成事项（[from,to) 按日期比）。 */
  const tasksTimed = (c, from, to) => (!hasTaskCal() ? [] : db.prepare("SELECT * FROM tasks WHERE owner_user_id=? AND calendar_id=? AND status<>'done' AND start_at IS NOT NULL AND length(start_at)>10"
    + (from ? ' AND substr(start_at,1,10)>=?' : '') + (to ? ' AND substr(start_at,1,10)<?' : '')).all(c.owner_user_id, c.id, ...(from ? [String(from).slice(0, 10)] : []), ...(to ? [String(to).slice(0, 10)] : [])));
  const withCal = (e, c) => e && { ...e, calendar_id: c?.id ?? e.calendar_id ?? null, calendar: c?.name ?? e.calendar };

  const changed = (owner) => { for (const fn of service.hooks) { try { fn(owner); } catch { /* 同步只是晚一点 */ } } };
  const service = {
    hooks: [],
    touch: (owner) => changed(owner),
    accessOf: (viewer, id) => accessOf(viewer, row(id)),
    ensure(owner) { defaultCalendar(db, owner); backfillCalendars(db, owner); },
    list(viewer) {
      writeTx(db, () => service.ensure(viewer));
      const hidden = hiddenSet(viewer);
      const ro = googleIds(db, viewer);
      const own = db.prepare('SELECT * FROM sora_calendars WHERE owner_user_id=? ORDER BY is_default DESC, sort_order, id').all(viewer);
      const mine = own.filter((c) => c.kind === 'personal' && !c.archived).map((c) => present(viewer, c, hidden, ro));
      const archived = own.filter((c) => c.archived).map((c) => present(viewer, c, hidden, ro)); // 归档项目对应的列表：不进日历列表，单独给
      const family = []; const people = [];
      if (isMember(viewer)) {
        const members = sharing.members().filter((m) => m.id !== viewer);
        const fam = db.prepare("SELECT * FROM sora_calendars WHERE kind='family' ORDER BY sort_order, id").all().filter((c) => accessOf(viewer, c));
        family.push(...fam.map((c) => present(viewer, c, hidden, c.owner_user_id === viewer ? ro : null)));
        for (const m of members) {
          const cals = db.prepare("SELECT * FROM sora_calendars WHERE owner_user_id=? AND kind='personal' ORDER BY is_default DESC, sort_order, id").all(m.id)
            .filter((c) => accessOf(viewer, c)).map((c) => present(viewer, c, hidden, null));
          if (cals.length) people.push({ user: { id: m.id, username: m.username, displayName: m.displayName }, calendars: cals });
        }
      } else {
        family.push(...own.filter((c) => c.kind === 'family').map((c) => present(viewer, c, hidden, ro)));
      }
      return { mine, family, people, archived, isMember: isMember(viewer), colors: CAL_COLORS };
    },
    get(viewer, id) { const { c } = mustSee(viewer, id); return present(viewer, c, hiddenSet(viewer), c.owner_user_id === viewer ? googleIds(db, viewer) : null); },
    create(owner, b = {}) {
      const kind = oneOf(b.kind ?? 'personal', KINDS, 'kind');
      if (kind === 'family' && !isMember(owner)) throw forbidden('先加入家庭才能建家族共享日历');
      const n = name(b.name, true);
      const id = writeTx(db, () => {
        defaultCalendar(db, owner);
        const r = db.prepare('INSERT INTO sora_calendars (owner_user_id,name,color,sort_order,kind,visibility) VALUES (?,?,?,?,?,?)')
          .run(owner, n, color(b.color) ?? nextColor(db, owner), nextOrder(db, owner), kind, oneOf(b.visibility ?? 'busy', VISIBILITY, 'visibility'));
        return Number(r.lastInsertRowid);
      });
      changed(owner);
      return service.get(owner, id);
    },
    update(viewer, id, b = {}) {
      const { c, a } = mustSee(viewer, id);
      if (!canEdit(a)) throw forbidden('这个日历不能改');
      const isOwner = a === 'owner';
      if (!isOwner && (b.visibility !== undefined || b.kind !== undefined || b.order !== undefined)) throw forbidden('只有日历的主人能改这一项');
      const kind = oneOf(b.kind, KINDS, 'kind');
      if (kind === 'family' && !isMember(viewer)) throw forbidden('先加入家庭才能建家族共享日历');
      const fields = { name: name(b.name), color: color(b.color), visibility: oneOf(b.visibility, VISIBILITY, 'visibility'), kind,
        sort_order: b.order === undefined ? undefined : (Number.isSafeInteger(Number(b.order)) ? Number(b.order) : (() => { throw bad('order 要是整数'); })()) };
      if (kind === 'family' && c.is_default) throw bad('默认日历「日程」不能改成家族共享，可以另建一个');
      const entries = Object.entries(fields).filter(([, v]) => v !== undefined);
      if (entries.length) db.prepare(`UPDATE sora_calendars SET ${entries.map(([k]) => `${k}=?`).join(',')}, updated_at=? WHERE id=?`).run(...entries.map(([, v]) => v), now(), id);
      // 项目自己的列表改名换色：项目跟着改（过渡期前端还按项目画）。
      const pm = /^project:(\d+)$/.exec(c.source_key || '');
      if (pm && (fields.name !== undefined || fields.color !== undefined)) db.prepare('UPDATE projects SET name=coalesce(?,name), color=coalesce(?,color), updated_at=? WHERE id=? AND owner_user_id=?').run(fields.name ?? null, fields.color ?? null, now(), Number(pm[1]), c.owner_user_id);
      changed(c.owner_user_id);
      return service.get(viewer, id);
    },
    /** 删日历：日程并入另一个（events=move&to=ID）或一起删（events=delete）。只有主人能删。 */
    remove(viewer, id, { events, to } = {}) {
      const c = row(id);
      if (!c || c.owner_user_id !== viewer) { if (accessOf(viewer, c)) throw forbidden('只有日历的主人能删'); throw notFound(); }
      const count = db.prepare('SELECT COUNT(*) n FROM events WHERE calendar_id=?').get(id).n + tasksIn(id);
      const google = db.prepare("SELECT COUNT(*) n FROM events WHERE calendar_id=? AND source='google'").get(id).n;
      const personal = db.prepare("SELECT COUNT(*) n FROM sora_calendars WHERE owner_user_id=? AND kind='personal'").get(viewer).n;
      if (c.kind === 'personal' && personal <= 1) throw bad('至少要留一个个人日历');
      if (count && !['move', 'delete'].includes(events)) throw bad('这个日历里还有日程：要并入另一个日历（events=move&to=日历）还是一起删（events=delete）');
      if (google && events === 'delete') throw bad('这个日历是从 Google 导入的，一起删下次导入又会回来；可以并入另一个日历，或者只是不显示');
      let target = null;
      if (count && events === 'move') {
        target = row(Number(to));
        if (!target || target.id === id || target.owner_user_id !== viewer) throw bad('要并入你自己的另一个日历');
      }
      writeTx(db, () => {
        if (target) {
          db.prepare('UPDATE events SET calendar_id=?, updated_at=? WHERE calendar_id=?').run(target.id, now(), id);
          if (tasksIn(id)) db.prepare('UPDATE tasks SET calendar_id=?, updated_at=? WHERE calendar_id=?').run(target.id, now(), id);
          db.prepare("UPDATE sora_list_sources SET calendar_id=? WHERE calendar_id=?").run(target.id, id);
          // 旧的导入名以后也落到新日历（Google 导入按名字写进来）。
          for (const k of [c.source_key, ...db.prepare('SELECT source_key FROM sora_calendar_alias WHERE calendar_id=?').all(id).map((r) => r.source_key)]) {
            if (k == null || k === '') continue;
            db.prepare('INSERT INTO sora_calendar_alias (owner_user_id,source_key,calendar_id) VALUES (?,?,?) ON CONFLICT(owner_user_id,source_key) DO UPDATE SET calendar_id=excluded.calendar_id').run(viewer, k, target.id);
          }
        } else if (count) {
          db.prepare('DELETE FROM events WHERE calendar_id=?').run(id);
          // 一起删：列表里的任务也删（走 store，标签、评论、附件一并清掉）。
          if (tasksIn(id)) for (const t of db.prepare('SELECT id FROM tasks WHERE calendar_id=?').all(id)) store.deleteTask(viewer, t.id);
        }
        if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='sora_list_sources'").get()) db.prepare("DELETE FROM sora_list_sources WHERE kind='calendar' AND ref_id=? AND calendar_id=?").run(id, id);
        db.prepare('DELETE FROM sora_calendar_alias WHERE calendar_id=?').run(id);
        db.prepare('DELETE FROM sora_calendar_prefs WHERE calendar_id=?').run(id);
        db.prepare('DELETE FROM sora_calendars WHERE id=?').run(id);
        if (c.is_default) {
          const next = db.prepare("SELECT id FROM sora_calendars WHERE owner_user_id=? AND kind='personal' ORDER BY sort_order, id LIMIT 1").get(viewer);
          if (next) db.prepare('UPDATE sora_calendars SET is_default=1 WHERE id=?').run(next.id);
        }
      });
      changed(viewer);
      return { ok: true, moved: target ? count : 0, deleted: target ? 0 : count };
    },
    setHidden(viewer, id, hidden) {
      mustSee(viewer, id);
      db.prepare('INSERT INTO sora_calendar_prefs (user_id,calendar_id,hidden) VALUES (?,?,?) ON CONFLICT(user_id,calendar_id) DO UPDATE SET hidden=excluded.hidden').run(viewer, id, hidden ? 1 : 0);
      return service.get(viewer, id);
    },

    /** 家人日历里我能看到的日程（不含我自己的）：家族日历、公开的给全文；只显示有安排的只给时段。 */
    feed(viewer, { from, to, tasks: withTasks = false } = {}) {
      if (!isMember(viewer)) return { items: [] };
      const cals = db.prepare('SELECT * FROM sora_calendars WHERE owner_user_id<>?').all(viewer).map((c) => ({ c, a: accessOf(viewer, c) })).filter((x) => x.a);
      const items = [];
      for (const { c, a } of cals) {
        const evs = store.listEvents(c.owner_user_id, { from, to }).filter((e) => e.kind !== 'task' && e.calendar_id === c.id);
        const who = userInfo(c.owner_user_id), tag = { color: c.color, owner_name: who.displayName || who.username || '' };
        for (const e of evs) {
          if (a === 'busy') items.push({ id: e.id, calendar_id: c.id, owner_id: c.owner_user_id, start_at: e.start_at, end_at: e.end_at, all_day: e.all_day, busy: true, access: 'busy', title: '', kind: 'event', ...tag });
          else items.push({ ...e, calendar: c.name, owner_id: c.owner_user_id, access: a, shared_with: [], ...tag });
        }
        // 家人排了钟点的要完成事项（缺口 2：今天页与搜索显示家人的日程／事项）：同一日历同一可见度；只显示有安排的只给时段。
        if (withTasks) for (const t of tasksTimed(c, from, to)) {
          const end = t.end_at && t.end_at.length > 10 ? t.end_at : new Date(Date.parse(t.start_at) + (t.est_minutes || 60) * 6e4).toISOString();
          if (a === 'busy') items.push({ id: `t${t.id}`, calendar_id: c.id, owner_id: c.owner_user_id, start_at: t.start_at, end_at: end, all_day: 0, busy: true, access: 'busy', title: '', kind: 'event', ...tag });
          else items.push({ id: `t${t.id}`, task_id: t.id, title: t.title, start_at: t.start_at, end_at: end, all_day: 0, kind: 'task', status: t.status, calendar_id: c.id, calendar: c.name, owner_id: c.owner_user_id, access: a, shared_with: [], ...tag });
        }
      }
      return { items: items.sort((x, y) => String(x.start_at).localeCompare(String(y.start_at))) };
    },
    createEvent(viewer, calId, b = {}) {
      const { c, a } = mustSee(viewer, calId);
      if (!canEdit(a)) throw forbidden('这个日历不能加日程');
      const { shared_with, owner_user_id, ...rest } = b || {};
      const e = store.createEvent(c.owner_user_id, { ...rest, calendar_id: c.id });
      return { ...withCal(e, c), access: a };
    },
    getEvent(viewer, id) {
      const e = eventRow(id);
      const a = eventAccess(viewer, e);
      if (!a || a === 'busy') throw new AppError(404, 'not_found', '找不到这一项');
      return { ...store.getEvent(e.owner_user_id, id), access: a };
    },
    updateEvent(viewer, id, b = {}, q = {}) {
      const e = eventRow(id);
      const a = eventAccess(viewer, e);
      if (!a || a === 'busy') throw new AppError(404, 'not_found', '找不到这一项');
      if (!canEdit(a)) throw forbidden('这项是只读的');
      const { shared_with, owner_user_id, ...patch } = b || {};
      if (shared_with !== undefined && a !== 'owner') throw forbidden('只有主人能改共享');
      if (shared_with !== undefined) patch.shared_with = shared_with;
      const toId = patch.calendar_id === undefined || patch.calendar_id === null || patch.calendar_id === '' ? null : Number(patch.calendar_id);
      if (toId != null) {
        const t = row(toId);
        const ta = accessOf(viewer, t);
        if (!canEdit(ta)) throw forbidden('不能移到这个日历');
        if (t.owner_user_id !== e.owner_user_id) {
          // 换到别人的家族日历（或从家族日历换回自己的）：日程改归新日历的主人。
          if (e.source === 'google') throw bad('从 Google 导入的日程不能移到别人的日历');
          return writeTx(db, () => {
            db.prepare('UPDATE events SET owner_user_id=?, calendar_id=?, task_id=NULL, shared_with=?, updated_at=? WHERE id=?').run(t.owner_user_id, t.id, '[]', now(), id);
            const { calendar_id, ...rest } = patch;
            const out = store.updateEvent(t.owner_user_id, id, rest, q);
            return { ...withCal(out, t), access: accessOf(viewer, t) };
          });
        }
      }
      const out = store.updateEvent(e.owner_user_id, id, patch, q);
      return { ...out, access: a };
    },
    deleteEvent(viewer, id, q = {}) {
      const e = eventRow(id);
      const a = eventAccess(viewer, e);
      if (!a || a === 'busy') throw new AppError(404, 'not_found', '找不到这一项');
      if (!canEdit(a)) throw forbidden('这项是只读的');
      return store.deleteEvent(e.owner_user_id, id, q);
    },
  };
  return service;
}

export function calendarRoutes(host, cals) {
  const r = new Hono();
  r.use('/calendars', requireLogin(host));
  r.use('/calendars/*', requireLogin(host));
  const me = (c) => c.get('userId');
  const id = (c, k = 'id') => { const v = Number(c.req.param(k)); if (!Number.isSafeInteger(v) || v <= 0) throw notFound(); return v; };
  const body = async (c) => { const b = await c.req.json().catch(() => null); if (!b || typeof b !== 'object' || Array.isArray(b)) throw bad('请求内容不对'); return b; };
  r.get('/calendars', (c) => c.json(cals.list(me(c))));
  r.post('/calendars', async (c) => c.json(cals.create(me(c), await body(c)), 201));
  r.get('/calendars/feed', (c) => c.json(cals.feed(me(c), { from: c.req.query('from'), to: c.req.query('to'), tasks: c.req.query('tasks') === '1' })));
  r.get('/calendars/events/:id', (c) => c.json(cals.getEvent(me(c), id(c))));
  r.patch('/calendars/events/:id', async (c) => c.json(cals.updateEvent(me(c), id(c), await body(c), c.req.query())));
  r.delete('/calendars/events/:id', (c) => c.json(cals.deleteEvent(me(c), id(c), c.req.query())));
  r.get('/calendars/:id', (c) => c.json(cals.get(me(c), id(c))));
  r.patch('/calendars/:id', async (c) => c.json(cals.update(me(c), id(c), await body(c))));
  r.delete('/calendars/:id', (c) => c.json(cals.remove(me(c), id(c), c.req.query())));
  r.put('/calendars/:id/hidden', async (c) => c.json(cals.setHidden(me(c), id(c), Boolean((await body(c)).hidden))));
  r.post('/calendars/:id/events', async (c) => c.json(cals.createEvent(me(c), id(c), await body(c)), 201));
  return r;
}
