const hasCol = (db, table, col) => db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col);
const hasTable = (db, table) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table));
// 日历补齐（T-316，11-30）：地点（文字＋可选经纬度）、链接、时区、自定义重复（RRULE＋例外日＋单次改过的实例）、
// 出发提醒的路程、外部附件链接；多个提醒与附件各一张新表。只加列和表，可重复跑。
// 单次改过的实例＝events 里另一行：recur_parent_id 指向整条重复，recurrence_id＝这一次原来的开始时刻。
export const EVENT_COLUMNS = Object.freeze([
  ['location', "TEXT NOT NULL DEFAULT ''"], ['geo_lat', 'REAL'], ['geo_lon', 'REAL'], ['url', "TEXT NOT NULL DEFAULT ''"], ['tz', 'TEXT'],
  ['rrule', 'TEXT'], ['exdates', "TEXT NOT NULL DEFAULT '[]'"], ['recur_parent_id', 'INTEGER'], ['recurrence_id', 'TEXT'],
  ['travel_minutes', 'INTEGER'], ['travel_buffer', 'INTEGER'], ['travel_estimate', 'INTEGER'], ['travel_sent_for', 'TEXT'],
  ['attach_links', "TEXT NOT NULL DEFAULT '[]'"],
]);
const eventAlarms = `CREATE TABLE IF NOT EXISTS sora_event_alarms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_user_id INTEGER NOT NULL,
  event_id INTEGER NOT NULL,
  minutes INTEGER,
  at TEXT,
  sent_for TEXT,
  source TEXT NOT NULL DEFAULT 'manual',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
)`;
const eventAttachments = `CREATE TABLE IF NOT EXISTS sora_event_attachments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_user_id INTEGER NOT NULL,
  event_id INTEGER NOT NULL,
  attachment_uid TEXT NOT NULL,
  filename TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL DEFAULT '',
  size INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'manual',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
)`;
const EVENT_INDEXES = [
  'CREATE INDEX IF NOT EXISTS sora_event_alarms_event ON sora_event_alarms(event_id)',
  'CREATE INDEX IF NOT EXISTS sora_event_attachments_event ON sora_event_attachments(event_id)',
  'CREATE INDEX IF NOT EXISTS events_recur_parent ON events(owner_user_id, recur_parent_id)',
];
/** 给 events 补新列、建提醒与附件表；events 还没建时只建新表。可重复调用。 */
export function ensureEventSchema(db) {
  db.exec(eventAlarms); db.exec(eventAttachments);
  if (hasTable(db, 'events')) for (const [col, type] of EVENT_COLUMNS) if (!hasCol(db, 'events', col)) db.exec(`ALTER TABLE events ADD COLUMN ${col} ${type}`);
  for (const s of EVENT_INDEXES) if (!s.includes(' ON events(') || hasTable(db, 'events')) db.exec(s);
}
