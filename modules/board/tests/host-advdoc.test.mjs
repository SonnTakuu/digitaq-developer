import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { join } from 'node:path';
import { hostFamily } from './fixtures/host.mjs';
import AdvDoc from '../shared/advdoc.cjs';

// T-163 原型设计器：打磨对话的原型文档（存储、三个接口、事件、✓ 进对话和收件箱）
async function setup() {
  const family = await hostFamily();
  const catalog = join(family.dataDir, 'kit-catalog.json');
  writeFileSync(catalog, JSON.stringify({ entries: [{ id: 'ui.capsule', kind: 'ui', name: { zh: '文字胶囊' } }, { id: 'ui.segment', kind: 'ui', name: { zh: '页内分段切换' } }, { id: 'mod.x', kind: 'mod', name: { zh: '模块' } }] }));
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
  return { family, adv, events, a, t };
}

const tree = () => ({ id: 'n1', t: 'NavigationStack', p: { title: '相册' }, c: [
  { id: 'n2', t: 'Toolbar', p: { place: 'top' }, c: [{ id: 'n3', t: 'ui.capsule', p: { text: '筛选', icon: 'filter' } }, { id: 'n4', t: 'Spacer' }] },
  { id: 'n5', t: 'VStack', p: { spacing: 'm' }, c: [{ id: 'n6', t: 'ui.segment', p: { items: '全部,收藏' } }, { id: 'n7', t: 'Placeholder', p: { text: '年份切换', size: 'm' } }] },
  { id: 'n8', t: 'HStack', c: [] },
] });

function canvas(globals = {}) {
  const el = { addEventListener() {}, querySelectorAll: () => [], querySelector: () => null, classList: { toggle() {} } };
  const catalog = JSON.parse(readFileSync(new URL('../../../frontend/.kit/catalog.json', import.meta.url), 'utf8')).entries;   // 浏览器里构建会内联同一份目录
  const ctx = { __AdvDocCatalog: catalog, addEventListener() {}, document: { addEventListener() {}, createElement: () => el, getElementById: () => null }, ...globals };
  ctx.window = ctx;
  for (const file of ['modules/board/shared/advdoc.cjs', 'frontend/lib/designer/designer.js', 'frontend/lib/designer/wire.js']) {
    runInNewContext(readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8'), ctx, { filename: file });
  }
  return ctx;
}

test('canvas and actual commit route agree on toolbar, tab, and navigation page placements', async () => {
  const { family, adv, a } = await setup();
  try {
    const nav = tree();
    nav.c.push({ id: 'bottom', t: 'Toolbar', p: { place: 'bottom' }, c: [] });
    const root = { id: 'tabs', t: 'TabView', c: [{ id: 'tab', t: 'Tab', c: [nav, { id: 'empty', t: 'NavigationStack', c: [] }] }] };
    const { DZ, AdvDoc: browserRules } = canvas();
    let rev = 0;
    for (const [t, parent, allowed] of [
      ['Toolbar', 'empty', true], ['Toolbar', 'n5', false], ['Toolbar', 'n1', false],
      ['Tab', 'tabs', true], ['Tab', 'n1', false],
      ['NavigationStack', 'tab', true], ['NavigationStack', 'n1', false],
    ]) {
      const seeded = await adv('PUT', `/adv/${a.id}/doc`, { baseRev: rev, root, opId: family.op() });
      assert.equal(seeded.status, 200);
      const doc = seeded.body.doc, at = DZ.find(doc, parent);
      rev = doc.rev;
      assert.equal(DZ.accepts(doc, at, t), allowed, `${t} → ${parent}`);
      const node = { id: 'added', t, p: t === 'Toolbar' ? { place: browserRules.freePlace(at) ?? 'top' } : {}, c: [] };
      at.c.push(node);
      const result = await family.owner.req('POST', `/api/collab/adv/${a.id}/doc/commit`, { json: {
        baseRev: rev, root: doc.root, ops: [{ op: 'add', id: node.id, node, to: { parent, index: at.c.length - 1 } }],
      } });
      assert.equal(result.status, allowed ? 200 : 422, `${t} → ${parent}`);
      if (allowed) rev = result.body.doc.rev;
      else assert.equal(result.body.error.code, 'bad_place');
    }
  } finally { family.close(); }
});

// T-156 第一期：没有草稿了，每一步自动存（PUT /doc，by=owner）。服务端不收（放错位置、库外组件）＝页面退回服务端那一版并说原因，
// 不留一份存不上的改动；提交＝把上次提交以来的改动清单经 /doc/commit 发进对话（这一条走真的提交接口）。
test('auto-save: a refused step goes back to the server version with the reason; submit sends the list through the real commit route', async () => {
  const { family, adv, a } = await setup();
  try {
    const seeded = await adv('PUT', `/adv/${a.id}/doc`, { baseRev: 0, root: tree(), opId: family.op() });
    assert.equal(seeded.status, 200);
    const said = [], calls = [];
    let saved;
    const savedOnce = new Promise(resolve => { saved = resolve; });
    const globals = {
      KIT: { d: { L: [] } }, chsse: { open() {} }, advPane() {}, imBottom() {}, setTimeout: (f, ms) => ms >= 1000 ? 0 : setTimeout(f, 0), clearTimeout: t => clearTimeout(t),
      localStorage: { setItem() {}, getItem: () => null, removeItem() {} },
      cfReq: async (method, url, json) => {
        calls.push([method, url]);
        if (method === 'PUT') {   // 自动存（服务端 T-156 B 的 PUT /doc）：照它拒收放错位置时的回包（422 bad_place）
          if (calls.filter(c => c[0] === 'PUT').length > 3) throw new Error('auto-save keeps retrying');
          saved(); throw { status: 422, body: { code: 'bad_place', message: '顶部工具栏最多一个', problems: [{ code: 'bad_place', id: 'old-toolbar', message: '顶部工具栏最多一个' }] } };
        }
        const response = await family.owner.req(method, url, { json });
        if (response.status >= 400) throw { status: response.status, body: response.body.error };
        return { j: response.body };
      },
      toast: s => said.push(s),
    };
    const { DZ: dz } = canvas(globals);
    dz.adv = a.id;
    dz.onRemote(seeded.body.doc, 'agent');
    const server = JSON.stringify(dz.base.root);
    dz.edit(d => d.root.c.push({ id: 'old-toolbar', t: 'Toolbar', c: [] }));   // 第二个顶部工具栏：服务端不收
    await savedOnce; await new Promise(r => setImmediate(r));
    assert.match(said.join('\n'), /这一步没存上：.*顶部工具栏最多一个/);
    assert.equal(JSON.stringify(dz.base.root), server);
    assert.equal(dz.dirty(), false);
    // 提交：上次提交以来没有改动 → 不发；改一处字（模拟已存好）再提交 → 走真的 /doc/commit，对话里出改动清单
    dz.commit(); assert.match(said.at(-1), /没有改动/);
    dz.base = AdvDoc.clone(dz.server); AdvDoc.find(dz.base, 'n3').p.text = '按年份';
    dz.server = AdvDoc.clone(dz.base);   // 当作已自动存好
    dz.commit();
    await new Promise(r => setTimeout(r, 50));
    assert.deepEqual(calls.at(-1), ['POST', `/api/collab/adv/${a.id}/doc/commit`]);
    assert.match(dz.banner, /^已提交给顾问，正在出第 \d+ 版方案$/);   // 版本号只有方案这一个（和看板卡同号），不再报设计文档的版号
    const lines = (await family.owner.req('GET', `/api/collab/adv/${a.id}/doc`)).body.doc;
    assert.equal(AdvDoc.find(lines, 'n3').p.text, '按年份');
  } finally { family.close(); }
});

test('advdoc: GET / PUT by the advisor token, 409 on a stale baseRev, 422 on unknown type / duplicate id / wrong place / Kit id not in the catalog, patch by ops', async () => {
  const { family, adv, events, a, t } = await setup();
  try {
    assert.deepEqual((await family.owner.req('GET', `/api/collab/adv/${a.id}/doc`)).body, { doc: null });
    assert.equal((await family.owner.req('GET', '/api/collab/adv/nope/doc')).status, 404);
    // only the advisor token writes
    assert.equal((await family.pm('PUT', `/adv/${a.id}/doc`, { opId: family.op(), baseRev: 0, root: tree() })).status, 403);

    const bad = async (root, code) => {
      const r = await adv('PUT', `/adv/${a.id}/doc`, { opId: family.op(), baseRev: 0, root });
      assert.equal(r.status, 422, JSON.stringify(r.body));
      assert.equal(r.body.error.code, code, JSON.stringify(r.body));
      assert.ok(r.body.error.problems.length >= 1);
    };
    const r1 = tree(); r1.c[2].t = 'Box'; await bad(r1, 'unknown_type');
    const r2 = tree(); r2.c[2].id = 'n3'; await bad(r2, 'dup_id');
    const r3 = tree(); r3.c[2].c.push({ id: 'n9', t: 'Tab', p: { title: 'x' }, c: [] }); await bad(r3, 'bad_place');
    const r4 = tree(); r4.c[1].c.push({ id: 'n9', t: 'Spacer' }); r4.c[1].c.push({ id: 'n10', t: 'Toolbar', c: [] }); await bad(r4, 'bad_place');
    const r5 = tree(); r5.c[2].c.push({ id: 'n9', t: 'ui.nope' }); await bad(r5, 'not_in_kit');
    const r6 = tree(); r6.c[2].c.push({ id: 'n9', t: 'mod.x' }); await bad(r6, 'unknown_type');   // modules are not components
    await bad({ id: 'r', t: 'VStack', c: [] }, 'bad_place');   // the outermost node is a navigation stack, tab bar or split view

    const put = await adv('PUT', `/adv/${a.id}/doc`, { opId: family.op(), baseRev: 0, root: tree(), title: '相册页' });
    assert.equal(put.status, 200, JSON.stringify(put.body));
    assert.equal(put.body.doc.rev, 1);
    assert.equal(put.body.doc.by, 'agent');
    assert.equal(put.body.doc.ticket, t.id);
    const ev = events.filter(e => e[1] === 'collab.adv.doc');
    assert.deepEqual(ev.map(e => [e[2], e[3]]), [[{ adv: a.id, rev: 1, by: 'agent', agent: 'advisor' }, { durable: false }]]);   // T-156: who wrote it
    const got = (await family.owner.req('GET', `/api/collab/adv/${a.id}/doc`)).body.doc;
    assert.equal(got.rev, 1);
    assert.equal(got.title, '相册页');
    assert.deepEqual((await adv('GET', `/adv/${a.id}/doc`)).body.doc, got);

    // stale baseRev: 409 with the current document
    const late = await adv('PUT', `/adv/${a.id}/doc`, { opId: family.op(), baseRev: 0, root: tree() });
    assert.equal(late.status, 409);
    assert.equal(late.body.error.doc.rev, 1);

    // patch by ops (the five kinds), all-or-nothing
    const ops = [
      { op: 'move', id: 'n3', to: { parent: 'n8', index: 0 } },
      { op: 'add', id: 'n9', node: { id: 'n9', t: 'ui.capsule', p: { text: '新建' } }, to: { parent: 'n5', index: 0 } },
      { op: 'remove', id: 'n7' },
      { op: 'set', id: 'n6', key: 'items', to: '全部,视频' },
      { op: 'note', id: 'a1', node: 'n5', text: '这一排太挤', by: 'agent' },
    ];
    const patched = await adv('PUT', `/adv/${a.id}/doc`, { opId: family.op(), baseRev: 1, ops });
    assert.equal(patched.status, 200, JSON.stringify(patched.body));
    const d2 = patched.body.doc;
    assert.equal(d2.rev, 2);
    assert.deepEqual(AdvDoc.find(d2, 'n8').c.map(c => c.id), ['n3']);
    assert.deepEqual(AdvDoc.find(d2, 'n5').c.map(c => c.id), ['n9', 'n6']);
    assert.equal(AdvDoc.find(d2, 'n6').p.items, '全部,视频');
    assert.deepEqual(d2.notes, [{ id: 'a1', node: 'n5', text: '这一排太挤', by: 'agent', done: false }]);
    const failing = await adv('PUT', `/adv/${a.id}/doc`, { opId: family.op(), baseRev: 2, ops: [{ op: 'set', id: 'n6', key: 'text', to: 'x' }, { op: 'move', id: 'n9', to: { parent: 'n2', index: 0 } }, { op: 'move', id: 'n5', to: { parent: 'n8', index: 0 } }, { op: 'add', id: 'n20', node: { id: 'n20', t: 'Tab', c: [] }, to: { parent: 'n5', index: 0 } }] });
    assert.equal(failing.status, 422, JSON.stringify(failing.body));
    assert.equal(failing.body.error.failed.length, 1);   // only the Tab inside a stack does not fit
    assert.equal((await adv('GET', `/adv/${a.id}/doc`)).body.doc.rev, 2);
  } finally { family.close(); }
});

test('advdoc commit: the Owner\'s ✓ saves the tree (by=owner) and posts a readable list into the conversation; the inbox item carries the ops; a stale base is re-applied by id', async () => {
  const { family, adv, events, a } = await setup();
  try {
    assert.equal((await adv('PUT', `/adv/${a.id}/doc`, { opId: family.op(), baseRev: 0, root: tree() })).status, 200);
    // the Owner moves 筛选 into the second row, renames it and adds a placeholder and a note
    const draft = { root: tree(), notes: [] };
    const cap = draft.root.c[0].c.shift(); cap.p.text = '按年份';
    draft.root.c[2].c.push(cap);
    draft.root.c[1].c.push({ id: 'o1', t: 'Placeholder', p: { text: '这里要一个切换年份的按钮', size: 'm' } });
    draft.notes.push({ id: 'a1', node: 'n5', text: '这一排太挤', by: 'owner', done: false });
    const ops = [
      { op: 'move', id: 'n3', from: { parent: 'n2', index: 0 }, to: { parent: 'n8', index: 0 } },
      { op: 'add', id: 'o1', node: { id: 'o1', t: 'Placeholder', p: { text: '这里要一个切换年份的按钮', size: 'm' } }, to: { parent: 'n5', index: 2 } },
      { op: 'set', id: 'n3', key: 'text', from: '筛选', to: '按年份' },
      { op: 'note', id: 'a1', node: 'n5', text: '这一排太挤' },
    ];
    // illegal tree → 422, nothing posted
    const badRoot = tree(); badRoot.c.push({ id: 'zz', t: 'Tab', c: [] });
    assert.equal((await family.owner.req('POST', `/api/collab/adv/${a.id}/doc/commit`, { json: { baseRev: 1, ops, root: badRoot, notes: [] } })).status, 422);
    events.length = 0;
    const c1 = await family.owner.req('POST', `/api/collab/adv/${a.id}/doc/commit`, { json: { baseRev: 1, ops, ...draft } });
    assert.equal(c1.status, 200, JSON.stringify(c1.body));
    assert.equal(c1.body.doc.rev, 2);
    assert.equal(c1.body.doc.by, 'owner');
    assert.deepEqual(c1.body.failed, []);
    assert.ok(events.some(e => e[1] === 'collab.adv.doc' && e[2].rev === 2 && e[2].by === 'owner'));
    // the message is in the conversation, from the Owner, readable
    const msgs = (await family.owner.req('GET', `/api/chat/conversations/${a.id}/messages`)).body;
    const list = (msgs.messages ?? msgs.items ?? []);
    const mine = list.find(m => m.id === c1.body.msgUid);
    assert.ok(mine, JSON.stringify(list.map(m => m.id)));
    assert.match(mine.text ?? mine.body, /【画布改动 4 处】/);
    assert.match(mine.text ?? mine.body, /挪动：「按年份」文字胶囊，从 「相册」导航页 › 工具栏 第 1 个 → 「相册」导航页 › 横排 第 1 个/);
    assert.match(mine.text ?? mine.body, /新增：占位块「这里要一个切换年份的按钮」/);
    assert.match(mine.text ?? mine.body, /改：「按年份」文字胶囊 的文字：「筛选」 → 「按年份」/);
    assert.match(mine.text ?? mine.body, /批注：竖排：「这一排太挤」/);
    // the inbox item (advisor conversation) carries the ops for the bridge
    const items = (await family.pm('GET', `/inbox?state=all&conv=advisor`)).body.items;
    const it = items.find(i => i.say?.msgUid === c1.body.msgUid);
    assert.ok(it, JSON.stringify(items));
    assert.equal(it.ctx.adv, a.id);
    assert.equal(it.say.doc.rev, 2);
    assert.equal(it.say.doc.ops.length, 4);
    assert.deepEqual(it.say.doc.failed, []);

    // the agent changes the document meanwhile (removes the HStack holding 按年份); the Owner's next ✓ is based on rev 2
    const agentOps = [{ op: 'remove', id: 'n8' }];
    assert.equal((await adv('PUT', `/adv/${a.id}/doc`, { opId: family.op(), baseRev: 2, ops: agentOps })).status, 200);
    const late = [
      { op: 'set', id: 'n3', key: 'text', from: '按年份', to: '年份' },   // n3 went away with n8: cannot be applied
      { op: 'set', id: 'n6', key: 'items', from: '全部,收藏', to: '全部,视频' },
    ];
    const c2 = await family.owner.req('POST', `/api/collab/adv/${a.id}/doc/commit`, { json: { baseRev: 2, ops: late, root: tree(), notes: [] } });
    assert.equal(c2.status, 200, JSON.stringify(c2.body));
    assert.equal(c2.body.doc.rev, 4);
    assert.equal(AdvDoc.find(c2.body.doc, 'n8'), null);   // the agent's removal stays
    assert.equal(AdvDoc.find(c2.body.doc, 'n6').p.items, '全部,视频');
    assert.deepEqual(c2.body.failed, [late[0]]);
    const m2 = (await family.owner.req('GET', `/api/chat/conversations/${a.id}/messages`)).body;
    const t2 = (m2.messages ?? m2.items).find(m => m.id === c2.body.msgUid);
    assert.match(t2.text ?? t2.body, /【画布改动 2 处】/);
    assert.match(t2.text ?? t2.body, /（没接上，请你看着办）改：/);
    const it2 = (await family.pm('GET', `/inbox?state=all&conv=advisor`)).body.items.find(i => i.say?.msgUid === c2.body.msgUid);
    assert.deepEqual(it2.say.doc.failed, [late[0]]);
    assert.deepEqual(it2.say.doc.ops, [late[1]]);
    // a base newer than the document is refused
    assert.equal((await family.owner.req('POST', `/api/collab/adv/${a.id}/doc/commit`, { json: { baseRev: 9, ops: late, root: tree(), notes: [] } })).status, 409);
    // an ordinary message in the same conversation carries no doc (T-120 unchanged)
    const plain = await family.owner.req('POST', `/api/chat/conversations/${a.id}/messages`, { json: { clientId: 'say-plain-synthetic', kind: 'text', text: '标题再大一点' } });
    const it3 = (await family.pm('GET', `/inbox?state=all&conv=advisor`)).body.items.find(i => i.say?.msgUid === plain.body.message.id);
    assert.equal(it3.say.doc, undefined);
  } finally { family.close(); }
});

test('advdoc rules: accepts() matches the placement table', () => {
  const doc = { root: tree() };
  const nav = doc.root, vs = AdvDoc.find(doc, 'n5'), tb = AdvDoc.find(doc, 'n2');
  assert.equal(AdvDoc.accepts(doc, nav, 'Sheet'), true);
  assert.equal(AdvDoc.accepts(doc, vs, 'Sheet'), false);
  assert.equal(AdvDoc.accepts(doc, vs, 'Spacer'), true);
  assert.equal(AdvDoc.accepts(doc, tb, 'VStack'), false);
  assert.equal(AdvDoc.accepts(doc, tb, 'ui.capsule'), true);
  assert.equal(AdvDoc.accepts(doc, vs, 'NavigationStack'), false);
  assert.equal(AdvDoc.accepts(doc, vs, 'n5' && 'VStack', 'n5'), false);   // not into itself
  assert.equal(AdvDoc.accepts(doc, null, 'TabView'), true);
  assert.equal(AdvDoc.accepts(doc, null, 'VStack'), false);
  assert.deepEqual(AdvDoc.check({ root: { id: 'r', t: 'TabView', c: [{ id: 't1', t: 'Tab', p: { title: '相册' }, c: [{ id: 's', t: 'NavigationSplitView', c: [{ id: 'sb', t: 'Sidebar', c: [] }, { id: 'dt', t: 'Detail', c: [{ id: 'ns', t: 'NavigationStack', c: [] }] }] }] }] } }, {}), []);
  assert.equal(AdvDoc.check({ root: { id: 's', t: 'NavigationSplitView', c: [{ id: 'dt', t: 'Detail', c: [] }] } }, {})[0].code, 'bad_place');
});

test('advdoc rules: set key t swaps the component type (the editor\'s 换 button), and reads as 换', () => {
  const doc = { root: tree() };
  assert.deepEqual(AdvDoc.apply(doc, [{ op: 'set', id: 'n3', key: 't', from: 'ui.capsule', to: 'ui.round-button' }]), []);
  assert.equal(AdvDoc.find(doc, 'n3').t, 'ui.round-button');
  assert.equal(AdvDoc.find(doc, 'n3').p.t, undefined);
  assert.equal(AdvDoc.apply(doc, [{ op: 'set', id: 'n3', key: 't', to: '' }]).length, 1);
  assert.match(AdvDoc.opText({ op: 'set', id: 'n3', key: 't', from: 'ui.capsule', to: 'ui.round-button' }, doc, doc, { 'ui.capsule': '文字胶囊', 'ui.round-button': '圆形玻璃按钮' }), /^换：.*原来是文字胶囊，换成圆形玻璃按钮$/);
});

// T-156 第一期返工：提交清单的基准在服务端（换浏览器也一样）；改动缺字段要说缺哪个，不能再报成「节点不在」，缺了 to 的 set 更不能悄悄当成删属性。
test('commit baseline lives on the server (subRev + the tree of the last submit); a bad op says which field of which op', async () => {
  const { family, adv, a } = await setup();
  try {
    const url = `/api/collab/adv/${a.id}/doc`;
    assert.equal((await adv('PUT', `/adv/${a.id}/doc`, { opId: family.op(), baseRev: 0, root: tree() })).status, 200);
    const g1 = (await family.owner.req('GET', url)).body;
    assert.equal(g1.doc.subRev, 1); assert.equal(g1.sub.rev, 1);           // 第一版就是起点
    const p = await adv('PUT', `/adv/${a.id}/doc`, { opId: family.op(), baseRev: 1, ops: [{ op: 'set', id: 'n3', key: 'text', to: '按年份' }] });
    assert.equal(p.status, 200, JSON.stringify(p.body));
    const g2 = (await family.owner.req('GET', url)).body;                    // agent 写了：版本往前，基准不动
    assert.equal(g2.doc.rev, 2); assert.equal(g2.doc.subRev, 1);
    assert.equal(AdvDoc.find(g2.sub, 'n3').p.text, '筛选');
    // 另一个浏览器提交：基准换成这一版
    const doc = AdvDoc.clone(g2.doc); AdvDoc.find(doc, 'n6').p.items = '全部,收藏,视频';
    const c = await family.owner.req('POST', `${url}/commit`, { json: { baseRev: 2, root: doc.root, notes: [], ops: [{ op: 'set', id: 'n6', key: 'items', to: '全部,收藏,视频' }] } });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    const g3 = (await family.owner.req('GET', url)).body;
    assert.equal(g3.doc.rev, 3); assert.equal(g3.doc.subRev, 3);
    assert.equal(g3.sub.rev, 3);
    assert.equal(AdvDoc.find(g3.sub, 'n3').p.text, '按年份');
    assert.equal(AdvDoc.find(g3.sub, 'n6').p.items, '全部,收藏,视频');

    const bad = async (ops, re) => {
      const r = await adv('PUT', `/adv/${a.id}/doc`, { opId: family.op(), baseRev: 3, ops });
      assert.equal(r.status, 422, JSON.stringify(r.body));
      assert.match(r.body.error.message, re, r.body.error.message);
      assert.doesNotMatch(r.body.error.message, /节点不在，或/);
      assert.equal((await family.owner.req('GET', url)).body.doc.rev, 3);   // 没写进去
    };
    await bad([{ op: 'set', id: 'n3', key: 'text' }], /^第 1 条改动缺字段 to/);
    await bad([{ op: 'set', id: 'n3', key: 'text', to: 'x' }, { op: 'move', id: 'n6', to: 'n5' }], /^第 2 条改动字段 to 应为 \{"parent"/);
    await bad([{ op: 'add', to: { parent: 'n5', index: 0 }, node: { id: 'z', t: 'ui.capsule' } }], /^第 1 条改动缺字段 id/);
    await bad([{ op: 'add', id: 'z', to: { parent: 'n5', index: 0 }, node: { id: 'y', t: 'ui.capsule' } }], /字段 node\.id 要和 id 一样/);
    await bad([{ op: 'remove' }], /^第 1 条改动缺字段 id/);
    await bad([{ op: 'replace', id: 'n3' }], /^第 1 条改动缺字段 to/);
    await bad([{ op: 'set', id: 'nope', key: 'text', to: 'x' }], /^第 1 条改动：节点 nope 不在文档里（字段 id）/);
    await bad([{ op: 'zap', id: 'n3' }], /^第 1 条改动缺字段 op 或写错了/);
  } finally { family.close(); }
});
