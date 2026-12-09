// 协作环境变量，启动时读取。运行时 Owner 是否有效仍须由 access 层核验。
import { ConfigError } from '../config.mjs';
import productVersions from '../../product-versions.json' with { type: 'json' };
// T-272 pilot switch: projects whose advisor conversations get the "顾问继续做方案和原型" button; the first one receives the new tickets. Empty = off.
import advCont from '../../adv-cont.json' with { type: 'json' };

const raw = (env, key) => String(env[key] ?? '').trim();

function numberIn(env, key, min, max, fallback) {
  const value = raw(env, key);
  if (!value) return fallback;
  const n = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(n) || n < min || n > max) {
    throw new ConfigError(`环境变量 ${key} 必须是 ${min}–${max} 之间的整数`);
  }
  return n;
}

function parseOpsUrl(env) {
  const v = raw(env, 'NWEB_OPS_URL');
  if (!v) return null;
  if (!/^http:\/\/[A-Za-z0-9.-]+(:\d{1,5})?\/?$/.test(v)) throw new ConfigError('环境变量 NWEB_OPS_URL 必须是 http://主机:端口');
  return v;
}

export function parseCollabConfig(env) {
  const mode = raw(env, 'NWEB_COLLAB') || 'off';
  if (!['on', 'off'].includes(mode)) throw new ConfigError('环境变量 NWEB_COLLAB 只能是 on 或 off');
  const enabled = mode === 'on';
  const ownerId = numberIn(env, 'NWEB_COLLAB_OWNER', 1, Number.MAX_SAFE_INTEGER, null);
  if (enabled && (!ownerId || !raw(env, 'NWEB_PM_AGENT'))) {
    throw new ConfigError('启用 NWEB_COLLAB 需要 NWEB_COLLAB_OWNER 和 NWEB_PM_AGENT');
  }
  const intake = raw(env, 'NWEB_COLLAB_INTAKE') || 'inbox';
  if (!['inbox', 'agent'].includes(intake)) throw new ConfigError('环境变量 NWEB_COLLAB_INTAKE 只能是 inbox 或 agent');
  const tokens = raw(env, 'NWEB_COLLAB_PM_TOKEN').split(',').map((s) => s.trim()).filter(Boolean);
  if (tokens.length > 10 || tokens.some((s) => !/^nwcp_[A-Za-z0-9_-]{16,507}$/.test(s))) throw new ConfigError('环境变量 NWEB_COLLAB_PM_TOKEN 格式不正确或超过十个');
  return Object.freeze({ enabled, ownerId, intake, tokens: Object.freeze(tokens), asc: parseAscConfig(env), aiUsageFile: raw(env, 'NWEB_AI_USAGE_FILE') || null, quotaGuardFile: raw(env, 'NWEB_QUOTA_GUARD_FILE') || null, schedEtaFile: raw(env, 'NWEB_SCHED_ETA_FILE') || null, rulesDir: raw(env, 'NWEB_RULES_DIR') || null, opsUrl: parseOpsUrl(env), aiUsageNames: aiUsageNames(env),
    productVersions, advCont: Object.freeze({ projects: Object.freeze((advCont.projects ?? []).filter(p => typeof p === 'string' && /^[a-z0-9][a-z0-9-]{1,31}$/.test(p))) }), leaseSec: numberIn(env, 'NWEB_COLLAB_LEASE_SEC', 60, 3600, 600),
    pushMergeSec: numberIn(env, 'NWEB_COLLAB_PUSH_MERGE_SEC', 1, 300, 60) });
}

// AI 余量条里两个 Claude 账户的显示名，逗号分隔、按快照顺序；缺的用 Claude 1／Claude 2。
function aiUsageNames(env) {
  const l = raw(env, 'NWEB_AI_USAGE_NAMES').split(',').map((s) => s.trim());
  return Object.freeze(l.map((name, i) => name || `Claude ${i + 1}`));
}

// TestFlight 反馈（T-080）：配了密钥文件才启用；NWEB_ASC_APPS 形如 6836793539:tydd,6837637404:developer。
function parseAscConfig(env) {
  const keyFile = raw(env, 'NWEB_ASC_KEY_FILE');
  if (!keyFile) return null;
  const keyId = raw(env, 'NWEB_ASC_KEY_ID'), issuer = raw(env, 'NWEB_ASC_ISSUER');
  const apps = raw(env, 'NWEB_ASC_APPS').split(',').map((s) => s.trim()).filter(Boolean);
  if (!keyId || !issuer || !apps.length || apps.some((s) => !/^\d+:[a-z0-9][a-z0-9-]{1,31}$/.test(s))) {
    throw new ConfigError('NWEB_ASC_KEY_FILE 需要 NWEB_ASC_KEY_ID、NWEB_ASC_ISSUER 和格式为 应用ID:项目 的 NWEB_ASC_APPS');
  }
  return Object.freeze({ api: raw(env, 'NWEB_ASC_API') || 'https://api.appstoreconnect.apple.com', keyFile, keyId, issuer, webhookSecret: raw(env, 'NWEB_ASC_WEBHOOK_SECRET'),
    apps: new Map(apps.map((s) => s.split(':'))), pollSec: numberIn(env, 'NWEB_ASC_POLL_SEC', 60, 86400, 900) });
}
