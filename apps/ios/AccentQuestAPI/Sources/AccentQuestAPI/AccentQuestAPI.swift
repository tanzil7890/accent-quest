import Foundation
import HTTPTypes
import OpenAPIRuntime
import OpenAPIURLSession

/// The Accent Quest backend. `Client` and every model (`Components.Schemas.*`) are generated
/// from openapi.json at build time.
///
///     let api = AccentQuestAPI.client(baseURL: URL(string: "http://localhost:4000")!) {
///         try await Clerk.shared.session?.getToken()?.jwt
///     }
///     let home = try await api.getHome().ok.body.json
///     let lesson = try await api.buildLesson(body: .json(.practice(.init(mode: .practice, levelId: "tense-lax"))))
///
/// Speech scoring is a WebSocket (not in the generated client): see docs/SPEECH_STREAM.md;
/// its messages are `Components.Schemas.SpeechClientMessage` and `SpeechServerMessage`.
public enum AccentQuestAPI {
    /// A client that signs every request with the learner's Clerk session token and sends
    /// their time zone (so streaks and "today" follow their midnight).
    public static func client(
        baseURL: URL,
        timeZone: TimeZone = .current,
        token: @escaping @Sendable () async throws -> String?
    ) -> Client {
        Client(
            serverURL: baseURL.appendingPathComponent("v1"),
            transport: URLSessionTransport(),
            middlewares: [SessionMiddleware(token: token, timeZone: timeZone.identifier)]
        )
    }

    /// The speech stream's address for a backend URL (http → ws, https → wss).
    public static func speechStreamURL(baseURL: URL) -> URL {
        var parts = URLComponents(url: baseURL.appendingPathComponent("v1/speech/stream"), resolvingAgainstBaseURL: false)!
        parts.scheme = parts.scheme == "https" ? "wss" : "ws"
        return parts.url!
    }
}

/// Adds `Authorization: Bearer <token>` and `x-timezone` to every request.
struct SessionMiddleware: ClientMiddleware {
    let token: @Sendable () async throws -> String?
    let timeZone: String

    func intercept(
        _ request: HTTPRequest,
        body: HTTPBody?,
        baseURL: URL,
        operationID: String,
        next: @Sendable (HTTPRequest, HTTPBody?, URL) async throws -> (HTTPResponse, HTTPBody?)
    ) async throws -> (HTTPResponse, HTTPBody?) {
        var request = request
        if let token = try await token() {
            request.headerFields[.authorization] = "Bearer \(token)"
        }
        if let name = HTTPField.Name("x-timezone") {
            request.headerFields[name] = timeZone
        }
        return try await next(request, body, baseURL)
    }
}
