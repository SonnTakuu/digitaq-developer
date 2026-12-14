// T-088 step 2: watch screens. Apple HIG (watchOS): glanceable, one thing per screen, large type,
// vertical scrolling, the primary action first. Colours follow rules/设计规范.md §7 (same as the
// iPhone Live Activity): 等你 #ff9500, 进行中 = accent #0a84ff.
import SwiftUI
import WidgetKit
import AVFAudio
import ImageIO
import PhotosUI
import UniformTypeIdentifiers
import WatchKit

let waitColor = Color(red: 1, green: 0x95 / 255.0, blue: 0)
let runColor = Color(red: 0x0a / 255.0, green: 0x84 / 255.0, blue: 1)

struct HomeView: View {
    @Environment(BoardModel.self) private var model
    @Environment(\.scenePhase) private var phase
    @State private var path = NavigationPath()
    @AppStorage("autoSpeakReply") private var autoSpeak = true
    private var voice: Voice { .shared }

    var body: some View {
        NavigationStack(path: $path) {
            ScrollViewReader { proxy in
            ScrollView {
                Group { if model.signedIn { board } else { signIn } }
                    .scenePadding(.horizontal)   // 系统建议的左右边距（圆角屏）
            }
            // T-394 ①: 说完后回复区在「说给 PM」下面，状态一变就滚到眼前，不用自己往下找。
            .onChange(of: ReplyTracker.shared.phase) { _, p in if p != .idle { withAnimation(.easeInOut(duration: 0.2)) { proxy.scrollTo("replyArea", anchor: .center) } } }
            }
            .recordingBar()   // T-137: on every screen, so the card can be read while he talks
            .navigationTitle(Words.app)
            .navigationDestination(for: BoardModel.Destination.self) { target in
                switch target {
                case .chat(let source): WatchConversation(source: source).id(source)
                case .card(let id): NotificationCard(id: id).id(id)
                case .batch(let ids): List(ids, id: \.self) { BatchRow(id: $0) }.navigationTitle(Words.cards)
                case .missing: Text(Words.missing)
                }
            }
            .navigationDestination(for: String.self) { _ in CardsView() }
            .navigationDestination(for: WatchBoard.Card.self) { NotificationCard(id: $0.id).id($0.id) }
        }
        .onChange(of: model.open, initial: true) { _, open in
            guard let open else { return }
            model.recordRequest = nil
            var next = NavigationPath(); next.append(open.destination); path = next
        }
        .task(id: model.signedIn) { await model.enableNotifications() }
        .task { await model.refresh(); await voice.flush() }
        .task(id: voice.pending.count) {   // 有待发送的：App 在前台时每 20 秒补发一次
            while !voice.pending.isEmpty {
                do { try await Task.sleep(for: .seconds(20)) } catch { return }
                await voice.flush()
            }
        }
        .onChange(of: phase) { _, p in
            if p == .active { Task { await model.refresh(); await voice.flush() }; ReplyTracker.shared.resume() }
            if p != .active { ReplyTracker.shared.pause() }   // T-394 ①: 放下手腕，朗读跟着停
            if p == .background { model.recordRequest = nil; voice.finish() }   // 没有后台录音：停下，已录的照常发出
        }
        .onChange(of: path.isEmpty) { _, empty in if empty { Task { await RecentChats.shared.refresh() } } }
        .onChange(of: model.signedIn) { _, signedIn in
            if !signedIn { model.recordRequest = nil; voice.cancel(); path = NavigationPath() }
        }
        .onContinueUserActivity(NSUserActivityTypeLiveActivity) { _ in openBoard() }
        .onOpenURL { url in
            guard url.scheme == "digitaq-dev-watch" else { return }
            guard url.host == "board" else { return }
            let id = url.pathComponents.dropFirst()
            openBoard(card: id.count == 1 ? id.first : nil)
        }
        .task(id: model.recordRequest) {
            guard let request = model.recordRequest, model.signedIn else { return }
            defer { if model.recordRequest == request { model.recordRequest = nil } }
            path = NavigationPath()
            if model.conv == nil { await model.refresh() }
            guard !Task.isCancelled, model.recordRequest == request, model.signedIn, let conv = model.conv else { return }
            let idea = model.recordIdea
            model.recordIdea = false
            await voice.start(.init(conv: conv, idea: idea ? true : nil))
        }
    }

    private var signIn: some View {
        VStack(spacing: 10) {
            Image(systemName: "iphone").font(.title).foregroundStyle(runColor)
            Text(Words.signIn).font(.body).multilineTextAlignment(.center)
        }
        .padding(.top, 8)
    }

    @ViewBuilder private var board: some View {
        let s = model.view?.state
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline, spacing: 14) {
                Count(value: s?.waiting, label: Words.waiting, color: waitColor)
                Count(value: s?.running, label: Words.running, color: runColor)
            }
            Text(s.map { $0.latest.isEmpty ? Words.none : $0.latest } ?? " ")
                .font(.footnote).foregroundStyle(.secondary).lineLimit(2)
                .frame(maxWidth: .infinity, alignment: .leading)
            if let s, s.waiting > 0 {
                NavigationLink(value: "cards") {
                    Label(Words.cards, systemImage: "hand.raised.fill")
                }
                .tint(waitColor)
            }
            RecordButton(target: model.conv.map { Voice.Target(conv: $0) }) {
                Label(Words.say, systemImage: "mic.fill")
            }
            .tint(runColor)
            ReplySection().id("replyArea")
            if model.signedIn { RecentChatsSection() }
            if model.view != nil { WatchBoardNotices() }
            Toggle(Words.autoSpeak, isOn: $autoSpeak).font(.footnote)
            if !voice.pending.isEmpty {
                Label(Words.pending(voice.pending.count), systemImage: "arrow.up.circle")
                    .font(.footnote).foregroundStyle(waitColor)
            }
            if let line = voice.note ?? model.error {
                Text(line).font(.footnote).foregroundStyle(.secondary)
            }
        }
    }

    private func openBoard(card: String? = nil) {
        model.recordRequest = nil
        path = NavigationPath()
        if let card { path.append(BoardModel.Destination.card(card)) }
    }
}

private struct Count: View {
    let value: Int?
    let label: String
    let color: Color
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(value.map(String.init) ?? "–")
                .font(.system(size: 40, weight: .semibold, design: .rounded).monospacedDigit())
                .foregroundStyle(color)
            Text(label).font(.footnote).foregroundStyle(.secondary)
        }
        .accessibilityElement(children: .combine)
    }
}

// T-378: a batch of cards is listed as "T number · title" (never the internal card number).
private struct BatchRow: View {
    let id: String
    @Environment(BoardModel.self) private var model
    @State private var loaded: WatchBoard.Card?

    var body: some View {
        let card = model.view?.cards.first { $0.id == id } ?? loaded
        NavigationLink(value: BoardModel.Destination.card(id)) {
            Text(card.map { "\($0.ticket) · \($0.title)" } ?? "…").lineLimit(2)
        }
        .task(id: id) { if card == nil { loaded = try? await WatchBoard.exactCard(id) } }
    }
}

struct CardsView: View {
    @Environment(BoardModel.self) private var model

    var body: some View {
        let cards = model.view?.cards ?? []
        List {
            if cards.isEmpty {
                Text(Words.noCards).foregroundStyle(.secondary)
            }
            ForEach(cards) { card in
                NavigationLink(value: card) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(card.title).font(.headline).lineLimit(2)
                        Text(card.todo).font(.footnote).foregroundStyle(.secondary).lineLimit(2)
                    }
                    .padding(.vertical, 2)
                }
            }
        }
        .recordingBar()
        .navigationTitle(Words.cards)
        .refreshable { await model.refresh() }
    }
}

struct CardView: View {
    @Environment(BoardModel.self) private var model
    @Environment(\.scenePhase) private var phase
    let card: WatchBoard.Card
    let reload: () async -> Void
    @State private var busy = false
    @State private var result: String?
    @State private var reason = ""
    @State private var picks: [String: Bool] = [:]
    @State private var notes: [String: String] = [:]
    @State private var recordings: [String: URL] = [:]
    @State private var draftFiles = CardDraftFiles()
    @State private var voiceFiles: [String: String] = [:]
    @State private var recorder: AVAudioRecorder?
    @State private var recordingKey: String?
    @State private var selected: String?
    @State private var confirm: WatchBoard.Act?
    @State private var client = WatchBoard.clientId()
    @State private var photo: PhotosPickerItem?
    @State private var uploads: [WatchBoard.UploadPhoto] = []
    @State private var detail = false          // T-394 ②: 「看详情」展开原有的长内容
    @State private var perItem = false         // T-394 ②: 「逐项改」进入原有的逐项界面
    @State private var fromRecommend = false   // T-394 ②/⑤: 确认页是从「按推荐答」进来的（捏两下 = 提交）
    private var voice: Voice { .shared }
    /// T-394 ②: 卡一打开先给推荐。yesno 每项都有 rec，或 choice 只有一个 rec 选项；pending；不是 dev/release/close。
    private struct Recommendation { var summary: String; var picks: [String: Bool]; var choice: String? }
    private var recommendation: Recommendation? {
        guard card.state == "pending", !["dev", "release", "close"].contains(card.kind),
              !voice.held.contains(card.id), !voice.isPending(card: card.id) else { return nil }
        if card.reply?.mode == "yesno", let items = card.reply?.items, !items.isEmpty, items.allSatisfy({ $0.rec != nil }) {
            let mark = { (i: Int) in i < 20 ? String(UnicodeScalar(0x2460 + i)!) : String(i + 1) }
            let yesNos = items.enumerated().reduce(into: (yes: "", no: "")) { r, e in if e.element.rec == true { r.yes += mark(e.offset) } else { r.no += mark(e.offset) } }
            return Recommendation(summary: Words.recommendLine(yes: yesNos.yes, no: yesNos.no),
                                  picks: Dictionary(uniqueKeysWithValues: items.map { ($0.key, $0.rec == true) }), choice: nil)
        }
        if card.reply?.mode == "choice", let options = card.reply?.options, options.filter({ $0.rec == true }).count == 1,
           let rec = options.first(where: { $0.rec == true }), card.acts.contains(where: { $0.choice == rec.key }) {
            return Recommendation(summary: rec.title ?? rec.key, picks: [:], choice: rec.key)
        }
        return nil
    }
    private var yes: String { Words.t("要", "必要", "Yes") }
    private var no: String { Words.t("不要", "不要", "No") }
    private var submit: String { Words.t("提交回答", "回答を送信", "Submit answer") }
    private var phone: URL? {
        guard let path = card.phonePath, path.hasPrefix("/"), !path.hasPrefix("//"), let base = WatchBoard.savedLogin()?.url,
              let url = URL(string: path, relativeTo: base)?.absoluteURL, url.host == base.host else { return nil }; return url
    }
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 9) {
                Text(card.title).font(.headline)
                if let rec = recommendation, !perItem {
                    recommendBlock(rec)
                    if detail { longContent }
                } else {
                    longContent
                    controls
                }
                if let result { Text(result).font(.footnote).foregroundStyle(waitColor) }
            }.scenePadding(.horizontal).disabled(busy)
        }.recordingBar().navigationTitle(card.ticket)
        .sheet(item: $confirm, onDismiss: { fromRecommend = false }) { act in
            ScrollView { VStack(alignment: .leading, spacing: 8) {
                // T-394 ②: 顶部先写汇总，紧跟着提交／取消，不用滚就点到；逐项明细挪到按钮下面。
                if fromRecommend, let rec = recommendation { Text(rec.summary).font(.headline) }
                else { Text(card.ticket + " · " + card.title).font(.headline) }
                Button { Task { await send(act); if result == nil { confirm = nil } } } label: {
                    if busy { ProgressView().frame(maxWidth: .infinity) } else { Text(submit).frame(maxWidth: .infinity) }
                }
                .buttonStyle(.borderedProminent).buttonBorderShape(.capsule).tint(runColor)
                .pinchPrimary(fromRecommend && voice.recording == nil)   // 只有从「按推荐答」进来才挂；逐项改进来的要自己看过再点
                .disabled(busy)
                Button { confirm = nil } label: { Text(Words.cancel).frame(maxWidth: .infinity) }.buttonBorderShape(.capsule).disabled(busy)
                if let result { Text(result).font(.footnote).foregroundStyle(waitColor) }
                Divider()
                Text(card.todo)
                if let channel = card.channel { Text(channel) }
                if let version = card.version { Text(Words.t("通道记录：", "チャンネル記録：", "Channel record: ") + version) }
                if let items = card.reply?.items { ForEach(items, id: \.key) { item in
                    Text((item.q ?? item.key) + " · " + (picks[item.key].map { $0 ? yes : no } ?? Words.t("未选", "未選択", "Unanswered")))
                    if let note = notes[item.key], !note.isEmpty { Text(note).font(.footnote) }
                    if recordings[item.key] != nil { Image(systemName: "waveform") }
                } }
            }.scenePadding(.horizontal) }
        }
        .onDisappear { stopNote() }
        .onChange(of: phase) { _, value in if value != .active { stopNote() } }
        .onChange(of: picks) { _, _ in resetClient() }.onChange(of: reason) { _, _ in resetClient() }
        .onChange(of: notes) { _, _ in resetClient() }.onChange(of: selected) { _, _ in resetClient() }
    }
    @ViewBuilder private var longContent: some View {
                if let sources = card.sources, !sources.isEmpty {
                    ForEach(Array(sources.enumerated()), id: \.element) { index, source in
                        NavigationLink(value: BoardModel.Destination.chat(source)) { Text(Words.original + (sources.count > 1 ? " \(index + 1)" : "")) }
                    }
                } else { Text(Words.missing).font(.footnote).foregroundStyle(.secondary) }
                Text(card.todo)
                if let reason = card.ifNot, !reason.isEmpty { Text(reason).foregroundStyle(waitColor) }
                if let see = card.see {
                    if let text = see.text, !text.isEmpty { Text(text) }
                    if let path = see.path, !path.isEmpty { Text(path.joined(separator: " › ")) }
                    if let report = see.report, !report.isEmpty { Text(report) }
                    ForEach(Array((see.images ?? []).enumerated()), id: \.offset) { _, image in CardPicture(id: image.fileId, caption: image.caption) }
                }
                if let raw = card.trialURL, let url = URL(string: raw), url.scheme == "https", url.host != nil {
                    Link(card.see?.label ?? Words.t("打开试用", "試す", "Open trial"), destination: url)
                }
                if let none = card.try?.none { Text(none).font(.footnote) }
                ForEach(Array((card.more ?? []).enumerated()), id: \.offset) { _, pair in
                    Text(pair.joined(separator: "\n"))
                }
                ForEach(card.checklist ?? []) { item in
                    Button { Task { await run { try await WatchBoard.check(card, item: item); await reload() } } } label: {
                        Label(item.text, systemImage: item.checked ? "checkmark.square.fill" : "square")
                    }.disabled(card.state != "pending")
                }
    }
    @ViewBuilder private func recommendBlock(_ rec: Recommendation) -> some View {
        Text(card.todo).font(.footnote).foregroundStyle(.secondary).lineLimit(2)
        Button { applyRecommendation(rec); confirm = confirmAct(rec); fromRecommend = true } label: {
            Label(Words.byRecommend, systemImage: "checkmark").frame(maxWidth: .infinity)
        }
        .buttonStyle(.borderedProminent).buttonBorderShape(.capsule).tint(runColor)
        .pinchPrimary(voice.recording == nil && confirm == nil)   // T-394 ⑤: 卡上捏两下 = 按推荐答（录音时让给录音条）
        Text(rec.summary).font(.footnote).foregroundStyle(.secondary)
        PinchHint(key: "card", text: Words.pinchAnswer)
        Button { perItem = true } label: { Text(Words.perItem).frame(maxWidth: .infinity) }
            .buttonBorderShape(.capsule)
        Button { detail.toggle() } label: { Text(detail ? Words.hideDetail : Words.seeDetail + " ›").frame(maxWidth: .infinity) }
            .buttonBorderShape(.capsule)
    }
    private func applyRecommendation(_ rec: Recommendation) {
        if let choice = rec.choice { selected = choice } else { picks = rec.picks }
    }
    private func confirmAct(_ rec: Recommendation) -> WatchBoard.Act? {
        if let choice = rec.choice { return card.acts.first { $0.choice == choice } }
        return .init(id: "items", t: submit, ok: true)
    }
    @ViewBuilder private var controls: some View {
        if card.state != "pending" {
            Text(card.state == "answered" ? Words.t("已答 · 只读", "回答済み · 閲覧のみ", "Answered · Read only") : card.state == "held" ? Words.held : Words.t("已撤回 · 只读", "取り消し済み · 閲覧のみ", "Withdrawn · Read only")).foregroundStyle(waitColor)
            ForEach(card.reply?.options ?? [], id: \.key) { option in
                Text((card.answer?.choice == option.key ? "✓ " : "") + (option.title ?? option.key))
                if let sub = option.sub { Text(sub).font(.footnote) }
                if let image = option.image { CardPicture(id: image, caption: nil) }
            }
            ForEach(card.reply?.items ?? [], id: \.key) { item in
                Text(item.q ?? item.key); if let pick = card.answer?.picks?[item.key] { Text(pick ? yes : no) }
                if let image = item.image { CardPicture(id: image, caption: nil) }
            }
            if let text = card.answer?.summary ?? card.withdrawReason { Text(text) }
            if let next = model.view?.cards.first(where: { $0.id != card.id && ($0.state ?? "pending") == "pending" }) {
                NavigationLink(value: next) { Text(Words.nextCard).frame(maxWidth: .infinity) }   // T-394 ②: 还有待处理的卡，直接开下一张
                    .buttonStyle(.borderedProminent).buttonBorderShape(.capsule).tint(runColor)
            }
            if let receipt = card.answer?.receipt { Text(["queued": Words.t("已送达 PM", "PM に配信済み", "Delivered to PM"), "seen": Words.t("PM 已读", "PM が既読", "Seen by PM"), "handled": Words.t("PM 已处理", "PM が対応済み", "Handled by PM")][receipt] ?? receipt).font(.footnote) }
        } else if voice.held.contains(card.id) { Text(Words.held) }
        else if voice.isPending(card: card.id) { Text(Words.rejectPending) }
        else if card.reply?.mode == "upload" {
            if let label = card.reply?.label { Text(label) }
            Text(Words.t("材料数量", "ファイル数", "Files") + ": 1–\(card.reply?.max ?? 1)")
            if let types = card.reply?.accept, !types.isEmpty { Text(types.joined(separator: ", ")) }
            let accepted = card.reply?.accept ?? []
            if accepted.isEmpty || accepted.contains(where: { UTType(filenameExtension: String($0.dropFirst()))?.conforms(to: .image) == true }) {
                PhotosPicker(selection: $photo, matching: .images, preferredItemEncoding: .current) { Label(Words.t("选择照片", "写真を選ぶ", "Choose photo"), systemImage: "photo") }
                    .disabled(uploads.count >= (card.reply?.max ?? 1))
                    .onChange(of: photo) { _, item in guard let item else { return }; Task { await run { defer { photo = nil }; try await addPhoto(item) } } }
                ForEach(uploads) { file in
                    if let thumb = cardThumbnail(file.data) { Image(decorative: thumb, scale: 1).resizable().scaledToFit() }
                    Text(file.name); Button(Words.t("移除", "削除", "Remove")) { uploads.removeAll { $0.id == file.id }; resetClient() }
                }
                Button(Words.t("提交材料", "資料を送信", "Submit files")) { Task { await run {
                    try await WatchBoard.upload(card, photos: uploads, client: client); await reload(); await model.refresh()
                } } }.disabled(uploads.isEmpty)
            }
            Text(Words.t("其他材料请在 iPhone 上选取。", "その他の資料は iPhone で選択。", "Choose other files on iPhone."))
            if let phone { Link(Words.t("打开同卡上传页", "同じカードを開く", "Open this card’s upload page"), destination: phone)
                .userActivity(NSUserActivityTypeBrowsingWeb) { $0.webpageURL = phone; $0.title = card.title; $0.isEligibleForHandoff = true } }
        } else if card.reply?.mode == "yesno" {
            let items = card.reply?.items ?? []
            ForEach(items, id: \.key) { item in
                Divider(); Text(item.q ?? item.key).font(.headline)
                if let image = item.image { CardPicture(id: image, caption: nil) }
                if let rec = item.rec { Text(Words.t("推荐：", "推奨：", "Recommended: ") + (rec ? yes : no)).font(.footnote) }
                HStack { ForEach([true, false], id: \.self) { v in Button { picks[item.key] = v } label: {
                    Text((picks[item.key] == v ? "✓ " : "") + (v ? yes : no))
                } } }
                TextField(Words.t("逐项意见", "項目へのコメント", "Item note"), text: Binding(get: { notes[item.key] ?? "" }, set: { notes[item.key] = String($0.prefix(600)) }))
                if recordingKey == item.key { Button(Words.t("停止并附上", "停止して添付", "Stop and attach")) { stopNote() } }
                else { Button(recordings[item.key] == nil ? Words.t("附原声", "音声を添付", "Attach voice") : Words.t("重新录音", "録り直す", "Record again")) { Task { await startNote(item.key) } }.disabled(recordingKey != nil || voice.recording != nil) }
            }
            Button(Words.t("核对汇总", "回答を確認", "Review answers")) { fromRecommend = false; confirm = .init(id: "items", t: submit, ok: true) }.disabled(recordingKey != nil || (picks.isEmpty && recordings.isEmpty && !notes.values.contains { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }))
        } else if card.reply?.mode == "choice" {
            ForEach(card.reply?.options ?? [], id: \.key) { option in
                Divider(); Text(option.title ?? option.key).font(.headline)
                if option.rec == true { Text(Words.t("推荐", "推奨", "Recommended")).foregroundStyle(runColor) }
                if let sub = option.sub { Text(sub) }; if let image = option.image { CardPicture(id: image, caption: nil) }
                Button(selected == option.key ? "✓ " + (option.title ?? option.key) : Words.t("选这个", "選択", "Select")) { selected = option.key }
            }
            Button(submit) { if let act = card.acts.first(where: { $0.choice == selected }) { Task { await send(act) } } }.disabled(selected == nil)
            revision(Words.t("都不选", "どれも選ばない", "None of these"), label: "neither")
        } else {
            ForEach(card.acts) { act in
                if act.input == true { revision(act.t, label: act.label ?? "fix") }
                else if act.open == true { Text(Words.needsPhone) }
                else { Button(act.t) {
                    if ["dev", "release", "close"].contains(card.kind) || ["close", "approve"].contains(card.reply?.mode ?? "") { confirm = act }
                    else { Task { await send(act) } }
                }.buttonStyle(.borderedProminent).tint(runColor) }
            }
        }
    }
    @ViewBuilder private func revision(_ title: String, label: String) -> some View {
        RecordButton(target: card.conv.map { Voice.Target(conv: $0, card: card.id, label: label, ticket: card.ticket) }) {
            Label(voice.recording?.target.card == card.id ? Words.recording : title, systemImage: "mic.fill")
        }
        TextField(title, text: $reason)
        Button(Words.t("发送文字说明", "理由を送信", "Send written reason")) { Task { await run {
            try await WatchBoard.revision(card, label: label, text: reason, client: client); await reload(); await model.refresh()
        } } }.disabled(reason.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || reason.count > 600)
    }
    private func addPhoto(_ item: PhotosPickerItem) async throws {
        guard let data = try await item.loadTransferable(type: Data.self), !data.isEmpty,
              data.count <= 10 * 1024 * 1024, let src = CGImageSourceCreateWithData(data as CFData, nil),
              let uti = CGImageSourceGetType(src), let type = UTType(uti as String), let ext = type.preferredFilenameExtension else {
            throw WatchBoard.Failure(status: 0, code: "photo", message: Words.t("无法读取照片或超过 10 MiB", "写真を読めないか、10 MiB を超えています", "Photo unreadable or larger than 10 MiB"))
        }
        let allowed = card.reply?.accept ?? []
        let suffix = allowed.isEmpty ? ext : allowed.compactMap { name in UTType(filenameExtension: String(name.dropFirst())) == type ? String(name.dropFirst()) : nil }.first
        guard let suffix, uploads.count < (card.reply?.max ?? 1), uploads.reduce(data.count, { $0 + $1.data.count }) <= 30 * 1024 * 1024 else {
            throw WatchBoard.Failure(status: 0, code: "format", message: Words.t("材料格式、数量或大小超出限制", "形式・数・サイズの上限を確認してください", "Check file format, count and total size"))
        }
        uploads.append(.init(name: "photo-" + UUID().uuidString.prefix(8) + "." + suffix, data: data)); resetClient()
    }
    private func resetClient() { client = WatchBoard.clientId() }
    private func run(_ operation: () async throws -> Void) async {
        guard !busy else { return }; busy = true; defer { busy = false }; result = nil
        do { try await operation() } catch let f as WatchBoard.Failure {
            result = f.status == 409 ? Words.already : f.message; if f.status == 409 { await reload() }
        } catch { result = Words.badReply }
    }
    private func send(_ act: WatchBoard.Act) async {
        await run {
            var attached = notes.filter { !$0.value.isEmpty }.mapValues { ["text": $0] }
            for (key, file) in recordings {
                if voiceFiles[key] == nil { voiceFiles[key] = try await WatchBoard.itemVoice(card, file: file) }; attached[key, default: [:]]["voice"] = voiceFiles[key]
            }
            if let error = await WatchBoard.answer(card, act, text: nil, picks: picks.isEmpty ? nil : picks, notes: attached.isEmpty ? nil : attached, client: client) { throw error }
            WKInterfaceDevice.current().play(.success)   // T-394 ②: 轻触震动一下
            await reload(); await model.refresh()
        }
    }
    private func startNote(_ key: String) async {
        guard recordingKey == nil else { return }; recordingKey = key
        guard await AVAudioApplication.requestRecordPermission() else { recordingKey = nil; result = Words.micDenied; return }
        guard recordingKey == key else { return }
        let file = draftFiles.newRecording()
        do {
            let audio = AVAudioSession.sharedInstance(); try audio.setCategory(.record); try audio.setActive(true)
            let r = try AVAudioRecorder(url: file, settings: [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 24000, AVNumberOfChannelsKey: 1, AVEncoderBitRateKey: 32000]); guard r.record(forDuration: Voice.maxSeconds) else { throw CocoaError(.fileWriteUnknown) }; recorder = r
        } catch { recordingKey = nil; result = Words.recordFailed; try? FileManager.default.removeItem(at: file); try? AVAudioSession.sharedInstance().setActive(false) }
    }
    private func stopNote() {
        defer { recorder = nil; recordingKey = nil }; guard let recorder, let key = recordingKey else { return }; recorder.stop(); try? AVAudioSession.sharedInstance().setActive(false)
        guard let sample = try? AVAudioPlayer(contentsOf: recorder.url), sample.duration >= 0.3 else { try? FileManager.default.removeItem(at: recorder.url); result = Words.recordFailed; return }
        voiceFiles[key] = nil; if let prior = recordings.updateValue(recorder.url, forKey: key) { try? FileManager.default.removeItem(at: prior) }; resetClient()
    }
}

// Keep note audio while the confirmation sheet covers the card; release it with the draft.
private final class CardDraftFiles {
    private var urls: [URL] = []
    func newRecording() -> URL {
        let file = URL.temporaryDirectory.appending(path: UUID().uuidString + ".m4a")
        urls.append(file); return file
    }
    deinit { for file in urls { try? FileManager.default.removeItem(at: file) } }
}

private func cardThumbnail(_ data: Data) -> CGImage? {
    guard let src = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
    return CGImageSourceCreateThumbnailAtIndex(src, 0, [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: 480] as CFDictionary)
}

private struct CardPicture: View {
    let id: String, caption: String?
    @State private var image: CGImage?
    @State private var error: String?
    var body: some View {
        VStack(alignment: .leading) {
            if let image { Image(decorative: image, scale: 1).resizable().scaledToFit() }
            else if let error { Text(error); Button(Words.retry) { Task { await load() } } }
            else { ProgressView() }
            if let caption { Text(caption).font(.footnote) }
        }.task(id: id) { await load() }
    }
    private func load() async {
        error = nil
        do { let data = try await WatchBoard.cardImage(id); try Task.checkCancellation()
            guard let thumbnail = cardThumbnail(data) else { throw CocoaError(.fileReadCorruptFile) }; image = thumbnail
        } catch where Task.isCancelled { return } catch let f as WatchBoard.Failure { error = f.message } catch { self.error = Words.badReply }
    }
}
