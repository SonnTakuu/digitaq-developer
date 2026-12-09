// T-088: calls to the board's existing endpoints from native code, with the web view's login.
// The page's session cookie lives in the default WKWebsiteDataStore; notification actions run
// while the app is in the background (no page loaded), so the cookie is read from there.
import Foundation
import WebKit

@MainActor
enum BoardAPI {
    struct Failure: Error { let status: Int; let message: String }

    /// POST JSON to a path on the configured server, as the logged-in user. Returns the decoded body.
    static func post(_ path: String, _ body: [String: Any]) async -> Result<[String: Any], Failure> {
        await request("POST", path, body)
    }

    static func get(_ path: String) async -> Result<[String: Any], Failure> {
        await request("GET", path, nil)
    }

    static func sendPhoneVoice(_ audio: Data, duration: Int, conv: String, id: String, store: WKWebsiteDataStore? = nil) async -> Bool {
        guard !audio.isEmpty, audio.count <= 8_388_608, !conv.isEmpty,
              let segment = conv.addingPercentEncoding(withAllowedCharacters: .alphanumerics),
              let message = try? JSONSerialization.data(withJSONObject: ["clientId": "phone-" + id, "voice": ["durationMs": duration]]) else { return false }
        let boundary = UUID().uuidString
        var form = Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"message\"\r\n\r\n".utf8)
        form.append(message)
        form.append(Data("\r\n--\(boundary)\r\nContent-Disposition: form-data; name=\"file\"; filename=\"voice.m4a\"\r\nContent-Type: audio/mp4\r\n\r\n".utf8))
        form.append(audio); form.append(Data("\r\n--\(boundary)--\r\n".utf8))
        if case let .success(body) = await request("POST", "/api/chat/conversations/\(segment)/voice", nil, upload: form, type: "multipart/form-data; boundary=\(boundary)", store: store),
           let receipt = body["message"] as? [String: Any], receipt["id"] is String, receipt["kind"] as? String == "voice" { return true }
        return false
    }

    private static func request(_ method: String, _ path: String, _ body: [String: Any]?, upload: Data? = nil, type: String? = nil, store: WKWebsiteDataStore? = nil) async -> Result<[String: Any], Failure> {
        let base = ShellConfig.serverOrigin
        guard let url = URL(string: path, relativeTo: base)?.absoluteURL, url.host == base.host else {
            return .failure(Failure(status: 0, message: "bad_path"))
        }
        var req = URLRequest(url: url, timeoutInterval: 20)
        req.httpMethod = method
        req.setValue("application/json", forHTTPHeaderField: "accept")
        // Right after launch (and in a background launch) the cookie store reads empty until the data
        // store has loaded its records; fetching the cookie records first makes it load them.
        let store = store ?? .default()
        _ = await store.dataRecords(ofTypes: [WKWebsiteDataTypeCookies])
        let all = await store.httpCookieStore.allCookies()
        let cookies = all.filter { url.host?.hasSuffix($0.domain.trimmingCharacters(in: CharacterSet(charactersIn: "."))) == true }
        for (k, v) in HTTPCookie.requestHeaderFields(with: cookies) { req.setValue(v, forHTTPHeaderField: k) }
        if let upload, let type {
            req.setValue(type, forHTTPHeaderField: "content-type")
            req.httpBody = upload
        } else if let body {
            req.setValue("application/json", forHTTPHeaderField: "content-type")
            req.httpBody = try? JSONSerialization.data(withJSONObject: body)
        }
        let session = URLSession(configuration: .ephemeral)   // cookies only from the web view, nothing stored here
        do {
            let (data, resp) = try await session.data(for: req)
            let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
            let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
            if (200..<300).contains(status) { return .success(json) }
            let err = json["error"] as? [String: Any]
            return .failure(Failure(status: status, message: (err?["message"] as? String) ?? "HTTP \(status)"))
        } catch {
            return .failure(Failure(status: 0, message: BoardWords.t("网络不通", "ネットワークに接続できません", "No connection")))
        }
    }
}
