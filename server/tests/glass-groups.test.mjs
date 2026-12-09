import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { glassGroupErrors } from '../../tools/glass-groups.mjs';
import { createRequire as __cr } from 'node:module';
const __tplSource = __cr(import.meta.url)('../../frontend/test/tpl-source.cjs');

const source = __tplSource();

test('glass controls of one bar share one material decision, written only by the easing step', () => {
  const errors = glassGroupErrors(source);
  assert.ok(!errors.length, errors.join('\n'));
});

test('the check catches a control deciding on its own again', () => {
  const mutated = source.replace('window.dqTone=later', 'document.querySelectorAll(".glass").forEach(function(g){g.classList.toggle("ovl",true)});window.dqTone=later');
  assert.ok(glassGroupErrors(mutated).some(e => /per-control material class/.test(e)));
  const css = source.replace('</style>', '#imadd.over-text{--glass-min-fill:.74}\n</style>');
  assert.ok(glassGroupErrors(css).some(e => /\.over-text/.test(e)));
  const own = source.replace('g._kt = k;', 'g._kt = x.cover;');
  assert.ok(glassGroupErrors(own).some(e => /group value/.test(e)));
});

test('the check catches a fixed "over text" look and a bar left out of the groups', () => {
  const fixed = source.replace('</style>', '#imin .imbox.glass{--glass-optics:blur(1px) brightness(1)}\n</style>');
  assert.ok(glassGroupErrors(fixed).some(e => /without --glass-k/.test(e)));
  const missing = source.replace('#cbW .cbsay>.glass,', '');
  assert.ok(glassGroupErrors(missing).some(e => /missing #cbW \.cbsay>\.glass/.test(e)));
});
