#!/usr/bin/env python3
"""主题色默认值登记检查（T-420）。不调模型、不起浏览器，读源码。

    python3 tools/theme_registry_check.py [ROOT] [--registry FILE]

ROOT 默认是本仓库根；--registry 默认 ROOT/frontend/theme-registry.json（查旧版本时用现在这份登记去量旧代码）。
检查：① 每份品牌文件（brand/brand.json、frontend/brands/*/brand.json）的 themeColor 必须与登记表一致，没登记的品牌文件失败，
登记里的禁用色（紫 #5B33E8）出现在品牌文件或模板里失败；② 模板里 :root／深色的 --accent 缺省、THC 主题名表、每个主题的 --thl、
服务端缺省主题（server/index.mjs）与登记表逐项相同。任何一项变了而登记表没跟着改，退出码 1。"""
import json, re, sys
from pathlib import Path

import argparse
ap = argparse.ArgumentParser()
ap.add_argument('root', nargs='?', default=str(Path(__file__).resolve().parent.parent))
ap.add_argument('--registry')
opts = ap.parse_args()
root = Path(opts.root).resolve()
reg_path = Path(opts.registry).resolve() if opts.registry else root / 'frontend/theme-registry.json'
reg = json.loads(reg_path.read_text())
bad = []


def fail(msg):
    bad.append(msg)


def rd(rel):
    p = root / rel
    return p.read_text(encoding='utf-8') if p.is_file() else None


# ① 品牌文件
found = {}
for p in [root / 'brand/brand.json', *sorted((root / 'frontend/brands').glob('*/brand.json'))]:
    if p.is_file():
        found[str(p.relative_to(root))] = json.loads(p.read_text()).get('themeColor', '')
for rel, color in found.items():
    want = reg['brandFiles'].get(rel)
    if want is None:
        fail(f'品牌文件 {rel} 的 themeColor {color} 没登记（登记到 {reg_path.name} 的 brandFiles）')
    elif color.lower() != want.lower():
        fail(f'品牌主题色 {rel}: 代码 {color}，登记 {want}（改了就要在登记表里显式登记）')
for rel in reg['brandFiles']:
    if rel not in found:
        fail(f'登记了品牌文件 {rel} 但仓库里没有')
tpl = rd('frontend/nweb.tpl.html') or ''
for forbid in reg.get('forbiddenColors', []):
    for rel, color in found.items():
        if color.lower() == forbid.lower():
            fail(f'{rel} 用了禁用主题色 {forbid}')
    if forbid.lower() in tpl.lower():
        fail(f'frontend/nweb.tpl.html 里出现禁用主题色 {forbid}')

# ② 模板里的主题缺省
if not tpl:
    fail('没找到 frontend/nweb.tpl.html')
else:
    light = re.search(r'^:root\{\s*--fill:[^}]*?--accent:(#[0-9a-fA-F]{3,6})', tpl, re.M | re.S)
    dark = re.search(r'@media \(prefers-color-scheme:dark\)\{:root\{[^}]*?--accent:(#[0-9a-fA-F]{3,6})', tpl)
    for name, m in (('light', light), ('dark', dark)):
        want = reg['baseAccent'][name]
        if not m:
            fail(f'模板里没找到 {name} 的 --accent 缺省')
        elif m.group(1).lower() != want.lower():
            fail(f'底座 --accent 缺省（{name}）: 代码 {m.group(1)}，登记 {want}')
    thc = re.search(r'var THC=\[([^\]]*)\]', tpl)
    names = re.findall(r'"([a-z]+)"', thc.group(1)) if thc else []
    if not names or names[0] != reg['instanceDefaultTheme']:
        fail(f'THC 主题表第一项（缺省主题）: 代码 {names[:1]}，登记 {reg["instanceDefaultTheme"]}')
    code_themes = {m.group(1): m.group(2).lower() for m in re.finditer(r'html\[data-thc=([a-z]+)\]\{[^}]*?--thl:(#[0-9a-fA-F]{6})', tpl)}
    for n in names[1:]:
        if n not in reg['themes']:
            fail(f'主题 {n} 没登记')
        elif code_themes.get(n) != reg['themes'][n].lower():
            fail(f'主题 {n} 的 --thl: 代码 {code_themes.get(n)}，登记 {reg["themes"][n]}')
    for n in reg['themes']:
        if n not in names[1:]:
            fail(f'登记了主题 {n} 但 THC 表里没有')
srv = rd('server/index.mjs') or ''
m = re.search(r"\?\? \{ theme: '([a-z]+)'", srv)
if not m:
    fail('server/index.mjs 里没找到实例缺省主题')
elif m.group(1) != reg['instanceDefaultTheme']:
    fail(f'服务端缺省主题: 代码 {m.group(1)}，登记 {reg["instanceDefaultTheme"]}')

if bad:
    print('FAIL 主题色默认值未登记／与登记不符（%d 处）：' % len(bad))
    for b in bad:
        print('  - ' + b)
    sys.exit(1)
print(f'OK 主题色默认值与登记表一致（品牌文件 {len(found)} 份、主题 {len(reg["themes"])} 个）')
