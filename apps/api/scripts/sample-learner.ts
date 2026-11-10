/*
 * A realistic learner for tests and samples, built the way the server builds one: lessons
 * from buildLesson, saved through applySession (the same rules as POST /v1/sessions).
 * A check-up, a week of accent lessons, a Clear & Confident lesson, a speaking check and
 * a role-play. Fixed dates, so screens are reproducible (item picks still vary).
 */
import { CONFIDENT_LEVELS } from "@accent-quest/core/confident";
import type { LessonRequest } from "@accent-quest/core/contract";
import { buildLesson, type Lesson, type LessonItem } from "@accent-quest/core/lessons";
import { currentLevel } from "@accent-quest/core/mastery";
import { applySession, emptyState } from "@accent-quest/core/progress";
import type { AppState, Track } from "@accent-quest/core/types";

export const day = (n: number) => `2026-09-${String(n).padStart(2, "0")}`;
export const at = (n: number) => ({ now: new Date(`${day(n)}T10:00:00.000Z`), today: day(n) });

export const SAMPLE_PROFILE = {
  name: "Sam",
  language: "en" as const,
  accent: "en-US" as const,
  dailyGoal: 50,
  createdAt: "2026-09-01T09:00:00.000Z",
  nativeLanguage: "hi",
  englishGoal: "work",
  field: "tech",
  orgSharing: null,
  tracks: ["accent", "confident"] as Track[],
  mainTrack: "accent" as Track,
  role: "founder",
};

export function lessonOf(state: AppState, req: LessonRequest, canScore = true): Lesson {
  const out = buildLesson(state, req, { canScore });
  if (!("lesson" in out)) throw new Error(`blocked: ${JSON.stringify(out.blocked)}`);
  return out.lesson;
}

export const resultsFor = (items: LessonItem[], score: (i: number) => number) => items.map((it, i) => ({ exerciseId: it.ex.id, score: score(i), tries: 1 }));

const record = (state: AppState, lesson: Lesson, score: (i: number) => number, n: number, id: string) =>
  applySession(state, { ...lesson.record, results: resultsFor(lesson.items, score) }, { ...at(n), id }).state;

/** A brand-new learner (onboarded, nothing done yet) and one with a week of practice. */
export function sampleLearners(): { fresh: AppState; learner: AppState; checkup: Lesson; roleplay: Lesson } {
  const fresh: AppState = { ...emptyState(), profile: SAMPLE_PROFILE };
  const checkup = lessonOf(fresh, { mode: "checkup", kind: "auto" });
  let st = record(fresh, checkup, (i) => (i % 3 ? 82 : 48), 1, "c1");
  for (let n = 2; n <= 7; n++) {
    const level = currentLevel(st, "accent")!;
    st = record(st, lessonOf(st, { mode: "practice", levelId: level.id }), (i) => 70 + n * 3 + (i % 2) * 5, n, `p${n}`);
  }
  st = record(st, lessonOf(st, { mode: "practice", levelId: CONFIDENT_LEVELS[0].id }), () => 78, 7, "cc1");
  const speaking = lessonOf(st, { mode: "checkup", kind: "speaking" });
  st = applySession(
    st,
    { ...speaking.record, results: speaking.items.map((i) => ({ exerciseId: i.ex.id, score: 72, areas: { "cc-fillers": 60 } })) },
    { ...at(8), id: "sc" },
  ).state;
  const roleplay = lessonOf(st, { mode: "roleplay", scenario: "investor-pitch" });
  st = record(st, roleplay, () => 75, 8, "rp");
  return { fresh, learner: st, checkup, roleplay };
}
