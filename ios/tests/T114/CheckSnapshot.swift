import Foundation
@main enum CheckSnapshot {
    static func main() throws {
        let s = try WatchSnapshot(board: FileHandle.standardInput.readDataToEndOfFile())
        precondition(s.waiting == 2 && s.open == 2 && s.progress == 25)
        print("PASS backend → phone/watch timeline model: pending 2, open 2, weighted progress 25%")
    }
}
