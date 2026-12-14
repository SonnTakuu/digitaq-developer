import { createHash, verify } from 'node:crypto';
import { get } from 'node:http';
import { AppError } from '../../../../server/errors.mjs';

function unavailable(reason) {
  return new AppError(503, 'owners_unavailable', '暂时无法确认接单人', { 'cache-control': 'no-store' },
    { status: 'unavailable', reason });
}

// No redirects, credentials, proxy, conditional requests or retries. Bound the
// whole body, including chunked responses and peers that trickle bytes.
function download(url) {
  return new Promise((resolve, reject) => {
    const req = get(url, { agent: false, headers: { 'cache-control': 'no-cache' } }, res => {
      res.on('error', () => reject(unavailable('断源')));
      if (res.statusCode !== 200) return req.destroy(unavailable('断源'));
      const chunks = [];
      let size = 0;
      res.on('data', chunk => {
        size += chunk.length;
        if (size > 65536) return req.destroy(unavailable('坏包'));
        chunks.push(chunk);
      });
      res.on('end', () => resolve(Buffer.concat(chunks)));
    });
    const timeout = () => req.destroy(unavailable('超时'));
    const connect = setTimeout(timeout, 2000);
    const total = setTimeout(timeout, 4000);
    req.on('socket', socket => socket.once('connect', () => clearTimeout(connect)));
    req.on('error', err => reject(err instanceof AppError ? err : unavailable('断源')));
    req.on('close', () => { clearTimeout(connect); clearTimeout(total); });
  });
}

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
function decode(bytes, config) {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const envelope = JSON.parse(text);
  // Three string pairs only. JSON.parse silently collapses duplicate keys.
  if (text.replace(/\\./g, '').split('"').length !== 13) throw unavailable('坏包');
  if (!record(envelope) || Object.keys(envelope).sort().join() !== 'kid,payload,sig') throw unavailable('坏包');
  const { kid, payload, sig } = envelope;
  if (kid !== config.kid) throw unavailable('错源');
  if (typeof payload !== 'string' || typeof sig !== 'string') throw unavailable('坏包');
  const signature = Buffer.from(sig, 'base64');
  if (signature.length !== 64 || signature.toString('base64') !== sig || !verify(null, Buffer.from(payload), config.publicKey, signature)) {
    throw unavailable('验签失败');
  }
  const { expires_at, issued_at, owners, schema, seq, source } = JSON.parse(payload);
  if (source !== config.source) throw unavailable('错源');
  if (schema !== 'board-owners/1' || !Number.isSafeInteger(seq) || seq < 1 || !record(owners) ||
      !Number.isSafeInteger(issued_at) || !Number.isSafeInteger(expires_at) || expires_at - issued_at !== 600) {
    throw unavailable('坏包');
  }
  for (const [id, seat] of Object.entries(owners)) {
    if (!/^T-[0-9]+$/.test(id) || typeof seat !== 'string' || !/^vl-[123]$/.test(seat)) throw unavailable('坏包');
  }
  // Rebuild canonical JSON to reject duplicate, unknown and unsorted keys.
  const sorted = Object.fromEntries(Object.keys(owners).sort().map(id => [id, owners[id]]));
  if (payload !== JSON.stringify({ expires_at, issued_at, owners: sorted, schema, seq, source })) throw unavailable('坏包');
  return { owners, seq, issued_at, expires_at, hash: createHash('sha256').update(payload).digest('hex') };
}

export async function readDirectOwners(config, store) {
  if (config.reason) throw unavailable(config.reason);
  if (!config.watermark || !config.publicKey) throw unavailable('配置错误');
  // Pin reuse across modes is invalid even if both the configured public key
  // and the signature were swapped. Keep bindings independent of sequence state.
  const binding = `releaseOwnerPin:${config.fingerprint}`;
  function checkBinding() {
    const mode = store.getState(binding);
    if (mode !== null && mode !== config.mode) throw unavailable('配置错误');
    return mode;
  }
  try { checkBinding(); }
  catch (err) { throw err instanceof AppError ? err : unavailable('断源'); }
  const bytes = await download(config.url);
  let snapshot;
  try { snapshot = decode(bytes, config); }
  catch (err) { throw err instanceof AppError ? err : unavailable('坏包'); }
  const { seq, hash, issued_at, expires_at, owners } = snapshot;
  // Persist no owner data. Recheck binding atomically after network I/O.
  try {
    store.tx(() => {
      const now = Math.floor(store.now() / 1000);
      if (expires_at <= now || issued_at > now + 60) throw unavailable('过期');
      if (checkBinding() === null) store.setState(binding, config.mode);
      const mark = store.getState(config.watermark);
      if (mark !== null) {
        if (!Number.isSafeInteger(mark.seq) || mark.seq < 1 || !/^[0-9a-f]{64}$/.test(mark.hash)) throw unavailable('坏包');
        if (seq < mark.seq) throw unavailable('旧版重放');
        if (seq === mark.seq && hash !== mark.hash) throw unavailable('版本冲突');
        if (seq === mark.seq) return;
      }
      store.setState(config.watermark, { seq, hash });
    });
  } catch (err) { throw err instanceof AppError ? err : unavailable('断源'); }
  return { seq, lookup: id => Object.hasOwn(owners, id) ? { status: 'owner', seat: owners[id], seq } : { status: 'unassigned', seq } };
}
