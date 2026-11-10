import AVFoundation
import Foundation

/// The model voice: pre-made clips (served by the website, listed by GET /v1/audio), or the
/// API's natural voice for anything else. "Slow" is the same clip at 70% speed, pitch kept.
@MainActor
@Observable
final class Voice {
    /// The text playing now (buttons show it as playing).
    private(set) var playing: String?

    @ObservationIgnored private var clips: [String: String] = [:]
    @ObservationIgnored private var base = ""
    @ObservationIgnored private var slowRate: Float = 0.7
    @ObservationIgnored private var cache: [String: Data] = [:]
    @ObservationIgnored private var player: AVAudioPlayer?
    @ObservationIgnored private var loaded = false

    func load(_ backend: Backend) async {
        guard !loaded, let list = try? await backend.clips() else { return }
        clips = list.clips.additionalProperties
        base = list.base
        slowRate = Float(list.slowRate)
        loaded = true
    }

    func play(_ text: String, slow: Bool = false, backend: Backend) async {
        stop()
        playing = text
        await load(backend)
        guard let data = await audio(for: text, backend: backend), playing == text else {
            if playing == text { playing = nil }
            return
        }
        start(try? AVAudioPlayer(data: data), rate: slow ? slowRate : 1, text: text)
    }

    /// The learner's own recording.
    func playRecording(_ url: URL) {
        stop()
        playing = url.absoluteString
        start(try? AVAudioPlayer(contentsOf: url), rate: 1, text: url.absoluteString)
    }

    func stop() {
        player?.stop()
        player = nil
        playing = nil
    }

    private func start(_ player: AVAudioPlayer?, rate: Float, text: String) {
        guard let player else {
            playing = nil
            return
        }
        try? AVAudioSession.sharedInstance().setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker])
        try? AVAudioSession.sharedInstance().setActive(true)
        player.enableRate = true
        player.rate = rate
        player.play()
        self.player = player
        let seconds = player.duration / Double(max(rate, 0.1)) + 0.1
        Task { @MainActor [weak self] in
            try? await Task.sleep(for: .seconds(seconds))
            if self?.playing == text { self?.playing = nil }
        }
    }

    private func audio(for text: String, backend: Backend) async -> Data? {
        if let data = cache[text] { return data }
        var data: Data?
        if let path = clips[text], let url = URL(string: base + path) {
            data = try? await URLSession.shared.data(from: url).0
        }
        if data == nil { data = try? await backend.speak(text) }
        if let data { cache[text] = data }
        return data
    }
}

/// A delivery script without its " / " pause marks, as the model voice reads it.
func spokenText(_ text: String) -> String {
    let pattern = #"([.!?,;:])?\s+/\s+"#
    guard let regex = try? NSRegularExpression(pattern: pattern) else { return text }
    var result = ""
    var last = text.startIndex
    for match in regex.matches(in: text, range: NSRange(text.startIndex..., in: text)) {
        guard let range = Range(match.range, in: text) else { continue }
        result += text[last..<range.lowerBound]
        if let p = Range(match.range(at: 1), in: text) {
            result += "\(text[p]) "
        } else {
            result += ", "
        }
        last = range.upperBound
    }
    return result + text[last...]
}
