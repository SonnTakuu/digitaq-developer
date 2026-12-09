#!/usr/bin/env python3
"""T-156 原型设计器的渲染类检查（不调用模型）。由 modules/board/server/collab/advcheck.mjs 调用，也可单独跑。

stdin 一份 JSON：
  {doc, tiers:[narrow|medium|wide|short|rail], themes:[light|dark], shots:bool, outDir, page:<构建好的 Developer index.html>,
   headers:[{page:<导航页 id>, decl:{…页首声明…}, ids:{…按钮 id → 节点 id…}}], css:[{nodeId, text}], kitTools:<digitaq-kit/tools 目录>}
stdout 一份 JSON：{warnings:[…共同约定格式…], shots:[{tier, theme, path}], seconds, engines}

做法：在 WebKit 无头里打开正式页（只给页面本身和它目录下的静态文件，其余请求一律 404，不连后端），
把原型设计器的画布（designer.js 的 DZ）按档位铺满窗口画出这份文档，跑现成的 visual-check（checks.js 与 contrast_issues，
判定标准原样）；问题按矩形中心回到最近的 [data-n] 节点。页首声明与属性里的 CSS 片段交给 digitaq-kit 的 breakpoint_check.scan。
"""
import json, os, re, sys, tempfile, time
from concurrent.futures import ProcessPoolExecutor
from urllib.parse import urlparse

HERE = os.path.dirname(os.path.abspath(__file__))
VC_DIR = os.path.join(os.path.dirname(HERE), "visual-check")

# 五档的画布尺寸（设计规范 8.1：窄 <600、中 600–999、宽 ≥1000、矮 高 <500、竖轴＝Duo 外屏 466 宽、右侧系统竖轴 84）
# 与 frontend/lib/designer/designer.js 的 TIERS 相同；跑的时候以页面里的 DZ.TIERS 为准（见 run_theme），这里只是兜底
TIER_SIZE = {
    "narrow": ("iphone", 402, 874),
    "medium": ("ipad", 820, 1180),
    "wide": ("mac", 1440, 900),
    "short": ("iphone", 874, 402),
    "rail": ("duo", 466, 678),
}
TIER_ZH = {"narrow": "窄档", "medium": "中档", "wide": "宽档", "short": "矮档", "rail": "竖轴"}
THEME_ZH = {"light": "亮色", "dark": "暗色"}
SCALE = 2

# 只留画布：别的界面藏起来，画布按窗口原尺寸铺满（不缩放、不画设备外框的投影圆角、不画编辑用的把手、选中描边和检查圈）
# 设计器第一期新版式（T-156 C）：顶栏 .dz-top、左栏 .dz-left、右栏 .dz-rail、模拟器按钮排 .dz-simw、标记层 .dz-ov；
# 设备外框是素材库 ui.device-frame（.dq-dev-box 外层占缩放后大小，.dq-dev 里层按 --dq-dev-s 缩放）——这里钉成 1 倍。
STAGE_CSS = """
body>*:not(#advchk){display:none!important}
#advchk{position:fixed;inset:0;z-index:2147483000;display:flex;background:var(--page)}
#advchk .dz{position:static!important;display:flex!important;flex:1;padding:0!important;gap:0!important;background:none}
#advchk .dz-top,#advchk .dz-left,#advchk .dz-rail,#advchk .dz-simw,#advchk .dz-ov,#advchk .dz-rz,#advchk .dz-note{display:none!important}
#advchk .dz-main{flex:1;display:flex;flex-direction:column;min-width:0;padding:0!important;margin:0!important;border-radius:0!important;background:none!important}
#advchk .dz-stage{flex:1;display:block!important;padding:0!important;margin:0!important;overflow:visible!important}
#advchk .dq-dev-box{--dq-dev-s:1!important;border-radius:0!important;box-shadow:none!important}
#advchk .dq-dev{border-radius:0!important;box-shadow:none!important}
#advchk .dz-frame [data-n].sel,#advchk .dz-frame [data-n].dz-on{outline:none}
"""
MOUNT_JS = """(a) => { const [doc, dev, w, h] = a;
  DZ.adv = 'advcheck'; DZ.server = doc; DZ.base = JSON.parse(JSON.stringify(doc)); DZ.sub = DZ.base; DZ.draft = null; DZ.draftBase = null; DZ.failed = []; DZ.sel = null; DZ.replace = null;
  DZ.tool = 'use'; DZ.cmp = false; DZ.rtab = null; DZ.lrail = false; DZ.warn = null; DZ.agentHit = {};
  DZ.mode = 'canvas'; DZ.dev = dev; DZ.W = w; DZ.H = h; DZ.pal = false; DZ.devInit = 1; DZ.noBare = true;
  let host = document.getElementById('advchk'); if (!host) { host = document.createElement('div'); host.id = 'advchk'; document.body.appendChild(host) }
  host.appendChild(DZ.el); DZ.render();
  return { nodes: document.querySelectorAll('#advchk .dz-frame [data-n]').length, leaves: Object.keys(DZ.LEAF || {}).length } }"""
SETTLE_JS = """async () => { await document.fonts.ready; await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  for (const a of document.getAnimations()) { try { a.finish() } catch (_) { a.cancel() } } }"""
BLOCKS_JS = """() => [...document.querySelectorAll('#advchk .dz-frame .dz-leaf, #advchk .dz-frame .dz-Placeholder, #advchk .dz-frame [data-c=leaf], #advchk .dz-frame [data-c=Placeholder]')].map(e => e.getBoundingClientRect()).filter(r => r.width > 0 && r.height > 0).map(r => [r.left, r.top, r.right, r.bottom])"""
# 矩形 → 节点：取矩形中心（夹进窗口）往下找最近的 [data-n]；有 sel 先按 sel 找
LOCATE_JS = """(items) => items.map(it => {
  const pick = e => { const n = e && e.closest && e.closest('#advchk .dz-frame [data-n]'); return n ? n.dataset.n : null };
  const out = [];
  if (it.sel) { try { const n = pick(document.querySelector(it.sel)); if (n) out.push(n) } catch (_) {} }
  for (const r of it.rects || []) {
    const x = Math.min(innerWidth - 1, Math.max(0, r[0] + r[2] / 2)), y = Math.min(innerHeight - 1, Math.max(0, r[1] + r[3] / 2));
    let hit = null; for (const e of document.elementsFromPoint(x, y)) { hit = pick(e); if (hit) break }
    out.push(hit);
  }
  return out })"""

# visual-check 的问题种类 → 共同约定的 kind 与规范条款
KIND = {
    "text-clipped": ("truncate", "附录A-九-7", "文字被截断"),
    "overlap-controls": ("overlap", "附录A-九-7", "控件互相重叠"),
    "overlap-control-text": ("overlap", "附录A-九-7", "控件压在文字上"),
    "overlap-text": ("overlap", "附录A-九-7", "文字互相重叠"),
    "under-bar-legible": ("overlap", "4", "文字在悬浮栏底下还看得清（没有边缘渐隐）"),
    "text-overflow": ("overflow", "附录A-九-7", "文字跑出自己的框"),
    "outside-container": ("overflow", "附录A-九-7", "画到容器外面"),
    "offscreen": ("overflow", "附录A-九-7", "伸出窗口"),
    "page-hscroll": ("overflow", "附录A-九-7", "整页能横向滚动"),
    "clipped-by-ancestor": ("overflow", "附录A-九-7", "被外层裁掉"),
    "clipped-by-ancestor:h": ("truncate", "附录A-九-7", "横向放不下、被截断"),
    "hscroll-edge": ("overflow", "8.8-6", "横向滚动条没铺到屏幕边"),
    "forbidden-region": ("overflow", "8.8-6", "进了保留区域（竖轴）"),
    "tap-small": ("hit", "附录A-九-6", "点按区小于 44×44"),
    "text-contrast": ("contrast", "7-6", "文字对比度不够"),
}


def label(doc, nid, names=None):
    """节点的人话名字：调用方给了（AdvDoc.nname，带 Kit 中文名）就用它，否则「文字」+类型。"""
    if names and names.get(nid):
        return re.sub(r"「([^」]{12})[^」]+」", r"「\1…」", names[nid])
    def walk(n):
        if not isinstance(n, dict):
            return None
        if n.get("id") == nid:
            return n
        for c in n.get("c") or []:
            r = walk(c)
            if r:
                return r
        return None
    n = walk(doc.get("root") or {})
    if not n:
        return nid or "?"
    p = n.get("p") or {}
    s = p.get("text") or p.get("title")
    return ("「%s」" % (s if len(s) <= 12 else s[:11] + "…") if isinstance(s, str) and s else "") + str(n.get("t"))


def static_route(root, html):
    def route(r):
        p = urlparse(r.request.url).path
        if p in ("", "/", "/index.html"):
            return r.fulfill(status=200, body=html, headers={"content-type": "text/html; charset=utf-8"})
        f = os.path.normpath(os.path.join(root, p.lstrip("/")))
        if not p.startswith("/api") and f.startswith(root + os.sep) and os.path.isfile(f):
            return r.fulfill(status=200, path=f)
        return r.fulfill(status=404, body="")
    return route


def run_theme(args):
    """一个亮暗主题下逐档画一遍、跑检查（单独一个进程，两种主题并行）。"""
    req, theme = args
    sys.path.insert(0, VC_DIR)
    import visual_check as vc
    from playwright.sync_api import sync_playwright
    page_path = os.path.abspath(req["page"])
    html = open(page_path, "rb").read()
    root = os.path.dirname(page_path)
    doc = req["doc"]
    out = []
    shots = []
    with sync_playwright() as pw:
        br = pw.webkit.launch()
        try:
            for tier in req["tiers"]:
                dev, w, h = TIER_SIZE[tier]
                ctx = br.new_context(viewport={"width": w, "height": h}, device_scale_factor=SCALE, color_scheme=theme,
                                     reduced_motion="reduce", locale="zh-CN")
                try:
                    page = ctx.new_page()
                    errs = []
                    page.on("pageerror", lambda e: errs.append(str(e)[:200]))
                    page.route("**/*", static_route(root, html))
                    page.goto("http://advcheck.invalid/")
                    page.wait_for_function("window.DZ && window.AdvDoc && DZ.el", timeout=20000)
                    # 素材面板的 Kit 名字由 wire.js 读目录后补上；等它读完再画，免得画成占位块
                    page.wait_for_function("Array.isArray(DZ.PAL) && DZ.PAL.length > 0", timeout=5000)
                    # 五档尺寸只认设计器自己的 DZ.TIERS（页面「对照」画的就是它），这里的 TIER_SIZE 只在页面没有时兜底
                    pt = page.evaluate("t => { const x = (window.DZ && DZ.TIERS || []).find(y => y.k === t); return x ? [x.dev, x.w, x.h] : null }", tier)
                    if pt and (pt[1], pt[2]) != (w, h):
                        dev, w, h = pt[0], pt[1], pt[2]
                        page.set_viewport_size({"width": w, "height": h})
                    elif pt:
                        dev = pt[0]
                    page.add_style_tag(content=STAGE_CSS)
                    mounted = page.evaluate(MOUNT_JS, [doc, dev, w, h])
                    if not mounted["nodes"]:
                        raise RuntimeError("画布没画出节点（页面里的原型设计器不认这份文档）")
                    page.evaluate(SETTLE_JS)
                    page.wait_for_timeout(150)
                    rules = {"offDuo": tier != "rail"}
                    if tier == "rail":
                        rules["duoColumn"] = 84
                    res = page.evaluate(vc.CHECKS_JS, rules)
                    issues = list(res["issues"])
                    if req.get("shots"):
                        os.makedirs(req["outDir"], exist_ok=True)
                        path = os.path.join(req["outDir"], "%s-%s.png" % (tier, theme))
                        page.screenshot(path=path)
                        # 每个组件块的矩形（截图像素）：拼方案图时把改动处扩成「整块」再圈，不只圈到像素变了的那一半
                        blocks = page.evaluate(BLOCKS_JS)
                        json.dump([[round(v * SCALE) for v in b] for b in blocks], open(path + ".blocks.json", "w"))
                        shots.append({"tier": tier, "theme": theme, "path": os.path.abspath(path)})
                    contrast, _undetermined = vc.contrast_issues(page, res.get("contrast"), SCALE)
                    issues.extend(contrast)
                    keep = [i for i in issues if i.get("kind") in KIND and i.get("severity") in ("error", "warning")]
                    ids = page.evaluate(LOCATE_JS, [{"sel": i.get("sel"), "rects": i.get("rects") or []} for i in keep])
                    for i, found in zip(keep, ids):
                        # 重叠：两边都报（各自挪哪一个由人定）；其余报第一个对上的节点。都对不上＝画布自己的东西（状态栏），不报
                        hits = [n for n in found if n]
                        targets = list(dict.fromkeys(hits)) if KIND[i["kind"]][0] == "overlap" else hits[:1]
                        for nid in targets:
                            # 被外层裁掉里「横向」超出的（超长胶囊挤出容器）说成「被截断」，竖向超出才说「被外层裁掉」
                            vk = i["kind"] + (":h" if i["kind"] == "clipped-by-ancestor" and "horizontal" in i.get("msg", "") else "")
                            out.append({"nodeId": nid, "tier": tier, "theme": theme, "vk": vk,
                                        "severity": "error" if i["severity"] == "error" else "warn", "detail": i.get("msg", "")[:160]})
                finally:
                    ctx.close()
        finally:
            br.close()
    return out, shots


def header_findings(req):
    """页首声明（由树推出来）和属性里的 CSS 片段写进临时目录，交给现成的 breakpoint_check.scan。"""
    kt = req.get("kitTools")
    if not kt or not os.path.isfile(os.path.join(kt, "breakpoint_check.py")):
        return [], False
    sys.path.insert(0, kt)
    import breakpoint_check as bc
    found = []
    with tempfile.TemporaryDirectory(prefix="advcheck-") as d:
        names = {}
        for i, h in enumerate(req.get("headers") or []):
            fn = "h%d.page-header.json" % i
            json.dump(h["decl"], open(os.path.join(d, fn), "w", encoding="utf-8"), ensure_ascii=False)
            names[fn] = h
        for i, c in enumerate(req.get("css") or []):
            fn = "c%d.css" % i
            open(os.path.join(d, fn), "w", encoding="utf-8").write(c["text"])
            names[fn] = c
        for kind, rel, _line, what in bc.scan(d, []):
            src = names.get(rel)
            if src:
                found.append({"src": src, "kind": kind, "what": what})
    return found, True


HEADER_RULE = [("主动作", "8.4-5"), ("顶栏", "8.4-4"), ("窄档按钮", "8.4-4"), ("缺图标或标题", "8.4-1"), ("标题", "8.4-3"), ("省略号", "8.4-6")]


def main():
    req = json.load(sys.stdin)
    t0 = time.time()
    req["tiers"] = [t for t in req.get("tiers") or TIER_SIZE if t in TIER_SIZE]
    themes = [t for t in req.get("themes") or ("light", "dark") if t in ("light", "dark")]
    if not req.get("page") or not os.path.isfile(req["page"]):
        raise SystemExit("找不到构建好的 Developer 页面：%s" % req.get("page"))
    raw, shots = [], []
    if themes and req["tiers"]:
        with ProcessPoolExecutor(max_workers=len(themes)) as ex:
            for o, s in ex.map(run_theme, [(req, t) for t in themes]):
                raw += o
                shots += s
    # 同一节点、同一种问题：亮暗、几个档位都有就合成一条（写「各档位」或列出是哪几档），只一种亮暗就写明是哪种
    merged = {}
    for r in raw:
        k = (r["nodeId"], r["vk"])
        m = merged.setdefault(k, dict(r, themes=set(), tiers=set()))
        m["themes"].add(r["theme"])
        m["tiers"].add(r["tier"])
        if r["severity"] == "error":
            m["severity"] = "error"
    warnings = []
    for (nid, vk), m in merged.items():
        kind, rule, what = KIND[vk]
        th = "" if len(m["themes"]) == len(themes) else "（%s）" % "、".join(THEME_ZH[t] for t in sorted(m["themes"]))
        tiers = [t for t in TIER_SIZE if t in m["tiers"]]
        where = "各档位" if len(tiers) > 1 and len(tiers) == len(req["tiers"]) else "、".join(TIER_ZH[t] for t in tiers)
        warnings.append({"nodeId": nid, "tier": tiers[0] if len(tiers) == 1 else "all", "rule": rule, "kind": kind,
                         "message": "%s在%s%s%s" % (label(req["doc"], nid, req.get("names")), where, th, what), "severity": m["severity"]})
    hf, bp = header_findings(req)
    for f in hf:
        src = f["src"]
        if "decl" in src:
            rule = next((r for key, r in HEADER_RULE if key in f["what"]), "8.4-1")
            nid = src.get("node") or src.get("page")
            tier = "narrow" if "窄档" in f["what"] else "all"
            warnings.append({"nodeId": nid, "tier": tier, "rule": rule, "kind": "spec",
                             "message": "页首：%s" % f["what"], "severity": "error" if rule == "8.4-5" else "warn"})
        else:
            warnings.append({"nodeId": src["nodeId"], "tier": "all", "rule": "8.1-4", "kind": "spec",
                             "message": "%s：%s" % (label(req["doc"], src["nodeId"], req.get("names")), f["what"]), "severity": "warn"})
    order = {t: i for i, t in enumerate(list(TIER_SIZE) + ["all"])}
    warnings.sort(key=lambda w: (0 if w["severity"] == "error" else 1, order.get(w["tier"], 9), str(w["nodeId"])))
    json.dump({"warnings": warnings, "shots": sorted(shots, key=lambda s: (order[s["tier"]], s["theme"])),
               "seconds": round(time.time() - t0, 2), "engines": {"visualCheck": True, "contrast": True, "breakpointCheck": bp}},
              sys.stdout, ensure_ascii=False)


if __name__ == "__main__":
    main()
