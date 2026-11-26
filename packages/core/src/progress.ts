import type {
  AppState,
  CheckupKind,
  FocusState,
  LearningPlan,
  PlanEvent,
  SessionMode,
  SessionRecord,
  SoundContext,
  SoundMastery,
  SpeechMetrics,
  SpeechProfile,
} from "./types";
import type { PhonemeStat, SoundIssue } from "./scoring";
import { LEVEL_BY_ID } from "./curriculum";
import { emptyProgress, evaluateLevel } from "./mastery";
import { resolveExercise, type Resolved } from "./catalog";
import { buildPlan, buildProfile } from "./plan";
import { applyRules, checkSeries, scheduleReviews, STAGE_LABEL, stageOf, stageRank, type Stage } from "./rules";
import { SCENARIO_BY_ID } from "./roleplay";
import { CALL_EXERCISE_ID, TOPIC_BY_ID } from "./tutor";
import { linearUpdate, nextMastery, observe, RATE, TARGET_BY_ID, TARGETS, type Step } from "./targets";
import { dayKey, daysBetween } from "./dates";

/*
 * Progress rules as pure functions. The server applies them to the learner's stored
 * history, so XP, streaks and graduation can't be granted from the browser; the client
 * uses the same helpers for display.
 */

export const SKILL_HISTORY = 30;

export interface ItemResult {
  exerciseId: string;
  /** The score that counted for this exercise (after retries). */
  score: number;
  /** Measured problems as short text, for the AI coach. */
  notes?: string[];
  tries?: number;
  engine?: "azure" | "browser" | "none";
  subscores?: { accuracy: number | null; fluency: number | null; completeness: number | null; prosody: number | null };
  /** Structured sound problems, stored for progress tracking. */
  issues?: SoundIssue[];
  /** Every measured sound's score (Azure only): what per-sound tracking is built on. */
  phonemes?: PhonemeStat[];
  /** Rhythm from vowel lengths, when the item had enough speech. */
  rhythm?: { score: number; npvi: number; vowels: number };
  /** Free speech: pace, pauses, clarity, melody range. */
  speech?: SpeechMetrics;
  /** "low" = too noisy/unclear to use for measuring progress. */
  quality?: "low";
  /** A quick check on new material (one try, no model): counts more toward the estimate. */
  check?: boolean;
  /** Clear & Confident items: score per measured area (point first, fillers, pace, …). */
  areas?: Record<string, number>;
}

export interface SessionOutcome {
  record: SessionRecord;
  xpGained: number;
  streakBefore: number;
  streakAfter: number;
  goalJustReached: boolean;
  graduated: boolean;
  /** Plan changes this session caused (method switches, boosters, stage moves). */
  events: PlanEvent[];
}

export function emptyState(): AppState {
  return {
    version: 1,
    profile: null,
    xp: 0,
    streak: { current: 0, best: 0, lastDay: null },
    days: {},
    levels: {},
    skills: {},
    reviews: [],
    sounds: {},
    speech: null,
    seen: {},
    checks: [],
    focus: {},
    events: [],
    content: [],
    trouble: [],
    boosters: [],
  };
}

/** Streak as it should be displayed today: it lapses if yesterday was missed. */
export function liveStreak(state: AppState, today = dayKey()): number {
  const last = state.streak.lastDay;
  if (!last) return 0;
  return daysBetween(last, today) <= 1 ? state.streak.current : 0;
}

export function xpToday(state: AppState, today = dayKey()): number {
  return state.days[today]?.xp ?? 0;
}

export function sessionsToday(state: AppState, today = dayKey()): number {
  return state.days[today]?.sessions ?? 0;
}

export function computeXp(results: ItemResult[], mode: SessionMode, passed: boolean): number {
  const avgScore = results.reduce((a, r) => a + r.score, 0) / (results.length || 1);
  let xp = results.reduce((a, r) => a + Math.round(r.score / 10), 0);
  xp += 10; // completion bonus
  if (avgScore >= 95) xp += 10; // near-perfect bonus
  if (mode === "exam" && passed) xp += 50;
  if (mode === "call") xp += 15; // a whole conversation
  return xp;
}

export class ProgressError extends Error {}

/** How one session moves a sound estimate; the database applies it atomically (new = A × stored + C). */
export interface SoundUpdate {
  target: string;
  /** "all" is the overall estimate. */
  context: "all" | SoundContext;
  A: number;
  C: number;
  steps: number;
  checks: number;
  /** The row to insert if the learner has none yet. */
  fresh: { estimate: number; baseline: number; observations: number; checks: number };
  /** Overall row only. */
  stage?: string | null;
  stableSince?: string | null;
  reviewBox?: number | null;
  reviewDue?: string | null;
}

/** Everything the database needs to write besides the session itself. */
export interface SessionEffects {
  sounds: SoundUpdate[];
  focus: { upsert: Record<string, FocusState>; remove: string[] };
  events: PlanEvent[];
  /** Check-ups: what was measured. Quick and full check-ups also rebuild the plan. */
  profile: SpeechProfile | null;
  /** A new plan version: rebuilt by a check-up, or reordered by the rules. */
  plan: LearningPlan | null;
  /** Spaced-review changes for areas that weren't otherwise updated. */
  reviews: { target: string; reviewBox: number | null; reviewDue: string | null }[];
}

export interface SessionInput {
  mode: SessionMode;
  levelId: string | null;
  results: ItemResult[];
  /** Check-ups: which kind. */
  kind?: CheckupKind;
  /** Boosters: the focus area. Stories: the story id. Role-plays: the scenario. */
  target?: string;
}

const CHECKUP_USES = new Set(["passage", "probe", "hear", "weekly", "shadow", "talk"]);
/** The Clear & Confident speaking check uses only its own items. */
const SPEAKING_CHECK_USES = new Set(["speaking"]);
/** Bank material lessons, reviews and boosters may use: quick checks, extra formats and drills (never check-up items). */
const PRACTICE_USES = new Set(["pulse", "format", "drill"]);

/** Check every result is a real exercise this kind of session may contain. */
function resolveResults(before: AppState, input: SessionInput): Resolved[] {
  const resolved = input.results.map((r) => {
    const res = resolveExercise(r.exerciseId, before.content);
    if (!res) throw new ProgressError("Unknown exercise.");
    return res;
  });
  switch (input.mode) {
    case "checkup":
      if (input.levelId) throw new ProgressError("A check-up isn't tied to a level.");
      if (input.kind === "speaking") {
        if (resolved.some((r) => !(r.source === "bank" && SPEAKING_CHECK_USES.has(r.use!))))
          throw new ProgressError("That isn't a speaking-check item.");
        return resolved;
      }
      if (resolved.some((r) => !(r.source === "wordbank" || (r.source === "bank" && CHECKUP_USES.has(r.use!)))))
        throw new ProgressError("That isn't a check-up item.");
      return resolved;
    case "review":
      // Graduated levels' exercises, plus spaced-review checks on fresh material.
      if (resolved.some((r) => r.source === "bank" && !PRACTICE_USES.has(r.use!))) throw new ProgressError("Unknown exercise.");
      if (!resolved.some((r) => r.source === "level")) throw new ProgressError("A review needs exercises from your levels.");
      return resolved;
    case "story": {
      const story = input.target;
      const ok = resolved.every((r, i) => {
        const g = before.content.find((c) => c.id === input.results[i].exerciseId);
        return r.source === "generated" && g?.kind === "story" && g.story?.id === story;
      });
      if (!story || !ok) throw new ProgressError("That isn't part of this story.");
      return resolved;
    }
    case "roleplay":
      if (!input.target || !SCENARIO_BY_ID[input.target]) throw new ProgressError("Unknown role-play.");
      if (resolved.some((r) => r.source !== "bank" || r.use !== "talk" || r.ex.kind !== "talk")) throw new ProgressError("That isn't part of this role-play.");
      return resolved;
    case "call":
      // Saved by the server at the end of a tutor call (never sent by an app).
      if (input.levelId || !input.target || !TOPIC_BY_ID[input.target]) throw new ProgressError("Unknown call topic.");
      if (resolved.some((r) => r.ex.id !== CALL_EXERCISE_ID)) throw new ProgressError("That isn't part of a call.");
      return resolved;
    case "booster": {
      const t = input.target;
      if (!t || !TARGET_BY_ID[t]) throw new ProgressError("Unknown booster area.");
      const fits = (r: Resolved) => (r.target === t || r.levelId === t) && (r.source !== "bank" || PRACTICE_USES.has(r.use!));
      if (!resolved.every(fits)) throw new ProgressError("That isn't part of this booster.");
      return resolved;
    }
  }
  const level = input.levelId ? LEVEL_BY_ID[input.levelId] : undefined;
  if (!level) throw new ProgressError("Unknown level.");
  const report = evaluateLevel(before, level);
  if (report.status === "locked") throw new ProgressError("That level is locked.");
  if (input.mode === "exam" && !report.examUnlocked) throw new ProgressError("The exam isn't unlocked yet.");
  const own = resolved.filter((r) => r.levelId === level.id).length;
  if (input.mode === "exam" && own !== resolved.length) throw new ProgressError("Exercise doesn't belong to this level.");
  // Practice may carry weak-area items and quick checks, but must be mostly this level.
  if (resolved.some((r) => r.source === "bank" && !PRACTICE_USES.has(r.use!))) throw new ProgressError("Exercise doesn't belong to this level.");
  if (own === 0 || own * 2 < resolved.length) throw new ProgressError("A lesson needs more of this level's exercises.");
  return resolved;
}

const average = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) / (xs.length || 1));

/** The sound area an IPA symbol belongs to, for remembering missed words. */
const areaOfPhoneme = (p: string | undefined) =>
  p ? (TARGETS.find((t) => "phonemes" in t.measure && t.measure.phonemes.includes(p))?.id ?? null) : null;

const newId = () => globalThis.crypto.randomUUID();

/**
 * Apply one finished session to a learner's state. Rejects sessions the learner isn't
 * entitled to (a locked level, or an exam before its graduation checks are met).
 *
 * A level's score only counts that level's own items, so focus items carried in from
 * weak areas never drag down (or prop up) graduation. Every item, wherever it's from,
 * updates the sound-area estimates. Check-ups record what they measured (quick and full
 * ones rebuild the plan), and the weekly rules then adjust how each focus area is taught.
 */
export function applySession(
  before: AppState,
  input: SessionInput,
  opts: { now: Date; today: string; id: string; newId?: () => string },
): { state: AppState; outcome: SessionOutcome; effects: SessionEffects } {
  if (!input.results.length) throw new ProgressError("A session needs at least one result.");
  const resolved = resolveResults(before, input);
  const level = input.mode === "practice" || input.mode === "exam" ? LEVEL_BY_ID[input.levelId!] : undefined;
  const makeId = opts.newId ?? newId;

  const { now, today } = opts;
  const at = now.toISOString();
  const counted = level ? input.results.filter((_, i) => resolved[i].levelId === level.id) : input.results;
  const score = average(counted.map((r) => r.score));
  const examPass = level ? evaluateLevel(before, level).examPassScore : 0;
  const passed = input.mode === "exam" ? score >= examPass : undefined;
  const xp = computeXp(input.results, input.mode, !!passed);
  const kind = input.mode === "checkup" ? (input.kind ?? "quick") : undefined;

  const record: SessionRecord = {
    id: opts.id,
    at,
    day: today,
    mode: input.mode,
    levelId: level ? level.id : null,
    score,
    xp,
    items: input.results.length,
    passed,
    kind,
    target: input.mode === "booster" || input.mode === "story" || input.mode === "roleplay" || input.mode === "call" ? input.target : undefined,
  };

  const last = before.streak.lastDay;
  const current =
    last === today ? before.streak.current : last && daysBetween(last, today) === 1 ? before.streak.current + 1 : 1;

  const skills = { ...before.skills };
  const seen = { ...before.seen };
  const steps: Record<string, Step[]> = {};
  const trouble = [...before.trouble];
  input.results.forEach((r, i) => {
    const res = resolved[i];
    seen[r.exerciseId] = at;
    const skill = res.levelId ?? res.target;
    if (skill) skills[skill] = [...(skills[skill] ?? []), r.score].slice(-SKILL_HISTORY);
    const check = input.mode === "checkup" || (!!r.check && res.source !== "level");
    for (const o of observe(r, res.ex, res.target)) {
      (steps[o.target] ??= []).push({
        score: o.score,
        alpha: (check ? RATE.check : RATE.practice) * o.weight,
        check,
        context: o.context,
      });
    }
    if (r.quality !== "low") {
      for (const issue of r.issues ?? []) {
        if (issue.kind !== "sound" || !issue.word) continue;
        trouble.unshift({ word: issue.word.toLowerCase().replace(/[^a-z']/g, ""), target: areaOfPhoneme(issue.expected), at });
      }
    }
  });

  // What a check-up measured. Quick and full check-ups (and the first speaking check) set
  // each estimate to what they measured — the best evidence we have; weekly ones and later
  // speaking checks count as strong practice evidence.
  const profile =
    kind !== undefined
      ? buildProfile(opts.id, at, input.results.map((result, i) => ({ result, resolved: resolved[i] })), kind)
      : null;
  const firstSpeakingCheck = kind === "speaking" && !before.checks.some((c) => c.kind === "speaking");
  const resets = kind === "quick" || kind === "full" || firstSpeakingCheck ? profile!.targets : {};

  const sounds: Record<string, SoundMastery> = { ...before.sounds };
  const updates: SoundUpdate[] = [];
  for (const [target, st] of Object.entries(steps)) {
    const prev = before.sounds[target];
    const next = nextMastery(prev, st, at)!;
    const checks = st.filter((x) => x.check).length;
    const reset = resets[target]?.score;
    const fresh = nextMastery(undefined, st, at)!;
    if (reset !== undefined) {
      next.estimate = reset;
      if (!prev) next.baseline = reset;
      fresh.estimate = reset;
      fresh.baseline = reset;
    }
    sounds[target] = next;
    const { A, C } = reset !== undefined ? { A: 0, C: reset } : linearUpdate(st);
    updates.push({
      target,
      context: "all",
      A,
      C,
      steps: st.length,
      checks,
      fresh: { estimate: fresh.estimate, baseline: fresh.baseline, observations: st.length, checks },
    });
    for (const ctx of ["word", "sentence", "free"] as const) {
      const cs = st.filter((x) => x.context === ctx);
      if (!cs.length) continue;
      const lin = linearUpdate(cs);
      const [first, ...rest] = cs;
      const r = linearUpdate(rest);
      const est = r.A * first.score + r.C;
      updates.push({
        target,
        context: ctx,
        A: lin.A,
        C: lin.C,
        steps: cs.length,
        checks: cs.filter((x) => x.check).length,
        fresh: { estimate: est, baseline: est, observations: cs.length, checks: cs.filter((x) => x.check).length },
      });
    }
  }

  const checks = profile ? [...before.checks, profile].slice(-24) : before.checks;
  let speech = before.speech;
  let plan: LearningPlan | null = null;
  if (profile && (kind === "quick" || kind === "full")) {
    plan = buildPlan(opts.id, at, profile, {
      nativeLanguage: before.profile?.nativeLanguage ?? null,
      englishGoal: before.profile?.englishGoal ?? null,
    });
    speech = { profile, plan };
  }

  // Stages: where each practised area now sits on the ladder.
  const events: PlanEvent[] = [];
  for (const u of updates) {
    if (u.context !== "all") continue;
    const m = sounds[u.target];
    const stage = stageOf(m, checkSeries(checks, u.target), m.stableSince, now);
    const stableSince = stageRank(stage) >= stageRank("stable") ? (m.stableSince ?? at) : null;
    const old = (m.stage ?? null) as Stage | null;
    if (old && stage && stageRank(stage) > stageRank(old) && stageRank(stage) >= stageRank("improving")) {
      events.push({
        id: makeId(),
        at,
        target: u.target,
        kind: "stage",
        reason: `${TARGET_BY_ID[u.target].name} moved up: ${STAGE_LABEL[old]} → ${STAGE_LABEL[stage]}.`,
      });
    }
    sounds[u.target] = { ...m, stage, stableSince };
    u.stage = stage;
    u.stableSince = stableSince;
  }

  // Spaced review: areas that are Stable or better are re-checked at growing intervals.
  const practised = Object.fromEntries(
    Object.entries(steps).map(([target, st]) => [target, st.reduce((a, x) => a + x.score, 0) / st.length]),
  );
  const reviewChanges = scheduleReviews({ ...before, sounds }, practised, now, (target, kind, reason) =>
    events.push({ id: makeId(), at, target, kind, reason }),
  );
  const reviews: SessionEffects["reviews"] = [];
  for (const c of reviewChanges) {
    sounds[c.target] = { ...sounds[c.target], reviewBox: c.reviewBox, reviewDue: c.reviewDue };
    const u = updates.find((x) => x.target === c.target && x.context === "all");
    if (u) {
      u.reviewBox = c.reviewBox;
      u.reviewDue = c.reviewDue;
    } else reviews.push(c);
  }
  for (const u of updates) {
    if (u.context !== "all" || u.reviewDue !== undefined) continue;
    u.reviewBox = sounds[u.target].reviewBox ?? null;
    u.reviewDue = sounds[u.target].reviewDue ?? null;
  }

  const levels = { ...before.levels };
  if (level) {
    const lp = levels[level.id] ?? emptyProgress();
    levels[level.id] = {
      sessions: [...lp.sessions, record],
      graduatedAt: lp.graduatedAt ?? (passed ? record.at : null),
    };
  }

  const day = before.days[today] ?? { xp: 0, sessions: 0 };
  const draft: AppState = {
    ...before,
    xp: before.xp + xp,
    streak: { current, best: Math.max(before.streak.best, current), lastDay: today },
    days: { ...before.days, [today]: { xp: day.xp + xp, sessions: day.sessions + 1 } },
    levels,
    skills,
    reviews: input.mode === "review" ? [...before.reviews, record] : before.reviews,
    sounds,
    speech,
    seen,
    checks,
    trouble: dedupeTrouble(trouble),
    boosters: input.mode === "booster" ? [...before.boosters, record] : before.boosters,
  };

  // The weekly rules: adjust how each focus area is taught (and maybe pull a level forward).
  const rules = applyRules(draft, now, makeId);
  const focus = { ...rules.focus };
  if (rules.order && draft.speech) {
    plan = { ...draft.speech.plan, id: makeId(), at, order: rules.order };
    draft.speech = { profile: draft.speech.profile, plan };
  }
  if (input.mode === "booster" && focus[input.target!]) focus[input.target!] = { ...focus[input.target!], boosterDue: false };
  events.push(...rules.events);
  const changed = Object.fromEntries(
    Object.entries(focus).filter(([id, fs]) => JSON.stringify(fs) !== JSON.stringify(before.focus[id])),
  );

  const state: AppState = { ...draft, focus, events: [...events.slice().reverse(), ...before.events].slice(0, 50) };
  const goal = before.profile?.dailyGoal ?? 50;
  const xpBefore = xpToday(before, today);
  return {
    state,
    outcome: {
      record,
      xpGained: xp,
      streakBefore: liveStreak(before, today),
      streakAfter: liveStreak(state, today),
      goalJustReached: xpBefore < goal && xpBefore + xp >= goal,
      graduated: !!passed,
      events,
    },
    effects: { sounds: updates, focus: { upsert: changed, remove: rules.removed }, events, profile, plan, reviews },
  };
}

/** Newest miss per word, at most 30. */
function dedupeTrouble(list: AppState["trouble"]): AppState["trouble"] {
  const seen = new Set<string>();
  return list
    .filter((t) => t.word && !seen.has(t.word) && (seen.add(t.word), true))
    .slice(0, 30);
}
