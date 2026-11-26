import AccentQuestAPI
import SwiftUI

/// The weekly report: wins first, this week vs. last, the week's calls, plan changes and next
/// week (GET /v1/report/weekly).
struct ReportScreen: View {
    @Environment(AppSession.self) private var session
    @State private var report: S.WeeklyReport?
    @State private var error: String?
    @State private var lesson: LessonRequest?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                if let error { ErrorBanner(message: error) { Task { await load() } } }
                if let report {
                    content(report)
                } else if error == nil {
                    ProgressView().frame(maxWidth: .infinity).padding(.top, 80)
                }
            }
            .padding()
        }
        .background(Theme.canvas)
        .navigationTitle("Your week")
        .refreshable { await load() }
        .task(id: session.revision) { await load() }
        .fullScreenCover(item: $lesson) { LessonScreen(request: $0) }
    }

    @ViewBuilder
    private func content(_ r: S.WeeklyReport) -> some View {
        Text("\(shortDay(r.from)) – \(shortDay(r.to))".uppercased())
            .font(.caption.bold())
            .foregroundStyle(.secondary)
            .padding(.bottom, -14)

        HStack(spacing: 10) {
            stat("calendar", "\(Int(r.practice.days))/7", "Days practised")
            stat("dumbbell.fill", "\(Int(r.practice.sessions))", "Sessions")
            stat("bolt.fill", "\(Int(r.practice.xp))", "XP")
        }

        if r.wins.isEmpty {
            MascotSays(text: r.practice.days > 0 ? "Every day you practise adds up. Keep going!" : "A new week! One lesson today starts your streak.", mood: .happy, size: 56)
        } else {
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Label("Wins this week", systemImage: "party.popper.fill").font(.system(.headline, design: .rounded).weight(.heavy))
                    Spacer()
                    Mascot(mood: .excited, size: 44, idle: false)
                }
                ForEach(r.wins, id: \.self) { Text($0).font(.subheadline) }
            }
            .foregroundStyle(Color(red: 0.08, green: 0.45, blue: 0.22))
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Theme.good.opacity(0.14), in: RoundedRectangle(cornerRadius: 18))
        }

        if let calls = r.calls, calls.count > 0 || calls.level != nil {
            PlanSection("Your calls", sub: "Conversations with \(session.tutorName) this week.") {
                HStack(spacing: 10) {
                    stat("phone.fill", "\(Int(calls.count))", calls.count == 1 ? "Call" : "Calls")
                    stat("clock.fill", "\(Int(calls.minutes))", "Minutes")
                    if let level = calls.level {
                        stat("chart.line.uptrend.xyaxis", level.id, calls.change.map { $0 >= 0 ? "Level · +\(Int($0))" : "Level · \(Int($0))" } ?? "Level")
                    }
                }
            }
        }

        if !r.areas.isEmpty || r.confident.isEmpty {
            PlanSection("Your sounds", sub: soundsSub(r)) {
                rows(r.areas)
            }
        }

        if !r.confident.isEmpty {
            PlanSection("Your speaking", sub: "Clear & Confident: compared between your speaking checks.") {
                rows(r.confident)
            }
        }

        PlanSection("What changed in your plan", sub: "Every change, with the reason.") {
            EventsList(events: r.changes)
        }

        PlanSection("Next week") {
            if r.next.isEmpty {
                Text("Keep up your daily lessons.").font(.subheadline).foregroundStyle(.secondary)
            }
            ForEach(r.next, id: \.self) { line in
                Text(line)
                    .font(.subheadline)
                    .padding(14)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .panel(14)
            }
            if let due = r.due {
                let full = jsonString(due.kind) == "full"
                Text(due.reason).font(.footnote).foregroundStyle(.secondary).padding(.top, 4)
                BigButton(title: full ? "Take the full check-up" : "Take the weekly check-up", color: Theme.violet, systemImage: "stethoscope") {
                    lesson = LessonRequest(mode: "checkup", kind: full ? "full" : "weekly")
                }
            }
        }

        if session.state?.profile?.tracks.contains(.accent) == true, !session.progressPath.contains(.plan) {
            NavigationLink(value: ProgressRoute.plan) {
                Label("Open your plan for more detail", systemImage: "map.fill").font(.subheadline.bold())
            }
        }
    }

    private func soundsSub(_ r: S.WeeklyReport) -> String {
        guard let latest = r.latest else { return "Take a check-up to see week-on-week changes." }
        let kind = jsonString(latest.kind) ?? "latest"
        let compared = r.previous.map { ", compared with \(shortDay($0.at))" } ?? ""
        return "Your \(kind) check-up on \(shortDay(latest.at))\(compared)."
    }

    private func rows(_ areas: [S.AreaRow]) -> some View {
        VStack(spacing: 0) {
            if areas.isEmpty {
                Text("Nothing measured yet.").font(.subheadline).foregroundStyle(.secondary).padding(.vertical, 12)
            }
            ForEach(Array(areas.enumerated()), id: \.element.target) { index, area in
                if index > 0 { Divider() }
                HStack(spacing: 10) {
                    VStack(alignment: .leading, spacing: 2) {
                        HStack(spacing: 4) {
                            Text(area.name).font(.subheadline.bold())
                            if area.flagged { Image(systemName: "flag.fill").font(.caption2).foregroundStyle(Theme.bad) }
                        }
                        Text(area.detail).font(.caption).foregroundStyle(.secondary)
                    }
                    Spacer()
                    if let before = area.before { Text("\(Int(before)) →").font(.caption.bold()).foregroundStyle(.secondary) }
                    Text(area.now.map { "\(Int($0))" } ?? "–").font(.headline.monospacedDigit())
                    if let delta = area.delta, Int(delta) != 0 {
                        Label("\(delta > 0 ? "+" : "")\(Int(delta))", systemImage: delta > 0 ? "arrow.up.right" : "arrow.down.right")
                            .font(.caption.bold())
                            .foregroundStyle(delta > 0 ? Theme.good : Theme.bad)
                            .frame(width: 50, alignment: .trailing)
                    }
                }
                .padding(.vertical, 10)
            }
        }
        .padding(.horizontal, 14)
        .panel(18)
    }

    private func stat(_ icon: String, _ value: String, _ label: String) -> some View {
        VStack(spacing: 4) {
            Image(systemName: icon).foregroundStyle(Theme.brand).frame(height: 22)
            Text(value).font(.title2.bold().monospacedDigit())
            Text(label.uppercased()).font(.caption2.bold()).foregroundStyle(.secondary).multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 14)
        .panel(16)
    }

    private func load() async {
        do {
            report = try await session.backend.weeklyReport()
            error = nil
        } catch {
            self.error = errorMessage(error)
        }
    }
}
