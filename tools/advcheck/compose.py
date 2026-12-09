#!/usr/bin/env python3
"""T-156 第二期：方案图（一图一开关）——同一档、同一明暗的改前／改后两张图比一下，有变化就圈出改动处、拼成一张并排图。
由 modules/board/server/collab/advplan.mjs 调用（不调用模型），也可单独跑。

stdin 一份 JSON：{pairs: [{key, before: <png 或 null>, after: <png>}], outDir}
stdout 一份 JSON：{pairs: [{key, changed, bbox: [x, y, w, h] | null, before: <圈好的改前>, after: <圈好的改后>, pair: <并排图>}]}
  - 两张一模一样：changed=false，不出图（没变化的档位不出方案图）。
  - 没有改前（第一次提交）：changed=true、bbox=null，并排图只有改后一张。
圈：主题色圆角框，比改动处外扩 12 像素；并排图左改前、右改后，中间留缝，最宽 2400（太大的图看板上传不了）。
环境：Pillow（与 tools/advcheck/render.py、tools/visual-check 同一套 python）。
"""
import json, os, sys
from PIL import Image, ImageChops, ImageDraw

ACCENT = (10, 132, 255, 255)   # 主题色（--accent，与选中描边同色）
PAD, STROKE, RADIUS, GAP = 12, 6, 18, 48
MAX_SIDE, MAX_PAIR = 1600, 2400


def shrink(im, w):
    if im.width <= w:
        return im
    return im.resize((w, round(im.height * w / im.width)), Image.Resampling.LANCZOS)


def ring(im, box):
    """在 im 上画圈（box 是改动处的 x0,y0,x1,y1）；返回新图。"""
    out = im.convert("RGBA").copy()
    if box:
        x0, y0, x1, y1 = box
        d = ImageDraw.Draw(out)
        d.rounded_rectangle([max(0, x0 - PAD), max(0, y0 - PAD), min(out.width - 1, x1 + PAD), min(out.height - 1, y1 + PAD)],
                            radius=RADIUS, outline=ACCENT, width=STROKE)
    return out


def blocks(path):
    """出图时一起存下的组件块矩形（render.py 的 .blocks.json）；没有就当没有。"""
    try:
        return json.load(open(path + ".blocks.json"))
    except (OSError, ValueError, TypeError):
        return []


def whole_blocks(box, rects):
    """像素变了的范围碰到哪块组件，就把整块圈进来（按钮只变了右半、文字变了几个字，也圈住整个按钮）。"""
    x0, y0, x1, y1 = box
    ox0, oy0, ox1, oy1 = box
    for rx0, ry0, rx1, ry1 in rects:
        if rx0 < ox1 and rx1 > ox0 and ry0 < oy1 and ry1 > oy0:
            x0, y0, x1, y1 = min(x0, rx0), min(y0, ry0), max(x1, rx1), max(y1, ry1)
    return (x0, y0, x1, y1)


def one(p, out_dir):
    key = p["key"]
    after = Image.open(p["after"]).convert("RGBA")
    before = Image.open(p["before"]).convert("RGBA") if p.get("before") else None
    box = None
    if before is not None:
        if before.size != after.size:
            box = (0, 0, after.width, after.height)
        else:
            box = ImageChops.difference(before.convert("RGB"), after.convert("RGB")).getbbox()
            if box is None:
                return {"key": key, "changed": False, "bbox": None, "before": None, "after": None, "pair": None}
            box = whole_blocks(box, blocks(p["after"]) + blocks(p["before"]))
    a = ring(after, box)
    b = ring(before, box) if before is not None else None
    os.makedirs(out_dir, exist_ok=True)
    pa, pb, pp = (os.path.join(out_dir, "%s-%s.png" % (key, s)) for s in ("after", "before", "pair"))
    shrink(a, MAX_SIDE).save(pa, optimize=True)
    if b is not None:
        shrink(b, MAX_SIDE).save(pb, optimize=True)
        pair = Image.new("RGBA", (b.width + GAP + a.width, max(b.height, a.height)), (0, 0, 0, 0))
        pair.paste(b, (0, 0))
        pair.paste(a, (b.width + GAP, 0))
    else:
        pb, pair = None, a
    shrink(pair, MAX_PAIR).save(pp, optimize=True)
    return {"key": key, "changed": True, "bbox": [box[0], box[1], box[2] - box[0], box[3] - box[1]] if box else None,
            "before": pb, "after": pa, "pair": pp}


def main():
    req = json.load(sys.stdin)
    out_dir = req["outDir"]
    json.dump({"pairs": [one(p, out_dir) for p in req.get("pairs") or []]}, sys.stdout, ensure_ascii=False)


if __name__ == "__main__":
    main()
