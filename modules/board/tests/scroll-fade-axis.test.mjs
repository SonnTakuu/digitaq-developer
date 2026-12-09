import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { createRequire as __cr } from 'node:module';
const __tplSource = __cr(import.meta.url)('../../../frontend/test/tpl-source.cjs');

// 产品决定 (Duo outer screen): the pulse sheet's header stuck out past the sheet's right edge, the scroll fade took that for
// "more to the right" and faded the right 24px of the whole sheet. A fade belongs only on an axis he can actually scroll.
const template = __tplSource();
const src = template.match(/^function sfUpd\([\s\S]+?\n(?=\/\*|function )/m)[0];

function el({ pg = false, ox = 'visible', oy = 'visible', sw = 100, cw = 100, sh = 100, ch = 100 }) {
  const attrs = {};
  return { matches: () => pg, scrollTop: 0, scrollLeft: 0, scrollWidth: sw, clientWidth: cw, scrollHeight: sh, clientHeight: ch, _s: { overflowX: ox, overflowY: oy },
    dataset: new Proxy(attrs, { set(o, k, v) { o[k] = v; return true; } }), hasAttribute: k => k === 'data-sf' && 'sf' in attrs, removeAttribute: () => { delete attrs.sf; } };
}
const run = e => runInNewContext(`${src}; sfUpd(e); e.dataset.sf`, { e, getComputedStyle: x => x._s, sfMode: () => 'm' });

test('content sticking out of a box that cannot scroll gets no edge fade', () => {
  assert.equal(run(el({ ox: 'hidden', oy: 'hidden', sw: 466, cw: 382 })), undefined);
  assert.equal(run(el({ ox: 'clip', oy: 'clip', sh: 900, ch: 600 })), undefined);
  assert.equal(run(el({ ox: 'visible', sw: 466, cw: 382 })), undefined);
});

test('a box he can scroll still shows which way there is more', () => {
  assert.equal(run(el({ ox: 'auto', sw: 466, cw: 382 })), 'r');
  assert.equal(run(el({ oy: 'scroll', sh: 900, ch: 600 })), 'b');
});

test('a page or chat list under the tab bar gets no bottom fade (spec 4, 12-07)', () => {
  assert.equal(run(el({ pg: true, oy: 'auto', sh: 900, ch: 600 })), undefined);
});

test('on Duo the sheet header does not reach past the sheet into the system column', () => {
  assert.match(template, /html\.rail \.sheetwrap>\.sheet>:is\(header,\.pmbar\)\{margin-right:0;border-right-width:0\}/);
});
