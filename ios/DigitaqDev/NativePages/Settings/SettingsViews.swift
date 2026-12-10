// T-431 登录与设置（原生）：各分组页。行用系统 Form／Section／Toggle／Picker／NavigationLink，名称取网页同一份词典。
import DigitaqNativeKit
import SwiftUI

// MARK: 账号（acct）＋修改密码（pwd）

struct AccountView: View {
    let ctx: NativePageContext
    @Environment(SettingsModel.self) private var model
    @State private var confirmSignOut = false

    var body: some View {
        Form {
            Section {
                LabeledContent(model.t("acct.displayName"), value: model.me?.displayName ?? "")
                LabeledContent(model.t("acct.username"), value: model.me.map { "@" + $0.username } ?? "")
                LabeledContent(model.t("acct.role"), value: model.me.map { model.t($0.isAdmin ? "admin.role.admin" : "admin.role.member") } ?? "")
            }
            Section {
                NavigationLink(model.t("acct.pw.title")) { PasswordView() }.accessibilityIdentifier("settings.pw")
            }
            Section {
                Button(model.t("acct.signOut"), role: .destructive) { confirmSignOut = true }
                    .accessibilityIdentifier("settings.signout")
            }
        }
        .confirmationDialog(model.t("acct.signOut"), isPresented: $confirmSignOut, titleVisibility: .visible) {
            Button(model.t("acct.signOut"), role: .destructive) { Task { await model.signOut() } }
        }
    }
}

struct PasswordView: View {
    @Environment(SettingsModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var old = ""
    @State private var new = ""
    @State private var again = ""
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        Form {
            Section {
                KitTextField(model.t("acct.pw.old"), text: $old, secure: true, showLabel: model.t("admin.pwShow"), hideLabel: model.t("admin.pwHide"))
                KitTextField(model.t("acct.pw.new"), text: $new, secure: true, showLabel: model.t("admin.pwShow"), hideLabel: model.t("admin.pwHide"))
                KitTextField(model.t("acct.pw.new2"), text: $again, secure: true, showLabel: model.t("admin.pwShow"), hideLabel: model.t("admin.pwHide"))
            } footer: {
                Text(error ?? model.t("acct.pw.note")).foregroundStyle(error == nil ? Color.secondary : Color.red)
            }
            .listRowBackground(Color.clear).listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))
            Section {
                KitCapsule(busy ? model.t("common.loading") : model.t("acct.pw.title"), tint: DevTint.accent, action: submit)
                    .disabled(busy).frame(maxWidth: .infinity)
                    .accessibilityIdentifier("settings.pw.submit")
            }
            .listRowBackground(Color.clear)
        }
        .navigationTitle(model.t("acct.pw.title"))
        .navigationBarTitleDisplayMode(.inline)
    }

    private func submit() {
        error = old.isEmpty ? model.t("acct.pw.errOld") : (new != again ? model.t("setup.err.pwMismatch") : nil)
        guard error == nil else { return }
        busy = true
        Task {
            do {
                try await model.changePassword(old: old, new: new)
                model.notice = model.t("acct.pw.done"); dismiss()
            } catch let e { self.error = model.errorText(e) }
            busy = false
        }
    }
}

// MARK: 通用（general）＋关于、语言

struct GeneralView: View {
    @Environment(SettingsModel.self) private var model
    var body: some View {
        Form {
            Section {
                NavigationLink(model.t("about.title")) { AboutView() }
                NavigationLink { LanguageView() } label: {
                    LabeledContent(model.t("lang.title"), value: Self.name(model.lang))
                }
            } footer: { Text(model.t("general.descB")) }
        }
    }
    static func name(_ l: String) -> String { ["zh": "中文", "ja": "日本語", "en": "English"][l] ?? l }
}

struct AboutView: View {
    @Environment(SettingsModel.self) private var model
    var body: some View {
        let info = Bundle.main.infoDictionary
        let version = info?["CFBundleShortVersionString"] as? String ?? "?"
        let build = info?["CFBundleVersion"] as? String ?? "?"
        Form {
            Section {
                LabeledContent(model.t("about.appVersion"), value: "\(version) (\(build))")
                LabeledContent(model.t("about.server"), value: model.api.base.host ?? "")
                if let v = model.config?.version { LabeledContent(model.t("about.build"), value: v) }
            }
        }
        .navigationTitle(model.t("about.title")).navigationBarTitleDisplayMode(.inline)
    }
}

struct LanguageView: View {
    @Environment(SettingsModel.self) private var model
    var body: some View {
        Form {
            Section {
                ForEach(model.config?.langs ?? ["zh", "ja", "en"], id: \.self) { l in
                    Button { Task { await model.put("lang", l) { $0.lang = l } } } label: {
                        HStack { Text(GeneralView.name(l)).foregroundStyle(.primary); Spacer(); if model.lang == l { Image(systemName: "checkmark") } }
                    }
                }
            } footer: { Text(model.t("lang.note")) }
        }
        .navigationTitle(model.t("lang.title")).navigationBarTitleDisplayMode(.inline)
    }
}

// MARK: 外观

struct AppearanceView: View {
    @Environment(SettingsModel.self) private var model
    @State private var level = FontScale.level
    private let themes = ["system", "light", "dark"]

    var body: some View {
        Form {
            Section {
                Picker(model.t("appearance.theme"), selection: Binding(
                    get: { model.prefs.theme ?? "system" },
                    set: { v in Task { await model.put("theme", v) { $0.theme = v } } })) {
                    Text(model.t("appearance.auto")).tag("system")
                    Text(model.t("appearance.light")).tag("light")
                    Text(model.t("appearance.dark")).tag("dark")
                }
                .pickerStyle(.segmented)
            } footer: { Text(model.t("appearance.desc")) }
            Section {
                Picker(model.t("appearance.fontsize"), selection: $level) {
                    Text(model.t("appearance.fs.s")).tag(0)
                    Text(model.t("appearance.fs.m")).tag(1)
                    Text(model.t("appearance.fs.l")).tag(2)
                    Text(model.t("appearance.fs.xl")).tag(3)
                }
                .pickerStyle(.segmented)
                .onChange(of: level) { _, v in FontScale.level = v }
            } footer: { Text(model.t("appearance.fontsizeNote")) }
        }
        .preferredColorScheme([ "light": ColorScheme.light, "dark": .dark ][model.prefs.theme ?? ""])
    }
}

// MARK: 通知

struct NotificationsView: View {
    @Environment(SettingsModel.self) private var model

    private func toggle(_ key: String, _ label: String, _ get: Bool?, _ set: @escaping (inout SettingsPrefs, Bool) -> Void) -> some View {
        Toggle(label, isOn: Binding(get: { get ?? true }, set: { v in Task { await model.put(key, v) { set(&$0, v) } } }))
            .accessibilityIdentifier("settings.toggle.\(key)")
    }

    var body: some View {
        Form {
            if model.config?.push?.enabled != true {
                Section {
                    LabeledContent(model.t("push.status"), value: model.t("push.st.srvoff"))
                } header: { Text(model.t("push.device")) } footer: { Text(model.t("push.note.srvoff")) }
            }
            Section {
                toggle("push.collab.card", model.t("notif.collab.card"), model.prefs.collabCard) { $0.collabCard = $1 }
            } header: { Text(model.t("notif.collab")) } footer: { Text(model.t("notif.collab.note")) }
            Section {
                toggle("push.preview", model.t("notif.preview"), model.prefs.preview) { $0.preview = $1 }
            } footer: { Text(model.t("notif.previewNote")) }
            if model.config?.push?.enabled == true {
                Section {
                    if model.devices.isEmpty { Text(model.t("push.devNone")).foregroundStyle(.secondary) }
                    ForEach(model.devices) { d in
                        HStack {
                            VStack(alignment: .leading) {
                                Text(d.device ?? "?")
                                if let when = d.createdAt.flatMap({ ISO8601DateFormatter().date(from: $0) ?? ISO8601DateFormatter.fractional.date(from: $0) }) {
                                    Text(when, format: .dateTime.year().month().day()).font(.caption).foregroundStyle(.secondary)
                                }
                            }
                            Spacer()
                            Button(model.t("push.devRemove"), role: .destructive) { Task { await model.removeDevice(d) } }.buttonStyle(.borderless)
                        }
                    }
                } header: { Text(model.t("push.devices")) }
            }
        }
    }
}

private extension ISO8601DateFormatter {
    static let fractional: ISO8601DateFormatter = { let f = ISO8601DateFormatter(); f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]; return f }()
}

// MARK: 管理员：用户管理、添加用户、用户详情

struct AdminView: View {
    @Environment(SettingsModel.self) private var model
    var body: some View {
        Form {
            Section {
                NavigationLink(model.t("admin.users")) { UsersView() }.accessibilityIdentifier("settings.users")
                NavigationLink(model.t("admin.addUser")) { AddUserView() }
            } footer: { Text(model.t("admin.desc")) }
        }
    }
}

struct UsersView: View {
    @Environment(SettingsModel.self) private var model
    var body: some View {
        Form {
            Section {
                ForEach(model.users) { u in
                    NavigationLink { UserDetailView(userID: u.id) } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            HStack { Text(u.displayName); if u.disabled == true { Text(model.t("admin.disabledBadge")).font(.caption).foregroundStyle(.secondary) } }
                            Text("@\(u.username) · \(model.t(u.isAdmin ? "admin.role.admin" : "admin.role.member"))").font(.caption).foregroundStyle(.secondary)
                        }
                    }
                }
            }
            Section { NavigationLink(model.t("admin.addUser")) { AddUserView() } }
        }
        .navigationTitle(model.t("admin.users")).navigationBarTitleDisplayMode(.inline)
        .task { try? await model.loadUsers() }
    }
}

struct AddUserView: View {
    @Environment(SettingsModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var un = ""
    @State private var dn = ""
    @State private var pw = ""
    @State private var admin = false
    @State private var lang = "zh"
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        Form {
            Section {
                KitTextField(model.t("admin.f.un") + " · " + model.t("admin.ph.required"), text: $un)
                KitTextField(model.t("admin.f.dn") + " · " + model.t("admin.ph.optional"), text: $dn)
                KitTextField(model.t("admin.f.pw") + " · " + model.t("admin.ph.pw"), text: $pw, secure: true, showLabel: model.t("admin.pwShow"), hideLabel: model.t("admin.pwHide"))
            } footer: { Text(error ?? model.t("admin.pwHint")).foregroundStyle(error == nil ? Color.secondary : Color.red) }
            .listRowBackground(Color.clear).listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))
            Section {
                Picker(model.t("admin.f.role"), selection: $admin) {
                    Text(model.t("admin.role.member")).tag(false); Text(model.t("admin.role.admin")).tag(true)
                }.pickerStyle(.segmented)
                Picker(model.t("admin.f.lang"), selection: $lang) {
                    ForEach(model.config?.langs ?? ["zh", "ja", "en"], id: \.self) { Text(GeneralView.name($0)).tag($0) }
                }
            }
            Section {
                KitCapsule(model.t("admin.addUser"), tint: DevTint.accent, action: submit).disabled(busy).frame(maxWidth: .infinity)
                    .accessibilityIdentifier("settings.adduser.submit")
            }.listRowBackground(Color.clear)
        }
        .navigationTitle(model.t("admin.addUser")).navigationBarTitleDisplayMode(.inline)
        .onAppear { lang = model.lang }
    }

    private func submit() {
        let name = un.trimmingCharacters(in: .whitespaces)
        guard !name.isEmpty else { error = model.t("admin.err.unRequired"); return }
        busy = true
        Task {
            do {
                try await model.addUser(username: name, displayName: dn.trimmingCharacters(in: .whitespaces).isEmpty ? name : dn, password: pw, role: admin ? "admin" : "user", lang: lang)
                model.notice = model.t("admin.added", ["name": name]); dismiss()
            } catch let e { self.error = model.errorText(e) }
            busy = false
        }
    }
}

struct UserDetailView: View {
    let userID: Int
    @Environment(SettingsModel.self) private var model
    @State private var name = ""
    @State private var newPassword = ""
    @State private var error: String?

    private var user: SettingsUser? { model.users.first { $0.id == userID } }

    private func apply(_ changes: [String: Any], done: String? = nil) {
        guard let user else { return }
        Task {
            do { try await model.updateUser(user, changes); error = nil; if let done { model.notice = done } }
            catch let e { self.error = model.errorText(e) }
        }
    }

    var body: some View {
        Form {
            if let user {
                Section {
                    KitTextField(model.t("admin.f.dn"), text: $name).onSubmit { apply(["displayName": name]) }
                    LabeledContent(model.t("admin.f.un"), value: "@" + user.username)
                } footer: { if let error { Text(error).foregroundStyle(.red) } }
                .listRowBackground(Color.clear).listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))
                Section {
                    Picker(model.t("admin.f.role"), selection: Binding(get: { user.isAdmin }, set: { apply(["role": $0 ? "admin" : "user"]) })) {
                        Text(model.t("admin.role.member")).tag(false); Text(model.t("admin.role.admin")).tag(true)
                    }.pickerStyle(.segmented)
                    Picker(model.t("admin.f.lang"), selection: Binding(get: { user.lang ?? "zh" }, set: { apply(["lang": $0]) })) {
                        ForEach(model.config?.langs ?? ["zh", "ja", "en"], id: \.self) { Text(GeneralView.name($0)).tag($0) }
                    }
                } footer: { Text(model.t("admin.langNote")) }
                Section {
                    Toggle(model.t("admin.f.disabled"), isOn: Binding(get: { user.disabled == true }, set: { v in
                        apply(["disabled": v], done: model.t(v ? "admin.toast.disabled" : "admin.toast.enabled", ["name": user.displayName])) }))
                } footer: { Text(model.t("admin.offNote")) }
                Section {
                    KitTextField(model.t("admin.f.newPw"), text: $newPassword, secure: true, showLabel: model.t("admin.pwShow"), hideLabel: model.t("admin.pwHide"))
                    KitCapsule(model.t("admin.resetPw"), tint: DevTint.accent) {
                        Task {
                            do { try await model.resetPassword(user, newPassword); newPassword = ""; model.notice = model.t("admin.resetDone", ["name": user.displayName]); error = nil }
                            catch let e { self.error = model.errorText(e) }
                        }
                    }.disabled(newPassword.isEmpty).frame(maxWidth: .infinity)
                } footer: { Text(model.t("admin.resetPwNote")) }
                .listRowBackground(Color.clear)
            }
        }
        .navigationTitle(user?.displayName ?? "").navigationBarTitleDisplayMode(.inline)
        .onAppear { name = user?.displayName ?? "" }
    }
}
