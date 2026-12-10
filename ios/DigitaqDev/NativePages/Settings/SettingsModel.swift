// T-431 登录与设置（原生）：数据层。接口与网页同一份：/api/config、/api/auth/*、/api/setup、/api/settings、/api/push/devices、/api/admin/users。
import DigitaqNativeKit
import Foundation
import Observation

struct SettingsUser: Decodable, Hashable, Identifiable {
    let id: Int
    let username: String
    let displayName: String
    let role: String
    let lang: String?
    let disabled: Bool?
    var isAdmin: Bool { role == "admin" }
}

struct SettingsConfig: Decodable {
    struct Push: Decodable { let enabled: Bool? }
    struct Auth: Decodable { struct Idp: Decodable { let id: String?; let title: String? }; let idps: [Idp]? }
    let version: String?
    let langs: [String]?
    let defaultLang: String?
    let needsSetup: Bool?
    let push: Push?
    let auth: Auth?
}

struct SettingsPrefs: Decodable {
    var lang: String?
    var theme: String?
    var collabCard: Bool?
    var chatMessage: Bool?
    var preview: Bool?
    enum CodingKeys: String, CodingKey {
        case lang, theme, preview = "push.preview", collabCard = "push.collab.card", chatMessage = "push.chat.message"
    }
}

struct SettingsDevice: Decodable, Identifiable, Hashable {
    let id: String
    let device: String?
    let createdAt: String?
}

@MainActor @Observable
final class SettingsModel {
    let api: PageAPI
    var lang: String
    var me: SettingsUser?
    var config: SettingsConfig?
    var prefs = SettingsPrefs()
    var devices: [SettingsDevice] = []
    var users: [SettingsUser] = []
    /// 一次操作后的提示（成功／失败）。页面用 `.toast` 样式的横条显示。
    var notice: String?

    init(api: PageAPI) {
        self.api = api
        let pref = Locale.preferredLanguages.first?.prefix(2).lowercased() ?? "zh"
        lang = ["zh", "ja", "en"].contains(pref) ? pref : "zh"
    }

    /// 同一份词典（网页 frontend/dict）。{name} 这类占位用 args 换。
    func t(_ key: String, _ args: [String: String] = [:]) -> String {
        var s = SettingsDict.table[lang]?[key] ?? SettingsDict.table["zh"]?[key] ?? key
        for (k, v) in args { s = s.replacingOccurrences(of: "{\(k)}", with: v) }
        return s
    }

    func errorText(_ error: Error) -> String {
        if let e = error as? PageAPIError { return e.message.isEmpty ? e.code : e.message }
        return error.localizedDescription
    }

    struct Envelope: Decodable { let user: SettingsUser }
    struct Settings: Decodable { let settings: SettingsPrefs }
    struct Items<T: Decodable>: Decodable { let items: [T] }

    // MARK: 读

    /// 未登录只读配置（登录页要用）；已登录再读本人、设置、设备、（管理员）用户。
    func refresh(signedIn: Bool) async throws {
        config = try await api.get("/api/config")
        if !signedIn { return }
        me = (try await api.get("/api/auth/me", as: Envelope.self)).user
        prefs = (try await api.get("/api/settings", as: Settings.self)).settings
        if let l = prefs.lang, ["zh", "ja", "en"].contains(l) { lang = l }
        if config?.push?.enabled == true { devices = (try? await api.get("/api/push/devices", as: Items<SettingsDevice>.self).items) ?? [] }
        if me?.isAdmin == true { try await loadUsers() }
    }

    func loadUsers() async throws { users = try await api.get("/api/admin/users", as: Items<SettingsUser>.self).items }

    // MARK: 登录、登出

    func signIn(username: String, password: String) async throws {
        try await PageAuth(api: api).signIn(username: username, password: password)
    }

    func setup(username: String, displayName: String, password: String) async throws {
        try await PageAuth(api: api).setup(username: username, displayName: displayName, password: password, lang: lang)
    }

    func signOut() async { await PageAuth(api: api).signOut(); me = nil; prefs = SettingsPrefs(); users = []; devices = [] }

    // MARK: 写

    func changePassword(old: String, new: String) async throws {
        try await api.perform("POST", "/api/auth/password", json: ["oldPassword": old, "newPassword": new])
    }

    /// 个人设置（lang、theme、push.*）：先改本地、再写后端，失败回滚。
    func put(_ key: String, _ value: Any, apply: (inout SettingsPrefs) -> Void) async {
        let before = prefs
        apply(&prefs)
        do { prefs = (try await api.send("PUT", "/api/settings", json: [key: value], as: Settings.self)).settings }
        catch { prefs = before; notice = errorText(error) }
        if let l = prefs.lang, ["zh", "ja", "en"].contains(l) { lang = l }
    }

    func removeDevice(_ d: SettingsDevice) async {
        do {
            try await api.perform("DELETE", "/api/push/devices/" + (d.id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? d.id))
            devices.removeAll { $0.id == d.id }; notice = t("push.devRemoved")
        } catch { notice = errorText(error) }
    }

    func addUser(username: String, displayName: String, password: String, role: String, lang: String) async throws {
        _ = try await api.send("POST", "/api/admin/users", json: ["username": username, "displayName": displayName, "password": password, "role": role, "lang": lang], as: Envelope.self)
        try await loadUsers()
    }

    func updateUser(_ u: SettingsUser, _ changes: [String: Any]) async throws {
        _ = try await api.send("PATCH", "/api/admin/users/\(u.id)", json: changes, as: Envelope.self)
        try await loadUsers()
    }

    func resetPassword(_ u: SettingsUser, _ password: String) async throws {
        try await api.perform("POST", "/api/admin/users/\(u.id)/password", json: ["password": password])
    }
}
