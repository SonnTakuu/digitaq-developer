// 聊天模块的建表迁移（v40，只加不删；db.mjs 的 MIGRATIONS 里引用这一条）。设计说明见 05-聊天.md §2。
// 这个文件不能 import db.mjs（db.mjs 引用它）。
//
// 时间列一律毫秒（*_ms）。user_id / sender_id / uploader_id 都是 user.id，不建外键（和其他 nweb_ 表一致，级联在 store 层做）。

export const CHAT_MIGRATION = Object.freeze({
  version: 40,
  verify: (db) => ['nweb_chat_conv', 'nweb_chat_member', 'nweb_chat_msg', 'nweb_chat_file'].every((name) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name))),
  statements: [
    // 会话。type：dm 单聊 / group 群聊 / notify 通知 / assistant 家庭助手。
    // unique_key：单聊 dm:<小 user id>:<大 user id>、通知 notify:<user id>、助手 assistant:<user id>；群聊 NULL。
    //   UNIQUE 保证「两人之间只有一个单聊」「每人一个通知会话 / 助手会话」，并发创建也不会重复（INSERT … ON CONFLICT DO NOTHING）。
    // last_seq：会话里最后一条消息的 seq（发消息时 UPDATE … RETURNING 在同一个写事务里 +1，单调、不重复）。
    `CREATE TABLE IF NOT EXISTS nweb_chat_conv (
      id INTEGER PRIMARY KEY,
      uid TEXT NOT NULL UNIQUE,
      type TEXT NOT NULL CHECK (type IN ('dm', 'group', 'notify', 'assistant')),
      title TEXT,
      creator_id INTEGER,
      unique_key TEXT UNIQUE,
      last_seq INTEGER NOT NULL DEFAULT 0,
      last_msg_id INTEGER,
      created_ms INTEGER NOT NULL,
      updated_ms INTEGER NOT NULL
    )`,
    // 成员。退出 / 被移出不删行，记 left_ms（重新加入时复用这一行并重置）。
    // joined_seq：加入时会话的 last_seq，只看得到 seq > joined_seq 的消息（新成员看不到入群前的历史）。
    // last_read_seq：已读位置；marked_unread：手动「标为未读」。
    // hidden + clear_seq：「对自己删除会话」——从列表消失，seq ≤ clear_seq 的消息对自己不再可见；有新消息时 hidden 回到 0。
    // activity_ms：这个会话对该成员的最近活动时间（列表排序；新消息时所有活跃成员一起更新）。
    `CREATE TABLE IF NOT EXISTS nweb_chat_member (
      conv_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
      joined_ms INTEGER NOT NULL,
      joined_seq INTEGER NOT NULL DEFAULT 0,
      left_ms INTEGER,
      muted INTEGER NOT NULL DEFAULT 0,
      last_read_seq INTEGER NOT NULL DEFAULT 0,
      marked_unread INTEGER NOT NULL DEFAULT 0,
      hidden INTEGER NOT NULL DEFAULT 0,
      clear_seq INTEGER NOT NULL DEFAULT 0,
      activity_ms INTEGER NOT NULL,
      PRIMARY KEY (conv_id, user_id)
    ) WITHOUT ROWID`,
    `CREATE INDEX nweb_idx_chat_member_activity ON nweb_chat_member (user_id, activity_ms DESC, conv_id DESC)`,
    // 消息。sender_type：user（sender_id = user.id）/ system（sender_id NULL）/ assistant（sender_id NULL）。
    // kind：text / image / file / voice / card（通知卡片）/ system（群事件等，正文由前端字典按 card 里的 code 出）。
    // card：JSON。kind=card 时 {source, title, body, action?:{label?, url}}；kind=system 时 {code, actorId?, userIds?, title?}；
    //       助手回复时可带 {context:…}（不对外）。
    // voice_ms / waveform：语音时长（毫秒）与波形摘要（JSON 数组，0–255）；transcript：转写文本（语音）。
    // client_id：客户端生成的幂等键（同一 sender 唯一，部分唯一索引）。
    // edit_count / edited_ms：编辑；recalled_ms：撤回（对所有人；占位保留，正文、附件清空）。
    `CREATE TABLE IF NOT EXISTS nweb_chat_msg (
      id INTEGER PRIMARY KEY,
      uid TEXT NOT NULL UNIQUE,
      conv_id INTEGER NOT NULL,
      seq INTEGER NOT NULL,
      sender_type TEXT NOT NULL CHECK (sender_type IN ('user', 'system', 'assistant')),
      sender_id INTEGER,
      kind TEXT NOT NULL CHECK (kind IN ('text', 'image', 'file', 'voice', 'card', 'system')),
      body TEXT,
      reply_to_id INTEGER,
      file_id INTEGER,
      card TEXT,
      voice_ms INTEGER,
      waveform TEXT,
      transcript TEXT,
      client_id TEXT,
      edit_count INTEGER NOT NULL DEFAULT 0,
      edited_ms INTEGER,
      recalled_ms INTEGER,
      created_ms INTEGER NOT NULL,
      UNIQUE (conv_id, seq)
    )`,
    `CREATE UNIQUE INDEX nweb_idx_chat_msg_client ON nweb_chat_msg (sender_id, client_id) WHERE client_id IS NOT NULL`,
    // 「对自己删除」的单条消息。
    `CREATE TABLE IF NOT EXISTS nweb_chat_hidden (
      user_id INTEGER NOT NULL,
      msg_id INTEGER NOT NULL,
      PRIMARY KEY (user_id, msg_id)
    ) WITHOUT ROWID`,
    // 聊天的文件（图片、文件、语音）。归属是会话（conv_id），只有会话的活跃成员能取；不进 Memos 的 attachment 表。
    // msg_id：发出去之前是 NULL（上传后 24 小时没发出去的会被清掉）。uploader_id：助手 / 系统生成的文件是 NULL。
    `CREATE TABLE IF NOT EXISTS nweb_chat_file (
      id INTEGER PRIMARY KEY,
      uid TEXT NOT NULL UNIQUE,
      conv_id INTEGER NOT NULL,
      uploader_id INTEGER,
      kind TEXT NOT NULL CHECK (kind IN ('image', 'file', 'voice')),
      mime TEXT NOT NULL,
      filename TEXT NOT NULL,
      size INTEGER NOT NULL,
      reference TEXT NOT NULL,
      width INTEGER,
      height INTEGER,
      msg_id INTEGER,
      created_ms INTEGER NOT NULL
    )`,
    `CREATE INDEX nweb_idx_chat_file_unbound ON nweb_chat_file (msg_id, created_ms)`,
    // 每人每条语音的「已听」。
    `CREATE TABLE IF NOT EXISTS nweb_chat_heard (
      msg_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      heard_ms INTEGER NOT NULL,
      PRIMARY KEY (msg_id, user_id)
    ) WITHOUT ROWID`,
  ],
  // 全文索引：FTS5 + trigram 分词（中文、日文没有空格也能按子串找；至少 3 个字符）。node:sqlite 自带的 SQLite 编入了 FTS5
  // （查证结果见 05 §7）；万一某个构建没有，建表失败就跳过，搜索退回 LIKE（store/chat.mjs 启动时看表在不在）。
  run(db) {
    try {
      db.exec(`CREATE VIRTUAL TABLE nweb_chat_fts USING fts5(body, tokenize = 'trigram')`);
    } catch {
      // 没有 FTS5：不建，退回 LIKE。
    }
  },
});

const hasColumn = (db, table, column) => db.prepare(`PRAGMA table_info(${table})`).all().some((row) => row.name === column);
const addColumn = (db, table, column, definition) => { if (!hasColumn(db, table, column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`); };

// v41：聊天第二轮（05-聊天.md §17）。
// - 助手会话从「每人一个」改成「每人多个」：unique_key 的 UNIQUE 约束留在表上（改约束要重建表），助手会话一律写 NULL
//   （SQLite 的 UNIQUE 允许多个 NULL）。原来那一个助手会话保留，成为该用户的第一个助手会话。
// - 消息加一列 meta（JSON）：助手回复的附加标记，例如 {"incomplete":true}（Hermes 跑到步数上限，答复可能不完整）。
// - 「人」这一块的列表要按「与某人的单聊」查会话：unique_key 已有唯一索引，够用；成员表按 (user_id, activity) 已有索引。
export const CHAT_MIGRATION_2 = Object.freeze({
  version: 41,
  verify: (db) => hasColumn(db, 'nweb_chat_msg', 'meta') && hasColumn(db, 'nweb_chat_conv', 'agent_read_seq'),
  run: (db) => { addColumn(db, 'nweb_chat_msg', 'meta', 'TEXT'); addColumn(db, 'nweb_chat_conv', 'agent_read_seq', 'INTEGER NOT NULL DEFAULT 0'); },
  statements: [
    // 助手会话的 creator_id 记成会话的主人（第一轮建的是 NULL），之后按 (type, creator_id) 数每人的助手会话。
    `UPDATE nweb_chat_conv SET creator_id = (SELECT user_id FROM nweb_chat_member WHERE conv_id = nweb_chat_conv.id ORDER BY joined_ms LIMIT 1)
       WHERE type = 'assistant' AND creator_id IS NULL`,
    `UPDATE nweb_chat_conv SET unique_key = NULL WHERE type = 'assistant'`,
    `CREATE INDEX IF NOT EXISTS nweb_idx_chat_conv_type_creator ON nweb_chat_conv (type, creator_id)`,
    // Agent 通道（05 §18）：bot 对这个会话的已读位置（适配器取走更新后可前移，前端据此显示「已读」）。
    // Agent 通道的更新队列（落库，重启不丢）。update_id 由 nweb_chat_agent_state.next_id 分配（不用 rowid：
    // 表被清空后 rowid 会从 1 重来，破坏「单调递增」）。payload 是发给适配器的 JSON（不含文件内容）。
    `CREATE TABLE IF NOT EXISTS nweb_chat_agent_update (
      update_id INTEGER PRIMARY KEY,
      bot TEXT NOT NULL,
      type TEXT NOT NULL,
      payload TEXT NOT NULL,
      created_ms INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS nweb_chat_agent_update_bot ON nweb_chat_agent_update (bot, update_id)`,
    // 每个 bot 一行：已确认到哪（acked_id）、下一个 update_id、最近一次来取更新的时间（online 判断）。
    `CREATE TABLE IF NOT EXISTS nweb_chat_agent_state (
      bot TEXT PRIMARY KEY,
      acked_id INTEGER NOT NULL DEFAULT 0,
      next_id INTEGER NOT NULL DEFAULT 1,
      last_seen_ms INTEGER
    )`,
  ],
});

// v44（0.6.2）：语音转文字的状态（05-聊天.md §23）。只加列、加索引，不删不改原有的列。
// 转写的文字仍放在原来的 transcript 列（已经进全文索引、撤回时清空）；这里加的是状态与元数据：
//   stt_state：none（没排队：功能关着时收到的，或旧数据）| pending（排着队 / 等重试）| done（完成；文字可以为空 = 没有识别出内容）
//              | failed（重试用完或不可重试）| skipped（超过 NWEB_STT_MAX_SECONDS，没有自动转）。非语音消息为 NULL。
//   stt_lang：识别出的语言（小写代码，如 zh / ja / en；服务没给或认不出为 NULL）；stt_ms：状态最近一次变化的时间（毫秒）；
//   stt_attempts：已经调过几次转写服务（手动重试时清零）；stt_next_ms：pending 时下次可以尝试的时间（退避，重启后据此续跑）；
//   stt_error：failed / skipped 的原因代码（stt_timeout、stt_http_error、too_long…，见 05 §23.6；不存响应内容）。
// 旧数据：已有转写的语音记为 done，其余语音记为 none（不自动补转，成员可以手动点「转文字」）。
export const CHAT_MIGRATION_3 = Object.freeze({
  version: 44,
  verify: (db) => ['stt_state', 'stt_lang', 'stt_ms', 'stt_attempts', 'stt_next_ms', 'stt_error'].every((column) => hasColumn(db, 'nweb_chat_msg', column)),
  run: (db) => { addColumn(db, 'nweb_chat_msg', 'stt_state', 'TEXT'); addColumn(db, 'nweb_chat_msg', 'stt_lang', 'TEXT'); addColumn(db, 'nweb_chat_msg', 'stt_ms', 'INTEGER'); addColumn(db, 'nweb_chat_msg', 'stt_attempts', 'INTEGER NOT NULL DEFAULT 0'); addColumn(db, 'nweb_chat_msg', 'stt_next_ms', 'INTEGER'); addColumn(db, 'nweb_chat_msg', 'stt_error', 'TEXT'); },
  statements: [
    `UPDATE nweb_chat_msg SET stt_state = CASE WHEN transcript IS NOT NULL THEN 'done' ELSE 'none' END, stt_ms = created_ms
       WHERE kind = 'voice' AND recalled_ms IS NULL`,
    // 进程重启后把排着队的重新入队：只扫 pending 的（部分索引，平时几乎是空的）。
    `CREATE INDEX IF NOT EXISTS nweb_idx_chat_msg_stt_pending ON nweb_chat_msg (stt_next_ms, id) WHERE stt_state = 'pending'`,
  ],
});

// v45（0.6.5）：消息效果（05-聊天.md §24，iMessage 的「带效果发送」）。只加列，不删不改原有的列。
//   effect_kind：bubble | screen；effect_name：对应的效果名（枚举在 chat/effects.mjs，由 service 校验；这里不加 CHECK，
//   以后加效果不用重建表）。没有效果、旧数据为 NULL；撤回时清空。
export const CHAT_MIGRATION_4 = Object.freeze({
  version: 45,
  verify: (db) => hasColumn(db, 'nweb_chat_msg', 'effect_kind') && hasColumn(db, 'nweb_chat_msg', 'effect_name'),
  run: (db) => { addColumn(db, 'nweb_chat_msg', 'effect_kind', 'TEXT'); addColumn(db, 'nweb_chat_msg', 'effect_name', 'TEXT'); },
  statements: [
  ],
});

// v47: assistant session title and icon provenance.
export const CHAT_MIGRATION_6 = Object.freeze({
  version: 47,
  verify: (db) => ['icon', 'icon_color', 'title_source', 'icon_source'].every((column) => hasColumn(db, 'nweb_chat_conv', column)),
  run: (db) => { addColumn(db, 'nweb_chat_conv', 'icon', 'TEXT'); addColumn(db, 'nweb_chat_conv', 'icon_color', 'TEXT'); addColumn(db, 'nweb_chat_conv', 'title_source', "TEXT NOT NULL DEFAULT 'auto'"); addColumn(db, 'nweb_chat_conv', 'icon_source', "TEXT NOT NULL DEFAULT 'none'"); },
  statements: [
  ],
});

// The Board/PM bot identity is a host Chat column in the extracted build.
export const CHAT_MIGRATION_BOARD = Object.freeze({
  version: 52,
  verify: (db) => db.prepare('PRAGMA table_info(nweb_chat_conv)').all().some((column) => column.name === 'agent_bot'),
  run: (db) => {
    const has = db.prepare('PRAGMA table_info(nweb_chat_conv)').all().some((column) => column.name === 'agent_bot');
    if (!has) db.exec('ALTER TABLE nweb_chat_conv ADD COLUMN agent_bot TEXT');
  },
  statements: [
    `CREATE INDEX IF NOT EXISTS nweb_chat_conv_agent_bot ON nweb_chat_conv(agent_bot) WHERE agent_bot IS NOT NULL`,
  ],
});

// v53: message attention state.  `quiet` is persisted instead of being kept
// only in the delivery call, so every device can derive the same unread
// counts after a restart.  Existing ordinary messages remain ordinary (`0`);
// legacy system-origin rows are recovered as quiet below.
export const CHAT_MIGRATION_QUIET = Object.freeze({
  version: 53,
  verify: (db) => hasColumn(db, 'nweb_chat_msg', 'quiet'),
  run: (db) => {
    addColumn(db, 'nweb_chat_msg', 'quiet', 'INTEGER NOT NULL DEFAULT 0');
    // Older releases kept Supervisor's quiet decision only in the
    // collaboration descriptor.  Recover routine progress and early
    // judgment bounces when that table is already present; fresh installs
    // simply have no rows to update.
    const hasState = Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='nweb_collab_state'").get());
    if (hasState) {
      db.exec(`UPDATE nweb_chat_msg SET quiet = 1
        WHERE sender_type = 'system' OR kind = 'system'
           OR EXISTS (
             SELECT 1 FROM nweb_collab_state s
              WHERE s.key = ('sv:' || nweb_chat_msg.uid)
                AND json_valid(s.value)
                AND (json_extract(s.value, '$.kind') = 'progress'
                  OR (json_extract(s.value, '$.kind') = 'judgment'
                    AND coalesce(json_extract(s.value, '$.bounce'), 0) < 3))
           )`);
    } else {
      db.exec("UPDATE nweb_chat_msg SET quiet = 1 WHERE sender_type = 'system' OR kind = 'system'");
    }
  },
  statements: [],
});

const CHAT_VIDEO_UPLOADS = {
  version: 68,
  tables: ['nweb_chat_video_upload'],
  statements: [
    `CREATE TABLE IF NOT EXISTS nweb_chat_video_upload (
      id TEXT PRIMARY KEY, conv_id INTEGER NOT NULL, uploader_id INTEGER NOT NULL,
      name TEXT NOT NULL, size INTEGER NOT NULL, file_uid TEXT NOT NULL UNIQUE,
      reference TEXT NOT NULL, mask TEXT NOT NULL DEFAULT '0',
      done INTEGER NOT NULL DEFAULT 0, updated_ms INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS nweb_chat_video_expiry ON nweb_chat_video_upload(updated_ms) WHERE done=0`,
    `CREATE TRIGGER IF NOT EXISTS nweb_chat_video_forget AFTER DELETE ON nweb_chat_file
       BEGIN DELETE FROM nweb_chat_video_upload WHERE file_uid=OLD.uid; END`,
  ],
};

export const CHAT_MIGRATIONS = Object.freeze([CHAT_VIDEO_UPLOADS,
  CHAT_MIGRATION, CHAT_MIGRATION_2, CHAT_MIGRATION_3,
  CHAT_MIGRATION_4, CHAT_MIGRATION_6, CHAT_MIGRATION_BOARD, CHAT_MIGRATION_QUIET,
]);
