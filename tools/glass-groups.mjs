// Static policy for the glass contrast sampler (产品决定: the + key and the field of one bar must never look different,
// and the material must never snap while scrolling). Not a DOM simulation: it checks how the template is written.
//   1. The sampler never switches the material per control with a class (.over-text / .ovl were the cause: each key and the
//      field decided on its own and the class flipped the whole look in one frame).
//   2. The text-under amount (--glass-k) and the contrast backing (--glass-support) are written in one place only: the
//      easing step, from the GROUP target (g._kt / g._st), never from a control's own samples.
//   3. GLASS_CHROME lists every floating bar of the app, so each of them is grouped.
//   4. Every --glass-optics that a sampled glass control can use follows --glass-k (no second, fixed look for "over text").
export const REQUIRED_CHROME = ['#imin .glass', '#cbW .cbsay>.glass', '#imth .glass', '#imt>.glass', '#cbT .glass', '#cbQuickIdea.glass', '#cbcb.glass'];
// reading surfaces the sampler skips (it returns early for them), so their own fixed optics are allowed
const READING = /\.(?:sheet|alert|pvi|menu|cbF1|ibp|kit-stage)\b|^html\[data-glass\]$|^html\[data-glass\], html\[data-glass\] \.glass$/;

export function glassGroupErrors(source) {
  const errors = [];
  const start = source.indexOf('var GLASS_CHROME=');
  const end = source.indexOf('window.dqTone=later', start);
  if (start < 0 || end < 0) return ['sampler: GLASS_CHROME / dqTone not found (the contrast sampler was moved or renamed)'];
  const js = source.slice(start, end);
  if (/classList\.toggle\(\s*["'](?:over-text|ovl)["']/.test(js)) errors.push('sampler: toggles a per-control material class (over-text / ovl)');
  if (/\.(?:over-text|ovl)(?![-\w])/.test(css(source))) errors.push('css: a material rule keyed on .over-text / .ovl (switches the look in one frame)');
  for (const v of ['--glass-k', '--glass-support']) {
    const writes = [...js.matchAll(new RegExp(`setProperty\\(\\s*["']${v}["']`, 'g'))];
    if (writes.length !== 1) errors.push(`sampler: ${v} must be written exactly once (in the easing step), found ${writes.length}`);
  }
  const stepAt = js.indexOf('function step(');
  if (stepAt < 0) errors.push('sampler: no easing step');
  else {
    const step = js.slice(stepAt);
    if (!/setProperty\(\s*["']--glass-k["']/.test(step)) errors.push('sampler: --glass-k is not written by the easing step');
    if (!/g\._kt\s*=\s*k\b/.test(js)) errors.push('sampler: the target is not the group value (g._kt = k)');
  }
  const chrome = (/var GLASS_CHROME="([^"]+)"/.exec(js) || [])[1] || '';
  const listed = chrome.split(',').map(s => s.trim());
  for (const sel of REQUIRED_CHROME) if (!listed.includes(sel)) errors.push(`GLASS_CHROME: missing ${sel}`);
  for (const m of css(source).matchAll(/([^{}]+)\{([^{}]*--glass-optics\s*:[^{}]*)\}/g)) {
    const sel = m[1].trim().replace(/\s+/g, ' '), body = m[2];
    const decl = /--glass-optics\s*:\s*([^;}]*)/.exec(body)[1];
    if (/var\(--glass-k/.test(decl) || /^none/.test(decl) || READING.test(sel)) continue;
    errors.push(`css: ${sel.slice(0, 90)} sets --glass-optics without --glass-k (${decl.trim().slice(0, 60)})`);
  }
  return errors;
}

function css(source) {
  let out = '';
  for (const m of source.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) out += m[1].replace(/\/\*[\s\S]*?\*\//g, '') + '\n';
  // flatten @media wrappers so inner rules are seen as rules
  return out.replace(/@media[^{]*\{/g, '');
}
