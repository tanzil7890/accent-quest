# Accent Quest

A gamified app for learning to speak with an **American English accent** and to speak **clearly and
confidently** (the Clear & Confident course). Learners speak out loud, get scored right away, and
**only graduate a level once their scores show they're improving.**

## Architecture

One repository (npm workspaces for the TypeScript parts), plus the iPhone app:

```
                 ┌───────────────────────────────┐
                 │ apps/api — the backend (Node) │  database, sign-in checks, speech scoring
                 │ http://localhost:4000/v1      │  (Azure), Claude, OpenAI, progress rules
                 └───────────────┬───────────────┘
          /v1 API (JSON, Bearer token) + live speech stream (WebSocket)
                 ┌───────────────┴───────────────┐
      ┌──────────▼───────────┐       ┌───────────▼──────────┐
      │ apps/web (Next.js)   │       │ apps/ios (SwiftUI)   │
      │ http://localhost:3457│       │ iPhone app           │
      └──────────────────────┘       └──────────────────────┘
      packages/core — shared TypeScript: curriculum, scoring formulas, progress rules,
      types and the API contract (used by the backend and the website)
```

- **apps/api** — Node.js + [Hono](https://hono.dev). Every route is under `/v1` and needs the
  learner's Clerk session token in `Authorization: Bearer …` (except `/v1/health` and
  `/v1/openapi.json`). The website and the iPhone app use the same API.
- **Speech scoring runs on the backend.** Each recording streams to `/v1/speech/stream` (a
  WebSocket) while the learner speaks; the backend scores it with Azure as the audio arrives,
  measures pitch, adds the transcript (and Claude's labels for Clear & Confident) and sends back
  the finished result. Clients only capture audio. Protocol: [`docs/SPEECH_STREAM.md`](docs/SPEECH_STREAM.md).
- **Lessons and screens are built on the backend.** `POST /v1/lessons` builds any lesson
  (practice, exam, review, booster, story, role-play, check-up) with everything a client needs per
  item: what to send for speech scoring, how many tries, whether to offer the model voice, the
  label. `GET /v1/home`, `/levels/{id}`, `/progress`, `/plan`, `/report/weekly` and `/roleplays`
  return finished screens. The website shows the same server-built screens as the app
  (`src/lib/screens.ts`), so web and iPhone always agree.
- **apps/web** — the Next.js website, with the same five tabs as the iPhone app: **Learn** (your
  day and the accent course), **Practice** (everything to practise, most important first),
  **Tutor** (live calls with Pip in the browser, reports, phrases, memory, Clear & Confident),
  **Progress** (speaking level, sounds, courses) and **Profile** (totals, courses, achievements,
  settings). It has no API routes of its own: everything goes through `src/lib/api.ts` to the
  backend, with the signed-in learner's token.
- **apps/ios** — the native iPhone app (SwiftUI, iOS 17+, Clerk sign-in). It shows the lessons
  and screens the backend builds and streams the microphone for scoring; see
  [apps/ios/README.md](apps/ios/README.md). Its API client (`apps/ios/AccentQuestAPI`) is
  generated from the OpenAPI description, and its tests decode real responses. Release builds and
  TestFlight: [apps/ios/TESTFLIGHT.md](apps/ios/TESTFLIGHT.md).
- **packages/core** — plain TypeScript with no browser or server dependencies. Request shapes
  live in `contract.ts`; the backend validates with them and generates the OpenAPI description from them.
- **OpenAPI** — `GET /v1/openapi.json` describes every route and every request and response in
  full: responses are generated from the TypeScript types (`packages/core/src/api-types.ts`),
  requests from the zod schemas the server validates with (`npm run schemas`). `npm test` fails if
  it's stale; `npm run smoke` checks real responses against it, strictly.

## Run it

```bash
npm install
cp apps/api/.env.example apps/api/.env.local   # backend keys (Clerk + Neon required; AI keys optional)
cp apps/web/.env.example apps/web/.env.local   # website: Clerk keys + NEXT_PUBLIC_API_URL
npm run db:migrate           # once: create the database tables
npm run audio:generate       # once, after adding OPENAI_API_KEY
npm run dev                  # backend on :4000 and website on :3457 together
npm test                     # 355 logic checks (scoring, rules, lessons, screens, API description …)
npm run smoke                # every API route + the speech stream end to end, temporary learner (a few cents)
npm run schemas              # after changing a request or response type: regenerate the API schemas
npm run swift:export         # copy the API description + sample responses into the Swift package
(cd apps/ios/AccentQuestAPI && swift test)   # the Swift client builds and decodes real responses
npm run ios:secrets          # the iPhone app's Clerk key (from apps/web/.env.local), then open apps/ios in Xcode
npm run test-server          # debug: a local API for the simulator without sign-in (see apps/ios/README.md)
npm run typecheck            # all three packages
npm run build                # backend bundle (apps/api/dist) + website
```

Run one part on its own with `npm run dev:api` or `npm run dev:web`.

## Deploying

- **Backend → Railway.** Root directory: the repo. Build command `npm install && npm run build -w @accent-quest/api`,
  start command `npm run start -w @accent-quest/api`, health check `/v1/health`. Set the variables
  from `apps/api/.env.example` (Railway provides `PORT`); set `WEB_ORIGINS` to the website's URL
  (it also decides which web pages may open the speech stream). Railway supports WebSockets on the
  same port; nothing extra to set up.
- **Website → any Next.js host** (e.g. Vercel, root directory `apps/web`). Set `NEXT_PUBLIC_API_URL`
  to the Railway URL plus the two Clerk keys. The speech stream uses the same address
  (`https://` becomes `wss://` automatically).

## Accounts and saved progress

Learners sign in with **Clerk** before they can use the app; only the landing page is public.
Every backend route, including the paid AI ones, returns 401 without a valid session token, so
strangers can't use up your OpenAI, Azure or Anthropic credits. Only the website's own origins
(`WEB_ORIGINS`) may call the API from a browser.

Learners can delete their account in the iPhone app (Settings → Delete account,
`DELETE /v1/me`): every saved row goes, and so does the Clerk user.

Progress lives in **Neon Postgres** (Drizzle ORM), so it follows the learner to any device. The
server, not the browser, computes XP, streaks and graduation from the stored history. A finished
session is written atomically (session, attempts, sound issues, streak, daily activity, level progress).

| Table | Holds |
| --- | --- |
| `users` | Clerk ID, name, email, accent, daily goal, time zone, first language, English goal, field, company sharing choice, XP total, streak |
| `sessions` | Each completed lesson, exam, review or check-up: level, score, XP, pass/fail, local day, scoring engine |
| `attempts` | Each scored exercise: target text, score, tries, Azure sub-scores |
| `sound_issues` | Each detected sound problem: word, expected sound, what was heard (IPA) |
| `phoneme_scores` | Every sound Azure scored in an attempt (good ones too), by position in the word |
| `sound_mastery` | Current estimate per learner per sound area, updated after every session |
| `speech_profiles` | What each check-up measured: score per area, weakest individual sounds |
| `learning_plans` | The personal course built from a check-up: level order, test-outs, focus areas, reasons |
| `focus_state` | Per focus area: teaching method, practice dose, booster due, stuck flag, alternative tip |
| `plan_events` | Every plan change with the reason shown to the learner |
| `content_items` | Practice sentences and 5-chapter stories written for a field of work, verified against the CMU dictionary (shared) |
| `level_progress` | Per level: baseline, best score, practice/exam counts, graduation date |
| `daily_activity` | XP and sessions per learner per day |
| `coach_notes` | Each piece of AI coach advice, linked to its session |
| `tutor_calls` | Each tutor call as text: the plan it followed, what was said with the feedback on each answer, scores and the report |
| `tutor_memory` | What the tutor remembers (short notes), the learner's goal and course progress |
| `tutor_phrases` | Phrases saved from calls, with their spaced-review schedule |

Voice recordings are never stored. Schema: `apps/api/src/server/db/schema.ts`. After changing it:

```bash
npm run db:generate   # writes a SQL migration to apps/api/drizzle
npm run db:migrate    # applies it to the database
```

## AI features

Each feature turns on when its key is in `apps/api/.env.local`. Without a key, that feature falls back to
the browser's built-in version, so the app always works. **Settings → AI features** shows what's on.

| Feature | Service | Key(s) | Fallback |
| --- | --- | --- | --- |
| Natural American model voice | OpenAI `gpt-4o-mini-tts`, steered to General American | `OPENAI_API_KEY` (optional `OPENAI_TTS_VOICE`, default `marin`) | Browser speech synthesis |
| Tutor's voice on calls | ElevenLabs streaming (`eleven_flash_v2_5` by default) | `ELEVENLABS_API_KEY` (optional `ELEVENLABS_TUTOR_VOICE_ID`, `ELEVENLABS_TUTOR_MODEL`) | The OpenAI model voice |
| Sound-by-sound scoring | Azure AI Speech pronunciation assessment, run by the backend (phoneme scores, what you said instead, fluency, rhythm and intonation) | `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION` | Website: browser speech recognition (Chrome, Edge, Safari) for words and sentences |
| AI coach | Anthropic Claude (`claude-opus-5-5`, structured output) | `ANTHROPIC_API_KEY` | Hidden |

**How each one runs:**

- **Voice.** `npm run audio:generate` creates every lesson clip once, at normal and slow speed (about 400 short MP3s, roughly 6,400 characters in total), saves them under `apps/web/public/audio/`, and records them in `apps/web/src/lib/audio-manifest.json`. They're served as static files, so learners never trigger voice charges. Other text, like the coach's practice sentences, goes through the API's `/v1/tts`, which has a length cap, a rate limit and a cache. Re-run the script after editing the curriculum; it only generates missing clips.
- **Scoring.** The website streams the learner's mic audio (16 kHz PCM) to the API's `/v1/speech/stream`, which passes it to Azure as it arrives, measures pitch on the same audio and sends back the finished score, so results are ready about a second after the learner stops. Words and sentences end by themselves when the learner stops talking. The Azure key never leaves the server, and it works in every browser with a microphone (Firefox included).
- **Coach.** After each session, the API's `/v1/coach` sends Claude the exercises, scores and measured issues (never audio). Claude returns a summary, one or two sounds to focus on with a concrete fix, and three practice sentences. Server-side refusal fallbacks are enabled. The coach never grades; graduation stays based on measured scores.

- **Tutor's voice.** On a call each sentence is read as soon as it's written and streamed as 24 kHz PCM. With `ELEVENLABS_API_KEY` set, ElevenLabs reads it (each sentence sent with the one before it, so the line flows); otherwise, or if ElevenLabs fails before any audio, the OpenAI voice does, and stays in use for a minute. `npm run voice:try -w @accent-quest/api` times both voices and saves a WAV of each to listen to.

All paid routes are rate-limited per learner in memory (`apps/api/src/server/rate-limit.ts`). If you run more than one server instance, swap that for a shared store such as Redis.

## How it works

**Onboarding:** choose a language (English) and an accent (American; British and Australian are shown as coming soon), tell us your first language and what you need English for, set a daily XP goal, and run a mic check.

### Personal plan (check-up → plan → focus areas)

Design: `docs/PERSONALIZATION_PLAN.md` (phase 1 is built).

1. **Check-up** (`/checkup`, about 6 minutes): read a short story aloud, say one test word per sound area, find the stress in a few words, and ask two questions. You get one try per item and no model voice, so it measures your own speech. Where the first answers aren't clean, it adds a second test word for up to two areas. Your first language only decides what to probe harder; your measured scores decide the plan.
2. **Profile and plan** (`packages/core/src/plan.ts`): a score per sound area plus your weakest individual sounds. Phases stay in order, but within each phase your weakest, highest-impact areas come first. Areas you already do well (90+) can be skipped with one exam ("test out") and never block the next level. Levels are numbered in your own order.
3. **Sound tracking** (`packages/core/src/targets.ts`): every scored word anywhere in the app updates a per-area estimate (moving average; check items count double). An area below 80 becomes a **focus area** (max 3). It leaves the list once fixed and comes back if it slips.
4. **Weak areas travel with you** (`packages/core/src/session.ts`): practice lessons carry one item for each of up to two focus areas from other levels, and end with a **quick check** on new material (one try, no model). Items you haven't seen come first; a word isn't repeated within 5 days or a sentence within 14 unless nothing fresher is left. A level's score only counts its own items, so carried items never affect graduation.
5. **My plan** (`/plan`): focus areas with tips, every area's check-up score vs. now, your weakest sounds, and your course order with a reason for each level. Retake the check-up any time (best every 3–4 weeks); it re-measures but keeps your original starting point.

Check-up and quick-check material (`packages/core/src/bank.ts`) never repeats lesson material, so it measures whether a sound carries over to new words rather than memory.

### Continuous improvement (phase 2)

- **Check-ups.**
  - **Full** (`/checkup/full`, about 12 min, every 4 weeks): an AI-led conversation, a hearing test and repeat-after-me.
  - **Weekly** (`/checkup/weekly`, 3 min, optional): rotating equivalent passages, fresh words for your focus sounds, and one free-speech question.
- **Free speech** is scored by Azure without a script: pace, pauses, clear words, fluency, rhythm (vowel-length nPVI) and melody range. Noisy recordings are left out of planning.
- **Stages**: New → Learning → Improving → Stable → In real speech → Mastered, tracked separately for single words, sentences and free speech.
- **Weekly rules** (`packages/core/src/rules.ts`):
  - a focus area that stops improving for 2 weeks gets a new teaching method (listening first, slow-motion copying, back to single words, or a new explanation) plus a 3-minute booster;
  - one that slips gets double practice;
  - one that's strong leaves the focus list.
  - Every change is shown with its reason.
- **Fresh material**:
  - a word bank verified with the CMU Pronouncing Dictionary (`npm run wordbank:build`);
  - Claude-written sentences for your field, each checked against the dictionary;
  - missed words come back once in a new sentence.
- **Weekly report** (`/report`): wins, this week vs. last, plan changes and next steps.

### Phase 3

- **Language packs** for Hindi/Urdu and Spanish speakers: "why this is hard for you" notes and targeted drills (`packages/core/src/packs.ts`).
- **Spaced review**: fixed sounds are re-checked after 3, 7, 14 and 30 days.
- **New formats**: tongue twisters, odd-one-out, spot-the-mistake and contrast chains.
- **Stories** (`/story`): one chapter a day, written for your field and focus sound.
- **Role-play** (`/roleplay`): a 5-turn spoken conversation with an AI character in a real-life scenario.
- **Company dashboard** (`/team`, needs Clerk Organizations enabled): admins see a progress summary for members who choose to share it.
- **Pools**: `npm run pools:build` pre-fills shared practice sentences for every field (Batches API, with a live fallback).

**Curriculum** (`packages/core/src/curriculum.ts`):

| Phase | Levels |
| --- | --- |
| 1. Core Sounds | Ship or Sheep? (/ɪ/ vs /i/) · Cat, Cut, Cot · The American R · TH Sounds |
| 2. American Signature | The Flap T · Endings Matter (-ED/-S) · V, W & B |
| 3. Rhythm & Melody | Word Stress · Rhythm & Reductions · Melody (intonation) |
| 4. Real Conversation | Linking & Flow · Real Conversations |

**Exercise types:** minimal-pair listening, say-the-word (fails if you say the contrasting word, e.g. "ship" for "sheep"), repeat-the-phrase (word-by-word highlighting of what was misheard), word-stress tapping, quizzes, and **intonation with live pitch tracking** (an AudioWorklet pitch detector checks whether your voice rose or fell at the end).

Every speaking attempt records your voice, so you can play yourself back and compare with the native model. Retries are allowed, and each one costs 10 points.

### Clear & Confident (phase 4)

A second course, separate from accent: speaking clearly, concisely and with authority. Learners pick
Accent, Clear & Confident or both (with a main focus) in onboarding, and switch in Settings — turning a
course off keeps its progress.

- **Seven measured areas:** point first, concise, confident words (no hedging), filler words, pace &
  pauses, strong endings (statements fall) and vocal variety. Scoring rules: `packages/core/src/speaking.ts`.
- **How an answer is measured** (all on the backend, in one speech-stream attempt): Azure gives timing,
  pace and pitch; Whisper writes a word-for-word transcript so "um" and "uh" count (Azure drops
  them); Claude labels structure (point first yes/partly/no, concise 1–5) and writes a tighter
  version of the learner's own answer. Fixed rules turn the labels into scores. Neither the
  recording nor the transcript is stored.
- **10 levels in 3 phases** (`packages/core/src/confident.ts`), with new exercise types: answer a question
  against a countdown, read a script with authority, and reframe a weak sentence. Same graduation rules.
- **Speaking check** (`/speaking-check`, 4 min): sets the starting point; areas at 85+ can be tested
  out; optional weekly repeat with reminders.
- **Leadership role-plays:** investor pitch, tough investor question, board update, saying no to a
  client, bad news to the team, defending your price, all-hands, asking for a raise — ordered by role.
- **It adapts like the accent course:** when an area stalls for 2 weeks (measured by speaking
  checks), the teaching method changes — answer templates, 15-second answers, silent-pause drills
  (⏸ marks, checked against word timings), slow-down drills, copying a model, weak-to-strong
  drills, then a new explanation — with a 3-minute booster. Methods per area: `CONFIDENT_METHODS`
  in `packages/core/src/confident.ts`; drills: `drill` items in `packages/core/src/bank.ts`.
- Daily Review and the Progress page cover both courses. The weekly report and company
  dashboard include these areas.

### Graduation: only when you're improving

Rules live in `packages/core/src/mastery.ts` (`MASTERY`). A level's graduation exam unlocks only when **all** of these hold:

1. At least **3 practice sessions**
2. Sessions on at least **2 different days**, so it has to be daily practice and can't be crammed
3. The **recent average** (sessions after the first) meets the level's bar (70–80%)
4. That average **beats your first-session baseline by 8+ points** (capped at 90%; if you started above 90%, you just have to hold your level)

To graduate, you then pass the exam with the bar + 5%. If you fail the exam, you have to complete another practice session before you can retake it.

### Daily loop

You get streaks, a daily XP goal, daily quests, an activity heatmap, skill trend bars, badges, and a **daily review** of graduated levels that gives your weakest skills more practice.

### The AI tutor (calls)

A live voice call with the tutor, Pip, in the **Tutor** tab of the iPhone app and the website (the
Clear & Confident course lives there too). Protocol and details: [docs/TUTOR_CALL.md](docs/TUTOR_CALL.md).

- **Talk like on a phone call.** The microphone streams the whole call; the tutor answers out loud
  about 2.5 s after you stop, and you can talk over it to interrupt. Help gives ideas for what to say.
- **Feedback on every answer, during the call:** a better way to say it, real corrections with the
  rule, unclear words and the sound behind each, pace, filler words and softeners, and the Clear &
  Confident areas (measured from your own audio, not guessed).
- **A report after each call:** an estimated level (A2–C2) and five skills (pronunciation,
  fluency, grammar, vocabulary, confidence) with changes since last time, the one thing to fix,
  recurring mistakes, phrases to learn (saved for spaced review), word upgrades, sounds to drill
  (each opens a booster), and the whole conversation with its feedback.
- **The next call is planned from the last ones** by fixed rules (`planNextCall` in
  `packages/core/src/tutor.ts`): the weakest skill (switching when one stalls), last call's
  mistakes and top fix, unclear words, phrases due, your goal and its date, and the next step of a
  course (interview, meetings, small talk, presenting, everyday English). The tutor remembers short
  notes from earlier calls (you can read and delete them).
- **Topics:** today's call, free talk, a mock interview for your job, and 26 real-life situations.
- **One loop with the courses:** a call counts for the streak and XP, and the sounds and Clear &
  Confident areas measured in it update the same plans, focus areas and boosters as lessons.
- **Cost control:** `TUTOR_DAILY_MINUTES` (default 20) per learner per day, calls up to 15 minutes.
  Live replies use Claude Haiku 5.5, corrections Sonnet 5.5, reports Opus 5.5.

## Project layout

```
packages/core/src/              shared logic (website + backend)
  curriculum.ts, confident.ts     the two courses: levels, phases, exercises (edit content here)
  contract.ts                     API request schemas and response types (the API contract)
  speech-task.ts                  one recorded attempt → its score (run by the backend for every client)
  lessons.ts                      a lesson ready to play: items + scoring task, tries, label; why it's blocked
  views.ts                        ready-made screens: home, level, progress, plan, role-plays, options
  api-types.ts                    every response type (the OpenAPI schemas are generated from these)
  audio.ts, audio-manifest.json   the pre-generated model voice clips (text → file)
  progress.ts                     XP, streak and graduation rules (enforced by the backend)
  mastery.ts                      graduation rules, unlocking, test-out
  targets.ts, rules.ts            areas, estimates, stages, the weekly rules, teaching methods
  session.ts                      lesson, booster, review and story building
  plan.ts, checkups.ts, report.ts check-ups → profile → plan; weekly report; next steps
  scoring.ts, assessment.ts       text scoring; Azure results → scores and feedback
  speaking.ts                     Clear & Confident scoring (fillers, hedges, pace, endings …)
  pitch.ts                        pitch detector + rise/fall analysis
  bank.ts, wordbank.ts, packs.ts, roleplay.ts, team.ts

apps/api/                       the backend (Node + Hono)
  src/index.ts                    starts the server (reads .env.local; Railway sets PORT)
  src/app.ts                      every /v1 route
  src/auth.ts                     Clerk session-token check (Bearer)
  src/openapi.ts                  GET /v1/openapi.json
  src/generated/api-schemas.json  every request and response schema (npm run schemas)
  src/speech/                     live speech scoring: the stream session, Azure, WAV for Whisper
  src/server/db/                  Drizzle schema and Neon connection
  src/server/progress-repo.ts     reads and atomic writes of learner progress
  src/server/*.ts                 Claude (coach, interviewer, role-play, content), OpenAI voice and
                                  transcription, rate limiting, company dashboard
  drizzle/                        SQL migrations
  scripts/                        logic-check (npm test), api-smoke, build-schemas, export-swift,
                                  generate-audio, word bank, pools, db-migrate

apps/web/                       the website (Next.js)
  src/app/                        pages (no API routes): learn, practice, tutor (+ call, calls,
                                  phrases, memory, confident), progress, profile, settings, lessons
  src/lib/api.ts                  calls the backend with the learner's Clerk token
  src/lib/screens.ts              server-built screens (/home, /practice, /tutor, /progress…), cached
  src/lib/tutor-call.ts           a call with Pip in the browser (WebSocket, mic, the tutor's voice)
  src/components/kit.tsx          shared building blocks matching the app (tabs, chips, cards, skills)
  src/components/tutor/           call feedback, call report, topic tiles, call settings
  src/lib/store.ts                the learner's progress in the browser, loaded from / saved via the API
  src/lib/speech-stream.ts        streams one recording to the backend and gets the score back
  src/lib/tts.ts                  model voice (static clips → API → browser)
  src/hooks/useSpeechCapture.ts   mic capture: server scoring (or browser recognition) + recording
  src/components/                 lesson player, exercise cards, check-ups, plan, report, team
  src/proxy.ts                    Clerk on every page; signed-out visitors go to sign-in
  public/audio/                   pre-generated model voice clips

apps/ios/                       the iPhone app (SwiftUI) — see apps/ios/README.md
  AccentQuest/                    app source: sign-in, screens, lesson player, microphone and speech stream
  AccentQuestAPI/                 Swift package: the typed API client (generated from the OpenAPI description)
```

## Notes and limits

- The graduation targets (70–80%) were tuned for browser scoring. Azure's scoring is stricter and more detailed, so re-check them against real learner data once Azure is on.
- **Privacy.** With Azure on, recordings stream to the app's backend, which passes them to Microsoft to be scored and keeps nothing. In Clear & Confident answers they are also sent to OpenAI (Whisper) to be transcribed word for word, and the transcript text goes to Anthropic to label structure; none of it is stored by the app. The coach (Anthropic) only receives text and scores. In fallback mode, Chrome sends speech to Google's recognition service. Tutor calls are saved as text (the conversation, feedback and report) so the learner can review them; they can delete any call, phrase or memory note. Tell your users this in your privacy policy.
