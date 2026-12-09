import { prepareInstance as corePrepareInstance } from '../vendor/digitaq-core/src/app-base/instance.mjs';
import { loadRuntime } from '../config/runtime.mjs';
export * from '../vendor/digitaq-core/src/app-base/instance.mjs';
// 宿主接线：core 的 prepareInstance 必须收 loadRuntime，这里补上宿主默认值，调用方不变。
export const prepareInstance = (db, inputConfig = {}, options = {}) => corePrepareInstance(db, inputConfig, { loadRuntime, ...options });
