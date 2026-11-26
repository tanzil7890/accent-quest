import AccentQuestAPI
import SwiftUI

/// What to call about (and, for a mock interview, the job).
struct CallRequest: Identifiable, Hashable {
    let topic: String
    var details: String?
    var title: String
    /// The learner's call settings (corrections, pace, live feedback).
    var settings: S.TutorSettings?
    let id = UUID()
}

/// A live call with the tutor: talk naturally, interrupt any time, see feedback on each answer
/// as the conversation goes on (and practise a better version on the spot), then the report.
struct CallScreen: View {
    let request: CallRequest
    @Environment(AppSession.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var call = CallSession()
    @State private var confirmEnd = false
    @State private var droppedReport: String?

    var body: some View {
        Group {
            switch call.phase {
            case .connecting:
                Ringing(name: call.tutorName, topic: request.title) { call.end(); dismiss() }
            case .live, .ending:
                live
            case .ended(let callId, let report):
                NavigationStack {
                    CallReportScreen(callId: callId, fresh: true, expectReport: report)
                        .toolbar {
                            ToolbarItem(placement: .confirmationAction) {
                                Button("Done") { dismiss() }.fontWeight(.heavy)
                            }
                        }
                }
            case .failed(let message, let callId):
                if let droppedReport {
                    NavigationStack {
                        CallReportScreen(callId: droppedReport, fresh: true)
                            .toolbar {
                                ToolbarItem(placement: .confirmationAction) {
                                    Button("Done") { dismiss() }.fontWeight(.heavy)
                                }
                            }
                    }
                } else {
                    VStack(spacing: 18) {
                        Mascot(mood: .sad, size: 110)
                        Text("Call ended").font(.system(.title2, design: .rounded).weight(.black))
                        Text(message).multilineTextAlignment(.center).foregroundStyle(Theme.muted)
                        if let callId {
                            BigButton(title: "See what we covered", color: Theme.good) { droppedReport = callId }
                        }
                        BigButton(title: "Close", color: Theme.brand, secondary: callId != nil) { dismiss() }
                    }
                    .padding(28)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(Theme.canvas)
                }
            }
        }
        .task { await call.start(topic: request.topic, details: request.details, settings: request.settings, backend: app.backend) }
        .onDisappear {
            call.close()
            app.revision += 1
        }
        .interactiveDismissDisabled()
    }

    // MARK: the call

    private var live: some View {
        VStack(spacing: 0) {
            header
            Transcript(call: call)
            tray
            controls
        }
        .background(Theme.canvas)
        .animation(.spring(response: 0.35, dampingFraction: 0.85), value: call.practice)
        .animation(.spring(response: 0.35, dampingFraction: 0.85), value: call.lastPractice != nil)
        .alert("End the call?", isPresented: $confirmEnd) {
            Button("End call", role: .destructive) { call.end() }
            Button("Keep talking", role: .cancel) {}
        } message: {
            Text("You'll get your report right away.")
        }
    }

    private var header: some View {
        @Bindable var call = call
        return VStack(spacing: 10) {
            HStack(alignment: .center) {
                Label(clock(call.secondsLeft), systemImage: "timer")
                    .font(.system(.subheadline, design: .rounded).weight(.heavy))
                    .monospacedDigit()
                    .padding(.horizontal, 10)
                    .padding(.vertical, 5)
                    .background(Capsule().fill(.white.opacity(0.2)))
                Spacer()
                VStack(spacing: 1) {
                    Text(request.title).font(.system(.subheadline, design: .rounded).weight(.heavy)).lineLimit(1)
                    if !call.focus.isEmpty { Text("Focus: \(call.focus)").font(.caption2.weight(.bold)).opacity(0.85) }
                }
                Spacer()
                Menu {
                    Button("Say that more simply", systemImage: "text.bubble") { call.simpler() }
                    Picker("Tutor's pace", systemImage: "tortoise", selection: Binding(get: { call.pace }, set: { call.setPrefs(pace: $0) })) {
                        Text("Normal pace").tag(S.TutorSettings.pacePayload.normal)
                        Text("Slower, simpler").tag(S.TutorSettings.pacePayload.slow)
                    }
                    Picker("Corrections", systemImage: "checkmark.bubble", selection: Binding(get: { call.corrections }, set: { call.setPrefs(corrections: $0) })) {
                        Text("Gentle: on screen").tag(S.TutorSettings.correctionsPayload.gentle)
                        Text("Correct me out loud").tag(S.TutorSettings.correctionsPayload.direct)
                        Text("Never interrupt me").tag(S.TutorSettings.correctionsPayload.screen)
                    }
                    Toggle("Feedback during the call", systemImage: "list.bullet.rectangle", isOn: $call.liveFeedback)
                    Toggle("Accent coaching", systemImage: "mouth", isOn: Binding(get: { call.accent }, set: { call.setPrefs(accent: $0) }))
                } label: {
                    Image(systemName: "slider.horizontal.3")
                        .font(.system(size: 15, weight: .heavy))
                        .frame(width: 36, height: 30)
                        .background(Capsule().fill(.white.opacity(0.2)))
                }
                .accessibilityLabel("Call options")
            }
            .foregroundStyle(.white)

            Button { call.interrupt() } label: {
                ZStack {
                    Pulse(active: call.tutorSpeaking, color: .white)
                    Circle().fill(.white.opacity(0.92)).frame(width: 104, height: 104)
                    Mascot(mood: call.thinking ? .thinking : call.tutorSpeaking ? .excited : .happy, size: 80)
                }
                .frame(width: 140, height: 116)
            }
            .buttonStyle(.plain)
            .accessibilityLabel(call.tutorSpeaking ? "Interrupt \(call.tutorName)" : call.tutorName)

            HStack(spacing: 8) {
                if call.phase == .ending {
                    ProgressView().tint(.white)
                    Text("Wrapping up…")
                } else if let practice = call.practice {
                    LevelDots(level: call.muted ? 0 : call.level)
                    Text(practice.sound != nil ? "Your turn: say the words" : "Your turn: say it the better way")
                } else if call.thinking {
                    Text("\(call.tutorName) is thinking…")
                } else if call.tutorSpeaking {
                    Image(systemName: "waveform")
                    Text(call.duplex ? "\(call.tutorName) is talking — just speak to jump in" : "\(call.tutorName) is talking — tap to jump in")
                } else {
                    LevelDots(level: call.muted ? 0 : call.level)
                    Text(call.muted ? "You're muted" : "Listening… say anything")
                }
            }
            .font(.system(.footnote, design: .rounded).weight(.bold))
            .foregroundStyle(.white.opacity(0.92))
            .frame(height: 20)
            if call.accent, let coach = call.coach {
                SoundMeters(sounds: coach.sounds, busy: call.practice != nil) { call.drill($0) }
            } else if !call.tip.isEmpty, call.shown.count < 3 {
                Text("Today: \(call.tip)")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.white.opacity(0.85))
                    .multilineTextAlignment(.center)
            }
        }
        .padding(.horizontal, 18)
        .padding(.top, 8)
        .padding(.bottom, 12)
        .background(
            LinearGradient(colors: [Theme.brand, Theme.violet], startPoint: .topLeading, endPoint: .bottomTrailing)
                .ignoresSafeArea(edges: .top)
        )
    }

    /// Above the controls: practising, how the attempt went, or ideas for what to say.
    @ViewBuilder
    private var tray: some View {
        if let practice = call.practice {
            Group {
                if let sound = practice.sound {
                    DrillTray(drill: sound, heard: practice.heard, level: call.level) { call.stopPractice() }
                } else {
                    PracticeTray(practice: practice, level: call.level) { call.stopPractice() }
                }
            }
            .transition(.move(edge: .bottom).combined(with: .opacity))
        } else if let result = call.lastPractice {
            Group {
                if let sound = result.sound { DrillResultBanner(result: sound) } else { PracticeResultBanner(result: result) }
            }
            .transition(.move(edge: .bottom).combined(with: .opacity))
        } else if !call.hints.isEmpty || call.hintsLoading {
            HintTray(hints: call.hints, loading: call.hintsLoading)
        }
    }

    private var controls: some View {
        HStack(spacing: 18) {
            RoundControl(icon: "lightbulb.fill", label: "Help", color: Theme.gold) { call.askHint() }
            RoundControl(icon: "arrow.counterclockwise", label: "Repeat", color: Theme.sky, disabled: !call.canRepeat || call.tutorSpeaking) { call.repeatLast() }
            Button { confirmEnd = true } label: {
                Image(systemName: "phone.down.fill")
                    .font(.system(size: 26, weight: .heavy))
                    .frame(width: 70, height: 62)
            }
            .buttonStyle(ChunkyButtonStyle(color: Theme.bad, radius: 31))
            .accessibilityLabel("End call")
            .disabled(call.phase != .live)
            RoundControl(icon: call.muted ? "mic.slash.fill" : "mic.fill", label: call.muted ? "Unmute" : "Mute", color: call.muted ? Theme.bad : Theme.brand) {
                call.muted.toggle()
            }
        }
        .padding(.top, 12)
        .padding(.bottom, 6)
        .frame(maxWidth: .infinity)
        .background {
            Rectangle()
                .fill(Theme.surface)
                .shadow(color: .black.opacity(0.06), radius: 8, y: -2)
                .ignoresSafeArea(edges: .bottom)
        }
    }
}

// MARK: - Parts

/// "Calling…" while the call connects.
private struct Ringing: View {
    let name: String
    let topic: String
    let cancel: () -> Void

    var body: some View {
        VStack(spacing: 18) {
            Spacer()
            ZStack {
                Pulse(active: true, color: .white)
                Circle().fill(.white.opacity(0.92)).frame(width: 150, height: 150)
                Mascot(mood: .excited, size: 112)
            }
            .frame(width: 220, height: 200)
            Text("Calling \(name)…").font(.system(.title, design: .rounded).weight(.black))
            Text(topic).font(.headline).opacity(0.85)
            Spacer()
            Button(action: cancel) {
                Image(systemName: "phone.down.fill").font(.system(size: 28, weight: .heavy)).frame(width: 76, height: 66)
            }
            .buttonStyle(ChunkyButtonStyle(color: Theme.bad, radius: 33))
            .padding(.bottom, 30)
        }
        .foregroundStyle(.white)
        .frame(maxWidth: .infinity)
        .background(LinearGradient(colors: [Theme.brand, Theme.violet], startPoint: .top, endPoint: .bottom).ignoresSafeArea())
    }
}

/// Soft rings that pulse out while someone is talking.
private struct Pulse: View {
    let active: Bool
    let color: Color
    @State private var grow = false

    var body: some View {
        ZStack {
            ForEach(0..<3) { i in
                Circle()
                    .stroke(color.opacity(active ? 0.35 - Double(i) * 0.1 : 0), lineWidth: 3)
                    .scaleEffect(grow ? 1.25 + CGFloat(i) * 0.18 : 0.75)
            }
        }
        .frame(width: 120, height: 120)
        .animation(active ? .easeOut(duration: 1.1).repeatForever(autoreverses: false) : .default, value: grow)
        .onAppear { grow = true }
    }
}

/// Five dots that light up with the learner's voice.
private struct LevelDots: View {
    let level: Float
    var color: Color = .white

    var body: some View {
        HStack(spacing: 3) {
            ForEach(0..<5) { i in
                Capsule()
                    .fill(color.opacity(Float(i) / 5 < level ? 1 : 0.35))
                    .frame(width: 4, height: CGFloat(6 + i * 2))
            }
        }
        .animation(.easeOut(duration: 0.1), value: level)
    }
}

private struct RoundControl: View {
    let icon: String
    let label: String
    let color: Color
    var disabled = false
    let action: () -> Void

    var body: some View {
        VStack(spacing: 4) {
            Button(action: action) {
                Image(systemName: icon).font(.system(size: 19, weight: .heavy)).frame(width: 50, height: 46)
            }
            .buttonStyle(ChunkyButtonStyle(color: Theme.surface, shade: Theme.line, foreground: color, radius: 23, depth: 4))
            .disabled(disabled)
            Text(label).font(.caption2.weight(.heavy)).foregroundStyle(Theme.muted)
        }
    }
}

/// Ideas for what to say, above the controls.
private struct HintTray: View {
    let hints: [String]
    let loading: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Label("Try saying", systemImage: "lightbulb.fill").font(.caption.weight(.heavy)).foregroundStyle(Theme.goldDark)
            if loading && hints.isEmpty {
                ProgressView().frame(maxWidth: .infinity)
            }
            ForEach(hints, id: \.self) { hint in
                Text("“\(hint)”")
                    .font(.system(.subheadline, design: .rounded).weight(.semibold))
                    .foregroundStyle(Theme.ink)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 8)
                    .background(RoundedRectangle(cornerRadius: 12).fill(Theme.goldSoft))
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .frame(maxHeight: 230)
        .background(Theme.surface)
        .transition(.move(edge: .bottom).combined(with: .opacity))
    }
}

/// Practising: the sentence to say, what's being heard, and a way out.
private struct PracticeTray: View {
    let practice: CallSession.Practice
    let level: Float
    let skip: () -> Void
    @Environment(AppSession.self) private var app

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Label("Say it like this", systemImage: "mic.fill").font(.caption.weight(.heavy)).foregroundStyle(Theme.goodDark)
                Spacer()
                Button {
                    Task { await app.voice.play(practice.target, backend: app.backend) }
                } label: {
                    Label("Listen", systemImage: app.voice.playing == practice.target ? "speaker.wave.2.fill" : "speaker.wave.2")
                }
                .font(.caption.weight(.heavy))
                .foregroundStyle(Theme.goodDark)
            }
            Text(practice.target)
                .font(.system(.title3, design: .rounded).weight(.heavy))
                .foregroundStyle(Theme.ink)
                .fixedSize(horizontal: false, vertical: true)
            HStack(spacing: 8) {
                LevelDots(level: level, color: Theme.good)
                Text(practice.heard.isEmpty ? "Listening…" : practice.heard)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(Theme.muted)
                    .lineLimit(2)
                Spacer()
                Button("Skip", action: skip).font(.subheadline.weight(.heavy))
            }
        }
        .padding(16)
        .background(Theme.goodSoft)
    }
}

/// How a practice attempt went.
private struct PracticeResultBanner: View {
    let result: S.PracticeResult

    var body: some View {
        let good = PracticeLine.good(result)
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 12) {
                Image(systemName: good ? "checkmark.seal.fill" : "arrow.triangle.2.circlepath")
                    .font(.system(size: 26, weight: .heavy))
                    .foregroundStyle(good ? Theme.good : Theme.gold)
                VStack(alignment: .leading, spacing: 2) {
                    Text(PracticeLine.headline(result)).font(.system(.headline, design: .rounded).weight(.heavy))
                    Text(PracticeLine.text(result)).font(.caption.weight(.semibold)).foregroundStyle(Theme.muted)
                }
                Spacer()
                ScoreBadge(score: result.score, size: 44)
            }
            ForEach(Array(result.fixes.prefix(3).enumerated()), id: \.offset) { _, fix in
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Image(systemName: fix.used ? "checkmark.circle.fill" : "xmark.circle.fill")
                        .foregroundStyle(fix.used ? Theme.good : Theme.bad)
                    Text(fix.right).font(.subheadline.weight(.bold))
                    if !fix.used {
                        Text("not “\(fix.wrong)”").font(.caption.weight(.semibold)).foregroundStyle(Theme.muted)
                    }
                }
                .accessibilityElement(children: .combine)
                .accessibilityLabel(fix.used ? "Used: \(fix.right)" : "Not yet: say \(fix.right), not \(fix.wrong)")
            }
        }
        .padding(14)
        .background(Theme.surface)
    }
}

enum PracticeLine {
    /// Corrections are what the attempt is really about: used them all (or no corrections and a high score).
    static func good(_ r: S.PracticeResult) -> Bool {
        r.fixes.isEmpty ? r.score >= 85 : r.fixes.allSatisfy(\.used)
    }

    static func headline(_ r: S.PracticeResult) -> String {
        let used = r.fixes.filter(\.used).count
        if r.score >= 85 && used == r.fixes.count { return "Nailed it!" }
        if r.fixes.isEmpty { return "Almost — keep going" }
        if used == r.fixes.count { return r.fixes.count == 1 ? "You used the fix" : "You used every fix" }
        if used > 0 { return "\(used) of \(r.fixes.count) fixes used" }
        return "Not quite — try the fix"
    }

    /// "7 of 7 words · clarity 92" or "6 of 7 words · missed: new".
    static func text(_ r: S.PracticeResult) -> String {
        var parts = ["\(Int(r.matched)) of \(Int(r.total)) words"]
        if let c = r.clarity { parts.append("clarity \(Int(c))") }
        if !r.missed.isEmpty && r.matched * 5 >= r.total * 4 { parts.append("missed: \(r.missed.joined(separator: ", "))") }
        return parts.joined(separator: " · ")
    }
}

/// The conversation: the tutor's lines, the learner's answers (live), and feedback under each answer.
/// Follows the conversation like a chat app: new lines scroll into view while you're at the
/// bottom; once you scroll up (to read feedback or tap Try it) it stays put and offers a
/// "New messages" button instead of pulling you away.
private struct Transcript: View {
    let call: CallSession
    @State private var following = true
    @State private var unseen = false

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 12) {
                    ForEach(call.shown) { bubble in
                        CallBubble(
                            bubble: bubble,
                            live: call.liveFeedback,
                            canTry: call.practice == nil,
                            tryAgain: { call.tryAgain(bubble.key) },
                            practiseSound: call.accent && call.practice == nil ? { call.drill($0, word: $1) } : nil
                        )
                            .id(bubble.id)
                    }
                    Color.clear.frame(height: 1).id("end")
                        .onAppear {
                            following = true
                            unseen = false
                        }
                }
                .padding(16)
            }
            .simultaneousGesture(
                DragGesture(minimumDistance: 12).onChanged { drag in
                    // Finger moving down = scrolling back to earlier lines.
                    if drag.translation.height > 12 { following = false }
                }
            )
            .onChange(of: call.shown.map { "\($0.id)\($0.text.count)\($0.feedback != nil)\($0.practice != nil)" }) {
                if following {
                    withAnimation(.easeOut(duration: 0.25)) { proxy.scrollTo("end", anchor: .bottom) }
                } else {
                    unseen = true
                }
            }
            .overlay(alignment: .bottom) {
                if unseen {
                    Button {
                        following = true
                        unseen = false
                        withAnimation(.easeOut(duration: 0.25)) { proxy.scrollTo("end", anchor: .bottom) }
                    } label: {
                        Label("New messages", systemImage: "arrow.down")
                            .font(.subheadline.weight(.heavy))
                            .foregroundStyle(.white)
                            .padding(.horizontal, 16)
                            .padding(.vertical, 10)
                            .background(Capsule().fill(Theme.brand))
                            .shadow(color: .black.opacity(0.15), radius: 6, y: 2)
                    }
                    .buttonStyle(.plain)
                    .padding(.bottom, 10)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
                }
            }
            .animation(.easeOut(duration: 0.2), value: unseen)
        }
    }
}

private struct CallBubble: View {
    let bubble: CallSession.Bubble
    let live: Bool
    let canTry: Bool
    let tryAgain: () -> Void
    /// Accent coaching: practise a sound (and the word that slipped).
    let practiseSound: ((String, String?) -> Void)?

    var body: some View {
        switch bubble.who {
        case .tutor:
            HStack(alignment: .top, spacing: 8) {
                Mascot(mood: .happy, size: 30, idle: false)
                VStack(alignment: .leading, spacing: 4) {
                    Text(bubble.text.isEmpty ? "…" : bubble.text)
                        .font(.system(.body, design: .rounded).weight(.semibold))
                        .foregroundStyle(Theme.ink)
                    if bubble.interrupted {
                        Text("You jumped in").font(.caption2.weight(.heavy)).foregroundStyle(Theme.muted)
                    }
                }
                .padding(12)
                .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(Theme.surface))
                .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(Theme.line, lineWidth: 2))
                Spacer(minLength: 40)
            }
        case .you:
            VStack(alignment: .trailing, spacing: 8) {
                HStack {
                    Spacer(minLength: 40)
                    MarkedText(text: bubble.text, marks: live ? bubble.feedback?.marks : nil)
                        .font(.system(.body, design: .rounded).weight(.semibold))
                        .foregroundStyle(.white)
                        .padding(12)
                        .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(Theme.brand.opacity(bubble.done ? 1 : 0.7)))
                }
                if let feedback = bubble.feedback {
                    if live {
                        FeedbackCard(feedback: feedback, practice: bubble.practice, drill: bubble.drill, compact: true, onTry: canTry ? tryAgain : nil, onDrill: practiseSound)
                            .transition(.scale(scale: 0.95).combined(with: .opacity))
                    } else {
                        Label("Feedback saved for your report", systemImage: "checkmark.circle.fill")
                            .font(.caption.weight(.bold))
                            .foregroundStyle(Theme.muted)
                    }
                } else if bubble.done && live {
                    HStack(spacing: 6) {
                        ProgressView().controlSize(.mini)
                        Text("Checking your answer…").font(.caption.weight(.bold)).foregroundStyle(Theme.muted)
                    }
                }
            }
            .animation(.spring(response: 0.35, dampingFraction: 0.8), value: bubble.feedback != nil)
        }
    }
}

/// What the learner said, with fillers and softeners highlighted.
struct MarkedText: View {
    let text: String
    let marks: [S.TurnFeedback.marksPayloadPayload]?

    var body: some View {
        if let marks, !marks.isEmpty {
            marks.reduce(Text("")) { acc, m in
                let piece = Text(m.text + " ")
                switch m.tag {
                case .filler: return acc + piece.foregroundColor(Theme.gold).underline()
                case .hedge: return acc + piece.foregroundColor(Color(hex: 0xFFD6A5)).italic()
                default: return acc + piece
                }
            }
        } else {
            Text(text.isEmpty ? "…" : text)
        }
    }
}

/// Feedback on one answer. Compact during the call (scores, the better way to say it, Try it);
/// tap for the corrections, unclear words and the tip.
struct FeedbackCard: View {
    let feedback: S.TurnFeedback
    var practice: S.PracticeResult?
    /// A sound drill that came from this answer (accent coaching).
    var drill: S.PracticeResult?
    var compact = false
    /// Practise saying it the better way (only during a call).
    var onTry: (() -> Void)?
    /// Practise a sound: its area and the word that slipped (accent coaching, during a call).
    var onDrill: ((String, String?) -> Void)?
    @Environment(AppSession.self) private var app
    @State private var expanded = false

    private var open: Bool { !compact || expanded }
    private var canTry: Bool { onTry != nil && (feedback.better != nil || !feedback.fixes.isEmpty) }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Button {
                if compact { withAnimation(.spring(response: 0.3, dampingFraction: 0.85)) { expanded.toggle() } }
            } label: {
                HStack(spacing: 6) {
                    if let p = feedback.pronunciation { Chip(text: "Clarity \(Int(p))", color: Theme.tone(p)) }
                    if !feedback.fixes.isEmpty { Chip(text: "\(feedback.fixes.count) fix\(feedback.fixes.count == 1 ? "" : "es")", color: Theme.flame) }
                    if !feedback.fillers.isEmpty { Chip(text: "\(feedback.fillers.count) filler\(feedback.fillers.count == 1 ? "" : "s")", color: Theme.gold) }
                    if let wpm = feedback.wpm { Chip(text: "\(Int(wpm)) wpm", color: Theme.sky) }
                    if let s = soundsSaid { Chip(text: "Sounds \(s.clear)/\(s.count)", color: s.clear == s.count ? Theme.good : Theme.violet) }
                    Spacer(minLength: 0)
                    if compact {
                        Image(systemName: expanded ? "chevron.up" : "chevron.down").font(.caption.weight(.heavy)).foregroundStyle(Theme.muted)
                    }
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(expanded ? "Hide details" : "Show details")

            if !feedback.clear {
                Label(feedback.tip ?? "I couldn't hear that clearly.", systemImage: "ear.trianglebadge.exclamationmark")
                    .font(.caption.weight(.bold))
                    .foregroundStyle(Theme.flameDark)
            }

            if let better = feedback.better {
                VStack(alignment: .leading, spacing: 4) {
                    HStack {
                        Label("Say it like this", systemImage: "sparkles").font(.caption.weight(.heavy)).foregroundStyle(Theme.goodDark)
                        Spacer()
                        Button {
                            Task { await app.voice.play(better, backend: app.backend) }
                        } label: {
                            Image(systemName: app.voice.playing == better ? "speaker.wave.2.fill" : "speaker.wave.2")
                        }
                        .font(.subheadline.weight(.heavy))
                        .foregroundStyle(Theme.goodDark)
                        .accessibilityLabel("Hear it")
                    }
                    Text(better)
                        .font(.system(.subheadline, design: .rounded).weight(.semibold))
                        .foregroundStyle(Theme.ink)
                        .lineLimit(open ? nil : 2)
                }
                .padding(10)
                .background(RoundedRectangle(cornerRadius: 12).fill(Theme.goodSoft))
            } else if let first = feedback.fixes.first, !open {
                FixLine(fix: first, showWhy: false)
            }

            // Accent coaching: today's sounds in this answer (in the call: only the ones that slipped).
            ForEach(soundRows, id: \.target) { check in
                SoundCheckRow(check: check, detailed: open, onDrill: onDrill)
            }

            if open {
                ForEach(Array(feedback.fixes.enumerated()), id: \.offset) { _, fix in
                    FixLine(fix: fix, showWhy: true)
                }
                ForEach(Array(feedback.weak.prefix(2).enumerated()), id: \.offset) { _, w in
                    HStack(spacing: 6) {
                        Image(systemName: "waveform").foregroundStyle(Theme.violet)
                        Text(weakLine(w)).font(.caption.weight(.semibold)).foregroundStyle(Theme.ink)
                        Spacer(minLength: 0)
                        Button {
                            Task { await app.voice.play(w.word, backend: app.backend) }
                        } label: {
                            Image(systemName: "speaker.wave.2.fill").font(.caption)
                        }
                        .foregroundStyle(Theme.violet)
                    }
                }
                if let good = feedback.good {
                    Label(good, systemImage: "hand.thumbsup.fill").font(.caption.weight(.semibold)).foregroundStyle(Theme.goodDark)
                }
                if let tip = feedback.tip, feedback.clear {
                    Label(tip, systemImage: "lightbulb.fill").font(.caption.weight(.bold)).foregroundStyle(Theme.ink)
                }
            }

            if let practice {
                Label("Tried again: \(PracticeLine.headline(practice))", systemImage: PracticeLine.good(practice) ? "checkmark.seal.fill" : "arrow.triangle.2.circlepath")
                    .font(.caption.weight(.heavy))
                    .foregroundStyle(PracticeLine.good(practice) ? Theme.goodDark : Theme.goldDark)
            }
            if let sound = drill?.sound {
                let clear = sound.words.filter(\.ok).count
                Label("Sound practice: \(clear) of \(sound.words.count) clear", systemImage: clear == sound.words.count ? "checkmark.seal.fill" : "waveform")
                    .font(.caption.weight(.heavy))
                    .foregroundStyle(clear == sound.words.count ? Theme.goodDark : Theme.violet)
            }

            if canTry, let onTry {
                Button(action: onTry) {
                    Label(practice == nil ? "Try it — say it the better way" : "Try again", systemImage: "mic.fill")
                        .font(.system(.subheadline, design: .rounded).weight(.heavy))
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 9)
                }
                .buttonStyle(ChunkyButtonStyle(color: Theme.good, radius: 12, depth: 3))
            }
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .panel(16)
    }

    /// Today's sounds said in this answer: all of them in the report or when opened, else the ones that slipped.
    private var soundRows: [S.SoundCheck] {
        let said = (feedback.sounds ?? []).filter { $0.count > 0 }
        return open ? said : said.filter { !$0.missed.isEmpty }
    }

    private var soundsSaid: (clear: Int, count: Int)? {
        let said = (feedback.sounds ?? []).filter { $0.count > 0 }
        guard !said.isEmpty else { return nil }
        return (Int(said.reduce(0) { $0 + $1.clear }), Int(said.reduce(0) { $0 + $1.count }))
    }

    private func weakLine(_ w: S.TurnFeedback.weakPayloadPayload) -> String {
        if let sound = w.sound, let heard = w.heard { return "“\(w.word)”: /\(sound)/ came out like /\(heard)/" }
        if let sound = w.sound { return "“\(w.word)”: work on the /\(sound)/ sound" }
        return "“\(w.word)” wasn't clear"
    }
}

/// One correction: what was said → the better way (and the rule).
private struct FixLine: View {
    let fix: S.TurnFix
    let showWhy: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text(fix.wrong).strikethrough().foregroundStyle(Theme.bad)
                Image(systemName: "arrow.right").font(.caption.weight(.heavy)).foregroundStyle(Theme.muted)
                Text(fix.right).foregroundStyle(Theme.goodDark)
            }
            .font(.system(.subheadline, design: .rounded).weight(.bold))
            if showWhy { Text(fix.why).font(.caption).foregroundStyle(Theme.muted) }
        }
    }
}

struct Chip: View {
    let text: String
    let color: Color

    var body: some View {
        Text(text)
            .font(.caption2.weight(.heavy))
            .foregroundStyle(color.shade(0.25))
            .padding(.horizontal, 8)
            .padding(.vertical, 4)
            .background(Capsule().fill(color.opacity(0.16)))
    }
}

// MARK: - Accent coaching

/// "TH sounds: 1 of 2 clear" with the words that slipped (and what they sounded like) and, during
/// a call, a button to practise the sound.
struct SoundCheckRow: View {
    let check: S.SoundCheck
    var detailed = true
    var onDrill: ((String, String?) -> Void)?
    @Environment(AppSession.self) private var app

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) {
                Image(systemName: "waveform").foregroundStyle(Theme.violet)
                Text(check.name).font(.caption.weight(.heavy)).foregroundStyle(Theme.ink)
                Text("\(Int(check.clear)) of \(Int(check.count)) clear").font(.caption.weight(.semibold)).foregroundStyle(Theme.muted)
                Spacer(minLength: 0)
                if let onDrill, !check.missed.isEmpty {
                    Button { onDrill(check.target, check.missed.first?.word) } label: {
                        Label("Practise", systemImage: "mic.fill").font(.caption.weight(.heavy))
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(Theme.violet)
                    .controlSize(.mini)
                }
            }
            FlowLayout(spacing: 6) {
                ForEach(Array(check.missed.enumerated()), id: \.offset) { _, m in
                    Button {
                        Task { await app.voice.play(m.word, backend: app.backend) }
                    } label: {
                        Text(m.heard.map { "“\(m.word)” sounded like \($0)" } ?? "“\(m.word)”")
                            .font(.caption.weight(.bold))
                            .foregroundStyle(Theme.bad)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 4)
                            .background(Capsule().fill(Theme.bad.opacity(0.12)))
                    }
                    .buttonStyle(.plain)
                    .accessibilityHint("Hear it")
                }
                if detailed {
                    ForEach(check.good, id: \.self) { w in
                        Label(w, systemImage: "checkmark")
                            .font(.caption.weight(.bold))
                            .foregroundStyle(Theme.goodDark)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 4)
                            .background(Capsule().fill(Theme.goodSoft))
                    }
                }
            }
            if detailed, let tip = check.tip, !check.missed.isEmpty {
                Text(tip).font(.caption).foregroundStyle(Theme.muted)
            }
        }
        .padding(10)
        .background(RoundedRectangle(cornerRadius: 12).fill(Theme.violet.opacity(0.07)))
    }
}

/// Today's sounds during a call: this call's score so far and which way it's going. Tap one to practise it.
private struct SoundMeters: View {
    let sounds: [S.CoachSound]
    let busy: Bool
    let practise: (String) -> Void

    var body: some View {
        if sounds.isEmpty {
            Label("Listening to your sounds…", systemImage: "ear")
                .font(.caption.weight(.bold))
                .foregroundStyle(.white.opacity(0.9))
        } else {
            HStack(spacing: 8) {
                ForEach(sounds, id: \.id) { s in
                    Button { practise(s.id) } label: {
                        HStack(spacing: 5) {
                            Image(systemName: "mouth.fill").font(.caption2)
                            Text(s.name).lineLimit(1).minimumScaleFactor(0.8)
                            if let score = s.call {
                                Text("\(Int(score))").monospacedDigit()
                                if let trend = trend(s) {
                                    Image(systemName: trend > 0 ? "arrow.up.right" : "arrow.down.right")
                                        .foregroundStyle(trend > 0 ? Color(hex: 0xA7F3D0) : Color(hex: 0xFECACA))
                                }
                            } else {
                                Text("–")
                            }
                        }
                        .font(.caption.weight(.heavy))
                        .foregroundStyle(.white)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 6)
                        .background(Capsule().fill(.white.opacity(0.2)))
                    }
                    .buttonStyle(.plain)
                    .disabled(busy)
                    .accessibilityLabel("\(s.name)\(s.call.map { ", \(Int($0)) this call" } ?? ""). Practise it.")
                }
            }
        }
    }

    /// Up or down by 5 or more since the first answer with the sound.
    private func trend(_ s: S.CoachSound) -> Int? {
        guard let first = s.first, let last = s.last, s.count >= 2 else { return nil }
        let d = Int(last - first)
        return abs(d) >= 5 ? d : nil
    }
}

/// A sound drill: the words to say, how to make the sound, and the live caption.
private struct DrillTray: View {
    let drill: S.DrillPlan
    let heard: String
    let level: Float
    let skip: () -> Void
    @Environment(AppSession.self) private var app

    var body: some View {
        let words = drill.words.joined(separator: ", ")
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Label("Say these words · \(drill.name)", systemImage: "mouth.fill").font(.caption.weight(.heavy)).foregroundStyle(Theme.violet)
                Spacer()
                Button {
                    Task { await app.voice.play(words, backend: app.backend) }
                } label: {
                    Label("Listen", systemImage: app.voice.playing == words ? "speaker.wave.2.fill" : "speaker.wave.2")
                }
                .font(.caption.weight(.heavy))
                .foregroundStyle(Theme.violet)
            }
            HStack(spacing: 8) {
                ForEach(drill.words, id: \.self) { w in
                    Text(w)
                        .font(.system(.title3, design: .rounded).weight(.heavy))
                        .foregroundStyle(Theme.ink)
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 8)
                        .background(RoundedRectangle(cornerRadius: 12).fill(Theme.surface))
                }
            }
            Label(drill.tip, systemImage: "lightbulb.fill").font(.caption.weight(.semibold)).foregroundStyle(Theme.ink)
            HStack(spacing: 8) {
                LevelDots(level: level, color: Theme.violet)
                Text(heard.isEmpty ? "Listening…" : heard)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(Theme.muted)
                    .lineLimit(1)
                Spacer()
                Button("Skip", action: skip).font(.subheadline.weight(.heavy))
            }
        }
        .padding(16)
        .background(Theme.violet.opacity(0.1))
        .background(Theme.surface)
    }
}

/// How a sound drill went, word by word.
private struct DrillResultBanner: View {
    let result: S.DrillResult

    var body: some View {
        let clear = result.words.filter(\.ok).count
        let all = clear == result.words.count
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 12) {
                Image(systemName: all ? "checkmark.seal.fill" : "waveform")
                    .font(.system(size: 26, weight: .heavy))
                    .foregroundStyle(all ? Theme.good : Theme.violet)
                VStack(alignment: .leading, spacing: 2) {
                    Text(all ? "Every word clear!" : clear == 0 ? "Not yet — keep the tip in mind" : "\(clear) of \(result.words.count) clear")
                        .font(.system(.headline, design: .rounded).weight(.heavy))
                    Text(result.name).font(.caption.weight(.semibold)).foregroundStyle(Theme.muted)
                }
                Spacer()
                ScoreBadge(score: result.score, size: 44)
            }
            FlowLayout(spacing: 6) {
                ForEach(Array(result.words.enumerated()), id: \.offset) { _, w in
                    DrillWordChip(word: w)
                }
            }
        }
        .padding(14)
        .background(Theme.surface)
    }
}

/// One drill word: clear (✓) or not, and what it sounded like.
struct DrillWordChip: View {
    let word: S.DrillWord

    var body: some View {
        HStack(spacing: 4) {
            Image(systemName: word.ok ? "checkmark.circle.fill" : "xmark.circle.fill")
            Text(word.word).fontWeight(.heavy)
            if !word.ok {
                Text(word.heard.map { "like \($0)" } ?? (word.score == nil ? "not heard" : "not clear"))
                    .foregroundStyle(Theme.muted)
            }
        }
        .font(.caption)
        .foregroundStyle(word.ok ? Theme.goodDark : Theme.bad)
        .padding(.horizontal, 8)
        .padding(.vertical, 5)
        .background(Capsule().fill((word.ok ? Theme.good : Theme.bad).opacity(0.12)))
        .accessibilityElement(children: .combine)
    }
}
