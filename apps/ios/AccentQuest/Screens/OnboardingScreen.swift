import AccentQuestAPI
import SwiftUI

/// First visit, one question at a time with the buddy: name, courses, daily goal, and a little
/// about the learner (choices from GET /v1/options).
struct OnboardingScreen: View {
    let options: S.Options
    @Environment(AppSession.self) private var session
    @State private var step = 0
    @State private var name = ""
    @State private var tracks: Set<String> = ["accent"]
    @State private var mainTrack = "accent"
    @State private var dailyGoal = 50
    @State private var nativeLanguage = ""
    @State private var englishGoal = ""
    @State private var role = ""
    @State private var saving = false
    @State private var error: String?
    @FocusState private var nameFocused: Bool

    private let steps = 4
    private var trimmedName: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 12) {
                Button {
                    withAnimation(.spring(response: 0.4, dampingFraction: 0.85)) { step -= 1 }
                } label: {
                    Image(systemName: "chevron.left").font(.system(size: 20, weight: .heavy)).foregroundStyle(Theme.muted).frame(width: 36, height: 36)
                }
                .opacity(step > 0 ? 1 : 0)
                .disabled(step == 0)
                .accessibilityLabel("Back")
                ChunkyBar(value: Double(step + 1) / Double(steps), color: Theme.good, height: 16)
            }
            .padding(.horizontal)
            .padding(.vertical, 10)

            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    switch step {
                    case 0: nameStep
                    case 1: coursesStep
                    case 2: goalStep
                    default: aboutStep
                    }
                    if let error { ErrorBanner(message: error) }
                }
                .padding(.horizontal, 20)
                .padding(.vertical, 12)
                .id(step)
                .transition(.asymmetric(insertion: .move(edge: .trailing).combined(with: .opacity), removal: .move(edge: .leading).combined(with: .opacity)))
            }
            .scrollDismissesKeyboard(.interactively)

            BigButton(
                title: step == steps - 1 ? (saving ? "Saving…" : "Start learning") : "Continue",
                color: step == steps - 1 ? Theme.good : Theme.brand,
                disabled: !canContinue || saving
            ) {
                if step == steps - 1 {
                    Task { await save() }
                } else {
                    nameFocused = false
                    withAnimation(.spring(response: 0.4, dampingFraction: 0.85)) { step += 1 }
                }
            }
            .padding(.horizontal, 20)
            .padding(.vertical, 12)
        }
        .background(Theme.surface)
        .onAppear { nameFocused = true }
    }

    private var canContinue: Bool {
        switch step {
        case 0: return !trimmedName.isEmpty
        case 1: return !tracks.isEmpty
        default: return true
        }
    }

    // MARK: Steps

    private var nameStep: some View {
        VStack(alignment: .leading, spacing: 22) {
            MascotSays(text: "Hi! I'm your speaking buddy. What should I call you?", mood: .excited, size: 80)
            TextField("Your first name", text: $name)
                .font(.system(.title2, design: .rounded).weight(.bold))
                .textContentType(.givenName)
                .submitLabel(.next)
                .focused($nameFocused)
                .onSubmit { if canContinue { withAnimation { step = 1 } } }
                .padding(.horizontal, 18)
                .padding(.vertical, 16)
                .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(Theme.canvas))
                .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(nameFocused ? Theme.brand : Theme.line, lineWidth: 2))
        }
    }

    private var coursesStep: some View {
        VStack(alignment: .leading, spacing: 16) {
            MascotSays(text: "Nice to meet you, \(trimmedName)! What do you want to work on?", mood: .happy, size: 64)
            ForEach(options.tracks, id: \.id) { track in
                let on = tracks.contains(track.id.rawValue)
                Button {
                    toggle(track.id.rawValue)
                } label: {
                    HStack(spacing: 14) {
                        Text(track.emoji).font(.system(size: 40))
                        VStack(alignment: .leading, spacing: 3) {
                            Text(track.name).font(.system(.title3, design: .rounded).weight(.heavy))
                            Text(track.tagline).font(.subheadline).foregroundStyle(Theme.muted).multilineTextAlignment(.leading)
                        }
                        Spacer(minLength: 0)
                        Image(systemName: on ? "checkmark.circle.fill" : "circle")
                            .font(.title2)
                            .foregroundStyle(on ? Theme.brand : Theme.line)
                    }
                    .padding(16)
                    .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).strokeBorder(on ? Theme.brand : Theme.line, lineWidth: 2))
                }
                .buttonStyle(ChunkyButtonStyle(color: on ? Theme.brandSoft : Theme.surface, shade: on ? Theme.brand : Theme.line, foreground: Theme.ink, radius: 20, depth: 4))
            }
            if tracks.count > 1 {
                HStack {
                    Text("Main focus").font(.headline)
                    Spacer()
                    Picker("Main focus", selection: $mainTrack) {
                        ForEach(options.tracks.filter { tracks.contains($0.id.rawValue) }, id: \.id) { Text($0.name).tag($0.id.rawValue) }
                    }
                }
                .padding(14)
                .panel()
            }
            Text("You can change this any time in Settings.").font(.footnote).foregroundStyle(Theme.muted)
        }
    }

    private var goalStep: some View {
        VStack(alignment: .leading, spacing: 14) {
            MascotSays(text: "How much practice a day? Little and often works best.", mood: .thinking, size: 64)
            ForEach(options.dailyGoals, id: \.xp) { goal in
                let on = dailyGoal == Int(goal.xp)
                Button {
                    dailyGoal = Int(goal.xp)
                } label: {
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(goal.label).font(.system(.headline, design: .rounded).weight(.heavy))
                            Text(goal.detail).font(.subheadline).foregroundStyle(Theme.muted)
                        }
                        Spacer()
                        Label("\(Int(goal.xp)) XP", systemImage: "bolt.fill")
                            .font(.subheadline.weight(.heavy))
                            .foregroundStyle(on ? Theme.goldDark : Theme.muted)
                    }
                    .padding(16)
                    .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(on ? Theme.brand : Theme.line, lineWidth: 2))
                }
                .buttonStyle(ChunkyButtonStyle(color: on ? Theme.brandSoft : Theme.surface, shade: on ? Theme.brand : Theme.line, foreground: Theme.ink, radius: 18, depth: 4))
            }
        }
    }

    private var aboutStep: some View {
        VStack(alignment: .leading, spacing: 14) {
            MascotSays(text: "Last thing! This helps me listen for the right sounds.", mood: .happy, size: 64)
            VStack(spacing: 0) {
                if tracks.contains("accent") {
                    choice("First language", selection: $nativeLanguage, none: "Not set", items: options.nativeLanguages.map { ($0.id, $0.name) })
                    Divider()
                    choice("English mostly for", selection: $englishGoal, none: "Choose", items: options.englishGoals.map { ($0.id, $0.label) })
                }
                if tracks.contains("confident") {
                    if tracks.contains("accent") { Divider() }
                    choice("Your role", selection: $role, none: "Choose", items: options.roles.map { ($0.id, $0.label) })
                }
            }
            .padding(.horizontal, 14)
            .panel()
            Text("Optional. Your first language decides what the check-up listens for most carefully.")
                .font(.footnote)
                .foregroundStyle(Theme.muted)
        }
    }

    private func choice(_ title: String, selection: Binding<String>, none: String, items: [(id: String, name: String)]) -> some View {
        HStack {
            Text(title).font(.headline)
            Spacer()
            Picker(title, selection: selection) {
                Text(none).tag("")
                ForEach(items, id: \.id) { Text($0.name).tag($0.id) }
            }
        }
        .padding(.vertical, 8)
    }

    private func toggle(_ id: String) {
        if tracks.contains(id) {
            if tracks.count > 1 { tracks.remove(id) }
        } else {
            tracks.insert(id)
        }
        if !tracks.contains(mainTrack) { mainTrack = tracks.first ?? "accent" }
    }

    private func save() async {
        saving = true
        error = nil
        let draft = OnboardingDraft(
            name: String(trimmedName.prefix(40)),
            dailyGoal: dailyGoal,
            nativeLanguage: nativeLanguage.isEmpty ? nil : nativeLanguage,
            englishGoal: englishGoal.isEmpty ? nil : englishGoal,
            role: role.isEmpty ? nil : role,
            tracks: ["accent", "confident"].filter { tracks.contains($0) },
            mainTrack: tracks.count > 1 ? mainTrack : (tracks.first ?? "accent")
        )
        do {
            session.state = try await session.backend.completeOnboarding(draft)
            session.phase = .ready
        } catch {
            self.error = errorMessage(error)
        }
        saving = false
    }
}
