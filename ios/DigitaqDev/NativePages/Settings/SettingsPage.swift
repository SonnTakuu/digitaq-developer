// T-431 登录与设置（原生）：根。未登录＝登录页（首个管理员＝建号页）；已登录＝设置：窄档一层一层（NavigationStack），
// 中档起左栏分类＋右栏页（NavigationSplitView，都由 DigitaqPageKit 的 PageSplit 按档位给）。结构和叫法同网页 S1–S2（结构树.md）。
import DigitaqNativeKit
import SwiftUI

enum SettingsRoute: String, Hashable, CaseIterable, Identifiable {
    case acct, general, appearance, notif, admin
    var id: String { rawValue }
    var icon: String {
        switch self {
        case .acct: "person.crop.circle"
        case .general: "gearshape"
        case .appearance: "paintpalette"
        case .notif: "bell"
        case .admin: "shield"
        }
    }
    var tint: Color {
        switch self {
        case .acct, .general: .gray
        case .appearance: .blue
        case .notif: .red
        case .admin: Color(white: 0.4)
        }
    }
    @MainActor func title(_ m: SettingsModel) -> String { m.t(titleKey) }
    var titleKey: String {
        switch self {
        case .acct: "acct.title"
        case .general: "general.title"
        case .appearance: "appearance.title"
        case .notif: "notif.title"
        case .admin: "admin.title"
        }
    }
    /// 网页地址 /settings/<键> 的第一段（含细项页的键）归到哪个分类。
    static func from(webKey: String?) -> SettingsRoute? {
        switch webKey {
        case "acct", "pwd", "embybind": .acct
        case "general", "about", "lang": .general
        case "appearance": .appearance
        case "notif": .notif
        case "admin", "users", "adduser", "svcnames": .admin
        default: nil
        }
    }
}

struct SettingsPage: View {
    let ctx: NativePageContext
    @State private var model: SettingsModel
    @State private var selection: SettingsRoute?

    init(ctx: NativePageContext) {
        self.ctx = ctx
        _model = State(initialValue: SettingsModel(api: ctx.api))
        let first = ctx.params["path"].flatMap { $0.split(separator: "/").dropFirst().first.map(String.init) }
        _selection = State(initialValue: SettingsRoute.from(webKey: first))
    }

    var body: some View {
        Group {
            switch ctx.session.state {
            case .signedOut: LoginView(ctx: ctx, model: model)
            case .signedIn, .unknown: SettingsRoot(ctx: ctx, model: model, selection: $selection)
            }
        }
        .environment(model)
        .notice(model)
    }
}

private struct SettingsRoot: View {
    let ctx: NativePageContext
    let model: SettingsModel
    @Binding var selection: SettingsRoute?
    @Environment(\.pageTier) private var tier

    private var routes: [SettingsRoute] { SettingsRoute.allCases.filter { $0 != .admin || model.me?.isAdmin == true } }

    var body: some View {
        PageSplit(title: model.t("settings.title"), selection: $selection) {
            ForEach(routes) { r in
                NavigationLink(value: r) { SettingsRow(route: r, title: r.title(model)) }
                    .accessibilityIdentifier("settings.row.\(r.rawValue)")
            }
        } detail: { route in
            PageLoad({ try await model.refresh(signedIn: true) }) { _, _ in
                SettingsDetail(route: route, ctx: ctx)
            }
            .navigationTitle(route.title(model))
        } empty: {
            ContentUnavailableView(model.t("settings.title"), systemImage: "gearshape")
        }
        .task(id: tier.usesStack) {
            // 中档起（左栏＋右栏）默认选中第一个分类；窄档停在列表。
            if !tier.usesStack, selection == nil { selection = .acct }
        }
    }
}

struct SettingsRow: View {
    let route: SettingsRoute
    let title: String
    var body: some View {
        Label {
            Text(title)
        } icon: {
            Image(systemName: route.icon).foregroundStyle(.white).frame(width: 30, height: 30)
                .background(route.tint.gradient, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
        }
    }
}

struct SettingsDetail: View {
    let route: SettingsRoute
    let ctx: NativePageContext
    @Environment(SettingsModel.self) private var model

    var body: some View {
        switch route {
        case .acct: AccountView(ctx: ctx)
        case .general: GeneralView()
        case .appearance: AppearanceView()
        case .notif: NotificationsView()
        case .admin: AdminView()
        }
    }
}

// MARK: 提示条（一次操作的结果），自己消失

private struct NoticeModifier: ViewModifier {
    let model: SettingsModel
    func body(content: Content) -> some View {
        content.safeAreaInset(edge: .bottom) {
            if let text = model.notice {
                Text(text).font(.subheadline).lineLimit(2).multilineTextAlignment(.center)
                    .padding(.horizontal, 16).frame(minHeight: 44)
                    .glassEffect(.regular, in: Capsule())
                    .padding(.bottom, 8).padding(.horizontal, 16)
                    .task(id: text) { try? await Task.sleep(for: .seconds(2.5)); if model.notice == text { model.notice = nil } }
                    .accessibilityIdentifier("settings.notice")
            }
        }
        .animation(.default, value: model.notice)
    }
}

extension View { fileprivate func notice(_ m: SettingsModel) -> some View { modifier(NoticeModifier(model: m)) } }
