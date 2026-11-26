/*
 * Tutor checks (run by logic-check.ts): the planning and scoring rules, saving a call to
 * progress, the screens against the API description, and a whole call through the real
 * call session with fake listening, AI and voice (no network, no cost).
 */
import {
  addToTally,
  checkSounds,
  coachTargets,
  drillFor,
  drillWorthy,
  retarget,
  scoreDrill,
  type CoachTally,
  type SoundCheck,
} from "@accent-quest/core/accent-coach";
import type { Assessment, PhonemeResult } from "@accent-quest/core/assessment";
import { TutorClientMessageSchema, type TurnFeedback, type TutorServerMessage } from "@accent-quest/core/contract";
import { applySession, ProgressError } from "@accent-quest/core/progress";
import { mergeTranscripts } from "@accent-quest/core/speaking";
import { frameEnergy, timingShift } from "@accent-quest/core/audio-align";
import {
  applyFixes,
  callResults,
  categoryOf,
  DEFAULT_SETTINGS,
  echoShare,
  levelOf,
  MISSING_BLURBS,
  overallScore,
  planNextCall,
  reviewPhrase,
  scorePractice,
  settingsOf,
  skillScores,
  takeSentences,
  TOPIC_CATEGORIES,
  TOPICS,
  TUTOR,
  weeksToNext,
  type CallSummary,
  type PlanInput,
  type SkillScores,
  type TurnMeasure,
  type TutorSettings,
} from "@accent-quest/core/tutor";
import { accentReport, callsSummary, reviewOf, type StoredTurn } from "@accent-quest/core/tutor-views";
import { actionFor, dailyPlan, homeView, practiceView, progressView } from "@accent-quest/core/views";
import { buildWeeklyReport } from "@accent-quest/core/report";
import type { AppState } from "@accent-quest/core/types";
import { keepFixes, type AnswerReview, type ReviewInput } from "../src/server/tutor-ai";
import type { ConversationHandlers } from "../src/speech/conversation";
import { drillNote, practiceNote, TutorCall, type FinishInput, type TutorDeps } from "../src/tutor/call";
import { at, day } from "./sample-learner";
import { sampleTutor } from "./sample-tutor";
import { schemaErrors } from "./schema-check";

type Ok = (cond: boolean, msg: string, extra?: unknown) => void;

const skills = (s: Partial<SkillScores>): SkillScores => ({ pronunciation: 80, fluency: 80, grammar: 80, vocabulary: 80, confidence: 80, ...s });
const summary = (n: number, s: Partial<SkillScores>, extra: Partial<CallSummary> = {}): CallSummary => ({
  id: `c${n}`,
  day: day(n),
  topic: "daily",
  seconds: 300,
  skills: skills(s),
  overall: 80,
  areas: {},
  focus: null,
  mistakes: [],
  weakWords: [],
  fix: null,
  ...extra,
});
const planInput = (calls: CallSummary[], extra: Partial<PlanInput> = {}): PlanInput => ({
  calls,
  goal: null,
  course: null,
  englishGoal: "work",
  role: "founder",
  tracks: ["accent", "confident"],
  duePhrases: [],
  today: day(10),
  ...extra,
});

function measure(words: number, extra: Partial<TurnMeasure> = {}): TurnMeasure {
  return { words, seconds: Math.round(words / 2.3), wpm: 138, pausesPerMin: 10, accuracy: 82, fluency: 80, prosody: 76, fillers: [], hedges: [], areas: { "cc-point": 80 }, grammar: 0, weak: [], ...extra };
}

function speech(text: string, start = 0.1, snr = 30): Assessment {
  const words = text.replace(/[.,?!]/g, "").split(" ");
  return {
    text,
    accuracy: 84,
    fluency: 86,
    completeness: 100,
    prosody: 80,
    pron: 84,
    snr,
    confidence: 0.9,
    words: words.map((word, i) => ({
      word,
      score: i === 2 ? 48 : 90,
      errorType: i === 2 ? "Mispronunciation" : "None",
      monotone: false,
      offset: start + i * 0.12,
      duration: 0.1,
      phonemes: [
        { phoneme: "θ", score: i === 2 ? 35 : 90, heard: i === 2 ? "t" : undefined, duration: 0.05 },
        { phoneme: "ɪ", score: 88, duration: 0.05 },
      ],
    })),
  };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function tutorChecks(ok: Ok, learner: AppState) {
  /* ---------- planning ---------- */
  {
    const first = planNextCall(planInput([]));
    ok(first.topic === "daily" && first.last === null && /first call/i.test(first.reason), "tutor: the first call is a relaxed get-to-know-you chat", first.reason);

    const weakGrammar = planNextCall(
      planInput([summary(9, { grammar: 58 }, { mistakes: ["“I go” → “I went”"], focus: "fluency" }), summary(7, { grammar: 62 })]),
    );
    ok(
      weakGrammar.focus.skill === "grammar" && weakGrammar.watch.includes("“I go” → “I went”") && /lowest/.test(weakGrammar.reason),
      "tutor: the next call focuses on the weakest skill and brings back last call's mistakes",
      weakGrammar.focus,
    );

    const stuck = planNextCall(
      planInput([
        summary(9, { grammar: 60, vocabulary: 66 }, { focus: "grammar" }),
        summary(8, { grammar: 59, vocabulary: 66 }, { focus: "grammar" }),
        summary(7, { grammar: 60, vocabulary: 67 }, { focus: "fluency" }),
      ]),
    );
    ok(stuck.focus.skill === "vocabulary" && /switching/.test(stuck.focus.why), "tutor: a focus that hasn't moved in two calls makes way for the next one", stuck.focus.why);

    const confident = planNextCall(planInput([summary(9, { confidence: 55 }, { areas: { "cc-hedges": 48, "cc-point": 70 } })]));
    ok(confident.focus.skill === "confidence" && confident.focus.id === "cc-hedges", "tutor: low confidence focuses on its weakest area", confident.focus);

    const course = planNextCall(planInput([summary(9, { grammar: 50 })], { course: { id: "present", done: 2 } }));
    ok(course.topic === "presentation-qa" && course.course?.step === 2 && course.focus.skill === "confidence", "tutor: a course's next step sets the topic and focus", course.course);

    const goal = planNextCall(planInput([summary(9, {})], { goal: { text: "Job interview at Stripe", date: day(13) } }));
    ok(goal.topic === "interview" && /in 3 days/.test(goal.reason), "tutor: a goal coming up soon picks a matching rehearsal", goal.reason);
  }

  /* ---------- scores and level ---------- */
  {
    const text = Array.from({ length: 80 }, (_, i) => ["we", "built", "a", "booking", "tool", "for", "clinics", "and", "patients", "love", "it"][i % 11]).join(" ");
    const clean = skillScores([measure(80)], "good", text);
    const sloppy = skillScores([measure(80, { grammar: 6, fillers: ["um", "um", "uh", "um", "like", "um"] })], "good", text);
    ok(
      clean.grammar! > sloppy.grammar! && clean.fluency! > sloppy.fluency! && clean.vocabulary !== null,
      "tutor: grammar mistakes and filler words lower their skills",
      { clean: clean.grammar, sloppy: sloppy.grammar },
    );
    ok(skillScores([measure(80)], null, text).vocabulary === null, "tutor: no vocabulary score without the report's rating");
    ok(skillScores([measure(8)], "good", "too short").pronunciation === null, "tutor: too little speech isn't scored");
    ok(overallScore(skills({ pronunciation: null, fluency: null })) === null && overallScore(skills({})) === 80, "tutor: the level needs at least three skills");
    ok(levelOf(40).id === "A2" && levelOf(55).id === "B1" && levelOf(70).id === "B2" && levelOf(80).id === "C1" && levelOf(95).next === null, "tutor: score bands map to estimated levels");
    const typical = weeksToNext([{ day: day(1), overall: 70 }], day(1));
    const rising = weeksToNext(
      [0, 4, 8, 12, 16].map((d, i) => ({ day: `2026-09-${String(1 + d).padStart(2, "0")}`, overall: 64 + i * 2 })),
      day(20),
    );
    ok(typical === Math.ceil((76 - 70) / 1.2) && rising !== null && rising < typical, "tutor: weeks to the next level use the learner's own trend once there is one", { typical, rising });
  }

  /* ---------- text helpers and phrases ---------- */
  {
    const t = takeSentences("Oh! That's a great story. Tell me what happened next");
    ok(t.sentences.length === 1 && t.sentences[0] === "Oh! That's a great story." && t.rest === "Tell me what happened next", "tutor: replies go to the voice a sentence at a time (tiny ones join the next)", t);
    ok(echoShare("what did you work on this week", "Hi Sam! What did you work on this week?") === 1 && echoShare("I built a new app", "What did you work on?") < 0.3, "tutor: its own voice coming back through the mic is recognised");
    const up = reviewPhrase(1, 90, day(10));
    const down = reviewPhrase(3, 40, day(10));
    ok(up.box === 2 && up.due === day(13) && down.box === 2 && down.due === day(13), "tutor: saved phrases move up a box when said clearly, back when not", { up, down });
  }

  /* ---------- a call counts as a session ---------- */
  {
    const answers = [speech("I think we should launch the new product next month"), speech("The three biggest risks are hiring and timing")];
    const results = callResults(answers, { "cc-point": 72 });
    const saved = applySession(learner, { mode: "call", levelId: null, target: "daily", results }, { ...at(10), id: "call1" });
    ok(results.length === 2 && saved.outcome.xpGained > 15 && saved.state.days[day(10)]?.sessions >= 1, "tutor: a finished call saves as a session (XP, streak)", saved.outcome.xpGained);
    let rejected = false;
    try {
      applySession(learner, { mode: "call", levelId: null, target: "nope", results }, { ...at(10), id: "call2" });
    } catch (err) {
      rejected = err instanceof ProgressError;
    }
    ok(rejected, "tutor: a call with an unknown topic is refused");
    ok(TOPICS.every((t) => t.title && t.role && t.setting) && MISSING_BLURBS.length === 0, "tutor: every topic has a role and setting for the tutor, and a card description", MISSING_BLURBS);
  }

  /* ---------- lining up word timings with the audio ---------- */
  {
    const rate = 16000;
    // 20 s of silence with three spoken words at 15.0–15.4, 15.6–16.0 and 16.4–17.0 s.
    const audio = new Int16Array(20 * rate);
    const speak = (a: number, b: number) => audio.fill(3000, Math.round(a * rate), Math.round(b * rate));
    speak(15.0, 15.4);
    speak(15.6, 16.0);
    speak(16.4, 17.0);
    const energy = frameEnergy(audio, rate);
    // The recognizer's clock is 13 s behind: it puts the words at 2.0–4.0 s.
    const late = [
      { offset: 2.0, duration: 0.4 },
      { offset: 2.6, duration: 0.4 },
      { offset: 3.4, duration: 0.6 },
    ];
    const shift = timingShift(late, energy, 0, 16);
    ok(Math.abs(shift - 13) < 0.05, "tutor: word timings that fell behind the audio are moved onto the speech", shift);
    const right = late.map((w) => ({ ...w, offset: w.offset + 13 }));
    ok(timingShift(right, energy, 0, 3) === 0, "tutor: word timings that already match the audio are kept");
    // Real speech at the recognizer's spot and louder noise later: keep the recognizer's timing.
    const noisy = new Int16Array(20 * rate);
    noisy.fill(2000, 2 * rate, 4 * rate);
    noisy.fill(5000, 10 * rate, 12 * rate);
    ok(timingShift(late, frameEnergy(noisy, rate), 0, 16) === 0, "tutor: a louder sound elsewhere doesn't pull the timing away from real speech");
    // Two stretches of speech (an earlier answer at 3–5 s, the drill attempt at 15–17 s) and
    // timings far off (the words put at 1–3 s): searched only in the few seconds before the
    // attempt was reported (at 17.6 s), the attempt is found, not the earlier answer.
    const two = new Int16Array(20 * rate);
    two.fill(3000, 3 * rate, Math.round(3.4 * rate));
    two.fill(3000, Math.round(3.6 * rate), 4 * rate);
    two.fill(3000, Math.round(4.4 * rate), 5 * rate);
    two.fill(3000, 15 * rate, Math.round(15.4 * rate));
    two.fill(3000, Math.round(15.6 * rate), 16 * rate);
    two.fill(3000, Math.round(16.4 * rate), 17 * rate);
    const off = late.map((w) => ({ ...w, offset: w.offset - 1 }));
    const reported = 17.6;
    const lastEnd = off[2].offset + off[2].duration;
    const found = timingShift(off, frameEnergy(two, rate), 0, reported - lastEnd, reported - 6 - lastEnd);
    ok(Math.abs(found - 14) < 0.05, "tutor: speech is looked for just before it was reported, so an earlier answer isn't mistaken for it", found);
  }

  /* ---------- accent coaching ---------- */
  {
    const ph = (phoneme: string, score: number, heard?: string): PhonemeResult => ({ phoneme, score, heard, duration: 0.05 });
    const w = (word: string, score: number, phonemes: PhonemeResult[], errorType = "None") => ({ word, score, errorType, monotone: false, offset: 0, duration: 0.2, phonemes });
    const said: Assessment = {
      text: "three think worked very",
      accuracy: 80,
      fluency: 80,
      completeness: 100,
      prosody: 80,
      pron: 80,
      snr: 30,
      confidence: 0.9,
      words: [
        w("three", 40, [ph("θ", 30, "t"), ph("ɹ", 85), ph("i", 90)]),
        w("think", 92, [ph("θ", 88), ph("ɪ", 90), ph("ŋ", 90), ph("k", 92)]),
        w("worked", 70, [ph("w", 90), ph("ɝ", 80), ph("k", 85), ph("t", 40)]),
        w("very", 90, [ph("v", 50, "b"), ph("ɛ", 90), ph("ɹ", 85), ph("i", 90)]),
      ],
    };
    const [th, end] = checkSounds(said, ["th-sounds", "endings"]);
    ok(
      th.count === 2 && th.clear === 1 && th.missed[0]?.word === "three" && th.missed[0].heard === "T" && th.good.includes("think") && !!th.tip?.includes("became a T"),
      "accent: each answer's TH sounds are checked word by word (“three” sounded like T, “think” was clear)",
      th,
    );
    ok(end.count === 1 && end.missed[0]?.word === "worked", "accent: word endings count only a word's last sound (the T of “worked”)", end);

    const m = (estimate: number) => ({ estimate, baseline: estimate, observations: 8, checks: 1, lastSeen: "2026-11-01T10:00:00.000Z" });
    const st = { ...learner, sounds: { "th-sounds": m(55), "american-r": m(90) }, profile: { ...learner.profile!, nativeLanguage: "hi" } } as AppState;
    const picked = coachTargets(st);
    ok(
      picked.map((t) => t.id).join() === "th-sounds,v-w-b" && picked[0].reason === "measured" && picked[0].course === 55 && picked[1].reason === "likely",
      "accent: a call works on their weakest measured sound, then one common for their language (not one already fine)",
      picked.map((t) => [t.id, t.reason, t.course]),
    );
    ok(
      coachTargets({ ...st, sounds: {}, profile: { ...st.profile!, nativeLanguage: "other" } } as AppState).length === 0,
      "accent: with nothing known yet, the call picks sounds from what it hears",
    );

    const want = drillWorthy([th, end], picked, { answersSinceDrill: 2, drills: 0, secondsLeft: 300 });
    ok(want?.target === "th-sounds" && want.word === "three", "accent: a clear miss of today's sound starts a drill", want);
    ok(
      !drillWorthy([th], picked, { answersSinceDrill: 1, drills: 0, secondsLeft: 300 }) &&
        !drillWorthy([th], picked, { answersSinceDrill: 3, drills: 4, secondsLeft: 300 }) &&
        !drillWorthy([th], picked, { answersSinceDrill: 3, drills: 0, secondsLeft: 40 }) &&
        !drillWorthy([end], picked, { answersSinceDrill: 3, drills: 0, secondsLeft: 300 }),
      "accent: drills are spaced out, capped per call, not in the last minute, and only for today's sounds",
    );

    const d1 = drillFor("th-sounds", "three", 0)!;
    const d2 = drillFor("th-sounds", "three", 1)!;
    ok(
      d1.words.join() === "three,think,thanks" && d2.words[0] === "three" && d2.words.join() !== d1.words.join(),
      "accent: a drill starts with the word they missed, then everyday words with the sound (different each time)",
      [d1.words, d2.words],
    );
    const scripted: Assessment = {
      ...said,
      words: [
        w("three", 45, [ph("θ", 35, "t"), ph("ɹ", 80), ph("i", 90)], "Mispronunciation"),
        w("think", 90, [ph("θ", 85), ph("ɪ", 90), ph("ŋ", 90), ph("k", 92)]),
        w("thanks", 0, [], "Omission"),
      ],
    };
    const r = scoreDrill(d1, scripted, true);
    ok(
      !r.words[0].ok && r.words[0].heard === "T" && r.words[1].ok && r.words[2].score === null && !r.words[2].ok && r.score === Math.round((35 + 85) / 3) && r.scripted,
      "accent: a drill scored against its words: TH missed in “three”, clear in “think”, “thanks” not said",
      r.words,
    );
    const swapped = scoreDrill(
      d1,
      {
        ...said,
        words: [
          w("three", 40, [ph("θ", 0, "i"), ph("ɹ", 80), ph("i", 90)], "Mispronunciation"),
          w("think", 90, [ph("θ", 85)]),
          w("thanks", 0, [], "Omission"),
          w("tanks", 0, [], "Insertion"),
        ],
      },
      true,
    );
    ok(
      swapped.words[0].heard === null && swapped.words[2].heard === "tanks" && swapped.words[2].score === 0,
      "accent: a missing sound isn't reported as a vowel; a skipped word with another word heard instead was said differently (“tanks”)",
      swapped.words,
    );
    const free: Assessment = {
      ...said,
      words: [w("tree", 90, [ph("t", 90), ph("ɹ", 85), ph("i", 90)]), w("think", 90, [ph("θ", 82)]), w("thanks", 88, [ph("θ", 80)])],
    };
    const f = scoreDrill(d1, free, false);
    ok(!f.words[0].ok && f.words[0].heard === "tree" && f.words[1].ok && f.words[2].ok, "accent: without scripted scoring, “tree” heard for “three” is a missed TH", f.words);
    ok(
      drillNote(r).includes("three: sounded like T") && drillNote(r).includes("think: clear") && drillNote(r).includes("thanks: not heard"),
      "accent: the tutor is told word by word how the drill went",
      drillNote(r),
    );

    const chk = (target: string, score: number, count: number): SoundCheck => ({ target, name: target, score, count, clear: count, missed: [], good: [], tip: null });
    const tally: CoachTally = {};
    addToTally(tally, [chk("th-sounds", 92, 7), chk("american-r", 55, 6)]);
    const re = retarget(picked, tally, { "american-r": 61 });
    ok(
      re?.map((t) => t.id).join() === "american-r,v-w-b" && re[0].reason === "heard" && re[0].course === 61 && retarget(picked, {}, {}) === null,
      "accent: a sound that's fine today makes room for one the call hears is weak (and nothing changes without evidence)",
      re?.map((t) => t.id),
    );

    const fb = (sounds: SoundCheck[]) => ({ sounds }) as unknown as TurnFeedback;
    const turns: StoredTurn[] = [
      { who: "you", text: "a", feedback: fb([{ ...chk("th-sounds", 50, 2), clear: 1, missed: [{ word: "three", score: 30, heard: "T" }], good: ["think"] }]) },
      { who: "you", text: "three think thanks", practice: { target: "three · think · thanks", said: "", score: r.score, matched: 1, total: 3, missed: [], clarity: null, fixes: [], sound: r } },
      { who: "you", text: "b", feedback: fb([{ ...chk("th-sounds", 80, 2), good: ["three", "month"] }]) },
    ];
    const plan = { ...planNextCall(planInput([])), sounds: picked };
    const rep = accentReport({ turns, plan });
    const t = rep.find((x) => x.id === "th-sounds");
    ok(
      rep.length === 1 && t?.call === 65 && t.first === 50 && t.last === 80 && t.course === 55 && t.drills.length === 1 && t.good.includes("three") && !t.tricky.includes("three"),
      "accent: the report shows each sound in this call (50 → 80), against their level, with the drills and the words they got right",
      t,
    );
    ok(accentReport({ turns: [{ who: "you", text: "x" }], plan }).length === 0, "accent: no accent section when coaching was off");
  }

  /* ---------- practice, categories, settings, review ---------- */
  {
    const r = scorePractice("Yesterday I worked on the new app.", "yesterday I worked on the app", null);
    ok(r.matched === 6 && r.total === 7 && r.missed.includes("new") && r.score === 86, "tutor: a practice attempt is scored by the words of the better version said", r);
    ok(
      mergeTranscripts(
        "Hi Pip, these days I am busy. Last week we launch our first version and it work",
        "Hi, Pip. These days, um, I am busy. Uh, last week, we launched our first version, and, like, it worked.",
      ) === "Hi, Pip. These days, um, I am busy. Uh, last week, we launch our first version, and, like, it work.",
      "tutor: merged transcript — the exact words (mistakes kept), with the hesitations and punctuation put back",
      mergeTranscripts(
        "Hi Pip, these days I am busy. Last week we launch our first version and it work",
        "Hi, Pip. These days, um, I am busy. Uh, last week, we launched our first version, and, like, it worked.",
      ),
    );
    ok(applyFixes("Yesterday I work on it", [{ wrong: "I work", right: "I worked" }]) === "Yesterday I worked on it", "tutor: with no better version, the corrected answer is what's practised");
    {
      const whisper = "We’re building an app for clinics, and last week we launch our first version.";
      const azure = "We're building an app for clinics and last week we launch our first version";
      const fix = (wrong: string, right: string) => ({ wrong, right });
      ok(
        keepFixes([fix("clinics and last week we launch", "clinics, and last week we launched")], whisper, azure).length === 1,
        "tutor: a correction isn't dropped because one transcript has a comma or a curly apostrophe",
      );
      ok(
        keepFixes([fix("we launch", "we launched")], "last week we launched it", null).length === 0 &&
          keepFixes([fix("we launch", "we launched")], "last week we launch it", "last week we launched it").length === 0,
        "tutor: a correction must quote whole words both recognizers heard (\"we launch\" isn't in \"we launched\")",
      );
      ok(
        keepFixes([fix("we are", "we're"), fix("launch", "launched"), fix("we launch", "we launched")], "we are sure we launch soon", null).map((f) => f.right).join() === "launched",
        "tutor: contraction-only changes and second fixes for the same words are left out",
      );
      ok(
        keepFixes(
          [
            { wrong: "I didn't sleep very much", right: "I barely slept", kind: "phrasing" },
            { wrong: "in the last moment", right: "at the last minute", kind: "word" },
            { wrong: "We find", right: "We found", kind: "grammar" },
            { wrong: "it work", right: "it worked", kind: "grammar" },
          ],
          "We find many bugs in the last moment, so I didn't sleep very much, but finally it work.",
          null,
        ).map((f) => f.right).join(" | ") === "We found | it worked | at the last minute",
        "tutor: with more than 3 corrections, grammar mistakes come before wrong words and phrasing",
      );
    }
    {
      const target = "Hi Pip, lately I've been busy with my startup, and last week we launched our first version with three customers.";
      const fixes = [{ wrong: "last week we launch", right: "last week we launched" }];
      const short = scorePractice(target, "Yesterday I launched our first version with three customers.", null, fixes);
      const wrong = scorePractice(target, "last week we launch our first version with three customers", null, fixes);
      ok(short.fixes[0].used && short.score >= 60, "tutor: a shorter attempt that uses the correction still scores well", short);
      ok(!wrong.fixes[0].used && wrong.score < short.score, "tutor: saying the old wrong form again doesn't count as using the correction", wrong);
      ok(
        practiceNote(short).includes("used the correction “last week we launched”") && practiceNote(short).includes("only part") && practiceNote(wrong).includes("didn't use"),
        "tutor: the tutor is told which corrections were used and that only part was said",
        practiceNote(short),
      );
    }
    const shelves = TOPIC_CATEGORIES.map((c) => TOPICS.filter((t) => t.kind === "situation" && categoryOf(t) === c.id).length);
    ok(shelves.every((n) => n >= 2), "tutor: every situation has a shelf, and every shelf has situations", shelves);
    ok(
      JSON.stringify(settingsOf({ corrections: "loud", pace: "slow", liveFeedback: "yes" })) === JSON.stringify({ corrections: "gentle", pace: "slow", liveFeedback: true, accent: false }),
      "tutor: unknown setting values fall back to the defaults",
    );
    const s = sampleTutor(learner);
    const rv = reviewOf(s.calls);
    ok(rv.mistakes[0]?.calls === 2 && rv.sounds[0]?.target === "th-sounds", "tutor: mistakes that come back in several calls rank first in Review", rv.mistakes[0]);
    ok(s.home.level?.calls === 2 && s.home.level.overall === Math.round((s.calls[1].overall! + s.calls[2].overall!) / 2), "tutor: the level is the average of the last scored calls", s.home.level);
  }

  /* ---------- calls show up across the app ---------- */
  {
    const t = sampleTutor(learner);
    const now = at(9);
    const calls = t.summary;
    const today = { ...calls, calledToday: false };
    const called = { ...calls, calledToday: true };

    // Learn: talking with the tutor is one of the day's quests.
    const plan = dailyPlan(learner, "accent", now.today, today);
    const talk = plan.quests.find((q) => q.id === "talk");
    ok(!!talk && !talk.done && dailyPlan(learner, "accent", now.today, called).quests.find((q) => q.id === "talk")?.done === true, "across: Learn's daily quests include talking with the tutor, done once you've called today", plan.quests.map((q) => q.id));
    ok(
      !dailyPlan(learner, "accent", now.today, { ...calls, available: false }).quests.some((q) => q.id === "talk") && !dailyPlan(learner, "accent", now.today).quests.some((q) => q.id === "talk"),
      "across: no talk quest where calls aren't available",
    );
    ok(homeView(learner, now, today).tutor?.name === "Pip" && homeView(learner, now).tutor === null, "across: Learn knows whether the tutor is there");

    // Practice: phrases from calls are everyday review; call mistakes and live versions of role-plays.
    const pv = practiceView(learner, now, { canScore: true }, calls);
    const phrases = pv.everyday.find((i) => i.id === "phrases");
    const roleplay = pv.courses.flatMap((c) => c.sections).flatMap((sec) => sec.items).find((i) => i.icon === "roleplay");
    ok(
      !!phrases && phrases.due === calls.phrases.due > 0 && phrases.action.type === "screen" && (calls.phrases.due === 0 || pv.recommended.some((i) => i.id === "phrases")),
      "across: Practice reviews the phrases saved from calls (recommended when due)",
      phrases,
    );
    ok(
      (pv.fromCalls?.items.length ?? 0) > 0 && pv.fromCalls!.items.every((i) => i.action.type === "call") && !!pv.fromCalls!.items[0].quote?.includes("→"),
      "across: Practice lists mistakes from calls, each practised in a call",
      pv.fromCalls?.items[0],
    );
    ok(!!roleplay?.call && roleplay.call === (roleplay.action.type === "roleplay" ? roleplay.action.scenario : ""), "across: every role-play can also be a live call (the same situation)", roleplay);
    ok(practiceView(learner, now, { canScore: true }).fromCalls === null && practiceView(learner, now, { canScore: true }).everyday.length === 1, "across: without calls, Practice is as before");

    // Progress: the speaking level from calls (the same as in the Tutor tab), and every sound.
    const pr = progressView(learner, now.today, calls);
    ok(
      pr.speaking?.level?.overall === t.home.level?.overall && pr.speaking?.skills.map((k) => k.score).join() === t.home.skills.map((k) => k.score).join() && (pr.speaking?.history.length ?? 0) >= 1,
      "across: Progress shows the speaking level and skills from calls, the same as the Tutor tab",
      pr.speaking?.level,
    );
    const measured = pr.sounds.filter((x) => x.score !== null);
    ok(
      measured.length > 0 && pr.sounds.findIndex((x) => x.score === null) >= measured.length && pr.sounds.some((x) => x.track === "confident") && measured.filter((x) => x.focus).every((x, i) => measured[i].focus),
      "across: Progress lists every sound and speaking area from all practice: focus first, unmeasured last",
      measured.slice(0, 3),
    );

    // Weekly report: the week's calls.
    const rep = buildWeeklyReport(learner, now.now, calls);
    ok(rep.calls !== null && rep.calls.count === calls.week.calls && (calls.week.calls === 0 || rep.wins.some((w) => w.includes("with Pip"))), "across: the weekly report counts the week's calls", rep.calls);

    ok(
      JSON.stringify(actionFor("/call/investor-pitch")) === JSON.stringify({ type: "call", topic: "investor-pitch" }) &&
        actionFor("/tutor/phrases").type === "screen" &&
        JSON.stringify(actionFor("/tutor")) === JSON.stringify({ type: "screen", screen: "tutor" }),
      "across: links to calls, the tutor and phrases have actions",
    );
    void callsSummary;
  }

  /* ---------- screens match the API description ---------- */
  {
    const s = sampleTutor(learner);
    const bad = [
      ["TutorHomeView", s.home],
      ["TutorHomeView", s.homeNew],
      ["CallReport", s.report],
      ["CallReport", s.reportProcessing],
      ["CallList", s.list],
      ["PhraseList", s.phraseList],
      ["TutorMemoryView", s.memoryView],
      ...s.messages.map((m) => ["TutorServerMessage", m] as const),
    ]
      .map(([name, v]) => [name, schemaErrors(name as Parameters<typeof schemaErrors>[0], v)] as const)
      .filter(([, e]) => e.length);
    ok(bad.length === 0, "tutor: home, report, history, phrases, memory and call messages match the API description", bad.slice(0, 2));
    ok(
      s.home.level !== null && s.home.plan.course?.id === "present" && s.home.goal?.daysLeft === 10 && s.home.confident !== null && s.home.phrases.due === 1,
      "tutor: the Tutor tab shows the level, today's course step, the goal, due phrases and the confidence path",
      s.home.plan,
    );
    ok(
      s.report.mistakes.length > 0 && s.report.sounds[0]?.target === "th-sounds" && s.report.skills.some((k) => k.change !== null) && s.report.transcript.some((t) => t.interrupted),
      "tutor: a report has mistakes, sounds to practise, changes since last call and the transcript",
    );
  }

  /* ---------- a whole call, with fakes ---------- */
  await (async () => {
    const msgs: TutorServerMessage[] = [];
    const frames: Uint8Array[] = [];
    let closed = 0;
    let handlers: ConversationHandlers | null = null;
    let finished: FinishInput | null = null;
    const seenByClaude: string[][] = [];
    const systems: string[] = [];
    const reviewInputs: ReviewInput[] = [];
    const paces: (string | undefined)[] = [];
    let savedSettings: TutorSettings | null = null;
    let slow = false;
    const review: AnswerReview = {
      better: "Yesterday I worked on the new app.",
      fixes: [{ wrong: "I work", right: "I worked", why: "Past event: past form.", kind: "grammar" }],
      good: "Clear and direct.",
      point: "yes",
      concise: "tight",
    };
    const deps: TutorDeps = {
      authenticate: async (req) => (req.headers.get("authorization") === "Bearer good" ? { userId: "u_call", orgId: null, orgRole: null } : null),
      features: () => ({ voice: true, scoring: true, coach: true }),
      allow: () => true,
      converse: (h) => {
        handlers = h;
        return { write: () => {}, close: () => {} };
      },
      reply: async (system, messages, onText, signal) => {
        systems.push(system);
        seenByClaude.push(messages.map((m) => `${m.role}:${m.content}`));
        const words = (slow ? "Great, and how did the launch go? Tell me everything about it from the start." : "Nice! What was the hardest part?").split(" ");
        let text = "";
        for (const [i, w] of words.entries()) {
          if (signal.aborted) return text;
          text += (i ? " " : "") + w;
          onText((i ? " " : "") + w);
          await wait(slow && i > 5 ? 60 : 2);
        }
        return text;
      },
      speak: async (_text, onAudio, signal, pace) => {
        paces.push(pace);
        for (let i = 0; i < 2 && !signal.aborted; i++) {
          onAudio(new Uint8Array(4800));
          await wait(5);
        }
      },
      review: async (input) => (reviewInputs.push(input), review),
      hints: async () => ["I worked on…", "The main thing was…", "Honestly, …"],
      transcribe: async () => "Um, yesterday I worked on the new app.",
      transcribeExact: async () => "Yesterday I work on the new app.",
      prepare: async (_userId, topic) => ({
        callId: "call-1",
        ctx: {
          learner: "Sam",
          topic,
          details: null,
          plan: planNextCall(planInput([])),
          notes: [],
          goal: null,
          level: null,
          minutes: 2,
          settings: { ...DEFAULT_SETTINGS },
          soundLevels: {},
        },
        maxSeconds: 120,
        focusArea: null,
      }),
      finish: async (input) => {
        finished = input;
      },
      saveSettings: async (_userId, settings) => {
        savedSettings = settings;
      },
      timing: { endOfTurnMs: 30, startMs: 2000, playSlackMs: 0 },
    };
    const call = new TutorCall(
      (m) => msgs.push(m),
      (f) => frames.push(f),
      () => closed++,
      deps,
    );
    call.text(JSON.stringify({ type: "start", token: "good", topic: "daily" }));
    await wait(80);
    const ready = msgs.find((m) => m.type === "ready");
    const opener = msgs.filter((m) => m.type === "tutor" && m.id === 1 && m.done);
    const tagged = frames.length > 0 && new DataView(frames[0].buffer).getUint32(0, true) === 1;
    ok(!!ready && opener.length === 1 && tagged, "tutor call: connects, then the tutor speaks first (its voice tagged with the line id)", { frames: frames.length });
    ok(seenByClaude[0]?.[0]?.startsWith("user:(The call just connected."), "tutor call: with no fixed opener, the tutor is cued to greet the learner personally");

    // The learner answers.
    call.text(JSON.stringify({ type: "played", id: 1 }));
    call.binary(new ArrayBuffer(32_000)); // 1 s of audio, for measuring
    handlers!.onPartial("yesterday I");
    handlers!.onSegment({ text: "Yesterday I work on the new app.", assessment: speech("Yesterday I work on the new app.") });
    await wait(120);
    const yourDone = msgs.find((m) => m.type === "you" && m.done);
    const reply = msgs.find((m) => m.type === "tutor" && m.id === 2 && m.done);
    const turn0 = msgs.filter((m): m is Extract<TutorServerMessage, { type: "feedback" }> => m.type === "feedback" && m.feedback.turn === 0);
    const fb = turn0.at(-1);
    ok(!!yourDone && !!reply && msgs.some((m) => m.type === "thinking"), "tutor call: a pause ends the answer and the tutor replies");
    ok(
      turn0.length === 2 && turn0[0].feedback.better === null && turn0[0].feedback.pronunciation === 84,
      "tutor call: what was measured shows first; the corrections follow",
    );
    ok(
      reviewInputs[0]?.answer === "Yesterday I work on the new app." && reviewInputs[0]?.alt === "Yesterday I work on the new app.",
      "tutor call: corrections are made from the exact transcript (not the one that fixes grammar), checked against the recogniser's",
      reviewInputs[0],
    );
    ok(
      fb?.feedback.said === "Um, yesterday I work on the new app." && fb.feedback.verbatim,
      "tutor call: the answer shows the exact words with the hesitations put back",
      fb?.feedback.said,
    );
    ok(
      fb?.type === "feedback" &&
        fb.feedback.better === review.better &&
        fb.feedback.fixes.length === 1 &&
        fb.feedback.fillers.includes("um") &&
        fb.feedback.weak[0]?.target === "th-sounds" &&
        fb.feedback.pronunciation === 84,
      "tutor call: each answer gets feedback — better version, corrections, fillers from the word-for-word transcript, unclear sounds",
      fb?.type === "feedback" ? { tip: fb.feedback.tip, weak: fb.feedback.weak } : null,
    );

    // The tutor's own voice coming back is ignored; real speech over it stops it.
    call.text(JSON.stringify({ type: "played", id: 2 }));
    slow = true;
    handlers!.onSegment({ text: "It was the launch.", assessment: speech("It was the launch.") });
    await wait(150);
    const before = msgs.length;
    handlers!.onPartial("how did the launch go");
    await wait(10);
    const echoIgnored = !msgs.slice(before).some((m) => m.type === "stop-audio" || m.type === "you");
    handlers!.onPartial("sorry one more thing");
    await wait(10);
    const stopped = msgs.slice(before).find((m) => m.type === "stop-audio");
    ok(echoIgnored && stopped?.type === "stop-audio" && stopped.id === 3, "tutor call: its own echo is ignored; talking over the tutor stops it, like a real call");

    // Ideas for what to say.
    call.text(JSON.stringify({ type: "hint" }));
    await wait(20);
    ok(msgs.some((m) => m.type === "hints" && m.hints.length === 3), "tutor call: Help sends ideas for what to say");

    // Try it: say the better version; the attempt is scored against it, not taken as an answer.
    const beforePractice = msgs.length;
    call.text(JSON.stringify({ type: "retry", turn: 0 }));
    await wait(10);
    handlers!.onSegment({ text: "Yesterday I worked on the new app.", assessment: speech("Yesterday I worked on the new app.") });
    await wait(150);
    const practiceMsg = msgs.slice(beforePractice).find((m) => m.type === "practice");
    const practiced = msgs.slice(beforePractice).find((m) => m.type === "practiced");
    ok(
      practiceMsg?.type === "practice" &&
        practiceMsg.target === review.better &&
        practiced?.type === "practiced" &&
        !!practiced.result &&
        practiced.result.matched === practiced.result.total &&
        practiced.result.fixes.every((f) => f.used) &&
        !!seenByClaude.at(-1)?.at(-1)?.includes("Practice attempt") &&
        !!seenByClaude.at(-1)?.at(-1)?.includes("used the correction"),
      "tutor call: Try it — the next thing said is scored against the better version, then the tutor reacts and carries on",
      practiced,
    );

    // Settings during the call: corrections out loud, a slower tutor (and remembered).
    call.text(JSON.stringify({ type: "prefs", corrections: "direct", pace: "slow" }));
    // "Say it simpler": the last line again, in simpler words.
    const repliesBefore = systems.length;
    await wait(30);
    call.text(JSON.stringify({ type: "simpler" }));
    await wait(120);
    ok(
      systems.length > repliesBefore &&
        !!seenByClaude.at(-1)?.at(-1)?.includes("simpler words") &&
        systems.at(-1)!.includes("Quick fix") &&
        systems.at(-1)!.includes("very short sentences") &&
        paces.at(-1) === "slow" &&
        (savedSettings as TutorSettings | null)?.corrections === "direct",
      "tutor call: settings change mid-call (direct corrections, slower voice) and “say it simpler” re-says the last line",
    );

    // Hang up (the last answer was in a noisy room: no corrections or sound advice for it).
    handlers!.onSegment({ text: "Sorry, one more thing about the launch.", assessment: speech("Sorry one more thing about the launch", 0.2, 4) });
    call.text(JSON.stringify({ type: "end" }));
    await wait(900);
    const ended = msgs.find((m) => m.type === "ended");
    const f = finished as FinishInput | null;
    const order = f?.turns.map((t) => t.who).join(",");
    ok(
      ended?.type === "ended" &&
        ended.report === false &&
        closed === 1 &&
        !!f &&
        f.turns.filter((t) => t.who === "you" && !t.practice).length === 3 &&
        f.turns.some((t) => t.practice) &&
        !!order?.startsWith("tutor,you,tutor,you,tutor"),
      "tutor call: hanging up measures the last answer, closes, and saves the conversation in order (short calls get no report)",
      order,
    );
    ok(
      !!f && f.turns.some((t) => t.who === "tutor" && t.interrupted) && f.assessments.length === 3,
      "tutor call: an interrupted line is marked, and every answer's measurements go to saving",
    );
    const noisy = f?.turns.filter((t) => t.who === "you" && t.feedback).at(-1)?.feedback;
    ok(
      !!noisy && noisy.clear === false && noisy.fixes.length === 0 && noisy.pronunciation === null && noisy.weak.length === 0 && !!noisy.tip?.includes("couldn't hear"),
      "tutor call: an answer too noisy to judge gets no corrections or sound advice, and says why",
      noisy && { clear: noisy.clear, tip: noisy.tip },
    );

    // Refusals.
    const refuse = async (start: object, patch: Partial<TutorDeps>) => {
      const out: TutorServerMessage[] = [];
      const c = new TutorCall((m) => out.push(m), () => {}, () => {}, { ...deps, ...patch });
      c.text(JSON.stringify(start));
      await wait(20);
      return out.find((m) => m.type === "error");
    };
    const bad = await refuse({ type: "start", token: "bad", topic: "daily" }, {});
    const off = await refuse({ type: "start", token: "good", topic: "daily" }, { features: () => ({ voice: true, scoring: false, coach: true }) });
    const limit = await refuse({ type: "start", token: "good", topic: "daily" }, { prepare: async () => ({ error: "limit" as const }) });
    const unknown = await refuse({ type: "start", token: "good", topic: "nope" }, {});
    ok(
      bad?.type === "error" && bad.error === "unauthorized" && off?.type === "error" && off.error === "not-configured" && limit?.type === "error" && limit.error === "limit" && unknown?.type === "error" && unknown.error === "bad-request",
      "tutor call: refuses a bad sign-in, a server without speech scoring, no time left today, an unknown topic",
    );
    ok(
      TutorClientMessageSchema.safeParse({ type: "start", token: "t", topic: "daily" }).success && !TutorClientMessageSchema.safeParse({ type: "dance" }).success,
      "tutor call: client messages are validated",
    );

    // Accent coaching on: a missed TH makes the reply a drill, scored against its words.
    {
      const out: TutorServerMessage[] = [];
      let h: ConversationHandlers | null = null;
      let done: FinishInput | null = null;
      const told: string[] = [];
      const refs: string[] = [];
      const th = coachTargets({ ...learner, sounds: {}, profile: { ...learner.profile!, nativeLanguage: "hi" } } as AppState);
      const c = new TutorCall((m) => out.push(m), () => {}, () => {}, {
        ...deps,
        converse: (x) => {
          h = x;
          return { write: () => {}, close: () => {} };
        },
        reply: async (system, messages, onText) => {
          told.push(messages.at(-1)?.content ?? "");
          const text = "Got it. Let's try that.";
          onText(text);
          return text;
        },
        score: async (_wav, reference) => (refs.push(reference), speech(reference.replace(/,/g, ""))),
        prepare: async (_userId, topic) => ({
          callId: "call-accent",
          ctx: {
            learner: "Sam",
            topic,
            details: null,
            plan: { ...planNextCall(planInput([])), sounds: th },
            notes: [],
            goal: null,
            level: null,
            minutes: 5,
            settings: { ...DEFAULT_SETTINGS, accent: true },
            soundLevels: {},
          },
          maxSeconds: 300,
          focusArea: null,
        }),
        finish: async (input) => {
          done = input;
        },
      });
      c.text(JSON.stringify({ type: "start", token: "good", topic: "daily" }));
      await wait(60);
      c.binary(new ArrayBuffer(64_000));
      h!.onSegment({ text: "Yesterday I work on the new app.", assessment: speech("Yesterday I work on the new app.") });
      await wait(120);
      const coached = told.find((t) => t.includes("Accent coaching: in “work”"));
      const early = out.some((m) => m.type === "practice");
      // The coaching line finishes playing on the device: now it's the learner's turn.
      const coachLine = out.filter((m): m is Extract<TutorServerMessage, { type: "tutor" }> => m.type === "tutor" && m.done).at(-1);
      c.text(JSON.stringify({ type: "played", id: coachLine?.id ?? 0 }));
      await wait(20);
      const drill = out.find((m) => m.type === "practice");
      ok(
        !!coached && coached.includes("it sounded like T") && !early && drill?.type === "practice" && drill.sound?.target === "th-sounds" && drill.sound.words[0] === "work",
        "accent call: a clear miss of today's sound turns the reply into a quick drill, which starts once the tutor has finished coaching",
        { coached, early, drill },
      );
      const fb0 = out.filter((m): m is Extract<TutorServerMessage, { type: "feedback" }> => m.type === "feedback" && m.feedback.turn === 0).at(-1);
      ok(
        fb0?.feedback.sounds?.[0]?.target === "th-sounds" && fb0.feedback.sounds[0].missed[0]?.word === "work",
        "accent call: each answer shows how today's sounds came out",
        fb0?.feedback.sounds,
      );
      const words = drill?.type === "practice" ? drill.sound!.words.join(" ") : "";
      h!.onSegment({ text: words, assessment: speech(words) });
      await wait(150);
      const res = out.find((m) => m.type === "practiced");
      const sound = res?.type === "practiced" ? res.result?.sound : undefined;
      ok(
        refs.length === 1 && refs[0] === (drill?.type === "practice" ? drill.sound!.words.join(", ") : "") && !!sound?.scripted && sound.words.filter((x) => !x.ok).length === 1 && !!told.at(-1)?.startsWith("(Sound practice for TH sounds."),
        "accent call: the attempt is scored against the drill words, word by word, and the tutor reacts to how it went",
        { refs, sound: sound?.words, told: told.at(-1) },
      );
      const coachMsgs = out.filter((m): m is Extract<TutorServerMessage, { type: "coach" }> => m.type === "coach");
      const liveTh = coachMsgs.at(-1)?.coach.sounds.find((x) => x.id === "th-sounds");
      ok(
        coachMsgs[0]?.coach.on === true && coachMsgs[0].coach.sounds.map((x) => x.id).join() === "v-w-b,th-sounds" && (liveTh?.drills ?? 0) >= 1 && liveTh?.call === 82 && liveTh.count === 7,
        "accent call: the app gets today's sounds live, with the call's score and drills so far",
        liveTh,
      );
      c.text(JSON.stringify({ type: "drill", target: "v-w-b", word: null }));
      await wait(20);
      const asked = out.filter((m) => m.type === "practice").at(-1);
      c.text(JSON.stringify({ type: "retry-cancel" }));
      c.text(JSON.stringify({ type: "prefs", accent: false }));
      await wait(20);
      ok(
        asked?.type === "practice" && asked.sound?.target === "v-w-b" && out.filter((m) => m.type === "coach").at(-1)?.type === "coach" && (out.filter((m) => m.type === "coach").at(-1) as { coach: { on: boolean } }).coach.on === false,
        "accent call: the learner can practise any sound with a tap, and turn coaching off mid-call",
      );
      c.text(JSON.stringify({ type: "end" }));
      await wait(900);
      const finishedCall = done as FinishInput | null;
      const report = finishedCall ? accentReport({ turns: finishedCall.turns, plan: finishedCall.ctx.plan }) : [];
      ok(
        report[0]?.id === "th-sounds" && report[0].drills.length === 1 && (finishedCall?.assessments.length ?? 0) >= 2,
        "accent call: the report has the sound with its drill, and the drill counts toward accent progress",
        report[0],
      );
    }
    void TUTOR;
  })();
}
