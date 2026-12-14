// T-474 第 6 路：容器表、参数、摆放规则都从素材库目录读（AdvDoc.setCatalog），不再手写。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import AdvDoc from '../shared/advdoc.cjs';

const CATALOG = new URL('../../../frontend/.kit/catalog.json', import.meta.url);
const entries = existsSync(CATALOG) ? JSON.parse(readFileSync(CATALOG, 'utf8')).entries : null;
const skip = entries ? false : '没有 frontend/.kit/catalog.json（先构建，让 KIT_PIN 的素材库版本取出来）';

// 改成读目录之前手写的那张表（T-163 起），逐个对一遍：目录里写的和它一样，设计器的行为就没变。
const OLD = {
  VStack: { n: '竖排', props: { spacing: ['s', 'm', 'l'], align: ['leading', 'center', 'trailing'], justify: ['top', 'center', 'bottom'], pad: ['0', 'm'] } },
  HStack: { n: '横排', props: { spacing: ['s', 'm', 'l'], align: ['top', 'center', 'bottom'], justify: ['leading', 'center', 'trailing', 'spaceBetween'] } },
  ZStack: { n: '叠放', props: { align: ['topLeading', 'top', 'topTrailing', 'leading', 'center', 'trailing', 'bottomLeading', 'bottom', 'bottomTrailing'] } },
  List: { n: '列表', text: ['title'], props: { style: ['inset', 'plain'] } },
  ScrollView: { n: '滚动区', props: { axis: ['vertical', 'horizontal'] } },
  Grid: { n: '网格', props: { cols: ['2', '3', '4', 'auto'], spacing: ['s', 'm', 'l'] } },
  NavigationStack: { n: '导航页', text: ['title'], props: { titleMode: ['large', 'inline'] } },
  Toolbar: { n: '工具栏', props: { place: ['top', 'bottom'] } },
  TabView: { n: '底部标签栏', fixed: true },
  Tab: { n: '标签页', text: ['title'], icon: true },
  NavigationSplitView: { n: '左右分栏' },
  Sidebar: { n: '侧栏', fixed: true }, Detail: { n: '内容区', fixed: true },
  Sheet: { n: '弹出面板', text: ['title'], props: { detent: ['medium', 'large'] } },
  Spacer: { n: '留白', leaf: true },
};

test('目录生成的容器表 ＝ 原来手写的那张（名字、档位、文字字段、图标、固定、叶子）', { skip }, () => {
  AdvDoc.setCatalog(entries);
  // 目录之后新增的容器（如 Popover／Alert／Menu，素材库 main 后来补了设计器栏）设计器同样认——所以只要求「原来那张都在」且「多出来的每个都有目录条目」，不再要求两边完全相等
  const have = Object.keys(AdvDoc.CONT);
  for (const t of Object.keys(OLD)) assert.ok(have.includes(t), t + ' 在容器表里');
  const inCat = new Set(entries.filter(e => e.designer).map(e => e.designer.node));
  for (const t of have) assert.ok(Object.hasOwn(OLD, t) || inCat.has(t), t + ' 多出来的容器必须是目录里带设计器栏的');
  for (const [t, o] of Object.entries(OLD)) {
    const c = AdvDoc.CONT[t];
    assert.equal(c.n, o.n, t + ' 名字');
    assert.deepEqual(c.props, o.props, t + ' 档位');
    assert.deepEqual(c.text, o.text, t + ' 文字字段');
    assert.equal(!!c.icon, !!o.icon, t + ' 图标');
    assert.equal(!!c.fixed, !!o.fixed, t + ' 固定');
    assert.equal(!!c.leaf, !!o.leaf, t + ' 叶子');
  }
  assert.deepEqual([...AdvDoc.ROOT_TYPES].sort(), ['NavigationSplitView', 'NavigationStack', 'TabView']);
});

test('摆放规则（accepts）按目录的 in／accepts／max，与原来手写的规则逐项一致', { skip }, () => {
  AdvDoc.setCatalog(entries);
  const P = t => ({ id: 'p', t, c: [] });
  const ok = (parent, type) => AdvDoc.accepts(null, P(parent), type, null, true);
  assert.equal(ok('NavigationStack', 'Toolbar'), true);
  assert.equal(ok('VStack', 'Toolbar'), false);
  assert.equal(ok('Toolbar', 'Spacer'), true);
  assert.equal(ok('Toolbar', 'VStack'), false);
  assert.equal(ok('Toolbar', 'ui.capsule'), true);
  assert.equal(ok('TabView', 'Tab'), true);
  assert.equal(ok('TabView', 'VStack'), false);
  assert.equal(ok('NavigationStack', 'Tab'), false);
  assert.equal(ok('NavigationSplitView', 'Sidebar'), true);
  assert.equal(ok('NavigationSplitView', 'VStack'), false);
  assert.equal(ok('Tab', 'NavigationSplitView'), true);
  assert.equal(ok('VStack', 'NavigationSplitView'), false);
  assert.equal(ok('Sheet', 'NavigationStack'), true);
  assert.equal(ok('VStack', 'Spacer'), true);
  assert.equal(ok('List', 'Spacer'), false);
  assert.equal(ok('Spacer', 'VStack'), false);
  // 最外层是底部标签栏／左右分栏时，弹出面板仍能放进最外层（in:$root 优先于最外层的 accepts），旧设计打开不报错
  for (const rt of ['TabView', 'NavigationStack']) {
    const d = { v: 1, root: { id: 'r', t: rt, c: rt === 'TabView' ? [{ id: 't1', t: 'Tab', c: [] }, { id: 's', t: 'Sheet', c: [] }] : [{ id: 's', t: 'Sheet', c: [] }] } };
    assert.equal(AdvDoc.accepts(d, d.root, 'Sheet'), true, rt + ' 最外层能放弹出面板');
    assert.deepEqual(AdvDoc.check(d, { kit: new Map() }), [], rt + ' 旧设计打开不报错');
  }
  { const d = { v: 1, root: { id: 'r', t: 'TabView', c: [{ id: 't1', t: 'Tab', c: [{ id: 'v', t: 'VStack', c: [] }] }] } };
    assert.equal(AdvDoc.accepts(d, d.root, 'VStack'), false);
    assert.equal(AdvDoc.accepts(d, d.root.c[0], 'Sheet'), false, '不在最外层不行'); }
  assert.equal(AdvDoc.accepts(null, null, 'TabView'), true);
  assert.equal(AdvDoc.accepts(null, null, 'VStack'), false);
  // 工具栏顶部、底部各最多一个（目录 max）
  const nav = { id: 'n', t: 'NavigationStack', c: [{ id: 'a', t: 'Toolbar', p: {} }] };
  assert.equal(AdvDoc.freePlace(nav), 'bottom');
  nav.c.push({ id: 'b', t: 'Toolbar', p: { place: 'bottom' } });
  assert.equal(AdvDoc.freePlace(nav), null);
  assert.match(AdvDoc.why({ root: nav }, nav, 'Toolbar'), /顶部和底部工具栏都有了/);
});

test('别路给目录加的新参数、新容器：不改设计器和服务端代码就认', { skip }, () => {
  const ext = JSON.parse(JSON.stringify(entries));
  const vs = ext.find(e => e.id === 'layout.vstack');
  vs.designer.params.wrap = { attr: 'data-wrap', values: ['no', 'yes'], default: 'no', label: '折行', labels: { no: '不折', yes: '折行' } };
  ext.push({ id: 'layout.disclosure-group', kind: 'layout', name: { zh: '折叠组' }, designer: { node: 'DisclosureGroup', name: '折叠组', in: ['*'], accepts: ['*'], text: ['title'],
    params: { open: { attr: 'data-open', values: ['true', 'false'], default: 'false', label: '展开' } } }, swiftui: { view: 'DisclosureGroup(_:content:)' } });
  try {
    AdvDoc.setCatalog(ext);
    assert.deepEqual(AdvDoc.CONT.VStack.props.wrap, ['no', 'yes']);
    assert.equal(AdvDoc.CONT.VStack.attrs.wrap, 'data-wrap');
    assert.equal(AdvDoc.LBL.wrap, '折行');
    assert.equal(AdvDoc.valName('wrap', 'yes', 'VStack'), '折行');
    assert.equal(AdvDoc.accepts(null, { id: 'v', t: 'VStack' }, 'DisclosureGroup'), true);
    assert.equal(AdvDoc.accepts(null, { id: 't', t: 'TabView' }, 'DisclosureGroup'), false);
    const doc = { v: 1, root: { id: 'r', t: 'NavigationStack', c: [{ id: 'g', t: 'DisclosureGroup', p: { title: '更多', open: 'true' }, c: [{ id: 's', t: 'VStack', p: { wrap: 'yes' }, c: [] }] }] } };
    assert.deepEqual(AdvDoc.check(doc, { kit: new Map() }), []);
    // 改动清单里新参数、新容器也是中文名
    assert.match(AdvDoc.opText({ op: 'set', id: 's', key: 'wrap', to: 'no', from: 'yes' }, doc, doc, new Map()), /折行|不折/);
  } finally { AdvDoc.setCatalog(entries); }
  assert.equal(AdvDoc.CONT.DisclosureGroup, undefined, '换回原目录后新容器不在了');
  assert.deepEqual(AdvDoc.check({ v: 1, root: { id: 'r', t: 'NavigationStack', c: [{ id: 'g', t: 'DisclosureGroup', c: [] }] } }, { kit: new Map() }).map(p => p.code), ['unknown_type']);
});
