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
    forbid: [],             // [{x,y,w,h,name,allow:[selectors],strictControls?}] regions where controls/text must not appear
    radiusSpec: null,       // true | {seg?:'.seg', tiers?, childMin?, maxH?, minBox?, tol?} opt-in shape-law corner check, see rule 7: controls and tags are capsules / circles, containers use the four tiers (--r-card/menu/sheet/alert) or outer - inset; nothing else passes
    controlSpec: null,      // {switches?, menus?, panels?: [selectors], heights?: [px]} opt-in: only the spec's standard controls, see rule 8
    sameFont: [],           // [{card, skip, why}] a card (selector) whose body text must be one font size; `skip` = comma list of selectors (title, id, capsules, time...) left out
    textTags: null,
    edgeFade: null          // selector of scroll-fade containers (e.g. '[data-sfm]'): opt-in rule edge-fade-unscrollable, see 3b2
  }, opts || {});
  const VW = window.innerWidth, VH = window.innerHeight;
  const issues = [];
  const R = (r) => [Math.round(r.left), Math.round(r.top), Math.round(r.right - r.left), Math.round(r.bottom - r.top)];
  const inter = (a, b) => { const l = Math.max(a.left, b.left), t = Math.max(a.top, b.top), r = Math.min(a.right, b.right), bt = Math.min(a.bottom, b.bottom); return (r > l && bt > t) ? { left: l, top: t, right: r, bottom: bt } : null; };
  const rectOf = (r) => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
  const area = (r) => r ? Math.max(0, r.right - r.left) * Math.max(0, r.bottom - r.top) : 0;
  const matches = (el, sel) => { try { return !!(el.closest && el.closest(sel)); } catch (e) { return false; } };
  const ignored = (el, kind) => O.ignore.some(g => (!g.kinds || g.kinds.indexOf(kind) >= 0) && matches(el, g.selector));
  // Keep decorative copies out of geometry finding names without changing the measured DOM.
  const geometryText = el => {
    if (el.closest('[aria-hidden="true"], [hidden]')) return '';
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: n => n.nodeType === Node.TEXT_NODE ? NodeFilter.FILTER_ACCEPT :
        n.matches('[aria-hidden="true"]') || getComputedStyle(n).display === 'none' ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP
    });
    const parts = [];
    while (walk.nextNode()) if (getComputedStyle(walk.currentNode.parentElement).visibility === 'visible') parts.push(walk.currentNode.data);
    return parts.join('');
  };
  const describe = (el, geometry = false) => {
    let s = el.tagName.toLowerCase();
    if (el.id) s += '#' + el.id;
    const c = (typeof el.className === 'string' ? el.className : '').trim().split(/\s+/).filter(Boolean).slice(0, 3);
    if (c.length) s += '.' + c.join('.');
    if (geometry && el.closest('[aria-hidden="true"], [hidden]')) return s;
    const refs = geometry && el.getAttribute('aria-labelledby');
    const named = refs && refs.trim().split(/\s+/).map(id => document.getElementById(id)).filter(Boolean).map(geometryText).join(' ').trim();
    const lab = (named || el.getAttribute('aria-label') || (geometry ? geometryText(el) : el.innerText) || el.value || el.placeholder || '').replace(/\s+/g, ' ').trim().slice(0, 28);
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
  // clip-path: inset(...) as a rectangle (computed value, e.g. "inset(0px calc(100% - 68px) 0px 0px)"); null when none / not an inset
  function insetClip(e) {
    const cp = style(e).clipPath;
    if (!cp || !/^inset\(/.test(cp)) return null;
    const er = e.getBoundingClientRect();
    const parts = cp.slice(6, -1).replace(/\s+round\s.*$/, '').match(/calc\([^()]*(\([^()]*\)[^()]*)*\)|[^\s]+/g) || [];
    // a length, a percentage of the box, or calc() of those added / subtracted (no eval: pages may forbid it by CSP)
    const len = (v, ref) => { let s = 0; const x = v.replace(/calc|[()]/g, '').replace(/(-?[\d.]+)%/g, (m, n) => String(n * ref / 100)).replace(/px/g, '');
      for (const m of x.matchAll(/([+-])?\s*(-?[\d.]+(?:e-?\d+)?)/g)) s += (m[1] === '-' ? -1 : 1) * parseFloat(m[2]); return s; };
    const [t, r = t, b = t, l = r] = parts;
    if (t === undefined) return null;
    return { left: er.left + len(l, er.width), right: er.right - len(r, er.width), top: er.top + len(t, er.height), bottom: er.bottom - len(b, er.height) };
  }
  // rectangle after clipping by every ancestor that clips (overflow != visible, or clip-path inset) ; null if fully clipped
  function clipped(el, r0) {
    let r = rectOf(r0 || el.getBoundingClientRect());
    const own = insetClip(el); if (own) { r = inter(r, own); if (!r) return null; }
    for (let e = el.parentElement; e && e !== document.documentElement; e = e.parentElement) {
      const s = style(e);
      const ic = insetClip(e); if (ic) { r = inter(r, ic); if (!r) return null; }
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
  // visual containers (rule 2b; also bounds a side panel's band in the veil check)
  const alphaOf = (c) => {
    if (!c || c === 'transparent') return 0;
    let m = /rgba?\(([^)]*)\)/.exec(c);
    if (m) { const p = m[1].split(','); if (p.length === 4) return parseFloat(p[3]); const q = /\/\s*([\d.]+)(%?)/.exec(m[1]); return q ? parseFloat(q[1]) / (q[2] ? 100 : 1) : 1; }
    m = /\/\s*([\d.]+)(%?)\s*\)\s*$/.exec(c);
    return m ? parseFloat(m[1]) / (m[2] ? 100 : 1) : 1;
  };
  const drawn = (e) => {
    const t = style(e);
    if (alphaOf(t.backgroundColor) > 0.05 || (t.backgroundImage && t.backgroundImage !== 'none')) return true;
    if ((t.backdropFilter && t.backdropFilter !== 'none') || (t.webkitBackdropFilter && t.webkitBackdropFilter !== 'none')) return true;
    if (t.boxShadow && t.boxShadow !== 'none') return true;
    return ['Top', 'Right', 'Bottom', 'Left'].some(d => parseFloat(t['border' + d + 'Width']) > 0 && !/^(none|hidden)$/.test(t['border' + d + 'Style']) && alphaOf(t['border' + d + 'Color']) > 0.05);
  };
  const overlaySel = 'dialog[open],[role=dialog],[role=alertdialog],[aria-modal=true],[role=menu],[role=listbox],[popover]' + (O.overlays.length ? ',' + O.overlays.join(',') : '');
  // nearest visual container of el (from el itself when self is true); null when there is none or el leaves its layer first
  function boxOf(el, self) {
    for (let e = self ? el : el.parentElement, from = el; e && e !== document.body && e !== document.documentElement; from = e, e = e.parentElement) {
      if (from !== e && (style(from).position === 'fixed' || from.matches(overlaySel))) return null;
      if (style(e).display !== 'contents' && drawn(e)) return e;
    }
    return null;
  }
  // hit test with pointer-events forced on, so the stack reflects paint order
  const force = document.createElement('style');
  force.textContent = '*,*::before,*::after{pointer-events:auto!important}';
  document.head.appendChild(force);
  function coveredBy(el, x, y, paints = painted) {
    if (x < 0 || y < 0 || x >= VW || y >= VH) return 'offscreen';
    const st = document.elementsFromPoint(x, y);
    for (const t of st) {
      if (t === el || el.contains(t)) return null;        // reached the element itself
      if (t.contains(el)) continue;                        // an ancestor drawn under/around it
      if (paints(t)) return t;
    }
    return 'absent';
  }
  // visible if at least one of a 3x3 grid of sample points reaches the element
  function visibleFraction(el, r, paints) {
    const xs = [r.left + 2, (r.left + r.right) / 2, r.right - 2], ys = [r.top + 2, (r.top + r.bottom) / 2, r.bottom - 2];
    let n = 0, cov = null;
    for (const x of xs) for (const y of ys) { const c = coveredBy(el, x, y, paints); if (!c) n++; else if (c !== 'offscreen' && c !== 'absent') cov = c; }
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
  const textEls = new Map(), textTrim = new Map(), textLines = new Map();   // textLines: the text's line boxes before any clipping (rule 2)
  for (let n = tw.nextNode(); n; n = tw.nextNode()) {
    const p = n.parentElement; if (!p || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|OPTION)$/.test(p.tagName)) continue;
    const rg = document.createRange(); rg.selectNodeContents(n);
    const rs0 = [...rg.getClientRects()].filter(r => r.width > 0 && r.height > 0);
    if (!rs0.length) continue;
    // the element's own overflow (line-clamp, text-overflow, max-height) hides lines and glyphs: only what stays inside its box is visible text
    const ps = getComputedStyle(p);
    let rs = rs0;
    if (ps.display !== 'inline' && (ps.overflowX !== 'visible' || ps.overflowY !== 'visible')) {
      const pr = p.getBoundingClientRect(), cx = ps.overflowX !== 'visible', cy = ps.overflowY !== 'visible';
      const L = pr.left + p.clientLeft, T = pr.top + p.clientTop, R = L + p.clientWidth, B = T + p.clientHeight;
      rs = rs0.map(r => ({ left: cx ? Math.max(r.left, L) : r.left, right: cx ? Math.min(r.right, R) : r.right, top: cy ? Math.max(r.top, T) : r.top, bottom: cy ? Math.min(r.bottom, B) : r.bottom }))
        .filter(r => r.right - r.left > 0 && r.bottom - r.top > 0);
      if (!rs.length) continue;
    }
    textLines.set(p, (textLines.get(p) || []).concat(rs0.map(rectOf)));
    let u = textEls.get(p);
    for (const r of rs) { if (!u) u = rectOf(r); else u = { left: Math.min(u.left, r.left), top: Math.min(u.top, r.top), right: Math.max(u.right, r.right), bottom: Math.max(u.bottom, r.bottom) }; }
    textEls.set(p, u);
    // glyphs fill about the em box, the line box is taller: kept to measure the drawn part of the text (rule 2b)
    textTrim.set(p, Math.max(0, (rs0[0].height - parseFloat(ps.fontSize)) / 2));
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
  // nearest ancestor that scrolls along one axis (a sideways table wrapper inside a vertically scrolling page is skipped for 'y')
  function scrollerAxis(el, axis) {
    for (let e = el.parentElement; e && e !== document.body && e !== document.documentElement; e = e.parentElement) {
      const t = style(e);
      if (axis === 'y' ? (/(auto|scroll)/.test(t.overflowY) && e.scrollHeight > e.clientHeight + 1) : (/(auto|scroll)/.test(t.overflowX) && e.scrollWidth > e.clientWidth + 1)) return e;
    }
    return document.scrollingElement;
  }
  function canScrollOut(C, F) {
    if (scrollOut1(C, F, scroller(C.el))) return true;
    // the nearest scroller may only scroll sideways (a wide table); then the page or panel around it is what moves the text out vertically
    const sy = scrollerAxis(C.el, 'y');
    return sy !== scroller(C.el) && scrollOut1(C, F, sy, 'y');
  }
  function scrollOut1(C, F, sc, only) {
    if (!sc || sc.contains(F.el)) return false;
    // which edge of the scroller's visible area the floating thing sits at decides the scroll direction
    const sr = sc === document.scrollingElement ? VP : inter(rectOf(sc.getBoundingClientRect()), VP) || VP;
    const c = C.cv, f = F.cv, cy = (sr.top + sr.bottom) / 2, fy = (f.top + f.bottom) / 2, cx = (sr.left + sr.right) / 2, fx = (f.left + f.right) / 2;
    const maxY = sc.scrollHeight - sc.clientHeight, maxX = sc.scrollWidth - sc.clientWidth;
    const vert = only === 'y' || Math.min(c.bottom, f.bottom) - Math.max(c.top, f.top) <= Math.min(c.right, f.right) - Math.max(c.left, f.left) || maxX <= 1;
    if (vert) return fy > cy ? sc.scrollTop < maxY - 1 : sc.scrollTop > 1;
    return fx > cx ? sc.scrollLeft < maxX - 1 : sc.scrollLeft > 1;
  }
  const fixedish = (el) => { for (let e = el; e && e !== document.body; e = e.parentElement) { const p = style(e).position; if (p === 'fixed' || p === 'sticky') return true; } return false; };
  const small = (x) => (x.cv.right - x.cv.left) <= O.badgeMax && (x.cv.bottom - x.cv.top) <= O.badgeMax;
  const veil = []; let veilN = 0;
  for (const e of document.querySelectorAll('[data-vc-veil]')) e.removeAttribute('data-vc-veil');
  const fragMemo = new Map();
  const frags = (X) => {
    let f = fragMemo.get(X.el);
    if (!f) { f = style(X.el).display === 'inline' ? [...X.el.getClientRects()].map(r => inter(rectOf(r), X.cv)).filter(Boolean) : []; if (f.length < 2) f = [X.cv]; fragMemo.set(X.el, f); }
    return f;
  };
  const pairIgnored = (a, b) => O.ignorePairs.some(p => (matches(a, p.a) && matches(b, p.b)) || (matches(a, p.b) && matches(b, p.a)));
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const A = all[i], B = all[j];
    if (A.el.contains(B.el) || B.el.contains(A.el)) continue;
    let x = inter(A.cv, B.cv); if (!x) continue;
    if ((x.right - x.left) < O.minOverlap || (x.bottom - x.top) < O.minOverlap) continue;
    // an inline element broken over lines (a long link) is its line pieces, not the box around them
    if (frags(A).length > 1 || frags(B).length > 1) {
      x = null;
      for (const fa of frags(A)) for (const fb of frags(B)) { const y = inter(fa, fb); if (y && (y.right - y.left) >= O.minOverlap && (y.bottom - y.top) >= O.minOverlap && (!x || area(y) > area(x))) x = y; }
      if (!x) continue;
    }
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
    // the visible area of that scroller: a control that does not reach into it (e.g. a row in a side column) is not over it
    const scv = sc === document.scrollingElement ? VP : (sc ? inter(rectOf(sc.getBoundingClientRect()), VP) : VP);
    for (const F of all) {
      if (F.kind !== 'control' || (sc && sc.contains(F.el)) || F.el.contains(C.el) || C.el.contains(F.el) || overlayRoot(F.el) || ignored(F.el, 'veil')) continue;
      if (scv && !inter(F.cv, scv)) continue;
      const pad = F.cv.bottom - F.cv.top;
      let band = inter(C.cv, { left: F.cv.left - pad, right: F.cv.right + pad, top: F.cv.top, bottom: F.cv.bottom });
      // a control inside a drawn panel narrower than the window (a sidebar row) covers only that panel, not the content beside it
      const P = band && boxOf(F.el, false);
      if (P) { const pr = rectOf(P.getBoundingClientRect()); if (pr.right - pr.left < VW - 2) band = inter(band, pr); }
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
    // An ellipsis or a line clamp excuses a clip only where it actually takes effect, and only on its own axis (AUD 12-13, T-511):
    //  - x: the box scrolls sideways, or its text-overflow: ellipsis applies to this text. CSS Overflow 3 §5.1: text-overflow
    //    applies to block containers whose overflow is not visible, and only to their own inline content: a flex / grid box
    //    (its text sits in an anonymous flex item) or text inside a nested block / inline-block / flex child gets no ellipsis.
    //  - y: the box scrolls up and down, or a -webkit-line-clamp is in force (display -webkit-box, box-orient vertical) and the
    //    box edge falls between lines; a line the edge cuts through is a hard cut.
    // A one-line ellipsis does not excuse a vertical cut, a line clamp does not excuse a horizontal one.
    const excusedX = (e) => {
      const t = style(e);
      if (/^(auto|scroll)$/.test(t.overflowX)) return true;
      if (t.textOverflow !== 'ellipsis' || t.overflowX === 'visible' || !/^(block|inline-block|list-item|flow-root|table-cell|table-caption)$/.test(t.display)) return false;
      for (let a = el; a && a !== e; a = a.parentElement) if (!/^(inline|contents)$/.test(style(a).display)) return false;
      return true;
    };
    const excusedY = (e) => {
      const t = style(e);
      if (/^(auto|scroll)$/.test(t.overflowY)) return true;
      const clamp = t.webkitLineClamp && t.webkitLineClamp !== 'none';
      const orient = t.webkitBoxOrient || t.getPropertyValue('-webkit-box-orient');
      if (!clamp || !/^-webkit-(inline-)?box$/.test(t.display) || orient !== 'vertical') return false;
      const b = e.getBoundingClientRect(), T = b.top + e.clientTop, B = T + e.clientHeight, k = textTrim.get(el) || 0;
      return !(textLines.get(el) || []).some(l => (l.top + k < B - 1.5 && l.bottom - k > B + 1.5) || (l.top + k < T - 1.5 && l.bottom - k > T + 1.5));
    };
    let reported = false, doneX = false, doneY = false;
    for (let e = el; e && e !== document.body && !reported; e = e.parentElement) {
      const t = style(e);
      if (t.overflowX === 'visible' && t.overflowY === 'visible') { if (e !== el && style(e).position === 'fixed') break; continue; }
      const ix = excusedX(e), iy = excusedY(e);
      const er = e.getBoundingClientRect();
      const ox = u.right - er.right > 1.5 || er.left - u.left > 1.5, oy = u.bottom - er.bottom > 1.5 || er.top - u.top > 1.5;
      if ((ox && !doneX && !ix && t.overflowX !== 'visible') || (oy && !doneY && !iy && t.overflowY !== 'visible')) {
        issues.push({ kind: 'text-clipped', severity: 'error', msg: describe(el) + ' text cut off by ' + (e === el ? 'itself' : describe(e)), rects: [R(u), R(er)] });
        reported = true;
      }
      doneX = doneX || ix; doneY = doneY || iy;
      if (doneX && doneY) break;
      if (style(e).position === 'fixed') break;
    }
    if (reported) continue;
    // b) text spills out of its own block box (overflow visible) into the surroundings
    if (s.display !== 'inline' && s.display !== 'contents' && s.overflowX === 'visible' && !excusedX(el)) {
      if (u.right - r.right > 3 || r.left - u.left > 3) issues.push({ kind: 'text-overflow', severity: 'error', msg: describe(el) + ' text runs out of its box by ' + Math.round(Math.max(u.right - r.right, r.left - u.left)) + 'px', rects: [R(u), R(r)] });
    }
    // c) single-word / no-wrap overflow measured by scrollWidth on clipping elements without an ellipsis in effect
    if (s.overflowX !== 'visible' && !excusedX(el) && el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0) {
      issues.push({ kind: 'text-clipped', severity: 'error', msg: describe(el) + ' content wider than its box (' + el.scrollWidth + ' > ' + el.clientWidth + ')', rects: [R(r)] });
    } else if (s.overflowY !== 'visible' && !excusedY(el)) {
      // c') its own box cuts its text off top or bottom (wrapped lines, a fixed height) with no line clamp in effect; the rect u above
      //     was already trimmed to the box, so compare the untrimmed line boxes (glyph part, without half-leading)
      const T = r.top + el.clientTop, B = T + el.clientHeight, k = textTrim.get(el) || 0;
      const cut = (textLines.get(el) || []).filter(l => l.bottom - k > B + 1.5 || l.top + k < T - 1.5);
      if (cut.length && el.clientHeight > 0) issues.push({ kind: 'text-clipped', severity: 'error', msg: describe(el) + ' text cut off top or bottom by its own box (' + cut.length + ' line box' + (cut.length > 1 ? 'es' : '') + ' past its edge)', rects: [R(u), R(r)] });
    }
  }

  /* ---------- 2b. drawn outside its visual container (T-083) ----------
     The visible part of a text, icon, control or painted box must stay inside its visual container: the nearest ancestor
     that is drawn (background colour or image, visible border, shadow, backdrop filter), e.g. a bubble, card, capsule,
     button or input bar. Ancestors with a transparent background and no border do not count. Text is measured by its
     em box (the glyphs), not the taller line box. 1px tolerance. Not checked: things that leave their container's
     layer (position:fixed on the way up, a dialog/menu inside page content), badges (<= badgeMax, <= 3 characters,
     absolutely positioned) on a control, and whatever the config lists under ignore kind "box". */
  const boxChecked = [];
  const seenEls = new Set(all.map(a => a.el));
  for (const a of all) if (a.kind === 'control') boxChecked.push({ el: a.el, r: a.r });
  for (const [el, u] of textEls) {
    if (!(seenEls.has(el) || (el.closest(IA) && seenEls.has(el.closest(IA))))) continue;   // only text a person can see
    const tr = textTrim.get(el) || 0;
    boxChecked.push({ el, r: { left: u.left, right: u.right, top: u.top + tr, bottom: u.bottom - tr }, text: true });
  }
  for (const el of document.querySelectorAll('svg,img,video,canvas')) if (!(el.parentElement && el.parentElement.closest('svg'))) boxChecked.push({ el, r: rectOf(el.getBoundingClientRect()), hit: true });
  for (const el of document.querySelectorAll('body *')) if (!el.closest('svg') && drawn(el)) boxChecked.push({ el, r: rectOf(el.getBoundingClientRect()), hit: true });
  const boxSeen = new Set();
  for (const x of boxChecked) {
    if (!x.text) { if (boxSeen.has(x.el)) continue; boxSeen.add(x.el); }
    if (x.r.right - x.r.left < 2 || x.r.bottom - x.r.top < 2) continue;
    const B = boxOf(x.el, !!x.text); if (!B) continue;
    const br = B.getBoundingClientRect();
    if (x.r.left >= br.left - 1 && x.r.right <= br.right + 1 && x.r.top >= br.top - 1 && x.r.bottom <= br.bottom + 1) continue;   // cheap test first
    if (ignored(x.el, 'box') || ignored(B, 'box') || hiddenChain(x.el)) continue;
    // visible part: clipped by the element itself when it clips its own text, by clipping ancestors and by the window
    let v = x.r;
    if (x.text && (style(x.el).overflowX !== 'visible' || style(x.el).overflowY !== 'visible')) { v = inter(v, rectOf(x.el.getBoundingClientRect())); if (!v) continue; }
    v = clipped(x.el, v); if (!v) continue;
    v = inter(v, VP); if (!v || v.right - v.left < 2 || v.bottom - v.top < 2) continue;
    const out = { left: br.left - v.left, right: v.right - br.right, top: br.top - v.top, bottom: v.bottom - br.bottom };
    const worst = Math.max(out.left, out.right, out.top, out.bottom);
    if (worst <= 1) continue;
    if (x.hit && visibleFraction(x.el, v).n === 0) continue;   // fully covered (behind a sheet, a menu ...)
    // a badge / dot placed on the corner of a control on purpose
    if (!x.text && (v.right - v.left) <= O.badgeMax && (v.bottom - v.top) <= O.badgeMax && (x.el.innerText || '').trim().length <= 3) {
      let abs = false; for (let e = x.el; e && e !== B; e = e.parentElement) if (style(e).position === 'absolute') { abs = true; break; }
      if (abs) continue;
    }
    const side = Object.keys(out).filter(k => out[k] > 1).map(k => k + ' ' + Math.round(out[k]) + 'px').join(', ');
    issues.push({ kind: 'outside-container', severity: 'error', msg: describe(x.el) + ' drawn outside its container ' + describe(B) + ' (' + side + ')', rects: [R(v), R(br)], focus: R(v) });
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

  /* ---------- 3b2. an edge fade only where the box really scrolls (Developer 11-26, Duo outer screen) ----------
     A scroll-fade container (opts.edgeFade) that fades a side through a mask gradient must be scrollable on that axis
     (overflow auto/scroll and more content than room). A sheet whose header stuck out past its right edge was taken for
     "more to the right" and the right 24px of the whole sheet were faded: a blurred band over text and cards. */
  if (O.edgeFade) {
    let fades = [];
    try { fades = [...document.querySelectorAll(O.edgeFade)]; } catch (e) { fades = []; }
    for (const el of fades) {
      if (ignored(el, 'edgefade') || hiddenChain(el)) continue;
      const s = style(el), m = (s.webkitMaskImage && s.webkitMaskImage !== 'none' ? s.webkitMaskImage : s.maskImage) || '';
      if (!m || m === 'none') continue;
      const axes = new Set();
      for (const g of m.match(/linear-gradient\((?:[^()]|\([^()]*\))*\)/g) || []) {
        if (!/transparent|rgba\([^)]*,\s*0(?:\.0+)?\)/.test(g)) continue;
        axes.add(/^linear-gradient\(\s*(?:to (?:left|right)|-?(?:90|270)deg)/.test(g) ? 'x' : 'y');
      }
      const r = el.getBoundingClientRect();
      for (const ax of axes) {
        const can = /^(auto|scroll)$/.test(ax === 'x' ? s.overflowX : s.overflowY) && (ax === 'x' ? el.scrollWidth > el.clientWidth + 1 : el.scrollHeight > el.clientHeight + 1);
        if (!can) issues.push({ kind: 'edge-fade-unscrollable', severity: 'error', msg: describe(el) + ' fades its ' + (ax === 'x' ? 'left/right' : 'top/bottom') + ' edge but cannot scroll that way (overflow ' + (ax === 'x' ? s.overflowX : s.overflowY) + ', content ' + (ax === 'x' ? el.scrollWidth + ' in ' + el.clientWidth : el.scrollHeight + ' in ' + el.clientHeight) + 'px): content is blurred for nothing', rects: [R(r)] });
      }
    }
  }

  /* ---------- 3c. sideways-scrolling strips must run to the screen edge (T-093) ----------
     A strip that scrolls sideways (poster row, chip row, photo strip, card row ...) must reach the viewport edge on both sides,
     passing under rails / toolbars / sidebars; its first/last item keeps the page margin through padding, not by shortening the strip.
     Error when a side stops short of the viewport edge (> 1.5px) and what lies between it and the edge is not other content:
     no visible control/text and no painted layer (sidebar, panel, image) there. Not reported: strips that are themselves a painted box
     (code block, table, field), strips inside a painted box narrower than the viewport (card, bubble, sheet, dialog, menu). */
  const EDGE_TOL = 1.5;
  const ownBox = (e) => { const t = style(e); if (painted(e) && (t.backgroundImage !== 'none' || /rgba?\(/.test(t.backgroundColor) && !/rgba\(.*,\s*0\)$/.test(t.backgroundColor) && t.backgroundColor !== 'transparent')) return true;
    return ['Top', 'Right', 'Bottom', 'Left'].some(d => parseFloat(t['border' + d + 'Width']) > 0 && t['border' + d + 'Style'] !== 'none') || (t.boxShadow && t.boxShadow !== 'none'); };
  for (const el of document.querySelectorAll('*')) {
    const s = style(el);
    if (!/^(auto|scroll)$/.test(s.overflowX) || el.scrollWidth <= el.clientWidth + 1) continue;
    if (ignored(el, 'hscroll-edge') || hiddenChain(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 40 || r.height < 8 || r.bottom <= 0 || r.top >= VH || r.right <= 0 || r.left >= VW) continue;
    if (el === document.scrollingElement || el === document.body || el === document.documentElement) continue;
    if (overlayRoot(el) || ownBox(el)) continue;
    const cvr = inter(rectOf(r), VP);
    if (!cvr || visibleFraction(el, cvr).n === 0) continue;       // hidden behind a page-sized layer (settings, viewer ...): not what the person sees
    let boxed = false;                                       // inside a painted box that does not itself reach the viewport edge
    for (let a = el.parentElement; a && a !== document.body && a !== document.documentElement; a = a.parentElement) {
      const ar = a.getBoundingClientRect();
      if (ownBox(a) && (ar.left > EDGE_TOL || ar.right < VW - EDGE_TOL) && ar.width < VW - 2 * EDGE_TOL) { boxed = true; break; }
    }
    if (boxed) continue;
    const vr = Math.min(r.bottom, VH), vt = Math.max(r.top, 0);
    for (const side of ['left', 'right']) {
      const gap = side === 'left' ? r.left : VW - r.right;
      if (gap <= EDGE_TOL) continue;
      const G = side === 'left' ? { left: 0, right: r.left, top: vt, bottom: vr } : { left: r.right, right: VW, top: vt, bottom: vr };
      // other content in the gap?
      let other = all.some(a => !el.contains(a.el) && !a.el.contains(el) && inter(a.cv, G) && (inter(a.cv, G).right - inter(a.cv, G).left) >= 2);
      if (!other) {
        const cx = (G.left + G.right) / 2;
        for (const cy of [vt + (vr - vt) * 0.25, (vt + vr) / 2, vt + (vr - vt) * 0.75]) {
          for (const t of document.elementsFromPoint(cx, cy)) {
            if (t === el || el.contains(t) || t.contains(el) || t === document.body || t === document.documentElement) continue;
            if (painted(t) && !(t.id === 'app' || t.getBoundingClientRect().width >= VW - 2)) { other = true; break; }
          }
          if (other) break;
        }
      }
      if (other) continue;
      issues.push({ kind: 'hscroll-edge', severity: 'error', msg: describe(el) + ' scrolls sideways but stops ' + Math.round(gap) + 'px short of the ' + side + ' screen edge (empty gap; extend the strip to the edge and keep the margin as padding)', rects: [R(r)], focus: R({ left: G.left, top: G.top, right: G.right, bottom: G.bottom }) });
    }
  }

  /* ---------- 4. forbidden regions (e.g. a system column) ---------- */
  for (const f of O.forbid) {
    const fr = { left: f.x, top: f.y, right: f.x + f.w, bottom: f.y + f.h };
    for (const a of all) {
      if ((f.only && f.only !== a.kind) || ignored(a.el, 'forbid') || (f.allow || []).some(s => matches(a.el, s))) continue;
      const x = inter(a.cv, fr);
      if (x && ((f.strictControls && a.kind === 'control') ||
          ((x.right - x.left) >= O.minOverlap && (x.bottom - x.top) >= O.minOverlap)))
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

  /* ---------- 7. corner radii follow the shape law only (opt-in: rules.radiusSpec) ----------
     设计规范 §0（产品决定; the old §6 table — 5-8 small tags, 12 menu rows, 18-24 cards — no longer passes, T-287).
     (a) radius-seg: any visible element of the old segmented control (`seg` selector, default `.seg`): a few options go in a menu.
     (b) radius-off-spec, judged further down next to rule 9 and the same whether rule 9 is on or not:
         a drawn control (any height up to maxH, input frames included) must be a capsule / circle; a drawn tag or badge
         (rounded box with its own text, under minBox tall) must be a capsule; any other drawn box with rounded corners
         (and a tappable box taller than maxH) must use one of the four tiers --r-card / --r-menu / --r-sheet / --r-alert,
         or, inside a rounded drawn box, outer radius - inset (>= childMin). */
  const RS = O.radiusSpec ? (O.radiusSpec === true ? {} : O.radiusSpec) : null;
  if (RS) {
    const shown = (e) => { if (hiddenChain(e)) return false; const r = e.getBoundingClientRect(); if (visuallyHidden(e, r)) return false; const c = clipped(e, r); return !!(c && inter(c, VP)); };
    for (const el of document.querySelectorAll(RS.seg || '.seg')) {
      if (ignored(el, 'radius') || !shown(el)) continue;
      issues.push({ kind: 'radius-seg', severity: 'error', msg: describe(el) + ' is a segmented control (.seg); the spec has no such control: a few options go in a menu opened from a standard capsule (.glass.cap.txt.press)', rects: [R(el.getBoundingClientRect())] });
    }
  }

  /* ---------- 8. only the spec's standard controls (opt-in: rules.controlSpec) ---------- */
  // 设计规范 §1-§6: switches / sorts / filters -> a text capsule that opens a menu (.menu), tab bar = .tabs + .pill, panels .sheet,
  // alerts .alert, menus .menu, glass controls 36 / 40 / 44 / 48 / 50 / 54 high. Anything else is a home-made control:
  // (a) switch-unregistered: a row of >= 2 text buttons that carry a pressed / selected / checked state (or one is marked .on/.sel/...)
  //     outside the registered containers (`switches`): a segment strip, chip toggles, tabs that are not the tab bar;
  // (b) menu-unregistered: a visible menu / listbox, or a floating box (fixed / absolute, filled) holding >= 2 stacked text buttons,
  //     that is not a registered menu / panel (`menus`);
  // (c) panel-unregistered: a visible dialog that does not cover the screen and is not a registered panel / alert (`panels`);
  // (d) height-off-spec: a visible .glass control whose height is not in `heights`.
  // Registered selectors come from the config (the app's class names); an element inside a registered container is fine.
  if (O.controlSpec) {
    const CS = O.controlSpec === true ? {} : O.controlSpec;
    const reg = (el, list) => !!(list && list.length && el.closest(list.join(',')));
    const shown = (e) => { if (hiddenChain(e)) return false; const r = e.getBoundingClientRect(); if (visuallyHidden(e, r)) return false; const c = clipped(e, r); return !!(c && inter(c, VP)); };
    const label = (e) => (e.innerText || '').replace(/\s+/g, ' ').trim();
    const ON = /^(on|sel|selected|act|active|cur|current)$/;
    const toks = (e) => (typeof e.className === 'string' ? e.className : '').trim().split(/\s+/).filter(Boolean);
    const stateful = (e) => e.hasAttribute('aria-pressed') || e.hasAttribute('aria-selected') || e.hasAttribute('aria-checked') || /^(tab|radio)$/.test(e.getAttribute('role') || '');
    // (a)
    const groups = new Map();
    for (const a of all) {
      if (a.kind !== 'control') continue;
      const el = a.el, p = el.parentElement;
      if (!p || !(el.tagName === 'BUTTON' || /^(button|tab|radio)$/.test(el.getAttribute('role') || ''))) continue;
      if (!label(el) || ignored(el, 'switch') || reg(el, CS.switches)) continue;
      const key = el.tagName + '|' + toks(el).filter(c => !ON.test(c)).sort().join('.');
      const gk = p; let g = groups.get(gk); if (!g) { g = new Map(); groups.set(gk, g); }
      if (!g.has(key)) g.set(key, []); g.get(key).push(a);
    }
    for (const [p, g] of groups) for (const [, L] of g) {
      if (L.length < 2) continue;
      const marked = L.filter(a => stateful(a.el)).length === L.length || L.some(a => toks(a.el).some(c => ON.test(c)));
      if (!marked) continue;
      const row = L.filter(a => Math.abs(a.r.top - L[0].r.top) <= 4 && Math.abs(a.r.bottom - L[0].r.bottom) <= 4);
      if (row.length < 2) continue;
      const u = row.reduce((m, a) => ({ left: Math.min(m.left, a.r.left), top: Math.min(m.top, a.r.top), right: Math.max(m.right, a.r.right), bottom: Math.max(m.bottom, a.r.bottom) }), rectOf(row[0].r));
      issues.push({ kind: 'switch-unregistered', severity: 'error', msg: describe(p) + ' is a home-made switch / chip row (' + row.map(a => label(a.el).slice(0, 10)).join(' | ') + '); the spec has a text capsule that opens a menu (segm / .menu) or the tab bar (.tabs + .pill)', rects: [R(u)] });
    }
    // (b)
    const MENU_SEL = '[role=menu],[role=listbox]';
    const boxes = new Set();
    for (const el of document.querySelectorAll(MENU_SEL)) boxes.add(el);
    for (const el of document.querySelectorAll('body *')) {
      const s = style(el);
      if ((s.position === 'fixed' || s.position === 'absolute') && alphaOf(s.backgroundColor) > 0.5 && s.boxShadow !== 'none') boxes.add(el);   // floats: filled and lifted by a shadow
    }
    for (const el of boxes) {
      if (!shown(el) || ignored(el, 'menu') || reg(el, CS.menus) || reg(el, CS.panels)) continue;
      const r = el.getBoundingClientRect();
      if (r.height > VH * 0.7 || r.width > Math.min(480, VW * 0.9)) continue;  // a page, side bar or window, not a pop-up
      const btn = [...el.querySelectorAll('button,[role=menuitem],[role=menuitemradio],[role=menuitemcheckbox],[role=option]')].filter(b => shown(b) && label(b));
      const isMenu = el.matches(MENU_SEL);
      if (!isMenu) {                                                         // a floating box counts when it stacks >= 2 text rows
        const tops = new Set(btn.map(b => Math.round(b.getBoundingClientRect().top / 8)));
        if (btn.length < 2 || tops.size < 2) continue;
      } else if (!btn.length) continue;
      issues.push({ kind: 'menu-unregistered', severity: 'error', msg: describe(el) + ' is a home-made menu / pop-up (' + btn.slice(0, 4).map(b => label(b).slice(0, 10)).join(' | ') + '); the spec menu is .glass.menu (radius 24, rows from mrow())', rects: [R(r)] });
    }
    // (c)
    for (const el of document.querySelectorAll('dialog[open],[role=dialog],[role=alertdialog],[aria-modal=true]')) {
      if (!shown(el) || ignored(el, 'panel') || reg(el, CS.panels) || reg(el, CS.menus)) continue;
      const r = el.getBoundingClientRect();
      if (r.width >= VW - 2 && r.height >= VH - 2) continue;                // full-screen page (viewer, editor)
      if (!drawn(el)) continue;                                              // an invisible wrapper: its drawn child is checked instead
      issues.push({ kind: 'panel-unregistered', severity: 'error', msg: describe(el) + ' is a home-made panel / dialog; the spec has .glass.sheet (radius 30) and .glass.alert (radius 36)', rects: [R(r)] });
    }
    // (d)
    const H = CS.heights || [36, 40, 44, 48, 50, 54];
    for (const a of all) {
      if (a.kind !== 'control' || !a.el.classList.contains('glass') || ignored(a.el, 'height')) continue;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(a.el.tagName)) continue;
      const h = a.el.getBoundingClientRect().height;
      if (H.some(v => Math.abs(v - h) <= 0.5)) continue;
      issues.push({ kind: 'height-off-spec', severity: 'error', msg: describe(a.el) + ' is a glass control ' + Math.round(h * 10) / 10 + 'px high; the spec heights are ' + H.join(' / '), rects: [R(a.cv)] });
    }
  }

  /* ---------- 9. shape law (设计规范 §0, 2026-11-25; on when opts.shape is set) ----------
     control-shape: a control a person can see the shape of (button, link, input / select / textarea frame, role=button,
       [onclick], cursor:pointer — drawn: fill, border, shadow or backdrop filter) at least shape.minH tall must be a capsule
       (radius >= height/2 - 1) or a circle. A transparent control (a list row, a text button) has no shape to check.
     container-radius: any other drawn box (card, panel, menu, dialog, thumbnail ...) with rounded corners must use one of the
       four tiers (--r-card / --r-menu / --r-sheet / --r-alert, read from :root, else shape.tiers), or, inside a rounded drawn
       box, outer radius - inset (>= shape.childMin). Capsule / circle shaped boxes (badges, tracks) and square corners pass.
     Exceptions only through ignore entries with kinds control-shape / container-radius (visual_check.py requires a "why"). */
  const rad = (e, r, used = false) => {   // the four corner radii in px (percentages resolved against the box)
    const t = style(e);
    const corners = ['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomRightRadius', 'borderBottomLeftRadius'].map(k => {
      const v = t[k] || '0px', p = v.split(/\s+/);
      const one = (x, ref) => /%$/.test(x) ? parseFloat(x) * ref / 100 : parseFloat(x) || 0;
      return [one(p[0], r.width), one(p[1] || p[0], r.height)];
    });
    // CSS Backgrounds §4.5: overlapping corners are reduced by a common factor.
    const [tl, tr, br, bl] = corners;
    const f = used ? Math.min(1, r.width / (tl[0] + tr[0]), r.width / (bl[0] + br[0]),
      r.height / (tl[1] + bl[1]), r.height / (tr[1] + br[1])) : 1;
    return corners.map(([x, y]) => Math.min(x, y) * f);
  };
  const shown = (e) => { if (hiddenChain(e)) return null; const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return null;
    const c = clipped(e, r); const v = c && inter(c, VP); if (!v || v.right - v.left < 2 || v.bottom - v.top < 2) return null; return visibleFraction(e, v).n ? r : null; };
  // rule 7 (b): one verdict per box; rule 9 skips what this already reported, so turning rule 9 on or off changes nothing here
  const radiusFlagged = new Set();
  if (RS) {
    const T = Object.assign({ maxH: 64, minBox: 40, childMin: 12, tol: 1, tiers: { card: 22, menu: 24, sheet: 30, alert: 36 } }, RS);
    const rootCs = getComputedStyle(document.documentElement);
    const tierVals = Object.keys(T.tiers).map(k => { const v = parseFloat(rootCs.getPropertyValue('--r-' + k)); return isNaN(v) ? T.tiers[k] : v; });
    const capsule = (r, rs) => { const h = Math.min(r.width, r.height); return rs.every(x => x >= h / 2 - T.tol); };
    const skip = (e, k) => ignored(e, 'radius') || ignored(e, k);
    const flag = (e, r, msg) => { radiusFlagged.add(e); issues.push({ kind: 'radius-off-spec', severity: 'error', msg: describe(e) + ' ' + msg, rects: [R(r)] }); };
    const fieldFrame = (e, r) => {        // a bare input: the drawn box right around it is its frame
      for (let a = e.parentElement, k = 0; a && k < 2; a = a.parentElement, k++) {
        const ar = a.getBoundingClientRect();
        if (ar.height - r.height > 24 || ar.width - r.width > 120) return null;
        if (drawn(a)) return a;
      }
      return null;
    };
    const fillChild = (e, r) => { for (const c of e.children) { const cr = c.getBoundingClientRect(); if (drawn(c) && cr.width >= r.width - 4 && cr.height >= r.height - 4) return c; } return null; };
    const clipRound = (e) => {            // a square row clipped round by a rounded, clipping ancestor (grouped list)
      for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) {
        const t = style(a);
        if ((t.overflowX !== 'visible' || t.overflowY !== 'visible') && Math.max(...rad(a, a.getBoundingClientRect())) > 0.5) return true;
      }
      return false;
    };
    const ctl = new Set(), tallCtl = new Set();
    for (const a of all) {
      if (a.kind !== 'control') continue;
      const e0 = a.el;
      if (e0.closest('svg') || (e0.tagName === 'INPUT' && /^(checkbox|radio|range|color|file|hidden)$/.test(e0.type))) continue;
      if (e0.closest(RS.seg || '.seg')) continue;                                   // reported as a whole
      let e = e0, r = e0.getBoundingClientRect();
      if (!drawn(e0)) { e = /^(INPUT|TEXTAREA|SELECT)$/.test(e0.tagName) ? fieldFrame(e0, r) : fillChild(e0, r); if (!e) continue; r = e.getBoundingClientRect(); }
      if (r.height > T.maxH) { tallCtl.add(e); continue; }                         // a whole tappable card: judged as a container
      ctl.add(e); ctl.add(e0);
      if (skip(e, 'control-shape') || skip(e0, 'control-shape') || !shown(e)) continue;
      const rs = rad(e, r), half = Math.min(r.width, r.height) / 2;
      if (rs.every(x => x >= half - T.tol)) continue;                               // capsule / circle
      const round = rs.some(x => x > 0.5), clip = clipRound(e);
      if (rs.every(x => x >= half - T.tol || (x < 0.5 && (round || clip)))) continue;   // grouped rows: only the outer corners are round
      flag(e, r, (e !== e0 ? '(frame of ' + describe(e0) + ') ' : '') + 'corner radius ' + [...new Set(rs.map(x => Math.round(x * 10) / 10 + 'px'))].join(', ') + ' at ' + Math.round(r.width) + 'x' + Math.round(r.height) + ': a control must be a capsule (>= ' + Math.round(half - T.tol) + 'px, write 999px) or a circle (设计规范 §0.1)');
    }
    const box = (e) => { if (!drawn(e) || style(e).display === 'contents' || style(e).display === 'inline') return null; const r = e.getBoundingClientRect(); const rs = rad(e, r); if (Math.max(...rs) <= 0.5 || capsule(r, rs)) return null; return { r, rs }; };
    const ownText = (e) => [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
    for (const e of document.querySelectorAll('body *')) {
      if (e.tagName === 'svg' || e.closest('svg') || ctl.has(e) || e.closest(RS.seg || '.seg')) continue;
      const b = box(e); if (!b) continue;
      const { r, rs } = b;
      if (r.width < 2 || r.height < 2) continue;
      if (r.height < T.minBox || r.width < T.minBox) {                              // too small to be a container: a tag / badge if it carries text
        if (!ownText(e) || skip(e, 'container-radius') || !shown(e)) continue;
        flag(e, r, 'corner radius ' + Math.round(Math.min(...rs) * 10) / 10 + 'px at ' + Math.round(r.width) + 'x' + Math.round(r.height) + ': a tag / badge must be a capsule (write 999px; 设计规范 §0.1)');
        continue;
      }
      if (skip(e, 'container-radius') || !shown(e)) continue;
      let outer = null, why = 'tiers ' + tierVals.join('/');
      for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) {
        const pb = box(p); if (!pb) continue;
        const pr = pb.r, gaps = [r.left - pr.left, r.top - pr.top, pr.right - r.right, pr.bottom - r.bottom].filter(g => g >= 0);
        const inset = gaps.length ? Math.min(...gaps) : 0;
        outer = Math.max(T.childMin, Math.max(...pb.rs) - inset);
        why += ', or ' + Math.round(outer) + ' inside ' + describe(p) + ' (' + Math.round(Math.max(...pb.rs)) + ' - ' + Math.round(inset) + ', >= ' + T.childMin + ')';
        break;
      }
      const bad = rs.filter(x => x > 0.5 && !tierVals.some(v => Math.abs(v - x) <= T.tol) && !(outer != null && Math.abs(outer - x) <= T.tol));
      if (bad.length) flag(e, r, 'corner radius ' + Math.round(bad[0] * 10) / 10 + 'px is not a shape tier (' + why + '; 设计规范 §0.2)' + (tallCtl.has(e) ? ' — a tappable box taller than ' + T.maxH + 'px is a container' : ''));
    }
  }
  if (O.shape) {
    const S = Object.assign({ minH: 28, maxH: 64, minBox: 40, childMin: 12, tol: 1, severity: 'error', tiers: { card: 22, menu: 24, sheet: 30, alert: 36 } }, O.shape);
    const rootCs = getComputedStyle(document.documentElement);
    const tiers = {};
    for (const k of Object.keys(S.tiers)) { const v = parseFloat(rootCs.getPropertyValue('--r-' + k)); tiers[k] = isNaN(v) ? S.tiers[k] : v; }
    const tierVals = Object.values(tiers);
    const roundish = (r, rs) => { const h = Math.min(r.width, r.height); return rs.every(x => x >= h / 2 - S.tol); };   // capsule or circle (either axis)
    const CTL = IA.replace(',[tabindex]:not([tabindex="-1"])', '') + ',[onclick]';
    const skipInput = (e) => e.tagName === 'INPUT' && /^(checkbox|radio|range|color|file|hidden)$/.test(e.type);
    const frames = new Set(), ctlBoxes = new Set(), tall = new Set();
    // an input whose own box is not drawn: the drawn box right around it (2 levels up, at most 24px larger each way) is its frame
    const frameOf = (e, r) => {
      for (let a = e.parentElement, k = 0; a && k < 2; a = a.parentElement, k++) {
        const ar = a.getBoundingClientRect();
        if (ar.height - r.height > 24 || ar.width - r.width > 120) return null;
        if (drawn(a)) return a;
      }
      return null;
    };
    // a transparent control whose look is drawn by one child that fills it (a row button around a painted span)
    const fillOf = (e, r) => {
      for (const c of e.children) { const cr = c.getBoundingClientRect();
        if (drawn(c) && cr.width >= r.width - 4 && cr.height >= r.height - 4) return c; }
      return null;
    };
    // a row of a grouped list: it spans the width of a rounded, clipping box (the group card), so its shape is the group's
    const rowOf = (e, r) => {
      for (let a = e.parentElement, k = 0; a && k < 3; a = a.parentElement, k++) {
        const t = style(a); if (!drawn(a) && t.overflowX === 'visible') continue;
        const ar = a.getBoundingClientRect();
        return t.overflowX !== 'visible' && Math.max(...rad(a, ar)) > 0.5 && r.width >= ar.width - 2;
      }
      return false;
    };
    const cands = new Set(document.querySelectorAll(CTL));
    // cursor:pointer marks a click handler; it is inherited, so only the element where it starts counts
    for (const e of document.querySelectorAll('body *')) if (!cands.has(e) && style(e).cursor === 'pointer' && !(e.parentElement && style(e.parentElement).cursor === 'pointer') && !e.closest(CTL)) cands.add(e);
    for (const e0 of cands) {
      if (skipInput(e0) || e0.closest('svg')) continue;
      let e = e0, r = e0.getBoundingClientRect();
      if (!drawn(e0)) {
        e = /^(INPUT|TEXTAREA|SELECT)$/.test(e0.tagName) ? frameOf(e0, r) : fillOf(e0, r);
        if (!e) continue; r = e.getBoundingClientRect(); frames.add(e);
      }
      // a tappable box taller than shape.maxH (a whole card that opens something) is a container, not a control
      if (r.height > S.maxH) { tall.add(e); tall.add(e0); continue; }
      ctlBoxes.add(e);
      if (r.height < S.minH || ignored(e, 'control-shape') || ignored(e0, 'control-shape') || radiusFlagged.has(e)) continue;
      if (rowOf(e, r)) continue;
      if (!shown(e)) continue;
      const rs = rad(e, r);
      if (roundish(r, rs)) continue;
      issues.push({ kind: 'control-shape', severity: S.severity, msg: describe(e0) + (e !== e0 ? ' (frame ' + describe(e) + ')' : '') + ' is not a capsule: radius ' + Math.round(Math.min(...rs)) + 'px at ' + Math.round(r.width) + 'x' + Math.round(r.height) + ' (needs >= ' + (Math.round(r.height / 2 - S.tol)) + 'px, or a circle)', rects: [R(r)] });
    }
    // containers
    const shapedBox = (e) => { if (!drawn(e) || style(e).display === 'contents') return null; const r = e.getBoundingClientRect(); const rs = rad(e, r); if (Math.max(...rs) <= 0.5 || roundish(r, rs)) return null; return { r, rs }; };
    for (const e of document.querySelectorAll('body *')) {
      if (e.closest('svg') || e.tagName === 'svg' || ctlBoxes.has(e) || (cands.has(e) && !tall.has(e))) continue;
      if ((e.matches(CTL) && !tall.has(e)) || style(e).display === 'inline') continue;   // inline code / highlight inside running text is not a box
      const sb = shapedBox(e); if (!sb) continue;
      const { r, rs } = sb;
      if (r.width < S.minBox || r.height < S.minBox) continue;
      if (ignored(e, 'container-radius') || radiusFlagged.has(e) || !shown(e)) continue;
      const ok = new Set(tierVals.map(v => Math.round(v * 10) / 10));
      let outer = null, why = 'tiers ' + tierVals.join('/');
      for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) {
        const ab = shapedBox(a); if (!ab) continue;
        // the inset is the nearest gap to the outer edge; a side that runs past the outer box (scrolled content) does not count
        const ar = ab.r, gaps = [r.left - ar.left, r.top - ar.top, ar.right - r.right, ar.bottom - r.bottom].filter(g => g >= 0);
        const inset = gaps.length ? Math.min(...gaps) : 0;
        outer = Math.max(S.childMin, Math.max(...ab.rs) - inset);
        why += ', or ' + Math.round(outer) + ' inside ' + describe(a) + ' (' + Math.round(Math.max(...ab.rs)) + ' - ' + Math.round(inset) + ', >= ' + S.childMin + ')';
        break;
      }
      const bad = rs.filter(x => x > 0.5 && ![...ok].some(v => Math.abs(v - x) <= S.tol) && !(outer != null && Math.abs(outer - x) <= S.tol));
      if (!bad.length) continue;
      issues.push({ kind: 'container-radius', severity: S.severity, msg: describe(e) + ' corner radius ' + Math.round(bad[0] * 10) / 10 + 'px is not a shape tier (' + why + ')', rects: [R(r)] });
    }
  }

  /* ---------- 8. nested shapes, grouped choices and ancestor clipping ---------- */
  const { concentricTol = 2, concentricMin = 12, insetTol = 2, selectedBgDelta = .06, selectedTextDelta = .10, ancestorClipTol = 2 } = O;
  const surface = e => { const s = style(e); return alphaOf(s.backgroundColor) > 0 || s.backgroundImage !== 'none' || (s.backdropFilter && s.backdropFilter !== 'none'); };
  const insets = (a, b) => [b.left - a.left, b.top - a.top, a.right - b.right, a.bottom - b.bottom];
  const px = n => Math.round(n * 10) / 10;
  const choices = 'button,a[href],label,summary,[role=button],[role=tab],[role=radio],[role=option],[role=menuitemradio],[aria-selected],[aria-pressed],[aria-checked],[aria-current]';
  const markers = '[aria-selected],[aria-pressed],[aria-checked],[aria-current],.on,.sel,.active';
  const required = '[role=tablist],[role=radiogroup]';
  const groups = new Set(document.querySelectorAll(required));
  const boxes = document.querySelectorAll('body *');
  const report = (kind, msg, ...rects) => issues.push({ kind, severity: 'error', msg, rects: rects.map(R) });
  const geometry = (kind, place, detail, ...rects) => issues.push({ kind, severity: 'error', place, msg: place + detail, rects: rects.map(R) });
  const FIELD = 'textarea,input:not([type=hidden]):not([type=checkbox]):not([type=radio]),[contenteditable=true],[contenteditable=""]';
  const tiers = ['card', 'menu', 'sheet', 'alert'].map((k, i) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--r-' + k)) || [22, 24, 30, 36][i]);
  // a painted rounded box is nested in the nearest painted ancestor; unpainted wrappers in between (a flex column of options) do not count
  const nested = new Map();
  const scrolls = a => { const s = style(a); return (/auto|scroll/.test(s.overflowY) && a.scrollHeight > a.clientHeight + 1) || (/auto|scroll/.test(s.overflowX) && a.scrollWidth > a.clientWidth + 1); };
  // The four display rules below only report (severity 'report'); visual_check.py turns hits missing from a
  // --display-baseline report into errors. Glass hits stay reports: a still frame cannot show what scrolls past.
  const note = (kind, msg, ...rects) => issues.push({ kind, severity: 'report', msg, rects: rects.map(R) });
  // The simulated Duo may not receive chrome.layout. Its profile still reserves the column.
  const duo = O.duoColumn !== undefined;
  const ncr = parseFloat(style(document.documentElement).getPropertyValue('--ncr'));
  const limit = VW - (Number.isFinite(ncr) ? ncr : O.duoColumn);
  const placed = el => { for (let p = el; p && p !== document.body; p = p.parentElement) if (style(p).position !== 'static' && style(p).position !== 'relative') return p; return null; };
  // pinned to the screen: a fixed / sticky box (or a page that does not scroll) reached before any scroll container
  const docScrolls = (document.scrollingElement || document.documentElement).scrollHeight > VH + 1;
  const pinned = el => { for (let p = el; p && p !== document.documentElement; p = p.parentElement) { if (p !== el && scrolls(p)) return false; if (/fixed|sticky/.test(style(p).position)) return true; } return !docScrolls; };
  const rows = new Map();
  for (const a of all) {
    const {el, r, cv} = a, control = a.kind === 'control';
    // A control whose positioned box lies wholly inside the column is the column's own (the page draws it there);
    // only where the profile hands the column to native controls (strictControls) is every web control an intruder.
    const own = !O.duoNative && placed(el) && placed(el).getBoundingClientRect().left >= limit - 0.5;
    if (duo && control && r.right > limit && !own)
      note('duo-native-column', describe(el) + ' right ' + px(r.right) + ' exceeds ' + limit, cv);
    if (duo && (control || el.closest('h1,h2,h3,h4,h5,h6,[role=heading],[role=columnheader]')) && pinned(el) &&
        Math.min(r.left, r.top, VW-r.right, VH-r.bottom) < 8)
      note('duo-edge-gap', describe(el) + ' is less than 8px from a screen edge', cv);
    // a toolbar row compares its buttons: text fields (a login field and its show button) and out-of-flow controls take no part
    if (!control || el.matches('input,textarea,select,[contenteditable=true]')) continue;
    let row = el.parentElement.closest('[role=toolbar]');
    if (row && row.getAttribute('aria-orientation') === 'vertical') continue;
    if (!row) {
      for (let p = el.parentElement; p; p = p.parentElement) {
        if (p.childElementCount === 1) continue;
        const ps = style(p);
        if (ps.display.includes('flex') && ps.flexDirection.startsWith('row') && ps.flexWrap === 'nowrap') row = p;
        break;
      }
    }
    if (!row) continue;
    let out = false;
    for (let p = el; p && p !== row; p = p.parentElement) if (/absolute|fixed/.test(style(p).position)) out = true;
    if (out) continue;
    if (!rows.has(row)) rows.set(row, []);
    rows.get(row).push(el);
  }
  for (const [row, controls] of rows) {
    const rects = controls.map(el => el.getBoundingClientRect());
    if (['top','height'].some(key => Math.max(...rects.map(r => r[key])) - Math.min(...rects.map(r => r[key])) > 1))
      note('toolbar-alignment', describe(row) + ' controls differ in top or height by more than 1px', ...rects);
  }
  /* ---------- 8b. a right-hand control column belongs to the Duo only (Sora 11-30: the Duo outer-screen column was
     copied to iPad and desktop widths). Opt-in: visual_check.py sets offDuo on every profile whose name has no "duo".
     At >= railMinWidth (560) a column is the layout script's html.rail, or >= 3 small (<= 64px) controls pinned to the
     screen, stacked one above another near the right edge with their centres in line. ---------- */
  if (O.offDuo === true && VW >= (O.railMinWidth || 560)) {
    const skip = '[role=dialog],[role=alertdialog],[aria-modal=true],dialog[open],[role=menu],[role=listbox],[popover]';
    const cand = all.filter(a => a.kind === 'control' && !ignored(a.el, 'rail') && !a.el.closest(skip) &&
      a.r.right - a.r.left <= 64 && a.r.bottom - a.r.top <= 64 && a.r.left >= VW / 2 && VW - a.r.right <= 100 && pinned(a.el));
    let col = [];
    for (const a of cand) {
      const cx = (a.r.left + a.r.right) / 2;
      const same = cand.filter(b => Math.abs((b.r.left + b.r.right) / 2 - cx) <= 6).sort((x, y) => x.r.top - y.r.top);
      // only an unbroken run counts: neighbours touch or sit <= railMaxGap (24px; the real rail gap is 14px) apart.
      // A top-right button, a floating "back to bottom" and the composer's send button share the right edge but
      // are separate zones (t_0e372dde: 13 false hits on desk/ipad chat and rules screens).
      let run = [];
      for (const b of same) {
        const gap = run.length ? b.r.top - run[run.length - 1].r.bottom : 0;
        if (run.length && (gap < -2 || gap > (O.railMaxGap || 24))) {
          if (gap < -2) continue;
          if (run.length > col.length) col = run;
          run = [];
        }
        run.push(b);
      }
      if (run.length > col.length) col = run;
    }
    if (document.documentElement.classList.contains('rail') || col.length >= 3)
      report('right-rail-off-duo', (col.length >= 3 ? col.length + ' controls stacked in a right-hand column (' +
        col.slice(0, 4).map(a => describe(a.el)).join(', ') + ')' : 'html.rail (layout script put the controls in a right-hand column)') +
        ' at width ' + VW + ': the right-hand control column is only for the Duo', ...col.map(a => a.r));
  }
  if (document.documentElement.hasAttribute('data-glass')) for (const el of boxes) {
    const st = style(el);
    if (!(el.matches('.glass') || (st.backdropFilter && st.backdropFilter !== 'none'))) continue;
    let floating = el;
    while (floating && !['fixed','sticky','absolute'].includes(style(floating).position)) floating = floating.parentElement;
    if (!floating || hiddenChain(el)) continue;
    const c = clipped(el), cv = c && inter(c, VP);
    if (!cv) continue;
    // Inspect only the stack BELOW the glass. A scroll surface, text or media can pass under it;
    // a solid sheet between that content and every probe instead forms an opaque backing.
    const solid = (x,y) => {
      const stack = document.elementsFromPoint(x,y), i = stack.indexOf(el);
      if (i < 0 || coveredBy(el,x,y)) return false;
      for (const e of stack.slice(i+1)) {
        if (scrolls(e) || /^(IMG|VIDEO|CANVAS|SVG)$/i.test(e.tagName) || textEls.has(e)) return false;
        const s = style(e);
        if (s.backgroundImage !== 'none') return false;
        if (alphaOf(s.backgroundColor) === 1) {
          for (let p = e; p; p = p.parentElement) if (+style(p).opacity < 1) return false;
          return true;
        }
      }
      return false;
    };
    if ([.2,.5,.8].every(x => [.2,.5,.8].every(y => solid(cv.left+(cv.right-cv.left)*x, cv.top+(cv.bottom-cv.top)*y))))
      issues.push({ kind: 'glass-opaque-backing', severity: 'report', pending: '待滚动实测', msg: describe(el) + ' sits entirely on an opaque backing', rects: [R(cv)] });
  }
  for (const e of boxes) {
    if (e.closest('svg') || !surface(e)) continue;
    let a = e.parentElement, moving = false;
    while (a && a !== document.body && !surface(a)) { moving = moving || scrolls(a); a = a.parentElement; }
    // content in a scroll area between the two (a card list in a sheet) does not keep its place against the outer corners
    if (!a || a === document.body || moving) continue;
    if (!nested.has(a)) nested.set(a, []);
    nested.get(a).push(e);
  }
  for (const outer of boxes) {
    if (!outer.children.length || outer.closest('svg') || !surface(outer)) continue;
    const ar = outer.getBoundingClientRect(), radii = rad(outer, ar);
    if (!radii.some(r => r > 0) || !shown(outer)) continue;
    const items = [...outer.children].map(e => [e, shown(e)]).filter(([, r]) => r);
    const capsule = radii.every(r => r >= ar.height / 2);
    const usedOuter = rad(outer, ar, true);
    const isRounded = ([e, r]) => surface(e) && rad(e, r).some(x => x > 0);
    const rounded = (nested.get(outer) || []).map(e => [e, shown(e)]).filter(x => x[1] && isRounded(x));
    for (const [e, r] of rounded) {
      const kind = 'concentric-radius';
      if (ignored(e, kind)) continue;
      // the inset is the nearest gap to the outer edge; a side that runs past the outer box (scrolled content) does not count
      const raw = insets(ar, r), gaps = raw.filter(g => g >= 0), inset = gaps.length ? Math.min(...gaps) : 0;
      const inner = rad(e, r, true), top = Math.max(...usedOuter);
      const sides = [[0, 1], [2, 1], [2, 3], [0, 3]];
      const sharesCorner = (x, i) => x > 0 && Math.max(raw[sides[i][0]], raw[sides[i][1]]) < x;
      const needsCapsule = capsule && rad(e, r).some(x => x < r.height / 2);
      // a capsule / circle hugging both ends of one axis (a segment, a selection fill) shares the outer arc
      const fitted = (raw[0] < top && raw[2] < top) || (raw[1] < top && raw[3] < top);
      let expected, bad, most = false;
      if (capsule || (inner.every(x => x >= Math.min(r.width, r.height) / 2 - 1) && fitted)) {
        // corner by corner (TL/TR/BR/BL use L+T, R+T, R+B, L+B): only a corner that sits in the outer corner's arc shares it;
        // a side that sticks out (negative gap) makes the needed arc larger
        expected = usedOuter.map((x, i) => sharesCorner(x, i) ? Math.max(0, x - Math.min(raw[sides[i][0]], raw[sides[i][1]])) : null);
        bad = needsCapsule || inner.some((x, i) => expected[i] != null && Math.abs(x - expected[i]) > concentricTol);
        expected = expected.map(x => x == null ? '–' : x);
      } else if (inner.every(x => x >= Math.min(r.width, r.height) / 2 - 1)) {
        // A capsule inside the square end of a sheet does not share the rounded end's radius.
        if (usedOuter.includes(0) && raw.every(g => g >= 0) && !usedOuter.some(sharesCorner)) continue;
        expected = [top, top, top, top]; most = true;
        bad = inner.some(x => x > top + concentricTol);
      } else {
        // 设计规范 §0.2: a child block = outer - inset, never below concentricMin; a card set in a larger tier (a card in a sheet) keeps its tier.
        // Boxes under 40px (badges, chips) are not child blocks.
        if (r.width < 40 || r.height < 40) continue;
        // An input box set at a window's square end (a composer at the bottom of a card window) has no outer arc to
        // share there: the far corners do not frame it. Only this case; every other block is still judged.
        const end = raw[3] <= raw[1] ? [usedOuter[2], usedOuter[3]] : [usedOuter[0], usedOuter[1]];
        if (end.every(x => x <= 0.5) && (e.matches(FIELD) || e.querySelector(FIELD))) continue;
        expected = inner.map(() => Math.max(top - inset, concentricMin));
        bad = inner.some((x, i) => Math.abs(x - expected[i]) > concentricTol) && !inner.every(x => tiers.some(v => Math.abs(v - x) <= concentricTol && v < top - concentricTol));
      }
      if (bad)
        geometry(kind, `${describe(e, true)} inside ${describe(outer, true)}`, `: radii ${inner.map(px).join('/')}px; expected ${most ? 'at most ' : ''}${expected.map(x => typeof x === 'number' ? px(x) : x).join('/')}px (TL/TR/BR/BL)${needsCapsule ? ` and a capsule (declared radius ≥ ${px(r.height / 2)}px)` : ''}`, r, ar);
    }
    const kind = 'symmetric-inset';
    // out-of-flow children (an absolute / fixed decoration, a sliding highlight) take no part in the row's layout
    const row = items.filter(([e]) => !/^(absolute|fixed)$/.test(style(e).position));
    if (row.length < 2 || !row.some(isRounded) || row.some(([e]) => !e.matches(choices) || ignored(e, kind))) continue;
    const gaps = row.map(([, r]) => insets(ar, r));
    const [l, t, r, b] = gaps[0].map((_, i) => Math.min(...gaps.map(g => g[i])));
    if (Math.abs(l - r) > insetTol || Math.abs(t - b) > insetTol)
      report(kind, `${describe(outer)}: group insets L/R ${px(l)}/${px(r)}px, T/B ${px(t)}/${px(b)}px`, ar, ...row.map(([, r]) => r));
  }

  // Resolve CSS colors to sRGB, then composite color fills through the ancestor chain.
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const color = css => {
    ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = css; ctx.fillRect(0, 0, 1, 1);
    return Array.from(ctx.getImageData(0, 0, 1, 1).data, v => v / 255);
  };
  const blend = ([r, g, b, a], under) => [r, g, b].map((v, i) => v * a + under[i] * (1 - a));
  const backgrounds = new Map();
  const bg = e => {
    if (!e) return style(document.documentElement).colorScheme === 'dark' ? [0, 0, 0] : [1, 1, 1];
    if (!backgrounds.has(e)) backgrounds.set(e, blend(color(style(e).backgroundColor), bg(e.parentElement)));
    return backgrounds.get(e);
  };
  const lum = rgb => rgb.reduce((sum, v, i) => sum + [0.2126, 0.7152, 0.0722][i] * (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4), 0);
  const selected = e => {
    for (const k of ['aria-selected', 'aria-pressed', 'aria-checked', 'aria-current']) {
      const v = e.getAttribute(k);
      if (v !== null) return k === 'aria-current' ? !!v && v !== 'false' : v === 'true';
    }
    return e.matches('.on,.sel,.active') || e.matches('input[type=radio]:checked');
  };
  for (const e of document.querySelectorAll(markers)) if (e.matches(choices)) groups.add(e.closest(required) || e.parentElement);
  for (const group of groups) {
    const kind = 'selected-distinct';
    if (ignored(group, kind) || !shown(group)) continue;
    const semantic = group.matches(required);
    const role = group.matches('[role=tablist]') ? '[role=tab]' : '[role=radio],input[type=radio]';
    const items = (semantic ? [...group.querySelectorAll(role)].filter(e => e.closest(required) === group) : [...group.children].filter(e => e.matches(choices)))
      .filter(e => !hiddenChain(e) && e.getBoundingClientRect().width > 0);
    const on = items.filter(selected), off = items.filter(e => !on.includes(e));
    if (semantic && !on.length) report(kind, describe(group) + ' has no selected item', group.getBoundingClientRect());
    for (const a of on) for (const b of off) {
      if (ignored(a, kind) || ignored(b, kind) || !shown(a) || !shown(b)) continue;
      const A = style(a), B = style(b), ba = bg(a), bb = bg(b);
      const dBg = Math.abs(lum(ba) - lum(bb));
      const ta = blend(color(A.color), ba), tb = blend(color(B.color), bb);
      const dText = Math.max(...ta.map((v, i) => Math.abs(v - tb[i])));
      if (dBg < selectedBgDelta && A.fontWeight === B.fontWeight && dText < selectedTextDelta)
        report(kind, `${describe(a)} vs ${describe(b)}: background Δ${px(100 * dBg)}%, text Δ${px(100 * dText)}%, same weight (${A.fontWeight})`, a.getBoundingClientRect(), b.getBoundingClientRect());
    }
  }

  const clips = /^(hidden|clip|auto|scroll)$/;
  for (const e of boxes) {
    const kind = 'clipped-by-ancestor';
    if (e.ownerSVGElement || ignored(e, kind) || hiddenChain(e)) continue;
    const r = e.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || !inter(r, VP)) continue;
    let v = rectOf(r), positioned = e;
    for (let a = e.parentElement; a && a !== document.documentElement; a = a.parentElement) {
      const s = style(a);
      const p = style(positioned).position;
      if (p === 'absolute' && a !== positioned.offsetParent && a !== document.body) continue;
      if (p === 'fixed' && s.transform === 'none' && s.filter === 'none' && (!s.backdropFilter || s.backdropFilter === 'none') && s.perspective === 'none' && !/paint|layout|strict|content/.test(s.contain)) continue;
      positioned = a;
      const x = clips.test(s.overflowX), y = clips.test(s.overflowY);
      if ((!x && !y) || !a.clientWidth || !a.clientHeight) continue;
      const ar = a.getBoundingClientRect(), sx = a.offsetWidth ? ar.width / a.offsetWidth : 1, sy = a.offsetHeight ? ar.height / a.offsetHeight : 1;
      let left = ar.left + a.clientLeft * sx, top = ar.top + a.clientTop * sy;
      let right = left + a.clientWidth * sx, bottom = top + a.clientHeight * sy;
      // CSS Overflow §3.2: with overflow:clip the clip edge is the overflow-clip-margin box (padding-box by default) grown
      // by its length; Chromium applies it only when both axes are clip (measured on the DS920+ Chromium, 2026-11-25)
      if (s.overflowX === 'clip' && s.overflowY === 'clip') {
        const m = s.overflowClipMargin || '', box = (m.match(/(content|border)-box/) || [])[1], len = parseFloat(m.replace(/[a-z-]+-box/, '')) || 0;
        const [l, t, rr, b] = box === 'content' ? ['paddingLeft', 'paddingTop', 'paddingRight', 'paddingBottom'].map(k => -parseFloat(s[k]))
          : box === 'border' ? ['borderLeftWidth', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth'].map(k => parseFloat(s[k])) : [0, 0, 0, 0];
        left -= (l + len) * sx; top -= (t + len) * sy; right += (rr + len) * sx; bottom += (b + len) * sy;
      }
      const dx = x ? Math.max(0, left - v.left, v.right - right) : 0;
      const dy = y ? Math.max(0, top - v.top, v.bottom - bottom) : 0;
      const scrollX = /auto|scroll/.test(s.overflowX) && a.scrollWidth > a.clientWidth;
      const scrollY = /auto|scroll/.test(s.overflowY) && a.scrollHeight > a.clientHeight;
      const hiddenX = dx > ancestorClipTol && scrollX && (s.scrollbarWidth === 'none' || getComputedStyle(a, '::-webkit-scrollbar').display === 'none');
      const badX = dx > ancestorClipTol && (!scrollX || hiddenX), badY = dy > ancestorClipTol && !scrollY;
      if ((badX || badY) && inter(v, VP))
        geometry(kind, `${describe(e, true)} cut by ${describe(a, true)}`, ` (${[badX && `${px(dx)}px horizontal`, badY && `${px(dy)}px vertical`].filter(Boolean).join(', ')})`, r, ar);
      v = inter(v, { left: x ? left : -Infinity, right: x ? right : Infinity, top: y ? top : -Infinity, bottom: y ? bottom : Infinity });
      if (!v) break;
    }
  }

  const stateClass = /^(on|sel|selected|act|active|cur|current|hold|open|show|press|pressed)$/;
  const path = (el) => {
    const parts = [];
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      if (e.id && !/\d{3,}/.test(e.id)) { parts.unshift('#' + CSS.escape(e.id)); break; }
      const s = e.localName + [...e.classList].filter(c => !stateClass.test(c)).sort().map(c => '.' + CSS.escape(c)).join('');
      let n = 1;
      for (let p = e.previousElementSibling; p; p = p.previousElementSibling) if (p.matches(s)) n++;
      parts.unshift(`${s}:nth-child(${n} of ${s})`);
    }
    return parts.join(' > ');
  };

  /* ---------- Kit registration (configured by the runner) ---------- */
  if (O.kitDetect) {
    const registered = O.kitDetect.join(',');
    const entryIds = new Set(O.kitEntryIds);
    const found = all.filter(a => a.kind === 'control');
    for (const e of document.querySelectorAll('body *')) {
      if (e.matches(IA) || hiddenChain(e) || (registered && e.closest(registered))) continue;
      const r = e.getBoundingClientRect();
      if (visuallyHidden(e, r)) continue;
      if (!e.matches('[role=slider],[onclick]')) {
        if (style(e).cursor !== 'pointer' || (e.parentElement && style(e.parentElement).cursor === 'pointer') || !drawn(e)) continue;
        if (!rad(e, r).every(px => px >= r.height / 2 - 1)) continue;
      }
      const c = clipped(e, r), cv = c && inter(c, VP);
      if (cv && visibleFraction(e, cv).n) found.push({el: e, cv});
    }
    for (const {el, cv} of found) {
      if (registered && el.closest(registered)) continue;
      // Match the board's ticket face itself, not the controls assembled inside it.
      if (entryIds.has('ui.card') && entryIds.has('ui.ticket-list') &&
          el.matches('#cbk > section.cbkc > .cbkcs > div.cbk1[role="button"][aria-haspopup="dialog"][data-cbtix^="T-"]')) continue;
      // A catalog entry is rendered as a list row, not as the component it describes.
      if (entryIds.has(el.dataset.kit) && el.matches('#kitlist .grp.kit-l > button.li[data-kit]')) continue;
      const sel = path(el);
      issues.push({kind: 'kit-unregistered', severity: 'error', sel, msg: `未登记控件：${sel}`, rects: [R(cv)]});
    }
  }

  /* ---------- Undefined vars in winning color declarations ---------- */
  const colorBox = (el, r) => {
    if (hiddenChain(el)) return null;
    const c = clipped(el, r), cv = c && inter(c, VP);
    return cv && visibleFraction(el, cv).n ? cv : null;
  };

  /* ---------- WCAG 1.4.3 contrast: text to measure. The runner reads the backdrop from the
     rendered pixels with the glyphs hidden, so pseudo-elements, backdrop filters, gradients and
     images count as painted (visual_check.py: contrast_issues). ---------- */
  const colors = new Map();
  const pixel = document.createElement('canvas');
  pixel.width = pixel.height = 1;
  const colorCtx = pixel.getContext('2d', {willReadFrequently: true, colorType: 'float16'});
  function rgba(value) {
    if (colors.has(value)) return colors.get(value);
    const rgb = /^rgba?\(([\d.,\s]+)\)$/.exec(value);
    let res;
    if (rgb) {
      const [r, g, b, a = 1] = rgb[1].split(',').map(Number);
      res = [r / 255, g / 255, b / 255, a];
    } else {
      colorCtx.clearRect(0, 0, 1, 1);
      colorCtx.fillStyle = value;
      colorCtx.fillRect(0, 0, 1, 1);
      // WebKit ignores colorType/pixelFormat float16 and returns 0-255 bytes: scale those to 0-1 too (e040)
      const px = colorCtx.getImageData(0, 0, 1, 1, {pixelFormat: 'rgba-float16'}).data;
      res = px instanceof Uint8ClampedArray ? Array.from(px, v => v / 255) : [...px];
    }
    colors.set(value, res);
    return res;
  }
  const contrast = [];
  const notText = /^[\s\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Co}\u200d\ufe0f]*$/u;
  const glassCovers = new Map();
  function paintsOverText(e) {
    if (painted(e)) return true;
    if (!e.matches(IA) || hiddenChain(e)) return false;
    if (!glassCovers.has(e)) {
      const p = getComputedStyle(e, '::before');
      glassCovers.set(e, p.content !== 'none' && p.position === 'absolute'
        && [p.top, p.right, p.bottom, p.left].every(v => v === '0px')
        && ((p.backdropFilter && p.backdropFilter !== 'none') || (p.webkitBackdropFilter && p.webkitBackdropFilter !== 'none')));
    }
    return glassCovers.get(e);
  }
  function contrastTarget(el, r, textStyle, rects) {
    const cv = colorBox(el, r);
    if (!cv || el.closest(':disabled') || el.closest('svg')) return;
    const fill = textStyle.webkitTextFillColor || textStyle.color;
    let alpha = rgba(fill)[3] * (textStyle !== style(el) ? Number(textStyle.opacity) : 1), why = null;
    for (let e = el; e; e = e.parentElement) {
      const s = style(e);
      alpha *= Number(s.opacity);
      // These change the text and its backdrop together after painting: the computed text color is not what shows.
      if (s.filter !== 'none') why = 'filter';
      else if (s.mixBlendMode !== 'normal') why = 'mix-blend-mode';
      else if ([s.backgroundClip, s.webkitBackgroundClip].includes('text')) why = 'background-clip:text';
    }
    if (!alpha) return;                                   // transparent text is not shown
    // A glass control can paint its entire face on ::before. Text wholly behind
    // it is not foreground; the separate under-bar check handles bleed-through.
    const parts = rects.map(x => inter(x, cv)).filter(x => x && x.right - x.left >= 1 && x.bottom - x.top >= 1
      && visibleFraction(el, x, paintsOverText).n);
    if (!parts.length) return;
    const size = parseFloat(textStyle.fontSize);
    const minimum = size >= 24 || (Number(textStyle.fontWeight) >= 700 && size >= 18.6667) ? 3 : 4.5;
    const sel = path(el) || 'body';
    contrast.push({sel, fg: [...rgba(fill).slice(0, 3), alpha], minimum, why, rects: parts.map(R), box: R(cv)});
  }
  for (const [el, box] of textEls) {
    if (el.tagName === 'TEXTAREA' || /icon|symbol/i.test(style(el).fontFamily)) continue;
    const rects = [];
    for (const n of el.childNodes) {
      if (n.nodeType !== 3 || notText.test(n.textContent)) continue;
      const rg = document.createRange(); rg.selectNodeContents(n);
      rects.push(...[...rg.getClientRects()].filter(x => x.width > 0 && x.height > 0));
    }
    if (rects.length) contrastTarget(el, box, style(el), rects);
  }
  for (const el of document.querySelectorAll('input:not([type]),input:is([type=text],[type=search],[type=email],[type=password],[type=url],[type=tel],[type=number]),textarea,select')) {
    const r = el.getBoundingClientRect(), s = style(el), px = (v) => parseFloat(v) || 0;
    const content = {left: r.left + px(s.borderLeftWidth) + px(s.paddingLeft), right: r.right - px(s.borderRightWidth) - px(s.paddingRight),
      top: r.top + px(s.borderTopWidth) + px(s.paddingTop), bottom: r.bottom - px(s.borderBottomWidth) - px(s.paddingBottom)};
    if (el.value) contrastTarget(el, r, s, [content]);
    else if (el.placeholder) contrastTarget(el, r, getComputedStyle(el, '::placeholder'), [content]);
  }

  /* ---------- Undefined vars in winning color declarations ---------- */
  const borderColors = ['top', 'right', 'bottom', 'left'].map(side => `border-${side}-color`);
  const colorProps = {
    color: ['color'], background: ['background-color'], 'background-color': ['background-color'],
    border: borderColors, 'border-color': borderColors,
  };
  for (const prop of borderColors) {
    colorProps[prop] = [prop];
    colorProps[prop.replace('-color', '')] = [prop];
  }
  // Tokenize as a custom property so Typed OM exposes var() references inside shorthands too.
  function missingVars(tokens, computed) {
    const missing = [];
    for (const token of tokens) {
      if (typeof token === 'string' || computed.has(token.variable)) continue;
      missing.push(...(token.fallback ? missingVars(token.fallback, computed) : [token.variable]));
    }
    return missing;
  }
  const usesVar = /var\(/i;
  function checkDeclarations(declarations, elements, inline) {
    if (!usesVar.test(declarations.cssText)) return;
    for (const [prop, longhands] of Object.entries(colorProps)) {
      const value = declarations.getPropertyValue(prop);
      if (!usesVar.test(value)) continue;
      const tokens = CSSStyleValue.parse('--visual-check', value);
      const candidates = [];
      for (const el of elements()) {
        const computed = style(el), missing = missingVars(tokens, el.computedStyleMap());
        if (!missing.length) continue;
        const r = el.getBoundingClientRect();
        const cv = (r.width && r.height) ? colorBox(el, r) : null;
        if (!cv) continue;
        candidates.push({el, missing, before: longhands.map(p => computed.getPropertyValue(p)), cv});
      }
      if (!candidates.length) continue;
      // Ask Chromium which declaration wins instead of reimplementing the cascade.
      const used = new Set(candidates.flatMap(c => c.before));
      let marker, n = 0x010203;
      do { marker = `rgb(${n >> 16 & 255}, ${n >> 8 & 255}, ${n & 255})`; n++; } while (used.has(marker));
      const original = inline && inline.getAttribute('style');
      const priority = declarations.getPropertyPriority(prop);
      try {
        declarations.setProperty(prop, marker, priority);
        for (const {el, missing, cv} of candidates) {
          const won = longhands.find(p => style(el).getPropertyValue(p) === marker);
          if (!won) continue;
          const property = won.startsWith('border-') ? 'border-color' : won;
          const sel = path(el) || 'body';
          for (const name of missing) issues.push({kind: 'undefined-color-var', severity: 'error',
            sel, var: name, property, msg: `未定义的颜色变量 ${name}（${property}）：${sel}`, rects: [R(cv)]});
        }
      } finally {
        if (inline) inline.setAttribute('style', original);
        else declarations.setProperty(prop, value, priority);
      }
    }
  }
  function checkSheet(sheet) {
    if (sheet.disabled) return;
    let rules;
    try { rules = sheet.cssRules; } catch (e) { if (e.name === 'SecurityError') return; throw e; }
    checkColorRules(rules);
  }
  function checkColorRules(rules, parent) {
    for (const rule of rules) {
      if (rule instanceof CSSImportRule) { if (rule.styleSheet) checkSheet(rule.styleSheet); continue; }
      const selector = rule.selectorText ? (parent ? rule.selectorText.replaceAll('&', `:is(${parent})`) : rule.selectorText) :
        rule.constructor.name === 'CSSNestedDeclarations' ? parent : null;
      if (selector) checkDeclarations(rule.style, () => document.querySelectorAll(selector));
      if (rule.cssRules) checkColorRules(rule.cssRules, selector || parent);
    }
  }
  for (const sheet of [...document.styleSheets, ...document.adoptedStyleSheets]) checkSheet(sheet);
  for (const el of document.querySelectorAll('[style*="var(" i]')) {
    if (el.style) checkDeclarations(el.style, () => [el], el);
  }

  force.remove();
  // de-duplicate identical messages
  const out = [], key = new Set();
  for (const i of issues) {
    // Geometry emits once per element/ancestor pair; identical siblings still count separately.
    if (i.place) { out.push(i); continue; }
    const k = i.kind + i.msg;
    if (!key.has(k)) { key.add(k); out.push(i); }
  }
  return { issues: out, veil, contrast, stats: { controls: all.filter(a => a.kind === 'control').length, texts: all.filter(a => a.kind === 'text').length, viewport: [VW, VH], scrollWidth: se.scrollWidth } };
}
