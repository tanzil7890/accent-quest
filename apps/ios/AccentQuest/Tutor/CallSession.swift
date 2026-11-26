import AccentQuestAPI
import AVFoundation
import Foundation

/// One call with the tutor (docs/TUTOR_CALL.md): a WebSocket for the whole call, the
/// microphone streaming the whole time, the tutor's voice playing as it arrives, and the
/// conversation with feedback on each answer.
///
/// Besides talking, the learner can: ask for ideas (Help), hear the tutor's last line again
/// (Repeat), ask for it in simpler words, practise a better version of an answer (Try it),
/// practise a sound (accent coaching), and change the call settings mid-call.
@MainActor
@Observable
final class CallSession {
    enum Phase: Equatable {
        case connecting
        case live
        case ending
        /// The call is over; `report`: a report is being written.
        case ended(callId: String, report: Bool)
        /// `callId`: the call was saved before it went wrong (its report can be opened).
        case failed(String, callId: String?)
    }

    struct Bubble: Identifiable {
        enum Who { case tutor, you }
        let id: String
        let who: Who
        var text: String
        var done: Bool
        var interrupted = false
        /// Tutor lines: shown once their voice starts (a reply dropped before that never appears).
        var heard = false
        var feedback: S.TurnFeedback?
        /// The learner's last "Try it" on this answer.
        var practice: S.PracticeResult?
        /// The last sound drill that came from this answer (accent coaching).
        var drill: S.PracticeResult?
        /// Tutor lines: the line id; answers: the answer number.
        let key: Int
    }

    /// Practising: say `target` (a better version of an answer, or with `sound`, a sound drill's
    /// words); `heard` is the live caption.
    struct Practice: Equatable {
        let turn: Int
        let target: String
        var sound: S.DrillPlan?
        var heard = ""
    }

    private(set) var phase: Phase = .connecting
    private(set) var bubbles: [Bubble] = []
    private(set) var hints: [String] = []
    private(set) var hintsLoading = false
    private(set) var tutorSpeaking = false
    private(set) var thinking = false
    private(set) var level: Float = 0
    private(set) var elapsed: Double = 0
    private(set) var maxSeconds: Double = 600
    private(set) var tutorName = "Pip"
    private(set) var focus = ""
    private(set) var tip = ""
    private(set) var callId: String?
    /// Can the learner talk over the tutor (echo cancellation works)?
    private(set) var duplex = true
    /// Practising now, and how the last attempt went (shown for a few seconds).
    private(set) var practice: Practice?
    private(set) var lastPractice: S.PracticeResult?
    /// Call settings (the learner's saved ones, changeable mid-call).
    private(set) var corrections: S.TutorSettings.correctionsPayload = .gentle
    private(set) var pace: S.TutorSettings.pacePayload = .normal
    /// Accent coaching: on or off, and today's sounds with how they're going in this call.
    private(set) var accent = false
    private(set) var coach: S.CoachView?
    var liveFeedback = true
    var muted = false {
        didSet { audio.muted = muted }
    }

    @ObservationIgnored private let audio = CallAudio()
    @ObservationIgnored private var socket: URLSessionWebSocketTask?
    @ObservationIgnored private var started: Date?
    @ObservationIgnored private var ticker: Task<Void, Never>?
    @ObservationIgnored private var lastHeard = Date()
    @ObservationIgnored private var playing: Int?
    @ObservationIgnored private var hintAsked: Set<Int> = []
    @ObservationIgnored private var closed = false
    /// The voice of recent tutor lines, to play again (Repeat).
    @ObservationIgnored private var voiceOf: [Int: Data] = [:]
    @ObservationIgnored private var replayId = 0

    var secondsLeft: Double { max(0, maxSeconds - elapsed) }

    /// What the screen shows: the learner's answers, and tutor lines once they're heard.
    var shown: [Bubble] { bubbles.filter { $0.who == .you || $0.heard } }

    /// Is there a tutor line to hear again?
    var canRepeat: Bool { bubbles.contains { $0.who == .tutor && $0.heard && voiceOf[$0.key] != nil } }

    /// Connect and start the call, with the learner's saved settings.
    func start(topic: String, details: String?, settings: S.TutorSettings?, backend: Backend) async {
        if let settings {
            corrections = settings.corrections
            pace = settings.pace
            liveFeedback = settings.liveFeedback
            accent = settings.accent
        }
        guard await microphoneAllowed() else {
            phase = .failed("Microphone access is off. Turn it on in Settings → Accent Quest.", callId: nil)
            return
        }
        let token: String
        do {
            guard let t = try await backend.token() else {
                phase = .failed("Please sign in again.", callId: nil)
                return
            }
            token = t
        } catch {
            phase = .failed(errorMessage(error), callId: nil)
            return
        }
        let socket = URLSession.shared.webSocketTask(with: AccentQuestAPI.tutorCallURL(baseURL: backend.baseURL))
        socket.maximumMessageSize = 4 * 1024 * 1024
        self.socket = socket
        socket.resume()
        let start = Start(token: token, topic: topic, details: details?.isEmpty == false ? details : nil)
        if let data = try? JSONEncoder().encode(start) { socket.send(.string(String(decoding: data, as: UTF8.self))) { _ in } }
        receive()

        audio.onMic = { [weak socket] pcm in socket?.send(.data(pcm)) { _ in } }
        audio.onLevel = { [weak self] value in Task { @MainActor in self?.level = value } }
        audio.onLineFinished = { [weak self] id in Task { @MainActor in self?.lineFinished(id) } }
        do {
            #if DEBUG
            try audio.start(files: AppConfig.callFiles)
            #else
            try audio.start()
            #endif
            duplex = audio.duplex
        } catch {
            phase = .failed("Couldn't start the microphone.", callId: nil)
            close()
        }
    }

    // MARK: the learner's controls

    /// Ideas for what to say.
    func askHint() {
        guard phase == .live else { return }
        // Asked for this line already: no automatic ideas for it later.
        if let line = playing { hintAsked.insert(line) }
        hintsLoading = true
        send(["type": "hint"])
    }

    /// Cut the tutor off (tap), like talking over them.
    func interrupt() {
        guard phase == .live, tutorSpeaking || thinking else { return }
        if let playing { audio.stop(line: playing) }
        tutorSpeaking = false
        send(["type": "interrupt"])
    }

    /// Hear the tutor's last line again (played on the phone; the tutor doesn't know).
    func repeatLast() {
        guard phase == .live, !tutorSpeaking,
              let line = bubbles.last(where: { $0.who == .tutor && $0.heard && voiceOf[$0.key] != nil }),
              let pcm = voiceOf[line.key] else { return }
        replayId -= 1
        tutorSpeaking = true
        audio.play(line: replayId, pcm: pcm)
        audio.audioComplete(line: replayId)
    }

    /// "I didn't get that": the tutor says its last line again, more simply.
    func simpler() {
        guard phase == .live, practice == nil else { return }
        if let playing, tutorSpeaking { audio.stop(line: playing) }
        send(["type": "simpler"])
    }

    /// Practise saying answer `turn` better.
    func tryAgain(_ turn: Int) {
        guard phase == .live, practice == nil,
              let f = bubbles.last(where: { $0.who == .you && $0.key == turn })?.feedback,
              f.better != nil || !f.fixes.isEmpty else { return }
        if let playing, tutorSpeaking { audio.stop(line: playing) }
        tutorSpeaking = false
        hints = []
        lastPractice = nil
        send(["type": "retry", "turn": turn])
    }

    func stopPractice() {
        guard practice != nil else { return }
        send(["type": "retry-cancel"])
    }

    /// Practise a sound now (accent coaching): `word` is the word that slipped, if any.
    func drill(_ target: String, word: String? = nil) {
        guard phase == .live, practice == nil else { return }
        if let playing, tutorSpeaking { audio.stop(line: playing) }
        tutorSpeaking = false
        hints = []
        lastPractice = nil
        send(["type": "drill", "target": target, "word": word ?? NSNull()])
    }

    /// How the tutor corrects, how fast it talks, and accent coaching, from the next line on (also saved).
    func setPrefs(corrections: S.TutorSettings.correctionsPayload? = nil, pace: S.TutorSettings.pacePayload? = nil, accent: Bool? = nil) {
        var msg: [String: Any] = ["type": "prefs"]
        if let accent {
            self.accent = accent
            msg["accent"] = accent
        }
        if let corrections {
            self.corrections = corrections
            msg["corrections"] = corrections.rawValue
        }
        if let pace {
            self.pace = pace
            msg["pace"] = pace.rawValue
        }
        send(msg)
    }

    /// Hang up.
    func end() {
        guard phase == .live || phase == .connecting else {
            if case .failed = phase { close() }
            return
        }
        if phase == .connecting {
            close()
            phase = .failed("Call cancelled.", callId: nil)
            return
        }
        phase = .ending
        audio.shutdown()
        send(["type": "end"])
        // The server answers `ended` and closes; don't wait forever if it can't.
        Task { [weak self] in
            try? await Task.sleep(for: .seconds(15))
            guard let self, self.phase == .ending else { return }
            self.phase = .failed("The call ended, but the server didn't confirm it.", callId: self.callId)
            self.close()
        }
    }

    /// Leaving the screen.
    func close() {
        guard !closed else { return }
        closed = true
        ticker?.cancel()
        audio.shutdown()
        socket?.cancel(with: .normalClosure, reason: nil)
        socket = nil
    }

    // MARK: from the server

    private func receive() {
        socket?.receive { [weak self] result in
            Task { @MainActor in
                guard let self, !self.closed else { return }
                switch result {
                case .success(.string(let text)):
                    if let msg = try? JSONDecoder().decode(S.TutorServerMessage.self, from: Data(text.utf8)) { self.handle(msg) }
                    self.receive()
                case .success(.data(let data)):
                    self.voice(data)
                    self.receive()
                case .success:
                    self.receive()
                case .failure:
                    if case .ended = self.phase { return }
                    if self.phase == .ending || self.phase == .connecting || self.phase == .live {
                        // The server saves what was said when the line drops: the report can still be opened.
                        self.phase = .failed("The call dropped. Check your connection and try again.", callId: self.started == nil ? nil : self.callId)
                    }
                    self.close()
                }
            }
        }
    }

    private func handle(_ msg: S.TutorServerMessage) {
        switch msg {
        case .ready(let m):
            phase = .live
            callId = m.callId
            maxSeconds = m.maxSeconds
            tutorName = m.tutor
            focus = m.focus
            tip = m.tip
            started = Date()
            lastHeard = Date()
            ticker = Task { [weak self] in
                while !Task.isCancelled {
                    try? await Task.sleep(for: .seconds(1))
                    self?.tick()
                }
            }
        case .tutor(let m):
            let id = Int(m.id)
            thinking = false
            upsert(.tutor, key: id) { b in
                b.text = m.text
                b.done = m.done
            }
            hints = []
        case .spoken(let m):
            markHeard(Int(m.id))
            audio.audioComplete(line: Int(m.id))
        case .stop_hyphen_audio(let m):
            let id = Int(m.id)
            audio.stop(line: id)
            if playing == id { tutorSpeaking = false }
            if let i = bubbles.firstIndex(where: { $0.who == .tutor && $0.key == id }) {
                if !bubbles[i].done && playing != id { bubbles.remove(at: i) } else { bubbles[i].interrupted = true }
            }
        case .you(let m):
            lastHeard = Date()
            hints = []
            // While practising, what they say is the attempt, not a new answer.
            if practice != nil {
                practice?.heard = m.text
                return
            }
            upsert(.you, key: Int(m.turn)) { b in
                b.text = m.text
                b.done = m.done
            }
        case .thinking:
            thinking = true
        case .feedback(let m):
            upsert(.you, key: Int(m.feedback.turn)) { b in
                b.feedback = m.feedback
                b.text = m.feedback.said
                b.done = true
            }
        case .hints(let m):
            hints = m.hints
            hintsLoading = false
        case .practice(let m):
            practice = Practice(turn: Int(m.turn), target: m.target, sound: m.sound)
            lastHeard = Date()
        case .practiced(let m):
            practice = nil
            guard let result = m.result else { return }
            lastPractice = result
            if let i = bubbles.lastIndex(where: { $0.who == .you && $0.key == Int(m.turn) }) {
                if result.sound != nil { bubbles[i].drill = result } else { bubbles[i].practice = result }
            }
            Task { [weak self] in
                try? await Task.sleep(for: .seconds(6))
                if self?.lastPractice == result { self?.lastPractice = nil }
            }
        case .coach(let m):
            coach = m.coach
            accent = m.coach.on
        case .ended(let m):
            audio.shutdown()
            phase = .ended(callId: m.callId, report: m.report)
            close()
        case .error(let m):
            phase = .failed(m.message, callId: nil)
            close()
        }
    }

    /// The tutor's voice: a 4-byte line id, then 24 kHz PCM.
    private func voice(_ data: Data) {
        guard data.count > 4 else { return }
        let id = Int(data.prefix(4).withUnsafeBytes { $0.loadUnaligned(as: UInt32.self).littleEndian })
        let pcm = Data(data.dropFirst(4))
        playing = id
        tutorSpeaking = true
        thinking = false
        markHeard(id)
        voiceOf[id, default: Data()].append(pcm)
        // Keep the last few lines only.
        if voiceOf.count > 4, let oldest = voiceOf.keys.min() { voiceOf[oldest] = nil }
        audio.play(line: id, pcm: pcm)
    }

    private func markHeard(_ id: Int) {
        if let i = bubbles.lastIndex(where: { $0.who == .tutor && $0.key == id }), !bubbles[i].heard { bubbles[i].heard = true }
    }

    private func lineFinished(_ id: Int) {
        // Replays (negative ids) are the phone's own business.
        if id >= 0 { send(["type": "played", "id": id]) }
        if playing == id || id < 0 {
            tutorSpeaking = false
            lastHeard = Date()
        }
    }

    private func tick() {
        guard phase == .live, let started else { return }
        elapsed = Date().timeIntervalSince(started)
        // Stuck for words after the tutor finished: offer ideas once per line.
        if practice == nil, !tutorSpeaking, !thinking, let line = playing, !hintAsked.contains(line), Date().timeIntervalSince(lastHeard) > 8, hints.isEmpty {
            hintAsked.insert(line)
            askHint()
        }
    }

    private func upsert(_ who: Bubble.Who, key: Int, _ change: (inout Bubble) -> Void) {
        if let i = bubbles.lastIndex(where: { $0.who == who && $0.key == key }) {
            change(&bubbles[i])
        } else {
            var b = Bubble(id: "\(who)-\(key)-\(bubbles.count)", who: who, text: "", done: false, key: key)
            change(&b)
            bubbles.append(b)
        }
    }

    private func send(_ json: [String: Any]) {
        guard let socket, let data = try? JSONSerialization.data(withJSONObject: json) else { return }
        socket.send(.string(String(decoding: data, as: UTF8.self))) { _ in }
    }

    private func microphoneAllowed() async -> Bool {
        #if DEBUG
        if !AppConfig.callFiles.isEmpty { return true }
        #endif
        return await AVAudioApplication.requestRecordPermission()
    }

    private struct Start: Encodable {
        var type = "start"
        let token: String
        let topic: String
        let details: String?
    }
}
