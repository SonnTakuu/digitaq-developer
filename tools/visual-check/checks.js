/* visual-check: in-page layout audit. Evaluated by visual_check.py as `(opts) => {...}`.
   Generic rules only: visibility, rectangles, roles. No knowledge of any app's class names;
   app-specific exceptions come in through opts (selectors from the config file).

   Returns {issues:[{kind, severity, msg, rects:[[x,y,w,h]...], a, b}], stats:{...}} */
(opts) => {
  const O = Object.assign({
    minOverlap: 3,          // px: both sides of the intersection must exceed this
    minTap: 44,             // px: interactive elements smaller than this in either dimension -> warning
    badgeMax: 22,           // px: an element this small (both dims) overlapping a control is treated as a badge
    ignore: [],             // [{selector, kinds?:[...]}]  (kinds: overlap clip offscreen forbid tap hidden veil) element (or anything inside it) is skipped for these kinds
    ignorePairs: [],        // [{a, b}]  overlaps between a match of a and a match of b are allowed
    overlays: [],           // extra selectors that act like dialogs (content outside them is "behind")
    tapIgnore: [],          // selectors exempt from the tap-size warning
    forbid: [],             // [{x,y,w,h,name, allow:[selectors]}] regions where controls/text must not appear
    sameFont: [],           // [{card, skip, why}] a card (selector) whose body text must be one font size; `skip` = comma list of selectors (title, id, capsules, time...) left out
    textTags: null
  }, opts || {});
  const VW = window.innerWidth, VH = window.innerHeight;
  const issues = [];
  const R = (r) => [Math.round(r.left), Math.round(r.top), Math.round(r.right - r.left), Math.round(r.bottom - r.top)];
  const inter = (a, b) => { const l = Math.max(a.left, b.left), t = Math.max(a.top, b.top), r = Math.min(a.right, b.right), bt = Math.min(a.bottom, b.bottom); return (r > l && bt > t) ? { left: l, top: t, right: r, bottom: bt } : null; };
  const rectOf = (r) => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
  const area = (r) => r ? Math.max(0, r.right - r.left) * Math.max(0, r.bottom - r.top) : 0;
  const matches = (el, sel) => { try { return !!(el.closest && el.closest(sel)); } catch (e) { return false; } };
  const ignored = (el, kind) => O.ignore.some(g => (!g.kinds || g.kinds.indexOf(kind) >= 0) && matches(el, g.selector));
  const describe = (el) => {
    let s = el.tagName.toLowerCase();
    if (el.id) s += '#' + el.id;
    const c = (typeof el.className === 'string' ? el.className : '').trim().split(/\s+/).filter(Boolean).slice(0, 3);
    if (c.length) s += '.' + c.join('.');
    const lab = (el.getAttribute('aria-label') || el.innerText || el.value || el.placeholder || '').replace(/\s+/g, ' ').trim().slice(0, 28);
    return lab ? s + ' "' + lab + '"' : s;
  };

  /* ---------- visibility ---------- */
  const cs = new Map();
  const style = (el) => { let s = cs.get(el); if (!s) { s = getComputedStyle(el); cs.set(el, s); } return s; };
  function hiddenChain(el) {
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      const s = style(e);
      if (s.display === 'none' || s.visibility === 'hidden' || s.visibility === 'collapse' || parseFloat(s.opacity) < 0.05) return true;
      if (e.hasAttribute('hidden') || e.inert) return true;
    }
    return false;
  }
  // rectangle after clipping by every ancestor that clips (overflow != visible, or clip-path inset) ; null if fully clipped
  function clipped(el, r0) {
    let r = rectOf(r0 || el.getBoundingClientRect());
    for (let e = el.parentElement; e && e !== document.documentElement; e = e.parentElement) {
      const s = style(e);
      if (s.position === 'fixed') { /* fixed: ancestors above still clip only if they establish containing block; ignore */ }
      if (s.overflowX !== 'visible' || s.overflowY !== 'visible' || s.contain.indexOf('paint') >= 0) {
        const er = e.getBoundingClientRect();
        const cr = { left: s.overflowX === 'visible' ? -1e9 : er.left, right: s.overflowX === 'visible' ? 1e9 : er.right, top: s.overflowY === 'visible' ? -1e9 : er.top, bottom: s.overflowY === 'visible' ? 1e9 : er.bottom };
        r = inter(r, cr); if (!r) return null;
      }
    }
    return r;
  }
  function visuallyHidden(el, r) {
    if (r.width <= 2 || r.height <= 2) return true;
    const s = style(el);
    if (s.clip && s.clip !== 'auto' && /rect\(0/.test(s.clip)) return true;
    return false;
  }
  const VP = { left: 0, top: 0, right: VW, bottom: VH };
  // "painted" = would visibly cover what is under it
  function painted(e) {
    const s = style(e);
    if (hiddenChain(e)) return false;
    if (e.tagName === 'IMG' || e.tagName === 'VIDEO' || e.tagName === 'CANVAS' || e.tagName === 'svg' || e.tagName === 'IFRAME') return true;
    if (s.backdropFilter && s.backdropFilter !== 'none') return true;
    if (s.webkitBackdropFilter && s.webkitBackdropFilter !== 'none') return true;
    if (s.backgroundImage && s.backgroundImage !== 'none') return true;
    const m = /rgba?\(([^)]+)\)/.exec(s.backgroundColor || '');
    if (m) { const p = m[1].split(',').map(parseFloat); if (p.length < 4 || p[3] > 0.08) return true; }
    for (const n of e.childNodes) if (n.nodeType === 3 && n.textContent.trim()) return true;
    return false;
  }
  // hit test with pointer-events forced on, so the stack reflects paint order
  const force = document.createElement('style');
  force.textContent = '*,*::before,*::after{pointer-events:auto!important}';
  document.head.appendChild(force);
  function coveredBy(el, x, y) {
    if (x < 0 || y < 0 || x >= VW || y >= VH) return 'offscreen';
    const st = document.elementsFromPoint(x, y);
    for (const t of st) {
      if (t === el || el.contains(t)) return null;        // reached the element itself
      if (t.contains(el)) continue;                        // an ancestor drawn under/around it
      if (painted(t)) return t;
    }
    return 'absent';
  }
  // visible if at least one of a 3x3 grid of sample points reaches the element
  function visibleFraction(el, r) {
    const xs = [r.left + 2, (r.left + r.right) / 2, r.right - 2], ys = [r.top + 2, (r.top + r.bottom) / 2, r.bottom - 2];
    let n = 0, cov = null;
    for (const x of xs) for (const y of ys) { const c = coveredBy(el, x, y); if (!c) n++; else if (c !== 'offscreen' && c !== 'absent') cov = c; }
    return { n, cov };
  }

  /* ---------- collect ---------- */
  const IA = 'button,a[href],input:not([type=hidden]),textarea,select,summary,[role=button],[role=tab],[role=link],[role=menuitem],[role=menuitemradio],[role=menuitemcheckbox],[role=switch],[role=checkbox],[role=radio],[role=option],[contenteditable=true],[tabindex]:not([tabindex="-1"])';
  const all = [], behind = [];
  // a see-through layer: backdrop-filter (an edge effect, or a glass bar) or a translucent fill, not inside a dialog/menu
  const veilLayer = (e) => {
    if (e.closest('dialog[open],[role=dialog],[role=alertdialog],[aria-modal=true],[role=menu],[role=listbox],[popover]')) return false;
    for (let k = 0, x = e; x && k < 3; k++, x = x.parentElement) {
      const t = style(x);
      if ((t.backdropFilter && t.backdropFilter !== 'none') || (t.webkitBackdropFilter && t.webkitBackdropFilter !== 'none')) return true;
      const m = /rgba\(([^)]+)\)/.exec(t.backgroundColor || ''); if (m && parseFloat(m[1].split(',')[3]) < 0.9) return true;
    }
    return false;
  };
  const seen = new Set();
  function add(el, kind, rect) {
    if (hiddenChain(el)) return;
    const r0 = rect || el.getBoundingClientRect();
    if (visuallyHidden(el, r0)) return;
    const c = clipped(el, r0);
    if (!c) return;
    const cv = inter(c, VP);
    if (!cv || (cv.right - cv.left) < 2 || (cv.bottom - cv.top) < 2) return;
    const vf = visibleFraction(el, cv);
    if (vf.n === 0) {                                       // fully behind something painted (sheet scrim, menu, ...)
      // behind a see-through veil (a backdrop-filter layer without content of its own, e.g. a scroll edge effect):
      // kept aside, so the pixel check can tell whether that veil really hides the text
      if (vf.cov && veilLayer(vf.cov) && (kind === 'text' || (el.innerText || '').trim())) behind.push({ el, kind, r: rectOf(r0), c, cv, vis: 0, cov: vf.cov });
      return;
    }
    all.push({ el, kind, r: rectOf(r0), c, cv, vis: vf.n, cov: vf.cov });
  }
  for (const el of document.querySelectorAll(IA)) {
    // nested interactives: keep the outermost control only when the inner is the whole thing
    if (seen.has(el)) continue; seen.add(el);
    add(el, 'control');
  }
  // text blocks: elements with their own non-empty text node; rect = union of the text's line boxes
  const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, { acceptNode: n => n.textContent.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT });
  const textEls = new Map();
  for (let n = tw.nextNode(); n; n = tw.nextNode()) {
    const p = n.parentElement; if (!p || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|OPTION)$/.test(p.tagName)) continue;
    const rg = document.createRange(); rg.selectNodeContents(n);
    const rs = [...rg.getClientRects()].filter(r => r.width > 0 && r.height > 0);
    if (!rs.length) continue;
    let u = textEls.get(p);
    for (const r of rs) { if (!u) u = rectOf(r); else u = { left: Math.min(u.left, r.left), top: Math.min(u.top, r.top), right: Math.max(u.right, r.right), bottom: Math.max(u.bottom, r.bottom) }; }
    textEls.set(p, u);
  }
  for (const [el, u] of textEls) {
    if (el.closest(IA)) continue;                           // text inside a control is part of the control
    add(el, 'text', u);
  }

  /* ---------- 1. overlaps ---------- */
  const isOverlay = (el) => !!el.closest('dialog[open],[role=dialog],[role=alertdialog],[aria-modal=true],[role=menu],[role=listbox],[popover]' + (O.overlays.length ? ',' + O.overlays.join(',') : ''));
  const overlayRoot = (el) => el.closest('dialog[open],[role=dialog],[role=alertdialog],[aria-modal=true],[role=menu],[role=listbox],[popover]' + (O.overlays.length ? ',' + O.overlays.join(',') : ''));
  // nearest ancestor that actually scrolls (or the page)
  function scroller(el) {
    for (let e = el.parentElement; e && e !== document.body && e !== document.documentElement; e = e.parentElement) {
      const t = style(e);
      if ((/(auto|scroll)/.test(t.overflowY) && e.scrollHeight > e.clientHeight + 1) || (/(auto|scroll)/.test(t.overflowX) && e.scrollWidth > e.clientWidth + 1)) return e;
    }
    return document.scrollingElement;
  }
  // C is content in a scroller; F floats over it (not inside that scroller). True if scrolling can bring C out from under F.
  function canScrollOut(C, F) {
    const sc = scroller(C.el);
    if (!sc || sc.contains(F.el)) return false;
    // which edge of the scroller's visible area the floating thing sits at decides the scroll direction
    const sr = sc === document.scrollingElement ? VP : inter(rectOf(sc.getBoundingClientRect()), VP) || VP;
    const c = C.cv, f = F.cv, cy = (sr.top + sr.bottom) / 2, fy = (f.top + f.bottom) / 2, cx = (sr.left + sr.right) / 2, fx = (f.left + f.right) / 2;
    const maxY = sc.scrollHeight - sc.clientHeight, maxX = sc.scrollWidth - sc.clientWidth;
    const vert = Math.min(c.bottom, f.bottom) - Math.max(c.top, f.top) <= Math.min(c.right, f.right) - Math.max(c.left, f.left) || maxX <= 1;
    if (vert) return fy > cy ? sc.scrollTop < maxY - 1 : sc.scrollTop > 1;
    return fx > cx ? sc.scrollLeft < maxX - 1 : sc.scrollLeft > 1;
  }
  const fixedish = (el) => { for (let e = el; e && e !== document.body; e = e.parentElement) { const p = style(e).position; if (p === 'fixed' || p === 'sticky') return true; } return false; };
  const small = (x) => (x.cv.right - x.cv.left) <= O.badgeMax && (x.cv.bottom - x.cv.top) <= O.badgeMax;
  const veil = []; let veilN = 0;
  for (const e of document.querySelectorAll('[data-vc-veil]')) e.removeAttribute('data-vc-veil');
  const pairIgnored = (a, b) => O.ignorePairs.some(p => (matches(a, p.a) && matches(b, p.b)) || (matches(a, p.b) && matches(b, p.a)));
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const A = all[i], B = all[j];
    if (A.el.contains(B.el) || B.el.contains(A.el)) continue;
    const x = inter(A.cv, B.cv); if (!x) continue;
    if ((x.right - x.left) < O.minOverlap || (x.bottom - x.top) < O.minOverlap) continue;
    if (ignored(A.el, 'overlap') || ignored(B.el, 'overlap') || pairIgnored(A.el, B.el)) continue;
    const ra = overlayRoot(A.el), rb = overlayRoot(B.el);
    if (ra !== rb && (ra && !ra.contains(B.el) || rb && !rb.contains(A.el))) continue;   // a dialog/menu sits over the page
    if (small(A) || small(B)) {                     // badges / dots on a control
      const S = small(A) ? A : B; if ((S.el.innerText || '').trim().length <= 3) continue;
    }
    // a floating bar over scrolling content: fine while the content can still be scrolled out from under it,
    // provided the content is veiled where it passes the bar (scroll edge effect). Whether the glyphs are still
    // legible there is decided from pixels by visual_check.py (text rendered vs. hidden); here we only list candidates.
    const sA = canScrollOut(A, B), sB = !sA && canScrollOut(B, A);
    if (sA || sB) {
      const C = sA ? A : B, F = sA ? B : A;
      if (!ignored(C.el, 'veil') && !ignored(F.el, 'veil') && (C.el.innerText || C.el.value || '').trim()) {
        // the band the bar occupies, across the content, widened by the bar's height on each side
        const pad = F.cv.bottom - F.cv.top;
        const band = inter(C.cv, { left: F.cv.left - pad, right: F.cv.right + pad, top: F.cv.top, bottom: F.cv.bottom });
        if (band && (band.right - band.left) >= O.minOverlap && (band.bottom - band.top) >= O.minOverlap) {
          let id = C.el.getAttribute('data-vc-veil');
          if (!id) { id = String(veilN++); C.el.setAttribute('data-vc-veil', id); }
          veil.push({ id, region: R(band), a: describe(C.el), b: describe(F.el), rects: [R(C.cv), R(F.cv)] });
        }
      }
      continue;
    }
    // the overlap is only real if, inside the intersection, both elements are actually seen
    // (if one fully covers the other there, the covered one is visible elsewhere -> still a collision)
    const kind = A.kind === 'control' && B.kind === 'control' ? 'overlap-controls' : (A.kind === 'text' && B.kind === 'text' ? 'overlap-text' : 'overlap-control-text');
    issues.push({ kind, severity: 'error', msg: describe(A.el) + '  x  ' + describe(B.el) + '  (' + Math.round(x.right - x.left) + 'x' + Math.round(x.bottom - x.top) + 'px)', rects: [R(A.cv), R(B.cv)], focus: R(x) });
  }

  // text entirely under a veil layer, in the band of a control that floats over its scroller
  for (const C of behind) {
    if (ignored(C.el, 'veil') || !(C.el.innerText || '').trim()) continue;
    const sc = scroller(C.el);
    for (const F of all) {
      if (F.kind !== 'control' || (sc && sc.contains(F.el)) || F.el.contains(C.el) || C.el.contains(F.el) || overlayRoot(F.el) || ignored(F.el, 'veil')) continue;
      const pad = F.cv.bottom - F.cv.top;
      const band = inter(C.cv, { left: F.cv.left - pad, right: F.cv.right + pad, top: F.cv.top, bottom: F.cv.bottom });
      if (!band || (band.right - band.left) < O.minOverlap || (band.bottom - band.top) < O.minOverlap) continue;
      let id = C.el.getAttribute('data-vc-veil');
      if (!id) { id = String(veilN++); C.el.setAttribute('data-vc-veil', id); }
      veil.push({ id, region: R(band), a: describe(C.el), b: describe(F.el), rects: [R(C.cv), R(F.cv)] });
    }
  }

  /* ---------- 2. clipped / overflowing text ---------- */
  for (const [el, u] of textEls) {
    if (hiddenChain(el) || ignored(el, 'clip')) continue;
    const s = style(el);
    const vis = all.find(a => a.el === el) || (el.closest(IA) && all.find(a => a.el === el.closest(IA)));
    if (!vis) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 2) continue;
    // a) the element itself clips its text without an ellipsis / line clamp
    const intentional = (e) => { const t = style(e); return t.textOverflow === 'ellipsis' || (t.webkitLineClamp && t.webkitLineClamp !== 'none') || /^(auto|scroll)$/.test(t.overflowX) || /^(auto|scroll)$/.test(t.overflowY); };
    let reported = false;
    for (let e = el; e && e !== document.body && !reported; e = e.parentElement) {
      const t = style(e);
      if (t.overflowX === 'visible' && t.overflowY === 'visible') { if (e !== el && style(e).position === 'fixed') break; continue; }
      if (intentional(e)) break;
      const er = e.getBoundingClientRect();
      const ox = u.right - er.right > 1.5 || er.left - u.left > 1.5, oy = u.bottom - er.bottom > 1.5 || er.top - u.top > 1.5;
      if ((ox && t.overflowX !== 'visible') || (oy && t.overflowY !== 'visible')) {
        issues.push({ kind: 'text-clipped', severity: 'error', msg: describe(el) + ' text cut off by ' + (e === el ? 'itself' : describe(e)), rects: [R(u), R(er)] });
        reported = true;
      }
      if (style(e).position === 'fixed') break;
    }
    if (reported) continue;
    // b) text spills out of its own block box (overflow visible) into the surroundings
    if (s.display !== 'inline' && s.display !== 'contents' && s.overflowX === 'visible' && !intentional(el)) {
      if (u.right - r.right > 3 || r.left - u.left > 3) issues.push({ kind: 'text-overflow', severity: 'error', msg: describe(el) + ' text runs out of its box by ' + Math.round(Math.max(u.right - r.right, r.left - u.left)) + 'px', rects: [R(u), R(r)] });
    }
    // c) single-word / no-wrap overflow measured by scrollWidth on clipping elements without ellipsis
    if (s.overflowX !== 'visible' && !intentional(el) && el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0) {
      issues.push({ kind: 'text-clipped', severity: 'error', msg: describe(el) + ' content wider than its box (' + el.scrollWidth + ' > ' + el.clientWidth + ')', rects: [R(r)] });
    }
  }

  /* ---------- 3. page scroll / outside viewport ---------- */
  const se = document.scrollingElement || document.documentElement;
  if (se.scrollWidth > VW + 1) issues.push({ kind: 'page-hscroll', severity: 'error', msg: 'page scrolls sideways: content ' + se.scrollWidth + 'px in a ' + VW + 'px window', rects: [] });
  for (const a of all) {
    if (ignored(a.el, 'offscreen')) continue;
    const c = a.c; // clipped by ancestors, not by the viewport
    const out = c.left < -1 || c.right > VW + 1 || c.top < -1 || c.bottom > VH + 1;
    if (!out) continue;
    // content below the fold of a scrollable page / container is fine; sideways is not, and fixed things must fit
    const horiz = c.left < -1 || c.right > VW + 1;
    if (!horiz && !fixedish(a.el)) continue;
    issues.push({ kind: 'offscreen', severity: 'error', msg: describe(a.el) + ' sticks out of the window', rects: [R(c)] });
  }

  /* ---------- 3b. marked hidden but still taking space (a CSS display rule beats the hidden attribute) ---------- */
  for (const el of document.querySelectorAll('[hidden]:not([hidden=until-found])')) {
    if (ignored(el, 'hidden')) continue;
    const p = el.parentElement; if (p && hiddenChain(p)) continue;
    if (style(el).display === 'none' || style(el).visibility !== 'visible' || parseFloat(style(el).opacity) < 0.05) continue;   // faded-out menus keep their box on purpose
    const r = el.getBoundingClientRect();
    if (r.width < 1 && r.height < 1) continue;
    if (!inter(rectOf(r), VP)) continue;
    issues.push({ kind: 'hidden-takes-space', severity: 'error', msg: describe(el) + ' has the hidden attribute but still takes ' + Math.round(r.width) + 'x' + Math.round(r.height) + 'px', rects: [R(r)] });
  }

  /* ---------- 4. forbidden regions (e.g. a system column) ---------- */
  for (const f of O.forbid) {
    const fr = { left: f.x, top: f.y, right: f.x + f.w, bottom: f.y + f.h };
    for (const a of all) {
      if ((f.only && f.only !== a.kind) || ignored(a.el, 'forbid') || (f.allow || []).some(s => matches(a.el, s))) continue;
      const x = inter(a.cv, fr);
      if (x && (x.right - x.left) >= O.minOverlap && (x.bottom - x.top) >= O.minOverlap)
        issues.push({ kind: 'forbidden-region', severity: 'error', msg: describe(a.el) + ' inside reserved region ' + (f.name || ''), rects: [R(a.cv)], focus: R(x) });
    }
  }

  /* ---------- 5. small tap targets (warning) ---------- */
  // tap area = the box united with absolutely positioned ::before / ::after boxes (a common way to enlarge hit areas)
  function tapRect(el, r) {
    let u = rectOf(r);
    for (const ps of ['::before', '::after']) {
      const t = getComputedStyle(el, ps);
      if (!t || t.content === 'none' || t.content === 'normal' || t.position !== 'absolute' || t.pointerEvents === 'none' || t.display === 'none') continue;
      const px = (v) => v === 'auto' ? null : parseFloat(v);
      const L = px(t.left), Rr = px(t.right), T = px(t.top), B = px(t.bottom), W = parseFloat(t.width), H = parseFloat(t.height);
      const bl = el.clientLeft, bt = el.clientTop;
      const left = L != null ? r.left + bl + L : (Rr != null ? r.right - Rr - W : r.left);
      const right = Rr != null ? r.right - Rr : left + W;
      const top = T != null ? r.top + bt + T : (B != null ? r.bottom - B - H : r.top);
      const bottom = B != null ? r.bottom - B : top + H;
      u = { left: Math.min(u.left, left), top: Math.min(u.top, top), right: Math.max(u.right, right), bottom: Math.max(u.bottom, bottom) };
    }
    return u;
  }
  for (const a of all) {
    if (a.kind !== 'control' || ignored(a.el, 'tap') || O.tapIgnore.some(s => matches(a.el, s))) continue;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(a.el.tagName) && a.el.type !== 'checkbox' && a.el.type !== 'radio') continue;
    const r = tapRect(a.el, a.r), w = r.right - r.left, h = r.bottom - r.top;
    if (w >= O.minTap - 0.5 && h >= O.minTap - 0.5) continue;
    if (a.el.tagName === 'A' && style(a.el).display === 'inline') continue;   // links inside running text
    issues.push({ kind: 'tap-small', severity: 'warning', msg: describe(a.el) + ' tap area ' + Math.round(w) + 'x' + Math.round(h), rects: [R(r)] });
  }

  /* ---------- 6. same font size inside one card (opt-in per card selector) ---------- */
  for (const g of O.sameFont) {
    for (const card of document.querySelectorAll(g.card)) {
      const by = new Map();
      for (const [el, u] of textEls) {      // a card is usually itself a role=button, so look at every visible text, not only the ones outside controls
        if (!card.contains(el) || (g.skip && matches(el, g.skip)) || hiddenChain(el) || !clipped(el, u)) continue;
        const a = { el, cv: u };
        const fs = Math.round(parseFloat(style(el).fontSize) * 10) / 10;
        if (!by.has(fs)) by.set(fs, []);
        by.get(fs).push(a);
      }
      if (by.size < 2) continue;
      const sizes = [...by.keys()].sort((x, y) => x - y);
      issues.push({ kind: 'card-font-mismatch', severity: 'error', msg: describe(card) + ' body text uses ' + sizes.length + ' font sizes: ' + sizes.map(z => z + 'px ' + by.get(z).map(a => describe(a.el)).slice(0, 2).join(' / ')).join(' | '), rects: [...by.values()].flat().map(a => R(a.cv)) });
    }
  }

  force.remove();
  // de-duplicate identical messages
  const out = [], key = new Set();
  for (const i of issues) { const k = i.kind + i.msg; if (!key.has(k)) { key.add(k); out.push(i); } }
  return { issues: out, veil, stats: { controls: all.filter(a => a.kind === 'control').length, texts: all.filter(a => a.kind === 'text').length, viewport: [VW, VH], scrollWidth: se.scrollWidth } };
}
