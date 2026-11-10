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
            VStack(alignment: .leading, spacing: 16) {
                if let error { ErrorBanner(message: error) { Task { await load() } } }
                if let view { content(view) } else if error == nil { ProgressView().frame(maxWidth: .infinity).padding(.top, 80) }
            }
            .padding()
        }
        .background(Color(.systemGroupedBackground))
        .navigationTitle(view?.level.title ?? "")
        .navigationBarTitleDisplayMode(.inline)
        .task(id: session.revision) { await load() }
    }

    @ViewBuilder
    private func content(_ view: S.LevelView) -> some View {
        let level = view.level
        let mastery = view.mastery
        let status = mastery.status.rawValue
        VStack(alignment: .leading, spacing: 6) {
            Text("\(view.phase.title) · Level \(Int(level.step))").font(.subheadline.bold()).foregroundStyle(Theme.brand)
            Text(level.title).font(.largeTitle.bold())
            Text(level.subtitle).font(.title3).foregroundStyle(.secondary)
        }
        Card {
            Text(level.intro)
            ForEach(level.tips, id: \.self) { tip in
                Label(tip, systemImage: "lightbulb.fill").font(.subheadline).labelStyle(TipLabelStyle())
            }
        }
        Card {
            HStack {
                Text(status == "graduated" ? "Graduated" : "Graduation checklist").font(.headline)
                Spacer()
                if status != "graduated" { Text("\(Int(mastery.checksMet))/\(mastery.checks.count)").font(.subheadline.bold()).foregroundStyle(.secondary) }
            }
            if mastery.testOut, status == "active" {
                Text("Your check-up says you already do this well: you can take the exam now.").font(.subheadline).foregroundStyle(Theme.good)
            }
            ForEach(mastery.checks, id: \.label) { check in
                HStack(alignment: .top, spacing: 10) {
                    Image(systemName: check.met ? "checkmark.circle.fill" : "circle").foregroundStyle(check.met ? Theme.good : .secondary)
                    VStack(alignment: .leading, spacing: 4) {
                        Text(check.label).font(.subheadline.weight(.semibold))
                        Text(check.detail).font(.caption).foregroundStyle(.secondary)
                        if !check.met { ProgressView(value: min(1, check.progress)).tint(Theme.brand) }
                    }
                }
            }
        }
        if status == "locked" {
            Text(view.blockedBy.map { "Graduate “\($0.title)” first to unlock this level." } ?? "This level is locked.")
                .font(.subheadline)
                .foregroundStyle(.secondary)
        } else {
            BigButton(title: mastery.practiceCount > 0 ? "Practice again" : "Start practice", systemImage: "mic.fill") {
                start(LessonRequest(mode: "practice", levelId: level.id))
            }
            if mastery.examUnlocked, status != "graduated" {
                BigButton(title: "Take the graduation exam", color: Theme.gold, systemImage: "graduationcap.fill") {
                    start(LessonRequest(mode: "exam", levelId: level.id))
                }
            }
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

private struct TipLabelStyle: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
        HStack(alignment: .top, spacing: 8) {
            configuration.icon.foregroundStyle(Theme.gold)
            configuration.title
        }
    }
}
