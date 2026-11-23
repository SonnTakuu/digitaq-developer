import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { apiError, AppError } from '../../../../server/errors.mjs';
import { requireLogin, requireAdmin, requireSession } from '../../../../server/auth.mjs';
import { MAX_VOICE_BYTES } from '../../../../server/chat/voice.mjs';
import { FILE_LIMIT } from '../collab/files.mjs';
import { readAiUsage } from '../collab/ai-usage.mjs';

const json = async c => {
  const b = await c.req.json().catch(() => null);
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw new AppError(400, 'bad_request', '请求格式不对');
  return b;
};
export function collabRoutes(deps) {
  const { collab } = deps;
  const { access, store, service } = collab;
  const r = new Hono();
  r.use('*', async (c, next) => {
    if (!access.enabled()) return apiError(c, 404, 'not_found', '没有这个接口');
    await next();
  });
  const regularBody = bodyLimit({ maxSize: 256 * 1024, onError: c => apiError(c, 413, 'too_large', '请求太大了') });
  const uploadBody = bodyLimit({ maxSize: 4 * FILE_LIMIT, onError: c => apiError(c, 413, 'too_large', '文件太大了') });
  const draftAudio = bodyLimit({ maxSize: MAX_VOICE_BYTES, onError: c => apiError(c, 413, 'too_large', '录音太大了') });
  r.use('*', (c, next) => (c.req.method === 'POST' && c.req.path === '/api/collab/draft-transcription' ? draftAudio : c.req.method === 'POST' && c.req.path.endsWith('/upload') ? uploadBody : regularBody)(c, next));
  r.use('*', requireLogin(deps));
  r.use('*', async (c, next) => {
    if (!access.allowed(c.get('userId'))) return apiError(c, 404, 'not_found', '没有这个接口');
    if (!['GET', 'HEAD'].includes(c.req.method)) return requireSession()(c, next);
    await next();
  });
  const etag = (c, fn) => {
    const value = fn();
    const tag = `"${store.version()}"`;
    c.header('etag', tag);
    if (c.req.header('if-none-match') === tag) return c.body(null, 304);
    return c.json(value);
  };
  r.get('/', c => c.json(collab.bootstrap()));
  r.get('/ai-usage', c => deps.config.collab.aiUsageFile ? c.json(readAiUsage(deps.config.collab.aiUsageFile, deps.config.collab.aiUsageNames)) : apiError(c, 404, 'not_found', '没有这个接口'));
  // ?since=<version>: only what changed after that version (T-097); without it, or when it cannot be told, the whole board.
  r.get('/board', c => etag(c, () => {
    const q = c.req.query();
    return q.since != null && /^\d{1,15}$/.test(q.since) ? service.boardSince(q, Number(q.since)) : service.board(q);
  }));
  r.get('/tickets/:id', c => etag(c, () => collab.detail(c.req.param('id'))));
  r.get('/tickets', c => c.json(service.list('tickets', { ...c.req.query(), state: 'done' })));
  r.get('/cards', c => c.json(service.list('cards', { ...c.req.query(), state: 'answered' })));
  r.post('/draft-transcription', async c => {
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    return c.json(await deps.chat.transcribeDraft(c.get('userId'), bytes, c.req.raw.signal));
  });
  r.post('/cards/:id/reply', async c => c.json(service.replyCard(c.req.param('id'), await json(c))));
  // Upload reply: multipart with clientId, rev, optional text and one or more `file` parts.
  r.post('/cards/:id/upload', async c => {
    const form = await c.req.parseBody({ all: true });
    const parts = [form.file].flat().filter(f => f && typeof f === 'object' && 'arrayBuffer' in f);
    const files = await Promise.all(parts.map(async f => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })));
    return c.json(collab.uploadReply(c.req.param('id'), { clientId: form.clientId, rev: Number(form.rev), files, text: form.text || undefined }));
  });
  r.post('/ideas', async c => c.json(service.createIdea(await json(c)), 201));
  r.get('/ideas/:id', c => etag(c, () => collab.ideaDetail(c.req.param('id'))));
  r.get('/ideas', c => c.json(service.list('ideas', c.req.query())));
  r.post('/ideas/:id/action', async c => c.json(service.ideaAction(c.req.param('id'), await json(c))));
  r.get('/files/:fileId', c => {
    const f = collab.files.owner(c.req.param('fileId'));
    const attach = f.upload && !f.type.startsWith('image/') ? { 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}` } : {};
    return new Response(f.bytes, { headers: { 'content-type': f.type, 'cache-control': 'private', 'x-content-type-options': 'nosniff', ...attach } });
  });
  // Owner can see intake progress without changing the PM listener lease.
  r.get('/inbox', c => {
    const rows = store.db.prepare('SELECT seq, kind, ctx, state, created_ms FROM nweb_collab_inbox ORDER BY seq DESC LIMIT 100').all();
    return c.json({ items: rows.map(row => ({ seq: row.seq, kind: row.kind, ctx: JSON.parse(row.ctx),
      state: row.state, createdAt: new Date(row.created_ms).toISOString() })) });
  });
  r.get('/lines', c => c.json(collab.listLines(c.req.query())));
  // PM activity for the Owner's chat (dots, progress, steps): summaries per conversation, full steps per inbox item.
  r.get('/activity', c => { c.header('cache-control', 'no-store'); return c.json(collab.activity.forConv(c.req.query())); });
  r.get('/activity/:seq', c => { c.header('cache-control', 'no-store'); return c.json(collab.activity.detail(c.req.param('seq'))); });
  r.post('/read', async c => c.json(collab.read(await json(c))));
  return r;
}

export function adminCollabRoutes(deps) {
  const r = new Hono();
  const access = deps.collab.access;
  r.use('*', bodyLimit({ maxSize: 256 * 1024, onError: c => apiError(c, 413, 'too_large', '请求太大了') }));
  r.use('*', async (c, next) => {
    if (!access.enabled()) return apiError(c, 404, 'not_found', '没有这个接口');
    await next();
  });
  r.use('*', requireLogin(deps));
  r.use('*', requireAdmin());
  r.get('/tokens', c => c.json({ items: access.listTokens(), env: { pm: deps.config.collab?.tokens?.length ?? 0 } }));
  r.post('/tokens', requireSession(), async c => {
    const result = access.mint((await json(c)).label, c.get('userId'));
    c.header('cache-control', 'no-store');
    return c.json(result, 201);
  });
  r.delete('/tokens/:id', requireSession(), c => c.json(access.revoke(Number(c.req.param('id')))));
  return r;
}
