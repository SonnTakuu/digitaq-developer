// 模块目录读取（《积木与模块接口约定》第二节）：按模块名查它对外的数据与动作，按条目名查一条。
// 纯读文件，不调模型、不发请求。正本是各模块旁的 module.json，digitaq-core/modules.json 只做索引。
//
//   const cat = openCatalog();                        // 默认读 digitaq-core/modules.json，各仓库按索引里的 repos 找
//   cat.modules()                                     // [{id, apps}]
//   cat.describe('board')                             // {id, apps, version, needs, note, data, actions}
//   cat.describe('shell', { app: 'sora' })            // 同名模块在几个 App 里都有时要指明 app
//   cat.resolve('board.ideas.restore')                // {kind:'action', module:'board', name, call, params, …}
//   cat.forApp('developer')                           // 本 App 全部模块合成一份 {data, actions}（构建时内联用）
//
// digitaq-core 自己的模块（agent、sso、oidc、connect）由宿主挂到某个前缀下：module.json 里路径写相对挂载点，
// mount 写各 App 的前缀；指明 app 时读出来的 read／call 已经拼好前缀。
//
// 命令行：node src/modules/catalog.mjs <模块名或条目名> [--app <App>]
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';

const CORE = resolvePath(dirname(fileURLToPath(import.meta.url)), '../..');

export function openCatalog({ index = join(CORE, 'modules.json'), roots = {} } = {}) {
  const idx = typeof index === 'string' ? JSON.parse(readFileSync(index, 'utf8')) : index;
  const base = typeof index === 'string' ? dirname(index) : CORE;
  const dirOf = (repo) => roots[repo] ?? resolvePath(base, idx.repos?.[repo] ?? `../${repo}`);
  const files = new Map();

  function read(entry) {
    if (!entry.path) return { data: {}, actions: {} };
    const file = join(dirOf(entry.repo), entry.path);
    if (!files.has(file)) {
      if (!existsSync(file)) throw new Error(`模块 ${entry.id}（${entry.apps.join('、')}）的 module.json 不在：${file}`);
      files.set(file, JSON.parse(readFileSync(file, 'utf8')));
    }
    return files.get(file);
  }

  function entryOf(id, app) {
    const hits = idx.modules.filter((m) => m.id === id && (!app || m.apps.includes(app)));
    if (!hits.length) throw new Error(app ? `${app} 里没有模块 ${id}` : `没有模块 ${id}`);
    if (hits.length > 1) throw new Error(`模块 ${id} 在 ${hits.map((m) => m.apps.join('、')).join('／')} 都有，请指明 app`);
    return hits[0];
  }

  function describe(id, { app } = {}) {
    const entry = entryOf(id, app);
    const m = read(entry);
    const on = app ?? (entry.apps.length === 1 ? entry.apps[0] : null);
    const prefix = m.mount && on != null ? m.mount[on] : undefined;
    const fix = (table, key) => Object.fromEntries(Object.entries(table ?? {}).map(([name, e]) => {
      if (prefix === undefined) return [name, e];
      const [method, path] = e[key].split(' ');
      return [name, { ...e, [key]: `${method} ${prefix}${path === '/' && prefix ? '' : path}` }];
    }));
    const out = { id, apps: entry.apps, version: m.version ?? null, needs: m.needs ?? [] };
    if (entry.note || m.note) out.note = entry.note ?? m.note;
    if (m.mount && prefix === undefined) out.mount = m.mount;
    out.data = fix(m.data, 'read');
    out.actions = fix(m.actions, 'call');
    return out;
  }

  function resolve(name, { app } = {}) {
    const id = String(name).split('.')[0];
    const m = describe(id, { app });
    if (m.data[name]) return { kind: 'data', module: id, name, ...m.data[name] };
    if (m.actions[name]) return { kind: 'action', module: id, name, ...m.actions[name] };
    return null;
  }

  function forApp(app) {
    const out = { app, data: {}, actions: {} };
    for (const e of idx.modules.filter((m) => m.apps.includes(app))) {
      const m = describe(e.id, { app });
      Object.assign(out.data, m.data);
      Object.assign(out.actions, m.actions);
    }
    return out;
  }

  return {
    index: idx,
    modules: () => idx.modules.map(({ id, apps }) => ({ id, apps })),
    describe,
    resolve,
    forApp,
  };
}

let shared;
const cat = () => (shared ??= openCatalog());
export const describe = (id, opts) => cat().describe(id, opts);
export const resolve = (name, opts) => cat().resolve(name, opts);

if (process.argv[1] && resolvePath(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const i = args.indexOf('--app');
  const app = i >= 0 ? args.splice(i, 2)[1] : undefined;
  const [what] = args;
  if (!what) {
    console.log(JSON.stringify(cat().modules(), null, 2));
  } else {
    console.log(JSON.stringify(what.includes('.') ? resolve(what, { app }) : describe(what, { app }), null, 2));
  }
}
