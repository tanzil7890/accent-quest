import AccentQuestAPI
import SwiftUI

/// Screens pushed inside the Tutor tab.
enum TutorRoute: Hashable {
    case report(String)
    case history
    case phrases
    case memory
    case confidentPath
}

/// The Tutor tab's sections, under today's call.
enum TutorPane: String, CaseIterable, Identifiable {
    case talk, courses, history
    var id: String { rawValue }

    var title: String {
        switch self {
        case .talk: "Talk"
        case .courses: "Courses"
        case .history: "History"
        }
    }
}

/// The Tutor tab (GET /v1/tutor): calls. Today's call sits on top (planned from the last calls);
/// then three sections:
///  - Talk: free talk, a mock interview, and real-life situations by shelf;
///  - Courses: the course you follow (step by step), other courses, the Clear & Confident path;
///  - History: your goal, recent calls with their reports, and what the tutor remembers.
/// What calls produce lives where it belongs: your level and skills in Progress, phrases and
/// mistakes to practise in Practice (each linked from here).
struct TutorScreen: View {
    @Environment(AppSession.self) private var app
    @AppStorage("tutor.pane") private var paneRaw = TutorPane.talk.rawValue
    @State private var home: S.TutorHomeView?
    @State private var error: String?
    @State private var call: CallRequest?
    @State private var asking: S.TopicCard?
    @State private var course: S.TutorHomeView.coursesPayloadPayload?
    @State private var lesson: LessonRequest?
    @State private var addingConfident = false
    @State private var showSettings = false
    @State private var shelf: S.TopicCategory?

    /// (The sections used to include Progress and Review: they open History now.)
    private var pane: TutorPane { TutorPane(rawValue: paneRaw) ?? (paneRaw == "progress" || paneRaw == "review" ? .history : .talk) }

    var body: some View {
        @Bindable var app = app
        NavigationStack(path: $app.tutorPath) {
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 14, pinnedViews: [.sectionHeaders]) {
                    if let error { ErrorBanner(message: error) { Task { await load() } }.padding(.horizontal, 18) }
                    if let home {
                        TodayCard(home: home, call: { start($0) }, setAccent: { await setAccent($0) })
                            .padding(.horizontal, 18)
                        SwiftUI.Section {
                            Group {
                                switch pane {
                                case .talk: talk(home)
                                case .courses: courses(home)
                                case .history: history(home)
                                }
                            }
                            .padding(.horizontal, 18)
                            .transition(.opacity)
                        } header: {
                            PaneBar(selection: Binding(get: { pane }, set: { paneRaw = $0.rawValue }))
                                .padding(.horizontal, 18)
                                .padding(.vertical, 8)
                                .background(Theme.canvas)
                        }
                    } else if error == nil {
                        VStack(spacing: 14) {
                            Mascot(mood: .thinking, size: 90)
                            ProgressView()
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.top, 120)
                    }
                }
                .padding(.top, 6)
                .padding(.bottom, 40)
                .animation(.easeInOut(duration: 0.2), value: paneRaw)
            }
            .background(Theme.canvas)
            .navigationTitle("Tutor")
            .toolbar {
                if let home {
                    ToolbarItem(placement: .topBarTrailing) {
                        StatPill(systemImage: "flame.fill", value: "\(Int(home.streak.days))", color: Theme.flame, dimmed: !home.streak.practicedToday)
                    }
                    ToolbarItem(placement: .topBarTrailing) {
                        Button { showSettings = true } label: { Image(systemName: "slider.horizontal.3") }
                            .accessibilityLabel("Call settings")
                    }
                }
            }
            .refreshable { await load() }
            .task(id: app.revision) { await load() }
            .navigationDestination(for: TutorRoute.self) { route in
                switch route {
                case .report(let id): CallReportScreen(callId: id)
                case .history: CallHistoryScreen()
                case .phrases: PhrasesScreen()
                case .memory: TutorMemoryScreen()
                case .confidentPath: ConfidentPathScreen(path: home?.confident?.path ?? [])
                }
            }
            .navigationDestination(for: String.self) { id in
                LevelScreen(levelId: id) { lesson = $0 }
            }
            .fullScreenCover(item: $call) { CallScreen(request: $0) }
            .fullScreenCover(item: $lesson) { LessonScreen(request: $0) }
            .sheet(item: $asking) { topic in
                InterviewSetup(topic: topic) { details in
                    asking = nil
                    call = CallRequest(topic: topic.id, details: details, title: topic.title, settings: home?.settings)
                }
                .presentationDetents([.medium, .large])
            }
            .sheet(item: $course) { c in
                CourseSheet(course: c) {
                    course = nil
                    Task { await load() }
                }
                .presentationDetents([.medium, .large])
            }
            .sheet(isPresented: $showSettings) {
                if let settings = home?.settings {
                    CallSettingsSheet(settings: settings, sounds: home?.accent.sounds ?? []) { Task { await load() } }
                        .presentationDetents([.medium, .large])
                }
            }
            .alert("Add Clear & Confident?", isPresented: $addingConfident) {
                Button("Add course") { Task { try? await app.addCourse("confident"); await load() } }
                Button("Not now", role: .cancel) {}
            } message: {
                Text("Speak clearly, concisely and with authority. Its levels appear in Courses, next to your calls.")
            }
        }
    }

    // MARK: Talk

    @ViewBuilder
    private func talk(_ h: S.TutorHomeView) -> some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 12) {
                ForEach(h.quick.filter { $0.id != "daily" }, id: \.id) { t in
                    TopicTile(topic: t, wide: true) { start(t) }
                }
            }
            TutorSection("Real-life situations") {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ShelfChip(title: "All", selected: shelf == nil) { shelf = nil }
                        ForEach(h.categories, id: \.id) { c in
                            ShelfChip(title: c.title, selected: shelf == c.id) { shelf = c.id }
                        }
                    }
                    .padding(.vertical, 2)
                }
                .scrollClipDisabled()
                LazyVGrid(columns: [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)], spacing: 12) {
                    ForEach(h.topics.filter { shelf == nil || $0.category == shelf }, id: \.id) { t in
                        TopicTile(topic: t, wide: false) { start(t) }
                    }
                }
                .animation(.spring(response: 0.35, dampingFraction: 0.85), value: shelf)
            }
        }
    }

    // MARK: Courses

    @ViewBuilder
    private func courses(_ h: S.TutorHomeView) -> some View {
        let active = h.courses.first { $0.active }
        VStack(alignment: .leading, spacing: 16) {
            if let active {
                ActiveCourseCard(course: active) { step in
                    call = CallRequest(topic: step.topic, title: step.title, settings: h.settings)
                } manage: {
                    course = active
                }
            } else {
                MascotSays(text: "Pick a course and each call becomes its next step — like lessons, but spoken.", mood: .happy, size: 50)
            }
            TutorSection(active == nil ? "Courses" : "Other courses") {
                VStack(spacing: 10) {
                    ForEach(h.courses.filter { !$0.active }, id: \.id) { c in
                        CourseRow(course: c) { course = c }
                    }
                }
            }
            TutorSection("Clear & Confident") {
                if let confident = h.confident {
                    ConfidentCard(confident: confident)
                } else {
                    SuggestionCard(
                        title: "Add Clear & Confident",
                        text: "Lead with your point, cut filler words and sound sure of yourself.",
                        icon: "target",
                        tint: Theme.flame
                    ) { addingConfident = true }
                }
            }
        }
    }

    // MARK: History

    @ViewBuilder
    private func history(_ h: S.TutorHomeView) -> some View {
        VStack(alignment: .leading, spacing: 16) {
            if let level = h.level {
                // The level and skills live in Progress, with everything else you've measured.
                Button { app.tab = .progress } label: {
                    HStack(spacing: 12) {
                        Text(level.id)
                            .font(.system(.headline, design: .rounded).weight(.black))
                            .foregroundStyle(.white)
                            .frame(width: 44, height: 44)
                            .background(Circle().fill(Theme.brand))
                        VStack(alignment: .leading, spacing: 2) {
                            Text("\(level.name) · \(Int(level.overall))/100").font(.system(.headline, design: .rounded).weight(.heavy)).foregroundStyle(Theme.ink)
                            Text("Your speaking level and skills are in Progress").font(.subheadline).foregroundStyle(Theme.muted)
                        }
                        Spacer()
                        Image(systemName: "chevron.right").foregroundStyle(Theme.muted)
                    }
                    .padding(12)
                    .panel()
                }
                .buttonStyle(.plain)
            }
            if h.phrases.total > 0 || !h.review.mistakes.isEmpty {
                // Phrases and mistakes from calls are practised in Practice.
                SuggestionCard(
                    title: h.phrases.due > 0 ? "\(Int(h.phrases.due)) phrase\(h.phrases.due == 1 ? "" : "s") to practise" : "Practise what came up",
                    text: "Phrases and mistakes from your calls are in Practice.",
                    icon: "dumbbell.fill",
                    tint: Theme.good
                ) { app.go(h.phrases.due > 0 ? "phrases" : "roleplays") }
            }
            GoalRow(goal: h.goal) { app.tutorPath.append(TutorRoute.memory) }
            TutorSection("Recent calls") {
                if h.recent.isEmpty {
                    Text("Your calls and their reports will be here.").font(.subheadline).foregroundStyle(Theme.muted)
                } else {
                    VStack(spacing: 10) {
                        ForEach(h.recent, id: \.id) { c in
                            NavigationLink(value: TutorRoute.report(c.id)) { CallRow(call: c) }.buttonStyle(.plain)
                        }
                        NavigationLink(value: TutorRoute.history) {
                            Text("All calls").font(.subheadline.weight(.heavy)).frame(maxWidth: .infinity).padding(.vertical, 6)
                        }
                    }
                }
            }
            NavigationLink(value: TutorRoute.memory) {
                HStack(spacing: 12) {
                    Mascot(mood: .happy, size: 40, idle: false)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("What \(h.tutor.name) remembers").font(.system(.headline, design: .rounded).weight(.heavy)).foregroundStyle(Theme.ink)
                        Text(h.notes > 0 ? "\(Int(h.notes)) notes from your calls · see or delete them" : "Notes from your calls appear here").font(.subheadline).foregroundStyle(Theme.muted)
                    }
                    Spacer()
                    Image(systemName: "chevron.right").foregroundStyle(Theme.muted)
                }
                .padding(14)
                .panel()
            }
            .buttonStyle(.plain)
        }
    }

    private func start(_ topic: S.TopicCard) {
        guard let home else { return }
        if topic.ask != nil {
            asking = topic
            return
        }
        guard home.available, home.minutes.left > 0 else { return }
        call = CallRequest(topic: topic.id, details: nil, title: topic.id == "daily" ? "Chat with \(home.tutor.name)" : topic.title, settings: home.settings)
    }

    /// Accent coaching on or off, saved with the learner's call settings.
    private func setAccent(_ on: Bool) async {
        guard var settings = home?.settings else { return }
        settings.accent = on
        do {
            _ = try await app.backend.setTutorSettings(settings)
            await load()
        } catch {
            self.error = errorMessage(error)
        }
    }

    private func load() async {
        do {
            let h = try await app.backend.tutor()
            home = h
            app.tutorName = h.tutor.name
            error = nil
        } catch {
            self.error = errorMessage(error)
        }
    }
}

// MARK: - The section switcher

/// The sections as one bar of pills; the selected one is filled. Stays at the top while scrolling.
private struct PaneBar: View {
    @Binding var selection: TutorPane
    @Namespace private var pill

    var body: some View {
        HStack(spacing: 4) {
            ForEach(TutorPane.allCases) { pane in
                let on = selection == pane
                Button {
                    withAnimation(.spring(response: 0.3, dampingFraction: 0.85)) { selection = pane }
                } label: {
                    Text(pane.title)
                        .font(.system(.subheadline, design: .rounded).weight(.heavy))
                        .lineLimit(1)
                        .minimumScaleFactor(0.75)
                    .foregroundStyle(on ? .white : Theme.muted)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 9)
                    .background {
                        if on { Capsule().fill(Theme.brand).matchedGeometryEffect(id: "pill", in: pill) }
                    }
                    .contentShape(Capsule())
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(on ? .isSelected : [])
            }
        }
        .padding(4)
        .background(Capsule().fill(Theme.surface))
        .overlay(Capsule().strokeBorder(Theme.line, lineWidth: 2))
    }
}

private struct ShelfChip: View {
    let title: String
    let selected: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.system(.subheadline, design: .rounded).weight(.heavy))
                .foregroundStyle(selected ? .white : Theme.ink)
                .padding(.horizontal, 14)
                .padding(.vertical, 7)
                .background(Capsule().fill(selected ? Theme.ink : Theme.surface))
                .overlay(Capsule().strokeBorder(selected ? .clear : Theme.line, lineWidth: 2))
        }
        .buttonStyle(.plain)
    }
}

// MARK: - Today's call

private struct TodayCard: View {
    let home: S.TutorHomeView
    let call: (S.TopicCard) -> Void
    /// Accent coaching on or off (saved to the learner's call settings).
    let setAccent: (Bool) async -> Void
    @State private var accentOn: Bool?

    var body: some View {
        let plan = home.plan
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(plan.course.map { "STEP \(Int($0.step) + 1) OF \(Int($0.total)) · \($0.title.uppercased())" } ?? "TODAY'S CALL")
                        .font(.caption.weight(.heavy))
                        .tracking(0.8)
                        .opacity(0.85)
                    Text(plan.topic.id == "daily" ? "Chat with \(home.tutor.name)" : plan.topic.title).font(.system(.title2, design: .rounded).weight(.black))
                    Text(plan.reason).font(.subheadline.weight(.semibold)).opacity(0.92)
                }
                Spacer(minLength: 8)
                Mascot(mood: .excited, size: 52)
                    .padding(8)
                    .background(Circle().fill(.white.opacity(0.9)))
            }
            HStack(alignment: .top, spacing: 8) {
                Image(systemName: "scope")
                VStack(alignment: .leading, spacing: 2) {
                    Text("Focus: \(plan.focus.label)").font(.subheadline.weight(.heavy))
                    Text(plan.focus.tip).font(.caption.weight(.semibold)).opacity(0.9)
                    if let fix = plan.fix {
                        Text("Also from last call: \(fix)").font(.caption.weight(.heavy)).opacity(0.92).padding(.top, 2)
                    }
                }
            }
            .padding(10)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(RoundedRectangle(cornerRadius: 14).fill(.white.opacity(0.16)))

            accentRow

            if !home.available {
                Text("Calls need speech scoring, the voice and the AI on the server.").font(.caption.weight(.bold))
            } else if home.minutes.left <= 0 {
                Text("You've used today's \(Int(home.minutes.limit)) minutes. Come back tomorrow!").font(.caption.weight(.bold))
            }
            HStack(spacing: 10) {
                Button { call(plan.topic) } label: {
                    HStack(spacing: 8) {
                        Image(systemName: "phone.fill")
                        Text("CALL \(home.tutor.name.uppercased())").tracking(0.6)
                    }
                    .font(.system(.headline, design: .rounded).weight(.heavy))
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 14)
                }
                .buttonStyle(ChunkyButtonStyle(color: Theme.good))
                .disabled(!home.available || home.minutes.left <= 0)
                VStack(spacing: 0) {
                    Text("\(Int(home.minutes.left))").font(.system(.title3, design: .rounded).weight(.black)).monospacedDigit()
                    Text("MIN LEFT").font(.system(size: 9, weight: .heavy))
                }
                .frame(width: 62)
                .padding(.vertical, 8)
                .background(RoundedRectangle(cornerRadius: 14).fill(.white.opacity(0.16)))
                .accessibilityLabel("\(Int(home.minutes.left)) of \(Int(home.minutes.limit)) minutes left today")
            }
        }
        .foregroundStyle(.white)
        .padding(16)
        .background(RoundedRectangle(cornerRadius: 24, style: .continuous).fill(LinearGradient(colors: [Theme.brand, Theme.violet], startPoint: .topLeading, endPoint: .bottomTrailing)))
        .background(RoundedRectangle(cornerRadius: 24, style: .continuous).fill(Theme.violetDark).offset(y: 5))
        .padding(.bottom, 5)
    }

    /// Accent coaching: a switch, and the sounds this call will work on.
    private var accentRow: some View {
        let on = accentOn ?? home.accent.on
        let sounds = home.accent.sounds.map(\.name)
        return HStack(spacing: 10) {
            Image(systemName: "mouth.fill").font(.subheadline)
            VStack(alignment: .leading, spacing: 2) {
                Text("Accent coaching").font(.subheadline.weight(.heavy))
                Text(on
                    ? (sounds.isEmpty ? "\(home.tutor.name) will find your trickiest sounds as you talk" : "Sounds today: \(sounds.joined(separator: " · "))")
                    : "Work on your accent while you chat")
                    .font(.caption.weight(.semibold))
                    .opacity(0.9)
            }
            Spacer(minLength: 8)
            Toggle("Accent coaching", isOn: Binding(get: { on }, set: { value in
                accentOn = value
                Task { await setAccent(value) }
            }))
            .labelsHidden()
            .tint(Theme.good)
        }
        .padding(10)
        .background(RoundedRectangle(cornerRadius: 14).fill(.white.opacity(0.16)))
    }
}

// MARK: - Level and skills

private struct GoalRow: View {
    let goal: S.TutorHomeView.goalPayload?
    let edit: () -> Void

    var body: some View {
        Button(action: edit) {
            HStack(spacing: 12) {
                Image(systemName: "flag.checkered")
                    .font(.system(size: 20, weight: .heavy))
                    .foregroundStyle(.white)
                    .frame(width: 44, height: 44)
                    .background(RoundedRectangle(cornerRadius: 12).fill(Theme.flame))
                VStack(alignment: .leading, spacing: 2) {
                    if let goal {
                        Text(goal.text).font(.system(.headline, design: .rounded).weight(.heavy)).foregroundStyle(Theme.ink)
                        Text(daysText(goal.daysLeft)).font(.subheadline).foregroundStyle(Theme.muted)
                    } else {
                        Text("Practising for something?").font(.system(.headline, design: .rounded).weight(.heavy)).foregroundStyle(Theme.ink)
                        Text("Add your goal and date — calls will rehearse for it.").font(.subheadline).foregroundStyle(Theme.muted)
                    }
                }
                Spacer()
                Image(systemName: "pencil").foregroundStyle(Theme.muted)
            }
            .padding(12)
            .panel()
        }
        .buttonStyle(.plain)
    }

    private func daysText(_ days: Double?) -> String {
        guard let days else { return "Your goal" }
        switch Int(days) {
        case ..<0: return "This date has passed — update your goal?"
        case 0: return "Today — good luck!"
        case 1: return "Tomorrow"
        case let d: return "In \(d) days"
        }
    }
}

// MARK: - Topics, courses, calls, review

private struct TopicTile: View {
    let topic: S.TopicCard
    let wide: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Image(systemName: topic.icon.symbol)
                        .font(.system(size: 17, weight: .heavy))
                        .foregroundStyle(.white)
                        .frame(width: 36, height: 36)
                        .background(RoundedRectangle(cornerRadius: 10).fill(topic.icon.color))
                    Spacer()
                    if topic.confident { Image(systemName: "target").font(.caption.weight(.heavy)).foregroundStyle(Theme.flame) }
                }
                Text(topic.title).font(.system(.subheadline, design: .rounded).weight(.heavy)).foregroundStyle(Theme.ink).lineLimit(2)
                Text(topic.blurb).font(.caption).foregroundStyle(Theme.muted).lineLimit(2).multilineTextAlignment(.leading)
            }
            .frame(maxWidth: .infinity, minHeight: wide ? 0 : 118, alignment: .topLeading)
            .padding(12)
        }
        .buttonStyle(ChunkyButtonStyle(color: Theme.surface, shade: Theme.line, foreground: Theme.ink, radius: 18, depth: 4))
        .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(Theme.line, lineWidth: 2).padding(.bottom, 4))
    }
}

/// The course being followed: every step, done ones ticked, the next one ready to call.
private struct ActiveCourseCard: View {
    let course: S.TutorHomeView.coursesPayloadPayload
    let start: (S.TutorHomeView.coursesPayloadPayload.stepsPayloadPayload) -> Void
    let manage: () -> Void

    var body: some View {
        let next = course.steps.firstIndex { !$0.done }
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                Image(systemName: course.icon.symbol)
                    .font(.system(size: 18, weight: .heavy))
                    .foregroundStyle(.white)
                    .frame(width: 42, height: 42)
                    .background(RoundedRectangle(cornerRadius: 12).fill(course.icon.color))
                VStack(alignment: .leading, spacing: 2) {
                    Text("FOLLOWING").font(.caption2.weight(.heavy)).tracking(0.8).foregroundStyle(Theme.goodDark)
                    Text(course.title).font(.system(.headline, design: .rounded).weight(.heavy))
                }
                Spacer()
                Button("Manage", action: manage).font(.subheadline.weight(.heavy))
            }
            ChunkyBar(value: course.total > 0 ? course.done / course.total : 0, color: course.icon.color, height: 10)
            VStack(spacing: 0) {
                ForEach(Array(course.steps.enumerated()), id: \.offset) { i, step in
                    HStack(alignment: .top, spacing: 12) {
                        ZStack {
                            Circle().fill(step.done ? Theme.good : i == next ? course.icon.color : Theme.line).frame(width: 28, height: 28)
                            if step.done {
                                Image(systemName: "checkmark").font(.caption.weight(.black)).foregroundStyle(.white)
                            } else {
                                Text("\(i + 1)").font(.caption.weight(.black)).foregroundStyle(i == next ? .white : Theme.muted)
                            }
                        }
                        VStack(alignment: .leading, spacing: 2) {
                            Text(step.title).font(.system(.subheadline, design: .rounded).weight(.heavy)).foregroundStyle(step.done ? Theme.muted : Theme.ink)
                            Text(step.aim).font(.caption).foregroundStyle(Theme.muted)
                            if i == next {
                                Button { start(step) } label: {
                                    Label("Start this call", systemImage: "phone.fill")
                                        .font(.system(.subheadline, design: .rounded).weight(.heavy))
                                        .padding(.horizontal, 14)
                                        .padding(.vertical, 8)
                                }
                                .buttonStyle(ChunkyButtonStyle(color: Theme.good, radius: 12, depth: 3))
                                .padding(.top, 4)
                            }
                        }
                        Spacer(minLength: 0)
                    }
                    .padding(.vertical, 8)
                }
            }
            if next == nil {
                Label("Course complete — well done!", systemImage: "crown.fill").font(.subheadline.weight(.heavy)).foregroundStyle(Theme.goldDark)
            }
        }
        .padding(16)
        .panel(20)
    }
}

private struct CourseRow: View {
    let course: S.TutorHomeView.coursesPayloadPayload
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 12) {
                Image(systemName: course.icon.symbol)
                    .font(.system(size: 17, weight: .heavy))
                    .foregroundStyle(.white)
                    .frame(width: 42, height: 42)
                    .background(RoundedRectangle(cornerRadius: 12).fill(course.icon.color))
                VStack(alignment: .leading, spacing: 3) {
                    Text(course.title).font(.system(.subheadline, design: .rounded).weight(.heavy)).foregroundStyle(Theme.ink)
                    Text(course.blurb).font(.caption).foregroundStyle(Theme.muted).lineLimit(2).multilineTextAlignment(.leading)
                    Text("\(Int(course.done))/\(Int(course.total)) calls").font(.caption2.weight(.heavy)).foregroundStyle(Theme.muted)
                }
                Spacer()
                Image(systemName: "chevron.right").font(.caption.weight(.heavy)).foregroundStyle(Theme.muted)
            }
            .padding(12)
            .panel()
        }
        .buttonStyle(.plain)
    }
}

/// The Clear & Confident level path in short: where you are, and the way in.
private struct ConfidentCard: View {
    let confident: S.TutorHomeView.confidentPayload

    var body: some View {
        let next = confident.path.flatMap(\.levels).first { $0.status == .active }
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                Image(systemName: "target")
                    .font(.system(size: 20, weight: .heavy))
                    .foregroundStyle(.white)
                    .frame(width: 44, height: 44)
                    .background(RoundedRectangle(cornerRadius: 12).fill(Theme.flame))
                VStack(alignment: .leading, spacing: 2) {
                    Text(next.map { "Level \(Int($0.step)): \($0.title)" } ?? "Every level done!")
                        .font(.system(.headline, design: .rounded).weight(.heavy))
                    Text("\(Int(confident.graduated)) of \(Int(confident.total)) levels · your calls measure these skills too")
                        .font(.caption)
                        .foregroundStyle(Theme.muted)
                }
            }
            ChunkyBar(value: confident.total > 0 ? confident.graduated / confident.total : 0, color: Theme.flame, height: 10)
            HStack(spacing: 10) {
                if let next {
                    NavigationLink(value: next.id) {
                        Text("CONTINUE").font(.system(.subheadline, design: .rounded).weight(.heavy)).frame(maxWidth: .infinity).padding(.vertical, 11)
                    }
                    .buttonStyle(ChunkyButtonStyle(color: Theme.flame, radius: 14, depth: 4))
                }
                NavigationLink(value: TutorRoute.confidentPath) {
                    Text("SEE THE PATH").font(.system(.subheadline, design: .rounded).weight(.heavy)).frame(maxWidth: .infinity).padding(.vertical, 11)
                }
                .buttonStyle(ChunkyButtonStyle(color: Theme.surface, shade: Theme.line, foreground: Theme.flame, radius: 14, depth: 4))
            }
        }
        .padding(14)
        .panel()
    }
}

struct CallRow: View {
    let call: S.CallListItem

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: call.topic.icon.symbol)
                .font(.system(size: 16, weight: .heavy))
                .foregroundStyle(.white)
                .frame(width: 40, height: 40)
                .background(RoundedRectangle(cornerRadius: 11).fill(call.topic.icon.color))
            VStack(alignment: .leading, spacing: 2) {
                Text(call.topic.title).font(.system(.subheadline, design: .rounded).weight(.heavy)).foregroundStyle(Theme.ink)
                Text("\(dayLabel(call.day)) · \(clock(call.seconds))").font(.caption.weight(.semibold)).foregroundStyle(Theme.muted)
            }
            Spacer()
            if call.status == .processing {
                ProgressView().controlSize(.small)
            } else if let overall = call.overall {
                VStack(spacing: 0) {
                    Text(call.level ?? "").font(.caption2.weight(.heavy)).foregroundStyle(Theme.muted)
                    Text("\(Int(overall))").font(.system(.headline, design: .rounded).weight(.black)).foregroundStyle(Theme.tone(overall))
                }
            }
            Image(systemName: "chevron.right").font(.caption.weight(.heavy)).foregroundStyle(Theme.muted)
        }
        .padding(12)
        .panel()
    }
}

/// "Today", "Yesterday" or "Mon 14 Sep" for a YYYY-MM-DD day.
func dayLabel(_ day: String) -> String {
    let f = DateFormatter()
    f.dateFormat = "yyyy-MM-dd"
    f.timeZone = .current
    guard let date = f.date(from: day) else { return day }
    if Calendar.current.isDateInToday(date) { return "Today" }
    if Calendar.current.isDateInYesterday(date) { return "Yesterday" }
    return date.formatted(.dateTime.weekday(.abbreviated).day().month(.abbreviated))
}

/// The whole Clear & Confident level path (from the Tutor tab).
struct ConfidentPathScreen: View {
    let path: [S.PathPhase]

    var body: some View {
        ScrollView {
            VStack(spacing: 0) {
                ForEach(path, id: \.id) { PhaseTrail(phase: $0) }
            }
            .padding(.horizontal, 18)
            .padding(.bottom, 40)
        }
        .background(Theme.canvas)
        .navigationTitle("Clear & Confident")
    }
}
