import SwiftUI

private func threadFailure(_ error: Error) -> String {
    (error as? WatchBoard.Failure)?.message ?? error.localizedDescription
}

struct ThreadTools: View {
    let conv: String
    let jump: (ChatPage, String) -> Void
    let update: (ThreadInfo) -> Void
    @State private var info: ThreadInfo?
    @State private var query = ""
    @State private var searched = ""
    @State private var hits: [ChatItem] = []
    @State private var cursor: Int?
    @State private var busy = false
    @State private var didSearch = false
    @State private var error: String?
    var body: some View {
        ScrollView { VStack {
            TextField(Words.t("搜索对话", "会話内を検索", "Search conversation"), text: $query)
                .onChange(of: query) { _, _ in didSearch = false; hits = []; cursor = nil }
            Button(Words.t("搜索", "検索", "Search")) { run { try await search(reset: true) } }.disabled(query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            ForEach(hits) { item in Button { run {
                let page = try await ChatPage.exact(conv, id: item.id, seq: item.seq); jump(page, item.id)
            } } label: { Text(item.summary(info)).lineLimit(3) } }
            if didSearch && hits.isEmpty { Text(cursor == nil ? Words.t("没有结果", "結果なし", "No matches") : Words.t("已查部分无匹配", "この範囲にはありません", "No matches in this range")) }
            if cursor != nil { Button(Words.t("继续搜索前文", "さらに前を検索", "Search earlier messages")) { run { try await search(reset: false) } } }
            Divider()
            Button(Words.t("跳到最新", "最新へ", "Jump to latest")) { run {
                let page = try await ChatPage.load(conv, cursor: ""); guard let id = page.items.last?.id else { throw WatchBoard.Failure(status: 404, code: "missing", message: Words.missing) }; jump(page, id)
            } }
            if let info {
                WatchThreadLocation(conv: conv)
                Button(info.readSeq >= info.lastSeq && !info.markedUnread ? Words.t("已读", "既読", "Read") : Words.t("标为已读", "既読にする", "Mark as read")) { run {
                    _ = try await ChatBytes.request("/api/chat/conversations/\(conv)/read", method: "PUT", body: ["seq": info.lastSeq]); try await refresh()
                } }.disabled(info.readSeq >= info.lastSeq && !info.markedUnread)
                Button(info.muted ? Words.t("恢复提醒", "通知を再開", "Unmute") : Words.t("静音", "通知を停止", "Mute")) { run {
                    struct Result: Decodable { let updated: Int; let skipped: [String] }
                    let data = try await ChatBytes.request("/api/chat/conversations/batch", method: "POST", body: ["ids": [conv], "action": info.muted ? "unmute" : "mute"])
                    let result = try JSONDecoder().decode(Result.self, from: data)
                    guard result.updated == 1, result.skipped.isEmpty else { throw URLError(.badServerResponse) }; try await refresh()
                } }
            }
            if let error { Text(error); Button(Words.retry) { run { try await refresh() } } }
            if busy { ProgressView() }
        }.scenePadding(.horizontal).disabled(busy) }
        .task { do { try await refresh() } catch { self.error = threadFailure(error) } }
    }
    private func refresh() async throws { let next = try await ThreadInfo.fetch(conv); info = next; update(next) }
    private func run(_ action: @escaping () async throws -> Void) {
        guard !busy else { return }; busy = true; error = nil
        Task { defer { busy = false }; do { try await action() } catch { self.error = threadFailure(error) } }
    }
    private func search(reset: Bool) async throws {
        if reset { searched = query.trimmingCharacters(in: .whitespacesAndNewlines); hits = []; cursor = nil; didSearch = false }
        // Only search this conversation's visible history. Bound each user-requested batch on Watch.
        for _ in 0..<4 {
            let page = try await ChatPage.load(conv, cursor: cursor.map { "before=\($0)" } ?? "")
            hits += page.items.reversed().filter { !$0.basic.recalled && !$0.invisible && $0.summary(info).localizedStandardContains(searched) }
            cursor = page.hasMoreBefore ? page.items.first?.seq : nil
            didSearch = true; if cursor == nil { break }
        }
    }
}

extension ChatPage {
    static func exact(_ conv: String, id: String, seq: Int) async throws -> Self {
        guard seq > 0, ChatBytes.identifier(id) else { throw URLError(.badURL) }
        let page = try await load(conv, cursor: "after=\(seq - 1)")
        guard page.items.first?.id == id, page.items.first?.seq == seq else { throw WatchBoard.Failure(status: 404, code: "missing", message: Words.missing) }; return page
    }
}
