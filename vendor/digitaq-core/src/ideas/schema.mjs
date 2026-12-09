// 灵感池的表（T-275）。一人一个池子，键＝宇点令牌（TYDD 统一登录）账号的 sub；Sora 和 Developer 看到同一份。
// 底子是 Sora 原来的 ideas 表（sora/modules/sora/server/ideas.mjs），改动：
//   owner_user_id → owner_sub（TEXT）；去掉 project_id、task_id、shared_with（App 自己的东西，不进共用池）；
//   status 的 converted 换成 planned（PM 做成方案卡，plan_ref 记工单号）；加 returned_from／return_note（打回灵感时记一句）；
//   加 origin（迁移来源，如 sora:12、developer:I-0003，迁移重跑不重复）、legacy（旧表里新表没有的字段，原样存 JSON）。
// 迁移号由宿主定：ideasMigration(n)（同 push 的 deliveryMigration）。

export const IDEA_KINDS = Object.freeze(['voice', 'text', 'link']);
export const IDEA_STATUSES = Object.freeze(['new', 'kept', 'planned', 'archived']);

export const IDEAS_TABLE_SQL = Object.freeze([
  `CREATE TABLE IF NOT EXISTS dq_idea (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_sub TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'text' CHECK (kind IN ('voice','text','link')),
  title TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  url TEXT,
  tags TEXT NOT NULL DEFAULT '[]',
  audio_path TEXT,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','kept','planned','archived')),
  plan_ref TEXT,
  returned_from TEXT,
  return_note TEXT NOT NULL DEFAULT '',
  insight TEXT NOT NULL DEFAULT '{}',
  ai_state TEXT NOT NULL DEFAULT 'pending' CHECK (ai_state IN ('pending','done','failed')),
  ai_tries INTEGER NOT NULL DEFAULT 0,
  ai_error TEXT NOT NULL DEFAULT '',
  ai_next_at TEXT,
  stt_state TEXT NOT NULL DEFAULT '',
  edited INTEGER NOT NULL DEFAULT 0,
  client_id TEXT,
  origin TEXT UNIQUE,
  legacy TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
)`,
  'CREATE INDEX IF NOT EXISTS dq_idea_owner ON dq_idea(owner_sub, status, id)',
  'CREATE INDEX IF NOT EXISTS dq_idea_ai ON dq_idea(ai_state, ai_next_at)',
  'CREATE UNIQUE INDEX IF NOT EXISTS dq_idea_client ON dq_idea(owner_sub, client_id) WHERE client_id IS NOT NULL',
]);

export function ideasMigration(version) {
  return Object.freeze({ version, tables: ['dq_idea'], statements: IDEAS_TABLE_SQL });
}

export function ensureIdeasSchema(db) {
  for (const s of IDEAS_TABLE_SQL) db.exec(s);
}
