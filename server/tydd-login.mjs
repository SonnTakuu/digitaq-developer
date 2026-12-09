// 「用 TYDD 登录」与跨 App 接口（login-hub，产品决定：TYDD 当家庭中心，一次登录三处通用）。共用代码在 digitaq-core（vendor/）。
// 配置（都给齐才开；默认关）：DEV_TYDD_URL、DEV_TYDD_LOGIN=on、DEV_TYDD_CLIENT_ID、DEV_TYDD_CLIENT_SECRET；要 NWEB_SECRET_KEY 或实例密钥。
// 首次用 TYDD 登录：按 TYDD 身份（sub）找绑定过的账号；没有就按邮箱、用户名认已有账号并绑上（T-275）；都认不出才新建普通账号。
// 跨 App：GET /api/connect/v1/my-due（Sora 读）——Bearer 是 TYDD 发的访问令牌（范围 tickets:read，用 TYDD 公钥验），
//   令牌主人绑定的本地账号是看板主人时，回在等他处理的卡（截止日＝发卡当天，Dev 的卡没有截止日字段）。
import { Hono } from 'hono';
import { randomBytes } from 'node:crypto';
import { createOidcClient, createOidcLinks, OidcLoginError } from '#digitaq-core/oidc/client.mjs';
import { clientRoutes } from '#digitaq-core/oidc/client-routes.mjs';
import { RP_TABLE_SQL } from '#digitaq-core/oidc/client.mjs';
import { seal, open } from './secret-box.mjs';
import { hashPassword } from './password.mjs';

export const TYDD_LOGIN_MIGRATION = Object.freeze({ version: 1301, statements: [...RP_TABLE_SQL] });

export function tyddLoginConfig(env = process.env, { publicOrigin = '' } = {}) {
  const url = String(env.DEV_TYDD_URL || '').trim().replace(/\/+$/, '');
  return { url, enabled: env.DEV_TYDD_LOGIN === 'on' && /^https?:\/\//.test(url) && Boolean(env.DEV_TYDD_CLIENT_ID), clientId: env.DEV_TYDD_CLIENT_ID || '', clientSecret: env.DEV_TYDD_CLIENT_SECRET || null, redirectUri: `${publicOrigin}/api/auth/sso/callback` };
}

const day = (ms, tz = 'Asia/Tokyo') => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(ms));

export function mountTyddLogin(host, { cfg, fetchImpl = globalThis.fetch, log = () => {} } = {}) {
  const { app, db, store, sessions, config } = host;
  host.authIdps = [];
  if (!cfg.enabled || !config.secretKey) return null;
  const key = config.secretKey;
  for (const s of RP_TABLE_SQL) db.exec(s);
  const client = createOidcClient({ issuer: cfg.url, clientId: cfg.clientId, clientSecret: cfg.clientSecret, redirectUri: cfg.redirectUri, scopes: ['openid', 'profile', 'offline_access'], fetchImpl });
  const links = createOidcLinks({ db, client, secrets: { seal: (t, aad) => seal(key, t, aad), open: (t, aad) => open(key, t, aad) } });
  // 显示名取品牌用语（素材库 web/brand-terms.json：brand.pass「宇点令牌」，产品决定 定稿）；前端对 id tydd 另按 brand.login.* 画两行入口
  host.authIdps = [{ id: 'tydd', title: '宇点令牌' }];
  host.tyddLinks = links; // T-275：灵感池的远程客户端用它换他的宇点令牌访问令牌
  const users = store.users;
  async function resolveUser({ claims }) {
    const linked = links.bySub(claims.sub);
    if (linked) {
      const u = users.getById(linked.user_id);
      if (!u || u.disabled) throw new OidcLoginError('login_forbidden');
      return u.id;
    }
    // 首次用宇点令牌登录：先按邮箱、再按用户名认出已有的 Developer 账号，把 sub 绑上去（该账号还没连过别的宇点令牌才行）；认不出才新建。
    const em = String(claims.email || '').trim().toLowerCase();
    const un = String(claims.preferred_username || '').trim();
    const hit = (em && db.prepare("SELECT id FROM user WHERE lower(email)=? AND row_status='NORMAL' LIMIT 2").all(em)) || [];
    const byName = un ? users.getAuth(un) : null;
    const cand = hit.length === 1 ? hit[0].id : byName && !byName.disabled ? byName.id : null;
    if (cand && !links.byUser(cand)) { log(JSON.stringify({ event: 'tydd_account_bound', userId: cand })); return cand; }
    const base = String(claims.preferred_username || `tydd${claims.sub}`).replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 28) || `tydd${claims.sub}`;
    const passwordHash = await hashPassword(randomBytes(24).toString('base64url'));
    for (const name of [base, `${base}-tydd`, `${base}-tydd${claims.sub}`]) {
      try { const u = users.create({ username: name, displayName: String(claims.name || name).slice(0, 64), passwordHash, role: users.count() === 0 ? 'admin' : 'user' }); log(JSON.stringify({ event: 'tydd_account_created', userId: u.id })); return u.id; }
      catch (e) { if (e?.code !== 'username_taken') throw e; }
    }
    throw new OidcLoginError('sso_account_create_failed');
  }
  app.route('/api/auth/sso', clientRoutes({ Hono, client, links, resolveUser,
    startSession: (c, uid) => sessions.start(c, uid, users.getById(uid)?.role ?? 'user'),
    currentUserId: (c) => sessions.current(c)?.userId ?? null, cookieSecure: config.cookieSecure, log: (x) => log(JSON.stringify(x)) }));

  // 跨 App：分给我的、有截止日的工单（Sora 显示成只读列表）。
  app.get('/api/connect/v1/my-due', async (c) => {
    const raw = /^Bearer\s+(\S+)$/i.exec(c.req.header('authorization') || '')?.[1];
    if (!raw) return c.json({ error: { code: 'unauthenticated', message: '要宇点令牌的访问令牌' } }, 401);
    let p;
    try { p = await client.verifyAccessToken(raw, { scope: 'tickets:read' }); } catch (e) { return c.json({ error: { code: e.code || 'bad_token', message: e.message } }, e.status || 401); }
    const local = links.bySub(p.sub);
    const ownerId = config.collab?.ownerId ?? null;
    if (!local || !ownerId || local.user_id !== ownerId) return c.json({ items: [] });
    const rows = db.prepare(`SELECT c.num AS cnum, c.kind, c.issued_ms, t.num AS tnum, t.title FROM nweb_collab_card c JOIN nweb_collab_ticket t ON t.id=c.ticket_id
      WHERE c.state='pending' ORDER BY c.issued_ms LIMIT 200`).all();
    return c.json({ items: rows.map((r) => ({ id: `T-${r.tnum}`, card: r.cnum, title: r.title, kind: r.kind, due: day(r.issued_ms), state: 'waiting', url: `${config.publicOrigin}/#t=${r.tnum}` })) });
  });
  return { client, links };
}
