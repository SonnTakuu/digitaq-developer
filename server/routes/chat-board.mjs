import { Hono } from 'hono';
import { chatRoutes } from './chat.mjs';
import { apiError } from '../errors.mjs';

// Developer only exposes the PM conversation surface. The full source Chat
// service remains reusable for NWEB, but DM/group/family-assistant
// routes are not mounted in this product.
const ALLOWED = [
  /^\/conversations(?:\/[^/]+)?$/,
  /^\/conversations\/[^/]+\/messages(?:\/[^/]+)?$/,
  /^\/conversations\/[^/]+\/messages\/[^/]+\/(?:transcribe|heard)$/,
  /^\/conversations\/[^/]+\/(?:read|view)$/,
  /^\/conversations\/[^/]+\/voice$/,
  /^\/messages\/[^/]+\/transcribe$/,
  /^\/conversations\/[^/]+\/files(?:\/[^/]+)?$/,
  /^\/conversations\/[^/]+\/video-uploads\/[^/]+(?:\/parts\/[^/]+|\/complete)?$/,
  /^\/files\/[^/]+$/,
  /^\/events$/,
  /^\/presence$/,
  /^\/unread$/,
  /^\/recent$/,
  /^\/me$/,
  /^\/search$/,
];

export function boardChatRoutes(deps) {
  const full = chatRoutes(deps);
  const router = new Hono();
  router.use('*', async (c, next) => {
    const path = c.req.path.replace(/^\/api\/chat(?=\/|$)/, '') || '/';
    if (!ALLOWED.some((pattern) => pattern.test(path))) return apiError(c, 404, 'not_found', '没有这个接口');
    await next();
  });
  router.route('/', full);
  return router;
}

