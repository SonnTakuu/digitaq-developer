// T-394 ③: 首页「最近对话」。GET /api/chat/recent 一次拿最近几条，点一下落在那一条（WatchConversation 的 after=seq-1），接着说。
import SwiftUI

@MainActor
@Observable
final class RecentChats {
    static let shared = RecentChats()
    struct Item: Codable, Identifiable, Equatable {
        struct Conv: Codable, Equatable { let id: String; let title: String?; let bot: String? }
        struct Link: Codable, Equatable { let conversationId: String; let messageId: String; let seq: Int }
        let id: String, from: String, lines: [String], unread: Bool, createdAt: String
        let conversation: Conv, link: Link
        var source: WatchBoard.Source { .init(conv: link.conversationId, id: link.messageId, seq: link.seq) }
    }
    private struct Envelope: Codable { let items: [Item] }
    private(set) var items: [Item] = []
    private(set) var loaded = false
    private(set) var staleSince: Date?
    private static let cacheKey = "recentChats.cache", cacheOwner = "recentChats.owner"

    init() {
        if let data = UserDefaults.standard.data(forKey: Self.cacheKey), let env = try? JSONDecoder().decode(Envelope.self, from: data),
           UserDefaults.standard.data(forKey: Self.cacheOwner) == WatchBoard.loginReference() { items = env.items; loaded = true }
    }

    func refresh() async {
        guard WatchBoard.savedLogin() != nil else { items = []; loaded = false; return }
        do {
            let data = try await ChatBytes.get("/api/chat/recent?limit=5", limit: 1 << 18)
            let env = try JSONDecoder().decode(Envelope.self, from: data)
            var seen = Set<String>()
            items = Array(env.items.filter { seen.insert($0.conversation.id).inserted }.prefix(3))
            loaded = true; staleSince = nil
            UserDefaults.standard.set(try? JSONEncoder().encode(Envelope(items: items)), forKey: Self.cacheKey)
            UserDefaults.standard.set(WatchBoard.loginReference(), forKey: Self.cacheOwner)
        } catch {
            if (error as? WatchBoard.Failure)?.signedOut == true { items = []; loaded = false; return }
            if loaded, staleSince == nil { staleSince = .now }
            loaded = true
        }
    }

    func open(_ item: Item) {
        BoardModel.shared.open = .init(destination: .chat(item.source))
        Task {
            _ = try? await ChatBytes.request("/api/chat/conversations/\(item.link.conversationId)/read", method: "PUT", body: ["seq": item.link.seq])
            await refresh()
        }
    }

    static func when(_ iso: String) -> String {
        let f = ISO8601DateFormatter(); f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        guard let d = f.date(from: iso) ?? ISO8601DateFormatter().date(from: iso) else { return "" }
        if abs(d.timeIntervalSinceNow) < 12 * 3600 && abs(d.timeIntervalSinceNow) >= 60 {
            let r = RelativeDateTimeFormatter(); r.unitsStyle = .short; r.locale = Locale(identifier: Locale.preferredLanguages.first ?? "zh-Hans")
            return r.localizedString(for: d, relativeTo: .now)
        }
        return d.formatted(date: .omitted, time: .shortened)
    }
}

struct RecentChatsSection: View {
    private var store: RecentChats { .shared }
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline) {
                Text(Words.recent).font(.footnote.weight(.semibold)).foregroundStyle(.secondary)
                Spacer(minLength: 0)
                if let at = store.staleSince { Text(Words.staleAt(at.formatted(date: .omitted, time: .shortened))).font(.caption2).foregroundStyle(.secondary) }
            }
            if !store.loaded {
                ForEach(0..<3, id: \.self) { _ in row(caption: "PM · 00:00", lines: "placeholder text line").redacted(reason: .placeholder) }
            } else if store.items.isEmpty {
                Text(Words.noRecent).font(.footnote).foregroundStyle(.secondary)
            } else {
                ForEach(store.items) { item in
                    Button { store.open(item) } label: {
                        row(caption: (item.conversation.bot == "pm" ? Words.pmChat : item.conversation.title ?? Words.pmChat) + " · " + RecentChats.when(item.createdAt),
                            lines: (item.from == "me" ? Words.me : "") + (item.lines.joined(separator: " ").isEmpty ? Words.voiceMsg : item.lines.joined(separator: " ")), unread: item.unread)
                    }
                }
            }
        }.frame(maxWidth: .infinity, alignment: .leading)
    }

    private func row(caption: String, lines: String, unread: Bool = false) -> some View {
        HStack(alignment: .top, spacing: 6) {
            if unread { Circle().fill(runColor).frame(width: 7, height: 7).padding(.top, 5) }
            VStack(alignment: .leading, spacing: 1) {
                Text(caption).font(.caption2).foregroundStyle(.secondary).lineLimit(1)
                Text(lines.isEmpty ? " " : lines).font(.footnote).lineLimit(2).multilineTextAlignment(.leading)
            }
            Spacer(minLength: 0)
        }.frame(maxWidth: .infinity, alignment: .leading)
    }
}
