import AVFAudio
import Foundation

/// Recorder segments all use the same mono AAC format. Join decoded frames, not container bytes.
enum ChatVoiceJoin {
    @concurrent static func append(_ first: URL, _ second: URL, to output: URL) async throws {
        let inputs = try [first, second].map { try AVAudioFile(forReading: $0) }
        let format = inputs[0].processingFormat
        guard inputs.allSatisfy({ $0.processingFormat == format }),
              let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 8192) else { throw CocoaError(.fileReadCorruptFile) }
        let dest = try AVAudioFile(forWriting: output, settings: inputs[0].fileFormat.settings)
        for input in inputs {
            while input.framePosition < input.length {
                try Task.checkCancellation()
                try input.read(into: buffer)
                guard buffer.frameLength > 0 else { break }
                try dest.write(from: buffer)
            }
        }
    }
}
