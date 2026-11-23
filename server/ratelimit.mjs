export function createLimiter({ max, windowMs, now = Date.now, maxKeys = 10_000 }) {
  const hits = new Map();
  const recent = (key) => {
    const t = now();
    const values = (hits.get(key) ?? []).filter((at) => t - at < windowMs);
    if (values.length) hits.set(key, values); else hits.delete(key);
    return values;
  };
  const blocked = (key) => {
    const values = recent(key);
    return values.length < max ? 0 : Math.max(1, windowMs - (now() - values[0]));
  };
  const hit = (key) => {
    const values = recent(key); values.push(now()); hits.set(key, values);
    if (hits.size > maxKeys) for (const old of hits.keys()) { hits.delete(old); if (hits.size <= maxKeys) break; }
  };
  return { blocked, hit, reset: (key) => hits.delete(key), size: () => hits.size };
}

export function clientAddr(c, trustProxy) {
  if (trustProxy) {
    const forwarded = c.req.header('x-forwarded-for');
    const value = forwarded?.split(',').map((item) => item.trim()).filter(Boolean).at(-1);
    if (value && value.length <= 64) return value;
  }
  return c.env?.incoming?.socket?.remoteAddress ?? 'unknown';
}

export function addrPrefixOf(addr) {
  if (typeof addr !== 'string') return null;
  const value = addr.replace(/^::ffff:/i, '');
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.\d{1,3}$/.exec(value);
  if (v4) return `${v4[1]}.${v4[2]}.${v4[3]}.0/24`;
  if (value.includes(':')) return `${value.split('::')[0].split(':').filter(Boolean).slice(0, 3).join(':')}::/48`;
  return null;
}
