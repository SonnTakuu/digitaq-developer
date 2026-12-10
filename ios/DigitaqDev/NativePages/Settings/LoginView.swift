// T-431 登录与设置（原生）：登录（S1）与首次建管理员（S1.1）。同一后端接口 POST /api/auth/signin、/api/setup，
// 登录成功后把 nweb_sid 放进网页容器的 Cookie 库（PageAPI.signIn），再让网页重新加载——原生与网页共用这一个登录。
import DigitaqNativeKit
import SwiftUI

struct LoginView: View {
    let ctx: NativePageContext
    let model: SettingsModel
    @State private var un = ""
    @State private var dn = ""
    @State private var pw = ""
    @State private var pw2 = ""
    @State private var busy = false
    @State private var error: String?
    @State private var loaded = false

    private var setup: Bool { model.config?.needsSetup == true }

    var body: some View {
        PageStack(title: model.t(setup ? "setup.sub" : "login.signIn")) {
            ScrollView {
                VStack(spacing: 12) {
                    Text(model.t(setup ? "setup.sub" : "login.sub")).font(.subheadline).foregroundStyle(.secondary).padding(.bottom, 8)
                    KitTextField(model.t("login.username"), text: $un).accessibilityIdentifier("login.username")
                    if setup { KitTextField(model.t("admin.f.dn") + " · " + model.t("admin.ph.optional"), text: $dn) }
                    KitTextField(model.t("login.password"), text: $pw, secure: true, showLabel: model.t("admin.pwShow"), hideLabel: model.t("admin.pwHide"))
                        .accessibilityIdentifier("login.password")
                    if setup { KitTextField(model.t("setup.pw2"), text: $pw2, secure: true, showLabel: model.t("admin.pwShow"), hideLabel: model.t("admin.pwHide")) }
                    if let error { Text(error).font(.footnote).foregroundStyle(.red).multilineTextAlignment(.center) }
                    else if setup { Text(model.t("setup.unHint")).font(.footnote).foregroundStyle(.secondary).multilineTextAlignment(.center) }
                    KitCapsule(busy ? model.t(setup ? "setup.busy" : "login.busy") : model.t(setup ? "setup.go" : "login.signIn"), tint: DevTint.accent, action: submit)
                        .disabled(busy || un.isEmpty || pw.isEmpty).frame(maxWidth: .infinity)
                        .accessibilityIdentifier("login.submit")
                    ForEach(model.config?.auth?.idps ?? [], id: \.id) { idp in
                        // 单点登录走网页的流程（回调在浏览器里完成），原生页只负责把人送过去。
                        KitCapsule(model.t("login.sso", ["name": idp.title ?? idp.id ?? ""])) { ctx.openWeb("/") }.frame(maxWidth: .infinity)
                    }
                    if !setup { Text(model.t("login.noAccount")).font(.footnote).foregroundStyle(.secondary).padding(.top, 4) }
                }
                .frame(maxWidth: 420).padding(.horizontal, 20).padding(.top, 24).frame(maxWidth: .infinity)
            }
            .scrollDismissesKeyboard(.interactively)
            .task { if !loaded { loaded = true; try? await model.refresh(signedIn: false) } }
        }
    }

    private func submit() {
        if setup && pw != pw2 { error = model.t("setup.err.pwMismatch"); return }
        error = nil; busy = true
        Task {
            do {
                if setup { try await model.setup(username: un, displayName: dn.isEmpty ? un : dn, password: pw) }
                else { try await model.signIn(username: un.trimmingCharacters(in: .whitespaces), password: pw) }
                pw = ""; pw2 = ""
                ctx.openWeb("/")   // 登录好了：关原生页、网页带着新登录重新加载
            } catch let e as PageAPIError {
                error = e.code == "bad_credentials" ? model.t("login.fail") : (e.message.isEmpty ? e.code : e.message)
            } catch let e { error = model.errorText(e) }
            busy = false
        }
    }
}
