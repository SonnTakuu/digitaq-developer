// T-275: how Developer's ideas reach its own server, for the shared DigitaqIdeaKit.
// Compiled into the app and (symlinked) into the share extension. The login is the one the app already keeps for
// its widgets in the App Group keychain (WatchLink → WatchBoard.save): server address + session cookie.
import DigitaqIdeaKit
import Foundation
import Security

struct DeveloperIdeaBackend: IdeaBackend {
    static let group = "group." + baseBundleID
    /// life.digitaq.developer, from the app or its extension (life.digitaq.developer.share).
    static var baseBundleID: String {
        let id = Bundle.main.bundleIdentifier ?? "life.digitaq.developer"
        return id.hasSuffix(".share") ? String(id.dropLast(".share".count)) : id
    }
    static func uploader() -> IdeaUploader { IdeaUploader(store: IdeaStore(group: group), backend: DeveloperIdeaBackend()) }

    struct Login: Codable { var origin: String; var sid: String }
    static func login() -> (URL, String)? {
        var q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "life.digitaq.developer.watch.login",
                                kSecAttrAccount as String: "board", kSecReturnData as String: true]
        if let g = Bundle.main.object(forInfoDictionaryKey: "DDKeychainGroup") as? String, !g.contains("$(") { q[kSecAttrAccessGroup as String] = g }
        var item: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &item) == errSecSuccess, let data = item as? Data,
              let l = try? JSONDecoder().decode(Login.self, from: data), !l.sid.isEmpty,
              let u = URL(string: l.origin), let scheme = u.scheme, u.host != nil else { return nil }
        #if DEBUG && targetEnvironment(simulator)
        if scheme == "http", ["127.0.0.1", "localhost"].contains(u.host!) { return (u, l.sid) }   // local test server
        #endif
        return scheme == "https" ? (u, l.sid) : nil
    }

    private func call(_ method: String, _ path: String, body: Data?, type: String) async -> IdeaResult<[String: Any]> {
        guard let (base, sid) = Self.login() else { return .retry("signin") }
        guard let url = URL(string: path, relativeTo: base)?.absoluteURL, url.host == base.host else { return .retry("bad_path") }
        var req = URLRequest(url: url, timeoutInterval: 30)
        req.httpMethod = method
        req.setValue("application/json", forHTTPHeaderField: "accept")
        req.setValue("nweb_sid=\(sid)", forHTTPHeaderField: "cookie")
        if let body { req.setValue(type, forHTTPHeaderField: "content-type"); req.httpBody = body }
        let cfg = URLSessionConfiguration.ephemeral
        cfg.httpShouldSetCookies = false
        cfg.waitsForConnectivity = false
        do {
            let (data, resp) = try await URLSession(configuration: cfg).data(for: req)
            let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
            let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
            if (200..<300).contains(status) { return .ok(json) }
            return .retry("http_\(status)")
        } catch {
            return .retry("offline")
        }
    }
    private func json(_ o: [String: Any]) -> Data? { try? JSONSerialization.data(withJSONObject: o) }

    func transcribe(_ audio: Data, clientId: String) async -> IdeaResult<String> {
        switch await call("POST", "/api/collab/draft-transcription", body: audio, type: "audio/mp4") {
        case .ok(let j):
            guard let text = j["text"] as? String, !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return .retry("stt_empty") }
            return .ok(text)
        case .retry(let why): return .retry(why)
        }
    }

    func create(text: String, project: String?, clientId: String) async -> IdeaResult<String> {
        var body: [String: Any] = ["clientId": clientId, "text": text]
        body["project"] = project ?? NSNull()
        switch await call("POST", "/api/collab/ideas", body: json(body), type: "application/json") {
        case .ok(let j):
            guard let id = (j["idea"] as? [String: Any])?["id"] as? String else { return .retry("bad_reply") }
            return .ok(id)
        case .retry(let why): return .retry(why)
        }
    }

    /// Like the web's new-idea window (T-064): the picture goes to the PM conversation as an image message tied to the idea.
    func attachImage(_ jpeg: Data, ideaId: String, clientId: String) async -> IdeaResult<Void> {
        guard case .ok(let w) = await call("GET", "/api/collab/watch", body: nil, type: ""), let conv = w["conv"] as? String, !conv.isEmpty,
              let seg = conv.addingPercentEncoding(withAllowedCharacters: .alphanumerics) else { return .retry("no_conv") }
        let boundary = UUID().uuidString
        var form = Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"kind\"\r\n\r\nimage\r\n".utf8)
        form.append(Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"file\"; filename=\"idea.jpg\"\r\nContent-Type: image/jpeg\r\n\r\n".utf8))
        form.append(jpeg); form.append(Data("\r\n--\(boundary)--\r\n".utf8))
        guard case .ok(let up) = await call("POST", "/api/chat/conversations/\(seg)/files", body: form, type: "multipart/form-data; boundary=\(boundary)"),
              let fid = (up["file"] as? [String: Any])?["id"] else { return .retry("upload") }
        let msg: [String: Any] = ["clientId": clientId, "kind": "image", "fileIds": [fid], "collabRef": ["kind": "idea", "id": ideaId]]
        switch await call("POST", "/api/chat/conversations/\(seg)/messages", body: json(msg), type: "application/json") {
        case .ok: return .ok(())
        case .retry(let why): return .retry(why)
        }
    }

    func projects() async -> IdeaResult<[IdeaProject]> {
        switch await call("GET", "/api/collab", body: nil, type: "") {
        case .ok(let j):
            let list = (j["projects"] as? [[String: Any]] ?? []).compactMap { p -> IdeaProject? in
                guard let id = p["id"] as? String, let name = p["name"] as? String, p["archived"] as? Bool != true else { return nil }
                return IdeaProject(id: id, name: name)
            }
            return .ok(list)
        case .retry(let why): return .retry(why)
        }
    }
}
