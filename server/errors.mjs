// Host error contract shared by every module.
export function apiError(c, status, code, message, headers, extra) {
  if (headers) for (const [key, value] of Object.entries(headers)) c.header(key, value);
  return c.json({ error: { code, message, ...(extra ?? {}) } }, status);
}

export class AppError extends Error {
  constructor(status, code, message, headers, extra) {
    super(message);
    this.status = status;
    this.code = code;
    this.headers = headers;
    this.extra = extra;
  }
}

export const notFound = (what = 'post') => (what === 'user'
  ? new AppError(404, 'user_not_found', '没有这个用户')
  : what === 'attachment'
    ? new AppError(404, 'not_found', '找不到这个附件，或者你看不到它')
    : new AppError(404, 'not_found', '这条动态不存在，或者你看不到它'));
export const badRequest = (code, message) => new AppError(400, code, message);
export const forbidden = (message = '你没有权限做这件事') => new AppError(403, 'forbidden', message);
