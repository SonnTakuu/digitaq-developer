#!/usr/bin/env node
// T-156 原型设计器违规检查的命令行入口（和服务端同一个模块 modules/board/server/collab/advcheck.mjs，不调用模型）。
//
//   node tools/advcheck/advcheck.mjs <文档.json> [--structural] [--tiers all|narrow,wide…] [--themes all|light,dark]
//        [--shots <目录>] [--page <构建好的 Developer index.html>] [--kit <kit-catalog.json>] [--python <装了 playwright 的 python>] [--strict]
//
// 文档.json：一份 advdoc（{rev, root, notes, live}），或 GET /api/collab/adv/:id/doc 的返回（{doc:{…}}）。
// 输出（stdout，JSON）：共同约定的警告清单 {warnings, rev, ranAt}，另带 seconds、engines，给了 --shots 再带 shots:[{tier, theme, path}]。
// 退出码：0；--strict 时有 error 级警告退出 1；文档读不了、渲染没跑成退出 2。
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createAdvCheck, settings, TIERS, THEMES } from '../../modules/board/server/collab/advcheck.mjs';

const args = process.argv.slice(2);
const flag = k => { const i = args.indexOf(k); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
const bool = k => { const i = args.indexOf(k); if (i < 0) return false; args.splice(i, 1); return true; };
const list = (v, all) => (!v || v === 'all') ? all : v.split(',').map(s => s.trim()).filter(s => all.includes(s));

const structuralOnly = bool('--structural'), strict = bool('--strict');
const tiers = list(flag('--tiers'), TIERS), themes = list(flag('--themes'), THEMES);
const shotsDir = flag('--shots'), page = flag('--page'), kitPath = flag('--kit'), python = flag('--python');
const file = args[0];
if (!file || file === '-h' || file === '--help') {
  process.stderr.write('用法：node tools/advcheck/advcheck.mjs <文档.json> [--structural] [--tiers all|narrow,…] [--themes all|light,dark] [--shots 目录] [--page index.html] [--kit kit-catalog.json] [--python 路径] [--strict]\n');
  process.exit(2);
}
let doc;
try { doc = JSON.parse(readFileSync(file, 'utf8')); if (doc && doc.doc && doc.doc.root) doc = doc.doc; } catch (e) { process.stderr.write(`文档读不了：${e.message}\n`); process.exit(2); }

const config = { collab: { advCheck: { ...(page ? { page: resolve(page) } : {}), ...(python ? { python } : {}) } } };
const s = settings(config);
// Kit 目录：--kit，否则页面旁边那份（容器里 /app/web/kit-catalog.json，服务端验的也是它）
const catPath = kitPath ?? [s.page && join(dirname(s.page), 'kit-catalog.json')].find(p => p && existsSync(p));
const kit = new Map();
if (catPath) for (const e of JSON.parse(readFileSync(catPath, 'utf8')).entries ?? []) if (e?.kind === 'ui' && typeof e.id === 'string') kit.set(e.id, e.name?.zh || e.id);

const checker = createAdvCheck({ config });
const t0 = Date.now();
const out = { warnings: checker.structural(doc, { kit }), rev: doc.rev ?? null, ranAt: null };
let engines = { structural: true, kitCatalog: catPath ?? null };
if (!structuralOnly) {
  try {
    const r = await checker.render(doc, { rev: doc.rev, kit, tiers, themes, shots: !!shotsDir, outDir: shotsDir && resolve(shotsDir) });
    out.warnings.push(...r.warnings);
    if (shotsDir) out.shots = r.shots;
    engines = { ...engines, ...r.engines };
  } catch (e) { process.stderr.write(`渲染检查没跑成：${e.message}\n`); process.exit(2); }
}
out.ranAt = new Date().toISOString();
out.seconds = Math.round((Date.now() - t0) / 100) / 10;
out.engines = engines;
process.stdout.write(JSON.stringify(out, null, 1) + '\n');
process.exit(strict && out.warnings.some(w => w.severity === 'error') ? 1 : 0);
