import SwiftUI
import AVFAudio

struct NotificationCard: View {
    let id: String
    @Environment(BoardModel.self) private var model
    @State private var card: WatchBoard.Card?
    @State private var error: String?
    var body: some View {
        Group {
            if let card { CardView(card: card, reload: load).id("\(id):\(card.rev):\(card.state ?? "")") }
            else if let error { VStack { Text(error); Button(Words.retry) { Task { await load() } } } }
            else { ProgressView() }
        }.task(id: model.signedIn) { await load() }
    }
    private func load() async {
        error = nil
        do {
            let exact = try await WatchBoard.exactCard(id)
            try Task.checkCancellation(); card = exact
        } catch where Task.isCancelled { return }
        catch let f as WatchBoard.Failure { card = nil; error = f.status == 404 ? Words.missing : f.message }
        catch { card = nil; self.error = Words.badReply }
    }
}

struct WatchConversation: View {
    let source: WatchBoard.Source
    @Environment(BoardModel.self) private var model
    @State private var visibleMessage: String?
    @State private var textEffect: WatchChatEffect?
    @State private var screenRun: WatchEffectRun?
    @State private var details: ThreadInfo?
    @State private var tools = false
    @State private var actionItem: ChatItem?
    @State private var sourceReadOnly = false
    @State private var playback = ChatVoicePlayback()
    @State private var rows: [ChatItem] = []
    @State private var before = false
    @State private var after = false
    @State private var busy = false
    @State private var error: String?
    @State private var draft = ""
    @State private var client = WatchBoard.clientId()
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 8) {
                if before { Button(Words.t("看前文", "前のメッセージ", "Earlier")) { Task { await load(-1) } } }
                ForEach(rows) { item in
                    let message = item.basic
                    let target = WatchBoard.Source(conv: source.conv, id: item.id, seq: item.seq)
                    VStack(alignment: .leading, spacing: 2) {
                        ThreadStamp(item: item, original: item.id == source.id, newlyHeard: playback.heard.contains(item.id))
                        if let quote = item.quote, !message.recalled {
                            Button { if let id = quote.id, let seq = quote.seq { Task { await jump(id, seq) } } } label: {
                                Label(quote.snippet ?? Words.t("引用的消息", "引用元", "Quoted message"), systemImage: "arrowshape.turn.up.left").lineLimit(2)
                            }.disabled(!quote.available || quote.seq == nil || quote.id == nil)
                        }
                        if let effect = item.effect {
                            WatchEffectMessage(effect: effect, key: source.conv + ":" + item.id, mine: message.mine, autoplay: playback.remoteEffects, sample: message.text ?? "", screen: { screenRun = $0 }) {
                                messageBody(item, target: target)
                            }
                        } else if message.kind == "system" { Text(item.summary(details)) }
                        else { messageBody(item, target: target) }
                    }.contentShape(Rectangle()).simultaneousGesture(LongPressGesture().onEnded { _ in if message.kind != "system" { Task { await openActions(item) } } })
                    .accessibilityActions { if message.kind != "system" { Button(Words.t("消息操作", "メッセージ操作", "Message actions")) { Task { await openActions(item) } } } }.id(item.id)
                }
                if after { Button(Words.t("看后续", "続き", "Later")) { Task { await load(1) } } }
                if details?.collab?.home == true || details?.collab?.project != nil { WatchPMReplyHint(conv: source.conv) }
                if !rows.isEmpty && !sourceReadOnly {
                    WatchChatPasteButton(clipboard: playback.clipboard, draft: $draft)
                    TextField(Words.t("打字或听写", "入力または音声入力", "Type or dictate"), text: $draft)
                        .onChange(of: draft) { _, value in
                            client = WatchBoard.clientId()
                            if value.isEmpty { textEffect = nil }
                        }
                    if !draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                        WatchEffectChooser(audio: false, sample: draft, selection: $textEffect)
                            .onChange(of: textEffect) { client = WatchBoard.clientId() }
                    }
                    Button(Words.t("发送文字", "テキストを送信", "Send text")) { Task { await send() } }.disabled(draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    ChatMediaDraft(source: source, caption: $draft) { await load(1) }
                    ChatHandoff(source: source, draft: draft).id(client)
                    ChatVoiceButton(source: source, stopPlayback: playback.stop)
                    if let note = Voice.shared.note { Text(note).font(.footnote) }
                }
                if let error { Text(error).font(.footnote); if rows.isEmpty { Button(Words.retry) { Task { await load(0) } } } }
                if busy { ProgressView() }
            }.scrollTargetLayout().scenePadding(.horizontal).disabled(busy)
        }.scrollPosition(id: $visibleMessage).recordingBar().navigationTitle(Words.t("对话", "会話", "Conversation"))
        .overlay { ScreenRun(run: screenRun) }
        .task(id: screenRun?.id) { guard screenRun != nil else { return }; do { try await Task.sleep(for: .seconds(2)); screenRun = nil } catch {} }
        .onDisappear { playback.stop() }
        .toolbar { if !rows.isEmpty { Button { tools = true } label: { Label(Words.t("对话详情", "会話の詳細", "Conversation details"), systemImage: "ellipsis") } } }
        .sheet(isPresented: $tools) { ThreadTools(conv: source.conv, jump: { page, id in tools = false; show(page, id) }, update: { details = $0 }) }
        .sheet(item: $actionItem) { item in
            ThreadMessageActions(source: .init(conv: source.conv, id: item.id, seq: item.seq), item: item, info: details) { change in
                actionItem = nil
                switch change {
                case .remove(let id): rows.removeAll { $0.id == id }; if id == source.id { sourceReadOnly = true }
                case .replace(let next): if let i = rows.firstIndex(where: { $0.id == next.id }) { rows[i] = next }
                case .sent(let next): Task { await jump(next.id, next.seq) }
                }
            }
        }
        .task(id: source.conv) { details = try? await ThreadInfo.fetch(source.conv) }
        .task(id: source.conv) { await playback.preferences() }
        .environment(playback)
        .task(id: model.signedIn) { if rows.isEmpty { await load(0) } }
    }
    @ViewBuilder private func messageBody(_ item: ChatItem, target: WatchBoard.Source) -> some View {
        let message = item.basic
        if message.voice?.url != nil, let caption = message.text { Text(verbatim: caption) }
        if message.voice?.url == nil && (message.recalled || message.card != nil || message.text != nil || message.transcript != nil || item.files.isEmpty) {
            Text(message.content).fixedSize(horizontal: false, vertical: true)
        }
        if !message.recalled, details?.collab != nil { WatchProjectActions(source: target) }
        if let cardID = item.cardID {
            NavigationLink { NotificationCard(id: cardID) } label: { Label(cardID, systemImage: "rectangle.on.rectangle") }
        } else if !message.recalled, let url = item.actionLink { Link(url.host ?? url.absoluteString, destination: url) }
        ForEach(Array(item.files.enumerated()), id: \.element.id) { index, file in
            NavigationLink { ChatAttachmentView(files: item.files, source: target, index: index) } label: { ChatAttachmentLabel(file: file) }
        }
        if !message.recalled, message.voice?.url != nil {
            ChatVoiceMessage(source: target, playback: playback, transcriptAvailable: message.transcript != nil, initialText: message.transcript?.text, draft: $draft)
        }
        ForEach(item.links, id: \.self) { url in Link(url.absoluteString, destination: url).font(.footnote) }
    }
    private func openActions(_ item: ChatItem) async {
        guard !busy else { return }; busy = true; defer { busy = false }; error = nil
        do {
            // Recheck membership and the server's time-limited edit/recall flags when opening the menu.
            let info = try await ThreadInfo.fetch(source.conv)
            let page = try await ChatPage.exact(source.conv, id: item.id, seq: item.seq)
            guard let fresh = page.items.first, fresh.basic.kind != "system" else { return }
            if let i = rows.firstIndex(where: { $0.id == fresh.id }) { rows[i] = fresh }
            details = info; actionItem = fresh
        } catch { self.error = (error as? WatchBoard.Failure)?.message ?? error.localizedDescription }
    }
    private func show(_ page: ChatPage, _ id: String) {
        rows = page.items; before = page.hasMoreBefore; after = page.hasMoreAfter; visibleMessage = id
    }
    private func jump(_ id: String, _ seq: Int) async {
        guard !busy else { return }; busy = true; defer { busy = false }; error = nil
        do { show(try await ChatPage.exact(source.conv, id: id, seq: seq), id) }
        catch { self.error = (error as? WatchBoard.Failure)?.message ?? error.localizedDescription }
    }
    private func load(_ direction: Int) async {
        guard !busy else { return }; busy = true; defer { busy = false }; error = nil
        do {
            let cursor: String
            if direction == 0 { cursor = "after=\(source.seq - 1)" }
            else if direction < 0, let first = rows.first { cursor = "before=\(first.seq)" }
            else if let last = rows.last { cursor = "after=\(last.seq)" }
            else { return }
            let page = try await ChatPage.load(source.conv, cursor: cursor)
            if direction == 0 {
                guard page.items.first?.id == source.id, page.items.first?.seq == source.seq else { rows = []; before = false; after = false; error = Words.missing; return }
                rows = page.items; before = page.hasMoreBefore; after = page.hasMoreAfter
                sourceReadOnly = page.items.first?.basic.kind == "system"
            } else if direction < 0 { rows.insert(contentsOf: page.items, at: 0); before = page.hasMoreBefore }
            else { rows += page.items; after = page.hasMoreAfter }
        } catch let f as WatchBoard.Failure { error = f.message }
        catch let f as URLError { if f.code != .cancelled { error = [.notConnectedToInternet, .timedOut, .cannotConnectToHost, .networkConnectionLost].contains(f.code) ? Words.offline : Words.badReply } }
        catch { if !Task.isCancelled { self.error = Words.badReply } }
    }
    private func send() async {
        guard !busy else { return }; busy = true
        let failure = await WatchBoard.reply(source, text: draft, clientId: client, effect: textEffect)
        busy = false
        if let failure { error = failure.message } else { draft = ""; textEffect = nil; await load(1) }
    }
}
