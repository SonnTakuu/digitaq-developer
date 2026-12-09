// 灵感池的宿主路由（T-275）。Sora 服务端挂在 /api/ideas/v1；错误抛 AppError，由宿主的 onError 变成 { error: { code, message } }。
//   GET    /                ?status=active|planned|archived|all  → { items: [idea] }
//   GET    /meta            → { stt }
//   POST   /                { kind?, body?, url?, client_id? }  → 201 idea
//   POST   /voice           ?client_id=  请求体＝录音（audio/*）  → 201 idea
//   GET    /:id             → idea
//   PATCH  /:id             { title?, summary?, body?, tags?, status? }  → idea
//   DELETE /:id             → { ok, id }
//   POST   /:id/plan        { ref: 'T-275' }  → idea（new／kept → planned）
//   POST   /:id/return      { note? }  → idea（planned → kept，returned_from＝原工单号）
//   POST   /:id/retry       → idea
//   GET    /:id/audio       → 录音原文件
import { Hono } from 'hono';
import { AppError } from '../errors.mjs';
import { MAX_AUDIO } from './service.mjs';

export const IDEAS_V1 = '/api/ideas/v1';

/**
 * 认人：Authorization: Bearer <宇点令牌访问令牌> → 向 TYDD 验（core oidc 的 client.verifyAccessToken，JWKS 验签）取 sub；
 * 没带 Bearer 时用宿主自己的会话：sessionSub(c) → 本人连着的宇点令牌 sub（Sora：会话 userId → dq_oidc_link.sub），没连的回 null。
 * scope：要求令牌带的范围；null＝任何 TYDD 发的有效访问令牌都认（TYDD 现在还没有 ideas 范围，见接口约定）。
 */
export function ideasAuth({ verifyAccessToken, sessionSub = () => null, scope = null }) {
  return async (c) => {
    const m = /^Bearer\s+(\S+)$/i.exec(c.req.header('authorization') || '');
    if (m) {
      const payload = await verifyAccessToken(m[1], scope ? { scope } : {});
      if (!payload?.sub) throw new AppError(401, 'bad_token', '访问令牌无效或已过期');
      return String(payload.sub);
    }
    const sub = await sessionSub(c);
    if (!sub) throw new AppError(401, 'unauthenticated', '请先用宇点令牌登录');
    return String(sub);
  };
}

export function ideasRoutes({ ideas, auth }) {
  const r = new Hono();
  r.use('*', async (c, next) => { c.set('ideasSub', await auth(c)); await next(); });
  const me = (c) => c.get('ideasSub');
  const num = (c) => { const v = Number(c.req.param('id')); if (!Number.isSafeInteger(v) || v <= 0) throw new AppError(404, 'not_found', '找不到这条灵感'); return v; };
  const body = async (c) => { const b = await c.req.json().catch(() => null); if (!b || typeof b !== 'object' || Array.isArray(b)) throw new AppError(400, 'bad_request', '请求内容不对'); return b; };
  const optBody = async (c) => { const b = await c.req.json().catch(() => ({})); return b && typeof b === 'object' && !Array.isArray(b) ? b : {}; };

  r.get('/', (c) => c.json({ items: ideas.list(me(c), { status: c.req.query('status') || 'active' }) }));
  r.get('/meta', (c) => c.json(ideas.meta()));
  r.post('/', async (c) => c.json(ideas.create(me(c), await body(c)), 201));
  r.post('/voice', async (c) => {
    const mime = (c.req.header('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!mime.startsWith('audio/')) throw new AppError(400, 'bad_request', '只收录音');
    if (Number(c.req.header('content-length') || 0) > MAX_AUDIO) throw new AppError(413, 'too_large', '录音太长了');
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    return c.json(ideas.createVoice(me(c), { bytes, mime, clientId: c.req.query('client_id') }), 201);
  });
  r.get('/:id', (c) => c.json(ideas.get(me(c), num(c))));
  r.patch('/:id', async (c) => c.json(ideas.update(me(c), num(c), await body(c))));
  r.delete('/:id', (c) => c.json(ideas.remove(me(c), num(c))));
  r.post('/:id/plan', async (c) => c.json(ideas.plan(me(c), num(c), await body(c))));
  r.post('/:id/return', async (c) => c.json(ideas.returnIdea(me(c), num(c), await optBody(c))));
  r.post('/:id/retry', (c) => c.json(ideas.retry(me(c), num(c))));
  r.get('/:id/audio', (c) => {
    const { bytes, mime } = ideas.audio(me(c), num(c));
    return new Response(bytes, { headers: { 'content-type': mime, 'cache-control': 'private, no-store' } });
  });
  return r;
}
