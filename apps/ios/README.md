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
  Screens/                onboarding, Learn, level, lesson player (every exercise kind, check-up intro),
                          progress, my plan, weekly report, settings
  PrivacyInfo.xcprivacy   what leaves the phone, for the App Store
AccentQuestAPI/         Swift package: the API client, generated from the backend's OpenAPI description
Config/                 AccentQuest.xcconfig (server, bundle id, team), Secrets.xcconfig (Clerk key) and
                        Local.xcconfig (your team, release server) — both git-ignored — and Info.plist
scripts/                testflight.sh (archive + upload), make-icon.swift (draws the app icon)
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

Copy `Config/Local.example.xcconfig` to `Config/Local.xcconfig` and set your team and a bundle id
you own. Debug builds talk to `AQ_DEBUG_API_BASE_URL`: set it there to an address the phone can
reach (the Mac's network address, e.g. `http:/$()/192.168.1.20:4000`). Release builds talk to
`AQ_RELEASE_API_BASE_URL` (the Railway URL). Model-voice clips come from the website's address
(`AUDIO_BASE_URL` / `WEB_ORIGINS` on the backend).

### TestFlight

`scripts/testflight.sh` checks the settings, archives and uploads. What's already prepared and
what needs your Apple and Clerk accounts: [TESTFLIGHT.md](TESTFLIGHT.md).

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

## What's in the app

- **Learn**: today's quests and next step, suggestions, the level path; levels and lessons.
- **Lessons**: every exercise kind; check-ups open with an intro (what's in it, how long) that the
  server sends with the lesson (`intro`), then adapt as they go.
- **Progress**: totals, each course, recent scores, badges, and links to
  **My plan** (`GET /v1/plan`: the check-up profile, focus areas, spaced review, every sound area,
  why the plan changed, the course order; weekly and full check-ups start here) and the
  **Weekly report** (`GET /v1/report/weekly`). Suggestions on Learn that point at the plan or the
  report open them in this tab.
- **Settings**: courses and main focus, name, first language, English goal, role, field, daily goal
  (each saves at once with `PATCH /v1/me`; `""` clears a choice), reset progress
  (`DELETE /v1/me/progress`), delete account (`DELETE /v1/me`: everything saved, and the Clerk
  user), sign out.

## How a lesson works

`POST /v1/lessons` returns the items. Each item says what to show (`ex`), whether it's spoken
(`speech`: the task to send on the speech stream), how many tries it gets (`attempts`) and the
label above it. Spoken items stream the microphone to `/v1/speech/stream` (docs/SPEECH_STREAM.md)
and get the finished score back; check-ups ask `POST /v1/lessons/adapt` for more items after an
`adaptAfter` item; the results go to `POST /v1/sessions` with the lesson's `record`.
