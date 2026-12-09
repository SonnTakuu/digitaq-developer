import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily, say, sendVoice } from './fixtures/host.mjs';

async function setup(t) {
  let now = Date.now();
  const f = await hostFamily({ now: () => now });
  t.after(f.close);
  const { homeConvUid: pm, supervisorConvUid: sv } = (await f.owner.req('GET', '/api/collab')).body;
  const { token } = (await f.owner.req('POST', '/api/admin/collab/tokens', { json: { label: 'supervisor' } })).body;
  const post = (conv, extra) => f.pm('POST', conv === sv ? '/sv/say' : '/say', { opId: f.op(), text: '复述内容', ...(conv === sv ? { kind: 'reply' } : {}), ...extra }, conv === sv ? { authorization: `Bearer ${token}` } : {});
  const mark = async conv => {
    const r = await post(conv, { restate: true });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return r.body.msgUid ?? r.body.line.msgUid;
  };
  const state = async (conv, id) => (await f.owner.req('GET', `/api/chat/conversations/${conv}/messages`)).body.items.find(m => m.id === id)?.restateState;
  const confirm = (conv, id, clientId = f.op()) => say(f.owner, conv, '确认', { clientId, intent: 'confirm_restate', restateMessageId: id });
  const inbox = async conv => (await f.pm('GET', `/inbox?state=all&conv=${conv === sv ? 'supervisor' : 'pm'}`)).body.items;
  return { f, pm, sv, post, mark, state, confirm, inbox, advance: ms => { now += ms; } };
}

test('explicit confirmation is atomic, idempotent and tied to the original conversation', async t => {
  const { f, pm, sv, mark, state, confirm, inbox } = await setup(t);
  const id = await mark(pm);
  assert.equal(await state(pm, id), 'pending');
  assert.equal((await confirm(sv, id)).status, 409);
  f.db.exec("CREATE TRIGGER reject_confirm BEFORE INSERT ON nweb_collab_inbox BEGIN SELECT RAISE(ABORT, 'test rollback'); END");
  const err = t.mock.method(console, 'error', () => {});
  assert.equal((await confirm(pm, id)).status, 500);
  err.mock.restore();
  f.db.exec('DROP TRIGGER reject_confirm');
  assert.equal(await state(pm, id), 'pending');
  assert.equal((await inbox(pm)).length, 0);
  const client = f.op();
  assert.equal((await confirm(pm, id, client)).status, 201);
  assert.ok((await confirm(pm, id, client)).status < 300);
  assert.equal((await confirm(pm, id)).status, 409);
  assert.equal(await state(pm, id), 'confirmed');
  const items = await inbox(pm);
  assert.equal(items.length, 1);
  assert.equal(items[0].say.intent, 'confirm_restate');
  assert.equal(items[0].say.restateMessageId, id);
  assert.equal((await inbox(sv)).length, 0);
});

test('ordinary owner text and voice cancel only their own pending restatement', async t => {
  const { f, pm, sv, mark, state, inbox } = await setup(t);
  const a = await mark(pm), b = await mark(sv);
  assert.equal((await say(f.owner, pm, '还要补充一点')).status, 201);
  assert.equal(await state(pm, a), 'responded');
  assert.equal(await state(sv, b), 'pending');
  assert.equal((await sendVoice(f.owner, sv)).status, 201);
  assert.equal(await state(sv, b), 'responded');
  assert.deepEqual((await inbox(pm)).map(i => i.say.intent), [null]);
  assert.deepEqual((await inbox(sv)).map(i => i.say.input), ['voice']);
});

test('restart expires both deadlines once into the correct inbox, never as owner authorization', async t => {
  const { f, pm, sv, mark, state, advance, confirm, inbox } = await setup(t);
  const a = await mark(pm), b = await mark(sv);
  advance(5 * 60_000 - 1);
  f.reopen();
  assert.equal(await state(pm, a), 'pending');
  advance(1);
  f.reopen(); f.reopen();
  for (const [conv, id] of [[pm, a], [sv, b]]) {
    assert.equal(await state(conv, id), 'executed');
    const items = await inbox(conv);
    assert.equal(items.length, 1);
    const { say } = items[0];
    assert.equal(say.intent, 'restate_timeout');
    assert.equal(say.restateMessageId, id);
    assert.equal(say.convUid, conv);
    assert.equal(say.source, 'system');
    assert.equal(say.userAuthorized, false);
    assert.match(say.text, /^系统：5 分钟未回应/);
    assert.match(say.text, /仅按复述中已获授权的范围执行/);
    assert.match(say.text, /删除或覆盖用户数据、花钱、对外发布、改变已确认范围.*不因超时自动执行/);
    assert.equal((await confirm(conv, id)).status, 201);
    assert.equal(await state(conv, id), 'confirmed');
    const received = (await inbox(conv)).find(item => item.say.intent === 'confirm_restate');
    assert.equal(received?.say.restateMessageId, id);
  }
});

test('only a marked re-restatement replaces the pending prompt and resets its timer', async t => {
  const { pm, sv, post, mark, state, advance, confirm, inbox } = await setup(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const a = await mark(sv);
  advance(60_000); t.mock.timers.tick(60_000);
  assert.equal((await post(sv, { kind: 'progress', restate: true })).status, 400);
  assert.equal((await post(pm, { restate: 'true' })).status, 400);
  const plain = await post(sv, {});
  assert.equal(await state(sv, plain.body.msgUid), undefined);
  assert.equal(await state(sv, a), 'pending');
  const b = await mark(sv);
  assert.equal(await state(sv, a), 'responded');
  assert.equal((await confirm(sv, a)).status, 409);
  advance(240_000); t.mock.timers.tick(240_000);
  assert.equal(await state(sv, b), 'pending');
  assert.equal((await inbox(sv)).length, 0);
  advance(60_000); t.mock.timers.tick(60_000);
  assert.equal(await state(sv, b), 'executed');
  assert.deepEqual((await inbox(sv)).map(i => i.say.restateMessageId), [b]);
});
