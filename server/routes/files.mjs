import { Readable } from 'node:stream';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { AppError, apiError } from '../errors.mjs';
import { decideType, isInlineType, sanitizeFilename } from '../store/filetype.mjs';

export const MAX_ATTACHMENT_BYTES = 30 * 1024 * 1024;
export const safeContentType = (value) => {
  const type = String(value || '').toLowerCase().split(';')[0].trim();
  return ['text/html', 'text/javascript', 'application/javascript', 'image/svg+xml'].includes(type) ? 'application/octet-stream' : (type || 'application/octet-stream');
};
export const wantsThumbnail = (query) => query?.thumbnail === 'true';

export function parseRange(header, size) {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(String(header).trim());
  if (!match || (match[1] === '' && match[2] === '')) return null;
  let start;
  let end;
  if (match[1] === '') {
    const length = Number(match[2]);
    if (!Number.isInteger(length) || length < 1) return 'invalid';
    start = Math.max(0, size - length); end = size - 1;
  } else {
    start = Number(match[1]); end = match[2] === '' ? size - 1 : Math.min(Number(match[2]), size - 1);
  }
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start >= size || start > end) return 'invalid';
  return { start, end };
}

const safeName = (name) => String(name ?? 'file').replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
const present = (row) => ({ id: row.uid, filename: row.filename, type: row.type, size: row.size, createdAt: new Date(Number(row.created_ts) * 1000).toISOString(), memoId: row.memo_id ?? null });

function requireUserId(c, requireViewer) {
  if (requireViewer) {
    const viewer = requireViewer(c);
    return Number(typeof viewer === 'object' ? viewer.userId ?? viewer.id : viewer);
  }
  const userId = c.get('userId');
  if (userId == null) throw new AppError(401, 'unauthenticated', '请先登录');
  return Number(userId);
}

export function attachmentRoutes({ store, requireViewer } = {}) {
  if (!store?.attachments) throw new TypeError('attachmentRoutes requires store.attachments');
  const router = new Hono();
  router.use('*', async (c, next) => { try { requireUserId(c, requireViewer); await next(); } catch (error) { if (error instanceof AppError) return apiError(c, error.status, error.code, error.message); throw error; } });
  const withErrors = (fn) => async (c) => {
    try { return await fn(c, requireUserId(c, requireViewer)); }
    catch (error) { if (error instanceof AppError) return apiError(c, error.status, error.code, error.message, error.headers, error.extra); throw error; }
  };
  const upload = bodyLimit({ maxSize: MAX_ATTACHMENT_BYTES, onError: (c) => apiError(c, 413, 'too_large', '附件太大了') });

  router.post('/', upload, withErrors(async (c, userId) => {
    const contentType = c.req.header('content-type') || '';
    const form = contentType.toLowerCase().startsWith('multipart/form-data') ? await c.req.formData().catch(() => null) : null;
    const item = form?.get('file');
    const bytes = item && typeof item.arrayBuffer === 'function' ? Buffer.from(await item.arrayBuffer()) : Buffer.from(await c.req.arrayBuffer());
    if (!bytes.length || bytes.length > MAX_ATTACHMENT_BYTES) throw new AppError(413, 'too_large', '附件太大了');
    const claimed = item?.type || contentType.split(';', 1)[0] || 'application/octet-stream';
    const filename = sanitizeFilename(item?.name || c.req.header('x-filename') || 'file.bin', claimed);
    const type = decideType({ claimed, filename, bytes });
    if (!type) throw new AppError(400, 'unsupported_type', '不支持这个文件类型');
    const attachment = store.attachments.create({ creatorId: userId, filename, type, bytes, template: store.instance?.storage?.().filepathTemplate });
    return c.json({ attachment: present(attachment) }, 201);
  }));

  router.get('/', withErrors(async (c, userId) => {
    const items = store.attachments.listOwn(userId, { unused: c.req.query('unused') === '1' }).map(present);
    return c.json({ items, nextCursor: null });
  }));

  router.get('/:uid', withErrors(async (c, userId) => {
    const row = store.attachments.get(c.req.param('uid'));
    if (!row || Number(row.creator_id) !== userId) throw new AppError(404, 'not_found', '找不到这个附件，或者你看不到它');
    const file = store.attachments.open(row);
    if (!file) throw new AppError(404, 'not_found', '找不到这个附件，或者你看不到它');
    const range = parseRange(c.req.header('range'), file.size);
    const headers = {
      'content-type': row.type || 'application/octet-stream', 'accept-ranges': 'bytes', 'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY', 'cache-control': 'private, no-store', 'content-security-policy': "default-src 'none'",
    };
    if (!isInlineType(row.type)) headers['content-disposition'] = `attachment; filename="${safeName(row.filename)}"; filename*=UTF-8''${encodeURIComponent(row.filename)}`;
    if (range === 'invalid') return new Response(null, { status: 416, headers: { ...headers, 'content-range': `bytes */${file.size}` } });
    const span = range ?? { start: 0, end: file.size - 1 };
    const length = file.size ? span.end - span.start + 1 : 0;
    headers['content-length'] = String(length);
    if (range) headers['content-range'] = `bytes ${span.start}-${span.end}/${file.size}`;
    const body = length ? file.read(span.start, span.end) : null;
    return new Response(body && Buffer.isBuffer(body) ? body : body ? Readable.toWeb(body) : null, { status: range ? 206 : 200, headers });
  }));

  router.delete('/:uid', withErrors(async (c, userId) => {
    const row = store.attachments.get(c.req.param('uid'));
    if (!row || Number(row.creator_id) !== userId) throw new AppError(404, 'not_found', '找不到这个附件，或者你看不到它');
    store.attachments.remove(row.uid);
    return c.json({ ok: true });
  }));
  return router;
}

