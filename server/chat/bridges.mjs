// Developer Chat bridges: PM channel, local/off assistant compatibility, and
// the configured STT transport. External assistant bridges are not part of this product.
import { openaiStt, STT_MAX_RESPONSE_BYTES, STT_MAX_TEXT_CHARS, normalizeLang as normalizeSttLang, buildMultipart as buildSttMultipart, SttError as DeliverySttError, STT_OFF as DeliverySttOff } from '../delivery/stt.mjs';

export class BridgeError extends Error {
  constructor(code, message, { retryable = false } = {}) { super(message); this.code = code; this.retryable = retryable; }
}

export const decodeVoice = (value) => {
  if (!value || typeof value !== 'object' || typeof value.data !== 'string' || typeof value.mime !== 'string') return null;
  const bytes = Buffer.from(value.data, 'base64');
  return bytes.length ? { bytes: new Uint8Array(bytes), mime: value.mime, durationMs: Number(value.durationMs) || null, waveform: Array.isArray(value.waveform) ? value.waveform : null } : null;
};

const offAssistant = Object.freeze({ name: 'off', available: false, async send() { throw new BridgeError('assistant_unavailable', '家庭助手没有开启'); } });
const channelAssistant = Object.freeze({ name: 'channel', available: true, async send() { throw new BridgeError('assistant_error', 'channel 桥不直接调用'); } });

export function createAssistantBridge(chatConfig, { override } = {}) {
  if (override) return override;
  return chatConfig?.assistant?.bridge === 'channel' ? channelAssistant : offAssistant;
}

export class SttError extends Error {
  constructor(code, { retryable = false, status = null } = {}) { super(`语音转文字失败：${code}`); this.code = code; this.retryable = retryable; this.status = status; }
}
export const normalizeLang = normalizeSttLang;
export const buildMultipart = buildSttMultipart;

export function createSttBridge(chatConfig, { override } = {}) {
  if (override) return override;
  const c = chatConfig?.stt;
  if (!c || c.bridge !== 'http' || !c.url) return { ...DeliverySttOff, name: 'off' };
  const transport = openaiStt({ url: c.url, token: c.token, model: c.model, timeoutMs: c.timeoutMs });
  return {
    ...transport,
    async transcribe(input) {
      try { return await transport.transcribe(input); }
      catch (error) {
        if (error instanceof DeliverySttError) throw new SttError(error.code, { retryable: error.retryable, status: error.status });
        throw error;
      }
    },
  };
}

export { STT_MAX_RESPONSE_BYTES, STT_MAX_TEXT_CHARS };

