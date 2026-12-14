import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { releaseFixture } from './t257-fixture.mjs';

const replyPath = card => `/api/collab/cards/${card.id}/reply`;

async function oldRelease({f, pm, a, copy}, version) {
  const { store, writer } = f.app.collab;
  const old = store.tx(() => {
    store.silent = true;
    try {
      return writer.card(null, {...copy, ticket:a.id, advance:false, see:version
        ? {...copy.see, report:`正式版本 ${version}（提交 123456789abc），已读回 /version.json 与 /api/health。`}
        : copy.see}, true).card;
    } finally { store.silent = false; }
  });
  assert.equal((await f.owner.req('POST', `/api/collab/cards/${old.id}/check`,
    {json:{item:'step:0',checked:true}})).status, 200);
  return (await pm('GET', `/cards/${old.id}`)).card;
}

test('a settled legacy card for the same ticket cannot satisfy a later release', async t => {
  const ctx = await releaseFixture();
  const { f, a, pm, read, log, copy } = ctx;
  t.after(() => f.close());
  const old = await oldRelease(ctx, '0.69.0');
  assert.equal((await f.owner.req('POST', replyPath(old),
    {json:{clientId:f.op(),rev:old.rev,ok:true}})).status, 200);
  const prior = await read(old.id);
  const sends = [];
  f.app.push.background = fn => fn();
  f.app.push.notify = (...args) => sends.push(args);
  const req = {...copy,ticket:a.id,notify:'default',releaseLog:log,opId:f.op()};
  const stale = {...req,opId:f.op()};
  f.app.collab.operations.run('POST /api/collab/pm/cards',stale,201,null,() => ({card:prior}));
  const cached = await f.pm('POST','/cards',stale);
  assert.equal(cached.status,409);
  assert.equal(cached.body.error.code,'release_replay_mismatch');
  assert.equal(sends.length,0);
  const first = await f.pm('POST','/cards',req);
  assert.equal(first.status,201);
  assert.notEqual(first.body.card.id,old.id);
  assert.deepEqual((await read(first.body.card.id)).releaseLog,log);
  for (const opId of [req.opId, f.op(), stale.opId]) {
    const again = await f.pm('POST','/cards',{...req,opId});
    assert.equal(again.status,201);
    assert.equal(again.body.card.id,first.body.card.id);
    assert.deepEqual(again.body.card.releaseLog,log);
  }
  assert.equal((await pm('GET',`/cards?ticket=${a.id}`)).cards.length,2);
  assert.deepEqual(await read(old.id),prior);
  assert.equal(sends.filter(x => x[1] === 'collab.card').length,1);
});

test('normal T-243 dispatch receipt identifies the original version, not a later dedupe receipt', async t => {
  const { f, a, pm, read, reach, log, copy } = await releaseFixture();
  t.after(() => f.close());
  const send = [];
  f.app.push.background = fn => fn();
  f.app.push.notify = (...args) => send.push(args);
  const dispatch = version => pm('POST', '/cards', {...copy, ticket:a.id, notify:'default',
    opId:`release-card-${version.replaceAll('.', '-')}-${a.id}`}, 201);
  await reach(a.id, '0.68.0');
  const {card:old} = await dispatch('0.68.0');
  assert.equal(old.see.report ?? null, null);
  assert.equal(old.releaseLog, undefined);
  assert.equal((await f.owner.req('POST',`/api/collab/cards/${old.id}/check`,
    {json:{item:'step:0',checked:true}})).status,200);
  assert.equal((await f.owner.req('POST',replyPath(old),
    {json:{clientId:f.op(),rev:old.rev,ok:true}})).status,200);
  const prior = await read(old.id);
  await reach(a.id, '0.69.0');
  const deduped = await dispatch('0.69.0');
  assert.equal(deduped.card.id,old.id);
  assert.equal(deduped.ticket.reach.prod.version,'0.69.0');
  const middle = {...log,version:'0.69.0',changes:[log.changes[0]]};
  const newer = { ...copy, ticket:a.id, notify:'default', opId:'isolated-new-dispatch', releaseLog:middle };
  const first = await pm('POST','/cards',newer,201);
  assert.notEqual(first.card.id,old.id);
  assert.deepEqual((await read(first.card.id)).releaseLog,middle);
  for (const opId of [newer.opId, f.op()]) {
    assert.equal((await pm('POST','/cards',{...newer,opId},201)).card.id,first.card.id);
  }
  assert.deepEqual(await read(old.id),prior);
  assert.deepEqual((await pm('GET',`/cards?ticket=${a.id}`)).cards.map(x=>x.id).sort(),[old.id,first.card.id].sort());
  assert.equal(send.filter(x=>x[1]==='collab.card').length,2);
});

test('same-version legacy retry reports correction required until the verified card is silently corrected', async t => {
  const ctx = await releaseFixture();
  const { f, a, pm, read, log, copy } = ctx;
  t.after(() => f.close());
  const old = (await pm('POST','/cards',{...copy,ticket:a.id,
    opId:`release-card-${log.version.replaceAll('.', '-')}-${a.id}`},201)).card;
  assert.equal((await f.owner.req('POST',`/api/collab/cards/${old.id}/check`,
    {json:{item:'step:0',checked:true}})).status,200);
  const push = () => f.db.prepare('SELECT push_handled_ms FROM nweb_collab_card WHERE id=?').get(old.id);
  f.app.collab.service.holdCard(old.id,{clientId:f.op(),text:'原留言保留'});
  const prior = await read(old.id), priorPush = push();
  const req = { ...copy,ticket:a.id,notify:'default',releaseLog:log,opId:f.op() };
  const sends = [];
  f.app.push.background = fn => fn();
  f.app.push.notify = (...args) => sends.push(args);
  // Persist the reply from a pre-fix successful-but-wrong dedupe, then retry it over HTTP.
  f.app.collab.operations.run('POST /api/collab/pm/cards',req,201,null,() => ({card:prior}));
  for (const opId of [f.op(), req.opId]) {
    const result = await f.pm('POST','/cards',{...req,opId});
    assert.equal(result.status,409);
    assert.equal(result.body.error.code,'release_log_required');
  }
  const corrected = (await pm('PATCH',`/cards/${old.id}`,{ifRev:prior.rev,releaseLog:log})).card;
  assert.deepEqual(await read(old.id),{...prior,rev:prior.rev+1,releaseLog:log});
  for (const opId of [req.opId, f.op()]) {
    const result = await f.pm('POST','/cards',{...req,opId});
    assert.equal(result.status,201);
    assert.deepEqual(result.body.card,corrected);
  }
  assert.deepEqual(push(),priorPush);
  assert.equal(sends.length,0);
  assert.deepEqual((await pm('GET',`/cards?ticket=${a.id}`)).cards,[corrected]);
});

test('pending legacy card without version evidence is not a successful release or a patch target', async t => {
  const ctx = await releaseFixture();
  const { f, a, pm, read, log, copy } = ctx;
  t.after(() => f.close());
  const old = await oldRelease(ctx);
  const req = {...copy,ticket:a.id,releaseLog:log,opId:f.op()};
  const result = await f.pm('POST','/cards',req);
  assert.equal(result.status,409);
  assert.equal(result.body.error.code,'release_version_unverified');
  const patch = await pm('PATCH',`/cards/${old.id}`,{ifRev:old.rev,releaseLog:log},409);
  assert.equal(patch.error.code,'release_version_unverified');
  assert.deepEqual(await read(old.id),old);
  assert.deepEqual((await pm('GET',`/cards?ticket=${a.id}`)).cards,[old]);
});

test('held legacy card without version evidence is replaced by the next release card (T-125 C-155)', async t => {
  const ctx = await releaseFixture();
  const { f, a, pm, read, log, copy } = ctx;
  t.after(() => f.close());
  const old = await oldRelease(ctx);
  assert.equal(old.state, 'pending');
  f.app.collab.service.holdCard(old.id,{clientId:f.op(),text:'要改：原留言保留'});
  const held = await read(old.id);
  assert.equal(held.state, 'held');
  const req = {...copy,ticket:a.id,notify:'default',releaseLog:log,opId:f.op()};
  const first = await f.pm('POST','/cards',req);
  assert.equal(first.status,201);
  assert.notEqual(first.body.card.id,old.id);
  assert.deepEqual((await read(first.body.card.id)).releaseLog,log);
  const after = await read(old.id);
  assert.equal(after.state,'withdrawn');
  assert.equal(after.releaseLog,undefined);
  assert.deepEqual(after.answer ?? null, held.answer ?? null);
  for (const opId of [req.opId, f.op()]) {
    const again = await f.pm('POST','/cards',{...req,opId});
    assert.equal(again.status,201);
    assert.equal(again.body.card.id,first.body.card.id);
  }
  assert.equal((await pm('GET',`/cards?ticket=${a.id}`)).cards.length,2);
});

test('withdrawn or answered legacy card without version evidence does not block the next release card (T-120 C-148)', async t => {
  for (const how of ['withdrawn', 'answered']) {
    const ctx = await releaseFixture();
    const { f, a, pm, read, log, copy } = ctx;
    t.after(() => f.close());
    const old = await oldRelease(ctx);
    if (how === 'withdrawn') f.app.collab.store.db.prepare("UPDATE nweb_collab_card SET state='withdrawn',withdrawn_ms=?,withdraw_reason='并入 T-163' WHERE id=?").run(Date.now(), old.id);
    else assert.equal((await f.owner.req('POST', replyPath(old), {json:{clientId:f.op(),rev:old.rev,ok:true}})).status, 200);
    const settled = await read(old.id);
    assert.equal(settled.state, how);
    const req = {...copy,ticket:a.id,notify:'default',releaseLog:log,opId:f.op()};
    const first = await f.pm('POST','/cards',req);
    assert.equal(first.status,201);
    assert.notEqual(first.body.card.id,old.id);
    assert.deepEqual((await read(first.body.card.id)).releaseLog,log);
    assert.deepEqual(await read(old.id),settled);
    for (const opId of [req.opId, f.op()]) {
      const again = await f.pm('POST','/cards',{...req,opId});
      assert.equal(again.status,201);
      assert.equal(again.body.card.id,first.body.card.id);
    }
    assert.equal((await pm('GET',`/cards?ticket=${a.id}`)).cards.length,2);
    assert.deepEqual(await read(old.id),settled);
  }
});

test('same complete version on each card; Owner actions affect only their own ticket', async t => {
  const { f, pm, ticket, issue, read, reach, log, nextLog, a, b, team, next } = await releaseFixture();
  t.after(() => f.close());
  const stray = await ticket('没有上线的事项', 'internal');
  const edited = fn => { const clone = structuredClone(log); fn(clone); return clone; };
  for (const bad of [
    edited(x => x.version = nextLog.version),
    // T-230: an item live in a newer version now counts as shipped with this one; one never live here still fails.
    edited(x => x.changes.push({ticket:stray.id, source:'internal', kind:'change', change:'没有上线的事项', steps:[]})),
    edited(x => x.changes[0].pain = '没有说过这句'),
    edited(x => x.changes[1].steps = []),
    edited(x => x.changes[2].source = 'owner'),
  ]) await issue(a.id, bad, {}, 400);
  await issue(team.id, log, {}, 409);
  const first = await issue(a.id, log);
  await issue(b.id, edited(x => x.changes.pop()), {}, 400);
  const second = await issue(b.id, log), newer = await issue(next.id, nextLog);
  assert.equal((await issue(a.id, log)).id, first.id); // retry must not duplicate
  assert.deepEqual((await pm('GET', `/cards?ticket=${team.id}`)).cards, []);
  const api = await f.owner.req('GET','/api/collab/board');
  assert.equal(api.status, 200);
  for (const card of [first,second]) {
    assert.deepEqual(api.body.cards.find(x => x.id === card.id).releaseLog, log);
    assert.equal(card.checklist.length, 1, 'whole-version instructions must not become part of this reply');
  }
  assert.deepEqual(newer.releaseLog, nextLog);
  const beforeSecond = await pm('GET', `/tickets/${b.id}`);
  assert.equal((await f.owner.req('POST', replyPath(first), { json: {clientId:f.op(),rev:first.rev,ok:true} })).status, 200);
  assert.equal((await read(first.id)).answer.ok, true);
  assert.deepEqual(await read(second.id), second);
  assert.deepEqual((await pm('GET', `/tickets/${b.id}`)).ticket, beforeSecond.ticket);
  const beforeFirst = await read(first.id);
  const rejected = await f.owner.req('POST', replyPath(second), { json: {clientId:f.op(),rev:second.rev,ok:false,text:'更新入口还是找不到'} });
  assert.equal(rejected.status, 200);
  const pendingLiaison = await read(second.id);
  assert.equal(pendingLiaison.state, 'held');
  assert.equal(pendingLiaison.answer, null);
  assert.equal(pendingLiaison.hold.text, '更新入口还是找不到');
  assert.deepEqual(await read(first.id), beforeFirst);
  assert.deepEqual(await read(newer.id), newer);
  const versionAfter = '0.72.0';
  await reach(a.id, versionAfter);
  const following = await issue(a.id, {version:versionAfter,changes:[log.changes[0]]});
  assert.notEqual(following.id, first.id);
  await reach(a.id, '0.73.0');
  await issue(a.id, {version:'0.73.0',changes:[log.changes[0]]}, {}, 409);
  assert.equal((await read(following.id)).state, 'pending');
  assert.deepEqual((await read(first.id)).releaseLog, log);
  const exp = await pm('GET', '/export');
  assert.deepEqual(exp.cards.find(x => x.id === first.id).releaseLog, log);
});

test('0.52.0 legacy correction is in place, silent and rollbackable without replacing the original checklist or note', async t => {
  const { f, pm, ticket, read, reach } = await releaseFixture();
  t.after(() => f.close());
  const { store,writer,service } = f.app.collab;
  store.setState('counter:T',195);
  const original = await ticket('动态记录：结果通知一键看总结、一键标为已处理', 'unknown');
  assert.equal(original.id,'T-196');
  await reach(original.id, '0.52.0');
  store.setState('counter:C',236);
  const legacy = store.tx(() => {
    store.silent = true;
    try { return writer.card(null, { ticket:original.id,kind:'release',todo:'旧的放出说明',ifNot:'不用现在看',notify:'silent',
      see:{report:'正式版本 0.52.0（提交 715840a4a33d），已读回。'},try:{steps:[{do:'打开动态记录',expect:'出现通知', noShot: '测试卡'}]} }, true).card; }
    finally { store.silent = false; }
  });
  assert.equal(legacy.id,'C-237');
  assert.equal((await f.owner.req('POST',`/api/collab/cards/${legacy.id}/check`,{json:{item:'step:0',checked:true}})).status,200);
  service.holdCard(legacy.id, {clientId:f.op(),text:'已有留言：先留着，之后再看'});
  const before = await read(legacy.id), pre = (await pm('GET','/tickets/T-196')).ticket;
  const sent = () => f.db.prepare('SELECT push_handled_ms FROM nweb_collab_card WHERE id=?').get(legacy.id);
  const oldPush = sent();
  const log = process.env.T257_PROPOSAL ? JSON.parse(readFileSync(process.env.T257_PROPOSAL)).releaseLog
    : {version:'0.52.0',changes:[{ticket:'T-196',kind:'feature',source:'unknown',change:'把待处理结果通知按工单汇总',steps:[{do:'动态记录 → 待处理 → 结果通知，点总结',expect:'按工单逐项显示'}]}]};
  const path = `/cards/${legacy.id}`;
  await pm('PATCH',path,{ifRev:before.rev,releaseLog:log,notice:true},400);
  await pm('PATCH',path,{ifRev:before.rev-1,releaseLog:log},409);
  const fixed = (await pm('PATCH',path,{ifRev:before.rev,releaseLog:log})).card;
  assert.deepEqual(await read(legacy.id),{...before,rev:before.rev+1,releaseLog:log});
  assert.equal(fixed.state,'held');
  assert.equal(fixed.checklist[0].checked,true);
  assert.equal(fixed.answer,null);
  assert.deepEqual((await pm('GET','/tickets/T-196')).ticket,pre);
  assert.deepEqual(sent(),oldPush);
  const reverted = (await pm('PATCH',path,{ifRev:fixed.rev,undoReleaseCopy:true})).card;
  assert.deepEqual(reverted,{...before,rev:fixed.rev+1});
  assert.deepEqual(sent(),oldPush);
});

test('T-417: a withdrawn card does not hold the version; later cards may append to the shared list', async t => {
  const { f, pm, issue, reach, log, a, b, next } = await releaseFixture();
  t.after(() => f.close());
  await reach(next.id, log.version);
  const nextItem = { ticket: next.id, source: 'owner', kind: 'change', change: '搜索入口更清楚', pain: next.said[0], steps: [] };
  const only = id => id === next.id ? { version: log.version, changes: [nextItem] } : ({ version: log.version, changes: log.changes.filter(c => c.ticket === id) });
  const first = await issue(a.id, only(a.id));
  await pm('POST', `/cards/${first.id}/withdraw`, { reason: 'T-417 测试撤回' });
  const second = await issue(b.id, only(b.id));          // A's withdrawn list no longer binds B
  assert.deepEqual(second.releaseLog, only(b.id));
  const rej = await pm('POST', '/cards', { kind: 'release', ticket: next.id, releaseLog: only(next.id), notify: 'silent',
    todo: 'x', ifNot: 'y', see: { text: 'z' }, try: { steps: [] }, reply: { mode: 'pass' } }, 400);
  assert.match(JSON.stringify(rej), /须原样包含该版已有清单的每一条/);
  const both = { version: log.version, changes: [...only(b.id).changes, ...only(next.id).changes] };
  const third = await issue(next.id, both);              // B's item + C's item
  assert.deepEqual(third.releaseLog, both);
  await issue(a.id, only(a.id), {}, 400);                // newest list is now B+C; A-only is refused
});
