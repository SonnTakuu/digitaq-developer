import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import AdvDoc from '../modules/board/shared/advdoc.cjs';

// T-156 第三期（积木与模块接口约定 2.3、3.5、4.2）：设计文档校验要的三样——积木接口、本 App 的模块目录、design/pages 里的页面。
// 服务端（打磨对话写入时）和构建（tools/design-build.mjs，内联 design/ 前）读同一份，校验都用 AdvDoc.check(doc, ctx)。
// 模块目录正本是各模块旁的 module.json（约定九-3）；digitaq-core 的 catalog.mjs（K2）落地后改由它读。
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PAGE_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function readModules(root = ROOT) {
  const ids = JSON.parse(readFileSync(join(root, 'config/modules.json'), 'utf8'));
  return { modules: ids.map(id => join(root, 'modules', id, 'module.json')).filter(p => existsSync(p)).map(p => JSON.parse(readFileSync(p, 'utf8'))) };
}

// design/pages/<页面编号>.json → { 编号: 文档 }；文件名不合规的不认。
export function readPages(root = ROOT) {
  const dir = join(root, 'design/pages');
  if (!existsSync(dir)) return {};
  const out = {};
  for (const f of readdirSync(dir).sort()) {
    const m = /^(.+)\.json$/.exec(f);
    if (m && PAGE_RE.test(m[1])) out[m[1]] = JSON.parse(readFileSync(join(dir, f), 'utf8'));
  }
  return out;
}

// 宿主自带、不由设计文档画的页面（go 可以去，宿主 dqrEnv.navigate 接住）：idea＝灵感详情（with.id），同看板上点灵感卡打开的那个。
export const HOST_PAGES = ['idea'];
// 校验用的页面清单：design/pages 的页面＋宿主自带的页面。
export function pageIds(pages) {
  return [...Object.keys(pages), ...HOST_PAGES];
}

// design/app.json：App 骨架（根 TabView，每个 Tab 的 b.page 指一页，约定 3.4）；没有就是 null。
export function readApp(root = ROOT) {
  const p = join(root, 'design/app.json');
  return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null;
}

// 素材库目录（catalog.json 的 entries）→ Map 编号 → { name, api }；只收 kind=ui。
export function kitMap(entries) {
  const map = new Map();
  for (const e of entries ?? []) if (e?.kind === 'ui' && typeof e.id === 'string') map.set(e.id, { name: e.name?.zh || e.id, ...(e.api ? { api: e.api } : {}) });
  return map;
}

// 每页（和 App 骨架）跑一遍 AdvDoc.check；只回错误（警告不拦）。页面文件要带 {v:1, app, page, root}，page 与文件名一致。
export function checkPages(pages, ctx, app = null) {
  const bad = [];
  if (app) for (const p of AdvDoc.check(app, ctx)) if (!p.warn) bad.push({ page: 'app', ...p });
  for (const [name, doc] of Object.entries(pages)) {
    if (doc?.v !== 1 || doc.page !== name || !doc.root) bad.push({ page: name, code: 'bad_doc', id: null, message: '页面文档要有 v:1、page（与文件名相同）、root' });
    for (const p of AdvDoc.check(doc ?? {}, ctx)) if (!p.warn) bad.push({ page: name, ...p });
  }
  return bad;
}
