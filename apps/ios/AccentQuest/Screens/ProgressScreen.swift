import AccentQuestAPI
import Charts
import SwiftUI

/// Progress: totals, links to the plan and the weekly report, each course, recent scores,
/// skills and badges (GET /v1/progress).
struct ProgressScreen: View {
    @Environment(AppSession.self) private var session
    @State private var progress: S.ProgressView?
    @State private var error: String?

    var body: some View {
        @Bindable var session = session
        NavigationStack(path: $session.progressPath) {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    if let error { ErrorBanner(message: error) { Task { await load() } } }
                    if let progress { content(progress) } else if error == nil { ProgressView().frame(maxWidth: .infinity).padding(.top, 80) }
                }
                .padding()
            }
            .background(Color(.systemGroupedBackground))
            .navigationTitle("Progress")
            .refreshable { await load() }
            .task(id: session.revision) { await load() }
            .navigationDestination(for: ProgressRoute.self) { route in
                switch route {
                case .plan: PlanScreen()
                case .report: ReportScreen()
                }
            }
        }
    }

    private var links: some View {
        VStack(spacing: 0) {
            if session.state?.profile?.tracks.contains(.accent) == true {
                link(.plan, "map.fill", Theme.violet, "My plan", "Focus areas, every sound, and why your course is in this order")
                Divider().padding(.leading, 56)
            }
            link(.report, "doc.text.fill", Theme.brand, "Weekly report", "Your wins, this week vs. last, and what's next")
        }
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 16))
    }

    private func link(_ route: ProgressRoute, _ icon: String, _ color: Color, _ title: String, _ detail: String) -> some View {
        NavigationLink(value: route) {
            HStack(spacing: 12) {
                Image(systemName: icon)
                    .foregroundStyle(.white)
                    .frame(width: 32, height: 32)
                    .background(color, in: RoundedRectangle(cornerRadius: 8))
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).font(.headline).foregroundStyle(.primary)
                    Text(detail).font(.caption).foregroundStyle(.secondary).multilineTextAlignment(.leading)
                }
                Spacer(minLength: 0)
                Image(systemName: "chevron.right").font(.caption.bold()).foregroundStyle(.tertiary)
            }
            .padding(12)
        }
        .buttonStyle(.plain)
    }

    @ViewBuilder
    private func content(_ p: S.ProgressView) -> some View {
        LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 10) {
            stat("flame.fill", Theme.flame, "\(Int(p.streak))", "Day streak")
            stat("bolt.fill", Theme.gold, "\(Int(p.xp))", "Total XP")
            stat("crown.fill", Theme.gold, "\(Int(p.graduated))/\(Int(p.totalLevels))", "Levels graduated")
            stat("mic.fill", Theme.brand, "\(Int(p.sessions))", "Sessions")
        }
        links
        ForEach(p.courses, id: \.track) { course in
            Card {
                HStack {
                    Text(course.name).font(.headline)
                    Spacer()
                    Text("\(Int(course.graduated))/\(Int(course.total)) levels").font(.subheadline.bold()).foregroundStyle(.secondary)
                }
                if let next = course.next { Text("Next: \(next.title)").font(.subheadline).foregroundStyle(.secondary) }
                if let change = course.improvement {
                    HStack {
                        Text("First 5 sessions \(Int(change.first))% → last 5 \(Int(change.last))%").font(.subheadline)
                        Spacer()
                        Text(change.change >= 0 ? "+\(Int(change.change))" : "\(Int(change.change))")
                            .font(.headline)
                            .foregroundStyle(change.change >= 0 ? Theme.good : Theme.bad)
                    }
                }
                ForEach(course.skills, id: \.levelId) { skill in
                    HStack {
                        Text(skill.skill).font(.subheadline).lineLimit(1)
                        Spacer()
                        if let trend = skill.trend, abs(trend) > 2 {
                            Image(systemName: trend > 0 ? "arrow.up.right" : "arrow.down.right").foregroundStyle(trend > 0 ? Theme.good : Theme.bad)
                        }
                        Text("\(Int(skill.avg))%").font(.subheadline.bold().monospacedDigit()).foregroundStyle(Theme.tone(skill.avg))
                    }
                }
            }
        }
        if p.scores.count > 1 {
            Card {
                Text("Recent scores").font(.headline)
                Chart(Array(p.scores.enumerated()), id: \.offset) { index, session in
                    LineMark(x: .value("Session", index + 1), y: .value("Score", session.score)).foregroundStyle(Theme.brand)
                    PointMark(x: .value("Session", index + 1), y: .value("Score", session.score)).foregroundStyle(Theme.tone(session.score))
                }
                .chartYScale(domain: 0...100)
                .frame(height: 160)
            }
        }
        Text("Badges").font(.title3.bold()).padding(.top, 4)
        LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible()), GridItem(.flexible())], spacing: 10) {
            ForEach(p.badges, id: \.id) { badge in
                VStack(spacing: 6) {
                    Image(systemName: icon(badge.id))
                        .font(.title2)
                        .foregroundStyle(badge.got ? Color.white : Color.secondary)
                        .frame(width: 48, height: 48)
                        .background(badge.got ? Theme.gold : Color.gray.opacity(0.2), in: RoundedRectangle(cornerRadius: 14))
                    Text(badge.name).font(.caption.bold()).multilineTextAlignment(.center)
                    Text(badge.desc).font(.caption2).foregroundStyle(.secondary).multilineTextAlignment(.center)
                }
                .frame(maxWidth: .infinity)
                .padding(10)
                .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 14))
                .opacity(badge.got ? 1 : 0.6)
            }
        }
    }

    private func stat(_ icon: String, _ color: Color, _ value: String, _ label: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 6) {
                Image(systemName: icon).foregroundStyle(color)
                Text(value).font(.title2.bold().monospacedDigit())
            }
            Text(label.uppercased()).font(.caption2.bold()).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(14)
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 16))
    }

    private func icon(_ id: String) -> String {
        switch id {
        case "first-words": return "mic.fill"
        case "on-fire": return "flame.fill"
        case "week-warrior": return "medal.fill"
        case "unstoppable": return "trophy.fill"
        case "sharpshooter": return "scope"
        case "graduate": return "graduationcap.fill"
        case "xp-1000": return "bolt.fill"
        default: return "crown.fill"
        }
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
