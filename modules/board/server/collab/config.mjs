// 协作环境变量，启动时读取。运行时 Owner 是否有效仍须由 access 层核验。
import { ConfigError } from '../config.mjs';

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
  return Object.freeze({ enabled, ownerId, intake, tokens: Object.freeze(tokens), asc: parseAscConfig(env), aiUsageFile: raw(env, 'NWEB_AI_USAGE_FILE') || null, aiUsageNames: aiUsageNames(env), digestProjects: digestProjects(env),
    leaseSec: numberIn(env, 'NWEB_COLLAB_LEASE_SEC', 60, 3600, 600),
    pushMergeSec: numberIn(env, 'NWEB_COLLAB_PUSH_MERGE_SEC', 1, 300, 60) });
}

function digestProjects(env) {
  const entries = raw(env, 'NWEB_COLLAB_DIGEST_PROJECTS').split(',').map(s => s.trim()).filter(Boolean);
  const projects = entries.map(s => {
    const colon = s.indexOf(':');
    const key = s.slice(0, colon).trim(), label = s.slice(colon + 1).trim();
    if (colon < 0 || !/^[a-z0-9][a-z0-9-]{1,31}$/.test(key) || !label) {
      throw new ConfigError('环境变量 NWEB_COLLAB_DIGEST_PROJECTS 须为逗号分隔的 key:显示名');
    }
    return Object.freeze([key, label]);
  });
  if (new Set(projects.map(p => p[0])).size !== projects.length) {
    throw new ConfigError('环境变量 NWEB_COLLAB_DIGEST_PROJECTS 项目键不能重复');
  }
  return Object.freeze(projects);
}

// AI 余量条里两个 Claude 账户的显示名，逗号分隔、按快照顺序；缺的用 Claude 1／Claude 2。
function aiUsageNames(env) {
  const l = raw(env, 'NWEB_AI_USAGE_NAMES').split(',').map((s) => s.trim());
  return Object.freeze([0, 1].map((i) => l[i] || `Claude ${i + 1}`));
}

// TestFlight 反馈（T-080）：配了密钥文件才启用；NWEB_ASC_APPS 形如 1234567890:example-app,1234567891:example-tool。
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
