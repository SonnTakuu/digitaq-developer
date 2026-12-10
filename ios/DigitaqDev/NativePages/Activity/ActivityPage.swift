// 动态页与总结页的入口（T-431，开关 dq.native.page.activity）：页面菜单里的「动态」「进度简报」两页。
// 网页地址：/?cbpage=feed、/?cbpage=digest。单栏页（PageStack）；两页互相切换用页面级圆钮（Duo 竖轴里竖排）。
import DigitaqChatKit
import DigitaqNativeKit
import SwiftUI

struct ActivityPage: View {
    enum Sub { case feed, digest }
    let ctx: NativePageContext
    @State private var sub: Sub
    @State private var project = "all"

    init(ctx: NativePageContext) {
        self.ctx = ctx
        _sub = State(initialValue: ctx.params["page"] == "digest" ? .digest : .feed)
    }

    var body: some View {
        PageStack(title: sub == .feed ? "动态记录" : "进度简报", actions: [
            sub == .feed ? PageAction(id: "activity.digest", title: "进度简报", systemImage: "sparkles.rectangle.stack") { sub = .digest }
                         : PageAction(id: "activity.feed", title: "动态记录", systemImage: "list.bullet.rectangle") { sub = .feed },
        ]) {
            switch sub {
            case .feed: FeedLoader(ctx: ctx, project: $project)
            case .digest: DigestView(ctx: ctx)
            }
        }
    }
}

/// 动态页的读取：项目列表＋看板＋动态第一页；切项目重读。
private struct FeedLoader: View {
    let ctx: NativePageContext
    @Binding var project: String
    @State private var projects: [CollabProject] = []

    var body: some View {
        PageLoad({ [api = ctx.api, project] in
            async let boot: CollabBoot = api.get("/api/collab")
            async let board: Board = api.get("/api/collab/board", query: [.init(name: "project", value: "all")])
            var q = [URLQueryItem(name: "limit", value: "40")]
            if project != "all" { q.append(.init(name: "project", value: project)) }
            async let feed: FeedPage = api.get("/api/collab/feed", query: q)
            return try await (boot.projects ?? [], FeedData(board: board, feed: feed))
        }) { loaded, reload in
            FeedView(ctx: ctx, project: project, data: loaded.1, reload: reload)
                .toolbar {
                    let list = loaded.0.filter { $0.archived != true }
                    if list.count > 1 {
                        ToolbarItem(placement: .topBarTrailing) {
                            Menu {
                                Picker("按项目筛选", selection: $project) {
                                    Text("全部").tag("all")
                                    ForEach(list) { Text($0.name).tag($0.id) }
                                }
                            } label: { Label(list.first { $0.id == project }?.name ?? "全部", systemImage: "line.3.horizontal.decrease") }
                            .accessibilityIdentifier("activity.project")
                        }
                    }
                }
        }
        .id(project)
    }
}
