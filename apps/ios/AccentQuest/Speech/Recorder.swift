import AccentQuestAPI
import AVFoundation
import Foundation

/// Records one attempt: microphone → speech stream → the finished score.
@MainActor
@Observable
final class Recorder {
    enum Status { case idle, starting, listening, processing }

    enum Outcome {
        case accent(S.SpeechScore, transcript: String, recording: URL?)
        case speaking(S.SpokenAnswer, recording: URL?)
        case failed(String)
    }

    private(set) var status: Status = .idle
    private(set) var level: Float = 0
    private(set) var interim = ""
    /// When the current recording started (for countdowns).
    private(set) var startedAt: Date?

    @ObservationIgnored private var stream: SpeechStream?
    @ObservationIgnored private var source: AudioSource?
    @ObservationIgnored private var recording: URL?
    @ObservationIgnored private var continuation: CheckedContinuation<Outcome, Never>?

    /// Record and score one attempt. Words and sentences stop by themselves; free speech
    /// stops on `stop()` (or after the longest answer the server accepts).
    func record(_ task: S.SpeechTask, backend: Backend) async -> Outcome {
        guard status == .idle else { return .failed("Already recording.") }
        status = .starting
        interim = ""
        level = 0
        guard await Self.microphoneAllowed() else {
            status = .idle
            return .failed("Microphone access is off. Turn it on in Settings → Accent Quest.")
        }
        let token: String
        do {
            guard let t = try await backend.token() else {
                status = .idle
                return .failed("Please sign in again.")
            }
            token = t
        } catch {
            status = .idle
            return .failed(errorMessage(error))
        }

        return await withCheckedContinuation { continuation in
            self.continuation = continuation
            do {
                let stream = try SpeechStream(url: AccentQuestAPI.speechStreamURL(baseURL: backend.baseURL), token: token, task: task) { [weak self] event in
                    Task { @MainActor in self?.handle(event) }
                }
                self.stream = stream
                let source = Self.makeSource()
                source.onChunk = { [weak stream] chunk in stream?.send(chunk) }
                source.onLevel = { [weak self] value in Task { @MainActor in self?.level = value } }
                let base = FileManager.default.temporaryDirectory.appendingPathComponent("attempt-\(UUID().uuidString)")
                recording = try source.start(recordingTo: base)
                self.source = source
                status = .listening
                startedAt = Date()
                let limit: Double = task.isScripted ? 14 : 88
                Task { @MainActor [weak self] in
                    try? await Task.sleep(for: .seconds(limit))
                    if self?.status == .listening { self?.stop() }
                }
            } catch {
                finish(.failed("Couldn't start the microphone."))
            }
        }
    }

    /// The learner tapped Stop.
    func stop() {
        guard status == .listening else { return }
        status = .processing
        stopSource()
        stream?.stop()
    }

    /// Leaving the screen: drop the attempt.
    func cancel() {
        if continuation != nil { finish(.failed("Recording stopped.")) }
    }

    private func handle(_ event: SpeechStream.Event) {
        switch event {
        case .ready:
            break
        case .interim(let text):
            interim = text
        case .processing:
            status = .processing
            stopSource()
        case .accent(let score, let transcript):
            finish(.accent(score, transcript: transcript, recording: recording))
        case .speaking(let answer):
            finish(.speaking(answer, recording: recording))
        case .failed(let code, let message):
            finish(.failed(code == "no-speech" ? "We didn't hear anything. Tap the mic and speak right away." : message))
        }
    }

    private func finish(_ outcome: Outcome) {
        stopSource()
        stream?.close()
        stream = nil
        status = .idle
        level = 0
        startedAt = nil
        continuation?.resume(returning: outcome)
        continuation = nil
    }

    private func stopSource() {
        source?.stop()
        source = nil
        level = 0
    }

    private static func makeSource() -> AudioSource {
        #if DEBUG
        if let file = AppConfig.micFile { return FileSource(file) }
        #endif
        return MicSource()
    }

    private static func microphoneAllowed() async -> Bool {
        #if DEBUG
        if AppConfig.micFile != nil { return true }
        #endif
        return await AVAudioApplication.requestRecordPermission()
    }
}
