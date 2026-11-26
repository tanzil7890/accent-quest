import AccentQuestAPI
import SwiftUI

/// Settings (opened from Profile): courses, profile, daily goal, your data (reset, delete) and the account.
/// Each change saves right away (PATCH /v1/me), like the website.
struct SettingsScreen: View {
    @Environment(AppSession.self) private var session
    @State private var options: S.Options?
    @State private var name = ""
    @State private var error: String?
    @State private var working: String?
    @State private var confirmSignOut = false
    @State private var confirmReset = false
    @State private var confirmDelete = false
    @FocusState private var nameFocused: Bool

    var body: some View {
        // Pushed from Profile, inside its navigation stack.
        Group {
            Form {
                if let error {
                    Section { ErrorBanner(message: error) { self.error = nil } }
                }
                if let profile = session.state?.profile {
                    if let options {
                        courses(profile, options)
                        about(profile, options)
                        dailyGoal(profile, options)
                    } else {
                        Section {
                            HStack(spacing: 10) {
                                ProgressView()
                                Text("Loading your settings…").foregroundStyle(.secondary)
                            }
                        }
                    }
                    if let sharing = profile.orgSharing?.rawValue { company(sharing) }
                }
                yourData
                account
            }
            .navigationTitle("Settings")
            .disabled(working != nil)
            .task { await loadOptions() }
            .onAppear { name = session.state?.profile?.name ?? "" }
            .onChange(of: nameFocused) { _, focused in if !focused { saveName() } }
            .confirmationDialog("Sign out of Accent Quest?", isPresented: $confirmSignOut, titleVisibility: .visible) {
                Button("Sign out", role: .destructive) { Task { await session.signOut() } }
            }
            .confirmationDialog("Erase all progress?", isPresented: $confirmReset, titleVisibility: .visible) {
                Button("Erase everything", role: .destructive) { Task { await reset() } }
            } message: {
                Text("XP, streaks, levels, check-ups and your plan are erased. Your account and settings stay. This can't be undone.")
            }
            .alert("Delete your account?", isPresented: $confirmDelete) {
                Button("Delete account", role: .destructive) { Task { await deleteAccount() } }
                Button("Cancel", role: .cancel) {}
            } message: {
                Text("Your account, progress, check-ups and settings are deleted for good, on the website too. This can't be undone.")
            }
        }
    }

    // MARK: - Sections

    /// Which courses are on, and which one Learn opens on. Turning one off only hides it.
    private func courses(_ profile: S.Profile, _ options: S.Options) -> some View {
        let on = profile.tracks.map(\.rawValue)
        return Section {
            ForEach(options.tracks, id: \.id) { track in
                Toggle(isOn: Binding(
                    get: { on.contains(track.id.rawValue) },
                    set: { setCourse(track.id.rawValue, on: $0, profile, options) }
                )) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("\(track.emoji) \(track.name)").font(.headline)
                        Text(track.tagline).font(.subheadline).foregroundStyle(.secondary)
                    }
                }
                .disabled(on == [track.id.rawValue])
            }
            if on.count > 1 {
                Picker("Main focus", selection: Binding(
                    get: { profile.mainTrack.rawValue },
                    set: { main in save(ProfilePatchDraft(mainTrack: main), "your main focus") { $0.mainTrack = S.Track(rawValue: main) ?? $0.mainTrack } }
                )) {
                    ForEach(options.tracks.filter { on.contains($0.id.rawValue) }, id: \.id) { Text($0.name).tag($0.id.rawValue) }
                }
            }
        } header: {
            Text("Your courses")
        } footer: {
            Text("Turn a course off any time: your levels and scores are kept and come back when you turn it on again.")
        }
    }

    private func about(_ profile: S.Profile, _ options: S.Options) -> some View {
        Section {
            TextField("First name", text: $name)
                .textContentType(.givenName)
                .submitLabel(.done)
                .focused($nameFocused)
                .onSubmit { saveName() }
            choice("First language", none: "Not set", value: profile.nativeLanguage, items: options.nativeLanguages.map { ($0.id, $0.name) }, what: "your language") {
                ProfilePatchDraft(nativeLanguage: $0)
            } apply: { $0.nativeLanguage = $1 }
            choice("English mostly for", none: "Not set", value: profile.englishGoal, items: options.englishGoals.map { ($0.id, $0.label) }, what: "your goal") {
                ProfilePatchDraft(englishGoal: $0)
            } apply: { $0.englishGoal = $1 }
            choice("Your role", none: "Not set", value: profile.role, items: options.roles.map { ($0.id, $0.label) }, what: "your role") {
                ProfilePatchDraft(role: $0)
            } apply: { $0.role = $1 }
            choice("What you do", none: "Prefer not to say", value: profile.field, items: options.fields.map { ($0.id, $0.label) }, what: "that") {
                ProfilePatchDraft(field: $0)
            } apply: { $0.field = $1 }
            VStack(alignment: .leading, spacing: 10) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("🇺🇸 English · American accent").font(.subheadline.weight(.semibold))
                    Text("The voice you learn from. More accents coming soon.").font(.caption).foregroundStyle(.secondary)
                }
                ModelButtons(text: options.voicePreviewPhrase)
            }
            .padding(.vertical, 4)
        } header: {
            Text("Profile")
        } footer: {
            Text("These shape your next check-up. Your current plan stays as it is.")
        }
    }

    private func dailyGoal(_ profile: S.Profile, _ options: S.Options) -> some View {
        Section("Daily goal") {
            Picker("Daily goal", selection: Binding(
                get: { Int(profile.dailyGoal) },
                set: { xp in save(ProfilePatchDraft(dailyGoal: xp), "your goal") { $0.dailyGoal = Double(xp) } }
            )) {
                ForEach(options.dailyGoals, id: \.xp) { goal in
                    VStack(alignment: .leading) {
                        Text("\(goal.label) · \(Int(goal.xp)) XP").font(.headline)
                        Text(goal.detail).font(.caption).foregroundStyle(.secondary)
                    }
                    .tag(Int(goal.xp))
                }
            }
            .pickerStyle(.inline)
            .labelsHidden()
        }
    }

    /// Company accounts that were asked: whether the organization's admins see a progress summary.
    private func company(_ sharing: String) -> some View {
        Section {
            Toggle("Share my progress with my organization", isOn: Binding(
                get: { sharing == "shared" },
                set: { on in
                    let value = on ? "shared" : "private"
                    save(ProfilePatchDraft(orgSharing: value), "your sharing choice") { $0.orgSharing = .init(rawValue: value) }
                }
            ))
        } header: {
            Text("Your company")
        } footer: {
            Text("Admins would see your lessons, streak, check-up scores and focus areas — never recordings or what you said.")
        }
    }

    private var yourData: some View {
        Section {
            Button(role: .destructive) { confirmReset = true } label: {
                HStack {
                    Text("Reset progress")
                    if working == "reset" { Spacer(); ProgressView() }
                }
            }
            Button(role: .destructive) { confirmDelete = true } label: {
                HStack {
                    Text("Delete account")
                    if working == "delete" { Spacer(); ProgressView() }
                }
            }
        } header: {
            Text("Your data")
        } footer: {
            Text("""
            Your progress and check-up results are saved to your account, so they follow you to any device. \
            Recordings are never stored: they're sent to Microsoft Azure to be scored and then discarded. \
            In Clear & Confident answers the recording also goes to OpenAI to be written down word for word, and \
            Claude reads those words to check your structure; neither the recording nor the words are kept. \
            In conversations and role-plays, the words you said (text only) go to Anthropic Claude to write the \
            next line and aren't stored.
            """)
        }
    }

    private var account: some View {
        Section {
            Button("Sign out", role: .destructive) { confirmSignOut = true }
            LabeledContent("Version", value: version)
            LabeledContent("Server", value: session.backend.baseURL.host() ?? session.backend.baseURL.absoluteString)
        }
    }

    // MARK: - Pieces

    /// A picker over a list of choices, with a "none" row that clears it.
    private func choice(
        _ title: String,
        none: String,
        value: String?,
        items: [(id: String, name: String)],
        what: String,
        patch: @escaping (String) -> ProfilePatchDraft,
        apply: @escaping (inout S.Profile, String?) -> Void
    ) -> some View {
        Picker(title, selection: Binding(
            get: { value ?? "" },
            set: { id in save(patch(id), what) { apply(&$0, id.isEmpty ? nil : id) } }
        )) {
            Text(none).tag("")
            ForEach(items, id: \.id) { Text($0.name).tag($0.id) }
        }
    }

    private var version: String {
        let info = Bundle.main.infoDictionary
        let short = info?["CFBundleShortVersionString"] as? String ?? ""
        let build = info?["CFBundleVersion"] as? String ?? ""
        return build.isEmpty ? short : "\(short) (\(build))"
    }

    // MARK: - Saving

    /// Show the change at once, save it, then take the server's state (or undo it on failure).
    private func save(_ patch: ProfilePatchDraft, _ what: String, apply: (inout S.Profile) -> Void) {
        let before = session.state
        if var profile = session.state?.profile {
            apply(&profile)
            session.state?.profile = profile
        }
        Task {
            do {
                session.state = try await session.backend.updateProfile(patch)
                session.revision += 1
                error = nil
            } catch {
                session.state = before
                self.error = "Couldn't save \(what). \(errorMessage(error))"
            }
        }
    }

    private func setCourse(_ id: String, on: Bool, _ profile: S.Profile, _ options: S.Options) {
        let current = Set(profile.tracks.map(\.rawValue))
        let next = options.tracks.map(\.id.rawValue).filter { $0 == id ? on : current.contains($0) }
        guard !next.isEmpty else { return } // always at least one course
        let main = next.contains(profile.mainTrack.rawValue) ? profile.mainTrack.rawValue : next[0]
        save(ProfilePatchDraft(tracks: next, mainTrack: main), "your courses") {
            $0.tracks = next.compactMap(S.Track.init(rawValue:))
            $0.mainTrack = S.Track(rawValue: main) ?? $0.mainTrack
        }
    }

    private func saveName() {
        let trimmed = String(name.trimmingCharacters(in: .whitespacesAndNewlines).prefix(40))
        guard let current = session.state?.profile?.name, trimmed != current else { return }
        guard !trimmed.isEmpty else {
            name = current
            return
        }
        name = trimmed
        save(ProfilePatchDraft(name: trimmed), "your name") { $0.name = trimmed }
    }

    private func loadOptions() async {
        guard options == nil else { return }
        do {
            options = try await session.backend.options()
        } catch {
            self.error = "Couldn't load your settings. \(errorMessage(error))"
        }
    }

    private func reset() async {
        working = "reset"
        do {
            session.state = try await session.backend.resetProgress()
            session.revision += 1
            error = nil
        } catch {
            self.error = "Couldn't reset your progress. \(errorMessage(error))"
        }
        working = nil
    }

    private func deleteAccount() async {
        working = "delete"
        do {
            try await session.backend.deleteAccount()
            working = nil
            await session.signOut()
        } catch {
            working = nil
            self.error = "Couldn't delete your account. \(errorMessage(error))"
        }
    }
}
