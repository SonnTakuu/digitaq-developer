// T-366（产品决定）：工单窗口的留言条，平时态和录音态是同一种透明液态玻璃。迁底座时丢过一次（读字填充 .96 回来了、录音浮层又自己画玻璃），这里把两条守住：
// 1) （.dqml／.dqbig 是输入条多行／放大时的写法，两态是同一块玻璃，不在此列）留言条（#cbW .cbsay 里的小条、输入框）的玻璃参数不许被改：没有任何规则给它设 --glass-text-fill／--glass-min-fill，两态都取素材库玻璃自己的参数
// 2) 录音时玻璃只有留言条那一层：窗口录音浮层（.cb-win-rec）的 .imbox 画完摘掉 .glass，留言条在录音态保持可见（opacity 1）、+ 键让位，浮层底边与平时态输入框对齐
const { test } = require('node:test');
const assert = require('node:assert/strict');

const source = require('./tpl-source.cjs')();
const css = source.replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}@;][^{}]*)\{([^{}]*)\}/g)].map(m => ({ sel: m[1].trim(), body: m[2] }));

test('composer glass: nothing overrides the reading fill of the reply bar (idle and recording take the same glass parameters)', () => {
  const bad = rules.filter(r => /--glass-(?:text|min)-fill\s*:/.test(r.body) && /\.cbsay|\.cbrec|#cbrec/.test(r.sel) && !/\.dq(?:ml|big)\b/.test(r.sel));
  assert.deepEqual(bad.map(r => r.sel), []);
});

test('composer glass: while recording the reply bar stays as the one glass capsule, the recorder strip draws only the controls', () => {
  const has = (sel, prop) => rules.some(r => r.sel.split(',').map(s => s.trim()).includes(sel) && prop.test(r.body));
  assert.ok(has('#cbW .cbrec.on+.cbsay', /opacity\s*:\s*1\b/), 'the bar must be visible under the recorder');
  assert.ok(has('#cbW .cbrec.on+.cbsay>:not(.imbox)', /visibility\s*:\s*hidden/), 'its other parts step aside');
  assert.ok(has('#cbW .cbrec.on+.cbsay>.imbox>*', /visibility\s*:\s*hidden/), 'its own contents step aside, the capsule stays');
  assert.ok(has('#cbW .cbsayw .cbrec.on', /padding-bottom\s*:/), 'the strip sits on the same bottom line as the idle bar');
  assert.ok(has('#cbW .cbrec.on', /pointer-events\s*:\s*none/) && has('#cbW .cbrec.on+.cbsay>.imbox', /pointer-events\s*:\s*auto/), 'the glass sampler must find the capsule (not the strip text over it) in its stack, else recording turns --glass-k to 1');
  // the recorder strip of every window drops its own glass after painting (both windows: ticket and idea)
  assert.match(source, /<div class="cbrec cb-win-rec" id="cbrec">/);
  assert.match(source, /classList\.contains\("cb-win-rec"\)\)\{var wb=el\.querySelector\("\.imbox"\);if\(wb\)wb\.classList\.remove\("glass"\)\}/);
  assert.ok(!/<div class="cbrec" id="cbrec">/.test(source), 'a window recorder without cb-win-rec would paint a second glass');
});
