import Foundation

struct ThreadInfo: Decodable {
    struct Envelope: Decodable { let conversation: ThreadInfo }
    struct Member: Decodable { let id: Int; let displayName: String? }
    struct Capability: Decodable { let send: Bool }
    struct Collaboration: Decodable { let home: Bool; let project: String? }
    let id: String, type: String, muted: Bool, markedUnread: Bool, lastSeq: Int, readSeq: Int, can: Capability
    let agentKind: String?, members: [Member]?, collab: Collaboration?
    var acceptsTicketRequest: Bool { agentKind == "project" && (collab?.home == true || collab?.project != nil) }
    static func fetch(_ id: String) async throws -> Self {
        guard ChatBytes.identifier(id) else { throw URLError(.badURL) }
        let data = try await ChatBytes.get("/api/chat/conversations/\(id)", limit: 1 << 20)
        let info = try JSONDecoder().decode(Envelope.self, from: data).conversation
        guard info.id == id else { throw URLError(.badServerResponse) }; return info
    }
}

extension ChatItem {
    func summary(_ info: ThreadInfo?) -> String {
        if basic.kind == "system" { return basic.text ?? systemText(info) }
        return invisible ? Words.t("隐形墨水", "見えないインク", "Invisible ink") : basic.content
    }
    private func systemText(_ info: ThreadInfo?) -> String {
        func name(_ id: Int?) -> String { info?.members?.first { $0.id == id }?.displayName ?? Words.t("某人", "メンバー", "Someone") }
        let actor = name(event?.actorId), users = (event?.userIds ?? []).map { name($0) }.joined(separator: ", ")
        var code = event?.code ?? ""
        if code == "group_renamed", event?.title?.isEmpty != false { code = "group_unnamed" }
        if code == "live_location_ended", let reason = event?.reason, ["timeout", "left", "removed", "disabled", "turned_off"].contains(reason) { code = reason }
        switch code {
        case "group_created": return Words.t("\(actor) 建了这个群", "\(actor)がグループを作成しました", "\(actor) created the group")
        case "group_renamed": return Words.t("\(actor) 把群名改成了「\(event?.title ?? "")」", "\(actor)がグループ名を「\(event?.title ?? "")」に変更しました", "\(actor) named the group “\(event?.title ?? "")”")
        case "group_unnamed": return Words.t("\(actor) 去掉了群名", "\(actor)がグループ名を削除しました", "\(actor) removed the group name")
        case "members_added": return Words.t("\(actor) 邀请了 \(users)", "\(actor)が\(users)を追加しました", "\(actor) added \(users)")
        case "member_left": return Words.t("\(actor) 退出了群聊", "\(actor)がグループを退出しました", "\(actor) left the group")
        case "member_removed": return Words.t("\(actor) 移出了 \(users)", "\(actor)が\(users)を削除しました", "\(actor) removed \(users)")
        case "assistant_no_response": return Words.t("PM暂时没有回应，稍后再试。", "PMから応答がありません。しばらくしてからもう一度お試しください。", "PM didn't respond. Try again later.")
        case "live_location_started": return Words.t("\(actor) 开始共享实时位置", "\(actor)さんがリアルタイムの位置情報の共有を開始しました", "\(actor) started sharing live location")
        case "live_location_ended": return Words.t("\(actor) 停止了共享实时位置", "\(actor)さんがリアルタイムの位置情報の共有を停止しました", "\(actor) stopped sharing live location")
        case "timeout": return Words.t("\(actor) 的实时位置共享已结束（长时间没有更新）", "\(actor)さんのリアルタイムの位置情報の共有が終了しました（更新がありません）", "\(actor)'s live location sharing ended (no updates)")
        case "left": return Words.t("\(actor) 停止了共享实时位置（退出了聊天）", "\(actor)さんがリアルタイムの位置情報の共有を停止しました（チャットを退出）", "\(actor) stopped sharing live location (left the chat)")
        case "removed": return Words.t("\(actor) 停止了共享实时位置（被移出了聊天）", "\(actor)さんがリアルタイムの位置情報の共有を停止しました（チャットから削除）", "\(actor) stopped sharing live location (removed from the chat)")
        case "disabled": return Words.t("\(actor) 停止了共享实时位置（账号已停用）", "\(actor)さんがリアルタイムの位置情報の共有を停止しました（アカウント停止）", "\(actor) stopped sharing live location (account disabled)")
        case "turned_off": return Words.t("管理员关闭了实时定位共享", "管理者がリアルタイムの位置情報の共有をオフにしました", "Live location sharing was turned off by the administrator")
        default: return Words.t("会话有更新", "会話が更新されました", "Conversation updated")
        }
    }
}
