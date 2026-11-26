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
`AQ_CALL_FILES` (comma-separated WAV files) does the same for tutor calls: one recording is said
each time the tutor finishes speaking. None of this exists in release builds.

## What's in the app

Five tabs, each with one job, and every feature in one home, linked from wherever it matters.
Everything you do (lessons, check-ups, boosters, stories, role-plays, calls) feeds the same
learner model, so a call moves your sounds and focus areas, and a lesson shows up in Progress. The
accent course lives in Learn; Clear & Confident lives in Tutor, next to the calls. Learners whose
main course is Clear & Confident open on Tutor.

- **Learn** (`GET /v1/home`): your day and the accent course: one "Up next" card with today's main
  button, then the level trail. Today's quests are the lesson, XP, review and a call with Pip
  (done once you've called today). Streak, XP and today's goal sit in the top bar; the streak and
  today's quests open as sheets.
- **Practice** (`GET /v1/practice`, built on the server): everything to practise. What's due now
  (also the tab's badge), every day: daily review and the phrases saved from calls; mistakes from
  your calls (each practised in a call); then per course: focus-sound boosters, check-ups and
  stories (Accent), the speaking check (Clear & Confident), and role-plays, each also a live call
  with Pip (you choose). Locked items say why.
- **Tutor** (`GET /v1/tutor`, docs/TUTOR_CALL.md): calls. Today's call with Pip (planned from the
  last calls, with its focus and why, and accent coaching), then Talk (free talk, a mock interview,
  real-life situations), Courses (and the Clear & Confident path) and History (your goal, recent
  calls, what Pip remembers, and links to your level in Progress and your phrases in Practice). A
  call (`Tutor/CallSession.swift`, `Tutor/CallAudio.swift`) streams the microphone the whole time
  with the phone's echo cancellation, plays the tutor's voice as it arrives, shows feedback under
  each answer, and ends with the report. Calls also start from Learn and Practice.
- **Progress** (`GET /v1/progress`): one place for "am I improving?": your speaking level and five
  skills from calls (and how the level moved), every sound and speaking area measured from all
  practice, each course's levels and lesson scores, and the weekly report (with the week's calls),
  My plan (Accent) and every call.
- **Profile**: name, totals, your courses (add one here too), achievements, and **Settings**
  (courses and main focus, name, first language, English goal, role, field, daily goal, reset
  progress, delete account, sign out).
- **Lessons**: every exercise kind; check-ups open with an intro the server sends with the lesson.

## Look and feel

The website's playful style, in SwiftUI: rounded type, chunky 3D buttons that press down
(`ChunkyButtonStyle`, `BigButton`), bordered cards with a little depth (`Card`, `.panel()`), thick
progress bars and rings, and the buddy (`App/Mascot.swift`): a speech-bubble character drawn in code
that blinks, bobs and changes mood (happy, excited, thinking, sad). In lessons, answers turn green
or red (wrong ones shake), a feedback bar slides up with a cheer and a haptic
(`Lesson/LessonFooter.swift`), a flame counts good answers in a row, and the result screen counts up
the score and XP and throws confetti for a graduation, the daily goal or a score of 85+. Learn shows
the week's streak, today's quests and the level trail winding down the screen. All in
`App/Theme.swift`; light and dark mode both work.

## How a lesson works

`POST /v1/lessons` returns the items. Each item says what to show (`ex`), whether it's spoken
(`speech`: the task to send on the speech stream), how many tries it gets (`attempts`) and the
label above it. Spoken items stream the microphone to `/v1/speech/stream` (docs/SPEECH_STREAM.md)
and get the finished score back; check-ups ask `POST /v1/lessons/adapt` for more items after an
`adaptAfter` item; the results go to `POST /v1/sessions` with the lesson's `record`.
