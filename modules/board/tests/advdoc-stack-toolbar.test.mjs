import { test } from 'node:test';
import assert from 'node:assert/strict';
import AdvDoc from '../shared/advdoc.cjs';

// T-163：堆叠的主轴对齐（justify）与工具栏位置规则。纯规则，不起服务。
const nav = (kids) => ({ root: { id: 'n1', t: 'NavigationStack', p: {}, c: kids } });
const tb = (id, place) => ({ id, t: 'Toolbar', p: place ? { place } : {}, c: [] });

test('stack justify: tables, labels, legacy absent', () => {
  assert.deepEqual(AdvDoc.CONT.HStack.props.justify, ['leading', 'center', 'trailing', 'spaceBetween']);
  assert.deepEqual(AdvDoc.CONT.VStack.props.justify, ['top', 'center', 'bottom']);
  assert.equal(AdvDoc.LBL.spaceBetween, '两端分开');
  assert.equal(AdvDoc.LBL.justify, '排布');
  // 旧文档没有 justify：check 不报、不迁移（apply 之外不改任何字段）
  const d = { root: { id: 'r', t: 'NavigationStack', c: [{ id: 'h', t: 'HStack', p: { align: 'top' }, c: [] }] } };
  assert.deepEqual(AdvDoc.check(d, {}), []);
  assert.equal(AdvDoc.find(d, 'h').p.justify, undefined);
  assert.match(AdvDoc.opText({ op: 'set', id: 'h', key: 'justify', from: null, to: 'spaceBetween' }, d, d), /排布.*「（空）」→|排布：（空） → 「两端分开」/);
});

test('swift export: HStack/VStack frame alignment, spacer between, absent = no frame', () => {
  const doc = { root: { id: 'r', t: 'NavigationStack', p: {}, c: [
    { id: 'a', t: 'HStack', p: { justify: 'leading', spacing: 's' }, c: [{ id: 'a1', t: 'Placeholder', p: { text: 'x' } }] },
    { id: 'b', t: 'HStack', p: { justify: 'trailing' }, c: [] },
    { id: 'c', t: 'HStack', p: { justify: 'center' }, c: [] },
    { id: 'd', t: 'HStack', p: { justify: 'spaceBetween' }, c: [{ id: 'd1', t: 'Placeholder', p: { text: 'A' } }, { id: 'd2', t: 'Placeholder', p: { text: 'B' } }, { id: 'd3', t: 'Placeholder', p: { text: 'C' } }] },
    { id: 'e', t: 'VStack', p: { justify: 'top' }, c: [] },
    { id: 'f', t: 'VStack', p: { justify: 'bottom', align: 'leading' }, c: [] },
    { id: 'g', t: 'VStack', p: { justify: 'center' }, c: [] },
    { id: 'h', t: 'HStack', p: {}, c: [] },
    { id: 'i', t: 'VStack', p: { justify: 'bogus' }, c: [] },
    { id: 'j', t: 'HStack', p: { justify: 'top' }, c: [] }
  ] } };
  const s = AdvDoc.toSwift(doc);
  assert.match(s, /\.frame\(maxWidth: \.infinity, alignment: \.leading\)/);
  assert.match(s, /\.frame\(maxWidth: \.infinity, alignment: \.trailing\)/);
  assert.match(s, /\.frame\(maxWidth: \.infinity, alignment: \.center\)/);
  assert.match(s, /\.frame\(maxHeight: \.infinity, alignment: \.top\)/);
  assert.match(s, /\.frame\(maxHeight: \.infinity, alignment: \.bottom\)/);
  assert.match(s, /\.frame\(maxHeight: \.infinity, alignment: \.center\)/);
  assert.match(s, /VStack\(alignment: \.leading/);
  // space-between：3 个子节点之间恰好 2 个 Spacer()
  assert.equal((s.match(/Spacer\(\)/g) || []).length, 2, s);
  // 缺省与非法值、错轴的值：不加 frame（共 10 个堆叠里只有 a b c d e f g 7 个有 frame）
  assert.equal((s.match(/\.frame\(/g) || []).length, 7, s);
  assert.match(s, /NavigationStack/);
});

test('toolbar: place rules for accept / move / add / set, with reasons', () => {
  const d = nav([tb('t1', 'top'), { id: 'v', t: 'VStack', c: [] }]);
  const root = d.root;
  // 新增：还剩 bottom 空位 → 可以；落位是 bottom
  assert.equal(AdvDoc.accepts(d, root, 'Toolbar'), true);
  assert.equal(AdvDoc.freePlace(root), 'bottom');
  // 缺省（没写 place）算 top
  const d2 = nav([tb('t1'), tb('t2', 'bottom')]);
  assert.equal(AdvDoc.freePlace(d2.root), null);
  assert.equal(AdvDoc.accepts(d2, d2.root, 'Toolbar'), false);
  assert.match(AdvDoc.why(d2, d2.root, 'Toolbar'), /顶部和底部工具栏都有了/);
  // 不在导航页里
  assert.equal(AdvDoc.accepts(d, AdvDoc.find(d, 'v'), 'Toolbar'), false);
  assert.match(AdvDoc.why(d, AdvDoc.find(d, 'v'), 'Toolbar'), /工具栏只能放在导航页里/);
  // 同一个导航页里重排自己（挪动）：自己不挡自己
  assert.equal(AdvDoc.accepts(d2, d2.root, 'Toolbar', 't1'), true);
  // 挪进另一个导航页：place 被占 → 拒；place 空 → 放
  const two = { root: { id: 'r', t: 'TabView', c: [
    { id: 'a', t: 'Tab', p: { title: 'a' }, c: [{ id: 'na', t: 'NavigationStack', c: [tb('ta', 'top')] }] },
    { id: 'b', t: 'Tab', p: { title: 'b' }, c: [{ id: 'nb', t: 'NavigationStack', c: [tb('tb1', 'top'), { id: 'sp', t: 'VStack', c: [] }] }, ] }] } };
  assert.equal(AdvDoc.accepts(two, AdvDoc.find(two, 'nb'), 'Toolbar', 'ta'), false);
  assert.match(AdvDoc.why(two, AdvDoc.find(two, 'nb'), 'Toolbar', 'ta'), /顶部工具栏已经有一个了/);
  AdvDoc.find(two, 'ta').p.place = 'bottom';
  assert.equal(AdvDoc.accepts(two, AdvDoc.find(two, 'nb'), 'Toolbar', 'ta'), true);
  assert.equal(AdvDoc.why(two, AdvDoc.find(two, 'nb'), 'Toolbar', 'ta'), '');
  // 改 place：目标位已被别的工具栏占 → 拒并说明
  assert.match(AdvDoc.placeReason(d2, 't1', 'bottom'), /底部工具栏已经有一个了/);
  assert.equal(AdvDoc.placeReason(d2, 't1', 'top'), '');
  assert.equal(AdvDoc.placeReason(d, 't1', 'bottom'), '');
  // why 对普通类型：能放返回空串，放不了给出有名字的原因
  assert.equal(AdvDoc.why(d, AdvDoc.find(d, 'v'), 'Spacer'), '');
  assert.match(AdvDoc.why(d, AdvDoc.find(d, 'v'), 'Sheet'), /弹出面板/);
});

test('toolbar: check() reports duplicates by place (default top) once, and valid two-toolbar nav passes', () => {
  assert.deepEqual(AdvDoc.check(nav([tb('t1', 'top'), tb('t2', 'bottom')]), {}), []);
  assert.deepEqual(AdvDoc.check(nav([tb('t1'), tb('t2', 'bottom')]), {}), []);
  const dup = AdvDoc.check(nav([tb('t1'), tb('t2', 'top')]), {});
  assert.equal(dup.length, 1);
  assert.equal(dup[0].code, 'bad_place');
  assert.match(dup[0].message, /顶部工具栏最多一个/);
  assert.equal(AdvDoc.check(nav([tb('t1'), tb('t2', 'bottom'), tb('t3', 'bottom')]), {}).length, 1);
  const wrong = { root: { id: 'n1', t: 'NavigationStack', c: [{ id: 'v', t: 'VStack', c: [tb('t1')] }] } };
  assert.equal(AdvDoc.check(wrong, {})[0].code, 'bad_place');
});

test('toolbar: apply() (replay of draft ops) refuses placements that would break the rule', () => {
  const d = nav([tb('t1', 'top'), { id: 'v', t: 'VStack', c: [tb('x', 'bottom')].slice(0, 0) }]);
  // add 第二个 top → 套不上
  const bad = { op: 'add', id: 't2', node: tb('t2', 'top'), to: { parent: 'n1', index: 1 } };
  assert.equal(AdvDoc.apply(d, [bad]).length, 1);
  assert.equal(AdvDoc.find(d, 't2'), null);
  // add bottom → 套得上
  assert.equal(AdvDoc.apply(d, [{ op: 'add', id: 't3', node: tb('t3', 'bottom'), to: { parent: 'n1', index: 1 } }]).length, 0);
  // set place 到被占的位置 → 套不上，原值不变
  assert.equal(AdvDoc.apply(d, [{ op: 'set', id: 't3', key: 'place', from: 'bottom', to: 'top' }]).length, 1);
  assert.equal(AdvDoc.find(d, 't3').p.place, 'bottom');
  // 工具栏挪进 VStack → 套不上
  assert.equal(AdvDoc.apply(d, [{ op: 'move', id: 't3', to: { parent: 'v', index: 0 } }]).length, 1);
  // 非工具栏的 set 不受影响
  assert.equal(AdvDoc.apply(d, [{ op: 'set', id: 'v', key: 'justify', from: null, to: 'top' }]).length, 0);
  assert.equal(AdvDoc.find(d, 'v').p.justify, 'top');
});
