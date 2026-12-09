// 协作系统 v57：只追加新表，不改既有表。见 docs/30 §5.1。
export const COLLAB_MIGRATION = Object.freeze({
  version: 57,
  tables: [
    'nweb_collab_state', 'nweb_collab_project', 'nweb_collab_idea',
    'nweb_collab_ticket', 'nweb_collab_step', 'nweb_collab_card',
    'nweb_collab_message', 'nweb_collab_line', 'nweb_collab_inbox',
    'nweb_collab_event', 'nweb_collab_op', 'nweb_collab_client_op',
    'nweb_collab_file', 'nweb_collab_token',
  ],
  statements: [
    `CREATE TABLE nweb_collab_state (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
    `CREATE TABLE nweb_collab_project (id TEXT PRIMARY KEY, name TEXT NOT NULL, note TEXT, conv_uid TEXT, sort INTEGER NOT NULL DEFAULT 0, archived_ms INTEGER, created_ms INTEGER NOT NULL, updated_ms INTEGER NOT NULL)`,
    `CREATE TABLE nweb_collab_idea (id TEXT PRIMARY KEY, num INTEGER NOT NULL UNIQUE, project_id TEXT, title TEXT NOT NULL, text TEXT NOT NULL, said TEXT NOT NULL, state TEXT NOT NULL, created_by TEXT NOT NULL, rev INTEGER NOT NULL, created_ms INTEGER NOT NULL, updated_ms INTEGER NOT NULL)`,
    `CREATE TABLE nweb_collab_ticket (id TEXT PRIMARY KEY, num INTEGER NOT NULL UNIQUE, project_id TEXT NOT NULL, type TEXT NOT NULL, flow TEXT NOT NULL, title TEXT NOT NULL, said TEXT NOT NULL, understanding TEXT NOT NULL, added TEXT NOT NULL, state TEXT NOT NULL, step_key TEXT, step_since_ms INTEGER, waiting TEXT, depends TEXT NOT NULL, next_note TEXT, from_idea TEXT, reach TEXT NOT NULL, lanes TEXT NOT NULL, rev INTEGER NOT NULL, created_ms INTEGER NOT NULL, updated_ms INTEGER NOT NULL, started_ms INTEGER, closed_ms INTEGER)`,
    `CREATE TABLE nweb_collab_step (ticket_id TEXT NOT NULL, pos INTEGER NOT NULL, key TEXT NOT NULL, name TEXT NOT NULL, owners TEXT NOT NULL, state TEXT NOT NULL, done_ms INTEGER, done_by TEXT, summary TEXT, artifact TEXT, PRIMARY KEY (ticket_id, pos))`,
    `CREATE TABLE nweb_collab_card (id TEXT PRIMARY KEY, num INTEGER NOT NULL UNIQUE, ticket_id TEXT NOT NULL, project_id TEXT NOT NULL, kind TEXT NOT NULL, body TEXT NOT NULL, state TEXT NOT NULL, rev INTEGER NOT NULL, notify TEXT NOT NULL, issued_ms INTEGER NOT NULL, push_handled_ms INTEGER, seen_ms INTEGER, answer TEXT, answered_ms INTEGER, reply_client_id TEXT, withdrawn_ms INTEGER, withdraw_reason TEXT)`,
    `CREATE TABLE nweb_collab_message (id TEXT PRIMARY KEY, num INTEGER NOT NULL UNIQUE, kind TEXT NOT NULL, ticket_id TEXT, project_id TEXT, text TEXT NOT NULL, created_ms INTEGER NOT NULL, read_ms INTEGER, retracted_ms INTEGER)`,
    `CREATE TABLE nweb_collab_line (msg_uid TEXT PRIMARY KEY, conv_uid TEXT NOT NULL, who TEXT NOT NULL, ctx_kind TEXT NOT NULL, ctx_id TEXT, project_id TEXT, input TEXT NOT NULL, text TEXT, created_ms INTEGER NOT NULL, recalled_ms INTEGER, inbox_seq INTEGER)`,
    `CREATE TABLE nweb_collab_inbox (seq INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, dedupe TEXT NOT NULL UNIQUE, ctx TEXT NOT NULL, payload TEXT NOT NULL, created_ms INTEGER NOT NULL, deliver_ms INTEGER NOT NULL, state TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, taken_ms INTEGER, taken_by TEXT, lease_until_ms INTEGER, done_ms INTEGER, result TEXT)`,
    `CREATE TABLE nweb_collab_event (id INTEGER PRIMARY KEY AUTOINCREMENT, at_ms INTEGER NOT NULL, actor TEXT NOT NULL, actor_ref TEXT, obj_kind TEXT NOT NULL, obj_id TEXT NOT NULL, action TEXT NOT NULL, detail TEXT)`,
    `CREATE TABLE nweb_collab_op (op_id TEXT PRIMARY KEY, route TEXT NOT NULL, body_hash TEXT NOT NULL, status INTEGER NOT NULL, response TEXT NOT NULL, created_ms INTEGER NOT NULL)`,
    `CREATE TABLE nweb_collab_client_op (client_id TEXT PRIMARY KEY, route TEXT NOT NULL, status INTEGER NOT NULL, response TEXT NOT NULL, created_ms INTEGER NOT NULL)`,
    `CREATE TABLE nweb_collab_file (id TEXT PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL, size INTEGER NOT NULL, path TEXT NOT NULL, created_ms INTEGER NOT NULL)`,
    `CREATE TABLE nweb_collab_token (id INTEGER PRIMARY KEY AUTOINCREMENT, digest TEXT NOT NULL UNIQUE, label TEXT, created_ms INTEGER NOT NULL, created_by INTEGER, last_used_ms INTEGER, revoked_ms INTEGER)`,
    `CREATE INDEX nweb_collab_ticket_project_state ON nweb_collab_ticket (project_id, state)`,
    `CREATE INDEX nweb_collab_card_state_issued ON nweb_collab_card (state, issued_ms)`,
    `CREATE INDEX nweb_collab_card_ticket ON nweb_collab_card (ticket_id)`,
    `CREATE INDEX nweb_collab_message_ticket_created ON nweb_collab_message (ticket_id, created_ms)`,
    `CREATE INDEX nweb_collab_message_read ON nweb_collab_message (read_ms)`,
    `CREATE INDEX nweb_collab_line_ctx_created ON nweb_collab_line (ctx_kind, ctx_id, created_ms)`,
    `CREATE INDEX nweb_collab_inbox_state_deliver ON nweb_collab_inbox (state, deliver_ms)`,
    `CREATE INDEX nweb_collab_event_obj_id ON nweb_collab_event (obj_id)`,
  ],
});

// v60（BT1，T-044）：工单的「几件事」清单与结单结果；已有工单记成「到升级时为止都看过」（read:T-…，同灵感的已读做法）；
// 回执的去处只给 Owner 看升级之后回执的（resultsShownFrom）。见 docs/30 变更。
export const COLLAB_MIGRATION_2 = Object.freeze({
  version: 60,
  tables: ['nweb_collab_ticket', 'nweb_collab_state'],
  verify: db => {
    const columns = db.prepare('PRAGMA table_info(nweb_collab_ticket)').all().map(column => column.name);
    return columns.includes('asks') && columns.includes('result');
  },
  statements: [
    `ALTER TABLE nweb_collab_ticket ADD COLUMN asks TEXT NOT NULL DEFAULT '[]'`,
    `ALTER TABLE nweb_collab_ticket ADD COLUMN result TEXT`,
    `INSERT OR IGNORE INTO nweb_collab_state (key,value) SELECT 'read:' || id, CAST(CAST(strftime('%s','now') AS INTEGER) * 1000 AS TEXT) FROM nweb_collab_ticket`,
    // Receipts acked before this point carried internal notes ("not shown in phase 1", docs/30 P7): only later acks are shown to the Owner.
    `INSERT OR IGNORE INTO nweb_collab_state (key,value) VALUES ('resultsShownFrom', CAST(CAST(strftime('%s','now') AS INTEGER) * 1000 AS TEXT))`,
  ],
});

// v61（T-075）：卡上直接上传的文件挂在卡上（card_id），密钥文件 secret=1：不给 Owner 回看，PM 确认收件后删。
export const COLLAB_MIGRATION_3 = Object.freeze({
  version: 61,
  tables: ['nweb_collab_file'],
  verify: db => {
    const columns = db.prepare('PRAGMA table_info(nweb_collab_file)').all().map(column => column.name);
    return columns.includes('card_id') && columns.includes('secret');
  },
  statements: [
    `ALTER TABLE nweb_collab_file ADD COLUMN card_id TEXT`,
    `ALTER TABLE nweb_collab_file ADD COLUMN secret INTEGER NOT NULL DEFAULT 0`,
  ],
});

// v62（T-080）：TestFlight 反馈的截图挂在工单上（ticket_id），工单详情里给 Owner 点开看。
export const COLLAB_MIGRATION_4 = Object.freeze({
  version: 62,
  tables: ['nweb_collab_file'],
  verify: db => db.prepare('PRAGMA table_info(nweb_collab_file)').all().some(column => column.name === 'ticket_id'),
  statements: [
    `ALTER TABLE nweb_collab_file ADD COLUMN ticket_id TEXT`,
  ],
});

// v63（T-088）：「看板进度」实时活动的推送令牌。kind=start 是 push-to-start 令牌（用来续开），
// kind=activity 是某个正在显示的实时活动的更新令牌（started_ms 记开始时间，到期前续开）。
export const COLLAB_MIGRATION_5 = Object.freeze({
  version: 63,
  tables: ['nweb_collab_live'],
  statements: [
    `CREATE TABLE nweb_collab_live (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('start','activity')), token TEXT NOT NULL, env TEXT NOT NULL CHECK(env IN ('sandbox','production')), topic TEXT NOT NULL, activity_id TEXT, started_ms INTEGER NOT NULL, updated_ms INTEGER NOT NULL, UNIQUE(kind, token))`,
  ],
});

// v64（T-092 进度简报；第 63 版归 T-088 实时活动）：只追加的工单变化日志、变化快照、简报存档（含已看过的历史）。
export const COLLAB_MIGRATION_6 = Object.freeze({
  version: 64,
  tables: ['nweb_collab_change', 'nweb_collab_snap', 'nweb_collab_digest'],
  statements: [
    `CREATE TABLE nweb_collab_change (id INTEGER PRIMARY KEY AUTOINCREMENT, at_ms INTEGER NOT NULL, ticket_id TEXT NOT NULL, project_id TEXT NOT NULL, kind TEXT NOT NULL, lane_id TEXT, from_v TEXT, to_v TEXT)`,
    `CREATE INDEX nweb_collab_change_at ON nweb_collab_change (at_ms)`,
    `CREATE TABLE nweb_collab_snap (ticket_id TEXT PRIMARY KEY, rev INTEGER NOT NULL, state TEXT NOT NULL, data TEXT NOT NULL)`,
    `CREATE TABLE nweb_collab_digest (id TEXT PRIMARY KEY, acct TEXT NOT NULL, range TEXT NOT NULL, from_ms INTEGER NOT NULL, to_ms INTEGER NOT NULL, gen_ms INTEGER NOT NULL, body TEXT NOT NULL, seen_ms INTEGER)`,
    `CREATE INDEX nweb_collab_digest_seen ON nweb_collab_digest (acct, seen_ms)`,
  ],
});

// v65 (T-122): additive ticket scheduling and progress fields.
const releaseColumns = ['release', 'release_from', 'workload', 'release_request', 'release_suggest'];
export const COLLAB_MIGRATION_7 = Object.freeze({
  version: 65,
  tables: ['nweb_collab_ticket'],
  verify: db => {
    const columns = db.prepare('PRAGMA table_info(nweb_collab_ticket)').all().map(column => column.name);
    return releaseColumns.every(column => columns.includes(column));
  },
  statements: releaseColumns.map(column => `ALTER TABLE nweb_collab_ticket ADD COLUMN ${column} TEXT`),
});

// v66 (T-122 follow-up): goal grouping, App build flag, the highest progress a ticket has reached.
const progressColumns = [['goal', 'TEXT'], ['app_build', 'INTEGER'], ['progress_max', 'INTEGER']];
export const COLLAB_MIGRATION_8 = Object.freeze({
  version: 66,
  tables: ['nweb_collab_ticket'],
  verify: db => {
    const columns = db.prepare('PRAGMA table_info(nweb_collab_ticket)').all().map(column => column.name);
    return progressColumns.every(([column]) => columns.includes(column));
  },
  statements: progressColumns.map(([column, type]) => `ALTER TABLE nweb_collab_ticket ADD COLUMN ${column} ${type}`),
});

// v67 (T-243): absent provenance stays unknown; do not backfill from `said`.
export const COLLAB_MIGRATION_9 = Object.freeze({
  version: 67,
  tables: ['nweb_collab_ticket'],
  verify: db => db.prepare('PRAGMA table_info(nweb_collab_ticket)').all().some(c => c.name === 'source'),
  statements: ["ALTER TABLE nweb_collab_ticket ADD COLUMN source TEXT NOT NULL DEFAULT 'unknown'"],
});

// v71 (T-333): which App and which screen a report is about; old tickets stay empty.
const placeColumns = ['app', 'screen'];
export const COLLAB_MIGRATION_10 = Object.freeze({
  version: 71,
  tables: ['nweb_collab_ticket'],
  verify: db => {
    const columns = db.prepare('PRAGMA table_info(nweb_collab_ticket)').all().map(column => column.name);
    return placeColumns.every(column => columns.includes(column));
  },
  statements: placeColumns.map(column => `ALTER TABLE nweb_collab_ticket ADD COLUMN ${column} TEXT`),
});
