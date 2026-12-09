import SwiftUI
import PhotosUI
import UniformTypeIdentifiers

/// Only send after the owner presses Send; picking a file never answers a card.
struct ChatMediaDraft: View {
    struct Part: Identifiable { let id = UUID(); let data: Data; let type: UTType; var uploaded: String? }
    let source: WatchBoard.Source
    @Binding var caption: String
    let didSend: () async -> Void
    @State private var selection: PhotosPickerItem?
    @State private var parts: [Part] = []
    @State private var busy = false
    @State private var client = WatchBoard.clientId()
    @State private var error: String?
    var body: some View {
        VStack {
            PhotosPicker(selection: $selection, matching: .images, preferredItemEncoding: .current) { Label(Words.t("添加照片", "写真を追加", "Add photo"), systemImage: "photo.on.rectangle") }
                .disabled(parts.count >= 4)
                .onChange(of: selection) { _, item in guard let item else { return }; Task { await handle {
                    defer { selection = nil }
                    guard let type = item.supportedContentTypes.first(where: { $0.conforms(to: .image) || $0.conforms(to: .movie) }), let bytes = try await item.loadTransferable(type: Data.self), !bytes.isEmpty, bytes.count + parts.reduce(0, { $0 + $1.data.count }) <= 16 << 20 else { throw URLError(.dataLengthExceedsMaximum) }
                    parts.append(Part(data: bytes, type: type)); client = WatchBoard.clientId()
                } } }
            ForEach(Array(parts.enumerated()), id: \.element.id) { index, part in
                if part.type.conforms(to: .image), let image = ChatBytes.image(part.data, pixels: 140) { Image(decorative: image, scale: 1).resizable().scaledToFit().frame(maxHeight: 60) }
                Button(Words.t("移除附件", "添付を削除", "Remove attachment") + " \(index+1)") { parts.remove(at: index); client = WatchBoard.clientId() }
            }
            if !parts.isEmpty { Button(Words.t("发送附件和说明", "添付と説明を送信", "Send attachments and caption")) { Task { await handle { try await send() } } } }
            if let error { Text(error).font(.footnote) }
            if busy { ProgressView() }
        }.disabled(busy).onChange(of: caption) { _, _ in client = WatchBoard.clientId() }
    }
    private func handle(_ op: () async throws -> Void) async {
        guard !busy else { return }; busy = true; error = nil; defer { busy = false }
        do { try await op() } catch { self.error = Words.t("未确认发送。可重试；仅在手机上的原件请在 iPhone 继续。", "送信は未確認です。再試行、または iPhone で続けてください。", "Delivery not confirmed. Retry or continue on iPhone for phone-only originals.") }
    }
    private func send() async throws {
        let text = caption, key = client, path = "/api/chat/conversations/\(source.conv)"
        for i in parts.indices where parts[i].uploaded == nil {
            let p = parts[i], boundary = UUID().uuidString, image = p.type.conforms(to: .image)
            var body = Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"kind\"\r\n\r\n\(image ? "image" : "file")\r\n--\(boundary)\r\nContent-Disposition: form-data; name=\"file\"; filename=\"watch-\(i+1).\(p.type.preferredFilenameExtension ?? "bin")\"\r\nContent-Type: \(p.type.preferredMIMEType ?? "application/octet-stream")\r\n\r\n".utf8)
            body.append(p.data); body.append(Data("\r\n--\(boundary)--\r\n".utf8))
            let bytes = try await WatchBoard.request("POST", path + "/files", data: body, type: "multipart/form-data; boundary=\(boundary)", login: WatchBoard.savedLogin()).get()
            struct Upload: Decodable { struct File: Decodable { let id: String }; let file: File }; parts[i].uploaded = try JSONDecoder().decode(Upload.self, from: bytes).file.id
        }
        let files = parts.compactMap(\.uploaded); guard !files.isEmpty, files.count == parts.count else { throw URLError(.badServerResponse) }
        _ = try await ChatBytes.request(path + "/messages", method: "POST", body: ["clientId":key,"kind":"text","text":text,"fileIds":files,"replyTo":source.id]); parts = []; if caption == text { caption = "" }; client = WatchBoard.clientId(); await didSend()
    }
}
