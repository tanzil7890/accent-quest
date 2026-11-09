# Accent Quest

A gamified Next.js app for learning to speak with an **American English accent**. Learners
pick a language and accent, then work through 12 levels across 4 phases.
They speak out loud, get scored right away, and **only graduate a level once their scores show they're improving.**

## Run it

```bash
npm install
cp .env.example .env.local   # then add your keys (Clerk + Neon required; AI keys optional)
npm run db:migrate           # once: create the database tables
npm run audio:generate       # once, after adding OPENAI_API_KEY
npm run dev                  # http://localhost:3000
npm test                     # scoring, pitch, assessment, session and graduation checks
npm run build
```

## Accounts and saved progress

Learners sign in with **Clerk** before they can use the app; only the landing page is public.
Every API route, including the paid AI ones, returns 401 to signed-out requests, so strangers can't
use up your OpenAI, Azure or Anthropic credits.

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

Voice recordings are never stored. Schema: `src/server/db/schema.ts`. After changing it:

```bash
npm run db:generate   # writes a SQL migration to ./drizzle
npm run db:migrate    # applies it to the database
```

## AI features

Each feature turns on when its key is in `.env.local`. Without a key, that feature falls back to
the browser's built-in version, so the app always works. **Settings → AI features** shows what's on.

| Feature | Service | Key(s) | Fallback |
| --- | --- | --- | --- |
| Natural American model voice | OpenAI `gpt-4o-mini-tts`, steered to General American | `OPENAI_API_KEY` (optional `OPENAI_TTS_VOICE`, default `marin`) | Browser speech synthesis |
| Sound-by-sound scoring | Azure AI Speech pronunciation assessment (phoneme scores, what you said instead, fluency, rhythm and intonation) | `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION` | Browser speech recognition (Chrome, Edge, Safari) |
| AI coach | Anthropic Claude (`claude-opus-5-5`, structured output) | `ANTHROPIC_API_KEY` | Hidden |

**How each one runs:**

- **Voice.** `npm run audio:generate` creates every lesson clip once, at normal and slow speed (about 400 short MP3s, roughly 6,400 characters in total), saves them under `public/audio/`, and records them in `src/lib/audio-manifest.json`. They're served as static files, so learners never trigger voice charges. Other text, like the coach's practice sentences, goes through `/api/tts`, which has a length cap, a rate limit and a cache. Re-run the script after editing the curriculum; it only generates missing clips.
- **Scoring.** The browser gets a short-lived token from `/api/speech/token` (the key never leaves the server) and streams the learner's mic audio straight to Azure. Azure scoring also works in Firefox.
- **Coach.** After each session, `/api/coach` sends Claude the exercises, scores and measured issues (never audio). Claude returns a summary, one or two sounds to focus on with a concrete fix, and three practice sentences. Server-side refusal fallbacks are enabled. The coach never grades; graduation stays based on measured scores.

All paid routes are rate-limited per IP in memory (`src/server/rate-limit.ts`). If you run more than one server instance, swap that for a shared store such as Redis.

## How it works

**Onboarding:** choose a language (English) and an accent (American; British and Australian are shown as coming soon), tell us your first language and what you need English for, set a daily XP goal, and run a mic check.

### Personal plan (check-up → plan → focus areas)

Design: `docs/PERSONALIZATION_PLAN.md` (phase 1 is built).

1. **Check-up** (`/checkup`, about 6 minutes): read a short story aloud, say one test word per sound area, find the stress in a few words, and ask two questions. You get one try per item and no model voice, so it measures your own speech. Where the first answers aren't clean, it adds a second test word for up to two areas. Your first language only decides what to probe harder; your measured scores decide the plan.
2. **Profile and plan** (`src/lib/plan.ts`): a score per sound area plus your weakest individual sounds. Phases stay in order, but within each phase your weakest, highest-impact areas come first. Areas you already do well (90+) can be skipped with one exam ("test out") and never block the next level. Levels are numbered in your own order.
3. **Sound tracking** (`src/lib/targets.ts`): every scored word anywhere in the app updates a per-area estimate (moving average; check items count double). An area below 80 becomes a **focus area** (max 3). It leaves the list once fixed and comes back if it slips.
4. **Weak areas travel with you** (`src/lib/session.ts`): practice lessons carry one item for each of up to two focus areas from other levels, and end with a **quick check** on new material (one try, no model). Items you haven't seen come first; a word isn't repeated within 5 days or a sentence within 14 unless nothing fresher is left. A level's score only counts its own items, so carried items never affect graduation.
5. **My plan** (`/plan`): focus areas with tips, every area's check-up score vs. now, your weakest sounds, and your course order with a reason for each level. Retake the check-up any time (best every 3–4 weeks); it re-measures but keeps your original starting point.

Check-up and quick-check material (`src/lib/bank.ts`) never repeats lesson material, so it measures whether a sound carries over to new words rather than memory.

### Continuous improvement (phase 2)

- **Check-ups.**
  - **Full** (`/checkup/full`, about 12 min, every 4 weeks): an AI-led conversation, a hearing test and repeat-after-me.
  - **Weekly** (`/checkup/weekly`, 3 min, optional): rotating equivalent passages, fresh words for your focus sounds, and one free-speech question.
- **Free speech** is scored by Azure without a script: pace, pauses, clear words, fluency, rhythm (vowel-length nPVI) and melody range. Noisy recordings are left out of planning.
- **Stages**: New → Learning → Improving → Stable → In real speech → Mastered, tracked separately for single words, sentences and free speech.
- **Weekly rules** (`src/lib/rules.ts`):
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

- **Language packs** for Hindi/Urdu and Spanish speakers: "why this is hard for you" notes and targeted drills (`src/lib/packs.ts`).
- **Spaced review**: fixed sounds are re-checked after 3, 7, 14 and 30 days.
- **New formats**: tongue twisters, odd-one-out, spot-the-mistake and contrast chains.
- **Stories** (`/story`): one chapter a day, written for your field and focus sound.
- **Role-play** (`/roleplay`): a 5-turn spoken conversation with an AI character in a real-life scenario.
- **Company dashboard** (`/team`, needs Clerk Organizations enabled): admins see a progress summary for members who choose to share it.
- **Pools**: `npm run pools:build` pre-fills shared practice sentences for every field (Batches API, with a live fallback).

**Curriculum** (`src/lib/curriculum.ts`):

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
  pauses, strong endings (statements fall) and vocal variety. Scoring rules: `src/lib/speaking.ts`.
- **How an answer is measured:** Azure gives timing, pace and pitch; Whisper (`/api/speaking`) writes a
  word-for-word transcript so "um" and "uh" count (Azure drops them); Claude labels structure (point
  first yes/partly/no, concise 1–5) and writes a tighter version of the learner's own answer. Fixed
  rules turn the labels into scores. Neither the recording nor the transcript is stored.
- **10 levels in 3 phases** (`src/lib/confident.ts`), with new exercise types: answer a question
  against a countdown, read a script with authority, and reframe a weak sentence. Same graduation rules.
- **Speaking check** (`/speaking-check`, 4 min): sets the starting point; areas at 85+ can be tested
  out; optional weekly repeat with reminders.
- **Leadership role-plays:** investor pitch, tough investor question, board update, saying no to a
  client, bad news to the team, defending your price, all-hands, asking for a raise — ordered by role.
- **It adapts like the accent course:** when an area stalls for 2 weeks (measured by speaking
  checks), the teaching method changes — answer templates, 15-second answers, silent-pause drills
  (⏸ marks, checked against word timings), slow-down drills, copying a model, weak-to-strong
  drills, then a new explanation — with a 3-minute booster. Methods per area: `CONFIDENT_METHODS`
  in `src/lib/confident.ts`; drills: `drill` items in `src/lib/bank.ts`.
- Daily Review and the Progress page cover both courses. The weekly report and company
  dashboard include these areas.

### Graduation: only when you're improving

Rules live in `src/lib/mastery.ts` (`MASTERY`). A level's graduation exam unlocks only when **all** of these hold:

1. At least **3 practice sessions**
2. Sessions on at least **2 different days**, so it has to be daily practice and can't be crammed
3. The **recent average** (sessions after the first) meets the level's bar (70–80%)
4. That average **beats your first-session baseline by 8+ points** (capped at 90%; if you started above 90%, you just have to hold your level)

To graduate, you then pass the exam with the bar + 5%. If you fail the exam, you have to complete another practice session before you can retake it.

### Daily loop

You get streaks, a daily XP goal, daily quests, an activity heatmap, skill trend bars, badges, and a **daily review** of graduated levels that gives your weakest skills more practice.

## Project layout

```
src/lib/curriculum.ts     levels, phases, exercises (edit content here)
src/lib/scoring.ts        transcript normalisation + alignment scoring
src/lib/pitch.ts          autocorrelation pitch detector + rise/fall analysis
src/lib/mastery.ts        graduation rules, plan-order unlocking, test-out
src/lib/targets.ts        sound areas, per-attempt observations, estimates, focus areas
src/lib/plan.ts           check-up → speech profile → personal plan
src/lib/bank.ts           check-up and quick-check material, first languages, goals
src/lib/checkups.ts       quick, full and weekly check-ups
src/lib/rules.ts          stages, trends, the weekly rules, teaching methods
src/lib/report.ts         weekly report and Learn-page next steps
src/lib/wordbank.ts       verified word bank (src/lib/word-bank.json)
src/server/phonetics.ts   CMU dictionary: sounds, minimal pairs, stress, melody checks (server only)
src/server/content.ts     field sentences (Claude + dictionary check)
src/server/interviewer.ts the full check-up's AI interviewer
src/server/followups.ts   after-save jobs: sentences, stories, new tips, check-up summaries
src/lib/packs.ts          native-language packs (Hindi/Urdu, Spanish)
src/lib/roleplay.ts       role-play scenarios; src/server/roleplay.ts writes the character's lines
src/lib/team.ts           company dashboard summary; src/server/team.ts reads Clerk + the database
src/lib/session.ts        lesson building: focus carry-forward, quick checks, freshness, check-up
src/lib/progress.ts       XP, streak and graduation rules (run on the server)
src/lib/store.ts          the learner's progress in the browser, loaded from / saved via the API
src/server/db/            Drizzle schema and Neon connection
src/server/progress-repo.ts  reads and atomic writes of learner progress
src/proxy.ts              Clerk on every request; signed-out visitors are sent to sign-in
src/lib/assessment.ts     Azure result → scores, word marks, "/θ/ sounded like /s/" feedback
src/lib/azure-speech.ts   Azure session in the browser (token, push stream, prosody)
src/lib/tts.ts            model voice: static clips → /api/tts → browser voice
src/hooks/useSpeechCapture.ts   mic capture: Azure or browser recognition + pitch + recording
src/server/               API keys, OpenAI voice, Claude coach, rate limiting (server only)
src/app/api/              features, tts, speech/token, coach routes
scripts/generate-audio.ts `npm run audio:generate`
scripts/build-word-bank.ts `npm run wordbank:build`
src/components/session/   the lesson player and exercise cards
src/components/checkup/   the check-up flow and results
src/components/plan/      profile and plan widgets (focus areas, area table, course order)
scripts/logic-check.ts    `npm test`
```

## Notes and limits

- The graduation targets (70–80%) were tuned for browser scoring. Azure's scoring is stricter and more detailed, so re-check them against real learner data once Azure is on.
- **Privacy.** With Azure on, recordings are sent to Microsoft to be scored. In Clear & Confident answers they are also sent to OpenAI (Whisper) to be transcribed word for word, and the transcript text goes to Anthropic to label structure; none of it is stored by the app. The coach (Anthropic) only receives text and scores. In fallback mode, Chrome sends speech to Google's recognition service. Tell your users this in your privacy policy.
