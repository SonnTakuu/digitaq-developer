// 灵感池（T-275）：按宇点令牌账号一份，宿主＝Sora，Developer 远程。接口约定见 kit-staging/handover/T-275-灵感共用/接口约定.md。
export { IDEA_KINDS, IDEA_STATUSES, IDEAS_TABLE_SQL, ideasMigration, ensureIdeasSchema } from './schema.mjs';
export { createIdeas, presentIdea, fallbackTitle, subDir, MAX_AUDIO, AUDIO_EXT } from './service.mjs';
export { ideasRoutes, ideasAuth, IDEAS_V1 } from './routes.mjs';
export { createIdeasClient } from './client.mjs';
export { fetchPage, extractPage, ideaPrompt, cleanIdeaReply } from './ai.mjs';
export { migrateIdeas, backupDb } from './migrate.mjs';
