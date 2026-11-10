import { ENGLISH_GOALS, FIELDS, NATIVE_LANGUAGES } from "./bank";
import { ROLES, TRACK_NAME, TRACKS } from "./confident";
import { ACCENTS, DAILY_GOALS, LANGUAGES, LEVEL_BY_ID, levelsOf, phaseOf, phasesOf } from "./curriculum";
import { addDays, lastNDays, parseDay } from "./dates";
import { levelSummary, type LevelSummary } from "./lessons";
import {
  blockingLevel,
  currentLevel,
  enabledTracks,
  evaluateLevel,
  graduatedLevels,
  planOrder,
  reviewableLevels,
  type LevelStatus,
  type MasteryReport,
} from "./mastery";
import { liveStreak, xpToday } from "./progress";
import { MIC_CHECK_PHRASE, VOICE_PREVIEW_PHRASE } from "./phrases";
import { nextSteps } from "./report";
import { ROLEPLAY_TURNS, scenariosFor } from "./roleplay";
import { checkSeries, METHOD_LABEL, REVIEW_DAYS, stageOf, STAGE_LABEL, trendPerWeek, type Stage } from "./rules";
import { confidentFocusTargets, focusTargets, isMeasured, soundStage, TARGET_BY_ID, TARGETS, type StageTone } from "./targets";
import type { AppState, CheckupKind, Level, LearningPlan, PlanEvent, SessionRecord, SpeechProfile, Track } from "./types";

/*
 * Ready-made screens: everything a client shows that is computed from the learner's state.
 * The website and the API (for the iPhone app) both use these, so they always agree. Plain
 * data only — no wording a client must re-derive, no web routes it must parse (each link
 * also comes as an `action`).
 */

/* ---------------- actions ---------------- */

/** Where a button or suggestion leads, for clients that don't use the website's routes. */
export type Action =
  | { type: "lesson"; mode: "practice" | "exam"; levelId: string }
  | { type: "review" }
  | { type: "booster"; target: string }
  | { type: "story" }
  | { type: "roleplay"; scenario: string }
  | { type: "checkup"; kind: CheckupKind | "auto" }
  | { type: "level"; levelId: string }
  | { type: "screen"; screen: "learn" | "plan" | "progress" | "report" | "roleplays" | "settings" };

/** The action for a website link (every link the views produce has one). */
export function actionFor(href: string): Action {
  const path = href.split("?")[0];
  const parts = path.split("/").filter(Boolean);
  if (parts[0] === "level" && parts[1]) {
    if (parts[2] === "practice" || parts[2] === "exam") return { type: "lesson", mode: parts[2], levelId: parts[1] };
    return { type: "level", levelId: parts[1] };
  }
  if (parts[0] === "review") return { type: "review" };
  if (parts[0] === "booster" && parts[1]) return { type: "booster", target: parts[1] };
  if (parts[0] === "story") return { type: "story" };
  if (parts[0] === "roleplay") return parts[1] ? { type: "roleplay", scenario: parts[1] } : { type: "screen", screen: "roleplays" };
  if (parts[0] === "speaking-check") return { type: "checkup", kind: "speaking" };
  if (parts[0] === "checkup") return { type: "checkup", kind: parts[1] === "full" || parts[1] === "weekly" ? parts[1] : "auto" };
  const screen = parts[0];
  if (screen === "plan" || screen === "progress" || screen === "report" || screen === "settings") return { type: "screen", screen };
  return { type: "screen", screen: "learn" };
}

export interface Step {
  title: string;
  body: string;
  tone: "flame" | "violet" | "brand";
  href: string;
  action: Action;
}

/* ---------------- daily ---------------- */

export interface Quest {
  id: "practice" | "xp" | "review";
  label: string;
  done: boolean;
  /** 0–1. */
  progress: number;
  /** "30/50" for the XP quest. */
  meta?: string;
}

export interface DailyPlan {
  quests: Quest[];
  /** The one button: what to do now. */
  cta: { label: string; style: "primary" | "gold" | "good"; href: string; action: Action };
}

/** Today's quests in one course, and what to do next. */
export function dailyPlan(state: AppState, track: Track, today: string): DailyPlan {
  const level = currentLevel(state, track);
  const report = level ? evaluateLevel(state, level) : null;
  const goal = state.profile?.dailyGoal ?? 50;
  const xp = xpToday(state, today);
  const practicedLevelToday = level ? (state.levels[level.id]?.sessions ?? []).some((s) => s.day === today && s.mode !== "review") : false;
  const hasReview = reviewableLevels(state).length > 0;
  const reviewedToday = state.reviews.some((r) => r.day === today);

  const quests: Quest[] = [];
  if (level) quests.push({ id: "practice", label: `Practice “${level.title}”`, done: practicedLevelToday, progress: practicedLevelToday ? 1 : 0 });
  quests.push({ id: "xp", label: `Earn ${goal} XP`, done: xp >= goal, progress: Math.min(1, xp / goal), meta: `${Math.min(xp, goal)}/${goal}` });
  if (hasReview) quests.push({ id: "review", label: "Daily review of past levels", done: reviewedToday, progress: reviewedToday ? 1 : 0 });

  const cta = (label: string, style: DailyPlan["cta"]["style"], href: string) => ({ label, style, href, action: actionFor(href) });
  return {
    quests,
    cta: !level
      ? cta("Daily review", "primary", "/review/session")
      : report?.examUnlocked
        ? cta("Take graduation exam", "gold", `/level/${level.id}/exam`)
        : !practicedLevelToday
          ? cta("Start today's lesson", "primary", `/level/${level.id}/practice`)
          : hasReview && !reviewedToday
            ? cta("Do daily review", "primary", "/review/session")
            : cta("Practice more", "good", `/level/${level.id}/practice`),
  };
}

export interface StreakView {
  days: number;
  best: number;
  practicedToday: boolean;
  message: string;
  /** The last 7 days, oldest first. */
  week: { day: string; weekday: string; active: boolean; today: boolean }[];
}

export function streakView(state: AppState, today: string): StreakView {
  const days = liveStreak(state, today);
  const practicedToday = state.streak.lastDay === today;
  return {
    days,
    best: state.streak.best,
    practicedToday,
    message: practicedToday
      ? "Streak secured for today!"
      : days > 0
        ? "Practice today to keep your streak alive."
        : "Complete a lesson to start a streak.",
    week: lastNDays(7, today).map((d) => ({
      day: d,
      weekday: parseDay(d).toLocaleDateString("en-US", { weekday: "narrow" }),
      active: (state.days[d]?.sessions ?? 0) > 0,
      today: d === today,
    })),
  };
}

/* ---------------- home (Learn) ---------------- */

export interface PathLevel {
  id: string;
  step: number;
  title: string;
  skill: string;
  status: LevelStatus;
  examUnlocked: boolean;
  testOut: boolean;
  practiceCount: number;
  /** One of the learner's focus areas right now. */
  focus: boolean;
  /** The bubble over the active level. */
  badge: "Test out?" | "Exam ready!" | "Continue" | "Start" | null;
}

export interface PathPhase {
  id: string;
  number: number;
  title: string;
  description: string;
  color: string;
  graduated: number;
  total: number;
  /** A finished phase whose sounds still slip in real speech. */
  stillWorking: string[];
  levels: PathLevel[];
}

/** One course's levels in the learner's own order, grouped by phase. */
export function levelPath(state: AppState, track: Track): PathPhase[] {
  const order = planOrder(state, track);
  const focus = new Set((track === "confident" ? confidentFocusTargets(state) : focusTargets(state)).map((t) => t.id));
  return phasesOf(track).map((phase) => {
    const levels = order.filter((l) => l.phaseId === phase.id);
    const graduated = levels.filter((l) => state.levels[l.id]?.graduatedAt).length;
    return {
      id: phase.id,
      number: phase.number,
      title: phase.title,
      description: phase.description,
      color: phase.color,
      graduated,
      total: levels.length,
      stillWorking: graduated === levels.length ? levels.filter((l) => focus.has(l.id)).map((l) => l.title) : [],
      levels: levels.map((level) => {
        const report = evaluateLevel(state, level);
        return {
          id: level.id,
          step: order.indexOf(level) + 1,
          title: level.title,
          skill: level.skill,
          status: report.status,
          examUnlocked: report.examUnlocked,
          testOut: report.testOut,
          practiceCount: report.practiceCount,
          focus: focus.has(level.id) && report.status !== "locked",
          badge:
            report.status !== "active" ? null : report.testOut ? "Test out?" : report.examUnlocked ? "Exam ready!" : report.practiceCount ? "Continue" : "Start",
        };
      }),
    };
  });
}

export interface CourseView {
  track: Track;
  name: string;
  emoji: string;
  graduated: number;
  total: number;
  current: LevelSummary | null;
  daily: DailyPlan;
  /** Suggestions, most important first (boosters, check-ups, reports, stories…). */
  steps: Step[];
  path: PathPhase[];
  /** Accent: the order comes from the learner's check-up. */
  personalOrder: boolean;
}

export interface HomeView {
  today: string;
  name: string;
  xp: number;
  goal: { target: number; today: number };
  streak: StreakView;
  mainTrack: Track;
  courses: CourseView[];
  /** Accent learners who haven't taken the first check-up yet. */
  suggestCheckup: boolean;
  /** Clear & Confident: a speaking check has been taken. */
  speakingMeasured: boolean;
}

export function homeView(state: AppState, at: { today: string; now: Date }): HomeView {
  const tracks = enabledTracks(state);
  const goal = state.profile?.dailyGoal ?? 50;
  return {
    today: at.today,
    name: state.profile?.name ?? "",
    xp: state.xp,
    goal: { target: goal, today: xpToday(state, at.today) },
    streak: streakView(state, at.today),
    mainTrack: state.profile?.mainTrack ?? tracks[0],
    courses: tracks.map((track) => {
      const meta = TRACKS.find((t) => t.id === track)!;
      const current = currentLevel(state, track);
      return {
        track,
        name: meta.name,
        emoji: meta.emoji,
        graduated: graduatedLevels(state, track).length,
        total: levelsOf(track).length,
        current: current ? levelSummary(state, current) : null,
        daily: dailyPlan(state, track, at.today),
        steps: nextSteps(state, at.now, track).map((s) => ({ ...s, action: actionFor(s.href) })),
        path: levelPath(state, track),
        personalOrder: track === "accent" && !!state.speech,
      };
    }),
    suggestCheckup: tracks.includes("accent") && !state.speech,
    speakingMeasured: state.checks.some((c) => c.kind === "speaking"),
  };
}

/* ---------------- one level ---------------- */

export interface LevelView {
  level: LevelSummary;
  phase: { id: string; number: number; title: string };
  mastery: MasteryReport;
  /** The level to graduate first, when this one is locked. */
  blockedBy: { id: string; title: string } | null;
  /** Practice and exam sessions, oldest first. */
  sessions: SessionRecord[];
  focus: boolean;
}

export function levelView(state: AppState, levelId: string): LevelView | null {
  const level = LEVEL_BY_ID[levelId];
  if (!level) return null;
  const phase = phaseOf(level);
  const blocker = blockingLevel(state, level);
  const track = level.track ?? "accent";
  const focus = (track === "confident" ? confidentFocusTargets(state) : focusTargets(state)).some((t) => t.id === level.id);
  return {
    level: levelSummary(state, level),
    phase: { id: phase.id, number: phase.number, title: phase.title },
    mastery: evaluateLevel(state, level),
    blockedBy: blocker ? { id: blocker.id, title: blocker.title } : null,
    sessions: state.levels[level.id]?.sessions ?? [],
    focus,
  };
}

/* ---------------- progress ---------------- */

export interface SkillStat {
  level: Level;
  /** Average of the last 10 attempts. */
  avg: number;
  /** Change between the older and newer halves of the history, or null with too little data. */
  trend: number | null;
  samples: number;
}

const mean = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) / (xs.length || 1));

export function skillStats(state: AppState, levels: Level[]): SkillStat[] {
  return levels
    .map((level) => {
      const hist = state.skills[level.id] ?? [];
      if (!hist.length) return null;
      const half = Math.floor(hist.length / 2);
      const trend = hist.length >= 6 ? mean(hist.slice(half)) - mean(hist.slice(0, half)) : null;
      return { level, avg: mean(hist.slice(-10)), trend, samples: hist.length };
    })
    .filter((s): s is SkillStat => s !== null);
}

/** First 5 sessions vs. the last 5 in one course, or null with fewer than 6. */
export function improvement(state: AppState, track: Track): { first: number; last: number; change: number } | null {
  const sessions = levelsOf(track)
    .flatMap((l) => state.levels[l.id]?.sessions ?? [])
    .sort((a, b) => a.at.localeCompare(b.at));
  if (sessions.length < 6) return null;
  const avg = (xs: SessionRecord[]) => Math.round(xs.reduce((a, s) => a + s.score, 0) / xs.length);
  const first = avg(sessions.slice(0, 5));
  const last = avg(sessions.slice(-5));
  return { first, last, change: last - first };
}

export interface Heatmap {
  goal: number;
  activeDays: number;
  /** Whole weeks ending this week, oldest first; `level` 0 (none) to 3 (goal reached). */
  days: { day: string; xp: number; level: 0 | 1 | 2 | 3; future: boolean }[];
}

export function heatmap(state: AppState, today: string, weeks = 13): Heatmap {
  const start = addDays(today, -((weeks - 1) * 7 + parseDay(today).getDay()));
  const goal = state.profile?.dailyGoal ?? 50;
  return {
    goal,
    activeDays: Object.values(state.days).filter((d) => d.sessions > 0).length,
    days: Array.from({ length: weeks * 7 }, (_, i) => {
      const day = addDays(start, i);
      const xp = state.days[day]?.xp ?? 0;
      return { day, xp, level: xp === 0 ? 0 : xp < goal * 0.5 ? 1 : xp < goal ? 2 : 3, future: day > today };
    }),
  };
}

export interface Badge {
  id: string;
  name: string;
  desc: string;
  got: boolean;
}

export function badges(state: AppState, tracks: Track[]): Badge[] {
  const sessions = Object.values(state.levels).flatMap((l) => l.sessions).concat(state.reviews);
  const levels = tracks.flatMap(levelsOf);
  const phaseDone = (id: string) => levels.filter((l) => l.phaseId === id).every((l) => state.levels[l.id]?.graduatedAt);
  return [
    { id: "first-words", name: "First words", desc: "Finish your first session", got: sessions.length > 0 },
    { id: "on-fire", name: "On fire", desc: "3-day streak", got: state.streak.best >= 3 },
    { id: "week-warrior", name: "Week warrior", desc: "7-day streak", got: state.streak.best >= 7 },
    { id: "unstoppable", name: "Unstoppable", desc: "30-day streak", got: state.streak.best >= 30 },
    { id: "sharpshooter", name: "Sharpshooter", desc: "Score 95%+ in a session", got: sessions.some((s) => s.score >= 95) },
    { id: "graduate", name: "Graduate", desc: "Graduate your first level", got: tracks.some((t) => graduatedLevels(state, t).length > 0) },
    { id: "xp-1000", name: "XP 1,000", desc: "Earn 1,000 XP", got: state.xp >= 1000 },
    ...tracks.flatMap(phasesOf).map((p) => ({
      id: `phase-${p.id}`,
      name: p.title,
      desc: tracks.length > 1 ? `${TRACK_NAME[p.track ?? "accent"]}: complete phase ${p.number}` : `Complete phase ${p.number}`,
      got: phaseDone(p.id),
    })),
  ];
}

export interface ProgressView {
  streak: number;
  xp: number;
  graduated: number;
  totalLevels: number;
  sessions: number;
  courses: {
    track: Track;
    name: string;
    graduated: number;
    total: number;
    next: { id: string; title: string } | null;
    improvement: { first: number; last: number; change: number } | null;
    skills: { levelId: string; skill: string; avg: number; trend: number | null; samples: number }[];
  }[];
  /** The last 30 practice and review sessions, oldest first (exams left out). */
  scores: SessionRecord[];
  heatmap: Heatmap;
  badges: Badge[];
}

export function progressView(state: AppState, today: string): ProgressView {
  const tracks = enabledTracks(state);
  const all = Object.values(state.levels)
    .flatMap((lp) => lp.sessions)
    .concat(state.reviews)
    .sort((a, b) => a.at.localeCompare(b.at));
  return {
    streak: liveStreak(state, today),
    xp: state.xp,
    graduated: tracks.reduce((a, t) => a + graduatedLevels(state, t).length, 0),
    totalLevels: tracks.flatMap(levelsOf).length,
    sessions: all.length,
    courses: tracks.map((track) => {
      const next = currentLevel(state, track);
      return {
        track,
        name: TRACK_NAME[track],
        graduated: graduatedLevels(state, track).length,
        total: levelsOf(track).length,
        next: next ? { id: next.id, title: next.title } : null,
        improvement: improvement(state, track),
        skills: skillStats(state, levelsOf(track)).map((s) => ({ levelId: s.level.id, skill: s.level.skill, avg: s.avg, trend: s.trend, samples: s.samples })),
      };
    }),
    scores: all.filter((s) => s.mode !== "exam").slice(-30),
    heatmap: heatmap(state, today),
    badges: badges(state, tracks),
  };
}

/* ---------------- accent plan ---------------- */

export interface SoundAreaRow {
  id: string;
  name: string;
  example: string;
  tip: string;
  measured: boolean;
  /** Now, and at the check-up (0–100). */
  now: number | null;
  start: number | null;
  status: { label: string; tone: StageTone };
  stage: Stage | null;
  stageLabel: string | null;
  /** Points per week across check-ups. */
  trend: number | null;
  /** Focus areas: how it's being taught now, and a fresh explanation if the method changed. */
  method: string | null;
  focusTip: string | null;
  /** Spaced review: when it's next checked. */
  reviewDue: string | null;
}

export interface PlanView {
  hasPlan: boolean;
  checkup: SpeechProfile | null;
  plan: LearningPlan | null;
  /** Up to 3 sounds to work on now, most important first. */
  focus: SoundAreaRow[];
  /** Every sound area. */
  areas: SoundAreaRow[];
  /** Fixed sounds checked again on a schedule (REVIEW_DAYS apart), soonest first. */
  reviewing: SoundAreaRow[];
  reviewDays: readonly number[];
  /** The course in the learner's order, with why each level is where it is. */
  order: { levelId: string; step: number; title: string; status: LevelStatus; testOut: boolean; focus: boolean; reason: string | null }[];
  /** Plan changes, newest first (up to 30). */
  events: PlanEvent[];
  /** Accent check-ups, oldest first. */
  checks: SpeechProfile[];
}

function soundRow(state: AppState, id: string, now: Date): SoundAreaRow {
  const t = TARGET_BY_ID[id];
  const m = state.sounds[id];
  const measured = isMeasured(m);
  const series = checkSeries(state.checks, id);
  const stage = stageOf(m, series, m?.stableSince, now);
  const fs = state.focus[id];
  return {
    id,
    name: t.name,
    example: t.example,
    tip: t.tip,
    measured,
    now: measured ? Math.round(m.estimate) : null,
    start: state.speech?.profile.targets[id]?.score ?? (m ? Math.round(m.baseline) : null),
    status: soundStage(m),
    stage,
    stageLabel: stage ? STAGE_LABEL[stage] : null,
    trend: trendPerWeek(series, now),
    method: fs ? METHOD_LABEL[fs.method] : null,
    focusTip: fs?.tip ?? null,
    reviewDue: m?.reviewDue ?? null,
  };
}

export function planView(state: AppState, now: Date): PlanView {
  const plan = state.speech?.plan ?? null;
  const focusIds = new Set(plan?.focus ?? []);
  return {
    hasPlan: !!state.speech,
    checkup: state.speech?.profile ?? null,
    plan,
    focus: focusTargets(state).map((t) => soundRow(state, t.id, now)),
    areas: TARGETS.map((t) => soundRow(state, t.id, now)),
    reviewing: Object.entries(state.sounds)
      .filter(([id, m]) => TARGET_BY_ID[id] && m.reviewDue)
      .sort((a, b) => Date.parse(a[1].reviewDue!) - Date.parse(b[1].reviewDue!))
      .map(([id]) => soundRow(state, id, now)),
    reviewDays: REVIEW_DAYS,
    order: planOrder(state).map((level, i) => {
      const report = evaluateLevel(state, level);
      return {
        levelId: level.id,
        step: i + 1,
        title: level.title,
        status: report.status,
        testOut: report.testOut,
        focus: focusIds.has(level.id),
        reason: plan?.reasons[level.id] ?? null,
      };
    }),
    events: state.events.slice(0, 30),
    checks: state.checks.filter((c) => c.kind !== "speaking"),
  };
}

/* ---------------- choices and lists ---------------- */

export interface Option {
  id: string;
  label: string;
}

/** Everything onboarding and settings offer (also fine to show before sign-in). */
export interface Options {
  languages: { id: string; name: string; native: string; code: string; available: boolean }[];
  accents: { id: string; name: string; region: string; flag: string; description: string; available: boolean }[];
  dailyGoals: { xp: number; label: string; detail: string }[];
  nativeLanguages: { id: string; name: string }[];
  englishGoals: Option[];
  fields: Option[];
  roles: Option[];
  tracks: { id: Track; name: string; tagline: string; emoji: string }[];
  /** What the learner says in the onboarding mic check, and the voice preview in settings. */
  micCheckPhrase: string;
  voicePreviewPhrase: string;
}

export function options(): Options {
  return {
    languages: LANGUAGES.map((l) => ({ ...l })),
    accents: ACCENTS.map((a) => ({ ...a })),
    dailyGoals: DAILY_GOALS.map((g) => ({ ...g })),
    nativeLanguages: NATIVE_LANGUAGES.map(({ id, name }) => ({ id, name })),
    englishGoals: ENGLISH_GOALS.map(({ id, label }) => ({ id, label })),
    fields: FIELDS.map(({ id, label }) => ({ id, label })),
    roles: ROLES.map(({ id, label }) => ({ id, label })),
    tracks: TRACKS.map((t) => ({ ...t })),
    micCheckPhrase: MIC_CHECK_PHRASE,
    voicePreviewPhrase: VOICE_PREVIEW_PHRASE,
  };
}

export interface RoleplayList {
  /** Turns in one conversation. */
  turns: number;
  /** `fits`: matches the learner's English goal (accent) or role (Clear & Confident). */
  courses: { track: Track; name: string; scenarios: { id: string; title: string; opener: string; fits: boolean }[] }[];
}

/** Role-plays for each course the learner takes, best fit first (their goal or role). */
export function roleplayList(state: AppState): RoleplayList {
  const goal = state.profile?.englishGoal ?? null;
  const role = state.profile?.role ?? null;
  return {
    turns: ROLEPLAY_TURNS,
    courses: enabledTracks(state).map((track) => ({
      track,
      name: TRACK_NAME[track],
      scenarios: scenariosFor(goal, track, role).map((s) => ({
        id: s.id,
        title: s.title,
        opener: s.opener,
        fits: track === "confident" ? !!role && !!s.roles?.includes(role) : !!goal && s.goals.includes(goal),
      })),
    })),
  };
}
