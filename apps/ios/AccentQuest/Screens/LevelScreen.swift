import AccentQuestAPI
import SwiftUI

/// One level: what it teaches, the graduation checklist, practice and exam (GET /v1/levels/{id}).
struct LevelScreen: View {
    let levelId: String
    let start: (LessonRequest) -> Void
    @Environment(AppSession.self) private var session
    @State private var view: S.LevelView?
    @State private var error: String?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                if let error { ErrorBanner(message: error) { Task { await load() } } }
                if let view {
                    content(view)
                } else if error == nil {
                    Mascot(mood: .thinking, size: 90).frame(maxWidth: .infinity).padding(.top, 100)
                }
            }
            .padding(.horizontal, 18)
            .padding(.bottom, 24)
        }
        .background(Theme.canvas)
        .navigationTitle(view?.level.title ?? "")
        .navigationBarTitleDisplayMode(.inline)
        .safeAreaInset(edge: .bottom) {
            if let view { actions(view) }
        }
        .task(id: session.revision) { await load() }
    }

    @ViewBuilder
    private func content(_ view: S.LevelView) -> some View {
        let level = view.level
        let mastery = view.mastery
        let status = mastery.status.rawValue
        let progress = mastery.checks.isEmpty ? 0 : mastery.checksMet / Double(mastery.checks.count)

        // Header: the level's medal, how close the exam is, what it teaches.
        VStack(spacing: 12) {
            ZStack {
                ProgressRing(value: status == "graduated" ? 1 : progress, color: .white, done: Theme.gold, lineWidth: 8)
                    .frame(width: 118, height: 118)
                Circle().fill(medal.shade()).frame(width: 88, height: 88).offset(y: 6)
                Circle().fill(medal).frame(width: 88, height: 88)
                Image(systemName: status == "graduated" ? "crown.fill" : status == "locked" ? "lock.fill" : mastery.examUnlocked ? "graduationcap.fill" : "mic.fill")
                    .font(.system(size: 38, weight: .heavy))
                    .foregroundStyle(.white)
            }
            .popIn()
            Text("PHASE \(Int(view.phase.number)) · LEVEL \(Int(level.step))")
                .font(.caption.weight(.heavy))
                .tracking(1)
                .foregroundStyle(.white.opacity(0.8))
            Text(level.title)
                .font(.system(.largeTitle, design: .rounded).weight(.black))
                .foregroundStyle(.white)
                .multilineTextAlignment(.center)
            Text(level.subtitle)
                .font(.headline)
                .foregroundStyle(.white.opacity(0.9))
                .multilineTextAlignment(.center)
            if view.focus {
                Label("One of your focus areas", systemImage: "scope")
                    .font(.caption.weight(.heavy))
                    .foregroundStyle(.white)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 5)
                    .background(Capsule().fill(.white.opacity(0.2)))
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 22)
        .padding(.horizontal, 16)
        .background(RoundedRectangle(cornerRadius: 26, style: .continuous).fill(LinearGradient(colors: [Theme.brand, Theme.violet], startPoint: .topLeading, endPoint: .bottomTrailing)))
        .background(RoundedRectangle(cornerRadius: 26, style: .continuous).fill(Theme.brandDark).offset(y: 5))
        .padding(.bottom, 5)
        .padding(.top, 8)

        Card {
            Text(level.intro).font(.body.weight(.medium))
            ForEach(level.tips, id: \.self) { tip in
                HStack(alignment: .top, spacing: 10) {
                    Image(systemName: "lightbulb.fill")
                        .font(.system(size: 13, weight: .heavy))
                        .foregroundStyle(.white)
                        .frame(width: 26, height: 26)
                        .background(Circle().fill(Theme.gold))
                    Text(tip).font(.subheadline)
                }
            }
        }

        Card {
            HStack {
                Label(status == "graduated" ? "Graduated!" : "Graduation checklist", systemImage: status == "graduated" ? "crown.fill" : "checklist")
                    .font(.system(.headline, design: .rounded).weight(.heavy))
                    .foregroundStyle(status == "graduated" ? Theme.goldDark : Theme.ink)
                Spacer()
                if status != "graduated" {
                    Text("\(Int(mastery.checksMet))/\(mastery.checks.count)").font(.subheadline.weight(.heavy)).foregroundStyle(Theme.muted)
                }
            }
            if mastery.testOut, status == "active" {
                Label("Your check-up says you already do this well: you can take the exam now.", systemImage: "sparkles")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(Theme.goodDark)
            }
            ForEach(mastery.checks, id: \.label) { check in
                HStack(alignment: .top, spacing: 12) {
                    Image(systemName: check.met ? "checkmark" : "circle.dotted")
                        .font(.system(size: 14, weight: .heavy))
                        .foregroundStyle(check.met ? .white : Theme.muted)
                        .frame(width: 28, height: 28)
                        .background(Circle().fill(check.met ? Theme.good : Theme.line))
                    VStack(alignment: .leading, spacing: 5) {
                        Text(check.label).font(.subheadline.weight(.bold))
                        Text(check.detail).font(.caption).foregroundStyle(Theme.muted)
                        if !check.met { ChunkyBar(value: check.progress, color: Theme.brand, height: 10) }
                    }
                }
                .padding(.vertical, 2)
            }
        }

        let recent = Array(view.sessions.suffix(6))
        if !recent.isEmpty {
            Card {
                Text("Recent scores").font(.system(.headline, design: .rounded).weight(.heavy))
                HStack(spacing: 10) {
                    ForEach(Array(recent.enumerated()), id: \.offset) { _, session in
                        VStack(spacing: 4) {
                            ScoreBadge(score: session.score, size: 42)
                            Text(session.mode.rawValue == "exam" ? "EXAM" : "")
                                .font(.system(size: 9, weight: .heavy))
                                .foregroundStyle(Theme.goldDark)
                        }
                    }
                    Spacer(minLength: 0)
                }
            }
        }

        if status == "locked" {
            MascotSays(text: view.blockedBy.map { "Graduate “\($0.title)” first to unlock this level." } ?? "This level is locked for now.", mood: .thinking, size: 56)
        }
    }

    @ViewBuilder
    private func actions(_ view: S.LevelView) -> some View {
        let mastery = view.mastery
        let status = mastery.status.rawValue
        if status != "locked" {
            VStack(spacing: 10) {
                if mastery.examUnlocked, status != "graduated" {
                    BigButton(title: "Take the graduation exam", color: Theme.gold, systemImage: "graduationcap.fill") {
                        start(LessonRequest(mode: "exam", levelId: view.level.id))
                    }
                }
                BigButton(
                    title: mastery.practiceCount > 0 ? "Practice again" : "Start practice",
                    color: Theme.brand,
                    systemImage: "mic.fill",
                    secondary: mastery.examUnlocked && status != "graduated"
                ) {
                    start(LessonRequest(mode: "practice", levelId: view.level.id))
                }
            }
            .padding(.horizontal, 18)
            .padding(.top, 10)
            .padding(.bottom, 6)
            .background(.bar)
        }
    }

    private var medal: Color {
        switch view?.mastery.status.rawValue {
        case "graduated": return Theme.gold
        case "locked": return Color(hex: 0xA3A8C3)
        default: return Theme.sky
        }
    }

    private func load() async {
        do {
            view = try await session.backend.level(levelId)
            error = nil
        } catch {
            self.error = errorMessage(error)
        }
    }
}
