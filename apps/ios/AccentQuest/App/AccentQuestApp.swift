import AccentQuestAPI
import ClerkKit
import ClerkKitUI
import SwiftUI

@main
struct AccentQuestApp: App {
    @State private var session: AppSession

    init() {
        if let token = AppConfig.testToken {
            // Debug: a local test server that accepts a fixed token (no Clerk).
            _session = State(initialValue: AppSession(backend: Backend(baseURL: AppConfig.apiBaseURL, token: { token }), usesClerk: false))
        } else {
            if !AppConfig.clerkPublishableKey.isEmpty {
                Clerk.configure(publishableKey: AppConfig.clerkPublishableKey)
            }
            let backend = Backend(baseURL: AppConfig.apiBaseURL, token: { @MainActor in
                try await Clerk.shared.session?.getToken()
            })
            _session = State(initialValue: AppSession(backend: backend, usesClerk: true))
        }
    }

    var body: some Scene {
        WindowGroup {
            Group {
                if !session.usesClerk {
                    SessionRoot(session: session)
                } else if AppConfig.clerkPublishableKey.isEmpty {
                    MissingConfigView()
                } else {
                    ClerkRoot(session: session).environment(Clerk.shared)
                }
            }
            .tint(Theme.brand)
        }
    }
}

enum AppTab: Hashable { case learn, progress, settings }

/// Screens pushed inside the Progress tab.
enum ProgressRoute: Hashable { case plan, report }

/// The signed-in learner: their state, and the shared voice and recorder.
@MainActor
@Observable
final class AppSession {
    enum Phase {
        case loading
        case signedOut
        case onboarding(S.Options)
        case ready
        case failed(String)
    }

    var phase: Phase = .loading
    var state: S.AppState?
    var tab: AppTab = .learn
    /// What's pushed in the Progress tab (so Learn can open the plan or the weekly report).
    var progressPath: [ProgressRoute] = []
    /// Bumped after a lesson is saved, so screens reload.
    var revision = 0

    let backend: Backend
    let voice = Voice()
    let recorder = Recorder()
    let usesClerk: Bool

    init(backend: Backend, usesClerk: Bool) {
        self.backend = backend
        self.usesClerk = usesClerk
    }

    /// Load the learner (creating them on first visit); new learners go to onboarding.
    func signedIn() async {
        phase = .loading
        do {
            let me = try await backend.me()
            state = me
            phase = me.profile == nil ? .onboarding(try await backend.options()) : .ready
            Task { await voice.load(backend) }
        } catch {
            phase = .failed(errorMessage(error))
        }
    }

    func signedOut() {
        state = nil
        tab = .learn
        progressPath = []
        phase = .signedOut
    }

    /// Open the plan or the weekly report in the Progress tab.
    func open(_ route: ProgressRoute) {
        progressPath = route == .report && state?.speech != nil ? [.plan, .report] : [route]
        tab = .progress
    }

    func signOut() async {
        recorder.cancel()
        voice.stop()
        if usesClerk {
            do {
                try await Clerk.shared.auth.signOut()
            } catch {
                // E.g. the account was just deleted: ask Clerk for the client again, which has no session now.
                _ = try? await Clerk.shared.refreshClient()
            }
            signedOut()
        } else {
            // Debug test server (no Clerk): start again as the same token's learner.
            tab = .learn
            progressPath = []
            await signedIn()
        }
    }
}

/// Waits for Clerk, then shows sign-in or the app.
struct ClerkRoot: View {
    @Environment(Clerk.self) private var clerk
    let session: AppSession

    var body: some View {
        Group {
            if !clerk.isLoaded {
                LoadingView()
            } else if clerk.user == nil {
                SignInScreen()
            } else {
                SessionRoot(session: session)
            }
        }
        .task(id: clerk.user?.id) {
            guard clerk.isLoaded else { return }
            if clerk.user != nil { await session.signedIn() } else { session.signedOut() }
        }
        .onChange(of: clerk.isLoaded) { _, loaded in
            if loaded, clerk.user != nil { Task { await session.signedIn() } }
        }
        .onOpenURL { url in
            Task { _ = try? await clerk.handle(url) }
        }
    }
}

struct SessionRoot: View {
    let session: AppSession

    var body: some View {
        Group {
            switch session.phase {
            case .loading, .signedOut:
                LoadingView()
            case .failed(let message):
                VStack(spacing: 16) {
                    ErrorBanner(message: message) { Task { await session.signedIn() } }
                    Text("Server: \(session.backend.baseURL.absoluteString)").font(.footnote).foregroundStyle(.secondary)
                }
                .padding()
            case .onboarding(let options):
                OnboardingScreen(options: options)
            case .ready:
                MainTabs()
            }
        }
        .environment(session)
        .task {
            if !session.usesClerk { await session.signedIn() }
        }
    }
}

struct MainTabs: View {
    @Environment(AppSession.self) private var session

    var body: some View {
        @Bindable var session = session
        TabView(selection: $session.tab) {
            HomeScreen()
                .tabItem { Label("Learn", systemImage: "house.fill") }
                .tag(AppTab.learn)
            ProgressScreen()
                .tabItem { Label("Progress", systemImage: "chart.bar.fill") }
                .tag(AppTab.progress)
            SettingsScreen()
                .tabItem { Label("Settings", systemImage: "gearshape.fill") }
                .tag(AppTab.settings)
        }
    }
}

struct LoadingView: View {
    var body: some View {
        VStack(spacing: 14) {
            ProgressView()
            Text("Accent Quest").font(.headline).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

/// Signed out: what the app is, and Clerk's sign-in.
struct SignInScreen: View {
    @State private var showAuth = false

    var body: some View {
        VStack(spacing: 22) {
            Spacer()
            Image(systemName: "waveform.and.mic")
                .font(.system(size: 64, weight: .bold))
                .foregroundStyle(Theme.brand)
            Text("Accent Quest").font(.largeTitle.bold())
            Text("Speak out loud, get scored right away, and graduate only when you're really improving.")
                .font(.title3)
                .multilineTextAlignment(.center)
                .foregroundStyle(.secondary)
            Spacer()
            BigButton(title: "Sign in or create an account") { showAuth = true }
        }
        .padding(24)
        .sheet(isPresented: $showAuth) {
            AuthView()
        }
    }
}

/// Built without a Clerk key: say how to add it.
struct MissingConfigView: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Almost there").font(.title.bold())
            Text("Add the Clerk publishable key: run `npm run ios:secrets` in the repo (or copy apps/ios/Config/Secrets.example.xcconfig to Secrets.xcconfig), then build again.")
            Text("Server: \(AppConfig.apiBaseURL.absoluteString)").font(.footnote).foregroundStyle(.secondary)
        }
        .padding(24)
    }
}
