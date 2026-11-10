# Live speech scoring: `/v1/speech/stream`

Every recording in Accent Quest is scored by the backend. A client (the website, the iPhone app)
only captures microphone audio and streams it; the backend runs Azure pronunciation assessment as
the audio arrives, measures pitch on the same audio, adds the word-for-word transcript and Claude's
labels for Clear & Confident answers, and sends back the finished result. The result is ready about
a second after the learner stops talking.

The message shapes are in `packages/core/src/contract.ts` (`SpeechTaskSchema`, `SpeechStartSchema`,
`SpeechServerMessage`) and in `GET /v1/openapi.json` under `components.schemas`.

## Connection

- **One WebSocket per attempt** (each tap of the mic): `wss://<api host>/v1/speech/stream`
  (`ws://localhost:4000/v1/speech/stream` in development).
- **Sign-in** goes in the first message, not a header (browsers can't set WebSocket headers):
  the learner's Clerk session token, the same one sent as `Authorization: Bearer` elsewhere.
- **Origin:** web pages may connect only from the website's origins (`WEB_ORIGINS`); anything else
  is refused with HTTP 403 before the upgrade. Native apps send no `Origin` and are allowed.
- A plain HTTP request to this path gets `426 Upgrade Required`.

## Client → server

1. **`start`** (text, JSON), once, first:

   ```json
   { "type": "start", "token": "<Clerk session token>", "task": { "kind": "phrase", "text": "Clear, confident and to the point." } }
   ```

2. **Audio** (binary messages) while the learner speaks: **16 kHz, 16-bit signed little-endian,
   mono PCM**, any chunk size (40–100 ms is typical). Start sending right away, before the
   server's `ready`: audio that arrives while the token is being checked is kept and replayed.
3. **`stop`** (text, JSON) when the learner taps Stop: `{ "type": "stop" }`.

To cancel, just close the socket.

### Tasks

| `kind` | Fields | Ends |
| --- | --- | --- |
| `word` | `text` (≤ 60), optional `contrast`: the minimal-pair word it must not sound like | by itself when the learner stops talking |
| `phrase` | `text` (≤ 400) | by itself |
| `intonation` | `text` (≤ 400), `pattern`: `"rise"` or `"fall"` | by itself |
| `talk` | — (free speech, accent check-up) | on `stop` |
| `speaking` | `exercise`: `answer` / `deliver` / `reframe`; `focus`: a Clear & Confident area id or `null`; answers: `prompt` (≤ 400), `limit` (seconds, 5–120); deliveries: `script` (≤ 1000, `" / "` marks a pause); reframes: `weak`, `model` (≤ 400) | on `stop` |

`speechTaskFor(exercise, …)` in `packages/core/src/speech-task.ts` builds the task for any lesson item.

## Server → client

All text, JSON. In order:

| `type` | When | Fields |
| --- | --- | --- |
| `ready` | sign-in checked, scoring started | — |
| `interim` | while speaking (several times a second) | `text`: what has been heard so far |
| `processing` | the server stopped listening: end of a scripted sentence, `stop`, or a time limit | — |
| `result` | once | accent items: `kind`, `score` (SpeechScore), `transcript`. Clear & Confident: `kind: "speaking"`, `answer` (SpokenAnswer) |
| `error` | instead of a result | `error` (code below), `message` (plain English) |

After `result` or `error` the server closes the socket (code 1000). A close without either means
the connection failed: treat it as `unavailable`.

**On `processing`, stop the microphone.** For words and sentences that's how the recording ends
on its own; audio sent after it is ignored.

`SpeechScore` (accent) carries `score`, `heard`, `message`, `words` (per-word marks), `subscores`,
`details` (what went wrong and how to fix it), `found`, `phonemes`, and for free speech `speech`
(pace, pauses, rhythm, pitch range); intonation adds `intonation` (pattern, contour for drawing).
`SpokenAnswer` (Clear & Confident) carries `result` (score, per-area scores, fillers, hedges,
message), `transcript`, `verbatim`, `judge` (Claude's labels, answers only) and `speech`.
Full JSON schemas for both come with the iPhone app work (the TypeScript types are the reference).

### Error codes

| `error` | Meaning | What to show |
| --- | --- | --- |
| `no-speech` | nothing was heard | "We didn't hear anything. Tap the mic and speak right away." |
| `unauthorized` | missing or expired token | refresh the session, then retry |
| `too-many` | rate limit or more than 3 open attempts | "Wait a moment and try again." |
| `bad-request` | invalid JSON, task or order (e.g. `stop` before `start`) | a bug in the client |
| `timeout` | no `start` within 10 s | — |
| `not-configured` | the server has no Azure key | hide speaking items |
| `unavailable` | Azure couldn't be reached | "Please try again." |

## Limits

- `start` must arrive within 10 s of connecting.
- The server listens at most **15 s** for a word or sentence and **90 s** for free speech, then
  stops by itself (`processing`).
- Up to 10 s of audio is held while the token is checked; 256 KB per message.
- Per learner: 3 open attempts, 40 attempts a minute (12 a minute for Clear & Confident).
- Nothing is stored: the audio is used for this one result (and, for Clear & Confident, sent once
  to OpenAI to be transcribed) and dropped.

## Sequence

```
word / phrase / intonation                       talk / speaking
client                 server                    client                 server
  │── start ──────────────▶│                       │── start ──────────────▶│
  │── audio ──────────────▶│ (held until checked)  │── audio ──────────────▶│
  │◀────────────── ready ──│                       │◀────────────── ready ──│
  │── audio … ────────────▶│                       │── audio … ────────────▶│
  │◀──────────── interim ──│                       │◀──────────── interim ──│
  │   (learner stops)      │                       │── stop ───────────────▶│
  │◀───────── processing ──│  stop the mic         │◀───────── processing ──│  stop the mic
  │◀───────────── result ──│                       │   (Whisper + Claude, ~2–3 s)
  │◀────────────── close ──│                       │◀───────────── result ──│
                                                   │◀────────────── close ──│
```

## iPhone (Swift) sketch

```swift
import AVFoundation

/// One attempt: open, stream the mic as 16 kHz Int16 PCM, stop, read the result.
final class SpeechAttempt {
    private let socket: URLSessionWebSocketTask
    private let engine = AVAudioEngine()

    init(apiBase: URL, token: String, task: [String: Any]) throws {
        var url = URLComponents(url: apiBase.appendingPathComponent("v1/speech/stream"), resolvingAgainstBaseURL: false)!
        url.scheme = url.scheme == "https" ? "wss" : "ws"
        socket = URLSession.shared.webSocketTask(with: url.url!)
        socket.resume()
        let start = try JSONSerialization.data(withJSONObject: ["type": "start", "token": token, "task": task])
        socket.send(.string(String(decoding: start, as: UTF8.self))) { _ in }
    }

    func startMic() throws {
        try AVAudioSession.sharedInstance().setCategory(.playAndRecord, mode: .default)
        try AVAudioSession.sharedInstance().setActive(true)
        let input = engine.inputNode
        let inFormat = input.outputFormat(forBus: 0)
        let outFormat = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16_000, channels: 1, interleaved: true)!
        let converter = AVAudioConverter(from: inFormat, to: outFormat)!
        input.installTap(onBus: 0, bufferSize: 2048, format: inFormat) { [weak self] buffer, _ in
            let capacity = AVAudioFrameCount(Double(buffer.frameLength) * 16_000 / inFormat.sampleRate) + 32
            guard let out = AVAudioPCMBuffer(pcmFormat: outFormat, frameCapacity: capacity) else { return }
            var fed = false
            converter.convert(to: out, error: nil) { _, status in
                if fed { status.pointee = .noDataNow; return nil }
                fed = true
                status.pointee = .haveData
                return buffer
            }
            let pcm = Data(bytes: out.int16ChannelData![0], count: Int(out.frameLength) * 2)
            self?.socket.send(.data(pcm)) { _ in }
        }
        try engine.start()
    }

    func stopMic() {
        engine.inputNode.removeTap(onBus: 0)
        engine.stop()
    }

    /// The learner tapped Stop (free speech).
    func stop() {
        socket.send(.string(#"{"type":"stop"}"#)) { _ in }
    }

    /// Calls back for every server message; call stopMic() on "processing".
    func listen(_ onMessage: @escaping ([String: Any]) -> Void) {
        socket.receive { [weak self] result in
            guard case .success(.string(let text)) = result,
                  let json = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any] else { return }
            onMessage(json)
            if json["type"] as? String != "result", json["type"] as? String != "error" { self?.listen(onMessage) }
        }
    }
}
```

The typed version uses the models generated from `GET /v1/openapi.json`
(`SpeechStart`, `SpeechTask`, `SpeechServerMessage`).
