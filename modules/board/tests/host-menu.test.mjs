import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily, say } from './fixtures/host.mjs';

// T-183: options under an agent message (gateway command pickers) in the PM, Supervisor and advisor conversations.
async function setup() {
  const family = await hostFamily();
  const calls = [];
  Object.defineProperty(family.app.push, 'enabled', { value: true, configurable: true });
  family.app.push.background = fn => fn();
  family.app.push.notify = (...args) => { calls.push(args); };
  const token = async label => (await family.owner.req('POST', '/api/admin/collab/tokens', { json: { label } })).body.token;
  const svTok = await token('supervisor'), advTok = await token('advisor');
  const as = tok => async (path, body) => {
    const r = await family.app.request(`/api/collab/pm${path}`, { method: 'POST', headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const inbox = conv => family.pm('GET', `/inbox?state=all&conv=${conv}`).then(r => r.body.items);
  const boot = () => family.owner.req('GET', '/api/collab').then(r => r.body);
  const menuOf = async uid => (await family.owner.req('GET', `/api/collab/lines?msgs=${uid}`)).body.lines[0]?.menu;
  const pick = (uid, optionKey) => family.owner.req('POST', `/api/collab/menu/${uid}/pick`, { json: { optionKey } });
  return { family, calls, sv: as(svTok), adv: as(advTok), inbox, boot, menuOf, pick };
}
const OPTS = [{ key: 'p:anthropic', label: 'Anthropic (15)', on: true }, { key: 'p:openai-codex', label: 'ChatGPT or Codex (15)' }, { key: 'x', label: '取消' }];

test('PM: say with options and silent; a tap lands in the PM inbox once; no push', async () => {
  const { family, calls, inbox, menuOf, pick } = await setup();
  try {
    const pmItems0 = (await inbox('pm')).length;
    const before = calls.length;
    const r = await family.pm('POST', '/say', { opId: family.op(), text: '选一个模型', options: OPTS, silent: true });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(calls.length, before, 'silent reply must not push');
    const uid = r.body.line.msgUid;
    const m = await menuOf(uid);
    assert.deepEqual(m.options, OPTS);
    assert.equal(m.picked, null);
    const loud = await family.pm('POST', '/say', { opId: family.op(), text: '普通回复' });
    assert.equal(loud.status, 201);
    assert.equal(calls.length, before + 1, 'ordinary PM say still pushes');
    assert.equal((await pick(uid, 'nope')).status, 400);
    const p = await pick(uid, 'p:openai-codex');
    assert.equal(p.status, 200, JSON.stringify(p.body));
    assert.equal(p.body.menu.picked, 'p:openai-codex');
    assert.equal((await pick(uid, 'p:openai-codex')).body.changed, false);
    assert.equal((await pick(uid, 'x')).status, 409);
    const items = await inbox('pm');
    assert.equal(items.length, pmItems0 + 1);
    const it = items.at(-1);
    assert.equal(it.kind, 'pick');
    assert.equal(it.conv, undefined);
    assert.deepEqual(it.pick, { msgId: uid, optionKey: 'p:openai-codex', optionLabel: 'ChatGPT or Codex (15)', menu: true });
    assert.equal((await inbox('supervisor')).length, 0);
    // bad options
    for (const options of [[], Array.from({ length: 13 }, (_, i) => ({ key: `k${i}`, label: 'x' })), [{ key: 'a b', label: 'x' }], [{ key: 'a', label: '' }], [{ key: 'a', label: 'x'.repeat(41) }]]) {
      assert.equal((await family.pm('POST', '/say', { opId: family.op(), text: 'x', options })).status, 422, JSON.stringify(options));
    }
    assert.equal((await family.pm('POST', '/say', { opId: family.op(), text: 'x', options: [{ key: 'a', label: 'x', on: 1 }] })).status, 400);
    assert.equal((await family.pm('POST', '/say', { opId: family.op(), text: 'x', silent: 'yes' })).status, 400);
  } finally { family.close(); }
});

test('Supervisor: reply with options is a menu (not a judgment), silent does not push, tap goes to the supervisor inbox', async () => {
  const { family, calls, sv, inbox, menuOf, pick } = await setup();
  try {
    const before = calls.length;
    const r = await sv('/sv/say', { opId: family.op(), kind: 'reply', text: '选一个模型', options: OPTS, silent: true });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(calls.length, before);
    assert.equal(r.body.sv.kind, 'reply');
    assert.equal(r.body.sv.options, undefined);
    const plain = await sv('/sv/say', { opId: family.op(), kind: 'reply', text: '命令结果', silent: true });
    assert.equal(plain.status, 201);
    assert.equal(calls.length, before);
    assert.equal((await family.owner.req('GET', '/api/collab/sv/judgments')).body.items.length, 0);
    assert.equal((await menuOf(r.body.msgUid)).options.length, 3);
    assert.equal((await pick(r.body.msgUid, 'x')).status, 200);
    const items = await inbox('supervisor');
    assert.equal(items.length, 1);
    assert.equal(items[0].kind, 'pick');
    assert.equal(items[0].conv, 'supervisor');
    assert.equal(items[0].pick.menu, true);
    assert.equal(items[0].pick.optionKey, 'x');
  } finally { family.close(); }
});

test('advisor: say with options (not together with buttons), silent, tap goes to that advisor conversation', async () => {
  const { family, calls, adv, inbox, menuOf, pick } = await setup();
  try {
    const start = await family.owner.req('POST', '/api/collab/adv/new', { json: { clientId: family.op(), text: 'Begin options test' } });
    assert.equal(start.status, 201);
    const a = start.body.advisor.id;
    assert.equal((await adv('/adv/say', { opId: family.op(), adv: a, text: 'x', options: OPTS, buttons: ['more'] })).status, 400);
    const before = calls.length;
    const r = await adv('/adv/say', { opId: family.op(), adv: a, text: '选一个模型', options: OPTS, silent: true });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(calls.length, before);
    assert.equal((await menuOf(r.body.msgUid)).options[0].on, true);
    assert.equal((await pick(r.body.msgUid, 'p:anthropic')).status, 200);
    const items = (await inbox('advisor')).filter(item => item.kind === 'pick');
    assert.equal(items.length, 1);
    assert.equal(items[0].kind, 'pick');
    assert.equal(items[0].ctx.adv, a);
    assert.equal(items[0].pick.optionKey, 'p:anthropic');
    assert.equal((await pick('no-such-msg', 'x')).status, 404);
  } finally { family.close(); }
});
