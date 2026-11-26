import AccentQuestAPI
import SwiftUI

/// Say a word, a sentence, or a sentence with the right melody. It stops by itself when the
/// learner stops talking; the server scores it against the text.
struct SpeakItemView: View {
    let item: S.LessonItem
    let mode: String
    let done: (ItemResult) -> Void
    @Environment(AppSession.self) private var session
    @Environment(LessonRun.self) private var run
    @State private var attempts: [Attempt] = []
    @State private var error: String?

    struct Attempt {
        let score: S.SpeechScore
        let recording: URL?
    }

    private var text: String {
        switch item.ex {
        case .word(let e): return e.word
        case .phrase(let e): return e.text
        case .intonation(let e): return e.text
        default: return ""
        }
    }

    private var oneTry: Bool { mode == "checkup" || item.role?.rawValue == "check" }

    private var instruction: String {
        if item.shadow == true { return "Listen, then copy it exactly" }
        switch item.ex {
        case .word: return "Say this word"
        case .phrase: return oneTry ? "Read this out loud" : "Repeat after the model"
        default: return oneTry ? "Say it naturally, like you mean it" : "Say it with the right melody"
        }
    }

    private var maxTries: Int { max(1, Int(item.attempts.max)) }
    private var busy: Bool { session.recorder.status != .idle }

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            ExerciseTitle(instruction)
            Card(padding: 20) {
                Text(text)
                    .font(text.count < 18 ? .system(size: 40, weight: .heavy, design: .rounded) : .title2.weight(.bold))
                    .fixedSize(horizontal: false, vertical: true)
                if case .word(let e) = item.ex {
                    if let ipa = e.ipa { Text(ipa).font(.title3).foregroundStyle(.secondary) }
                    if let hint = e.hint, !oneTry { Text(hint).font(.subheadline).foregroundStyle(.secondary) }
                }
                if case .phrase(let e) = item.ex, let hint = e.hint, !oneTry {
                    Text(hint).font(.subheadline).foregroundStyle(.secondary)
                }
                if case .intonation(let e) = item.ex, !oneTry {
                    Label(e.pattern.rawValue == "rise" ? "Rise at the end ↗" : "Fall at the end ↘", systemImage: "waveform.path")
                        .font(.subheadline.bold())
                        .foregroundStyle(Theme.violet)
                }
                if item.attempts.showModel {
                    ModelButtons(text: text, autoPlay: item.attempts.autoPlay?.rawValue)
                }
            }

            if let last = attempts.last, !busy {
                SpeechScoreCard(score: last.score)
                PlayYoursButton(url: last.recording)
            }
            if let error { ErrorBanner(message: error) }

            if attempts.isEmpty || busy {
                MicButton { Task { await record() } }
                    .padding(.top, 8)
                if !busy {
                    SkipButton { done(.skipped(item.ex.id)) }
                }
            }
        }
    }

    private func record() async {
        error = nil
        run.footer = nil
        session.voice.stop()
        guard let task = item.speech else { return }
        switch await session.recorder.record(task, backend: session.backend) {
        case .accent(let score, _, let recording):
            attempts.append(Attempt(score: score, recording: recording))
        case .speaking:
            error = "Unexpected result. Please try again."
        case .failed(let message):
            error = message
        }
        showFooter()
    }

    private func recordAgain() {
        Task { await record() }
    }

    /// The result in the bottom bar: Continue, and Try again while tries are left.
    private func showFooter() {
        guard let last = attempts.last else { return }
        let canRetry = attempts.count < maxTries && last.score.score < 95
        var again: (@MainActor () -> Void)?
        if canRetry { again = { recordAgain() } }
        run.footer = LessonFooter.speech(score: last.score.score, seed: run.index, retry: again, onContinue: { finish() })
    }

    private func finish() {
        guard let best = bestAttempt(attempts.map(\.score.score)) else { return }
        done(.spoken(item.ex.id, best: attempts[best.index].score, counted: best.counted, tries: attempts.count, check: item.role?.rawValue == "check" && mode != "checkup"))
    }
}

/// Free speech: a check-up question (accent), or a Clear & Confident answer, script or reframe
/// (role-play lines too). The learner taps Stop; the server scores how they spoke.
struct FreeSpeechItemView: View {
    let item: S.LessonItem
    let run: LessonRun
    let done: (ItemResult) -> Void
    @Environment(AppSession.self) private var session
    @State private var question: String?
    @State private var attempts: [Attempt] = []
    @State private var error: String?

    enum Attempt {
        case accent(S.SpeechScore, transcript: String, recording: URL?)
        case speaking(S.SpokenAnswer, recording: URL?)

        var score: Double {
            switch self {
            case .accent(let s, _, _): return s.score
            case .speaking(let a, _): return a.result.score
            }
        }
        var transcript: String {
            switch self {
            case .accent(_, let t, _): return t
            case .speaking(let a, _): return a.transcript
            }
        }
    }

    private var mode: String { run.mode }
    private var maxTries: Int { max(1, Int(item.attempts.max)) }
    private var busy: Bool { session.recorder.status != .idle }

    /// The written question, used when the AI doesn't ask its own.
    private var fallbackQuestion: String? {
        switch item.ex {
        case .talk(let e): return item.prompt ?? e.prompt
        case .answer(let e): return item.prompt ?? e.prompt
        default: return nil
        }
    }

    private var limit: Int? {
        if case .speaking(let task)? = item.speech, let limit = task.limit { return Int(limit) }
        return nil
    }

    private var instruction: String {
        switch item.ex {
        case .deliver: return "Read it with authority"
        case .reframe: return "Say it with confidence"
        case .answer: return limit.map { "Answer in \($0) seconds" } ?? "Answer out loud"
        default: return item.roleplay != nil ? "Answer out loud" : "Answer in your own words"
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            ExerciseTitle(instruction)
            prompt
            if let frame = item.frame, !frame.isEmpty {
                Text(frame.joined(separator: " → ")).font(.subheadline.bold()).foregroundStyle(Theme.violet)
            }
            if busy, session.recorder.status == .listening, let started = session.recorder.startedAt {
                TimelineView(.periodic(from: started, by: 1)) { context in
                    let seconds = Int(context.date.timeIntervalSince(started))
                    Text(limit.map { seconds > $0 ? "\(seconds - $0) s over — wrap up" : "\($0 - seconds) s left" } ?? "\(seconds) s — tap stop when you're done")
                        .font(.headline.monospacedDigit())
                        .foregroundStyle(limit.map { seconds > $0 } == true ? Theme.bad : .secondary)
                        .frame(maxWidth: .infinity)
                }
            }
            if let last = attempts.last, !busy { result(last) }
            if let error { ErrorBanner(message: error) }

            if attempts.isEmpty || busy {
                MicButton(start: { Task { await record() } }, disabled: question == nil && fallbackQuestion != nil)
                    .padding(.top, 8)
                if !busy {
                    SkipButton { done(.skipped(item.ex.id)) }
                }
            }
        }
        .task { await loadQuestion() }
    }

    @ViewBuilder
    private var prompt: some View {
        switch item.ex {
        case .deliver(let e):
            Card(padding: 20) {
                Text(e.text.replacingOccurrences(of: " / ", with: " ⏸ ")).font(.title3.weight(.semibold))
                if let aim = e.aim { Text(aim).font(.subheadline).foregroundStyle(.secondary) }
                if item.attempts.showModel { ModelButtons(text: spokenText(e.text), autoPlay: item.attempts.autoPlay?.rawValue) }
            }
        case .reframe(let e):
            Card(padding: 20) {
                Text("Weak").font(.caption.bold()).foregroundStyle(Theme.bad)
                Text("“\(e.weak)”").font(.title3.weight(.semibold))
                Text("Say the same thing without the softeners.").font(.subheadline).foregroundStyle(.secondary)
                if item.shadow == true { ModelButtons(text: e.model, autoPlay: "normal") }
            }
        default:
            Card(padding: 20) {
                if let question {
                    Text(question).font(.title3.weight(.semibold))
                    if item.roleplay != nil { ModelButtons(text: String(question.prefix(300)), autoPlay: "normal") }
                } else {
                    ProgressView().frame(maxWidth: .infinity)
                }
            }
        }
    }

    @ViewBuilder
    private func result(_ attempt: Attempt) -> some View {
        switch attempt {
        case .accent(let score, let transcript, let recording):
            SpeechScoreCard(score: score)
            if !transcript.isEmpty { Text("“\(transcript)”").font(.subheadline).foregroundStyle(.secondary) }
            PlayYoursButton(url: recording)
        case .speaking(let answer, let recording):
            SpokenAnswerCard(answer: answer, model: modelAnswer)
            PlayYoursButton(url: recording)
        }
    }

    private var modelAnswer: String? {
        switch item.ex {
        case .answer(let e): return e.model
        case .reframe(let e): return e.model
        default: return nil
        }
    }

    /// Interviews and role-plays: the AI asks its own next question (the written one if it's slow or unavailable).
    private func loadQuestion() async {
        guard question == nil, let fallback = fallbackQuestion else { return }
        let live = !run.turns.isEmpty && (item.roleplay != nil || item.interview == true)
        guard live else {
            question = fallback
            return
        }
        let backend = session.backend
        let turns = run.turns
        let scenario = item.roleplay
        let asked = await withTaskGroup(of: String?.self) { group -> String? in
            group.addTask { @MainActor in
                if let scenario { return try? await backend.roleplayLine(scenario: scenario, turns: turns) }
                return try? await backend.interviewQuestion(turns)
            }
            group.addTask {
                try? await Task.sleep(for: .seconds(8))
                return nil
            }
            let first = await group.next() ?? nil
            group.cancelAll()
            return first
        }
        question = asked ?? fallback
    }

    private func record() async {
        error = nil
        run.footer = nil
        session.voice.stop()
        guard var task = item.speech else { return }
        // Answers are judged against the question actually asked.
        if case .speaking(var speaking) = task, speaking.exercise.rawValue == "answer", let question {
            speaking.prompt = String(question.prefix(400))
            task = .speaking(speaking)
        }
        switch await session.recorder.record(task, backend: session.backend) {
        case .accent(let score, let transcript, let recording):
            attempts.append(.accent(score, transcript: transcript, recording: recording))
        case .speaking(let answer, let recording):
            attempts.append(.speaking(answer, recording: recording))
        case .failed(let message):
            error = message
        }
        showFooter()
    }

    private func recordAgain() {
        Task { await record() }
    }

    private func showFooter() {
        guard let last = attempts.last else { return }
        var again: (@MainActor () -> Void)?
        if attempts.count < maxTries { again = { recordAgain() } }
        run.footer = LessonFooter.speech(score: last.score, seed: run.index, retry: again, onContinue: { finish() })
    }

    private func finish() {
        guard let best = bestAttempt(attempts.map(\.score)) else { return }
        let attempt = attempts[best.index]
        if let question { run.turns.append(Turn(question: question, answer: attempt.transcript)) }
        switch attempt {
        case .accent(let score, _, _):
            done(.spoken(item.ex.id, best: score, counted: best.counted, tries: attempts.count, check: false))
        case .speaking(let answer, _):
            let result = answer.result
            var areas: [String: Double]?
            if result.quality?.rawValue != "low" { areas = result.areas.additionalProperties }
            done(ItemResult(
                exerciseId: item.ex.id,
                score: max(0, best.counted),
                tries: attempts.count,
                engine: "azure",
                notes: ([result.message] + (answer.judge.map { [$0.tip] } ?? [])).prefix(4).map { String($0.prefix(200)) },
                speech: answer.speech,
                quality: result.quality?.rawValue,
                areas: areas
            ))
        }
    }
}

/// A Clear & Confident result: score, the seven areas, what they said, and how to tighten it.
struct SpokenAnswerCard: View {
    let answer: S.SpokenAnswer
    let model: String?

    private static let areaNames = [
        "cc-point": "Point first", "cc-concise": "Concise", "cc-hedges": "Confident words", "cc-fillers": "No fillers",
        "cc-pace": "Pace & pauses", "cc-endings": "Strong endings", "cc-variety": "Vocal variety",
    ]
    private static let order = ["cc-point", "cc-concise", "cc-hedges", "cc-fillers", "cc-pace", "cc-endings", "cc-variety"]

    var body: some View {
        let result = answer.result
        let areas = result.areas.additionalProperties
        Card {
            HStack(spacing: 14) {
                ScoreBadge(score: result.score)
                Text(result.message).font(.headline)
            }
            LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 8) {
                ForEach(Self.order.filter { areas[$0] != nil }, id: \.self) { id in
                    HStack {
                        Text(Self.areaNames[id] ?? id).font(.caption.bold())
                        Spacer()
                        Text("\(Int(areas[id]!))").font(.caption.bold().monospacedDigit()).foregroundStyle(Theme.tone(areas[id]!))
                    }
                    .padding(8)
                    .background(Theme.tone(areas[id]!).opacity(0.1), in: RoundedRectangle(cornerRadius: 10))
                }
            }
            if !answer.transcript.isEmpty {
                Text(answer.verbatim ? "What you said, word for word" : "What you said").font(.caption.bold()).foregroundStyle(.secondary)
                Text("“\(answer.transcript)”").font(.subheadline)
            }
            if !result.fillers.isEmpty { Text("Fillers: \(result.fillers.joined(separator: ", "))").font(.caption).foregroundStyle(Theme.bad) }
            if !result.hedges.isEmpty { Text("Softeners: \(result.hedges.joined(separator: ", "))").font(.caption).foregroundStyle(.orange) }
            if let judge = answer.judge {
                Label(judge.tip, systemImage: "lightbulb.fill").font(.subheadline)
                Text("Tighter: “\(judge.tighter)”").font(.subheadline).foregroundStyle(Theme.violet)
            }
            if let model { Text("A strong version: “\(model)”").font(.subheadline).foregroundStyle(.secondary) }
            if let speech = answer.speech {
                Text("\(Int(speech.wpm)) words a minute · \(Int(speech.seconds)) s").font(.caption).foregroundStyle(.secondary)
            }
        }
    }
}

/// "Can't speak now": skip a spoken item.
struct SkipButton: View {
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text("CAN'T SPEAK NOW")
                .font(.system(.subheadline, design: .rounded).weight(.heavy))
                .tracking(0.6)
                .foregroundStyle(Theme.muted)
                .padding(.vertical, 8)
                .frame(maxWidth: .infinity)
        }
    }
}
