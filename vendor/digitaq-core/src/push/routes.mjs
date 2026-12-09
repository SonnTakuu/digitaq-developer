import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { PushError, TEST_ID_RE } from './push.mjs';

function apiError(c, status, code, message) {
  return c.json({ error: { code, message } }, status);
}

function defaultViewer(c) {
  const userId = c.get('userId');
  if (userId === undefined || userId === null) throw new PushError('unauthenticated', 401, '请先登录');
  return { id: Number(userId), isAdmin: Boolean(c.get('isAdmin')) };
}

/**
 * Mount the unchanged push HTTP contract under `/api/push`:
 * subscribe/unsubscribe, native APNs registration, device listing/removal,
 * and the rate-limited test notification.  The host supplies authentication
 * through `requireViewer`; it may return an account object or just an id.
 */
export function deliveryRoutes({ push, config = {}, requireViewer = defaultViewer } = {}) {
  if (!push) throw new TypeError('deliveryRoutes requires push');
  const router = new Hono();
  router.use('*', async (c, next) => {
    const managesDevices = c.req.path.includes('/devices') || c.req.path.endsWith('/unsubscribe');
    if (!push.enabled && !c.req.path.includes('/apns/') && !managesDevices) return apiError(c, 503, 'push_disabled', '推送功能没有开启');
    await next();
  });

  const auth = async (c, next) => {
    try {
      const viewer = await requireViewer(c);
      c.set('deliveryViewer', viewer);
      c.set('deliveryUserId', Number(typeof viewer === 'object' ? viewer.id ?? viewer.userId : viewer));
      await next();
    } catch (error) {
      if (error instanceof PushError) return apiError(c, error.status, error.code, error.message);
      return apiError(c, 401, 'unauthenticated', '请先登录');
    }
  };
  router.use('*', auth);
  router.use('/apns/*', async (c, next) => {
    const origin = c.req.header('origin');
    // Same origins the /api/* write check accepts (NWEB_EXTRA_ORIGINS → config.extraOrigins): the App loads the public https domain.
    const allowed = [config.publicOrigin, ...(config.corsOrigins ?? []), ...(config.extraOrigins ?? [])].filter(Boolean);
    if (origin && allowed.length && !allowed.includes(origin)) return apiError(c, 403, 'forbidden', '请从本站登记设备');
    await next();
  });

  const handle = (fn) => async (c) => {
    try { return await fn(c); } catch (error) {
      if (error instanceof PushError) return apiError(c, error.status, error.code, error.message);
      throw error;
    }
  };
  const small = bodyLimit({ maxSize: 8 * 1024, onError: (c) => apiError(c, 413, 'too_large', '提交的内容太大了') });
  const json = (c) => c.req.json().catch(() => null);
  const userId = (c) => Number(c.get('deliveryUserId'));

  router.post('/subscribe', small, handle(async (c) => {
    const result = push.subscribe(userId(c), await json(c), { ua: c.req.header('user-agent') || '' });
    return c.json({ device: result.device }, result.created ? 201 : 200);
  }));

  router.post('/unsubscribe', small, handle(async (c) => {
    const body = await json(c);
    const result = push.unsubscribe(userId(c), body?.endpoint);
    return c.json({ ok: true, removed: result.removed });
  }));

  router.post('/apns/subscribe', small, handle(async (c) => {
    const result = push.subscribeApns(userId(c), await json(c));
    return c.json({ device: result.device }, result.created ? 201 : 200);
  }));
  router.post('/apns/unsubscribe', small, handle(async (c) => {
    const result = push.unsubscribeApns(userId(c), await json(c));
    return c.json({ ok: true, removed: result.removed });
  }));

  router.get('/devices', handle((c) => c.json({ items: push.listDevices(userId(c)), nextCursor: null })));
  router.delete('/devices/:id', handle((c) => {
    const id = c.req.param('id');
    if (!/^(?:apns:)?[1-9]\d{0,15}$/.test(id)) return apiError(c, 404, 'device_not_found', '没有这台设备');
    push.removeDevice(userId(c), id.startsWith('apns:') ? id : Number(id));
    return c.json({ ok: true });
  }));

  router.post('/test', small, handle(async (c) => {
    const text = await c.req.text();
    let testId;
    if (text.trim() !== '') {
      let body;
      try { body = JSON.parse(text); } catch { body = null; }
      if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some((key) => key !== 'testId')) {
        return apiError(c, 400, 'bad_request', '请求体只能是 {testId}');
      }
      testId = body.testId;
      if (testId !== undefined && !(typeof testId === 'string' && TEST_ID_RE.test(testId))) {
        return apiError(c, 400, 'bad_request', 'testId 只能是 8–64 位字母、数字、下划线或连字符');
      }
    }
    return c.json(await push.sendTest(userId(c), { testId }));
  }));

  return router;
}

