import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily, say, sendVoice } from './fixtures/host.mjs';

async function held(family) {
  const boot = (await family.owner.req('GET', '/api/collab')).body;
  await family.pm('POST', '/projects', { opId: family.op(), id: 'nweb', name: 'NWEB' });
  const ticket = (await family.pm('POST', '/tickets', { opId: family.op(), project: 'nweb', type: 'feature', title: '测试', result: '完成' })).body.ticket;
  const card = (await family.pm('POST', '/cards', { opId: family.op(), ticket: ticket.id, kind: 'plan', todo: '确认', ifNot: '暂停', try: { none: '不用试' } })).body.card;
  const sent = await say(family.owner, boot.homeConvUid, '先别定，我想想', { collabRef: { kind: 'card', id: card.id } });
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  return { ticket, card };
}

test('Owner chat on a pending card holds it; only the PM token can settle', async () => {
  const family = await hostFamily();
  try {
    const { ticket, card } = await held(family);
    const view = (await family.pm('GET', `/cards/${card.id}`)).body.card;
    assert.equal(view.state, 'held');
    assert.equal(view.hold.text, '先别定，我想想');
    // Owner session (and no / wrong token) cannot reach settle
    const asOwner = await family.owner.req('POST', `/api/collab/cards/${card.id}/settle`, { json: { opId: 'owner-final-1', ok: true } });
    assert.ok([401, 403, 404, 405].includes(asOwner.status), String(asOwner.status));
    const viaPmPath = await family.owner.req('POST', `/api/collab/pm/cards/${card.id}/settle`, { json: { opId: 'owner-final-2', ok: true } });
    assert.equal(viaPmPath.status, 401);
    const reply = await family.owner.req('POST', `/api/collab/cards/${card.id}/reply`, { json: { clientId: 'owner-reply-1', rev: card.rev, ok: true } });
    assert.equal(reply.status, 409);
    assert.equal(reply.body.error.code, 'card_held');
    // unknown fields are refused
    assert.equal((await family.pm('POST', `/cards/${card.id}/settle`, { opId: family.op(), ok: true, extra: 1 })).status, 400);
    const opId = family.op();
    const done = await family.pm('POST', `/cards/${card.id}/settle`, { opId, ok: true });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(done.body.card.answer.source, 'pm_final');
    assert.equal(done.body.card.answer.heldText, '先别定，我想想');
    assert.equal(done.body.ticket.step, 'proto');
    const replay = await family.pm('POST', `/cards/${card.id}/settle`, { opId, ok: true });
    assert.equal(replay.headers.get('x-collab-replayed'), '1');
    assert.equal((await family.pm('POST', `/cards/${card.id}/settle`, { opId: family.op(), ok: true })).body.error.code, 'card_not_held');
    assert.equal(ticket.id, done.body.ticket.id);
  } finally {
    family.close();
  }
});

test('host: PM settle with decision=reopen puts the card back to pending and the ticket waiting on the Owner', async () => {
  const family = await hostFamily();
  try {
    const { card } = await held(family);
    const done = await family.pm('POST', `/cards/${card.id}/settle`, { opId: family.op(), decision: 'reopen' });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    const view = (await family.pm('GET', `/cards/${card.id}`)).body.card;
    assert.equal(view.state, 'pending');
    assert.equal(done.body.ticket.waiting?.who ?? done.body.ticket.waitingOn?.who, 'owner');
    assert.equal((await family.pm('POST', `/cards/${card.id}/settle`, { opId: family.op(), decision: 'reopen' })).body.error.code, 'card_not_held');
  } finally {
    family.close();
  }
});

test('host: label travels from ref to hold; voice transcript updates the words; settle over PM API; ticket view shows PM-recorded + original', async () => {
  let now = Date.now();
  const family = await hostFamily({ now: () => now });
  try {
    const boot = (await family.owner.req('GET', '/api/collab')).body;
    await family.pm('POST', '/projects', { opId: family.op(), id: 'nweb', name: 'NWEB' });
    const ticket = (await family.pm('POST', '/tickets', { opId: family.op(), project: 'nweb', type: 'feature', title: '测试', result: '完成' })).body.ticket;
    const mk = async () => (await family.pm('POST', '/cards', { opId: family.op(), ticket: ticket.id, kind: 'plan', todo: '确认', ifNot: '暂停', try: { none: '不用试' } })).body.card;
    const c1 = await mk();
    const bad = await say(family.owner, boot.homeConvUid, 'x', { collabRef: { kind: 'card', id: c1.id, label: 'bogus' } });
    assert.equal(bad.status, 400);
    assert.equal((await say(family.owner, boot.homeConvUid, '缺内容', { collabRef: { kind: 'card', id: c1.id, label: 'lack' } })).status, 201);
    assert.equal((await family.pm('GET', `/cards/${c1.id}`)).body.card.hold.label, 'lack');
    const done = await family.pm('POST', `/cards/${c1.id}/settle`, { opId: family.op(), ok: false });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(done.body.card.answer.ok, false);
    assert.equal(done.body.card.answer.label, 'lack');
    const view = (await family.owner.req('GET', `/api/collab/tickets/${ticket.id}`)).body;
    const ans = view.cards.find(c => c.id === c1.id).answer;
    assert.equal(ans.via, 'pm');
    assert.equal(ans.quote, '缺内容');
    // default label is fix; voice transcript later replaces the placeholder
    const c2 = (await family.pm('GET', `/tickets/${ticket.id}`)).body.cards.find(c => c.state === 'pending') ?? await mk();
    const chat = family.app.chat;
    let resolve;
    chat.setBridges({ stt: { available: true, transcribe: () => new Promise((r) => { resolve = r; }) } });
    assert.equal((await sendVoice(family.owner, boot.homeConvUid, { extra: { collabRef: { kind: 'card', id: c2.id } } })).status, 201);
    let hold = (await family.pm('GET', `/cards/${c2.id}`)).body.card.hold;
    assert.equal(hold.label, 'fix');
    const voiceUid = hold.items[0].msgUid;
    resolve({ text: '转写出来的原话' });
    await chat.transcriber.idle();
    hold = (await family.pm('GET', `/cards/${c2.id}`)).body.card.hold;
    assert.equal(hold.text, '转写出来的原话');
    assert.equal(hold.items[0].msgUid, voiceUid);
    assert.equal((await family.pm('POST', `/cards/${c2.id}/settle`, { opId: family.op(), ok: 'x' })).status, 400);
  } finally {
    family.close();
  }
});

test('a message from a page loaded before T-103 (noteOnly) also holds the card', async () => {
  const family = await hostFamily();
  try {
    const boot = (await family.owner.req('GET', '/api/collab')).body;
    await family.pm('POST', '/projects', { opId: family.op(), id: 'nweb', name: 'NWEB' });
    const ticket = (await family.pm('POST', '/tickets', { opId: family.op(), project: 'nweb', type: 'feature', title: '测试', result: '完成' })).body.ticket;
    const card = (await family.pm('POST', '/cards', { opId: family.op(), ticket: ticket.id, kind: 'plan', todo: '确认', ifNot: '暂停', try: { none: '不用试' } })).body.card;
    assert.equal((await say(family.owner, boot.homeConvUid, '旧页面发的', { collabRef: { kind: 'card', id: card.id, noteOnly: true } })).status, 201);
    const view = (await family.pm('GET', `/cards/${card.id}`)).body.card;
    assert.equal(view.state, 'held');
    assert.equal(view.hold.label, 'fix');
  } finally {
    family.close();
  }
});
