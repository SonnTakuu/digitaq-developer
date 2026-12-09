import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hostFamily } from './fixtures/host.mjs';
import AdvDoc from '../shared/advdoc.cjs';

// T-156 原型设计器第一期 B：live 段、replace、库外组件拒收、Owner 自动存、警告清单（检查模块接入点）、出图。
async function setup() {
  const family = await hostFamily();
  const catalog = join(family.dataDir, 'kit-catalog.json');
  writeFileSync(catalog, JSON.stringify({ entries: [
    { id: 'ui.capsule', kind: 'ui', name: { zh: '文字胶囊' } }, { id: 'ui.segment', kind: 'ui', name: { zh: '页内分段切换' } },
    { id: 'ui.round-button', kind: 'ui', name: { zh: '圆形玻璃按钮' } }] }));
  family.config.collab.kitCatalog = catalog;
  const minted = await family.owner.req('POST', '/api/admin/collab/tokens', { json: { label: 'advisor' } });
  const adv = async (method, path, body) => {
    const r = await family.app.request(`/api/collab/pm${path}`, { method, headers: { authorization: `Bearer ${minted.body.token}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const events = [];
  const publish = family.app.hub.publish.bind(family.app.hub);
  family.app.hub.publish = (...args) => { events.push(args); return publish(...args); };
  assert.equal((await family.pm('POST', '/projects', { opId: family.op(), id: 'nweb', name: 'NWEB' })).status, 201);
  const t = (await family.pm('POST', '/tickets', { opId: family.op(), project: 'nweb', title: '相册页', flow: 'full', said: ['要一个相册页'] })).body.ticket;
  assert.equal((await family.pm('POST', `/tickets/${t.id}/step`, { opId: family.op(), to: 'proto' })).status, 200);
  const a = (await family.owner.req('POST', '/api/collab/adv/polish', { json: { ticket: t.id } })).body.advisor;
  return { family, adv, events, a };
}

const tree = () => ({ id: 'n1', t: 'NavigationStack', p: { title: '相册' }, c: [
  { id: 'n2', t: 'Toolbar', p: { place: 'top' }, c: [{ id: 'n3', t: 'ui.capsule', p: { text: '筛选' } }, { id: 'n4', t: 'Spacer' }] },
  { id: 'n5', t: 'VStack', p: { spacing: 'm' }, c: [{ id: 'n6', t: 'ui.segment', p: { items: '全部,收藏' } }] },
  { id: 'n8', t: 'HStack', c: [] },
] });
const liveItem = (over = {}) => ({ id: 'l1', op: 'text', target: { selector: '#title', text: '相册' }, value: '我的相册', ...over });

test('replace swaps a component in place (same id, same position), with or without new props; reads as 换', () => {
  const doc = { root: tree() };
  assert.deepEqual(AdvDoc.apply(doc, [{ op: 'replace', id: 'n3', to: 'ui.round-button' }]), []);
  const n3 = AdvDoc.find(doc, 'n3');
  assert.equal(n3.t, 'ui.round-button');
  assert.deepEqual(n3.p, { text: '筛选' });
  assert.deepEqual(AdvDoc.find(doc, 'n2').c.map(c => c.id), ['n3', 'n4']);
  assert.deepEqual(AdvDoc.apply(doc, [{ op: 'replace', id: 'n3', to: 'ui.capsule', p: { text: '按年份' } }]), []);
  assert.deepEqual(AdvDoc.find(doc, 'n3').p, { text: '按年份' });
  for (const bad of [{ op: 'replace', id: 'nope', to: 'ui.capsule' }, { op: 'replace', id: 'n3' }, { op: 'replace', id: 'n3', to: 'ui.capsule', p: 'x' }]) assert.equal(AdvDoc.apply(doc, [bad]).length, 1);
  assert.match(AdvDoc.opText({ op: 'replace', id: 'n3', from: 'ui.capsule', to: 'ui.round-button' }, doc, doc, { 'ui.capsule': '文字胶囊', 'ui.round-button': '圆形玻璃按钮' }), /^换：.*原来是文字胶囊，换成圆形玻璃按钮$/);
});

test('live segment: shape is checked like root (op, target.selector, ids, Kit ids); live.add upserts, live.remove drops', () => {
  const kit = new Map([['ui.capsule', '文字胶囊'], ['ui.segment', '页内分段切换']]);
  const ok = { root: tree(), live: [liveItem(), liveItem({ id: 'l2', op: 'kit', kit: 'ui.capsule', value: null })] };
  assert.deepEqual(AdvDoc.check(ok, kit), []);
  const codes = live => AdvDoc.check({ root: tree(), live }, kit).map(p => p.code);
  assert.deepEqual(codes('x'), ['bad_doc']);
  assert.deepEqual(codes([liveItem({ op: 'paint' })]), ['bad_doc']);
  assert.deepEqual(codes([liveItem({ target: { text: 'x' } })]), ['bad_doc']);
  assert.deepEqual(codes([liveItem({ extra: 1 })]), ['bad_doc']);
  assert.deepEqual(codes([liveItem({ op: 'swap' })]), ['bad_doc']);   // swap / kit need a Kit id
  assert.deepEqual(codes([liveItem(), liveItem()]), ['dup_id']);
  assert.deepEqual(codes([liveItem({ op: 'kit', kit: 'ui.nope' })]), ['not_in_kit']);
  const doc = { root: tree() };
  assert.deepEqual(AdvDoc.apply(doc, [{ op: 'live.add', item: liveItem() }, { op: 'live.add', item: liveItem({ value: '全部照片' }) }, { op: 'live.add', item: liveItem({ id: 'l2', op: 'del' }) }]), []);
  assert.deepEqual(doc.live.map(x => [x.id, x.value]), [['l1', '全部照片'], ['l2', '我的相册']]);
  assert.deepEqual(AdvDoc.apply(doc, [{ op: 'live.remove', id: 'l2' }]), []);
  assert.equal(AdvDoc.apply(doc, [{ op: 'live.remove', id: 'l2' }]).length, 1);
  assert.equal(AdvDoc.apply(doc, [{ op: 'live.add', item: { id: 'l3' } }]).length, 1);
  assert.match(AdvDoc.opText({ op: 'live.add', item: liveItem() }, doc, doc), /^真界面上改：改字「相册」 → 「我的相册」$/);
});

test('agent patch: set + move + replace in one call is one rev; the reply carries the warning list; old documents without live still read and patch', async () => {
  const { family, adv, a } = await setup();
  try {
    assert.equal((await adv('PUT', `/adv/${a.id}/doc`, { opId: family.op(), baseRev: 0, root: tree() })).status, 200);
    // an old document (before T-156) has no live field: it still reads and patches
    const raw = family.app.collab.store.getState(`advdoc:${a.id}`);
    delete raw.live; delete raw.agent;
    family.app.collab.store.setState(`advdoc:${a.id}`, raw);
    assert.equal((await adv('GET', `/adv/${a.id}/doc`)).body.doc.live, undefined);
    const ops = [
      { op: 'set', id: 'n3', key: 'text', to: '按年份' },
      { op: 'move', id: 'n6', to: { parent: 'n8', index: 0 } },
      { op: 'replace', id: 'n3', to: 'ui.round-button' },
    ];
    const r = await adv('PUT', `/adv/${a.id}/doc`, { opId: family.op(), baseRev: 1, ops, agent: 'des' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.doc.rev, 2);
    assert.equal(r.body.doc.by, 'agent');
    assert.equal(r.body.doc.agent, 'des');
    assert.deepEqual(r.body.doc.live, []);
    assert.equal(r.body.check.rev, 2);
    assert.ok(Array.isArray(r.body.check.warnings));
    const d = (await adv('GET', `/adv/${a.id}/doc`)).body.doc;
    assert.equal(AdvDoc.find(d, 'n3').t, 'ui.round-button');
    assert.equal(AdvDoc.find(d, 'n3').p.text, '按年份');
    assert.deepEqual(AdvDoc.find(d, 'n8').c.map(c => c.id), ['n6']);
  } finally { family.close(); }
});

test('Kit ids outside the catalog are refused with not_in_kit (put, patch add / replace / live); nothing is written; the refusal carries a kit-only warning', async () => {
  const { family, adv, a, events } = await setup();
  try {
    assert.equal((await adv('PUT', `/adv/${a.id}/doc`, { opId: family.op(), baseRev: 0, root: tree() })).status, 200);
    events.length = 0;
    const tries = [
      { ops: [{ op: 'replace', id: 'n3', to: 'ui.nope' }] },
      { ops: [{ op: 'set', id: 'n6', key: 'items', to: 'x' }, { op: 'add', id: 'n9', node: { id: 'n9', t: 'ui.nope' }, to: { parent: 'n5', index: 0 } }] },
      { ops: [{ op: 'live.add', item: liveItem({ op: 'swap', kit: 'ui.nope' }) }] },
      { root: (() => { const r = tree(); r.c[2].c.push({ id: 'n9', t: 'ui.nope' }); return r; })() },
    ];
    for (const body of tries) {
      const r = await adv('PUT', `/adv/${a.id}/doc`, { opId: family.op(), baseRev: 1, ...body });
      assert.equal(r.status, 422, JSON.stringify(r.body));
      assert.equal(r.body.error.code, 'not_in_kit', JSON.stringify(r.body));
      assert.deepEqual(r.body.error.warnings.map(w => [w.rule, w.kind, w.severity]), [['kit-only', 'not-in-kit', 'error']]);
      assert.ok(r.body.error.warnings[0].nodeId);
    }
    const d = (await adv('GET', `/adv/${a.id}/doc`)).body.doc;
    assert.equal(d.rev, 1);
    assert.deepEqual(d.root, tree());
    assert.equal(events.filter(e => e[1] === 'collab.adv.doc').length, 0);
    // an op that fails for another reason keeps its old code
    const other = await adv('PUT', `/adv/${a.id}/doc`, { opId: family.op(), baseRev: 1, ops: [{ op: 'remove', id: 'n1' }] });
    assert.equal(other.body.error.code, 'ops_failed');
  } finally { family.close(); }
});

test('live changes: agent live.add / Owner auto-save PUT (by=owner, no chat message) each bump rev and push collab.adv.doc; whole-tree put keeps live', async () => {
  const { family, adv, a, events } = await setup();
  try {
    assert.equal((await adv('PUT', `/adv/${a.id}/doc`, { opId: family.op(), baseRev: 0, root: tree() })).status, 200);
    events.length = 0;
    const r1 = await adv('PUT', `/adv/${a.id}/doc`, { opId: family.op(), baseRev: 1, ops: [{ op: 'live.add', item: liveItem() }] });
    assert.equal(r1.status, 200, JSON.stringify(r1.body));
    assert.deepEqual(r1.body.doc.live, [liveItem()]);
    const before = (await family.owner.req('GET', `/api/chat/conversations/${a.id}/messages`)).body;
    const r2 = await family.owner.req('PUT', `/api/collab/adv/${a.id}/doc`, { json: { baseRev: 2, ops: [{ op: 'live.add', item: liveItem({ id: 'l2', op: 'del', target: { selector: '.toolbar > .more' }, value: null }) }, { op: 'set', id: 'n3', key: 'text', to: '年份' }] } });
    assert.equal(r2.status, 200, JSON.stringify(r2.body));
    assert.equal(r2.body.doc.rev, 3);
    assert.equal(r2.body.doc.by, 'owner');
    assert.equal(r2.body.doc.agent, undefined);
    assert.deepEqual(r2.body.doc.live.map(x => x.id), ['l1', 'l2']);
    const after = (await family.owner.req('GET', `/api/chat/conversations/${a.id}/messages`)).body;
    assert.equal(JSON.stringify(after), JSON.stringify(before));   // auto-save posts nothing
    assert.deepEqual(events.filter(e => e[1] === 'collab.adv.doc').map(e => e[2]), [{ adv: a.id, rev: 2, by: 'agent', agent: 'advisor' }, { adv: a.id, rev: 3, by: 'owner' }]);
    // stale base on auto-save: 409 with the current doc
    assert.equal((await family.owner.req('PUT', `/api/collab/adv/${a.id}/doc`, { json: { baseRev: 2, ops: [{ op: 'live.remove', id: 'l1' }] } })).status, 409);
    // whole-tree put without live keeps the Owner's live changes; with live replaces them
    const r3 = await adv('PUT', `/adv/${a.id}/doc`, { opId: family.op(), baseRev: 3, root: tree() });
    assert.deepEqual(r3.body.doc.live.map(x => x.id), ['l1', 'l2']);
    const r4 = await adv('PUT', `/adv/${a.id}/doc`, { opId: family.op(), baseRev: 4, root: tree(), live: [] });
    assert.deepEqual(r4.body.doc.live, []);
    // ops together with root / live are refused
    assert.equal((await adv('PUT', `/adv/${a.id}/doc`, { opId: family.op(), baseRev: 5, ops: [], live: [] })).status, 400);
    // the Owner's ✓ commit keeps live too
    const c = await family.owner.req('POST', `/api/collab/adv/${a.id}/doc/commit`, { json: { baseRev: 5, root: tree(), notes: [], live: [liveItem()], ops: [{ op: 'live.add', item: liveItem() }] } });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    assert.deepEqual(c.body.doc.live, [liveItem()]);
  } finally { family.close(); }
});

test('warning list: structural on write, render in the background by rev; check?wait waits; collab.adv.check is pushed; shots go through the check module', async () => {
  const { family, adv, a, events } = await setup();
  try {
    let release;
    const calls = [];
    family.app.collab.advdoc.useChecker({
      engine: 'fake',
      structural: doc => [{ nodeId: 'n3', tier: 'all', rule: '8.4-3', kind: 'spec', message: `结构 ${doc.rev}`, severity: 'warn' }],
      render: async (doc, o) => {
        calls.push({ rev: doc.rev, shots: o.shots, tiers: o.tiers, themes: o.themes, outDir: o.outDir });
        if (o.shots) return { warnings: [], shots: o.tiers.flatMap(t => o.themes.map(th => ({ tier: t, theme: th, path: join(o.outDir, `${t}-${th}.png`) }))) };
        await new Promise(r => { release = r; });
        return { warnings: [{ nodeId: 'n6', tier: 'narrow', rule: '附录A-三-2', kind: 'truncate', message: '文字被截断', severity: 'error' }] };
      },
    });
    assert.deepEqual((await adv('GET', `/adv/${a.id}/doc/check`)).body, { check: null });
    const put = await adv('PUT', `/adv/${a.id}/doc`, { opId: family.op(), baseRev: 0, root: tree() });
    assert.deepEqual(put.body.check.warnings.map(w => w.message), ['结构 1']);
    assert.equal(put.body.check.done, false);
    assert.equal(put.body.check.engine, 'fake');
    // no wait: what is there now
    const now = await adv('GET', `/adv/${a.id}/doc/check`);
    assert.equal(now.body.check.done, false);
    // wait: resolves when the render finishes
    const waiting = adv('GET', `/adv/${a.id}/doc/check?wait=30`);
    await new Promise(r => setTimeout(r, 50));
    release();
    const done = (await waiting).body.check;
    assert.equal(done.done, true);
    assert.equal(done.rev, 1);
    assert.deepEqual(done.warnings.map(w => [w.nodeId, w.rule, w.kind]), [['n3', '8.4-3', 'spec'], ['n6', '附录A-三-2', 'truncate']]);
    assert.ok(Date.parse(done.ranAt));
    assert.deepEqual(events.filter(e => e[1] === 'collab.adv.check').map(e => e[2]), [{ adv: a.id, rev: 1, count: 2, errors: 1 }]);
    // the Owner reads the same list
    assert.deepEqual((await family.owner.req('GET', `/api/collab/adv/${a.id}/doc/check`)).body.check, done);
    // shots: tiers / themes default to all, validated
    const s = await adv('POST', `/adv/${a.id}/doc/shots`, { tiers: ['narrow', 'wide'] });
    assert.equal(s.status, 200, JSON.stringify(s.body));
    assert.equal(s.body.shots.length, 4);
    assert.ok(s.body.shots[0].path.includes(join('advshots', a.id, '1')));
    assert.equal((await adv('POST', `/adv/${a.id}/doc/shots`, {})).body.shots.length, 10);
    assert.equal((await adv('POST', `/adv/${a.id}/doc/shots`, { tiers: ['huge'] })).status, 400);
  } finally { family.close(); }
});

test('the default check module is the real one (T-156 D); without a browser environment the render part says why, shots answer 503', async () => {
  const { family, adv, a } = await setup();
  family.config.collab.advCheck = { python: join(family.dataDir, 'no-such-python') };
  try {
    await adv('PUT', `/adv/${a.id}/doc`, { opId: family.op(), baseRev: 0, root: tree() });
    const c = (await adv('GET', `/adv/${a.id}/doc/check?wait=5`)).body.check;
    assert.deepEqual([c.done, c.rev, c.engine], [true, 1, 'advcheck-1']);
    assert.deepEqual(c.warnings.map(w => [w.rule, w.severity]), [['check', 'warn']]);
    assert.equal(c.warnings[0].message, '检查这次没跑成，不影响编辑，已记下');   // 给人看的只有这一句：不带报错原文、路径、环境变量名
    assert.doesNotMatch(JSON.stringify(c), /no-such-python|ADVCHECK|\/Users|\.py|at /);
    const s = await adv('POST', `/adv/${a.id}/doc/shots`, {});
    assert.equal(s.status, 503, JSON.stringify(s.body));
  } finally { family.close(); }
});
