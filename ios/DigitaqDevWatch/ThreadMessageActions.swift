import SwiftUI

struct ThreadMessageActions: View {
    enum Update { case replace(ChatItem), remove(String), sent(ChatItem) }
    enum Action { case edit, recall, hide, ticket, quote }
    let source: WatchBoard.Source, item: ChatItem
    let info: ThreadInfo?
    let update: (Update) -> Void
    @Environment(ChatVoicePlayback.self) private var playback
    @State private var mode: Action?
    @State private var draft = ""
    @State private var busy = false
    @State private var client = WatchBoard.clientId()
    @State private var error: String?
    private var sendable: Bool { info?.can.send == true && !item.basic.recalled && item.basic.kind != "system" }
    private var ticket: Bool { sendable && info?.acceptsTicketRequest == true }
    private var edit: Bool { item.basic.mine && item.basic.kind == "text" && item.can?.edit == true }
    private var recall: Bool { item.basic.mine && item.can?.recall == true }
    private let reply = Words.t("引用回复", "引用返信", "Quote reply"), editing = Words.t("编辑文字", "テキストを編集", "Edit text"), retract = Words.t("为所有人撤回", "全員から取り消す", "Recall for everyone"), hide = Words.t("只从我这边删除", "自分だけ削除", "Delete for me only"), makeTicket = Words.t("交给 PM 作工单", "PM にチケット化を依頼", "Ask PM to create ticket")
    var body: some View {
        ScrollView { VStack {
            Text(item.summary(info)).lineLimit(5).font(.footnote)
            if let mode {
                if mode == .edit || mode == .quote {
                    TextField(mode == .edit ? editing : reply, text: $draft).onChange(of: draft) { _, _ in client = WatchBoard.clientId() }
                    WatchChatPasteButton(clipboard: playback.clipboard, draft: $draft)
                }
                if mode == .recall || mode == .hide { Text(mode == .recall ? Words.t("对话中所有人将看到撤回标记。", "全員に取り消しが表示されます。", "Everyone will see a recalled message.") : Words.t("其他人的对话不受影响。", "相手の会話には残ります。", "Others will still see this message.")) }
                Button(role: mode == .recall || mode == .hide ? .destructive : nil) { Task { await perform(mode) } } label: {
                    Text(mode == .recall ? retract : mode == .hide ? hide : mode == .ticket ? makeTicket : mode == .quote ? reply : Words.t("保存修改", "変更を保存", "Save edit"))
                }.disabled((mode == .quote || mode == .edit) && draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                if mode == .quote { RecordButton(target: .init(conv: source.conv, message: item.id)) { Label(Words.t("引用录音", "音声で引用返信", "Quoted voice reply"), systemImage: "mic.fill") } }
                Button(Words.t("取消", "キャンセル", "Cancel")) { self.mode = nil; error = nil; client = WatchBoard.clientId() }
            } else {
                if !item.basic.recalled, item.basic.kind != "system", let text = item.basic.text, !text.isEmpty {
                    WatchChatTextActions(text: text, clipboard: playback.clipboard)
                }
                if sendable { Button(reply) { draft = ""; mode = .quote } }
                if edit { Button(editing) { draft = item.basic.text ?? ""; mode = .edit } }
                if ticket { Button(makeTicket) { mode = .ticket } }
                if recall { Button(retract, role: .destructive) { mode = .recall } }
                Button(hide, role: .destructive) { mode = .hide }
            }
            if busy { ProgressView() }; if let error { Text(error).font(.footnote) }
        }.disabled(busy).scenePadding(.horizontal) }.recordingBar()
    }
    private func perform(_ mode: Action) async {
        guard !busy, source.id == item.id, ChatBytes.identifier(source.conv), ChatBytes.identifier(item.id), item.basic.kind != "system" else { return }
        busy = true; defer { busy = false }; error = nil
        let path = "/api/chat/conversations/\(source.conv)/messages", row = path + "/" + item.id
        struct Message: Decodable { let message: ChatItem }
        do {
            switch mode {
            case .edit:
                guard edit else { return }; let data = try await ChatBytes.request(row, method: "PATCH", body: ["text": draft]); let next = try JSONDecoder().decode(Message.self, from: data).message
                guard next.id == item.id else { throw URLError(.badServerResponse) }; update(.replace(next))
            case .hide, .recall:
                guard mode == .hide || recall else { return }; struct Result: Decodable { let ok: Bool?; let message: ChatItem? }
                let data = try await ChatBytes.request(row + (mode == .hide ? "?for=me" : "?for=all"), method: "DELETE")
                let result = try JSONDecoder().decode(Result.self, from: data)
                if mode == .hide, result.ok == true { update(.remove(item.id)) }
                else if mode == .recall { let next = try await ChatPage.exact(source.conv, id: item.id, seq: item.seq); guard let first = next.items.first, first.basic.recalled else { throw URLError(.badServerResponse) }; update(.replace(first)) }
                else { throw URLError(.badServerResponse) }
            case .ticket, .quote:
                guard sendable, mode != .ticket || ticket else { return }
                var body: [String: Any] = ["kind": "text", "text": draft, "replyTo": item.id, "clientId": client]
                if mode == .ticket { body["collabRef"] = ["kind": "none", "intent": "ticket"]; body["text"] = Words.t("请把这条建成任务：", "これをタスクにしてください：", "Please make this a task:") + "\n> " + String(item.summary(info).prefix(400)) }
                let data = try await ChatBytes.request(path, method: "POST", body: body); let next = try JSONDecoder().decode(Message.self, from: data).message
                guard next.quote?.id == item.id else { throw URLError(.badServerResponse) }; update(.sent(next))
            }
        } catch { self.error = (error as? WatchBoard.Failure)?.message ?? error.localizedDescription }
    }
}
