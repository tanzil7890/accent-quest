import type { TurnFeedback } from "./contract";
import { AREA_LABEL } from "./speaking";
import { TARGET_BY_ID } from "./targets";
import { coachTargets, type CoachTarget, type DrillWord } from "./accent-coach";
import { daysBetween } from "./dates";
import { enabledTracks } from "./mastery";
import {
  categoryOf,
  DEFAULT_SETTINGS,
  TOPIC_CATEGORIES,
  type PracticeResult,
  type TopicCategory,
  type TutorSettings,
  COURSE_BY_ID,
  coursesFor,
  levelOf,
  planNextCall,
  SKILL_NAME,
  TOPIC_BY_ID,
  topicsFor,
  TUTOR,
  TUTOR_SKILLS,
  weeksToNext,
  minutesLeft,
  type CallSummary,
  type SkillScores,
  type TopicIcon,
  type TopicKind,
  type TurnMeasure,
  type TutorPlan,
  type TutorSkillId,
  type VocabLabel,
} from "./tutor";
import { levelPath, streakView, type PathPhase, type StreakView } from "./views";
import type { AppState } from "./types";

/*
 * The tutor's screens, built on the server from the learner's saved calls, memory and
 * phrases (the iPhone app shows them as they are).
 */

/* ---------------- what's stored ---------------- */

export interface StoredTurn {
  who: "tutor" | "you";
  text: string;
  /** Tutor lines the learner talked over. */
  interrupted?: boolean;
  feedback?: TurnFeedback;
  measure?: TurnMeasure;
  /** A "say it better" attempt (not an answer: it isn't scored as one). */
  practice?: PracticeResult;
}

/** The written part of a report (Claude), saved with the call. */
export interface CallStory {
  summary: string;
  wins: string[];
  focus: { title: string; why: string; how: string };
  mistakes: { pattern: string; rule: string; examples: { wrong: string; right: string }[] }[];
  phrases: { text: string; note: string }[];
  vocabulary: { label: VocabLabel; upgrades: { word: string; better: string[] }[] };
  /** New things learned about the learner (become memory notes). */
  notes: string[];
  /** An idea for next time, in a few words. */
  next: string;
}

export interface StoredCall {
  id: string;
  topic: string;
  details: string | null;
  courseId: string | null;
  courseStep: number | null;
  status: "live" | "processing" | "ready" | "failed";
  localDay: string;
  seconds: number;
  plan: TutorPlan;
  turns: StoredTurn[];
  skills: SkillScores | null;
  overall: number | null;
  areas: Record<string, number> | null;
  report: CallStory | null;
  startedAt: string;
}

export interface MemoryNote {
  id: string;
  text: string;
  at: string;
}

export interface StoredMemory {
  notes: MemoryNote[];
  goal: string | null;
  goalDate: string | null;
  courseId: string | null;
  courses: Record<string, number>;
  settings: TutorSettings;
}

export const emptyMemory = (): StoredMemory => ({ notes: [], goal: null, goalDate: null, courseId: null, courses: {}, settings: { ...DEFAULT_SETTINGS } });

export interface StoredPhrase {
  id: string;
  callId: string | null;
  text: string;
  said: string | null;
  note: string;
  box: number;
  dueDay: string;
  lastScore: number | null;
}

/* ---------------- shared pieces ---------------- */

export interface TopicCard {
  id: string;
  title: string;
  blurb: string;
  kind: TopicKind;
  icon: TopicIcon;
  /** Ask for details before calling (mock interview). */
  ask: { label: string; placeholder: string } | null;
  confident: boolean;
  category: TopicCategory;
}

export function topicCard(id: string): TopicCard {
  const t = TOPIC_BY_ID[id] ?? TOPIC_BY_ID.daily;
  return {
    id: t.id,
    title: t.title,
    blurb: t.blurb,
    kind: t.kind,
    icon: t.icon,
    ask: t.ask ?? null,
    confident: t.track === "confident",
    category: categoryOf(t),
  };
}

export interface CallListItem {
  id: string;
  at: string;
  day: string;
  topic: { id: string; title: string; icon: TopicIcon };
  seconds: number;
  status: StoredCall["status"];
  overall: number | null;
  level: string | null;
  summary: string | null;
}

export function callListItem(c: StoredCall): CallListItem {
  const t = topicCard(c.topic);
  return {
    id: c.id,
    at: c.startedAt,
    day: c.localDay,
    topic: { id: t.id, title: t.title, icon: t.icon },
    seconds: c.seconds,
    status: c.status,
    overall: c.overall,
    level: c.overall === null ? null : levelOf(c.overall).id,
    summary: c.report?.summary ?? null,
  };
}

export interface CallList {
  calls: CallListItem[];
}

/** What a call adds to planning: its scores, recurring mistakes and unclear words. */
export function callSummary(c: StoredCall): CallSummary {
  const fixes = new Map<string, number>();
  const weak = new Map<string, number>();
  for (const t of c.turns) {
    for (const f of t.feedback?.fixes ?? []) {
      if (f.kind !== "grammar" && f.kind !== "word") continue;
      const k = `“${f.wrong}” → “${f.right}”`;
      fixes.set(k, (fixes.get(k) ?? 0) + 1);
    }
    for (const w of t.feedback?.weak ?? []) weak.set(w.word.toLowerCase(), Math.min(weak.get(w.word.toLowerCase()) ?? 100, w.score));
  }
  const mistakes = c.report?.mistakes.length
    ? c.report.mistakes.map((m) => (m.examples[0] ? `${m.pattern} (“${m.examples[0].wrong}” → “${m.examples[0].right}”)` : m.pattern))
    : [...fixes.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  return {
    id: c.id,
    day: c.localDay,
    topic: c.topic,
    seconds: c.seconds,
    skills: c.skills ?? { pronunciation: null, fluency: null, grammar: null, vocabulary: null, confidence: null },
    overall: c.overall,
    areas: c.areas ?? {},
    focus: c.plan.focus.id,
    mistakes: mistakes.slice(0, 4),
    weakWords: [...weak.entries()].sort((a, b) => a[1] - b[1]).map(([w]) => w).slice(0, 6),
    fix: c.report?.focus.title ?? null,
  };
}

/** The plan for the learner's next call. */
export function nextPlan(state: AppState, input: { calls: StoredCall[]; memory: StoredMemory; duePhrases: string[]; today: string }): TutorPlan {
  const { memory } = input;
  return planNextCall({
    calls: input.calls.filter((c) => c.status === "ready").map(callSummary),
    goal: memory.goal ? { text: memory.goal, date: memory.goalDate } : null,
    course: memory.courseId && COURSE_BY_ID[memory.courseId] ? { id: memory.courseId, done: memory.courses[memory.courseId] ?? 0 } : null,
    englishGoal: state.profile?.englishGoal ?? null,
    role: state.profile?.role ?? null,
    tracks: enabledTracks(state),
    duePhrases: input.duePhrases,
    today: input.today,
  });
}

/* ---------------- the Tutor tab ---------------- */

export interface SkillRow {
  id: TutorSkillId;
  name: string;
  what: string;
  score: number | null;
  /** Since the call before (null when either wasn't measured). */
  change: number | null;
}

export interface TutorHomeView {
  tutor: { name: string };
  /** False when the server lacks speech scoring, the voice or Claude. */
  available: boolean;
  minutes: { limit: number; left: number };
  streak: StreakView;
  plan: {
    topic: TopicCard;
    course: { id: string; title: string; step: number; total: number; aim: string } | null;
    focus: { label: string; why: string; tip: string };
    reason: string;
    /** Last call's one thing to fix, practised again in this call. */
    fix: string | null;
  };
  /**
   * Estimated speaking level: the average of the last (up to) three scored calls, so one good or
   * bad day doesn't move it. `calls`: how many calls it's based on.
   */
  level: {
    id: string;
    name: string;
    overall: number;
    progress: number;
    next: { id: string; name: string } | null;
    weeks: number | null;
    calls: number;
  } | null;
  skills: SkillRow[];
  goal: { text: string; date: string | null; daysLeft: number | null } | null;
  courses: {
    id: string;
    title: string;
    blurb: string;
    icon: TopicIcon;
    done: number;
    total: number;
    active: boolean;
    next: string | null;
    steps: { title: string; aim: string; topic: string; done: boolean }[];
  }[];
  /** Today's call, free talk and mock interview. */
  quick: TopicCard[];
  /** Situations, best fit first, and the shelves they're grouped on. */
  topics: TopicCard[];
  categories: { id: TopicCategory; title: string }[];
  recent: CallListItem[];
  /** What keeps coming up across recent calls: mistakes and sounds to work on. */
  review: {
    mistakes: { pattern: string; rule: string; example: { wrong: string; right: string } | null; calls: number }[];
    sounds: { target: string; name: string; tip: string; words: string[] }[];
  };
  settings: TutorSettings;
  /** Accent coaching: whether it's on, and the sounds the next call will work on. */
  accent: { on: boolean; sounds: CoachTarget[] };
  phrases: { due: number; total: number };
  notes: number;
  /** Clear & Confident: its level path lives in the Tutor tab. Null if the learner doesn't take it. */
  confident: { graduated: number; total: number; path: PathPhase[] } | null;
}

/** The level is the average of this many recent scored calls. */
export const LEVEL_CALLS = 3;
/** Recurring mistakes and sounds come from this many recent calls. */
export const REVIEW_CALLS = 6;

/** Mistakes that keep coming back (most calls first), and the sounds that slip most. */
export function reviewOf(calls: StoredCall[]): TutorHomeView["review"] {
  const mistakes = new Map<string, { pattern: string; rule: string; example: { wrong: string; right: string } | null; calls: number }>();
  for (const c of calls) {
    const seen = new Set<string>();
    for (const m of c.report?.mistakes ?? []) {
      const key = m.pattern.toLowerCase().replace(/[^a-z ]/g, "").trim();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const e = mistakes.get(key);
      if (e) e.calls++;
      else mistakes.set(key, { pattern: m.pattern, rule: m.rule, example: m.examples[0] ?? null, calls: 1 });
    }
  }
  const sounds = new Map<string, Map<string, number>>();
  for (const c of calls)
    for (const t of c.turns)
      for (const w of t.feedback?.weak ?? []) {
        if (!w.target) continue;
        const words = sounds.get(w.target) ?? sounds.set(w.target, new Map()).get(w.target)!;
        words.set(w.word.toLowerCase(), (words.get(w.word.toLowerCase()) ?? 0) + 1);
      }
  return {
    mistakes: [...mistakes.values()].sort((a, b) => b.calls - a.calls).slice(0, 5),
    sounds: [...sounds.entries()]
      .map(([target, words]) => ({
        target,
        name: TARGET_BY_ID[target]?.name ?? target,
        tip: TARGET_BY_ID[target]?.tip ?? "",
        words: [...words.entries()].sort((a, b) => b[1] - a[1]).map(([w]) => w).slice(0, 5),
        n: [...words.values()].reduce((a, b) => a + b, 0),
      }))
      .sort((a, b) => b.n - a.n)
      .slice(0, 3)
      .map(({ n, ...rest }) => (void n, rest)),
  };
}

/* ---------------- what calls add to the rest of the app ---------------- */

/**
 * The speaking level and skills from calls (the Tutor tab and the Progress tab show the same).
 * The level is the average of the last (up to) LEVEL_CALLS scored calls.
 */
export function speakingOf(calls: StoredCall[], today: string): Pick<TutorHomeView, "level" | "skills"> {
  const scored = calls.filter((c) => c.status === "ready" && c.overall !== null);
  const latest = calls.find((c) => c.status === "ready" && c.skills);
  const before = latest ? calls.find((c) => c !== latest && c.status === "ready" && c.skills && c.startedAt < latest.startedAt) : undefined;
  const history = [...scored].reverse().map((c) => ({ day: c.localDay, overall: c.overall! }));
  return {
    level: scored[0]
      ? (() => {
          const last = scored.slice(0, LEVEL_CALLS);
          const overall = Math.round(last.reduce((a, c) => a + c.overall!, 0) / last.length);
          const l = levelOf(overall);
          return {
            id: l.id,
            name: l.name,
            overall,
            progress: l.progress,
            next: l.next ? { id: l.next.id, name: l.next.name } : null,
            weeks: weeksToNext([...history.slice(0, -1), { day: history[history.length - 1].day, overall }], today),
            calls: last.length,
          };
        })()
      : null,
    skills: TUTOR_SKILLS.map((s) => {
      const score = latest?.skills?.[s.id] ?? null;
      const prev = before?.skills?.[s.id] ?? null;
      return { id: s.id, name: s.name, what: s.what, score, change: score !== null && prev !== null ? score - prev : null };
    }),
  };
}

/**
 * What calls with the tutor add to Learn, Practice, Progress and the weekly report, so a call
 * shows up everywhere it matters, not only in the Tutor tab.
 */
export interface CallsSummary {
  tutor: string;
  /** Calls work on this server (speech scoring, the voice and the AI). */
  available: boolean;
  /** A call with something said in it today. */
  calledToday: boolean;
  /** Speaking level and skills from calls (null level before the first scored call). */
  speaking: Pick<TutorHomeView, "level" | "skills">;
  /** The speaking level after each scored call, oldest first (up to 12). */
  history: { day: string; overall: number }[];
  /** Phrases saved from calls: due for review now, and in all. */
  phrases: { due: number; total: number };
  /** Mistakes that came up in recent calls, most often first. */
  mistakes: TutorHomeView["review"]["mistakes"];
  /** The last 7 days. */
  week: { calls: number; minutes: number };
}

export interface CallsSummaryInput {
  /** Newest first (any status). */
  calls: StoredCall[];
  duePhrases: number;
  totalPhrases: number;
  available: boolean;
}

export function callsSummary(input: CallsSummaryInput, at: { today: string; now: Date }): CallsSummary {
  const said = input.calls.filter((c) => c.status !== "live" && c.turns.some((t) => t.who === "you"));
  const weekAgo = at.now.getTime() - 7 * 86_400_000;
  const thisWeek = said.filter((c) => Date.parse(c.startedAt) >= weekAgo);
  return {
    tutor: TUTOR.name,
    available: input.available,
    calledToday: said.some((c) => c.localDay === at.today),
    speaking: speakingOf(said, at.today),
    history: said
      .filter((c) => c.status === "ready" && c.overall !== null)
      .slice(0, 12)
      .reverse()
      .map((c) => ({ day: c.localDay, overall: c.overall! })),
    phrases: { due: input.duePhrases, total: input.totalPhrases },
    mistakes: reviewOf(said.filter((c) => c.status === "ready").slice(0, REVIEW_CALLS)).mistakes,
    week: { calls: thisWeek.length, minutes: Math.round(thisWeek.reduce((a, c) => a + c.seconds, 0) / 60) },
  };
}

export interface TutorHomeInput {
  /** Newest first (any status). */
  calls: StoredCall[];
  memory: StoredMemory;
  duePhrases: string[];
  totalPhrases: number;
  usedSeconds: number;
  limitMinutes: number;
  available: boolean;
}

export function tutorHome(state: AppState, at: { today: string }, input: TutorHomeInput): TutorHomeView {
  const { memory, calls } = input;
  const plan = nextPlan(state, { calls, memory, duePhrases: input.duePhrases, today: at.today });
  const course = plan.course ? COURSE_BY_ID[plan.course.id] : null;
  const tracks = enabledTracks(state);
  const confidentPath = tracks.includes("confident") ? levelPath(state, "confident") : null;

  return {
    tutor: { name: TUTOR.name },
    available: input.available,
    minutes: { limit: input.limitMinutes, left: minutesLeft(input.usedSeconds, input.limitMinutes) },
    streak: streakView(state, at.today),
    plan: {
      topic: topicCard(plan.topic),
      course: plan.course && course ? { id: course.id, title: course.title, step: plan.course.step, total: course.steps.length, aim: plan.course.aim } : null,
      focus: { label: plan.focus.label, why: plan.focus.why, tip: plan.focus.tip },
      reason: plan.reason,
      fix: plan.fix,
    },
    ...speakingOf(calls, at.today),
    goal: memory.goal
      ? { text: memory.goal, date: memory.goalDate, daysLeft: memory.goalDate ? daysBetween(at.today, memory.goalDate) : null }
      : null,
    courses: coursesFor(state.profile?.englishGoal, state.profile?.role).map((c) => {
      const done = Math.min(c.steps.length, memory.courses[c.id] ?? 0);
      return {
        id: c.id,
        title: c.title,
        blurb: c.blurb,
        icon: c.icon,
        done,
        total: c.steps.length,
        active: memory.courseId === c.id,
        next: done < c.steps.length ? c.steps[done].title : null,
        steps: c.steps.map((s, i) => ({ title: s.title, aim: s.aim, topic: s.topic, done: i < done })),
      };
    }),
    quick: ["daily", "free", "interview"].map(topicCard),
    topics: topicsFor(state.profile?.englishGoal, state.profile?.role, tracks).map((t) => topicCard(t.id)),
    categories: TOPIC_CATEGORIES,
    recent: calls.filter((c) => c.status !== "live").slice(0, 5).map(callListItem),
    review: reviewOf(calls.filter((c) => c.status === "ready").slice(0, REVIEW_CALLS)),
    settings: memory.settings,
    accent: { on: memory.settings.accent, sounds: coachTargets(state) },
    phrases: { due: input.duePhrases.length, total: input.totalPhrases },
    notes: memory.notes.length,
    confident: confidentPath
      ? {
          graduated: confidentPath.reduce((a, p) => a + p.graduated, 0),
          total: confidentPath.reduce((a, p) => a + p.total, 0),
          path: confidentPath,
        }
      : null,
  };
}

/* ---------------- one call's report ---------------- */

export interface CallReport {
  id: string;
  at: string;
  status: StoredCall["status"];
  tutor: string;
  topic: TopicCard;
  details: string | null;
  seconds: number;
  /** What this call focused on, and why. */
  focus: { label: string; why: string };
  overall: number | null;
  level: { id: string; name: string } | null;
  skills: (SkillRow & { detail: string | null })[];
  /** Clear & Confident areas measured in this call. */
  areas: { id: string; name: string; score: number }[];
  stats: {
    answers: number;
    words: number;
    wpm: number | null;
    fillers: { total: number; top: { word: string; count: number }[] };
    hedges: number;
    corrections: number;
  };
  summary: string | null;
  wins: string[];
  next: { title: string; why: string; how: string } | null;
  mistakes: CallStory["mistakes"];
  phrases: CallStory["phrases"];
  vocabulary: CallStory["vocabulary"] | null;
  /** Sounds that slipped, with the accent area to practise. */
  sounds: { target: string; name: string; tip: string; words: string[] }[];
  /** Accent coaching in this call (empty when it was off): each sound, how it went, and the drills. */
  accent: AccentReport[];
  /** The conversation. `practice`: a "say it better" attempt, with how it went. */
  transcript: { who: "tutor" | "you"; text: string; interrupted: boolean; feedback: TurnFeedback | null; practice: PracticeResult | null }[];
}

const top = (xs: string[], n: number) => {
  const m = new Map<string, number>();
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([word, count]) => ({ word, count }));
};

export interface AccentReport {
  id: string;
  name: string;
  tip: string;
  /** This call: the sound's average, and its score in the first and last answer that had it. */
  call: number | null;
  first: number | null;
  last: number | null;
  /** Times said, and how many came out clearly. */
  count: number;
  clear: number;
  /** The learner's level on the sound before this call (from all their practice). */
  course: number | null;
  drills: { words: DrillWord[]; score: number }[];
  /** Words said clearly with the sound, and words where it slipped. */
  good: string[];
  tricky: string[];
}

/** How each coached sound went over a call, from the answers' sound checks and the drills. */
export function accentReport(c: Pick<StoredCall, "turns" | "plan">): AccentReport[] {
  const out = new Map<string, AccentReport & { sum: number }>();
  const entry = (id: string, name: string) => {
    let e = out.get(id);
    if (!e) {
      const t = TARGET_BY_ID[id];
      const planned = c.plan.sounds?.find((p) => p.id === id);
      e = { id, name, tip: t?.tip ?? "", call: null, first: null, last: null, count: 0, clear: 0, course: planned?.course ?? null, drills: [], good: [], tricky: [], sum: 0 };
      out.set(id, e);
    }
    return e;
  };
  for (const id of c.plan.sounds?.map((p) => p.id) ?? []) entry(id, TARGET_BY_ID[id]?.name ?? id);
  let coached = false;
  for (const t of c.turns) {
    if (t.who !== "you") continue;
    if (t.practice?.sound) {
      coached = true;
      const d = t.practice.sound;
      entry(d.target, d.name).drills.push({ words: d.words, score: d.score });
    }
    for (const s of t.feedback?.sounds ?? []) {
      coached = true;
      const e = entry(s.target, s.name);
      if (!s.count || s.score === null) continue;
      e.sum += s.score * s.count;
      e.count += s.count;
      e.clear += s.clear;
      e.first ??= s.score;
      e.last = s.score;
      for (const m of s.missed) if (!e.tricky.includes(m.word.toLowerCase())) e.tricky.push(m.word.toLowerCase());
      for (const g of s.good) if (!e.good.includes(g.toLowerCase())) e.good.push(g.toLowerCase());
    }
  }
  if (!coached) return [];
  return [...out.values()]
    .filter((e) => e.count > 0 || e.drills.length > 0)
    .map(({ sum, ...e }) => ({
      ...e,
      call: e.count ? Math.round(sum / e.count) : null,
      // A word that came out clearly at some point isn't listed as tricky.
      tricky: e.tricky.filter((w) => !e.good.includes(w)).slice(0, 5),
      good: e.good.slice(0, 5),
    }));
}

export function callReport(c: StoredCall, before: StoredCall | null): CallReport {
  const answers = c.turns.filter((t) => t.who === "you" && t.measure);
  const ms = answers.map((t) => t.measure!);
  const words = ms.reduce((a, m) => a + m.words, 0);
  const seconds = ms.reduce((a, m) => a + m.seconds, 0);
  const fillers = ms.flatMap((m) => m.fillers.map((f) => f.toLowerCase()));
  const corrections = answers.reduce((a, t) => a + (t.feedback?.fixes.length ?? 0), 0);

  const sounds = new Map<string, Set<string>>();
  for (const t of answers)
    for (const w of t.feedback?.weak ?? []) if (w.target) (sounds.get(w.target) ?? sounds.set(w.target, new Set()).get(w.target)!).add(w.word);

  const detail = (id: TutorSkillId): string | null => {
    switch (id) {
      case "pronunciation": {
        const weak = answers.flatMap((t) => t.feedback?.weak ?? []).length;
        return weak ? `${weak} word${weak === 1 ? "" : "s"} came out unclearly.` : "Every word came through clearly.";
      }
      case "fluency":
        return seconds >= 10 ? `${Math.round((words / seconds) * 60)} words a minute, ${fillers.length} filler word${fillers.length === 1 ? "" : "s"}.` : null;
      case "grammar": {
        const g = ms.reduce((a, m) => a + m.grammar, 0);
        return words ? `${g} mistake${g === 1 ? "" : "s"} in ${words} words.` : null;
      }
      case "vocabulary":
        return c.report ? `Range: ${c.report.vocabulary.label}.` : null;
      case "confidence": {
        const areas = Object.entries(c.areas ?? {}).sort((a, b) => a[1] - b[1]);
        return areas[0] ? `Weakest: ${AREA_LABEL[areas[0][0]] ?? areas[0][0]} (${areas[0][1]}).` : null;
      }
    }
  };

  return {
    id: c.id,
    at: c.startedAt,
    status: c.status,
    tutor: TUTOR.name,
    topic: topicCard(c.topic),
    details: c.details,
    seconds: c.seconds,
    focus: { label: c.plan.focus.label, why: c.plan.focus.why },
    overall: c.overall,
    level: c.overall === null ? null : (({ id, name }) => ({ id, name }))(levelOf(c.overall)),
    skills: TUTOR_SKILLS.map((s) => {
      const score = c.skills?.[s.id] ?? null;
      const prev = before?.skills?.[s.id] ?? null;
      return {
        id: s.id,
        name: SKILL_NAME[s.id],
        what: s.what,
        score,
        change: score !== null && prev !== null ? score - prev : null,
        detail: score === null ? null : detail(s.id),
      };
    }),
    areas: Object.entries(c.areas ?? {}).map(([id, score]) => ({ id, name: AREA_LABEL[id] ?? id, score })),
    stats: {
      answers: answers.length,
      words,
      wpm: seconds >= 10 ? Math.round((words / seconds) * 60) : null,
      fillers: { total: fillers.length, top: top(fillers, 3) },
      hedges: ms.reduce((a, m) => a + m.hedges.length, 0),
      corrections,
    },
    summary: c.report?.summary ?? null,
    wins: c.report?.wins ?? [],
    next: c.report?.focus ?? null,
    mistakes: c.report?.mistakes ?? [],
    phrases: c.report?.phrases ?? [],
    vocabulary: c.report?.vocabulary ?? null,
    sounds: [...sounds.entries()]
      .map(([target, ws]) => ({ target, name: TARGET_BY_ID[target]?.name ?? target, tip: TARGET_BY_ID[target]?.tip ?? "", words: [...ws].slice(0, 5) }))
      .sort((a, b) => b.words.length - a.words.length)
      .slice(0, 3),
    accent: accentReport(c),
    transcript: c.turns.map((t) => ({ who: t.who, text: t.text, interrupted: !!t.interrupted, feedback: t.feedback ?? null, practice: t.practice ?? null })),
  };
}

/* ---------------- phrases and memory ---------------- */

export interface PhraseView {
  id: string;
  text: string;
  said: string | null;
  note: string;
  box: number;
  due: boolean;
  dueDay: string;
  lastScore: number | null;
}

export function phraseView(p: StoredPhrase, today: string): PhraseView {
  return { id: p.id, text: p.text, said: p.said, note: p.note, box: p.box, due: p.dueDay <= today, dueDay: p.dueDay, lastScore: p.lastScore };
}

export interface PhraseList {
  due: PhraseView[];
  all: PhraseView[];
}

export interface TutorMemoryView {
  tutor: string;
  notes: MemoryNote[];
  goal: { text: string; date: string | null } | null;
}

export function memoryView(m: StoredMemory): TutorMemoryView {
  return { tutor: TUTOR.name, notes: m.notes, goal: m.goal ? { text: m.goal, date: m.goalDate } : null };
}

export interface Deleted {
  deleted: true;
}
