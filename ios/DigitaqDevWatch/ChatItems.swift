import Foundation
import ImageIO

/// Keep the API's ordered attachments. A message's own ID is never a board card ID.
struct ChatItem: Decodable, Identifiable {
    struct Effect: Decodable { let kind, name: String }
    struct Reference: Decodable { let kind: String; let id: String? }
    struct Card: Decodable {
        struct Action: Decodable { let url: String }
        let action: Action?
    }
    struct File: Decodable, Identifiable {
        let id, kind, mime, filename, url: String
        let size: Int64
        let thumbnailUrl: String?
        var image: Bool { kind == "image" && mime.hasPrefix("image/") }
        var movie: Bool { mime == "video/mp4" || mime == "video/quicktime" }
        var readable: Bool { ["text/plain", "text/markdown", "text/csv", "application/json"].contains(mime.components(separatedBy: ";")[0]) }
        var path: String? { ChatBytes.identifier(id) && url == "/api/chat/files/" + id ? url : nil }
    }
    let effect: WatchChatEffect?
    var invisible: Bool { effect == .invisible }
    struct Flags: Decodable { let edit, recall: Bool }
    struct Quote: Decodable { let id: String?, seq: Int?, snippet: String?, available: Bool }
    struct Heard: Decodable { let heard, playedByPeer: Bool? }
    struct Event: Decodable { let code, title, reason: String?; let actorId: Int?; let userIds: [Int]? }
    let can: Flags?, quote: Quote?, status: String?, createdAt: String?, heard: Heard?, event: Event?
    let links: [URL]
    let basic: WatchBoard.Message
    let files: [File]
    let cardID: String?
    let actionLink: URL?
    var id: String { basic.id }
    var seq: Int { basic.seq }
    private static let detector = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue)
    enum CodingKeys: String, CodingKey { case attachments, file, card, collabRef, effect, can, replyTo, status, createdAt, voice, system }
    init(from decoder: Decoder) throws {
        basic = try .init(from: decoder)
        let box = try decoder.container(keyedBy: CodingKeys.self)
        can = try box.decodeIfPresent(Flags.self, forKey: .can)
        quote = try box.decodeIfPresent(Quote.self, forKey: .replyTo)
        status = try box.decodeIfPresent(String.self, forKey: .status)
        createdAt = try box.decodeIfPresent(String.self, forKey: .createdAt)
        heard = try box.decodeIfPresent(Heard.self, forKey: .voice)
        event = try box.decodeIfPresent(Event.self, forKey: .system)
        let effect = try box.decodeIfPresent(Effect.self, forKey: .effect)
        self.effect = basic.recalled ? nil : effect.flatMap { WatchChatEffect(kind: $0.kind, name: $0.name) }
        let text = basic.recalled ? "" : basic.text ?? ""
        var seen = Set<URL>()
        links = Self.detector?.matches(in: text, range: NSRange(text.startIndex..., in: text)).compactMap(\.url).filter { url in
            url.scheme?.lowercased() == "https" && url.host != nil && url.user == nil && url.password == nil && seen.insert(url).inserted
        } ?? []
        let group = try box.decodeIfPresent([File].self, forKey: .attachments)
        let file = try box.decodeIfPresent(File.self, forKey: .file)
        files = basic.recalled ? [] : group ?? file.map { [$0] } ?? []
        let ref = try box.decodeIfPresent(Reference.self, forKey: .collabRef)
        let action = try box.decodeIfPresent(Card.self, forKey: .card)?.action?.url
        let parts = action.flatMap { URLComponents(string: $0) }
        let card = parts?.queryItems?.filter { $0.name == "card" }
        let boardAction = parts?.scheme == nil && parts?.host == nil && parts?.path == "/chat/list" && parts?.queryItems?.contains(URLQueryItem(name: "collab", value: "card")) == true && card?.count == 1
        let value = ref?.kind == "card" ? ref?.id : boardAction ? card?.first?.value : nil
        cardID = !basic.recalled && value.map(ChatBytes.identifier) == true ? value : nil
        actionLink = parts?.scheme?.lowercased() == "https" && parts?.host != nil && parts?.user == nil && parts?.password == nil ? parts?.url : nil
    }
}

struct ChatPage: Decodable {
    let items: [ChatItem], hasMoreBefore: Bool, hasMoreAfter: Bool
    static func load(_ conv: String, cursor: String) async throws -> Self {
        guard ChatBytes.identifier(conv) else { throw URLError(.badURL) }
        let bytes = try await ChatBytes.get("/api/chat/conversations/\(conv)/messages?limit=30&\(cursor)", limit: 4 << 20)
        return try JSONDecoder().decode(Self.self, from: bytes)
    }
}

private final class RejectChatRedirects: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
}

enum ChatBytes {
    static func identifier(_ value: String) -> Bool {
        !value.isEmpty && value.utf8.count <= 128 && value.utf8.allSatisfy { (65...90).contains($0) || (97...122).contains($0) || (48...57).contains($0) || $0 == 45 || $0 == 95 }
    }
    static func original(_ file: ChatItem.File, limit: Int) async throws -> Data {
        guard let path = file.path, file.size >= 0, file.size <= limit else { throw URLError(.dataLengthExceedsMaximum) }
        return try await get(path, limit: limit)
    }
    static func audio(_ path: String) async throws -> Data {
        let prefix = "/api/chat/files/"
        guard path.hasPrefix(prefix), identifier(String(path.dropFirst(prefix.count))) else { throw URLError(.badURL) }
        return try await get(path, limit: 12 << 20)
    }
    static func get(_ path: String, limit: Int) async throws -> Data {
        try await request(path, method: "GET", limit: limit)
    }
    static func request(_ path: String, method: String, body: [String: Any]? = nil, limit: Int = 1 << 20, expectedLogin: WatchBoard.Login? = nil) async throws -> Data {
        guard let login = WatchBoard.savedLogin(), expectedLogin == nil || login == expectedLogin, let base = login.url else { throw WatchBoard.Failure(status: 401, code: "no_login", message: Words.signIn) }
        guard let url = URL(string: path, relativeTo: base)?.absoluteURL, url.scheme == base.scheme, url.host == base.host, url.port == base.port else { throw URLError(.badURL) }
        var request = URLRequest(url: url, timeoutInterval: 25)
        request.httpMethod = method
        if let body { request.httpBody = try JSONSerialization.data(withJSONObject: body); request.setValue("application/json", forHTTPHeaderField: "Content-Type") }
        request.setValue("nweb_sid=\(login.sid)", forHTTPHeaderField: "Cookie")
        let cfg = URLSessionConfiguration.ephemeral
        cfg.httpShouldSetCookies = false; cfg.urlCache = nil
        let session = URLSession(configuration: cfg, delegate: RejectChatRedirects(), delegateQueue: nil)
        defer { session.invalidateAndCancel() }
        let (bytes, response) = try await session.bytes(for: request)
        guard let http = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
        guard (200..<300).contains(http.statusCode) else {
            throw WatchBoard.Failure(status: http.statusCode, code: "http_\(http.statusCode)", message: http.statusCode == 401 ? Words.signIn : http.statusCode == 404 ? Words.missing : "HTTP \(http.statusCode)")
        }
        guard response.expectedContentLength <= limit else { throw URLError(.dataLengthExceedsMaximum) }
        var data = Data(); if response.expectedContentLength > 0 { data.reserveCapacity(Int(response.expectedContentLength)) }
        for try await byte in bytes {
            guard data.count < limit else { throw URLError(.dataLengthExceedsMaximum) }
            if data.count.isMultiple(of: 16384) { try Task.checkCancellation() }
            data.append(byte)
        }
        try Task.checkCancellation(); return data
    }
    static func image(_ data: Data, pixels: Int) -> CGImage? {
        guard let src = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        return CGImageSourceCreateThumbnailAtIndex(src, 0, [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: pixels] as CFDictionary)
    }
}
