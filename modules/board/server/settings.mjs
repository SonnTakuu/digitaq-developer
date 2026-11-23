import { parseServiceName } from '../../../server/config.mjs';
import { parseCollabConfig } from './collab/config.mjs';

// Runtime configuration adapter. The host owns env defaults and validation;
// the Board extension only shapes the parsed collaboration settings consumed
// by the extracted app-107 service.
export function configure(env = {}) {
  const collab = parseCollabConfig(env);
  const names = parseServiceName(env.NWEB_PM_NAME, 'NWEB_PM_NAME');
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(env.NWEB_PM_AGENT)) throw Error('Invalid NWEB_PM_AGENT');
  const ids = env.NWEB_PM_ALLOW_USERS.split(',').map(id => id.trim()).filter(Boolean);
  if (!ids.every(id => /^[1-9]\d{0,9}$/.test(id))) throw Error('Invalid NWEB_PM_ALLOW_USERS');
  return { collab, work: { pm: { agent: env.NWEB_PM_AGENT, names, allowDefault: ids.map(Number) } } };
}
