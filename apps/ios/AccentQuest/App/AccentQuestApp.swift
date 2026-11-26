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
            .fontDesign(.rounded)
        }
    }
}

enum AppTab: Hashable { case learn, practice, tutor, progress, profile }

/// Screens pushed inside the Progress tab.
enum ProgressRoute: Hashable { case plan, report, calls }

/// Screens pushed inside the Profile tab.
enum ProfileRoute: Hashable { case settings }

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
    /// What's pushed in the Profile tab (Settings lives there).
    var profilePath: [ProfileRoute] = []
    /// What's pushed in the Tutor tab.
    var tutorPath: [TutorRoute] = []
    /// What's pushed in the Practice tab (phrases from calls open there).
    var practicePath: [TutorRoute] = []
    /// The tutor's name (from GET /v1/tutor).
    var tutorName = "Pip"
    /// The course on screen in Learn, Practice and Progress ("accent" or "confident"; nil: the main one).
    var course: String?
    /// The Practice tab's content, shared so the tab can show how much is due.
    var practice: S.PracticeView?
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
            let firstLoad = state == nil
            state = me
            // Clear & Confident learners start on the tutor (their course lives there).
            if firstLoad, me.profile?.mainTrack == .confident { tab = .tutor }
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
        profilePath = []
        tutorPath = []
        practicePath = []
        course = nil
        practice = nil
        phase = .signedOut
    }

    /// The courses the learner takes, in the usual order.
    var tracks: [String] {
        let taken = state?.profile?.tracks.map(\.rawValue) ?? ["accent"]
        return ["accent", "confident"].filter { taken.contains($0) }
    }

    /// The course on screen: the chosen one if still taken, else the main one.
    var currentCourse: String {
        if let course, tracks.contains(course) { return course }
        return state?.profile?.mainTrack.rawValue ?? tracks.first ?? "accent"
    }

    /// Start taking another course and show it.
    func addCourse(_ track: String) async throws {
        let next = ["accent", "confident"].filter { tracks.contains($0) || $0 == track }
        state = try await backend.updateProfile(ProfilePatchDraft(tracks: next))
        course = track
        revision += 1
    }

    func loadPractice() async {
        if let view = try? await backend.practice() { practice = view }
    }

    /// Open Settings (inside Profile).
    func openSettings() {
        profilePath = [.settings]
        tab = .profile
    }

    /// Open the plan or the weekly report in the Progress tab.
    func open(_ route: ProgressRoute) {
        progressPath = route == .report && state?.speech != nil ? [.plan, .report] : [route]
        tab = .progress
    }

    /// Follow a screen link from any tab: each thing has one home, and links lead there.
    func go(_ screen: String) {
        switch screen {
        case "plan": open(.plan)
        case "report": open(.report)
        case "progress": tab = .progress
        case "settings": openSettings()
        case "roleplays": tab = .practice
        case "tutor": tab = .tutor
        case "phrases":
            practicePath = [.phrases]
            tab = .practice
        case "calls":
            tutorPath = [.history]
            tab = .tutor
        default: break
        }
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
            signedOut()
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
            PracticeScreen()
                .tabItem { Label("Practice", systemImage: "dumbbell.fill") }
                .tag(AppTab.practice)
                .badge(session.practice?.recommended.count ?? 0)
            TutorScreen()
                .tabItem { Label("Tutor", systemImage: "phone.bubble.fill") }
                .tag(AppTab.tutor)
            ProgressScreen()
                .tabItem { Label("Progress", systemImage: "chart.bar.fill") }
                .tag(AppTab.progress)
            ProfileScreen()
                .tabItem { Label("Profile", systemImage: "person.crop.circle.fill") }
                .tag(AppTab.profile)
        }
        .task(id: session.revision) { await session.loadPractice() }
    }
}

struct LoadingView: View {
    var body: some View {
        VStack(spacing: 16) {
            Mascot(mood: .happy, size: 100)
            Text("Accent Quest").font(.system(.title2, design: .rounded).weight(.black)).foregroundStyle(Theme.brand)
            ProgressView()
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Theme.canvas)
    }
}

/// Signed out: what the app is, and Clerk's sign-in.
struct SignInScreen: View {
    @State private var showAuth = false

    var body: some View {
        VStack(spacing: 22) {
            Spacer()
            Mascot(mood: .excited, size: 150)
                .popIn()
            Text("Accent Quest")
                .font(.system(size: 40, weight: .black, design: .rounded))
                .foregroundStyle(Theme.brand)
            Text("Speak out loud, get scored right away, and graduate only when you're really improving.")
                .font(.title3.weight(.semibold))
                .multilineTextAlignment(.center)
                .foregroundStyle(Theme.muted)
            HStack(spacing: 10) {
                feature("mic.fill", "Speak", Theme.brand)
                feature("chart.bar.fill", "Get scored", Theme.good)
                feature("crown.fill", "Level up", Theme.gold)
            }
            .padding(.top, 6)
            Spacer()
            BigButton(title: "Get started", color: Theme.good) { showAuth = true }
            BigButton(title: "I already have an account", color: Theme.brand, secondary: true) { showAuth = true }
        }
        .padding(24)
        .background(Theme.canvas)
        .sheet(isPresented: $showAuth) {
            AuthView()
        }
    }

    private func feature(_ icon: String, _ text: String, _ color: Color) -> some View {
        VStack(spacing: 6) {
            Image(systemName: icon)
                .font(.system(size: 20, weight: .heavy))
                .foregroundStyle(.white)
                .frame(width: 48, height: 48)
                .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(color))
                .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(color.shade()).offset(y: 3))
            Text(text).font(.caption.weight(.heavy)).foregroundStyle(Theme.ink)
        }
        .frame(maxWidth: .infinity)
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
