import { createChatModule } from './chat-module.mjs';
import { DEFAULT_CHAT_CONFIG } from './config.mjs';
import { createStt } from '../push/stt.mjs';

/** Host-facing Chat assembly for Digitaq Developer. */
export function createBoardChat({ config = {}, db, store, settings, push, imaging = null, log = () => {}, now = Date.now, assistant, stt, fetchImpl, notifyReplyHandler, hubOpts, agentOpts, sttOpts, workAccess } = {}) {
  const chatConfig = config.chat ?? DEFAULT_CHAT_CONFIG;
  const resolved = { ...config, chat: chatConfig };
  let bridge = stt ?? createStt(config, { fetchImpl });
  const activeSpeech = {
    get available() { return bridge.available; },
    get name() { return bridge.name; },
    transcribe: input => bridge.transcribe(input),
  };
  const module = createChatModule({ config: resolved, db, store, settings, push, imaging, log, now, assistant,
    stt: activeSpeech, fetchImpl, notifyReplyHandler, hubOpts, agentOpts, sttOpts, workAccess });
  const reconfigure = module.reconfigure.bind(module);
  module.reconfigure = () => {
    bridge = stt ?? createStt(config, { fetchImpl });
    reconfigure();
  };
  return module;
}
