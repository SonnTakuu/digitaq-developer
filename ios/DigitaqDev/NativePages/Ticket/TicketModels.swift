// 工单窗口（T-431）的数据：GET /api/collab/tickets/:id（工单、卡、消息、留言行）＋ GET /api/collab（通道、主对话号、PM 名）。
// 字段照网页读到的同一份接口；只解本页用到的，缺字段都按没有处理（网页同样宽松）。
import Foundation

struct TicketBundle: Sendable {
    var detail: TicketDetail
    var boot: TicketBoot
}

struct TicketBoot: Decodable, Sendable {
    var homeConvUid: String?
    var pmName: String?
    var channels: [TChannel]?
    struct TChannel: Decodable, Sendable { var key: String; var name: String? }
}

struct TicketDetail: Decodable, Sendable {
    var ticket: TTicket
    var cards: [TCard]
    var messages: [TMessage]
    var lines: [TLine]

    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        ticket = try c.decode(TTicket.self, forKey: .ticket)
        cards = (try? c.decode([TCard].self, forKey: .cards)) ?? []
        messages = (try? c.decode([TMessage].self, forKey: .messages)) ?? []
        lines = (try? c.decode([TLine].self, forKey: .lines)) ?? []
    }
    enum K: String, CodingKey { case ticket, cards, messages, lines }
}

struct TTicket: Decodable, Sendable {
    var id: String
    var title: String
    var type: String?
    var state: String
    var column: String?
    var step: String?
    var steps: [TStep]
    var waitingOn: TWait?
    var blocked: Bool
    var understanding: String?
    var said: [String]
    var added: [String]
    var nextNote: String?
    var app: String?
    var screen: String?
    var lanes: [TLane]
    var reach: [String: TReach]
    var progressMax: Int?
    var createdAt: String?

    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        id = try c.decode(String.self, forKey: .id)
        title = (try? c.decode(String.self, forKey: .title)) ?? id
        type = try? c.decodeIfPresent(String.self, forKey: .type)
        state = (try? c.decode(String.self, forKey: .state)) ?? "run"
        column = try? c.decodeIfPresent(String.self, forKey: .column)
        step = try? c.decodeIfPresent(String.self, forKey: .step)
        steps = (try? c.decode([TStep].self, forKey: .steps)) ?? []
        waitingOn = try? c.decodeIfPresent(TWait.self, forKey: .waitingOn)
        blocked = (try? c.decode(Bool.self, forKey: .blocked)) ?? false
        understanding = try? c.decodeIfPresent(String.self, forKey: .understanding)
        said = (try? c.decode([String].self, forKey: .said)) ?? []
        added = (try? c.decode([String].self, forKey: .added)) ?? []
        nextNote = try? c.decodeIfPresent(String.self, forKey: .nextNote)
        app = try? c.decodeIfPresent(String.self, forKey: .app)
        screen = try? c.decodeIfPresent(String.self, forKey: .screen)
        lanes = (try? c.decode([TLane].self, forKey: .lanes)) ?? []
        reach = (try? c.decode([String: TReach].self, forKey: .reach)) ?? [:]
        progressMax = try? c.decodeIfPresent(Int.self, forKey: .progressMax)
        createdAt = try? c.decodeIfPresent(String.self, forKey: .createdAt)
    }
    enum K: String, CodingKey { case id, title, type, state, column, step, steps, waitingOn, blocked, understanding, said, added, nextNote, app, screen, lanes, reach, progressMax, createdAt }

    /// 网页的分组：待处理 wait／进行中 run／排队中 queue／已结单 done／已撤下 dropped。
    var group: String { state == "done" ? "done" : state == "dropped" ? "dropped" : (column == "wait" ? "wait" : state) }
    var place: String { [app, screen].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · ") }
}

struct TStep: Decodable, Sendable, Identifiable {
    var key: String
    var name: String?
    var owners: [String]?
    var state: String
    var summary: String?
    var id: String { key }
}

struct TWait: Decodable, Sendable { var who: String?; var note: String?; var since: String? }
struct TReach: Decodable, Sendable { var state: String?; var version: String? }

struct TLane: Decodable, Sendable, Identifiable {
    var title: String
    var assignee: String?
    var state: String
    var model: String?
    var note: String?
    var changedAt: String?
    var startedAt: String?
    var heartbeatAt: String?
    var queueAhead: Int?
    var pause: String?
    var phase: String?
    var activity: [TActivity]?
    var id: String { title + (startedAt ?? "") }
}

struct TActivity: Decodable, Sendable, Identifiable {
    var at: String?
    var kind: String?
    var who: String?
    var text: String?
    var id: String { (at ?? "") + (text ?? "") }
}

struct TMessage: Decodable, Sendable, Identifiable {
    var id: String
    var kind: String?
    var text: String
    var at: String?
    var unread: Bool?
}

struct TLine: Decodable, Sendable, Identifiable {
    var msgUid: String
    var who: String
    var text: String?
    var at: String?
    var recalledAt: String?
    var id: String { msgUid }
}

struct TCard: Decodable, Sendable, Identifiable {
    var id: String
    var ticket: String
    var kind: String
    var state: String
    var rev: Int
    var issuedAt: String?
    var todo: String
    var ifNot: String?
    var see: TSee?
    var tryIt: TTry?
    var reply: TReply?
    var more: [[String]]
    var answer: TAnswer?
    var hold: THold?
    var notVerified: String?

    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        id = try c.decode(String.self, forKey: .id)
        ticket = (try? c.decode(String.self, forKey: .ticket)) ?? ""
        kind = (try? c.decode(String.self, forKey: .kind)) ?? ""
        state = (try? c.decode(String.self, forKey: .state)) ?? ""
        rev = (try? c.decode(Int.self, forKey: .rev)) ?? 0
        issuedAt = try? c.decodeIfPresent(String.self, forKey: .issuedAt)
        todo = (try? c.decode(String.self, forKey: .todo)) ?? ""
        ifNot = try? c.decodeIfPresent(String.self, forKey: .ifNot)
        see = try? c.decodeIfPresent(TSee.self, forKey: .see)
        tryIt = try? c.decodeIfPresent(TTry.self, forKey: .tryIt)
        reply = try? c.decodeIfPresent(TReply.self, forKey: .reply)
        more = (try? c.decode([[String]].self, forKey: .more)) ?? []
        answer = try? c.decodeIfPresent(TAnswer.self, forKey: .answer)
        hold = try? c.decodeIfPresent(THold.self, forKey: .hold)
        notVerified = try? c.decodeIfPresent(String.self, forKey: .notVerified)
    }
    enum K: String, CodingKey { case id, ticket, kind, state, rev, issuedAt, todo, ifNot, see, tryIt = "try", reply, more, answer, hold, notVerified }

    var pending: Bool { state == "pending" }
}

struct THold: Decodable, Sendable {
    var text: String?
    var decision: String?
    var picks: [String: Bool]?
    var choice: String?
}

struct TSee: Decodable, Sendable {
    var text: String?
    var path: [String]?
    var report: String?
    var images: [TImage]?
}
struct TImage: Decodable, Sendable, Identifiable { var fileId: String; var caption: String?; var id: String { fileId } }
struct TTry: Decodable, Sendable { var steps: [TTryStep]?; var none: String? }
struct TTryStep: Decodable, Sendable { var `do`: String; var expect: String? }

struct TReply: Decodable, Sendable {
    var mode: String
    var items: [TItem]?
    var options: [TOption]?
    struct TItem: Decodable, Sendable, Identifiable { var key: String; var q: String; var rec: Bool?; var id: String { key } }
    struct TOption: Decodable, Sendable, Identifiable { var key: String; var title: String; var sub: String?; var rec: Bool?; var id: String { key } }
}

struct TAnswer: Decodable, Sendable {
    var ok: Bool?
    var text: String?
    var at: String?
    var choice: String?
}
