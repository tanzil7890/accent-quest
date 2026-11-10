import { assessIntonation, assessPhrase, assessTalk, assessWord, isLowQuality, speechMetrics, type Assessment } from "./assessment";
import type { SpeechTask, SpokenAnswer } from "./contract";
import { analyzeContour, type PitchPoint } from "./pitch";
import type { SpeechScore } from "./scoring";
import { endingsOf, pausesAtMarks, scoreSpeaking, type Endings, type Judge } from "./speaking";
import type { Exercise, SpeechMetrics } from "./types";

/*
 * One recorded attempt → the result the learner sees. The server runs this after the
 * pronunciation scorer finishes, with the pitch track it measured from the same audio, so
 * every client (website, iPhone) gets identical scores without re-implementing them.
 */

export type ScriptedTask = Extract<SpeechTask, { kind: "word" | "phrase" | "intonation" }>;
export type AccentTask = Exclude<SpeechTask, { kind: "speaking" }>;
export type SpeakingTask = Extract<SpeechTask, { kind: "speaking" }>;

export const isScripted = (t: SpeechTask): t is ScriptedTask => t.kind === "word" || t.kind === "phrase" || t.kind === "intonation";

/** The text the scorer compares against; empty for free speech. */
export const referenceText = (t: SpeechTask): string => (isScripted(t) ? t.text : "");

/** Pitch is only needed to score melody, pace and phrase endings. */
export const needsPitch = (t: SpeechTask): boolean => t.kind === "intonation" || t.kind === "talk" || t.kind === "speaking";

/**
 * What to tell the scorer for a spoken item, or null for items that aren't spoken.
 * Answers can carry the live question (the AI interviewer may ask its own) and a shorter
 * time limit (short-form drills); Clear & Confident items carry the area they practise.
 */
export function speechTaskFor(ex: Exercise, opts: { focus?: string | null; prompt?: string; limit?: number } = {}): SpeechTask | null {
  const focus = opts.focus ?? null;
  switch (ex.kind) {
    case "word":
      return ex.contrast ? { kind: "word", text: ex.word, contrast: ex.contrast } : { kind: "word", text: ex.word };
    case "phrase":
      return { kind: "phrase", text: ex.text };
    case "intonation":
      return { kind: "intonation", text: ex.text, pattern: ex.pattern };
    case "talk":
      return { kind: "talk" };
    case "answer":
      return { kind: "speaking", exercise: "answer", focus, prompt: opts.prompt ?? ex.prompt, limit: opts.limit ?? ex.seconds };
    case "deliver":
      return { kind: "speaking", exercise: "deliver", focus, script: ex.text };
    case "reframe":
      return { kind: "speaking", exercise: "reframe", focus, weak: ex.weak, model: ex.model };
    default:
      return null;
  }
}

/** Accent items: one score with word marks, sound issues and (for free speech) speaking measures. */
export function scoreAccentTask(task: AccentTask, a: Assessment, pitch: PitchPoint[]): SpeechScore {
  switch (task.kind) {
    case "word":
      return assessWord(task.text, task.contrast, a);
    case "phrase":
      return assessPhrase(task.text, a);
    case "intonation":
      return assessIntonation(task.text, task.pattern, a, analyzeContour(pitch));
    case "talk":
      return assessTalk(a, pitch);
  }
}

export interface SpeakingMeasures {
  metrics: SpeechMetrics | null;
  endings: Endings;
  marks: { hits: number; total: number } | null;
}

/** Clear & Confident: what the audio itself shows (pace, pauses, phrase endings, pause marks). */
export function speakingMeasures(task: SpeakingTask, a: Assessment, pitch: PitchPoint[]): SpeakingMeasures {
  return {
    metrics: speechMetrics(a, pitch),
    endings: endingsOf(a.words, pitch),
    marks: task.script?.includes(" / ") ? pausesAtMarks(task.script, a.words) : null,
  };
}

/**
 * Clear & Confident: the full result. `transcript` is the word-for-word transcript (null if
 * it failed: the scorer's own transcript is used instead, which has no fillers in it).
 */
export function scoreSpokenAnswer(
  task: SpeakingTask,
  a: Assessment,
  measures: SpeakingMeasures,
  extra: { transcript: string | null; judge: Judge | null },
): SpokenAnswer {
  const verbatim = !!extra.transcript;
  const transcript = extra.transcript || a.text;
  const result = scoreSpeaking({
    kind: task.exercise,
    focus: task.focus,
    transcript,
    verbatim,
    metrics: measures.metrics,
    endings: measures.endings,
    judge: extra.judge,
    limit: task.limit,
    weak: task.weak,
    model: task.model,
    marks: measures.marks,
  });
  if (isLowQuality(a)) result.quality = "low";
  return { result, transcript, verbatim, judge: extra.judge, speech: measures.metrics };
}
