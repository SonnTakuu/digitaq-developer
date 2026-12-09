// T-156 原型设计器的违规检查（D 卡）。B（服务端写入，advdoc.mjs）按下面的形状调用；不调用模型。
//
// 警告清单（共同约定，D 产出、B 随写入返回、页面画出来，三处同一份）：
//   { warnings: [{ nodeId, tier: 'narrow|medium|wide|short|rail|all', rule: '8.4-3／附录A-三-2／kit-only',
//                  kind: 'truncate|overlap|overflow|hit|contrast|not-in-kit|spec', message: '一句中文', severity: 'error|warn' }],
//     rev, ranAt }
//
// createAdvCheck({ config }) → {
//   engine: 'advcheck-1'，
//   structural(doc, { kit }) → warnings[]          结构类：只看树，同步、不出浏览器（kit：Kit 编号 → 中文名的 Map 或对象），
//   render(doc, { adv, rev, kit, tiers, themes, shots, outDir }) → Promise<{ warnings[], shots: [{ tier, theme, path }] }>
//                                                   渲染类：WebKit 无头按五档（tiers ⊂ TIERS）× 亮暗（themes）画这份文档，跑现成的
//                                                   visual-check（checks.js、contrast）和 digitaq-kit 的 breakpoint_check，问题对回 nodeId；
//                                                   shots=true 时图存进 outDir 并返回路径。实现在 tools/advcheck/render.py（Python＋Playwright）。
// }
// 结构类条款依据 digitaq-kit/design/设计规范.md 第 8 章、8c 与附录 A；命令行入口：tools/advcheck/advcheck.mjs。
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import AdvDoc from '../../shared/advdoc.cjs';
import { AppError } from '../../../../server/errors.mjs';

export const TIERS = ['narrow', 'medium', 'wide', 'short', 'rail'];
export const THEMES = ['light', 'dark'];

const REPO = fileURLToPath(new URL('../../../../', import.meta.url));
const RENDER_PY = join(REPO, 'tools', 'advcheck', 'render.py');
const RENDER_TIMEOUT_MS = 90_000;

// ---------- 结构类 ----------
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const inKit = (kit, t) => !!kit && (typeof kit.has === 'function' ? kit.has(t) : has(kit, t));
const BUTTONS = new Set(['ui.capsule', 'ui.round-button', 'ui.capsule-group', 'ui.text-button']);   // 文字按钮（ui.text-button）也算一个按钮：窄档顶栏数 8.4-4 时要数它
const PRIMARY_TEXT = /^(新建|完成|提交|添加|保存|发送)$/;
const BACK = p => p.icon === 'left' || /^(返回|关闭)$/.test(String(p.text ?? '').trim());
const isMore = p => p.icon === 'more' || p.icon === 'ellipsis' || p.icon === 'more-horizontal';
// 主动作：显式标了 primary／prominent，或是「＋」「完成」这类（8.4 第 5 条：通常是「＋」或「完成」）
function isPrimary(n) {
  if (!BUTTONS.has(n.t) || n.t === 'ui.capsule-group') return false;
  const p = n.p || {};
  return p.primary === true || p.primary === 'true' || p.role === 'primary' || p.style === 'prominent' || p.icon === 'plus' || PRIMARY_TEXT.test(String(p.text ?? '').trim());
}
// 一个按钮项占几个位置（胶囊组按里面的图标数）
const slots = n => n.t === 'ui.capsule-group' ? String(n.p?.items ?? '').split(/[,，]/).filter(s => s.trim()).length || 1 : 1;
// 写死像素、媒体查询里的数（8.1 第 4 条：全线只许 宽 600／1000／1200、高 500，补集 599.98 等也算；数值只在素材库 tier.js 定义）
const PX = /(?<![\w.-])(\d+(?:\.\d+)?)px\b/i;
const MQ = /\(\s*(?:min|max)-(width|height)\s*:\s*([\d.]+)\s*(px|em|rem)?\s*\)/gi;
const okBreak = (v, axis) => (axis === 'height' ? [500] : [600, 1000, 1200]).some(n => n - 1 <= v && v <= n);
const CSSISH = /px\b|@media|min-width|max-width|min-height|max-height/i;
const badBreaks = v => [...v.matchAll(MQ)].filter(m => !okBreak(parseFloat(m[2]) * (m[3] && m[3].toLowerCase() !== 'px' ? 16 : 1), m[1].toLowerCase())).map(m => m[0]);

function walk(doc, fn) {
  (function w(n, parent, page, depth) {
    if (!n || typeof n !== 'object' || depth > 60) return;
    const pg = n.t === 'NavigationStack' || n.t === 'Sheet' ? n : page;
    fn(n, parent, page);
    for (const c of Array.isArray(n.c) ? n.c : []) w(c, n, pg, depth + 1);
  })(doc?.root, null, null, 0);
}

// 每页（导航页或弹出面板）的顶栏、底栏与其中的按钮
function pages(doc) {
  const out = new Map();
  walk(doc, (n, parent, page) => {
    if (n.t === 'NavigationStack' || n.t === 'Sheet') out.set(n.id, { node: n, top: null, bottom: null, buttons: [] });
    if (!page) return;
    const pg = out.get(page.id);
    if (n.t === 'Toolbar' && parent?.id === page.id) pg[(n.p?.place === 'bottom') ? 'bottom' : 'top'] = n;
    if (BUTTONS.has(n.t)) pg.buttons.push({ n, parent });
  });
  return out;
}

export function structural(doc, { kit } = {}) {
  const out = [];
  if (!doc || typeof doc !== 'object' || !doc.root) return out;
  const name = n => AdvDoc.nname(n, kit);
  const add = (nodeId, rule, kind, message, severity = 'warn', tier = 'all', nodeIds) => out.push({ nodeId: nodeId ?? null, ...(nodeIds && nodeIds.length > 1 ? { nodeIds } : {}), tier, rule, kind, message, severity });

  walk(doc, n => {
    const p = n.p && typeof n.p === 'object' ? n.p : {};
    // 库外组件（服务端写入时已经拒；这里给命令行和旧文档用，同一条 kit-only）
    if (AdvDoc.isKit(n.t) && !inKit(kit, n.t)) add(n.id, 'kit-only', 'not-in-kit', `${name(n)}不在素材库里，只能用素材库组件`, 'error');
    // 容器属性只能取档位（8c：对齐和间距是容器的属性，只有小／中／大几档，没有像素）
    const C = AdvDoc.CONT[n.t];
    for (const [k, v] of Object.entries(p)) {
      if (C?.props?.[k] && v != null && !C.props[k].includes(String(v))) add(n.id, '8c-3', 'spec', `${name(n)}的${AdvDoc.LBL[k] || k}写成了「${v}」，只能取 ${C.props[k].map(x => AdvDoc.LBL[x] || x).join('／')}`);
      if (typeof v !== 'string') continue;
      for (const b of badBreaks(v)) add(n.id, '8.1-4', 'spec', `${name(n)}里写了断点 ${b}，只许 宽 600／1000／1200、高 500（素材库 tier.js）`);
      if (PX.test(v)) add(n.id, '8c-1', 'spec', `${name(n)}的${AdvDoc.LBL[k] || k}里写死了像素（${v.match(PX)[0]}），版面只按容器排`);
    }
    // 返回、关闭用标准图标，不写字（8.4 第 7 条）
    if (n.t === 'ui.capsule' && !p.icon && /^(返回|关闭)$/.test(String(p.text ?? '').trim())) add(n.id, '8.4-7', 'spec', `${name(n)}：返回、关闭用标准图标，不写字`);
    // 标签栏五个以内（8.2 第 1 条）
    const tabs = n.t === 'TabView' && Array.isArray(n.c) ? n.c.filter(c => c?.t === 'Tab').length : 0;
    if (tabs > 5) add(n.id, '8.2-1', 'spec', `底部标签栏有 ${tabs} 个标签，窄档最多五个`, 'warn', 'narrow');
    // 分段：iPhone 上不超过 5 段（8.6 第 4 条）
    if (n.t === 'ui.segment' && String(p.items ?? '').split(/[,，]/).filter(s => s.trim()).length > 5) add(n.id, '8.6-4', 'spec', `${name(n)}超过 5 段，窄档放不下，改成菜单`, 'warn', 'narrow');
    // 右下角悬浮钮（8.4 第 5 条）：叠放容器靠底放按钮
    if (n.t === 'ZStack' && /^bottom/.test(String(p.align ?? '')) && (n.c || []).some(c => BUTTONS.has(c?.t))) add(n.id, '8.4-5', 'spec', `${name(n)}把按钮悬浮在底部；不做右下角悬浮钮，中、宽档底部不放悬浮控件（8.5-4）`, 'error');
  });

  for (const [pid, pg] of pages(doc)) {
    const title = pg.node.p?.title;
    if (typeof title === 'string' && [...title].length > 15) add(pid, '8.4-3', 'spec', `标题「${title}」有 ${[...title].length} 个字，最多 15 个`);
    const prim = pg.buttons.filter(b => isPrimary(b.n));
    // 同一件事一条：这一页的几个主动作合成一条，圈出全部几块
    if (prim.length > 1) add(prim[0].n.id, '8.4-5', 'spec', `这一页有 ${prim.length} 个主动作（${prim.map(x => name(x.n)).join('、')}），每页最多一个`, 'error', 'all', prim.map(x => x.n.id));
    const topKids = (pg.top?.c || []).filter(c => c && c.t !== 'Spacer');
    for (const b of prim) {
      if (b.parent?.id !== pg.top?.id) add(b.n.id, '8.4-5', 'spec', `主动作${name(b.n)}要放在顶栏尾端最后一个（有竖轴时在竖轴返回之后）`, 'error');
      else if (topKids[topKids.length - 1]?.id !== b.n.id) add(b.n.id, '8.4-5', 'spec', `主动作${name(b.n)}要在顶栏尾端最后一个`);
    }
    // 窄档顶栏除返回外最多三个按钮（含「更多」），放不下进「更多」，不造第二行（8.4 第 4 条）
    if (pg.top) {
      const cnt = topKids.filter(c => BUTTONS.has(c.t) && !BACK(c.p || {})).reduce((s, c) => s + slots(c), 0);
      if (cnt > 3) add(pg.top.id, '8.4-4', 'spec', `顶栏有 ${cnt} 个按钮，窄档除返回外最多三个（含「更多」），其余收进「更多」`, 'warn', 'narrow');
    }
    // 第二行工具条：顶栏下面紧跟一排全是按钮的水平排列（8.4 第 4 条）
    const first = (pg.node.c || []).filter(c => c && c.t !== 'Toolbar' && c.t !== 'Sheet')[0];
    if (pg.top && first && (first.t === 'HStack' || (first.t === 'ScrollView' && first.p?.axis === 'horizontal'))) {
      const kids = (first.c || []).filter(c => c && c.t !== 'Spacer');
      if (kids.length >= 2 && kids.every(c => BUTTONS.has(c.t))) add(first.id, '8.4-4', 'spec', `${name(first)}是顶栏下面的第二行工具条；放不下的按钮收进「更多」`, 'error');
    }
    // 「更多」一页只一个（8.4 第 6 条）
    const more = pg.buttons.filter(b => isMore(b.n.p || {}) || (b.n.t === 'ui.capsule-group' && String(b.n.p?.items ?? '').split(/[,，]/).some(s => s.trim() === 'more')));
    if (more.length > 1) for (const b of more) add(b.n.id, '8.4-6', 'spec', `这一页有 ${more.length} 个「更多」，省略号一页只用一个`);
    // 底部工具栏：中、宽档底部不放悬浮控件，窄档页面动作不放底部（8.5 第 1、4 条）
    if (pg.bottom && (pg.bottom.c || []).some(c => BUTTONS.has(c?.t))) add(pg.bottom.id, '8.5-4', 'spec', '底部工具栏放了按钮：中、宽档底部不放悬浮控件，窄档页面动作也不放底部（8.5-1），挪到顶栏');
  }
  // 面板一次只开一个（8.7 第 6 条）
  const sheets = (doc.root.c || []).filter(c => c?.t === 'Sheet' && String(c.p?.open) !== 'false');
  if (sheets.length > 1) for (const s of sheets) add(s.id, '8.7-6', 'spec', `同时开着 ${sheets.length} 个弹出面板，一次只开一个`);

  // live 段：真界面上的改动
  for (const x of Array.isArray(doc.live) ? doc.live : []) {
    if (!x || typeof x !== 'object') continue;
    if (x.kit != null && !(AdvDoc.isKit(x.kit) && inKit(kit, x.kit))) add(x.id, 'kit-only', 'not-in-kit', `真界面上的改动换成了素材库外的组件 ${x.kit}`, 'error');
    const v = typeof x.value === 'string' ? x.value : '';
    for (const b of badBreaks(v)) add(x.id, '8.1-4', 'spec', `真界面上的改动写了断点 ${b}，只许 宽 600／1000／1200、高 500`);
    if ((x.op === 'move' || x.op === 'swap' || x.op === 'kit') && PX.test(v)) add(x.id, '8c-1', 'spec', `真界面上的改动写死了像素（${v.match(PX)[0]}）`);
  }
  // 同一节点同一句只留一条
  const seen = new Set();
  return out.filter(w => { const k = `${w.nodeId}|${w.rule}|${w.tier}|${w.message}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

// 树 → 页首声明（交给 breakpoint_check 的 check_header 判），和属性里像 CSS 的字串（交给它的断点扫描）
export function headerInputs(doc) {
  const headers = [], css = [];
  for (const [pid, pg] of pages(doc)) {
    if (!pg.top && !pg.node.p?.title) continue;
    const decl = {}, kids = (pg.top?.c || []).filter(c => c && BUTTONS.has(c.t) && !BACK(c.p || {}));
    if (typeof pg.node.p?.title === 'string') decl.title = pg.node.p.title;
    const item = c => ({ id: c.id, icon: c.p?.icon || (c.t === 'ui.capsule-group' ? 'group' : ''), title: c.p?.text || '', ...((c.t === 'ui.capsule' || c.t === 'ui.text-button') && !c.p?.icon ? { kind: 'text' } : {}) });
    const prim = kids.filter(isPrimary), rest = kids.filter(c => !isPrimary(c)), ell = rest.filter(c => isMore(c.p || {}));
    if (prim.length) decl.primary = prim.map(item);
    const view = [];
    for (const c of rest.filter(c => !isMore(c.p || {}))) for (let i = 0; i < slots(c); i++) view.push(item(c));
    if (ell.length > 1) view.push(...ell.map(item));
    if (view.length) decl.view = view;
    if (ell.length === 1) decl.more = [{ id: ell[0].id, icon: 'more', title: '更多' }];
    headers.push({ page: pid, node: pg.top?.id ?? pid, decl });
  }
  walk(doc, n => {
    for (const v of Object.values(n.p && typeof n.p === 'object' ? n.p : {})) if (typeof v === 'string' && CSSISH.test(v)) css.push({ nodeId: n.id, text: v });
  });
  for (const x of Array.isArray(doc?.live) ? doc.live : []) if (typeof x?.value === 'string' && CSSISH.test(x.value)) css.push({ nodeId: x.id, text: x.value });
  return { headers, css };
}

// ---------- 给人看的整理：同一件事一条、末尾带条款、能说怎么改的说一句 ----------
// 结构类、渲染类、命令返回、页面画的，都过这一道（幂等），所以「页面与命令是同一份」。
const FIX = {
  truncate: '把字缩短，或者让这一块变宽、允许折行',
  overlap: '把互相压住的两块拉开一点，放不下的收进「更多」',
  overflow: '让它回到容器里：缩短内容，或者放进可以滚动的容器',
  hit: '把能点的范围放大到至少 44×44',
  contrast: '换成对比更足的颜色，或者去掉压在它上面的东西',
};
const FIX_RULE = { '8.4-5': '只留一个主动作，其余改成普通按钮；主动作放顶栏最后一个', '8.4-4': '多出来的按钮收进「更多」', '8.4-3': '把标题缩短到 15 个字以内', '8.4-7': '换成标准的返回、关闭图标' };
const RULE_TEXT = r => (r === 'kit-only' ? '规范：只用素材库组件' : `规范 ${r}`);
export function tidy(warnings) {
  const by = new Map(), out = [];
  for (const w of warnings ?? []) {
    if (!w || typeof w !== 'object') continue;
    let msg = String(w.message ?? '').replace(/（规范[^）]*）\s*$/, '').replace(/[。.]\s*$/, '');
    const fix = FIX_RULE[w.rule] ?? FIX[w.kind];
    if (w.rule !== 'check') {
      if (fix && !msg.includes(fix)) msg += `。${fix}`;
      msg += `（${RULE_TEXT(w.rule)}）`;
    }
    const k = `${w.rule}|${w.kind}|${w.tier}|${msg}`;
    const ids = [...(Array.isArray(w.nodeIds) ? w.nodeIds : []), ...(w.nodeId != null ? [w.nodeId] : [])];
    const hit = by.get(k);
    if (hit) { hit.ids.push(...ids); if (w.severity === 'error') hit.w.severity = 'error'; continue; }
    const e = { w: { ...w, message: msg }, ids: [...ids] };
    by.set(k, e); out.push(e);
  }
  return out.map(({ w, ids }) => {
    const u = [...new Set(ids)];
    const { nodeIds, ...rest } = w;
    return u.length > 1 ? { ...rest, nodeId: u[0], nodeIds: u } : rest;
  });
}

// ---------- 渲染类 ----------
// 去哪找：config.collab.advCheck.{python, page, kitTools} → 环境变量 ADVCHECK_PYTHON／ADVCHECK_PAGE／ADVCHECK_KIT_TOOLS → 默认值。
// page 是构建好的 Developer 首页（单文件，里面带原型设计器）：容器里是 /app/web/index.html，开发机是 frontend/serve/index.html。
// python 要装了 playwright（带 WebKit）和 Pillow，与 tools/visual-check 同一套环境。
export function settings(config) {
  const c = config?.collab?.advCheck ?? {};
  const env = process.env;
  const cand = [c.page, env.ADVCHECK_PAGE, join(REPO, 'frontend', 'serve', 'index.html'), join(REPO, 'web', 'index.html')].filter(Boolean);
  const page = cand.find(p => { try { return existsSync(p) && readFileSync(p, 'utf8').includes('window.DZ'); } catch { return false; } }) ?? cand[0];
  const kitHome = env.KIT_HOME || '~/DigitaqAgent/digitaq-kit';
  return { python: c.python || env.ADVCHECK_PYTHON || 'python3', page, kitTools: c.kitTools || env.ADVCHECK_KIT_TOOLS || join(kitHome, 'tools') };
}

function runPython(python, input, timeoutMs) {
  return new Promise((resolve, reject) => {
    const p = spawn(python, [RENDER_PY], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { p.kill('SIGKILL'); reject(new Error(`显示检查超过 ${timeoutMs / 1000} 秒没跑完`)); }, timeoutMs);
    p.stdout.on('data', d => { out += d; });
    p.stderr.on('data', d => { err += d; if (err.length > 20000) err = err.slice(-20000); });
    p.on('error', e => { clearTimeout(timer); reject(e.code === 'ENOENT' ? new Error(`这台机器没有显示检查环境（找不到 ${python}；要装了 playwright WebKit 的 python，见 ADVCHECK_PYTHON）`) : e); });
    p.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`显示检查进程退出 ${code}：${err.trim().split('\n').slice(-3).join(' ').slice(0, 400)}`));
      try { resolve(JSON.parse(out)); } catch { reject(new Error(`显示检查输出读不了：${out.slice(0, 200)}`)); }
    });
    p.stdin.end(JSON.stringify(input));
  });
}

export function createAdvCheck({ config } = {}) {
  return {
    engine: 'advcheck-1',
    structural(doc, { kit } = {}) { return tidy(structural(doc, { kit })); },
    async render(doc, { kit, tiers = TIERS, themes = THEMES, shots = false, outDir } = {}) {
      const s = settings(config);
      const { headers, css } = headerInputs(doc);
      const names = {};
      walk(doc, n => { if (typeof n.id === 'string') names[n.id] = AdvDoc.nname(n, kit); });
      const input = { doc, names, tiers: tiers.filter(t => TIERS.includes(t)), themes: themes.filter(t => THEMES.includes(t)), shots: !!shots, outDir, page: s.page, headers, css, kitTools: s.kitTools };
      let r;
      // 环境缺（没有 python／浏览器／构建好的页面）或跑挂了：给调用方一个带原因的 503，服务端把它记成一条「显示检查没跑成」
      try { r = await runPython(s.python, input, RENDER_TIMEOUT_MS); } catch (e) { throw new AppError(503, 'advcheck_unavailable', String(e?.message ?? e).slice(0, 500)); }
      // 结构类已经报过的（同一节点、同一条款）这里不再重复；B 把两份拼起来
      const st = structural(doc, { kit }), seen = new Set(st.map(w => `${w.nodeId}|${w.rule}`)), hasPrimary = st.some(w => w.rule === '8.4-5' && w.nodeIds);
      // 「页首：主动作 2 个」说的就是结构类那条「这一页有 2 个主动作」：合并，不再列第二遍
      const warnings = tidy((r.warnings ?? []).filter(w => (w.kind !== 'spec' || !seen.has(`${w.nodeId}|${w.rule}`)) && !(hasPrimary && w.rule === '8.4-5' && /^页首：主动作/.test(w.message))));
      return { warnings, shots: r.shots ?? [], seconds: r.seconds, engines: r.engines };
    },
  };
}
