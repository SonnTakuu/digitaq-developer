import Foundation

/// Privacy-safe subset: never persist titles, identifiers, conversations or alert descriptions.
struct WatchSnapshot: Codable {
    let waiting: Int
    let progress: Int?
    let open: Int
    let alert: String?
    let updated: Date

    init(waiting: Int, progress: Int?, open: Int, alert: String?, updated: Date) {
        self.waiting = waiting; self.progress = progress; self.open = open; self.alert = alert; self.updated = updated
    }

    init(board: Data) throws {
        struct Board: Decodable {
            struct Counts: Decodable { let cards: Int }
            struct Ticket: Decodable {
                struct Lane: Decodable { let state: String }
                let state: String; let progressMax: Int?; let lanes: [Lane]
            }
            struct Pulse: Decodable {
                struct Alert: Decodable { let kind: String }
                let alerts: [Alert]?
            }
            let generatedAt: String; let counts: Counts; let tickets: [Ticket]; let pulse: Pulse?
        }
        let b = try JSONDecoder().decode(Board.self, from: board)
        let date = try Date(b.generatedAt, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true))
        let active = b.tickets.filter { !["done", "dropped"].contains($0.state) }
        // Match board rvPct: weight each ticket's displayed percentage by non-dropped lanes.
        var weight = 0, sum = 0, complete = true
        for t in active {
            guard let p = t.progressMax, (0...100).contains(p) else { complete = false; continue }
            let w = max(1, t.lanes.filter { $0.state != "dropped" }.count)
            weight += w; sum += w * p
        }
        let kind = b.pulse?.alerts?.first?.kind
        let percent = weight == 0 ? 0 : Int((Double(sum) / Double(weight)).rounded())
        self.init(waiting: b.counts.cards, progress: complete ? percent : nil, open: active.count,
                  alert: kind.map { ["gateway", "board", "blocked", "late"].contains($0) ? $0 : "other" }, updated: date)
    }
}
