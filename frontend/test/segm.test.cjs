const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

const source = require('./tpl-source.cjs')();
const start = source.indexOf('var SEGM=');
const end = source.indexOf('},true);', start) + '},true);'.length;

test('a selection reaches delegated actions without leaving action attributes on the trigger', () => {
  let click;
  const menu = { hidden: true, dataset: {} };
  const attrs = new Map([['lang', 'en']]);
  const button = {
    dataset: { segm: 'example' },
    getAttribute: key => attrs.get(key) ?? null,
    setAttribute: (key, value) => attrs.set(key, value),
    removeAttribute: key => attrs.delete(key),
    dispatchEvent() {
      assert.equal(attrs.get('data-example'), 'two');
      assert.equal(attrs.get('lang'), 'ja');
    },
  };
  const context = {
    document: { addEventListener(name, fn) { assert.equal(name, 'click'); click = fn; } },
    $: () => menu,
    IC: { vb4down: '' },
    mdesc: x => x,
    mrow: () => '',
    chmenu(...args) { menu.hidden = !args.length; if (args.length) menu.dataset = args[2]; },
    MouseEvent: class {},
  };
  vm.runInNewContext(source.slice(start, end), context);
  const opts = [{ k: {}, on: true, t: 'One' }, { k: { 'data-example': 'two', lang: 'ja' }, t: 'Two' }];
  context.segm({ id: 'example', opts });
  const tap = target => click({ target: { closest: () => target }, preventDefault() {}, stopPropagation() {} });
  tap(button);
  assert.equal(menu.hidden, false);
  tap({ dataset: { sgi: '1' } });
  assert.equal(menu.hidden, true);
  assert.equal(button.getAttribute('data-example'), null);
  assert.equal(button.getAttribute('lang'), 'en');
  assert.equal(opts[1].on, true);
  tap(button);
  assert.equal(menu.hidden, false);
});
