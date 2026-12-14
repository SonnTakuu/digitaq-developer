#!/usr/bin/env python3
"""构建时从素材库（Digitaq Kit）的固定版本取出组件与样式，写进 frontend/.kit/（不进 git）。

Developer 仓库里不再存素材库的任何副本：frontend/kit/KIT_PIN 一行版本标签（kit-v主.次.修，只认 Kit main 上的标签）
就是全部引用，升级＝改这一行。build.py 开头调用 materialize()；也可单独跑：python3 frontend/kit_fetch.py [--force]（已是同一版本就不重取）。
DIGITAQ_KIT_HOME 指向素材库 Git 仓库（只读已提交的标签，不读工作区）。
"""
import hashlib, json, os, re, shutil, subprocess, sys, tempfile
from pathlib import Path

root = Path(__file__).resolve().parent
here = root / 'kit'          # 只放 KIT_PIN／KIT_COMMIT 与产品自己的 names.py
out_dir = root / '.kit'      # 取出物（gitignore）
sys.path.insert(0, str(here))
from names import N, X
home = Path(os.environ.get('DIGITAQ_KIT_HOME', '~/DigitaqAgent/digitaq-kit'))


def main_commit():
    """钉住的素材库版本（T-333 统一 SDK 第 3 步）：frontend/kit/KIT_PIN 写 kit-v主.次.修 标签，只认 main 上的标签；
    升版改 KIT_PIN 与 KIT_COMMIT 两个文件，做法见素材库 design/更新列车.md。"""
    pin = here / 'KIT_PIN'
    tag = pin.read_text().strip() if pin.exists() else ''
    if not tag:
        raise ValueError('frontend/kit/KIT_PIN 必须写一个版本标签（kit-v主.次.修）；不再允许取 main 最新')
    if not re.fullmatch(r'kit-v\d+\.\d+\.\d+(?:\.\d+)?', tag):
        raise ValueError(f'KIT_PIN 要写成 kit-v主.次.修（读到：{tag!r}）')
    ref = f'refs/tags/{tag}^{{commit}}'
    result = subprocess.run(['git', '-C', home, 'rev-parse', '--verify', ref], capture_output=True, text=True)
    if result.returncode:
        raise ValueError(f'无法读取 Kit 仓库的 {tag or "main"}（当前：{home}）')
    commit = result.stdout.strip()
    if subprocess.run(['git', '-C', home, 'merge-base', '--is-ancestor', commit, 'refs/heads/main']).returncode:
        raise ValueError(f'标签 {tag} 不在 Kit 的 main 上，不能钉')
    rec = here / 'KIT_COMMIT'
    if rec.exists() and rec.read_text().strip() != commit:
        raise ValueError(f'KIT_COMMIT（{rec.read_text().strip()[:8]}）与 {tag} 的提交（{commit[:8]}）不一致：升版要把两个文件一起改')
    return commit


def md_view_commit():
    """Markdown 正文（ui.markdown-view）单件的钉：frontend/kit/KIT_PIN_MD 写一个 kit-v0.2.n 标签（只认 main 上的标签），只从它取 web/md-view.js 这一个文件，
    其余仍按 KIT_PIN。理由（T-529）：整版 KIT_PIN 从 0.2.79 升到含 md-view 的新标签会带进上百版别的改动，赶 12-15 的车来不及整体重验；整版升版时删掉 KIT_PIN_MD 与下面的单件取法即可。"""
    pin = here / 'KIT_PIN_MD'
    tag = pin.read_text().strip() if pin.exists() else ''
    if not re.fullmatch(r'kit-v\d+\.\d+\.\d+(?:\.\d+)?', tag):
        raise ValueError(f'KIT_PIN_MD 要写成 kit-v主.次.修（读到：{tag!r}）')
    result = subprocess.run(['git', '-C', home, 'rev-parse', '--verify', f'refs/tags/{tag}^{{commit}}'], capture_output=True, text=True)
    if result.returncode:
        raise ValueError(f'无法读取 Kit 仓库的 {tag}（当前：{home}）')
    commit = result.stdout.strip()
    if subprocess.run(['git', '-C', home, 'merge-base', '--is-ancestor', commit, 'refs/heads/main']).returncode:
        raise ValueError(f'标签 {tag} 不在 Kit 的 main 上，不能钉')
    return commit


def read_blob(path, commit):
    ref = f'{commit}:{path}'
    result = subprocess.run(['git', '-C', home, 'cat-file', 'blob', ref], capture_output=True)
    if result.returncode:
        raise ValueError(f'无法读取 {ref}；请将 DIGITAQ_KIT_HOME 指向含该提交和文件的 Kit Git 仓库（当前：{home}）')
    if not result.stdout.strip():
        raise ValueError(f'Kit 文件为空：{ref}')
    return result.stdout


def snapshot(commit):
    read = lambda path: read_blob(path, commit)
    src = json.loads(read('catalog.json'))
    entries = sorted(src['entries'], key=lambda entry: entry['id'])
    digest, = (e for e in entries if e['id'] == 'ui.digest-card')
    if digest['status'] != 'stable' or digest['shared']['repo'] != 'digitaq-kit':
        raise ValueError('ui.digest-card 缺少已认可的 Kit 共用源')
    shared = {'repo': 'digitaq-kit', 'path': 'shared/chat-attachments.js', 'stylesheet': 'shared/chat-attachments.css'}
    for id_ in ('ui.chat-attachment-group', 'ui.chat-attachment-thumbnail'):
        found = [e.get('shared') for e in entries if e['id'] == id_]
        if len(found) != 1 or not isinstance(found[0], dict) or any(found[0].get(k) != v for k, v in shared.items()):
            raise ValueError(f'Kit 目录 {commit}:catalog.json 中 {id_} 缺少唯一的 JS/CSS 共用源登记')

    try: not_node = set(json.loads(read('catalog/api-pending.json')).get('notNode') or {})
    except ValueError: not_node = set()
    out, missing = [], []
    for e in entries:
        names = e.get('names') if isinstance(e.get('names'), dict) else {}
        en, ja, al = N.get(e['id'], ('', '', []))
        if e['id'] not in N and not names: missing.append(e['id'])
        row = {'id': e['id'], 'kind': e['kind'],
               'name': {'zh': names.get('zh') or e['name'], 'en': names.get('en') or en or e['id'], 'ja': names.get('ja') or ja or e['name']},
               'aliases': (lambda base: base + [a for a in X.get(e['id'], []) if a not in base])(e.get('aliases') or al), 'purpose': e['purpose'], 'platforms': e.get('platforms', []),
               'products': e.get('products', []), 'status': e.get('status', ''), 'depends': e.get('depends', [])}
        if e['kind'] != 'mod':
            row.update(usage=e.get('usage', ''), editable=e.get('editable', []), fixed=e.get('fixed', []))
        row.update((key, e[key]) for key in ('tier', 'group', 'icon', 'composedOf', 'usedIn', 'detect', 'api', 'designer', 'swiftui') if key in e)   # designer／swiftui：容器的设计器栏与 SwiftUI 对应（T-474 第 6 路），设计器与服务端的容器表由它生成   # api：积木接口（积木与模块接口约定 1.2），设计器与服务端校验都读它
        if e['id'] in not_node: row['notNode'] = True   # 由容器或外壳画、设计文档里不作节点（Kit catalog/api-pending.json 的 notNode）：设计器素材面板不列
        out.append(row)
    files = {Path(path).name: read(path) for path in (shared['path'], shared['stylesheet'], 'tokens/shape.css', 'components/status-dot.css', 'components/provider-icons.js', *(f'components/input-bar/{name}' for name in ('input-bar.js', 'voice-live.js', 'preview.js', 'input-bar.css', 'voice.css')))}
    files['web/color.css'] = read('tokens/color.css')   # 灰字 --ink2-ink 等文字色令牌（token.color）：原样取出，模板用 /*{{KIT:color.css}}*/ 内联
    files["count-badge.css"] = read("components/count-badge/count-badge.css")
    files['board-pending-icon.json'] = read('components/board-pending-icon/inbox.json')
    files['status-icons.json'] = read('components/workflow-icons/status.json')   # token.status-icons：工单状态固定图标（版本页清单、首页开发进度小卡，T-395）
    # 页面骨架样式与小件（胶囊、圆钮、胶囊组、底部卡片、菜单行）：Kit web/ 下的正本原样取出，模板用 /*{{KIT:…}}*/ 内联
    for name in ('menu.css', 'capsule.css', 'capsule-group.css', 'round-button.css', 'sheet.css', 'menu-row.js'):
        files['web/' + name] = read('web/' + name)
    # 看板标签（ui.badge／ticket-type／标签图形）：Kit components/board-tags（kit-v1.2.1 起）
    for name in ('board-tags.css', 'board-tag-icons.json'):
        files[name] = read('components/board-tags/' + name)
    # ui.scope-chips 横向选项条与 ui.segment 视图切换写法（.dq-vs）：组件正本原样同步，模板用 /*{{KIT:…}}*/ 内联（T-314）
    for name in ('scope-chips/scope-chips.css', 'scope-chips/scope-chips.js', 'view-switch/view-switch.css', 'view-switch/view-switch.js'):
        files['web/' + Path(name).name] = read('components/' + name)
    # T-486 ui.chart（额度检查器「往后七天」）：从正式标签取出，供模板内联。
    for name in ('chart.css', 'chart.js'):
        files['web/' + name] = read('components/chart/' + name)
    files['web/digest-card.css'] = read(digest['shared']['path'])
    # T-293 Developer 外壳（页首、玻璃、颜色、动态按钮、档位）：Kit 正本原样取出，模板用 /*{{KIT:…}}*/ 内联
    for path in ('web/layout.css', 'web/layout.js', 'web/glass.css', 'web/page-head.css', 'web/page-head.js', 'web/tier.js', 'web/edge-fade.css', 'tokens/color.css',
                 'components/dynamic-button/dynamic-button.css', 'components/dynamic-button/dynamic-button.js'):
        files['web/' + Path(path).name] = read(path)
    # ui.slash-menu 输入框的 / 命令提示（DQSlashMenu）：组件正本原样同步，模板用 /*{{KIT:slash-menu.js}}*/ 内联（T-330，流用自 T-183）
    files['web/slash-menu.js'] = read('web/slash-menu.js')
    # ui.attachment-tray（待发附件条外观）与 mod.attachment-composer（选文件、粘贴拖入取文件）：原样取出，模板用 /*{{KIT:…}}*/ 内联（T-341）
    for name in ('attachment-composer.css', 'attachment-composer.js'):
        files['web/' + name] = read('shared/' + name)
    # mod.md-editor（所见即所得编辑器）：打包产物与样式原样取出（T-341，D-1531）
    files['web/md-editor.css'] = read('components/md-editor/md-editor.css')
    files['editor/dist/nwedit.min.js'] = read('components/md-editor/dist/nwedit.min.js')
    files['editor/dist/LICENSES.txt'] = read('components/md-editor/dist/LICENSES.txt')
    # 原型设计器七件（ui.inspector-rail／structure-tree／selection-frame／tier-compare-grid／check-ring／device-frame／before-after）：正本原样取出，构建时随设计器样式内联（T-156 第一期 C）
    files['web/designer-kit.css'] = read('components/designer/designer.css')
    # 设计文档 → 可运行界面（T-156 第三期，积木与模块接口约定 4.1）：画法登记表＋渲染器、模块目录调用、容器版式，原样取出，构建时内联
    for name in ('render.js', 'render.css', 'modules.js'):
        files['web/' + name] = read('web/' + name)
    files['web/color-tokens.css'] = read('tokens/color.css')   # 七件用到的语义色变量（--accent-ink／--accent-fill／--red-ink…），只新增变量、不改产品已有的
    # 设计器方案页（T-156 第二期）：要／不要用 ui.dynamic-button（ui.before-after 的规定），验收条目用 ui.check-circle；正本原样取出，随设计器内联
    for name in ('dynamic-button/dynamic-button.css', 'dynamic-button/dynamic-button.js', 'check-circle/check-circle.css'):
        files['web/' + Path(name).name] = read('components/' + name)
    files['web/md-view.js'] = read_blob('web/md-view.js', md_view_commit())   # ui.markdown-view 正本（T-529）：单件钉 KIT_PIN_MD，模板用 KIT 标记 md-view.js 内联
    for name, contents in files.items():
        contents.decode('utf-8')
        tag = b'</script' if name.endswith('.js') else b'</style'
        if tag in contents.lower():
            raise ValueError(f'Kit 文件不能内联：{name} 含 HTML 结束标签')
    # 断点白名单检查正本（不内联，只给 T-156 显示检查用；镜像里装到 /app/kit-tools，见 Dockerfile 的 ADVCHECK_KIT_TOOLS）
    files['tools/breakpoint_check.py'] = read('tools/breakpoint_check.py')
    files['KIT_COMMIT'] = (commit + '\n').encode('ascii')
    files['KIT_PIN'] = (here / 'KIT_PIN').read_text().encode('utf-8')
    files['catalog.json'] = (json.dumps({'generated': src.get('generated'), 'groups': src['groups'], 'entries': out}, ensure_ascii=False, separators=(',', ':')) + '\n').encode('utf-8')
    return files, missing, len(out)


def materialize(force=False):
    """按 KIT_PIN 把素材库固定版本取到 frontend/.kit/；已是同一提交就不重取。返回（标签，提交号）。"""
    commit = main_commit()
    tag = (here / 'KIT_PIN').read_text().strip()
    stamp = out_dir / '.stamp'
    # 取出物的标记＝提交号＋本脚本与 names.py 的内容摘要：换了版本或换了取法都会重取
    mark = commit + '+' + md_view_commit() + ' ' + hashlib.sha256(Path(__file__).read_bytes() + (here / 'names.py').read_bytes()).hexdigest()[:16]
    if not force and stamp.exists() and stamp.read_text().strip() == mark:
        return tag, commit
    files, missing, count = snapshot(commit)
    tmp = Path(tempfile.mkdtemp(prefix='.kit-tmp-', dir=root))
    for name, contents in files.items():
        (tmp / name).parent.mkdir(parents=True, exist_ok=True)
        (tmp / name).write_bytes(contents)
    (tmp / '.stamp').write_text(mark + '\n')
    shutil.rmtree(out_dir, ignore_errors=True)
    tmp.replace(out_dir)
    print(f'kit {tag} {commit}: {count} entries -> frontend/.kit' + (f'; no proposed name for: {", ".join(missing)}' if missing else ''))
    return tag, commit


def main():
    try:
        materialize(force='--force' in sys.argv)
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
        raise SystemExit(f'素材库固定版本取出失败：{error}') from None


if __name__ == '__main__':
    main()
