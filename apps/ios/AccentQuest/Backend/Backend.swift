import AccentQuestAPI
import Foundation
import OpenAPIRuntime

/// The generated API models (Components.Schemas.*), shortened.
typealias S = Components.Schemas

/// The backend, as the screens use it. Lessons and screens arrive ready to show; failed
/// calls throw `APIError` with the server's message (`errorMessage(_:)` makes any error
/// readable).
@MainActor
@Observable
final class Backend {
    @ObservationIgnored let client: Client
    @ObservationIgnored let baseURL: URL
    @ObservationIgnored private let tokenProvider: @Sendable () async throws -> String?

    init(baseURL: URL, token: @escaping @Sendable () async throws -> String?) {
        self.baseURL = baseURL
        self.tokenProvider = token
        client = AccentQuestAPI.client(baseURL: baseURL, token: token)
    }

    /// The learner's current session token (for the speech stream).
    func token() async throws -> String? { try await tokenProvider() }

    // MARK: learner

    func me() async throws -> S.AppState { try await client.getMe().ok.body.json }
    func options() async throws -> S.Options { try await client.getOptions().ok.body.json }

    func completeOnboarding(_ draft: OnboardingDraft) async throws -> S.AppState {
        try await client.completeOnboarding(body: .json(transcode(draft))).ok.body.json
    }

    /// Change profile and settings; fields left nil stay as they are ("" clears a choice).
    func updateProfile(_ patch: ProfilePatchDraft) async throws -> S.AppState {
        try await client.updateMe(body: .json(transcode(patch))).ok.body.json
    }

    /// Erase all progress (keeps the profile).
    func resetProgress() async throws -> S.AppState { try await client.resetProgress().ok.body.json }

    /// Delete the account and everything saved for it.
    func deleteAccount() async throws { _ = try await client.deleteAccount().ok.body.json }

    // MARK: screens

    func home() async throws -> S.HomeView { try await client.getHome().ok.body.json }
    func level(_ id: String) async throws -> S.LevelView { try await client.getLevel(path: .init(id: id)).ok.body.json }
    func progress() async throws -> S.ProgressView { try await client.getProgress().ok.body.json }
    func plan() async throws -> S.PlanView { try await client.getPlan().ok.body.json }
    func weeklyReport() async throws -> S.WeeklyReport { try await client.getWeeklyReport().ok.body.json }
    func practice() async throws -> S.PracticeView { try await client.getPractice().ok.body.json }

    // MARK: lessons

    enum LessonStart {
        case ready(S.Lesson)
        case blocked(S.LessonBlocked)
    }

    func lesson(_ request: LessonRequest) async throws -> LessonStart {
        switch try await client.buildLesson(body: .json(transcode(request))) {
        case .ok(let ok): return .ready(try ok.body.json)
        case .conflict(let blocked): return .blocked(try blocked.body.json)
        default: throw APIError(status: 0, message: "Couldn't start this lesson.")
        }
    }

    /// Check-ups: the next items, chosen from the answers so far.
    func adapt(_ results: [ItemResult]) async throws -> [S.LessonItem] {
        try await client.adaptLesson(body: .json(transcode(AdaptBody(results: results)))).ok.body.json.items
    }

    /// Save a finished lesson: the server computes the score, XP, streak and graduation.
    func save(_ record: S.Lesson.recordPayload, results: [ItemResult]) async throws -> S.SessionSaved {
        let head: RecordHead = try transcode(record)
        let body = RecordBody(mode: head.mode, levelId: head.levelId, results: results, kind: head.kind, target: head.target)
        return try await client.saveSession(body: .json(transcode(body))).ok.body.json
    }

    // MARK: AI conversation

    /// The check-up interviewer's next question, from the last few answers.
    func interviewQuestion(_ turns: [Turn]) async throws -> String {
        let body = InterviewBody(turns: turns.suffix(3).map { .init(question: String($0.question.prefix(300)), answer: String($0.answer.prefix(1200))) })
        return try await client.nextInterviewQuestion(body: .json(transcode(body))).ok.body.json.question
    }

    /// A role-play character's next line.
    func roleplayLine(scenario: String, turns: [Turn]) async throws -> String {
        let body = RoleplayBody(scenario: scenario, turns: turns.map { .init(ai: String($0.question.prefix(400)), learner: String($0.answer.prefix(1200))) })
        return try await client.nextRoleplayLine(body: .json(transcode(body))).ok.body.json.question
    }

    // MARK: voice

    func clips() async throws -> S.AudioClips { try await client.getAudioClips().ok.body.json }

    /// Natural voice for text that has no pre-made clip.
    func speak(_ text: String) async throws -> Data {
        let body = try await client.speak(query: .init(text: String(text.prefix(300)))).ok.body.audio_mpeg
        return try await Data(collecting: body, upTo: 4 * 1024 * 1024)
    }
}

/// One exchange in an interview or role-play: what was asked, what the learner said.
struct Turn {
    let question: String
    let answer: String
}

/// Which lesson to build (POST /v1/lessons).
struct LessonRequest: Encodable, Identifiable, Hashable {
    var mode: String
    var levelId: String?
    var target: String?
    var scenario: String?
    var kind: String?
    /// Each request opens a fresh lesson, even for the same level.
    let id = UUID()

    private enum CodingKeys: String, CodingKey { case mode, levelId, target, scenario, kind }
}

extension S.Action {
    /// The lesson this suggestion starts, if it starts one.
    var lessonRequest: LessonRequest? {
        switch self {
        case .lesson(let a): return LessonRequest(mode: a.mode.rawValue, levelId: a.levelId)
        case .review: return LessonRequest(mode: "review")
        case .booster(let a): return LessonRequest(mode: "booster", target: a.target)
        case .story: return LessonRequest(mode: "story")
        case .roleplay(let a): return LessonRequest(mode: "roleplay", scenario: a.scenario)
        case .checkup(let a): return LessonRequest(mode: "checkup", kind: jsonString(a.kind) ?? "auto")
        case .level, .screen, .call: return nil
        }
    }
}

/// One item's result, as POST /v1/sessions takes it.
struct ItemResult: Encodable {
    var exerciseId: String
    var score: Double
    var tries: Int?
    var engine: String?
    var notes: [String]?
    var subscores: S.SpeechScore.subscoresPayload?
    var issues: [S.SoundIssue]?
    var phonemes: [S.PhonemeStat]?
    var rhythm: S.SpeechScore.rhythmPayload?
    var speech: S.SpeechMetrics?
    var quality: String?
    var check: Bool?
    var areas: [String: Double]?

    /// A spoken accent item, from its best attempt.
    static func spoken(_ exerciseId: String, best: S.SpeechScore, counted: Double, tries: Int, check: Bool) -> ItemResult {
        ItemResult(
            exerciseId: exerciseId,
            score: max(0, counted),
            tries: tries,
            engine: best.engine?.rawValue ?? "azure",
            notes: (best.issues ?? []).prefix(8).map { String($0.prefix(200)) },
            subscores: best.subscores,
            issues: best.found.map { Array($0.prefix(12)) },
            phonemes: best.phonemes.map { Array($0.prefix(80)) },
            rhythm: best.rhythm,
            speech: best.speech,
            quality: best.quality?.rawValue,
            check: check ? true : nil
        )
    }

    /// The learner skipped a spoken item ("can't speak now").
    static func skipped(_ exerciseId: String) -> ItemResult {
        ItemResult(exerciseId: exerciseId, score: 0, tries: 0, engine: "none", notes: ["skipped"])
    }

    /// A tap item (listen, choice, stress, odd one out).
    static func answered(_ exerciseId: String, correct: Bool, note: String?) -> ItemResult {
        ItemResult(exerciseId: exerciseId, score: correct ? 100 : 0, tries: 1, engine: "none", notes: correct || note == nil ? [] : [String(note!.prefix(200))])
    }
}

struct OnboardingDraft: Encodable {
    var name: String
    var dailyGoal: Int
    var nativeLanguage: String?
    var englishGoal: String?
    var role: String?
    var tracks: [String]
    var mainTrack: String
}

/// A settings change: only the fields that are set are sent.
struct ProfilePatchDraft: Encodable {
    var name: String?
    var dailyGoal: Int?
    var nativeLanguage: String?
    var englishGoal: String?
    var field: String?
    var role: String?
    var tracks: [String]?
    var mainTrack: String?
    var orgSharing: String?
}

private struct AdaptBody: Encodable { let results: [ItemResult] }
private struct RecordHead: Decodable { let mode: String; let levelId: String?; let kind: String?; let target: String? }

private struct RecordBody: Encodable {
    let mode: String
    let levelId: String?
    let results: [ItemResult]
    let kind: String?
    let target: String?
}

private struct InterviewBody: Encodable {
    struct T: Encodable { let question: String; let answer: String }
    let turns: [T]
}

private struct RoleplayBody: Encodable {
    struct T: Encodable { let ai: String; let learner: String }
    let scenario: String
    let turns: [T]
}

/// Re-shape a value through JSON (our request structs → the generated request types).
func transcode<T: Decodable>(_ value: some Encodable) throws -> T {
    try JSONDecoder().decode(T.self, from: JSONEncoder().encode(value))
}

/// A JSON string value as a Swift string (for generated union types like "a check-up kind or auto").
func jsonString(_ value: some Encodable) -> String? {
    guard let data = try? JSONEncoder().encode(value) else { return nil }
    return try? JSONDecoder().decode(String.self, from: data)
}
