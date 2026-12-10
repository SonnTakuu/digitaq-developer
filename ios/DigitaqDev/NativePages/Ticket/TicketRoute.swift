// 工单窗口接管的网页地址：任何站内路径，查询串里有 ticket=T-nnn（点推送 ?collab=card&ticket=…&card=… 也在内），且没有 nativeOff=1。
import Foundation

enum TicketRoute {
    static func params(_ path: String) -> [String: String]? {
        guard let q = URLComponents(string: path)?.queryItems else { return nil }
        guard q.first(where: { $0.name == "nativeOff" })?.value != "1",
              let id = q.first(where: { $0.name == "ticket" })?.value,
              id.range(of: #"^T-\d{3,}$"#, options: .regularExpression) != nil else { return nil }
        return ["ticket": id]
    }
}
