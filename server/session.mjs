import { createSessions as coreCreateSessions } from '../vendor/digitaq-core/src/app-base/session.mjs';
import { createSessionStore, publicSessionId } from './store/sessions.mjs';
export * from '../vendor/digitaq-core/src/app-base/session.mjs';
// 宿主接线：会话存取由宿主注入（core createSessions 契约），调用方不变。
export const createSessions = (deps) => coreCreateSessions({ createSessionStore, publicSessionId, ...deps });
