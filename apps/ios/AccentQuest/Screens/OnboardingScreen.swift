import AccentQuestAPI
import SwiftUI

/// First visit: name, courses, daily goal and a little about the learner (choices from GET /v1/options).
struct OnboardingScreen: View {
    let options: S.Options
    @Environment(AppSession.self) private var session
    @State private var name = ""
    @State private var tracks: Set<String> = ["accent"]
    @State private var mainTrack = "accent"
    @State private var dailyGoal = 50
    @State private var nativeLanguage = ""
    @State private var englishGoal = ""
    @State private var role = ""
    @State private var saving = false
    @State private var error: String?

    private var trimmedName: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        NavigationStack {
            Form {
                Section("What should we call you?") {
                    TextField("First name", text: $name)
                        .textContentType(.givenName)
                        .submitLabel(.done)
                }
                Section {
                    ForEach(options.tracks, id: \.id) { track in
                        Toggle(isOn: chosen(track.id.rawValue)) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("\(track.emoji) \(track.name)").font(.headline)
                                Text(track.tagline).font(.subheadline).foregroundStyle(.secondary)
                            }
                        }
                    }
                    if tracks.count > 1 {
                        Picker("Main focus", selection: $mainTrack) {
                            ForEach(options.tracks.filter { tracks.contains($0.id.rawValue) }, id: \.id) { Text($0.name).tag($0.id.rawValue) }
                        }
                    }
                } header: {
                    Text("What do you want to work on?")
                } footer: {
                    Text("You can change this later on the website (Settings).")
                }
                Section("Daily goal") {
                    Picker("Daily goal", selection: $dailyGoal) {
                        ForEach(options.dailyGoals, id: \.xp) { goal in
                            VStack(alignment: .leading) {
                                Text(goal.label).font(.headline)
                                Text(goal.detail).font(.caption).foregroundStyle(.secondary)
                            }
                            .tag(Int(goal.xp))
                        }
                    }
                    .pickerStyle(.inline)
                    .labelsHidden()
                }
                if tracks.contains("accent") {
                    Section {
                        Picker("First language", selection: $nativeLanguage) {
                            Text("Prefer not to say").tag("")
                            ForEach(options.nativeLanguages, id: \.id) { Text($0.name).tag($0.id) }
                        }
                        Picker("English for", selection: $englishGoal) {
                            Text("Choose").tag("")
                            ForEach(options.englishGoals, id: \.id) { Text($0.label).tag($0.id) }
                        }
                    } header: {
                        Text("Accent")
                    } footer: {
                        Text("Your first language decides what the check-up listens for most carefully.")
                    }
                }
                if tracks.contains("confident") {
                    Section("Clear & Confident") {
                        Picker("Your role", selection: $role) {
                            Text("Choose").tag("")
                            ForEach(options.roles, id: \.id) { Text($0.label).tag($0.id) }
                        }
                    }
                }
                if let error {
                    Section { ErrorBanner(message: error) }
                }
            }
            .navigationTitle("Welcome")
            .safeAreaInset(edge: .bottom) {
                BigButton(title: saving ? "Saving…" : "Start learning", disabled: saving || trimmedName.isEmpty || tracks.isEmpty) {
                    Task { await save() }
                }
                .padding()
                .background(.bar)
            }
        }
    }

    private func chosen(_ id: String) -> Binding<Bool> {
        Binding(
            get: { tracks.contains(id) },
            set: { on in
                if on { tracks.insert(id) } else if tracks.count > 1 { tracks.remove(id) }
                if !tracks.contains(mainTrack) { mainTrack = tracks.first ?? "accent" }
            }
        )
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
