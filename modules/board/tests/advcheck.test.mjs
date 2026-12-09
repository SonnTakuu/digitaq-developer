// T-156 D：原型设计器违规检查。结构类总是跑；渲染类（WebKit 无头）要有装了 playwright 的 python 和构建好的 Developer 页面，
// 用 ADVCHECK_PYTHON、ADVCHECK_PAGE 指过去才跑（CI 里没有浏览器时跳过并写明）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAdvCheck, structural, headerInputs, tidy, TIERS, THEMES } from '../server/collab/advcheck.mjs';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const ex = name => JSON.parse(readFileSync(join(ROOT, 'tools/advcheck/examples', name), 'utf8'));
const KIT = new Map([['ui.capsule', '文字胶囊'], ['ui.round-button', '圆形按钮'], ['ui.capsule-group', '胶囊按钮组'], ['ui.list-row', '列表行'],
  ['ui.card', '内容卡'], ['ui.banner', '状态横幅'], ['ui.segment', '分段切换'], ['ui.search-capsule', '搜索框']]);
const nav = (c, p = { title: '页' }) => ({ rev: 1, root: { id: 'page', t: 'NavigationStack', p, c }, notes: [], live: [] });
const btn = (id, p, t = 'ui.round-button') => ({ id, t, p });
const rules = ws => ws.map(w => `${w.nodeId}:${w.rule}:${w.kind}`).sort();
const shape = w => assert.deepEqual(Object.keys(w).sort(), ['kind', 'message', 'nodeId', 'rule', 'severity', 'tier']);

test('接口形状：TIERS、THEMES、createAdvCheck 的三样', () => {
  assert.deepEqual(TIERS, ['narrow', 'medium', 'wide', 'short', 'rail']);
  assert.deepEqual(THEMES, ['light', 'dark']);
  const c = createAdvCheck({ config: {} });
  assert.equal(c.engine, 'advcheck-1');
  assert.equal(typeof c.structural, 'function');
  assert.equal(typeof c.render, 'function');
});

test('样例：库外组件报 kit-only，改好后结构类 0 条', () => {
  const ws = structural(ex('two-violations.json'), { kit: KIT });
  assert.deepEqual(rules(ws), ['promo:kit-only:not-in-kit']);
  ws.forEach(shape);
  assert.equal(ws[0].severity, 'error');
  assert.deepEqual(structural(ex('two-violations-fixed.json'), { kit: KIT }), []);
});

test('主动作：不唯一、不在顶栏尾端', () => {
  const two = nav([{ id: 'top', t: 'Toolbar', p: {}, c: [btn('a', { icon: 'plus' }), btn('b', { icon: 'share' })] },
    { id: 'v', t: 'VStack', p: {}, c: [btn('done', { text: '完成' }, 'ui.capsule')] }]);
  const ws = structural(two, { kit: KIT });
  assert.ok(ws.some(w => w.nodeId === 'a' && w.rule === '8.4-5' && /尾端最后一个/.test(w.message)), '「＋」不是顶栏最后一个');
  const two2 = ws.filter(w => w.rule === '8.4-5' && /2 个主动作/.test(w.message));
  assert.equal(two2.length, 1, '几个主动作合成一条');
  assert.deepEqual(two2[0].nodeIds, ['a', 'done'], '圈出两块');
  assert.ok(ws.some(w => w.nodeId === 'done' && w.rule === '8.4-5' && /放在顶栏尾端/.test(w.message)), '内容区里的主动作');
  const ok = nav([{ id: 'top', t: 'Toolbar', p: {}, c: [btn('s', { icon: 'share' }), { id: 'sp', t: 'Spacer' }, btn('a', { icon: 'plus' })] }]);
  assert.deepEqual(structural(ok, { kit: KIT }), []);
});

test('工具条多于一行、窄档顶栏按钮多于三个', () => {
  const doc = nav([{ id: 'top', t: 'Toolbar', p: {}, c: [btn('back', { icon: 'left' }), btn('x1', { icon: 'share' }), btn('x2', { icon: 'heart' }), btn('g', { items: 'star,more' }, 'ui.capsule-group')] },
    { id: 'row2', t: 'HStack', p: {}, c: [btn('f', { text: '筛选' }, 'ui.capsule'), btn('s', { text: '排序' }, 'ui.capsule')] }]);
  const ws = structural(doc, { kit: KIT });
  assert.ok(ws.some(w => w.nodeId === 'top' && w.rule === '8.4-4' && w.tier === 'narrow' && /4 个按钮/.test(w.message)), '返回不算，胶囊组按图标数');
  assert.ok(ws.some(w => w.nodeId === 'row2' && w.rule === '8.4-4' && w.severity === 'error'));
});

test('底部悬浮控件（中宽档）与右下角悬浮钮', () => {
  const doc = nav([{ id: 'bot', t: 'Toolbar', p: { place: 'bottom' }, c: [btn('b1', { icon: 'share' })] },
    { id: 'z', t: 'ZStack', p: { align: 'bottomTrailing' }, c: [btn('fab', { icon: 'msg' })] }]);
  const ws = structural(doc, { kit: KIT });
  assert.ok(ws.some(w => w.nodeId === 'bot' && w.rule === '8.5-4'));
  assert.ok(ws.some(w => w.nodeId === 'z' && w.rule === '8.4-5' && w.severity === 'error'));
});

test('写死像素、非 tier.js 断点、容器属性不是档位', () => {
  const doc = nav([{ id: 'v', t: 'VStack', p: { spacing: '14px' }, c: [btn('c', { text: '好', sub: '@media (max-width: 700px)' }, 'ui.capsule'), btn('d', { text: 'x', sub: '@media (min-width: 1000px)' }, 'ui.capsule')] }]);
  const ws = structural(doc, { kit: KIT });
  assert.ok(ws.some(w => w.nodeId === 'v' && w.rule === '8c-3'));
  assert.ok(ws.some(w => w.nodeId === 'v' && w.rule === '8c-1'));
  assert.ok(ws.some(w => w.nodeId === 'c' && w.rule === '8.1-4' && /700/.test(w.message)));
  assert.ok(!ws.some(w => w.nodeId === 'd' && w.rule === '8.1-4'), '1000 是白名单里的数');
  const h = headerInputs(doc);
  assert.deepEqual(h.css.map(c => c.nodeId).sort(), ['c', 'd', 'v']);
});

test('标题 >15 字、两个「更多」、标签多于五个、两个面板同时开', () => {
  const tabs = Array.from({ length: 6 }, (_, i) => ({ id: `t${i}`, t: 'Tab', p: { title: `第${i}` }, c: [] }));
  const doc = { rev: 1, root: { id: 'tv', t: 'TabView', c: tabs }, notes: [], live: [] };
  assert.ok(structural(doc, { kit: KIT }).some(w => w.nodeId === 'tv' && w.rule === '8.2-1' && w.tier === 'narrow'));
  const d2 = nav([{ id: 'top', t: 'Toolbar', p: {}, c: [btn('m1', { icon: 'more' })] }, btn('m2', { icon: 'more' }),
    { id: 's1', t: 'Sheet', p: { title: 'a' }, c: [] }, { id: 's2', t: 'Sheet', p: { title: 'b' }, c: [] }], { title: '这是一个超过十五个字的非常长的页面标题' });
  const ws = structural(d2, { kit: KIT });
  assert.ok(ws.some(w => w.nodeId === 'page' && w.rule === '8.4-3'));
  assert.deepEqual(ws.filter(w => w.rule === '8.4-6').map(w => w.nodeId).sort(), ['m1', 'm2']);
  assert.deepEqual(ws.filter(w => w.rule === '8.7-6').map(w => w.nodeId).sort(), ['s1', 's2']);
});

test('live 段：库外组件、写死像素都按 live 条目 id 报', () => {
  const doc = nav([]);
  doc.live = [{ id: 'L1', op: 'kit', target: { selector: '.x' }, kit: 'ui.nope' }, { id: 'L2', op: 'move', target: { selector: '.y' }, value: 'left: 37px' },
    { id: 'L3', op: 'text', target: { selector: '.z' }, value: '12px 的字' }];
  assert.deepEqual(rules(structural(doc, { kit: KIT })), ['L1:kit-only:not-in-kit', 'L2:8c-1:spec']);
});

test('结构类同步且快：3000 个节点 < 1 秒', () => {
  const kids = Array.from({ length: 2990 }, (_, i) => btn(`n${i}`, { text: `项 ${i}` }, 'ui.capsule'));
  const t0 = performance.now();
  structural(nav([{ id: 'v', t: 'VStack', p: {}, c: kids }]), { kit: KIT });
  assert.ok(performance.now() - t0 < 1000);
});

const PY = process.env.ADVCHECK_PYTHON, PAGE = process.env.ADVCHECK_PAGE;
const canRender = !!(PY && PAGE && existsSync(PAGE));
test('渲染类：五档 × 亮暗，截断对回节点、改好后 0 条、出 10 张图、60 秒内', { skip: canRender ? false : '没有 ADVCHECK_PYTHON／ADVCHECK_PAGE（WebKit 无头环境），跳过' }, async () => {
  const cat = JSON.parse(readFileSync(join(dirname(PAGE), 'kit-catalog.json'), 'utf8'));
  const kit = new Map(cat.entries.filter(e => e.kind === 'ui').map(e => [e.id, e.name?.zh || e.id]));
  const c = createAdvCheck({ config: { collab: { advCheck: { python: PY, page: PAGE } } } });
  const out = mkdtempSync(join(tmpdir(), 'advcheck-test-'));
  try {
    const t0 = Date.now();
    const bad = await c.render(ex('two-violations.json'), { kit, tiers: TIERS, themes: THEMES, shots: true, outDir: out });
    assert.ok(Date.now() - t0 < 60_000, `一次完整渲染检查 ${(Date.now() - t0) / 1000} 秒`);
    bad.warnings.forEach(shape);
    assert.ok(bad.warnings.some(w => w.nodeId === 'sync' && w.kind === 'truncate' && w.rule === '附录A-九-7'), JSON.stringify(bad.warnings));
    assert.equal(bad.shots.length, 10);
    for (const s of bad.shots) assert.ok(statSync(s.path).size > 1000);
    const good = await c.render(ex('two-violations-fixed.json'), { kit, tiers: TIERS, themes: THEMES });
    assert.deepEqual(good.warnings, []);
    assert.deepEqual(good.shots, []);
  } finally { rmSync(out, { recursive: true, force: true }); }
});

// T-156 第一期返工：文字按钮也算顶栏按钮；同一件事一条；每条末尾带条款、能说怎么改的说一句；页面与命令是同一份。
test('窄档顶栏：胶囊＋圆钮＋文字按钮＋圆钮 = 4 个按钮，报 8.4-4；三个不报', () => {
  const four = nav([{ id: 'top', t: 'Toolbar', p: {}, c: [btn('c', { text: '筛选' }, 'ui.capsule'), btn('r1', { icon: 'share' }), btn('t', { text: '添加' }, 'ui.text-button'), btn('r2', { icon: 'heart' })] }]);
  assert.ok(structural(four, { kit: KIT }).some(w => w.nodeId === 'top' && w.rule === '8.4-4' && w.tier === 'narrow' && /4 个按钮/.test(w.message)));
  const three = nav([{ id: 'top', t: 'Toolbar', p: {}, c: [btn('c', { text: '筛选' }, 'ui.capsule'), btn('t', { text: '添加' }, 'ui.text-button'), btn('r2', { icon: 'heart' })] }]);
  assert.ok(!structural(three, { kit: KIT }).some(w => w.rule === '8.4-4'));
});

test('tidy：多块同一件事合成一条（nodeId 取第一块＋nodeIds）、末尾带规范、能说怎么改的说一句、再过一遍不变', () => {
  const two = nav([{ id: 'top', t: 'Toolbar', p: {}, c: [btn('a', { icon: 'plus' }), btn('b', { icon: 'plus' })] }]);
  const ws = createAdvCheck({ config: {} }).structural(two, { kit: KIT });
  const prim = ws.filter(w => /2 个主动作/.test(w.message));
  assert.equal(prim.length, 1);
  assert.deepEqual([prim[0].nodeId, prim[0].nodeIds], ['a', ['a', 'b']]);
  assert.match(prim[0].message, /（规范 8\.4-5）$/);
  assert.match(prim[0].message, /只留一个主动作/);
  assert.deepEqual(tidy(ws), ws);   // 幂等
  const merged = tidy([{ nodeId: 'x', tier: 'narrow', rule: '8.4-3', kind: 'spec', message: '同一句', severity: 'warn' }, { nodeId: 'y', tier: 'narrow', rule: '8.4-3', kind: 'spec', message: '同一句', severity: 'error' }]);
  assert.equal(merged.length, 1);
  assert.deepEqual([merged[0].nodeId, merged[0].nodeIds, merged[0].severity], ['x', ['x', 'y'], 'error']);
  shape(tidy([{ nodeId: 'x', tier: 'all', rule: 'kit-only', kind: 'not-in-kit', message: '库外', severity: 'error' }])[0]);
});
