import type { AppState, Level, LevelProgress, SessionRecord, Track } from "./types";
import { LEVEL_BY_ID, LEVELS, levelsOf, trackOf } from "./curriculum";

export { trackOf };

/*
 * Graduation rules. A learner only graduates a level when we have evidence they are
 * actually improving — not just that they clicked through it:
 *
 *  1. Enough practice: at least MIN_SESSIONS practice sessions.
 *  2. Spaced practice: sessions on at least MIN_DAYS different days.
 *  3. Accuracy: the average of their recent sessions (after the first) meets the level's bar.
 *  4. Improvement: that recent average beats their first-ever session (their baseline)
 *     by MIN_IMPROVEMENT points. The target is capped at STRONG_START, and learners who
 *     started above it only need to hold their level.
 *
 * When all four hold, the graduation exam unlocks. Passing it (passScore + EXAM_MARGIN)
 * graduates the level. Failing it requires another practice session before a retake.
 *
 * With a personal plan (from the check-up), levels unlock in the plan's order, and a level
 * the learner already does well gets one "test out" exam straight away. Test-out levels
 * never block the next level.
 */
export const MASTERY = {
  MIN_SESSIONS: 3,
  MIN_DAYS: 2,
  RECENT_WINDOW: 3,
  MIN_IMPROVEMENT: 8,
  STRONG_START: 90,
  EXAM_MARGIN: 5,
} as const;

export type LevelStatus = "locked" | "active" | "graduated";

export interface MasteryCheck {
  id: "sessions" | "days" | "accuracy" | "improvement";
  label: string;
  detail: string;
  met: boolean;
  /** 0..1 progress toward this check, for progress rings. */
  progress: number;
}

export interface MasteryReport {
  status: LevelStatus;
  practiceCount: number;
  daysPracticed: number;
  baseline: number | null;
  recentAvg: number | null;
  improvement: number | null;
  checks: MasteryCheck[];
  checksMet: number;
  examUnlocked: boolean;
  /** Set when the last attempt was a failed exam and a practice session is required first. */
  needsPracticeBeforeRetake: boolean;
  examPassScore: number;
  lastExam: SessionRecord | null;
  /** The check-up says they already do this well: the exam is open without the practice checks. */
  testOut: boolean;
}

const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);

export function emptyProgress(): LevelProgress {
  return { sessions: [], graduatedAt: null };
}

/**
 * Levels of one course in this learner's order. Accent: their plan's order (from the
 * check-up), or the standard order. Clear & Confident: always the course order — each
 * level builds on the one before.
 */
export function planOrder(state: AppState, track: Track = "accent"): Level[] {
  if (track === "confident") return levelsOf("confident");
  const plan = state.speech?.plan;
  if (!plan) return LEVELS;
  const ordered = plan.order.map((id) => LEVEL_BY_ID[id]).filter(Boolean);
  const seen = new Set(ordered.map((l) => l.id));
  return [...ordered, ...LEVELS.filter((l) => !seen.has(l.id))];
}

/** The level's number in this learner's own path (1-based). */
export function stepNumber(state: AppState, level: Level): number {
  return planOrder(state, trackOf(level)).findIndex((l) => l.id === level.id) + 1 || level.number;
}

/** Clear & Confident: a level can be tested out once a speaking check measured its area at 85+. */
export const CONFIDENT_TEST_OUT = 85;

function inTestOut(state: AppState, level: Level): boolean {
  if (trackOf(level) === "confident") {
    const m = state.sounds[level.id];
    return !!m && m.checks >= 1 && m.estimate >= CONFIDENT_TEST_OUT && state.checks.some((c) => c.kind === "speaking" && c.targets[level.id]);
  }
  return !!state.speech?.plan.testOut.includes(level.id);
}

/** The first earlier level (in plan order) that still has to be graduated, if any. */
export function blockingLevel(state: AppState, level: Level): Level | null {
  const order = planOrder(state, trackOf(level));
  const idx = order.findIndex((l) => l.id === level.id);
  return order.slice(0, idx).find((l) => !inTestOut(state, l) && !state.levels[l.id]?.graduatedAt) ?? null;
}

export function levelStatus(state: AppState, level: Level): LevelStatus {
  const lp = state.levels[level.id];
  if (lp?.graduatedAt) return "graduated";
  // Once started, a level stays open, even if a new plan moves it later.
  if (lp?.sessions.length) return "active";
  if (inTestOut(state, level)) return "active";
  return blockingLevel(state, level) ? "locked" : "active";
}

export function evaluateLevel(state: AppState, level: Level): MasteryReport {
  const lp = state.levels[level.id] ?? emptyProgress();
  const status = levelStatus(state, level);
  const practice = lp.sessions.filter((s) => s.mode === "practice");
  const exams = lp.sessions.filter((s) => s.mode === "exam");
  const baseline = practice[0]?.score ?? null;
  const recent = practice.slice(1).slice(-MASTERY.RECENT_WINDOW).map((s) => s.score);
  const recentAvg = avg(recent);
  const daysPracticed = new Set(practice.map((s) => s.day)).size;
  const improvement = baseline !== null && recentAvg !== null ? recentAvg - baseline : null;
  // Beat your baseline by MIN_IMPROVEMENT points — but never require more than STRONG_START,
  // and anyone already above it just has to hold their level.
  const improvementTarget =
    baseline === null ? null : Math.min(baseline + MASTERY.MIN_IMPROVEMENT, Math.max(MASTERY.STRONG_START, baseline));

  const checks: MasteryCheck[] = [
    {
      id: "sessions",
      label: `Complete ${MASTERY.MIN_SESSIONS} practice sessions`,
      detail: `${Math.min(practice.length, MASTERY.MIN_SESSIONS)}/${MASTERY.MIN_SESSIONS} done`,
      met: practice.length >= MASTERY.MIN_SESSIONS,
      progress: Math.min(1, practice.length / MASTERY.MIN_SESSIONS),
    },
    {
      id: "days",
      label: `Practice on ${MASTERY.MIN_DAYS} different days`,
      detail: `${Math.min(daysPracticed, MASTERY.MIN_DAYS)}/${MASTERY.MIN_DAYS} days`,
      met: daysPracticed >= MASTERY.MIN_DAYS,
      progress: Math.min(1, daysPracticed / MASTERY.MIN_DAYS),
    },
    {
      id: "accuracy",
      label: `Recent average of ${level.passScore}% or more`,
      detail:
        recentAvg !== null
          ? `Currently ${recentAvg}%`
          : practice.length === 1
            ? "Counts from your next session"
            : "No data yet",
      met: recentAvg !== null && recentAvg >= level.passScore,
      progress: recentAvg === null ? 0 : Math.min(1, recentAvg / level.passScore),
    },
    {
      id: "improvement",
      label: improvementTarget === null ? "Beat your first-session score" : `Beat your baseline: reach ${improvementTarget}%`,
      detail:
        baseline === null
          ? "Your first session sets your baseline"
          : recentAvg === null
            ? `Baseline ${baseline}%`
            : `Baseline ${baseline}% → now ${recentAvg}% (${improvement! >= 0 ? "+" : ""}${improvement})`,
      met: improvementTarget !== null && recentAvg !== null && recentAvg >= improvementTarget,
      progress:
        improvementTarget === null || recentAvg === null || baseline === null
          ? 0
          : Math.max(0, Math.min(1, (recentAvg - baseline) / Math.max(1, improvementTarget - baseline))),
    },
  ];

  const lastSession = lp.sessions[lp.sessions.length - 1];
  const needsPracticeBeforeRetake = lastSession?.mode === "exam" && !lastSession.passed;
  const checksMet = checks.filter((c) => c.met).length;
  // One shot: after a test-out exam, the level follows the normal road to graduation.
  const testOut = status === "active" && inTestOut(state, level) && exams.length === 0;

  return {
    status,
    practiceCount: practice.length,
    daysPracticed,
    baseline,
    recentAvg,
    improvement,
    checks,
    checksMet,
    examUnlocked: status === "active" && !needsPracticeBeforeRetake && (checksMet === checks.length || testOut),
    needsPracticeBeforeRetake,
    examPassScore: level.passScore + MASTERY.EXAM_MARGIN,
    lastExam: exams[exams.length - 1] ?? null,
    testOut,
  };
}

/** The level to work on now in one course: the first open one in order (test-out-only levels last). */
export function currentLevel(state: AppState, track: Track = "accent"): Level | null {
  const open = planOrder(state, track).filter((l) => levelStatus(state, l) === "active");
  return open.find((l) => !inTestOut(state, l) || state.levels[l.id]?.sessions.length) ?? open[0] ?? null;
}

/** Graduated levels of one course. */
export function graduatedLevels(state: AppState, track: Track = "accent"): Level[] {
  return levelsOf(track).filter((l) => state.levels[l.id]?.graduatedAt);
}

/** The courses the learner takes (accent if not set). */
export const enabledTracks = (state: AppState): Track[] => (state.profile?.tracks?.length ? state.profile.tracks : ["accent"]);

/** Graduated levels of every course the learner takes: what daily review draws from. */
export function reviewableLevels(state: AppState): Level[] {
  return enabledTracks(state).flatMap((t) => graduatedLevels(state, t));
}
