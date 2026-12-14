import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collabCore, releaseCopy } from './fixtures/collab.mjs';

// These lists and state strings are contractual expectations, not workflow imports.
const full = 'ask intake research plan proto trial split build review merge toProto toCanary canary integ toDev release close'.split(' ');

function setup(options = {}) {
  const core = collabCore();
  core.writer.project('nweb', { name: 'NWEB' }, true);
  const id = core.writer.ticket(null, { project: 'nweb', title: '测试流程', source: 'owner', said: ['试这次流程'], result: '做完了', ...options }, true).ticket.id;
  const message = (kind) => core.writer.message({ ticket: id, kind, text: '说明' });
  const card = (kind, extra = {}) => core.writer.card(null, { ticket: id, kind, todo: '确认', ifNot: '暂停', see: {}, try: { none: '不用试' }, ...(kind === 'release' ? releaseCopy(core) : {}), ...extra }, true).card;
  const reply = (cardValue, ok, extra = {}) => core.service.replyCard(cardValue.id, {
    clientId: `reply-${cardValue.id}`,
    rev: cardValue.rev,
    ok,
    ...(ok ? {} : { text: '需要修改' }),
    ...extra,
  });
  const check = (keys, states, step, column, who, blocked = false) => {
    const ticket = core.service.ticketView(id);
    assert.equal(states.length, keys.length, 'expect one state for every step');
    assert.deepEqual(ticket.steps.map((item) => [item.key, item.state]), keys.map((key, index) => [key, ({ D: 'done', C: 'cur', T: 'todo', S: 'skipped' })[states[index]]]));
    assert.equal(ticket.step, step);
    assert.equal(ticket.column, column);
    assert.equal(ticket.waitingOn?.who ?? null, who);
    assert.equal(ticket.blocked, blocked);
  };
  return { ...core, id, message, card, reply, check };
}

test('full workflow checks every action, column, waiting owner, and all 17 states', () => {
  const core = setup();
  const { writer, service, id, message, card, reply, check } = core;
  const checkFull = (states, step, column, who, blocked) => check(full, states, step, column, who, blocked);
  try {
    checkFull('DCTTTTTTTTTTTTTTT', 'intake', 'run', 'pm');
    message('intake'); checkFull('DDCTTTTTTTTTTTTTT', 'research', 'run', 'pm');
    let current = card('plan', { reply: { mode: 'yesno', items: [{ q: '第一期', rec: true }] } });
    checkFull('DDDCTTTTTTTTTTTTT', 'plan', 'wait', 'owner');
    reply(current, true, { picks: { 1: true } }); checkFull('DDDDCTTTTTTTTTTTT', 'proto', 'run', 'pm');
    current = card('proto', { reply: { mode: 'choice', options: [{ key: 'A', title: 'A', rec: true }] } });
    checkFull('DDDDDCTTTTTTTTTTT', 'trial', 'wait', 'owner');
    reply(current, true, { choice: 'A' }); checkFull('DDDDDDCTTTTTTTTTT', 'split', 'run', 'pm');
    message('start'); checkFull('DDDDDDDCTTTTTTTTT', 'build', 'run', 'dev');
    writer.step(id, { done: { key: 'build', summary: '内部说明' } }); checkFull('DDDDDDDDCTTTTTTTT', 'review', 'run', 'review');
    writer.step(id, { done: { key: 'review' } }); checkFull('DDDDDDDDDCTTTTTTT', 'merge', 'run', 'pm');
    writer.step(id, { done: { key: 'merge' } }); checkFull('DDDDDDDDDDCTTTTTT', 'toProto', 'run', 'pm');
    writer.message({ ticket: id, kind: 'ready', text: '准备好了' }); checkFull('DDDDDDDDDDDCTTTTT', 'toCanary', 'run', 'pm');
    current = card('canary'); checkFull('DDDDDDDDDDDDCTTTT', 'canary', 'wait', 'owner');
    reply(current, true); checkFull('DDDDDDDDDDDDDCTTT', 'integ', 'run', 'pm');
    message('integ'); checkFull('DDDDDDDDDDDDDDCTT', 'toDev', 'run', 'pm');
    current = card('dev'); checkFull('DDDDDDDDDDDDDDCTT', 'toDev', 'wait', 'pm');
    reply(current, true); checkFull('DDDDDDDDDDDDDDCTT', 'toDev', 'run', 'pm');
    writer.step(id, { done: { key: 'toDev' } }); checkFull('DDDDDDDDDDDDDDDCT', 'release', 'run', 'pm');
    current = card('release'); checkFull('DDDDDDDDDDDDDDDCT', 'release', 'wait', 'pm');
    reply(current, true); checkFull('DDDDDDDDDDDDDDDCT', 'release', 'run', 'pm');
    writer.step(id, { done: { key: 'release' } }); checkFull('DDDDDDDDDDDDDDDDC', 'close', 'run', 'owner');
    current = card('close'); checkFull('DDDDDDDDDDDDDDDDC', 'close', 'wait', 'owner');
    reply(current, true); checkFull('DDDDDDDDDDDDDDDDD', 'close', 'done', null);
    assert.equal(service.ticketView(id).state, 'done');
    assert.equal(service.ticketView(id, { detail: true }).steps.find((item) => item.key === 'build').summary, undefined);
    assert.equal(service.ticketView(id, { detail: true, pm: true }).steps.find((item) => item.key === 'build').summary, '内部说明');
  } finally {
    core.close();
  }
});

for (const [kind, producer, issued, rejected, expectedStates] of [
  ['plan', 'research', 'plan', 'research', 'DTCTTTTTTTTTTTTTT'],
  ['proto', 'proto', 'trial', 'proto', 'DTTTCTTTTTTTTTTTT'],
  ['canary', 'toCanary', 'canary', 'build', 'DTTTTTTCTTTTTTTTT'],
  ['close', 'close', 'close', 'build', 'DTTTTTTCTTTTTTTTT'],
]) {
  test(`${kind} rejection returns to ${rejected}`, () => {
    const core = setup();
    const { writer, id, card, reply, check } = core;
    try {
      writer.step(id, { to: producer });
      const current = card(kind);
      assert.equal(core.service.ticketView(id).step, issued);
      assert.equal(core.service.ticketView(id).column, 'wait');
      assert.equal(reply(current, false).card.state, 'held');
      core.service.settleCard(current.id, { opId: 'liaison-rework-01', ok: false });
      check(full, expectedStates, rejected, 'run', ['canary', 'close'].includes(kind) ? 'dev' : 'pm');
    } finally {
      core.close();
    }
  });
}

test('unblock does not move the step; skip and PM set step preserve the full mapping', () => {
  const core = setup();
  const { writer, id, card, reply, check, message } = core;
  const checkFull = (states, step, column, who, blocked) => check(full, states, step, column, who, blocked);
  try {
    writer.step(id, { skip: ['proto', 'trial'] }); checkFull('DCTT SSTTTTTTTTTTT'.replaceAll(' ', ''), 'intake', 'run', 'pm');
    message('intake'); checkFull('DDCT SSTTTTTTTTTTT'.replaceAll(' ', ''), 'research', 'run', 'pm');
    let current = card('unblock'); checkFull('DDCT SSTTTTTTTTTTT'.replaceAll(' ', ''), 'research', 'wait', 'pm', true);
    reply(current, true); checkFull('DDCT SSTTTTTTTTTTT'.replaceAll(' ', ''), 'research', 'run', 'pm');
    current = card('plan'); checkFull('DDDC SSTTTTTTTTTTT'.replaceAll(' ', ''), 'plan', 'wait', 'owner');
    reply(current, true); checkFull('DDDD SSCTTTTTTTTTT'.replaceAll(' ', ''), 'split', 'run', 'pm');
    writer.step(id, { to: 'build' }); checkFull('DDDD SSTCTTTTTTTTT'.replaceAll(' ', ''), 'build', 'run', 'dev');
  } finally {
    core.close();
  }
});

for (const [name, options, keys] of [
  ['decide', { type: 'decide' }, 'ask intake research plan split build review merge toProto toCanary canary integ toDev release close'],
  ['infra', { type: 'feature', flow: 'infra' }, 'ask intake research plan build review merge toDev close'],
  ['release', { type: 'release' }, 'toCanary canary integ toDev release close'],
  ['rule', { type: 'rule' }, 'ask intake build review close'],
]) {
  test(`${name} flow reaches Owner-approved closure`, () => {
    const core = setup(options);
    const { writer, service, id, message, card, reply } = core;
    try {
      assert.equal(service.ticketView(id).flow, name);
      assert.deepEqual(service.ticketView(id).steps.map((step) => step.key), keys.split(' '));
      for (const key of keys.split(' ')) {
        if (key === 'ask' || ['plan', 'canary'].includes(key)) continue;
        if (['intake', 'split', 'toProto', 'integ'].includes(key)) message(({ intake: 'intake', split: 'start', toProto: 'ready', integ: 'integ' })[key]);
        else if (['research', 'toCanary', 'toDev', 'release', 'close'].includes(key)) {
          const current = card(({ research: 'plan', toCanary: 'canary', toDev: 'dev', release: 'release', close: 'close' })[key]);
          reply(current, true);
          if (key === 'toDev' || key === 'release') writer.step(id, { done: { key } });
        } else writer.step(id, { done: { key } });
      }
      const ticket = service.ticketView(id);
      assert.equal(ticket.state, 'done');
      assert.equal(ticket.column, 'done');
      assert.deepEqual(ticket.steps.map((step) => [step.key, step.state]), keys.split(' ').map((key) => [key, 'done']));
    } finally {
      core.close();
    }
  });
}

