import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { apiError } from '../../../../server/errors.mjs';

// App Store Connect webhook: public URL, authenticated only by the x-apple-signature HMAC.
export function ascRoutes({ collab }) {
  const r = new Hono();
  r.post('/webhook', bodyLimit({ maxSize: 64 * 1024, onError: c => apiError(c, 413, 'too_large', '请求太大了') }), async c => {
    if (!collab.feedback.webhookEnabled) return apiError(c, 404, 'not_found', '没有这个接口');
    return c.json(await collab.feedback.webhook(await c.req.text(), c.req.header('x-apple-signature')));
  });
  return r;
}
