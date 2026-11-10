# AccentQuestAPI (Swift)

The Accent Quest backend for the iPhone app: a typed Swift client and models, generated at
build time by Apple's [swift-openapi-generator](https://github.com/apple/swift-openapi-generator)
from `Sources/AccentQuestAPI/openapi.json` (the backend's `GET /v1/openapi.json`).

## Use it

In Xcode: **File → Add Package Dependencies… → Add Local…** and pick this folder, then:

```swift
import AccentQuestAPI

let api = AccentQuestAPI.client(baseURL: URL(string: "http://localhost:4000")!) {
    try await Clerk.shared.session?.getToken()?.jwt   // the learner's Clerk session token
}

// Home screen, ready to show
let home = try await api.getHome().ok.body.json

// Build a lesson, play it, save it
switch try await api.buildLesson(body: .json(.practice(.init(mode: .practice, levelId: "tense-lax")))) {
case .ok(let ok):
    let lesson = try ok.body.json            // items, each with `speech` (what to score), `attempts`, `label`
case .conflict(let blocked):
    let why = try blocked.body.json          // reason, title, message (+ the checklist for a locked exam)
default: break
}
```

The backend builds every lesson and screen, so the app only displays them:

| Call | What it's for |
| --- | --- |
| `getOptions`, `getAudioClips` | onboarding choices; the pre-made model voice clips (no sign-in) |
| `getMe`, `completeOnboarding`, `updateMe` | the learner and their settings |
| `getHome`, `getLevel`, `getProgress`, `getPlan`, `getWeeklyReport`, `getRoleplays` | screens |
| `buildLesson`, `adaptLesson`, `saveSession` | play a lesson: build it, (check-ups) adapt it, save the results |
| `getCoachNotes`, `nextInterviewQuestion`, `nextRoleplayLine` | the AI coach, interviewer and role-play partner |
| `speak` | natural voice for text without a pre-made clip |

**Speech scoring** is a WebSocket, not part of the generated client: stream 16 kHz mono PCM to
`AccentQuestAPI.speechStreamURL(baseURL:)` as described in
[docs/SPEECH_STREAM.md](../../../docs/SPEECH_STREAM.md). Each lesson item's `speech` is the
`task` to send; decode the server's messages as `Components.Schemas.SpeechServerMessage`.

## Keep it in sync

After changing the API (from the repo root):

```bash
npm run schemas        # response and request schemas from the TypeScript code
npm run swift:export   # openapi.json + test fixtures into this package
cd apps/ios/AccentQuestAPI && swift test
```

`npm test` fails if `openapi.json` here is out of date. The tests decode real responses
(built by the server's own code for a sample learner) with the generated models.

Nullable fields: Swift's generator can't read `X | null` written as `anyOf`, so the published
description marks those fields optional ("May be null."); a JSON `null` decodes as `nil`.
