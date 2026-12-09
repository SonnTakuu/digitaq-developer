import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily } from './fixtures/host.mjs';

// T-371 品牌卡后端：品牌表（seed、读、写、409、403、事件、收件）和 brand 回复模式的卡
async function setup() {
  const family = await hostFamily();
  const minted = await family.owner.req('POST', '/api/admin/collab/tokens', { json: { label: 'advisor' } });
  const agent = async (method, path, body) => {
    const r = await family.app.request(`/api/collab${path}`, { method, headers: { authorization: `Bearer ${minted.body.token}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const events = [];
  const publish = family.app.hub.publish.bind(family.app.hub);
  family.app.hub.publish = (...args) => { events.push(args); return publish(...args); };
  assert.equal((await family.pm('POST', '/projects', { opId: family.op(), id: 'nweb', name: 'NWEB' })).status, 201);
  const t = (await family.pm('POST', '/tickets', { opId: family.op(), project: 'nweb', title: '品牌', flow: 'full', said: ['定品牌'] })).body.ticket;
  const brandInbox = () => family.db.prepare("SELECT ctx,payload FROM nweb_collab_inbox WHERE kind='brand' ORDER BY seq").all().map(r => ({ ctx: JSON.parse(r.ctx), payload: JSON.parse(r.payload) }));
  return { family, agent, events, t, brandInbox };
}

test('brand table: seed 16 rows, owner decides, owner cannot touch suggest, stale baseRev 409, event, inbox', async () => {
  const { family, agent, events, t, brandInbox } = await setup();
  try {
    const owner = (method, body) => family.owner.req(method, `/api/collab/brand/${t.id}`, body && { json: body });
    assert.equal((await owner('GET')).status, 404);
    assert.equal((await owner('GET')).body.error.code, 'brand_not_found');
    // seed（agent，baseRev 0）
    const seeded = await agent('PATCH', `/brand/${t.id}`, { baseRev: 0, product: 'SolarDot', ops: [{ key: 'family', field: 'suggest', value: '日点' }, { key: 'family', field: 'reason', value: '三个 App 共用一个家族名' }] });
    assert.equal(seeded.status, 200, JSON.stringify(seeded.body));
    const doc = seeded.body.doc;
    assert.equal(doc.rows.length, 16);
    assert.deepEqual(doc.rows.map(r => r.key), ['family', 'mark-text', 'account', 'login-lines', 'signup-signout', 'member-admin', 'assistant-name', 'assistant-voice', 'page-names', 'tagline', 'logo-color', 'i18n', 'invite', 'empty-state', 'notify-sign', 'app-name-icon']);
    assert.equal(doc.rev, 1); assert.equal(doc.by, 'advisor'); assert.equal(doc.product, 'SolarDot');
    assert.equal((await owner('GET')).body.doc.rows[0].suggest, '日点');
    // owner 不能改 suggest
    const denied = await owner('PATCH', { baseRev: 1, ops: [{ key: 'family', field: 'suggest', value: '别的' }] });
    assert.equal(denied.status, 403);
    assert.equal((await owner('GET')).body.doc.rev, 1);
    // owner 改 decision 成功，推 collab.brand
    events.length = 0;
    const ok = await owner('PATCH', { baseRev: 1, ops: [{ key: 'family', field: 'decision', value: '日点' }] });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.doc.rev, 2); assert.equal(ok.body.doc.by, 'owner');
    const ev = events.find(e => e[1] === 'collab.brand');
    assert.deepEqual(ev[2], { ticket: t.id, rev: 2, changed: [{ key: 'family', field: 'decision', by: 'owner' }] });
    assert.equal(brandInbox().length, 0);
    // baseRev 落后 → 409 带当前表
    const late = await owner('PATCH', { baseRev: 1, ops: [{ key: 'tagline', field: 'decision', value: 'x' }] });
    assert.equal(late.status, 409);
    assert.equal(late.body.error.doc.rev, 2);
    // decided=true → 收件（没有品牌顾问对话：进 PM 收件箱，按工单）
    assert.equal((await owner('PATCH', { baseRev: 2, ops: [{ key: 'family', field: 'decided', value: true }] })).status, 200);
    assert.deepEqual(brandInbox(), [{ ctx: { kind: 'ticket', id: t.id }, payload: { brand: { ticket: t.id, key: 'family', decision: '日点' } } }]);
    // 再写同一行的 decided=true 不重复投递
    assert.equal((await owner('PATCH', { baseRev: 3, ops: [{ key: 'family', field: 'decided', value: true }] })).status, 200);
    assert.equal(brandInbox().length, 1);
    // 图片：agent 加，owner 只能 pick
    assert.equal((await agent('PATCH', `/brand/${t.id}`, { baseRev: 4, ops: [{ key: 'cf_1', field: 'image', value: { caption: '草图', rowKey: 'logo-color' } }] })).status, 200);
    const picked = await owner('PATCH', { baseRev: 5, ops: [{ key: 'cf_1', field: 'pick', value: true }] });
    assert.equal(picked.status, 200);
    assert.equal(picked.body.doc.images[0].pick, true);
    assert.equal((await owner('PATCH', { baseRev: 6, ops: [{ key: 'cf_1', field: 'image', value: {} }] })).status, 403);
  } finally { family.close(); }
});

test('brand decided goes to the bound brand advisor conversation when there is one', async () => {
  const { family, agent, t, brandInbox } = await setup();
  try {
    const card = (await family.pm('POST', '/cards', { opId: family.op(), ticket: t.id, kind: 'unblock', todo: '请定品牌', ifNot: '先按现状', see: {}, try: { none: '无需试' }, reply: { mode: 'brand', ticket: t.id } })).body.card;
    const a = (await family.owner.req('POST', '/api/collab/adv/brand', { json: { card: card.id } })).body.advisor;
    await agent('PATCH', `/brand/${t.id}`, { baseRev: 0, ops: [] });
    const r = await family.owner.req('PATCH', `/api/collab/brand/${t.id}`, { json: { baseRev: 1, ops: [{ key: 'tagline', field: 'decision', value: '照亮每一天' }, { key: 'tagline', field: 'decided', value: true }] } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(brandInbox(), [{ ctx: { kind: 'none', conv: 'advisor', adv: a.id }, payload: { brand: { ticket: t.id, key: 'tagline', decision: '照亮每一天' } } }]);
  } finally { family.close(); }
});

test('a card with reply mode brand can be issued and answered', async () => {
  const { family, t } = await setup();
  try {
    const issued = await family.pm('POST', '/cards', { opId: family.op(), ticket: t.id, kind: 'unblock', todo: '请定品牌', ifNot: '先按现状', see: {}, try: { none: '无需试' }, reply: { mode: 'brand', ticket: t.id } });
    assert.equal(issued.status, 201, JSON.stringify(issued.body));
    assert.deepEqual(issued.body.card.reply, { mode: 'brand', ticket: t.id });
    const answered = await family.owner.req('POST', `/api/collab/cards/${issued.body.card.id}/reply`, { json: { clientId: 'brand-reply-123456', rev: issued.body.card.rev, ok: true } });
    assert.equal(answered.status, 200, JSON.stringify(answered.body));
    assert.equal(answered.body.card.state, 'answered');
  } finally { family.close(); }
});
