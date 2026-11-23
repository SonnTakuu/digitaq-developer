export class OutboundError extends Error {
  constructor(code, message = code) { super(message); this.code = code; }
}

export function parseOutboundUrl(text, { allowHttp = false } = {}) {
  let url;
  try { url = new URL(text); } catch { throw new OutboundError('bad_url', 'URL 无效'); }
  if (!['https:', ...(allowHttp ? ['http:'] : [])].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new OutboundError('bad_url', 'URL 不符合要求');
  return url;
}

export function createOutbound({ fetchImpl = fetch } = {}) {
  return { fetch: fetchImpl, async request(url, options = {}) { return fetchImpl(url, { redirect: 'error', ...options }); } };
}
