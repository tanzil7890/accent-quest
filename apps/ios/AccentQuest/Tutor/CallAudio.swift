import AVFoundation

/// A call's audio, like a phone call: the microphone streams the whole time (16 kHz, 16-bit
/// mono for the server) and the tutor's voice plays as it arrives (24 kHz, 16-bit mono).
///
/// The phone's voice processing cancels the tutor's voice from the microphone, so the
/// learner can talk over the tutor ("duplex"). Where that isn't available, the microphone
/// sends silence while the tutor speaks and the learner taps to interrupt instead.
final class CallAudio: @unchecked Sendable {
    /// Microphone audio for the server (called on an audio thread).
    var onMic: ((Data) -> Void)?
    /// 0–1 loudness of the learner's voice, for the screen.
    var onLevel: ((Float) -> Void)?
    /// A tutor line has finished playing (all of its audio, once the server said it's complete).
    var onLineFinished: ((Int) -> Void)?

    private(set) var duplex = false
    var muted = false

    private let engine = AVAudioEngine()
    private let player = AVAudioPlayerNode()
    private let voice = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 24_000, channels: 1, interleaved: false)!
    private var converter: AVAudioConverter?
    private let lock = NSLock()
    /// Buffers scheduled but not yet played, per line; lines whose audio is complete; lines stopped.
    private var pending: [Int: Int] = [:]
    private var complete: Set<Int> = []
    private var stopped: Set<Int> = []
    private var running = false

    #if DEBUG
    /// Simulator testing: recordings played as the learner's answers, one per turn (AQ_CALL_FILES).
    private var files: [URL] = []
    private var queue = Data()
    private var timer: DispatchSourceTimer?
    #endif

    /// Is any of the tutor's voice still to be played?
    var tutorSpeaking: Bool {
        lock.withLock { pending.values.contains { $0 > 0 } }
    }

    func start(files: [URL] = []) throws {
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.playAndRecord, mode: .voiceChat, options: [.defaultToSpeaker, .allowBluetoothHFP])
        try session.setActive(true)

        #if DEBUG
        if !files.isEmpty {
            self.files = files
            try startPlayback()
            startFileMic()
            return
        }
        #endif

        do {
            try engine.inputNode.setVoiceProcessingEnabled(true)
            duplex = true
        } catch {
            duplex = false
        }
        do {
            try startEngine()
        } catch where duplex {
            // Some devices (and the simulator) can't run voice processing: carry on without it.
            engine.stop()
            try? engine.inputNode.setVoiceProcessingEnabled(false)
            duplex = false
            try startEngine()
        }
    }

    private func startEngine() throws {
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0, let converter = AVAudioConverter(from: format, to: speechFormat) else {
            throw AudioSourceError.noMicrophone
        }
        self.converter = converter
        input.removeTap(onBus: 0)
        input.installTap(onBus: 0, bufferSize: 2048, format: format) { [weak self] buffer, _ in
            self?.heard(buffer)
        }
        try startPlayback()
    }

    private func startPlayback() throws {
        if engine.attachedNodes.contains(player) == false {
            engine.attach(player)
            engine.connect(player, to: engine.mainMixerNode, format: voice)
        }
        engine.prepare()
        try engine.start()
        player.play()
        running = true
    }

    func shutdown() {
        guard running else { return }
        running = false
        #if DEBUG
        timer?.cancel()
        timer = nil
        #endif
        engine.inputNode.removeTap(onBus: 0)
        player.stop()
        engine.stop()
        lock.withLock {
            pending = [:]
            complete = []
        }
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    // MARK: the tutor's voice

    /// 16-bit PCM for line `id`, played right after what's already queued.
    func play(line id: Int, pcm: Data) {
        guard running else { return }
        let frames = pcm.count / 2
        guard frames > 0, let buffer = AVAudioPCMBuffer(pcmFormat: voice, frameCapacity: AVAudioFrameCount(frames)) else { return }
        let skip: Bool = lock.withLock {
            if stopped.contains(id) { return true }
            pending[id, default: 0] += 1
            return false
        }
        if skip { return }
        buffer.frameLength = AVAudioFrameCount(frames)
        let out = buffer.floatChannelData![0]
        pcm.withUnsafeBytes { raw in
            let samples = raw.bindMemory(to: Int16.self)
            for i in 0..<frames { out[i] = Float(Int16(littleEndian: samples[i])) / 32_768 }
        }
        player.scheduleBuffer(buffer, completionCallbackType: .dataPlayedBack) { [weak self] _ in
            self?.played(id)
        }
    }

    /// The server sent all of line `id`'s audio: report it finished once it has played.
    func audioComplete(line id: Int) {
        let done: Bool = lock.withLock {
            complete.insert(id)
            return (pending[id] ?? 0) == 0
        }
        if done { finished(id) }
    }

    private func finished(_ id: Int) {
        onLineFinished?(id)
        #if DEBUG
        nextAnswerSoon()
        #endif
    }

    /// Stop line `id` now (the learner talked over it).
    func stop(line id: Int) {
        lock.withLock {
            stopped.insert(id)
            pending[id] = 0
        }
        guard running else { return }
        player.stop()
        player.play()
        #if DEBUG
        // Test answers from files: a stopped line (e.g. for "Try it") is a turn for the learner too.
        nextAnswerSoon()
        #endif
    }

    private func played(_ id: Int) {
        let finished: Bool = lock.withLock {
            guard !stopped.contains(id) else { return false }
            let left = max(0, (pending[id] ?? 1) - 1)
            pending[id] = left
            return left == 0 && complete.contains(id)
        }
        if finished { self.finished(id) }
    }

    // MARK: the microphone

    private func heard(_ buffer: AVAudioPCMBuffer) {
        if let samples = buffer.floatChannelData?[0] {
            let n = Int(buffer.frameLength)
            var sum: Float = 0
            for i in stride(from: 0, to: n, by: 4) { sum += samples[i] * samples[i] }
            onLevel?(muted ? 0 : min(1, (sum / Float(max(1, n / 4))).squareRoot() * 6))
        }
        guard let converter else { return }
        let capacity = AVAudioFrameCount(Double(buffer.frameLength) * speechFormat.sampleRate / buffer.format.sampleRate) + 32
        guard let out = AVAudioPCMBuffer(pcmFormat: speechFormat, frameCapacity: capacity) else { return }
        var fed = false
        var error: NSError?
        converter.convert(to: out, error: &error) { _, status in
            if fed {
                status.pointee = .noDataNow
                return nil
            }
            fed = true
            status.pointee = .haveData
            return buffer
        }
        guard out.frameLength > 0, let pcm = out.int16ChannelData?[0] else { return }
        let bytes = Int(out.frameLength) * 2
        // Muted, or no echo cancellation while the tutor talks: send silence (keeps the call's timing).
        if muted || (!duplex && tutorSpeaking) {
            onMic?(Data(count: bytes))
        } else {
            onMic?(Data(bytes: pcm, count: bytes))
        }
    }

    #if DEBUG
    /// Silence every 100 ms, or the next recording when it's the learner's turn.
    private func startFileMic() {
        let timer = DispatchSource.makeTimerSource(queue: .global(qos: .userInitiated))
        timer.schedule(deadline: .now(), repeating: .milliseconds(100))
        timer.setEventHandler { [weak self] in
            guard let self else { return }
            let chunk: Data = self.lock.withLock {
                let n = min(3_200, self.queue.count)
                let head = self.queue.prefix(n)
                self.queue.removeFirst(n)
                return Data(head)
            }
            self.onLevel?(chunk.isEmpty ? 0 : 0.6)
            self.onMic?(chunk.isEmpty || self.muted ? Data(count: 3_200) : chunk + Data(count: 3_200 - chunk.count))
        }
        timer.resume()
        self.timer = timer
    }

    private func nextAnswerSoon() {
        DispatchQueue.global().asyncAfter(deadline: .now() + 0.8) { [weak self] in
            guard let self else { return }
            let next: URL? = self.lock.withLock { self.queue.isEmpty && !self.files.isEmpty ? self.files.removeFirst() : nil }
            guard let next, let pcm = Self.load(next) else { return }
            self.lock.withLock { self.queue = pcm }
        }
    }

    private static func load(_ url: URL) -> Data? {
        guard let file = try? AVAudioFile(forReading: url),
              let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(file.length)),
              let converter = AVAudioConverter(from: file.processingFormat, to: speechFormat) else { return nil }
        try? file.read(into: buffer)
        let capacity = AVAudioFrameCount(Double(buffer.frameLength) * speechFormat.sampleRate / file.processingFormat.sampleRate) + 1024
        guard let out = AVAudioPCMBuffer(pcmFormat: speechFormat, frameCapacity: capacity) else { return nil }
        var fed = false
        var error: NSError?
        converter.convert(to: out, error: &error) { _, status in
            if fed {
                status.pointee = .endOfStream
                return nil
            }
            fed = true
            status.pointee = .haveData
            return buffer
        }
        return out.int16ChannelData.map { Data(bytes: $0[0], count: Int(out.frameLength) * 2) }
    }
    #endif
}
