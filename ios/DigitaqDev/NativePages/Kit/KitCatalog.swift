// 素材库目录（网页同一份 /kit-catalog.json，素材库页读它）。分区、分组、匹配规则照网页 kitZone／kitMatch。
import Foundation

struct KitName: Decodable, Hashable {
    let zh: String, en: String, ja: String
    var local: String { KitWords.lang == "ja" ? ja : KitWords.lang == "en" ? en : zh }
}

struct KitEntry: Decodable, Identifiable, Hashable {
    let id: String
    let kind: String
    let name: KitName
    let aliases: [String]?
    let purpose: String
    let platforms: [String]
    let products: [String]
    let tier: String?
    let group: String?
    let composedOf: [String]?
    let usedIn: String?
    let usage: String?
    let editable: [String]?
    let fixed: [String]?

    /// 网页 kitZone：part 零件／assembly 成品／layout 版式／token 设计基础／mod 原生与技术模块。
    var zone: String {
        kind == "layout" ? "layout" : kind == "ui" ? (tier == "part" ? "part" : "assembly") : kind == "token" ? "token" : "mod"
    }
    /// 网页 kitMatch：编号、三种名称、用途、叫法里含搜索词。
    func matches(_ query: String) -> Bool {
        let q = query.trimmingCharacters(in: .whitespaces).lowercased()
        if q.isEmpty { return true }
        return ([id, name.zh, name.en, name.ja, purpose] + (aliases ?? [])).joined(separator: "\n").lowercased().contains(q)
    }
}

struct KitGroup: Decodable, Hashable, Identifiable {
    let id: String
    let name: KitName
}

struct KitCatalog: Decodable {
    let entries: [KitEntry]
    let groups: [String: [KitGroup]]
    var by: [String: KitEntry] { Dictionary(entries.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a }) }
}

/// 五个平行的区（网页 KITZ），顺序与叫法同网页。
enum KitZones {
    static let all: [(id: String, word: String)] = [("part", "tier.part"), ("assembly", "tier.assembly"), ("layout", "tier.pattern"), ("token", "cat.token"), ("mod", "cat.text")]
    /// 卡格里置顶的几张（网页 KITTOP）。
    static let top = ["token.shape", "token.glass", "ui.sheet", "ui.round-button", "ui.capsule", "ui.capsule-group", "ui.input-bar", "ui.chat-bubble", "ui.card"]
}
