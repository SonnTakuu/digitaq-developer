import { randomBytes } from 'node:crypto';

// OpenAI-compatible speech-to-text bridge.  The bridge is deliberately a
// narrow transport: queueing, message state and authorization belong to the
// host.  Tests can inject `fetchImpl` or use createSttStub; no test path needs
// a network connection.

export const STT_DEFAULTS = Object.freeze({
  model: 'whisper-1',
  timeoutMs: 900_000,
  maxSeconds: 300,
});
export const STT_MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
export const STT_MAX_TEXT_CHARS = 20_000;

export class SttError extends Error {
  constructor(code, { retryable = false, status = null, cause = undefined } = {}) {
    super(`语音转文字失败：${code}`, cause ? { cause } : undefined);
    this.name = 'SttError';
    this.code = code;
    this.retryable = retryable;
    this.status = status;
  }
}

const WHISPER_LANG = Object.freeze({
  english: 'en', chinese: 'zh', japanese: 'ja', korean: 'ko', cantonese: 'yue', french: 'fr', german: 'de', spanish: 'es', italian: 'it',
  portuguese: 'pt', russian: 'ru', arabic: 'ar', hindi: 'hi', thai: 'th', vietnamese: 'vi', indonesian: 'id', malay: 'ms', turkish: 'tr',
  dutch: 'nl', polish: 'pl', ukrainian: 'uk', swedish: 'sv', finnish: 'fi', norwegian: 'no', danish: 'da', greek: 'el', czech: 'cs',
  hebrew: 'he', persian: 'fa', tagalog: 'tl', mongolian: 'mn', tibetan: 'bo', uyghur: 'ug', hungarian: 'hu', romanian: 'ro',
});

export function normalizeLang(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim().toLowerCase();
  if (WHISPER_LANG[text]) return WHISPER_LANG[text];
  return /^[a-z]{2,3}(?:-[a-z0-9]{2,8})?$/.test(text) ? text : null;
}

const MULTIPART_EXT = Object.freeze({
  'audio/mp4': 'm4a',
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
  'audio/mpeg': 'mp3',
});

function asBytes(bytes) {
  if (bytes instanceof Uint8Array) return Buffer.from(bytes);
  if (bytes instanceof ArrayBuffer) return Buffer.from(bytes);
  if (ArrayBuffer.isView(bytes)) return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  throw new TypeError('STT audio bytes must be a byte array');
}

/** Build the exact multipart body expected by the OpenAI transcription API. */
export function buildMultipart(fields, file, boundary = `----delivery${randomBytes(12).toString('hex')}`) {
  if (!file || typeof file.mime !== 'string' || typeof file.filename !== 'string') throw new TypeError('STT file metadata is incomplete');
  const parts = [];
  for (const [key, value] of Object.entries(fields ?? {})) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`));
  }
  parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.filename}"\r\nContent-Type: ${file.mime}\r\n\r\n`));
  parts.push(asBytes(file.bytes));
  parts.push(Buffer.from(`\r\n--${boundary}--\r\n`));
  return { body: Buffer.concat(parts), contentType: `multipart/form-data; boundary=${boundary}` };
}

function timeoutSignal(timeoutMs, signal) {
  const signals = [];
  if (signal) signals.push(signal);
  if (Number.isFinite(timeoutMs) && timeoutMs > 0) signals.push(AbortSignal.timeout(timeoutMs));
  if (signals.length === 1) return signals[0];
  if (typeof AbortSignal.any === 'function') return AbortSignal.any(signals);
  const controller = new AbortController();
  for (const candidate of signals) {
    if (candidate.aborted) controller.abort(candidate.reason);
    else candidate.addEventListener('abort', () => controller.abort(candidate.reason), { once: true });
  }
  return controller.signal;
}

async function responseBytes(response, maxBytes) {
  if (response?.body?.getReader) {
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        const chunk = Buffer.from(part.value);
        total += chunk.length;
        if (total > maxBytes) throw new SttError('stt_bad_response', { status: response.status });
        chunks.push(chunk);
      }
    } finally {
      reader.releaseLock?.();
    }
    return Buffer.concat(chunks);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > maxBytes) throw new SttError('stt_bad_response', { status: response.status });
  return buffer;
}

function validateUrl(url) {
  let parsed;
  try { parsed = new URL(url); } catch { throw new TypeError('STT URL must be an http(s) URL'); }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new TypeError('STT URL must be an http(s) base URL without credentials or query');
  }
  return `${parsed.protocol}//${parsed.host}${parsed.pathname.replace(/\/+$/, '')}`;
}

/**
 * Real OpenAI-compatible STT transport.
 *
 * The injected fetch implementation is the only network boundary.  The
 * default is global fetch for a configured deployment; tests and offline
 * fixtures can inject a deterministic function instead.
 */
export function openaiStt({ url, token, model = STT_DEFAULTS.model, timeoutMs = STT_DEFAULTS.timeoutMs, fetchImpl = fetch, maxResponseBytes = STT_MAX_RESPONSE_BYTES } = {}) {
  const base = validateUrl(url);
  const endpoint = `${base}/audio/transcriptions`;
  const safeModel = String(model || STT_DEFAULTS.model);
  return {
    name: 'http',
    available: true,
    async transcribe({ bytes, mime, signal } = {}) {
      const started = Date.now();
      const extension = MULTIPART_EXT[mime] ?? 'bin';
      const multipart = buildMultipart(
        { model: safeModel, response_format: 'verbose_json' },
        { bytes, mime, filename: `voice.${extension}` },
      );
      let response;
      try {
        response = await fetchImpl(endpoint, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${token}`,
            'content-type': multipart.contentType,
            accept: 'application/json',
          },
          body: multipart.body,
          signal: timeoutSignal(timeoutMs, signal),
          redirect: 'error',
        });
      } catch (error) {
        const timeout = error?.name === 'TimeoutError' || error?.name === 'AbortError' && timeoutMs > 0;
        if (timeout) throw new SttError('stt_timeout', { cause: error });
        throw new SttError('stt_network', { retryable: error?.notSent === true, cause: error });
      }
      if (response.status === 401 || response.status === 403) throw new SttError('stt_auth', { status: response.status });
      if (response.status === 429 || response.status >= 500) throw new SttError('stt_http_error', { status: response.status });
      if (response.status !== 200) throw new SttError('stt_http_error', { status: response.status });

      let data;
      try {
        const raw = await responseBytes(response, maxResponseBytes);
        data = JSON.parse(raw.toString('utf8'));
      } catch (error) {
        if (error instanceof SttError) throw error;
        throw new SttError('stt_bad_response', { status: response.status, cause: error });
      }
      if (!data || typeof data.text !== 'string') throw new SttError('stt_bad_response', { status: response.status });
      const text = [...data.text].slice(0, STT_MAX_TEXT_CHARS).join('');
      const durationSec = Number.isFinite(Number(data.duration)) ? Number(data.duration) : null;
      return { text, lang: normalizeLang(data.language), durationSec, status: response.status, ms: Date.now() - started };
    },
  };
}

export const STT_OFF = Object.freeze({
  name: 'off',
  available: false,
  async transcribe() { throw new SttError('stt_unavailable'); },
});

/** Build the host-facing bridge from the normalized config object. */
export function createStt(config = {}, { fetchImpl, override } = {}) {
  if (override) return override;
  const c = config.stt ?? config;
  if (!c?.url || c.mock === true || c.bridge === 'stub') return c?.mock ? createSttStub() : STT_OFF;
  return openaiStt({ url: c.url, token: c.token, model: c.model, timeoutMs: c.timeoutMs, ...(fetchImpl ? { fetchImpl } : {}) });
}

/**
 * Local deterministic replacement.  `handler` receives a copy of the input
 * bytes and can return `{text, lang}` or throw a SttError.  The returned
 * `calls` array is intentionally observable for delivery tests.
 */
export function createSttStub({ text = '', lang = null, handler = null, delayMs = 0 } = {}) {
  const calls = [];
  return {
    name: 'stub',
    available: true,
    calls,
    async transcribe(input = {}) {
      const call = { bytes: Buffer.from(asBytes(input.bytes ?? new Uint8Array())), mime: input.mime ?? '' };
      calls.push(call);
      if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
      const value = handler ? await handler({ bytes: Buffer.from(call.bytes), mime: call.mime }) : { text, lang };
      return { text: String(value?.text ?? ''), lang: normalizeLang(value?.lang ?? value?.language) };
    },
  };
}

