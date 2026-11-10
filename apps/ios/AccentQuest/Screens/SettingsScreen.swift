import AccentQuestAPI
import SwiftUI

struct SettingsScreen: View {
    @Environment(AppSession.self) private var session
    @State private var confirmSignOut = false

    var body: some View {
        NavigationStack {
            Form {
                if let profile = session.state?.profile {
                    Section("You") {
                        LabeledContent("Name", value: profile.name)
                        LabeledContent("Courses", value: profile.tracks.map { $0.rawValue == "confident" ? "Clear & Confident" : "Accent" }.joined(separator: ", "))
                        LabeledContent("Daily goal", value: "\(Int(profile.dailyGoal)) XP")
                    }
                }
                Section {
                    LabeledContent("Server", value: session.backend.baseURL.absoluteString)
                    LabeledContent("Version", value: Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "")
                } footer: {
                    Text("Recordings are scored and never stored. Change your courses and goal on the website for now.")
                }
                Section {
                    Button("Sign out", role: .destructive) { confirmSignOut = true }
                }
            }
            .navigationTitle("Settings")
            .confirmationDialog("Sign out of Accent Quest?", isPresented: $confirmSignOut, titleVisibility: .visible) {
                Button("Sign out", role: .destructive) { Task { await session.signOut() } }
            }
        }
    }
}
