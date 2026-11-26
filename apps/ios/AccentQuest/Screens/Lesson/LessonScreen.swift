import AccentQuestAPI
import SwiftUI

/// One lesson, start to finish: built by the server (POST /v1/lessons), played item by item,
/// adapted (check-ups), saved (POST /v1/sessions), then the result.
@MainActor
@Observable
final class LessonRun {
    enum Phase {
        case loading
        /// Check-ups: what's in it, before the first item.
        case intro(S.CheckupIntro)
        case blocked(S.LessonBlocked)
        case failed(String)
        case playing
        case saving
        case saved(S.SessionSaved)
        case saveFailed(String)
    }

    let request: LessonRequest
    var phase: Phase = .loading
    private(set) var lesson: S.Lesson?
    private(set) var items: [S.LessonItem] = []
    private(set) var index = 0
    private(set) var results: [ItemResult] = []
    /// Interview and role-play so far (text only, for the AI's next line).
    var turns: [Turn] = []
    /// The answer bar under the current item (set by the item).
    var footer: LessonFooter?
    /// Good answers in a row (80+), and the best run this lesson.
    private(set) var combo = 0
    private(set) var bestCombo = 0

    init(request: LessonRequest) { self.request = request }

    var mode: String { lesson?.mode.rawValue ?? request.mode }
    var current: S.LessonItem? { items.indices.contains(index) ? items[index] : nil }
    var progress: Double {
        switch phase {
        case .saving, .saved, .saveFailed: return 1
        default: return items.isEmpty ? 0 : Double(index) / Double(items.count)
        }
    }

    func load(_ backend: Backend) async {
        phase = .loading
        do {
            switch try await backend.lesson(request) {
            case .ready(let lesson):
                self.lesson = lesson
                items = lesson.items
                index = 0
                results = []
                turns = []
                footer = nil
                combo = 0
                bestCombo = 0
                if items.isEmpty {
                    phase = .failed("This lesson has no items.")
                } else if let intro = lesson.intro {
                    phase = .intro(intro)
                } else {
                    phase = .playing
                }
            case .blocked(let blocked):
                phase = .blocked(blocked)
            }
        } catch {
            phase = .failed(errorMessage(error))
        }
    }

    /// One item is done: record it, adapt a check-up if this item asks for it, move on or save.
    func complete(_ result: ItemResult, backend: Backend) async {
        guard let item = current else { return }
        results.append(result)
        footer = nil
        combo = result.score >= 80 ? combo + 1 : 0
        bestCombo = max(bestCombo, combo)
        if item.adaptAfter == true, lesson?.adaptive == true, let more = try? await backend.adapt(results), !more.isEmpty {
            items.insert(contentsOf: more, at: index + 1)
        }
        if index + 1 < items.count {
            withAnimation(.spring(response: 0.45, dampingFraction: 0.85)) { index += 1 }
        } else {
            await save(backend)
        }
    }

    func save(_ backend: Backend) async {
        guard let lesson else { return }
        phase = .saving
        do {
            phase = .saved(try await backend.save(lesson.record, results: results))
        } catch {
            phase = .saveFailed(errorMessage(error))
        }
    }
}

struct LessonScreen: View {
    @Environment(AppSession.self) private var session
    @Environment(\.dismiss) private var dismiss
    @State private var run: LessonRun
    @State private var confirmQuit = false

    init(request: LessonRequest) {
        _run = State(initialValue: LessonRun(request: request))
    }

    var body: some View {
        VStack(spacing: 0) {
            if !isSaved { header }
            switch run.phase {
            case .loading:
                BuddyMessage(mood: .thinking, text: "Building your lesson…", spinner: true)
            case .intro(let intro):
                CheckupIntroView(intro: intro) { run.phase = .playing }
            case .blocked(let blocked):
                BlockedView(blocked: blocked) { dismiss() }
            case .failed(let message):
                VStack(spacing: 16) {
                    Spacer()
                    Mascot(mood: .sad, size: 100)
                    ErrorBanner(message: message) { Task { await run.load(session.backend) } }
                    BigButton(title: "Close", secondary: true) { dismiss() }
                    Spacer()
                }
                .padding()
            case .playing:
                if let item = run.current {
                    ScrollView {
                        ItemView(item: item, run: run) { result in
                            Task { await run.complete(result, backend: session.backend) }
                        }
                        .padding(.horizontal, 20)
                        .padding(.top, 8)
                        .padding(.bottom, 24)
                    }
                    .scrollDismissesKeyboard(.interactively)
                    .id("\(run.index)-\(item.key)")
                    .transition(.asymmetric(
                        insertion: .move(edge: .trailing).combined(with: .opacity),
                        removal: .move(edge: .leading).combined(with: .opacity)
                    ))
                    .safeAreaInset(edge: .bottom, spacing: 0) {
                        if let footer = run.footer {
                            FeedbackFooterView(footer: footer)
                                .transition(.move(edge: .bottom).combined(with: .opacity))
                        }
                    }
                    .animation(.spring(response: 0.35, dampingFraction: 0.85), value: run.footer)
                }
            case .saving:
                BuddyMessage(mood: .excited, text: "Saving your progress…", spinner: true)
            case .saved(let saved):
                ResultView(mode: run.mode, title: run.lesson?.title ?? "", saved: saved, bestCombo: run.bestCombo) {
                    session.state = saved.state
                    session.revision += 1
                    dismiss()
                }
            case .saveFailed(let message):
                VStack(spacing: 16) {
                    Spacer()
                    Mascot(mood: .sad, size: 100)
                    Text("Couldn't save your answers").font(.system(.title2, design: .rounded).weight(.heavy))
                    ErrorBanner(message: "\(message) Your answers are still here, so nothing is lost.") {
                        Task { await run.save(session.backend) }
                    }
                    Spacer()
                }
                .padding()
            }
        }
        .background(Theme.surface)
        .environment(run)
        .task { await run.load(session.backend) }
        .onDisappear {
            session.recorder.cancel()
            session.voice.stop()
        }
        .confirmationDialog("Quit this lesson?", isPresented: $confirmQuit, titleVisibility: .visible) {
            Button("Quit", role: .destructive) { dismiss() }
        } message: {
            Text(run.mode == "exam" ? "This exam attempt won't count." : "Your answers so far won't be saved.")
        }
    }

    private var isSaved: Bool {
        if case .saved = run.phase { return true }
        return false
    }

    private var header: some View {
        HStack(spacing: 12) {
            Button {
                if case .playing = run.phase, run.index > 0 { confirmQuit = true } else { dismiss() }
            } label: {
                Image(systemName: "xmark")
                    .font(.system(size: 20, weight: .heavy))
                    .foregroundStyle(Theme.muted)
                    .frame(width: 36, height: 36)
            }
            .accessibilityLabel("Quit lesson")
            ChunkyBar(value: run.progress, color: Theme.good, height: 16)
            if run.combo >= 2 {
                Label("\(run.combo)", systemImage: "flame.fill")
                    .font(.system(.subheadline, design: .rounded).weight(.black))
                    .foregroundStyle(Theme.flame)
                    .id(run.combo)
                    .popIn()
                    .accessibilityLabel("\(run.combo) in a row")
            } else if run.mode == "exam" {
                Label("EXAM", systemImage: "graduationcap.fill").font(.caption.weight(.heavy)).foregroundStyle(Theme.goldDark)
            } else if run.mode != "practice" {
                Text(modeLabel.uppercased()).font(.caption.weight(.heavy)).foregroundStyle(Theme.violet)
            }
        }
        .padding(.horizontal)
        .padding(.vertical, 10)
    }

    private var modeLabel: String {
        switch run.mode {
        case "checkup": return "Check-up"
        case "roleplay": return "Role-play"
        default: return run.mode.capitalized
        }
    }
}

/// The buddy with a short message (loading, saving).
private struct BuddyMessage: View {
    let mood: Mascot.Mood
    let text: String
    var spinner = false

    var body: some View {
        VStack(spacing: 18) {
            Spacer()
            Mascot(mood: mood, size: 110)
            Text(text).font(.system(.title3, design: .rounded).weight(.heavy)).foregroundStyle(Theme.muted)
            if spinner { ProgressView() }
            Spacer()
        }
        .frame(maxWidth: .infinity)
    }
}

/// One item, by kind.
struct ItemView: View {
    let item: S.LessonItem
    let run: LessonRun
    let done: (ItemResult) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            if let label = item.label { LabelChip(label: label) }
            switch item.ex {
            case .word, .phrase, .intonation:
                SpeakItemView(item: item, mode: run.mode, done: done)
            case .talk, .answer, .deliver, .reframe:
                FreeSpeechItemView(item: item, run: run, done: done)
            case .listen(let ex):
                ListenItemView(item: item, ex: ex, done: done)
            case .choice(let ex):
                ChoiceItemView(ex: ex, done: done)
            case .stress(let ex):
                StressItemView(ex: ex, done: done)
            case .odd(let ex):
                OddItemView(ex: ex, done: done)
            }
        }
    }
}

/// Before a check-up: how long it takes, its parts, and what to know (from the server's intro).
private struct CheckupIntroView: View {
    let intro: S.CheckupIntro
    let start: () -> Void

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                MascotSays(text: "About \(Int(intro.minutes)) minutes. Let's see how you sound!", mood: .excited, size: 72)
                    .riseIn()
                Text(intro.title).font(.system(.largeTitle, design: .rounded).weight(.black))
                Text(intro.summary).font(.body.weight(.medium)).foregroundStyle(Theme.muted)
                VStack(spacing: 12) {
                    ForEach(Array(intro.parts.enumerated()), id: \.offset) { i, part in
                        HStack(alignment: .top, spacing: 12) {
                            Image(systemName: Self.partIcon(part.icon))
                                .font(.system(size: 18, weight: .heavy))
                                .foregroundStyle(.white)
                                .frame(width: 44, height: 44)
                                .background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(Self.colors[i % Self.colors.count]))
                                .background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(Self.colors[i % Self.colors.count].shade()).offset(y: 3))
                            VStack(alignment: .leading, spacing: 3) {
                                Text(part.title).font(.system(.headline, design: .rounded).weight(.heavy))
                                Text(part.body).font(.subheadline).foregroundStyle(Theme.muted)
                            }
                            Spacer(minLength: 0)
                        }
                        .padding(12)
                        .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(Theme.canvas))
                        .riseIn(delay: 0.08 * Double(i + 1))
                    }
                }
                VStack(alignment: .leading, spacing: 10) {
                    ForEach(Array(intro.notes.enumerated()), id: \.offset) { _, note in
                        Label(note.text, systemImage: Self.noteIcon(note.icon))
                            .font(.footnote.weight(.medium))
                            .foregroundStyle(Theme.muted)
                    }
                }
                .padding(.top, 4)
            }
            .padding()
        }
        .safeAreaInset(edge: .bottom) {
            BigButton(title: "Let's go", color: Theme.violet, systemImage: "mic.fill", action: start)
                .padding()
                .background(.bar)
        }
    }

    private static let colors = [Theme.violet, Theme.brand, Theme.sky, Theme.flame, Theme.good]

    static func partIcon(_ id: String) -> String {
        switch id {
        case "read": return "book.fill"
        case "words": return "textformat"
        case "stress": return "ear.fill"
        case "melody": return "arrow.up.right"
        case "conversation": return "bubble.left.and.bubble.right.fill"
        case "listen": return "headphones"
        case "copy": return "doc.on.doc.fill"
        case "reframe": return "wand.and.stars"
        case "script": return "megaphone.fill"
        case "questions": return "target"
        default: return "sparkles"
        }
    }

    static func noteIcon(_ id: String) -> String {
        switch id {
        case "tries": return "arrow.counterclockwise"
        case "privacy": return "lock.fill"
        case "quiet": return "speaker.slash.fill"
        case "ai": return "sparkles"
        case "kept": return "checkmark.seal.fill"
        default: return "info.circle.fill"
        }
    }
}

/// Why the lesson can't start (locked level, exam not unlocked yet…).
private struct BlockedView: View {
    let blocked: S.LessonBlocked
    let close: () -> Void

    var body: some View {
        ScrollView {
            VStack(spacing: 18) {
                Mascot(mood: blocked.reason.rawValue == "graduated" ? .excited : .thinking, size: 110)
                    .padding(.top, 30)
                Text(blocked.title).font(.system(.title2, design: .rounded).weight(.heavy)).multilineTextAlignment(.center)
                Text(blocked.message).multilineTextAlignment(.center).foregroundStyle(Theme.muted)
                if let mastery = blocked.mastery {
                    Card {
                        ForEach(mastery.checks, id: \.label) { check in
                            Label(check.label, systemImage: check.met ? "checkmark.circle.fill" : "circle")
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(check.met ? Theme.good : Theme.ink)
                        }
                    }
                }
                BigButton(title: "Go back", action: close)
            }
            .padding()
        }
    }
}

/// The lesson is saved: a celebration, score, XP, streak, graduation and plan changes.
private struct ResultView: View {
    let mode: String
    let title: String
    let saved: S.SessionSaved
    let bestCombo: Int
    let close: () -> Void
    @State private var shownScore = 0.0
    @State private var shownXP = 0.0

    var body: some View {
        let outcome = saved.outcome
        let score = outcome.record.score
        let failedExam = mode == "exam" && outcome.record.passed == false
        let celebrate = outcome.graduated || outcome.goalJustReached || score >= 85
        ZStack {
            ScrollView {
                VStack(spacing: 18) {
                    Mascot(mood: failedExam ? .thinking : celebrate || score >= 65 ? .excited : .happy, size: 120)
                        .padding(.top, 36)
                        .popIn()
                    VStack(spacing: 6) {
                        Text(headline(score: score, graduated: outcome.graduated, failedExam: failedExam))
                            .font(.system(.largeTitle, design: .rounded).weight(.black))
                            .foregroundStyle(outcome.graduated ? Theme.goldDark : Theme.ink)
                            .multilineTextAlignment(.center)
                        if !title.isEmpty { Text(title).font(.headline).foregroundStyle(Theme.muted) }
                    }
                    .riseIn(delay: 0.1)
                    HStack(spacing: 10) {
                        tile("SCORE", "target", Theme.brand, value: "\(Int(shownScore))%", number: shownScore)
                        tile("XP", "bolt.fill", Theme.gold, value: "+\(Int(shownXP))", number: shownXP)
                        tile(outcome.streakAfter > outcome.streakBefore ? "STREAK UP" : "STREAK", "flame.fill", Theme.flame, value: "\(Int(outcome.streakAfter))", number: outcome.streakAfter)
                    }
                    .riseIn(delay: 0.2)
                    if outcome.goalJustReached {
                        banner("Daily goal reached!", icon: "star.fill", color: Theme.good).riseIn(delay: 0.3)
                    }
                    if bestCombo >= 3 {
                        banner("\(bestCombo) in a row: on fire!", icon: "flame.fill", color: Theme.flame).riseIn(delay: 0.35)
                    }
                    if !outcome.events.isEmpty {
                        Card {
                            Label("Your plan changed", systemImage: "map.fill").font(.system(.headline, design: .rounded).weight(.heavy)).foregroundStyle(Theme.violet)
                            ForEach(outcome.events, id: \.id) { event in
                                Text(event.reason).font(.subheadline)
                            }
                        }
                        .riseIn(delay: 0.4)
                    }
                }
                .padding(.horizontal, 20)
                .padding(.bottom, 20)
            }
            if celebrate {
                ConfettiBurst(trigger: 0).ignoresSafeArea()
            }
        }
        .safeAreaInset(edge: .bottom) {
            BigButton(title: "Continue", color: Theme.good, action: close)
                .padding(.horizontal, 20)
                .padding(.vertical, 12)
        }
        .sensoryFeedback(.success, trigger: celebrate) { _, now in now }
        .onAppear {
            withAnimation(.easeOut(duration: 1.1).delay(0.35)) {
                shownScore = score
                shownXP = outcome.xpGained
            }
        }
    }

    /// The same titles as the website.
    private func headline(score: Double, graduated: Bool, failedExam: Bool) -> String {
        if graduated { return "Level graduated!" }
        if failedExam { return "Not quite yet" }
        switch mode {
        case "review": return "Review complete!"
        case "booster": return "Boosted!"
        case "story": return "Chapter done!"
        case "roleplay": return "Great conversation!"
        case "checkup": return "Check-up done!"
        default: return score >= 85 ? "Great session!" : score >= 65 ? "Lesson complete!" : "Good effort, keep going!"
        }
    }

    private func tile(_ label: String, _ icon: String, _ color: Color, value: String, number: Double) -> some View {
        VStack(spacing: 0) {
            Text(label)
                .font(.system(size: 11, weight: .heavy))
                .tracking(0.8)
                .foregroundStyle(.white)
                .frame(maxWidth: .infinity)
                .padding(.vertical, 5)
                .background(color)
            HStack(spacing: 4) {
                Image(systemName: icon).font(.system(size: 15, weight: .heavy))
                Text(value)
                    .font(.system(.title2, design: .rounded).weight(.black))
                    .monospacedDigit()
                    .contentTransition(.numericText(value: number))
            }
            .foregroundStyle(color)
            .frame(maxWidth: .infinity)
            .padding(.vertical, 14)
            .background(Theme.surface)
        }
        .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(color, lineWidth: 2))
    }

    private func banner(_ text: String, icon: String, color: Color) -> some View {
        Label(text, systemImage: icon)
            .font(.system(.headline, design: .rounded).weight(.heavy))
            .foregroundStyle(color.shade(0.15))
            .frame(maxWidth: .infinity)
            .padding(.vertical, 12)
            .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(color.opacity(0.14)))
    }
}
