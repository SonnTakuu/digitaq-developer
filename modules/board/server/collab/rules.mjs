import { lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, extname, join, sep } from 'node:path';
import { AppError } from '../../../../server/errors.mjs';

// Read-only rules library: the top-level *.md files of one directory (NWEB_RULES_DIR), read on every request,
// so the page shows the very file the agents read. Nothing is copied or cached.
const MAX_BYTES = 1024 * 1024;
const FIRST = '00-';
const ORDER = (a, b) => (a.startsWith(FIRST) !== b.startsWith(FIRST) ? (a.startsWith(FIRST) ? -1 : 1) : a.localeCompare(b, 'zh'));

const stem = (file) => file.replace(/\.md$/, '');
const shortName = (file) => stem(file).replace(/^\d+-/, '');
const DESIGN = '设计规范.md';
// Two layers per rule: <名>.md is the one source agents read; 图解/<名>.md is the illustrated reading copy for people,
// its pictures live in 图解/assets/<名>/. The guide is "stale" when the source was changed after the guide.
const GUIDE = '图解';
const ASSET_TYPES = { '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
const MAX_ASSET = 8 * 1024 * 1024;
const kitRefs = (text) => [...new Set(text.match(/(?<![\w.-])(?:ui|token|mod)\.[a-z0-9]+(?:[.-][a-z0-9]+)*(?![\w-]|\.[\w.-])/g) || [])];

function ready(dir) {
  if (!dir) throw new AppError(404, 'not_found', '没有这个接口');
  try { return realpathSync(dir); } catch { throw new AppError(404, 'not_found', '规则目录不可用'); }
}

function entry(root, file) {
  const path = join(root, file);
  const st = lstatSync(path);
  return st.isFile() && st.size <= MAX_BYTES ? { file, name: stem(file), mtime: st.mtime.toISOString(), size: st.size } : null;
}

// The canonical Kit spec is mounted read-only beside the rules directory. Never resolve a user-supplied Kit path.
function kitDesign(root) {
  const dir = join(dirname(root), 'digitaq-kit', 'design');
  try {
    const info = entry(dir, DESIGN);
    return info ? { ...info, text: readFileSync(join(dir, DESIGN), 'utf8') } : null;
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
    return null;
  }
}

// The guide of one rule: { mtime, stale } or null. A guide that is not a plain file inside 图解/ (symlink out, too big) counts as none.
function guideInfo(root, file, sourceMs) {
  try {
    const gdir = realpathSync(join(root, GUIDE));
    const real = realpathSync(join(gdir, file));
    if (!real.startsWith(gdir + sep)) return null;
    const st = lstatSync(real);
    if (!st.isFile() || st.size > MAX_BYTES) return null;
    return { mtime: st.mtime.toISOString(), stale: sourceMs > st.mtimeMs };
  } catch { return null; }
}
const withGuide = (root, item) => {
  const g = guideInfo(root, item.file, new Date(item.mtime).getTime());
  return { ...item, guide: g ? { has: true, ...g } : { has: false } };
};

export function listRules(dir) {
  const root = ready(dir);
  const names = readdirSync(root).filter((f) => f.endsWith('.md') && !f.startsWith('.')).sort(ORDER);
  const design = kitDesign(root);
  const items = names.map((f) => entry(root, f)).filter(Boolean).map((item) => {
    const text = readFileSync(join(root, item.file), 'utf8');
    return { ...withGuide(root, item), kit: kitRefs(item.file === DESIGN && design ? `${text}\n${design.text}` : text) };
  });
  return { items };
}

// `file` must be one plain file name ending in .md: no separators, no "..", no absolute path, no hidden file.
function ruleEntry(dir, file) {
  const bad = typeof file !== 'string' || !file.endsWith('.md') || file.length > 200 || /[\\/\0]/.test(file) || file.startsWith('.') || file.includes('..');
  if (bad) throw new AppError(400, 'bad_request', '文件名不对');
  const root = ready(dir);
  let real;
  try { real = realpathSync(join(root, file)); } catch { throw new AppError(404, 'not_found', '没有这份规则'); }
  if (!real.startsWith(root + sep)) throw new AppError(404, 'not_found', '没有这份规则');
  const e = entry(root, file);
  if (!e) throw new AppError(404, 'not_found', '没有这份规则');
  return { root, e };
}

export function readRule(dir, file) {
  const { root, e } = ruleEntry(dir, file);
  const doc = { ...withGuide(root, e), text: readFileSync(join(root, file), 'utf8'), recent: recentChanges(root, file) };
  if (file === DESIGN) doc.design = kitDesign(root);
  return doc;
}

// The illustrated copy of one rule: its text plus when it was written and whether the source is newer.
export function readGuide(dir, file) {
  const { root, e } = ruleEntry(dir, file);
  const g = guideInfo(root, file, new Date(e.mtime).getTime());
  if (!g) throw new AppError(404, 'not_found', '这份规则没有图解');
  return { file, name: e.name, ...g, text: readFileSync(join(root, GUIDE, file), 'utf8') };
}

// One picture of a guide: `rel` is "<名>/<文件>" below 图解/assets/, only svg/png/jpg/webp, never outside that directory.
export function readGuideAsset(dir, rel) {
  const parts = typeof rel === 'string' ? rel.split('/') : [];
  const bad = !parts.length || parts.length > 6 || rel.length > 400 || parts.some((p) => !p || p.startsWith('.') || p.includes('..') || /[\\\0]/.test(p));
  const type = ASSET_TYPES[extname(parts[parts.length - 1] || '').toLowerCase()];
  if (bad || !type) throw new AppError(400, 'bad_request', '图片路径不对');
  const root = ready(dir);
  let base, real, st;
  try {
    base = realpathSync(join(root, GUIDE, 'assets'));
    real = realpathSync(join(base, ...parts));
    st = lstatSync(real);
  } catch { throw new AppError(404, 'not_found', '没有这张图'); }
  if (!real.startsWith(base + sep) || !st.isFile() || st.size > MAX_ASSET) throw new AppError(404, 'not_found', '没有这张图');
  return { type, svg: type === 'image/svg+xml', data: readFileSync(real), mtime: st.mtime.toISOString() };
}

const cells = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim());

// Rows of 变更记录.md that name this page as 《name》 or 「name」, newest date first, at most 5.
export function recentChanges(root, file) {
  const log = '变更记录.md';
  if (file === log) return [];
  let text;
  try { const e = entry(root, log); if (!e) return []; text = readFileSync(join(root, log), 'utf8'); } catch { return []; }
  const names = new Set([stem(file), shortName(file)]);
  const year = new Date(lstatSync(join(root, log)).mtime).getFullYear();
  const rows = [];
  for (const line of text.split('\n')) {
    if (!line.startsWith('|')) continue;
    const c = cells(line);
    const date = /^\d{4}-\d\d-\d\d$/.test(c[0]) ? c[0] : /^\d\d-\d\d$/.test(c[0]) ? `${year}-${c[0]}` : null;
    if (!date) continue;
    if (![...names].some((n) => line.includes(`《${n}》`) || line.includes(`「${n}」`))) continue;
    rows.push({ date, what: c[1] || '', why: c[2] || '', status: c[5] || '' });
  }
  return rows.map((r, i) => ({ r, i })).sort((a, b) => (a.r.date < b.r.date ? 1 : a.r.date > b.r.date ? -1 : a.i - b.i)).slice(0, 5).map((x) => x.r);
}
