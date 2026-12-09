import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hostFamily } from './fixtures/host.mjs';
import { poolFamily } from './fixtures/idea-pool.mjs';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import AdvDoc from '../shared/advdoc.cjs';
import { readModules, readPages, readApp, kitMap, checkPages, pageIds, HOST_PAGES } from '../../../server/design.mjs';

// T-156 第三期（积木与模块接口约定 3.5、3.6、4.2）：设计文档的接线校验、set in:'b'、构建前校验。
const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const kit = kitMap(JSON.parse(readFileSync(`${ROOT}frontend/.kit/catalog.json`, 'utf8')).entries);
const mods = readModules(), pages = readPages();
const ctx = { kit, mods, pages: pageIds(pages) };
const sample = () => JSON.parse(JSON.stringify(pages['ideas-dropped']));
const codes = doc => AdvDoc.check(doc, ctx).filter(p => !p.warn).map(p => p.code);
const row = d => d.root.c[0].c[0].c;   // [列表行, 放回钮]

test('the sample page (design/pages/ideas-dropped.json) and design/app.json pass the same check the server and build use', () => {
  assert.ok(kit.get('ui.list-row')?.api, 'catalog snapshot carries api');
  assert.deepEqual(checkPages(pages, ctx, readApp()), []);
  assert.deepEqual(codes(sample()), []);
});

test('p3 返修：列表按当前项目取（with.project 取页面参数 route），行点开宿主的灵感详情（go idea，宿主自带页）', () => {
  const list = sample().root.c[0];
  assert.deepEqual(list.b.data.with.project, { route: 'project' });
  assert.ok(mods.modules.find(m => m.id === 'board').data['board.ideas'].params.project, 'board.ideas 收 project');
  assert.deepEqual(row(sample())[0].b.on.tap, { go: 'idea', with: { id: { $: 'id' } } });
  assert.ok(HOST_PAGES.includes('idea'));
  // 只认 design/pages 时 idea 是不存在的页（构建会停）；并上宿主自带页才过——检查本身没放宽
  assert.ok(AdvDoc.check(sample(), { kit, mods, pages: Object.keys(pages) }).some(p => p.code === 'no_page' && !p.warn));
  assert.deepEqual(codes(sample()), []);
});

test('p3 返修：GET /api/collab/ideas（T-275 起读共用池子；池子里的灵感不分项目，带不带 project 都是本人整份）', async () => {
  const pool = await poolFamily(), family = pool.fam;
  try {
    const pm = async (m, path, body) => { const r = await family.pm(m, path, { opId: family.op(), ...body }); assert.ok(r.status < 300, JSON.stringify(r.body)); return r.body; };
    const ids = {};
    for (const title of ['A1', 'A2', 'B1']) {
      const { idea } = await pm('POST', '/ideas', { text: title });
      ids[title] = idea.id;
    }
    await pm('PATCH', `/ideas/${ids.A1}`, { state: 'dropped' });
    const get = async q => { const r = await family.owner.req('GET', '/api/collab/ideas' + q); assert.equal(r.status, 200, JSON.stringify(r.body)); return [r.body.ideas.map(i => i.id).sort(), r.body.droppedIdeas.map(i => i.id).sort()]; };
    const all = await get('');
    assert.deepEqual(all, [[ids.A2, ids.B1].sort(), [ids.A1]]);
    assert.deepEqual(await get('?project=all'), all);
  } finally { pool.close(); }
});

test('bindings: each contract 3.5 error code is raised; a field missing from the shape is only a warning', () => {
  const cases = [
    ['bad_prop', d => { row(d)[0].p.color = 'red'; }],
    ['bad_prop', d => { row(d)[1].p.role = 'loud'; }],
    ['bad_event', d => { row(d)[1].b.on.change = { toast: 'x' }; }],
    ['no_action', d => { row(d)[1].b.on.tap.do = 'board.ideas.nuke'; }],
    ['bad_param', d => { row(d)[1].b.on.tap.with.extra = 1; }],
    ['bad_param', d => { delete row(d)[1].b.on.tap.with.id; }],
    ['no_data', d => { d.root.c[0].b.data.from = 'board.nope'; }],
    ['bad_ref', d => { delete d.root.c[0].b; }],
    ['bad_ref', d => { row(d)[1].b.on.tap = { sheet: 'nowhere' }; }],
    ['no_page', d => { row(d)[1].b.on.tap = { go: 'ideas-nope' }; }],
    ['bad_doc', d => { row(d)[1].b.on.tap = { go: 'ideas-dropped', toast: 'x' }; }],
    ['bad_doc', d => { row(d)[1].b.extra = 1; }],
  ];
  for (const [code, mut] of cases) { const d = sample(); mut(d); assert.ok(codes(d).includes(code), `${code}: ${JSON.stringify(AdvDoc.check(d, ctx))}`); }
  const d = sample(); row(d)[0].p.text = { $: 'titel' };
  const all = AdvDoc.check(d, ctx);
  assert.deepEqual(all.map(p => [p.code, !!p.warn]), [['bad_ref', true]]);
  // 还没进仓库的页面（pages 为空）：go 只出警告
  const e = sample(); row(e)[1].b.on.tap = { go: 'later' };
  assert.deepEqual(AdvDoc.check(e, { kit, mods, pages: [] }).map(p => [p.code, !!p.warn]), [['no_page', true], ['no_page', true]]);   // later，和行上的 go idea
  // 只给 kit（旧调用法）不校验接线
  assert.deepEqual(AdvDoc.check(sample(), new Map([...kit].map(([k, v]) => [k, v.name]))), []);
});

test('set in:"b" wires a gesture and reads as a plain sentence; set without in still edits p', () => {
  const d = sample();
  const left = AdvDoc.apply(d, [{ op: 'set', id: 'row-idea', in: 'b', key: 'on', to: { tap: { toast: '你点了一行' } } }, { op: 'set', id: 'row-idea', key: 'accessory', to: 'chevron' }]);
  assert.deepEqual(left, []);
  assert.deepEqual(row(d)[0].b, { on: { tap: { toast: '你点了一行' } } });
  assert.equal(row(d)[0].p.accessory, 'chevron');
  assert.deepEqual(codes(d), []);
  const said = AdvDoc.opText({ op: 'set', id: 'row-restore', in: 'b', key: 'on', to: row(d)[1].b.on }, d, d, kit);
  assert.match(said, /^接线：把「cb\.idea\.restore」圆形玻璃按钮的点按接到：board\.ideas\.restore，之后提示一句$/);
  assert.equal(AdvDoc.apply(d, [{ op: 'set', id: 'row-idea', in: 'b', key: 'nope', to: 1 }]).length, 1);
  AdvDoc.apply(d, [{ op: 'set', id: 'row-idea', in: 'b', key: 'on', to: null }]);
  assert.equal(row(d)[0].b, undefined);
});

test('build step: tools/design-build.mjs passes the repo design and stops on a broken page', () => {
  const out = JSON.parse(execFileSync('node', [`${ROOT}tools/design-build.mjs`], { encoding: 'utf8' }));
  assert.deepEqual(Object.keys(out.pages), ['board-home', 'chat', 'ideas-dropped']);
  assert.equal(out.app.root.t, 'TabView');
  assert.ok(out.mods.modules.some(m => m.id === 'board' && m.actions['board.ideas.restore']));
  const bad = sample(); row(bad)[0].p.color = 'red';
  assert.deepEqual(checkPages({ 'ideas-dropped': bad }, ctx).map(p => p.code), ['bad_prop']);
  assert.deepEqual(checkPages({ 'x-y': { ...sample(), page: 'other' } }, ctx).map(p => p.code), ['bad_doc']);
  const r = spawnSync('node', ['-e', `import('${ROOT}server/design.mjs').then(m=>{const p=m.readPages();p['ideas-dropped'].root.c[0].b.data.from='nope';process.exit(m.checkPages(p,{kit:new Map(),mods:m.readModules(),pages:[]}).length?3:0)})`]);
  assert.equal(r.status, 3);
});

test('server: a document saved before the components had api keeps saving; only errors new in this step are refused', async () => {
  const family = await hostFamily();
  try {
    const catalog = join(family.dataDir, 'kit-catalog.json');
    const entry = id => ({ id, kind: 'ui', name: { zh: kit.get(id).name } });
    writeFileSync(catalog, JSON.stringify({ entries: [entry('ui.segment'), entry('ui.capsule')] }));
    family.config.collab.kitCatalog = catalog;
    assert.equal((await family.pm('POST', '/projects', { opId: family.op(), id: 'nweb', name: 'NWEB' })).status, 201);
    const tk = (await family.pm('POST', '/tickets', { opId: family.op(), project: 'nweb', title: '相册页', flow: 'full', said: ['要一个相册页'] })).body.ticket;
    assert.equal((await family.pm('POST', `/tickets/${tk.id}/step`, { opId: family.op(), to: 'proto' })).status, 200);
    const a = (await family.owner.req('POST', '/api/collab/adv/polish', { json: { ticket: tk.id } })).body.advisor;
    const put = body => family.owner.req('PUT', `/api/collab/adv/${a.id}/doc`, { json: body });
    // 第一期的写法：分段的 items 是逗号串、p.hidden
    const legacy = { id: 'n1', t: 'NavigationStack', p: { title: '相册' }, c: [{ id: 'seg', t: 'ui.segment', p: { items: '全部,收藏', hidden: 'true' } }, { id: 'cap', t: 'ui.capsule', p: { text: '筛选' } }] };
    let r = await put({ baseRev: 0, root: legacy });
    assert.equal(r.status, 200);
    writeFileSync(catalog, JSON.stringify({ entries: [{ ...entry('ui.segment'), api: kit.get('ui.segment').api }, { ...entry('ui.capsule'), api: kit.get('ui.capsule').api }] }));
    r = await put({ baseRev: 1, ops: [{ op: 'set', id: 'cap', key: 'text', to: '排序' }] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    r = await put({ baseRev: 2, ops: [{ op: 'set', id: 'cap', key: 'style', to: 'huge' }] });
    assert.equal(r.status, 422);
    assert.equal(r.body.error.code, 'ops_failed');
    r = await put({ baseRev: 2, ops: [{ op: 'set', id: 'cap', in: 'b', key: 'on', to: { tap: { do: 'board.ideas.restore', with: { id: 'I-1' } } } }] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  } finally { family.close(); }
});
