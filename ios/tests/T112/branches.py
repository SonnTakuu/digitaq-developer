"""Run the actual PushOpen Swift with only UIKit/WebKit imports replaced by a recorder.
This is a branch test, not a WebKit or notification end-to-end test.
"""
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[3]
PKG = ROOT / 'ios/Packages/DigitaqShellKit/Sources/DigitaqShellKit'
SHIM = '''import Foundation
import CoreFoundation
@MainActor public final class WKWebView {
    var url: URL?
    var isLoading = false
    var answers: [String] = []
    var probes = 0
    var loads = 0
    func evaluateJavaScript(_ js: String, completionHandler: @escaping (Any?, Error?) -> Void) {
        probes += 1
        completionHandler(answers.isEmpty ? "missing" : answers.removeFirst(), nil)
    }
    func load(_ r: URLRequest) { loads += 1 }
}
'''
CASES = '''
@MainActor func run() async {
    let base = URL(string:"https://fixture.invalid")!
    let cases: [(String, URL?, Bool, [String], String, Bool, Int, PushOpen.Result?)] = [
        ("hot",base,false,["accepted"],"/card",true,1,.accepted),
        ("loading",base,true,["accepted"],"/card",false,0,nil),
        ("no_document",nil,false,["accepted"],"/card",false,0,nil),
        ("untrusted",URL(string:"https://else.invalid"),false,["accepted"],"/card",false,0,nil),
        ("temporary_missing",base,false,["missing","accepted"],"/card",true,2,.accepted),
        ("rejected",base,false,["rejected","rejected","accepted"],"/card",true,2,.refused),
        ("js_error",base,false,["error","error"],"/card",true,2,.refused),
        ("login",base,false,["auth"],"/card",true,1,.waiting),
        ("invalid",base,false,["accepted"],"//else.invalid",true,0,.refused)
    ]
    for (name,url,loading,answers,path,handled,probes,result) in cases {
        let view = WKWebView(); view.url=url; view.isLoading=loading; view.answers=answers
        var received: PushOpen.Result?
        let started = PushOpen.open(path:path,webView:view,base:base,isAllowed:{$0.host==base.host},isCurrent:{true}) { received=$0 }
        try! await Task.sleep(for:.milliseconds(700))
        precondition(started==handled && view.probes==probes && view.loads==0 && received==result,name)
        print("PASS \\(name) js=\\(view.probes) load=\\(view.loads)")
    }
    let view = WKWebView(); view.url=base; view.answers=["missing","accepted"]
    var current=true; var callbacks=0
    _ = PushOpen.open(path:"/old",webView:view,base:base,isAllowed:{_ in true},isCurrent:{current}) { _ in callbacks += 1 }
    current=false
    try! await Task.sleep(for:.milliseconds(700))
    precondition(view.probes==1 && callbacks==0 && view.loads==0)
    print("PASS superseded_retry js=1 callback=0 load=0")
}
await run()
'''
chunks = [SHIM]
for name in ['ShellJSON', 'PushRules', 'PushOpen']:
    chunks.append((PKG / (name + '.swift')).read_text().replace('import UIKit\n', '').replace('import WebKit\n', ''))
folder = ROOT / 'evidence/swift-branches'
folder.mkdir(parents=True, exist_ok=True)
script = folder / 'branches.swift'
center_source = (PKG / 'PushCenter.swift').read_text()
methods = center_source[center_source.index('    public func handleOpen('):center_source.index('    // MARK: 调试钩子')]
# Extract the actual pending/identity methods; notification framework plumbing is not under test here.
center = '''
@MainActor final class PendingCenter {
    var pendingOpen: String?
    var openID = UUID()
    var delivering = false
    var seenResponses: [String] = []
    var lastOpened: String?
    var onOpen: ((String, UUID) -> Bool)?
''' + methods + '\n}\n'
center_cases = '''
@MainActor func pendingTests() {
    let pc = PendingCenter()
    var opens = 0
    pc.onOpen = { _,_ in opens += 1; return false }
    let payload: [String:Any] = ["url":"/one", "tag":"test", "ts":NSNumber(value:100)]
    pc.handleOpen(payload,via:"scene")
    let oldID = pc.openID
    pc.handleOpen(payload,via:"tap",responseID:"request-plus-date")
    precondition(opens==1 && pc.pendingOpen=="/one")
    precondition(pc.takePendingOpen()=="/one" && pc.pendingOpen=="/one")
    pc.handleOpen(["url":"/two","ts":NSNumber(value:101)],via:"tap")
    pc.finishOpen(oldID,accepted:true)
    precondition(pc.pendingOpen=="/two")
    pc.handleOpen(["url":"//external.invalid"],via:"tap")
    precondition(pc.pendingOpen=="/two")
    pc.finishOpen(pc.openID,accepted:true)
    precondition(pc.pendingOpen==nil)
    pc.handleOpen(["url":"/two","ts":NSNumber(value:102)],via:"tap")
    precondition(opens==3 && pc.pendingOpen=="/two")
    print("PASS pending: scene/delegate dedupe, latest-wins, stale-ack, non-consuming-read, invalid-input, new-delivery-same-path")
}
await pendingTests()
'''
script.write_text('\n'.join(chunks + [center, CASES, center_cases]))
subprocess.run(['xcrun', 'swift', '-module-cache-path', str(ROOT/'build/swift-test-cache'), str(script)], check=True)
