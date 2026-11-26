import Foundation

/// Where the backend is and how to sign in: Config/AccentQuest.xcconfig → Info.plist.
///
/// Debug builds also read environment variables, for the simulator and tests:
///   AQ_API_URL     another backend (e.g. a local test server on http://localhost:4100)
///   AQ_TEST_TOKEN  skip Clerk and send this token (only a local test server accepts one)
///   AQ_MIC_FILE    a WAV file to use instead of the microphone
///   AQ_CALL_FILES  tutor calls: comma-separated WAV files, said one per turn instead of the microphone
enum AppConfig {
    static let apiBaseURL: URL = {
        #if DEBUG
        if let override = env("AQ_API_URL"), let url = URL(string: override) { return url }
        #endif
        let value = Bundle.main.object(forInfoDictionaryKey: "AQAPIBaseURL") as? String ?? ""
        return URL(string: value) ?? URL(string: "http://localhost:4000")!
    }()

    static let clerkPublishableKey: String = {
        let value = (Bundle.main.object(forInfoDictionaryKey: "AQClerkPublishableKey") as? String ?? "")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        return value.hasPrefix("pk_") ? value : ""
    }()

    static var testToken: String? {
        #if DEBUG
        return env("AQ_TEST_TOKEN")
        #else
        return nil
        #endif
    }

    static var micFile: URL? {
        #if DEBUG
        return env("AQ_MIC_FILE").map { URL(fileURLWithPath: $0) }
        #else
        return nil
        #endif
    }

    static var callFiles: [URL] {
        #if DEBUG
        return (env("AQ_CALL_FILES") ?? "").split(separator: ",").map { URL(fileURLWithPath: String($0)) }
        #else
        return []
        #endif
    }

    private static func env(_ name: String) -> String? {
        guard let value = ProcessInfo.processInfo.environment[name], !value.isEmpty else { return nil }
        return value
    }
}
