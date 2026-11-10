import { adaptCheckup, buildCheckup, CHECKUP_MINUTES, checkupIntro, type CheckupIntro } from "./checkups";
import { CONFIDENT_AREA_IDS } from "./confident";
import type { LessonRequest, SpeechTask } from "./contract";
import { LEVEL_BY_ID } from "./curriculum";
import { evaluateLevel, reviewableLevels, stepNumber, type MasteryReport } from "./mastery";
import type { ItemResult } from "./progress";
import { SCENARIO_BY_ID } from "./roleplay";
import { METHOD_LABEL } from "./rules";
import {
  buildBoosterSession,
  buildLevelSession,
  buildReviewSession,
  buildRoleplaySession,
  buildStorySession,
  nextStoryChapter,
  type SessionItem,
} from "./session";
import { speechTaskFor } from "./speech-task";
import { TARGET_BY_ID } from "./targets";
import type { AppState, CheckupKind, Level, SessionMode, Track } from "./types";

/*
 * A lesson, built on the server, ready for any client to play. The items are the same ones
 * the website builds (same builders, same rules), plus what a client needs so it doesn't
 * re-implement lesson logic: the speech-scoring task for each spoken item, how many tries
 * it gets, whether to offer the model voice, and the label shown above it.
 *
 * Playing a lesson: show the items in order; send spoken items on the speech stream with
 * `speech`; collect one result per item; then POST /v1/sessions with `record` + results.
 */

/** Points taken off the best score for each extra try. */
export const RETRY_PENALTY = 10;

export interface AttemptRules {
  /** How many tries the learner gets (each retry costs RETRY_PENALTY points). */
  max: number;
  /** Offer the model voice. Check-ups measure the learner's own speech, so they hide it. */
  showModel: boolean;
  /** Play the model first ("copy it straight away" items): at normal or slow speed. */
  autoPlay: "normal" | "slow" | null;
}

/** Why an item is in this lesson, shown above it. */
export interface ItemLabel {
  kind: "section" | "focus" | "check" | "review" | "returning";
  text: string;
  /** A fresh explanation for a focus area. */
  tip?: string;
  /** Why this sound is hard coming from the learner's first language. */
  note?: string;
}

export interface LessonItem extends SessionItem {
  /** What to send on the speech stream (/v1/speech/stream); null when the item isn't spoken. */
  speech: SpeechTask | null;
  attempts: AttemptRules;
  label: ItemLabel | null;
}

export interface LevelSummary {
  id: string;
  track: Track;
  /** Position in this learner's own order (1-based). */
  step: number;
  phaseId: string;
  title: string;
  subtitle: string;
  skill: string;
  intro: string;
  tips: string[];
  passScore: number;
}

export interface Lesson {
  mode: SessionMode;
  title: string;
  level: LevelSummary | null;
  /** Send these, with one result per item, to POST /v1/sessions when the lesson is done. */
  record: { mode: SessionMode; levelId: string | null; target?: string; kind?: CheckupKind };
  /** Check-ups: after an item with `adaptAfter`, POST /v1/lessons/adapt for the next items. */
  adaptive: boolean;
  retryPenalty: number;
  /** Check-ups: how long it takes. */
  minutes: number | null;
  /** Check-ups: the screen to show before the first item. */
  intro: CheckupIntro | null;
  items: LessonItem[];
}

export type LessonBlockReason =
  | "not-found"
  | "locked"
  | "exam-locked"
  | "graduated"
  | "no-review"
  | "no-story"
  | "story-tomorrow"
  | "needs-scoring";

/** The lesson can't start; say why (and, for a locked exam, what's still missing). */
export interface LessonBlocked {
  /** Same as `message`, so it reads like any other API error. */
  error: string;
  reason: LessonBlockReason;
  title: string;
  message: string;
  mastery?: MasteryReport;
}

export function levelSummary(state: AppState, level: Level): LevelSummary {
  return {
    id: level.id,
    track: level.track ?? "accent",
    step: stepNumber(state, level),
    phaseId: level.phaseId,
    title: level.title,
    subtitle: level.subtitle,
    skill: level.skill,
    intro: level.intro,
    tips: level.tips,
    passScore: level.passScore,
  };
}

const CHECKUP_TITLES: Record<CheckupKind, string> = {
  quick: "Your speech check-up",
  full: "Your full check-up",
  weekly: "Your weekly check-up",
  speaking: "Your speaking check",
};

const blocked = (reason: LessonBlockReason, title: string, message: string, mastery?: MasteryReport): { blocked: LessonBlocked } => ({
  blocked: mastery ? { error: message, reason, title, message, mastery } : { error: message, reason, title, message },
});

/**
 * Build a lesson, or say why it can't start. `canScore`: the server can score speech (free
 * speech — role-plays, the speaking check — needs it).
 */
export function buildLesson(
  state: AppState,
  req: LessonRequest,
  opts: { canScore: boolean; now?: number },
): { lesson: Lesson } | { blocked: LessonBlocked } {
  const now = opts.now ?? Date.now();
  const lesson = (
    mode: SessionMode,
    title: string,
    items: SessionItem[],
    extra: { level?: Level; target?: string; kind?: CheckupKind; adaptive?: boolean; minutes?: number; intro?: CheckupIntro } = {},
  ): { lesson: Lesson } => ({
    lesson: {
      mode,
      title,
      level: extra.level ? levelSummary(state, extra.level) : null,
      record: {
        mode,
        levelId: extra.level?.id ?? null,
        ...(extra.target ? { target: extra.target } : {}),
        ...(extra.kind ? { kind: extra.kind } : {}),
      },
      adaptive: !!extra.adaptive,
      retryPenalty: RETRY_PENALTY,
      minutes: extra.minutes ?? null,
      intro: extra.intro ?? null,
      items: items.map((item) => lessonItem(item, mode)),
    },
  });

  switch (req.mode) {
    case "practice":
    case "exam": {
      const level = LEVEL_BY_ID[req.levelId];
      if (!level) return blocked("not-found", "Level not found", "That level doesn't exist.");
      const report = evaluateLevel(state, level);
      if (report.status === "locked") return blocked("locked", "This level is locked", `Graduate the previous level to unlock “${level.title}”.`);
      if (req.mode === "exam" && report.status === "graduated")
        return blocked("graduated", "Already graduated", "You've already passed this exam. Keep it fresh with daily review!");
      if (req.mode === "exam" && !report.examUnlocked)
        return blocked(
          "exam-locked",
          "Exam not unlocked yet",
          report.needsPracticeBeforeRetake
            ? "Complete another practice session before retaking the exam."
            : "We only graduate you when we see real improvement. Complete these first:",
          report,
        );
      return lesson(req.mode, level.title, buildLevelSession(level, req.mode, state), { level });
    }
    case "review": {
      const levels = reviewableLevels(state);
      if (!levels.length) return blocked("no-review", "Nothing to review yet", "Graduate your first level to unlock daily review.");
      return lesson("review", "Daily review", buildReviewSession(state, levels));
    }
    case "booster": {
      const target = TARGET_BY_ID[req.target];
      if (!target) return blocked("not-found", "Not found", "That session doesn't exist.");
      return lesson("booster", `Booster: ${target.name}`, buildBoosterSession(state, req.target, now), { target: req.target });
    }
    case "story": {
      const chapter = nextStoryChapter(state, now);
      if (!chapter) return blocked("no-story", "No story yet", "Stories are written for your focus sounds after a few lessons.");
      if (!chapter.available)
        return blocked("story-tomorrow", "Next chapter tomorrow", "Stories go one chapter a day. Come back tomorrow to find out what happens!");
      return lesson("story", chapter.title, buildStorySession(state, chapter), { target: chapter.id });
    }
    case "roleplay": {
      const scenario = SCENARIO_BY_ID[req.scenario];
      if (!scenario) return blocked("not-found", "Not found", "That role-play doesn't exist.");
      if (!opts.canScore) return blocked("needs-scoring", "Speech scoring is off", "Role-plays need speech scoring, which isn't set up on this server.");
      return lesson("roleplay", scenario.title, buildRoleplaySession(req.scenario), { target: req.scenario });
    }
    case "checkup": {
      const asked: CheckupKind = req.kind === "auto" ? (state.speech ? "full" : "quick") : req.kind;
      // A weekly check-up needs a plan to measure against.
      const kind: CheckupKind = asked === "weekly" && !state.speech ? "quick" : asked;
      if (kind === "speaking" && !opts.canScore)
        return blocked("needs-scoring", "Speech scoring is off", "The speaking check needs speech scoring, which isn't set up on this server.");
      const items = buildCheckup(kind, state, { canTalk: opts.canScore, now });
      const retake = kind === "speaking" ? state.checks.some((c) => c.kind === "speaking") : !!state.speech;
      return lesson("checkup", CHECKUP_TITLES[kind], items, {
        kind,
        adaptive: kind !== "weekly" && kind !== "speaking",
        minutes: CHECKUP_MINUTES[kind],
        intro: checkupIntro(kind, { retake, canScore: opts.canScore }),
      });
    }
  }
}

/** Check-ups: the next items, chosen from the answers so far (after an `adaptAfter` item). */
export function adaptLesson(state: AppState, results: ItemResult[]): LessonItem[] {
  return adaptCheckup(results, state.profile?.nativeLanguage ?? null).map((item) => lessonItem(item, "checkup"));
}

/** One item, with everything a client needs to play it. */
export function lessonItem(item: SessionItem, mode: SessionMode): LessonItem {
  return { ...item, speech: speechFor(item), attempts: attemptRules(item, mode), label: labelFor(item) };
}

/** Clear & Confident role-plays are scored for how clearly and confidently the learner answers. */
const confidentRoleplay = (item: SessionItem) => !!item.roleplay && SCENARIO_BY_ID[item.roleplay]?.track === "confident";

/** Time limit for a role-play answer, in seconds. */
const ROLEPLAY_LIMIT = 40;

function speechFor(item: SessionItem): SpeechTask | null {
  const ex = item.ex;
  // Clear & Confident items: the area they practise (from the lesson, else from the item's id).
  const area = item.area ?? (ex.id.startsWith("cc-") ? ex.id.slice(0, ex.id.lastIndexOf("-")) : null);
  const focus = area && CONFIDENT_AREA_IDS.has(area) ? area : null;
  if (ex.kind === "talk" && confidentRoleplay(item))
    return { kind: "speaking", exercise: "answer", focus, prompt: item.prompt ?? ex.prompt, limit: item.limit ?? ROLEPLAY_LIMIT };
  return speechTaskFor(ex, {
    focus,
    prompt: item.prompt,
    limit: ex.kind === "answer" ? (item.limit ?? ex.seconds) : undefined,
  });
}

function attemptRules(item: SessionItem, mode: SessionMode): AttemptRules {
  const ex = item.ex;
  const shadow = !!item.shadow;
  switch (ex.kind) {
    case "word":
    case "phrase":
    case "intonation": {
      // Check-ups and quick checks measure where you are: one try, your own way of saying it.
      const oneTry = mode === "checkup" || item.role === "check";
      return {
        max: oneTry ? 1 : mode === "exam" ? 2 : 3,
        showModel: !oneTry || shadow,
        autoPlay: shadow ? (mode === "checkup" ? "normal" : "slow") : null,
      };
    }
    case "answer":
    case "deliver":
    case "reframe":
      return {
        max: mode === "checkup" || mode === "roleplay" ? 1 : 3,
        showModel: mode !== "checkup",
        autoPlay: shadow ? "normal" : null,
      };
    case "talk":
      // Role-plays play the character's line first.
      return item.roleplay ? { max: 1, showModel: true, autoPlay: "normal" } : { max: 1, showModel: false, autoPlay: null };
    default:
      return { max: 1, showModel: true, autoPlay: null };
  }
}

function labelFor(item: SessionItem): ItemLabel | null {
  const area = item.area ? TARGET_BY_ID[item.area] : undefined;
  if (item.section) return { kind: "section", text: item.section };
  if (item.role === "review" && area) return { kind: "review", text: `Spaced review: ${area.name}` };
  if (item.returning) return { kind: "returning", text: `Back again: “${item.returning}”` };
  if (item.role === "focus" && area) {
    const how = item.method
      ? ` · ${METHOD_LABEL[item.method]}`
      : item.shadow
        ? " · slow-motion copy"
        : item.ex.kind === "listen"
          ? " · listening first"
          : "";
    return {
      kind: "focus",
      text: `Your focus: ${area.name}${how}`,
      ...(item.tip ? { tip: item.tip } : item.packNote ? { note: item.packNote } : {}),
    };
  }
  if (item.role === "check" && area) return { kind: "check", text: `Quick check: ${area.name}` };
  return null;
}
