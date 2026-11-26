import AccentQuestAPI
import Charts
import SwiftUI

/// Progress: am I improving? One place for everything (GET /v1/progress): the speaking level
/// and skills from calls with the tutor, every sound and speaking area measured from all practice
/// (lessons, check-ups, boosters and calls), each course's levels and lesson scores, and the
/// weekly report, plan and call history. Totals and badges are in Profile.
struct ProgressScreen: View {
    @Environment(AppSession.self) private var session
    @State private var progress: S.ProgressView?
    @State private var error: String?
    @State private var call: CallRequest?
    @State private var allSounds = false

    var body: some View {
        @Bindable var session = session
        NavigationStack(path: $session.progressPath) {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    if let error { ErrorBanner(message: error) { Task { await load() } } }
                    if let progress {
                        content(progress)
                    } else if error == nil {
                        Mascot(mood: .thinking, size: 90).frame(maxWidth: .infinity).padding(.top, 100)
                    }
                }
                .padding(.horizontal, 18)
                .padding(.bottom, 32)
            }
            .background(Theme.canvas)
            .navigationTitle("Progress")
            .refreshable { await load() }
            .task(id: session.revision) { await load() }
            .navigationDestination(for: ProgressRoute.self) { route in
                switch route {
                case .plan: PlanScreen()
                case .report: ReportScreen()
                case .calls: CallHistoryScreen()
                }
            }
            .fullScreenCover(item: $call) { CallScreen(request: $0) }
        }
    }

    @ViewBuilder
    private func content(_ p: S.ProgressView) -> some View {
        if let speaking = p.speaking {
            if let level = speaking.level {
                LevelCard(level: SpeakingLevel(level), skills: speaking.skills)
                if speaking.history.count > 1 { LevelHistory(points: speaking.history.map { ($0.day, $0.overall) }) }
            } else {
                SuggestionCard(
                    title: "Get your speaking level",
                    text: "A 5-minute call with \(speaking.tutor) gives you a level and scores five skills: pronunciation, fluency, grammar, vocabulary and confidence.",
                    icon: "phone.fill",
                    tint: Theme.violet
                ) { call = CallRequest(topic: "daily", title: "Chat with \(speaking.tutor)") }
            }
        }

        SoundsCard(sounds: p.sounds, showAll: $allSounds, hasPlan: session.tracks.contains("accent")) { session.open(.plan) }

        ForEach(p.courses, id: \.track) { course in
            CourseSummary(course: course, color: Theme.course(course.track.rawValue))
        }

        links(p)
    }

    /// The weekly report, the plan (accent course) and every call.
    private func links(_ p: S.ProgressView) -> some View {
        VStack(spacing: 0) {
            link(ProgressRoute.report, "doc.text.fill", Theme.brand, "Weekly report", "Your wins, this week vs. last, and what's next")
            if session.tracks.contains("accent") {
                Divider().padding(.leading, 56)
                link(ProgressRoute.plan, "map.fill", Theme.violet, "My plan", "Focus sounds, every sound area, and why your course is in this order")
            }
            if let speaking = p.speaking {
                Divider().padding(.leading, 56)
                link(ProgressRoute.calls, "phone.fill", Theme.good, "Calls with \(speaking.tutor)", "Every call and its report")
            }
        }
        .panel()
    }

    private func link(_ route: ProgressRoute, _ icon: String, _ color: Color, _ title: String, _ detail: String) -> some View {
        NavigationLink(value: route) {
            HStack(spacing: 12) {
                Image(systemName: icon)
                    .foregroundStyle(.white)
                    .frame(width: 32, height: 32)
                    .background(color, in: RoundedRectangle(cornerRadius: 8))
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).font(.headline).foregroundStyle(Theme.ink)
                    Text(detail).font(.caption).foregroundStyle(Theme.muted).multilineTextAlignment(.leading)
                }
                Spacer(minLength: 0)
                Image(systemName: "chevron.right").font(.caption.bold()).foregroundStyle(.tertiary)
            }
            .padding(12)
        }
        .buttonStyle(.plain)
    }

    private func load() async {
        do {
            progress = try await session.backend.progress()
            error = nil
        } catch {
            self.error = errorMessage(error)
        }
    }
}

// MARK: - Speaking level

/// The estimated speaking level, whichever screen's data it comes from.
struct SpeakingLevel {
    let id: String
    let name: String
    let overall: Double
    let progress: Double
    let next: (id: String, name: String)?
    let weeks: Double?
    let calls: Double

    init(_ l: S.TutorHomeView.levelPayload) {
        id = l.id
        name = l.name
        overall = l.overall
        progress = l.progress
        next = l.next.map { ($0.id, $0.name) }
        weeks = l.weeks
        calls = l.calls
    }

    init(_ l: S.ProgressView.speakingPayload.levelPayload) {
        id = l.id
        name = l.name
        overall = l.overall
        progress = l.progress
        next = l.next.map { ($0.id, $0.name) }
        weeks = l.weeks
        calls = l.calls
    }
}

/// The level (from the last calls), how far to the next one, and the five skills.
struct LevelCard: View {
    let level: SpeakingLevel
    let skills: [S.SkillRow]

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 14) {
                Text(level.id)
                    .font(.system(size: 28, weight: .black, design: .rounded))
                    .foregroundStyle(.white)
                    .frame(width: 66, height: 66)
                    .background(Circle().fill(Theme.brand))
                    .background(Circle().fill(Theme.brandDark).offset(y: 3))
                VStack(alignment: .leading, spacing: 4) {
                    Text(level.name).font(.system(.title3, design: .rounded).weight(.heavy))
                    Text("Speaking level · \(Int(level.overall))/100 · last \(Int(level.calls)) call\(level.calls == 1 ? "" : "s")")
                        .font(.caption.weight(.bold))
                        .foregroundStyle(Theme.muted)
                    if let next = level.next {
                        ChunkyBar(value: level.progress, color: Theme.brand, height: 10)
                        Text(level.weeks.map { "About \(Int($0)) week\($0 == 1 ? "" : "s") to \(next.id) with 3 calls a week" } ?? "Next: \(next.id) \(next.name)")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(Theme.muted)
                    }
                }
            }
            VStack(spacing: 10) {
                ForEach(skills, id: \.id) { s in
                    SkillLine(name: s.name, icon: s.id.symbol, score: s.score, change: s.change, detail: nil)
                }
            }
            Text("Skills from your latest call; arrows show the change since the call before.")
                .font(.caption2)
                .foregroundStyle(Theme.muted)
        }
        .padding(16)
        .panel(22)
    }
}

/// The speaking level after each call.
private struct LevelHistory: View {
    let points: [(day: String, overall: Double)]

    var body: some View {
        Card {
            Text("Your level over time").font(.system(.headline, design: .rounded).weight(.heavy))
            Text("After each of your last \(points.count) calls.").font(.caption).foregroundStyle(Theme.muted)
            Chart(Array(points.enumerated()), id: \.offset) { index, p in
                AreaMark(x: .value("Call", index + 1), y: .value("Level", p.overall))
                    .foregroundStyle(Theme.brand.opacity(0.12))
                LineMark(x: .value("Call", index + 1), y: .value("Level", p.overall))
                    .foregroundStyle(Theme.brand)
                    .lineStyle(StrokeStyle(lineWidth: 3, lineCap: .round))
                PointMark(x: .value("Call", index + 1), y: .value("Level", p.overall))
                    .foregroundStyle(Theme.tone(p.overall))
            }
            .chartYScale(domain: 0...100)
            .frame(height: 140)
        }
    }
}

// MARK: - Sounds

/// Every sound and speaking area, measured from all practice: focus areas first, then weakest.
private struct SoundsCard: View {
    let sounds: [S.SoundProgress]
    @Binding var showAll: Bool
    let hasPlan: Bool
    let openPlan: () -> Void

    var body: some View {
        let measured = sounds.filter { $0.score != nil }
        let waiting = sounds.count - measured.count
        let shown = showAll ? measured : Array(measured.prefix(6))
        Card {
            Text("Your sounds and speaking").font(.system(.headline, design: .rounded).weight(.heavy))
            Text("From everything you do: lessons, check-ups, boosters and calls.").font(.caption).foregroundStyle(Theme.muted)
            if measured.isEmpty {
                Text("Your sounds show up after a check-up, a few lessons or a couple of calls.")
                    .font(.subheadline)
                    .foregroundStyle(Theme.muted)
                    .padding(.top, 4)
            }
            ForEach(shown, id: \.id) { s in
                let score = s.score ?? 0
                VStack(alignment: .leading, spacing: 5) {
                    HStack(spacing: 6) {
                        Text(s.name).font(.subheadline.weight(.semibold)).lineLimit(1)
                        if s.focus {
                            Text("FOCUS")
                                .font(.system(size: 9, weight: .heavy))
                                .foregroundStyle(Theme.flame)
                                .padding(.horizontal, 6)
                                .padding(.vertical, 2)
                                .background(Capsule().fill(Theme.flame.opacity(0.12)))
                        }
                        if s.track == .confident {
                            Text("C&C")
                                .font(.system(size: 9, weight: .heavy))
                                .foregroundStyle(Theme.course("confident"))
                        }
                        Spacer()
                        Text(s.status.label).font(.caption.weight(.bold)).foregroundStyle(Theme.muted)
                        Text("\(Int(score))").font(.subheadline.weight(.heavy).monospacedDigit()).foregroundStyle(Theme.tone(score))
                    }
                    ChunkyBar(value: score / 100, color: Theme.tone(score), height: 8)
                }
                .padding(.vertical, 2)
            }
            HStack {
                if measured.count > 6 {
                    Button(showAll ? "Show fewer" : "Show all \(measured.count)") { withAnimation { showAll.toggle() } }
                        .font(.subheadline.weight(.heavy))
                }
                Spacer()
                if hasPlan {
                    Button("My plan", action: openPlan).font(.subheadline.weight(.heavy))
                }
            }
            if waiting > 0 {
                Text("\(waiting) more not measured yet.").font(.caption).foregroundStyle(Theme.muted)
            }
        }
    }
}

// MARK: - Courses

/// One course: levels graduated, what's next, how the first lessons compare with the latest,
/// and the latest lesson scores.
private struct CourseSummary: View {
    let course: S.ProgressView.coursesPayloadPayload
    let color: Color

    var body: some View {
        Card {
            HStack(spacing: 14) {
                ZStack {
                    ProgressRing(value: course.total > 0 ? course.graduated / course.total : 0, color: color, done: Theme.gold, lineWidth: 8)
                    VStack(spacing: 0) {
                        Text("\(Int(course.graduated))").font(.system(.title2, design: .rounded).weight(.black))
                        Text("of \(Int(course.total))").font(.caption2.weight(.heavy)).foregroundStyle(Theme.muted)
                    }
                }
                .frame(width: 72, height: 72)
                VStack(alignment: .leading, spacing: 4) {
                    Text(course.name).font(.system(.title3, design: .rounded).weight(.heavy))
                    Text("levels graduated").font(.caption.weight(.bold)).foregroundStyle(Theme.muted)
                    if let next = course.next {
                        Label("Next: \(next.title)", systemImage: "flag.fill").font(.subheadline.weight(.semibold)).foregroundStyle(color)
                    }
                }
                Spacer(minLength: 0)
            }
            if let change = course.improvement {
                HStack {
                    Text("First 5 lessons \(Int(change.first))% → last 5 \(Int(change.last))%").font(.subheadline)
                    Spacer()
                    Text(change.change >= 0 ? "+\(Int(change.change))" : "\(Int(change.change))")
                        .font(.headline.weight(.black))
                        .foregroundStyle(change.change >= 0 ? Theme.good : Theme.bad)
                }
                .padding(10)
                .background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(Theme.canvas))
            }
            if course.recent.count > 1 {
                Chart(Array(course.recent.enumerated()), id: \.offset) { index, score in
                    LineMark(x: .value("Lesson", index + 1), y: .value("Score", score))
                        .foregroundStyle(color)
                        .lineStyle(StrokeStyle(lineWidth: 3, lineCap: .round))
                    PointMark(x: .value("Lesson", index + 1), y: .value("Score", score))
                        .foregroundStyle(Theme.tone(score))
                }
                .chartYScale(domain: 0...100)
                .frame(height: 110)
                Text("Your last \(course.recent.count) lesson scores.").font(.caption).foregroundStyle(Theme.muted)
            } else if course.graduated == 0 && course.recent.isEmpty {
                Text("Your lesson scores appear here after your first lesson.").font(.caption).foregroundStyle(Theme.muted)
            }
        }
    }
}
