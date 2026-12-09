import SwiftUI

// In memory for the lifetime of the open conversation. Never sync chat text to disk or another device.
@MainActor @Observable final class WatchChatClipboard {
    private(set) var text: String?

    func copy(_ value: String) { text = value }

    func paste(into draft: inout String) {
        guard let text else { return }
        draft += (draft.isEmpty ? "" : "\n") + text
    }
}

struct WatchChatTextActions: View {
    let text: String
    let clipboard: WatchChatClipboard
    @State private var copied = false

    var body: some View {
        Button(Words.t("复制到对话剪贴板", "会話内にコピー", "Copy to chat clipboard")) {
            clipboard.copy(text)
            copied = true
        }
        if copied && clipboard.text == text {
            Text(Words.t("已复制，可在本对话中粘贴。", "コピーしました。この会話内で貼り付けられます。", "Copied. Paste within this chat.")).font(.footnote)
        }
        ShareLink(item: text) { Label(Words.t("分享文字", "テキストを共有", "Share text"), systemImage: "square.and.arrow.up") }
    }
}

struct WatchChatPasteButton: View {
    let clipboard: WatchChatClipboard
    @Binding var draft: String

    var body: some View {
        if clipboard.text != nil {
            Button(Words.t("从对话剪贴板粘贴", "会話から貼り付け", "Paste from chat clipboard")) { clipboard.paste(into: &draft) }
        }
    }
}
