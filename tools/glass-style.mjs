// Policy for CSS in the Developer template, not a cascade/DOM simulation.
const sliderFill = /var\(\s*--glass-(?:fill|(?:panel|media|overlay|photo|dark|text|menu)-fill)\b/i;
const sliderBlur = /var\(\s*--glass-blur\b/i;
const flat = s => s.trim().replace(/\s+/g, ' ');
const backdrop = 'backdrop-filter';
const background = /^background(?:-color|-image)?$/;
const paint = /^(?:background(?:-color|-image)?|mask(?:-image)?)$/;
const active = value => !/^(?:none|transparent|unset|initial|revert)(?:\s*!important)?$/i.test(value);
const gradient = /(?<![\w-])linear-gradient\(/i;

// Skip separators within CSS strings, functions, and attribute selectors; keep
// offsets through comments and parse nested rules (including native & nesting).
function cssRules(css, offset, source) {
  const rules = [];
  const tokens = /\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|\\[\s\S]|[()\[\]{};]/g;
  css = css.replace(/\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'/g,
    s => s.startsWith('/*') ? s.replace(/[^\n]/g, ' ') : s);
  const stack = [{ selector: '', context: [], declarations: [] }];
  let start = 0, depth = 0, last = offset, line = source.slice(0, offset).split('\n').length;
  function declaration(end, scope) {
    const m = /^\s*([\w-]+)\s*:\s*([\s\S]*?)\s*$/.exec(css.slice(start, end));
    if (!scope.selector || !m) return;
    const property = m[1].toLowerCase().replace(/^-webkit-/, '');
    const value = flat(m[2]);
    if (!scope.declarations.some(d => d.property === property && d.value === value)) {
      const next = offset + start + m[0].search(/\S/);
      line += source.slice(last, next).split('\n').length - 1;
      last = next;
      scope.declarations.push({ property, value, line });
    }
  }
  for (const m of css.matchAll(tokens)) {
    const t = m[0];
    if (t === '(' || t === '[') depth++;
    if (t === ')' || t === ']') depth--;
    if (depth || !['{','}',';'].includes(t)) continue;
    const scope = stack.at(-1);
    if (t === '{') {
      const head = flat(css.slice(start, m.index));
      const child = head.startsWith('@')
        ? { selector: scope.selector, context: [...scope.context, head], declarations: [] }
        : { selector: scope.selector ? (head.includes('&') ? head.replaceAll('&', scope.selector) : `${scope.selector} ${head}`) : head,
            context: scope.context, declarations: [] };
      stack.push(child);
      if (child.selector) rules.push(child);
    } else {
      declaration(m.index, scope);
      if (t === '}') stack.pop();
    }
    start = m.index + 1;
  }
  return rules;
}

// Use only subject compounds, not a .glass ancestor or a .glass in :has/:not.
function subjects(selector) {
  const result = new Set();
  const tok = /\[(?:"[^"]*"|'[^']*'|[^\]'"\r\n])*\]|:(is|where)\(|:[\w-]+\(|\)|[.#][\w-]+|[\s>+~,]+/g;
  const stack = [{ parts: new Set(), collect: true }];
  for (const [token, union] of selector.matchAll(tok)) {
    const cur = stack.at(-1);
    if (token.endsWith('(')) stack.push({ parts: new Set(), collect: cur.collect && !!union });
    else if (token === ')' && stack.length > 1) {
      stack.pop();
      for (const atom of [...(cur.list ?? []), ...cur.parts]) stack.at(-1).parts.add(atom);
    } else if (cur.collect) {
      if (token[0] === '.' || token[0] === '#') cur.parts.add(token);
      else if (/^[\s>+~,]+$/.test(token)) {
        if (token.includes(',')) for (const atom of cur.parts) (stack.length === 1 ? result : (cur.list ??= new Set())).add(atom);
        cur.parts.clear();
      }
    }
  }
  // Top-level comma alternatives plus the final subject.
  for (const atom of stack[0].parts) result.add(atom);
  return result;
}

function thick(value) {
  if (!active(value) || sliderFill.test(value)) return false;
  if (/^(?:linear|radial|conic)-gradient\(/i.test(value)) {
    const stops = [...value.matchAll(/#[\da-f]+\b|(?:rgba?|hsla?)\([^)]*\)|\btransparent\b/gi)];
    return stops.length > 1 && stops.every(([stop]) => thick(stop));
  }
  if (/^#[\da-f]+(?:\s|$)/i.test(value)) {
    const hex = value.split(/\s/)[0].slice(1);
    return hex.length === 4 ? parseInt(hex.at(-1), 16) / 15 >= .8
      : hex.length === 8 ? parseInt(hex.slice(-2), 16) / 255 >= .8 : true;
  }
  const color = /^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\((.*)\)/i.exec(value);
  const alpha = s => Number.parseFloat(s) / (s.endsWith('%') ? 100 : 1);
  if (color) {
    const channels = color[1].replace(/var\([^)]*\)/gi, 'variable');
    const a = channels.split('/')[1] ?? (channels.split(',').length === 4 ? channels.split(',')[3] : null);
    return a === null || a.trim() === 'variable' || alpha(a.trim()) >= .8;
  }
  if (/^color-mix\(/i.test(value)) {
    const pct = value.match(/([\d.]+)%\s*,\s*transparent\b/i);
    return !pct || alpha(pct[1] + '%') >= .8;
  }
  return /^(?:var\(|[a-z]+(?:\s*!important)?$)/i.test(value);
}

// Existing overlay anchors, even when their positioning/paint lives in another rule.
const edges = /\.(?:edge|imte|sxfade)(?![\w-])/;
const barHosts = ['.top','.bar','.tbar','.tabs','.imth','#imin','.imir','.cbsay','.sxh','.psbar','.pmbot','.cbF'];

// Find selectors that address glass by its ID or a distinct component class,
// including literal markup in the template's renderer strings.
function markedSurfaces(html) {
  const marked = new Set(['.glass']), ordinary = new Set();
  for (const [tag] of html.replaceAll('\\"', '"').matchAll(/<[a-z][\w-]*\s+[^<>]+>/gi)) {
    const attrs = tag.matchAll(/\s(class|id)=(?:"([\w\s-]+)"|'([\w\s-]+)')/g);
    const atoms = [...attrs].flatMap(([, name, a, b]) => (a ?? b).trim().split(/\s+/).map(x => (name === 'id' ? '#' : '.') + x));
    const into = atoms.includes('.glass') ? marked : ordinary;
    for (const atom of atoms) into.add(atom);
  }
  for (const atom of ordinary) marked.delete(atom);
  return marked;
}

export function glassFindings(html) {
  const rules = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)]
    .flatMap(m => cssRules(m[1], m.index + m[0].indexOf('>') + 1, html));
  const surfaces = markedSurfaces(html);
  const floating = new Set(barHosts);
  for (const r of rules) {
    r.subjects = subjects(r.selector);
    // An ancestor containing :is(.glass,...) isn't itself a glass surface.
    if (!r.subjects.has('.glass') && r.declarations.some(d => d.property === backdrop && active(d.value))) {
      for (const atom of r.subjects) surfaces.add(atom);
    }
    if (r.declarations.some(d => d.property === 'position' && /^(fixed|sticky)\b/.test(d.value))) {
      for (const atom of r.subjects) floating.add(atom);
    }
  }
  const findings = [];
  for (const { selector, context, declarations, subjects: target } of rules) {
    const glass = [...target].some(a => surfaces.has(a));
    const bar = [...target].some(a => floating.has(a));
    const pseudo = /::?(?:before|after)\b/.test(selector);
    const properties = new Map(declarations.map(d => [d.property, d.value]));
    const band = properties.has('inset') || (properties.has('left') && properties.has('right')) || properties.get('width') === '100%';
    const veil = band && properties.get('pointer-events') === 'none' && /^(fixed|sticky)$/.test(properties.get('position'));
    for (const d of declarations) {
      const { property: p, value: v } = d;
      const add = kind => findings.push({ kind, selector, context: context.join(' '), ...d });
      if ((p === backdrop || (glass && p === 'filter') || p.startsWith('--')) &&
          [...v.matchAll(/\bblur\(((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\)/gi)]
            .some(m => !sliderBlur.test(m[1]))) add('fixed-blur');
      if (glass && ((background.test(p) && thick(v)) ||
          (/^--glass-(?:min-fill|support)$/.test(p) && (Number.parseFloat(v) / (v.includes('%') ? 100 : 1) >= .8)))) add('fixed-fill');
      if (active(v) && (p === backdrop || p === 'filter' || paint.test(p))) {
        const fade = (gradient.test(v) && /transparent\b/i.test(v)) || p.startsWith('mask');
        if (edges.test(selector) || (pseudo && (bar || target.has('.glass')) && (p === backdrop || p === 'filter')) ||
            (bar && fade) || (veil && (fade || p === backdrop)) ||
            (selector.includes('.cbk.one') && p === 'mask-image' && fade)) add('extra-layer');
      }
    }
  }
  return findings.sort((a, b) => a.line - b.line);
}

export function glassErrors(findings, exceptions) {
  const key = ({ kind, selector, context, property, value }) => JSON.stringify([kind, selector, context, property, value]);
  const unused = new Map(exceptions.map(x => [key(x), x]));
  const errors = [];
  if (unused.size !== exceptions.length || exceptions.some(x => !x.reason?.trim())) errors.push('Glass exceptions must be unique and each have a reason');
  for (const f of findings) {
    if (!unused.delete(key(f))) errors.push(`frontend/nweb.tpl.html:${f.line} [${f.kind}] ${f.selector} — ${f.property}: ${f.value}`);
  }
  for (const x of unused.values()) errors.push(`Unused glass exception [${x.kind}] ${x.selector} — ${x.property}: ${x.value}`);
  return errors;
}
