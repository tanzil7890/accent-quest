import AccentQuestAPI
import SwiftUI

/// Learn: your day and the accent course — what's next and the level trail (GET /v1/home).
/// Today's quests cover lessons, review and a call with the tutor. Clear & Confident lives in the
/// Tutor tab; everything else to practise is in the Practice tab, and progress in Progress.
struct HomeScreen: View {
    @Environment(AppSession.self) private var session
    @State private var home: S.HomeView?
    @State private var error: String?
    @State private var lesson: LessonRequest?
    @State private var path: [String] = []
    @State private var sheet: LearnSheet?
    @State private var adding: S.HomeView.addablePayloadPayload?
    @State private var call: CallRequest?

    enum LearnSheet: String, Identifiable {
        case streak, quests
        var id: String { rawValue }
    }

    var body: some View {
        NavigationStack(path: $path) {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    if let error { ErrorBanner(message: error) { Task { await load() } } }
                    if let home {
                        content(home)
                    } else if error == nil {
                        VStack(spacing: 14) {
                            Mascot(mood: .thinking, size: 90)
                            ProgressView()
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.top, 120)
                    }
                }
                .padding(.horizontal, 18)
                .padding(.top, 10)
                .padding(.bottom, 40)
            }
            .background(Theme.canvas)
            .safeAreaInset(edge: .top, spacing: 0) {
                if let home { TopBar(home: home) { sheet = $0 } }
            }
            .toolbar(.hidden, for: .navigationBar)
            .refreshable { await load() }
            .task(id: session.revision) { await load() }
            .navigationDestination(for: String.self) { id in
                LevelScreen(levelId: id) { lesson = $0 }
            }
            .fullScreenCover(item: $lesson) { request in
                LessonScreen(request: request)
            }
            .fullScreenCover(item: $call) { CallScreen(request: $0) }
            .sheet(item: $sheet) { which in
                if let home {
                    Group {
                        switch which {
                        case .streak: StreakSheet(streak: home.streak)
                        case .quests:
                            if let course = course(home) {
                                QuestsSheet(home: home, course: course) { action in
                                    sheet = nil
                                    perform(action)
                                }
                            }
                        }
                    }
                    .presentationDetents([.medium, .large])
                    .presentationDragIndicator(.visible)
                }
            }
            .alert(
                adding.map { "Add \($0.name)?" } ?? "",
                isPresented: Binding(get: { adding != nil }, set: { if !$0 { adding = nil } }),
                presenting: adding
            ) { course in
                Button("Add course") { Task { await add(course.track.rawValue) } }
                Button("Not now", role: .cancel) {}
            } message: { course in
                Text("\(course.tagline). Your other course stays as it is, and you can switch any time.")
            }
        }
    }

    /// Learn is the accent course; Clear & Confident lives in the Tutor tab.
    private func course(_ home: S.HomeView) -> S.CourseView? {
        home.courses.first { $0.track == .accent }
    }

    @ViewBuilder
    private func content(_ home: S.HomeView) -> some View {
        if course(home) == nil {
            MascotSays(text: "Your Clear & Confident course is in the Tutor tab, with your calls.", mood: .happy, size: 56)
            SuggestionCard(title: "Open the Tutor", text: "Calls, your skills and the Clear & Confident path.", icon: "phone.bubble.fill", tint: Theme.flame) {
                session.tab = .tutor
            }
            if let accent = home.addable.first(where: { $0.track == .accent }) {
                SuggestionCard(title: "Add the \(accent.name) course", text: accent.tagline, icon: "waveform", tint: Theme.brand) { adding = accent }
            }
        }

        if let course = course(home) {
            if course.track == .accent, home.suggestCheckup {
                SuggestionCard(
                    title: "Personalize your course",
                    text: "A 6-minute check-up finds the sounds that matter most for you and orders your levels around them.",
                    icon: "stethoscope",
                    tint: Theme.violet
                ) {
                    lesson = LessonRequest(mode: "checkup", kind: "auto")
                }
            }
            UpNextCard(course: course) { perform($0) } quests: { sheet = .quests }
                .id(course.track.rawValue)
                .riseIn()
            if course.personalOrder {
                Label("Your trail is ordered from your check-up", systemImage: "sparkles")
                    .font(.footnote.weight(.heavy))
                    .foregroundStyle(Theme.violet)
                    .frame(maxWidth: .infinity)
                    .padding(.top, 4)
            }
            ForEach(course.path, id: \.id) { phase in
                PhaseTrail(phase: phase)
            }
        }
    }

    private func perform(_ action: S.Action) {
        if let request = action.lessonRequest {
            lesson = request
            return
        }
        switch action {
        case .level(let a): path.append(a.levelId)
        case .screen(let a): session.go(a.screen.rawValue)
        case .call(let a): call = CallRequest(topic: a.topic, title: a.topic == "daily" ? "Chat with \(home?.tutor?.name ?? session.tutorName)" : "Call")
        default: break
        }
    }

    private func add(_ track: String) async {
        do {
            try await session.addCourse(track)
        } catch {
            self.error = "Couldn't add the course. \(errorMessage(error))"
        }
    }

    private func load() async {
        do {
            home = try await session.backend.home()
            error = nil
        } catch {
            self.error = errorMessage(error)
        }
    }
}

// MARK: - Top bar

/// The buddy, then streak, XP and today's goal: small and always in view. Streak and goal open sheets.
private struct TopBar: View {
    let home: S.HomeView
    let open: (HomeScreen.LearnSheet) -> Void

    var body: some View {
        let goal = home.goal.target > 0 ? home.goal.today / home.goal.target : 0
        HStack(spacing: 8) {
            Mascot(mood: home.streak.practicedToday ? .excited : .happy, size: 34, idle: false)
            Text(home.name.isEmpty ? "Learn" : "Hi, \(home.name)")
                .font(.system(.headline, design: .rounded).weight(.heavy))
                .foregroundStyle(Theme.ink)
                .lineLimit(1)
            Spacer(minLength: 4)
            Button { open(.streak) } label: {
                StatPill(systemImage: "flame.fill", value: "\(Int(home.streak.days))", color: Theme.flame, dimmed: !home.streak.practicedToday)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("\(Int(home.streak.days)) day streak")
            StatPill(systemImage: "bolt.fill", value: "\(Int(home.xp))", color: Theme.gold)
                .accessibilityLabel("\(Int(home.xp)) XP")
            Button { open(.quests) } label: {
                ZStack {
                    ProgressRing(value: goal, color: Theme.good, done: Theme.gold, lineWidth: 5)
                    Image(systemName: goal >= 1 ? "star.fill" : "target")
                        .font(.system(size: 13, weight: .heavy))
                        .foregroundStyle(goal >= 1 ? Theme.gold : Theme.good)
                }
                .frame(width: 34, height: 34)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Today's goal: \(Int(min(home.goal.today, home.goal.target))) of \(Int(home.goal.target)) XP. Show today's quests")
        }
        .padding(.horizontal, 18)
        .padding(.vertical, 8)
        .background(.bar)
        .overlay(alignment: .bottom) { Rectangle().fill(Theme.line).frame(height: 2) }
    }
}

// MARK: - Courses

/// The one thing to do now: today's main button, with how today's quests are going.
private struct UpNextCard: View {
    let course: S.CourseView
    let perform: (S.Action) -> Void
    let quests: () -> Void

    var body: some View {
        let done = course.daily.quests.filter(\.done).count
        let total = course.daily.quests.count
        let color = Theme.course(course.track.rawValue)
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .top, spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("UP NEXT").font(.caption.weight(.heavy)).tracking(1).foregroundStyle(color)
                    Text(course.current?.title ?? "Keep your skills fresh")
                        .font(.system(.title2, design: .rounded).weight(.black))
                        .foregroundStyle(Theme.ink)
                    if let skill = course.current?.skill {
                        Text(skill).font(.subheadline).foregroundStyle(Theme.muted).lineLimit(2)
                    }
                }
                Spacer(minLength: 0)
                Mascot(mood: done == total && total > 0 ? .excited : .happy, size: 54)
            }
            Button(action: quests) {
                HStack(spacing: 8) {
                    Image(systemName: done == total && total > 0 ? "gift.fill" : "checklist")
                        .foregroundStyle(done == total && total > 0 ? Theme.gold : color)
                    Text(total > 0 ? "\(done) of \(total) daily quests done" : "Today's quests")
                        .font(.subheadline.weight(.bold))
                        .foregroundStyle(Theme.ink)
                    Spacer()
                    Image(systemName: "chevron.right").font(.caption.weight(.heavy)).foregroundStyle(Theme.muted)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 10)
                .background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(Theme.canvas))
            }
            .buttonStyle(.plain)
            BigButton(
                title: course.daily.cta.label,
                color: ctaColor(course.daily.cta.style.rawValue, course: color),
                systemImage: course.daily.cta.style.rawValue == "gold" ? "graduationcap.fill" : "play.fill"
            ) {
                perform(course.daily.cta.action)
            }
        }
        .padding(16)
        .background(RoundedRectangle(cornerRadius: 22, style: .continuous).fill(Theme.surface))
        .overlay(RoundedRectangle(cornerRadius: 22, style: .continuous).strokeBorder(color.opacity(0.35), lineWidth: 2))
        .background(RoundedRectangle(cornerRadius: 22, style: .continuous).fill(color.opacity(0.35)).offset(y: 4))
        .padding(.bottom, 4)
    }

    private func ctaColor(_ style: String, course: Color) -> Color {
        style == "gold" ? Theme.gold : style == "good" ? Theme.good : course
    }
}

// MARK: - Sheets

/// The streak: this week's flames and the best run.
private struct StreakSheet: View {
    let streak: S.StreakView

    var body: some View {
        VStack(spacing: 16) {
            Image(systemName: "flame.fill")
                .font(.system(size: 54, weight: .heavy))
                .foregroundStyle(streak.days > 0 ? Theme.flame : Theme.muted)
                .symbolEffect(.bounce, value: streak.days)
                .padding(.top, 24)
            Text("\(Int(streak.days))-day streak")
                .font(.system(.largeTitle, design: .rounded).weight(.black))
            Text(streak.message).font(.headline).foregroundStyle(Theme.muted).multilineTextAlignment(.center)
            WeekStrip(streak: streak)
            Text("Best streak: \(Int(streak.best)) day\(streak.best == 1 ? "" : "s")").font(.subheadline.weight(.bold)).foregroundStyle(Theme.muted)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 20)
        .frame(maxWidth: .infinity)
        .background(Theme.canvas)
    }
}

/// Today's quests for the course on screen, the goal, and the button to go.
private struct QuestsSheet: View {
    let home: S.HomeView
    let course: S.CourseView
    let perform: (S.Action) -> Void

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                HStack {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Today's quests").font(.system(.title2, design: .rounded).weight(.black))
                        Text("\(Int(min(home.goal.today, home.goal.target))) of \(Int(home.goal.target)) XP toward your daily goal")
                            .font(.subheadline)
                            .foregroundStyle(Theme.muted)
                    }
                    Spacer()
                    ZStack {
                        ProgressRing(value: home.goal.target > 0 ? home.goal.today / home.goal.target : 0, color: Theme.good, done: Theme.gold, lineWidth: 7)
                        Image(systemName: home.goal.today >= home.goal.target ? "star.fill" : "target")
                            .font(.title3.weight(.heavy))
                            .foregroundStyle(home.goal.today >= home.goal.target ? Theme.gold : Theme.good)
                    }
                    .frame(width: 56, height: 56)
                }
                .padding(.top, 20)
                DailyCard(course: course, perform: perform)
            }
            .padding(.horizontal, 18)
            .padding(.bottom, 20)
        }
        .background(Theme.canvas)
    }
}

/// The last seven days: a flame for each day practised.
private struct WeekStrip: View {
    let streak: S.StreakView

    var body: some View {
        Card(padding: 14) {
            HStack(spacing: 0) {
                ForEach(streak.week, id: \.day) { day in
                    VStack(spacing: 5) {
                        ZStack {
                            Circle()
                                .fill(day.active ? Theme.flame : Theme.line.opacity(0.6))
                                .overlay(Circle().strokeBorder(day.today ? Theme.flame.opacity(day.active ? 0 : 0.8) : .clear, lineWidth: 2.5))
                            if day.active {
                                Image(systemName: "flame.fill").font(.system(size: 15, weight: .bold)).foregroundStyle(.white)
                            }
                        }
                        .frame(width: 34, height: 34)
                        Text(day.weekday)
                            .font(.caption2.weight(.heavy))
                            .foregroundStyle(day.today ? Theme.flame : Theme.muted)
                    }
                    .frame(maxWidth: .infinity)
                }
            }
        }
    }
}

/// The course's daily quests and today's main button.
private struct DailyCard: View {
    let course: S.CourseView
    let perform: (S.Action) -> Void

    var body: some View {
        let done = course.daily.quests.filter(\.done).count
        let all = done == course.daily.quests.count
        Card {
            HStack {
                Text("\(course.emoji) \(course.name)").font(.system(.headline, design: .rounded).weight(.heavy))
                Spacer()
                Image(systemName: all ? "gift.fill" : "gift")
                    .font(.title3)
                    .foregroundStyle(all ? Theme.gold : Theme.muted)
                    .symbolEffect(.bounce, value: all)
                Text("\(done)/\(course.daily.quests.count)").font(.subheadline.weight(.heavy)).foregroundStyle(Theme.muted)
            }
            ForEach(course.daily.quests, id: \.label) { quest in
                HStack(spacing: 12) {
                    ZStack {
                        Circle().fill(color(quest.id.rawValue).opacity(quest.done ? 1 : 0.15))
                        Image(systemName: quest.done ? "checkmark" : icon(quest.id.rawValue))
                            .font(.system(size: 16, weight: .heavy))
                            .foregroundStyle(quest.done ? .white : color(quest.id.rawValue))
                    }
                    .frame(width: 40, height: 40)
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            Text(quest.label).font(.subheadline.weight(.bold)).foregroundStyle(quest.done ? Theme.muted : Theme.ink)
                            Spacer()
                            if let meta = quest.meta { Text(meta).font(.caption.weight(.heavy)).foregroundStyle(Theme.muted) }
                        }
                        ChunkyBar(value: quest.progress, color: quest.done ? Theme.good : Theme.gold, height: 12)
                    }
                }
                .padding(.vertical, 2)
            }
            BigButton(
                title: course.daily.cta.label,
                color: color(cta: course.daily.cta.style.rawValue),
                systemImage: course.daily.cta.style.rawValue == "gold" ? "graduationcap.fill" : "play.fill"
            ) {
                perform(course.daily.cta.action)
            }
            .padding(.top, 6)
        }
    }

    private func icon(_ id: String) -> String {
        switch id {
        case "xp": "bolt.fill"
        case "review": "arrow.triangle.2.circlepath"
        case "talk": "phone.fill"
        default: "mic.fill"
        }
    }

    private func color(_ id: String) -> Color {
        switch id {
        case "xp": Theme.gold
        case "review": Theme.good
        case "talk": Theme.violet
        default: Theme.brand
        }
    }
    private func color(cta style: String) -> Color { style == "gold" ? Theme.gold : style == "good" ? Theme.good : Theme.brand }
}

// MARK: - Suggestions

struct SuggestionCard: View {
    let title: String
    let text: String
    var icon = "sparkles"
    let tint: Color
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(alignment: .center, spacing: 14) {
                Image(systemName: icon)
                    .font(.system(size: 22, weight: .heavy))
                    .foregroundStyle(.white)
                    .frame(width: 50, height: 50)
                    .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(tint))
                    .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(tint.shade()).offset(y: 3))
                VStack(alignment: .leading, spacing: 3) {
                    Text(title).font(.system(.headline, design: .rounded).weight(.heavy)).foregroundStyle(Theme.ink)
                    Text(text).font(.subheadline).foregroundStyle(Theme.muted).multilineTextAlignment(.leading)
                }
                Spacer(minLength: 0)
                Image(systemName: "chevron.right").font(.subheadline.weight(.heavy)).foregroundStyle(tint)
            }
            .padding(14)
            .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).strokeBorder(tint.opacity(0.35), lineWidth: 2))
        }
        .buttonStyle(ChunkyButtonStyle(color: Theme.surface, shade: tint.opacity(0.35), foreground: Theme.ink, radius: 20, depth: 4))
    }
}

// MARK: - The level trail

/// One phase: a colored banner, then its levels on a winding trail.
struct PhaseTrail: View {
    let phase: S.PathPhase

    /// Gentle zig-zag so the path reads like a trail, not a list (as on the website).
    private static let offsets: [CGFloat] = [0, 1, 1.5, 1, 0, -1, -1.5, -1]

    var body: some View {
        let color = Theme.phase(phase.color)
        VStack(spacing: 0) {
            HStack(alignment: .center, spacing: 12) {
                VStack(alignment: .leading, spacing: 3) {
                    Text("PHASE \(Int(phase.number))").font(.caption.weight(.heavy)).tracking(1).foregroundStyle(.white.opacity(0.8))
                    Text(phase.title).font(.system(.title3, design: .rounded).weight(.heavy)).foregroundStyle(.white)
                    Text(phase.description).font(.subheadline.weight(.semibold)).foregroundStyle(.white.opacity(0.9))
                    if !phase.stillWorking.isEmpty {
                        Text("Still working on: \(phase.stillWorking.joined(separator: ", "))").font(.caption.weight(.heavy)).foregroundStyle(.white)
                    }
                }
                Spacer(minLength: 0)
                VStack(spacing: 0) {
                    Text("\(Int(phase.graduated))/\(Int(phase.total))").font(.system(.title3, design: .rounded).weight(.heavy))
                    Text("DONE").font(.system(size: 10, weight: .heavy))
                }
                .foregroundStyle(.white)
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
                .background(RoundedRectangle(cornerRadius: 14).fill(.white.opacity(0.2)))
            }
            .padding(16)
            .background(RoundedRectangle(cornerRadius: 22, style: .continuous).fill(color))
            .background(RoundedRectangle(cornerRadius: 22, style: .continuous).fill(color.shade()).offset(y: 5))
            .padding(.bottom, 5)
            .padding(.top, 14)

            VStack(spacing: 22) {
                ForEach(Array(phase.levels.enumerated()), id: \.element.id) { index, level in
                    NavigationLink(value: level.id) {
                        LevelNode(level: level, color: color)
                    }
                    .buttonStyle(NodePress())
                    .offset(x: Self.offsets[(Int(level.step) - 1) % Self.offsets.count] * 52)
                    .padding(.top, level.badge != nil && index > 0 ? 34 : 0)
                }
            }
            .padding(.top, phase.levels.first?.badge != nil ? 58 : 26)
            .padding(.bottom, 10)
        }
    }
}

/// A round level button: crown when graduated, lock when locked; the current one has a ring
/// (how close the exam is) and a bobbing bubble.
private struct LevelNode: View {
    let level: S.PathLevel
    let color: Color

    var body: some View {
        let status = level.status.rawValue
        let face = status == "graduated" ? Theme.gold : status == "locked" ? Color(light: 0xE4E6F0, dark: .tertiarySystemFill) : color
        VStack(spacing: 8) {
            ZStack {
                if status == "active" {
                    ProgressRing(value: level.progress, color: color, done: Theme.gold, lineWidth: 7)
                        .frame(width: 100, height: 100)
                }
                Circle()
                    .fill(status == "locked" ? Color(light: 0xCFD2E0, dark: .quaternarySystemFill) : face.shade())
                    .frame(width: 76, height: 76)
                    .offset(y: 6)
                Circle()
                    .fill(face)
                    .frame(width: 76, height: 76)
                    .overlay(alignment: .top) {
                        Capsule().fill(.white.opacity(status == "locked" ? 0 : 0.25)).frame(width: 34, height: 9).padding(.top, 9)
                    }
                Image(systemName: icon)
                    .font(.system(size: 32, weight: .heavy))
                    .foregroundStyle(status == "locked" ? Theme.muted : .white)
            }
            .frame(width: 104, height: 104)
            .overlay(alignment: .top) {
                if let badge = level.badge?.rawValue {
                    BadgeBubble(text: badge, gold: level.examUnlocked)
                        .fixedSize()
                        .offset(y: -44)
                        .bob(5)
                }
            }
            VStack(spacing: 2) {
                Text("LEVEL \(Int(level.step))").font(.system(size: 11, weight: .heavy)).tracking(0.8).foregroundStyle(Theme.muted)
                Text(level.title)
                    .font(.system(.subheadline, design: .rounded).weight(.heavy))
                    .foregroundStyle(status == "locked" ? Theme.muted : Theme.ink)
                    .multilineTextAlignment(.center)
                if level.focus {
                    Label("FOCUS", systemImage: "scope")
                        .font(.system(size: 10, weight: .heavy))
                        .foregroundStyle(Theme.flame)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 3)
                        .background(Capsule().fill(Theme.flame.opacity(0.12)))
                        .padding(.top, 2)
                }
            }
            .frame(maxWidth: 170)
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Level \(Int(level.step)): \(level.title), \(level.testOut ? "can test out" : status)")
    }

    private var icon: String {
        switch level.status.rawValue {
        case "graduated": return "crown.fill"
        case "locked": return "lock.fill"
        default: return level.examUnlocked ? "graduationcap.fill" : "mic.fill"
        }
    }
}

/// "START", "CONTINUE", "EXAM READY!" over the current level.
private struct BadgeBubble: View {
    let text: String
    let gold: Bool

    var body: some View {
        VStack(spacing: 0) {
            Text(text.uppercased())
                .font(.system(size: 13, weight: .heavy, design: .rounded))
                .tracking(0.5)
                .foregroundStyle(gold ? Theme.goldDark : Theme.brand)
                .padding(.horizontal, 12)
                .padding(.vertical, 7)
                .background(RoundedRectangle(cornerRadius: 12).fill(Theme.surface))
                .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(gold ? Theme.gold : Theme.line, lineWidth: 2))
            Triangle()
                .fill(gold ? Theme.gold : Theme.line)
                .frame(width: 14, height: 8)
        }
    }

    private struct Triangle: Shape {
        func path(in r: CGRect) -> Path {
            var p = Path()
            p.move(to: CGPoint(x: r.minX, y: r.minY))
            p.addLine(to: CGPoint(x: r.maxX, y: r.minY))
            p.addLine(to: CGPoint(x: r.midX, y: r.maxY))
            p.closeSubpath()
            return p
        }
    }
}

/// Level nodes squash a little when pressed.
private struct NodePress: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.94 : 1)
            .animation(.spring(response: 0.2, dampingFraction: 0.5), value: configuration.isPressed)
            .sensoryFeedback(.impact(flexibility: .soft), trigger: configuration.isPressed) { _, now in now }
    }
}
