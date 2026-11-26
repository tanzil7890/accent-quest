import { normalize, scorePhrase, scoreWord, scoreIntonation } from "@accent-quest/core/scoring";
import { detectPitch, analyzeContour, type PitchPoint } from "@accent-quest/core/pitch";
import { evaluateLevel } from "@accent-quest/core/mastery";
import { LEVELS } from "@accent-quest/core/curriculum";
import { buildLevelSession, isSpeaking } from "@accent-quest/core/session";
import type { AppState, SessionRecord, Track } from "@accent-quest/core/types";
import { parseAzureResult, assessWord, assessPhrase, assessIntonation, assessTalk, findIssues } from "@accent-quest/core/assessment";
import { SOUNDS, fixFor } from "@accent-quest/core/phonemes";
import { applySession, emptyState, ProgressError } from "@accent-quest/core/progress";
import { createPcm16Resampler } from "@accent-quest/core/resample";
import { CoachRequestSchema } from "@accent-quest/core/coach-types";
import { phonemeStats } from "@accent-quest/core/assessment";
import { BANK, BANK_BY_ID, bankItems } from "@accent-quest/core/bank";
import { resolveExercise, exerciseText } from "@accent-quest/core/catalog";
import { buildPlan, buildProfile } from "@accent-quest/core/plan";
import { focusTargets, linearUpdate, nextMastery, observe, RATE } from "@accent-quest/core/targets";
import { pickFresh } from "@accent-quest/core/session";
import { adaptCheckup, buildCheckupSession } from "@accent-quest/core/checkups";
import { blockingLevel, currentLevel, levelStatus, planOrder } from "@accent-quest/core/mastery";
import { LEVEL_BY_ID } from "@accent-quest/core/curriculum";
import { TARGET_BY_ID as TARGET_BY_ID_LOOKUP } from "@accent-quest/core/targets";
import type { ItemResult } from "@accent-quest/core/progress";
import { isLowQuality, mergeAssessments, rhythmOf, speechMetrics, type Assessment } from "@accent-quest/core/assessment";
import { applyRules, checkSeries, methodSequence, newFocusState, stageOf, trendPerWeek } from "@accent-quest/core/rules";
import { buildCheckup, weeklyVersion } from "@accent-quest/core/checkups";
import { buildBoosterSession } from "@accent-quest/core/session";
import { buildWeeklyReport, checkupDue, nextSteps } from "@accent-quest/core/report";
import { WORD_BANK } from "@accent-quest/core/wordbank";
import { expectedPattern, isMinimalPair, stressPattern, targetHits } from "../src/server/phonetics";
import { verifySentence } from "../src/server/content";
import type { SpeechProfile, GeneratedItem } from "@accent-quest/core/types";
import { PACKS, packFor } from "@accent-quest/core/packs";
import { reviewsDue, scheduleReviews, REVIEW_DAYS } from "@accent-quest/core/rules";
import { buildRoleplaySession, buildStorySession, nextStoryChapter, packNote, reviewItems } from "@accent-quest/core/session";
import { SCENARIOS } from "@accent-quest/core/roleplay";
import { summarizeTeam } from "@accent-quest/core/team";
import { pronounce, unknownWords as unknown } from "../src/server/phonetics";
import { findWords, markTranscript, paceScore, fillerScore, hedgeScore, endingScore, scoreSpeaking, keptMeaning, AREA } from "@accent-quest/core/speaking";
import { CONFIDENT_LEVELS, CONFIDENT_AREAS, ROLES } from "@accent-quest/core/confident";
import { buildSpeakingCheck, speakingCheckDue } from "@accent-quest/core/checkups";
import { accentChecks } from "@accent-quest/core/rules";
import { scenariosFor } from "@accent-quest/core/roleplay";
import { ProfilePatchSchema, ItemResultSchema } from "@accent-quest/core/contract";
import { graduatedLevels, reviewableLevels } from "@accent-quest/core/mastery";
import { confidentMaterialFor, buildReviewSession, REVIEW_MAX_ANSWERS } from "@accent-quest/core/session";
import { CONFIDENT_METHODS, CONFIDENT_ALT_TIPS, spokenText } from "@accent-quest/core/confident";
import { pausesAtMarks } from "@accent-quest/core/speaking";
import { boostersDue } from "@accent-quest/core/rules";
import { SpeechClientMessageSchema, SpeechTaskSchema, type SpeechServerMessage, type SpeechTask } from "@accent-quest/core/contract";
import { createPitchTracker } from "@accent-quest/core/pitch";
import { pcm16ToFloat32 } from "@accent-quest/core/resample";
import { speechTaskFor } from "@accent-quest/core/speech-task";
import { SpeechSession, type SpeechDeps } from "../src/speech/session";
import type { RecognitionOutcome, RecognizeOptions } from "../src/speech/azure";
import { wavFile } from "../src/speech/wav";
import { readFileSync } from "node:fs";
import { adaptLesson, buildLesson, type Lesson } from "@accent-quest/core/lessons";
import { actionFor, homeView, levelView, options, planView, practiceView, progressView, roleplayList } from "@accent-quest/core/views";
import { currentLevel as currentLevelOf } from "@accent-quest/core/mastery";
import { CONFIDENT_LEVELS as CC_LEVELS } from "@accent-quest/core/confident";
import { buildWeeklyReport as weeklyReportOf } from "@accent-quest/core/report";
import { LessonRequestSchema, type LessonRequest } from "@accent-quest/core/contract";
import { schemaErrors } from "./schema-check";
import { buildSchemas, SCHEMAS_FILE } from "./build-schemas";
import { at, day, lessonOf, resultsFor, sampleLearners } from "./sample-learner";
import { sampleTutor } from "./sample-tutor";
import { SWIFT_OPENAPI, swiftOpenapiText } from "./export-swift";
import { openapiDocument } from "../src/openapi";
import { clerkAuthenticator, partyAllowed } from "../src/auth";
import { tutorChecks } from "./tutor-check";
import { voiceChecks } from "./voice-check";

let fails = 0;
const ok = (cond: boolean, msg: string, extra?: unknown) => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`, extra !== undefined ? JSON.stringify(extra) : "");
  if (!cond) fails++;
};

// normalisation
ok(normalize("I'm gonna grab some coffee.").join(" ") === normalize("I am going to grab some coffee").join(" "), "gonna == going to");
ok(normalize("Bob's got 2 jobs!").join(" ") === normalize("bobs got two jobs").join(" "), "possessive + digits", normalize("Bob's got 2 jobs!"));
ok(normalize("Hi, I’d like a latte").join(" ") === "hi i would like a latte", "curly apostrophe contraction", normalize("Hi, I’d like a latte"));

// phrases
const p1 = scorePhrase("I think this is the third Thursday.", [{ transcript: "I sink this is the third Thursday", confidence: 0.9 }]);
ok(p1.score >= 80 && p1.score < 90 && p1.words!.find((w) => w.word === "think")?.status === "wrong", "TH miss flagged", { s: p1.score, w: p1.words, m: p1.message });
const p2 = scorePhrase("Can I get a bottle of water?", [{ transcript: "can I get a bottle of water", confidence: 0.95 }]);
ok(p2.score >= 98, "perfect phrase", p2.score);
const p3 = scorePhrase("I'm gonna grab some coffee.", [{ transcript: "I'm going to grab some coffee", confidence: 0.93 }]);
ok(p3.score >= 98 && p3.words!.every((w) => w.status === "ok"), "reduction accepted", { s: p3.score, w: p3.words });
const p4 = scorePhrase("Park the car in the yard.", [{ transcript: "pack the cat in the", confidence: 0.6 }]);
ok(p4.score < 55, "poor phrase low", { s: p4.score, m: p4.message, w: p4.words });
const p5 = scorePhrase("Please sit in this seat.", [{ transcript: "", confidence: 0 }]);
ok(p5.score === 0, "empty transcript");

// words
ok(scoreWord("sheep", "ship", [{ transcript: "ship", confidence: 0.9 }]).score === 10, "minimal pair confusion = 10");
ok(scoreWord("sheep", "ship", [{ transcript: "Sheep", confidence: 0.92 }]).score >= 95, "minimal pair correct");
ok(scoreWord("sheep", "ship", [{ transcript: "cheap", confidence: 0.8 }, { transcript: "sheep", confidence: 0.5 }]).score === 65, "only in alt = 65");
ok(scoreWord("berry", "very", [{ transcript: "bury", confidence: 0.8 }]).score >= 90, "homophone accepted (bury->berry)");
ok(scoreWord("walked", "walk", [{ transcript: "walk", confidence: 0.8 }]).score === 10, "dropped -ed caught");

// pitch detector on synthetic voiced signal (fundamental + harmonics)
const sr = 48000;
const synth = (f0: number) => {
  const b = new Float32Array(2048);
  for (let i = 0; i < b.length; i++) {
    const t = i / sr;
    b[i] = 0.3 * Math.sin(2 * Math.PI * f0 * t) + 0.18 * Math.sin(2 * Math.PI * 2 * f0 * t) + 0.08 * Math.sin(2 * Math.PI * 3 * f0 * t);
  }
  return b;
};
for (const f0 of [95, 140, 220, 310]) {
  const f = detectPitch(synth(f0), sr);
  ok(f !== null && Math.abs(f - f0) / f0 < 0.03, `detectPitch ${f0}Hz`, f && Math.round(f));
}
ok(detectPitch(new Float32Array(2048), sr) === null, "silence -> null");
const noise = new Float32Array(2048).map(() => (Math.random() - 0.5) * 0.4);
ok(detectPitch(noise, sr) === null, "noise -> null");

// contours
const contour = (fn: (x: number) => number, n = 40): PitchPoint[] =>
  Array.from({ length: n }, (_, i) => ({ t: i * 40, f: fn(i / (n - 1)) }));
const rise = analyzeContour(contour((x) => (x < 0.75 ? 160 + Math.sin(x * 9) * 6 : 160 + (x - 0.75) * 4 * 70)));
ok(rise.pattern === "rise", "rising question", { p: rise.pattern, d: rise.delta });
const fall = analyzeContour(contour((x) => (x < 0.7 ? 200 + Math.sin(x * 9) * 8 : 200 - (x - 0.7) * 3.3 * 70)));
ok(fall.pattern === "fall", "falling statement", { p: fall.pattern, d: fall.delta });
const flat = analyzeContour(contour((x) => 170 + Math.sin(x * 20) * 3));
ok(flat.pattern === "flat", "flat", { p: flat.pattern, d: flat.delta });
const octave = analyzeContour(contour((x) => (Math.round(x * 39) % 9 === 4 ? 340 : x < 0.75 ? 170 : 170 + (x - 0.75) * 4 * 60)));
ok(octave.pattern === "rise", "rise with octave glitches", { p: octave.pattern, d: octave.delta });
ok(analyzeContour(contour(() => 150, 5)).pattern === "unknown", "too short -> unknown");
const into = scoreIntonation("Are you coming?", "rise", [{ transcript: "are you coming", confidence: 0.9 }], rise);
ok(into.score >= 95, "intonation good", into.score);
const into2 = scoreIntonation("Are you coming?", "rise", [{ transcript: "are you coming", confidence: 0.9 }], fall);
ok(into2.score < 50, "intonation wrong direction", into2.score);

// sessions
const lvl = LEVELS[0];
for (let k = 0; k < 20; k++) {
  const s = buildLevelSession(lvl, "practice");
  const non = s.filter((i) => !isSpeaking(i.ex)).length;
  if (s.length !== 8 || non > 3 || new Set(s.map((i) => i.ex.id)).size !== 8) { ok(false, "session composition", { len: s.length, non }); break; }
}
ok(true, "20 practice sessions: 8 unique items, <=3 non-speaking");
for (const l of LEVELS) {
  const ex = buildLevelSession(l, "exam");
  if (ex.length !== 10) ok(false, `exam size for ${l.id}`, ex.length);
}
ok(true, "exam sessions have 10 items for every level");

// mastery
const mk = (day: string, score: number, mode: "practice" | "exam" = "practice", passed?: boolean): SessionRecord => ({
  id: day + score + mode, at: day + "T10:00:00Z", day, mode, levelId: lvl.id, score, xp: 0, items: 8, passed,
});
const base = (sessions: SessionRecord[]): AppState => ({
  version: 1, profile: null, xp: 0, streak: { current: 0, best: 0, lastDay: null }, days: {}, skills: {}, reviews: [],
  levels: { [lvl.id]: { sessions, graduatedAt: null } }, sounds: {}, speech: null, seen: {},
  checks: [], focus: {}, events: [], content: [], trouble: [], boosters: [],
});
let r = evaluateLevel(base([mk("2026-10-01", 60), mk("2026-10-01", 72), mk("2026-10-01", 74)]), lvl);
ok(!r.examUnlocked && r.checks.find((c) => c.id === "days")!.met === false, "same-day practice doesn't unlock exam", r.checks.map((c) => c.met));
r = evaluateLevel(base([mk("2026-10-01", 60), mk("2026-10-01", 72), mk("2026-10-02", 74)]), lvl);
ok(r.examUnlocked && r.improvement === 13, "improved over 2 days unlocks exam", { imp: r.improvement, avg: r.recentAvg });
r = evaluateLevel(base([mk("2026-10-01", 68), mk("2026-10-01", 71), mk("2026-10-02", 72)]), lvl);
ok(!r.examUnlocked && !r.checks.find((c) => c.id === "improvement")!.met, "passing but not improving stays locked", { imp: r.improvement });
r = evaluateLevel(base([mk("2026-10-01", 93), mk("2026-10-01", 91), mk("2026-10-02", 94)]), lvl);
ok(r.examUnlocked, "strong start path unlocks", r.checks.map((c) => c.label));
r = evaluateLevel(base([mk("2026-10-01", 86), mk("2026-10-01", 89), mk("2026-10-02", 91)]), lvl);
ok(r.examUnlocked && r.checks[3].label.includes("90%"), "baseline 86 only needs 90 (capped target)", { avg: r.recentAvg, label: r.checks[3].label });
r = evaluateLevel(base([mk("2026-10-01", 95), mk("2026-10-01", 90), mk("2026-10-02", 91)]), lvl);
ok(!r.examUnlocked, "strong starter who slips below baseline stays locked", { avg: r.recentAvg, label: r.checks[3].label });
r = evaluateLevel(base([mk("2026-10-01", 60), mk("2026-10-01", 72), mk("2026-10-02", 74), mk("2026-10-02", 70, "exam", false)]), lvl);
ok(!r.examUnlocked && r.needsPracticeBeforeRetake, "failed exam requires more practice");
r = evaluateLevel(base([mk("2026-10-01", 60), mk("2026-10-01", 72), mk("2026-10-02", 74), mk("2026-10-02", 70, "exam", false), mk("2026-10-03", 80)]), lvl);
ok(r.examUnlocked, "practice after failed exam re-unlocks", { avg: r.recentAvg });
const st2: AppState = { ...base([]), levels: {} };
ok(evaluateLevel(st2, LEVELS[1]).status === "locked" && evaluateLevel(st2, LEVELS[0]).status === "active", "only level 1 open initially");


// ---------- Azure pronunciation assessment ----------
// The "hello" sample from Microsoft's docs: /ɛ/ scored 47, most likely heard as /ə/.
const helloDoc = {
  RecognitionStatus: 0, DisplayText: "Hello.",
  NBest: [{
    Confidence: 0.975, Lexical: "hello", Display: "Hello.",
    PronunciationAssessment: { AccuracyScore: 100, FluencyScore: 100, CompletenessScore: 100, PronScore: 100 },
    Words: [{
      Word: "hello", PronunciationAssessment: { AccuracyScore: 99, ErrorType: "None" },
      Phonemes: [
        { Phoneme: "h", PronunciationAssessment: { AccuracyScore: 98, NBestPhonemes: [{ Phoneme: "h", Score: 100 }] } },
        { Phoneme: "ɛ", PronunciationAssessment: { AccuracyScore: 47, NBestPhonemes: [{ Phoneme: "ə", Score: 100 }, { Phoneme: "l", Score: 52 }] } },
        { Phoneme: "l", PronunciationAssessment: { AccuracyScore: 100, NBestPhonemes: [{ Phoneme: "l", Score: 100 }] } },
        { Phoneme: "oʊ", PronunciationAssessment: { AccuracyScore: 100, NBestPhonemes: [{ Phoneme: "oʊ", Score: 100 }] } },
      ],
    }],
  }],
};
const hello = parseAzureResult(JSON.stringify(helloDoc))!;
ok(hello.pron === 100 && hello.prosody === null && hello.words[0].phonemes[1].heard === "ə", "parse Microsoft sample (ɛ heard as ə)", hello.words[0].phonemes[1]);
ok(findIssues(hello)[0]?.expected === "ɛ" && findIssues(hello)[0]?.heard === "ə", "issue extracted from NBest phonemes", findIssues(hello));

const wordJson = (word: string, phonemes: [string, number, string?][], acc: number, lexical = word) => ({
  NBest: [{
    Lexical: lexical, Display: lexical,
    PronunciationAssessment: { AccuracyScore: acc, FluencyScore: 95, CompletenessScore: 100, ProsodyScore: 88, PronScore: acc },
    Words: [{ Word: word, PronunciationAssessment: { AccuracyScore: acc, ErrorType: acc < 60 ? "Mispronunciation" : "None" },
      Phonemes: phonemes.map(([p, sc, heard]) => ({ Phoneme: p, PronunciationAssessment: { AccuracyScore: sc, NBestPhonemes: [{ Phoneme: heard ?? p, Score: 100 }] } })) }],
  }],
});
const sheepGood = assessWord("sheep", "ship", parseAzureResult(wordJson("sheep", [["ʃ", 98], ["i", 95], ["p", 97]], 96))!);
ok(sheepGood.score === 96 && sheepGood.engine === "azure" && sheepGood.subscores === undefined, "azure word: good attempt, no misleading breakdown", sheepGood);
const sheepAsShip = assessWord("sheep", "ship", parseAzureResult(wordJson("sheep", [["ʃ", 97], ["i", 22, "ɪ"], ["p", 96]], 55, "ship"))!);
ok(sheepAsShip.score <= 35 && sheepAsShip.message.includes("ship"), "azure word: heard as the minimal pair", sheepAsShip.message);
const sheepVowel = assessWord("sheep", "ship", parseAzureResult(wordJson("sheep", [["ʃ", 97], ["i", 40, "ɪ"], ["p", 96]], 62))!);
ok(sheepVowel.message === "In “sheep”, your long EE sounded like the short I in “sit”." && sheepVowel.details?.[0]?.fix?.includes("stretch the sound longer") === true && sheepVowel.details?.[0]?.ipa === "/i/ → /ɪ/", "azure word: plain-language vowel feedback with a targeted fix", sheepVowel.details);

const thinkJson = {
  NBest: [{
    Display: "I sink this is the third Thursday.",
    PronunciationAssessment: { AccuracyScore: 78, FluencyScore: 90, CompletenessScore: 100, ProsodyScore: 81, PronScore: 80 },
    Words: [
      { Word: "i", PronunciationAssessment: { AccuracyScore: 99, ErrorType: "None" }, Phonemes: [] },
      { Word: "think", PronunciationAssessment: { AccuracyScore: 41, ErrorType: "Mispronunciation" },
        Phonemes: [{ Phoneme: "θ", PronunciationAssessment: { AccuracyScore: 12, NBestPhonemes: [{ Phoneme: "s", Score: 100 }] } },
                   { Phoneme: "ɪ", PronunciationAssessment: { AccuracyScore: 92, NBestPhonemes: [{ Phoneme: "ɪ", Score: 100 }] } }] },
      { Word: "this", PronunciationAssessment: { AccuracyScore: 95, ErrorType: "None" }, Phonemes: [] },
      { Word: "is", PronunciationAssessment: { AccuracyScore: 97, ErrorType: "None" }, Phonemes: [] },
      { Word: "the", PronunciationAssessment: { AccuracyScore: 0, ErrorType: "Omission" }, Phonemes: [] },
      { Word: "um", PronunciationAssessment: { AccuracyScore: 0, ErrorType: "Insertion" }, Phonemes: [] },
      { Word: "third", PronunciationAssessment: { AccuracyScore: 90, ErrorType: "None" }, Phonemes: [] },
      { Word: "thursday", PronunciationAssessment: { AccuracyScore: 88, ErrorType: "None", Feedback: { Prosody: { Intonation: { ErrorTypes: ["Monotone"] } } } }, Phonemes: [] },
    ],
  }],
};
const think = assessPhrase("I think this is the third Thursday.", parseAzureResult(thinkJson)!);
const marks = Object.fromEntries(think.words!.map((w) => [w.word, w]));
ok(think.score === 80 && marks["think"].status === "wrong" && marks["think"].note === "TH sounded like S", "azure phrase: TH→S flagged on the word in plain words", marks["think"]);
ok(marks["the"].status === "missed" && marks["Thursday."].status === "ok" && marks["I"].status === "ok", "azure phrase: omission marked, insertion ignored, punctuation kept", think.words);
ok(think.message === "In “think”, your TH sounded like the S in “see”.", "azure phrase: worst sound error leads the feedback", think.message);
ok(!!think.details?.[0]?.fix?.includes("tongue between your teeth") && think.issues?.[0] === "“think”: TH (/θ/) sounded like S (/s/)", "fix tip for learner, precise IPA for the coach", { fix: think.details?.[0]?.fix, coach: think.issues?.[0] });

// ---------- plain-language sound guide ----------
// Every phoneme in Azure's en-US IPA set must have a name, example and tip.
const AZURE_EN_US = ["i","ɪ","eɪ","ɛ","æ","ɑ","ɔ","ʊ","oʊ","u","ʌ","aɪ","aʊ","ɔɪ","ju","ə","ɪɹ","ɛɹ","ʊɹ","aɪɹ","aʊɹ","ɔɹ","ɑɹ","ɝ","ɚ","w","j","p","b","t","d","k","g","m","n","ŋ","f","v","θ","ð","s","z","ʃ","ʒ","h","tʃ","dʒ","l","ɹ"];
const missingSounds = AZURE_EN_US.filter((p) => !SOUNDS[p]?.name || !SOUNDS[p]?.example || !SOUNDS[p]?.how);
ok(missingSounds.length === 0, `all ${AZURE_EN_US.length} Azure en-US sounds have plain names, examples and tips`, missingSounds);
ok(!!SOUNDS["ɡ"] && !!SOUNDS["r"], "alternative IPA spellings (ɡ, r) covered");
ok(fixFor("θ", "s")!.includes("sink") && fixFor("ʌ", "oʊ")!.includes("Don't round") && fixFor("ŋ") === SOUNDS["ŋ"].how, "pair-specific fixes, with per-sound fallback");
// No learner-facing text may contain raw IPA slashes; only the optional ipa field does.
const ipaInText = [sheepGood, sheepAsShip, sheepVowel, think].flatMap((r) => [r.message, ...(r.details ?? []).flatMap((d) => [d.what, d.fix ?? ""]), ...(r.words ?? []).map((w) => w.note ?? "")]).filter((t) => /\/[^\s/]+\//.test(t));
ok(ipaInText.length === 0, "no IPA symbols in learner-facing feedback", ipaInText);
const sheepSwap = assessWord("sheep", "ship", parseAzureResult(wordJson("sheep", [["ʃ", 97], ["i", 45, "ɪ"], ["p", 96]], 82))!);
ok(sheepSwap.score === 55 && sheepGood.score === 96, "swapped sound in a word drill is capped (82 → 55), clean attempts unaffected", { swapped: sheepSwap.score, clean: sheepGood.score });
// Consonant position wording when no substitute sound was detected.
const tEnd = assessWord("seat", "sit", parseAzureResult(wordJson("seat", [["s", 95], ["i", 92], ["t", 35]], 70))!);
ok(tEnd.message === "Make the T at the end of “seat” clearer.", "position-aware consonant feedback", tEnd.message);
ok(think.issues?.length === 2 && !!think.issues[1]?.includes("skipped"), "azure phrase: skipped word still reported", think.issues);
const monotone = parseAzureResult(thinkJson)!;
const flatTone = assessIntonation("I think this is the third Thursday.", "fall", monotone, { pattern: "unknown", delta: 0, contour: [] });
ok(flatTone.intonation?.pattern === "flat" && flatTone.score < think.score, "azure monotone fills in when pitch tracking fails", { p: flatTone.intonation?.pattern, s: flatTone.score });
ok(parseAzureResult("not json") === null && parseAzureResult({ NBest: [] }) === null, "bad azure payloads are rejected safely");

// ---------- resampler ----------
for (const rate of [44100, 48000, 96000]) {
  const resample = createPcm16Resampler(rate);
  let total = 0;
  let peak = 0;
  for (let f = 0; f < 50; f++) {
    const frame = new Float32Array(2048).map((_, i) => 0.5 * Math.sin((2 * Math.PI * 200 * (f * 2048 + i)) / rate));
    const out = resample(frame);
    total += out.length;
    for (const v of out) peak = Math.max(peak, Math.abs(v));
  }
  const expected = (50 * 2048 * 16000) / rate;
  ok(Math.abs(total - expected) <= 2 && peak > 14000 && peak < 17000, `resample ${rate}→16k keeps length and level`, { total, expected: Math.round(expected), peak });
}

// ---------- coach request validation ----------
ok(CoachRequestSchema.safeParse({ level: { title: "TH Sounds", skill: "TH" }, mode: "practice", score: 72, items: [{ text: "think", score: 40, issues: ["“think”: /θ/ sounded like /s/"] }], weakSkills: [] }).success, "coach request accepts a session summary");
ok(!CoachRequestSchema.safeParse({ mode: "practice", score: 500, items: [], weakSkills: [] }).success, "coach request rejects junk");


// ---------- server-side progress rules (applySession) ----------
{
  const lvl = LEVELS[0];
  const ids = lvl.pool.map((e) => e.id);
  const start: AppState = { ...emptyState(), profile: { name: "T", language: "en", accent: "en-US", dailyGoal: 25, createdAt: "2026-01-01T00:00:00Z", nativeLanguage: null, englishGoal: null, field: null, orgSharing: null, tracks: ["accent"] as Track[], mainTrack: "accent" as Track, role: null } };
  const run = (st: AppState, day: string, mode: "practice" | "exam" | "review", scores: number[], levelId: string | null = lvl.id) =>
    applySession(st, { mode, levelId, results: scores.map((score, i) => ({ exerciseId: ids[i], score })) }, { now: new Date(day + "T10:00:00Z"), today: day, id: "s-" + day + "-" + mode + Math.random() });

  const a = run(start, "2026-03-01", "practice", [60, 60, 60]);
  ok(a.state.streak.current === 1 && a.outcome.record.score === 60 && a.state.xp === a.outcome.xpGained && a.outcome.goalJustReached, "first session: streak 1, XP added, daily goal reached", { xp: a.outcome.xpGained });
  const b = run(a.state, "2026-03-02", "practice", [80, 80, 80]);
  ok(b.state.streak.current === 2 && b.outcome.streakBefore === 1 && b.outcome.streakAfter === 2, "next day extends the streak");
  const c = run(b.state, "2026-03-05", "practice", [90, 90, 90]);
  ok(c.state.streak.current === 1 && c.state.streak.best === 2, "a missed day resets the streak but keeps the best");
  let threw = false;
  try { run(a.state, "2026-03-02", "exam", [100]); } catch (e) { threw = e instanceof ProgressError; }
  ok(threw, "exam rejected before it is unlocked");
  threw = false;
  try { run(start, "2026-03-02", "practice", [100], LEVELS[2].id); } catch (e) { threw = e instanceof ProgressError; }
  ok(threw, "practice on a locked level rejected");
  // Unlock the exam (baseline 60 → recent avg 90 on two days), then pass it.
  const ready = run(run(c.state, "2026-03-05", "practice", [92, 92]).state, "2026-03-06", "practice", [93, 93]);
  const exam = run(ready.state, "2026-03-06", "exam", [96, 96, 96]);
  ok(exam.outcome.graduated && !!exam.state.levels[lvl.id].graduatedAt && exam.outcome.xpGained >= 50, "passing an unlocked exam graduates the level (+50 XP bonus)", { xp: exam.outcome.xpGained });
  const rev = applySession(exam.state, { mode: "review", levelId: null, results: [{ exerciseId: ids[0], score: 80 }] }, { now: new Date("2026-03-07T10:00:00Z"), today: "2026-03-07", id: "r1" });
  ok(rev.state.reviews.length === 1 && rev.outcome.record.levelId === null && rev.state.skills[lvl.id].at(-1) === 80, "review sessions are recorded and feed skill history");
}


// ---------- personalization: per-sound tracking ----------
{
  // Azure-style result: "thick" said as "sick" (θ low), plus a W word.
  const az = parseAzureResult({ NBest: [{ Display: "Thick wet hands", PronunciationAssessment: { AccuracyScore: 70, FluencyScore: 90, CompletenessScore: 100, PronScore: 72 }, Words: [
    { Word: "thick", PronunciationAssessment: { AccuracyScore: 40, ErrorType: "Mispronunciation" }, Phonemes: [
      { Phoneme: "θ", PronunciationAssessment: { AccuracyScore: 20, NBestPhonemes: [{ Phoneme: "s", Score: 90 }] } },
      { Phoneme: "ɪ", PronunciationAssessment: { AccuracyScore: 90 } },
      { Phoneme: "k", PronunciationAssessment: { AccuracyScore: 95 } } ] },
    { Word: "wet", PronunciationAssessment: { AccuracyScore: 80, ErrorType: "None" }, Phonemes: [
      { Phoneme: "w", PronunciationAssessment: { AccuracyScore: 70 } },
      { Phoneme: "ɛ", PronunciationAssessment: { AccuracyScore: 85 } },
      { Phoneme: "t", PronunciationAssessment: { AccuracyScore: 50 } } ] },
    { Word: "hands", PronunciationAssessment: { AccuracyScore: 0, ErrorType: "Omission" }, Phonemes: [] },
  ] }] })!;
  const stats = phonemeStats(az);
  ok(stats.some((p) => p.p === "θ" && p.pos === "start" && p.s === 20) && stats.some((p) => p.p === "t" && p.pos === "end"), "phoneme stats keep sound, position and score", stats);
  const res: ItemResult = { exerciseId: "x", score: 72, phonemes: stats, tries: 1 };
  const obs = observe(res, { id: "x", kind: "phrase", text: "Thick wet hands" }, null);
  const th = obs.find((o) => o.target === "th-sounds");
  const end = obs.find((o) => o.target === "endings");
  ok(th?.score === 20 && th.weight === 0.5 && end?.score === 50 && !obs.some((o) => o.target === "word-stress"), "observations map sounds to areas (endings = last sound of 3+ sound words)", obs);
  ok(observe({ ...res, tries: 0 }, { id: "x", kind: "phrase", text: "" }, null).length === 0, "a skipped item says nothing about any sound");
  const browser = observe({ exerciseId: "x", score: 64, tries: 1 }, { id: "x", kind: "word", word: "think" }, "th-sounds");
  ok(browser.length === 1 && browser[0].target === "th-sounds" && browser[0].weight === 0.5, "without per-sound data, an item counts (half weight) for its own area", browser);
  const stressObs = observe({ exerciseId: "x", score: 100, tries: 1 }, { id: "x", kind: "stress", word: "hotel", syllables: ["ho", "tel"], stressed: 1 }, null);
  ok(stressObs.length === 1 && stressObs[0].target === "word-stress", "stress items measure word stress");

  const steps = [
    { score: 40, alpha: 0.3, check: true, context: "word" as const },
    { score: 80, alpha: 0.15, check: false, context: "sentence" as const },
    { score: 60, alpha: 0.075, check: false, context: "sentence" as const },
  ];
  const prev = { estimate: 70, baseline: 65, observations: 4, checks: 1, lastSeen: "2026-01-01T00:00:00Z" };
  const next = nextMastery(prev, steps, "2026-01-02T00:00:00Z")!;
  const { A, C } = linearUpdate(steps);
  let manual = 70;
  for (const st of steps) manual += st.alpha * (st.score - manual);
  ok(Math.abs(next.estimate - manual) < 1e-9 && Math.abs(A * 70 + C - manual) < 1e-9 && next.baseline === 65 && next.observations === 7 && next.checks === 2, "estimate update = A·old + C (what the database applies)", { manual, est: next.estimate });
  const first = nextMastery(undefined, [{ score: 50, alpha: 0.3, check: true, context: "word" }, { score: 70, alpha: 0.3, check: true, context: "word" }], "t")!;
  ok(Math.abs(first.estimate - 56) < 1e-9 && first.baseline === first.estimate, "first observation sets the estimate, then it moves", first);
}

// ---------- personalization: check-up bank ----------
{
  ok(new Set(BANK.map((b) => b.ex.id)).size === BANK.length && BANK.every((b) => resolveExercise(b.ex.id)?.source === "bank"), "bank ids are unique and resolvable");
  const lessonTexts = new Set(LEVELS.flatMap((l) => l.pool.map((e) => exerciseText(e).toLowerCase())));
  const reused = BANK.filter((b) => lessonTexts.has(exerciseText(b.ex).toLowerCase())).map((b) => exerciseText(b.ex));
  ok(reused.length === 0, "check-up material never repeats lesson material (measures transfer, not memory)", reused);
  const cu = buildCheckupSession(null);
  ok(cu.length === 13 && cu.filter((i) => i.section === "Read aloud").length === 3 && cu.filter((i) => i.adaptAfter).length === 1, "check-up: 3 sentences, 6 words, 2 stress, 2 melody", cu.map((i) => i.section));
  const cuHi = buildCheckupSession("hi");
  ok(cuHi.filter((i) => i.section === "Find the stress").length === 3, "Hindi speakers get an extra stress item (common difficulty)");
  // Answers: TH and V/W weak, others clean.
  const answers: ItemResult[] = cu.slice(0, 9).map((it) => {
    const area = BANK_BY_ID[it.ex.id].target;
    const weak = area === "th-sounds" || area === "v-w-b";
    return { exerciseId: it.ex.id, score: weak ? 45 : 95, tries: 1 };
  });
  const extra = adaptCheckup(answers, null);
  ok(extra.length === 2 && extra.every((e) => ["th-sounds", "v-w-b"].includes(BANK_BY_ID[e.ex.id].target!)), "check-up digs deeper where answers weren't clean", extra.map((e) => e.ex.id));
  const allClean = adaptCheckup(cu.slice(0, 9).map((it) => ({ exerciseId: it.ex.id, score: 97, tries: 1 })), null);
  ok(allClean.length === 0, "no extra words when everything was clean");
}

// ---------- personalization: profile, plan, unlocking ----------
const PROFILE_T = { name: "T", language: "en" as const, accent: "en-US" as const, dailyGoal: 50, createdAt: "2026-01-01T00:00:00Z", nativeLanguage: "hi", englishGoal: "work", field: null, orgSharing: null, tracks: ["accent"] as Track[], mainTrack: "accent" as Track, role: null as null };
// Azure-like answers: every item carries per-sound scores for the areas it contains.
const AREA_SOUND: Record<string, { p: string; pos: "start" | "mid" | "end" }> = {
  "tense-lax": { p: "ɪ", pos: "mid" }, "open-vowels": { p: "æ", pos: "mid" }, "american-r": { p: "ɹ", pos: "start" },
  "th-sounds": { p: "θ", pos: "start" }, "endings": { p: "t", pos: "end" }, "v-w-b": { p: "v", pos: "start" },
};
function checkupResults(scoreFor: (area: string | null) => number): ItemResult[] {
  return buildCheckupSession("hi").map((it) => {
    const area = BANK_BY_ID[it.ex.id].target;
    const areas = area === null ? Object.keys(AREA_SOUND) : AREA_SOUND[area] ? [area] : [];
    const phonemes = areas.map((a) => ({ ...AREA_SOUND[a], s: scoreFor(a), n: 2 }));
    return { exerciseId: it.ex.id, score: area ? scoreFor(area) : 85, tries: 1, engine: "azure" as const, phonemes };
  });
}
{
  const results = checkupResults((a) => (a === "th-sounds" ? 40 : a === "v-w-b" ? 55 : a === "tense-lax" ? 96 : a === "word-stress" ? 66 : 82));
  const profile = buildProfile("p1", "t", results.map((result) => ({ result, resolved: resolveExercise(result.exerciseId)! })));
  const plan = buildPlan("p1", "t", profile, { nativeLanguage: "hi", englishGoal: "work" });
  const soundsPhase = plan.order.filter((id) => LEVEL_BY_ID[id].phaseId === "sounds");
  ok(soundsPhase[0] === "th-sounds" && soundsPhase.at(-1) === "tense-lax", "weakest area first within its phase; strong area moves last", soundsPhase);
  ok(plan.testOut.includes("tense-lax") && !plan.testOut.includes("th-sounds"), "a 90+ area can be tested out", plan.testOut);
  ok(plan.order.at(-1) === "conversation" && plan.order.length === LEVELS.length && new Set(plan.order).size === LEVELS.length, "every level once; conversation stays last");
  ok(plan.order.indexOf("v-w-b") < plan.order.indexOf("flap-t"), "weak V/W comes before unmeasured flap T in its phase", plan.order);
  // TH 40 (×0.7) > stress 66 (×1.0, ×1.2 for a work goal) > V/W 55 (×0.8)
  ok(JSON.stringify(plan.focus) === JSON.stringify(["th-sounds", "word-stress", "v-w-b"]), "focus = top 3 below 80 by impact (goal-weighted)", plan.focus);
  ok(Object.keys(plan.reasons).length === LEVELS.length, "every level has a reason");

  const st: AppState = { ...emptyState(), profile: PROFILE_T, speech: { profile, plan } };
  const first = LEVEL_BY_ID["th-sounds"];
  ok(levelStatus(st, first) === "active" && currentLevel(st)?.id === "th-sounds", "plan's first level is open and current");
  ok(levelStatus(st, LEVEL_BY_ID["tense-lax"]) === "active" && evaluateLevel(st, LEVEL_BY_ID["tense-lax"]).examUnlocked, "test-out level is open with its exam unlocked straight away");
  const second = planOrder(st)[1];
  ok(levelStatus(st, second) === "locked" && blockingLevel(st, second)?.id === "th-sounds", "next level waits for the first", second.id);
  const graduated: AppState = { ...st, levels: { "th-sounds": { sessions: [], graduatedAt: "t" } } };
  ok(levelStatus(graduated, second) === "active", "graduating the first opens the next");
  // Test-out levels never block: graduate everything required before the last sound level.
  const lastSound = planOrder(st).filter((l) => l.phaseId === "sounds").at(-1)!;
  ok(lastSound.id === "tense-lax" && !blockingLevel(st, planOrder(st).find((l) => l.phaseId === "signature")!)?.id.includes("tense-lax"), "test-out levels don't block later levels");
  const failedTestOut: AppState = { ...st, levels: { "tense-lax": { sessions: [{ id: "e", at: "t", day: "2026-01-02", mode: "exam", levelId: "tense-lax", score: 70, xp: 0, items: 10, passed: false }], graduatedAt: null } } };
  ok(!evaluateLevel(failedTestOut, LEVEL_BY_ID["tense-lax"]).testOut && !evaluateLevel(failedTestOut, LEVEL_BY_ID["tense-lax"]).examUnlocked, "one test-out attempt; after that the normal road");
  const started: AppState = { ...st, levels: { "american-r": { sessions: [{ id: "p", at: "t", day: "2026-01-02", mode: "practice", levelId: "american-r", score: 70, xp: 0, items: 8 }], graduatedAt: null } } };
  ok(levelStatus(started, LEVEL_BY_ID["american-r"]) === "active", "a started level stays open even if a new plan moves it later");
  ok(levelStatus({ ...emptyState(), profile: PROFILE_T }, LEVELS[1]) === "locked", "without a check-up, the standard order applies");
}

// ---------- personalization: lessons carry weak areas, with fresh material ----------
{
  const st: AppState = {
    ...emptyState(),
    profile: PROFILE_T,
    sounds: {
      "th-sounds": { estimate: 48, baseline: 40, observations: 6, checks: 2, lastSeen: "t" },
      "v-w-b": { estimate: 62, baseline: 55, observations: 6, checks: 2, lastSeen: "t" },
      "tense-lax": { estimate: 88, baseline: 85, observations: 9, checks: 1, lastSeen: "t" },
      "endings": { estimate: 50, baseline: 50, observations: 2, checks: 0, lastSeen: "t" },
    },
  };
  ok(JSON.stringify(focusTargets(st).map((t) => t.id)) === JSON.stringify(["th-sounds", "v-w-b"]), "focus needs evidence and a score under 80", focusTargets(st).map((t) => t.id));
  const lvl = LEVELS[0];
  const items = buildLevelSession(lvl, "practice", st);
  const own = items.filter((i) => !i.role);
  const focusItems = items.filter((i) => i.role === "focus");
  const checks = items.filter((i) => i.role === "check");
  ok(own.length === 6 && focusItems.length === 2 && checks.length === 1 && own.every((i) => i.ex.id.startsWith(lvl.id + "-")), "lesson = 6 level items + 1 per weak area + 1 quick check", items.map((i) => i.ex.id));
  ok(
    focusItems.every((i) => { const r = resolveExercise(i.ex.id); return r?.target === i.area || r?.levelId === i.area; }) &&
      checks.every((i) => resolveExercise(i.ex.id)?.source !== "level"),
    "focus items practise the weak area; the check uses material that isn't in any lesson",
  );
  ok(items[items.length - 1].role === "check" && items.findIndex((i) => i.role === "focus") > 0, "focus items are spread through; the quick check closes the lesson");
  const examItems = buildLevelSession(lvl, "exam", st);
  ok(examItems.length === 10 && examItems.every((i) => !i.role), "exams stay pure: only the level's own items");
  const thLesson = buildLevelSession(LEVEL_BY_ID["th-sounds"], "practice", st);
  ok(!thLesson.some((i) => i.area === "th-sounds"), "no carry-in for the level you're already on");

  const now = Date.parse("2026-02-20T00:00:00Z");
  const pool = bankItems("pulse", "th-sounds").map((b) => b.ex);
  const seen: Record<string, string> = Object.fromEntries(pool.slice(0, 5).map((e, i) => [e.id, new Date(now - (i + 1) * 86400000).toISOString()]));
  ok(pickFresh(pool, seen, now, 1)[0].id === pool[5].id, "never-seen material is picked first");
  const allSeen = { ...seen, [pool[5].id]: new Date(now - 3600000).toISOString() };
  const fresh = pickFresh(pool, allSeen, now, 1)[0];
  ok(fresh.id === pool[4].id, "otherwise the least recently seen", fresh.id);
  const words = pickFresh(pool.filter((e) => e.kind === "word"), { [pool[0].id]: new Date(now - 6 * 86400000).toISOString(), [pool[1].id]: new Date(now - 86400000).toISOString() }, now, 1)[0];
  ok(words.id === pool[0].id, "a word may return after 5 days, a sentence after 14");
}

// ---------- personalization: saving sessions ----------
{
  const st: AppState = {
    ...emptyState(),
    profile: PROFILE_T,
    sounds: { "th-sounds": { estimate: 48, baseline: 40, observations: 6, checks: 2, lastSeen: "t" } },
  };
  const lvl = LEVELS[0];
  const items = buildLevelSession(lvl, "practice", st);
  const results: ItemResult[] = items.map((i) => ({ exerciseId: i.ex.id, score: i.role ? 30 : 90, tries: 1, check: i.role === "check" || undefined }));
  const out = applySession(st, { mode: "practice", levelId: lvl.id, results }, { now: new Date("2026-02-01T10:00:00Z"), today: "2026-02-01", id: "s1" });
  ok(out.outcome.record.score === 90 && out.outcome.record.items === items.length, "level score counts only the level's own items", out.outcome.record);
  ok(out.state.sounds["th-sounds"].estimate < 48 && out.effects.sounds.some((u) => u.target === "th-sounds" && u.context === "all" && u.checks === 1), "focus and check items update the weak area (check counts more)", out.state.sounds["th-sounds"]);
  ok(Object.keys(out.state.seen).length === new Set(items.map((i) => i.ex.id)).size, "every exercise is marked as seen");
  let threw = "";
  try {
    applySession(st, { mode: "exam", levelId: lvl.id, results: [{ exerciseId: "th-sounds-8", score: 99 }] }, { now: new Date(), today: "2026-02-01", id: "x" });
  } catch (e) { threw = (e as Error).message; }
  ok(threw.length > 0, "exams reject outside items", threw);
  threw = "";
  try {
    applySession(st, { mode: "practice", levelId: lvl.id, results: [{ exerciseId: "th-sounds-8", score: 99 }, { exerciseId: "v-w-b-8", score: 99 }, { exerciseId: lvl.pool[0].id, score: 99 }] }, { now: new Date(), today: "2026-02-01", id: "x" });
  } catch (e) { threw = (e as Error).message; }
  ok(threw.length > 0, "a lesson must be mostly its own level");
  threw = "";
  try {
    applySession(st, { mode: "practice", levelId: lvl.id, results: [{ exerciseId: bankItems("probe", "th-sounds")[0].ex.id, score: 99 }, ...lvl.pool.slice(0, 4).map((e) => ({ exerciseId: e.id, score: 80 }))] }, { now: new Date(), today: "2026-02-01", id: "x" });
  } catch (e) { threw = (e as Error).message; }
  ok(threw.length > 0, "check-up words can't be slipped into lessons");

  const cu = checkupResults((a) => (a === "th-sounds" ? 40 : 92));
  const done = applySession({ ...emptyState(), profile: PROFILE_T }, { mode: "checkup", levelId: null, results: cu }, { now: new Date("2026-02-01T10:00:00Z"), today: "2026-02-01", id: "c1" });
  ok(!!done.state.speech && done.state.speech.plan.order[0] === "th-sounds" && done.state.speech.profile.id === "c1", "a check-up creates the profile and plan", done.state.speech?.plan.order.slice(0, 4));
  ok(done.state.sounds["th-sounds"].checks > 0 && done.state.sounds["th-sounds"].estimate < 60 && done.outcome.record.levelId === null, "check-up seeds the sound estimates");
  ok(done.effects.sounds.filter((u) => u.context === "all").every((u) => u.fresh.observations === u.steps), "fresh rows count only this session's steps");
  ok(Object.entries(done.state.speech!.profile.targets).every(([id, m]) => done.state.sounds[id]?.estimate === m.score), "after a check-up, each estimate equals what the check-up measured (no phantom change)");
  const retake = applySession(done.state, { mode: "checkup", levelId: null, results: checkupResults((a) => (a === "th-sounds" ? 70 : 92)) }, { now: new Date("2026-03-01T10:00:00Z"), today: "2026-03-01", id: "c2" });
  const th2 = retake.state.sounds["th-sounds"];
  ok(th2.estimate === retake.state.speech!.profile.targets["th-sounds"].score && th2.baseline === done.state.sounds["th-sounds"].baseline && retake.effects.sounds.find((u) => u.target === "th-sounds" && u.context === "all")!.A === 0, "a retake re-measures but keeps the original starting point", th2);
  threw = "";
  try {
    applySession({ ...emptyState(), profile: PROFILE_T }, { mode: "checkup", levelId: null, results: [{ exerciseId: lvl.pool[0].id, score: 90 }] }, { now: new Date(), today: "2026-02-01", id: "x" });
  } catch (e) { threw = (e as Error).message; }
  ok(threw.length > 0, "check-ups only accept check-up items");
  ok(RATE.check > RATE.practice, "check-up items move estimates more than practice");
}

// ================= Phase 2 =================

// ---------- rhythm, quality, free speech ----------
{
  const mk = (durs: number[], extra: Partial<Assessment> = {}): Assessment => ({
    text: "x", accuracy: 90, fluency: 85, completeness: 100, prosody: 80, pron: 88, snr: 30, confidence: 0.9,
    words: durs.map((d, i) => ({ word: `w${i}`, score: i % 5 === 0 ? 50 : 90, errorType: "None", monotone: false, offset: i * 0.4, duration: 0.35, phonemes: [{ phoneme: "ɪ", score: 90, duration: d }] })),
    ...extra,
  });
  const stressTimed = rhythmOf(mk(Array.from({ length: 14 }, (_, i) => (i % 2 ? 0.05 : 0.15))))!;
  const syllableTimed = rhythmOf(mk(Array.from({ length: 14 }, () => 0.1)))!;
  ok(stressTimed.score === 100 && syllableTimed.score <= 25 && stressTimed.npvi > syllableTimed.npvi, "rhythm: long/short alternation scores high, equal vowels low", { stressTimed, syllableTimed });
  ok(rhythmOf(mk([0.1, 0.2, 0.1])) === null, "rhythm needs 10+ timed vowels");
  ok(isLowQuality(mk([0.1], { snr: 6 })) && isLowQuality(mk([0.1], { confidence: 0.2 })) && !isLowQuality(mk([0.1])), "noisy or unclear recordings are flagged");
  const merged = mergeAssessments([mk([0.1, 0.1], { accuracy: 100 }), mk([0.1, 0.1, 0.1, 0.1, 0.1, 0.1], { accuracy: 60, snr: 12 })])!;
  ok(merged.words.length === 8 && Math.round(merged.accuracy) === 70 && merged.snr === 12, "segments merge, weighted by words (worst noise kept)", { acc: merged.accuracy });
  const talk = mk(Array.from({ length: 20 }, () => 0.1));
  talk.words[10].offset = talk.words[9].offset! + 0.35 + 0.8; // one long pause
  for (let i = 11; i < 20; i++) talk.words[i].offset = talk.words[10].offset! + (i - 10) * 0.4;
  const sm = speechMetrics(talk, Array.from({ length: 40 }, (_, i) => ({ t: i * 40, f: 120 + (i % 10) * 6 })))!;
  ok(sm.wpm > 100 && sm.wpm < 160 && sm.pausesPerMin > 0 && sm.clarity === 80 && sm.pitchRange! > 3, "free-speech pace, pauses, clarity and pitch range", sm);
  const lowObs = observe({ exerciseId: "x", score: 90, tries: 1, quality: "low", phonemes: [{ p: "θ", pos: "start", s: 90, n: 3 }] }, { id: "x", kind: "phrase", text: "" }, null);
  ok(lowObs.length === 0, "noisy items never move an estimate");
  const talkObs = observe({ exerciseId: "x", score: 80, tries: 1, rhythm: { score: 64, npvi: 45, vowels: 30 }, phonemes: [{ p: "v", pos: "start", s: 70, n: 2 }] }, { id: "x", kind: "talk", prompt: "?" }, null);
  ok(talkObs.every((o) => o.context === "free") && talkObs.some((o) => o.target === "reductions" && o.score === 64), "free talk measures sounds in real speech and rhythm", talkObs);
}

// ---------- dictionary verification ----------
{
  const T = (id: string) => LEVEL_BY_ID[id] && (TARGETS_BY(id));
  ok(isMinimalPair("think", "sink", T("th-sounds")) && isMinimalPair("walked", "walk", T("endings")) && !isMinimalPair("think", "drink", T("th-sounds")), "minimal pairs verified by the dictionary");
  ok(JSON.stringify(stressPattern("photography")) === JSON.stringify({ syllables: 4, stressed: 1 }) && stressPattern("hotel")?.stressed === 1, "stress position from the dictionary");
  ok(expectedPattern("Are you ready?") === "rise" && expectedPattern("Where are you from?") === "fall" && expectedPattern("I'm ready.") === "fall", "melody rule: yes/no rises, WH and statements fall");
  ok(targetHits("I think this is the third Thursday.", T("th-sounds")) >= 4, "counts target sounds in a sentence");
  ok(verifySentence("th-sounds", "Both of these are worth thinking about together.") && !verifySentence("th-sounds", "Please send the report today.") && !verifySentence("th-sounds", "Thorvaldson thinks these thingamajigs are worth it."), "generated sentences must contain the sounds and only real words");
  ok(verifySentence("intonation", "Did you finish the report?", "rise") && !verifySentence("intonation", "Did you finish the report?", "fall"), "generated melody items must follow the rule");
}
function TARGETS_BY(id: string) { return TARGET_BY_ID_LOOKUP[id]; }

// ---------- word bank ----------
{
  ok(new Set(WORD_BANK.map((w) => w.ex.id)).size === WORD_BANK.length && WORD_BANK.every((w) => resolveExercise(w.ex.id)?.source === "wordbank"), "word bank ids are unique and resolvable", WORD_BANK.length);
  const lessonWords = new Set(LEVELS.flatMap((l) => l.pool).filter((e) => e.kind === "word").map((e) => exerciseText(e).toLowerCase()));
  const clash = WORD_BANK.filter((w) => w.use === "word" && lessonWords.has(exerciseText(w.ex).toLowerCase())).map((w) => exerciseText(w.ex));
  ok(clash.length === 0, "word bank words are never lesson words", clash);
  ok(WORD_BANK.some((w) => w.use === "listen") && WORD_BANK.filter((w) => w.use === "melody").length >= 20, "minimal pairs double as listening drills; melody sentences present");
}

// ---------- stages and trends ----------
const D = 24 * 60 * 60 * 1000;
const iso = (t: number) => new Date(t).toISOString();
{
  const t0 = Date.parse("2026-03-01T10:00:00Z");
  const series = [{ at: iso(t0), score: 50 }, { at: iso(t0 + 7 * D), score: 54 }, { at: iso(t0 + 14 * D), score: 58 }];
  ok(trendPerWeek(series, new Date(t0 + 14 * D)) === 4, "trend = points per week across check-ups");
  ok(trendPerWeek(series.slice(0, 1), new Date(t0)) === null, "no trend from a single check-up");
  const m = (estimate: number, extra = {}) => ({ estimate, baseline: 50, observations: 20, checks: 4, lastSeen: iso(t0), ...extra });
  const now = new Date(t0 + 14 * D);
  ok(stageOf(m(60), series, null, now) === "improving", "improving: +2/week or more");
  ok(stageOf(m(60), [{ at: iso(t0), score: 60 }, { at: iso(t0 + 14 * D), score: 61 }], null, now) === "learning", "learning: practising, not yet improving");
  const strong = [{ at: iso(t0), score: 82 }, { at: iso(t0 + 7 * D), score: 85 }];
  ok(stageOf(m(84), strong, null, now) === "stable", "stable: 80+ on two check-ups");
  const free = { contexts: { free: { estimate: 78, observations: 3 } } };
  ok(stageOf(m(84, free), strong, iso(t0), now) === "transferred", "in real speech: also 75+ when speaking freely");
  ok(stageOf(m(84, free), strong, iso(t0 - 40 * D), now) === "mastered", "mastered: held for 30 days");
}

// ---------- the weekly rules ----------
function ruleState(opts: { scores: number[]; method?: "standard" | "shadow" | "ear"; changes?: number; hearing?: number; estimate?: number; dose?: number; checkedAt?: number }): { st: AppState; now: Date } {
  const t0 = Date.parse("2026-04-01T10:00:00Z");
  const checks: SpeechProfile[] = opts.scores.map((score, i) => ({ id: `c${i}`, at: iso(t0 + i * 7 * D), kind: i === 0 ? "quick" : "weekly", overall: score, targets: { "th-sounds": { score, n: 6 } }, sounds: [] }));
  const st: AppState = {
    ...emptyState(),
    profile: PROFILE_T,
    sounds: { "th-sounds": { estimate: opts.estimate ?? opts.scores.at(-1)!, baseline: opts.scores[0], observations: 30, checks: 6, lastSeen: iso(t0) } },
    checks,
    speech: opts.hearing !== undefined ? { profile: { ...checks[0], hearing: { "th-sounds": { score: opts.hearing, n: 2 } } }, plan: { id: "p", at: iso(t0), order: [], testOut: [], focus: [], reasons: {} } } : null,
    focus: { "th-sounds": { ...newFocusState(opts.method ?? "standard", iso(t0)), methodChanges: opts.changes ?? 0, dose: opts.dose ?? 1, checkedAt: iso(opts.checkedAt ?? t0) } },
  };
  return { st, now: new Date(t0 + (opts.scores.length - 1) * 7 * D + 3600_000) };
}
{
  let n = 0;
  const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
  // Plateau: flat for 2+ weeks on the same method → switch method + booster.
  let { st, now } = ruleState({ scores: [55, 55, 56] });
  let r = applyRules(st, now, id);
  ok(r.focus["th-sounds"].method === "shadow" && r.focus["th-sounds"].boosterDue && r.events.some((e) => e.kind === "method"), "plateau: change how it's taught and add a booster", r.focus["th-sounds"]);
  // Improving: keep going.
  ({ st, now } = ruleState({ scores: [50, 56, 63] }));
  r = applyRules(st, now, id);
  ok(r.focus["th-sounds"].method === "standard" && !r.events.length, "improving: no change");
  // Regression: 8+ below best → double dose + booster; recovery → back to 1.
  ({ st, now } = ruleState({ scores: [70, 72, 62] }));
  r = applyRules(st, now, id);
  ok(r.focus["th-sounds"].dose === 2 && r.focus["th-sounds"].boosterDue, "regression: extra practice and a booster", r.events.map((e) => e.reason));
  ({ st, now } = ruleState({ scores: [70, 72, 62, 71], dose: 2, checkedAt: Date.parse("2026-04-15T10:00:00Z") }));
  r = applyRules(st, now, id);
  ok(r.focus["th-sounds"].dose === 1, "recovered: back to normal practice");
  // Same check-up twice: rules don't act again.
  ({ st, now } = ruleState({ scores: [55, 55, 56] }));
  const once = applyRules(st, now, id);
  const twice = applyRules({ ...st, focus: once.focus }, now, id);
  ok(!twice.events.length && twice.focus["th-sounds"].method === once.focus["th-sounds"].method, "a check-up is acted on once");
  // Weak hearing → listening first; seq order.
  ({ st, now } = ruleState({ scores: [55, 55, 56], hearing: 50 }));
  ok(methodSequence(st, "th-sounds")[0] === "ear", "weak hearing: listening comes first");
  const fresh = applyRules({ ...st, focus: {} }, now, id);
  ok(fresh.focus["th-sounds"].method === "ear" && fresh.events.some((e) => e.reason.includes("listening")), "a new focus area with weak hearing starts with listening");
  // Stuck after 2 method changes → flagged.
  ({ st, now } = ruleState({ scores: [55, 55, 56], method: "shadow", changes: 2 }));
  r = applyRules(st, now, id);
  ok(r.focus["th-sounds"].flagged && r.events.some((e) => e.kind === "flag"), "stuck after 2 method changes: flagged for the report");
  // Strong → leaves the focus list.
  ({ st, now } = ruleState({ scores: [70, 82], estimate: 84 }));
  r = applyRules(st, now, id);
  ok(r.removed.includes("th-sounds") && !r.focus["th-sounds"] && r.events.some((e) => e.kind === "maintenance"), "80+: leaves focus, moves to review");
}

// ---------- check-ups ----------
{
  const st: AppState = { ...emptyState(), profile: PROFILE_T, sounds: { "th-sounds": { estimate: 50, baseline: 50, observations: 6, checks: 2, lastSeen: "t" }, "v-w-b": { estimate: 60, baseline: 60, observations: 6, checks: 2, lastSeen: "t" } } };
  const full = buildCheckup("full", st, { canTalk: true });
  const by = (label: string) => full.filter((i) => i.section === label);
  ok(by("Let's talk").length === 3 && by("Let's talk").filter((i) => i.interview).length === 2 && by("Hear the difference").length === 12 && by("Copy it").every((i) => i.shadow), "full check-up: conversation, hearing test and copy-the-model", full.length);
  ok(buildCheckup("full", st, { canTalk: false }).every((i) => i.ex.kind !== "talk"), "no conversation without free-speech scoring");
  const weekly = buildCheckup("weekly", st, { canTalk: true });
  const words = weekly.filter((i) => i.section === "Say the word");
  ok(weeklyVersion(st) === "A" && weekly.filter((i) => i.section === "Read aloud").length === 2 && words.length >= 4 && words.every((i) => resolveExercise(i.ex.id)?.source === "wordbank"), "weekly: passage version A, fresh word-bank words for focus areas", weekly.map((i) => i.ex.id));
  const afterOne = { ...st, checks: [{ id: "w", at: "t", kind: "weekly" as const, overall: 70, targets: {}, sounds: [] }] };
  ok(weeklyVersion(afterOne) === "B", "weekly passages rotate A → B → C → D");
}

// ---------- lessons follow the teaching method ----------
{
  const base: AppState = {
    ...emptyState(),
    profile: PROFILE_T,
    sounds: { "th-sounds": { estimate: 50, baseline: 45, observations: 20, checks: 3, lastSeen: "t" } },
    focus: { "th-sounds": newFocusState("standard", "t") },
  };
  const lvl = LEVELS[0];
  const carried = (st: AppState) => buildLevelSession(lvl, "practice", st).filter((i) => i.role === "focus" && !i.returning);
  const withMethod = (method: "ear" | "step-down" | "shadow" | "new-angle", dose = 1) => ({ ...base, focus: { "th-sounds": { ...newFocusState(method, "t"), dose, tip: method === "new-angle" ? "Use a mirror." : null } } });
  ok(["listen", "odd", "choice"].includes(carried(withMethod("ear"))[0]?.ex.kind ?? ""), "listening first: the focus item is ear training");
  const stepped = carried(withMethod("step-down"))[0];
  ok(stepped?.ex.kind === "word" || stepped?.ex.id.includes("-chain-"), "back to single words: a word or a word-pair chain");
  ok(carried(withMethod("shadow"))[0]?.shadow === true, "slow-motion copying: the model plays first");
  ok(carried(withMethod("new-angle"))[0]?.tip === "Use a mirror.", "a new explanation travels with the item");
  const dbl = carried(withMethod("ear", 2));
  ok(dbl.length === 2 && ["word", "phrase"].includes(dbl[1].ex.kind), "double dose after a slip (listen, then say)");
  const now = Date.parse("2026-05-10T10:00:00Z");
  const trouble = { ...base, trouble: [{ word: "think", target: "th-sounds", at: iso(now - D) }] };
  const lesson = buildLevelSession(lvl, "practice", trouble, now);
  const back = lesson.find((i) => i.returning === "think");
  ok(!!back && exerciseText(back.ex).toLowerCase().includes("think"), "a missed word comes back in a different exercise", back?.ex.id);
  const sameDay = { ...base, trouble: [{ word: "think", target: "th-sounds", at: iso(now - 3600_000) }] };
  ok(!buildLevelSession(lvl, "practice", sameDay, now).some((i) => i.returning), "…but not the same day it was missed");
  const booster = buildBoosterSession(withMethod("ear"), "th-sounds");
  ok(booster.length === 6 && booster.every((i) => { const r = resolveExercise(i.ex.id); return r?.target === "th-sounds" || r?.levelId === "th-sounds"; }) && booster.filter((i) => ["listen", "odd", "choice"].includes(i.ex.kind)).length >= 3, "booster: 6 items for the one area, built around the method (3 ear-training)", booster.map((i) => i.ex.kind));
}

// ---------- saving Phase 2 sessions ----------
{
  const t = Date.parse("2026-06-01T10:00:00Z");
  const base: AppState = {
    ...emptyState(),
    profile: PROFILE_T,
    sounds: { "th-sounds": { estimate: 50, baseline: 45, observations: 20, checks: 3, lastSeen: "t" } },
    focus: { "th-sounds": { ...newFocusState("shadow", "t"), boosterDue: true } },
  };
  const items = buildBoosterSession(base, "th-sounds", t);
  const out = applySession(base, { mode: "booster", levelId: null, target: "th-sounds", results: items.map((i) => ({ exerciseId: i.ex.id, score: 70, tries: 1 })) }, { now: new Date(t), today: "2026-06-01", id: "b1" });
  ok(!out.state.focus["th-sounds"].boosterDue && out.state.boosters.length === 1 && out.outcome.record.target === "th-sounds", "finishing a booster clears it");
  let threw = "";
  try {
    applySession(base, { mode: "booster", levelId: null, target: "th-sounds", results: [{ exerciseId: LEVELS[0].pool[8].id, score: 99 }] }, { now: new Date(t), today: "2026-06-01", id: "x" });
  } catch (e) { threw = (e as Error).message; }
  ok(threw.length > 0, "boosters only accept items for their area");

  const quick = applySession({ ...emptyState(), profile: PROFILE_T }, { mode: "checkup", kind: "quick", levelId: null, results: checkupResults((a) => (a === "th-sounds" ? 45 : 90)) }, { now: new Date(t), today: "2026-06-01", id: "q1" });
  const wk = buildCheckup("weekly", quick.state, { canTalk: false, now: t + 7 * D });
  const weekly = applySession(quick.state, { mode: "checkup", kind: "weekly", levelId: null, results: wk.map((i) => ({ exerciseId: i.ex.id, score: 60, tries: 1, phonemes: [{ p: "θ", pos: "start" as const, s: 60, n: 2 }] })) }, { now: new Date(t + 7 * D), today: "2026-06-08", id: "w1" });
  ok(weekly.state.checks.length === 2 && weekly.state.speech!.plan.id === quick.state.speech!.plan.id && !weekly.effects.plan, "a weekly check-up is recorded for trends but keeps the plan");
  ok(weekly.state.sounds["th-sounds"].estimate > 45 && weekly.state.sounds["th-sounds"].estimate < 60, "weekly results move the estimate (not reset it)", weekly.state.sounds["th-sounds"].estimate);

  const fullItems = buildCheckup("full", quick.state, { canTalk: false });
  const fullResults: ItemResult[] = fullItems.map((i) => ({ exerciseId: i.ex.id, score: i.ex.kind === "listen" ? (resolveExercise(i.ex.id)?.target === "th-sounds" ? 0 : 100) : 80, tries: 1 }));
  const full = applySession(weekly.state, { mode: "checkup", kind: "full", levelId: null, results: fullResults }, { now: new Date(t + 30 * D), today: "2026-07-01", id: "f1" });
  ok(full.state.speech!.profile.kind === "full" && full.state.speech!.profile.hearing?.["th-sounds"]?.score === 0 && !!full.effects.plan, "a full check-up records hearing and rebuilds the plan");
  threw = "";
  try {
    applySession(quick.state, { mode: "checkup", kind: "weekly", levelId: null, results: [{ exerciseId: LEVELS[0].pool[0].id, score: 90 }] }, { now: new Date(t), today: "2026-06-01", id: "x" });
  } catch (e) { threw = (e as Error).message; }
  ok(threw.length > 0, "check-ups never accept lesson items");
  const noisy = applySession({ ...emptyState(), profile: PROFILE_T }, { mode: "checkup", kind: "quick", levelId: null, results: checkupResults(() => 90).map((r, i) => (i < 3 ? { ...r, quality: "low" as const } : r)) }, { now: new Date(t), today: "2026-06-01", id: "n1" });
  ok(noisy.state.speech!.profile.dropped === 3, "noisy check-up answers are counted and left out", noisy.state.speech!.profile.dropped);
}

// ---------- the weekly report ----------
{
  const t0 = Date.parse("2026-08-01T10:00:00Z");
  const { st } = ruleState({ scores: [50, 58] });
  const withEvents: AppState = {
    ...st,
    speech: { profile: st.checks[0], plan: { id: "p", at: iso(t0), order: [], testOut: [], focus: [], reasons: {} } },
    events: [{ id: "e1", at: st.checks[1].at, target: "th-sounds", kind: "stage", reason: "TH sounds moved up: Learning → Improving." }],
    days: { [iso(Date.parse(st.checks[1].at)).slice(0, 10)]: { xp: 60, sessions: 2 } },
  };
  const rep = buildWeeklyReport(withEvents, new Date(Date.parse(st.checks[1].at) + D));
  ok(rep.wins.some((w) => w.includes("moved up")) && rep.wins.some((w) => w.includes("went up 8")) && rep.areas[0].delta === 8 && rep.practice.sessions === 2, "report: wins first, week-on-week change, practice", rep.wins);
  ok(
    rep.areas.length > 0 && rep.areas.every((a) => a.detail.length > 0 && (a.trend === null || a.detail.endsWith(" a week"))),
    "report rows carry a ready-made detail line (stage · method · trend)",
    rep.areas.map((a) => a.detail),
  );
  // Events are stored newest first; the plan view keeps the newest 30.
  const manyEvents: AppState = {
    ...withEvents,
    events: Array.from({ length: 35 }, (_, i) => ({ id: `ev${i}`, at: iso(t0 - i * D), target: null, kind: "checkup" as const, reason: `change ${i}` })),
  };
  const pv = planView(manyEvents, new Date(t0));
  ok(pv.events.length === 30 && pv.events[0].id === "ev0" && pv.events[29].id === "ev29", "plan view: the newest 30 plan changes, newest first", pv.events.slice(0, 3).map((e) => e.id));
  const due = checkupDue(withEvents, new Date(Date.parse(st.checks[1].at) + 8 * D));
  ok(due?.kind === "full", "no full check-up yet: suggest one", due);
  const fullDone = { ...withEvents, checks: [...withEvents.checks, { ...withEvents.checks[1], id: "f", kind: "full" as const, at: iso(Date.parse(st.checks[1].at) + D) }] };
  ok(checkupDue(fullDone, new Date(Date.parse(st.checks[1].at) + 3 * D)) === null && checkupDue(fullDone, new Date(Date.parse(st.checks[1].at) + 9 * D))?.kind === "weekly", "weekly check-up suggested after 7 days");
  const steps = nextSteps({ ...fullDone, focus: { "th-sounds": { ...newFocusState("ear", "t"), boosterDue: true } } }, new Date(Date.parse(st.checks[1].at) + 9 * D));
  ok(steps[0].href === "/booster/th-sounds" && steps.some((s) => s.href === "/checkup/weekly"), "Learn page: booster first, then the due check-up", steps.map((s) => s.href));
  ok(checkSeries(fullDone.checks, "th-sounds").length === 3, "check series per area");
}

// ================= Phase 3 =================

// ---------- language packs (Hindi/Urdu, Spanish) ----------
{
  ok(packFor("hi")?.id === "hi" && packFor("ur")?.id === "hi" && packFor("es")?.id === "es" && packFor("fr") === null, "packs: Hindi & Urdu share one pack, Spanish has its own");
  const checkupWords = new Set(BANK.filter((b) => b.use !== "format").flatMap((b) => wordsOfText(exerciseText(b.ex))));
  for (const pack of PACKS) {
    const drills = Object.entries(pack.drills).flatMap(([area, list]) => list.map((ex) => ({ area, ex })));
    const bad = drills.filter(({ area, ex }) => {
      const t = TARGET_BY_ID_LOOKUP[area];
      if (ex.kind === "stress") return JSON.stringify(stressPattern(ex.word)) !== JSON.stringify({ syllables: ex.syllables.length, stressed: ex.stressed }) || ex.syllables.join("") !== ex.word;
      if (ex.kind === "intonation") return expectedPattern(ex.text) !== ex.pattern;
      if (ex.kind === "word") return !pronounce(ex.word) || (!!ex.contrast && !isMinimalPair(ex.word, ex.contrast, t));
      if (ex.kind === "phrase") return unknown(ex.text).length > 0 || ("phonemes" in t.measure && targetHits(ex.text, t) < 2);
      return true;
    });
    ok(bad.length === 0, `${pack.name}: every drill verified by the dictionary (sounds, pairs, stress, melody)`, bad.map((b) => b.ex.id));
    const contaminating = drills.filter(({ ex }) => ex.kind === "word" && checkupWords.has(ex.word.toLowerCase()));
    ok(contaminating.length === 0, `${pack.name}: drills never use check-up words`, contaminating.map((c) => c.ex.id));
    ok(pack.likely.every((a) => TARGET_BY_ID_LOOKUP[a] && pack.notes[a]), `${pack.name}: notes for every likely area`);
    ok(drills.every(({ ex }) => resolveExercise(ex.id)?.source === "pack"), `${pack.name}: drills resolve`);
  }
  const hiState: AppState = { ...emptyState(), profile: { ...PROFILE_T, nativeLanguage: "hi" }, sounds: { "v-w-b": { estimate: 50, baseline: 50, observations: 9, checks: 2, lastSeen: "t" } } };
  const items = buildLevelSession(LEVELS[0], "practice", hiState).filter((i) => i.role === "focus");
  ok(items.length > 0 && items.every((i) => i.packNote?.startsWith("For Hindi & Urdu speakers")), "Hindi learners get the pack's explanation on focus items");
  const pool = materialForTest(hiState, "v-w-b");
  ok(pool.some((id) => id.startsWith("pk-hi-v-w-b")), "pack drills join the practice material");
  ok(packNote({ ...hiState, profile: { ...PROFILE_T, nativeLanguage: "fr" } }, "v-w-b") === undefined, "no pack note without a pack");
}
function wordsOfText(t: string) { return t.toLowerCase().split(/[^a-z']+/).filter(Boolean); }
function materialForTest(st: AppState, area: string) {
  return buildBoosterSession({ ...st, focus: { [area]: { ...newFocusState("standard", "t") } } }, area).map((i) => i.ex.id)
    .concat(Array.from({ length: 12 }, () => buildLevelSession(LEVELS[0], "practice", st).filter((i) => i.area === area).map((i) => i.ex.id)).flat());
}

// ---------- new formats ----------
{
  const formats = BANK.filter((b) => b.use === "format");
  const twisters = formats.filter((b) => b.ex.kind === "phrase");
  ok(twisters.every((b) => b.ex.kind === "phrase" && !unknown(b.ex.text).length && targetHits(b.ex.text, TARGET_BY_ID_LOOKUP[b.target!]) >= 2), "tongue twisters: real words, packed with the sound", twisters.filter((b) => b.ex.kind === "phrase" && targetHits(b.ex.text, TARGET_BY_ID_LOOKUP[b.target!]) < 2).map((b) => exerciseText(b.ex)));
  const odds = formats.filter((b) => b.ex.kind === "odd");
  ok(odds.length === 12 && odds.every((b) => b.ex.kind === "odd" && b.ex.answer >= 0 && b.ex.answer < b.ex.words.length && b.ex.words.every((w) => pronounce(w))), "odd-one-out: 12 sets, real words, valid answer");
  const spots = formats.filter((b) => b.ex.kind === "choice");
  ok(spots.length === 12 && spots.every((b) => b.ex.kind === "choice" && b.ex.answer >= 0 && !!b.ex.audioText && !unknown(b.ex.audioText).length), "spot-the-mistake: 12 items, the wrong word is an option, audio is real words");
  const chains = WORD_BANK.filter((w) => w.use === "chain");
  ok(chains.length > 50 && chains.every((c) => c.ex.kind === "phrase" && c.ex.text.split(",").length === 4), "contrast chains built from every verified minimal pair", chains.length);
  const st: AppState = { ...emptyState(), profile: PROFILE_T, sounds: { "th-sounds": { estimate: 50, baseline: 50, observations: 9, checks: 2, lastSeen: "t" } }, focus: { "th-sounds": newFocusState("ear", "t") } };
  const kinds = new Set(Array.from({ length: 30 }, () => buildBoosterSession(st, "th-sounds").map((i) => i.ex.kind)).flat());
  ok(kinds.has("odd") || kinds.has("choice"), "listening-first practice includes odd-one-out / spot-the-mistake", [...kinds]);
}

// ---------- spaced review ----------
{
  const now = new Date("2026-09-01T10:00:00Z");
  const base = (m: Partial<AppState["sounds"][string]>): AppState => ({ ...emptyState(), profile: PROFILE_T, sounds: { "th-sounds": { estimate: 86, baseline: 50, observations: 30, checks: 5, lastSeen: "t", stage: "stable", ...m } } });
  const evs: string[] = [];
  const ev = (_t: string, _k: string, r: string) => evs.push(r);
  let c = scheduleReviews(base({}), {}, now, ev);
  ok(c[0]?.reviewBox === 0 && Date.parse(c[0].reviewDue!) - now.getTime() === REVIEW_DAYS[0] * D && evs[0]?.includes("spaced review"), "stable → spaced review starts (first check in 3 days)");
  const due = iso(now.getTime() - D);
  c = scheduleReviews(base({ reviewBox: 1, reviewDue: due }), { "th-sounds": 88 }, now, ev);
  ok(c[0]?.reviewBox === 2 && Date.parse(c[0].reviewDue!) - now.getTime() === REVIEW_DAYS[2] * D, "a passed review moves to a longer gap");
  c = scheduleReviews(base({ reviewBox: 3, reviewDue: due }), { "th-sounds": 60 }, now, ev);
  ok(c[0]?.reviewBox === 0 && evs.some((e) => e.includes("slipped")), "a failed review goes back to short gaps");
  c = scheduleReviews(base({ reviewBox: 2, reviewDue: iso(now.getTime() + 5 * D) }), { "th-sounds": 90 }, now, ev);
  ok(c.length === 0, "practice before a review is due doesn't count as the review");
  c = scheduleReviews(base({ stage: "learning", reviewBox: 2, reviewDue: due }), {}, now, ev);
  ok(c[0]?.reviewDue === null, "dropping out of Stable ends spaced review (it's a focus area again)");
  const st = base({ reviewBox: 1, reviewDue: due });
  ok(reviewsDue(st, now.getTime())[0] === "th-sounds" && reviewItems(st, now.getTime(), 1, new Set())[0]?.role === "review", "due reviews show up as a review item");
  const lesson = buildLevelSession(LEVELS[0], "practice", st, now.getTime());
  ok(lesson.some((i) => i.role === "review" && i.area === "th-sounds") && resolveExercise(lesson.find((i) => i.role === "review")!.ex.id)?.source !== "level", "lessons include one review on new material when due");
  const stableSession = applySession(st, { mode: "practice", levelId: LEVELS[0].id, results: lesson.map((i) => ({ exerciseId: i.ex.id, score: 90, tries: 1, phonemes: i.role === "review" ? [{ p: "θ", pos: "start" as const, s: 90, n: 2 }] : undefined })) }, { now, today: "2026-09-01", id: "r1" });
  ok((stableSession.state.sounds["th-sounds"].reviewBox ?? 0) === 2, "saving a lesson with a passed review advances the box", stableSession.state.sounds["th-sounds"]);
  const stableAt = iso(now.getTime() - 20 * D);
  const kept = applySession({ ...st, sounds: { "th-sounds": { ...st.sounds["th-sounds"], stableSince: stableAt } } }, { mode: "practice", levelId: LEVELS[0].id, results: LEVELS[0].pool.slice(8, 14).map((e) => ({ exerciseId: e.id, score: 90, tries: 1, phonemes: [{ p: "θ", pos: "start" as const, s: 92, n: 2 }] })) }, { now, today: "2026-09-01", id: "r2" });
  ok(kept.state.sounds["th-sounds"].stableSince === stableAt, "practice keeps the original stable-since date (so Mastered can be reached)", kept.state.sounds["th-sounds"].stableSince);
}

// ---------- pull a stalled area's level forward ----------
{
  let n = 0;
  const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
  const { st, now } = ruleState({ scores: [55, 55, 56] });
  const order = LEVELS.map((l) => l.id);
  const withPlan: AppState = { ...st, speech: { profile: st.checks[0], plan: { id: "p", at: "t", order, testOut: [], focus: [], reasons: {} } } };
  const r = applyRules(withPlan, now, id);
  const thAt = r.order?.indexOf("th-sounds");
  ok(!!r.order && thAt === 1 && r.events.some((e) => e.kind === "reorder"), "a stalled area's locked level moves up to come next", r.order?.slice(0, 4));
  const out = applySession(withPlan, { mode: "practice", levelId: LEVELS[0].id, results: LEVELS[0].pool.slice(0, 6).map((e) => ({ exerciseId: e.id, score: 70, tries: 1 })) }, { now, today: "2026-04-15", id: "s9", newId: id });
  ok(!!out.effects.plan && out.state.speech!.plan.order[1] === "th-sounds" && !out.effects.profile, "the reorder is saved as a new plan version");
}

// ---------- stories ----------
function story(target: string, chapters = 5): GeneratedItem[] {
  return Array.from({ length: chapters }, (_, c) => [1, 2, 3].map((line) => ({ id: `gx-st-${c + 1}-${line}`, field: "general", target, kind: "story" as const, text: `Chapter ${c + 1} line ${line} with the third thing.`, story: { id: "st1", title: "The Late Train", chapter: c + 1, line } }))).flat();
}
{
  const now = Date.parse("2026-09-10T15:00:00Z");
  const st: AppState = { ...emptyState(), profile: PROFILE_T, content: story("th-sounds"), sounds: { "th-sounds": { estimate: 50, baseline: 50, observations: 9, checks: 2, lastSeen: "t" } } };
  const c1 = nextStoryChapter(st, now)!;
  ok(c1.chapter === 1 && c1.available && c1.lines.length === 3 && c1.title === "The Late Train", "story starts at chapter 1");
  const readToday = { ...st, seen: Object.fromEntries(c1.lines.map((l) => [l.id, iso(now - 3600_000)])) };
  const c2 = nextStoryChapter(readToday, now)!;
  ok(c2.chapter === 2 && !c2.available, "one chapter a day: chapter 2 waits until tomorrow");
  ok(nextStoryChapter(readToday, now + D)!.available, "…and opens the next day");
  const items = buildStorySession(st, c1);
  const saved = applySession(st, { mode: "story", target: "st1", levelId: null, results: items.map((i) => ({ exerciseId: i.ex.id, score: 80, tries: 1 })) }, { now: new Date(now), today: "2026-09-10", id: "story1" });
  ok(saved.outcome.record.target === "st1" && saved.state.days["2026-09-10"].sessions === 1, "a story chapter is a practice session (XP, streak)");
  let threw = "";
  try {
    applySession(st, { mode: "story", target: "st1", levelId: null, results: [{ exerciseId: LEVELS[0].pool[8].id, score: 90 }] }, { now: new Date(now), today: "2026-09-10", id: "x" });
  } catch (e) { threw = (e as Error).message; }
  ok(threw.length > 0, "story sessions only accept that story's lines");
}

// ---------- role-play ----------
{
  const items = buildRoleplaySession("job-interview");
  ok(items.length === 5 && items[0].prompt === SCENARIOS.find((s) => s.id === "job-interview")!.opener && items.slice(1).every((i) => i.roleplay === "job-interview" && i.prompt), "role-play: 5 turns, opener first, AI lines with written fallbacks");
  ok(SCENARIOS.every((s) => s.fallbacks.length >= 4 && s.goals.length), "every scenario has fallback lines and goals");
  const out = applySession({ ...emptyState(), profile: PROFILE_T }, { mode: "roleplay", target: "job-interview", levelId: null, results: items.map((i) => ({ exerciseId: i.ex.id, score: 78, tries: 1, phonemes: [{ p: "θ", pos: "start" as const, s: 60, n: 2 }], speech: { wpm: 120, pausesPerMin: 8, clarity: 85, fluency: 80, prosody: 75, rhythm: 66, pitchRange: 6, seconds: 30 } })) }, { now: new Date("2026-09-10T10:00:00Z"), today: "2026-09-10", id: "rp1" });
  ok(out.state.sounds["th-sounds"].contexts?.free?.observations === 5, "role-play answers count as free speech", out.state.sounds["th-sounds"].contexts);
  let threw = "";
  try {
    applySession({ ...emptyState(), profile: PROFILE_T }, { mode: "roleplay", target: "job-interview", levelId: null, results: [{ exerciseId: LEVELS[0].pool[0].id, score: 90 }] }, { now: new Date(), today: "2026-09-10", id: "x" });
  } catch (e) { threw = (e as Error).message; }
  ok(threw.length > 0, "role-play sessions only accept role-play turns");
}

// ---------- company dashboard ----------
{
  const t = summarizeTeam([
    { userId: "a", name: "Asha", role: "org:member", sharing: "shared", data: { lastActive: iso(Date.now()), sessionsThisWeek: 4, streak: 6, levelsGraduated: 3, firstCheck: 62, latestCheck: 74, sounds: [{ target: "th-sounds", estimate: 55 }, { target: "v-w-b", estimate: 85 }] } },
    { userId: "b", name: "Ben", role: "org:admin", sharing: "shared", data: { lastActive: null, sessionsThisWeek: 0, streak: 0, levelsGraduated: 1, firstCheck: 70, latestCheck: 72, sounds: [{ target: "th-sounds", estimate: 65 }] } },
    { userId: "c", name: "Chen", role: "org:member", sharing: "private", data: { lastActive: null, sessionsThisWeek: 9, streak: 9, levelsGraduated: 9, firstCheck: 1, latestCheck: 99, sounds: [{ target: "th-sounds", estimate: 10 }] } },
    { userId: "d", name: "Dee", role: "org:member", sharing: null },
  ]);
  ok(t.sharing === 2 && t.activeThisWeek === 1 && t.avgImprovement === 7, "team: only sharing members count (avg improvement +7)", t);
  const chen = t.members.find((m) => m.userId === "c")!;
  ok(!chen.shared && chen.latestCheck === null && chen.focus.length === 0, "private members show nothing but their name");
  ok(t.areas[0].target === "th-sounds" && t.areas[0].average === 60 && t.areas[0].learners === 2 && t.areas[0].needWork === 2, "team weak spots average sharing members only", t.areas);
  ok(t.members[0].shared && !t.members.at(-1)!.shared, "sharing members listed first");
}


// ================= Phase 4: Clear & Confident =================
{

  // ---------- words: fillers and hedges ----------
  const hesitant = "Um, so, uh, basically we help, um, small clinics book patients faster, and, uh, I think we could maybe, like, grow really fast, you know?";
  const f = findWords(hesitant);
  const fillers = f.filter((x) => x.tag === "filler").map((x) => x.text);
  const hedges = f.filter((x) => x.tag === "hedge").map((x) => x.text);
  ok(fillers.length === 7 && fillers.includes("like") && fillers.includes("you know"), "fillers: um ×2, uh ×2, basically, like, you know", fillers);
  ok(hedges.length === 2 && hedges.includes("i think") && hedges.includes("maybe"), "hedges: I think, maybe", hedges);
  ok(findWords("We help small clinics book patients twice as fast. We grew forty percent.").length === 0, "a confident answer has no fillers or hedges");
  ok(findWords("I like this plan. Do you know the answer?").length === 0, "“like” and “you know” as real words are not fillers");
  ok(findWords("I just wanted to ask about the budget.").filter((x) => x.tag === "hedge").length === 1, "“I just wanted” is one softener");
  ok(findWords("I'm not sure that works.").length === 1, "longest hedge wins: “I'm not sure” counts once");
  ok(markTranscript(hesitant).map((p) => p.text).join(" ") === hesitant, "transcript highlighting keeps every word");

  // ---------- scores per area ----------
  ok(paceScore(150, 10) === 100 && paceScore(200, 10) < 60 && paceScore(100, 10) < 70, "pace: 130-165 wpm is best; rushing and dragging both cost");
  ok(paceScore(150, 1) < paceScore(150, 10), "never pausing (a run-on) costs a little");
  ok(fillerScore(0, 30) === 100 && fillerScore(5, 60) === 73 && fillerScore(10, 60) === 45, "fillers per minute → score");
  ok(hedgeScore(0, 40) === 100 && hedgeScore(3, 40) < 50, "hedges per 100 words → score");
  ok(endingScore({ measured: 3, falls: 3, rises: 0 }) === 100 && endingScore({ measured: 2, falls: 0, rises: 2 }) === 20 && endingScore({ measured: 0, falls: 0, rises: 0 }) === null, "endings: falls 100, rises 20, nothing measured → none");

  const metrics = { wpm: 150, pausesPerMin: 10, clarity: 95, fluency: 90, prosody: 85, rhythm: null, pitchRange: 7, seconds: 25 };
  const strong = scoreSpeaking({
    kind: "answer", focus: AREA.point, transcript: "We should hire one engineer now. We are turning away work, and the hire pays for itself in three months.",
    verbatim: true, metrics, endings: { measured: 2, falls: 2, rises: 0 }, limit: 30,
    judge: { point: "yes", concise: "tight", tighter: "Hire one engineer now.", tip: "Keep leading with the decision." },
  });
  ok(strong.score >= 90 && strong.areas[AREA.point] === 100 && strong.areas[AREA.concise] === 100 && Object.keys(strong.areas).length === 7, "a strong answer scores 90+ in all seven areas", strong);
  const weak = scoreSpeaking({
    kind: "answer", focus: AREA.point, transcript: hesitant, verbatim: true, metrics: { ...metrics, wpm: 190, seconds: 40 },
    endings: { measured: 3, falls: 0, rises: 2 }, limit: 30, judge: { point: "no", concise: "rambling", tighter: "We help clinics book faster.", tip: "Start with the answer." },
  });
  ok(weak.score < 55 && weak.message.startsWith("Lead with your answer"), "a hesitant, buried answer scores low; its own area's problem is named first", weak);
  ok(scoreSpeaking({ kind: "answer", focus: null, transcript: "Yes.", verbatim: true, metrics: { ...metrics, seconds: 2 }, endings: { measured: 0, falls: 0, rises: 0 } }).quality === "low", "too short to measure → low quality");
  ok(Object.keys(scoreSpeaking({ kind: "answer", focus: null, transcript: hesitant, verbatim: true, metrics, endings: { measured: 0, falls: 0, rises: 0 }, judge: null }).areas).every((id) => id !== AREA.point && id !== AREA.concise), "without Claude, point-first and concise are simply not measured");
  const reframeOk = scoreSpeaking({ kind: "reframe", focus: AREA.hedges, transcript: "We should try the new design.", verbatim: true, metrics: { ...metrics, seconds: 3 }, endings: { measured: 1, falls: 1, rises: 0 }, weak: "I think maybe we should probably try the new design?" });
  const reframeOff = scoreSpeaking({ kind: "reframe", focus: AREA.hedges, transcript: "The weather is lovely today in town.", verbatim: true, metrics: { ...metrics, seconds: 3 }, endings: { measured: 1, falls: 1, rises: 0 }, weak: "I think maybe we should probably try the new design?" });
  ok(reframeOk.score >= 90 && reframeOff.score <= 50, "a reframe must keep the meaning", { reframeOk: reframeOk.score, reframeOff: reframeOff.score });
  ok(keptMeaning("I kind of feel like the price is a little bit too high.", "The price is too high.") === 1, "meaning check ignores the softeners");
  const reframes = [...CONFIDENT_LEVELS.flatMap((l) => l.pool), ...bankItems("speaking").map((b) => b.ex)].filter((e) => e.kind === "reframe");
  const capped = reframes.filter(
    (e) => e.kind === "reframe" && scoreSpeaking({ kind: "reframe", focus: AREA.hedges, transcript: e.model, verbatim: true, metrics: { ...metrics, seconds: 3 }, endings: { measured: 1, falls: 1, rises: 0 }, weak: e.weak, model: e.model }).score <= 50,
  );
  ok(reframes.length >= 15 && capped.length === 0, "saying the strong version of every reframe is never marked as off-message", capped.map((e) => e.id));

  // ---------- content ----------
  const ids = CONFIDENT_LEVELS.flatMap((l) => l.pool.map((e) => e.id));
  ok(new Set(ids).size === ids.length && ids.every((id) => id.startsWith("cc-")), "Clear & Confident exercise ids are unique and start with cc-");
  ok(CONFIDENT_AREAS.every((a) => LEVEL_BY_ID[a.id]?.track === "confident"), "every measured area has its own level");
  ok(CONFIDENT_LEVELS.every((l) => l.pool.filter(isSpeaking).length >= 6), "every level has 6+ speaking items");
  const spoken = [...CONFIDENT_LEVELS.flatMap((l) => l.pool), ...bankItems("speaking").map((b) => b.ex)].flatMap((e) =>
    e.kind === "answer" ? [e.prompt, e.model ?? ""] : e.kind === "deliver" ? [e.text] : e.kind === "reframe" ? [e.model, e.weak] : [],
  );
  ok(spoken.every((t) => t.length <= 300), "every line fits the voice service (300 characters)", spoken.filter((t) => t.length > 300));
  ok(CONFIDENT_LEVELS.flatMap((l) => l.pool).every((e) => e.kind !== "answer" || (e.seconds >= 15 && e.seconds <= 60)), "answer time limits are 15-60 s");

  // ---------- measuring ----------
  const lvl1 = CONFIDENT_LEVELS[0];
  const ans = lvl1.pool.find((e) => e.kind === "answer")!;
  const obs = observe({ exerciseId: ans.id, score: 80, tries: 1, areas: { [AREA.point]: 90, [AREA.fillers]: 60 } }, ans, AREA.point);
  ok(obs.length === 2 && obs.every((o) => o.target.startsWith("cc-") && o.context === "free") && obs.find((o) => o.target === AREA.fillers)!.weight < 1, "an answer updates its areas only (side areas count a little less)", obs);
  const tone = CONFIDENT_LEVELS.find((l) => l.id === AREA.endings)!.pool.find((e) => e.kind === "intonation")!;
  const toneObs = observe({ exerciseId: tone.id, score: 70, tries: 1, phonemes: [{ p: "θ", pos: "start", s: 40, n: 2 }] }, tone, AREA.endings);
  ok(toneObs.length === 1 && toneObs[0].target === AREA.endings, "melody items in this course practise strong endings, never accent sounds", toneObs);

  // ---------- lessons ----------
  const P4 = { ...PROFILE_T, tracks: ["accent", "confident"] as Track[], mainTrack: "confident" as Track, role: "founder" };
  const base: AppState = { ...emptyState(), profile: P4 };
  const lesson = buildLevelSession(lvl1, "practice", base);
  ok(lesson.length === 6 && lesson.every((i) => i.ex.id.startsWith("cc-")) && lesson.filter((i) => !isSpeaking(i.ex)).length <= 2, "a lesson: 6 items, all from this course, mostly spoken", lesson.map((i) => i.ex.id));
  const weakState: AppState = { ...base, sounds: { [AREA.fillers]: { estimate: 50, baseline: 50, observations: 5, checks: 1, lastSeen: "2026-01-01T00:00:00Z" }, "th-sounds": { estimate: 30, baseline: 30, observations: 9, checks: 2, lastSeen: "2026-01-01T00:00:00Z" } } };
  const carried = buildLevelSession(lvl1, "practice", weakState).filter((i) => i.role === "focus");
  ok(carried.length === 1 && carried[0].area === AREA.fillers && (carried[0].ex.id.startsWith(AREA.fillers) || BANK_BY_ID[carried[0].ex.id]?.target === AREA.fillers), "the weakest area of this course comes along — never an accent sound", carried.map((i) => i.ex.id));
  const exam = buildLevelSession(lvl1, "exam", weakState);
  ok(exam.length === 7 && exam.every((i) => i.ex.id.startsWith(lvl1.id + "-")), "exams are this level only");
  const thLesson = buildLevelSession(LEVEL_BY_ID["th-sounds"], "practice", { ...weakState, sounds: { ...weakState.sounds, "th-sounds": { ...weakState.sounds["th-sounds"] } } });
  ok(thLesson.every((i) => !i.ex.id.startsWith("cc-")), "accent lessons never carry Clear & Confident items");
  ok(levelStatus(base, lvl1) === "active" && levelStatus(base, CONFIDENT_LEVELS[1]) === "locked" && levelStatus(base, LEVELS[0]) === "active", "each course unlocks on its own");

  // ---------- applying sessions ----------
  const day = (d: string) => ({ now: new Date(`2026-07-${d}T10:00:00Z`), today: `2026-07-${d}`, id: `cc-${d}-${Math.random()}` });
  const practiced = applySession(base, { mode: "practice", levelId: lvl1.id, results: lesson.map((i) => ({ exerciseId: i.ex.id, score: 80, tries: 1, areas: isSpeaking(i.ex) && i.ex.kind !== "intonation" ? { [AREA.point]: 82, [AREA.fillers]: 70 } : undefined })) }, day("01"));
  ok(practiced.state.levels[lvl1.id].sessions.length === 1 && practiced.state.sounds[AREA.point] && !Object.keys(practiced.state.sounds).some((id) => !id.startsWith("cc-")), "a lesson records progress for this course only", Object.keys(practiced.state.sounds));

  const check = buildSpeakingCheck(base, Date.parse("2026-07-01T10:00:00Z"));
  ok(check.length === 4 && check.filter((i) => i.ex.kind === "answer").length === 2 && check.every((i) => BANK_BY_ID[i.ex.id]?.use === "speaking"), "speaking check: 2 questions, a script and a reframe, never lesson items", check.map((i) => i.ex.id));
  const areasFor = (kind: string, hedges: number): Record<string, number> =>
    kind === "answer" ? { [AREA.point]: 70, [AREA.concise]: 75, [AREA.hedges]: hedges, [AREA.fillers]: 60, [AREA.pace]: 80, [AREA.endings]: 65, [AREA.variety]: 72 } : { [AREA.hedges]: hedges, [AREA.fillers]: 90, [AREA.endings]: 70 };
  const first = applySession(base, { mode: "checkup", kind: "speaking", levelId: null, results: check.map((i) => ({ exerciseId: i.ex.id, score: 75, tries: 1, check: true, areas: areasFor(i.ex.kind, 92) })) }, day("01"));
  ok(first.state.checks.at(-1)!.kind === "speaking" && first.state.speech === null && accentChecks(first.state).length === 0, "the speaking check is stored as its own kind and never builds an accent plan");
  ok(Math.round(first.state.sounds[AREA.hedges].estimate) === 92 && first.state.sounds[AREA.hedges].baseline === 92, "the first speaking check sets the starting point", first.state.sounds[AREA.hedges]);
  ok(evaluateLevel(first.state, LEVEL_BY_ID[AREA.hedges]).testOut && levelStatus(first.state, LEVEL_BY_ID[AREA.hedges]) === "active", "an area measured at 85+ can be tested out");
  ok(!evaluateLevel(first.state, LEVEL_BY_ID[AREA.fillers]).testOut, "a weak area can't be skipped");
  const second = applySession(first.state, { mode: "checkup", kind: "speaking", levelId: null, results: buildSpeakingCheck(first.state, Date.parse("2026-07-09T10:00:00Z")).map((i) => ({ exerciseId: i.ex.id, score: 60, tries: 1, check: true, areas: areasFor(i.ex.kind, 60) })) }, day("09"));
  const h2 = second.state.sounds[AREA.hedges].estimate;
  ok(h2 < 92 && h2 > 60, "later speaking checks move the estimate instead of resetting it", h2);
  ok(speakingCheckDue(base) === "first" && speakingCheckDue(first.state, Date.parse("2026-07-03T10:00:00Z")) === null && speakingCheckDue(first.state, Date.parse("2026-07-09T10:00:00Z")) === "weekly", "speaking check: first, then weekly");
  let wrongItem = false;
  try {
    applySession(base, { mode: "checkup", kind: "speaking", levelId: null, results: [{ exerciseId: bankItems("passage")[0].ex.id, score: 80 }] }, day("02"));
  } catch (e) {
    wrongItem = e instanceof ProgressError;
  }
  let wrongItem2 = false;
  try {
    applySession(base, { mode: "checkup", kind: "weekly", levelId: null, results: [{ exerciseId: check[0].ex.id, score: 80 }] }, day("02"));
  } catch (e) {
    wrongItem2 = e instanceof ProgressError;
  }
  ok(wrongItem && wrongItem2, "speaking-check and accent check-up items can't be mixed");

  // Accent check-up timing ignores speaking checks.
  const withAccent: AppState = { ...first.state, speech: { profile: { ...first.state.checks[0], kind: "quick" }, plan: { id: "p", at: "2026-06-20T10:00:00Z", order: LEVELS.map((l) => l.id), testOut: [], focus: [], reasons: {} } }, checks: [{ ...first.state.checks[0], id: "q", kind: "quick", at: "2026-06-20T10:00:00Z", targets: {} }, ...first.state.checks] };
  ok(checkupDue(withAccent, new Date("2026-07-02T10:00:00Z"))?.kind === "full", "a speaking check doesn't count as an accent check-up");

  // ---------- reports and next steps ----------
  const rep = buildWeeklyReport(second.state, new Date("2026-07-10T10:00:00Z"));
  ok(rep.confident.length >= 5 && rep.areas.length === 0 && rep.confident.some((r) => r.delta !== null), "the weekly report has a Clear & Confident section with changes", rep.confident.map((r) => [r.target, r.delta]));
  ok(nextSteps(base, new Date(), "confident")[0]?.href === "/speaking-check", "next step for a new Clear & Confident learner: the speaking check");
  ok(graduatedLevels(base, "confident").length === 0 && graduatedLevels(base).every((l) => l.track !== "confident"), "graduated levels are counted per course");

  // ---------- role-play ----------
  const founder = scenariosFor("work", "confident", "founder");
  ok(founder.every((s) => s.track === "confident") && founder[0].roles!.includes("founder") && scenariosFor("work").every((s) => s.track !== "confident"), "role-plays: per course, founder situations first for founders");
  const rp = buildRoleplaySession("investor-pitch");
  const rpOut = applySession(base, { mode: "roleplay", target: "investor-pitch", levelId: null, results: rp.map((i) => ({ exerciseId: i.ex.id, score: 78, tries: 1, areas: { [AREA.point]: 80, [AREA.fillers]: 70 } })) }, day("03"));
  ok(rpOut.state.sounds[AREA.point]?.observations === rp.length && !rpOut.state.sounds["th-sounds"], "leadership role-plays update Clear & Confident areas", rpOut.state.sounds[AREA.point]);

  // ---------- API validation ----------
  ok(!ProfilePatchSchema.safeParse({ tracks: ["confident"], mainTrack: "accent" }).success, "the main course must be one of the learner's courses");
  ok(!ProfilePatchSchema.safeParse({ tracks: [] }).success && !ProfilePatchSchema.safeParse({ tracks: ["accent", "accent"] }).success, "at least one course, no repeats");
  ok(ProfilePatchSchema.safeParse({ tracks: ["accent", "confident"], mainTrack: "confident", role: "founder" }).success && !ProfilePatchSchema.safeParse({ role: "astronaut" }).success, "courses and role are validated", ROLES.length);
  ok(ItemResultSchema.safeParse({ exerciseId: "x", score: 80, areas: { [AREA.point]: 90 } }).success && !ItemResultSchema.safeParse({ exerciseId: "x", score: 80, areas: { "th-sounds": 90 } }).success, "only Clear & Confident area scores are accepted");
}

// ================= Phase 4b: Clear & Confident adapts =================
{
  const DAYMS = 24 * 60 * 60 * 1000;
  const P = { ...PROFILE_T, tracks: ["accent", "confident"] as Track[], mainTrack: "confident" as Track, role: "founder" };
  const t0 = Date.parse("2026-08-01T10:00:00Z");
  const iso = (d: number) => new Date(t0 + d * DAYMS).toISOString();
  const spk = (id: string, d: number, scores: Record<string, number>): SpeechProfile => ({
    id, at: iso(d), kind: "speaking", overall: 60, sounds: [],
    targets: Object.fromEntries(Object.entries(scores).map(([k, v]) => [k, { score: v, n: 3 }])),
  });
  const mm = (estimate: number, observations = 20) => ({ estimate, baseline: estimate, observations, checks: 2, lastSeen: iso(0) });
  let n = 0;
  const nid = () => `e${n++}`;

  // ---------- methods ----------
  for (const [area, seq] of Object.entries(CONFIDENT_METHODS)) {
    const thin = seq.filter((m) => confidentMaterialFor(area, m).length < 3);
    ok(seq[0] === "standard" && seq.at(-1) === "new-angle" && thin.length === 0, `${area}: every method has 3+ items`, { seq, thin });
    ok((CONFIDENT_ALT_TIPS[area] ?? []).length >= 2, `${area}: two fresh explanations ready`);
  }
  ok(confidentMaterialFor(AREA.point, "template").every((x) => x.ex.kind === "answer" && x.frame?.[0] === "Answer"), "template: answers with the answer-reason-example frame");
  ok(confidentMaterialFor(AREA.concise, "short-form").every((x) => x.limit! <= 15), "short-form: 15-second limits");
  ok(confidentMaterialFor(AREA.fillers, "pause-drill").every((x) => x.ex.kind === "deliver" && x.ex.text.includes(" / ")), "pause drills: scripts with pause marks");
  ok(confidentMaterialFor(AREA.pace, "slow-down").every((x) => x.ex.kind === "deliver" && !x.ex.text.includes(" / ")), "slow-down: plain scripts");
  ok(confidentMaterialFor(AREA.endings, "copy-model").every((x) => x.shadow), "copy-model: the model plays first");
  ok(spokenText("We hit our target. / We're ahead.") === "We hit our target. We're ahead." && spokenText("Grow revenue / keep customers") === "Grow revenue, keep customers", "pause marks are read as natural breaks");

  // ---------- the weekly rules ----------
  const base: AppState = { ...emptyState(), profile: P, sounds: { [AREA.fillers]: mm(55) }, checks: [spk("c1", 0, { [AREA.fillers]: 55 })] };
  const r0 = applyRules(base, new Date(iso(0)), nid);
  ok(r0.focus[AREA.fillers]?.method === "standard" && r0.focus[AREA.fillers].checkedAt === iso(0) && !r0.events.length, "a weak Clear & Confident area becomes a focus area (regular practice first)", r0.focus[AREA.fillers]);
  const s1: AppState = { ...base, focus: { [AREA.fillers]: { ...r0.focus[AREA.fillers], methodSince: iso(-20) } }, checks: [...base.checks, spk("c2", 8, { [AREA.fillers]: 56 }), spk("c3", 15, { [AREA.fillers]: 55 })] };
  const r1 = applyRules(s1, new Date(iso(15)), nid);
  const f1 = r1.focus[AREA.fillers];
  ok(f1.method === "pause-drill" && f1.boosterDue && f1.methodChanges === 1 && r1.events.some((e) => e.kind === "method" && e.reason.includes("silent-pause")), "stalled for 2 weeks → silent-pause drills + a booster", { f1, events: r1.events.map((e) => e.reason) });
  ok(!r1.order && !r1.events.some((e) => e.kind === "reorder"), "the Clear & Confident course order never changes");
  const s2: AppState = { ...s1, focus: { [AREA.fillers]: { ...f1, boosterDue: false, methodSince: iso(15) } }, checks: [...s1.checks, spk("c4", 22, { [AREA.fillers]: 56 }), spk("c5", 30, { [AREA.fillers]: 55 })] };
  const f2 = applyRules(s2, new Date(iso(30)), nid).focus[AREA.fillers];
  ok(f2.method === "slow-down" && f2.methodChanges === 2 && f2.flagged, "still stuck → slow-down drills, and flagged after two changes", f2);
  const s3: AppState = { ...s2, focus: { [AREA.fillers]: { ...f2, methodSince: iso(30) } }, checks: [...s2.checks, spk("c6", 37, { [AREA.fillers]: 55 }), spk("c7", 45, { [AREA.fillers]: 56 })] };
  const f3 = applyRules(s3, new Date(iso(45)), nid).focus[AREA.fillers];
  ok(f3.method === "new-angle" && !!f3.tip && CONFIDENT_ALT_TIPS[AREA.fillers].includes(f3.tip!), "then a new explanation", f3);
  const regress: AppState = { ...s1, focus: { [AREA.fillers]: { ...r0.focus[AREA.fillers], methodSince: iso(10) } }, checks: [spk("c1", 0, { [AREA.fillers]: 70 }), spk("c2", 8, { [AREA.fillers]: 60 })] };
  const fr = applyRules(regress, new Date(iso(8)), nid).focus[AREA.fillers];
  ok(fr.dose === 2 && fr.boosterDue, "a drop of 8+ → double practice and a booster", fr);
  const strongNow = applyRules({ ...s1, sounds: { [AREA.fillers]: mm(84) }, focus: { [AREA.fillers]: f1 } }, new Date(iso(16)), nid);
  ok(!strongNow.focus[AREA.fillers] && strongNow.removed.includes(AREA.fillers), "80+ → leaves the focus list");
  const mixed: AppState = { ...s1, sounds: { ...s1.sounds, "th-sounds": mm(50) }, focus: { ...s1.focus, "th-sounds": { ...newFocusState("standard", iso(-20)), checkedAt: iso(-1) } } };
  ok(applyRules(mixed, new Date(iso(15)), nid).focus["th-sounds"].method === "standard", "speaking checks never change how an accent sound is taught");

  // ---------- lessons and boosters follow the method ----------
  const withFocus: AppState = { ...s1, focus: { [AREA.fillers]: f1 } };
  const lesson = buildLevelSession(LEVEL_BY_ID[AREA.point], "practice", withFocus, t0);
  const carried = lesson.filter((i) => i.role === "focus");
  ok(carried.length === 1 && carried[0].method === "pause-drill" && carried[0].ex.kind === "deliver" && carried[0].ex.text.includes(" / "), "lessons carry a silent-pause drill for the stalled area", carried.map((i) => i.ex.id));
  const doubled = buildLevelSession(LEVEL_BY_ID[AREA.point], "practice", { ...withFocus, focus: { [AREA.fillers]: { ...f1, dose: 2 } } }, t0).filter((i) => i.role === "focus");
  ok(doubled.length === 2, "double dose after a slip");
  const ownFocus: AppState = { ...withFocus, sounds: { ...withFocus.sounds, [AREA.point]: mm(60) }, focus: { ...withFocus.focus, [AREA.point]: { ...newFocusState("template", iso(0)) } } };
  const pointLesson = buildLevelSession(LEVEL_BY_ID[AREA.point], "practice", ownFocus, t0);
  ok(pointLesson.filter((i) => i.ex.kind === "answer" && i.ex.id.startsWith(AREA.point)).every((i) => i.frame?.length === 3), "this level's own answers show the template when that's its method");
  const pl = applySession(ownFocus, { mode: "practice", levelId: AREA.point, results: pointLesson.map((i) => ({ exerciseId: i.ex.id, score: 75, tries: 1 })) }, { now: new Date(iso(1)), today: "2026-08-02", id: "pl" });
  ok(pl.state.levels[AREA.point].sessions.length === 1, "a lesson with drills saves");
  const boost = buildBoosterSession(withFocus, AREA.fillers, t0);
  ok(boost.length === 5 && boost.every((i) => i.area === AREA.fillers && i.role === "focus") && boost.filter((i) => i.method === "pause-drill").length >= 4, "booster: 5 items in the new method", boost.map((i) => i.ex.id));
  const boosted = applySession(withFocus, { mode: "booster", target: AREA.fillers, levelId: null, results: boost.map((i) => ({ exerciseId: i.ex.id, score: 70, tries: 1, areas: { [AREA.fillers]: 70, [AREA.pace]: 75 } })) }, { now: new Date(iso(16)), today: "2026-08-17", id: "b1" });
  ok(!boosted.state.focus[AREA.fillers]?.boosterDue && boosted.state.boosters.length === 1, "finishing the booster clears it");
  ok(boostersDue({ ...withFocus, focus: { ...withFocus.focus, "th-sounds": { ...newFocusState("shadow", iso(0)), boosterDue: true } } }, "confident").join() === AREA.fillers, "boosters are listed per course");
  ok(nextSteps(withFocus, new Date(iso(16)), "confident")[0]?.href === `/booster/${AREA.fillers}`, "Learn shows the Clear & Confident booster first");

  // ---------- pause marks ----------
  const script = "Revenue grew / costs stayed flat / and we hired five people.";
  const w = (word: string, offset: number) => ({ word, score: 90, errorType: "None", phonemes: [], monotone: false, offset, duration: 0.3 });
  const paused = ["revenue", "grew", "costs", "stayed", "flat", "and", "we", "hired", "five", "people"].map((x, i) => w(x, i * 0.35 + (i >= 2 ? 0.5 : 0) + (i >= 5 ? 0.5 : 0)));
  const rushed = paused.map((x, i) => ({ ...x, offset: i * 0.33 }));
  ok(JSON.stringify(pausesAtMarks(script, paused)) === '{"hits":2,"total":2}' && JSON.stringify(pausesAtMarks(script, rushed)) === '{"hits":0,"total":2}', "pause drills: pauses at the marks are found");
  ok(pausesAtMarks(script, paused.slice(0, 4)) === null, "if the words can't be lined up, marks aren't scored");
  const drill = scoreSpeaking({ kind: "deliver", focus: AREA.fillers, transcript: "Revenue grew costs stayed flat and we hired five people.", verbatim: true, metrics: { wpm: 150, pausesPerMin: 0, clarity: 95, fluency: 90, prosody: 80, rhythm: null, pitchRange: 6, seconds: 4 }, endings: { measured: 1, falls: 1, rises: 0 }, marks: { hits: 0, total: 2 } });
  ok(drill.message.startsWith("You paused at 0 of 2") && drill.areas[AREA.pace] <= 50, "skipping the pauses costs pace and says so", drill);

  // ---------- daily review across courses ----------
  const grad = () => ({ sessions: [], graduatedAt: iso(0) });
  const both: AppState = { ...emptyState(), profile: P, levels: { [LEVELS[0].id]: grad(), [AREA.point]: grad(), [AREA.pace]: grad() } };
  ok(reviewableLevels(both).length === 3 && reviewableLevels({ ...both, profile: { ...P, tracks: ["confident"] as Track[] } }).length === 2, "review draws from every course the learner takes");
  let mixedOk = true;
  let sawBoth = false;
  for (let k = 0; k < 15; k++) {
    const rv = buildReviewSession(both, reviewableLevels(both), t0);
    const cc = rv.filter((i) => i.ex.id.startsWith("cc-")).length;
    sawBoth ||= cc > 0 && cc < rv.length;
    if (rv.length !== 8 || rv.filter((i) => i.ex.kind === "answer").length > REVIEW_MAX_ANSWERS) mixedOk = false;
    applySession(both, { mode: "review", levelId: null, results: rv.map((i) => ({ exerciseId: i.ex.id, score: 80, tries: 1 })) }, { now: new Date(iso(1)), today: "2026-08-02", id: `rv${k}` });
  }
  ok(mixedOk && sawBoth, "review: 8 items from both courses, at most 2 spoken answers, and it saves");
  // The Phase 2 bug: a due spaced review adds a quick check on fresh material, which review sessions used to reject.
  const dueAccent: AppState = { ...both, profile: { ...P, tracks: ["accent"] as Track[] }, sounds: { "th-sounds": { ...mm(85), stage: "stable", stableSince: iso(-30), reviewBox: 1, reviewDue: iso(-1) } } };
  const rvDue = buildReviewSession(dueAccent, reviewableLevels(dueAccent), t0);
  const dueItem = rvDue.find((i) => i.role === "review");
  let saved = true;
  try {
    applySession(dueAccent, { mode: "review", levelId: null, results: rvDue.map((i) => ({ exerciseId: i.ex.id, score: 85, tries: 1 })) }, { now: new Date(iso(1)), today: "2026-08-02", id: "rvd" });
  } catch {
    saved = false;
  }
  ok(!!dueItem && !dueItem.ex.id.startsWith(LEVELS[0].id) && saved, "a review with a due spaced-review check now saves", dueItem?.ex.id);
  let rejected = false;
  try {
    applySession(both, { mode: "review", levelId: null, results: [{ exerciseId: bankItems("passage")[0].ex.id, score: 80 }, { exerciseId: LEVELS[0].pool[0].id, score: 80 }] }, { now: new Date(iso(1)), today: "2026-08-02", id: "rvx" });
  } catch (e) {
    rejected = e instanceof ProgressError;
  }
  ok(rejected, "check-up items still can't be slipped into a review");
}

/* ---------------- live speech scoring (server) ---------------- */
await (async () => {
  // Pitch tracking on the server's 16 kHz audio: a voiced sound gliding up or down at the end.
  const voiced = (hz: (t: number) => number, seconds: number) => {
    const out = new Float32Array(Math.round(seconds * 16_000));
    let phase = 0;
    for (let i = 0; i < out.length; i++) {
      phase += (2 * Math.PI * hz(i / 16_000)) / 16_000;
      out[i] = 0.3 * (Math.sin(phase) + 0.5 * Math.sin(2 * phase) + 0.25 * Math.sin(3 * phase));
    }
    return out;
  };
  const glide = (from: number, to: number) => (t: number) => (t < 0.7 ? from : from + ((to - from) * (t - 0.7)) / 0.4);
  const track = (samples: Float32Array, chunk: number) => {
    const tracker = createPitchTracker(16_000);
    for (let i = 0; i < samples.length; i += chunk) tracker.push(samples.subarray(i, i + chunk));
    return tracker.points;
  };
  const up = voiced(glide(150, 230), 1.1);
  const down = voiced(glide(220, 140), 1.1);
  ok(analyzeContour(track(up, 1600)).pattern === "rise" && analyzeContour(track(down, 1600)).pattern === "fall", "server pitch: rises and falls are heard at 16 kHz");
  const a1 = track(up, 1600);
  const a2 = track(up, 333);
  ok(a1.length > 20 && JSON.stringify(a1) === JSON.stringify(a2), "server pitch: the same points whatever the chunk size", a1.length);
  ok(Math.abs(a1[1].t - a1[0].t - (683 / 16)) < 0.01 && Math.abs(a1[5].f - 150) < 3, "server pitch: 43 ms frames on the audio clock, accurate Hz", a1.slice(0, 2));
  const f = pcm16ToFloat32(new Int16Array([-32768, 0, 16384]));
  ok(f[0] === -1 && f[1] === 0 && f[2] === 0.5, "PCM samples convert to floats");

  // The transcriber gets a valid WAV file.
  const wav = new Uint8Array(await wavFile([new Uint8Array([1, 0, 2, 0]), new Uint8Array([3, 0])], 16_000).arrayBuffer());
  const view = new DataView(wav.buffer);
  const tag = (at: number) => String.fromCharCode(...wav.slice(at, at + 4));
  ok(wav.length === 50 && tag(0) === "RIFF" && tag(8) === "WAVE" && view.getUint32(24, true) === 16_000 && view.getUint32(40, true) === 6 && wav[44] === 1, "WAV header + data");

  // Every spoken item in every course and bank can be sent to the scorer.
  const spoken = [...LEVELS.flatMap((l) => l.pool), ...CONFIDENT_LEVELS.flatMap((l) => l.pool), ...BANK.map((b) => b.ex)];
  const bad = spoken
    .map((ex) => ({ ex, task: speechTaskFor(ex, { focus: AREA.point }) }))
    .filter(({ ex, task }) => isSpeaking(ex) && !SpeechTaskSchema.safeParse(task).success)
    .map(({ ex }) => ex.id);
  ok(bad.length === 0 && spoken.filter(isSpeaking).length > 300, "every spoken item makes a valid scoring task", { bad: bad.slice(0, 5), spoken: spoken.filter(isSpeaking).length });
  const parses = (task: unknown) => SpeechTaskSchema.safeParse(task).success;
  ok(
    !parses({ kind: "phrase", text: "  " }) &&
      !parses({ kind: "word", text: "x".repeat(61) }) &&
      !parses({ kind: "sing", text: "la" }) &&
      !parses({ kind: "speaking", exercise: "answer", focus: "nope" }) &&
      !parses({ kind: "speaking", exercise: "answer", focus: null, limit: 3 }) &&
      parses({ kind: "speaking", exercise: "deliver", focus: null, script: "Revenue grew / costs fell." }),
    "scoring tasks are validated",
  );
  ok(
    !SpeechClientMessageSchema.safeParse({ type: "start", task: { kind: "talk" } }).success && SpeechClientMessageSchema.safeParse({ type: "stop" }).success,
    "stream messages are validated (start needs a token)",
  );

  // The session, with a fake scorer: what a client sees, message by message.
  const said = (text: string): Assessment => ({
    text,
    accuracy: 90,
    fluency: 90,
    completeness: 100,
    prosody: 85,
    pron: 90,
    snr: 30,
    confidence: 0.9,
    words: text
      .replace(/[.,]/g, "")
      .split(" ")
      .map((word, i) => ({ word, score: 90, errorType: "None", monotone: false, offset: 0.2 + i * 0.4, duration: 0.3, phonemes: [{ phoneme: "ə", score: 90, duration: 0.1 }] })),
  });
  interface Fake {
    opts?: RecognizeOptions;
    bytes: number[];
    ended: boolean;
    aborted: boolean;
  }
  /** `endAfter`: the scorer ends by itself after this many bytes (a scripted sentence). */
  const fakeScorer = (outcome: RecognitionOutcome, endAfter?: number) => {
    const fake: Fake = { bytes: [], ended: false, aborted: false };
    const recognize: SpeechDeps["recognize"] = (opts) => {
      fake.opts = opts;
      let resolve!: (o: RecognitionOutcome) => void;
      const result = new Promise<RecognitionOutcome>((r) => (resolve = r));
      return {
        write(pcm) {
          fake.bytes.push(...new Uint8Array(pcm));
          opts.onInterim(`heard ${fake.bytes.length}`);
          if (endAfter !== undefined && fake.bytes.length >= endAfter) resolve(outcome);
        },
        end() {
          fake.ended = true;
          resolve(outcome);
        },
        abort() {
          fake.aborted = true;
        },
        result,
      };
    };
    return { fake, recognize };
  };
  const learner = { userId: "u-speech", orgId: null, orgRole: null };
  const calls = { transcribe: [] as Blob[], judge: 0 };
  const base: SpeechDeps = {
    authenticate: async (req) => (req.headers.get("authorization") === "Bearer good" ? learner : null),
    recognize: fakeScorer({ assessment: null, text: "", error: "no-speech" }).recognize,
    features: () => ({ voice: true, scoring: true, coach: true }),
    allow: () => true,
    transcribe: async (wav) => {
      calls.transcribe.push(wav);
      return "Um, so we help clinics, uh, book patients faster and cut no-shows.";
    },
    judge: async () => {
      calls.judge++;
      return { point: "yes", concise: "tight", tighter: "We help clinics book patients faster.", tip: "Start with the result." };
    },
    roleOf: async () => "founder",
  };
  const open = (deps: Partial<SpeechDeps> = {}) => {
    const sent: SpeechServerMessage[] = [];
    let closes = 0;
    const session = new SpeechSession((m) => sent.push(m), () => closes++, { ...base, ...deps });
    return { session, sent, closes: () => closes, types: () => sent.map((m) => m.type).filter((t) => t !== "interim").join(",") };
  };
  const start = (task: SpeechTask, token = "good") => JSON.stringify({ type: "start", token, task });
  const tick = () => new Promise((r) => setTimeout(r, 5));
  const pcm = (...bytes: number[]) => new Uint8Array(bytes).buffer;

  // Audio sent while the sign-in is being checked is kept, in order; odd-sized chunks stay whole samples.
  let letIn!: () => void;
  const slowAuth: SpeechDeps["authenticate"] = (req) => new Promise((r) => (letIn = () => r(req.headers.get("authorization") === "Bearer good" ? learner : null)));
  const phrase = fakeScorer({ assessment: said("Clear and to the point."), text: "Clear and to the point." });
  const s1 = open({ authenticate: slowAuth, recognize: phrase.recognize });
  s1.session.text(start({ kind: "phrase", text: "Clear and to the point." }));
  s1.session.binary(pcm(1, 2, 3));
  s1.session.binary(pcm(4, 5, 6, 7, 8));
  s1.session.text(JSON.stringify({ type: "stop" }));
  letIn();
  await tick();
  ok(phrase.fake.bytes.join() === "1,2,3,4,5,6,7,8" && phrase.fake.opts?.referenceText === "Clear and to the point." && !phrase.fake.opts.continuous, "early audio is replayed in order, whole samples, scored against the text", phrase.fake.bytes);
  const r1 = s1.sent.find((m) => m.type === "result");
  ok(s1.types() === "ready,processing,result" && r1?.type === "result" && r1.kind === "phrase" && r1.score.score === 90 && s1.closes() === 1, "stop before ready still ends cleanly: ready → processing → result → close", s1.types());
  s1.session.binary(pcm(9, 9));
  s1.session.text(JSON.stringify({ type: "stop" }));
  ok(s1.sent.length === new Set(s1.sent).size && s1.types() === "ready,processing,result" && s1.closes() === 1, "nothing happens after the result");

  // A scripted sentence ends by itself; interim text is passed on.
  const word = fakeScorer({ assessment: said("sheep"), text: "sheep" }, 4);
  const s2 = open({ recognize: word.recognize });
  s2.session.text(start({ kind: "word", text: "sheep", contrast: "ship" }));
  await tick();
  s2.session.binary(pcm(0, 1, 0, 1));
  await tick();
  ok(s2.types() === "ready,processing,result" && s2.sent.some((m) => m.type === "interim") && word.fake.ended, "a word ends by itself: processing, then the score", s2.types());

  // Refusals.
  const s3 = open();
  s3.session.text(start({ kind: "talk" }, "bad"));
  await tick();
  const e3 = s3.sent[0];
  ok(e3?.type === "error" && e3.error === "unauthorized" && s3.closes() === 1, "a bad token is refused and the socket closed");
  const s4 = open({ features: () => ({ voice: true, scoring: false, coach: true }) });
  s4.session.text(start({ kind: "talk" }));
  await tick();
  ok(s4.sent[0]?.type === "error" && (s4.sent[0] as { error: string }).error === "not-configured", "no Azure key: not-configured");
  const s5 = open();
  s5.session.text("not json");
  const s6 = open();
  s6.session.text(start({ kind: "talk" }));
  s6.session.text(start({ kind: "talk" }));
  ok((s5.sent[0] as { error?: string })?.error === "bad-request" && (s6.sent[0] as { error?: string })?.error === "bad-request", "garbage and a second start are refused");
  const s7 = open({ startTimeoutMs: 10 });
  await new Promise((r) => setTimeout(r, 30));
  ok((s7.sent[0] as { error?: string })?.error === "timeout" && s7.closes() === 1, "no start in time: timeout");
  const s8 = open({ allow: () => false });
  s8.session.text(start({ kind: "talk" }));
  await tick();
  ok((s8.sent[0] as { error?: string })?.error === "too-many", "rate limit: too-many");

  // At most three open attempts per learner.
  const held = [0, 1, 2].map(() => open({ recognize: fakeScorer({ assessment: said("a b c d e f"), text: "" }).recognize }));
  held.forEach((h) => h.session.text(start({ kind: "talk" })));
  await tick();
  const fourth = open();
  fourth.session.text(start({ kind: "talk" }));
  await tick();
  ok(held.every((h) => h.types() === "ready") && (fourth.sent[0] as { error?: string })?.error === "too-many", "a fourth open attempt is refused");
  held[0].session.disconnected();
  const fifth = open({ recognize: fakeScorer({ assessment: null, text: "" }).recognize });
  fifth.session.text(start({ kind: "talk" }));
  await tick();
  ok(fifth.types() === "ready", "leaving frees a slot");
  [held[1], held[2], fifth].forEach((h) => h.session.disconnected());

  // Leaving mid-recording stops the scorer and sends nothing more.
  const talk = fakeScorer({ assessment: said("a b c d e f"), text: "" });
  const s9 = open({ recognize: talk.recognize });
  s9.session.text(start({ kind: "talk" }));
  await tick();
  s9.session.binary(pcm(1, 0));
  s9.session.disconnected();
  await tick();
  ok(talk.fake.aborted && s9.types() === "ready" && talk.fake.opts?.continuous === true, "disconnecting aborts the scorer");

  // The longest recording: the server stops listening by itself.
  const long = fakeScorer({ assessment: said("Clear and to the point."), text: "" });
  const s10 = open({ recognize: long.recognize });
  s10.session.text(start({ kind: "phrase", text: "Clear and to the point." }));
  await tick();
  for (let i = 0; i < 16; i++) s10.session.binary(new ArrayBuffer(32_000)); // 16 s at 16 kHz
  await tick();
  ok(long.fake.ended && long.fake.bytes.length === 15 * 32_000 && s10.types() === "ready,processing,result", "15 s cap for a sentence; extra audio ignored", long.fake.bytes.length);

  // Clear & Confident: transcript from the recording (WAV), Claude labels for answers only.
  const answerText = "So we help clinics book patients faster and cut no-shows in half.";
  const ans = fakeScorer({ assessment: said(answerText), text: answerText });
  const s11 = open({ recognize: ans.recognize });
  s11.session.text(start({ kind: "speaking", exercise: "answer", focus: AREA.fillers, prompt: "What does your company do?", limit: 30 }));
  await tick();
  s11.session.binary(pcm(1, 0, 2, 0));
  s11.session.text(JSON.stringify({ type: "stop" }));
  await tick();
  const r11 = s11.sent.find((m) => m.type === "result");
  const wavSent = calls.transcribe.at(-1);
  ok(
    r11?.type === "result" && r11.kind === "speaking" && r11.answer.verbatim && r11.answer.result.fillers.length === 2 && r11.answer.judge?.point === "yes" && calls.judge === 1,
    "answer: word-for-word transcript (fillers counted) + Claude's labels",
    r11,
  );
  ok(wavSent?.type === "audio/wav" && wavSent.size === 48, "the transcriber gets the streamed audio as WAV", wavSent?.size);
  const del = fakeScorer({ assessment: said(answerText), text: answerText });
  const s12 = open({ recognize: del.recognize, transcribe: async () => Promise.reject(new Error("down")) });
  s12.session.text(start({ kind: "speaking", exercise: "deliver", focus: AREA.pace, script: "So we help clinics / book patients faster." }));
  await tick();
  s12.session.binary(pcm(1, 0));
  s12.session.text(JSON.stringify({ type: "stop" }));
  await tick();
  const r12 = s12.sent.find((m) => m.type === "result");
  ok(r12?.type === "result" && r12.kind === "speaking" && !r12.answer.verbatim && r12.answer.transcript === answerText && !r12.answer.judge && calls.judge === 1, "delivery: no Claude call; transcriber down → the scorer's transcript");

  const quiet = open({ recognize: fakeScorer({ assessment: null, text: "", error: "no-speech" }).recognize });
  quiet.session.text(start({ kind: "talk" }));
  await tick();
  quiet.session.text(JSON.stringify({ type: "stop" }));
  await tick();
  ok((quiet.sent.at(-1) as { error?: string })?.error === "no-speech" && quiet.closes() === 1, "nothing said → no-speech");

  // A scoring bug ends that attempt with an error instead of crashing the server.
  const broken = fakeScorer({ assessment: { ...said("Hello there friend."), words: null as unknown as Assessment["words"] }, text: "Hello there friend." });
  const s13 = open({ recognize: broken.recognize });
  s13.session.text(start({ kind: "phrase", text: "Hello there friend." }));
  await tick();
  s13.session.text(JSON.stringify({ type: "stop" }));
  await tick();
  ok((s13.sent.at(-1) as { error?: string })?.error === "unavailable" && s13.closes() === 1, "a scoring failure is reported, not thrown", s13.types());

  // Pace advice names what was actually wrong (a fine speed isn't called slow).
  const marksMissed = scoreSpeaking({ kind: "deliver", focus: AREA.pace, transcript: answerText, verbatim: true, metrics: { wpm: 146, pausesPerMin: 0, clarity: 95, fluency: 90, prosody: 80, rhythm: null, pitchRange: 6, seconds: 3 }, endings: { measured: 1, falls: 1, rises: 0 }, marks: { hits: 0, total: 1 } });
  ok(marksMissed.message.startsWith("You paused at 0 of 1") && !marksMissed.message.includes("slow"), "missed pause marks aren't reported as slow speech", marksMissed.message);
  const rushed = scoreSpeaking({ kind: "deliver", focus: AREA.pace, transcript: answerText, verbatim: true, metrics: { wpm: 200, pausesPerMin: 0, clarity: 95, fluency: 90, prosody: 80, rhythm: null, pitchRange: 6, seconds: 6 }, endings: { measured: 1, falls: 1, rises: 0 } });
  ok(rushed.message.startsWith("200 words a minute is rushed"), "real speed problems are still named", rushed.message);
})();

/* ---------------- lessons and screens built on the server (step 4) ---------------- */
await (async () => {
  // The API description is generated from the code: it must be up to date.
  ok(JSON.stringify(buildSchemas()) === JSON.stringify(JSON.parse(readFileSync(SCHEMAS_FILE, "utf8"))), "api-schemas.json is up to date (else: npm run schemas)");
  ok(readFileSync(SWIFT_OPENAPI, "utf8") === swiftOpenapiText(), "the iPhone app's copy of the API description is up to date (else: npm run swift:export)");
  // Forms Apple's swift-openapi-generator can't read would silently drop fields in Swift.
  const doc = openapiDocument() as { paths: Record<string, Record<string, { operationId?: string }>>; components: { schemas: Record<string, unknown> } };
  const text = JSON.stringify(doc);
  const ids = Object.values(doc.paths).flatMap((p) => Object.values(p).map((o) => o.operationId));
  const unresolved = [...text.matchAll(/#\/components\/schemas\/(\w+)/g)].map((m) => m[1]).filter((n) => !(n in doc.components.schemas));
  ok(
    !text.includes('{"type":"null"}') && ids.every(Boolean) && new Set(ids).size === ids.length && unresolved.length === 0,
    "the published API description is Swift-ready (no anyOf-null, named operations, every reference resolves)",
    { unresolved: unresolved.slice(0, 3) },
  );

  // A learner the way the server builds them: a check-up, then a week of lessons (sample-learner.ts).
  const { fresh, learner: st, checkup: check, roleplay: role } = sampleLearners();
  ok(check.record.kind === "quick" && check.adaptive && check.minutes === 6 && check.items.every((i) => i.attempts.max === 1), "check-up: quick first, adaptive, one try each");
  const adapted = adaptLesson(fresh, resultsFor(check.items.slice(0, 10), (i) => (i % 3 ? 85 : 45)));
  ok(adapted.every((i) => i.attempts.max === 1 && (i.speech === null) === !isSpeaking(i.ex)), "check-up: adapted items come ready to play", adapted.length);
  ok(!!st.speech && Object.keys(st.levels).length >= 2 && st.checks.length === 2, "server-built check-up, practice, Clear & Confident, speaking-check and role-play lessons all save", Object.keys(st.levels));

  // Every lesson kind: spoken items carry a valid scoring task; tries follow the rules.
  const lessons: [string, Lesson][] = [
    ["practice", lessonOf(st, { mode: "practice", levelId: currentLevelOf(st, "accent")!.id })],
    ["practice (C&C)", lessonOf(st, { mode: "practice", levelId: CC_LEVELS[0].id })],
    ["check-up", lessonOf(st, { mode: "checkup", kind: "auto" })],
    ["speaking check", lessonOf(st, { mode: "checkup", kind: "speaking" })],
    ["role-play", role],
    ["booster", lessonOf(st, { mode: "booster", target: "cc-fillers" })],
  ];
  let speechOk = true;
  for (const [, lesson] of lessons)
    for (const item of lesson.items) {
      if ((item.speech === null) !== !isSpeaking(item.ex)) speechOk = false;
      if (item.speech && !SpeechTaskSchema.safeParse(item.speech).success) speechOk = false;
      if (item.attempts.max < 1 || (item.label && !item.label.text)) speechOk = false;
    }
  ok(speechOk, "every spoken lesson item has a valid speech task, tries and label", lessons.map(([n, l]) => `${n}:${l.items.length}`));
  const practice = lessons[0][1];
  ok(practice.record.mode === "practice" && practice.record.levelId === practice.level?.id && practice.level?.step === 1, "a practice lesson says what to send back to /sessions");
  ok(lessons[3][1].items.every((i) => i.speech?.kind === "speaking" && i.attempts.max === 1 && !i.attempts.showModel), "speaking check: one try, no model");
  ok(role.items.some((i) => i.speech?.kind === "speaking" && i.speech.exercise === "answer"), "role-play lines are scored as Clear & Confident answers");
  const ccSpoken = lessons[1][1].items.filter((i) => i.speech?.kind === "speaking");
  ok(
    ccSpoken.length > 0 &&
      ccSpoken.every((i) => i.speech?.kind === "speaking" && !!i.speech.focus && CONFIDENT_AREAS.some((a) => a.id === (i.speech as { focus: string }).focus)) &&
      ccSpoken.filter((i) => i.ex.id.startsWith(`${CC_LEVELS[0].id}-`)).every((i) => i.speech?.kind === "speaking" && i.speech.focus === CC_LEVELS[0].id) &&
      ccSpoken.every((i) => i.speech?.kind !== "speaking" || i.speech.exercise !== "answer" || typeof i.speech.limit === "number"),
    "C&C items carry their area (and answers a time limit)",
    ccSpoken.map((i) => i.ex.id),
  );

  // Gates, with the reason a client can show.
  const reason = (state: AppState, req: LessonRequest, canScore = true) => {
    const out = buildLesson(state, req, { canScore });
    return "blocked" in out ? out.blocked.reason : "ok";
  };
  ok(
    reason(fresh, { mode: "practice", levelId: LEVELS[6].id }) === "locked" &&
      reason(fresh, { mode: "exam", levelId: LEVELS[0].id }) === "exam-locked" &&
      reason(fresh, { mode: "practice", levelId: "nope" }) === "not-found" &&
      reason(fresh, { mode: "review" }) === "no-review" &&
      reason(fresh, { mode: "story" }) === "no-story" &&
      reason(fresh, { mode: "booster", target: "nope" }) === "not-found" &&
      reason(fresh, { mode: "roleplay", scenario: "client-call" }, false) === "needs-scoring" &&
      reason(fresh, { mode: "checkup", kind: "speaking" }, false) === "needs-scoring" &&
      reason(fresh, { mode: "checkup", kind: "quick" }, false) === "ok",
    "lessons that can't start say why",
  );
  const locked = buildLesson(fresh, { mode: "exam", levelId: LEVELS[0].id }, { canScore: true });
  ok("blocked" in locked && !!locked.blocked.mastery?.checks.length && locked.blocked.error === locked.blocked.message, "a locked exam comes with its checklist");
  ok(
    !LessonRequestSchema.safeParse({ mode: "practice" }).success &&
      !LessonRequestSchema.safeParse({ mode: "checkup", kind: "monthly" }).success &&
      LessonRequestSchema.safeParse({ mode: "review" }).success,
    "lesson requests are validated",
  );

  // Links become actions a phone can follow.
  const acts = ["/level/x/practice", "/level/x/exam", "/level/x", "/review/session", "/booster/th-sounds", "/story", "/roleplay/pitch", "/roleplay?track=confident", "/speaking-check", "/checkup", "/checkup/full", "/checkup/weekly", "/report", "/plan", "/learn?track=confident"].map(
    (h) => actionFor(h).type + ("mode" in actionFor(h) ? `:${(actionFor(h) as { mode: string }).mode}` : "kind" in actionFor(h) ? `:${(actionFor(h) as { kind: string }).kind}` : ""),
  );
  ok(
    acts.join() === "lesson:practice,lesson:exam,level,review,booster,story,roleplay,screen,checkup:speaking,checkup:auto,checkup:full,checkup:weekly,screen,screen,screen",
    "website links map to actions",
    acts,
  );

  // The Practice tab: every mode, recommended first, nothing startable that the server would refuse.
  {
    const now = at(9);
    const fresh9 = practiceView(fresh, now, { canScore: false });
    const ids = (v: typeof fresh9) => v.courses.flatMap((c) => c.sections.flatMap((s) => s.items.map((i) => i.id)));
    ok(
      fresh9.recommended[0]?.id === "checkup:auto" && fresh9.everyday[0].locked !== null && !fresh9.recommended.some((i) => i.locked),
      "practice (new learner): the first check-up is recommended; review stays locked until a level graduates",
      fresh9.recommended.map((i) => i.id),
    );
    ok(
      fresh9.courses.flatMap((c) => c.sections).filter((s) => s.id.endsWith("roleplays")).every((s) => s.items.every((i) => i.locked)),
      "practice: role-plays are locked when the server can't score speech",
    );
    const learner9 = practiceView(st, now, { canScore: true });
    ok(
      learner9.courses.map((c) => c.track).join() === "accent,confident" &&
        ids(learner9).includes("checkup:weekly") &&
        ids(learner9).includes("checkup:speaking") &&
        ids(learner9).some((i) => i.startsWith("roleplay:")) &&
        learner9.recommended.length <= 4 &&
        learner9.recommended.every((i) => i.due && !i.locked),
      "practice (learner): both courses, check-ups, speaking check and role-plays; recommended items are due and ready",
      learner9.recommended.map((i) => i.id),
    );
    const accentOnly: AppState = { ...st, profile: { ...st.profile!, tracks: ["accent"], mainTrack: "accent" } };
    ok(
      practiceView(accentOnly, now, { canScore: true }).courses.length === 1 &&
        homeView(accentOnly, now).addable.map((a) => a.track).join() === "confident" &&
        homeView(st, now).addable.length === 0,
      "Learn offers the course the learner doesn't take yet; Practice shows only taken courses",
    );
    const pv = progressView(st, now.today);
    ok(
      pv.courses.every((c) => c.recent.length > 0 && c.recent.length <= 20),
      "progress: each course has its own recent scores",
      pv.courses.map((c) => `${c.track}:${c.recent.length}`),
    );
  }

  // Every screen, for a real learner and a brand-new one, matches the API description exactly.
  const shapes: [string, () => string[]][] = [];
  for (const [who, state] of [["learner", st], ["new", fresh]] as const) {
    const now = at(9);
    shapes.push(
      [`${who} AppState`, () => schemaErrors("AppState", state)],
      [`${who} HomeView`, () => schemaErrors("HomeView", homeView(state, now))],
      [`${who} ProgressView`, () => schemaErrors("ProgressView", progressView(state, now.today))],
      [`${who} PlanView`, () => schemaErrors("PlanView", planView(state, now.now))],
      [`${who} RoleplayList`, () => schemaErrors("RoleplayList", roleplayList(state))],
      [`${who} PracticeView`, () => [true, false].flatMap((canScore) => schemaErrors("PracticeView", practiceView(state, now, { canScore })))],
      [`${who} WeeklyReport`, () => schemaErrors("WeeklyReport", weeklyReportOf(state, now.now))],
      [
        `${who} screens with calls`,
        () => {
          const calls = sampleTutor(state).summary;
          return [
            ...schemaErrors("HomeView", homeView(state, now, calls)),
            ...schemaErrors("ProgressView", progressView(state, now.today, calls)),
            ...schemaErrors("PracticeView", practiceView(state, now, { canScore: true }, calls)),
            ...schemaErrors("WeeklyReport", weeklyReportOf(state, now.now, calls)),
          ];
        },
      ],
      [`${who} LevelView ×${LEVELS.length + CC_LEVELS.length}`, () => [...LEVELS, ...CC_LEVELS].flatMap((l) => schemaErrors("LevelView", levelView(state, l.id)))],
    );
  }
  shapes.push(["Options", () => schemaErrors("Options", options())]);
  for (const [name, lesson] of lessons) shapes.push([`Lesson ${name}`, () => schemaErrors("Lesson", lesson)]);
  shapes.push(["AdaptedItems", () => schemaErrors("AdaptedItems", { items: adapted })]);
  shapes.push(["LessonBlocked", () => ("blocked" in locked ? schemaErrors("LessonBlocked", locked.blocked) : ["not blocked"])]);
  const bad = shapes.map(([name, run]) => [name, run()] as const).filter(([, errs]) => errs.length);
  ok(bad.length === 0, `${shapes.length} screens and lessons match the generated schemas (no missing or undocumented fields)`, bad.slice(0, 3));

  const home = homeView(st, at(9));
  ok(home.courses.length === 2 && home.courses[0].path.flatMap((p) => p.levels).length === LEVELS.length && home.courses[0].daily.cta.action.type !== "screen", "home: both courses, the whole path, a next step");
  const prog = progressView(st, day(9));
  ok(prog.sessions > 5 && prog.courses[0].skills.length > 0 && prog.badges.find((b) => b.id === "first-words")?.got === true && prog.heatmap.days.length === 91, "progress: sessions, skills, badges, activity");
})();

/* ---------------- profile fields can be cleared ---------------- */
{
  const cleared = ProfilePatchSchema.safeParse({ nativeLanguage: "", role: null, field: "tech" });
  ok(
    cleared.success && cleared.data.nativeLanguage === null && cleared.data.role === null && cleared.data.field === "tech" && !ProfilePatchSchema.safeParse({ field: "astronaut" }).success,
    "profile fields: \"\" or null clears, unknown ids are refused",
    cleared,
  );
}

/* ---------------- a long free answer still saves ---------------- */
{
  const many: Assessment = {
    text: "long answer",
    accuracy: 60,
    fluency: 70,
    completeness: 100,
    prosody: 70,
    pron: 62,
    words: Array.from({ length: 40 }, (_, i) => ({
      word: `word${i}`,
      score: 40,
      errorType: "Mispronunciation",
      monotone: false,
      offset: i * 0.4,
      duration: 0.3,
      phonemes: [{ phoneme: "θ", score: 30, heard: "s" }, { phoneme: "ɪ", score: 45 }],
    })),
  };
  const talkScore = assessTalk(many, []);
  ok(
    talkScore.found!.length === 12 && ItemResultSchema.safeParse({ exerciseId: "x", score: talkScore.score, issues: talkScore.found }).success,
    "a free answer with dozens of mistakes keeps the worst 12 issues, so the check-up still saves",
  );
}

/* ---------------- sign-in: website and iPhone tokens ---------------- */
await (async () => {
  const web = ["http://localhost:3457"];
  ok(partyAllowed("http://localhost:3457", web) && partyAllowed(undefined, web) && !partyAllowed("https://evil.example", web), "tokens: our website or the native app, not another site");
  const fake = (claims: Record<string, unknown> | null, isAuthenticated = true) => async () => ({
    isAuthenticated,
    toAuth: () => ({ userId: "user_1", orgId: null, orgRole: null, sessionClaims: claims }),
  });
  const req = new Request("http://api.local/v1/me");
  const app = await clerkAuthenticator(web, fake({ sub: "user_1" }))(req);
  const site = await clerkAuthenticator(web, fake({ sub: "user_1", azp: "http://localhost:3457" }))(req);
  const other = await clerkAuthenticator(web, fake({ sub: "user_1", azp: "https://evil.example" }))(req);
  const signedOut = await clerkAuthenticator(web, fake(null, false))(req);
  ok(app?.userId === "user_1" && site?.userId === "user_1" && other === null && signedOut === null, "iPhone tokens (no azp) are accepted; other sites' tokens are not");
})();

/* ---------------- the AI tutor ---------------- */
await tutorChecks(ok, sampleLearners().learner);

/* ---------------- the tutor's voice ---------------- */
await voiceChecks(ok);

console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
process.exit(fails ? 1 : 0);
