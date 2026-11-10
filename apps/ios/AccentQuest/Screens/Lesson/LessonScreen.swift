import AccentQuestAPI
import SwiftUI

/// One lesson, start to finish: built by the server (POST /v1/lessons), played item by item,
/// adapted (check-ups), saved (POST /v1/sessions), then the result.
@MainActor
@Observable
final class LessonRun {
    enum Phase {
        case loading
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
                phase = items.isEmpty ? .failed("This lesson has no items.") : .playing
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
        if item.adaptAfter == true, lesson?.adaptive == true, let more = try? await backend.adapt(results), !more.isEmpty {
            items.insert(contentsOf: more, at: index + 1)
        }
        if index + 1 < items.count {
            index += 1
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
            header
            switch run.phase {
            case .loading:
                Spacer()
                ProgressView("Building your lesson…")
                Spacer()
            case .blocked(let blocked):
                BlockedView(blocked: blocked) { dismiss() }
            case .failed(let message):
                Spacer()
                VStack(spacing: 16) {
                    ErrorBanner(message: message) { Task { await run.load(session.backend) } }
                    Button("Close") { dismiss() }
                }
                .padding()
                Spacer()
            case .playing:
                if let item = run.current {
                    ScrollView {
                        ItemView(item: item, run: run) { result in
                            Task { await run.complete(result, backend: session.backend) }
                        }
                        .id("\(run.index)-\(item.key)")
                        .padding()
                    }
                    .scrollDismissesKeyboard(.interactively)
                }
            case .saving:
                Spacer()
                ProgressView("Saving your progress…")
                Spacer()
            case .saved(let saved):
                ResultView(title: run.lesson?.title ?? "", saved: saved) {
                    session.state = saved.state
                    session.revision += 1
                    dismiss()
                }
            case .saveFailed(let message):
                Spacer()
                VStack(spacing: 16) {
                    Text("Couldn't save your answers").font(.title2.bold())
                    ErrorBanner(message: "\(message) Your answers are still here, so nothing is lost.") {
                        Task { await run.save(session.backend) }
                    }
                }
                .padding()
                Spacer()
            }
        }
        .background(Color(.systemBackground))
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

    private var header: some View {
        HStack(spacing: 14) {
            Button {
                if case .playing = run.phase, run.index > 0 { confirmQuit = true } else { dismiss() }
            } label: {
                Image(systemName: "xmark").font(.title3.bold()).foregroundStyle(.secondary)
            }
            .accessibilityLabel("Quit lesson")
            ProgressView(value: run.progress).tint(Theme.good)
            if run.mode == "exam" {
                Label("Exam", systemImage: "graduationcap.fill").font(.caption.bold()).foregroundStyle(.orange)
            } else if run.mode != "practice" {
                Text(run.mode.capitalized).font(.caption.bold()).foregroundStyle(Theme.violet)
            }
        }
        .padding(.horizontal)
        .padding(.vertical, 12)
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

/// Why the lesson can't start (locked level, exam not unlocked yet…).
private struct BlockedView: View {
    let blocked: S.LessonBlocked
    let close: () -> Void

    var body: some View {
        ScrollView {
            VStack(spacing: 18) {
                Image(systemName: blocked.reason.rawValue == "graduated" ? "graduationcap.fill" : blocked.reason.rawValue == "story-tomorrow" ? "calendar" : "lock.fill")
                    .font(.system(size: 44))
                    .foregroundStyle(.secondary)
                    .padding(.top, 40)
                Text(blocked.title).font(.title2.bold())
                Text(blocked.message).multilineTextAlignment(.center).foregroundStyle(.secondary)
                if let mastery = blocked.mastery {
                    Card {
                        ForEach(mastery.checks, id: \.label) { check in
                            Label(check.label, systemImage: check.met ? "checkmark.circle.fill" : "circle")
                                .foregroundStyle(check.met ? Theme.good : .primary)
                        }
                    }
                }
                BigButton(title: "Go back", action: close)
            }
            .padding()
        }
    }
}

/// The lesson is saved: score, XP, streak, graduation and plan changes.
private struct ResultView: View {
    let title: String
    let saved: S.SessionSaved
    let close: () -> Void

    var body: some View {
        let outcome = saved.outcome
        ScrollView {
            VStack(spacing: 18) {
                if outcome.graduated {
                    Label("Level graduated!", systemImage: "crown.fill")
                        .font(.title2.bold())
                        .foregroundStyle(.orange)
                        .padding(.top, 24)
                } else {
                    Text("Lesson complete").font(.title2.bold()).padding(.top, 24)
                }
                ScoreBadge(score: outcome.record.score, size: 120)
                Text(title).font(.headline).foregroundStyle(.secondary)
                HStack(spacing: 12) {
                    pill("bolt.fill", "+\(Int(outcome.xpGained)) XP", Theme.gold)
                    pill("flame.fill", "\(Int(outcome.streakAfter))-day streak", Theme.flame)
                }
                if outcome.goalJustReached {
                    Label("Daily goal reached!", systemImage: "target").font(.headline).foregroundStyle(Theme.good)
                }
                if !outcome.events.isEmpty {
                    Card {
                        Text("Your plan changed").font(.headline)
                        ForEach(outcome.events, id: \.id) { event in
                            Text(event.reason).font(.subheadline)
                        }
                    }
                }
                BigButton(title: "Continue", action: close).padding(.top, 8)
            }
            .padding()
        }
    }

    private func pill(_ icon: String, _ text: String, _ color: Color) -> some View {
        Label(text, systemImage: icon)
            .font(.subheadline.bold())
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .background(color.opacity(0.15), in: Capsule())
            .foregroundStyle(color)
    }
}
