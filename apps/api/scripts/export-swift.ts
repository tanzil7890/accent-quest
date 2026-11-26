/*
 * Refreshes the iPhone app's API package (apps/ios/AccentQuestAPI):
 *  - Sources/AccentQuestAPI/openapi.json — the API description; the Swift client and models
 *    are generated from it when the package builds.
 *  - Tests/AccentQuestAPITests/Fixtures/*.json — responses built by the server's own code for
 *    a sample learner, which the Swift tests decode with the generated models.
 *
 *   npm run swift:export              then, in apps/ios/AccentQuestAPI:  swift test
 *
 * `npm test` fails if openapi.json here is older than the API.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Assessment } from "@accent-quest/core/assessment";
import { CONFIDENT_LEVELS } from "@accent-quest/core/confident";
import type { SpeechServerMessage } from "@accent-quest/core/contract";
import { LEVELS } from "@accent-quest/core/curriculum";
import { adaptLesson, buildLesson } from "@accent-quest/core/lessons";
import { currentLevel } from "@accent-quest/core/mastery";
import { applySession } from "@accent-quest/core/progress";
import { buildWeeklyReport } from "@accent-quest/core/report";
import { scoreAccentTask, scoreSpokenAnswer, speakingMeasures } from "@accent-quest/core/speech-task";
import { homeView, levelView, options, planView, practiceView, progressView, roleplayList } from "@accent-quest/core/views";
import { openapiDocument } from "../src/openapi";
import { at, lessonOf, resultsFor, sampleLearners } from "./sample-learner";
import { sampleTutor } from "./sample-tutor";

const here = path.dirname(fileURLToPath(import.meta.url));
export const SWIFT_PACKAGE = path.join(here, "..", "..", "ios", "AccentQuestAPI");
export const SWIFT_OPENAPI = path.join(SWIFT_PACKAGE, "Sources", "AccentQuestAPI", "openapi.json");
const FIXTURES = path.join(SWIFT_PACKAGE, "Tests", "AccentQuestAPITests", "Fixtures");

export const swiftOpenapiText = () => JSON.stringify(openapiDocument(), null, 2) + "\n";

/** A spoken sentence as the scorer reports it (for sample speech-stream results). */
function sampleAssessment(text: string): Assessment {
  const words = text.replace(/[.,?]/g, "").split(" ");
  return {
    text,
    accuracy: 86,
    fluency: 90,
    completeness: 100,
    prosody: 84,
    pron: 87,
    snr: 28,
    confidence: 0.92,
    words: words.map((word, i) => ({
      word,
      score: i === 1 ? 52 : 91,
      errorType: i === 1 ? "Mispronunciation" : "None",
      monotone: false,
      offset: 0.3 + i * 0.42,
      duration: 0.34,
      phonemes: [
        { phoneme: "θ", score: i === 1 ? 40 : 90, heard: i === 1 ? "s" : undefined, duration: 0.09 },
        { phoneme: "ɪ", score: 88, duration: 0.11 },
      ],
    })),
  };
}

function fixtures(): Record<string, unknown> {
  const { fresh, learner, checkup, roleplay } = sampleLearners();
  const now = at(9);
  const level = currentLevel(learner, "accent")!;
  const practice = lessonOf(learner, { mode: "practice", levelId: level.id });
  const blocked = buildLesson(fresh, { mode: "exam", levelId: LEVELS[0].id }, { canScore: true });
  const saved = applySession(learner, { ...practice.record, results: resultsFor(practice.items, () => 84) }, { ...at(9), id: "fx" });

  const said = sampleAssessment("I think this is the right path.");
  const pitch = Array.from({ length: 40 }, (_, i) => ({ t: i * 43, f: 140 + (i > 30 ? (i - 30) * 6 : 0) }));
  const task = { kind: "speaking" as const, exercise: "answer" as const, focus: "cc-point", prompt: "What does your company do?", limit: 30 };
  const answer = scoreSpokenAnswer(task, said, speakingMeasures(task, said, pitch), {
    transcript: "Um, I think this is, uh, the right path.",
    judge: { point: "partly", concise: "mostly-tight", tighter: "This is the right path.", tip: "Start with your answer." },
  });
  const stream: SpeechServerMessage[] = [
    { type: "ready" },
    { type: "interim", text: "I think this is" },
    { type: "processing" },
    { type: "result", kind: "phrase", score: scoreAccentTask({ kind: "phrase", text: said.text }, said, pitch), transcript: said.text },
    { type: "result", kind: "intonation", score: scoreAccentTask({ kind: "intonation", text: said.text, pattern: "rise" }, said, pitch), transcript: said.text },
    { type: "result", kind: "speaking", answer },
    { type: "error", error: "no-speech", message: "We didn't hear anything." },
  ];

  // A learner who also talks with the tutor: calls show up on Learn, Practice, Progress and the report.
  const calls = sampleTutor(learner).summary;
  return {
    "state": learner,
    "state-new": fresh,
    "home": homeView(learner, now, calls),
    "home-new": homeView(fresh, now),
    "progress": progressView(learner, now.today, calls),
    "plan": planView(learner, now.now),
    "plan-new": planView(fresh, now.now),
    "weekly-report": buildWeeklyReport(learner, now.now, calls),
    "level": levelView(learner, level.id),
    "level-locked": levelView(fresh, LEVELS[6].id),
    "roleplays": roleplayList(learner),
    "practice": practiceView(learner, now, { canScore: true }, calls),
    "practice-new": practiceView(fresh, now, { canScore: false }),
    "options": options(),
    "lesson-practice": practice,
    "lesson-confident": lessonOf(learner, { mode: "practice", levelId: CONFIDENT_LEVELS[0].id }),
    "lesson-checkup": checkup,
    "lesson-speaking-check": lessonOf(learner, { mode: "checkup", kind: "speaking" }),
    "lesson-roleplay": roleplay,
    "lesson-adapted": { items: adaptLesson(fresh, resultsFor(checkup.items.slice(0, 10), (i) => (i % 3 ? 85 : 45))) },
    "lesson-blocked": "blocked" in blocked ? blocked.blocked : null,
    "session-saved": { state: saved.state, outcome: saved.outcome },
    "speech-messages": stream,
    ...(() => {
      const t = sampleTutor(learner);
      return {
        "tutor-home": t.home,
        "tutor-home-new": t.homeNew,
        "tutor-report": t.report,
        "tutor-report-processing": t.reportProcessing,
        "tutor-calls": t.list,
        "tutor-phrases": t.phraseList,
        "tutor-memory": t.memoryView,
        "tutor-messages": t.messages,
      };
    })(),
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  writeFileSync(SWIFT_OPENAPI, swiftOpenapiText());
  mkdirSync(FIXTURES, { recursive: true });
  const all = fixtures();
  for (const [name, value] of Object.entries(all)) writeFileSync(path.join(FIXTURES, `${name}.json`), JSON.stringify(value, null, 2) + "\n");
  console.log(`openapi.json + ${Object.keys(all).length} fixtures → ${path.relative(process.cwd(), SWIFT_PACKAGE)}`);
}
