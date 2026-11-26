import AccentQuestAPI
import SwiftUI

/// After a call: the scores (estimated level, five skills and how they moved since last
/// time), what went well, the one thing to work on, the mistakes, phrases to learn, sounds to
/// drill, and the whole conversation with the feedback on each answer.
struct CallReportScreen: View {
    let callId: String
    /// Straight after the call (polls while the report is written).
    var fresh = false
    var expectReport = true
    var onDelete: (() -> Void)?

    @Environment(AppSession.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var report: S.CallReport?
    @State private var error: String?
    @State private var lesson: LessonRequest?
    @State private var confirmDelete = false
    @State private var showPhrases = false
    @State private var tab: ReportTab = .overview

    enum ReportTab: String, CaseIterable, Identifiable {
        case overview = "Overview"
        case learn = "Fix & learn"
        case talk = "Conversation"
        var id: String { rawValue }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                if let error { ErrorBanner(message: error) { Task { await load() } } }
                if let report, report.status != .processing {
                    content(report)
                } else if error == nil {
                    writing
                }
            }
            .padding(.horizontal, 18)
            .padding(.vertical, 12)
        }
        .background(Theme.canvas)
        .navigationTitle(report?.topic.title ?? "Your call")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if report != nil, !fresh {
                ToolbarItem(placement: .topBarTrailing) {
                    Menu {
                        Button("Delete this call", systemImage: "trash", role: .destructive) { confirmDelete = true }
                    } label: {
                        Image(systemName: "ellipsis.circle")
                    }
                }
            }
        }
        .task { await load() }
        .fullScreenCover(item: $lesson) { LessonScreen(request: $0) }
        .sheet(isPresented: $showPhrases) {
            NavigationStack { PhrasesScreen() }
        }
        .alert("Delete this call?", isPresented: $confirmDelete) {
            Button("Delete", role: .destructive) { Task { await delete() } }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("The conversation and its report are deleted. Phrases you saved stay.")
        }
    }

    private var writing: some View {
        VStack(spacing: 14) {
            Mascot(mood: .thinking, size: 110)
            Text(expectReport ? "\(app.tutorName) is writing your report…" : "Getting your feedback…")
                .font(.system(.title3, design: .rounded).weight(.heavy))
            Text("Scores, your mistakes, phrases to learn and what to work on next.")
                .font(.subheadline)
                .foregroundStyle(Theme.muted)
                .multilineTextAlignment(.center)
            ProgressView()
        }
        .frame(maxWidth: .infinity)
        .padding(.top, 80)
    }

    @ViewBuilder
    private func content(_ r: S.CallReport) -> some View {
        hero(r)
        PillTabs(selection: $tab, options: ReportTab.allCases) { $0.rawValue }
        switch tab {
        case .overview: overview(r)
        case .learn: learn(r)
        case .talk: conversation(r)
        }
    }

    /// How it went: the summary, five skills, the one thing to work on, what went well.
    @ViewBuilder
    private func overview(_ r: S.CallReport) -> some View {
        if let summary = r.summary {
            MascotSays(text: summary, mood: .excited, size: 52)
        } else {
            MascotSays(text: emptyNote(r), mood: .happy, size: 52)
        }

        if r.skills.contains(where: { $0.score != nil }) {
            TutorSection("Your skills") {
                VStack(spacing: 12) {
                    ForEach(r.skills, id: \.id) { s in
                        SkillLine(name: s.name, icon: s.id.symbol, score: s.score, change: s.change, detail: s.detail)
                    }
                }
                .padding(14)
                .panel()
            }
        }

        if !r.accent.isEmpty {
            TutorSection("Your accent today") {
                VStack(spacing: 12) {
                    ForEach(r.accent, id: \.id) { AccentCard(sound: $0) }
                }
            }
        }

        if let next = r.next {
            Card(tint: Theme.violet) {
                Label("Work on next", systemImage: "scope").font(.caption.weight(.heavy)).foregroundStyle(Theme.violet)
                Text(next.title).font(.system(.title3, design: .rounded).weight(.heavy))
                Text(next.why).font(.subheadline).foregroundStyle(Theme.ink)
                Label(next.how, systemImage: "lightbulb.fill").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.ink)
            }
        }

        if !r.wins.isEmpty {
            TutorSection("What went well") {
                VStack(alignment: .leading, spacing: 8) {
                    ForEach(r.wins, id: \.self) { w in
                        Label(w, systemImage: "checkmark.circle.fill").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.ink).symbolRenderingMode(.multicolor)
                    }
                }
                .padding(14)
                .frame(maxWidth: .infinity, alignment: .leading)
                .panel()
            }
        }

        stats(r)
    }

    /// What to take away: mistakes with the rule, phrases to learn, sounds and word upgrades.
    @ViewBuilder
    private func learn(_ r: S.CallReport) -> some View {
        if r.mistakes.isEmpty && r.phrases.isEmpty && r.sounds.isEmpty && (r.vocabulary?.upgrades.isEmpty ?? true) {
            MascotSays(text: "Nothing to fix from this call. Nice work!", mood: .excited, size: 52)
        }
        if !r.mistakes.isEmpty {
            TutorSection("Mistakes to fix") {
                VStack(alignment: .leading, spacing: 14) {
                    ForEach(Array(r.mistakes.enumerated()), id: \.offset) { _, m in
                        VStack(alignment: .leading, spacing: 5) {
                            Text(m.pattern).font(.system(.headline, design: .rounded).weight(.heavy))
                            Text(m.rule).font(.subheadline).foregroundStyle(Theme.muted)
                            ForEach(Array(m.examples.enumerated()), id: \.offset) { _, e in
                                HStack(alignment: .firstTextBaseline, spacing: 6) {
                                    Text(e.wrong).strikethrough().foregroundStyle(Theme.bad)
                                    Image(systemName: "arrow.right").font(.caption.weight(.heavy)).foregroundStyle(Theme.muted)
                                    Text(e.right).foregroundStyle(Theme.goodDark)
                                }
                                .font(.system(.subheadline, design: .rounded).weight(.bold))
                            }
                        }
                    }
                }
                .padding(14)
                .frame(maxWidth: .infinity, alignment: .leading)
                .panel()
            }
        }

        if !r.phrases.isEmpty {
            TutorSection("Phrases to learn") {
                VStack(alignment: .leading, spacing: 10) {
                    ForEach(Array(r.phrases.enumerated()), id: \.offset) { _, p in
                        HStack(alignment: .top) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(p.text).font(.system(.subheadline, design: .rounded).weight(.heavy))
                                Text(p.note).font(.caption).foregroundStyle(Theme.muted)
                            }
                            Spacer()
                            Button {
                                Task { await app.voice.play(p.text, backend: app.backend) }
                            } label: {
                                Image(systemName: "speaker.wave.2.fill")
                            }
                            .foregroundStyle(Theme.brand)
                        }
                    }
                    BigButton(title: "Practise your phrases", color: Theme.good, systemImage: "repeat") { showPhrases = true }
                        .padding(.top, 4)
                }
                .padding(14)
                .panel()
            }
        }

        if !r.sounds.isEmpty {
            TutorSection("Sounds that slipped") {
                VStack(spacing: 10) {
                    ForEach(r.sounds, id: \.target) { s in
                        SuggestionCard(title: s.name, text: "\(s.words.map { "“\($0)”" }.joined(separator: ", ")) · \(s.tip)", icon: "waveform", tint: Theme.violet) {
                            lesson = LessonRequest(mode: "booster", target: s.target)
                        }
                    }
                }
            }
        }

        if !r.areas.isEmpty {
            TutorSection("Clear & Confident") {
                VStack(spacing: 10) {
                    ForEach(r.areas, id: \.id) { a in
                        SkillLine(name: a.name, icon: "target", score: a.score, change: nil, detail: nil)
                    }
                }
                .padding(14)
                .panel()
            }
        }

        if let v = r.vocabulary, !v.upgrades.isEmpty {
            TutorSection("Word upgrades") {
                VStack(alignment: .leading, spacing: 8) {
                    ForEach(Array(v.upgrades.enumerated()), id: \.offset) { _, u in
                        HStack(alignment: .firstTextBaseline, spacing: 6) {
                            Text(u.word).foregroundStyle(Theme.muted)
                            Image(systemName: "arrow.right").font(.caption.weight(.heavy)).foregroundStyle(Theme.muted)
                            Text(u.better.joined(separator: " · ")).foregroundStyle(Theme.ink)
                        }
                        .font(.system(.subheadline, design: .rounded).weight(.bold))
                    }
                }
                .padding(14)
                .frame(maxWidth: .infinity, alignment: .leading)
                .panel()
            }
        }

    }

    /// The whole call: what the tutor said, each answer with its feedback, and practice attempts.
    @ViewBuilder
    private func conversation(_ r: S.CallReport) -> some View {
            VStack(alignment: .leading, spacing: 12) {
                ForEach(Array(r.transcript.enumerated()), id: \.offset) { _, t in
                    if t.who == .tutor {
                        HStack(alignment: .top, spacing: 8) {
                            Mascot(mood: .happy, size: 26, idle: false)
                            Text(t.text).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.ink)
                        }
                    } else if let practice = t.practice {
                        VStack(alignment: .trailing, spacing: 4) {
                            Text("Practice: “\(practice.target)”").font(.caption.weight(.heavy)).foregroundStyle(Theme.goodDark)
                            Text(t.text)
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(Theme.ink)
                                .padding(10)
                                .background(RoundedRectangle(cornerRadius: 14).fill(Theme.goodSoft))
                            Text("\(PracticeLine.headline(practice)) · \(PracticeLine.text(practice))")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(PracticeLine.good(practice) ? Theme.goodDark : Theme.muted)
                        }
                        .frame(maxWidth: .infinity, alignment: .trailing)
                    } else {
                        VStack(alignment: .trailing, spacing: 6) {
                            MarkedText(text: t.text, marks: t.feedback?.marks)
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(.white)
                                .padding(10)
                                .background(RoundedRectangle(cornerRadius: 14).fill(Theme.brand))
                                .frame(maxWidth: .infinity, alignment: .trailing)
                            if let f = t.feedback { FeedbackCard(feedback: f, compact: true) }
                        }
                    }
                }
            }
    }

    private func hero(_ r: S.CallReport) -> some View {
        HStack(spacing: 16) {
            if let overall = r.overall {
                ScoreBadge(score: overall, size: 76)
            } else {
                Mascot(mood: .happy, size: 70)
            }
            VStack(alignment: .leading, spacing: 4) {
                if let level = r.level {
                    Text("\(level.id) · \(level.name)").font(.system(.title3, design: .rounded).weight(.black))
                    Text("Estimated speaking level").font(.caption.weight(.bold)).foregroundStyle(Theme.muted)
                } else {
                    Text(r.topic.title).font(.system(.title3, design: .rounded).weight(.black))
                }
                HStack(spacing: 6) {
                    Chip(text: clock(r.seconds), color: Theme.sky)
                    Chip(text: "Focus: \(r.focus.label)", color: Theme.violet)
                }
            }
            Spacer(minLength: 0)
        }
        .padding(16)
        .panel(22)
    }

    /// Why there's no summary: nothing was said, saving failed, or the call was too short.
    private func emptyNote(_ r: S.CallReport) -> String {
        if r.stats.answers == 0 { return "You didn't say anything in this call, so there's nothing to report yet. Call again whenever you're ready!" }
        if r.status == .failed { return "Something went wrong saving this call." }
        return "That call was too short for a full report — the feedback on each answer is under Conversation."
    }

    private func stats(_ r: S.CallReport) -> some View {
        let s = r.stats
        return HStack(spacing: 8) {
            Stat(value: "\(Int(s.answers))", label: "answers")
            Stat(value: "\(Int(s.words))", label: "words")
            Stat(value: s.wpm.map { "\(Int($0))" } ?? "–", label: "words/min")
            Stat(value: "\(Int(s.fillers.total))", label: "fillers")
            Stat(value: "\(Int(s.corrections))", label: "fixes")
        }
    }

    private func load() async {
        // Straight after a call the report takes a little while: poll.
        for attempt in 0..<(fresh ? 75 : 1) {
            do {
                let r = try await app.backend.tutorCall(callId)
                report = r
                error = nil
                if r.status != .processing { return }
            } catch {
                if attempt > 2 || !fresh {
                    self.error = errorMessage(error)
                    return
                }
            }
            try? await Task.sleep(for: .seconds(2))
            if Task.isCancelled { return }
        }
    }

    private func delete() async {
        do {
            try await app.backend.deleteTutorCall(callId)
            app.revision += 1
            onDelete?()
            dismiss()
        } catch {
            self.error = errorMessage(error)
        }
    }
}

/// A titled block in the tutor screens.
struct TutorSection<Content: View>: View {
    let title: String
    @ViewBuilder var content: Content

    init(_ title: String, @ViewBuilder content: () -> Content) {
        self.title = title
        self.content = content()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(title).font(.system(.title3, design: .rounded).weight(.heavy)).foregroundStyle(Theme.ink)
            content
        }
    }
}

/// One skill: name, score bar and how it moved.
struct SkillLine: View {
    let name: String
    let icon: String
    let score: Double?
    let change: Double?
    let detail: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            HStack(spacing: 8) {
                Image(systemName: icon).foregroundStyle(score.map(Theme.tone) ?? Theme.muted).frame(width: 22)
                Text(name).font(.system(.subheadline, design: .rounded).weight(.heavy))
                Spacer()
                if let change, change != 0 {
                    Label("\(change > 0 ? "+" : "")\(Int(change))", systemImage: change > 0 ? "arrow.up" : "arrow.down")
                        .font(.caption.weight(.heavy))
                        .foregroundStyle(change > 0 ? Theme.goodDark : Theme.bad)
                }
                Text(score.map { "\(Int($0))" } ?? "–").font(.system(.headline, design: .rounded).weight(.black)).monospacedDigit()
            }
            ChunkyBar(value: (score ?? 0) / 100, color: score.map(Theme.tone) ?? Theme.line, height: 10)
            if let detail { Text(detail).font(.caption).foregroundStyle(Theme.muted) }
        }
    }
}

private struct Stat: View {
    let value: String
    let label: String

    var body: some View {
        VStack(spacing: 2) {
            Text(value).font(.system(.headline, design: .rounded).weight(.black)).monospacedDigit()
            Text(label).font(.system(size: 10, weight: .heavy)).foregroundStyle(Theme.muted)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 10)
        .panel(14)
    }
}

/// A row of pill tabs (the selected one filled), for switching between parts of a screen.
struct PillTabs<Option: Hashable & Identifiable>: View {
    @Binding var selection: Option
    let options: [Option]
    let title: (Option) -> String
    @Namespace private var pill

    var body: some View {
        HStack(spacing: 4) {
            ForEach(options) { option in
                let on = selection == option
                Button {
                    withAnimation(.spring(response: 0.3, dampingFraction: 0.85)) { selection = option }
                } label: {
                    Text(title(option))
                        .font(.system(.subheadline, design: .rounded).weight(.heavy))
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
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

/// One coached sound in a call: its score in the call and how it moved, the learner's level on it,
/// the drills, and the words that came out clearly or slipped.
private struct AccentCard: View {
    let sound: S.AccentReport

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top, spacing: 12) {
                VStack(alignment: .leading, spacing: 3) {
                    Label(sound.name, systemImage: "mouth.fill").font(.system(.headline, design: .rounded).weight(.heavy))
                    Text(movement).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.ink)
                    if let course = sound.course {
                        Text("Your level on this sound: \(Int(course))").font(.caption.weight(.semibold)).foregroundStyle(Theme.muted)
                    }
                }
                Spacer()
                if let score = sound.call { ScoreBadge(score: score, size: 46) }
            }
            if !sound.good.isEmpty || !sound.tricky.isEmpty {
                FlowLayout(spacing: 6) {
                    ForEach(sound.good, id: \.self) { w in
                        Label(w, systemImage: "checkmark").font(.caption.weight(.bold)).foregroundStyle(Theme.goodDark)
                            .padding(.horizontal, 8).padding(.vertical, 4).background(Capsule().fill(Theme.goodSoft))
                    }
                    ForEach(sound.tricky, id: \.self) { w in
                        Label(w, systemImage: "arrow.counterclockwise").font(.caption.weight(.bold)).foregroundStyle(Theme.bad)
                            .padding(.horizontal, 8).padding(.vertical, 4).background(Capsule().fill(Theme.bad.opacity(0.12)))
                    }
                }
            }
            ForEach(Array(sound.drills.enumerated()), id: \.offset) { i, d in
                VStack(alignment: .leading, spacing: 6) {
                    Text("Practice \(i + 1): \(d.words.filter(\.ok).count) of \(d.words.count) clear")
                        .font(.caption.weight(.heavy))
                        .foregroundStyle(Theme.violet)
                    FlowLayout(spacing: 6) {
                        ForEach(Array(d.words.enumerated()), id: \.offset) { _, w in DrillWordChip(word: w) }
                    }
                }
            }
            Label(sound.tip, systemImage: "lightbulb.fill").font(.caption.weight(.semibold)).foregroundStyle(Theme.ink)
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .panel()
    }

    /// "7 of 9 clear · 62 → 81 during the call".
    private var movement: String {
        var parts: [String] = []
        if sound.count > 0 { parts.append("\(Int(sound.clear)) of \(Int(sound.count)) clear") }
        // Only a real move (5+ points, as on the live meters): smaller changes are noise.
        if let first = sound.first, let last = sound.last, abs(Int(last) - Int(first)) >= 5, sound.count >= 2 {
            parts.append("\(Int(first)) → \(Int(last)) during the call")
        }
        if parts.isEmpty { parts.append(sound.drills.isEmpty ? "Not said in this call" : "Practised in this call") }
        return parts.joined(separator: " · ")
    }
}
