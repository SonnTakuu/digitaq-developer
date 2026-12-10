// T-431 简报／运行状况／额度面板：读数的持有者。接口和网页同一份：
//   GET /api/collab/board?project=all（带 pulse）、GET /api/collab/ai-usage（只给 Owner，非 Owner 回 404／403＝不显示额度入口）、
//   GET /api/digest?range=、/api/digest/history/days、/api/digest/history?day=、POST /api/digest/seen、POST /api/collab/sv/<msg>/pick。
import DigitaqNativeKit
import Foundation
import Observation

@MainActor @Observable
final class PanelsStore {
    enum Phase { case loading, loaded, failed(String) }
    enum Range: String { case since, today, h24 = "24h" }

    private(set) var phase: Phase = .loading
    private(set) var board: PageJSON = .null
    private(set) var usage: [AIRow] = []
    private(set) var digest: Digest?
    private(set) var digestOff = false
    var range: Range = .since
    /// 按天回看：nil＝没进；days＝日期列表；day＝选了哪天；items＝那天的各份；viewing＝点开的一份
    struct History { var days: [String]?; var day: String?; var items: [Digest]?; var viewing: Digest? }
    var history: History?
    private(set) var answers: [String: String] = [:]   // 判断 msgUid → 选了哪项（本地先显示，回包再对）

    let api: PageAPI
    @ObservationIgnored private var seen = Set<String>()
    @ObservationIgnored private var digestReq = 0

    init(api: PageAPI) { self.api = api }

    var pulse: PulseData { PulseData(board: board) }
    var budget: Budget? { PulseSnap(board["pulse"])?.budget }
    /// 额度入口要不要显示：读到了账户行（网页 entry() 的 shown）
    var showsQuota: Bool { !usage.isEmpty }
    /// pct()：有预算用预算的剩余百分比，没有用各账户平均
    var quotaPct: Double? { budget?.remainingPct ?? Usage.avg(usage) }

    func load() async {
        do {
            async let b: PageJSON = api.get("/api/collab/board", query: [URLQueryItem(name: "project", value: "all")])
            async let u: PageJSON? = try? await api.get("/api/collab/ai-usage")
            board = try await b
            usage = (await u)?["rows"].array.map(AIRow.init) ?? []
            phase = .loaded
        } catch let e as PageAPIError {
            phase = .failed(e.message.isEmpty ? e.code : e.message)
        } catch {
            if !(error is CancellationError) { phase = .failed(error.localizedDescription) }
        }
        await loadDigest()
    }

    /// 只刷数据、不闪读取中
    func refresh() async { await load() }

    func loadDigest() async {
        digestReq += 1
        let n = digestReq, r = range.rawValue
        do {
            let j: PageJSON = try await api.get("/api/digest", query: [URLQueryItem(name: "range", value: r)])
            guard n == digestReq else { return }
            if let d = Digest(j) { digest = d; digestOff = false; seed(d) } else { digest = nil; digestOff = true }
        } catch {
            guard n == digestReq, !(error is CancellationError) else { return }
            digest = nil; digestOff = true
        }
    }

    func setRange(_ r: Range) async { range = range == r ? .since : r; await loadDigest() }

    // 按天回看
    func openHistory() async {
        history = History()
        let j: PageJSON? = try? await api.get("/api/digest/history/days")
        if history != nil { history?.days = j?["days"].array.compactMap { $0.string } ?? [] }
    }
    func openDay(_ day: String) async {
        history?.day = day; history?.items = nil
        let j: PageJSON? = try? await api.get("/api/digest/history", query: [URLQueryItem(name: "day", value: day)])
        if history?.day == day { history?.items = j?["items"].array.compactMap { Digest($0) } ?? [] }
    }
    func back() {
        if history?.viewing != nil { history?.viewing = nil }
        else if history?.day != nil { history?.day = nil; history?.items = nil }
        else { history = nil }
    }

    /// 看过了（简报卡展开、没进回看时，点一条或停 3 秒）
    func markSeen() async {
        guard let id = digest?.id, !seen.contains(id) else { return }
        seen.insert(id)
        do { try await api.perform("POST", "/api/digest/seen", json: ["id": id]) } catch { seen.remove(id) }
    }

    private func seed(_ d: Digest) { for j in d.judgments { if let a = j.answer { answers[j.msgUid] = a } } }

    /// 团队的判断：和主管对话里是同一批选项（POST /api/collab/sv/<msg>/pick）
    func pick(_ msgUid: String, _ key: String) async {
        answers[msgUid] = key
        do { try await api.perform("POST", "/api/collab/sv/\(msgUid.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? msgUid)/pick", json: ["optionKey": key]) }
        catch { answers[msgUid] = nil }
    }
}
