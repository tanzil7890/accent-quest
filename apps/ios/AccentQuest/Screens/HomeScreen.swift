import AccentQuestAPI
import SwiftUI

/// Learn: today's quests and next step, suggestions, and the level path (GET /v1/home).
struct HomeScreen: View {
    @Environment(AppSession.self) private var session
    @State private var home: S.HomeView?
    @State private var error: String?
    @State private var track: String?
    @State private var lesson: LessonRequest?
    @State private var path: [String] = []

    var body: some View {
        NavigationStack(path: $path) {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    if let error { ErrorBanner(message: error) { Task { await load() } } }
                    if let home {
                        content(home)
                    } else if error == nil {
                        ProgressView().frame(maxWidth: .infinity).padding(.top, 80)
                    }
                }
                .padding()
            }
            .background(Color(.systemGroupedBackground))
            .navigationTitle(home.map { $0.name.isEmpty ? "Learn" : "Hi, \($0.name)" } ?? "Learn")
            .refreshable { await load() }
            .task(id: session.revision) { await load() }
            .navigationDestination(for: String.self) { id in
                LevelScreen(levelId: id) { lesson = $0 }
            }
            .fullScreenCover(item: $lesson) { request in
                LessonScreen(request: request)
            }
        }
    }

    @ViewBuilder
    private func content(_ home: S.HomeView) -> some View {
        StatsRow(home: home)
        if home.courses.count > 1 {
            Picker("Course", selection: Binding(get: { track ?? home.mainTrack.rawValue }, set: { track = $0 })) {
                ForEach(home.courses, id: \.track) { Text("\($0.emoji) \($0.name)").tag($0.track.rawValue) }
            }
            .pickerStyle(.segmented)
        }
        if let course = home.courses.first(where: { $0.track.rawValue == (track ?? home.mainTrack.rawValue) }) ?? home.courses.first {
            if course.track == .accent, home.suggestCheckup {
                SuggestionCard(title: "Start with a 6-minute check-up", text: "It orders your levels around what you need, lets you skip what you already do well, and keeps your weak sounds in every lesson.", tint: Theme.violet) {
                    lesson = LessonRequest(mode: "checkup", kind: "auto")
                }
            }
            DailyCard(course: course) { perform($0) }
            ForEach(course.steps, id: \.href) { step in
                SuggestionCard(title: step.title, text: step.body, tint: tint(step.tone.rawValue)) { perform(step.action) }
            }
            ForEach(course.path, id: \.id) { phase in
                PhaseSection(phase: phase)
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
        case .screen(let a):
            switch a.screen.rawValue {
            case "plan": session.open(.plan)
            case "report": session.open(.report)
            case "progress": session.tab = .progress
            case "settings": session.tab = .settings
            default: break
            }
        default: break
        }
    }

    private func tint(_ tone: String) -> Color {
        tone == "flame" ? Theme.flame : tone == "violet" ? Theme.violet : Theme.brand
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

private struct StatsRow: View {
    let home: S.HomeView

    var body: some View {
        HStack(spacing: 10) {
            stat("flame.fill", "\(Int(home.streak.days))", home.streak.practicedToday ? Theme.flame : .secondary, "day streak")
            stat("bolt.fill", "\(Int(home.xp))", Theme.gold, "XP")
            stat("target", "\(Int(min(home.goal.today, home.goal.target)))/\(Int(home.goal.target))", Theme.good, "today")
        }
    }

    private func stat(_ icon: String, _ value: String, _ color: Color, _ label: String) -> some View {
        VStack(spacing: 4) {
            HStack(spacing: 4) {
                Image(systemName: icon).foregroundStyle(color)
                Text(value).font(.headline.monospacedDigit())
            }
            Text(label).font(.caption).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 10)
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 14))
    }
}

private struct DailyCard: View {
    let course: S.CourseView
    let perform: (S.Action) -> Void

    var body: some View {
        Card {
            HStack {
                Text("Daily quests").font(.headline)
                Spacer()
                Text("\(course.daily.quests.filter(\.done).count)/\(course.daily.quests.count) done")
                    .font(.caption.bold())
                    .foregroundStyle(.secondary)
            }
            ForEach(course.daily.quests, id: \.label) { quest in
                HStack(spacing: 12) {
                    Image(systemName: quest.done ? "checkmark.circle.fill" : icon(quest.id.rawValue))
                        .font(.title3)
                        .foregroundStyle(quest.done ? Theme.good : .secondary)
                        .frame(width: 28)
                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            Text(quest.label).font(.subheadline.weight(.semibold)).strikethrough(quest.done)
                            Spacer()
                            if let meta = quest.meta { Text(meta).font(.caption.bold()).foregroundStyle(.secondary) }
                        }
                        ProgressView(value: min(1, quest.progress)).tint(quest.done ? Theme.good : Theme.gold)
                    }
                }
            }
            BigButton(title: course.daily.cta.label, color: color(course.daily.cta.style.rawValue), systemImage: course.daily.cta.style.rawValue == "gold" ? "graduationcap.fill" : "play.fill") {
                perform(course.daily.cta.action)
            }
            .padding(.top, 4)
        }
    }

    private func icon(_ id: String) -> String { id == "xp" ? "bolt.fill" : id == "review" ? "arrow.triangle.2.circlepath" : "mic.fill" }
    private func color(_ style: String) -> Color { style == "gold" ? Theme.gold : style == "good" ? Theme.good : Theme.brand }
}

private struct SuggestionCard: View {
    let title: String
    let text: String
    let tint: Color
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(alignment: .top, spacing: 12) {
                RoundedRectangle(cornerRadius: 3).fill(tint).frame(width: 5)
                VStack(alignment: .leading, spacing: 4) {
                    Text(title).font(.headline).foregroundStyle(.primary)
                    Text(text).font(.subheadline).foregroundStyle(.secondary).multilineTextAlignment(.leading)
                }
                Spacer(minLength: 0)
                Image(systemName: "chevron.right").foregroundStyle(.tertiary)
            }
            .padding(14)
            .background(tint.opacity(0.08), in: RoundedRectangle(cornerRadius: 16))
        }
        .buttonStyle(.plain)
    }
}

private struct PhaseSection: View {
    let phase: S.PathPhase

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(phase.title).font(.title3.bold())
                Spacer()
                Text("\(Int(phase.graduated))/\(Int(phase.total))").font(.subheadline.bold()).foregroundStyle(.secondary)
            }
            .padding(.top, 8)
            if !phase.stillWorking.isEmpty {
                Text("Still slipping in real speech: \(phase.stillWorking.joined(separator: ", "))")
                    .font(.caption)
                    .foregroundStyle(Theme.flame)
            }
            ForEach(phase.levels, id: \.id) { level in
                NavigationLink(value: level.id) { LevelRow(level: level) }
                    .buttonStyle(.plain)
            }
        }
    }
}

private struct LevelRow: View {
    let level: S.PathLevel

    var body: some View {
        let status = level.status.rawValue
        HStack(spacing: 14) {
            ZStack {
                Circle().fill(status == "graduated" ? Theme.gold : status == "locked" ? Color.gray.opacity(0.25) : Theme.brand)
                Image(systemName: status == "graduated" ? "crown.fill" : status == "locked" ? "lock.fill" : level.examUnlocked ? "graduationcap.fill" : "mic.fill")
                    .foregroundStyle(status == "locked" ? Color.secondary : Color.white)
            }
            .frame(width: 44, height: 44)
            VStack(alignment: .leading, spacing: 2) {
                Text("\(Int(level.step)). \(level.title)").font(.headline).foregroundStyle(status == "locked" ? .secondary : .primary)
                Text(level.skill).font(.caption).foregroundStyle(.secondary).lineLimit(1)
            }
            Spacer(minLength: 0)
            if let badge = level.badge?.rawValue {
                Text(badge)
                    .font(.caption.bold())
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background((level.examUnlocked ? Theme.gold : Theme.brand).opacity(0.15), in: Capsule())
                    .foregroundStyle(level.examUnlocked ? Color.orange : Theme.brand)
            } else if level.focus {
                Image(systemName: "scope").foregroundStyle(Theme.flame)
            }
        }
        .padding(12)
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 16))
    }
}
