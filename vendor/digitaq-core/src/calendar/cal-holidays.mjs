// 节假日：日本、中国。免费、不要密钥的公开数据源，每天拉一次缓存进库；拉不到时用内置的当年与下一年（cal-holidays-data.json）。
//   日本：https://holidays-jp.github.io/api/v1/date.json（内阁府「国民の祝日」CSV 整理成的 JSON，含前一年到下一年）
//   中国：https://github.com/NateScarlet/holiday-cn（国务院办公厅放假安排整理成的 JSON，每年一份；isOffDay=false 的是调休上班日）
// 按只读全天日程出数。每人可选看哪些地区（默认 日本、中国 都看），calendar_id 先留空，②的日历实体合入后补关联。
//
// 表（迁移 1112）：sora_holidays（地区、日期、名字、是否放假）、sora_holiday_sources（每个地区最近一次成功／失败及原因）、
//   sora_holiday_prefs（每人每个地区开关）。
// 接口（已登录，挂在 /api/sora/holidays）：
//   GET  /?from&to          → {items:[只读日程]}（按本人设置的地区）
//   GET  /settings          → {regions:[{region, name, enabled, calendar_id}], sources:[{region, lastOkAt, lastError, count}]}
//   PUT  /settings {regions:{jp:true, cn:false}}
//   POST /refresh           → 立刻重拉，返回 sources
import { readFileSync } from 'node:fs';
import { Hono } from 'hono';
import { AppError } from '../errors.mjs';
import { requireLogin } from '../app-base/routes-auth.mjs';
import { writeTx } from '../db.mjs';
import { fetchFeed } from './cal-subscribe.mjs';
import { toMs } from './cal-ics.mjs';

export const REGIONS = Object.freeze({ jp: '日本の祝日', cn: '中国节假日' });
// 不同地区叫法不同的同一个节日
const HOLIDAY_ALIAS = Object.freeze({ 元日: '元旦' });
const ts = "TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))";
export const HOLIDAYS_MIGRATION = Object.freeze({
  version: 1112,
  tables: ['sora_holidays', 'sora_holiday_sources', 'sora_holiday_prefs'],
  statements: [
    `CREATE TABLE IF NOT EXISTS sora_holidays (region TEXT NOT NULL, date TEXT NOT NULL, name TEXT NOT NULL, off_day INTEGER NOT NULL DEFAULT 1,
      source TEXT NOT NULL DEFAULT 'remote', PRIMARY KEY (region, date, name))`,
    `CREATE TABLE IF NOT EXISTS sora_holiday_sources (region TEXT PRIMARY KEY, last_attempt_at TEXT, last_ok_at TEXT, last_error TEXT, last_error_at TEXT, count INTEGER NOT NULL DEFAULT 0)`,
    `CREATE TABLE IF NOT EXISTS sora_holiday_prefs (owner_user_id INTEGER NOT NULL, region TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, calendar_id INTEGER,
      updated_at ${ts}, PRIMARY KEY (owner_user_id, region))`,
  ],
});

const bad = (m) => new AppError(400, 'bad_request', m);
const BUILTIN = JSON.parse(readFileSync(new URL('./cal-holidays-data.json', import.meta.url), 'utf8'));

/** 各地区的源：返回 [{date, name, off}]。 */
export const SOURCES = Object.freeze({
  jp: {
    urls: () => ['https://holidays-jp.github.io/api/v1/date.json'],
    parse: (texts) => Object.entries(JSON.parse(texts[0])).filter(([d]) => /^\d{4}-\d{2}-\d{2}$/.test(d)).map(([date, name]) => ({ date, name: String(name), off: true })),
    builtin: () => Object.entries(BUILTIN.jp).map(([date, name]) => ({ date, name, off: true })),
  },
  cn: {
    urls: (year) => [year - 1, year, year + 1].map((y) => `https://raw.githubusercontent.com/NateScarlet/holiday-cn/master/${y}.json`),
    // 下一年的文件国务院公布前不存在（404），不算失败：能拿到几年算几年
    optional: true,
    parse: (texts) => texts.flatMap((t) => (JSON.parse(t).days || [])).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d?.date))
      .map((d) => ({ date: d.date, name: d.isOffDay ? String(d.name) : `${d.name}（补班）`, off: Boolean(d.isOffDay) })),
    builtin: () => BUILTIN.cn.map((d) => ({ date: d.date, name: d.off ? d.name : `${d.name}（补班）`, off: d.off })),
  },
});

export function createHolidays({ db, tz = 'Asia/Tokyo', fetchImpl = fetch, now = () => Date.now(), log = () => {} }) {
  for (const s of HOLIDAYS_MIGRATION.statements) db.exec(s);
  const save = (region, list, source) => writeTx(db, () => {
    db.prepare('DELETE FROM sora_holidays WHERE region=? AND source=?').run(region, source);
    const ins = db.prepare('INSERT OR REPLACE INTO sora_holidays (region, date, name, off_day, source) VALUES (?,?,?,?,?)');
    for (const h of list) ins.run(region, h.date, h.name.slice(0, 120), h.off ? 1 : 0, source);
  });
  // 内置兜底：库里这个地区一条都没有时先放进去（之后远端拉到的另存 source=remote，出数时远端优先）
  for (const [region, src] of Object.entries(SOURCES)) {
    if (!db.prepare("SELECT 1 FROM sora_holidays WHERE region=? AND source='builtin' LIMIT 1").get(region)) save(region, src.builtin(), 'builtin');
  }

  async function refreshRegion(region) {
    const src = SOURCES[region];
    const at = new Date(now()).toISOString();
    db.prepare('INSERT OR IGNORE INTO sora_holiday_sources (region) VALUES (?)').run(region);
    db.prepare('UPDATE sora_holiday_sources SET last_attempt_at=? WHERE region=?').run(at, region);
    try {
      const year = Number(new Date(now()).toISOString().slice(0, 4));
      const texts = [];
      const errors = [];
      for (const u of src.urls(year)) {
        try { texts.push(await fetchFeed(u, { fetchImpl })); } catch (e) { errors.push(`${u.split('/').pop()}：${e.message}`); if (!src.optional) throw e; }
      }
      if (!texts.length) throw new Error(errors.join('；') || '没有拿到数据');
      const list = src.parse(texts);
      if (!list.length) throw new Error('数据源返回了空表');
      save(region, list, 'remote');
      db.prepare('UPDATE sora_holiday_sources SET last_ok_at=?, last_error=NULL, count=? WHERE region=?').run(at, list.length, region);
      log(JSON.stringify({ event: 'sora_holidays_ok', region, count: list.length }));
    } catch (e) {
      const reason = String(e?.message || e).slice(0, 300);
      db.prepare('UPDATE sora_holiday_sources SET last_error=?, last_error_at=? WHERE region=?').run(reason, at, region);
      log(JSON.stringify({ event: 'sora_holidays_error', region, error: reason }));
    }
  }

  const prefs = (owner) => {
    const rows = Object.fromEntries(db.prepare('SELECT * FROM sora_holiday_prefs WHERE owner_user_id=?').all(owner).map((r) => [r.region, r]));
    return Object.entries(REGIONS).map(([region, name]) => ({ region, name, enabled: rows[region] ? Boolean(rows[region].enabled) : true, calendar_id: rows[region]?.calendar_id ?? null }));
  };
  const sources = () => Object.keys(REGIONS).map((region) => {
    const r = db.prepare('SELECT * FROM sora_holiday_sources WHERE region=?').get(region) || {};
    return { region, lastOkAt: r.last_ok_at ?? null, lastError: r.last_error ?? null, lastErrorAt: r.last_error_at ?? null, count: r.count ?? 0 };
  });

  const service = {
    settings: (owner) => ({ regions: prefs(owner), sources: sources() }),
    setSettings(owner, b = {}) {
      const regions = b.regions;
      if (!regions || typeof regions !== 'object' || Array.isArray(regions)) throw bad('regions 要写成 {jp:true, cn:false}');
      for (const [k, v] of Object.entries(regions)) {
        if (!REGIONS[k]) throw bad(`地区只能是 ${Object.keys(REGIONS).join('、')}`);
        if (typeof v !== 'boolean') throw bad('开关要是 true 或 false');
        db.prepare("INSERT INTO sora_holiday_prefs (owner_user_id, region, enabled) VALUES (?,?,?) ON CONFLICT(owner_user_id, region) DO UPDATE SET enabled=excluded.enabled, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')").run(owner, k, v ? 1 : 0);
      }
      return service.settings(owner);
    },
    /** 区间内的节假日（只读全天日程）。regions 不给就按本人设置。 */
    events(owner, { from, to, regions } = {}) {
      const lo = from ? String(from).slice(0, 10) : new Date(now() - 31 * 864e5).toISOString().slice(0, 10);
      const hi = to ? String(to).slice(0, 10) : new Date(now() + 400 * 864e5).toISOString().slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(lo) || !/^\d{4}-\d{2}-\d{2}$/.test(hi) || Number.isNaN(toMs(lo, tz))) throw bad('from／to 的日期格式不对');
      const p = prefs(owner);
      const want = regions || p.filter((x) => x.enabled).map((x) => x.region);
      const out = [];
      for (const region of want) {
        // 远端拉到过的年份用远端，其余年份用内置
        const remoteYears = new Set(db.prepare("SELECT DISTINCT substr(date,1,4) y FROM sora_holidays WHERE region=? AND source='remote'").all(region).map((r) => r.y));
        const calId = p.find((x) => x.region === region)?.calendar_id ?? null;
        for (const h of db.prepare('SELECT * FROM sora_holidays WHERE region=? AND date>=? AND date<? ORDER BY date').all(region, lo, hi)) {
          if (h.source === 'builtin' && remoteYears.has(h.date.slice(0, 4))) continue;
          out.push({ id: `holiday-${region}-${h.date}-${out.length}`, title: h.name, start_at: h.date, end_at: h.date, all_day: 1, kind: 'event', source: 'holiday',
            region, off_day: h.off_day, calendar: REGIONS[region], calendar_id: calId, readonly: true });
        }
      }
      // 两个地区同一天的同一个节日（日本「元日」＝中国「元旦」）只出一条，名字两个都写（sora-rest 12-01，ux 第 21 条：元旦／元日重复）
      const same = (n) => HOLIDAY_ALIAS[n] || n;
      const merged = [];
      for (const e of out.sort((a, b) => a.start_at.localeCompare(b.start_at))) {
        const twin = merged.find((m) => m.start_at === e.start_at && m.region !== e.region && same(m.title.split('／')[0]) === same(e.title) && e.off_day && m.off_day);
        if (twin) { if (!twin.title.split('／').includes(e.title)) twin.title += '／' + e.title; twin.regions = [...(twin.regions || [twin.region]), e.region]; continue; }
        merged.push(e);
      }
      return merged;
    },
    async refresh() { for (const region of Object.keys(SOURCES)) await refreshRegion(region); return sources(); },
    async tick() {
      const t = now();
      for (const region of Object.keys(SOURCES)) {
        const r = db.prepare('SELECT last_attempt_at FROM sora_holiday_sources WHERE region=?').get(region);
        if (!r?.last_attempt_at || Date.parse(r.last_attempt_at) + 24 * 3600e3 <= t) await refreshRegion(region);
      }
      return sources();
    },
    start(intervalMs = 60 * 60e3) {
      const timer = setInterval(() => { service.tick().catch(() => {}); }, intervalMs);
      timer.unref?.();
      const first = setTimeout(() => { service.tick().catch(() => {}); }, 45_000);
      first.unref?.();
      return () => { clearInterval(timer); clearTimeout(first); };
    },
  };
  return service;
}

export function holidayRoutes(host, holidays) {
  const r = new Hono();
  r.use('*', requireLogin(host));
  const me = (c) => c.get('userId');
  r.get('/', (c) => c.json({ items: holidays.events(me(c), c.req.query()) }));
  r.get('/settings', (c) => c.json(holidays.settings(me(c))));
  r.put('/settings', async (c) => { const b = await c.req.json().catch(() => null); if (!b || typeof b !== 'object') throw bad('请求内容不对'); return c.json(holidays.setSettings(me(c), b)); });
  r.post('/refresh', async (c) => c.json({ sources: await holidays.refresh() }));
  return r;
}
