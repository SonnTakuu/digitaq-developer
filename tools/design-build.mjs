#!/usr/bin/env node
// 构建前一步（积木与模块接口约定 4.2 第 2 条）：design/pages 每份跑 AdvDoc.check（ctx 同服务端：积木接口、模块目录、页面清单），
// 有错就列出来、退出码 1（构建停）；通过就往标准输出写 {pages, app, mods}，frontend/build.py 把它内联进页面（/*{{DESIGN}}*/）。
// 用法：node tools/design-build.mjs [素材库目录快照，默认 frontend/.kit/catalog.json]
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readModules, readPages, readApp, kitMap, checkPages, pageIds } from '../server/design.mjs';

const catalog = process.argv[2] ?? fileURLToPath(new URL('../frontend/.kit/catalog.json', import.meta.url));
const pages = readPages(), app = readApp(), mods = readModules();
const bad = checkPages(pages, { kit: kitMap(JSON.parse(readFileSync(catalog, 'utf8')).entries), mods, pages: pageIds(pages) }, app);
if (bad.length) {
  for (const p of bad) process.stderr.write(`design/${p.page === 'app' ? 'app' : 'pages/' + p.page}.json：${p.code}${p.id ? `（${p.id}）` : ''} ${p.message}\n`);
  process.exit(1);
}
process.stdout.write(JSON.stringify({ pages, app, mods }));
