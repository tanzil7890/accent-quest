import AccentQuestAPI
import Charts
import SwiftUI

/// My plan (accent course): the check-up profile, focus areas, spaced review, every sound area,
/// why the plan changed, and the course in this learner's order (GET /v1/plan).
struct PlanScreen: View {
    @Environment(AppSession.self) private var session
    @State private var plan: S.PlanView?
    @State private var error: String?
    @State private var lesson: LessonRequest?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                if let error { ErrorBanner(message: error) { Task { await load() } } }
                if let plan {
                    content(plan)
                } else if error == nil {
                    ProgressView().frame(maxWidth: .infinity).padding(.top, 80)
                }
            }
            .padding()
        }
        .background(Color(.systemGroupedBackground))
        .navigationTitle("My plan")
        .refreshable { await load() }
        .task(id: session.revision) { await load() }
        .fullScreenCover(item: $lesson) { LessonScreen(request: $0) }
    }

    @ViewBuilder
    private func content(_ plan: S.PlanView) -> some View {
        if plan.hasPlan, let checkup = plan.checkup {
            ProfileHeader(checkup: checkup) { lesson = LessonRequest(mode: "checkup", kind: $0) }
            if let summary = checkup.summary, !summary.isEmpty {
                Text(summary)
                    .font(.callout.weight(.medium))
                    .padding(16)
                    .background(Theme.violet.opacity(0.08), in: RoundedRectangle(cornerRadius: 18))
            }
        } else {
            Card(padding: 20) {
                Image(systemName: "stethoscope")
                    .font(.title2.bold())
                    .foregroundStyle(.white)
                    .frame(width: 52, height: 52)
                    .background(Theme.violet, in: RoundedRectangle(cornerRadius: 14))
                Text("Personalize your course").font(.title2.bold())
                Text("A 6-minute check-up finds the sounds that matter most for you, skips what you already do well, and keeps your weak spots in every lesson until they're fixed.")
                    .foregroundStyle(.secondary)
                BigButton(title: "Take the check-up", color: Theme.violet) { lesson = LessonRequest(mode: "checkup", kind: "auto") }
                    .padding(.top, 4)
            }
        }

        PlanSection("Your focus areas", sub: "These come up in every lesson, with fresh words each time, until they reach 80. If one stops improving, we change how we teach it.") {
            if plan.focus.isEmpty {
                Text("Take the check-up to find your focus areas.").font(.subheadline).foregroundStyle(.secondary)
            }
            ForEach(plan.focus, id: \.id) { FocusRow(area: $0) }
        }

        if !plan.reviewing.isEmpty {
            let days = plan.reviewDays.prefix(4).map { String(Int($0)) }.joined(separator: ", ")
            PlanSection("Spaced review", sub: "Sounds you've fixed get a quick check after \(days) days, so they stay fixed.") {
                ForEach(plan.reviewing, id: \.id) { area in
                    HStack {
                        Text(area.name).font(.subheadline.bold())
                        Spacer()
                        Text(reviewText(area.reviewDue)).font(.caption.bold()).foregroundStyle(Theme.good)
                    }
                    .padding(.horizontal, 14)
                    .padding(.vertical, 11)
                    .background(Theme.good.opacity(0.1), in: RoundedRectangle(cornerRadius: 14))
                }
            }
        }

        if plan.checks.count >= 2 {
            PlanSection("Check-ups over time", sub: "Overall score at each check-up (big dots: quick and full, small dots: weekly).") {
                Card {
                    Chart(plan.checks, id: \.id) { check in
                        if let date = isoDate(check.at) {
                            LineMark(x: .value("Date", date), y: .value("Score", check.overall)).foregroundStyle(Theme.violet)
                            PointMark(x: .value("Date", date), y: .value("Score", check.overall))
                                .foregroundStyle(Theme.tone(check.overall))
                                .symbolSize(check.kind.rawValue == "weekly" ? 30 : 90)
                        }
                    }
                    .chartYScale(domain: 0...100)
                    .frame(height: 170)
                }
            }
        }

        PlanSection("Why your plan changed", sub: "Every change, with the reason.") {
            EventsList(events: plan.events)
        }

        PlanSection("All sound areas", sub: "Updated after every lesson. Stages go New → Learning → Improving → Stable → In real speech → Mastered.") {
            VStack(spacing: 0) {
                ForEach(Array(plan.areas.enumerated()), id: \.element.id) { index, area in
                    if index > 0 { Divider() }
                    AreaRowView(area: area)
                }
            }
            .padding(.horizontal, 14)
            .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 18))
        }

        if let metrics = plan.checks.last(where: { $0.speech != nil })?.speech {
            PlanSection("How you speak freely", sub: "From your latest conversation answers.") {
                LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 10) {
                    metric("\(Int(metrics.wpm))", "words a minute")
                    metric(String(format: "%.1f", metrics.pausesPerMin), "long pauses a minute")
                    metric("\(Int(metrics.clarity))%", "words said clearly")
                    metric("\(Int(metrics.fluency))", "fluency")
                }
            }
        }

        PlanSection("Your course", sub: plan.hasPlan ? "Ordered for you, phase by phase." : "The standard order. Take the check-up to personalize it.") {
            VStack(spacing: 0) {
                ForEach(Array(plan.order.enumerated()), id: \.element.levelId) { index, level in
                    if index > 0 { Divider() }
                    HStack(alignment: .top, spacing: 12) {
                        Image(systemName: level.status.rawValue == "graduated" ? "crown.fill" : level.status.rawValue == "locked" ? "lock.fill" : "mic.fill")
                            .foregroundStyle(level.status.rawValue == "graduated" ? Theme.gold : level.status.rawValue == "locked" ? Color.secondary : Theme.brand)
                            .frame(width: 22)
                        VStack(alignment: .leading, spacing: 3) {
                            HStack(spacing: 6) {
                                Text("\(Int(level.step)). \(level.title)").font(.subheadline.bold())
                                if level.focus { Image(systemName: "scope").font(.caption).foregroundStyle(Theme.flame) }
                                if level.testOut { Text("Can test out").font(.caption2.bold()).foregroundStyle(Theme.violet) }
                            }
                            if let reason = level.reason { Text(reason).font(.caption).foregroundStyle(.secondary) }
                        }
                        Spacer(minLength: 0)
                    }
                    .padding(.vertical, 10)
                }
            }
            .padding(.horizontal, 14)
            .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 18))
        }
    }

    private func metric(_ value: String, _ label: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(value).font(.title3.bold().monospacedDigit())
            Text(label).font(.caption).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(14)
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 16))
    }

    private func reviewText(_ due: String?) -> String {
        guard let date = due.flatMap(isoDate) else { return "" }
        let days = Int((date.timeIntervalSinceNow / 86_400).rounded(.up))
        return days <= 0 ? "Review due now" : "Next check in \(days) day\(days == 1 ? "" : "s")"
    }

    private func load() async {
        do {
            plan = try await session.backend.plan()
            error = nil
        } catch {
            self.error = errorMessage(error)
        }
    }
}

/// The violet header: when the check-up was, the starting score, and the check-up buttons.
private struct ProfileHeader: View {
    let checkup: S.SpeechProfile
    let start: (String) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("YOUR SPEECH PROFILE").font(.caption.bold()).foregroundStyle(.white.opacity(0.8))
            Text("Check-up on \(longDay(checkup.at)) · starting score \(Int(checkup.overall))")
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(.white)
            HStack(spacing: 10) {
                button("Weekly check-up", "calendar.badge.checkmark") { start("weekly") }
                button("Full check-up", "stethoscope") { start("full") }
            }
            NavigationLink(value: ProgressRoute.report) {
                Label("Weekly report", systemImage: "doc.text.fill")
                    .font(.subheadline.bold())
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 11)
                    .background(.white.opacity(0.18), in: RoundedRectangle(cornerRadius: 12))
                    .foregroundStyle(.white)
            }
            Text("Weekly: 3 minutes, adjusts your plan. Full: every 3–4 weeks, rebuilds it.")
                .font(.caption)
                .foregroundStyle(.white.opacity(0.85))
        }
        .padding(20)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.violet, in: RoundedRectangle(cornerRadius: 24))
    }

    private func button(_ title: String, _ icon: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Label(title, systemImage: icon)
                .font(.subheadline.bold())
                .lineLimit(1)
                .minimumScaleFactor(0.8)
                .frame(maxWidth: .infinity)
                .padding(.vertical, 11)
                .background(.white, in: RoundedRectangle(cornerRadius: 12))
                .foregroundStyle(Theme.violet)
        }
    }
}

/// A focus area: score now vs. at the check-up, stage, how it's taught, and a tip.
private struct FocusRow: View {
    let area: S.SoundAreaRow

    var body: some View {
        Card {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(area.name).font(.headline)
                    Text(area.example).font(.subheadline.italic()).foregroundStyle(.secondary)
                }
                Spacer()
                if let now = area.now {
                    VStack(alignment: .trailing, spacing: 2) {
                        Text("\(Int(now))").font(.title2.bold().monospacedDigit()).foregroundStyle(Theme.tone(now))
                        if let start = area.start { Text("from \(Int(start))").font(.caption).foregroundStyle(.secondary) }
                    }
                }
            }
            if let now = area.now { ProgressView(value: min(1, now / 100)).tint(Theme.tone(now)) }
            HStack(spacing: 6) {
                if let stage = area.stageLabel { chip(stage, Theme.violet) }
                if let method = area.method { chip(method, Theme.brand) }
            }
            Label(area.focusTip ?? area.tip, systemImage: "lightbulb.fill").font(.subheadline)
        }
    }

    private func chip(_ text: String, _ color: Color) -> some View {
        Text(text)
            .font(.caption.bold())
            .padding(.horizontal, 8)
            .padding(.vertical, 4)
            .background(color.opacity(0.12), in: Capsule())
            .foregroundStyle(color)
    }
}

/// One sound area in the full list: status, stage, and the score now (from the check-up score).
private struct AreaRowView: View {
    let area: S.SoundAreaRow

    var body: some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(area.name).font(.subheadline.bold())
                Text([area.status.label, area.stageLabel].compactMap { $0 }.joined(separator: " · "))
                    .font(.caption)
                    .foregroundStyle(tone)
            }
            Spacer()
            if let start = area.start, let now = area.now, Int(start) != Int(now) {
                Text("\(Int(start)) →").font(.caption.bold()).foregroundStyle(.secondary)
            }
            Text(area.now.map { "\(Int($0))" } ?? "–").font(.headline.monospacedDigit())
        }
        .padding(.vertical, 10)
    }

    private var tone: Color {
        switch area.status.tone.rawValue {
        case "good": return Theme.good
        case "ok": return .orange
        case "bad": return Theme.bad
        default: return .secondary
        }
    }
}

/// A titled section of the plan or the report.
struct PlanSection<Content: View>: View {
    let title: String
    let sub: String?
    @ViewBuilder var content: Content

    init(_ title: String, sub: String? = nil, @ViewBuilder content: () -> Content) {
        self.title = title
        self.sub = sub
        self.content = content()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            VStack(alignment: .leading, spacing: 3) {
                Text(title).font(.title3.bold())
                if let sub { Text(sub).font(.footnote).foregroundStyle(.secondary) }
            }
            content
        }
    }
}

/// Plan changes (the API sends them newest first), each with its reason.
struct EventsList: View {
    let events: [S.PlanEvent]
    var limit = 8

    var body: some View {
        if events.isEmpty {
            Text("No changes yet. The plan adjusts after check-ups.").font(.subheadline).foregroundStyle(.secondary)
        } else {
            VStack(alignment: .leading, spacing: 8) {
                ForEach(events.prefix(limit), id: \.id) { event in
                    HStack(alignment: .top, spacing: 10) {
                        Image(systemName: icon(event.kind.rawValue))
                            .foregroundStyle(Theme.violet)
                            .frame(width: 22)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(event.reason).font(.subheadline)
                            Text(shortDay(event.at)).font(.caption).foregroundStyle(.secondary)
                        }
                        Spacer(minLength: 0)
                    }
                    .padding(12)
                    .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 14))
                }
            }
        }
    }

    private func icon(_ kind: String) -> String {
        switch kind {
        case "method": return "arrow.triangle.branch"
        case "dose": return "slider.horizontal.3"
        case "booster": return "bolt.fill"
        case "maintenance", "review": return "arrow.triangle.2.circlepath"
        case "flag": return "flag.fill"
        case "checkup": return "stethoscope"
        case "stage": return "chart.line.uptrend.xyaxis"
        default: return "list.number"
        }
    }
}

/// Dates from the API are ISO 8601, usually with milliseconds.
func isoDate(_ iso: String) -> Date? {
    let fractional = ISO8601DateFormatter()
    fractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return fractional.date(from: iso) ?? ISO8601DateFormatter().date(from: iso)
}

/// "Nov 9"
func shortDay(_ iso: String) -> String {
    isoDate(iso)?.formatted(.dateTime.month(.abbreviated).day()) ?? ""
}

/// "November 9, 2026"
func longDay(_ iso: String) -> String {
    isoDate(iso)?.formatted(.dateTime.month(.wide).day().year()) ?? ""
}
