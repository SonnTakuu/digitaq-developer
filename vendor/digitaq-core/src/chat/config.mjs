import { PUSH_DICT } from '../push/push-dict.mjs';

export const MAX_VIDEO_BYTES = 100_000_000; // decimal 100 MB; original MP4/MOV bytes

export const DEFAULT_ASSISTANT_NAMES = Object.freeze(Object.fromEntries(Object.keys(PUSH_DICT).map((l) => [l, PUSH_DICT[l]['chat.assistant'].name])));
export const assistantName = (names, lang = 'zh') => names?.[lang] || DEFAULT_ASSISTANT_NAMES[lang] || DEFAULT_ASSISTANT_NAMES.en;
export const assistantNames = (names) => Object.fromEntries(Object.keys(DEFAULT_ASSISTANT_NAMES).map((l) => [l, assistantName(names, l)]));

export const STT_DEFAULTS = Object.freeze({ model: 'whisper-1', timeoutMs: 900_000, maxSeconds: 300 });

export const DEFAULT_CHAT_CONFIG = Object.freeze({
  assistant: Object.freeze({ bridge: 'off', agent: null, names: null, url: null, token: null, timeoutMs: 60_000, maxConversations: 50 }),
  agentTokens: Object.freeze([]),
  notifyToken: null,
  stt: Object.freeze({ bridge: 'off', url: null, token: null, ...STT_DEFAULTS }),
});
