import AccentQuestAPI
import SwiftUI

extension S.Exercise {
    var id: String {
        switch self {
        case .answer(let e): return e.id
        case .choice(let e): return e.id
        case .deliver(let e): return e.id
        case .intonation(let e): return e.id
        case .listen(let e): return e.id
        case .odd(let e): return e.id
        case .phrase(let e): return e.id
        case .reframe(let e): return e.id
        case .stress(let e): return e.id
        case .talk(let e): return e.id
        case .word(let e): return e.id
        }
    }
}

/// Points off the best score for each extra try (the lesson's retryPenalty).
let retryPenalty = 10.0

/// The attempt that counts: best score after the retry penalty.
func bestAttempt(_ scores: [Double]) -> (index: Int, counted: Double)? {
    scores.enumerated().map { ($0.offset, $0.element - retryPenalty * Double($0.offset)) }.max { $0.1 < $1.1 }
}

/// Why an item is in this lesson ("Your focus: TH sounds", "Quick check", a section name).
struct LabelChip: View {
    let label: S.ItemLabel

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Label(label.text, systemImage: icon)
                .font(.caption.bold())
                .textCase(.uppercase)
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
                .background(color.opacity(0.13), in: Capsule())
                .foregroundStyle(color)
            if let tip = label.tip {
                Label(tip, systemImage: "lightbulb.fill").font(.subheadline).padding(10).background(Theme.gold.opacity(0.15), in: RoundedRectangle(cornerRadius: 12))
            } else if let note = label.note {
                DisclosureGroup("Why this is hard — and what to do") { Text(note).font(.subheadline) }
                    .font(.subheadline.bold())
                    .padding(10)
                    .background(Color.blue.opacity(0.08), in: RoundedRectangle(cornerRadius: 12))
            }
        }
    }

    private var kind: String { label.kind.rawValue }
    private var icon: String {
        switch kind {
        case "focus": return "scope"
        case "check", "section": return "stethoscope"
        default: return "arrow.counterclockwise"
        }
    }
    private var color: Color {
        switch kind {
        case "focus": return Theme.flame
        case "review": return Theme.good
        case "check": return .blue
        default: return Theme.violet
        }
    }
}

/// Play the model voice, at normal speed or slowly.
struct ModelButtons: View {
    let text: String
    /// Play once when the item appears ("normal" or "slow").
    var autoPlay: String?
    @Environment(AppSession.self) private var session

    var body: some View {
        HStack(spacing: 10) {
            button("speaker.wave.2.fill", "Listen", slow: false)
            button("tortoise.fill", "Slow", slow: true)
        }
        .task {
            if let autoPlay { await session.voice.play(text, slow: autoPlay == "slow", backend: session.backend) }
        }
    }

    private func button(_ icon: String, _ title: String, slow: Bool) -> some View {
        let playing = session.voice.playing == text
        return Button {
            Task { await session.voice.play(text, slow: slow, backend: session.backend) }
        } label: {
            Label(title.uppercased(), systemImage: icon)
                .font(.system(.subheadline, design: .rounded).weight(.heavy))
                .symbolEffect(.variableColor.iterative, isActive: playing && !slow)
                .padding(.horizontal, 16)
                .padding(.vertical, 11)
                .overlay(Capsule().strokeBorder(playing ? Theme.brand.opacity(0.5) : Theme.line, lineWidth: 2))
        }
        .buttonStyle(ChunkyButtonStyle(color: playing ? Theme.brandSoft : Theme.surface, shade: playing ? Theme.brand.opacity(0.5) : Theme.line, foreground: Theme.brand, radius: 22, depth: 4))
    }
}

/// The big round record button: tap to speak; while listening, tap to stop.
struct MicButton: View {
    let start: () -> Void
    var disabled = false
    @Environment(AppSession.self) private var session

    var body: some View {
        let recorder = session.recorder
        let listening = recorder.status == .listening
        let busy = recorder.status == .starting || recorder.status == .processing
        VStack(spacing: 12) {
            Button {
                if listening { recorder.stop() } else { start() }
            } label: {
                ZStack {
                    if busy {
                        ProgressView().controlSize(.large).tint(Theme.muted)
                    } else {
                        Image(systemName: listening ? "stop.fill" : "mic.fill")
                            .font(.system(size: 40, weight: .heavy))
                            .contentTransition(.symbolEffect(.replace))
                    }
                }
                .frame(width: 108, height: 108)
                .overlay(alignment: .top) {
                    Capsule().fill(.white.opacity(busy || disabled ? 0 : 0.25)).frame(width: 46, height: 11).padding(.top, 12)
                }
            }
            .buttonStyle(ChunkyButtonStyle(color: listening ? Theme.bad : Theme.brand, radius: 54, depth: 7))
            .background {
                if listening {
                    Circle()
                        .fill(Theme.bad.opacity(0.2))
                        .frame(width: 108, height: 108)
                        .scaleEffect(1.08 + CGFloat(recorder.level) * 0.6)
                        .offset(y: -3.5)
                        .animation(.easeOut(duration: 0.08), value: recorder.level)
                }
            }
            .disabled(busy || disabled)
            .accessibilityLabel(listening ? "Stop recording" : "Start recording")
            Text(listening ? (recorder.interim.isEmpty ? "Listening… tap to stop" : recorder.interim) : recorder.status == .processing ? "Scoring…" : "TAP TO SPEAK")
                .font(.system(.subheadline, design: .rounded).weight(.heavy))
                .foregroundStyle(listening ? Theme.bad : Theme.muted)
                .multilineTextAlignment(.center)
                .lineLimit(3)
        }
        .frame(maxWidth: .infinity)
    }
}

/// "Play yours": the learner's own recording.
struct PlayYoursButton: View {
    let url: URL?
    @Environment(AppSession.self) private var session

    var body: some View {
        if let url {
            Button {
                session.voice.playRecording(url)
            } label: {
                Label("Play yours", systemImage: "play.circle.fill").font(.subheadline.bold())
            }
        }
    }
}

/// Each word, colored by how it was said; wrong words explain themselves.
struct WordMarksView: View {
    let words: [S.WordMark]

    var body: some View {
        FlowLayout(spacing: 6) {
            ForEach(Array(words.enumerated()), id: \.offset) { _, mark in
                Text(mark.word)
                    .font(.title3.weight(.semibold))
                    .padding(.horizontal, 6)
                    .padding(.vertical, 2)
                    .background(color(mark.status.rawValue).opacity(0.15), in: RoundedRectangle(cornerRadius: 6))
                    .foregroundStyle(color(mark.status.rawValue))
                    .strikethrough(mark.status.rawValue == "missed")
            }
        }
        // Skipped words are already crossed out; explain only the ones that were said wrong.
        let notes = words.filter { $0.status.rawValue != "missed" }.compactMap { mark in mark.note.map { "“\(mark.word)”: \($0)" } }
        ForEach(notes, id: \.self) { Text($0).font(.caption).foregroundStyle(.secondary) }
    }

    private func color(_ status: String) -> Color {
        status == "ok" ? Theme.good : status == "missed" ? .secondary : Theme.bad
    }
}

/// The score of one spoken accent item: number, message, words and how to fix them.
struct SpeechScoreCard: View {
    let score: S.SpeechScore

    var body: some View {
        Card {
            HStack(spacing: 14) {
                ScoreBadge(score: score.score)
                VStack(alignment: .leading, spacing: 4) {
                    Text(score.message).font(.headline)
                    if !score.heard.isEmpty { Text("Heard: “\(score.heard)”").font(.caption).foregroundStyle(.secondary) }
                }
            }
            if let words = score.words, !words.isEmpty { WordMarksView(words: words) }
            if let intonation = score.intonation {
                Label(
                    intonation.pattern.rawValue == intonation.expected.rawValue ? "Your melody matched (\(intonation.expected.rawValue))." : "Your voice should \(intonation.expected.rawValue) at the end.",
                    systemImage: intonation.expected.rawValue == "rise" ? "arrow.up.right" : "arrow.down.right"
                )
                .font(.subheadline)
            }
            // The first detail often repeats the headline message; show the rest.
            ForEach(Array((score.details ?? []).filter { $0.what != score.message }.enumerated()), id: \.offset) { _, detail in
                VStack(alignment: .leading, spacing: 2) {
                    Text(detail.what).font(.subheadline.weight(.semibold))
                    if let fix = detail.fix { Text(fix).font(.subheadline).foregroundStyle(.secondary) }
                }
            }
            if let speech = score.speech {
                Text("\(Int(speech.wpm)) words a minute · clarity \(Int(speech.clarity))% · \(Int(speech.seconds)) s").font(.caption).foregroundStyle(.secondary)
            }
            if score.quality?.rawValue == "low" {
                Text("The recording was too noisy or short to count fully.").font(.caption).foregroundStyle(.orange)
            }
        }
    }
}

/// Lays out views left to right, wrapping like text.
struct FlowLayout: Layout {
    var spacing: CGFloat = 6

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? .infinity
        var x: CGFloat = 0, y: CGFloat = 0, row: CGFloat = 0, widest: CGFloat = 0
        for view in subviews {
            let size = view.sizeThatFits(.unspecified)
            if x > 0, x + size.width > width {
                y += row + spacing
                x = 0
                row = 0
            }
            x += size.width + spacing
            row = max(row, size.height)
            widest = max(widest, x - spacing)
        }
        return CGSize(width: min(widest, width), height: y + row)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX, y = bounds.minY, row: CGFloat = 0
        for view in subviews {
            let size = view.sizeThatFits(.unspecified)
            if x > bounds.minX, x + size.width > bounds.maxX {
                y += row + spacing
                x = bounds.minX
                row = 0
            }
            view.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(size))
            x += size.width + spacing
            row = max(row, size.height)
        }
    }
}
