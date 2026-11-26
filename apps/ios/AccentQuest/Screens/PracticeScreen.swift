import AccentQuestAPI
import SwiftUI

/// Practice: every way to practise besides the level trail (GET /v1/practice): what's due now,
/// daily review and the phrases saved from calls, what came up in calls, then the course's
/// boosters, check-ups, stories and role-plays (each also a live call with the tutor).
struct PracticeScreen: View {
    @Environment(AppSession.self) private var session
    @State private var error: String?
    @State private var lesson: LessonRequest?
    @State private var lockedReason: String?
    @State private var call: CallRequest?
    /// A role-play that can also be a live call: which way to practise it.
    @State private var choosing: S.PracticeItem?

    var body: some View {
        @Bindable var session = session
        NavigationStack(path: $session.practicePath) {
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    if let error { ErrorBanner(message: error) { Task { await load() } } }
                    if let practice = session.practice {
                        content(practice)
                    } else if error == nil {
                        Mascot(mood: .thinking, size: 90).frame(maxWidth: .infinity).padding(.top, 100)
                    }
                }
                .padding(.horizontal, 18)
                .padding(.bottom, 32)
            }
            .background(Theme.canvas)
            .navigationTitle("Practice")
            .refreshable { await load() }
            .task { if session.practice == nil { await load() } }
            .fullScreenCover(item: $lesson) { LessonScreen(request: $0) }
            .fullScreenCover(item: $call) { CallScreen(request: $0) }
            .tutorDestinations()
            .confirmationDialog(choosing?.title ?? "", isPresented: Binding(get: { choosing != nil }, set: { if !$0 { choosing = nil } }), titleVisibility: .visible, presenting: choosing) { item in
                if let topic = item.call {
                    Button("Live call with \(session.tutorName)") { call = CallRequest(topic: topic, title: item.title) }
                }
                Button("Quick role-play (5 turns)") { if let request = item.action.lessonRequest { lesson = request } }
            } message: { _ in
                Text("A real conversation, out loud — or five quick scripted turns.")
            }
            .alert("Not yet", isPresented: Binding(get: { lockedReason != nil }, set: { if !$0 { lockedReason = nil } })) {
                Button("OK", role: .cancel) {}
            } message: {
                Text(lockedReason ?? "")
            }
        }
    }

    @ViewBuilder
    private func content(_ practice: S.PracticeView) -> some View {
        if practice.recommended.isEmpty {
            MascotSays(text: "You're all caught up! Pick anything below for extra practice.", mood: .excited, size: 56)
        } else {
            PracticeGroup(title: "Recommended for you", sub: "Due now, most important first.") {
                ForEach(practice.recommended, id: \.id) { item in
                    PracticeRow(item: item, prominent: true, showCourse: practice.courses.count > 1) { start(item) }
                }
            }
        }

        PracticeGroup(title: "Every day", sub: nil) {
            ForEach(practice.everyday, id: \.id) { item in
                PracticeRow(item: item) { start(item) }
            }
        }

        if let calls = practice.fromCalls {
            PracticeGroup(title: calls.title, sub: calls.sub) {
                ForEach(calls.items, id: \.id) { item in
                    PracticeRow(item: item) { start(item) }
                }
            }
        }

        if practice.courses.count > 1 {
            Picker("Course", selection: Binding(get: { session.currentCourse }, set: { session.course = $0 })) {
                ForEach(practice.courses, id: \.track) { Text("\($0.emoji) \($0.name)").tag($0.track.rawValue) }
            }
            .pickerStyle(.segmented)
            .padding(.top, 4)
        }

        if let course = practice.courses.first(where: { $0.track.rawValue == session.currentCourse }) ?? practice.courses.first {
            ForEach(course.sections, id: \.id) { section in
                PracticeGroup(title: section.title, sub: section.sub) {
                    ForEach(section.items, id: \.id) { item in
                        PracticeRow(item: item) { start(item) }
                    }
                }
            }
        }
    }

    private func start(_ item: S.PracticeItem) {
        if let reason = item.locked {
            lockedReason = reason
            return
        }
        // The same situation is also a live call: let the learner pick.
        if item.call != nil {
            choosing = item
            return
        }
        switch item.action {
        case .call(let a): call = CallRequest(topic: a.topic, title: a.topic == "daily" ? "Chat with \(session.tutorName)" : item.title)
        case .screen(let a):
            if a.screen.rawValue == "phrases" { session.practicePath = [.phrases] } else { session.go(a.screen.rawValue) }
        default:
            if let request = item.action.lessonRequest { lesson = request }
        }
    }

    private func load() async {
        do {
            session.practice = try await session.backend.practice()
            error = nil
        } catch {
            self.error = errorMessage(error)
        }
    }
}

/// A titled group of practice rows.
private struct PracticeGroup<Content: View>: View {
    let title: String
    let sub: String?
    @ViewBuilder var content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.system(.title3, design: .rounded).weight(.heavy))
                if let sub { Text(sub).font(.footnote).foregroundStyle(Theme.muted) }
            }
            content
        }
    }
}

/// One way to practise: icon, title, detail; "Due" when recommended, a lock when it can't start yet.
private struct PracticeRow: View {
    let item: S.PracticeItem
    var prominent = false
    var showCourse = false
    let action: () -> Void

    var body: some View {
        let color = Self.color(item)
        let locked = item.locked != nil
        Button(action: action) {
            HStack(alignment: .center, spacing: 12) {
                Image(systemName: Self.icon(item.icon.rawValue))
                    .font(.system(size: 18, weight: .heavy))
                    .foregroundStyle(.white)
                    .frame(width: 44, height: 44)
                    .background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(locked ? Color(hex: 0xA3A8C3) : color))
                    .background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(locked ? Color(hex: 0x8A8FAA) : color.shade()).offset(y: 3))
                VStack(alignment: .leading, spacing: 3) {
                    HStack(spacing: 6) {
                        Text(item.title)
                            .font(.system(.headline, design: .rounded).weight(.heavy))
                            .foregroundStyle(locked ? Theme.muted : Theme.ink)
                            .lineLimit(2)
                        if showCourse, let track = item.track?.rawValue {
                            Text(track == "confident" ? "C&C" : "Accent")
                                .font(.system(size: 10, weight: .heavy))
                                .padding(.horizontal, 6)
                                .padding(.vertical, 2)
                                .background(Capsule().fill(Theme.course(track).opacity(0.14)))
                                .foregroundStyle(Theme.course(track))
                        }
                    }
                    Text(item.locked ?? item.detail).font(.caption.weight(.semibold)).foregroundStyle(Theme.muted).lineLimit(2)
                    if item.call != nil, item.locked == nil {
                        Label("Also as a live call", systemImage: "phone.fill")
                            .font(.caption2.weight(.heavy))
                            .foregroundStyle(Theme.violet)
                    }
                    if let quote = item.quote, !prominent {
                        Text("“\(quote)”").font(.caption.italic()).foregroundStyle(Theme.muted).lineLimit(1)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if let score = item.score {
                    Text("\(Int(score))").font(.headline.monospacedDigit()).foregroundStyle(Theme.tone(score))
                }
                if locked {
                    Image(systemName: "lock.fill").foregroundStyle(Theme.muted)
                } else if item.due {
                    Text("DUE")
                        .font(.system(size: 11, weight: .heavy))
                        .padding(.horizontal, 8)
                        .padding(.vertical, 4)
                        .background(Capsule().fill(Theme.flame))
                        .foregroundStyle(.white)
                } else {
                    Image(systemName: "chevron.right").font(.caption.weight(.heavy)).foregroundStyle(Theme.muted)
                }
            }
            .padding(12)
            .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(prominent ? color.opacity(0.5) : Theme.line, lineWidth: 2))
        }
        .buttonStyle(ChunkyButtonStyle(color: prominent ? color.opacity(0.08) : Theme.surface, shade: prominent ? color.opacity(0.5) : Theme.line, foreground: Theme.ink, radius: 18, depth: 4))
        .accessibilityHint(item.locked ?? "")
    }

    static func icon(_ kind: String) -> String {
        switch kind {
        case "review": return "arrow.triangle.2.circlepath"
        case "booster": return "bolt.fill"
        case "story": return "book.fill"
        case "roleplay": return "theatermasks.fill"
        case "checkup": return "stethoscope"
        case "speaking": return "waveform"
        case "phrases": return "text.quote"
        case "call": return "phone.fill"
        default: return "sparkles"
        }
    }

    static func color(_ item: S.PracticeItem) -> Color {
        switch item.icon.rawValue {
        case "review": return Theme.good
        case "booster": return Theme.flame
        case "story": return Theme.sky
        case "checkup", "speaking": return Theme.violet
        case "phrases": return Theme.good
        case "call": return Theme.violet
        default: return Theme.course(item.track?.rawValue ?? "accent")
        }
    }
}
