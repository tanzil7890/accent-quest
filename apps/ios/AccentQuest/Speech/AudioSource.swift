import AVFoundation

/// Speech as the backend wants it: 16 kHz, 16-bit, mono PCM, in small chunks while the
/// learner speaks. Also keeps a local copy so they can play themselves back (never uploaded
/// as a file, never stored on the server).
protocol AudioSource: AnyObject {
    var onChunk: ((Data) -> Void)? { get set }
    /// 0–1, for the level meter (called on an audio thread).
    var onLevel: ((Float) -> Void)? { get set }
    /// Starts capturing; returns the local recording's URL.
    func start(recordingTo base: URL) throws -> URL
    func stop()
}

let speechFormat = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16_000, channels: 1, interleaved: true)!

enum AudioSourceError: LocalizedError {
    case noMicrophone
    var errorDescription: String? { "No microphone is available." }
}

/// The microphone.
final class MicSource: AudioSource {
    var onChunk: ((Data) -> Void)?
    var onLevel: ((Float) -> Void)?
    private let engine = AVAudioEngine()
    private var converter: AVAudioConverter?
    private var file: AVAudioFile?

    func start(recordingTo base: URL) throws -> URL {
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker])
        try session.setActive(true)

        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0, let converter = AVAudioConverter(from: format, to: speechFormat) else {
            throw AudioSourceError.noMicrophone
        }
        self.converter = converter
        let url = base.appendingPathExtension("caf")
        file = try? AVAudioFile(forWriting: url, settings: format.settings)

        input.installTap(onBus: 0, bufferSize: 2048, format: format) { [weak self] buffer, _ in
            self?.handle(buffer)
        }
        engine.prepare()
        try engine.start()
        return url
    }

    func stop() {
        engine.inputNode.removeTap(onBus: 0)
        engine.stop()
        file = nil
    }

    private func handle(_ buffer: AVAudioPCMBuffer) {
        try? file?.write(from: buffer)
        if let samples = buffer.floatChannelData?[0] {
            let n = Int(buffer.frameLength)
            var sum: Float = 0
            for i in stride(from: 0, to: n, by: 4) { sum += samples[i] * samples[i] }
            onLevel?(min(1, (sum / Float(max(1, n / 4))).squareRoot() * 6))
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
        onChunk?(Data(bytes: pcm, count: Int(out.frameLength) * 2))
    }
}

#if DEBUG
/// A recording played into the speech stream as if it were the microphone, in real time,
/// then silence (debug builds, AQ_MIC_FILE): for testing in the simulator without speaking.
final class FileSource: AudioSource {
    var onChunk: ((Data) -> Void)?
    var onLevel: ((Float) -> Void)?
    private let source: URL
    private var timer: DispatchSourceTimer?

    init(_ source: URL) { self.source = source }

    func start(recordingTo base: URL) throws -> URL {
        let file = try AVAudioFile(forReading: source)
        guard let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(file.length)),
              let converter = AVAudioConverter(from: file.processingFormat, to: speechFormat) else { throw AudioSourceError.noMicrophone }
        try file.read(into: buffer)
        let capacity = AVAudioFrameCount(Double(buffer.frameLength) * speechFormat.sampleRate / file.processingFormat.sampleRate) + 1024
        guard let out = AVAudioPCMBuffer(pcmFormat: speechFormat, frameCapacity: capacity) else { throw AudioSourceError.noMicrophone }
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
        let pcm = out.int16ChannelData.map { Data(bytes: $0[0], count: Int(out.frameLength) * 2) } ?? Data()

        let url = base.appendingPathExtension(source.pathExtension)
        try? FileManager.default.removeItem(at: url)
        try? FileManager.default.copyItem(at: source, to: url)

        let chunk = 3_200 // 100 ms
        var offset = 0
        let timer = DispatchSource.makeTimerSource(queue: .global(qos: .userInitiated))
        timer.schedule(deadline: .now(), repeating: .milliseconds(100))
        timer.setEventHandler { [weak self] in
            guard let self else { return }
            if offset < pcm.count {
                let end = min(offset + chunk, pcm.count)
                self.onChunk?(pcm.subdata(in: offset..<end))
                self.onLevel?(0.6)
                offset = end
            } else {
                self.onChunk?(Data(count: chunk))
                self.onLevel?(0)
            }
        }
        timer.resume()
        self.timer = timer
        return url
    }

    func stop() {
        timer?.cancel()
        timer = nil
    }
}
#endif
