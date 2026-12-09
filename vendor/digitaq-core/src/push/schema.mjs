// Host migration fragments.  The worker chooses the migration number and
// passes `deliveryMigration(version)` to server/db.mjs; keeping the statements
// here avoids delivery code silently creating tables during request handling.
// The names and columns intentionally match the existing NWEB nweb_push_* tables so
// an imported NWEB database keeps existing subscriptions and delivery state.
export const DELIVERY_SCHEMA_STATEMENTS = Object.freeze([
  `CREATE TABLE IF NOT EXISTS nweb_push_sub (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    ua TEXT NOT NULL DEFAULT '',
    lang TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    last_ok_at INTEGER,
    fail_count INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE INDEX IF NOT EXISTS nweb_push_sub_user ON nweb_push_sub(user_id)`,
  `CREATE TABLE IF NOT EXISTS nweb_push_apns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    token TEXT NOT NULL,
    env TEXT NOT NULL CHECK(env IN ('sandbox','production')),
    topic TEXT NOT NULL,
    device TEXT,
    lang TEXT,
    sora_enabled INTEGER CHECK(sora_enabled IS NULL OR sora_enabled IN (0,1)),
    upload_enabled INTEGER CHECK(upload_enabled IS NULL OR upload_enabled IN (0,1)),
    upload_start_minute INTEGER,
    upload_end_minute INTEGER,
    upload_time_zone TEXT,
    created_at INTEGER NOT NULL,
    last_ok_at INTEGER,
    fail_count INTEGER NOT NULL DEFAULT 0,
    next_attempt_at INTEGER NOT NULL DEFAULT 0,
    revision INTEGER NOT NULL DEFAULT 1,
    UNIQUE(token, topic, env)
  )`,
  `CREATE INDEX IF NOT EXISTS nweb_push_apns_user ON nweb_push_apns(user_id)`,
  `CREATE TABLE IF NOT EXISTS nweb_push_apns_upload_slot (
    device_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    local_date TEXT NOT NULL,
    slot INTEGER NOT NULL,
    sent_at INTEGER NOT NULL,
    PRIMARY KEY(device_id, user_id, local_date, slot)
  )`,
  `CREATE INDEX IF NOT EXISTS nweb_push_apns_upload_slot_time ON nweb_push_apns_upload_slot(sent_at)`,
]);

export function deliveryMigration(version) {
  if (!Number.isInteger(version) || version < 1) throw new TypeError('delivery migration version must be a positive integer');
  return { version, tables: ['nweb_push_sub','nweb_push_apns'], statements: [...DELIVERY_SCHEMA_STATEMENTS] };
}

