import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily, say } from './fixtures/host.mjs';

test('Owner HTTP bootstrap creates the PM conversation and indexes Owner chat through the real app', async () => {
  const family = await hostFamily();
  try {
    const boot = await family.owner.req('GET', '/api/collab');
    assert.equal(boot.status, 200, JSON.stringify(boot.body));
    assert.ok(boot.body.homeConvUid);
    assert.equal((await family.member.req('GET', '/api/collab')).status, 404);
    const sent = await say(family.owner, boot.body.homeConvUid, '记住这句合成话');
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    const rows = family.db.prepare('SELECT * FROM nweb_collab_line').all();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].text, '记住这句合成话');
    const conversation = family.app.chatStore.getConv(boot.body.homeConvUid);
    assert.equal(conversation.agent_bot, family.app.chat.projectBot());
    assert.equal(conversation.type, 'assistant');
  } finally {
    family.close();
  }
});

test('applying Kit parameters creates one Developer ticket and one PM inbox item', async () => {
  const family = await hostFamily();
  try {
    const project = await family.pm('POST', '/projects', { opId: family.op(), id: 'developer', name: 'Developer' });
    assert.equal(project.status, 201);
    const change = { id: 'glass', variable: 'data-glass', label: '玻璃透明度', before: '15', after: '22' };
    const payload = { component: 'token.glass', changes: [change] };
    const send = (body, actor = family.owner) => actor.req('POST', '/api/collab/kit/apply', { json: body });
    assert.equal((await send(payload, family.member)).status, 404);
    const created = await send(payload);
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const { id } = created.body;
    assert.match(id, /^T-\d+$/);
    const detail = (await family.owner.req('GET', `/api/collab/tickets/${id}`)).body.ticket;
    assert.equal(detail.title, '用到全站：玻璃透明度 15→22');
    assert.equal(detail.project, 'developer');
    assert.equal(detail.state, 'queue');
    assert.deepEqual(JSON.parse(detail.understanding.split('```')[1].slice(5)), payload);
    const audit = family.db.prepare("SELECT actor FROM nweb_collab_event WHERE obj_id=? AND action='ticket_created'").get(id);
    assert.equal(audit.actor, 'owner');

    family.reopen();
    const again = await send({ ...payload, changes: [{ ...change, label: 'Glass Transparency' }] });
    assert.equal(again.status, 200);
    assert.equal(again.body.id, id);
    const pm = (await family.pm('GET', '/inbox?state=all')).body.items;
    assert.equal(pm.length, 1);
    assert.equal(pm[0].kind, 'kit_apply');
    assert.equal(pm[0].state, 'new');
    assert.deepEqual(pm[0].ctx, { kind: 'ticket', id, ticket: id, project: 'developer' });
    assert.deepEqual(pm[0].proposal, payload);
    assert.deepEqual((await family.pm('GET', '/inbox?conv=supervisor')).body.items, []);
  } finally {
    family.close();
  }
});

test('Kit deduplication distinguishes changed parameters and components, not row order', async () => {
  const family = await hostFamily();
  try {
    const changes = [
      { id: 'rcard', variable: '--r-card', label: '卡片', before: '22px', after: '27px' },
      { id: 'rmenu', variable: '--r-menu', label: '菜单', before: '24px', after: '30px' },
    ];
    const send = (component, changes) => family.owner.req('POST', '/api/collab/kit/apply', { json: { component, changes } });
    assert.equal((await send('token.shape', changes)).status, 404);  // Developer project not configured
    assert.equal((await family.pm('POST', '/projects', { opId: family.op(), id: 'developer', name: 'Developer' })).status, 201);
    assert.equal((await send('token.shape', [])).status, 400);
    assert.equal((await send('token.shape', [changes[0], changes[0]])).status, 400);
    assert.equal((await send('token.shape', [{ ...changes[0], after: changes[0].before }])).status, 400);
    const [first, replay] = await Promise.all([send('token.shape', changes), send('token.shape', changes.toReversed())]);
    assert.deepEqual([first.status, replay.status].sort(), [200, 201]);
    assert.equal(first.body.id, replay.body.id);
    const otherComponent = await send('ui.card', changes);
    const otherValue = await send('token.shape', [changes[0], { ...changes[1], after: '31px' }]);
    assert.equal(otherComponent.status, 201);
    assert.equal(otherValue.status, 201);
    assert.equal(new Set([first.body.id, otherComponent.body.id, otherValue.body.id]).size, 3);
    assert.equal((await family.pm('GET', '/inbox?state=all')).body.items.length, 3);
    assert.equal((await family.pm('GET', '/tickets?project=developer&state=queue')).body.tickets.length, 3);
  } finally {
    family.close();
  }
});

