#!/usr/bin/env python3
"""visual-check: find hard display defects (overlapping controls/text, clipped text,
sideways scrolling, things sticking out of the window, small tap targets) in a web app,
for every page state x screen size described in a config file.

    python3 visual_check.py CONFIG.json [--out DIR] [--profile P ...] [--state S ...]
                            [--jobs N] [--strict] [--list]

Exit code: 0 = no errors (warnings allowed unless --strict), 1 = errors found,
2 = a state could not be reached (step failed) or the config is broken.
See README.md for the config format.
"""
import argparse
import concurrent.futures as cf
import fnmatch
import glob
import html
import json
import math
import os
import re
import subprocess
import sys
import time
import urllib.parse
from pathlib import Path

HERE = os.path.dirname(os.path.abspath(__file__))
CHECKS_JS = (Path(HERE) / "checks.js").read_text(encoding="utf-8")


# ----------------------------------------------------------------- config

def expand(v, extra=None):
    """${VAR} / ${VAR:-default} from the environment (and `extra`), recursively."""
    if isinstance(v, str):
        def rep(m):
            name, dflt = m.group(1), m.group(3)
            if extra and name in extra:
                return str(extra[name])
            return os.environ.get(name, dflt if dflt is not None else "")
        return re.sub(r"\$\{([A-Za-z_][A-Za-z0-9_]*)(:-([^}]*))?\}", rep, v)
    if isinstance(v, list):
        return [expand(x, extra) for x in v]
    if isinstance(v, dict):
        return {k: expand(x, extra) for k, x in v.items()}
    return v


def load_config(path) -> dict:
    with open(path, encoding="utf-8") as f:
        text = f.read()
    if path.endswith((".yaml", ".yml")):
        try:
            import yaml  # optional
        except ImportError:
            sys.exit("config is YAML but PyYAML is not installed; use JSON or pip install pyyaml")
        cfg = yaml.safe_load(text)
    else:
        cfg = json.loads(text)
    cdir = os.path.dirname(os.path.abspath(path))
    cfg = expand(cfg, {"CONFIG_DIR": cdir})
    if not isinstance(cfg, dict):
        raise ValueError("visual-check config must be an object")
    cfg["_dir"] = cdir
    return cfg


def chromium_path(cfg):
    exe = (cfg.get("browser") or {}).get("executable") or ""
    if exe:
        return exe
    for pat in ("~/Library/Caches/ms-playwright/chromium_headless_shell-*/chrome-*/chrome-headless-shell",
                "~/.cache/ms-playwright/chromium_headless_shell-*/chrome-*/chrome-headless-shell"):
        c = sorted(glob.glob(os.path.expanduser(pat)))
        if c:
            return c[-1]
    return None  # let playwright pick its default


def browser_engine(cfg, states):
    glass = [st["name"] for st in states if st.get("requires_webkit")]
    engine = (cfg.get("browser") or {}).get("engine", "webkit" if glass else "chromium")
    if glass and engine != "webkit":
        raise ValueError(f"{', '.join(glass)} requires WebKit, not {engine}")
    if engine not in ("chromium", "webkit"):
        raise ValueError(f"unsupported browser.engine: {engine}")
    return engine


def require_webkit(browser):
    if browser.browser_type.name != "webkit":
        raise ValueError(f"Glass display checks require WebKit, got {browser.browser_type.name}")


def pick(items, wanted):
    if not wanted:
        return items
    return [x for x in items if any(fnmatch.fnmatch(x, w) for w in wanted)]


def state_profiles(state, profiles):
    """profiles a state applies to: list of names / globs / 'tag:xxx'."""
    sel = state.get("profiles") or ["*"]
    out = []
    for name, p in profiles.items():
        for s in sel:
            neg = s.startswith("!")
            s2 = s[1:] if neg else s
            hit = (s2.startswith("tag:") and s2[4:] in (p.get("tags") or [])) or fnmatch.fnmatch(name, s2)
            if hit and not neg and name not in out:
                out.append(name)
            if hit and neg and name in out:
                out.remove(name)
    return out


def merge_rules(*rs):
    out = {}
    for r in rs:
        for k, v in (r or {}).items():
            if isinstance(v, list):
                out[k] = (out.get(k) or []) + v
            else:
                out[k] = v
    return out


def with_query(url, q):
    if not q:
        return url
    u = urllib.parse.urlsplit(url)
    sep = "&" if u.query else ""
    return urllib.parse.urlunsplit((u.scheme, u.netloc, u.path, u.query + sep + q.lstrip("?&"), u.fragment))


# ----------------------------------------------------------------- running

class StepError(Exception):
    pass


class PreconditionError(StepError):
    pass


def assert_state(page, checks):
    for check in checks or []:
        label = check["name"]
        try:
            actual = page.evaluate(check["eval"])
        except Exception as e:
            raise PreconditionError("未到达／前置不满足: " + label) from e
        if actual != check.get("expected", True):
            raise PreconditionError("未到达／前置不满足: " + label)


def run_steps(page, steps, base, prof, cfg, secrets):
    for st in steps or []:
        if "when" in st and not page.evaluate(st["when"]):
            continue
        if "if_visible" in st and not page.evaluate(
                "s=>[...document.querySelectorAll(s)].some(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&r.right>0&&r.left<innerWidth&&getComputedStyle(e).visibility!=='hidden'})", st["if_visible"]):
            continue
        try:
            do_step(page, st, base, prof, cfg, secrets)
        except PreconditionError:
            raise
        except Exception as e:  # noqa
            if st.get("optional"):
                continue
            raise StepError("%s: %s" % (json.dumps({k: v for k, v in st.items() if k != "value"}, ensure_ascii=False), str(e).splitlines()[0]))


def fill_secrets(s, secrets):
    if not isinstance(s, str):
        return s
    for k, v in secrets.items():
        s = s.replace("{" + k + "}", str(v))
    return s


def do_step(page, st, base, prof, cfg, secrets):
    wait = st.get("wait", cfg.get("step_wait_ms", 400))
    if "assert" in st:
        assert_state(page, st["assert"])
    elif "goto" in st:
        url = st["goto"] if st["goto"].startswith("http") else base.rstrip("/") + st["goto"]
        page.goto(with_query(url, prof.get("query")), wait_until="load")
        wait = st.get("wait", cfg.get("goto_wait_ms", 1500))
    elif "click" in st:
        loc = page.locator(st["click"])
        loc = loc.nth(st.get("nth", 0)) if st.get("nth", 0) >= 0 else loc.last
        loc.click(timeout=st.get("timeout", 5000), force=st.get("force", False), button=st.get("button", "left"))
    elif "click_text" in st:
        page.get_by_text(st["click_text"], exact=st.get("exact", False)).first.click(timeout=st.get("timeout", 5000))
    elif "fill" in st:
        page.locator(st["fill"]).first.fill(fill_secrets(st.get("value", ""), secrets))
    elif "press" in st:
        page.keyboard.press(st["press"])
    elif "eval" in st:
        page.evaluate(st["eval"])
    elif "wait_for" in st:
        page.locator(st["wait_for"]).first.wait_for(state=st.get("state", "visible"), timeout=st.get("timeout", 8000))
    elif "scroll" in st:
        page.evaluate("([s,x,y])=>{const e=s?document.querySelector(s):document.scrollingElement;e.scrollTo(x||0,y||0)}",
                      [st.get("scroll"), st.get("x", 0), st.get("y", 0)])
    elif "hover" in st:
        page.locator(st["hover"]).first.hover()
    elif "run" in st:
        env = dict(os.environ)
        env.update({k: str(v) for k, v in (st.get("env") or {}).items()})
        r = subprocess.run(st["run"], shell=isinstance(st["run"], str), env=env, capture_output=True, text=True, timeout=st.get("timeout", 60))
        if r.returncode != 0:
            raise StepError("command failed (%d): %s" % (r.returncode, (r.stderr or r.stdout).strip()[:200]))
    elif "sleep" in st:
        wait = st["sleep"]
    if wait:
        page.wait_for_timeout(wait)


def do_login(page, cfg, base, prof, secrets):
    lg = cfg.get("login") or {}
    kind = lg.get("kind", "request")
    if kind == "request":
        body = {k: fill_secrets(v, secrets) for k, v in (lg.get("body") or {}).items()}
        headers = {k: fill_secrets(v, dict(secrets, base_url=base)) for k, v in (lg.get("headers") or {}).items()}
        r = page.request.fetch(base.rstrip("/") + lg["path"], method=lg.get("method", "POST"), data=body, headers=headers)
        if r.status >= 400:
            raise StepError("login request failed with HTTP %d" % r.status)
    elif kind == "steps":
        run_steps(page, lg.get("steps"), base, prof, cfg, secrets)
    else:
        raise StepError("unknown login kind " + kind)


def annotate(src, dst, issues, scale):
    from PIL import Image, ImageDraw
    im = Image.open(src).convert("RGB")
    d = ImageDraw.Draw(im)
    for n, i in enumerate(issues, 1):
        col = (230, 30, 30) if i["severity"] == "error" else (240, 150, 0)
        rects = i.get("rects") or []
        for k, r in enumerate(rects):
            x, y, w, h = [v * scale for v in r]
            d.rectangle([x, y, x + w, y + h], outline=col, width=max(2, int(scale * 1.5)) if k == 0 else max(1, int(scale)))
        if i.get("focus"):
            x, y, w, h = [v * scale for v in i["focus"]]
            d.rectangle([x, y, x + w, y + h], fill=None, outline=(255, 0, 255), width=max(2, int(scale * 2)))
        if rects:
            x, y = rects[0][0] * scale, rects[0][1] * scale
            d.rectangle([x, max(0, y - 14 * scale), x + 16 * scale, max(0, y - 14 * scale) + 14 * scale], fill=col)
            d.text((x + 3 * scale, max(0, y - 14 * scale) + 1), str(n), fill=(255, 255, 255))
    im.save(dst)


def run_hook(cfg, hook):
    """setup / teardown: {"profile": name, "steps": [...]} run once, outside the matrix."""
    if not hook:
        return
    from playwright.sync_api import sync_playwright
    prof = cfg["profiles"][hook.get("profile") or next(iter(cfg["profiles"]))]
    secrets = load_secrets(cfg)
    vp = prof.get("viewport", [1280, 800])
    with sync_playwright() as pw:
        br = pw.chromium.launch(executable_path=chromium_path(cfg), args=list((cfg.get("browser") or {}).get("args") or []))
        ctx = br.new_context(viewport={"width": vp[0], "height": vp[1]}, is_mobile=bool(prof.get("mobile")),
                             locale=(cfg.get("browser") or {}).get("locale") or "en-US")
        page = ctx.new_page()
        if hook.get("login", True) and cfg.get("login"):
            page.goto(cfg["base_url"])
            do_login(page, cfg, cfg["base_url"], prof, secrets)
        run_steps(page, hook.get("steps"), cfg["base_url"], prof, cfg, secrets)
        br.close()


def load_secrets(cfg):
    lg = cfg.get("login") or {}
    if lg.get("credentials_file") and os.path.exists(lg["credentials_file"]):
        with open(lg["credentials_file"], encoding="utf-8") as f:
            return json.load(f)
    return {}


VEIL_CSS = ('[data-vc-veil="%s"],[data-vc-veil="%s"] *{color:transparent!important;-webkit-text-fill-color:transparent!important;'
            'text-shadow:none!important;caret-color:transparent!important}')


def veil_legibility(page, cand, scale):
    """How readable the content's glyphs still are inside the bar band: render the band with the
    content's text shown and hidden, and measure the sharp edges in the difference. Text that a scroll
    edge effect has blurred and faded leaves only a soft smudge (few strong edges)."""
    from io import BytesIO
    from PIL import Image, ImageChops, ImageFilter
    x, y, w, h = cand["region"]
    box = (int(x * scale), int(y * scale), int((x + max(1, w)) * scale), int((y + max(1, h)) * scale))
    # whole-window captures cropped afterwards: a clipped capture can skip backdrop filters
    a = Image.open(BytesIO(page.screenshot())).convert("L").crop(box)
    handle = page.add_style_tag(content=VEIL_CSS % (cand["id"], cand["id"]))
    page.wait_for_timeout(60)
    b = Image.open(BytesIO(page.screenshot())).convert("L").crop(box)
    handle.evaluate("e => e.remove()")
    page.wait_for_timeout(30)
    if os.environ.get("VC_VEIL_DEBUG"):
        base = os.path.join(os.environ["VC_VEIL_DEBUG"], "veil-%s-%d-%d" % (cand["id"], x, y))
        a.save(base + "-shown.png"); b.save(base + "-hidden.png")
    d = ImageChops.difference(a, b).filter(ImageFilter.FIND_EDGES)
    hist = d.histogram()
    strong = sum(hist[48:])                       # pixels with a sharp glyph edge left in the difference
    return strong / float(scale * scale)          # in CSS px^2, independent of the device scale


def veil_issues(page, cands, rules, scale):
    limit = float(rules.get("veilMaxEdge", 20))
    out, seen = [], set()
    for c in cands[:60]:
        k = (c["a"], c["b"])
        if k in seen:
            continue
        seen.add(k)
        try:
            v = veil_legibility(page, c, scale)
        except Exception as e:  # noqa
            out.append({"kind": "under-bar-legible", "severity": "error", "msg": c["a"] + "  under  " + c["b"] + "  (could not measure: %s)" % str(e)[:80], "rects": c["rects"], "focus": c["region"]})
            continue
        c["legible"] = round(v, 1)
        if v > limit:
            out.append({"kind": "under-bar-legible", "severity": "error",
                        "msg": c["a"] + "  readable under  " + c["b"] + "  (%d px of sharp glyph edges, limit %d)" % (round(v), limit),
                        "rects": c["rects"], "focus": c["region"]})
    return out


# Glyphs only: currentColor (borders, icons, tinted fills) stays, so the hidden frame is the text's real backdrop.
CONTRAST_HIDE = ("*,*::before,*::after,*::marker{-webkit-text-fill-color:transparent!important;-webkit-text-stroke-color:transparent!important;"
                 "text-shadow:none!important;text-decoration-color:transparent!important;text-emphasis-color:transparent!important;"
                 "caret-color:transparent!important;transition:none!important}"
                 "::placeholder{color:transparent!important;-webkit-text-fill-color:transparent!important}")
CONTRAST_HOLD = "*,*::before,*::after{transition:none!important}"
PAINTED = "() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))"


def _luminance(c):
    lin = [v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in (min(1.0, max(0.0, x)) for x in c[:3])]
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]


def _worst_contrast(back, glyph_mask, boxes, fg):
    """Worst ratio of the ink fg over the hidden-glyph frame at the glyph pixels of each box
    (the whole box where that box has no glyph pixels)."""
    worst = None
    for box in boxes:
        sample = back.crop(box)
        glyphs = glyph_mask.crop(box)
        if glyphs.getbbox():
            sample = sample.convert("RGBA")
            sample.putalpha(glyphs)
            cols = [c[:3] for _, c in sample.getcolors(sample.width * sample.height) if c[3] == 255]
        else:
            cols = [c for _, c in sample.getcolors(sample.width * sample.height)]
        for c in cols:
            bg = [v / 255 for v in c]
            lb = _luminance(bg)
            lf = _luminance([fg[i] * fg[3] + bg[i] * (1 - fg[3]) for i in range(3)])
            ratio = (max(lf, lb) + 0.05) / (min(lf, lb) + 0.05)
            if worst is None or ratio < worst[0]:
                worst = (ratio, c)
    return worst


def _overlaps(a, b):
    return a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]


def contrast_issues(page, targets, scale):
    """Measure the real backdrop at glyph positions located by black and white probe fills.
    Comparing the probe frames finds glyphs even where the original ink matches the backdrop.
    Use the worst contrast with the original ink; a line box with no glyphs falls back to its whole sample.
    The first probe inks all text at once, so a box can catch a neighbour's glyphs. A target that
    would fail is probed again with only its own text inked (targets with overlapping boxes in
    separate rounds) and judged on that. A moving backdrop, text drawn through a filter or blend
    mode, or text whose probe changes no pixel in any of its boxes (masked out, e.g. a mask-image
    fade under a bar, or covered) remains undetermined."""
    from io import BytesIO
    from PIL import Image, ImageChops
    if not targets:
        return [], []
    cut = lambda im: im.convert("L").point(lambda v: 255 if v > 8 else 0)
    shot = lambda: Image.open(BytesIO(page.screenshot())).convert("RGB")
    inked = lambda css, ink: css.replace("-webkit-text-fill-color:transparent", f"-webkit-text-fill-color:{ink}")
    issues, undetermined, suspects = [], [], []
    not_painted = "text not painted (masked or covered)"
    handle = page.add_style_tag(content=CONTRAST_HIDE)
    try:
        page.wait_for_timeout(60)
        h1 = shot()
        page.wait_for_timeout(120)
        probe = []
        for ink in ("black", "white"):
            # Change only the glyph fill, never color (which can also paint the backdrop).
            handle.evaluate("(e, css) => { e.textContent = css; }", inked(CONTRAST_HIDE, ink))
            page.evaluate(PAINTED)
            probe.append(shot())
        handle.evaluate("(e, css) => { e.textContent = css; }", CONTRAST_HIDE)
        # The compositor can still show the previous ink on translucent layers immediately
        # after the style update; compare two painted hidden frames, not a probe frame.
        page.evaluate(PAINTED)
        h2 = shot()
        mask = cut(ImageChops.difference(*probe))
        for t in targets:
            if t.get("why"):
                undetermined.append({"sel": t["sel"], "why": t["why"], "rects": [t["box"]]})
                continue
            boxes = [(int(x * scale), int(y * scale), int((x + max(1, w)) * scale), int((y + max(1, h)) * scale))
                     for x, y, w, h in t["rects"]]
            if any(cut(ImageChops.difference(h1.crop(b), h2.crop(b))).getbbox() for b in boxes):
                undetermined.append({"sel": t["sel"], "why": "backdrop changes between frames", "rects": [t["box"]]})
                continue
            if not any(mask.crop(b).getbbox() for b in boxes):
                undetermined.append({"sel": t["sel"], "why": not_painted, "rects": [t["box"]]})
                continue
            worst = _worst_contrast(h1, mask, boxes, t["fg"])
            if worst is not None and worst[0] < t["minimum"]:
                suspects.append((t, boxes))
        # Confirm each would-be finding on its own glyphs only.
        rounds = []
        for item in suspects:
            for r in rounds:
                if not any(_overlaps(a, b) for _, other in r for a in item[1] for b in other):
                    r.append(item)
                    break
            else:
                rounds.append([item])
        for r in rounds:
            marked = page.evaluate("""sels => sels.map(s => { try { const e = document.querySelector(s);
                if (e) e.setAttribute('data-vc-ink', ''); return !!e; } catch (_) { return false; } })""",
                                   [t["sel"] for t, _ in r])
            own = []
            try:
                for ink in ("black", "white"):
                    handle.evaluate("(e, css) => { e.textContent = css; }", CONTRAST_HIDE + (
                        "[data-vc-ink],[data-vc-ink]::placeholder{-webkit-text-fill-color:%s!important}" % ink))
                    page.evaluate(PAINTED)
                    own.append(shot())
            finally:
                page.evaluate("() => document.querySelectorAll('[data-vc-ink]').forEach(e => e.removeAttribute('data-vc-ink'))")
                handle.evaluate("(e, css) => { e.textContent = css; }", CONTRAST_HIDE)
            own = cut(ImageChops.difference(*own))
            for (t, boxes), found in zip(r, marked):
                glyphs = own if found else mask      # an element the path cannot find keeps the first probe
                if not any(glyphs.crop(b).getbbox() for b in boxes):
                    undetermined.append({"sel": t["sel"], "why": not_painted, "rects": [t["box"]]})
                    continue
                worst = _worst_contrast(h1, glyphs, boxes, t["fg"])
                if worst is None or worst[0] >= t["minimum"]:
                    continue
                ratio, bg = worst
                issues.append({"kind": "text-contrast", "severity": "error", "sel": t["sel"], "ratio": ratio, "minimum": t["minimum"],
                               "bg": "#%02x%02x%02x" % bg,
                               "msg": "文字对比度 %.2f:1 < %s:1（底色 #%02x%02x%02x）：%s" % (ratio, t["minimum"], bg[0], bg[1], bg[2], t["sel"]),
                               "rects": [t["box"]]})
    finally:
        # keep transitions off until the restored colors are computed, so nothing animates back in
        handle.evaluate("(e, hold) => { e.textContent = hold; document.body && document.body.offsetHeight; }", CONTRAST_HOLD)
        page.evaluate("() => new Promise(r => requestAnimationFrame(() => r()))")
        handle.evaluate("e => e.remove()")
    order = {t["sel"]: i for i, t in enumerate(targets)}
    issues.sort(key=lambda i: order.get(i["sel"], 0))
    return issues, undetermined


SHAPE_KINDS = ("control-shape", "container-radius", "popup-drag", "concentric-radius",
               "symmetric-inset", "selected-distinct", "clipped-by-ancestor")


def shape_severity(shape, sname):
    """Shape-law findings are errors on the states listed in shape.errorStates (globs; default all), warnings elsewhere:
    the rule can be switched on page by page while the rest of the site is still being brought in line."""
    want = shape.get("errorStates") or ["*"]
    return "error" if any(fnmatch.fnmatch(sname, w) for w in want) else "warning"


def check_shape_ignores(cfg):
    """Exceptions to the shape law only with a written reason (设计规范 §0 第 5 条)."""
    bad = []
    for where, r in [("rules", cfg.get("rules"))] + [("profile " + k, p.get("rules")) for k, p in cfg.get("profiles", {}).items()] + \
            [("state " + s.get("name", "?"), s.get("rules")) for s in cfg.get("states", [])]:
        for g in (r or {}).get("ignore") or []:
            if set(g.get("kinds") or SHAPE_KINDS) & set(SHAPE_KINDS) and not str(g.get("why") or "").strip():
                bad.append("%s: %s" % (where, g.get("selector")))
    return bad


# popup-drag: press a drag handle inside an open pop-up layer, drag it out of the layer, release; the layer must stay.
POPUP_DRAG_FIND = r"""(o) => {
  const pops = [...document.querySelectorAll(o.popups)].filter(p => { const r = p.getBoundingClientRect(), s = getComputedStyle(p);
    return r.width > 40 && r.height > 40 && s.visibility !== 'hidden' && s.display !== 'none' && !p.closest('[inert],[hidden]'); });
  for (const p of pops.reverse()) {                 // topmost (last in the document) first
    const pr = p.getBoundingClientRect();
    for (const h of p.querySelectorAll(o.handles)) {
      if (o.ignore && h.closest(o.ignore)) continue;
      const r = h.getBoundingClientRect(); if (r.width < 8 || r.height < 4) continue;
      const x = r.left + Math.min(r.width / 2, 12), y = r.top + r.height / 2;   // the start of the track
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
      const hit = document.elementFromPoint(x, y); if (!hit || !(hit === h || h.contains(hit))) continue;
      // a point outside the layer, in the window: above, left, right or below it
      const out = [[x, pr.top - 24], [pr.left - 24, y], [pr.right + 24, y], [x, pr.bottom + 24]]
        .find(([a, b]) => a > 2 && b > 2 && a < innerWidth - 2 && b < innerHeight - 2 && !p.contains(document.elementFromPoint(a, b)));
      if (!out) continue;
      p.setAttribute('data-vc-pop', '1'); h.setAttribute('data-vc-hdl', '1');
      return { x, y, tx: out[0], ty: out[1], pop: (p.id ? '#' + p.id : p.tagName.toLowerCase() + '.' + [...p.classList].slice(0, 2).join('.')), handle: h.tagName.toLowerCase() + (h.id ? '#' + h.id : '') + (h.getAttribute('aria-label') ? ' "' + h.getAttribute('aria-label').slice(0, 24) + '"' : ''), rect: [Math.round(pr.left), Math.round(pr.top), Math.round(pr.width), Math.round(pr.height)] };
    }
  }
  return null;
}"""
POPUP_DRAG_ALIVE = r"""(keep) => { const p = document.querySelector('[data-vc-pop]'); if (!p) return false; const r = p.getBoundingClientRect(), s = getComputedStyle(p);
  const ok = p.isConnected && r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && parseFloat(s.opacity) > .05;
  if (!keep) { p.removeAttribute('data-vc-pop'); const h = document.querySelector('[data-vc-hdl]'); if (h) h.removeAttribute('data-vc-hdl'); } return ok; }"""
# Chromium keeps a range thumb's mouse capture to the end of the drag, Safari / WKWebView do not: there the release lands on
# the backdrop and `click` goes to the nearest common ancestor of the press and release targets (UI Events, "click"), which is
# the pop-up's own backdrop. The same event sequence is replayed here so the rule catches it in any engine.
POPUP_DRAG_SPEC = r"""([tx, ty]) => {
  const h = document.querySelector('[data-vc-hdl]'), out = document.elementFromPoint(tx, ty); if (!h || !out) return false;
  const hr = h.getBoundingClientRect(), x0 = hr.left + Math.min(hr.width / 2, 12), y0 = hr.top + hr.height / 2;
  const ev = (el, type, x, y, P) => el.dispatchEvent(new (P ? PointerEvent : MouseEvent)(type, { bubbles: true, cancelable: true, composed: true, button: 0, buttons: type.endsWith('up') || type === 'click' ? 0 : 1, clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
  ev(h, 'pointerdown', x0, y0, 1); ev(h, 'mousedown', x0, y0);
  ev(h, 'pointermove', (x0 + tx) / 2, (y0 + ty) / 2, 1); ev(out, 'pointermove', tx, ty, 1); ev(out, 'mousemove', tx, ty);
  ev(out, 'pointerup', tx, ty, 1); ev(out, 'mouseup', tx, ty);
  let c = out; while (c && !c.contains(h)) c = c.parentElement;
  if (c) ev(c, 'click', tx, ty);
  return true;
}"""


def popup_drag(page, rules):
    sh = rules["shape"]
    o = {"popups": sh.get("popups") or "[role=dialog],[role=alertdialog],[role=menu],dialog[open]",
         "handles": sh.get("dragHandles") or "input[type=range],[role=slider]",
         "ignore": ",".join(g["selector"] for g in rules.get("ignore") or [] if "popup-drag" in (g.get("kinds") or []))}
    f = page.evaluate(POPUP_DRAG_FIND, o)
    if not f:
        return []
    m = page.mouse
    m.move(f["x"], f["y"])
    m.down()
    for k in range(1, 9):
        m.move(f["x"] + (f["tx"] - f["x"]) * k / 8, f["y"] + (f["ty"] - f["y"]) * k / 8)
    m.up()
    page.wait_for_timeout(400)
    how = "a real mouse drag"
    if page.evaluate(POPUP_DRAG_ALIVE, True):
        how = "the Safari event sequence (release on the backdrop, click on the common ancestor)"
        page.evaluate(POPUP_DRAG_SPEC, [f["tx"], f["ty"]])
        page.wait_for_timeout(400)
        if page.evaluate(POPUP_DRAG_ALIVE, False):
            return []
    return [{"kind": "popup-drag", "severity": sh.get("severity", "error"),
             "msg": "%s closed after dragging %s out of it and letting go, by %s (a drag that ends outside a pop-up must not close it)" % (f["pop"], f["handle"], how),
             "rects": [f["rect"]], "focus": [round(f["tx"]) - 6, round(f["ty"]) - 6, 12, 12]}]


# NView is also the preview shell. Read the four radii written by its device
# matrix/layout, not the clipping that happened to win the CSS cascade.
DEVICE_FRAME_JS = """() => {
    const screen = document.querySelector('#dev > #view');
    if (!screen || document.body.classList.contains('fullwin') ||
        !document.querySelector('#dev > #fr > #fri')?.getClientRects().length ||
        !screen.getClientRects().length) return null;
    const rect = el => {
        const {x,y,width,height} = el.getBoundingClientRect();
        return [x,y,width,height];
    };
    let radii = ['TopLeft','TopRight','BottomRight','BottomLeft']
        .map(k => parseFloat(screen.style['border'+k+'Radius']));
    const st = window.st;
    const matrix = st && !st.free && typeof window.cur === 'function' && window.cur().F.r;
    if (matrix) {
        const scale = parseFloat(screen.parentElement.style.getPropertyValue('--s'));
        radii = (st.land ? [matrix[3],matrix[0],matrix[1],matrix[2]] : matrix).map(r => r*scale);
    }
    if (!radii.every(Number.isFinite)) throw new Error('NView screen radii not initialized');
    const ctx = document.createElement('canvas').getContext('2d');
    const chrome = [];
    for (const [id, name] of [['cam','camera'], ['home','home-indicator']]) {
        const el = screen.querySelector('#'+id);
        if (!el || !el.getClientRects().length) continue;
        const cs = getComputedStyle(el), box = rect(el);
        ctx.clearRect(0,0,1,1);
        ctx.fillStyle = cs.backgroundColor;
        ctx.fillRect(0,0,1,1);
        // Uniform corner radius; a percentage is taken against the shorter side.
        let r = parseFloat(cs.borderTopLeftRadius) || 0;
        if (cs.borderTopLeftRadius.endsWith('%')) r = r/100*Math.min(box[2], box[3]);
        chrome.push({name, rect:box, radius:Math.min(r, box[2]/2, box[3]/2),
                     rgba:[...ctx.getImageData(0,0,1,1).data]});
    }
    const device = st?.d ? [st.d, st.f, st.land ? 'l' : ''].filter(Boolean).join('.') : null;
    return {rect:rect(screen), radii, chrome, device};
}"""


def device_corner_issues(actual, bezel, frame, scale, under_chrome=None):
    x, y, w, h = frame["rect"]
    radii = frame["radii"]
    a, b, c, d = radii
    # CSS scales all radii together if neighbouring curves would overlap.
    factor = min([1] + [size / total for size, total in
                       [(w, a+b), (h, b+c), (w, c+d), (h, d+a)] if total])
    pixels, reference = actual.load(), bezel.load()
    issues = []

    def sample(region, box, inside, expected):
        l, t, r, b = box
        for py in range(max(0, math.floor(t*scale)), min(actual.height, math.ceil(b*scale))):
            for px in range(max(0, math.floor(l*scale)), min(actual.width, math.ceil(r*scale))):
                u, v = (px+.5)/scale, (py+.5)/scale
                if not (l <= u < r and t <= v < b and inside(u, v)):
                    continue
                rgb = pixels[px, py]
                if expected(px, py, rgb):
                    continue
                issues.append({"kind": "device-corner", "severity": "error", "region": region,
                               "device": frame.get("device"),
                               "msg": "%s: unexpected device-frame pixel %s at (%.1f, %.1f)" % (region, rgb, u, v),
                               "rects": [[l, t, r-l, b-t]]})
                return

    corners = [("top-left", x, y, 1, 1), ("top-right", x+w, y, -1, 1),
               ("bottom-right", x+w, y+h, -1, -1), ("bottom-left", x, y+h, 1, -1)]
    for (name, cx, cy, sx, sy), radius in zip(corners, radii):
        radius *= factor
        l, r = sorted((cx, cx + sx*radius))
        t, b = sorted((cy, cy + sy*radius))
        # Keep clear of the antialiased arc (one CSS pixel). The reference is
        # the real bezel at this coordinate, including gradient or stage.
        sample(name, (l, t, r, b),
               lambda u, v: math.hypot(u-(cx+sx*radius), v-(cy+sy*radius)) > radius+1,
               lambda px, py, rgb: max(abs(a-b) for a, b in zip(rgb, reference[px, py])) <= 3)

    for item in frame["chrome"]:
        l, t, w, h = item["rect"]
        rr = item.get("radius", min(w, h) / 2)
        *rgb, alpha = item["rgba"]
        # Sample the whole visible capsule, end to end, except its antialiased
        # rim: Chromium's reaches ~1.25 CSS px inside the box, WebKit's 0.5.
        # A translucent indicator must match its fill over the actual background.
        def in_capsule(u, v, l=l, t=t, w=w, h=h, rr=rr):
            dx = max(l + rr - u, 0, u - (l + w - rr))
            dy = max(t + rr - v, 0, v - (t + h - rr))
            return math.hypot(dx, dy) <= rr - 1.5
        def matches(px, py, color):
            if alpha == 255:
                return max(abs(a-b) for a, b in zip(rgb, color)) <= 3
            assert under_chrome is not None
            bg = under_chrome.getpixel((px, py))
            return all(abs(c - (a*alpha + b*(255-alpha))/255) <= 3 for a, b, c in zip(rgb, bg, color))

        sample(item["name"], (l, t, l+w, t+h), in_capsule, matches)
    return issues


def check_device_frame(page, scale):
    frame = page.evaluate(DEVICE_FRAME_JS)
    if frame is None:
        return []
    from io import BytesIO
    from PIL import Image

    # Floating NView tooling can obscure the bezel or blur nearby app pixels.
    # Hide it in the samples, without changing the user's report screenshot.
    tooling = ":root:has(#dev > #fr > #fri) :is(#p-dev.pan,#p-tool.pan){visibility:hidden!important}"
    screen = "#dev:has(> #fr > #fri) > #view{visibility:hidden!important}"
    chrome = "#dev > #view > :is(#cam,#home){visibility:hidden!important}"

    def capture(style=""):
        return Image.open(BytesIO(page.screenshot(style=tooling + style))).convert("RGB")

    actual = capture()
    under_chrome = capture(chrome) if any(item["rgba"][3] < 255 for item in frame["chrome"]) else None
    return device_corner_issues(actual, capture(screen), frame, scale, under_chrome)


def run_profile(args):
    cfg, pname, states, out = args
    engine = browser_engine(cfg, states)
    from playwright.sync_api import sync_playwright
    prof = cfg["profiles"][pname]
    base = cfg["base_url"]
    secrets = load_secrets(cfg)
    lg = cfg.get("login") or {}
    results = []
    vp = prof.get("viewport", [1280, 800])
    copts = dict(viewport={"width": vp[0], "height": vp[1]}, device_scale_factor=prof.get("scale", 1),
                 is_mobile=bool(prof.get("mobile")), has_touch=bool(prof.get("touch", prof.get("mobile"))),
                 locale=(cfg.get("browser") or {}).get("locale") or "en-US",
                 color_scheme=prof.get("color_scheme", "light"), reduced_motion="reduce",
                 permissions=list((cfg.get("browser") or {}).get("permissions") or []))
    init = []
    for s in prof.get("init_scripts") or []:
        if not s:
            continue
        p = s if os.path.isabs(s) else os.path.join(cfg["_dir"], s)
        init.append(open(p, encoding="utf-8").read())
    if prof.get("init_js"):
        init.append(prof["init_js"])
    with sync_playwright() as pw:
        if engine == "webkit":
            br = pw.webkit.launch()
        else:
            br = pw.chromium.launch(executable_path=chromium_path(cfg), args=list((cfg.get("browser") or {}).get("args") or []))
        if any(st.get("requires_webkit") for st in states):
            require_webkit(br)
        auth = None
        if lg and any(st.get("login", True) for st in states):   # public-only runs (e.g. a login page on production) need no account
            ctx = br.new_context(**copts)
            for s in init:
                ctx.add_init_script(s)
            page = ctx.new_page()
            try:
                page.goto(with_query(base, prof.get("query")))
                do_login(page, cfg, base, prof, secrets)
                auth = ctx.storage_state()
            except Exception as e:  # noqa
                results.append({"profile": pname, "state": "(login)", "error": str(e)[:300], "issues": []})
            ctx.close()
        for st in states:
            sname = st["name"]
            tag = "%s__%s" % (pname, sname)
            ctx = br.new_context(storage_state=auth if st.get("login", True) else None, **copts)
            for s in init:
                ctx.add_init_script(s)
            page = ctx.new_page()
            if cfg.get("_queue_sample") and not st.get("login", True):
                # Public demo fixtures must not depend on the minute or random seed of the build.
                page.clock.set_fixed_time("2026-01-15T12:00:00Z")
                page.add_init_script("""{ let seed = 1;
                    Math.random = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296);
                }""")
            errs = []
            page.on("pageerror", lambda e: errs.append(str(e)[:300]))
            rec = {"profile": pname, "state": sname, "viewport": vp, "color_scheme": copts["color_scheme"],
                   "browser": br.browser_type.name, "issues": []}
            try:
                run_steps(page, st.get("steps") or [{"goto": "/"}], base, prof, cfg, secrets)
                page.wait_for_timeout(st.get("settle_ms", cfg.get("settle_ms", 600)))
                if cfg.get("_queue_sample"):
                    settle_sample(page)
                rules = merge_rules(cfg.get("rules"), prof.get("rules"), st.get("rules"))
                if pname in ("duo", "nc-duo"):
                    zone = next((z for z in prof.get("forbid", []) if z["x"] + z["w"] == vp[0]), {})
                    rules["duoColumn"], rules["duoNative"] = zone.get("w", 0), bool(zone.get("strictControls"))
                if "duo" not in pname.lower():  # right-hand control column only on Duo profiles (checks.js 8b)
                    rules.setdefault("offDuo", True)
                if prof.get("forbid"):
                    rules["forbid"] = (rules.get("forbid") or []) + prof["forbid"]
                if rules.get("shape"):
                    rules["shape"] = dict(rules["shape"], severity=shape_severity(rules["shape"], sname))
                assert_state(page, st.get("preconditions"))
                if cfg.get("_kit_detect") is not None:
                    rules["kitDetect"] = cfg["_kit_detect"]
                    rules["kitEntryIds"] = cfg["_kit_entry_ids"]
                res = page.evaluate(CHECKS_JS, rules)
                rec["issues"] = res["issues"]
                kit_demote(rec["issues"], sname, cfg.get("_kit_baseline", ()))
                color_demote(rec["issues"], pname, sname, cfg.get("_color_baseline", ()))
                rec["stats"] = res["stats"]
                for e in errs:
                    rec["issues"].append({"kind": "script-error", "severity": "error", "msg": e, "rects": []})
                shot = os.path.join(out, tag + ".png")
                page.screenshot(path=shot)
                contrast, rec["contrast_undetermined"] = contrast_issues(page, res.get("contrast"), prof.get("scale", 1))
                color_demote(contrast, pname, sname, cfg.get("_color_baseline", ()))
                rec["issues"].extend(contrast)
                rec["issues"].extend(check_device_frame(page, prof.get("scale", 1)))
                if res.get("veil"):
                    rec["issues"].extend(veil_issues(page, res["veil"], rules, prof.get("scale", 1)))
                    rec["veil"] = res["veil"]
                rec["screenshot"] = os.path.basename(shot)
                if rules.get("shape") and rules["shape"].get("popupDrag", True):
                    rec["issues"].extend(popup_drag(page, rules))
                if rec["issues"]:
                    ann = os.path.join(out, tag + ".marked.png")
                    annotate(shot, ann, rec["issues"], prof.get("scale", 1))
                    rec["marked"] = os.path.basename(ann)
                if st.get("after"):
                    run_steps(page, st["after"], base, prof, cfg, secrets)
            except Exception as e:  # noqa
                rec["error"] = str(e)[:400]
                try:
                    page.screenshot(path=os.path.join(out, tag + ".failed.png"))
                except Exception:  # noqa
                    pass
            results.append(rec)
            ctx.close()
        br.close()
    return results


def settle_sample(page):
    """Sample terminal layout and a reproducible phase of looping backgrounds."""
    page.evaluate("""async () => {
        await document.fonts.ready;
        await new Promise(requestAnimationFrame);
        for (const a of document.getAnimations()) {
            if (a.playState !== 'running' || a.playbackRate <= 0) continue;
            if (Number.isFinite(a.effect.getComputedTiming().endTime)) a.finish();
            else { a.pause(); a.currentTime = 0; }
        }
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    }""")


def write_index(out, results, cfg):
    rows = []
    for r in results:
        iss = r.get("issues") or []
        e = sum(1 for i in iss if i["severity"] == "error")
        w = len(iss) - e
        img = r.get("marked") or r.get("screenshot") or ""
        items = "".join("<li class='%s'>%d. [%s] %s</li>" % (i["severity"], n, i["kind"], html.escape(i["msg"])) for n, i in enumerate(iss, 1))
        if r.get("error"):
            items = "<li class='error'>STATE NOT REACHED: %s</li>" % html.escape(r["error"]) + items
        rows.append("<section><h3>%s / %s <small>%d errors, %d warnings</small></h3>%s<ul>%s</ul></section>" % (
            html.escape(r["profile"]), html.escape(r["state"]), e, w,
            ("<img loading=lazy src='%s'>" % html.escape(img)) if img else "", items))
    doc = ("<!doctype html><meta charset=utf-8><title>visual-check %s</title><style>body{font:14px system-ui;margin:16px}"
           "section{display:inline-block;vertical-align:top;width:420px;margin:8px;border:1px solid #ccc;padding:8px}"
           "img{max-width:100%%;border:1px solid #eee}.error{color:#c00}.warning{color:#b70}</style><h1>%s</h1>%s") % (
        html.escape(cfg.get("name", "")), html.escape(cfg.get("name", "")), "".join(rows))
    with open(os.path.join(out, "index.html"), "w", encoding="utf-8") as f:
        f.write(doc)


# Source check (config key "controls"): every control that paints a selected / pressed / checked state must be registered.
# A selector like `.seg button[aria-pressed=true]{background:#fff}` is how a home-made switch looks in CSS, whether or not
# a check state happens to show it. Registered = a key in controls.registry (the standard parts, or an exception with its reason).
CTRL_STATE = re.compile(r"""\[aria-(?:pressed|selected|checked)=["']?true["']?\]|\.(?:on|sel|act|active|cur|selected)(?![-\w])""")
CTRL_FILL = re.compile(r"(?<![-\w])(?:background(?:-color)?|box-shadow)\s*:")


def control_keys(text):
    """{key: first selector} for rules that fill a selected state. key = the element carrying the state, without html/theme scopes."""
    out = {}
    for m in re.finditer(r"([^{}<>;'`]{1,300})\{([^{}]{0,800})\}", text):
        if not CTRL_FILL.search(m.group(2)):
            continue
        for part in m.group(1).split(","):
            part = part.split("*/")[-1].strip()
            s = CTRL_STATE.search(part)
            if not s:
                continue
            toks = [t for t in part[:s.start()].split() if not t.startswith(("html", ":root", "]"))]
            if toks:
                out.setdefault(" ".join(toks[-2:]), part)
    return out


def control_registry(cfg, cfg_path):
    c = cfg.get("controls")
    if not c:
        return []
    base = os.path.dirname(os.path.abspath(cfg_path))
    found = {}
    for g in c.get("sources", []):
        for f in sorted(glob.glob(os.path.join(base, g))):
            for k, sel in control_keys(open(f, encoding="utf-8").read()).items():
                found.setdefault(k, (os.path.relpath(f, base), sel))
    reg = c.get("registry", {})
    return [{"kind": "control-unregistered", "severity": "error",
             "msg": "%s: `%s` paints a selected state but %r is not a registered control; use a standard part (segm capsule + menu, .tabs + .pill, .menu rows) "
                    "or register it with a reason" % (f, sel, k)} for k, (f, sel) in sorted(found.items()) if k not in reg]


DEFAULT_KIT_CATALOG = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../frontend/.kit/catalog.json"))


DEFAULT_KIT_HOME = "~/DigitaqAgent/digitaq-kit"
NOT_PARTS = ("assembly", "pattern")   # older partitioned catalogs: a page assembly / layout must not hide new controls


def kit_entries():
    """Kit entries to judge registration by. KIT_CATALOG pins one file (tests, offline runs). Otherwise the
    committed Kit itself (DIGITAQ_KIT_HOME, ref KIT_REF, default main) is read on top of the Developer snapshot,
    so a newly registered part counts without re-syncing frontend/kit, and parts only the snapshot has (Kit
    branches not yet on main) still count. Kit main writes no `tier`; an entry keeps the snapshot's tier unless
    main sets one, so an assembly already known as one does not start hiding the controls inside it.
    No uncommitted Kit edits are read."""
    pinned = os.environ.get("KIT_CATALOG")
    with open(pinned or DEFAULT_KIT_CATALOG, encoding="utf-8") as f:
        entries = {e["id"]: e for e in json.load(f)["entries"]}
    if pinned:
        return list(entries.values())
    home = os.environ.get("DIGITAQ_KIT_HOME", DEFAULT_KIT_HOME)
    try:
        live = subprocess.run(["git", "-C", home, "show", os.environ.get("KIT_REF", "main") + ":catalog.json"],
                              capture_output=True, check=True, timeout=30).stdout
        for e in json.loads(live)["entries"]:
            entries[e["id"]] = {**({"tier": entries[e["id"]]["tier"]} if "tier" in entries.get(e["id"], {}) else {}), **e}
    except (OSError, subprocess.SubprocessError, ValueError, KeyError) as exc:
        print("kit: committed Kit catalog unreadable, using the Developer snapshot only: %r" % exc, file=sys.stderr)
    return list(entries.values())


def kit_detect(cfg):
    if "kit" not in cfg:
        return None, set(), []
    kit = cfg["kit"]
    entries = kit_entries()
    # 素材库 SCHEMA: `detect` on a ui.* entry is what the display check recognises a Kit control by. The Kit no longer
    # writes `tier`; only an explicit assembly / pattern tier is left out.
    selectors = sorted({s for e in entries if e["id"].startswith("ui.") and e.get("tier") not in NOT_PARTS
                        for s in (e.get("detect") or [])})
    if not selectors:
        raise ValueError("Kit catalog has no ui.* detect selectors")
    baseline = set()
    with open(os.path.join(cfg["_dir"], kit["baseline"]), encoding="utf-8") as f:
        for raw in f:
            if not raw.strip() or raw.startswith("#"):
                continue
            state, selector, note = raw.rstrip("\n").split("\t")
            if not all((state, selector, note.strip())):
                raise ValueError("Kit baseline requires state, selector and note on every line")
            baseline.add((state, selector))
    return selectors, baseline, sorted({e["id"] for e in entries})


def kit_demote(issues, state, baseline):
    for i in issues:
        if i["kind"] == "kit-unregistered" and (state, i["sel"]) in baseline:
            i["severity"] = "warning"
            i["msg"] += "（已在基线）"


DISPLAY = {"toolbar-alignment": " controls differ", "duo-native-column": " right ", "duo-edge-gap": " is less than"}


def display_key(profile, state, issue):
    """A display hit is the same hit when the control (its description) and its place (first rectangle) match."""
    return (profile, state, issue["kind"], issue["msg"].split(DISPLAY[issue["kind"]])[0], tuple(issue["rects"][0]))


def display_promote(results, baseline):
    """Turn toolbar / Duo column / Duo edge hits missing from the baseline report into errors. Glass stays a report."""
    known = {display_key(r["profile"], r["state"], i) for r in baseline for i in r.get("issues", []) if i["kind"] in DISPLAY}
    for r in results:
        for i in r.get("issues", []):
            if i["kind"] in DISPLAY and display_key(r["profile"], r["state"], i) not in known:
                i["severity"] = "error"


def color_baseline(cfg):
    baseline = set()
    if "colorBaseline" not in cfg:
        return baseline
    with open(os.path.join(cfg["_dir"], cfg["colorBaseline"]), encoding="utf-8") as f:
        for raw in f:
            if not raw.strip() or raw.startswith("#"):
                continue
            profile, state, kind, selector, prop, var, note = raw.rstrip("\n").split("\t")
            if (not all((profile, state, selector, note.strip())) or
                not (kind == "text-contrast" and not (prop or var) or
                     kind == "undefined-color-var" and prop in ("color", "background-color", "border-color") and var.startswith("--"))):
                raise ValueError("bad color baseline entry: " + raw.rstrip())
            baseline.add((profile, state, kind, selector, prop, var))
    return baseline


def color_demote(issues, profile, state, baseline):
    for issue in issues:
        if issue["kind"] not in ("undefined-color-var", "text-contrast"):
            continue
        key = (profile, state, issue["kind"], issue["sel"], issue.get("property", ""), issue.get("var", ""))
        if key in baseline:
            issue["severity"] = "warning"
            issue["msg"] += "（已在基线）"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("config")
    ap.add_argument("--out", help="output directory (default: ./visual-check-out/<timestamp>)")
    ap.add_argument("--profile", action="append", help="only these profiles (glob, repeatable)")
    ap.add_argument("--state", action="append", help="only these states (glob, repeatable)")
    ap.add_argument("--pair", action="append", help="only this exact PROFILE/STATE pair (repeatable)")
    ap.add_argument("--queue-sample", action="store_true", help="stabilize isolated release-queue sampling")
    ap.add_argument("--jobs", type=int, default=3, help="profiles checked in parallel (default 3)")
    ap.add_argument("--strict", action="store_true", help="warnings also fail")
    ap.add_argument("--display-baseline", help="earlier report.json: the four display rules fail only on hits it lacks")
    ap.add_argument("--no-hooks", action="store_true", help="skip the config's setup / teardown")
    ap.add_argument("--list", action="store_true", help="print the state x profile matrix and exit")
    a = ap.parse_args()
    cfg = load_config(a.config)
    cfg["_queue_sample"] = a.queue_sample
    bad = check_shape_ignores(cfg)
    if bad:
        print("CONFIG: shape-law exceptions need a \"why\": " + "; ".join(bad))
        return 2
    profiles = cfg["profiles"]
    pnames = pick(list(profiles), a.profile)
    states: list[dict] = [s for s in cfg["states"] if s["name"] in pick([x["name"] for x in cfg["states"]], a.state)]
    pnames = [p for p in pnames if profiles[p].get("enabled", True) not in (False, "", "0", "false")]
    plan = {p: [s for s in states if p in state_profiles(s, profiles)] for p in pnames}
    if a.pair:
        requested = set(a.pair)
        selected = {f'{p}/{s["name"]}' for p, ss in plan.items() for s in ss} & requested
        if selected != requested:
            ap.error("unavailable profile/state pairs: " + ", ".join(sorted(requested - selected)))
        plan = {p: [s for s in ss if f'{p}/{s["name"]}' in requested] for p, ss in plan.items()}
    plan = {p: s for p, s in plan.items() if s}
    if a.list:
        for p, ss in plan.items():
            print(p, ":", " ".join(s["name"] for s in ss))
        print("total", sum(len(s) for s in plan.values()))
        return 0
    # Keep ordinary states in Chromium without letting it render glass cases.
    batches = [(p, group) for p, ss in plan.items() for required in (False, True)
               if (group := [st for st in ss if bool(st.get("requires_webkit")) == required])]
    try:
        for _, group in batches:
            browser_engine(cfg, group)
    except ValueError as e:
        print(f"CONFIG: {e}", file=sys.stderr)
        return 2
    try:
        cfg["_kit_detect"], cfg["_kit_baseline"], cfg["_kit_entry_ids"] = kit_detect(cfg)
    except (OSError, ValueError, KeyError) as e:
        print("CONFIG: Kit: %s" % e)
        return 2
    try:
        cfg["_color_baseline"] = color_baseline(cfg)
    except (OSError, ValueError) as e:
        print("CONFIG: color baseline: %s" % e)
        return 2
    out = a.out or os.path.join(os.getcwd(), "visual-check-out", time.strftime("%Y%m%d-%H%M%S"))
    os.makedirs(out, exist_ok=True)
    source = control_registry(cfg, a.config)
    results = []
    if a.no_hooks:
        cfg.pop("setup", None); cfg.pop("teardown", None)
    try:
        run_hook(cfg, cfg.get("setup"))
    except Exception as e:  # noqa
        print("SETUP FAILED: %s" % e)
        return 2
    with cf.ProcessPoolExecutor(max_workers=max(1, a.jobs)) as ex:
        for res in ex.map(run_profile, [(cfg, p, ss, out) for p, ss in batches]):
            results.extend(res)
    try:
        run_hook(cfg, cfg.get("teardown"))
    except Exception as e:  # noqa
        print("teardown failed: %s" % e)
    if a.display_baseline:
        try:
            with open(a.display_baseline, encoding="utf-8") as f:
                display_promote(results, json.load(f)["results"])
        except (OSError, ValueError, KeyError) as e:
            print("CONFIG: display baseline: %s" % e)
            return 2
    errors = sum(1 for r in results for i in r.get("issues", []) if i["severity"] == "error") + len(source)
    warns = sum(1 for r in results for i in r.get("issues", []) if i["severity"] == "warning")
    reports = sum(1 for r in results for i in r.get("issues", []) if i["severity"] == "report")
    failed = [r for r in results if r.get("error")]
    undetermined = sum(len(r.get("contrast_undetermined") or []) for r in results)
    summary = {"config": os.path.abspath(a.config), "checked": len(results), "errors": errors, "warnings": warns, "reports": reports,
               "unreached": len(failed), "contrast_undetermined": undetermined, "time": time.strftime("%Y-%m-%d %H:%M:%S"), "source": source, "results": results}
    with open(os.path.join(out, "report.json"), "w", encoding="utf-8") as f:
        json.dump(summary, f, ensure_ascii=False, indent=1)
    write_index(out, results, cfg)
    for i in source:
        print("ERROR   source  [%s] %s" % (i["kind"], i["msg"]))
    for r in results:
        iss = r.get("issues") or []
        if r.get("error"):
            print("UNREACHED %s / %s: %s" % (r["profile"], r["state"], r["error"]))
        for i in iss:
            if i["severity"] == "error" or a.strict:
                print("%-7s %s / %s  [%s] %s" % (i["severity"].upper(), r["profile"], r["state"], i["kind"], i["msg"]))
        for u in r.get("contrast_undetermined") or []:
            print("UNDETERMINED %s / %s  [text-contrast] %s: %s" % (r["profile"], r["state"], u["why"], u["sel"]))
    print("checked %d page states: %d errors, %d warnings, %d display reports, %d unreached, %d text contrasts undetermined -> %s" % (
        len(results), errors, warns, reports, len(failed), undetermined, os.path.join(out, "index.html")))
    if failed:
        return 2
    return 1 if errors or (a.strict and warns) else 0


if __name__ == "__main__":
    sys.exit(main())
