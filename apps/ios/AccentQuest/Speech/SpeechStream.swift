import AccentQuestAPI
import Foundation

/// One recorded attempt on the backend's live speech scoring (docs/SPEECH_STREAM.md):
/// `start` with the session token and the task, the audio while the learner speaks, `stop`;
/// the server answers ready, interim text, processing, then one result or error.
final class SpeechStream: @unchecked Sendable {
    enum Event {
        case ready
        case interim(String)
        /// The server stopped listening (end of a sentence, or Stop): stop the microphone.
        case processing
        case accent(S.SpeechScore, transcript: String)
        case speaking(S.SpokenAnswer)
        case failed(code: String, message: String)
    }

    private let socket: URLSessionWebSocketTask
    private let onEvent: (Event) -> Void
    private let lock = NSLock()
    private var done = false

    init(url: URL, token: String, task: S.SpeechTask, onEvent: @escaping (Event) -> Void) throws {
        socket = URLSession.shared.webSocketTask(with: url)
        self.onEvent = onEvent
        socket.resume()
        let start = try JSONEncoder().encode(Start(token: token, task: task))
        socket.send(.string(String(decoding: start, as: UTF8.self))) { _ in }
        receive()
    }

    func send(_ pcm: Data) {
        guard !isDone else { return }
        socket.send(.data(pcm)) { _ in }
    }

    /// The learner tapped Stop.
    func stop() {
        guard !isDone else { return }
        socket.send(.string(#"{"type":"stop"}"#)) { _ in }
    }

    func close() {
        lock.withLock { done = true }
        socket.cancel(with: .normalClosure, reason: nil)
    }

    private var isDone: Bool { lock.withLock { done } }

    private func receive() {
        socket.receive { [weak self] result in
            guard let self, !self.isDone else { return }
            switch result {
            case .success(.string(let text)):
                if let event = Self.decode(text) { self.emit(event) }
                self.receive()
            case .success:
                self.receive()
            case .failure:
                self.emit(.failed(code: "network", message: "Can't reach the speech service. Check your connection and try again."))
            }
        }
    }

    private func emit(_ event: Event) {
        let terminal: Bool
        switch event {
        case .accent, .speaking, .failed: terminal = true
        default: terminal = false
        }
        let skip: Bool = lock.withLock {
            if done { return true }
            if terminal { done = true }
            return false
        }
        if !skip { onEvent(event) }
    }

    private struct Start: Encodable {
        var type = "start"
        let token: String
        let task: S.SpeechTask
    }

    private struct Envelope: Decodable {
        let type: String
        let kind: String?
        let text: String?
        let error: String?
        let message: String?
    }

    private struct AccentResult: Decodable {
        let score: S.SpeechScore
        let transcript: String
    }

    private struct SpeakingResult: Decodable {
        let answer: S.SpokenAnswer
    }

    static func decode(_ text: String) -> Event? {
        let data = Data(text.utf8)
        let decoder = JSONDecoder()
        guard let envelope = try? decoder.decode(Envelope.self, from: data) else { return nil }
        switch envelope.type {
        case "ready": return .ready
        case "interim": return .interim(envelope.text ?? "")
        case "processing": return .processing
        case "result":
            if envelope.kind == "speaking", let r = try? decoder.decode(SpeakingResult.self, from: data) { return .speaking(r.answer) }
            if let r = try? decoder.decode(AccentResult.self, from: data) { return .accent(r.score, transcript: r.transcript) }
            return .failed(code: "other", message: "Couldn't read the score. Please try again.")
        case "error":
            return .failed(code: envelope.error ?? "other", message: envelope.message ?? "Something went wrong. Please try again.")
        default:
            return nil
        }
    }
}

extension S.SpeechTask {
    /// Words and sentences end by themselves when the learner stops talking; free speech ends on Stop.
    var isScripted: Bool {
        switch self {
        case .word, .phrase, .intonation: return true
        case .talk, .speaking: return false
        }
    }
}
