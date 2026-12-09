// 邀请家人参加日程：组织者＝日程主人（建的人），参加者只能是家庭成员（sharing.mjs 的家庭关系）。
// 参加者回复：yes（去）／no（不去）／maybe（待定）；还没回是 needs。组织者和参加者都能看到每人的回复。
// 被邀请的人在自己日历里看得到这条日程（GET /api/sora/invites/events，带 invited:true 和自己的回复）。
// 日程改了时间（start_at／end_at／all_day 任一变化）：所有回复重置为 needs 并再推送一次；日程删了：推送给参加者并清掉邀请。
// 判断「改了」靠每行存的时间快照，所以不管从哪条路改（/events、家人共享、CalDAV、日历实体接口），
// 在包住的 store.updateEvent／deleteEvent 当场、或下一次读邀请／每分钟巡检时都能发现。
// 推送走现有通道（reminders.notify → host.push.notify；SORA_PUSH_DRY=1 时只记日志），种类 sora.invite，本人设置里 push.sora.invite=false 可关。
//
// 表（迁移 1113）：sora_event_attendees(event_id, user_id, organizer_user_id, status, invited_at, responded_at, snap_*)。
// 接口（已登录，挂在 /api/sora/invites）：
//   GET    /?status=needs|yes|no|maybe     → {items:[我收到的邀请（含日程与组织者）]}
//   GET    /events?from&to                 → {items:[我受邀的日程，invited:true、my_status、readonly:true]}（不含已回「不去」的，?declined=1 才含）
//   GET    /event/:id                      → {event_id, organizer, attendees:[{user, status, responded_at}]}（组织者或参加者）
//   POST   /event/:id {userIds:[...]}       → 组织者加人（已在的不重复、不重发）
//   DELETE /event/:id/:userId              → 组织者移除某人，或参加者自己退出
//   PUT    /event/:id/reply {status}       → 参加者回复 yes|no|maybe
import { Hono } from 'hono';
import { AppError } from '../errors.mjs';
import { requireLogin } from '../app-base/routes-auth.mjs';
import { toMs, utcToZoned } from './cal-ics.mjs';
import { expandEvent, instanceKey } from './event-recur.mjs';
import { validTz } from './ical.mjs';

export const INVITES_MIGRATION = Object.freeze({
  version: 1113,
  tables: ['sora_event_attendees'],
  statements: [
    `CREATE TABLE IF NOT EXISTS sora_event_attendees (
      event_id INTEGER NOT NULL, user_id INTEGER NOT NULL, organizer_user_id INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'needs' CHECK (status IN ('needs','yes','no','maybe')),
      invited_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), responded_at TEXT,
      snap_title TEXT NOT NULL DEFAULT '', snap_start TEXT, snap_end TEXT, snap_all_day INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (event_id, user_id))`,
    'CREATE INDEX IF NOT EXISTS sora_event_attendees_user ON sora_event_attendees(user_id, status)',
  ],
});
export const REPLIES = Object.freeze(['yes', 'no', 'maybe']);
const STATUS_ZH = { needs: '待回复', yes: '去', no: '不去', maybe: '待定' };

const bad = (m) => new AppError(400, 'bad_request', m);
const notFound = () => new AppError(404, 'not_found', '找不到这条日程');
const forbidden = (m) => new AppError(403, 'forbidden', m);

/** 给人看的时间：12月1日 10:00–11:00 ／ 12月1日（全天）。 */
export function whenText(ev, tz = 'Asia/Tokyo') {
  if (!ev?.start_at) return '';
  if (ev.all_day || String(ev.start_at).length === 10) {
    const [, m, d] = String(ev.start_at).slice(0, 10).split('-').map(Number);
    const end = ev.end_at && String(ev.end_at).slice(0, 10) !== String(ev.start_at).slice(0, 10) ? String(ev.end_at).slice(0, 10).split('-').map(Number) : null;
    return end ? `${m}月${d}日–${end[1]}月${end[2]}日（全天）` : `${m}月${d}日（全天）`;
  }
  const a = utcToZoned(toMs(ev.start_at, tz), tz);
  const hm = (z) => `${String(z.h).padStart(2, '0')}:${String(z.mi).padStart(2, '0')}`;
  let s = `${a.m}月${a.d}日 ${hm(a)}`;
  if (ev.end_at) { const b = utcToZoned(toMs(ev.end_at, tz), tz); s += b.y === a.y && b.m === a.m && b.d === a.d ? `–${hm(b)}` : ` – ${b.m}月${b.d}日 ${hm(b)}`; }
  return s;
}

export function createInvites({ db, store, sharing, users, notify = async () => ({ status: 'dry' }), tz = 'Asia/Tokyo', log = () => {} }) {
  for (const s of INVITES_MIGRATION.statements) db.exec(s);
  const evRow = (id) => db.prepare('SELECT * FROM events WHERE id=?').get(id);
  const rows = (eventId) => db.prepare('SELECT * FROM sora_event_attendees WHERE event_id=? ORDER BY invited_at, user_id').all(eventId);
  const person = (id) => { const u = users.getById(id); return u ? { id: u.id, username: u.username, displayName: u.displayName } : { id }; };
  const send = (userId, payload) => {
    Promise.resolve().then(() => notify(userId, { url: '/#calendar', ts: Date.now(), ...payload }))
      .catch((e) => log(JSON.stringify({ event: 'sora_invite_push_error', userId, error: e.message })));
  };
  const snapOf = (ev) => [ev.title || '', ev.start_at || null, ev.end_at || null, ev.all_day ? 1 : 0];

  /** 按快照对一条日程：时间变了→全部重置待回复并通知；日程没了→通知并清掉。返回 'changed'|'deleted'|null。 */
  function reconcile(eventId, { deletedTitle } = {}) {
    const list = rows(eventId);
    if (!list.length) return null;
    const ev = evRow(eventId);
    if (!ev) {
      db.prepare('DELETE FROM sora_event_attendees WHERE event_id=?').run(eventId);
      const org = person(list[0].organizer_user_id);
      for (const a of list) send(a.user_id, { kind: 'sora.invite', title: `已取消：${deletedTitle || a.snap_title}`, body: `${org.displayName || org.username || '组织者'} 取消了这条日程（原定 ${whenText({ start_at: a.snap_start, end_at: a.snap_end, all_day: a.snap_all_day }, tz)}）。`, tag: `sora-invite-${eventId}` });
      return 'deleted';
    }
    const [title, start, end, allDay] = snapOf(ev);
    const s = list[0];
    const moved = s.snap_start !== start || (s.snap_end || null) !== end || Number(s.snap_all_day) !== allDay;
    if (moved) {
      db.prepare("UPDATE sora_event_attendees SET status='needs', responded_at=NULL, snap_title=?, snap_start=?, snap_end=?, snap_all_day=? WHERE event_id=?").run(title, start, end, allDay, eventId);
      for (const a of list) send(a.user_id, { kind: 'sora.invite', title: `时间改了：${title}`, body: `改到 ${whenText(ev, tz)}，请重新回复去不去。`, tag: `sora-invite-${eventId}` });
      return 'changed';
    }
    if (s.snap_title !== title) db.prepare('UPDATE sora_event_attendees SET snap_title=? WHERE event_id=?').run(title, eventId);
    return null;
  }
  const sweep = () => { for (const r of db.prepare('SELECT DISTINCT event_id FROM sora_event_attendees').all()) { try { reconcile(r.event_id); } catch (e) { log(JSON.stringify({ event: 'sora_invite_sweep_error', error: e.message })); } } };

  const roster = (eventId) => {
    reconcile(eventId);
    const ev = evRow(eventId);
    return { event_id: eventId, organizer: ev ? person(ev.owner_user_id) : null,
      attendees: rows(eventId).map((a) => ({ user: person(a.user_id), status: a.status, status_text: STATUS_ZH[a.status], invited_at: a.invited_at, responded_at: a.responded_at })) };
  };
  const mine = (me, eventId) => db.prepare('SELECT * FROM sora_event_attendees WHERE event_id=? AND user_id=?').get(eventId, me);
  const present = (ev, a) => ({ id: ev.id, title: ev.title, start_at: ev.start_at, end_at: ev.end_at, all_day: ev.all_day, kind: ev.kind, notes: ev.notes, calendar: ev.calendar,
    location: ev.location ?? '', url: ev.url ?? '', tz: ev.tz ?? null, rrule: ev.rrule ?? null, recurring: Boolean(ev.rrule),
    invited: true, readonly: true, my_status: a.status, organizer: person(ev.owner_user_id), invited_at: a.invited_at, responded_at: a.responded_at });

  /** scope=following 拆出新日程前：找出拆分的那一次（改前的开始／结束），并确定名单挂在哪条上。 */
  function prepSplit(eventId, b, q) {
    const scope = q?.scope ?? b?.scope;
    if (scope !== 'following') return null;
    const row = evRow(eventId);
    if (!row) return null;
    const master = row.recur_parent_id != null ? evRow(row.recur_parent_id) : row;
    if (!master?.rrule || !rows(master.id).length) return null;
    const rid = q?.recurrence_id ?? b?.recurrence_id ?? (row.recur_parent_id != null ? row.recurrence_id : row.start_at);
    const zone = validTz(master.tz) || tz;
    let inst = null;
    try {
      const ms = toMs(rid, zone);
      inst = expandEvent({ ...master, exdates: [] }, { tz: zone, fromMs: ms - 2 * 864e5, toMs: ms + 2 * 864e5, includeExcluded: true })
        .sort((x, y) => Math.abs(x.ms - ms) - Math.abs(y.ms - ms))[0] || null;
    } catch {}
    return { srcId: master.id, inst, allDay: master.all_day ? 1 : 0, zone };
  }
  /** 拆完之后：新那条复制原名单（回复原样）；这次改了时间就按现有规则重置并通知。 */
  function finishSplit(pre, newEv, b) {
    if (!pre || !newEv || newEv.id === pre.srcId) return null;
    const ev = evRow(newEv.id);
    if (!ev || rows(ev.id).length) return null;
    const same = (x, y) => (!x && !y) || (x && y && toMs(x, pre.zone) === toMs(y, pre.zone));
    const touched = b && ['start_at', 'end_at', 'all_day'].some((k) => b[k] !== undefined);
    const moved = Boolean(touched && pre.inst && (!same(ev.start_at, pre.inst.start) || !same(ev.end_at, pre.inst.end) || (ev.all_day ? 1 : 0) !== pre.allDay));
    // 没改时间：快照取新日程现在的样子（不触发重置）；改了：取改前那一次的样子，reconcile 会发现变了
    const snap = moved ? [ev.title || '', pre.inst.start, pre.inst.end || null, pre.allDay] : snapOf(ev);
    db.prepare(`INSERT INTO sora_event_attendees (event_id, user_id, organizer_user_id, status, invited_at, responded_at, snap_title, snap_start, snap_end, snap_all_day)
      SELECT ?, user_id, organizer_user_id, status, invited_at, responded_at, ?, ?, ?, ? FROM sora_event_attendees WHERE event_id=?`).run(ev.id, ...snap, pre.srcId);
    reconcile(ev.id);
    return ev.id;
  }

  const service = {
    reconcile, sweep, prepSplit, finishSplit,
    get(me, eventId) {
      const ev = evRow(eventId);
      if (!ev || (ev.owner_user_id !== me && !mine(me, eventId))) throw notFound();
      return roster(eventId);
    },
    add(me, eventId, { userIds } = {}) {
      const ev = evRow(eventId);
      if (!ev || ev.owner_user_id !== me) throw notFound();
      const ids = (Array.isArray(userIds) ? userIds : [userIds]).map(Number);
      if (!ids.length || ids.some((x) => !Number.isSafeInteger(x) || x <= 0)) throw bad('userIds 要是家人的账号 ID 数组');
      if (ids.includes(me)) throw bad('组织者不用邀请自己');
      if (!sharing.isMember(me)) throw forbidden('你还不在家庭里，不能邀请');
      for (const x of ids) if (!sharing.isMember(x)) throw forbidden('只能邀请家庭成员');
      reconcile(eventId);
      const [title, start, end, allDay] = snapOf(ev);
      const org = person(me);
      for (const x of ids) {
        const r = db.prepare('INSERT OR IGNORE INTO sora_event_attendees (event_id, user_id, organizer_user_id, snap_title, snap_start, snap_end, snap_all_day) VALUES (?,?,?,?,?,?,?)')
          .run(eventId, x, me, title, start, end, allDay);
        if (r.changes) send(x, { kind: 'sora.invite', title: `${org.displayName || org.username} 邀请你：${title}`, body: `${whenText(ev, tz)}。去／不去／待定，点开回复。`, tag: `sora-invite-${eventId}` });
      }
      return roster(eventId);
    },
    remove(me, eventId, userId) {
      const ev = evRow(eventId);
      if (!ev) throw notFound();
      const isOrg = ev.owner_user_id === me;
      if (!isOrg && !(userId === me && mine(me, eventId))) throw notFound();
      const r = db.prepare('DELETE FROM sora_event_attendees WHERE event_id=? AND user_id=?').run(eventId, userId);
      if (!r.changes) throw new AppError(404, 'not_found', '这个人不在参加者里');
      return isOrg ? roster(eventId) : { ok: true };
    },
    reply(me, eventId, { status } = {}) {
      if (!REPLIES.includes(status)) throw bad('status 只能是 yes（去）、no（不去）、maybe（待定）');
      reconcile(eventId);
      if (!evRow(eventId) || !mine(me, eventId)) throw notFound();
      db.prepare("UPDATE sora_event_attendees SET status=?, responded_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE event_id=? AND user_id=?").run(status, eventId, me);
      return roster(eventId);
    },
    received(me, { status } = {}) {
      if (status && !['needs', ...REPLIES].includes(status)) throw bad('status 只能是 needs、yes、no、maybe');
      for (const r of db.prepare('SELECT event_id FROM sora_event_attendees WHERE user_id=?').all(me)) reconcile(r.event_id);
      return db.prepare(`SELECT a.*, e.id eid FROM sora_event_attendees a JOIN events e ON e.id=a.event_id WHERE a.user_id=?${status ? ' AND a.status=?' : ''} ORDER BY e.start_at`)
        .all(...(status ? [me, status] : [me])).map((a) => present(evRow(a.event_id), a));
    },
    /** 我受邀的日程（给我的日历用）。忙闲也用它（只取 yes／maybe）。 */
    eventsFor(me, { from, to, declined } = {}) {
      const lo = from ? toMs(from, tz) : -Infinity;
      const hi = to ? toMs(to, tz) : Infinity;
      if (Number.isNaN(lo) || Number.isNaN(hi)) throw bad('from／to 的日期格式不对');
      const out = [];
      for (const a of db.prepare('SELECT * FROM sora_event_attendees WHERE user_id=?').all(me)) {
        if (reconcile(a.event_id) === 'deleted') continue;
        const cur = mine(me, a.event_id);
        if (!cur || (cur.status === 'no' && !declined)) continue;
        const ev = evRow(a.event_id);
        if (ev.rrule && Number.isFinite(lo) && Number.isFinite(hi)) {
          // 重复日程：按区间展开成一次一条（与 GET /events 同一套展开；单独改过的那几次出改后的）
          const kids = db.prepare('SELECT * FROM events WHERE recur_parent_id=?').all(ev.id);
          const allDay = Boolean(ev.all_day) || String(ev.start_at).length === 10;
          const skip = new Set(kids.map((k) => instanceKey(k.recurrence_id, { allDay, tz: validTz(ev.tz) || tz })));
          for (const i of expandEvent(ev, { tz, fromMs: lo, toMs: hi, limit: 1000 })) {
            if (!skip.has(i.key)) out.push({ ...present(ev, cur), start_at: i.start, end_at: i.end, recurrence_id: i.start, instance_id: `${ev.id}:${i.key}` });
          }
          for (const k of kids) {
            const s = toMs(k.start_at, tz), e = k.end_at ? toMs(k.end_at, tz) : s;
            if (s < hi && Math.max(e, s + 1) > lo) out.push({ ...present({ ...k, id: ev.id, owner_user_id: ev.owner_user_id, rrule: ev.rrule }, cur), recurrence_id: k.recurrence_id, instance_id: `${ev.id}:${k.id}` });
          }
          continue;
        }
        const s = toMs(ev.start_at, tz);
        const e = ev.end_at ? toMs(ev.end_at, tz) + (ev.all_day ? 864e5 : 0) : s + (ev.all_day ? 864e5 : 0);
        if (s < hi && Math.max(e, s + 1) > lo) out.push(present(ev, cur));
      }
      return out.sort((x, y) => String(x.start_at).localeCompare(String(y.start_at)));
    },
  };
  return service;
}

/** 包住 store 的改、删日程：当场对快照（改时间重置回复、删了通知）。 */
export function hookStore(store, invites) {
  const upd = store.updateEvent;
  const del = store.deleteEvent;
  // 其余参数原样往下传（服务端①的 scope=this|following|all 在第 4／3 个参数里）
  store.updateEvent = function (owner, id, ...rest) {
    let pre = null;
    try { pre = invites.prepSplit(id, rest[0], rest[1]); } catch {}
    const r = upd.call(this, owner, id, ...rest);
    try { invites.reconcile(id); } catch {}
    // scope=following 拆出新日程：新那条带上原来的参加者
    if (pre) { try { invites.finishSplit(pre, r, rest[0]); } catch {} }
    return r;
  };
  store.deleteEvent = function (owner, id, ...rest) {
    let title = '';
    try { title = this.getEvent(owner, id)?.title || ''; } catch {}
    const r = del.call(this, owner, id, ...rest);
    try { invites.reconcile(id, { deletedTitle: title }); } catch {}
    return r;
  };
}

export function inviteRoutes(host, invites) {
  const r = new Hono();
  r.use('*', requireLogin(host));
  const me = (c) => c.get('userId');
  const id = (c, k = 'id') => { const v = Number(c.req.param(k)); if (!Number.isSafeInteger(v) || v <= 0) throw notFound(); return v; };
  const body = async (c) => { const b = await c.req.json().catch(() => null); if (!b || typeof b !== 'object' || Array.isArray(b)) throw bad('请求内容不对'); return b; };
  r.get('/', (c) => c.json({ items: invites.received(me(c), { status: c.req.query('status') || undefined }) }));
  r.get('/events', (c) => c.json({ items: invites.eventsFor(me(c), { from: c.req.query('from'), to: c.req.query('to'), declined: c.req.query('declined') === '1' }) }));
  r.get('/event/:id', (c) => c.json(invites.get(me(c), id(c))));
  r.post('/event/:id', async (c) => c.json(invites.add(me(c), id(c), await body(c))));
  r.delete('/event/:id/:user', (c) => c.json(invites.remove(me(c), id(c), id(c, 'user'))));
  r.put('/event/:id/reply', async (c) => c.json(invites.reply(me(c), id(c), await body(c))));
  return r;
}
