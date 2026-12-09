import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily } from './fixtures/host.mjs';

async function setup() {
  const family = await hostFamily();
  const calls = [];
  const enable = () => {
    Object.defineProperty(family.app.push, 'enabled', { value: true, configurable: true });
    family.app.push.background = (fn) => fn();
    family.app.push.notify = (...args) => { calls.push(args); };
  };
  enable();
  assert.equal((await family.pm('POST', '/projects', { opId: family.op(), id: 'nweb', name: 'NWEB' })).status, 201);
  const ticket = (await family.pm('POST', '/tickets', { opId: family.op(), project: 'nweb', title: '重启合成工单' })).body.ticket;
  return { family, calls, ticket, enable };
}

test('collab card push sends immediately and does not duplicate after restart', async (t) => {
  const { family, calls, ticket, enable } = await setup();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const issue = (target = ticket) => family.pm('POST', '/cards', {
      opId: family.op(), ticket: target.id, kind: 'plan', todo: '请确认', ifNot: '暂停', try: { none: '无需试' }, advance: false,
    });
    const first = await issue();
    assert.equal(first.status, 201);
    assert.equal(calls.length, 1);
    t.mock.timers.tick(60000);
    assert.equal(calls.length, 1);
    assert.equal(calls[0][0], 1);
    assert.equal(calls[0][1], 'collab.card');
    assert.match(calls[0][2].text, /方案 卡.*重启合成工单.*请确认/);
    family.config.push.enabled = true;
    family.reopen();
    enable();
    await family.app.push.idle?.();
    assert.equal(calls.length, 1);
  } finally {
    family.close();
  }
});

test('pending unsent cards are recovered once on restart and imported cards remain silent', async () => {
  const { family, calls, ticket, enable } = await setup();
  try {
    Object.defineProperty(family.app.push, 'enabled', { value: false, configurable: true });
    const pending = await family.pm('POST', '/cards', { opId: family.op(), ticket: ticket.id, kind: 'plan', todo: '等待确认', ifNot: '暂停', try: { none: '无需试' }, advance: false });
    assert.equal(pending.status, 201);
    assert.equal(calls.length, 0);
    family.config.push.enabled = true;
    family.reopen();
    enable();
    await family.app.push.idle?.();
    assert.ok(family.db.prepare('SELECT push_handled_ms FROM nweb_collab_card WHERE id=?').get(pending.body.card.id).push_handled_ms != null);
    family.reopen();
    enable();
    await family.app.push.idle?.();
    assert.equal(calls.length, 1);
  } finally {
    family.close();
  }
});

test('imported pending cards stay silent after a restart', async () => {
  const family = await hostFamily();
  const calls = [];
  const enable = () => {
    Object.defineProperty(family.app.push, 'enabled', { value: true, configurable: true });
    family.app.push.background = (fn) => fn();
    family.app.push.notify = (...args) => { calls.push(args); };
  };
  enable();
  try {
    const imported = await family.pm('POST', '/import', {
      opId: family.op(),
      projects: [{ id: 'nweb', name: '导入项目' }],
      tickets: [{ id: 'T-014', project: 'nweb', title: '导入工单' }],
      cards: [{ id: 'C-042', ticket: 'T-014', kind: 'plan', todo: '确认', ifNot: '暂停', try: { none: '无需试' } }],
    });
    assert.equal(imported.status, 200, JSON.stringify(imported.body));
    assert.equal(imported.body.ok, true);
    family.config.push.enabled = true;
    family.reopen();
    enable();
    await family.app.push.idle?.();
    assert.equal(calls.length, 0);
  } finally {
    family.close();
  }
});

