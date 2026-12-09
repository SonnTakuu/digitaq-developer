import SwiftUI
import WatchKit

struct ChatHandoff: View {
    static let type = "life.digitaq.developer.chat.continue"
    let source: WatchBoard.Source
    var file: String? = nil
    var draft: String = ""
    @State private var active = false
    var body: some View {
        VStack(alignment: .leading) {
            Button { active = true } label: { Label(Words.t("在 iPhone 继续", "iPhoneで続ける", "Continue on iPhone"), systemImage: "iphone") }
            if active { Text(Words.t("在附近 iPhone 的 App 切换器中轻点接力。尚未发送。", "近くのiPhoneのAppスイッチャーでHandoffをタップしてください。未送信です。", "Tap Handoff in the nearby iPhone’s app switcher. Nothing was sent.")).font(.footnote) }
        }.userActivity(Self.type, isActive: active) { activity in
            activity.title = Words.t("继续对话", "会話を続ける", "Continue conversation")
            var info: [String: Any] = ["conv": source.conv, "message": source.id, "seq": source.seq, "origin": WatchBoard.savedLogin()?.origin ?? ""]
            if let file { info["file"] = file } else { info["draft"] = draft }
            activity.userInfo = info; activity.isEligibleForHandoff = true
            activity.isEligibleForSearch = false; activity.isEligibleForPublicIndexing = false
        }.onDisappear { active = false }
    }
}

struct ChatAttachmentLabel: View {
    let file: ChatItem.File
    @State private var image: CGImage?
    var body: some View {
        HStack {
            if let image { Image(decorative: image, scale: 1).resizable().scaledToFill().frame(width: 40, height: 40).clipped() }
            else { Image(systemName: file.image ? "photo" : file.mime.hasPrefix("video/") ? "film" : "doc") }
            VStack(alignment: .leading) { Text(file.filename).lineLimit(2); Text(ByteCountFormatter.string(fromByteCount: file.size, countStyle: .file)).font(.caption2) }
        }.task(id: file.id) {
            image = nil
            guard file.image, let path = file.path, let thumbnail = file.thumbnailUrl, thumbnail == path + "?thumbnail=true",
                  let bytes = try? await ChatBytes.get(thumbnail, limit: 1 << 20), !Task.isCancelled else { return }
            image = ChatBytes.image(bytes, pixels: 100)
        }
    }
}

struct ChatAttachmentView: View {
    let files: [ChatItem.File], source: WatchBoard.Source
    @State var index: Int
    var body: some View {
        ScrollView { VStack(alignment: .leading) {
            if files.count > 1 {
                HStack {
                    Button { index -= 1 } label: { Image(systemName: "chevron.left") }.disabled(index == 0).accessibilityLabel(Words.t("上一个", "前へ", "Previous"))
                    Text("\(index + 1)/\(files.count)").font(.caption).fixedSize()
                    Button { index += 1 } label: { Image(systemName: "chevron.right") }.disabled(index == files.count - 1).accessibilityLabel(Words.t("下一个", "次へ", "Next"))
                }
            }
            ChatOriginal(file: files[index], source: source).id(files[index].id)
        }.scenePadding(.horizontal) }.navigationTitle(Words.t("附件", "添付", "Attachment"))
    }
}

private struct ChatOriginal: View {
    enum Preview { case loading, image(CGImage), video(URL), text(String), unavailable }
    let file: ChatItem.File, source: WatchBoard.Source
    @State private var preview: Preview = .loading
    @State private var playing = false
    var body: some View {
        VStack(alignment: .leading) {
            Text(file.filename).font(.headline); Text(ByteCountFormatter.string(fromByteCount: file.size, countStyle: .file)).font(.caption2)
            switch preview {
            case .loading: ProgressView()
            case .image(let image): Image(image, scale: 1, label: Text(file.filename)).resizable().scaledToFit()
            case .video(let url):
                ChatMovie(url: url, playing: playing).frame(height: 108)
                Button(playing ? Words.t("暂停", "一時停止", "Pause") : Words.t("播放", "再生", "Play")) { playing.toggle() }
            case .text(let text): Text(verbatim: text).font(.footnote)
            case .unavailable: Text(Words.t("手表无法预览此原件。", "この原本はプレビューできません。", "This original cannot be previewed on the watch.")).font(.footnote)
            }
            ChatHandoff(source: source, file: file.id)
        }.task {
            do {
                if file.image {
                    let data = try await ChatBytes.original(file, limit: 8 << 20)
                    guard let image = ChatBytes.image(data, pixels: 720) else { throw URLError(.cannotDecodeContentData) }; preview = .image(image)
                } else if file.movie {
                    let bytes = try await ChatBytes.original(file, limit: 16 << 20)
                    let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString).appendingPathExtension(file.mime == "video/quicktime" ? "mov" : "mp4")
                    try bytes.write(to: url, options: [.atomic, .completeFileProtection]); preview = .video(url)
                } else if file.readable {
                    let data = try await ChatBytes.original(file, limit: 64 << 10)
                    guard let text = String(data: data, encoding: .utf8) else { throw URLError(.cannotDecodeContentData) }; preview = .text(text)
                } else { preview = .unavailable }
            } catch { if !Task.isCancelled { preview = .unavailable } }
        }.onDisappear { playing = false; if case .video(let url) = preview { try? FileManager.default.removeItem(at: url); preview = .loading } }
    }
}

private struct ChatMovie: WKInterfaceObjectRepresentable {
    let url: URL, playing: Bool
    func makeWKInterfaceObject(context: Context) -> WKInterfaceInlineMovie {
        let view = WKInterfaceInlineMovie(); view.setAutoplays(false); view.setMovieURL(url); return view
    }
    func updateWKInterfaceObject(_ view: WKInterfaceInlineMovie, context: Context) { if playing { view.play() } else { view.pause() } }
}
