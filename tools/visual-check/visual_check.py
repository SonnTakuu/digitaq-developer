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
import os
import re
import subprocess
import sys
import time
import urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
CHECKS_JS = open(os.path.join(HERE, "checks.js"), encoding="utf-8").read()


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


def load_config(path):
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


def run_steps(page, steps, base, prof, cfg, secrets):
    for st in steps or []:
        if "when" in st and not page.evaluate(st["when"]):
            continue
        if "if_visible" in st and not page.evaluate(
                "s=>[...document.querySelectorAll(s)].some(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&r.right>0&&r.left<innerWidth&&getComputedStyle(e).visibility!=='hidden'})", st["if_visible"]):
            continue
        try:
            do_step(page, st, base, prof, cfg, secrets)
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
    if "goto" in st:
        url = st["goto"] if st["goto"].startswith("http") else base.rstrip("/") + st["goto"]
        page.goto(with_query(url, prof.get("query")), wait_until="load")
        wait = st.get("wait", cfg.get("goto_wait_ms", 1500))
    elif "click" in st:
        loc = page.locator(st["click"])
        loc = loc.nth(st.get("nth", 0)) if st.get("nth", 0) >= 0 else loc.last
        loc.click(timeout=st.get("timeout", 5000), force=st.get("force", False))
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


def run_profile(args):
    cfg, pname, states, out = args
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
        br = pw.chromium.launch(executable_path=chromium_path(cfg), args=list((cfg.get("browser") or {}).get("args") or []))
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
            errs = []
            page.on("pageerror", lambda e: errs.append(str(e)[:300]))
            rec = {"profile": pname, "state": sname, "viewport": vp, "color_scheme": copts["color_scheme"], "issues": []}
            try:
                run_steps(page, st.get("steps") or [{"goto": "/"}], base, prof, cfg, secrets)
                page.wait_for_timeout(st.get("settle_ms", cfg.get("settle_ms", 600)))
                rules = merge_rules(cfg.get("rules"), prof.get("rules"), st.get("rules"))
                if prof.get("forbid"):
                    rules["forbid"] = (rules.get("forbid") or []) + prof["forbid"]
                res = page.evaluate(CHECKS_JS, rules)
                rec["issues"] = res["issues"]
                rec["stats"] = res["stats"]
                for e in errs:
                    rec["issues"].append({"kind": "script-error", "severity": "error", "msg": e, "rects": []})
                shot = os.path.join(out, tag + ".png")
                page.screenshot(path=shot)
                if res.get("veil"):
                    rec["issues"].extend(veil_issues(page, res["veil"], rules, prof.get("scale", 1)))
                    rec["veil"] = res["veil"]
                rec["screenshot"] = os.path.basename(shot)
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


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("config")
    ap.add_argument("--out", help="output directory (default: ./visual-check-out/<timestamp>)")
    ap.add_argument("--profile", action="append", help="only these profiles (glob, repeatable)")
    ap.add_argument("--state", action="append", help="only these states (glob, repeatable)")
    ap.add_argument("--jobs", type=int, default=3, help="profiles checked in parallel (default 3)")
    ap.add_argument("--strict", action="store_true", help="warnings also fail")
    ap.add_argument("--no-hooks", action="store_true", help="skip the config's setup / teardown")
    ap.add_argument("--list", action="store_true", help="print the state x profile matrix and exit")
    a = ap.parse_args()
    cfg = load_config(a.config)
    profiles = cfg["profiles"]
    pnames = pick(list(profiles), a.profile)
    states = [s for s in cfg["states"] if s["name"] in pick([x["name"] for x in cfg["states"]], a.state)]
    pnames = [p for p in pnames if profiles[p].get("enabled", True) not in (False, "", "0", "false")]
    plan = {p: [s for s in states if p in state_profiles(s, profiles)] for p in pnames}
    plan = {p: s for p, s in plan.items() if s}
    if a.list:
        for p, ss in plan.items():
            print(p, ":", " ".join(s["name"] for s in ss))
        print("total", sum(len(s) for s in plan.values()))
        return 0
    out = a.out or os.path.join(os.getcwd(), "visual-check-out", time.strftime("%Y%m%d-%H%M%S"))
    os.makedirs(out, exist_ok=True)
    results = []
    if a.no_hooks:
        cfg.pop("setup", None); cfg.pop("teardown", None)
    try:
        run_hook(cfg, cfg.get("setup"))
    except Exception as e:  # noqa
        print("SETUP FAILED: %s" % e)
        return 2
    with cf.ProcessPoolExecutor(max_workers=max(1, a.jobs)) as ex:
        for res in ex.map(run_profile, [(cfg, p, ss, out) for p, ss in plan.items()]):
            results.extend(res)
    try:
        run_hook(cfg, cfg.get("teardown"))
    except Exception as e:  # noqa
        print("teardown failed: %s" % e)
    errors = sum(1 for r in results for i in r.get("issues", []) if i["severity"] == "error")
    warns = sum(1 for r in results for i in r.get("issues", []) if i["severity"] == "warning")
    failed = [r for r in results if r.get("error")]
    summary = {"config": os.path.abspath(a.config), "checked": len(results), "errors": errors, "warnings": warns,
               "unreached": len(failed), "time": time.strftime("%Y-%m-%d %H:%M:%S"), "results": results}
    with open(os.path.join(out, "report.json"), "w", encoding="utf-8") as f:
        json.dump(summary, f, ensure_ascii=False, indent=1)
    write_index(out, results, cfg)
    for r in results:
        iss = r.get("issues") or []
        if r.get("error"):
            print("UNREACHED %s / %s: %s" % (r["profile"], r["state"], r["error"]))
        for i in iss:
            if i["severity"] == "error" or a.strict:
                print("%-7s %s / %s  [%s] %s" % (i["severity"].upper(), r["profile"], r["state"], i["kind"], i["msg"]))
    print("checked %d page states: %d errors, %d warnings, %d unreached -> %s" % (len(results), errors, warns, len(failed), os.path.join(out, "index.html")))
    if failed:
        return 2
    return 1 if errors or (a.strict and warns) else 0


if __name__ == "__main__":
    sys.exit(main())
