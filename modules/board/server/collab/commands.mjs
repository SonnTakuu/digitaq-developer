import { badField } from './views.mjs';
import { object, text, array, oneOf } from './validate.mjs';
import { createCommandCatalog, NOT_IN_APP } from '#digitaq-core/agent/commands.mjs';

// T-183 follow-up: the slash commands each conversation's listener accepts (the devboard plugin reports the Hermes gateway's
// command registry for PM / Supervisor, the advisor bridge its own local commands). The Owner's input box shows them when
// a message starts with "/". Whole list replaced per report. State: nweb_collab_state "commands:<conv>".
// tg-parity (T-330): storage, the dropped other-platform commands (/start /topic /sethome) and the Chinese lines come from the
// shared agent layer (digitaq-core agent/commands.mjs, the same catalog Sora and TYDD use; one bot per conversation, same
// state key as before). The board keeps its own stricter field checks (an over-long line is refused, not cut).
export const CONVS = ['pm', 'supervisor', 'advisor'];
const MAX = 200;
export const NOT_ON_BOARD = NOT_IN_APP;

export function createCommands({ store, now = Date.now }) {
  const catalog = createCommandCatalog({ load: k => store.getState(k) ?? null, save: (k, v) => store.setState(k, v), now });
  function put(conv, body) {
    oneOf(conv, CONVS, 'conv');
    object(body);
    const list = array(body.commands, 'commands', MAX).map((c, i) => {
      object(c, `commands[${i}]`);
      if (typeof c.name !== 'string' || !/^[\p{L}\p{N}_][\p{L}\p{N}_-]{0,31}$/u.test(c.name)) throw badField(`commands[${i}].name`);
      return { name: c.name, args: text(c.args, `commands[${i}].args`, 120) || '', desc: text(c.desc, `commands[${i}].desc`, 200) || '' };
    });
    const { count } = catalog.put(conv, { commands: list });
    return { ok: true, conv, count };
  }
  const all = () => catalog.all(CONVS);
  return { put, all };
}
