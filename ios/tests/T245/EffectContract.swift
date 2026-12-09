import Foundation

@main struct EffectContract {
    static func main() throws {
        if CommandLine.arguments.count == 1 {
            let choices = ["text": WatchChatEffect.allCases.map(\.wire), "voice": WatchChatEffect.allCases.map(\.wire)]
            FileHandle.standardOutput.write(try JSONEncoder().encode(choices)); return
        }
        let data = FileHandle.standardInput.readDataToEndOfFile()
        let page = try JSONDecoder().decode(ChatPage.self, from: data)
        for item in page.items where item.basic.text != "original" {
            guard let effect = item.effect else { fatalError("lost original effect") }
            precondition(item.invisible == (effect == .invisible))
        }
        precondition(Set(page.items.filter { $0.basic.kind == "text" }.compactMap(\.effect)) == Set(WatchChatEffect.allCases))
        precondition(Set(page.items.filter { $0.basic.kind == "voice" }.compactMap(\.effect)) == Set(WatchChatEffect.allCases))
        print("PASS: watch decoded persisted text and audio effects")
    }
}
