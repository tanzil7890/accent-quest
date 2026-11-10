# Accent Quest for iPhone

A native SwiftUI app (iOS 17+) on the same backend as the website. The backend builds every
lesson and screen, scores speech, and saves progress; the app shows them, records the learner,
and streams the audio. So the app holds no lesson or scoring logic of its own.

```
AccentQuest.xcodeproj
AccentQuest/            the app (Xcode picks up every file in this folder)
  App/                    startup, Clerk sign-in, the signed-in session, tabs, theme
  Backend/Backend.swift   calls the API through the generated client (AccentQuestAPI)
  Speech/                 microphone → 16 kHz PCM → live speech stream → the score; model voice
  Screens/                onboarding, Learn, level, lesson player (every exercise kind), progress, settings
AccentQuestAPI/         Swift package: the API client, generated from the backend's OpenAPI description
Config/                 AccentQuest.xcconfig (server address), Secrets.xcconfig (Clerk key, git-ignored), Info.plist
```

## Run it

1. Start the backend and website from the repo root: `npm run dev` (API on :4000; the website on
   :3457 also serves the model-voice clips).
2. Add the Clerk publishable key (the same as the website's):

   ```bash
   npm run ios:secrets
   ```

3. Open `apps/ios/AccentQuest.xcodeproj` in Xcode 26, choose an iPhone simulator, and Run.
   The first build asks to **Trust & Enable** the OpenAPI generator plugin (it writes the API
   client): accept it once.
4. Sign in with Clerk. In the Clerk dashboard, **Native applications** must be enabled for the
   instance (Configure → Native applications). The sign-in screen shows the Clerk application's
   name, so set it to "Accent Quest" there.

Command line (CI):

```bash
xcodebuild -project apps/ios/AccentQuest.xcodeproj -scheme AccentQuest \
  -destination 'platform=iOS Simulator,name=iPhone 17' -skipPackagePluginValidation build
```

### On a real iPhone

Set your team under Signing & Capabilities and a unique bundle identifier, and point
`AQ_API_BASE_URL` in `Config/AccentQuest.xcconfig` at an address the phone can reach: the
Mac's network address while developing, or the Railway URL. Model-voice clips come from the
website's address (`AUDIO_BASE_URL` / `WEB_ORIGINS` on the backend).

## Trying it without signing in (debug builds)

The simulator can run against a local test API that accepts one token for a temporary learner
(deleted when it stops). Everything else is real: database, Azure, Whisper, Claude.

```bash
TEST_TOKEN=$(openssl rand -hex 24) npm run test-server        # http://localhost:4100
```

Then, in Xcode (Product → Scheme → Edit Scheme → Run → Environment Variables), set
`AQ_API_URL=http://localhost:4100` and `AQ_TEST_TOKEN` to the same value. `AQ_MIC_FILE` set
to a WAV file plays that recording instead of the microphone, for testing speech without speaking.
None of this exists in release builds.

## How a lesson works

`POST /v1/lessons` returns the items. Each item says what to show (`ex`), whether it's spoken
(`speech`: the task to send on the speech stream), how many tries it gets (`attempts`) and the
label above it. Spoken items stream the microphone to `/v1/speech/stream` (docs/SPEECH_STREAM.md)
and get the finished score back; check-ups ask `POST /v1/lessons/adapt` for more items after an
`adaptAfter` item; the results go to `POST /v1/sessions` with the lesson's `record`.
