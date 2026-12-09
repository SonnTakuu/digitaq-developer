// T-196: verify an existing ticket's Owner source from one inbox item, and let a release card
// that the Owner sent back (held) be replaced by the next version's card. Synthetic data only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { say } from './fixtures/host.mjs';
import { releaseFixture } from './t257-fixture.mjs';

async function ownerSays(f, pm, text, collabRef) {
  const { homeConvUid } = (await f.owner.req('GET', '/api/collab')).body;
  const sent = await say(f.owner, homeConvUid, text, { clientId: f.op(), ...(collabRef ? { collabRef } : {}) });
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  const { items } = await pm('GET', '/inbox?take=1');
  const item = items.find(x => x.say?.text === text);
  assert.ok(item, 'owner message reached the inbox');
  return { seq: item.seq, msgId: sent.body.message.id, conv: homeConvUid };
}
const ack = async (f, seq, result) => {
  const res = await f.pm('POST', '/inbox/ack', { seqs: [seq], result });
  assert.equal(res.status, 200, JSON.stringify(res.body));
};
const storedHold = (f, id) => f.app.collab.store.getState(`hold:${id}`);
const legacyCard = (f, ticket, version, extra = {}) => {
  const { store, writer } = f.app.collab;
  return store.tx(() => {
    store.silent = true;
    try {
      return writer.card(null, { ticket, kind: 'release', todo: '旧的放出说明', ifNot: '不用现在看', notify: 'silent',
        see: { report: `正式版本 ${version}（提交 123456789abc），已读回。` }, try: { steps: [{ do: '打开看板', expect: '能看到', noShot: '测试卡' }] }, ...extra }, true).card;
    } finally { store.silent = false; }
  });
};

test('source verification accepts only his own unrecalled inbox item that points at this ticket', async t => {
  const { f, pm, ticket } = await releaseFixture();
  t.after(() => f.close());
  const target = await ticket('补核来源的工单', 'unknown');
  const other = await ticket('别的工单', 'unknown');
  assert.equal(target.source, 'unknown');
  const source = async id => (await pm('GET', `/tickets/${id}`)).ticket;
  const refuse = async (seq, why) => {
    const res = await f.pm('PATCH', `/tickets/${target.id}`, { opId: f.op(), fromInbox: [seq] });
    assert.equal(res.status, 400, `${why}: ${JSON.stringify(res.body)}`);
    const now = await source(target.id);
    assert.equal(now.source, 'unknown', why);
    assert.deepEqual(now.said, [], why);
    return res.body.error;
  };

  // Points at another ticket.
  const elsewhere = await ownerSays(f, pm, '这句是说别的工单的');
  await ack(f, elsewhere.seq, { tickets: [other.id] });
  assert.match((await refuse(elsewhere.seq, 'points elsewhere')).reason, /没有指向/);

  // Not yet processed (no recorded result).
  const open = await ownerSays(f, pm, '还没有处理的一句');
  await refuse(open.seq, 'no result yet');

  // Recalled by him.
  const recalled = await ownerSays(f, pm, '说完又撤回的一句');
  await ack(f, recalled.seq, { tickets: [target.id] });
  const del = await f.owner.req('DELETE', `/api/chat/conversations/${encodeURIComponent(recalled.conv)}/messages/${encodeURIComponent(recalled.msgId)}?for=all`);
  assert.equal(del.status, 200, JSON.stringify(del.body));
  assert.match((await refuse(recalled.seq, 'recalled')).reason, /不是他本人未撤回的原话/);

  // Sent by the team: an inbox say item whose only line is not the Owner's.
  f.db.prepare(`INSERT INTO nweb_collab_inbox(kind,dedupe,ctx,payload,created_ms,deliver_ms,state,done_ms,result)
    VALUES('say','synthetic-team',?,?,?,?,'done',?,?)`).run(JSON.stringify({ kind: 'ticket', id: target.id }),
    JSON.stringify({ say: { text: '团队写的一句' } }), Date.now(), Date.now(), Date.now(), JSON.stringify({ tickets: [target.id] }));
  const teamSeq = f.db.prepare("SELECT seq FROM nweb_collab_inbox WHERE dedupe='synthetic-team'").get().seq;
  f.db.prepare(`INSERT INTO nweb_collab_line(msg_uid,conv_uid,who,ctx_kind,ctx_id,input,text,created_ms,inbox_seq)
    VALUES('synthetic-team-line','synthetic','pm','ticket',?,'text','团队写的一句',?,?)`).run(target.id, Date.now(), teamSeq);
  await refuse(teamSeq, 'team sent');
  await refuse(999999, 'missing');

  // PM may not slip his own words in alongside the inbox item.
  const good = await ownerSays(f, pm, '结果通知要能一键看总结');
  await ack(f, good.seq, { tickets: [target.id] });
  const mixed = await f.pm('PATCH', `/tickets/${target.id}`, { opId: f.op(), fromInbox: [good.seq], said: ['PM 自己写的'] });
  assert.equal(mixed.status, 400);
  assert.equal((await source(target.id)).source, 'unknown');

  const done = await pm('PATCH', `/tickets/${target.id}`, { fromInbox: [good.seq] });
  assert.equal(done.ticket.source, 'owner');
  assert.deepEqual(done.ticket.said, ['结果通知要能一键看总结']);
  const event = f.db.prepare("SELECT detail FROM nweb_collab_event WHERE obj_id=? AND action='ticket_changed' ORDER BY id DESC LIMIT 1").get(target.id);
  assert.deepEqual(JSON.parse(event.detail).sourceInbox, [good.seq]);
  assert.equal((await source(other.id)).source, 'unknown', 'other ticket untouched');
});

test('source verification through a card of the ticket (merged result), then release copy can be revised', async t => {
  const { f, pm, ticket, reach, copy } = await releaseFixture();
  t.after(() => f.close());
  const host = await ticket('Developer 0.48.0：看板数字居中', 'unknown');
  const origin = await ticket('看板圆框数字居中', 'unknown');
  await reach(host.id, '0.48.0');
  const card = legacyCard(f, host.id, '0.48.0');
  const hold = { clientId: f.op(), text: '角标要贴着右上角' };
  f.app.collab.service.holdCard(card.id, hold);
  const before = (await pm('GET', `/cards/${card.id}`)).card;
  assert.equal(before.state, 'held');
  const revise = { ifRev: before.rev, todo: '按新格式重写的放出说明', see: copy.see, more: copy.more, notVerified: copy.notVerified };
  const blocked = await f.pm('PATCH', `/cards/${card.id}`, { opId: f.op(), ...revise });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.body.error.code, 'release_source');

  // His words were on the host's card; the PM recorded the result against the merged origin ticket and that card.
  const words = await ownerSays(f, pm, '角标要贴着「理」字右上角', { kind: 'card', id: card.id });
  await ack(f, words.seq, { tickets: [origin.id], cards: [card.id] });
  const verified = await pm('PATCH', `/tickets/${host.id}`, { fromInbox: [words.seq] });
  assert.equal(verified.ticket.source, 'owner');
  assert.deepEqual(verified.ticket.said, ['角标要贴着「理」字右上角']);

  const revised = (await pm('PATCH', `/cards/${card.id}`, revise)).card;
  assert.equal(revised.state, 'held');
  assert.equal(revised.todo, '按新格式重写的放出说明');
  assert.equal(revised.hold.text, before.hold.text, 'his hold words stay as they were');
  assert.deepEqual(revised.answer ?? null, before.answer ?? null);
});

test('a held release card is replaced by the next version; a pending one still blocks', async t => {
  const { f, issue, read, reach, log, copy, a } = await releaseFixture();
  t.after(() => f.close());
  const first = await issue(a.id, log);
  assert.equal(first.state, 'pending');

  // Pending: he has not answered yet, a newer version's card is refused and the original stays.
  await reach(a.id, '0.71.0');
  const pendingTry = await f.pm('POST', '/cards', { opId: f.op(), ...copy, ticket: a.id,
    releaseLog: { version: '0.71.0', changes: [log.changes[0]] } });
  assert.equal(pendingTry.status, 409, JSON.stringify(pendingTry.body));
  assert.equal(pendingTry.body.error.code, 'release_previous_open');
  assert.equal((await read(first.id)).state, 'pending');

  // He sends it back ("先别放"); after the rework ships, the new version's card goes out and replaces it.
  f.app.collab.service.holdCard(first.id, { clientId: f.op(), text: '更新入口还是找不到' });
  const held = await read(first.id);
  assert.equal(held.state, 'held');
  await reach(a.id, '0.72.0');
  const next = await issue(a.id, { version: '0.72.0', changes: [log.changes[0]] });
  assert.notEqual(next.id, first.id);
  assert.equal(next.state, 'pending');
  const old = await read(first.id);
  assert.equal(old.state, 'withdrawn');
  assert.match(old.withdrawReason, /已换成新的一张/);
  assert.deepEqual(storedHold(f, first.id), held.hold, 'his hold words are kept');
  const ev = f.db.prepare("SELECT detail FROM nweb_collab_event WHERE obj_id=? AND action='card_withdrawn'").get(first.id);
  assert.equal(JSON.parse(ev.detail).replacedBy, next.id);
  // Retrying the same version returns the new card rather than issuing another.
  assert.equal((await issue(a.id, { version: '0.72.0', changes: [log.changes[0]] })).id, next.id);
});

test('release card is still refused while the source is not verified', async t => {
  const { f, pm, ticket, reach, copy } = await releaseFixture();
  t.after(() => f.close());
  const unknown = await ticket('来源不明的工单', 'unknown');
  await reach(unknown.id, '0.70.0');
  const res = await f.pm('POST', '/cards', { opId: f.op(), ...copy, ticket: unknown.id,
    releaseLog: { version: '0.70.0', changes: [{ ticket: unknown.id, source: 'unknown', kind: 'change', change: '某处修改', steps: [] }] } });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'release_source');
  assert.deepEqual((await pm('GET', `/cards?ticket=${unknown.id}`)).cards, []);
});
