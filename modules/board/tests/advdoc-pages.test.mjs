import { test } from 'node:test';
import assert from 'node:assert/strict';
import AdvDoc from '../shared/advdoc.cjs';

// 12-10（产品负责人：原型设计器独立全屏）：一份设计多页、换页面骨架、点了去哪一页。纯规则，不起服务。
const page = (id, kids) => ({ id, t: 'NavigationStack', p: {}, c: kids || [] });
const base = () => ({ root: page('n1', [{ id: 'a', t: 'Placeholder', p: { text: '卡' } }]) });

test('page.add / page.set / page.remove; ids unique across pages; home cannot go', () => {
  const d = base();
  const f1 = AdvDoc.apply(d, [{ op: 'page.add', page: { id: 'p2', title: '详情', root: page('n2', [{ id: 'b', t: 'Placeholder', p: { text: '对话' } }]) } }]);
  assert.deepEqual(f1, []);
  assert.deepEqual(AdvDoc.pagesOf(d).map(p => p.id), ['home', 'p2']);
  assert.equal(AdvDoc.find(d, 'b').p.text, '对话');                       // find 跨页
  assert.equal(AdvDoc.pageIdOf(d, 'b'), 'p2');
  // 新页里的节点和已有的重名：整条不套
  assert.equal(AdvDoc.apply(d, [{ op: 'page.add', page: { id: 'p3', title: 'x', root: page('a') } }]).length, 1);
  assert.equal(AdvDoc.apply(d, [{ op: 'page.set', id: 'home', key: 'title', to: '看板首页' }]).length, 0);
  assert.equal(d.homeTitle, '看板首页');
  assert.equal(AdvDoc.apply(d, [{ op: 'page.remove', id: 'home' }]).length, 1);
  assert.equal(AdvDoc.apply(d, [{ op: 'page.remove', id: 'p2' }]).length, 0);
  assert.equal(AdvDoc.find(d, 'b'), null);
  assert.deepEqual(AdvDoc.check(d, {}), []);
});

test('root op swaps the page skeleton to sidebar + content, old content kept by id', () => {
  const d = base();
  const old = AdvDoc.pageRoot(d, 'home');
  const node = { id: 's1', t: 'NavigationSplitView', p: {}, c: [{ id: 's1s', t: 'Sidebar', p: {}, c: [] }, { id: 's1d', t: 'Detail', p: {}, c: [old] }] };
  assert.deepEqual(AdvDoc.apply(d, [{ op: 'root', page: 'home', node }]), []);
  assert.equal(d.root.t, 'NavigationSplitView');
  assert.equal(AdvDoc.find(d, 'a').p.text, '卡');
  assert.deepEqual(AdvDoc.check(d, {}), []);
});

test('tap destination lives in b.on and survives check; unknown op fields are named', () => {
  const d = base();
  AdvDoc.apply(d, [{ op: 'page.add', page: { id: 'p2', title: '详情', root: page('n2') } }]);
  assert.deepEqual(AdvDoc.apply(d, [{ op: 'set', id: 'a', in: 'b', key: 'on', to: { tap: { go: 'p2' } } }]), []);
  assert.deepEqual(AdvDoc.find(d, 'a').b, { on: { tap: { go: 'p2' } } });
  assert.deepEqual(AdvDoc.check(d, {}), []);
  // 文档里多出页面以外的字段：check 点名
  const bad = { ...d, pages: [{ ...d.pages[0], extra: 1 }] };
  assert.ok(AdvDoc.check(bad, {}).some(x => /多了 extra/.test(x.message || x.msg || JSON.stringify(x))));
});

test('legacy single-page docs read and write unchanged', () => {
  const d = base(); const before = JSON.stringify(d);
  assert.deepEqual(AdvDoc.pagesOf(d).map(p => p.id), ['home']);
  AdvDoc.apply(d, [{ op: 'set', id: 'a', key: 'text', to: '新' }]);
  assert.equal(d.pages, undefined); assert.equal(d.homeTitle, undefined);
  assert.notEqual(JSON.stringify(d), before);
});
