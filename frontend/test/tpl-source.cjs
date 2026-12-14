// 读模板源码并把 /*{{PAGE:…}}*/ 换回 pages/ 下的内容（同 pages_inline.py，产物逐字节不变）
const fs = require('fs'), path = require('path');
module.exports = function templateSource() {
  let html = fs.readFileSync(path.join(__dirname, '../nweb.tpl.html'), 'utf8');
  const rd = f => fs.readFileSync(path.join(__dirname, '../pages', f), 'utf8');
  const cut = s => s.endsWith('\n') ? s.slice(0, -1) : s;
  const rep = (m, v) => { html = html.replace(m, () => v); };
  let js = cut(rd('board-home.js'));
  const leg = rd('board-legacy.js'), lre = /\/\*@@seg:(\w+)\*\/\n([\s\S]*?)(?=\/\*@@seg:|$)/g; let lm;
  while ((lm = lre.exec(leg))) { if (lm[1] === 'tail') js += '\n' + cut(lm[2]); else js = js.replace('/*{{LEGACY:' + lm[1] + '}}*/', () => cut(lm[2])); }
  rep('/*{{PAGE:board-home.js}}*/', js);
  let css = rd('board-home.css'); const lcs = rd('board-legacy.css'); let cm; const cre = /\/\*@@seg:(\w+)\*\/\n([\s\S]*?)(?=\/\*@@seg:|$)/g;
  while ((cm = cre.exec(lcs))) css = css.replace('/*{{LEGACY:' + cm[1] + '}}*/', () => cut(cm[2]));
  const re = /\/\*@@seg:(\w+)\*\/\n([\s\S]*?)(?=\/\*@@seg:|$)/g; let m;
  while ((m = re.exec(css))) rep('/*{{PAGE:board-home.css#' + m[1] + '}}*/', cut(m[2]));
  // 工单窗口、看图、版本页（RL）：/*{{TW:文件#段}}*/ 换回 pages/ticket-*.js|css 的同名段
  const tw = {};
  for (const f of ['ticket-window.js', 'ticket-viewer.js', 'ticket-window.css', 'ticket-viewer.css', 'release-page.js', 'release-page.css', 'feed-digest.js', 'feed-digest.css', 'rules-page.js', 'rules-page.css', 'brief.js', 'brief.css', 'pulse.js', 'pulse.css', 'quota.js', 'quota.css']) {
    if (!fs.existsSync(path.join(__dirname, '../pages', f))) continue;
    const r = /\/\*@@seg:(\w+)\*\/\n([\s\S]*?)(?=\/\*@@seg:|$)/g; let x; const s = rd(f);
    while ((x = r.exec(s))) tw[f + '#' + x[1]] = cut(x[2]);
  }
  html = html.replace(/\/\*\{\{(?:TW|RL|FD|RU|BPQ):([\w.\-]+#\w+)\}\}\*\//g, (_, k) => tw[k]);
  // 素材库页：/*{{KP:文件#段}}*/ 换回 pages/kit-page.js|css 的同名段
  const kp = {};
  for (const f of ['kit-page.js', 'kit-page.css']) {
    if (!fs.existsSync(path.join(__dirname, '../pages', f))) continue;
    const r = /\/\*@@seg:(\w+)\*\/\n([\s\S]*?)(?=\/\*@@seg:|$)/g; let x; const s = rd(f);
    while ((x = r.exec(s))) kp[f + '#' + x[1]] = cut(x[2]);
  }
  html = html.replace(/\/\*\{\{KP:([\w.\-]+#\w+)\}\}\*\//g, (_, k) => kp[k]);
  // 对话页（T-408 t_27e0edb0）：/*{{CHAT:文件#段}}*/ 换回 pages/chat.js|css 的同名段
  const chat = {};
  for (const f of ['chat.js', 'chat.css']) {
    if (!fs.existsSync(path.join(__dirname, '../pages', f))) continue;
    const r = /\/\*@@seg:(\w+)\*\/\n([\s\S]*?)(?=\/\*@@seg:|$)/g; let x; const s = rd(f);
    while ((x = r.exec(s))) chat[f + '#' + x[1]] = cut(x[2]);
  }
  html = html.replace(/\/\*\{\{CHAT:([\w.\-]+#\w+)\}\}\*\//g, (_, k) => chat[k]);
  // 弹层组（T-408 t_8618439f）：/*{{POP:文件#段}}*/ 换回 pages/popups.js|css 的同名段
  const pop = {};
  for (const f of ['popups.js', 'popups.css']) {
    if (!fs.existsSync(path.join(__dirname, '../pages', f))) continue;
    const r = /\/\*@@seg:(\w+)\*\/\n([\s\S]*?)(?=\/\*@@seg:|$)/g; let x; const s = rd(f);
    while ((x = r.exec(s))) pop[f + '#' + x[1]] = cut(x[2]);
  }
  html = html.replace(/\/\*\{\{POP:([\w.\-]+#\w+)\}\}\*\//g, (_, k) => pop[k]);
  // Markdown 正文（T-529）：素材库 web/md-view.js 正本，构建时按 KIT_PIN_MD 取到 .kit/web/，这里同样换回（取过才换）
  const mdv = path.join(__dirname, '../.kit/web/md-view.js');
  if (fs.existsSync(mdv)) html = html.replace('/*{{KIT:md-view.js}}*/', () => fs.readFileSync(mdv, 'utf8').replace(/\n$/, ''));
  return html;
};
