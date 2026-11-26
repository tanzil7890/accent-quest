import AccentQuestAPI
import SwiftUI

/// Profile: who you are, your totals, your courses and achievements. Settings opens from here.
struct ProfileScreen: View {
    @Environment(AppSession.self) private var session
    @State private var progress: S.ProgressView?
    @State private var error: String?
    @State private var adding: String?

    var body: some View {
        @Bindable var session = session
        NavigationStack(path: $session.profilePath) {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    if let error { ErrorBanner(message: error) { Task { await load() } } }
                    header
                    stats
                    courses
                    achievements
                    Button { session.openSettings() } label: {
                        HStack(spacing: 12) {
                            Image(systemName: "gearshape.fill")
                                .foregroundStyle(.white)
                                .frame(width: 32, height: 32)
                                .background(Color(hex: 0x7C819F), in: RoundedRectangle(cornerRadius: 8))
                            VStack(alignment: .leading, spacing: 2) {
                                Text("Settings").font(.headline).foregroundStyle(Theme.ink)
                                Text("Courses, daily goal, about you, your data").font(.caption).foregroundStyle(Theme.muted)
                            }
                            Spacer()
                            Image(systemName: "chevron.right").font(.caption.bold()).foregroundStyle(.tertiary)
                        }
                        .padding(12)
                    }
                    .buttonStyle(.plain)
                    .panel()
                }
                .padding(.horizontal, 18)
                .padding(.bottom, 32)
            }
            .background(Theme.canvas)
            .navigationTitle("Profile")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { session.openSettings() } label: { Image(systemName: "gearshape.fill") }
                        .accessibilityLabel("Settings")
                }
            }
            .refreshable { await load() }
            .task(id: session.revision) { await load() }
            .navigationDestination(for: ProfileRoute.self) { route in
                switch route {
                case .settings: SettingsScreen()
                }
            }
            .alert(
                "Add \(adding == "confident" ? "Clear & Confident" : "Accent")?",
                isPresented: Binding(get: { adding != nil }, set: { if !$0 { adding = nil } }),
                presenting: adding
            ) { track in
                Button("Add course") { Task { await add(track) } }
                Button("Not now", role: .cancel) {}
            } message: { _ in
                Text("Your other course stays as it is, and you can switch any time.")
            }
        }
    }

    // MARK: Sections

    private var header: some View {
        let profile = session.state?.profile
        return HStack(spacing: 14) {
            ZStack(alignment: .bottomTrailing) {
                Mascot(mood: .happy, size: 72, idle: false)
                Text(initial)
                    .font(.system(size: 15, weight: .black, design: .rounded))
                    .foregroundStyle(.white)
                    .frame(width: 28, height: 28)
                    .background(Circle().fill(Theme.gold))
                    .overlay(Circle().strokeBorder(Theme.surface, lineWidth: 3))
                    .offset(x: 4, y: 2)
            }
            VStack(alignment: .leading, spacing: 4) {
                Text(profile?.name.isEmpty == false ? profile!.name : "You")
                    .font(.system(.title, design: .rounded).weight(.black))
                if let since = profile.flatMap({ isoDate($0.createdAt) }) {
                    Text("Learning since \(since.formatted(.dateTime.month(.wide).year()))")
                        .font(.subheadline)
                        .foregroundStyle(Theme.muted)
                }
            }
            Spacer(minLength: 0)
        }
        .padding(.top, 4)
    }

    private var initial: String {
        String(session.state?.profile?.name.first ?? "A").uppercased()
    }

    private var stats: some View {
        let state = session.state
        return LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 10) {
            stat("flame.fill", Theme.flame, "\(Int(progress?.streak ?? state?.streak.current ?? 0))", "Day streak", "Best \(Int(state?.streak.best ?? 0))")
            stat("bolt.fill", Theme.gold, "\(Int(progress?.xp ?? state?.xp ?? 0))", "Total XP", nil)
            stat("crown.fill", Theme.gold, progress.map { "\(Int($0.graduated))/\(Int($0.totalLevels))" } ?? "–", "Levels graduated", nil)
            stat("mic.fill", Theme.brand, progress.map { "\(Int($0.sessions))" } ?? "–", "Lessons done", nil)
        }
    }

    private func stat(_ icon: String, _ color: Color, _ value: String, _ label: String, _ extra: String?) -> some View {
        HStack(spacing: 10) {
            Image(systemName: icon)
                .font(.system(size: 18, weight: .heavy))
                .foregroundStyle(.white)
                .frame(width: 40, height: 40)
                .background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(color))
                .background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(color.shade()).offset(y: 3))
            VStack(alignment: .leading, spacing: 1) {
                Text(value).font(.system(.title3, design: .rounded).weight(.black)).monospacedDigit()
                Text(label.uppercased()).font(.system(size: 10, weight: .heavy)).foregroundStyle(Theme.muted)
                if let extra { Text(extra).font(.caption2.weight(.semibold)).foregroundStyle(Theme.muted) }
            }
            Spacer(minLength: 0)
        }
        .padding(12)
        .panel()
    }

    private var courses: some View {
        let taken = session.tracks
        let main = session.state?.profile?.mainTrack.rawValue
        return VStack(alignment: .leading, spacing: 10) {
            Text("Your courses").font(.system(.title3, design: .rounded).weight(.heavy))
            ForEach(["accent", "confident"], id: \.self) { track in
                let on = taken.contains(track)
                let course = progress?.courses.first { $0.track.rawValue == track }
                Button {
                    if on {
                        session.course = track
                        session.tab = .learn
                    } else {
                        adding = track
                    }
                } label: {
                    HStack(spacing: 12) {
                        Text(track == "confident" ? "🎯" : "🇺🇸").font(.title2)
                        VStack(alignment: .leading, spacing: 3) {
                            HStack(spacing: 6) {
                                Text(track == "confident" ? "Clear & Confident" : "Accent").font(.system(.headline, design: .rounded).weight(.heavy))
                                if on, main == track {
                                    Text("MAIN")
                                        .font(.system(size: 10, weight: .heavy))
                                        .padding(.horizontal, 6)
                                        .padding(.vertical, 2)
                                        .background(Capsule().fill(Theme.course(track).opacity(0.14)))
                                        .foregroundStyle(Theme.course(track))
                                }
                            }
                            if on, let course {
                                Text("\(Int(course.graduated)) of \(Int(course.total)) levels graduated").font(.caption.weight(.semibold)).foregroundStyle(Theme.muted)
                                ChunkyBar(value: course.total > 0 ? course.graduated / course.total : 0, color: Theme.course(track), height: 8)
                            } else if !on {
                                Text(track == "confident" ? "Speak clearly, concisely and with authority" : "Sound natural in American English")
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(Theme.muted)
                            }
                        }
                        Spacer(minLength: 0)
                        if on {
                            Image(systemName: "chevron.right").font(.caption.weight(.heavy)).foregroundStyle(Theme.muted)
                        } else {
                            Text("ADD")
                                .font(.system(size: 12, weight: .heavy))
                                .padding(.horizontal, 10)
                                .padding(.vertical, 6)
                                .background(Capsule().fill(Theme.course(track)))
                                .foregroundStyle(.white)
                        }
                    }
                    .padding(12)
                    .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(on ? Theme.course(track).opacity(0.4) : Theme.line, lineWidth: 2))
                }
                .buttonStyle(ChunkyButtonStyle(color: Theme.surface, shade: on ? Theme.course(track).opacity(0.4) : Theme.line, foreground: Theme.ink, radius: 18, depth: 4))
            }
        }
    }

    @ViewBuilder
    private var achievements: some View {
        if let badges = progress?.badges, !badges.isEmpty {
            VStack(alignment: .leading, spacing: 12) {
                HStack {
                    Text("Achievements").font(.system(.title3, design: .rounded).weight(.heavy))
                    Spacer()
                    Text("\(badges.filter(\.got).count)/\(badges.count)").font(.subheadline.weight(.heavy)).foregroundStyle(Theme.muted)
                }
                LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible()), GridItem(.flexible())], spacing: 14) {
                    ForEach(badges, id: \.id) { badge in
                        VStack(spacing: 6) {
                            ZStack {
                                Circle().fill(badge.got ? Theme.goldDark : Color(light: 0xCFD2E0, dark: .quaternarySystemFill)).offset(y: 4)
                                Circle().fill(badge.got ? AnyShapeStyle(LinearGradient(colors: [Color(hex: 0xFFD45C), Theme.gold], startPoint: .top, endPoint: .bottom)) : AnyShapeStyle(Theme.line))
                                Circle().strokeBorder(.white.opacity(badge.got ? 0.55 : 0), lineWidth: 3).padding(5)
                                Image(systemName: badge.got ? Self.badgeIcon(badge.id) : "lock.fill")
                                    .font(.system(size: 24, weight: .heavy))
                                    .foregroundStyle(badge.got ? Color.white : Theme.muted)
                            }
                            .frame(width: 66, height: 66)
                            .padding(.bottom, 4)
                            Text(badge.name).font(.caption.weight(.heavy)).multilineTextAlignment(.center)
                            Text(badge.desc).font(.caption2).foregroundStyle(Theme.muted).multilineTextAlignment(.center)
                        }
                        .frame(maxWidth: .infinity)
                        .opacity(badge.got ? 1 : 0.75)
                    }
                }
            }
        }
    }

    static func badgeIcon(_ id: String) -> String {
        switch id {
        case "first-words": return "mic.fill"
        case "on-fire": return "flame.fill"
        case "week-warrior": return "medal.fill"
        case "unstoppable": return "trophy.fill"
        case "sharpshooter": return "scope"
        case "graduate": return "graduationcap.fill"
        case "xp-1000": return "bolt.fill"
        default: return "crown.fill"
        }
    }

    // MARK: Actions

    private func add(_ track: String) async {
        do {
            try await session.addCourse(track)
            session.tab = .learn
        } catch {
            self.error = "Couldn't add the course. \(errorMessage(error))"
        }
    }

    private func load() async {
        do {
            progress = try await session.backend.progress()
            error = nil
        } catch {
            self.error = errorMessage(error)
        }
    }
}
