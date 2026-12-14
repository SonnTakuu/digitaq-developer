// T-088 step 2: shared by the Apple Watch app and its widget extension.
// The login the iPhone app handed over (server + session cookie) lives in the watch keychain, in an
// access group both targets list in their entitlements, so the widget can fetch the count by itself.
// All board calls are the server's existing endpoints, plus GET /api/collab/watch (one small view).
import Foundation
import Security

/// 看板接口（手表直接联网：系统自己选经 iPhone、已知 Wi-Fi 或蜂窝）。
enum WatchBoard {
    // MARK: login (keychain)

    struct Login: Codable, Equatable {
        var origin: String
        var sid: String
        var url: URL? {
            guard let u = URL(string: origin), let scheme = u.scheme, u.host != nil else { return nil }
            #if DEBUG && targetEnvironment(simulator)
            if scheme == "http", ["127.0.0.1", "localhost"].contains(u.host!) { return u }   // 本机测试后端
            #endif
            return scheme == "https" ? u : nil
        }
    }

    private static let service = "life.digitaq.developer.watch.login"
    private static var group: String? { Bundle.main.object(forInfoDictionaryKey: "DDKeychainGroup") as? String }

    private static func query() -> [String: Any] {
        var q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service,
                                kSecAttrAccount as String: "board"]
        if let group { q[kSecAttrAccessGroup as String] = group }
        return q
    }

    static func savedLogin() -> Login? {
        var q = query()
        q[kSecReturnData as String] = true
        var item: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &item) == errSecSuccess, let data = item as? Data else { return nil }
        return try? JSONDecoder().decode(Login.self, from: data)
    }

    /// Opaque item identity, not the cookie. Replacing a login invalidates the widget's cached counts.
    static func loginReference() -> Data? {
        var q = query()
        q[kSecReturnPersistentRef as String] = true
        var ref: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &ref) == errSecSuccess else { return nil }
        return ref as? Data
    }

    static func accessorySnapshot() async -> Result<WatchSnapshot, Failure> {
        switch await request("GET", "/api/collab/board", nil) {
        case .success(let data):
            do { return .success(try WatchSnapshot(board: data)) }
            catch { return .failure(Failure(status: 0, code: "bad_body", message: Words.badReply)) }
        case .failure(let failure): return .failure(failure)
        }
    }

    /// 存下 iPhone 交来的登录；sid 为空（iPhone 上退出了）就删掉。返回是否有变化。
    @discardableResult
    static func save(_ login: Login?) -> Bool {
        let old = savedLogin()
        guard old != login else { return false }
        SecItemDelete(query() as CFDictionary)
        guard let login, !login.sid.isEmpty, let data = try? JSONEncoder().encode(login) else { return true }
        var add = query()
        add[kSecValueData as String] = data
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly   // 小组件在后台也要读
        let status = SecItemAdd(add as CFDictionary, nil)
        if status != errSecSuccess { NSLog("[DD watch] keychain add failed %d", status) }
        return true
    }

    // MARK: data

    struct State: Codable, Equatable {
        var running: Int
        var waiting: Int
        var latest: String
        var at: Int
    }

    struct Act: Codable, Hashable, Identifiable {
        var id: String
        var t: String
        var ok: Bool?
        var choice: String?
        var input: Bool?
        var ph: String?
        var open: Bool?
        /// 「打回」按钮（ok=false）：语音消息绑定这张卡时用的标签，和网页「要修改」一致（fix / stuck / lack …）。
        var label: String?
    }

    struct Card: Codable, Hashable, Identifiable {
        var id: String
        var rev: Int
        var kind: String
        var ticket: String
        var title: String
        var todo: String
        var acts: [Act]
        var sources: [Source]?
        struct Item: Codable, Hashable { var key: String; var q, title, sub, image: String?; var rec: Bool? }
        struct Reply: Codable, Hashable { var mode: String; var options, items: [Item]?; var accept: [String]?; var max: Int?; var secret: Bool?; var label: String? }
        struct Picture: Codable, Hashable { var fileId: String; var caption: String? }
        struct See: Codable, Hashable { var text, report, label: String?; var path: [String]?; var images: [Picture]? }
        struct Check: Codable, Hashable, Identifiable { var id, text: String; var checked: Bool }
        struct Answer: Codable, Hashable { var summary, choice, receipt: String?; var picks: [String: Bool]? }
        struct Trial: Codable, Hashable { var none: String? }
        var state, conv, ifNot, withdrawReason, channel, version, phonePath, trialURL: String?
        var reply: Reply?; var see: See?; var checklist: [Check]?; var more: [[String]]?; var answer: Answer?; var `try`: Trial?
        /// 只有「打开看板」：要在 iPhone 上答（几个问题一起答、传文件）。
        var needsPhone: Bool { acts.allSatisfy { $0.open == true } }
    }

    struct View: Codable, Equatable {
        var state: State
        var conv: String
        var cards: [Card]
    }

    struct Source: Codable, Hashable { let conv: String; let id: String; let seq: Int }
    struct Message: Decodable, Identifiable {
        struct Body: Decodable { let text: String? }
        struct CardBody: Decodable { let title: String; let body: String? }
        struct FileBody: Decodable { let name: String? }
        let id: String, seq: Int, kind: String, mine: Bool, recalled: Bool
        struct VoiceBody: Decodable { let url: String? }
        let voice: VoiceBody?
        let text: String?, transcript: Body?, card: CardBody?, file: FileBody?
        var content: String {
            if recalled { return Words.t("已撤回", "取り消し済み", "Recalled") }
            if let card { return [card.title, card.body].compactMap { $0 }.joined(separator: "\n") }
            return text ?? transcript?.text ?? file?.name ?? (kind == "voice" ? Words.t("原声录音", "音声", "Voice message") : kind)
        }
    }
    struct Page: Decodable { let items: [Message]; let hasMoreBefore, hasMoreAfter: Bool }
    static func history(_ conv: String, cursor: String) async throws -> Page {
        let data = try await request("GET", "/api/chat/conversations/\(escape(conv))/messages?limit=30&\(cursor)", nil).get()
        return try JSONDecoder().decode(Page.self, from: data)
    }
    static func originalAudio(_ path: String) async throws -> Data {
        guard path.hasPrefix("/api/chat/files/"), !path.contains("..") else { throw Failure(status: 0, code: "bad_path", message: Words.badReply) }
        return try await request("GET", path, nil).get()
    }
    static func reply(_ source: Source, text: String, clientId: String, effect: WatchChatEffect? = nil) async -> Failure? {
        var body: [String: Any] = ["kind": "text", "text": text, "replyTo": source.id, "clientId": clientId]
        body["effect"] = effect?.wire
        return failure(await request("POST", "/api/chat/conversations/\(escape(source.conv))/messages", body))
    }
    struct Failure: Error {
        let status: Int
        let code: String
        let message: String
        var signedOut: Bool { status == 401 }
    }

    static func load() async -> Result<View, Failure> {
        switch await request("GET", "/api/collab/watch", nil) {
        case .success(let data):
            guard let v = try? JSONDecoder().decode(View.self, from: data) else { return .failure(Failure(status: 0, code: "bad_body", message: Words.badReply)) }
            return .success(v)
        case .failure(let f): return .failure(f)
        }
    }

    static func exactCard(_ id: String) async throws -> Card {
        guard id.range(of: #"^C-[0-9]+$"#, options: .regularExpression) != nil else { throw Failure(status: 404, code: "not_found", message: Words.missing) }
        let bytes = try await request("GET", "/api/collab/watch/cards/\(id)", nil).get()
        let card = try JSONDecoder().decode(Card.self, from: bytes)
        guard card.id == id, card.state != nil else { throw Failure(status: 0, code: "bad_body", message: Words.badReply) }
        return card
    }
    static func cardImage(_ id: String) async throws -> Data {
        guard id.range(of: #"^cf_[a-f0-9]{32}$"#, options: .regularExpression) != nil else { throw Failure(status: 404, code: "not_found", message: Words.missing) }
        return try await request("GET", "/api/collab/files/\(id)", nil).get()
    }
    struct UploadPhoto: Identifiable {
        let id = UUID(); let name: String; let data: Data
    }
    static func upload(_ card: Card, photos: [UploadPhoto], client: String) async throws {
        let boundary = UUID().uuidString
        var form = Data()
        func append(_ text: String) { form.append(Data(text.utf8)) }
        for (key, value) in [("clientId", client), ("rev", String(card.rev))] {
            append("--\(boundary)\r\nContent-Disposition: form-data; name=\"\(key)\"\r\n\r\n\(value)\r\n")
        }
        for photo in photos {
            append("--\(boundary)\r\nContent-Disposition: form-data; name=\"file\"; filename=\"\(photo.name)\"\r\nContent-Type: application/octet-stream\r\n\r\n")
            form.append(photo.data); append("\r\n")
        }
        append("--\(boundary)--\r\n")
        _ = try await request("POST", "/api/collab/cards/\(escape(card.id))/upload", data: form, type: "multipart/form-data; boundary=\(boundary)", login: savedLogin()).get()
    }
    static func itemVoice(_ card: Card, file: URL) async throws -> String {
        let data = try Data(contentsOf: file)
        let response = try await request("POST", "/api/collab/cards/\(escape(card.id))/voice", data: data, type: "audio/mp4", login: savedLogin()).get()
        struct Uploaded: Decodable { var voice: String }; return try JSONDecoder().decode(Uploaded.self, from: response).voice
    }
    static func check(_ card: Card, item: Card.Check) async throws {
        _ = try await request("POST", "/api/collab/cards/\(escape(card.id))/check", ["item": item.id, "checked": !item.checked]).get()
    }
    static func revision(_ card: Card, label: String, text: String, client: String) async throws {
        guard let conv = card.conv else { throw Failure(status: 0, code: "bad_body", message: Words.badReply) }
        _ = try await request("POST", "/api/chat/conversations/\(escape(conv))/messages", ["clientId": client, "kind": "text", "text": text, "collabRef": ["kind": "card", "id": card.id, "label": label]]).get()
    }
    /// 回答一张卡：现有接口 POST /api/collab/cards/:id/reply。
    static func answer(_ card: Card, _ act: Act, text: String?, picks: [String: Bool]? = nil, notes: [String: [String: String]]? = nil, client: String = clientId()) async -> Failure? {
        var body: [String: Any] = ["clientId": client, "rev": card.rev]
        if notes?.isEmpty != false { body["ok"] = act.ok ?? true }
        if let picks { body["picks"] = picks }; if let notes { body["notes"] = notes }
        if let c = act.choice { body["choice"] = c }
        if let t = text?.trimmingCharacters(in: .whitespacesAndNewlines), !t.isEmpty { body["text"] = String(t.prefix(600)) }
        return failure(await request("POST", "/api/collab/cards/\(escape(card.id))/reply", body))
    }

    /// T-275 灵感：先转写（和 iPhone 同一个接口），再存成灵感；clientId 同一条补发不重复。
    static func sendIdea(_ audio: Data, clientId: String) async -> Failure? {
        switch await request("POST", "/api/collab/draft-transcription", data: audio, type: "audio/mp4", login: savedLogin()) {
        case .failure(let error): return error
        case .success(let data):
            guard let text = ((try? JSONSerialization.jsonObject(with: data)) as? [String: Any])?["text"] as? String,
                  !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return Failure(status: 422, code: "stt_empty", message: Words.recordFailed) }
            return failure(await request("POST", "/api/collab/ideas", ["clientId": clientId, "text": String(text.prefix(2000)), "project": NSNull()]))
        }
    }

    /// 语音消息：现有聊天接口（先传文件，再发 kind=voice 消息），服务器转写，原声留在消息上。
    /// `card`：打回这张卡（和网页卡片「要修改」时发的消息同一个 collabRef，卡立刻变成「PM 处理中」）。
    /// `clientId` 由调用方定、补发时不变，服务器按它去重。
    static func sendVoice(_ audio: Data, duration: Int, conv: String, card: (id: String, label: String)?, clientId: String, message: String? = nil, effect: WatchChatEffect? = nil) async -> Failure? {
        guard let login = savedLogin() else { return Failure(status: 401, code: "no_login", message: Words.signIn) }
        let path = "/api/chat/conversations/\(escape(conv))"
        let boundary = UUID().uuidString
        let screenReply = message != nil && effect?.kind == "screen"
        var form = Data()
        if screenReply, let message, let effect {
            var meta: [String: Any] = ["clientId": clientId, "replyTo": message, "effect": effect.wire, "voice": ["durationMs": duration]]
            if let card { meta["collabRef"] = ["kind": "card", "id": card.id, "label": card.label] }
            guard let json = try? JSONSerialization.data(withJSONObject: meta) else { return Failure(status: 0, code: "bad_body", message: Words.badReply) }
            form.append(Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"message\"\r\n\r\n".utf8))
            form.append(json)
            form.append(Data("\r\n".utf8))
        } else {
            form.append(Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"kind\"\r\n\r\nvoice\r\n".utf8))
        }
        form.append(Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"file\"; filename=\"watch.m4a\"\r\nContent-Type: audio/mp4\r\n\r\n".utf8))
        form.append(audio)
        form.append(Data("\r\n--\(boundary)--\r\n".utf8))
        if screenReply {
            return failure(await request("POST", path + "/voice", data: form, type: "multipart/form-data; boundary=\(boundary)", login: login))
        }
        switch await request("POST", path + "/files", data: form, type: "multipart/form-data; boundary=\(boundary)", login: login) {
        case .failure(let error): return error
        case .success(let data):
            struct Upload: Decodable {
                struct File: Decodable { let id: String }
                let file: File
            }
            guard let file = try? JSONDecoder().decode(Upload.self, from: data).file else {
                return Failure(status: 0, code: "bad_body", message: Words.badReply)
            }
            var body: [String: Any] = ["clientId": clientId, "kind": "voice", "fileId": file.id, "voice": ["durationMs": duration]]
            if let message { body["replyTo"] = message }
            if message != nil, effect?.kind == "bubble" { body["effect"] = effect?.wire }
            if let card { body["collabRef"] = ["kind": "card", "id": card.id, "label": card.label] }
            return failure(await request("POST", path + "/messages", body, login: login))
        }
    }

    private static func failure(_ r: Result<Data, Failure>) -> Failure? {
        if case .failure(let f) = r { return f }
        return nil
    }

    private static func escape(_ s: String) -> String { s.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? s }
    static func clientId() -> String { "watchapp-" + UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased() }

    private static func request(_ method: String, _ path: String, _ body: [String: Any]?, login: Login? = nil) async -> Result<Data, Failure> {
        let data = body.flatMap { try? JSONSerialization.data(withJSONObject: $0) }
        return await request(method, path, data: data, type: "application/json", login: login ?? savedLogin())
    }

    static func request(_ method: String, _ path: String, data: Data?, type: String, login: Login?) async -> Result<Data, Failure> {
        guard let login, let base = login.url else { return .failure(Failure(status: 401, code: "no_login", message: Words.signIn)) }
        guard let url = URL(string: path, relativeTo: base)?.absoluteURL, url.host == base.host else {
            return .failure(Failure(status: 0, code: "bad_path", message: Words.badReply))
        }
        var req = URLRequest(url: url, timeoutInterval: 20)
        req.httpMethod = method
        req.setValue("application/json", forHTTPHeaderField: "accept")
        req.setValue("nweb_sid=\(login.sid)", forHTTPHeaderField: "cookie")
        if let data {
            req.setValue(type, forHTTPHeaderField: "content-type")
            req.httpBody = data
        }
        let config = URLSessionConfiguration.ephemeral   // 只用钥匙串里的登录，不另存 Cookie
        config.httpShouldSetCookies = false
        do {
            let (data, resp) = try await URLSession(configuration: config).data(for: req)
            let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
            if (200..<300).contains(status) { return .success(data) }
            let err = ((try? JSONSerialization.jsonObject(with: data)) as? [String: Any])?["error"] as? [String: Any]
            let code = err?["code"] as? String ?? "http_\(status)"
            let message = status == 401 ? Words.signIn : (err?["message"] as? String ?? "HTTP \(status)")
            return .failure(Failure(status: status, code: code, message: message))
        } catch {
            return .failure(Failure(status: 0, code: "offline", message: Words.offline))
        }
    }
}

/// 手表上的几个词，跟随系统首选语言（zh / ja / en，和网页三语一致）。
enum Words {
    static var lang: String {
        let p = Locale.preferredLanguages.first ?? "zh"
        return p.hasPrefix("ja") ? "ja" : p.hasPrefix("en") ? "en" : "zh"
    }
    static func t(_ zh: String, _ ja: String, _ en: String) -> String {
        switch lang { case "ja": return ja; case "en": return en; default: return zh }
    }
    static var running: String { t("在做", "進行中", "Running") }
    static var waiting: String { t("等你", "あなた待ち", "For you") }
    static func waitingCount(_ n: Int) -> String { t("等你 \(n) 件", "あなた待ち \(n) 件", n == 1 ? "1 for you" : "\(n) for you") }
    static var none: String { t("暂无进度", "進捗なし", "No updates yet") }
    static var cards: String { t("等你的卡", "あなた待ちのカード", "Cards for you") }
    static var noCards: String { t("现在没有等你的卡", "あなた待ちのカードはありません", "Nothing waiting for you") }
    static var say: String { t("说给 PM", "PM に話す", "Tell the PM") }
    static var recording: String { t("正在录音", "録音中", "Recording") }
    static func rejecting(_ ticket: String) -> String { t("打回 \(ticket)", "差し戻し \(ticket)", "Send back \(ticket)") }
    static var stopSend: String { t("停止并发送", "停止して送信", "Stop and Send") }
    static var cancel: String { t("取消", "キャンセル", "Cancel") }
    static func pending(_ n: Int) -> String { t("待发送 \(n) 条，联网后自动发出", "未送信 \(n) 件・接続したら自動で送信", n == 1 ? "1 waiting to send; sends when online" : "\(n) waiting to send; sends when online") }
    static var rejectPending: String { t("打回的语音待发送，联网后自动发出", "差し戻しの音声は未送信・接続したら自動で送信", "Voice reply waiting to send; sends when online") }
    static var held: String { t("已打回，PM 处理中", "差し戻し済み・PM が対応中", "Sent back; the PM is on it") }
    static var micDenied: String { t("在手表的「设置 → 隐私与安全性 → 麦克风」里允许 Digitaq Dev。", "Apple Watch の「設定 → プライバシーとセキュリティ → マイク」で Digitaq Dev を許可してください。", "On your watch, allow Digitaq Dev in Settings → Privacy & Security → Microphone.") }
    static var recordFailed: String { t("没有录到可发送的语音", "送信できる音声がありません", "No Recording to Send") }
    static var sent: String { t("已送到看板", "ボードに届きました", "Sent to the board") }
    static var needsPhone: String { t("这张要在 iPhone 上答", "このカードは iPhone で答えてください", "Answer this one on iPhone") }
    static var signIn: String { t("在 iPhone 上打开 Digitaq Dev 并登录，手表会自动登录", "iPhone で Digitaq Dev を開いてログインすると、自動でログインします",
                                  "Open Digitaq Dev on your iPhone and sign in; the watch signs in by itself") }
    static var offline: String { t("连不上服务器", "サーバーに接続できません", "Can't reach the server") }
    static var badReply: String { t("服务器回的内容看不懂", "サーバーの応答を読めません", "Unexpected reply from the server") }
    static var retry: String { t("再试一次", "もう一度", "Try again") }
    static var original: String { t("看原消息", "元のメッセージ", "Original message") }
    static var missing: String { t("找不到原消息或卡片", "元の項目が見つかりません", "Original item unavailable") }
    static var already: String { t("这张卡已经在别处答过或改过了", "このカードは他で回答済みか変更されています", "Already answered or changed elsewhere") }
    static var app: String { "Digitaq Dev" }
}
