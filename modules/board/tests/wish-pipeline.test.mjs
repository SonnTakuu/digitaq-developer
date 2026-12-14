// T-350: wish pipeline (program part) — classify, dedupe into an open ticket, fast/standard, one-line progress,
// and「不满意」on an「已上线」card sends the wish back to 定案 with its 定案包. Synthetic data only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { say, sendVoice } from './fixtures/host.mjs';
import { releaseFixture } from './t257-fixture.mjs';
import { classify, judgeTrack, similarity, stationOf } from '../server/collab/wish.mjs';

test('rules, no model: kind, track and near-same titles', () => {
  assert.equal(classify('把某按钮圆角改小一点').kind, 'ui');
  assert.equal(classify('把某按钮圆角改小一点').sure, true);
  assert.equal(classify('点设置页按钮没反应').kind, 'bug');
  assert.equal(classify('以后都要先出图再开发').kind, 'rule');
  assert.deepEqual([classify('想要一个周报').kind, classify('想要一个周报').sure], ['feature', false]);
  assert.equal(classify('这里', { files: [{ kind: 'image' }] }).kind, 'ui');
  assert.equal(judgeTrack('把某按钮圆角改小一点', 'ui').lane, 'fast');
  assert.equal(judgeTrack('新增一个统计页面', 'feature').lane, 'standard');
  assert.equal(judgeTrack('NWEB 和 TYDD 的按钮都改圆一点', 'ui').lane, 'standard');
  assert.equal(judgeTrack('导入旧数据', 'feature').touchesData, true);
  assert.ok(similarity('把设置页按钮圆角改小一点', '设置页按钮圆角改小') >= 0.6);
  assert.ok(similarity('设置页按钮圆角改小', '看板搜索入口看不清') < 0.2);
  assert.equal(stationOf('proto'), 'decide');
  assert.equal(stationOf('x-extra', [{ key: 'build' }, { key: 'x-extra' }]), 'build');
});

test('T-350 misjudgements: share-button nudge, keyboard cover, shopping list', () => {
  const a = '分享按钮往左挪一点', b = '键盘弹出来把输入框盖住了，看不到自己在打什么', c = '想要一个家庭共享的购物清单，全家人都能加东西';
  assert.deepEqual([classify(a).kind, judgeTrack(a, classify(a).kind).lane], ['ui', 'fast']);
  assert.equal(classify(b).kind, 'bug');
  assert.deepEqual([classify(c).kind, judgeTrack(c, classify(c).kind).lane], ['feature', 'standard']);
});

async function wish(f, pm, text, collabRef = { kind: 'project', id: 'developer', intent: 'wish' }) {
  const { homeConvUid } = (await f.owner.req('GET', '/api/collab')).body;
  const sent = await say(f.owner, homeConvUid, text, { clientId: f.op(), collabRef });
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  const { items } = await pm('GET', '/inbox?take=1');
  return items.find(x => x.say?.text === text);
}

test('a wish is classified, merged into the open same-title ticket, and its progress has station and waiting', async t => {
  const { f, pm } = await releaseFixture();
  t.after(() => f.close());
  const existing = (await pm('POST', '/tickets', { project: 'developer', title: '设置页按钮圆角改小', source: 'internal' }, 201)).ticket;
  const item = await wish(f, pm, '把设置页按钮圆角改小一点');
  assert.equal(item.say.wish.kind.kind, 'ui');
  assert.equal(item.say.wish.track.lane, 'fast');
  assert.equal(item.say.wish.merged, existing.id);
  assert.match(item.say.wish.restate, /已并进去/);
  const after = (await pm('GET', `/tickets/${existing.id}`)).ticket;
  assert.deepEqual(after.asks.map(a => a.text), ['把设置页按钮圆角改小一点']);
  // list and detail are one function
  const one = (await pm('GET', `/wishes/${existing.id}`)).wish;
  const all = (await pm('GET', '/wishes?project=developer')).wishes.find(w => w.ticket === existing.id);
  assert.deepEqual(one, all);
  assert.equal(one.station.key, 'wish');
  assert.equal(one.waiting.who, 'pm');
  assert.equal(one.stations.length, 5);
  assert.ok(one.eta && 'basis' in one.eta);
  // the owner reads the same progress
  const owner = (await f.owner.req('GET', `/api/collab/wishes/${existing.id}`)).body.wish;
  assert.equal(owner.station.key, 'wish');
  // nothing similar open: no merge, standard/fast judged
  const fresh = await wish(f, pm, '新增一个统计页面');
  assert.equal(fresh.say.wish.merged, null);
  assert.equal(fresh.say.wish.track.lane, 'standard');
});

test('产品决定: his plain words to the PM are judged without「许愿：」; card replies are not', async t => {
  const { f, pm, issue, a, log } = await releaseFixture();
  t.after(() => f.close());
  // the PM conversation box sends no intent
  const plain = await wish(f, pm, '设置页分组卡片圆角小一点', { kind: 'none' });
  assert.equal(plain.say.intent, null);
  assert.equal(plain.say.wish.kind.kind, 'ui');
  assert.equal(plain.say.wish.kind.name, '界面');
  assert.equal(plain.say.wish.track.lane, 'fast');
  assert.equal(plain.say.wish.track.name, '快线');
  // a leading「许愿：」still works and is dropped before judging
  const prefixed = await wish(f, pm, '许愿：新增一个统计页面', { kind: 'none' });
  assert.equal(prefixed.say.wish.track.lane, 'standard');
  assert.ok(prefixed.say.wish.restate.startsWith('收到，归为功能'));
  // words on a card (card_reply / card_hold) do not go through the intake
  const card = await issue(a.id, log);
  const onCard = await wish(f, pm, '按钮圆角小一点', { kind: 'card', id: card.id });
  assert.equal(onCard.say.wish, undefined);
  // a voice line is judged on its transcript
  const chat = f.app.chat;
  const { homeConvUid } = (await f.owner.req('GET', '/api/collab')).body;
  chat.setBridges({ stt: { available: true, transcribe: async () => ({ text: '看板标题字号大一点' }) } });
  assert.equal((await sendVoice(f.owner, homeConvUid)).status, 201);
  await chat.transcriber.idle();
  const voice = (await pm('GET', '/inbox')).items.at(-1);
  assert.deepEqual([voice.say.input, voice.say.wish?.kind.kind, voice.say.wish?.track.lane], ['voice', 'ui', 'fast']);
});

test('a ticket made from a wish keeps the program track; Design Lead can re-judge with a reason', async t => {
  const { f, pm } = await releaseFixture();
  t.after(() => f.close());
  const item = await wish(f, pm, '看板标题字号大一点');
  const created = (await pm('POST', '/tickets', { project: 'developer', title: '看板标题字号', fromInbox: [item.seq] }, 201)).ticket;
  assert.equal((await pm('GET', `/wishes/${created.id}`)).wish.track.lane, 'fast');
  const bad = await f.pm('PUT', `/tickets/${created.id}/track`, { opId: f.op(), lane: 'standard', by: 'proto', why: '' });
  assert.equal(bad.status, 400);
  await pm('PUT', `/tickets/${created.id}/track`, { lane: 'standard', by: 'proto', why: '要动素材库字号档位，三个 App 都受影响' });
  const tr = (await pm('GET', `/wishes/${created.id}`)).wish.track;
  assert.deepEqual([tr.lane, tr.by, tr.was], ['standard', 'proto', 'fast']);
});

test('「不满意」on the release card sends the wish back to 定案 with its 定案包, no new ticket', async t => {
  const { f, pm, issue, a, b, team, log } = await releaseFixture();
  t.after(() => f.close());
  const before = (await pm('GET', '/wishes?state=all')).wishes.length;
  assert.ok(before >= 4);
  const card = await issue(a.id, log);
  const { homeConvUid } = (await f.owner.req('GET', '/api/collab')).body;
  const sent = await say(f.owner, homeConvUid, '不满意，圆框还是偏', { clientId: f.op(), collabRef: { kind: 'card', id: card.id } });
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  for (const id of [a.id, b.id, team.id]) {
    const w = (await pm('GET', `/wishes/${id}`)).wish;
    assert.equal(w.station.key, 'decide', id);
    assert.equal(w.back.pack, `kit-staging/handoff/${id}/定案包/`);
    assert.equal(w.back.card, card.id);
  }
  const { items } = await pm('GET', '/inbox?take=1');
  const hold = items.find(x => x.kind === 'card_hold');
  assert.deepEqual(hold.hold.wishBack.map(x => x.ticket).sort(), [a.id, b.id, team.id].sort());
  assert.equal((await pm('GET', '/wishes?state=all')).wishes.length, before);
});

test('T-511: explicit 要改 with text holds a released card and still sends its wishes back', async t => {
  const { f, pm, issue, a, b, team, log } = await releaseFixture();
  t.after(() => f.close());
  const card = await issue(a.id, log);
  const text = '圆框还是偏，请调整。';
  const result = await f.owner.req('POST', `/api/collab/cards/${card.id}/reply`, { json: {
    clientId: f.op(), rev: card.rev, ok: false, text,
  } });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  const detail = (await f.owner.req('GET', `/api/collab/tickets/${a.id}`)).body;
  const saved = detail.cards.find(c => c.id === card.id);
  assert.equal(detail.ticket.waitingOn.who, 'pm');
  assert.deepEqual([saved.state, saved.answer, saved.hold.decision, saved.hold.label, saved.hold.text], ['held', null, 'fix', 'fix', text]);
  const { items } = await pm('GET', '/inbox?take=1');
  const receipt = items.find(x => x.kind === 'card_hold').hold;
  assert.deepEqual([receipt.decision, receipt.label, receipt.text], ['fix', 'fix', text]);
  assert.deepEqual(receipt.wishBack.map(x => x.ticket).sort(), [a.id, b.id, team.id].sort());
  for (const id of [a.id, b.id, team.id]) {
    const w = (await pm('GET', `/wishes/${id}`)).wish;
    assert.equal(w.station.key, 'decide');
    assert.equal(w.back.card, card.id);
  }
});

test('T-511: explicit 通过 with text leaves the release card with the liaison without wishBack', async t => {
  const { f, pm, issue, a, log } = await releaseFixture();
  t.after(() => f.close());
  const card = await issue(a.id, log);
  const before = (await pm('GET', `/wishes/${a.id}`)).wish;
  const text = '可以，补一句使用说明。';
  const result = await f.owner.req('POST', `/api/collab/cards/${card.id}/reply`, { json: {
    clientId: f.op(), rev: card.rev, ok: true, text,
  } });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  const detail = (await f.owner.req('GET', `/api/collab/tickets/${a.id}`)).body;
  const saved = detail.cards.find(c => c.id === card.id);
  assert.deepEqual([saved.state, saved.answer, saved.hold.decision, detail.ticket.waitingOn.who], ['held', null, 'pass', 'pm']);
  const { items } = await pm('GET', '/inbox?take=1');
  const receipt = items.find(x => x.kind === 'card_hold').hold;
  assert.deepEqual([receipt.decision, receipt.text, receipt.wishBack], ['pass', text, undefined]);
  assert.equal((await pm('GET', `/wishes/${a.id}`)).wish.station.key, before.station.key);
});
