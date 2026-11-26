import AccentQuestAPI
import SwiftUI

extension S.TopicCard: @retroactive Identifiable {}
extension S.TutorHomeView.coursesPayloadPayload: @retroactive Identifiable {}

// MARK: - Call history

/// Every call, newest first (GET /v1/tutor/calls).
extension View {
    /// Calls, their reports, phrases and memory, reachable from any tab's navigation stack.
    func tutorDestinations() -> some View {
        navigationDestination(for: TutorRoute.self) { route in
            switch route {
            case .report(let id): CallReportScreen(callId: id)
            case .history: CallHistoryScreen()
            case .phrases: PhrasesScreen()
            case .memory: TutorMemoryScreen()
            case .confidentPath: EmptyView()
            }
        }
    }
}

struct CallHistoryScreen: View {
    @Environment(AppSession.self) private var app
    @State private var calls: [S.CallListItem]?
    @State private var error: String?

    var body: some View {
        ScrollView {
            VStack(spacing: 10) {
                if let error { ErrorBanner(message: error) { Task { await load() } } }
                if let calls {
                    if calls.isEmpty {
                        MascotSays(text: "No calls yet. Your first one is a relaxed chat!", mood: .happy, size: 56).padding(.top, 40)
                    }
                    ForEach(calls, id: \.id) { c in
                        NavigationLink { CallReportScreen(callId: c.id) } label: { CallRow(call: c) }.buttonStyle(.plain)
                    }
                } else if error == nil {
                    ProgressView().padding(.top, 80)
                }
            }
            .padding(18)
        }
        .background(Theme.canvas)
        .navigationTitle("Your calls")
        .task(id: app.revision) { await load() }
        .refreshable { await load() }
    }

    private func load() async {
        do {
            calls = try await app.backend.tutorCalls().calls
            error = nil
        } catch {
            self.error = errorMessage(error)
        }
    }
}

// MARK: - Phrases

/// Phrases saved from calls, practised out loud on a spaced schedule: say it, get scored,
/// and it comes back later (sooner if it wasn't clear yet).
struct PhrasesScreen: View {
    @Environment(AppSession.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var list: S.PhraseList?
    @State private var error: String?
    @State private var index = 0
    @State private var result: S.SpeechScore?
    @State private var problem: String?
    @State private var reviewed = 0

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                if let error { ErrorBanner(message: error) { Task { await load() } } }
                if let list {
                    if index < list.due.count {
                        practice(list.due[index], of: list.due.count)
                    } else {
                        MascotSays(
                            text: reviewed > 0 ? "Nice work — \(reviewed) phrase\(reviewed == 1 ? "" : "s") reviewed. They'll come back when it's time." : "Nothing to review right now. New phrases arrive after each call.",
                            mood: .excited,
                            size: 56
                        )
                    }
                    if !list.all.isEmpty { all(list.all) }
                } else if error == nil {
                    ProgressView().frame(maxWidth: .infinity).padding(.top, 80)
                }
            }
            .padding(18)
        }
        .background(Theme.canvas)
        .navigationTitle("Your phrases")
        .task { await load() }
        .onDisappear {
            app.recorder.cancel()
            if reviewed > 0 { app.revision += 1 }
        }
    }

    private func practice(_ p: S.PhraseView, of total: Int) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("PHRASE \(index + 1) OF \(total)").font(.caption.weight(.heavy)).tracking(0.8).foregroundStyle(Theme.muted)
            VStack(alignment: .leading, spacing: 8) {
                Text(p.text).font(.system(.title2, design: .rounded).weight(.heavy)).foregroundStyle(Theme.ink)
                if let said = p.said {
                    HStack(spacing: 6) {
                        Text("Instead of").foregroundStyle(Theme.muted)
                        Text(said).strikethrough().foregroundStyle(Theme.bad)
                    }
                    .font(.subheadline.weight(.semibold))
                }
                if !p.note.isEmpty { Text(p.note).font(.subheadline).foregroundStyle(Theme.muted) }
                ModelButtons(text: p.text)
            }
            .padding(16)
            .panel(20)

            if let result {
                SpeechScoreCard(score: result)
                BigButton(title: "Next", color: Theme.good) {
                    self.result = nil
                    index += 1
                }
            } else {
                MicButton { Task { await say(p) } }
                if let problem { Text(problem).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.bad).frame(maxWidth: .infinity) }
                Button("Skip") { index += 1 }.font(.subheadline.weight(.heavy)).frame(maxWidth: .infinity)
            }
        }
    }

    private func all(_ phrases: [S.PhraseView]) -> some View {
        TutorSection("All saved phrases") {
            VStack(spacing: 0) {
                ForEach(phrases, id: \.id) { p in
                    HStack(alignment: .top, spacing: 10) {
                        Image(systemName: p.box >= 4 ? "checkmark.seal.fill" : "circle.dotted")
                            .foregroundStyle(p.box >= 4 ? Theme.good : Theme.muted)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(p.text).font(.subheadline.weight(.bold)).foregroundStyle(Theme.ink)
                            Text(p.due ? "Due now" : "Next: \(dayLabel(p.dueDay))").font(.caption).foregroundStyle(Theme.muted)
                        }
                        Spacer()
                        Menu {
                            Button("Delete", systemImage: "trash", role: .destructive) { Task { await delete(p) } }
                        } label: {
                            Image(systemName: "ellipsis").foregroundStyle(Theme.muted).frame(width: 30, height: 30)
                        }
                    }
                    .padding(.vertical, 10)
                    Divider()
                }
            }
            .padding(.horizontal, 14)
            .panel()
        }
    }

    private func say(_ p: S.PhraseView) async {
        problem = nil
        let outcome = await app.recorder.record(.phrase(.init(kind: .phrase, text: p.text)), backend: app.backend)
        switch outcome {
        case .accent(let score, _, _):
            result = score
            reviewed += 1
            _ = try? await app.backend.reviewPhrase(p.id, score: score.score)
        case .speaking:
            break
        case .failed(let message):
            problem = message
        }
    }

    private func delete(_ p: S.PhraseView) async {
        do {
            try await app.backend.deletePhrase(p.id)
            await load()
        } catch {
            self.error = errorMessage(error)
        }
    }

    private func load() async {
        do {
            list = try await app.backend.tutorPhrases()
            error = nil
        } catch {
            self.error = errorMessage(error)
        }
    }
}

// MARK: - Memory and goal

/// What the tutor remembers (short notes from calls, never recordings) and the learner's
/// goal. Every note can be deleted.
struct TutorMemoryScreen: View {
    @Environment(AppSession.self) private var app
    @State private var memory: S.TutorMemoryView?
    @State private var error: String?
    @State private var goal = ""
    @State private var hasDate = false
    @State private var date = Date().addingTimeInterval(7 * 86_400)
    @State private var saving = false
    @State private var confirmForget = false

    var body: some View {
        Form {
            if let error {
                SwiftUI.Section { ErrorBanner(message: error) }
            }
            SwiftUI.Section {
                TextField("e.g. Job interview at a bank", text: $goal, axis: .vertical)
                Toggle("It has a date", isOn: $hasDate)
                if hasDate { DatePicker("Date", selection: $date, in: Date()..., displayedComponents: .date) }
                Button(saving ? "Saving…" : "Save goal") { Task { await saveGoal() } }
                    .disabled(saving)
                    .fontWeight(.heavy)
            } header: {
                Text("What are you practising for?")
            } footer: {
                Text("\(memory?.tutor ?? app.tutorName) plans your calls around it, and rehearses with you as the date gets close.")
            }

            SwiftUI.Section {
                if let memory {
                    if memory.notes.isEmpty {
                        Text("Nothing yet. After each call, \(memory.tutor) keeps a few short notes — like your job or an upcoming event — so it can follow up next time.")
                            .foregroundStyle(Theme.muted)
                    }
                    ForEach(memory.notes, id: \.id) { note in
                        Text(note.text)
                            .swipeActions {
                                Button("Forget", role: .destructive) { Task { await forget(note.id) } }
                            }
                    }
                } else {
                    ProgressView()
                }
            } header: {
                Text("What \(memory?.tutor ?? app.tutorName) remembers")
            } footer: {
                Text("Notes are short text, never recordings. Swipe a note to delete it.")
            }

            if let memory, !memory.notes.isEmpty {
                SwiftUI.Section {
                    Button("Forget everything", role: .destructive) { confirmForget = true }
                }
            }
        }
        .navigationTitle("Memory & goal")
        .task { await load() }
        .alert("Forget every note?", isPresented: $confirmForget) {
            Button("Forget everything", role: .destructive) { Task { await forget("all") } }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Your calls and progress stay. This can't be undone.")
        }
    }

    private func load() async {
        do {
            let m = try await app.backend.tutorMemory()
            apply(m)
            error = nil
        } catch {
            self.error = errorMessage(error)
        }
    }

    private func apply(_ m: S.TutorMemoryView) {
        memory = m
        goal = m.goal?.text ?? ""
        if let d = m.goal?.date, let parsed = Self.day.date(from: d) {
            hasDate = true
            date = parsed
        } else {
            hasDate = false
        }
    }

    private func saveGoal() async {
        saving = true
        defer { saving = false }
        do {
            let text = goal.trimmingCharacters(in: .whitespacesAndNewlines)
            apply(try await app.backend.setGoal(String(text.prefix(200)), date: hasDate && !text.isEmpty ? Self.day.string(from: date) : nil))
            app.revision += 1
        } catch {
            self.error = errorMessage(error)
        }
    }

    private func forget(_ id: String) async {
        do {
            apply(try await app.backend.forgetNote(id))
            app.revision += 1
        } catch {
            self.error = errorMessage(error)
        }
    }

    private static let day: DateFormatter = {
        let f = DateFormatter()
        f.dateFormat = "yyyy-MM-dd"
        f.timeZone = .current
        return f
    }()
}

// MARK: - Courses

/// A course: its calls in order, and follow / stop following. While you follow it, today's call
/// is its next step.
struct CourseSheet: View {
    let course: S.TutorHomeView.coursesPayloadPayload
    let done: () -> Void
    @Environment(AppSession.self) private var app
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                HStack(spacing: 12) {
                    Image(systemName: course.icon.symbol)
                        .font(.system(size: 22, weight: .heavy))
                        .foregroundStyle(.white)
                        .frame(width: 50, height: 50)
                        .background(RoundedRectangle(cornerRadius: 14).fill(course.icon.color))
                    VStack(alignment: .leading, spacing: 2) {
                        Text(course.title).font(.system(.title2, design: .rounded).weight(.black))
                        Text(course.blurb).font(.subheadline).foregroundStyle(Theme.muted)
                    }
                }
                ChunkyBar(value: course.total > 0 ? course.done / course.total : 0, color: course.icon.color)
                VStack(alignment: .leading, spacing: 10) {
                    ForEach(Array(course.steps.enumerated()), id: \.offset) { i, step in
                        HStack(alignment: .top, spacing: 10) {
                            Image(systemName: step.done ? "checkmark.circle.fill" : "\(i + 1).circle")
                                .font(.title3)
                                .foregroundStyle(step.done ? Theme.good : Theme.muted)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(step.title).font(.system(.subheadline, design: .rounded).weight(.heavy))
                                Text(step.aim).font(.caption).foregroundStyle(Theme.muted)
                            }
                        }
                    }
                }
                if let error { ErrorBanner(message: error) }
                if course.active {
                    BigButton(title: "Stop following", color: Theme.muted, secondary: true) { Task { await follow("") } }
                } else if course.next != nil {
                    BigButton(title: "Follow this course", color: Theme.good, systemImage: "flag.fill") { Task { await follow(course.id) } }
                        .disabled(busy)
                    Text("Your daily call becomes the next step. You can stop any time; progress is kept.")
                        .font(.caption)
                        .foregroundStyle(Theme.muted)
                } else {
                    Label("Course complete — well done!", systemImage: "crown.fill").font(.headline).foregroundStyle(Theme.goldDark)
                }
            }
            .padding(22)
        }
    }

    private func follow(_ id: String) async {
        busy = true
        defer { busy = false }
        do {
            _ = try await app.backend.followCourse(id)
            done()
        } catch {
            self.error = errorMessage(error)
        }
    }
}

// MARK: - Call settings

/// How calls go: how the tutor corrects you, how fast it talks, and feedback during the call.
struct CallSettingsSheet: View {
    @State var settings: S.TutorSettings
    /// The sounds accent coaching would work on next (from the learner's progress).
    var sounds: [S.CoachTarget] = []
    let saved: () -> Void
    @Environment(AppSession.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Form {
                SwiftUI.Section {
                    Toggle(isOn: $settings.accent) {
                        Label("Accent coaching", systemImage: "mouth.fill")
                    }
                    if settings.accent, !sounds.isEmpty {
                        ForEach(sounds, id: \.id) { s in
                            VStack(alignment: .leading, spacing: 2) {
                                Text(s.name).font(.subheadline.weight(.bold))
                                Text(s.course.map { "Your level: \(Int($0)) · like \(s.example)" } ?? "Common for speakers of your language · like \(s.example)")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                        }
                    }
                } header: {
                    Text("Accent")
                } footer: {
                    Text(settings.accent
                        ? "Every call becomes accent practice too: Pip steers the chat toward words with your trickiest sounds, checks each one as you speak, and stops for a quick three-word practice when one slips."
                        : "Turn on to work on your accent in every call: your trickiest sounds are checked live, with quick practice when one slips.")
                }
                SwiftUI.Section {
                    Picker("Corrections", selection: $settings.corrections) {
                        Text("Gentle — on screen, the tutor models it").tag(S.TutorSettings.correctionsPayload.gentle)
                        Text("Correct me out loud").tag(S.TutorSettings.correctionsPayload.direct)
                        Text("Never interrupt me").tag(S.TutorSettings.correctionsPayload.screen)
                    }
                    .pickerStyle(.inline)
                    .labelsHidden()
                } header: {
                    Text("When you make a mistake")
                } footer: {
                    Text("Every correction is also on screen under your answer, and in the report.")
                }
                SwiftUI.Section {
                    Picker("Tutor's pace", selection: $settings.pace) {
                        Text("Normal").tag(S.TutorSettings.pacePayload.normal)
                        Text("Slower, simpler").tag(S.TutorSettings.pacePayload.slow)
                    }
                    .pickerStyle(.segmented)
                    Toggle("Feedback during the call", isOn: $settings.liveFeedback)
                } header: {
                    Text("During the call")
                } footer: {
                    Text("Turn feedback off to just talk; it's all in the report afterwards. You can change these in a call too.")
                }
                if let error {
                    SwiftUI.Section { ErrorBanner(message: error) }
                }
            }
            .navigationTitle("Call settings")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") { Task { await save() } }.fontWeight(.heavy)
                }
            }
        }
    }

    private func save() async {
        do {
            _ = try await app.backend.setTutorSettings(settings)
            saved()
            dismiss()
        } catch {
            self.error = errorMessage(error)
        }
    }
}

// MARK: - Mock interview

/// Before a mock interview: which job (or paste the job description).
struct InterviewSetup: View {
    let topic: S.TopicCard
    let start: (String) -> Void
    @State private var details = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(topic.title).font(.system(.title2, design: .rounded).weight(.black))
            Text(topic.ask?.label ?? "Tell me about it").font(.headline)
            TextField(topic.ask?.placeholder ?? "", text: $details, axis: .vertical)
                .lineLimit(4...10)
                .padding(12)
                .background(RoundedRectangle(cornerRadius: 14).fill(Theme.surface))
                .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(Theme.line, lineWidth: 2))
            Text("The interviewer asks questions for this exact role. Afterwards you get feedback on every answer.")
                .font(.caption)
                .foregroundStyle(Theme.muted)
            Spacer()
            BigButton(title: "Start the interview", color: Theme.good, systemImage: "phone.fill", disabled: details.trimmingCharacters(in: .whitespacesAndNewlines).count < 3) {
                start(String(details.trimmingCharacters(in: .whitespacesAndNewlines).prefix(3000)))
            }
        }
        .padding(22)
    }
}
