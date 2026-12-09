import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { createRequire as __cr } from 'node:module';
const __tplSource = __cr(import.meta.url)('../../../frontend/test/tpl-source.cjs');

const template = __tplSource();

test('delivery is delayed only after twice the median, using the snapshot clock', () => {
  const source = template.match(/^function cbPuTiming\([\s\S]+?^function cbPuEta\(/m)[0].split('\nfunction cbPuEta(')[0];
  const timing = runInNewContext(`${source}; cbPuTiming`, { cfMs: x => Date.parse(x) || 0, CBPU_TRAINS: [7, 13, 19] });
  const iso = x => new Date(x).toISOString();
  const start = Date.UTC(2026, 10, 25, 22);
  const min = 60_000;
  const card = { status: 'running', startedAt: iso(start), basis: { medianMin: 20 }, noEta: 'over_median' };
  const row = { noEta: 'over_median', cards: [card], via: 'direct' };
  for (const elapsed of [21 * min, 40 * min]) {
    const x = timing(row, start + elapsed);
    assert.equal(x.owner, start + 20 * min);
    assert.equal(x.late, null);
  }
  const late = timing(row, start + 40 * min + 1);
  assert.equal(late.owner, 0);
  assert.equal(late.late.byMin, 20);
  assert.equal(timing({ ...row, via: 'train' }, start + 40 * min).owner, start + 6 * 60 * min);
  assert.equal(timing({ ...row, cards: [card, { status: 'scheduled', noEta: 'scheduled' }] }, start + 40 * min).owner, 0);
  assert.equal(timing({ ...row, noEta: 'blocked' }, start + 41 * min).late, null);
});

// Target the scroll-edge layers, not the material drawn on the controls themselves.
const bar = /(?:^|[^\w-])(?:\.top|#imt|\.imt|\.cbT|#cbT|\.cbcs|\.bar|\.fdnbar|\.cbsay|\.cbF|\.cbC)(?![\w-])/;
const edge = /(?:\.edge|\.imte)(?![\w-])/;
function forbidden(styles) {
  return [...styles.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, sel, body]) => sel.split(',').some(s => edge.test(s) || bar.test(s) && /::?(?:before|after)\b|[+~]|:has\(/.test(s)) &&
      /backdrop-filter\s*:[^;]*\bblur\(|(?:^|;)\s*(?:-webkit-)?mask(?:-[\w-]+)?\s*:\s*(?!none\b)[^;]+|(?:repeating-)?linear-gradient\([^;]*var\(--(?:page|bg)\b/i.test(body))
    .map(([, sel]) => sel.trim());
}

test('floating controls do not put blur, masks or page gradients over scrolling content', () => {
  assert.equal(forbidden('.edge i{backdrop-filter:blur(4px)} .top{backdrop-filter:blur(4px)} #imt::before{mask:linear-gradient(#000,transparent)} .cbcs + span{background:linear-gradient(var(--page),transparent)}').length, 3);
  assert.deepEqual(forbidden([...template.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]).join('\n')), []);
});
