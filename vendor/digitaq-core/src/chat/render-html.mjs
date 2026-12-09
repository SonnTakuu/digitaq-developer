// 服务端的 Markdown → 安全 HTML（第四批：RSS 的条目正文），以及纯文字摘要（分享页的 og:description）。
//
// 0.26.2 的 RSS 用 goldmark（GFM）渲染，HTML 原样输出（goldmark 默认不放行原始 HTML，会写成 <!-- raw HTML omitted -->）。
// NWeb 用 markdown-it（已有的依赖；和 store/payload.mjs 同一个库，但不是同一个实例），规则：
//   - html: false：正文里的原始 HTML 一律转义成文字（不是白名单过滤——根本不放行）；
//   - 链接 / 图片地址白名单：http、https、mailto，以及站内路径（/ 开头，不能 // 开头）；站内路径补成绝对地址（RSS 阅读器里相对地址没意义）。
//     其余（javascript:、data:、vbscript:、file:、协议相对的 //…）一律不生成链接 / 图片，原样当文字；
//   - 链接加 rel="nofollow noopener noreferrer"；
//   - breaks: true（单个换行就换行，同 Memos 前端的 remark-breaks）、GFM 表格和删除线（markdown-it 默认就有）、linkify（裸网址变链接）；
//   - #标签 照原文显示（不生成链接）；任务列表 [ ] / [x] 照原文显示（不生成 <input>）。
// 输出只会含 markdown-it 自己生成的那些标签（p br strong em s code pre blockquote ul ol li h1–h6 hr table thead tbody tr th td a img），
// 文字和属性值都经过它的转义；单测用含 <script>、onerror=、javascript: 的语料验证。

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// origin：站点的绝对地址（NWEB_PUBLIC_ORIGIN），用来补全站内路径。
export function renderSafeHtml(content, { origin }) {
  let text = escapeHtml(content);
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/`([^`]+)`/g, '<code>$1</code>');
  text = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, href) => {
    const safe = /^(?:https?:|mailto:|\/(?!\/))/.test(href) ? href : '#';
    return `<a href="${escapeHtml(safe)}" rel="nofollow noopener noreferrer">${label}</a>`;
  });
  return text.split(/\r?\n/).map((line) => `<p>${line || '<br>'}</p>`).join('');
}

// 纯文字（去掉 Markdown 记号；代码块、图片 alt 保留文字）。max：最多多少个码点（超了截断加 …）。
// 动态和聊天共用（分享页描述、聊天列表 lastMessage / 引用摘要、推送正文）：标题井号、列表符号、强调、代码围栏、链接（只留文字）、
// 表格（单元格用空格隔开）等记号都去掉。只解析开头一段（max 的 16 倍，至少 2000 字符），长消息不会因为摘要而整篇解析。
export function plainText(content, { max = 200 } = {}) {
  const src = String(content ?? '');
  const head = src.length > Math.max(max * 16, 2000) ? src.slice(0, Math.max(max * 16, 2000)).replace(/[\ud800-\udbff]$/, '') : src;
  const text = head.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[`*_>#~-]/g, ' ').replace(/\s+/g, ' ').trim();
  const cp = [...text];
  return cp.length > max ? `${cp.slice(0, max - 1).join('')}…` : text;
}

// 条目标题（0.26.2 rss.go generateItemTitle）：正文第一行，去掉行首的 # 标题记号，去首尾空白；超过 100 时在 100 之前最后一个空格处截断、
// 补「...」（没有空格就硬截）；空的就是「Memo」。0.26.2 按字节数截（可能截断半个汉字），NWeb 按码点数。
export function itemTitle(content) {
  let title = String(content ?? '').split('\n')[0].trim().replace(/^#{1,6}\s*/, '').trim();
  const cp = [...title];
  if (cp.length > 100) {
    let cut = -1;
    for (let i = 99; i > 0; i--) if (cp[i] === ' ') { cut = i; break; }
    title = cut > 0 ? `${cp.slice(0, cut).join('')}...` : `${cp.slice(0, 100).join('')}...`;
  }
  return title || 'Memo';
}

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeXml = (s) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f￾￿]/g, '').replace(/[&<>"']/g, (c) => ESC[c]);
