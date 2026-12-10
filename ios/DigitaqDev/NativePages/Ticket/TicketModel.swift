// 工单窗口的读取与写入（T-431）。读：/api/collab/tickets/:id ＋ /api/collab；写：卡的回复、给 PM 留言（同网页的两条路）。
import DigitaqNativeKit
import Foundation
import Observation

@MainActor @Observable
final class TicketModel {
    enum Phase { case loading, loaded(TicketBundle), failed(String) }

    let ticketId: String
    let api: PageAPI
    private(set) var phase: Phase = .loading
    var sending = false
    var toast: String?

    init(ticketId: String, api: PageAPI) { self.ticketId = ticketId; self.api = api }

    var bundle: TicketBundle? { if case .loaded(let b) = phase { b } else { nil } }

    func load() async {
        do {
            async let detail: TicketDetail = api.get("/api/collab/tickets/\(ticketId)")
            async let boot: TicketBoot = api.get("/api/collab")
            phase = .loaded(TicketBundle(detail: try await detail, boot: (try? await boot) ?? TicketBoot()))
        } catch let e as PageAPIError {
            phase = .failed(e.status == 404 ? "这一项已经不在了。" : (e.message.isEmpty ? e.code : e.message))
        } catch {
            if !(error is CancellationError) { phase = .failed(error.localizedDescription) }
        }
    }

    /// 回复这张卡。ok＝通过／批准／已完成／结单（choice 带 choice，yesno 带 picks）；!ok＝要修改，text 必填。成功返回 true（网页上 ok 成功后关窗）。
    func reply(card: TCard, ok: Bool, text: String? = nil, choice: String? = nil, picks: [String: Bool]? = nil) async -> Bool {
        sending = true; defer { sending = false }
        var body: [String: Any] = ["ok": ok, "rev": card.rev, "clientId": "ios-" + UUID().uuidString.lowercased()]
        if let text, !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { body["text"] = text }
        if let choice { body["choice"] = choice }
        if let picks { body["picks"] = picks }
        do {
            try await api.perform("POST", "/api/collab/cards/\(card.id)/reply", json: body)
            await load()
            return true
        } catch let e as PageAPIError {
            toast = e.status == 409 ? "这张卡刚被改过或已回复，已刷新。" : (e.message.isEmpty ? e.code : e.message)
            await load()
            return false
        } catch { toast = error.localizedDescription; return false }
    }

    /// 就这张工单给 PM 留言：发到主对话，带工单引用（网页的 imsend 同一条）。
    func say(_ text: String) async -> Bool {
        guard let home = bundle?.boot.homeConvUid else { toast = "没读到主对话"; return false }
        sending = true; defer { sending = false }
        let body: [String: Any] = ["clientId": "ios-" + UUID().uuidString.lowercased(), "kind": "text", "text": text,
                                   "collabRef": ["kind": "ticket", "id": ticketId]]
        do {
            try await api.perform("POST", "/api/chat/conversations/\(home)/messages", json: body)
            toast = "已发给 PM，会记到这张工单上"
            await load()
            return true
        } catch let e as PageAPIError {
            toast = e.message.isEmpty ? e.code : e.message
            return false
        } catch { toast = error.localizedDescription; return false }
    }
}
