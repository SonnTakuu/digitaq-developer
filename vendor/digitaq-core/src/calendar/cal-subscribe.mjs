// 订阅外部日历链接（.ics／webcal://）：服务端定时拉取（默认每 6 小时，可手动刷新），解析（含 RRULE）后按只读日程出数。
//
// 表（迁移 1111）：
//   sora_cal_subscriptions  每个订阅一行：链接、名字、颜色、刷新间隔、最近一次成功／失败及原因、条数；
//                           calendar_id 先留空——②的日历实体（sora_calendars）合入后补关联，届时订阅即一个只读日历。
//   sora_cal_sub_events     拉下来展开好的每一次发生（过去 90 天到未来 400 天），每次成功拉取整批替换。
// 拉取失败只记原因（last_error），旧数据照旧出，不抛到别的功能。
//
// 接口（已登录，挂在 /api/sora/subscriptions）：
//   GET    /                     → {items:[订阅]}
//   POST   /  {url, name?, color?, refreshHours?}  → 建好并立刻拉一次；返回订阅（含 last_ok_at／last_error、count）
//   PATCH  /:id {name?, color?, refreshHours?, url?}
//   DELETE /:id
//   POST   /:id/refresh          → 手动刷新，返回订阅
//   GET    /events?from&to       → {items:[只读日程]}（from 含、to 不含，YYYY-MM-DD 或 ISO）
import { Hono } from 'hono';
import { AppError } from '../errors.mjs';
import { requireLogin } from '../app-base/routes-auth.mjs';
import { writeTx } from '../db.mjs';
import { normalizeFeedUrl, parseIcs, toMs } from './cal-ics.mjs';

const ts = "TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))";
export const SUBSCRIBE_MIGRATION = Object.freeze({
  version: 1111,
  tables: ['sora_cal_subscriptions', 'sora_cal_sub_events'],
  statements: [
    `CREATE TABLE IF NOT EXISTS sora_cal_subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT, owner_user_id INTEGER NOT NULL, url TEXT NOT NULL, name TEXT NOT NULL DEFAULT '',
      color TEXT NOT NULL DEFAULT '#8e8e93', refresh_hours INTEGER NOT NULL DEFAULT 6, calendar_id INTEGER,
      last_attempt_at TEXT, last_ok_at TEXT, last_error TEXT, last_error_at TEXT, count INTEGER NOT NULL DEFAULT 0,
      created_at ${ts}, updated_at ${ts})`,
    `CREATE TABLE IF NOT EXISTS sora_cal_sub_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT, sub_id INTEGER NOT NULL, owner_user_id INTEGER NOT NULL, uid TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL DEFAULT '', location TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
      all_day INTEGER NOT NULL DEFAULT 0, start_at TEXT NOT NULL, end_at TEXT, start_ms INTEGER NOT NULL, end_ms INTEGER NOT NULL)`,
    'CREATE INDEX IF NOT EXISTS sora_cal_subscriptions_owner ON sora_cal_subscriptions(owner_user_id)',
    'CREATE INDEX IF NOT EXISTS sora_cal_sub_events_range ON sora_cal_sub_events(owner_user_id, start_ms)',
    'CREATE INDEX IF NOT EXISTS sora_cal_sub_events_sub ON sora_cal_sub_events(sub_id)',
  ],
});

const MAX_BYTES = 8 * 1024 * 1024;
const bad = (m) => new AppError(400, 'bad_request', m);
const notFound = () => new AppError(404, 'not_found', '找不到这个订阅');
const COLOR = /^#[0-9a-f]{6}$/i;

/** 拉一个链接的文本：超时、非 2xx、过大都抛带中文原因的错。 */
export async function fetchFeed(url, { fetchImpl = fetch, timeoutMs = 20000 } = {}) {
  let res;
  try {
    res = await fetchImpl(url, { redirect: 'follow', signal: AbortSignal.timeout(timeoutMs), headers: { accept: 'text/calendar, text/plain;q=0.8, */*;q=0.5', 'user-agent': 'Sora-Calendar/1.0' } });
  } catch (e) {
    throw new Error(e?.name === 'TimeoutError' || e?.name === 'AbortError' ? `连接超时（${Math.round(timeoutMs / 1000)} 秒）` : `连不上：${e?.cause?.code || e?.cause?.errors?.[0]?.code || e?.cause?.message || e?.message || e}`);
  }
  if (!res.ok) throw new Error(`对方返回 HTTP ${res.status}`);
  const len = Number(res.headers.get('content-length') || 0);
  if (len > MAX_BYTES) throw new Error('日历文件太大（超过 8 MB）');
  const text = await res.text();
  if (text.length > MAX_BYTES) throw new Error('日历文件太大（超过 8 MB）');
  return text;
}

export function createSubscriptions({ db, tz = 'Asia/Tokyo', fetchImpl = fetch, now = () => Date.now(), log = () => {} }) {
  for (const s of SUBSCRIBE_MIGRATION.statements) db.exec(s);
  const row = (owner, id) => db.prepare('SELECT * FROM sora_cal_subscriptions WHERE id=? AND owner_user_id=?').get(id, owner);
  const present = (r) => r && { id: r.id, url: r.url, name: r.name, color: r.color, refreshHours: r.refresh_hours, calendar_id: r.calendar_id, readonly: true,
    lastAttemptAt: r.last_attempt_at, lastOkAt: r.last_ok_at, lastError: r.last_error, lastErrorAt: r.last_error_at, count: r.count, created_at: r.created_at };
  const hours = (v) => { if (v === undefined) return undefined; const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > 168) throw bad('refreshHours 要是 1～168 的整数'); return n; };
  const url = (v) => { try { return normalizeFeedUrl(v); } catch (e) { throw bad(e.message); } };
  const running = new Map();

  async function refreshRow(r) {
    if (running.has(r.id)) return running.get(r.id);
    const job = (async () => {
      const at = new Date(now()).toISOString();
      db.prepare('UPDATE sora_cal_subscriptions SET last_attempt_at=? WHERE id=?').run(at, r.id);
      try {
        const text = await fetchFeed(r.url, { fetchImpl });
        const t = now();
        const parsed = parseIcs(text, { from: t - 90 * 864e5, to: t + 400 * 864e5, tz });
        const ins = db.prepare('INSERT INTO sora_cal_sub_events (sub_id, owner_user_id, uid, title, location, notes, all_day, start_at, end_at, start_ms, end_ms) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
        writeTx(db, () => {
          if (!db.prepare('SELECT 1 FROM sora_cal_subscriptions WHERE id=?').get(r.id)) return; // 拉取途中被删了
          db.prepare('DELETE FROM sora_cal_sub_events WHERE sub_id=?').run(r.id);
          for (const e of parsed.items) ins.run(r.id, r.owner_user_id, e.uid, e.title.slice(0, 300), e.location.slice(0, 300), e.notes, e.all_day, e.start_at, e.end_at, e.start_ms, e.end_ms);
          db.prepare("UPDATE sora_cal_subscriptions SET last_ok_at=?, last_error=NULL, count=?, name=CASE WHEN name='' THEN ? ELSE name END, updated_at=? WHERE id=?")
            .run(at, parsed.items.length, (parsed.name || '').slice(0, 120), at, r.id);
        });
        log(JSON.stringify({ event: 'sora_subscription_ok', id: r.id, count: parsed.items.length }));
      } catch (e) {
        const reason = String(e?.message || e).slice(0, 300);
        db.prepare('UPDATE sora_cal_subscriptions SET last_error=?, last_error_at=? WHERE id=?').run(reason, at, r.id);
        log(JSON.stringify({ event: 'sora_subscription_error', id: r.id, error: reason }));
      }
      return db.prepare('SELECT * FROM sora_cal_subscriptions WHERE id=?').get(r.id);
    })().finally(() => running.delete(r.id));
    running.set(r.id, job);
    return job;
  }

  const service = {
    list: (owner) => db.prepare('SELECT * FROM sora_cal_subscriptions WHERE owner_user_id=? ORDER BY id').all(owner).map(present),
    get: (owner, id) => { const r = row(owner, id); if (!r) throw notFound(); return present(r); },
    async create(owner, b = {}) {
      const u = url(b.url);
      if (b.color !== undefined && !COLOR.test(String(b.color))) throw bad('color 要写成 #RRGGBB');
      const name = typeof b.name === 'string' ? b.name.trim().slice(0, 120) : '';
      const id = Number(db.prepare('INSERT INTO sora_cal_subscriptions (owner_user_id, url, name, color, refresh_hours) VALUES (?,?,?,?,?)')
        .run(owner, u, name, b.color || '#8e8e93', hours(b.refreshHours) ?? 6).lastInsertRowid);
      return present(await refreshRow(row(owner, id)));
    },
    update(owner, id, b = {}) {
      const r = row(owner, id);
      if (!r) throw notFound();
      if (b.color !== undefined && !COLOR.test(String(b.color))) throw bad('color 要写成 #RRGGBB');
      const next = { url: b.url !== undefined ? url(b.url) : r.url, name: typeof b.name === 'string' ? b.name.trim().slice(0, 120) : r.name, color: b.color ?? r.color, refresh_hours: hours(b.refreshHours) ?? r.refresh_hours };
      db.prepare("UPDATE sora_cal_subscriptions SET url=?, name=?, color=?, refresh_hours=?, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").run(next.url, next.name, next.color, next.refresh_hours, id);
      if (next.url !== r.url) db.prepare('UPDATE sora_cal_subscriptions SET last_ok_at=NULL, last_attempt_at=NULL WHERE id=?').run(id); // 换了链接：下一轮马上拉
      return present(row(owner, id));
    },
    remove(owner, id) {
      if (!row(owner, id)) throw notFound();
      db.prepare('DELETE FROM sora_cal_sub_events WHERE sub_id=?').run(id);
      db.prepare('DELETE FROM sora_cal_subscriptions WHERE id=?').run(id);
      return { ok: true };
    },
    async refresh(owner, id) { const r = row(owner, id); if (!r) throw notFound(); return present(await refreshRow(r)); },
    /** 区间内的只读日程；busy 用 {timesOnly:true} 只取时段。 */
    events(owner, { from, to } = {}) {
      const lo = from ? toMs(from, tz) : now() - 31 * 864e5;
      const hi = to ? toMs(to, tz) : now() + 62 * 864e5;
      if (Number.isNaN(lo) || Number.isNaN(hi)) throw bad('from／to 的日期格式不对');
      return db.prepare(`SELECT e.*, s.name sub_name, s.color, s.calendar_id FROM sora_cal_sub_events e JOIN sora_cal_subscriptions s ON s.id=e.sub_id
          WHERE e.owner_user_id=? AND e.start_ms < ? AND e.end_ms > ? ORDER BY e.start_ms, e.id`).all(owner, hi, lo)
        .map((e) => ({ id: `sub-${e.id}`, title: e.title, location: e.location, notes: e.notes, start_at: e.start_at, end_at: e.end_at, all_day: e.all_day,
          kind: 'event', source: 'subscription', subscription_id: e.sub_id, calendar: e.sub_name, calendar_id: e.calendar_id, color: e.color, readonly: true, start_ms: e.start_ms, end_ms: e.end_ms }));
    },
    /** 到期的订阅各拉一次（定时器调用）。 */
    async tick() {
      const t = now();
      const due = db.prepare('SELECT * FROM sora_cal_subscriptions').all().filter((r) => !r.last_attempt_at || Date.parse(r.last_attempt_at) + r.refresh_hours * 3600e3 <= t);
      const done = [];
      for (const r of due) done.push(await refreshRow(r));
      return done.map(present);
    },
    start(intervalMs = 10 * 60e3) {
      const timer = setInterval(() => { service.tick().catch(() => {}); }, intervalMs);
      timer.unref?.();
      const first = setTimeout(() => { service.tick().catch(() => {}); }, 30_000);
      first.unref?.();
      return () => { clearInterval(timer); clearTimeout(first); };
    },
  };
  return service;
}

export function subscriptionRoutes(host, subs) {
  const r = new Hono();
  r.use('*', requireLogin(host));
  const me = (c) => c.get('userId');
  const id = (c) => { const v = Number(c.req.param('id')); if (!Number.isSafeInteger(v) || v <= 0) throw notFound(); return v; };
  const body = async (c) => { const b = await c.req.json().catch(() => null); if (!b || typeof b !== 'object' || Array.isArray(b)) throw bad('请求内容不对'); return b; };
  const strip = ({ start_ms, end_ms, ...e }) => e;
  r.get('/', (c) => c.json({ items: subs.list(me(c)) }));
  r.get('/events', (c) => c.json({ items: subs.events(me(c), c.req.query()).map(strip) }));
  r.post('/', async (c) => c.json(await subs.create(me(c), await body(c)), 201));
  r.get('/:id', (c) => c.json(subs.get(me(c), id(c))));
  r.patch('/:id', async (c) => c.json(subs.update(me(c), id(c), await body(c))));
  r.delete('/:id', (c) => c.json(subs.remove(me(c), id(c))));
  r.post('/:id/refresh', async (c) => c.json(await subs.refresh(me(c), id(c))));
  return r;
}
