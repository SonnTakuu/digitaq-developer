"""Copy proto's designer.js/.css into the worktree with the three wiring edits (rerun whenever proto updates source/).
Usage (from frontend/): python3 lib/designer/sync-from-proto.py ~/DigitaqAgent/kit-staging/handover/design-t163/source lib/designer"""
import re, shutil, sys
from pathlib import Path
src, dst = Path(sys.argv[1]), Path(sys.argv[2])
js = (src / 'designer.js').read_text()
n0 = js
# 1. placement rules and re-applying ops come from the shared module (modules/board/shared/advdoc.cjs, window.AdvDoc)
js, k1 = re.subn(r'function accepts\(doc, parent, type, movingId\) \{\n.*?\n\}\n', 'function accepts(doc, parent, type, movingId) { return window.AdvDoc.accepts(doc, parent, type, movingId) }\n', js, count=1, flags=re.S)
js, k2 = re.subn(r'function apply\(doc, ops\) \{\n.*?\n\}\n', 'function apply(doc, ops) { return window.AdvDoc.apply(doc, ops) }\n', js, count=1, flags=re.S)
# 2. one draft per polishing conversation
js, k3 = re.subn(r'\bLSD\b(?=[,)])', "LSD + ':' + DZ.adv", js)
# 3. back to "preview": the label T-120 shows (waiting when the sandbox has no address yet)
js, k4 = re.subn(r"esc\(t\('adv\.pvLive'\)\)", "esc(t(advUrl(CH.cur) ? 'adv.pvLive' : 'adv.pvWait'))", js)
assert (k1, k2, k4) == (1, 1, 1) and k3 >= 3, (k1, k2, k3, k4)
# 4. the ✓/✕ bar says how many did not fit after the agent's new version (spec 3「N 处没接上」), unless proto already does
k5 = 0
if '处没接上' not in js:
    js, k5 = re.subn(r"\+ n \+ ' 处改动</button>", "+ n + ' 处改动' + (DZ.failed.length ? '，' + DZ.failed.length + ' 处没接上' : '') + '</button>", js)
    assert k5 == 1
js = js.replace('/* T-163 原型设计器第 1 版（原型层，包在现行 Developer 网页外面）。', '/* T-163 原型设计器第 1 版。搬自 proto 原型 kit-staging/handover/design-t163/source/designer.js，只改几处（放置规则和重套用用共用的 AdvDoc、草稿按对话分开存、切回预览时的标签、✓／✕ 条上标没接上的处数），见 wire.js。', 1)
(dst / 'designer.js').write_text(js)
shutil.copyfile(src / 'designer.css', dst / 'designer.css')
for s in ('designer.js', 'designer.css'):
    assert '</script' not in (dst / s).read_text().lower() and '</style' not in (dst / s).read_text().lower()
print('ok', k1, k2, k3, k4, k5)
