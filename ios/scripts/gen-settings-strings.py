#!/usr/bin/env python3
"""从网页词典 frontend/dict/{zh,ja,en}.json 抽「登录与设置」原生页要用的词，生成 Settings/SettingsStrings.swift。
原生页的叫法与网页同一份词典，改词只改词典、重跑本脚本。用法：python3 ios/scripts/gen-settings-strings.py"""
import json, pathlib
root = pathlib.Path(__file__).resolve().parents[2]
KEYS = """settings.title common.back common.done common.loading
acct.title acct.desc acct.displayName acct.username acct.role acct.signOut acct.pw.title acct.pw.old acct.pw.new acct.pw.new2 acct.pw.errOld acct.pw.done acct.pw.note
general.title general.descB about.title about.appVersion about.server about.build about.channel about.ch.dev about.ch.canary
lang.title lang.note appearance.title appearance.desc appearance.theme appearance.auto appearance.light appearance.dark appearance.fontsize appearance.fs.s appearance.fs.m appearance.fs.l appearance.fs.xl appearance.fontsizeNote
notif.title notif.devOff notif.preview notif.previewNote notif.collab notif.collab.card notif.collab.note
push.device push.status push.st.srvoff push.note.srvoff push.devices push.devRemove push.devNone push.devRemoved push.test push.test.sent push.test.fail push.st.n push.note.n push.st.d push.st.c
admin.title admin.desc admin.users admin.addUser admin.role.admin admin.role.member admin.disabledBadge admin.f.un admin.f.dn admin.f.pw admin.f.role admin.f.lang admin.f.disabled admin.ph.required admin.ph.optional admin.ph.pw admin.pwShow admin.pwHide admin.pwHint admin.langDefault admin.added admin.lastAdmin admin.lastAdminOff admin.cantDisableSelf admin.offNote admin.toast.disabled admin.toast.enabled admin.resetPw admin.resetPwNote admin.resetDone admin.f.newPw admin.langNote admin.err.unRequired
login.sub login.username login.password login.signIn login.fail login.noAccount login.busy login.sso login.expired setup.sub setup.pw2 setup.unHint setup.err.unFormat setup.err.pwMismatch setup.go setup.busy""".split()
out = ["// 由 ios/scripts/gen-settings-strings.py 从 frontend/dict/*.json 生成，别手改。", "enum SettingsDict {", "    static let table: [String: [String: String]] = ["]
for lang in ("zh", "ja", "en"):
    d = json.load(open(root / "frontend/dict" / f"{lang}.json"))
    out.append(f'        "{lang}": [')
    for k in KEYS:
        if k in d:
            out.append(f'            {json.dumps(k)}: {json.dumps(d[k], ensure_ascii=False)},')
    out.append("        ],")
out += ["    ]", "}", ""]
(root / "ios/DigitaqDev/NativePages/Settings/SettingsStrings.swift").write_text("\n".join(out))
missing = [k for k in KEYS if k not in json.load(open(root/"frontend/dict/zh.json"))]
print("missing in zh:", missing)
