import SwiftUI

private typealias WSource = WatchBoard.Source
private let tr = Words.t

private struct BoardRef: Decodable {
  let kind: String
  let id: String?
}
private struct BoardOption: Decodable {
  let key, label: String
  let url: String?
}
private struct WatchLine: Decodable {
  struct Answer: Decodable { let optionLabel: String }
  struct Supervisor: Decodable {
    let kind: String
    let options: [BoardOption]?
    let ticket, link: String?
    let refs: [String]?
    let answer: Answer?
  }
  struct Menu: Decodable {
    let options: [BoardOption]
    let picked: String?
  }
  struct Advisor: Decodable {
    let buttons: [BoardOption]
    let picked: String?
  }
  struct Result: Decodable {
    let tickets, ideas, cards, messages: [String]?
    let note: String?
  }
  let ctx: BoardRef
  let restateState, receipt, text: String?
  let sv: Supervisor?
  let menu: Menu?
  let adv: Advisor?
  let result: Result?
}
private struct SourceActions: Decodable {
  struct Advisor: Decodable {
    let kind: String
    let ticket, previewUrl: String?
  }
  let line: WatchLine?, origin: WSource?, project: String?, advisor: Advisor?, canSend: Bool,
    ideasEnabled: Bool
}
private struct NamedBoardItem: Decodable, Identifiable { let id, title: String }
private struct Notice: Decodable, Identifiable {
  let id, text, kind: String
  let project, ticket, replyConv: String?
  let unread: Bool
  let isResult: Bool?
  let resultNotes: [String]?
  let origins: [WSource]?
}
private struct Project: Decodable {
  let id, name: String
  let note: String?
  let tickets, ideas: [NamedBoardItem]
  let messages: [Notice]
}
private struct TicketDetail: Decodable {
  struct Ticket: Decodable {
    let id, title: String
    let project, understanding, result: String?
    let pendingCards: [String]
  }
  let ticket: Ticket
  let messages: [Notice]
}
private struct IdeaDetail: Decodable {
  struct Idea: Decodable {
    let id, title, text, state: String
    let said, tickets: [String]
  }
  let idea: Idea
  struct Entry: Decodable {
    let msgUid: String
    let recalled: Bool
    let text: String?
  }
  let lines: [Entry]?
}
private struct NoticeList: Decodable {
  let messages: [Notice]
  let next: Int?
}
private enum Page: Hashable {
  case notices(Int?)
  case source
  case project(String)
  case ticket(String)
  case idea(String)
  case notice(String)
}
private enum Payload {
  case notices(NoticeList)
  case source(SourceActions)
  case project(Project)
  case ticket(TicketDetail)
  case idea(IdeaDetail)
  case notice(Notice)
}

/// Add to each visible, unrecalled non-system message in a collab conversation, with ITS source.
struct WatchProjectActions: View {
  let source: WatchBoard.Source
  var body: some View {
    NavigationLink {
      ProjectActionPage(source: source, page: .source)
    } label: {
      Label(tr("项目与回复", "プロジェクトと返信", "Project and replies"), systemImage: "list.bullet.rectangle")
    }
  }
}

struct WatchBoardNotices: View {
  var body: some View {
    NavigationLink(tr("项目通知", "プロジェクト通知", "Board notices")) {
      ProjectActionPage(source: nil, page: .notices(nil))
    }
  }
}

struct WatchPMReplyHint: View {
  let conv: String
  @Environment(\.scenePhase) private var phase
  @State private var typing = false
  private struct Lease: Decodable { let typing: Bool }
  var body: some View {
    VStack {
      if typing {
        Label(tr("PM 正在回复", "PM が返信中", "PM is replying"), systemImage: "ellipsis.bubble").font(
          .caption)
      }
    }
    .task(id: "\(phase)-\(conv)") {
      typing = false
      guard phase == .active, ChatBytes.identifier(conv) else { return }
      while !Task.isCancelled {
        do {
          let data = try await ChatBytes.get("/api/collab/watch/typing/\(conv)", limit: 1024)
          try Task.checkCancellation()
          typing = try JSONDecoder().decode(Lease.self, from: data).typing
        } catch {
          if Task.isCancelled { return }
          typing = false
        }
        do { try await Task.sleep(for: .seconds(12)) } catch { return }
      }
    }
  }
}

private struct ProjectActionPage: View {
  let source: WSource?, page: Page
  @State private var payload: Payload?
  @State private var draft = ""
  @State private var client = WatchBoard.clientId()
  @State private var busy = false
  @State private var error: String?
  @State private var feedback: String?
  @State private var canSupplement = false
  @State private var created: String?
  @State private var pending: Submission?
  private struct Submission: Identifiable {
    var id: String { title }
    let title, path: String
    let body: [String: Any]
  }
  private func chatPath(_ conv: String) -> String { "/api/chat/conversations/\(conv)/messages" }
  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 8) {
        if let payload { content(payload) }
        if let created { link(.idea(created), created) }
        if let feedback { Text(feedback).font(.footnote) }
        if let error {
          Text(error)
          Button(Words.retry) { Task { await refresh() } }
        }
        if busy || (error == nil && payload == nil) { ProgressView() }
      }.scenePadding(.horizontal).disabled(busy)
    }
    .navigationTitle(tr("项目", "プロジェクト", "Project"))
    .task(id: page) { await refresh() }
    .onChange(of: draft) { _, _ in client = WatchBoard.clientId() }
    .alert(
      pending?.title ?? "",
      isPresented: Binding(get: { pending != nil }, set: { if !$0 { pending = nil } }),
      presenting: pending
    ) { op in
      Button(tr("确认", "確認", "Confirm")) { Task { await submit(op) } }
      Button(role: .cancel) {
      } label: {
        Text(tr("取消", "キャンセル", "Cancel"))
      }
    }
  }
  @ViewBuilder private func content(_ value: Payload) -> some View {
    switch value {
    case .source(let s): if let source { sourceContent(s, source) }
    case .notices(let list):
      if list.messages.isEmpty { Text(Words.none) }
      notices(list.messages)
      if let next = list.next { link(.notices(next), tr("更早的通知", "以前の通知", "Earlier notices")) }
    case .project(let p):
      Text(p.name).font(.headline)
      if let note = p.note { Text(note) }
      ForEach(p.tickets) { link(.ticket($0.id), $0.id + " · " + $0.title) }
      ForEach(p.ideas) { link(.idea($0.id), $0.id + " · " + $0.title) }
      notices(p.messages)
    case .ticket(let detail):
      let t = detail.ticket
      Text(t.id + " · " + t.title).font(.headline)
      if let u = t.understanding { Text(u) }
      if let r = t.result {
        Text(tr("总结", "まとめ", "Summary")).font(.headline)
        Text(r)
      }
      if let p = t.project { link(.project(p), p) }
      ForEach(t.pendingCards, id: \.self) { card($0) }
      notices(detail.messages)
    case .notice(let n):
      Text(
        n.id + " · "
          + ([
            "intake": tr("收单", "受付", "Intake"), "start": tr("开工", "着手", "Started"),
            "ready": tr("成品就绪", "完成", "Ready"), "integ": tr("整合测试", "統合テスト", "Integration test"),
            "info": tr("通知", "通知", "Notice"),
          ][n.kind] ?? n.kind)
      ).font(.caption)
      Text(n.text)
      ForEach(n.resultNotes ?? [], id: \.self) { Text($0) }
      ForEach(n.origins ?? [], id: \.self) { origin in
        NavigationLink(Words.original + " · \(origin.seq)") { WatchConversation(source: origin) }
      }
      if let id = n.ticket {
        link(.ticket(id), tr("原工单与总结", "チケットとまとめ", "Ticket and summary") + " · " + id)
      }
      if let p = n.project { link(.project(p), p) }
      if let conv = n.replyConv, ChatBytes.identifier(conv) {
        editor
        let ref =
          n.ticket.map { ["kind": "ticket", "id": $0] } ?? n.project.map {
            ["kind": "project", "id": $0]
          } ?? ["kind": "none"]
        operation(
          tr("在原对话追问", "元の会話で質問", "Ask in original conversation"), chatPath(conv),
          ["kind": "text", "text": n.id + ": " + draft, "collabRef": ref, "clientId": client]
        ).disabled(blank)
      }
      if n.unread {
        operation(
          n.isResult == true
            ? tr("标为已处理", "処理済みにする", "Mark handled") : tr("标为已读", "既読にする", "Mark read"),
          "/api/collab/read", ["messages": [n.id]])
      } else {
        Text(n.isResult == true ? tr("已处理", "処理済み", "Handled") : tr("已读", "既読", "Read"))
      }
    case .idea(let d):
      ideaContent(d.idea)
      ForEach(d.lines ?? [], id: \.msgUid) { line in
        if !line.recalled, let text = line.text { Text(text) }
      }
    }
  }
  @ViewBuilder private func sourceContent(_ s: SourceActions, _ source: WSource) -> some View {
    let chatPath = chatPath(source.conv)
    let l = s.line
    if let text = l?.text { Text(text) }
    if let receipt = l?.receipt {
      Text(
        [
          "queued": tr("已收到", "受信済み", "Received"), "seen": tr("PM 已接收", "PMが受領", "Received by PM"),
          "handled": tr("PM 已处理", "PMが処理済み", "Handled by PM"),
          "joined": tr("已并入处理", "統合済み", "Joined"),
        ][receipt] ?? receipt
      ).font(.caption)
    }
    if let state = l?.restateState {
      if state == "pending" && s.canSend {
        operation(
          tr("确认这份复述", "この復唱を確認", "Confirm this restatement"), chatPath,
          [
            "kind": "text", "intent": "confirm_restate", "restateMessageId": source.id,
            "text": tr("确认", "確認", "Confirmed"), "clientId": client,
          ], confirm: true)
      } else {
        Text(
          [
            "confirmed": tr("复述已确认", "確認済み", "Restatement confirmed"),
            "executed": tr(
              "已开始执行（超时，非本人确认）", "タイムアウトで開始・本人確認なし", "Started after timeout, not user confirmation"),
            "responded": tr("已回应，未确认", "返信済み・未確認", "Responded, not confirmed"),
          ][state] ?? state)
      }
    }
    if let sv = l?.sv {
      if let answer = sv.answer { Text(tr("已选：", "選択：", "Selected: ") + answer.optionLabel) }
      ForEach(sv.options ?? [], id: \.key) { opt in
        operation(
          opt.label, "/api/collab/sv/\(source.id)/pick", ["optionKey": opt.key], confirm: true
        ).disabled(sv.answer != nil || !s.canSend)
      }
      ForEach(
        Array(Set(([sv.ticket, sv.link].compactMap { $0 }) + (sv.refs ?? []))).sorted(), id: \.self
      ) { linkedID($0) }
    }
    if let m = l?.menu {
      ForEach(m.options, id: \.key) { opt in
        operation(
          (m.picked == opt.key ? "✓ " : "") + opt.label, "/api/collab/menu/\(source.id)/pick",
          ["optionKey": opt.key]
        ).disabled(m.picked != nil || !s.canSend)
      }
    }
    if let a = l?.adv {
      ForEach(a.buttons, id: \.key) { b in
        if b.key == "prev" {
          preview(b.label, b.url)
        } else {
          operation(
            (a.picked == b.key ? "✓ " : "") + b.label, "/api/collab/adv/msg/\(source.id)/act",
            ["key": b.key], confirm: true
          ).disabled(a.picked != nil || !s.canSend)
        }
      }
    }
    if let adv = s.advisor, adv.kind == "polish", let url = adv.previewUrl,
      l?.adv?.buttons.contains(where: { $0.key == "prev" }) != true
    {
      preview(tr("当前打磨预览", "現在のプレビュー", "Current polish preview"), url)
    }
    if let origin = s.origin {
      NavigationLink(tr("回到转交原话", "元の会話へ", "Original handoff message")) {
        WatchConversation(source: origin)
      }
    }
    if let p = s.project { link(.project(p), p) }
    if let t = s.advisor?.ticket { link(.ticket(t), t) }
    if let ref = l?.ctx, let id = ref.id {
      switch ref.kind {
      case "ticket": link(.ticket(id), id)
      case "idea": link(.idea(id), id)
      case "card": card(id)
      default: EmptyView()
      }
    }
    if let r = l?.result {
      if let note = r.note { Text(note) }
      ForEach(r.tickets ?? [], id: \.self) { link(.ticket($0), $0) }
      ForEach(r.ideas ?? [], id: \.self) { link(.idea($0), $0) }
      ForEach(r.cards ?? [], id: \.self) { card($0) }
      ForEach(r.messages ?? [], id: \.self) { link(.notice($0), $0) }
    }
    if s.canSend {
      editor
      operation(
        tr("引用回答，不代选", "引用して返信（選択しない）", "Reply without choosing"), chatPath,
        ["kind": "text", "text": draft, "replyTo": source.id, "clientId": client]
      ).disabled(blank)
      if s.ideasEnabled {
        operation(
          tr("另记为新想法", "新しいアイデアを記録", "Save as new idea"), "/api/collab/ideas",
          ["text": draft, "clientId": client].merging(s.project.map { ["project": $0] } ?? [:]) {
            a, _ in a
          }, confirm: true
        ).disabled(blank)
      }
    }
  }
  @ViewBuilder private func ideaContent(_ i: IdeaDetail.Idea) -> some View {
    Text(i.id + " · " + i.title).font(.headline)
    Text(i.text)
    ForEach(Array(i.said.dropFirst().enumerated()), id: \.offset) { Text($0.element) }
    Text(i.state).font(.caption)
    ForEach(i.tickets, id: \.self) { link(.ticket($0), $0) }
    if canSupplement && i.state != "converted" {
      let actions =
        i.state == "dropped"
        ? ["restore"] : (i.state == "asked" ? [] : ["make_ticket"]) + ["park", "drop"]
      ForEach(actions, id: \.self) { key in
        let title =
          [
            "make_ticket": tr("请 PM 转工单", "チケット化を依頼", "Request ticket"),
            "park": tr("搁置", "保留", "Park"), "drop": tr("放弃", "取り下げ", "Drop"),
            "restore": tr("恢复", "復元", "Restore"),
          ][key] ?? key
        operation(
          title + " · " + i.id, "/api/collab/ideas/\(i.id)/action",
          ["action": key, "clientId": client], confirm: true)
      }
    }
    if let source, canSupplement && i.state != "dropped" && i.state != "converted" {
      editor
      operation(
        tr("补充想法", "追記", "Add to idea"), chatPath(source.conv),
        [
          "kind": "text", "text": draft, "replyTo": source.id,
          "collabRef": ["kind": "idea", "id": i.id], "clientId": client,
        ]
      ).disabled(blank)
    }
  }
  @ViewBuilder private func preview(_ label: String, _ raw: String?) -> some View {
    if let u = raw.flatMap(URL.init(string:)), let host = u.host, u.scheme == "https",
      u.user == nil, u.password == nil,
      !["localhost", "127.0.0.1", "[::1]"].contains(host.lowercased())
    {
      NavigationLink(label) {
        VStack {
          Text(host)
          Link(label, destination: u)
          Text(
            tr(
              "大画布可在 iPhone 的接力入口继续", "大きな画面は iPhone の Handoff で",
              "Continue on iPhone using Handoff for the full canvas")
          ).font(.footnote)
        }.userActivity(NSUserActivityTypeBrowsingWeb) { activity in
          activity.webpageURL = u
          activity.title = label
          activity.isEligibleForHandoff = true
        }
      }
    } else {
      Text(
        label + " · "
          + tr("此预览地址无法在手表打开", "このURLはWatchで開けません", "This preview address cannot open on Watch")
      ).font(.footnote)
    }
  }
  private var blank: Bool { draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
  private var editor: some View {
    TextField(tr("打字或听写", "入力または音声入力", "Type or dictate"), text: $draft)
  }
  private func notices(_ ns: [Notice]) -> some View {
    ForEach(ns) { link(.notice($0.id), $0.id + " · " + $0.text) }
  }
  private func link(_ page: Page, _ title: String) -> some View {
    NavigationLink(title) { ProjectActionPage(source: source, page: page) }
  }
  private func card(_ id: String) -> some View { NavigationLink(id) { NotificationCard(id: id) } }
  @ViewBuilder private func linkedID(_ id: String) -> some View {
    if id.hasPrefix("C-") { card(id) } else if id.hasPrefix("T-") { link(.ticket(id), id) }
  }
  private func operation(
    _ title: String, _ path: String, _ body: [String: Any], confirm: Bool = false
  ) -> some View {
    Button(title) {
      let op = Submission(title: title, path: path, body: body)
      if confirm { pending = op } else { Task { await submit(op) } }
    }
  }
  private func submit(_ op: Submission) async {
    guard !busy else { return }
    busy = true
    defer { busy = false }
    error = nil
    feedback = nil
    do {
      if case .notice(let id) = page {
        let n = try await fetch("watch/messages/\(id)", Notice.self)
        guard n.id == id,
          op.path == "/api/collab/read" || n.replyConv.map({ chatPath($0) }) == op.path
        else { throw URLError(.noPermissionsToReadFile) }
      } else {
        let fresh = try await exactSource()
        guard fresh.canSend, !op.path.hasPrefix("/api/collab/ideas") || fresh.ideasEnabled else {
          throw URLError(.noPermissionsToReadFile)
        }
      }
      var body = op.body
      // Lost responses can be retried, but changing from a note to a decision is a different operation.
      if let key = body["clientId"] as? String {
        body["clientId"] =
          key + "-"
          + ((body["action"] as? String)
            ?? (body["intent"] != nil
              ? "confirm" : op.path.hasPrefix("/api/chat/") ? "reply" : "idea"))
      }
      let bytes = try await ChatBytes.request(op.path, method: "POST", body: body)
      if op.path == "/api/collab/ideas" {
        created = try JSONDecoder().decode(IdeaDetail.self, from: bytes).idea.id
      }
      if op.body["text"] != nil { draft = "" }
      client = WatchBoard.clientId()
      feedback = tr("已提交", "送信済み", "Submitted")
      await refresh()
    } catch { report(error) }
  }
  private func report(_ e: Error) {
    if !Task.isCancelled { error = (e as? WatchBoard.Failure)?.message ?? e.localizedDescription }
  }
  private func exactSource() async throws -> SourceActions {
    guard let source, ChatBytes.identifier(source.conv), ChatBytes.identifier(source.id),
      source.seq > 0
    else {
      throw URLError(.badURL)
    }
    return try JSONDecoder().decode(
      SourceActions.self,
      from: await ChatBytes.get(
        "/api/collab/watch/source/\(source.conv)/\(source.id)?seq=\(source.seq)", limit: 1 << 20))
  }
  private func fetch<T: Decodable>(_ suffix: String, _ type: T.Type) async throws -> T {
    try JSONDecoder().decode(
      type, from: await ChatBytes.get("/api/collab/" + suffix, limit: 4 << 20))
  }
  private func refresh() async {
    error = nil
    do {
      switch page {
      case .notices(let cursor):
        payload = .notices(
          try await fetch(
            "watch/messages" + (cursor.map { "?before=\($0)" } ?? ""), NoticeList.self))
      case .source: payload = .source(try await exactSource())
      case .project(let id) where ChatBytes.identifier(id):
        payload = .project(try await fetch("watch/projects/\(id)", Project.self))
      case .ticket(let id) where ChatBytes.identifier(id):
        payload = .ticket(try await fetch("tickets/\(id)", TicketDetail.self))
      case .idea(let id) where ChatBytes.identifier(id):
        if source != nil {
          let s = try await exactSource()
          canSupplement = s.ideasEnabled && s.canSend
        } else {
          canSupplement = false
        }
        payload = .idea(try await fetch("ideas/\(id)", IdeaDetail.self))
      case .notice(let id) where ChatBytes.identifier(id):
        payload = .notice(try await fetch("watch/messages/\(id)", Notice.self))
      default: throw URLError(.badURL)
      }
    } catch {
      payload = nil
      report(error)
    }
  }
}
