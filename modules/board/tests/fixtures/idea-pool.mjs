// T-275：测试里的「Sora 灵感池」——对端是 digitaq-core 的灵感宿主（进程内、真的 HTTP 请求形状），宇点令牌 tok-<sub> 认成 sub。
// poolFamily()：起一个接了这个池子的看板宿主；他（owner）的宇点令牌已存好（sub=1）。down() 模拟池子连不上。
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Hono } from 'hono';
import { hostFamily } from './host.mjs';
import { AppError } from '#digitaq-core/errors.mjs';
import { createIdeas, ideasRoutes, ideasAuth, IDEAS_V1 } from '#digitaq-core/ideas/index.mjs';

export const SORA = 'https://sora.test';

export async function poolFamily(opts = {}) {
  const keep = { ...process.env };
  const realFetch = globalThis.fetch;
  const dir = mkdtempSync(join(tmpdir(), 'dq-sora-pool-'));
  const ideas = createIdeas({ db: new DatabaseSync(':memory:'), dataDir: dir, page: async () => null });
  const app = new Hono();
  app.onError((e, c) => (e instanceof AppError ? c.json({ error: { code: e.code, message: e.message } }, e.status) : c.json({ error: { code: 'internal' } }, 500)));
  const verifyAccessToken = async (raw) => { if (!raw.startsWith('tok-')) throw new AppError(401, 'bad_token', 'x'); return { sub: raw.slice(4) }; };
  app.route(IDEAS_V1, ideasRoutes({ ideas, auth: ideasAuth({ verifyAccessToken, sessionSub: () => null }) }));
  const state = { down: false };
  globalThis.fetch = (url, init = {}) => {
    const u = new URL(url);
    if (u.origin !== SORA) return realFetch(url, init);
    if (state.down) throw new TypeError('fetch failed');
    const { signal, ...rest } = init; return app.request(u.pathname + u.search, rest);
  };
  Object.assign(process.env, { DEV_IDEAS_URL: SORA, DEV_TYDD_URL: 'https://tydd.test', DEV_TYDD_LOGIN: 'on', DEV_TYDD_CLIENT_ID: 'dev', DEV_TYDD_CLIENT_SECRET: 's' });
  const fam = await hostFamily(opts);
  const ownerId = fam.db.prepare("SELECT id FROM user WHERE username='owner'").get().id;
  fam.app.tyddLinks.link(ownerId, '1', { accessToken: 'tok-1', refreshToken: null, expiresAt: Math.floor(Date.now() / 1000) + 3600 });
  const close = () => {
    globalThis.fetch = realFetch;
    for (const k of Object.keys(process.env)) if (!(k in keep)) delete process.env[k];
    Object.assign(process.env, keep);
    fam.close(); rmSync(dir, { recursive: true, force: true });
  };
  return { fam, ideas, state, close };
}
