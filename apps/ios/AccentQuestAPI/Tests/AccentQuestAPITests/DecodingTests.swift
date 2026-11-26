import AccentQuestAPI
import Foundation
import XCTest

/// The generated Swift models decode what the backend really sends. The fixtures are built
/// by the server's own code for a sample learner (`npm run swift:export`).
final class DecodingTests: XCTestCase {
    private func decode<T: Decodable>(_ type: T.Type, _ name: String) throws -> T {
        let url = try XCTUnwrap(Bundle.module.url(forResource: name, withExtension: "json", subdirectory: "Fixtures"), "missing fixture \(name)")
        return try JSONDecoder().decode(T.self, from: Data(contentsOf: url))
    }

    func testLearnerState() throws {
        let state = try decode(Components.Schemas.AppState.self, "state")
        XCTAssertEqual(state.profile?.name, "Sam")
        XCTAssertNotNil(state.speech, "the check-up made a plan")
        XCTAssertFalse(state.levels.additionalProperties.isEmpty)
        let fresh = try decode(Components.Schemas.AppState.self, "state-new")
        XCTAssertNil(fresh.speech, "null decodes as nil")
        _ = try decode(Components.Schemas.SessionSaved.self, "session-saved")
    }

    func testScreens() throws {
        let home = try decode(Components.Schemas.HomeView.self, "home")
        XCTAssertEqual(home.courses.count, 2)
        guard case .lesson(let next) = home.courses[0].daily.cta.action else {
            return XCTFail("the accent course's next step is a lesson")
        }
        XCTAssertFalse(next.levelId.isEmpty)
        XCTAssertNotNil(home.courses[0].current)
        _ = try decode(Components.Schemas.HomeView.self, "home-new")
        _ = try decode(Components.Schemas.ProgressView.self, "progress")
        _ = try decode(Components.Schemas.PlanView.self, "plan")
        _ = try decode(Components.Schemas.PlanView.self, "plan-new")
        _ = try decode(Components.Schemas.WeeklyReport.self, "weekly-report")
        _ = try decode(Components.Schemas.LevelView.self, "level")
        let locked = try decode(Components.Schemas.LevelView.self, "level-locked")
        XCTAssertNotNil(locked.blockedBy)
        _ = try decode(Components.Schemas.RoleplayList.self, "roleplays")
        let options = try decode(Components.Schemas.Options.self, "options")
        XCTAssertFalse(options.tracks.isEmpty)
    }

    func testLessons() throws {
        let practice = try decode(Components.Schemas.Lesson.self, "lesson-practice")
        XCTAssertFalse(practice.items.isEmpty)
        for item in practice.items {
            switch item.ex {
            case .word, .phrase, .intonation:
                XCTAssertNotNil(item.speech, "spoken items say what to send to the speech stream")
            case .listen, .choice, .stress, .odd:
                XCTAssertNil(item.speech)
            default:
                break
            }
        }
        let confident = try decode(Components.Schemas.Lesson.self, "lesson-confident")
        XCTAssertTrue(confident.items.contains { if case .speaking = $0.speech { return true } else { return false } })
        let checkup = try decode(Components.Schemas.Lesson.self, "lesson-checkup")
        XCTAssertTrue(checkup.adaptive)
        _ = try decode(Components.Schemas.Lesson.self, "lesson-speaking-check")
        _ = try decode(Components.Schemas.Lesson.self, "lesson-roleplay")
        _ = try decode(Components.Schemas.AdaptedItems.self, "lesson-adapted")
        let blocked = try decode(Components.Schemas.LessonBlocked.self, "lesson-blocked")
        XCTAssertEqual(blocked.reason, .exam_hyphen_locked)
        XCTAssertNotNil(blocked.mastery)
    }

    func testSpeechStreamMessages() throws {
        let messages = try decode([Components.Schemas.SpeechServerMessage].self, "speech-messages")
        XCTAssertEqual(messages.count, 7)
    }

    func testTutor() throws {
        let home = try decode(Components.Schemas.TutorHomeView.self, "tutor-home")
        XCTAssertNotNil(home.level, "a scored call gives an estimated level")
        XCTAssertEqual(home.skills.count, 5)
        XCTAssertNotNil(home.confident, "the Clear & Confident path lives in the Tutor tab")
        XCTAssertFalse(home.topics.isEmpty)
        let fresh = try decode(Components.Schemas.TutorHomeView.self, "tutor-home-new")
        XCTAssertNil(fresh.level)
        let report = try decode(Components.Schemas.CallReport.self, "tutor-report")
        XCTAssertEqual(report.status, .ready)
        XCTAssertFalse(report.mistakes.isEmpty)
        XCTAssertTrue(report.transcript.contains { $0.feedback?.better != nil })
        let processing = try decode(Components.Schemas.CallReport.self, "tutor-report-processing")
        XCTAssertNil(processing.summary)
        _ = try decode(Components.Schemas.CallList.self, "tutor-calls")
        _ = try decode(Components.Schemas.PhraseList.self, "tutor-phrases")
        _ = try decode(Components.Schemas.TutorMemoryView.self, "tutor-memory")
        let messages = try decode([Components.Schemas.TutorServerMessage].self, "tutor-messages")
        XCTAssertEqual(messages.count, 10)
        guard case .feedback(let f) = messages[4] else { return XCTFail("the fifth message is feedback") }
        XCTAssertFalse(f.feedback.fixes.isEmpty)
        XCTAssertEqual(
            AccentQuestAPI.tutorCallURL(baseURL: URL(string: "https://api.example.com")!).absoluteString,
            "wss://api.example.com/v1/tutor/call"
        )
    }

    /// Swift leaves nil values out when encoding; the server treats a missing nullable field as null.
    func testOptionalFieldsAreLeftOut() throws {
        let json = #"{"mode":"review","levelId":null,"results":[{"exerciseId":"x","score":50}]}"#
        let body = try JSONDecoder().decode(Components.Schemas.RecordSession.self, from: Data(json.utf8))
        XCTAssertNil(body.levelId)
        let encoded = String(decoding: try JSONEncoder().encode(body), as: UTF8.self)
        XCTAssertFalse(encoded.contains("levelId"), "omitted, and the server reads it as null")
    }

    func testRequestsEncode() throws {
        let request = Components.Schemas.LessonRequest.practice(.init(mode: .practice, levelId: "tense-lax"))
        let json = String(decoding: try JSONEncoder().encode(request), as: UTF8.self)
        XCTAssertTrue(json.contains("\"mode\":\"practice\""))
        XCTAssertEqual(
            AccentQuestAPI.speechStreamURL(baseURL: URL(string: "https://api.example.com")!).absoluteString,
            "wss://api.example.com/v1/speech/stream"
        )
    }
}
