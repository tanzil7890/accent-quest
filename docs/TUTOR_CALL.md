# Tutor calls: `/v1/tutor/call`

A live voice call with the AI tutor (Pip). The learner talks naturally, the way they would on a
phone call: the microphone streams the whole time, the tutor answers out loud a couple of seconds
after they stop, and they can talk over the tutor to interrupt it. Each answer gets feedback on
screen while the conversation goes on, and a report is written when the call ends.

The message shapes are in `packages/core/src/contract.ts` (`TutorStartSchema`,
`TutorClientMessageSchema`, `TutorServerMessage`, `TurnFeedback`) and in `GET /v1/openapi.json`.
The server side is `apps/api/src/tutor/call.ts` (one call) and `apps/api/src/tutor/service.ts`
(planning before, saving after). Two clients speak this protocol the same way: the iPhone app
(`apps/ios/AccentQuest/Tutor/CallSession.swift`) and the website
(`apps/web/src/lib/tutor-call.ts`, page `/tutor/call`). The website captures the microphone with
the browser's echo cancellation, resamples it to 16 kHz in an AudioWorklet, and schedules the
tutor's voice with Web Audio; if the browser holds sound back until a tap, the page asks for one.

## Connection

- **One WebSocket per call:** `wss://<api host>/v1/tutor/call` (`ws://localhost:4000/...` in development).
- **Sign-in** goes in the first message (browsers can't set WebSocket headers), like the speech stream.
- **Origin:** web pages only from `WEB_ORIGINS`; native apps send no `Origin`.
- One call at a time per learner. Calls count against a daily allowance (`TUTOR_DAILY_MINUTES`,
  default 20) and last at most 15 minutes.

## Client → server

1. **`start`** (JSON), first:

   ```json
   { "type": "start", "token": "<Clerk session token>", "topic": "daily", "details": null }
   ```

   `topic` is an id from `TOPICS` in `packages/core/src/tutor.ts` (`daily`, `free`, `interview`, a
   situation such as `client-call`). Topics with an `ask` (the mock interview) need `details`: the
   job, or the job description.
2. **Microphone audio** (binary), the whole call, including silence and while the tutor speaks:
   16 kHz, 16-bit signed little-endian, mono PCM, any chunk size. Phones should cancel the tutor's
   voice from the microphone (iOS voice processing); where they can't, send silence while the tutor
   speaks. The server also ignores speech that matches what the tutor is saying.
3. Any time:
   - `{ "type": "played", "id": 3 }`: tutor line 3 has finished playing on the device.
   - `{ "type": "hint" }`: ideas for what to say (the app also asks after 8 s of silence).
   - `{ "type": "interrupt" }`: stop the tutor (a tap, for phones without echo cancellation).
   - `{ "type": "simpler" }`: "I didn't get that": the tutor says its last line again in simpler words.
   - `{ "type": "retry", "turn": 0 }`: Try it: the next thing said is a practice attempt at answer
     0's better version (not a new answer). `{ "type": "retry-cancel" }` stops waiting for it.
   - `{ "type": "prefs", "corrections": "direct", "pace": "slow", "accent": true }`: change the call
     settings from the next line on (all fields optional; also saved for next time).
   - `{ "type": "drill", "target": "th-sounds", "word": "think" }`: practise a sound now (accent
     coaching): `target` is a sound area, `word` the word that slipped (or null).
   - `{ "type": "end" }`: hang up.

   Repeating the tutor's last line is done on the device: it replays the audio it already has.

## Server → client

| Message | Meaning |
| --- | --- |
| `ready` | Connected. `callId`, `maxSeconds`, `tutor` (name), `topic`, today's `focus` and `tip`. |
| `tutor` | A tutor line's text so far: `id`, `text`, `done`. Its voice follows as binary messages. |
| binary | The tutor's voice: a 4-byte little-endian line id, then 24 kHz 16-bit mono PCM. Play in order as it arrives. |
| `spoken` | All of line `id`'s voice has been sent. Send `played` once it finishes playing. |
| `stop-audio` | The learner talked over line `id`: stop playing it now. If none of it was played, drop its text too. |
| `you` | Live captions of the learner: `turn`, `text`, `done` (the answer is complete). |
| `thinking` | The tutor is writing its reply. |
| `feedback` | `TurnFeedback` for answer `turn`. May come twice: first as soon as part of it is ready, then complete. |
| `hints` | Up to 3 ways to start an answer to line `id`. |
| `practice` | Waiting for a practice attempt at answer `turn`: `target` is what to say. With `sound` (`DrillPlan`), it's a sound drill: say its `words`. |
| `practiced` | How it went: `result` (`PracticeResult`; for a sound drill, `result.sound` is a `DrillResult`, word by word) or `null` (stopped, or nothing said in time). The tutor then reacts and carries on. |
| `coach` | Accent coaching (`CoachView`): on or off, today's sounds, and for each this call's score so far, its first and latest score, times said and drills done. Sent when the call starts, after each answer and drill, and when coaching is switched. |
| `ended` | The call is over: `callId`, `reason` (`you`, `time`, `idle`, `error`), `report` (a report is being written). The server closes the socket. |
| `error` | `bad-request`, `unauthorized`, `too-many`, `not-configured`, `limit` (no time left today), `no-profile`, `timeout`, `unavailable`. |

## Turn-taking

- Azure listens continuously (pronunciation assessment without a script). A pause of about half a
  second ends a stretch of speech; 120 ms later, if nothing more came, the answer is complete and
  the tutor's reply starts.
- The reply is written by a fast model (Claude Haiku 5.5) and streamed. Each sentence goes to the
  voice model as soon as it's complete, so the tutor starts speaking while the rest is written.
  With the OpenAI voice the tutor starts speaking about 2.5 s after the learner stops.
- The voice (`apps/api/src/server/tutor-voice.ts`): ElevenLabs when `ELEVENLABS_API_KEY` is set
  (Flash v2.5 by default, about 100 ms to its first audio; each sentence is sent with the one
  before it so the line flows; slow pace sets its speed to 0.85), otherwise OpenAI
  `gpt-4o-mini-tts`. If ElevenLabs fails before any audio, OpenAI reads that sentence and is
  used for the next minute. Both stream 24 kHz 16-bit mono PCM, so clients see no difference.
- If the learner keeps talking before any of the reply is heard, the reply is dropped and their
  answer continues. If they talk over the tutor (two words or more that aren't the tutor's own
  voice), the tutor stops: `stop-audio`.
- 25 s of silence after the tutor finished: the tutor checks in once. 3 minutes with no speech:
  the call ends (`idle`). At the time limit the tutor says goodbye, then the call ends (`time`).

## Feedback on each answer

Measured from the audio, for every answer:

- pronunciation (Azure), the words that came out unclearly and the sound behind each one (linked to
  the accent course's area for that sound);
- pace (words a minute), filler words and softeners;
- the Clear & Confident areas (point first, concise, confident words, fillers, pace and pauses,
  strong endings, vocal variety), with the same rules as the course.

Written by Claude Sonnet 5.5: a better way to say the same thing, up to 3 real corrections
(grammar, wrong word, unnatural phrasing), one thing done well, and point-first / conciseness labels
that the fixed rules turn into scores.

`feedback` comes in two steps: what was measured as soon as the transcripts are back (about 1–2 s),
then the corrections (about 3–5 s after the answer ends).

### Getting the words right

A correction for something the learner didn't say is worse than no correction, so:

- **The answer's audio is found by matching, not trusted.** Azure's word timings are right relative
  to each other, but its clock can't be trusted against the audio: in testing it ran 15 s behind,
  then jumped to 51 s and 109 s behind within one call, so the cut-out answer was silence (or another
  answer). Each stretch of speech is placed by when Azure reported it: its words end within a few
  seconds before that. `timingShift` (`core/audio-align.ts`) slides the words' pattern over the
  audio's loudness in that window and moves the cut to where the speech really is. Azure's own
  timing is kept when it's in the window and not much quieter than the best fit.
- **Two transcripts, each used for what it's good at.** Whisper writes down every "um", but quietly
  fixes grammar ("we launch" comes out "we launched"). `gpt-4o-transcribe` writes the words as said
  but leaves out most fillers. Fillers are counted from Whisper. Corrections are made from
  gpt-4o-transcribe's words. The answer shown is the exact words with Whisper's hesitations put
  back (`mergeTranscripts`, `core/speaking.ts`). Tested on recordings with and without mistakes;
  priming Whisper with mistakes in its prompt made it invent them, so that isn't used.
- **A correction must quote words both recognizers heard** (gpt-4o-transcribe and Azure), compared
  as whole words without punctuation (`keepFixes`, `server/tutor-ai.ts`). Where they disagree (for
  example a quiet "-ed"), nothing is corrected.
- **No correction for unclear audio.** When the recording is too noisy or quiet to judge (`clear:
  false` in `TurnFeedback`), only what was measured is shown, with a tip about the microphone.
- **No style nitpicks.** Contraction-only changes are dropped. A punchier way to say something
  correct goes in the better version, not the corrections. When there are more than 3, grammar
  comes first, then wrong words, then phrasing.

### Try it

Under each answer with a better version, **Try it** asks the learner to say it again
(`retry`). `scorePractice` (`core/tutor.ts`) scores the attempt: half for using each correction
(the corrected words said, the old wrong form not), half for the share of the better version's words
said, weighted by clarity. So a shorter attempt that gets the fix right still scores well. The tutor
is told exactly what happened (`practiceNote`, `tutor/call.ts`): which corrections were used, which
weren't, and whether only part was said. It reacts in one honest sentence, then asks its last
question again.

## Accent coaching

A switch (Today card, call settings, or the menu during a call) that makes every call accent
practice too. The rules are in `packages/core/src/accent-coach.ts`; Claude only says the words.

- **Which sounds.** Up to two sounds Azure scores one by one (vowels, R, TH, endings, V/W/B):
  the learner's weakest measured sounds from all their practice first, then ones speakers of
  their language usually find hard (not ones already measured as fine). With nothing known, the
  call picks from what it hears. During a call, a sound that's clearly fine today (85+ over 6+
  times) makes room for one the call hears is weak (under 70).
- **Steering.** The tutor is told today's sounds, everyday words with them and topics that bring
  them up (TH: numbers like three, Thursday, the weather), and to say them clearly itself. It
  doesn't comment on pronunciation unless the app asks it to.
- **Every answer** gets a sound check for today's sounds (`TurnFeedback.sounds`): times said, how
  many clearly, the words where it slipped and what it sounded like ("“think” sounded like T"),
  and the words said well. A vowel standing in for a consonant isn't reported as a swap (that's
  Azure's guess when the sound was missing).
- **Drills.** After a clear miss (under 45) of today's sound, the tutor's reply coaches it: one
  sentence back to what they said, one on how to make the sound, then three words to say
  (`drillFor`: the word they missed, then everyday words with the sound, different each time).
  At most every second answer and 4 times a call, not in the last minute. The drill starts when
  the coaching line has finished playing; talking over it drops the drill. The learner can
  start one any time (`drill`). The attempt is scored against the drill words with Azure's
  scripted assessment, so “tree” for “three” shows as a missed TH; skipped words with another
  word heard instead count as said differently. The tutor is told word by word how it went,
  reacts honestly, and goes back to the conversation. Drill attempts count toward accent progress.
- **The report** has “Your accent today” (`CallReport.accent`): each sound's score in the call
  and how it moved, the learner's level on it, the drills, and the words said well or still
  slipping (a word that slipped in conversation stays on the list after a good drill: a sound is
  fixed when it holds up in free speech).

Tested with real calls: an answer with “tree” and “tink” triggered a TH drill on “think”;
“think, three, thanks” said correctly scored 75 / 73 / 100 (clear), said as “tink, tree,
tanks” scored 21 / 33 / 23 (each heard as T).

## Call settings

`GET /v1/tutor` returns `settings`; `PUT /v1/tutor/settings` changes them (any of the fields):

| Setting | Values | What changes |
| --- | --- | --- |
| `corrections` | `gentle` (default), `direct`, `screen` | Gentle: for a mistake in today's focus, the tutor uses the right form in its reply without pointing it out. Direct: it starts its reply with one short fix of the most important mistake. Screen: it never corrects out loud. Corrections are always on screen and in the report. |
| `pace` | `normal`, `slow` | Slow: shorter sentences, common words, and a slower voice. |
| `liveFeedback` | `true`, `false` | Off: feedback cards stay hidden during the call (still in the report). |
| `accent` | `true`, `false` (default) | Accent coaching (above). |

The speaking level (in Progress, linked from the Tutor tab) is the average of the last 3 scored calls, so one good or bad call
doesn't swing it.

## Calls across the app

A call isn't only in the Tutor tab. `callsSummary` (`core/tutor-views.ts`) turns the learner's calls
into what the other screens use, so each thing lives in one place and shows up where it matters
(in the iPhone app and on the website alike):

- **Learn**: talking with the tutor is one of the day's quests (done once you've called today);
  after the lesson and review, the main button suggests a call.
- **Practice**: the phrases saved from calls are everyday review (due ones are recommended and
  count in the tab's badge); mistakes that keep coming up are listed, each practised in a call;
  every role-play can also be done as a live call (the same situation).
- **Progress**: the speaking level and five skills from calls, how the level moved, and every sound
  and speaking area (calls feed those measurements like lessons do).
- **Weekly report**: the week's calls, minutes and the speaking level.

The data was already shared (a finished call is saved as a session: XP, streak and sound
measurements); this makes the screens show it.

## After the call

`finishCall` (`apps/api/src/tutor/service.ts`), in the background:

1. Claude Opus 5.5 writes the report: summary, wins, the one thing to fix, recurring mistakes,
   phrases to learn, vocabulary range and upgrades, and new memory notes.
2. Fixed rules (`skillScores`, `overallScore`, `levelOf`, `weeksToNext` in `core/tutor.ts`) score
   five skills (pronunciation, fluency, grammar, vocabulary, confidence) and estimate the level.
3. Phrases go into spaced review (`GET /v1/tutor/phrases`), notes into memory
   (`GET /v1/tutor/memory`, each deletable), and a course step is marked done.
4. The call is saved as a session (`mode: "call"`): XP and streak, and its sounds and Clear &
   Confident areas update the learner's plans, focus areas and boosters.

The app polls `GET /v1/tutor/calls/{id}` until `status` is `ready`.

## The next call

`planNextCall` (`core/tutor.ts`) decides, with fixed rules: the topic (the course's next step, a
goal coming up within two weeks, or today's call), the focus (the weakest skill over the last three
calls, switching to the next one if it hasn't moved in two calls), last call's mistakes and its one
thing to fix, unclear words, and saved phrases due for review. Claude only turns the plan into
conversation; the tutor also gets the learner's memory notes and goal.

## Privacy

Audio is never stored: it's kept in memory for the last couple of minutes of the call only, to
measure answers. The call is saved as text (what was said, the feedback, the report) so the learner
can review it, and they can delete any call, phrase or memory note.
