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
/// Speech scoring and tutor calls are WebSockets (not in the generated client): see
/// docs/SPEECH_STREAM.md and docs/TUTOR_CALL.md.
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
            middlewares: [SessionMiddleware(token: token, timeZone: timeZone.identifier), ErrorMiddleware()]
        )
    }

    /// The speech stream's address for a backend URL (http → ws, https → wss).
    public static func speechStreamURL(baseURL: URL) -> URL { socketURL(baseURL, "v1/speech/stream") }

    /// A tutor call's address (docs/TUTOR_CALL.md): messages are `TutorClientMessage` and `TutorServerMessage`.
    public static func tutorCallURL(baseURL: URL) -> URL { socketURL(baseURL, "v1/tutor/call") }

    private static func socketURL(_ baseURL: URL, _ path: String) -> URL {
        var parts = URLComponents(url: baseURL.appendingPathComponent(path), resolvingAgainstBaseURL: false)!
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

/// A request the server refused, with its own message ("That level is locked.").
public struct APIError: LocalizedError, Sendable {
    public let status: Int
    public let message: String
    public var errorDescription: String? { message }

    public init(status: Int, message: String) {
        self.status = status
        self.message = message
    }
}

/// Something to show the learner for any error from the client.
public func errorMessage(_ error: Error) -> String {
    if let api = error as? APIError { return api.message }
    if let client = error as? ClientError {
        if let api = client.underlyingError as? APIError { return api.message }
        if client.underlyingError is URLError { return "Can't reach Accent Quest. Check your connection and try again." }
    }
    if error is URLError { return "Can't reach Accent Quest. Check your connection and try again." }
    return "Something went wrong. Please try again."
}

/// Error responses become `APIError` with the server's message, so a failed call throws
/// something readable. A blocked lesson (409 from buildLesson) is left to the generated
/// client, which decodes it as `LessonBlocked`.
struct ErrorMiddleware: ClientMiddleware {
    private struct Body: Decodable { let error: String }

    func intercept(
        _ request: HTTPRequest,
        body: HTTPBody?,
        baseURL: URL,
        operationID: String,
        next: @Sendable (HTTPRequest, HTTPBody?, URL) async throws -> (HTTPResponse, HTTPBody?)
    ) async throws -> (HTTPResponse, HTTPBody?) {
        let (response, responseBody) = try await next(request, body, baseURL)
        let code = response.status.code
        guard code >= 400, !(operationID == "buildLesson" && code == 409) else { return (response, responseBody) }
        var data = Data()
        if let responseBody { data = (try? await Data(collecting: responseBody, upTo: 256 * 1024)) ?? Data() }
        let message = (try? JSONDecoder().decode(Body.self, from: data))?.error ?? "The server answered \(code)."
        throw APIError(status: code, message: message)
    }
}
