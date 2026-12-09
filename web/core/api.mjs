const jsonHeaders = { Accept: 'application/json' };

export class ApiError extends Error {
  constructor(message, status = 0, code = 'network_error', body = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

function getErrorMessage(body, fallback) {
  return body?.error?.message || body?.message || fallback;
}

export class ApiClient {
  constructor({ base = '' } = {}) {
    this.base = base.replace(/\/$/, '');
    this.aborters = new Set();
  }

  path(pathname) {
    return `${this.base}${pathname.startsWith('/') ? pathname : `/${pathname}`}`;
  }

  async request(pathname, options = {}) {
    const controller = new AbortController();
    this.aborters.add(controller);
    const headers = new Headers(options.headers || {});
    if (!headers.has('Accept')) headers.set('Accept', 'application/json');
    if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    let body = options.body;
    if (body && headers.get('Content-Type')?.includes('application/json') && typeof body !== 'string') {
      body = JSON.stringify(body);
    }
    try {
      const response = await fetch(this.path(pathname), {
        ...options,
        headers,
        body,
        credentials: 'include',
        signal: controller.signal,
      });
      const type = response.headers.get('content-type') || '';
      const payload = type.includes('application/json') ? await response.json() : await response.text();
      if (!response.ok) {
        throw new ApiError(getErrorMessage(payload, response.statusText || 'Request failed'), response.status, payload?.error?.code || 'request_failed', payload);
      }
      return payload;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (error?.name === 'AbortError') throw error;
      throw new ApiError(error?.message || 'Network request failed');
    } finally {
      this.aborters.delete(controller);
    }
  }

  stop() {
    for (const controller of this.aborters) controller.abort();
    this.aborters.clear();
  }

}
