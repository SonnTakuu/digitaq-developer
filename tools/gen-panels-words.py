#!/usr/bin/env python3
"""T-431：从网页词典 frontend/dict/{zh,en,ja}.json 抄出「简报、运行状况、额度」用到的词条，生成原生页的用词表（同一套叫法）。
用法：python3 tools/gen-panels-words.py   （改词典后重跑，输出 ios/DigitaqDev/NativePages/Panels/PanelsWords.swift）"""
import json, os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PREFIX = ("aiu.", "ai.", "dg.", "cb.pu.", "pj.dur.")
EXTRA = ("cb.page.digest", "pj.ago", "sv.say", "sv.pickFail", "common.retry", "common.close", "cb.rs.review", "cb.pu.title")
def esc(s): return s.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n")
out = ["// 由 tools/gen-panels-words.py 从网页词典生成，勿手改。简报／运行状况／额度面板的用词，与网页同一套叫法。",
       "import Foundation", "", "extension PanelsWords {", "    static let table: [String: [String: String]] = ["]
for lang in ("zh", "en", "ja"):
    d = json.load(open(os.path.join(ROOT, "frontend/dict", lang + ".json"), encoding="utf-8"))
    out.append(f'        "{lang}": [')
    for k in sorted(d):
        if k.startswith(PREFIX) or k in EXTRA:
            out.append(f'            "{k}": "{esc(d[k])}",')
    out.append("        ],")
out += ["    ]", "}", ""]
open(os.path.join(ROOT, "ios/DigitaqDev/NativePages/Panels/PanelsWords.swift"), "w", encoding="utf-8").write("\n".join(out))
