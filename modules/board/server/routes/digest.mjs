import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { AppError, apiError } from '../../../../server/errors.mjs';
import { requireLogin, requireSession } from '../../../../server/auth.mjs';

const json = async c => {
  const value = await c.req.json().catch(() => null);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AppError(400, 'bad_request', '请求格式不对');
  return value;
};

// T-092: Owner (session) or PM token. The Owner account keeps its own lastSeenDigestAt; the PM token has its own too.
// Draft and prose are PM-token only.
export function digestRoutes(deps) {
  const { collab } = deps;
  const { access, digest } = collab;
  const r = new Hono();
  const login = requireLogin(deps);
  r.use('*', async (c, next) => {
    if (!access.enabled()) return apiError(c, 404, 'not_found', '没有这个接口');
    if (/^Bearer\s/i.test(c.req.header('authorization') ?? '')) {
      const token = access.matchToken(c.req.header('authorization'));
      if (!token.ok) return apiError(c, 401, 'bad_token', '令牌不对');
      c.set('digestActor', { pm: true, acct: digest.acctOf(null) });
      return next();
    }
    return login(c, next);
  });
  r.use('*', async (c, next) => {
    if (!c.get('digestActor')) {
      if (!access.allowed(c.get('userId'))) return apiError(c, 404, 'not_found', '没有这个接口');
      c.set('digestActor', { pm: false, acct: digest.acctOf(c.get('userId')) });
      if (c.req.method !== 'GET') return requireSession()(c, next);
    }
    await next();
  });
  r.use('*', bodyLimit({ maxSize: 64 * 1024, onError: c => apiError(c, 413, 'too_large', '请求太大了') }));
  const pmOnly = (c, next) => c.get('digestActor').pm ? next() : apiError(c, 404, 'not_found', '没有这个接口');
  const nocache = c => c.header('cache-control', 'no-store');
  r.get('/', c => { nocache(c); return c.json(digest.get(c.get('digestActor').acct, c.req.query('range') ?? 'since')); });
  r.post('/seen', async c => c.json(digest.seen(c.get('digestActor').acct, (await json(c)).id)));
  r.get('/history/days', c => c.json(digest.days(c.get('digestActor').acct)));
  r.get('/history', c => c.json(digest.history(c.get('digestActor').acct, c.req.query('day'))));
  r.get('/draft', pmOnly, c => { nocache(c); return c.json(digest.draft()); });
  r.put('/:id/prose', pmOnly, async c => c.json(digest.putProse(c.req.param('id'), await json(c))));
  r.all('/*', c => apiError(c, 404, 'not_found', '没有这个接口'));
  return r;
}
