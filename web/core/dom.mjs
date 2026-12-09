export function el(tag, attrs = {}, ...children) {
  const node = tag === 'svg' || tag === 'path'
    ? document.createElementNS('http://www.w3.org/2000/svg', tag)
    : document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value == null || value === false) continue;
    if (key === 'class') node.setAttribute('class', value);
    else if (key === 'text') node.textContent = value;
    else if (key === 'html') node.innerHTML = value;
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key === 'style' && typeof value === 'object') Object.assign(node.style, value);
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (/^aria[A-Z]/.test(key)) node.setAttribute('aria-' + key.slice(4).toLowerCase(), value);
    else if (key === 'disabled') node.disabled = Boolean(value);
    else if (key === 'checked') node.checked = Boolean(value);
    else if (key === 'selected') node.selected = Boolean(value);
    else if (key === 'value') node.value = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return node;
}

export function clear(node) {
  while (node?.firstChild) node.removeChild(node.firstChild);
  return node;
}

export function button(label, attrs = {}, ...children) {
  return el('button', { type: 'button', ...attrs }, label, ...children);
}

export function icon(name, label = '') {
  const paths = {
    board: 'M4 4h6v7H4zM14 4h6v7h-6zM4 15h6v5H4zM14 15h6v5h-6z',
    chat: 'M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v7a2.5 2.5 0 0 1-2.5 2.5H11l-4.5 4v-4.1a2.5 2.5 0 0 1-2.5-2.5z',
    inbox: 'M4 5h16v14H4zM4 13h4l2 3h4l2-3h4',
    settings: 'M12 8.5A3.5 3.5 0 1 0 12 15.5A3.5 3.5 0 0 0 12 8.5z M19.4 13.5a7.8 7.8 0 0 0 0-3l2-1.5-2-3.4-2.3 1a8.3 8.3 0 0 0-2.6-1.5L14.2 2h-4.4L9.4 5.1a8.3 8.3 0 0 0-2.6 1.5l-2.3-1-2 3.4 2 1.5a7.8 7.8 0 0 0 0 3l-2 1.5 2 3.4 2.3-1a8.3 8.3 0 0 0 2.6 1.5l.4 3.1h4.4l.4-3.1a8.3 8.3 0 0 0 2.6-1.5l2.3 1 2-3.4z',
    search: 'm19 19-4.5-4.5M10.8 17A6.2 6.2 0 1 0 10.8 4.6 6.2 6.2 0 0 0 10.8 17z',
    arrow: 'M5 12h14m-6-6 6 6-6 6',
    chevron: 'm9 5 7 7-7 7',
    back: 'm15 5-7 7 7 7M8 12h11',
    close: 'm6 6 12 12M18 6 6 18',
    plus: 'M12 5v14M5 12h14',
    check: 'm5 12 4 4L19 6',
    mic: 'M12 4a2.5 2.5 0 0 0-2.5 2.5v5a2.5 2.5 0 0 0 5 0v-5A2.5 2.5 0 0 0 12 4zM6.5 11.5a5.5 5.5 0 0 0 11 0M12 17v3M9 20h6',
    paperclip: 'm20 11-8.3 8.3a5 5 0 1 1-7-7L13 4a3.5 3.5 0 0 1 5 5l-8.3 8.3a2 2 0 0 1-2.8-2.8L14 7.4',
    send: 'm3 4 18 8-18 8 3-8zM3 12h10',
    more: 'M5 12h.01M12 12h.01M19 12h.01',
    bell: 'M6 10a6 6 0 1 1 12 0c0 7 3 7 3 8H3c0-1 3-1 3-8M10 21h4',
    sun: 'M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0z',
    moon: 'M20 15.2A8 8 0 0 1 8.8 4 8 8 0 1 0 20 15.2z',
    play: 'm8 5 11 7-11 7z',
    pause: 'M8 5v14M16 5v14',
    folder: 'M3 6h6l2 2h10v10H3z',
    link: 'M10 13a5 5 0 0 0 7.5.5l2-2a5 5 0 0 0-7-7l-1.2 1.2M14 11a5 5 0 0 0-7.5-.5l-2 2a5 5 0 0 0 7 7l1.2-1.2',
    lanes: 'M5 5h14M5 12h14M5 19h14M8 3v4M16 10v4M11 17v4',
    spark: 'm12 3 1.8 6.2L20 11l-6.2 1.8L12 19l-1.8-6.2L4 11l6.2-1.8z',
    info: 'M12 8.3v.1M12 11v5M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
    lock: 'M6 10V7a6 6 0 0 1 12 0v3M5 10h14v10H5z',
  };
  const svg = el('svg', {
    class: 'icon', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    'stroke-width': '1.8', 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  });
  if (paths[name]) svg.append(el('path', { d: paths[name] }));
  if (label) svg.setAttribute('aria-label', label);
  return svg;
}

export function formatRelative(isoOrMs, t) {
  const time = typeof isoOrMs === 'number' ? isoOrMs : Date.parse(isoOrMs || '');
  if (!Number.isFinite(time)) return '';
  const delta = Math.max(0, Date.now() - time);
  const min = Math.floor(delta / 60000);
  if (min < 1) return t('justNow');
  if (min < 60) return t('agoMinutes', { n: min });
  const hours = Math.floor(min / 60);
  if (hours < 24) return t('agoHours', { n: hours });
  return t('agoDays', { n: Math.floor(hours / 24) });
}

export function formatNumberId(value) {
  return String(value || '').toUpperCase().replace(/\s+/g, '');
}

