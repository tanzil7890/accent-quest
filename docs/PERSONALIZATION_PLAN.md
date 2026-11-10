# Accent Quest — Personalized learning plan

Status: **Phases 1, 2 and 3 built** (see the "as built" notes below).
This turns the fixed 12-level course into a plan tailored to each learner: a diagnostic check-up at
the start, then a loop that keeps measuring and adjusting.

---

## 1. Principles

1. **Diagnose first, then teach.** Every learner's accent is different; the plan follows the data.
2. **Code measures, AI explains.** Deterministic code computes scores, priorities and plan changes
   (consistent and fair). Claude writes explanations and generates practice content.
3. **Measure on new material.** Progress checks use words and sentences the learner hasn't
   practised, so scores show real skill, not memorised lines.
4. **Fixed in drills ≠ fixed.** A sound is only "fixed" when it's right in free speech and stays
   right over time.
5. **Never boring.** Weak sounds come back again and again, but always in new words, new sentences,
   new formats and the current level's theme.
6. **Don't overwhelm.** At most 3 sounds in active focus; weak sounds take at most ~30% of a lesson.
7. **Be transparent.** Every plan change comes with a one-line "why".

---

## 2. Onboarding: two stages

| Stage | When | Length | Purpose |
|---|---|---|---|
| **Quick check** | Onboarding (required) | 5–7 min | First personal plan; start lessons the same day |
| **Full check-up** | Day 2–3, then every 3–4 weeks | 12–15 min, pause/resume | Deep profile; repeated to prove progress |
| **Real-life role-play** | Optional, anytime | 5–10 min | AI conversation in the learner's real situation |

### Full check-up contents

| Part | Learner does | We learn |
|---|---|---|
| About you (taps) | Native language + region, where English is used, goal, job, what people ask them to repeat, minutes/day | Which sounds to probe hardest, content themes, priority weighting |
| Warm-up talk (2–3 min) | Answer 3 spoken questions from an AI interviewer | Natural speech: fluency, rate, pauses, fillers, rhythm, melody, how understandable they are (Azure *unscripted* assessment) |
| Read a passage (1–2 min) | Read our own phonetically balanced paragraph | A score for every sound + what was said instead (Azure scripted assessment) |
| Targeted probes (3–4 min, adaptive) | Minimal-pair words for weak / likely-weak sounds, in several positions | Consistent error vs slip; stops when clean, digs deeper when not |
| Hearing test (1–2 min) | "Which word did you hear?" for the same pairs | Can they *hear* the difference? Decides the teaching method |
| Stress & melody (2 min) | Word stress pairs; questions vs statements | Stress, intonation direction, pitch range |
| Repeat after me (1 min) | Shadow model sentences | Imitation ability → plan pacing |

**Hear vs say** decides the method for each contrast:

| | Can say it | Can't say it |
|---|---|---|
| **Can hear it** | Strong → test out | Mouth/tongue training |
| **Can't hear it** | Reinforce | **Ear training first**, then speaking |

---

## 3. Speech profile

- **Per-sound accuracy** for every sound in the learner's speech, with a substitution record (what
  each sound turned into, e.g. V → W 7/8).
- **Rhythm**: vowel reduction in small words, from Azure's per-sound durations (stress-timed vs
  syllable-timed rhythm).
- **Fluency**: speaking rate, pause frequency/length, fillers.
- **Melody**: pitch range, question/statement direction, monotone flags.
- **Clarity**: share of free-speech words a recogniser gets right (proxy for "would an American
  listener understand?").

**Priority** = how often × how much it hurts understanding (functional load: e.g. *ship/sheep* and
L/R change meaning; TH is noticeable but rarely blocks understanding) × goal relevance × learnability.

Native language is a **starting guess** for what to probe (e.g. Hindi/Urdu: V/W, TH as T/D,
syllable timing; Spanish: short/long vowels, B/V; Mandarin: dropped final consonants, L/R;
Japanese: R/L, extra vowels). Measured data always wins.

---

## 4. The personal plan

The 12 levels become a **skill library**; each learner gets their own ordered plan.

- **Reorder**: priority skills first.
- **Test out**: score 90+ on a skill → pass with one mastery exam (improvement-based graduation
  still applies to every skill they actually need).
- **Ear first** for contrasts they can't hear.
- **Personal modules**: drills in their field and goal (interview answers, meeting phrases).

---

## 5. NEW — The continuous improvement loop

### 5.1 Measurement: four layers, all cheap

| Layer | When | Length | What it measures |
|---|---|---|---|
| **Every attempt** | Already happens | 0 extra | Azure scores every sound in every spoken exercise → continuous signal (counts less: material may be familiar) |
| **Lesson pulse** | End of each lesson | ~30 sec, 1–2 items | Focus sounds in **new** words/sentences → transfer check |
| **Weekly check-up** | Once a week ("boss round") | 2–3 min | Same format every week, rotating equivalent versions: a ~40-word passage + 4 probe words per focus sound + 1 free-speech question → comparable week-over-week trend |
| **Full check-up** | Every 3–4 weeks | 12–15 min | Complete profile → full re-plan; Day 1 vs today comparison |

Equivalent versions (A/B/C/D…) of the weekly passage are matched for difficulty and sound
coverage, so a score change means the learner changed, not the test.

Quality gate: recordings with heavy noise or low recogniser confidence are flagged and **not used
for plan decisions** (a bad mic day must not reshuffle the plan).

### 5.2 Mastery model per sound

For each learner × sound (or contrast) × context, keep: **estimate** (0–100), **observations**,
**trend** (points/week), **last seen**, **next review date**, **current method**, **stage**.

**Contexts**: word → phrase → sentence → reading → free speech. Free speech counts most.

**Stages**

| Stage | Means | Moves on when |
|---|---|---|
| New | Just identified as a priority | First practice |
| Learning | Practising with support | Trend positive over ~5 sessions |
| Improving | Getting better in drills | ≥ 80 in **new** sentences, 2 weekly checks in a row |
| Stable | Right in practice | ≥ 75 in free speech in 2 checks |
| Transferred | Right in real speech | Holds through spaced reviews (7 → 14 → 30 days) |
| Mastered | Fixed | — (spot-checked monthly) |

**Updating the estimate (v1)**: weighted moving average,
`estimate += α × (score − estimate)`, with α = 0.30 for check-up items (new material) and 0.15
for practice items. Upgrade later to an item-difficulty-aware model (Elo/Bayesian) once data exists.

### 5.3 Decision rules (weekly, plus after each lesson pulse)

| Situation | Rule | Action |
|---|---|---|
| **Improving** | Trend ≥ +2 points/week | Keep the dose |
| **Plateau** | Below target, trend < +2/week for 2 weeks, ≥ 15 observations | **Change the method**, not just more of the same: switch to ear training if hearing is weak, step down the context ladder, new mouth tip, slow-motion + shadowing, recording comparison. Add a 3–5 min **booster** before the next lesson. Claude writes a new explanation angle |
| **Regressing** | ≥ 8 points below best weekly score | Increase dose; bring back the original level's material |
| **Strong** | Target met in 2 weekly checks on new words | Drop to spaced maintenance (3 → 7 → 14 → 30 days) |
| **Stuck long** | Plateau ≥ 4 weeks after 2 method changes | Flag in the report; suggest the full check-up or a human coach; keep it in light maintenance so it doesn't dominate |

Learner sees every change with its reason, e.g.
*"V and W hasn't improved in 2 weeks, so your next lessons start with a 2-minute listening warm-up."*

### 5.4 Weaving weak sounds into future levels

Weak sounds **don't block** new levels (that would frustrate); they **travel with** the learner.

**Lesson composition** (8 items):

| Share | Content |
|---|---|
| ~60–70% (5–6) | The current level's own new skill |
| ~20–30% (1–2 per weak sound, max 3) | **Carry-forward** items for active weak sounds |
| ~10% (1) | Spaced review of a sound in maintenance |

**Carry-forward items are written in the current level's theme**, so practice stacks instead of
repeating. Examples for a learner still weak at V/W:

- In *Rhythm & Reductions*: "I'm gonna **v**isit the **v**illage on **W**ednesday."
- In *Melody*: "**W**ould you like to **v**ote today?" (rising)
- In *Real Conversations*: "**W**e can **v**erify the in**v**oice this **w**eek."

**Plan rearranging**

- Pull a level forward when it targets a weak sound.
- Insert short boosters between levels on a plateau.
- Phase graduation shows a "still working on" list, so weak sounds stay visible without blocking.

### 5.5 Variety engine (so it never feels repetitive)

Five dimensions of variety for the same sound:

1. **New words**: a word bank per sound × position (start / middle / end / clusters) from an
   open pronunciation dictionary (CMUdict), common words first. There's almost always an unseen word.
2. **New sentences**: generated by Claude in the learner's field and interests and the current
   level's skill. Every item is verified: the dictionary confirms the target sounds are present,
   and audio passes the speech-to-text check. Shared pools per field (e.g. all software
   engineers) keep cost low; batch generation runs at reduced cost.
3. **New formats**:
   - minimal-pair listening
   - odd one out
   - contrast chains (ship–sheep–ship)
   - tongue twisters (graded)
   - shadowing
   - "spot the mistake"
   - speed round
   - fill-the-gap spoken
   - dialogue with characters
   - a story that continues across the week
   - free answers to questions designed to pull the sound out naturally
     ("What do you **th**ink about **Th**ursday's mee**t**ing?")
4. **Context ladder**: word → phrase → sentence → paragraph → free speech, matching the stage.
5. **Different voices and speeds** for listening (helps the ear generalise).

**Novelty rules**

- No sentence repeats within 14 days.
- No word repeats within 5 days.
- Exception — a missed **trouble word**:
  - comes back once within 2 lessons, in a *different* sentence;
  - then joins spaced review.

### 5.6 Weekly progress report

- Per focus sound: this week vs last week, trend arrow, stage, what changes next week.
- Celebrate first: sounds that moved stage, streaks of clean attempts, sound badges.
- Optional (with consent): replay Day 1 vs this week.

---

## 6. Data model (new tables)

| Table | Holds |
|---|---|
| `assessments` | Each check-up: kind (`pulse` / `weekly` / `full`), form version, status, times, summary scores |
| `assessment_items` | Each task: prompt, transcript, scores, raw Azure result (no audio) |
| `speech_profiles` | Profile versions: native language, goals, metrics, priorities, summary |
| `sound_mastery` | Per learner × sound × context: estimate, observations, trend, stage, method, last seen, next review |
| `phoneme_scores` | Every tracked sound's score per attempt — **successes too**, not just misses (today's `sound_issues` only records misses, which can't show improvement) |
| `learning_plans` | Plan versions: ordered modules, active focus sounds, doses |
| `plan_events` | Every adjustment (reorder, booster, method switch, dose change) + reason; audit trail and "why did my plan change" |
| `content_items` | Shared pool: text, kind, target sounds, skills, field, difficulty, context level, audio, verified flag, source (curated / generated) |
| `exposures` | Which items/words each learner has seen and when (novelty rules) |

Optional with consent: check-up recordings for before/after playback (object storage).

---

## 7. Cost per learner (rough)

| Item | Cost |
|---|---|
| Full check-up (~12 min Azure + a few Claude calls) | ~$0.30–0.50 |
| Weekly check-up (~3 min Azure) | ~$0.07 |
| Lesson pulses | Covered by normal lesson scoring |
| Generated content | Mostly shared pools per field: cents per learner |

Check current Azure/Anthropic/OpenAI pricing before launch.

---

## 8. Build order

| Phase | Scope |
|---|---|
| **1** | <ul><li>Quick check at onboarding</li><li>Profile page</li><li>Personalized order + test-out</li><li>**`phoneme_scores` + `sound_mastery` updated on every attempt**</li><li>**Lesson pulse**</li><li>**Carry-forward items from existing content with novelty rules**</li></ul> |
| **2** | <ul><li>Full check-up with AI interview + hearing test + rhythm metrics</li><li>**Weekly check-up with equivalent versions**</li><li>**Weekly report**</li><li>**Plateau/regression rules + method switching + boosters**</li><li>**Word bank (CMUdict)**</li><li>**Generated themed sentences with verification**</li></ul> |
| **3** | <ul><li>**Spaced maintenance**</li><li>**Story mode + more formats**</li><li>Shared field pools</li><li>Live role-play</li><li>Optional before/after recordings</li><li>Native-language packs</li><li>Company dashboard</li></ul> |

### Phase 1 as built

Decisions taken: short check-up first (the full check-up comes in Phase 2); the AI interviewer is
Phase 2 and will be turn-by-turn; no recordings stored; first-language starting guesses cover 31
languages, and South Asian languages, Spanish/Portuguese, Chinese and Arabic are the main ones to
check with real learners first; the weekly check-up (Phase 2) will be optional with reminders.

Built:
- **Check-up** at the end of onboarding (skippable, retake any time): 3 story sentences, 6 test
  words, 2–3 stress items, 2 melody items, plus up to 2 adaptive extra words. One try per item, no
  model voice.
- **Sound areas** = 8 measurable areas, one per level: long/short vowels, open vowels, R, TH,
  endings, V/W/B, word stress, melody. Flap T, reductions and linking aren't tracked: a scripted
  score can't tell a flap from a clear T.
- **`phoneme_scores`** (every scored sound, good ones too) and **`sound_mastery`** (moving average
  per area). Check items use rate 0.30 and practice 0.15. A check-up sets each estimate to what it
  measured. Updates are race-safe in SQL (new = A·old + C).
- **Plan**: within-phase reordering by need × impact × goal; test-out at 90+ with enough evidence
  (one exam attempt, never blocks); top 3 areas under 80 become focus areas; a reason per level.
- **Lessons**: 6 level items + 1 item per focus area (max 2, from that area's level) + 1 closing
  quick check from the bank. The level score counts only its own items. Freshness: never-seen
  first, words not within 5 days, sentences not within 14.
- **My plan page**, Learn-page prompt, level badges, test-out offers, "Your sounds" after lessons,
  first language/goal/field in Settings.

Simplified vs. the full design (to do in Phase 2):
- Mastery is one estimate per area, not per context (word/sentence/free speech).
- Stages shown are Needs work / Getting there / Strong, not the full six-stage ladder.
- No hearing test yet, so there's no "ear first" ordering.
- A missed word doesn't come back in a different sentence yet; that needs the word bank.

### Phase 2 as built

- **Three check-ups.** Quick (onboarding, ~6 min). Full (~12 min, offered from day 2, then every
  4 weeks; rebuilds the plan): AI-led conversation (3 questions, turn by turn; Claude gets text
  only, never audio, not stored), the story, test words, a **hearing test** (2 minimal pairs per
  sound area), stress, melody and **repeat-after-me**. Weekly (~3 min, optional with reminders):
  one of **four equivalent passages** in rotation, 2 fresh word-bank words per focus area, 1 stress
  and 1 melody item, 1 question.
- **Free speech** is scored by Azure without a script (continuous recognition). It measures pace
  (wpm), pauses per minute, clear-word share, fluency, prosody, **rhythm** and **pitch range**.
- **Rhythm** is the vocalic nPVI from Azure's per-vowel durations. Native TTS measured 57; the
  score maps 35 → 40 and 55+ → 100. Rhythm is now a tracked area, so the Reductions level is
  measured.
- **Quality gate**: recordings with SNR < 10 dB or confidence < 0.35 are shown but never used to
  measure or plan. Check-up results say how many were left out.
- **Per-context mastery**: overall plus word / sentence / free-speech estimates (all race-safe in
  SQL).
- **Six stages**: New → Learning → Improving → Stable (80+ on two check-ups) → In real speech (75+
  free) → Mastered (30 days).
- **Weekly rules** (`src/lib/rules.ts`) act once per new check-up:
  - plateau → switch method + booster
  - regression → double dose + booster
  - recovered → normal dose
  - stuck after 2 changes → flagged
  - 80+ → leaves focus
  - a full check-up's weak hearing → "listening first"
  Every change is logged with its reason (`plan_events`).
- **Methods change the lessons**:
  - listening first → listening drills
  - slow-motion copying → model auto-plays at 0.6×, then copy
  - back to single words → word drills
  - new angle → alternative tip, personalised by Claude from recent mistakes
- **Boosters** (`/booster/[area]`): 6 items around the current method.
- **Word bank** (`src/lib/word-bank.json`, `npm run wordbank:build`): Claude suggests, CMUdict
  verifies the sound position, minimal pairs, stress and melody pattern. It holds 170 sound words
  (~110 with verified minimal pairs, which double as listening drills), 24 stress words and 24
  melody sentences, none of them lesson words.
- **Field sentences** (`content_items`): Claude writes sentences for the learner's field, CMUdict
  checks every word and that the target sounds appear 3+ times. They're shared per field, topped
  up after saves when fewer than 4 are unseen.
- **Missed words come back** once, in a different exercise, 6 hours to 10 days later.
- **Weekly report** (`/report`): wins first, check-up vs. the previous one, stages and trends,
  plan changes with reasons, next week. The Learn page shows next steps (booster, due check-up,
  report).
- **After-save jobs** (Next.js `after()`): field sentences, new-angle tips, full check-up summary.
  All optional: the app works without Claude.

Not in Phase 2 (moved to Phase 3): spaced maintenance of mastered areas, story mode and extra
formats, pulling a whole level forward in the order, phase-graduation "still working on" lists.

### Phase 3 as built

Decisions taken:
- Short check first, then the full check-up.
- The AI interviewer takes turns.
- **No before/after voice recordings** (none are stored).
- Native-language packs for **Hindi/Urdu and Spanish** first.
- The weekly check-up is **optional, with strong reminders**: the Learn page, after every lesson, and a dot on My plan.

Built:
- **Native-language packs** (`src/lib/packs.ts`). For each sound area there's a "why this is hard coming
  from your language" note that compares English with sounds the learner already knows (Hindi व for
  V/W, Spanish's one "i", B = V in Spanish), plus drills for typical mix-ups. Every drill is verified
  by CMUdict in the tests. Pack drills are preferred in lessons, and the notes appear on focus
  cards, focus items and the plan page.
- **Spaced review** (`scheduleReviews` in `src/lib/rules.ts`). Areas at Stable or above get a check
  after 3, 7, 14 and 30 days:
  - 80+ → longer gap;
  - under 70 → back to 3 days;
  - dropping below Stable → back to the focus list.

  One review item goes in a lesson when due, up to two in daily review.
- **More formats**:
  - graded tongue twisters (easy/medium/hard per area);
  - odd-one-out listening;
  - spot-the-mistake (hear a sentence with one wrong sound, tap the word);
  - contrast chains ("ship, sheep, ship, sheep") from every verified minimal pair.

  Teaching methods use them: listening first → odd-one-out and spot-the-mistake; back to single
  words → chains.
- **Story mode** (`/story`). Claude writes a 5-chapter story set in the learner's field and packed
  with their top focus sound; every sentence is dictionary-checked. One chapter a day. Stories are
  shared per field and sound.
- **Live role-play** (`/roleplay`). Eight real-life scenarios (client call, job interview, hotel
  check-in, …), ordered by the learner's goal. Five turns: the opening line is fixed, then Claude
  replies in character to what was said (text only, never stored), with written fallbacks. Answers
  are scored as free speech; the wrap-up shows pace, pauses, clarity, rhythm and melody.
- **Shared field pools** (`npm run pools:build`). They're pre-filled for every field × area with the
  Message Batches API. This account's organization can't use batches (HIPAA-configured), so the
  script falls back to live calls: 829 of 840 sentences passed verification.
- **Levels move up**: when a stalled area's level is still locked, it moves to right after the
  current level (a new plan version, with the reason shown).
- **"Still working on"** on finished phases.
- **Company dashboard** (`/team`, Clerk Organizations):
  - Admins see members, who's active, average check-up improvement, the team's weakest areas, and a
    per-member summary.
  - Only for learners who choose to share (asked once; changeable in Settings). Never recordings or
    what anyone said.
  - Needs Organizations switched on in the Clerk dashboard.

---

## 9. Example: one learner over 4 weeks

Priya, Hindi speaker, software engineer, goal: client calls.

**Day 1 (quick check)**
- Focus sounds: V/W (can't hear it yet), TH (can hear, can't say), rhythm.
- Tested out of Levels 1 and 3.

**Week 1**
- Lessons start with V/W ear training, plus TH mouth drills in engineering sentences.
- Lesson pulses: TH 52 → 61.

**Weekly check 1**
- TH improving.
- V/W flat at 45 (still mixing them up when listening).
- → Keep the ear-first approach.

**Week 2**
- Starts the Flap T level.
- Each lesson carries 2 V/W + 1 TH items written as flap-T sentences.

**Weekly check 2**
- TH 71 (Improving).
- V/W 46: plateau, so the method switches:
  - slow-motion lip video tip;
  - shadowing;
  - a 3-minute booster added before the next lesson.

**Week 3**
- V/W 58 after the method switch.
- TH moves to 2-day spaced review.
- Rhythm level pulled forward because her goal is calls.

**Week 4: full check-up and re-plan**
- Clarity 74 → 81.
- TH Stable in sentences, not yet in free speech.
- V/W Improving.
- New focus added: question melody.

---

## 10. Open decisions

1. Quick check + later full check-up (recommended), or one long interview?
2. AI interviewer: turn-by-turn (recommended to start) or live voice conversation?
3. Offer before/after recordings with consent?
4. First native-language groups to tune for?
5. Weekly check-up: required to unlock the next week's plan, or optional with reminders (recommended: optional, but it's what powers plan changes, so nudge strongly)?

---

## 11. Phase 4 — the Clear & Confident track

A second track, separate from accent: speaking **clearly, concisely and with authority**, like a
founder pitching investors or a manager running a meeting. Open to anyone; founder and leader
situations come first when "About you" says founder or manager.

### Decisions (from the user)
- Name: **Clear & Confident**.
- Learners pick Accent, Clear & Confident, or Both (with one as the main focus) in onboarding, and
  can switch in Settings. Switching never deletes progress.
- Open to anyone; role decides which scenarios come first.

### What we measure (seven areas)

| Area | Good looks like | Measured by |
|---|---|---|
| Point first | The answer is in the first sentence | Claude labels the transcript (yes / partly / no) |
| Concise | No padding or repeats; inside the time limit | Claude labels (1–5) + timer |
| Confident words | No "I think maybe", "kind of", "just", "sorry" | Word list over the verbatim transcript |
| Filler words | Few "um", "uh", "like", "you know" | Word list over a verbatim transcript (Whisper) |
| Pace & pauses | 130–165 words/min, pauses between ideas | Azure word timings |
| Strong endings | Statements end with the voice going down | Pitch at the end of each phrase |
| Vocal variety | Not monotone | Pitch range (semitones) + Azure prosody |

Why Whisper: Azure's recogniser silently drops "um" and "uh" (tested: 0 of 4 kept, and the
fillers were absorbed into neighbouring words). Whisper with a disfluent prompt kept 4 of 4 with
no false positives. The recording goes to OpenAI only to be transcribed and is not stored by us;
Azure still scores pace, pauses and melody. If transcription fails we fall back to Azure's text
(hesitation sounds are then not counted, and the learner is told).

Claude labels, fixed rules score: Claude returns labels (point first yes/partly/no, concise 1–5),
a tighter rewrite of the learner's own answer and one tip. The numbers come from fixed mappings,
so the same answer always scores the same way given the same labels.

### Exercises
- **Answer** — a question with a visible countdown (15–60 s). All seven areas.
- **Deliver** — read a short script with authority. Pace, fillers, endings, variety.
- **Reframe** — a weak, hedgy sentence; say the strong version. Confident words, fillers, ending.
- Existing **melody** (falling statements) and **choice** (spot the stronger line) items.

### Levels (10, in 3 phases)
1. Say it clearly: Point First · Cut the Clutter · Confident Words · Lose the Ums
2. Sound like you mean it: Pace & Pause · Strong Endings · Vocal Variety
3. Leadership moments: Pitch It · Tough Questions · Lead the Room

Same graduation rules as the accent course (3 sessions, 2 days, accuracy, improvement, exam).

### Speaking check
4 minutes: two questions, one script, one reframe. The first one sets the starting point for each
area; levels whose area is already 85+ can be tested out. Repeat weekly (optional, reminded).

### Role-plays
Investor pitch, investor's tough question, board update, saying no to a client, bad news to the
team, price negotiation, all-hands. Scored as Clear & Confident answers, not pronunciation.

### Reused from Phases 1–3
Sound-area estimates, stages, check history and trends, the session player, role-play engine,
weekly report and company dashboard. Accent-only parts (focus rules, boosters, field sentences,
native-language packs) stay accent-only.

### Phase 4 as built
- `src/lib/speaking.ts` — filler/hedge detection, per-area scores, item score (own area counts double),
  meaning check for reframes (against the weak and the strong version).
- `src/lib/confident.ts` — tracks, roles, the seven areas, 3 phases × 10 levels (91 exercises).
- `src/server/speaking.ts` + `/api/speaking` — Whisper verbatim transcript and Claude labels, in
  parallel (~3 s). Either can fail; the browser then scores with Azure's transcript / without labels.
  (Since step 3 this all runs inside the backend's speech stream — see §12.)
- Speaking check = check-up kind `speaking` (bank use `speaking`, 12 items, 4 per check). Accent
  check-up timing, plans and reports ignore it (`accentChecks`).
- Lessons: 6 items (exam 7), plus one item for the weakest other Clear & Confident area (< 75) or a
  due spaced review. Accent material never mixes in, and vice versa.
- DB: `users.tracks`, `users.main_track`, `users.role` (migration 0004).
- Verified: 263 logic checks; real audio through Azure + Whisper + Claude (confident answer 98,
  hesitant 48 with all 6 fillers caught); DB round trip with a temp user (deleted); 963 voice clips,
  0 unverified (numbers like "20%" now compare as "twenty percent").

### Phase 4b as built — Clear & Confident adapts, Progress and Review cover both courses
- **Weekly rules for speaking areas** (`applyRules`): the same plateau / regression / strong /
  stuck rules as the accent course, judged on speaking checks only. Method order per area
  (`CONFIDENT_METHODS`):

  | Area | Methods after "regular practice" |
  |---|---|
  | Point first | answer template → 15-second answers → new explanation |
  | Concise | 15-second answers → template → new explanation |
  | Confident words | weak-to-strong drills → copy a model → new explanation |
  | Filler words | silent-pause drill → slow-down drill → new explanation |
  | Pace & pauses | slow-down drill → silent-pause drill → new explanation |
  | Strong endings | copy a model → silent-pause drill → new explanation |
  | Vocal variety | copy a model → new explanation |

  A method change comes with a 3-minute booster (5 items). A drop of 8+ doubles practice.
  Flagged after two changes. The course order never moves. New explanations: two written
  per area, then Claude writes a personal one.
- **Drills** (bank use `drill`, 42 items): pause-mark scripts (" / ", shown as ⏸ and checked
  against word timings — pausing at the marks is half the pace score), slow-down scripts,
  reframes, short answers.
- **Lessons** carry up to 2 items for weak areas in their current method (or a due spaced
  review); a level whose own area is a focus shows its items in that method too.
- **Daily Review** draws from graduated levels of every course the learner takes (max 2
  spoken answers per review). Fixed a Phase 2 bug: a due spaced-review check (word-bank or
  practice-bank item) made the review fail to save.
- **Progress page**: levels graduated across courses, a card and an improvement line per
  course, skills grouped by course, badges for both courses' phases.
- Verified: 306 logic checks; DB round trip (focus states, drill lesson, booster, mixed
  review, due spaced review); 1,005 voice clips, 0 unverified.

---

## 12. Architecture: one backend, many clients (monorepo, as built)

Decisions (user): native **Swift** iPhone app later; backend on **Node.js** (Hono); hosted on
**Railway** later, local dev for now.

- `packages/core` — shared TypeScript (curriculum, scoring, rules, types, API contract).
- `apps/api` — the backend: all 12 former Next.js API routes under `/v1`, Clerk Bearer tokens,
  CORS for the website's origins, `GET /v1/openapi.json` generated from the contract.
- `apps/web` — the website, now a pure client of the API (`src/lib/api.ts`).
- Verified: typecheck (3 packages), 306 logic checks, `npm run smoke` (every route against the
  real database, Claude, OpenAI and Azure with a temporary learner), production builds of both,
  website → API from a real browser (CORS), signed-out redirect.

### Step 3 as built: speech scoring on the backend

- `GET /v1/speech/stream` (WebSocket, one per attempt; protocol in `docs/SPEECH_STREAM.md`):
  `start` (session token + task) → 16 kHz 16-bit mono PCM while the learner speaks → `stop`;
  the server answers `ready`, `interim`, `processing`, then one `result` or `error`, and closes.
- `apps/api/src/speech/` — `session.ts` (sign-in on the first message, audio held while it's
  checked, limits: 15 s scripted / 90 s free, 3 open attempts per learner, rate limits),
  `azure.ts` (Azure pronunciation assessment in Node; same settings as the old browser session),
  `wav.ts` (the recording for Whisper). Pitch is measured on the server from the same audio
  (`createPitchTracker`, 43 ms frames), so it lines up with Azure's word timings.
- `packages/core/src/speech-task.ts` — the task for an exercise, and attempt → score (accent:
  `assessWord/Phrase/Intonation/Talk`; Clear & Confident: measures + Whisper + Claude →
  `scoreSpeaking`). Every client gets identical scores.
- Website: `src/lib/speech-stream.ts` replaces the in-browser Azure SDK (removed, with
  `/v1/speech/token` and `/v1/speaking`). Browser recognition stays as the fallback for words
  and sentences when the server has no Azure key.
- Gotcha: Node 22+ has a global WebSocket that the Azure SDK prefers but which can't send the
  key header (Azure closes with 1006). `azure.ts` sets the SDK's `forceNpmWebSocket`; the SDK
  version is pinned exactly because that switch is internal.
- Fixed on the way: the Clear & Confident Stop button was disabled while recording; a pace
  message called a normal speed "slow" when the real problem was missed pause marks.
- Verified: 334 logic checks (session behaviour with a fake scorer incl. a scoring failure, 16 kHz pitch, WAV, every
  spoken item makes a valid task); `npm run smoke` streams voice-model speech over a real
  WebSocket to real Azure, Whisper and Claude (sentence 95 and ended by itself; result 0.8 s
  after Stop for 11 s of free speech; fillers kept; refusals); the website's own stream client
  against a real local API; the production bundle; a WebSocket from the website's page in a browser.

### Step 4 as built: a Swift-ready API

- **Lessons on the server** — `POST /v1/lessons` (`core/lessons.ts`): any lesson (practice, exam,
  review, booster, story, role-play, check-up incl. the speaking check) from the same builders the
  website uses, each item with its speech task, try rules (`attempts`), model-voice rules and
  label; `record` says what to POST to /sessions. Locked lessons answer 409 with a reason (and the
  checklist for a locked exam). `POST /v1/lessons/adapt` continues an adaptive check-up.
  Clear & Confident role-play lines are scored as answers (40 s), as on the website.
- **Screens on the server** — `core/views.ts`: `GET /v1/home` (courses, level path, daily quests
  and next step, streak, suggestions with typed `action`s), `/levels/{id}`, `/progress`, `/plan`,
  `/report/weekly`, `/roleplays`; public `GET /v1/options` (onboarding choices) and `/v1/audio`
  (text → pre-made clip URL; the manifest moved to core). The website's daily quests, skill
  stats, improvement, activity grid and badges now come from these same functions.
- **Full OpenAPI** — responses generated from TypeScript types (`core/api-types.ts`,
  ts-json-schema-generator), requests from the zod schemas, tagged unions → `oneOf` +
  `discriminator`, readable `operationId`s; `npm run schemas` → `src/generated/api-schemas.json`.
  Tests check real responses against it strictly (no missing or undocumented fields).
- **Swift package** — `apps/ios/AccentQuestAPI`: swift-openapi-generator 1.14.2 builds the client;
  `AccentQuestAPI.client(baseURL:token:)` signs requests with the Clerk token and time zone.
  Its tests decode 21 real responses (built by the server code for a sample learner).
- Gotcha: swift-openapi-generator skips `anyOf: [X, {type: null}]`, which silently dropped ~37
  fields (even `AppState.profile`). The published description rewrites nullables (plain values
  → `type: [X, "null"]`; references → optional, "May be null."); a test guards against regressions.
- Fixed on the way: a pre-existing flaky booster test (counted only "listen" among ear-training items).
- Verified: 352 logic checks; `npm run smoke` 44 checks against the real database and AI
  services, every response validated against the description; `swift test` 5 tests (all fixtures
  decode); typecheck, lint, both production builds.

### The iPhone app

- `apps/ios/AccentQuest.xcodeproj` (synchronized folder, no project generator), SwiftUI, iOS 17+,
  Swift 5 mode. Packages: Clerk iOS 1.6.1 (ClerkKit + ClerkKitUI `AuthView`), the local
  AccentQuestAPI client.
- Screens: sign-in, onboarding (choices from `/v1/options`), Learn (`/v1/home`: quests, next step,
  suggestions, level path), level (`/v1/levels/{id}`), the lesson player (every exercise kind,
  check-up adaptation, interviewer and role-play follow-ups, result), Progress, Settings.
- Speech: AVAudioEngine → 16 kHz Int16 → `/v1/speech/stream`; scripted items stop by themselves;
  free speech has a countdown and Stop; a local copy for "Play yours". Model voice: pre-made
  clips (`/v1/audio`) or `/v1/tts`, slow = 70% with pitch kept.
- Backend changes for native clients: tokens without `azp` (Clerk native SDK) are accepted
  (Clerk's `authorizedParties` rejects them); nullable request fields may be omitted (Swift's
  encoder drops nil); saved issues are capped at 12 (a long free answer could fail to save — also
  on the website).
- Debug harness: `npm run test-server` (a local API with one test token, temporary learner) and
  the app's `AQ_API_URL` / `AQ_TEST_TOKEN` / `AQ_MIC_FILE` (debug builds only).
- Verified in the iPhone 17 simulator (iOS 26.5): Clerk sign-in screen; onboarding → home →
  an accent lesson (listening drills, a spoken word scored by Azure, skips) → saved (XP, streak,
  quests updated); a Clear & Confident answer scored with Whisper + Claude (seven areas, tip,
  tighter version); progress and settings.

### The iPhone app: settings, plan, report, check-up intro, TestFlight

- **Settings** edit everything the website's do: courses and main focus, name, first language,
  English goal, role, field, daily goal (each change shows at once and saves with `PATCH /v1/me`;
  `""` clears a choice, since Swift leaves nil values out), company sharing when it was asked,
  reset progress, and **delete account** (`DELETE /v1/me`: the user row, which every learner table
  cascades from, then the Clerk user; App Store rule 5.1.1(v)).
- **My plan** (`GET /v1/plan`) and the **weekly report** (`GET /v1/report/weekly`) in the Progress
  tab; Learn's suggestions that point at them open them there. Weekly and full check-ups start from
  the plan.
- **Check-up intros** come from the server with the lesson (`Lesson.intro`, built by
  `checkupIntro` in `checkups.ts`); the website's check-up page uses the same text now.
- Report rows carry a ready-made `detail` line (stage · how it's taught · weekly trend), used by
  the website and the app alike.
- Fixed on the way: the plan view returned the *oldest* 30 plan changes once there were more than
  30 (events are stored newest first); it now returns the newest.
- **App icon** drawn by `apps/ios/scripts/make-icon.swift` (no SF Symbols, which the App Store
  doesn't allow in icons); privacy manifest; export compliance; app category.
- **TestFlight**: team, bundle id, servers and the production Clerk key live in a git-ignored
  `Config/Local.xcconfig`; `apps/ios/scripts/testflight.sh` checks them, archives and uploads.
  What needs the Apple Developer and Clerk accounts: `apps/ios/TESTFLIGHT.md`.
- Verified: logic checks (new: report detail lines, newest plan changes), `npm run smoke`
  (including account deletion), `swift test`, an unsigned Release archive (icon, privacy manifest,
  Info.plist keys), and in the simulator against the test server: editing each setting (checked on
  the server), plan, weekly report, the weekly check-up's intro, reset and delete.
