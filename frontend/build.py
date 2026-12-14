import base64, hashlib, subprocess
import html as html_lib
import io
import re, json, os
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
import kit_fetch
import pages_inline


feature_schema = Path(__file__).resolve().parent / "deployment-schema.json"
FEATURE_DEFAULTS = {
    field["name"]: field["default"] for field in json.loads(feature_schema.read_text(encoding="utf-8"))["features"]
}
COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
BRANDED_BUILD = bool(os.environ.get("NWEB_BRAND", "").strip())
FRONTEND_VERSION = (Path(__file__).resolve().parent / "VERSION").read_text(encoding="utf-8").strip() or "0.0.0"
# 素材库组件与样式不在本仓库：按 frontend/kit/KIT_PIN 的固定版本从 digitaq-kit 取到 frontend/.kit（不进 git），下面一律读 .kit
try:
    KIT_TAG, KIT_SHA = kit_fetch.materialize()
except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
    raise SystemExit(f"素材库固定版本取出失败：{error}")
NEUTRAL_BRAND = {
    "name": "NWEB",
    "shortName": "NWEB",
    "themeColor": "#0A84FF",
    "loginText": "",
    "bundleId": "",
    "version": FRONTEND_VERSION,
    "buildNumber": "0",
    "serverUrl": "",
    "pushTopic": "",
    "features": dict(FEATURE_DEFAULTS),
}


def normalize_features(value):
    if not isinstance(value, dict) or any(not isinstance(v, bool) for v in value.values()):
        raise ValueError("brand.json features must be an object of booleans")
    features = dict(FEATURE_DEFAULTS)
    features.update(value)
    return features


def load_brand():
    """Load the public brand contract without making private brand data part of this tree."""
    selected = os.environ.get("NWEB_BRAND", "").strip()
    if not selected:
        # The default export must not identify or depend on a sample brand.
        # Branded builds still use the shared JSON contract below.
        return dict(NEUTRAL_BRAND), None

    path = Path(selected)
    if not path.is_absolute():
        path = Path.cwd() / path
        if not path.exists():
            path = Path(__file__).resolve().parent.parent / selected
    if path.is_dir():
        path = path / "brand.json"
    if not path.is_file():
        raise FileNotFoundError("NWEB_BRAND must point to a brand directory containing brand.json")
    brand_dir = path.parent.resolve()
    brand = json.loads(path.read_text(encoding="utf-8"))
    required = ("name", "bundleId", "version", "buildNumber", "icon", "features")
    missing = [key for key in required if key not in brand]
    if missing:
        raise ValueError("brand.json missing: " + ", ".join(missing))
    for key in ("name", "bundleId", "version", "buildNumber"):
        if not isinstance(brand[key], str) or not brand[key].strip():
            raise ValueError("brand.json " + key + " must be a non-empty string")
    for key in ("serverUrl", "pushTopic"):   # 可选：没用到就不写，不填样板值
        brand[key] = str(brand.get(key, "") or "").strip()
    for key, default in (("shortName", brand["name"]), ("themeColor", NEUTRAL_BRAND["themeColor"]), ("loginText", "")):
        value = brand.get(key, default)
        if not isinstance(value, str):
            raise ValueError("brand.json " + key + " must be a string")
        brand[key] = value.strip()
    if not brand["shortName"]:
        raise ValueError("brand.json shortName must not be empty")
    if not COLOR_RE.fullmatch(brand["themeColor"]):
        raise ValueError("brand.json themeColor must be a six-digit hex color")
    brand["features"] = normalize_features(brand["features"])
    icon = Path(brand["icon"])
    if icon.is_absolute() or ".." in icon.parts or icon.suffix.lower() != ".png":
        raise ValueError("brand.json icon must be a relative PNG path")
    if not (brand_dir / icon).is_file():
        raise FileNotFoundError("brand.json icon is missing: " + str(icon))
    return brand, brand_dir


BRAND, BRAND_DIR = load_brand()
FEATURES = BRAND["features"]
BRAND_ICON = BRAND_DIR / Path(BRAND["icon"]) if BRAND_DIR else None


def brand_image(size=None):
    """Read the single contracted brand PNG and return a Pillow image."""
    try:
        from PIL import Image
    except ImportError as exc:
        raise RuntimeError("Pillow is required to build brand PWA assets") from exc
    if BRAND_ICON is None:
        # Neutral bundle icon: generated in memory so the public frontend does
        # not need to carry a fake/sample brand PNG.  A branded build always
        # takes its single PNG from brand.json.
        image = Image.new("RGBA", (1024, 1024), BRAND["themeColor"])
        from PIL import ImageDraw
        draw = ImageDraw.Draw(image)
        draw.rounded_rectangle((128, 128, 896, 896), radius=180, fill="#FFFFFF")
        draw.text((512, 512), "N", fill=BRAND["themeColor"], anchor="mm", stroke_width=2)
    else:
        image = Image.open(BRAND_ICON).convert("RGBA")
    if size is not None and image.size != (size, size):
        image = image.resize((size, size), Image.Resampling.LANCZOS)
    return image


def brand_svg():
    if BRAND_ICON is None:
        image = brand_image(1024)
        buf = io.BytesIO()
        image.save(buf, format="PNG", optimize=True)
        raw = buf.getvalue()
    else:
        raw = BRAND_ICON.read_bytes()
    data = base64.b64encode(raw).decode("ascii")
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" '
            'width="1024" height="1024"><image href="data:image/png;base64,' + data +
            '" width="1024" height="1024" preserveAspectRatio="xMidYMid slice"/></svg>\n')


def write_brand_assets(root):
    """Generate all PWA icon names from brand.json's one PNG at build time."""
    os.makedirs(root, exist_ok=True)
    for name, size in (("apple-touch-icon.png", 180), ("icon-192.png", 192),
                       ("icon-512.png", 512), ("icon-512-maskable.png", 512),
                       ("favicon-32.png", 32)):
        image = brand_image(size)
        image.save(os.path.join(root, name), format="PNG", optimize=True)
    brand_image(512).save(os.path.join(root, "favicon.ico"), format="ICO", sizes=[(16, 16), (32, 32), (48, 48)])
    svg = brand_svg()
    for name in ("icon.svg", "favicon.svg"):
        Path(root, name).write_text(svg, encoding="utf-8")


def feature_switch(name, env_name):
    """An explicit env override wins; otherwise use the boolean brand feature when present."""
    raw = os.environ.get(env_name)
    if raw is not None and raw.strip():
        return raw.strip().lower() not in ("0", "false", "off", "no")
    # A neutral bundle intentionally keeps optional code available for a
    # server-side brand override.  An explicit NWEB_BRAND remains a locked
    # build, which is what the iOS offline bundle uses.
    return FEATURES.get(name) if BRANDED_BUILD else True


def replace_once(text, old, new):
    if old in text:
        return text.replace(old, new, 1)
    return text


def html_text(value):
    return html_lib.escape(str(value), quote=True)


def script_json(value):
    return json.dumps(value, ensure_ascii=False).replace("</", "<\\/")

ICONS="list-filter gallery-vertical-end chevron-left chevron-right chevron-down chevron-up x plus minus check search share heart star ellipsis ellipsis-vertical layout-grid folder user users settings sliders-horizontal audio-lines mic camera image images video play pause skip-forward skip-back volume-2 download upload trash-2 pencil copy link external-link refresh-cw rotate-cw house bell calendar clock map-pin bookmark tag filter arrow-up-down list menu panel-right lock unlock eye eye-off info circle-alert circle-check send message-circle mail cloud wifi sun moon maximize minimize smartphone tablet panel-left clapperboard film newspaper".split()
def inner(n):
    s=open(f"package/icons/{n}.svg").read(); s=re.sub(r"<!--.*?-->","",s,flags=re.S); m=re.search(r"<svg[^>]*>(.*)</svg>",s,re.S); return re.sub(r"\s+"," ",m.group(1)).strip()
have=[n for n in ICONS if os.path.exists(f"package/icons/{n}.svg")]
sprite='<!-- NWEB 图标库：取自 Lucide (ISC License, lucide.dev)，统一 24 格、圆头圆角。用法见 SKILL.md -->\n<svg xmlns="http://www.w3.org/2000/svg" style="display:none">\n'+"\n".join(f'<symbol id="i-{n}" viewBox="0 0 24 24">{inner(n)}</symbol>' for n in have)+"\n</svg>\n"
os.makedirs("out",exist_ok=True); open("out/nweb-icons.svg","w").write(sprite)
def ic(n): return f'<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">{inner(n)}</svg>'
import json
# ---- 通道：NWEB_CHANNEL=release|dev|canary|proto，默认 release ----
CH=os.environ.get("NWEB_CHANNEL","release").strip().lower() or "release"
assert CH in ("release","dev","canary","proto"),"NWEB_CHANNEL 只能是 release / dev / canary / proto，收到："+CH
TAG={"release":"","dev":"Dev","canary":"Test Channel","proto":"Prototype"}[CH]
APPN=os.environ.get("NWEB_APP_NAME","").strip() or BRAND["name"]       # 应用名；通道后缀照加
LABEL=APPN+(" "+TAG if TAG else "")
VER=os.environ.get("NWEB_VERSION","").strip() or str(BRAND["version"])
if not re.fullmatch(r"\d+\.\d+\.\d+", VER): raise SystemExit("版本号 %r 不是三位 X.Y.Z，不猜，退出" % VER)
MANID=os.environ.get("NWEB_MANIFEST_ID","").strip() or "/"+BRAND["bundleId"] # manifest 的 id；各品牌要互不相同
SHORTN=os.environ.get("NWEB_SHORT_NAME","").strip() or BRAND["shortName"]  # 主屏幕短名字（manifest short_name、apple-mobile-web-app-title）
OUTN=os.environ.get("NWEB_OUT_NAME","").strip()                     # 设了就只出 out/web-<名字>/，不动 out/web、out/nweb.html、out/version.json 等别的产物
BRANDKEYS=("push.test.title","push.fb.text")                         # 界面词条里写着「NWEB」、要跟应用名走的键（仅 NWEB_APP_NAME 不是 NWEB 时替换）
COLORS=(os.environ.get("NWEB_THEME_COLOR","").strip() or BRAND["themeColor"],
        os.environ.get("NWEB_BG_COLOR","").strip() or os.environ.get("NWEB_THEME_COLOR","").strip() or BRAND["themeColor"])
print("通道",CH,"·",LABEL,VER)
print("品牌",BRAND["bundleId"],"· 功能",json.dumps(FEATURES,ensure_ascii=False,sort_keys=True))
def splash_html():
    svg=brand_svg().strip()
    for i in re.findall(r'\bid="([^"]+)"',svg): svg=svg.replace(f'id="{i}"',f'id="spl{i}"').replace(f"url(#{i})",f"url(#spl{i})")
    svg=svg.replace('<svg ','<svg aria-hidden="true" ',1)
    return svg+"<b>"+html_text(LABEL)+"</b><small>"+html_text(VER)+"</small>"
PWAHEAD=('<meta name="apple-mobile-web-app-title" content="%s"><meta name="application-name" content="%s"><meta name="theme-color" content="%s" data-nweb-brand-theme>'
         '<link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/apple-touch-icon.png">'
         '<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48">')%(html_text(SHORTN or LABEL),html_text(LABEL),html_text(COLORS[0]))
for src,dst in (("glass.tpl.html","out/glass.html"),("nweb.tpl.html","out/nweb.html")):
    if not os.path.exists(src): continue
    html=open(src).read()
    if src == "nweb.tpl.html":   # 看板首页：脚本和样式从 pages/board-home.* 原样内联回原位（产物与抽出前逐字节相同）
        html = pages_inline.inline_pages(html)
    html=html.replace("/*{{KIT:color.css}}*/",Path(".kit/web/color.css").read_text(encoding="utf-8").removesuffix("\n"))   # token.color（--ink2-ink）：glass 与 nweb 两个模板都内联
    if src == "nweb.tpl.html":
        marker = "/*{{KIT_COUNT_BADGE_CSS}}*/"
        assert html.count(marker) == 1, "缺少 Kit 数字角标占位"
        html = html.replace(marker, Path(".kit/count-badge.css").read_text(encoding="utf-8"))
        for key, name in (("INPUT_JS", "input-bar.js"), ("VOICE_JS", "voice-live.js"),
                          ("INPUT_PREVIEW_JS", "preview.js"), ("INPUT_CSS", "input-bar.css"), ("VOICE_CSS", "voice.css")):
            marker = "/*{{KIT_" + key + "}}*/"
            assert html.count(marker) == 1, "缺少输入条占位 " + marker
            html = html.replace(marker, Path(".kit", name).read_text(encoding="utf-8"))
        marker = "/*{{KIT_STATUS_DOT_CSS}}*/"
        assert html.count(marker) == 1, "缺少素材库执行状态点占位"
        html = html.replace(marker, Path(".kit/status-dot.css").read_text(encoding="utf-8"))
        marker = "/*{{KIT_PROVIDER_ICONS_JS}}*/"
        assert html.count(marker) == 1, "缺少素材库模型商图标占位"
        html = html.replace(marker, Path(".kit/provider-icons.js").read_text(encoding="utf-8"))
        tokens = json.loads(Path("tokens.json").read_text(encoding="utf-8"))
        # Kit 组件正本（digitaq-kit web/，按 KIT_PIN 取到 .kit/web/）：在原位置内联，先于变量替换
        html = re.sub(r"/\*\{\{KIT:([a-z0-9-]+\.(?:css|js))\}\}\*/", lambda m: Path(".kit/web", m[1]).read_text(encoding="utf-8").removesuffix("\n"), html)

        for ext in ("js", "css"):
            marker = "/*{{CANDIDATE_" + ext.upper() + "}}*/"
            assert html.count(marker) == 1, "缺少候选卡构建占位 " + marker
            with open("work/b118-candidates." + ext, encoding="utf-8") as section:
                html = html.replace(marker, section.read())
        # T-371 品牌卡：回复区的品牌表（frontend/lib/brand.css、brand.js）原样内联
        for ext in ("CSS", "JS"):
            marker = "/*{{BRAND_" + ext + "}}*/"
            assert html.count(marker) == 1, "缺少品牌卡占位 " + marker
            html = html.replace(marker, Path("lib/brand." + ext.lower()).read_text(encoding="utf-8"))
        # T-163／T-156 原型设计器：素材库七件的样式正本（kit/web/designer-kit.css）、编辑器 designer.js/.css、接线 wire.js，和服务端共用的放置规则 advdoc.cjs（浏览器里是 window.AdvDoc）
        dz = {"CSS": [".kit/web/color-tokens.css", ".kit/web/designer-kit.css", ".kit/web/dynamic-button.css", ".kit/web/check-circle.css", "lib/designer/designer.css", "lib/designer/host.css"], "JS": ["../modules/board/shared/advdoc.cjs", ".kit/web/dynamic-button.js", "lib/designer/designer.js", "lib/designer/plan.js", "lib/designer/wire.js", "lib/designer/solo.js"]}
        for ext, files in dz.items():
            marker = "/*{{DESIGNER_" + ext + "}}*/"
            assert html.count(marker) == 1, "缺少设计器占位 " + marker
            body = "\n".join(Path(f).read_text(encoding="utf-8") for f in files)
            if ext == "JS":   # 容器表由素材库目录生成（T-474 第 6 路）：把带「设计器」栏的条目内联在 advdoc.cjs 之前，浏览器里的 AdvDoc 据此建 CONT；不手写第二份
                kcat = json.load(open(".kit/catalog.json", encoding="utf-8"))["entries"]
                dz_cat = [{"id": e["id"], "name": e["name"], "designer": e["designer"], "swiftui": e.get("swiftui")} for e in kcat if e.get("designer")]
                assert dz_cat, "素材库目录里没有带「设计器」栏的容器（升到 T-474 之后的 kit 版本）"
                body = "window.__AdvDocCatalog=" + json.dumps(dz_cat, ensure_ascii=False, separators=(",", ":")) + ";\n" + body
            assert "</script" not in body.lower() and "</style" not in body.lower()
            html = html.replace(marker, body)
        html = re.sub(r"__TOKEN_([a-z0-9-]+)__", lambda m: tokens[m[1]], html)
        # T-156 第三期：照设计文档画的页面。design/ 每份先跑同一个 AdvDoc.check（tools/design-build.mjs，有错构建停），通过后连同模块目录内联（积木与模块接口约定 4.2 第 2 条）
        dsg = subprocess.run(["node", "../tools/design-build.mjs", ".kit/catalog.json"], capture_output=True, text=True)
        assert dsg.returncode == 0, "设计文档校验没过：\n" + dsg.stderr
        design = json.loads(dsg.stdout)
        assert html.count("/*{{DESIGN}}*/{pages:{},app:null,mods:{modules:[]}}") == 1, "缺少设计文档占位 /*{{DESIGN}}*/"
        html = html.replace("/*{{DESIGN}}*/{pages:{},app:null,mods:{modules:[]}}", script_json(design))
        # Kit 图标（Lucide 名 → SVG，DQIC）：素材面板用目录条目的 icon；积木接口里图标属性的默认值、素材库画法里写死的、设计器图标面板、设计文档里用到的，都按名字取 package/icons 内联
        cat = json.load(open(".kit/catalog.json", encoding="utf-8"))["entries"] if os.path.exists(".kit/catalog.json") else []
        kic = {e["icon"] for e in cat if e.get("icon")}
        kic |= {s["default"] for e in cat for s in (e.get("api") or {}).get("props", {}).values() if s.get("type") == "icon" and s.get("default")}
        for m in re.finditer(r"(?:x\.icon\(|icon: )'([a-z0-9-]+)'|p\.icon \|\| '([a-z0-9-]+)'", Path(".kit/web/render.js").read_text(encoding="utf-8")): kic.add(m[1] or m[2])
        kic |= set(re.findall(r"'([a-z0-9-]+)'", re.search(r"var ICONS = \[(.*?)\];", Path("lib/designer/designer.js").read_text(encoding="utf-8"))[1]))
        def walk_icons(n):
            if isinstance(n, dict):
                for k, v in n.items():
                    if k == "icon" and isinstance(v, str): kic.add(v)
                    else: walk_icons(v)
            elif isinstance(n, list):
                for v in n: walk_icons(v)
        walk_icons([design["pages"], design.get("app")])
        walk_icons([s.get("default") for e in cat for s in (e.get("api") or {}).get("props", {}).values() if s.get("type") == "list"])   # 积木接口里列表默认值带的图标（如边栏各行的图标）
        kic = sorted(n for n in kic if os.path.exists(f"package/icons/{n}.svg"))
        assert html.count("/*{{KITICONS}}*/{}") == 1, "缺少 Kit 图标占位 /*{{KITICONS}}*/{}"
        html = html.replace("/*{{KITICONS}}*/{}", script_json({n: ic(n) for n in kic}))
    if src=="nweb.tpl.html":   # b94（PS1）「跟随手机相册」原型：中性包保留代码，品牌或 NWEB_PHONESYNC=1/0 可控制构建开关。关着时 /*B94{*/…/*}B94*/ 之间的代码和样式整段不进页面
        _ps_override=feature_switch("phoneSync", "NWEB_PHONESYNC")
        _ps=("1" if _ps_override else "0") if _ps_override is not None else ("1" if CH=="proto" else "0")
        html=html.replace("/*B94{*/","").replace("/*}B94*/","") if _ps=="1" else re.sub(r"/\*B94\{\*/.*?/\*\}B94\*/","",html,flags=re.S)
        print("  跟随手机相册原型（b94）：","开" if _ps=="1" else "关")
    if src=="nweb.tpl.html":   # 界面文字字典：先校验（不过就构建失败），再内联成 DICT，产物仍是单个离线可用的 html
        import i18n_check
        D=i18n_check.main(src)
        if APPN!="NWEB":
            for l in i18n_check.LANGS:
                for k in BRANDKEYS:
                    if k in D[l]: D[l][k]=D[l][k].replace("NWEB",APPN)
        js=json.dumps({l:D[l] for l in i18n_check.LANGS},ensure_ascii=False,separators=(",",":")).replace("</","<\\/")
        marker="/*{{DICT}}*/{en:{},zh:{},ja:{}}"
        assert html.count(marker)==1,"模板里找不到字典占位"
        html=html.replace(marker,js)
        import datetime   # 前端构建时间（「关于」页显示）
        cm='/*{{CHANNEL}}*/{ch:"dev",name:"NWEB",shortName:"NWEB",tag:"Dev",ver:"",themeColor:"#0A84FF",loginText:"",iconUrl:"/icon.svg",brandLocked:false,features:{}}'
        assert html.count(cm)==1,"模板里找不到通道占位"
        html=html.replace(cm,script_json({"ch":CH,"name":APPN,"shortName":SHORTN,"tag":TAG,"ver":VER,
            "buildNumber":BRAND["buildNumber"],**{k:BRAND[k] for k in ("bundleId","serverUrl","pushTopic") if BRAND[k]},"themeColor":BRAND["themeColor"],
            "loginText":BRAND["loginText"],"iconUrl":"/icon.svg","brandLocked":BRANDED_BUILD,"features":FEATURES}))
        assert html.count("<!--{{SPLASH}}-->")==1,"模板里找不到启动画面占位"
        html=html.replace("<!--{{SPLASH}}-->",splash_html())
        assert html.count("<title>NWEB</title>")==1
        html=html.replace("<title>NWEB</title>","<title>"+html_text(LABEL)+'</title><meta name="digitaq-kit" content="'+KIT_TAG+" "+KIT_SHA+'">')
        # Digitaq Kit 设计基础「形状」四档圆角变量（.kit/shape.css 取自 Kit tokens/shape.css）：原样内联，不另写数值
        km="/*{{KITSHAPE}}*/"
        if km in html: html=html.replace(km,open(".kit/shape.css",encoding="utf-8").read())
        for marker, asset in (("/*{{KIT_BOARD_TAGS_CSS}}*/", "board-tags.css"),
                              ("/*{{KIT_BOARD_TAG_ICONS}}*/{}", "board-tag-icons.json"),
                              ("/*{{KIT_BOARD_PENDING_ICON}}*/{}", "board-pending-icon.json"),
                              ("/*{{KIT_STATUS_ICONS}}*/[]", "status-icons.json")):
            assert html.count(marker) == 1, marker
            html = html.replace(marker, Path(".kit", asset).read_text(encoding="utf-8").strip())
        bm="/*{{BUILD}}*/"
        if bm in html: html=html.replace(bm,datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M UTC"))
        # hls.js（Apache-2.0，vendor/hls.light.min.js）：内联成 type="text/plain" 的块，浏览器不解析、不执行；第一次要播 HLS 而浏览器又不能原生播时才执行它。
        hm="/*{{HLSJS}}*/"
        assert html.count(hm)==1,"模板里找不到 hls.js 占位"
        hj=open("vendor/hls.light.min.js",encoding="utf-8").read()
        assert "</script" not in hj.lower()
        import gzip, base64   # gzip＋base64：35 万字节 → 约 14.5 万；页面里用 DecompressionStream 解开（需要 hls.js 的浏览器都支持）
        html=html.replace(hm,base64.b64encode(gzip.compress(("/*! hls.js 1.6.15 | Apache-2.0 | github.com/video-dev/hls.js */"+hj).encode(),9,mtime=0)).decode())
        # Leaflet 1.9.4（BSD-2-Clause，vendor/leaflet.js、leaflet.css、leaflet-LICENSE.txt）：同 hls.js 的办法，gzip＋base64 存成 text/plain，第一次要画地图时才解开执行；
        # CSS 也一样，按需注入。CSS 里引用的外部图片（图层控件、默认标记）不用，去掉 url(images/…)，免得浏览器去请求不存在的文件。
        for mk_,f_,head_ in (("/*{{LEAFLETJS}}*/","vendor/leaflet.js","/*! Leaflet 1.9.4 | BSD-2-Clause | (c) 2010-2023 Volodymyr Agafonkin, (c) 2010-2011 CloudMade */"),("/*{{LEAFLETCSS}}*/","vendor/leaflet.css","/*! Leaflet 1.9.4 | BSD-2-Clause */")):
            assert html.count(mk_)==1,"模板里找不到 Leaflet 占位 "+mk_
            src_=open(f_,encoding="utf-8").read()
            if f_.endswith(".css"): src_=re.sub(r"url\(images/[^)]*\)","none",src_)
            assert "</script" not in src_.lower()
            b64_=base64.b64encode(gzip.compress((head_+src_).encode(),9,mtime=0)).decode()
            html=html.replace(mk_,b64_); print("  内联",f_,len(src_),"→",len(b64_),"字节（gzip+base64）")
    if src=="nweb.tpl.html":
        # Read from the pinned Kit version (frontend/.kit, see kit_fetch.py).
        for ext, names in (("css", ("chat-attachments",)), ("js", ("chat-attachments",))):
            source="\n".join(open(f".kit/{name}.{ext}",encoding="utf-8").read() for name in names)
            html=replace_once(html, f"/*{{{{CHAT_ATTACHMENT_{ext.upper()}}}}}*/", source)
        # 所见即所得编辑器：素材库 mod.md-editor 的打包产物（.kit/editor/dist，按 KIT_PIN 取出，不进 git），gzip＋base64 内联，打开发布面板时才解开执行
        pm="/*{{PMJS}}*/"
        assert html.count(pm)==1,"模板里找不到编辑器占位"
        editor_on=feature_switch("editor", "NWEB_EDITOR")
        if editor_on is not False:   # NWEB_EDITOR=0 或 brand.features.editor=false 可关闭
            pj=open(".kit/editor/dist/nwedit.min.js",encoding="utf-8").read(); assert "</script" not in pj.lower()
            pb=base64.b64encode(gzip.compress(("/*! NWEB editor | ProseMirror (MIT) + markdown-it (MIT) etc., licenses: Digitaq Kit components/md-editor/dist/LICENSES.txt */"+pj).encode(),9,mtime=0)).decode()
            html=html.replace(pm,pb); print("  内联编辑器",len(pj),"→",len(pb),"字节（gzip+base64）")
        else: html=html.replace(pm,"")
        photo_on=feature_switch("photoEdit", "NWEB_PHOTOEDIT")
        if photo_on is not None:
            html=replace_once(html,"var PE_FORCE=true;","var PE_FORCE="+("true" if photo_on else "false")+";")
            html=replace_once(html,'PE.on=PE_FORCE||BUILDCH.ch==="proto";','PE.on=PE_FORCE;')
    if src=="nweb.tpl.html":   # 字号设置：把所有 px 字号（font-size:Npx、font:Npx/Mpx 简写）写成乘 --fz（页面里按设置与系统文字大小算出，默认 1），源码照常写 px
        html=re.sub(r"font-size:(\d+(?:\.\d+)?)px",r"font-size:calc(\1px*var(--fz,1))",html)
        html=re.sub(r"(font:\s*(?:(?:italic|oblique|bold|normal|\d{3})\s+)*)(\d+(?:\.\d+)?)px(?:/(\d+(?:\.\d+)?)px)?(?=[\s,;}/])",lambda m:m.group(1)+"calc(%spx*var(--fz,1))"%m.group(2)+("/calc(%spx*var(--fz,1))"%m.group(3) if m.group(3) else ""),html)
        # iOS 点字号 <16px 的输入框会整页放大：输入控件（input/textarea/select、可编辑区 .pmed）的字号在任何档位都不低于 16px
        names=set()   # 模板里挂在 input/textarea/select 标签上的 class/id：只靠它们定样式的规则也要钳制
        for tg in re.findall(r"<(?:input|textarea|select)\b[^>]*>",html):
            for a in re.findall(r"class=\\?\"([^\"\\]+)",tg): names|={"."+x for x in a.split()}
            names|={"#"+a for a in re.findall(r"\bid=\\?\"([\w-]+)\\?\"",tg)}
        ctl=re.compile(r"(?:^|[\s>+~])(?:input|textarea|select|\.pmed|"+"|".join(re.escape(n) for n in sorted(names) if re.fullmatch(r"[.#][\w-]+",n))+r")(?:[\[.:#][^\s,>+~]*)*\s*$")
        def ctl_rule(m):
            sel,body=m.group(1),m.group(2)
            if sel.strip()=="html.v10chrome .imbox textarea": return m.group(0)  # The native shell handles focus zoom; Safari keeps the clamp.
            if "/*" in sel.rsplit("*/",1)[-1] or not any(ctl.search(x) for x in sel.split(",")): return m.group(0)
            if "font-size:" in body: body=re.sub(r"font-size:(?!max\()([^;}]+)",r"font-size:max(16px,\1)",body)
            elif re.search(r"(?:^|;)\s*font:",body):   # font 简写没有单写字号：取简写里的字号（没有就是继承）
                sz=re.search(r"font:[^;}]*?(calc\(\d+(?:\.\d+)?px\*var\(--fz,1\)\))",body)
                body+=";font-size:max(16px,%s)"%(sz.group(1) if sz else "1em")
            return sel+"{"+body+"}"
        html=re.sub(r"(?s)(<style[^>]*>)(.*?)(</style>)",lambda s:s.group(1)+re.sub(r"([^{}]+)\{([^{}]*)\}",ctl_rule,s.group(2))+s.group(3),html)
    html=re.sub(r"\{\{i:([a-z0-9-]+)\}\}",lambda m:ic(m.group(1)),html)
    html=re.sub(r"\{\{I:([a-z0-9-]+)\}\}",lambda m:json.dumps(ic(m.group(1))),html)
    if src=="nweb.tpl.html":   # 版本更新提示（b25）：本页的 build 标识 = 页面内容的哈希（占位符替换前算），同一个值写进 version.json
        import hashlib
        BID=hashlib.sha256(html.encode()).hexdigest()[:12]
        assert html.count("__NWEB_BUILDID__")==1,"模板里找不到 BUILDID 占位"
        html=html.replace("__NWEB_BUILDID__",BID)
        VJ=json.dumps({"version":VER,"build":BID,"buildNumber":BRAND["buildNumber"],**({"bundleId":BRAND["bundleId"]} if BRAND["bundleId"] else {}),"channel":CH,"kit":KIT_TAG,"kitCommit":KIT_SHA})+"\n"
        if CH!="proto" and not OUTN: open("out/version.json","w").write(VJ)   # out/nweb.html（演示联调页）只在非 proto 构建时更新，version.json 跟它一致
        NWEBHTML=html
        if CH=="proto": print("  proto：不改 out/nweb.html（那是演示联调用的）"); continue
    if OUTN: continue   # 品牌构建：不写 out/nweb.html、out/glass.html（那是演示联调页）
    open(dst,"w").write(html); print(dst,len(html),"bytes")

# ---- 产物 ----
# 真实模式（dev / canary / release）：out/web/ 就是后端的 NWEB_WEB_DIR；另存一份 out/web-<通道>/，几个通道的产物可以同时留着。
# prototype：out/proto/，纯静态（未知路径回退 index.html），演示模式，带演示素材 sample.mp4。
# 两种都带 /nview/（NView 外壳）。NView 本身另出一份 out/nview/。
import shutil
def manifest(name, start, bg, theme, mid, short=None):
    return json.dumps({"name":name,"short_name":short or name,"id":mid,"start_url":start,"scope":start,"display":"standalone","background_color":bg,"theme_color":theme,
        "icons":[{"src":start+"icon-192.png","sizes":"192x192","type":"image/png","purpose":"any"},{"src":start+"icon-512.png","sizes":"512x512","type":"image/png","purpose":"any"},
                 {"src":start+"icon-512-maskable.png","sizes":"512x512","type":"image/png","purpose":"maskable"},{"src":start+"icon.svg","sizes":"any","type":"image/svg+xml","purpose":"any"}]},ensure_ascii=False,indent=2)+"\n"
def fresh(d):
    if os.path.isdir(d): shutil.rmtree(d)
    os.makedirs(d)
# NView（与 NWEB 解耦的外壳，源码 nview/）
NV="out/nview"; fresh(NV)
nvh=open("nview/index.html",encoding="utf-8").read()
open(os.path.join(NV,"index.html"),"w",encoding="utf-8").write(nvh)
shutil.copyfile("nview/sw.js",os.path.join(NV,"sw.js"))
open(os.path.join(NV,"manifest.webmanifest"),"w").write(manifest("NView","/nview/","#1C1C1E","#1C1C1E","/nview/"))
write_brand_assets(NV)
def put_nview(root):
    shutil.copytree(NV,os.path.join(root,"nview"))
def site(root, html):
    fresh(root)
    # Keep the brand theme-color meta after the template's light/dark tags so
    # the same-origin brand value wins in Safari/Chromium media matching.
    h=html.replace("</head>",PWAHEAD+"</head>",1)
    open(os.path.join(root,"index.html"),"w",encoding="utf-8").write(h)
    swj=open("pwa/sw.js",encoding="utf-8").read()
    if APPN!="NWEB":   # 品牌构建：推送没带标题时的默认标题跟应用名走
        assert swj.count('d.title : "NWEB";')==1; swj=swj.replace('d.title : "NWEB";','d.title : '+json.dumps(APPN,ensure_ascii=False)+";")
    open(os.path.join(root,"sw.js"),"w",encoding="utf-8").write(swj)
    open(os.path.join(root,"manifest.webmanifest"),"w").write(manifest(LABEL,"/",COLORS[1],COLORS[0],MANID,SHORTN or None))
    open(os.path.join(root,"version.json"),"w").write(VJ)   # 版本更新提示：页面 fetch /version.json?t=…（no-store）
    write_brand_assets(root); put_nview(root)
    if os.path.exists(".kit/catalog.json"): shutil.copyfile(".kit/catalog.json",os.path.join(root,"kit-catalog.json"))   # 素材库页读的 Digitaq Kit 目录快照（tools/kit-sync.py 生成）
    if os.path.isdir("lib/designer/pages"): shutil.copytree("lib/designer/pages",os.path.join(root,"designer-pages"),dirs_exist_ok=True)   # T-156 G：设计器「从现有页面开始」的静态清单和各页图纸（见 lib/designer/pages/README）
    # Markdown 渲染扩展的按需加载文件（KaTeX、Mermaid、highlight.js），放在 /assets/（后端的保留路径）；第三方许可证放 /licenses/
    shutil.copytree("vendor/md/assets",os.path.join(root,"assets"))
    os.makedirs(os.path.join(root,"licenses"),exist_ok=True)
    for f in sorted(os.listdir("vendor")):
        if f.endswith("LICENSE.txt") or f.endswith("LICENSES.txt"): shutil.copyfile("vendor/"+f,os.path.join(root,"licenses",f))
    # 编辑器第三方许可原文来自素材库 md-editor（按 KIT_PIN 取出），站点上仍叫 nwedit-LICENSES.txt
    shutil.copyfile(".kit/editor/dist/LICENSES.txt",os.path.join(root,"licenses","nwedit-LICENSES.txt"))
if CH=="proto":
    site("out/proto",NWEBHTML)
    sample="out/sample.mp4" if os.path.exists("out/sample.mp4") else "sample.mp4"
    if os.path.exists(sample):
        shutil.copyfile(sample,"out/proto/sample.mp4")
    else:
        print("  proto：未包含演示媒体样本")
    outs=["out/proto"]
elif OUTN:
    site("out/web-"+OUTN,NWEBHTML)
    outs=["out/web-"+OUTN]
else:
    site("out/web",NWEBHTML)
    if os.path.isdir("out/web-"+CH): shutil.rmtree("out/web-"+CH)
    shutil.copytree("out/web","out/web-"+CH)
    outs=["out/web","out/web-"+CH]
if not OUTN:
    shutil.copyfile("pwa/sw.js","out/sw.js")
    if os.path.isdir("out/assets"): shutil.rmtree("out/assets")
    shutil.copytree("vendor/md/assets","out/assets")   # 演示联调用的 out/nweb.html 也要能按需加载
for o in outs+[NV]: print(o, sorted(os.listdir(o)))
# T-420：主题色默认值（品牌 themeColor、--accent 缺省、--thl 八色）必须与 theme-registry.json 一致，改了要显式登记，否则构建失败
import subprocess
_chk = Path(__file__).resolve().parent.parent / "tools/theme_registry_check.py"
if _chk.is_file():
    if subprocess.run([sys.executable, str(_chk)]).returncode:
        sys.exit("主题色默认值检查失败：见上（tools/theme_registry_check.py；要改请先在 frontend/theme-registry.json 登记）")
# T-434：选中文字的动作不许另做「跟着选区摆的浮层」（selectionchange 驱动＋定位在选区旁），要放进系统选中菜单；有就构建失败
_sel = Path(__file__).resolve().parent.parent / "tools/selection-overlay-check.py"
if _sel.is_file():
    if subprocess.run([sys.executable, str(_sel), "--root", str(Path(__file__).resolve().parent)]).returncode:
        sys.exit("选区浮层检查失败：见上（tools/selection-overlay-check.py；动作放进系统选中菜单，设计规范 §0 第 12 条）")
