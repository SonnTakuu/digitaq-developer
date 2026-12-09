import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { glassFindings, glassErrors } from '../../tools/glass-style.mjs';
import { createRequire as __cr } from 'node:module';
const __tplSource = __cr(import.meta.url)('../../frontend/test/tpl-source.cjs');

const source = __tplSource();
const exceptions = JSON.parse(readFileSync(new URL('../../tools/glass-exceptions.json', import.meta.url), 'utf8'));
const scan = css => glassFindings(`<style>\n${css}\n</style>`);

test('Developer glass follows the shared slider and keeps one layer (reviewed exceptions only)', () => {
  const errors = glassErrors(glassFindings(source), exceptions);
  assert.ok(!errors.length, errors.join('\n'));
});

test('glass check catches a fixed blur added to the actual template, with its source line', () => {
  const mutated = source.replace('</style>', '.glass.round { backdrop-filter: blur(37px); }\n</style>');
  const line = mutated.slice(0, mutated.indexOf('blur(37px)')).split('\n').length;
  assert.deepEqual(glassErrors(glassFindings(mutated), exceptions), [
    `frontend/nweb.tpl.html:${line} [fixed-blur] .glass.round — backdrop-filter: blur(37px)`,
  ]);
});

test('glass check covers grouped and nested selector overrides, not ordinary content', () => {
  assert.deepEqual(scan(`@media (width < 600px) {
    .toolbar { & :is(.glass, .other) { background-color: rgb(20 20 20 / 92%); } }
    .glass:not(.panel) > p { background:#fff; }
    .glass { background:rgb(20 20 20 / var(--glass-fill)); }
    .photo { filter:blur(5px); }
  }`).map(x => x.kind), ['fixed-fill']);
});

test('glass aliases in template markup cannot set an opaque background by ID', () => {
  const html = '<button id="search" class="glass round">Search</button><style>#search{background:#fff}</style>';
  assert.deepEqual(glassFindings(html).map(x => x.kind), ['fixed-fill']);
});

test('a floating bar may paint once, but added pseudo and edge veils fail even with slider variables', () => {
  assert.deepEqual(scan(`.newbar { position:fixed; backdrop-filter:var(--glass-optics); }
    .newbar::before { backdrop-filter:var(--glass-optics); }
    #imin { &::after { background:linear-gradient(var(--page), transparent); } }
    .edge > i { background:var(--page); }
    .glass::after { backdrop-filter:var(--glass-optics); }
    .glass::before { box-shadow:inset 0 1px 0 white; }
  `).map(x => x.kind), ['extra-layer', 'extra-layer', 'extra-layer', 'extra-layer']);
});

test('an exception covers exactly one declaration, not a changed value or duplicate rule', () => {
  const css = '.glass { backdrop-filter:blur(1px); }';
  const [{line, ...finding}] = scan(css);
  const allow = [{ ...finding, reason: 'Reading surface.' }];
  assert.deepEqual(glassErrors(scan(css), allow), []);
  assert.equal(glassErrors(scan(css + css), allow).length, 1);
  assert.equal(glassErrors(scan(css.replace('1px','2px')), allow).length, 2);
});
