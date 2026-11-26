import AccentQuestAPI
import Foundation
import SwiftUI

/// The AI tutor's screens and settings (calls themselves are a WebSocket: `CallSession`).
extension Backend {
    func tutor() async throws -> S.TutorHomeView { try await client.getTutor().ok.body.json }
    func tutorCalls() async throws -> S.CallList { try await client.getTutorCalls().ok.body.json }
    func tutorCall(_ id: String) async throws -> S.CallReport { try await client.getTutorCall(path: .init(id: id)).ok.body.json }
    func deleteTutorCall(_ id: String) async throws { _ = try await client.deleteTutorCall(path: .init(id: id)).ok.body.json }

    func tutorPhrases() async throws -> S.PhraseList { try await client.getTutorPhrases().ok.body.json }
    /// How clearly a saved phrase was said (0–100): schedules its next review.
    func reviewPhrase(_ id: String, score: Double) async throws -> S.PhraseView {
        try await client.reviewTutorPhrase(path: .init(id: id), body: .json(transcode(ScoreBody(score: score)))).ok.body.json
    }
    func deletePhrase(_ id: String) async throws { _ = try await client.deleteTutorPhrase(path: .init(id: id)).ok.body.json }

    func tutorMemory() async throws -> S.TutorMemoryView { try await client.getTutorMemory().ok.body.json }
    /// Forget one note ("all": every note).
    func forgetNote(_ id: String) async throws -> S.TutorMemoryView { try await client.forgetTutorNote(path: .init(id: id)).ok.body.json }
    /// What the learner is practising for ("" clears it); date as YYYY-MM-DD.
    func setGoal(_ text: String, date: String?) async throws -> S.TutorMemoryView {
        try await client.setTutorGoal(body: .json(transcode(GoalBody(text: text, date: date)))).ok.body.json
    }
    /// How calls go (corrections, pace, live feedback).
    func setTutorSettings(_ settings: S.TutorSettings) async throws -> S.TutorSettings {
        try await client.setTutorSettings(body: .json(transcode(settings))).ok.body.json
    }

    /// Follow a course ("" stops following one).
    func followCourse(_ id: String) async throws -> S.TutorMemoryView {
        try await client.setTutorCourse(body: .json(transcode(CourseBody(course: id)))).ok.body.json
    }
}

private struct ScoreBody: Encodable { let score: Double }
private struct GoalBody: Encodable { let text: String; let date: String? }
private struct CourseBody: Encodable { let course: String }

extension S.TopicIcon {
    /// The SF Symbol for a topic or course.
    var symbol: String {
        switch self {
        case .sparkles: "sparkles"
        case .chat: "bubble.left.and.bubble.right.fill"
        case .briefcase: "briefcase.fill"
        case .people: "person.3.fill"
        case .present: "person.wave.2.fill"
        case .handshake: "hands.clap.fill"
        case .plane: "airplane"
        case .heart: "heart.fill"
        case .coffee: "cup.and.saucer.fill"
        case .chart: "chart.line.uptrend.xyaxis"
        case .mic: "music.mic"
        case .star: "star.fill"
        case .shield: "shield.lefthalf.filled"
        case .bolt: "bolt.fill"
        case .book: "book.fill"
        }
    }

    var color: Color {
        switch self {
        case .sparkles: Theme.violet
        case .chat, .book: Theme.sky
        case .briefcase, .chart: Theme.brand
        case .people, .handshake: Theme.good
        case .present, .mic, .bolt: Theme.flame
        case .plane, .coffee: Theme.gold
        case .heart, .shield: Theme.bad
        case .star: Theme.gold
        }
    }
}

extension S.TutorSkillId {
    var symbol: String {
        switch self {
        case .pronunciation: "waveform"
        case .fluency: "wind"
        case .grammar: "text.badge.checkmark"
        case .vocabulary: "character.book.closed.fill"
        case .confidence: "target"
        }
    }
}

/// "4:05" from seconds.
func clock(_ seconds: Double) -> String {
    let s = max(0, Int(seconds.rounded()))
    return "\(s / 60):\(String(format: "%02d", s % 60))"
}
