import type { AppState, FocusState, PlanEvent, SoundMastery, SpeechProfile, TeachingMethod, Track } from "./types";
import { confidentFocusTargets, focusTargets, isMeasured, TARGET_BY_ID, trackOfTarget } from "./targets";
import { CONFIDENT_ALT_TIPS, CONFIDENT_METHODS } from "./confident";
import { LEVEL_BY_ID } from "./curriculum";
import { currentLevel, levelStatus } from "./mastery";

/*
 * The continuous-improvement loop: stages, trends, and what to do when a focus area stops
 * improving. Pure functions, run on the server every time a session is saved (they only
 * act when there's a new check-up to act on), and on the client for display.
 *
 *   Improving   trend ≥ +2 points/week          → keep going
 *   Plateau     < +2/week for 2+ weeks           → change HOW we teach it, plus a booster
 *   Regressing  8+ below its best check-up       → double the practice, plus a booster
 *   Strong      80+ (needs 2 check-ups at 80+    → leaves the focus list, regular review
 *               to count as stable)
 *   Stuck       still flat after 2 method changes → flagged in the report
 */

export const RULES = {
  TARGET: 80,
  IMPROVING_PER_WEEK: 2,
  PLATEAU_DAYS: 14,
  PLATEAU_MIN_OBSERVATIONS: 15,
  REGRESSION: 8,
  RECOVERED_WITHIN: 3,
  STUCK_AFTER_CHANGES: 2,
  FREE_SPEECH_TARGET: 75,
  MASTERED_AFTER_DAYS: 30,
  HEARING_WEAK: 75,
  TREND_WINDOW_DAYS: 42,
} as const;

const DAY = 24 * 60 * 60 * 1000;

/* ---------------- stages ---------------- */

export type Stage = "new" | "learning" | "improving" | "stable" | "transferred" | "mastered";
export const STAGES: Stage[] = ["new", "learning", "improving", "stable", "transferred", "mastered"];
export const STAGE_LABEL: Record<Stage, string> = {
  new: "New",
  learning: "Learning",
  improving: "Improving",
  stable: "Stable",
  transferred: "In real speech",
  mastered: "Mastered",
};
export const STAGE_HELP: Record<Stage, string> = {
  new: "Just found: practice starts now.",
  learning: "Practising with support.",
  improving: "Getting better week by week.",
  stable: "80+ in sentences on two check-ups.",
  transferred: "Holds up when you speak freely.",
  mastered: "Held for a month in real speech.",
};

/** Check-up scores for one area, oldest first. */
export function checkSeries(checks: SpeechProfile[], target: string): { at: string; score: number }[] {
  return checks.filter((c) => c.targets[target]).map((c) => ({ at: c.at, score: c.targets[target].score }));
}

/** Points per week across recent check-ups (least squares); null without 2 checks 6+ days apart. */
export function trendPerWeek(series: { at: string; score: number }[], now: Date): number | null {
  const recent = series.filter((c) => now.getTime() - Date.parse(c.at) <= RULES.TREND_WINDOW_DAYS * DAY);
  if (recent.length < 2) return null;
  const xs = recent.map((c) => Date.parse(c.at) / (7 * DAY));
  if (Math.max(...xs) - Math.min(...xs) < 6 / 7) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = recent.reduce((a, c) => a + c.score, 0) / recent.length;
  let num = 0;
  let den = 0;
  xs.forEach((x, i) => {
    num += (x - mx) * (recent[i].score - my);
    den += (x - mx) ** 2;
  });
  return den ? Math.round((num / den) * 10) / 10 : null;
}

/**
 * Where an area is on the ladder. "Fixed in drills" isn't fixed: Stable needs 80+ in
 * sentences, In real speech needs 75+ when speaking freely, Mastered needs that for 30 days.
 */
export function stageOf(
  m: SoundMastery | undefined,
  series: { at: string; score: number }[],
  stableSince: string | null | undefined,
  now: Date,
): Stage | null {
  if (!isMeasured(m)) return null;
  const sentence = m.contexts?.sentence;
  const free = m.contexts?.free;
  const lastTwo = series.slice(-2);
  const checksStrong = lastTwo.length === 2 && lastTwo.every((c) => c.score >= RULES.TARGET);
  const sentenceScore = sentence && sentence.observations >= 3 ? sentence.estimate : m.estimate;
  const stable = m.estimate >= RULES.TARGET && (checksStrong || (sentenceScore >= RULES.TARGET && m.observations >= 8));
  const inFreeSpeech = !!free && free.observations >= 2 && free.estimate >= RULES.FREE_SPEECH_TARGET;
  if (stable && inFreeSpeech) {
    return stableSince && now.getTime() - Date.parse(stableSince) >= RULES.MASTERED_AFTER_DAYS * DAY ? "mastered" : "transferred";
  }
  if (stable) return "stable";
  const trend = trendPerWeek(series, now);
  if (trend !== null ? trend >= RULES.IMPROVING_PER_WEEK : m.estimate - m.baseline >= 5 && m.observations >= 8) return "improving";
  return m.observations - m.checks < 3 ? "new" : "learning";
}

export const stageRank = (s: Stage | null | undefined) => (s ? STAGES.indexOf(s) : -1);

/* ---------------- teaching methods ---------------- */

export const METHOD_LABEL: Record<TeachingMethod, string> = {
  standard: "Regular practice",
  ear: "Listening first",
  shadow: "Slow-motion copying",
  "step-down": "Back to single words",
  "new-angle": "A new way to think about it",
  template: "Answer template",
  "short-form": "Fifteen-second answers",
  "pause-drill": "Silent-pause drill",
  "slow-down": "Slow-down drill",
  "copy-model": "Copy a strong model",
  "reframe-drill": "Weak-to-strong drills",
};

export const METHOD_HELP: Record<TeachingMethod, string> = {
  standard: "Focus items in every lesson.",
  ear: "Hear the difference before saying it: listening drills come first.",
  shadow: "Hear it slowly, then copy it straight away.",
  "step-down": "Single words until they're easy, then sentences again.",
  "new-angle": "A different explanation, in case the first one didn't click.",
  template: "A frame on screen — answer, reason, example — until leading with the point is automatic.",
  "short-form": "The same kind of questions with a 15-second limit: no room for a warm-up.",
  "pause-drill": "Scripts marked with ⏸: pause silently at each mark instead of saying “um”.",
  "slow-down": "Read short scripts at about 140 words a minute, pausing between ideas.",
  "copy-model": "Hear a strong version first, then say it the same way.",
  "reframe-drill": "Quick drills: a weak, hedging sentence in, a strong one out.",
};

/** A second and third way to explain each area, for when the first tip hasn't worked. */
export const ALT_TIPS: Record<string, string[]> = {
  "tense-lax": [
    "Think of long EE as a smile and short I as a relaxed, lazy face. Switch the face and the sound follows.",
    "Time it: hold “sheep” for two beats and clip “ship” to half a beat. Length is half the difference.",
  ],
  "open-vowels": [
    "Put a finger on your chin: for “cat” it drops a lot, for “cut” it barely moves.",
    "Say “cat” like you're surprised and smiling wide; say “cut” like a tired sigh.",
  ],
  "american-r": [
    "Start from a long “errr” with your tongue tip floating — it never touches anything. Then add the vowel: errr-ed → red.",
    "Round your lips a little before the R, as if starting a W. It pulls your tongue back by itself.",
  ],
  "th-sounds": [
    "Bite gently on your tongue tip and blow: no hiss like S, just soft air. Then slide the tongue back for the next sound.",
    "Use a mirror: you should see your tongue tip between your teeth on every TH.",
  ],
  endings: [
    "Say the last sound twice as long as feels natural — “walk-t”, “dog-z” — then shorten it a little.",
    "Join the ending to the next word: “walked out” → “walk-tout”. It's easier to say and to hear.",
  ],
  "v-w-b": [
    "V: rest your top teeth on your lower lip and buzz. W: no teeth at all, round lips like a kiss.",
    "B pops, V buzzes. Hold the V for a second — “vvvvery”. If you can't hold it, it wasn't a V.",
  ],
  "word-stress": [
    "Tap the table on the stressed syllable while you say the word.",
    "Make the stressed syllable higher in pitch, not just louder: pho-TOG-ra-phy goes up on TOG.",
  ],
  intonation: [
    "Draw the arrow in the air with your hand as you speak: up at the end for yes/no questions, down for the rest.",
    "Exaggerate first — sing the last word up or down like a cartoon — then tone it down.",
  ],
  reductions: [
    "Tap a steady beat and put only the important words on the beats; squeeze the small words between them.",
    "Whisper the small words: “a”, “to”, “of” become “uh”, “tuh”, “uv”.",
  ],
};

/** The order we try methods in, based on the learner's check-up. */
export function methodSequence(state: AppState, target: string): TeachingMethod[] {
  if (trackOfTarget(target) === "confident") return CONFIDENT_METHODS[target] ?? ["standard", "new-angle"];
  const t = TARGET_BY_ID[target];
  const soundArea = !!t && "phonemes" in t.measure;
  const hearing = state.speech?.profile.hearing?.[target];
  const imitation = state.speech?.profile.imitation;
  const copyingHelps = imitation === null || imitation === undefined || imitation >= -5;
  const seq: TeachingMethod[] = [];
  if (soundArea && hearing && hearing.score < RULES.HEARING_WEAK) seq.push("ear");
  else seq.push("standard");
  if (copyingHelps) seq.push("shadow");
  if (soundArea && !hearing) seq.push("ear"); // never tested: worth a try
  if (soundArea || target === "word-stress") seq.push("step-down");
  seq.push("new-angle");
  return seq;
}

export function newFocusState(method: TeachingMethod, at: string): FocusState {
  return { method, methodSince: at, methodChanges: 0, dose: 1, boosterDue: false, flagged: false, tip: null, checkedAt: null };
}

const name = (target: string) => TARGET_BY_ID[target]?.name ?? target;

function methodReason(target: string, method: TeachingMethod): string {
  const n = name(target);
  switch (method) {
    case "ear":
      return `${n} hasn't improved in 2 weeks. It's hard to say a difference you can't hear yet, so lessons now start with listening practice.`;
    case "shadow":
      return `${n} hasn't improved in 2 weeks, so we're switching to slow-motion copying: hear it slowly, then copy it straight away.`;
    case "step-down":
      return `${n} hasn't improved in 2 weeks, so we're going back to single words until they're easy, then building up again.`;
    case "new-angle":
      return `${n} hasn't improved in 2 weeks, so here's a different way to think about it.`;
    case "template":
      return `${n} hasn't improved in 2 weeks, so answers now come with a template on screen: answer, reason, example.`;
    case "short-form":
      return `${n} hasn't improved in 2 weeks, so we're switching to 15-second answers: no time for a warm-up.`;
    case "pause-drill":
      return `${n} hasn't improved in 2 weeks, so we're switching to silent-pause drills: scripts with marks where you pause instead of saying “um”.`;
    case "slow-down":
      return `${n} hasn't improved in 2 weeks, so we're switching to slow-down drills at about 140 words a minute.`;
    case "copy-model":
      return `${n} hasn't improved in 2 weeks, so you'll now hear a strong version first and copy how it's said.`;
    case "reframe-drill":
      return `${n} hasn't improved in 2 weeks, so we're switching to quick weak-to-strong sentence drills.`;
    default:
      return `${n}: back to regular practice.`;
  }
}

/* ---------------- the weekly rules ---------------- */

export interface RulesOutcome {
  focus: Record<string, FocusState>;
  /** Areas that left the focus list (strong now). */
  removed: string[];
  events: PlanEvent[];
  /** A new level order, when a stalled area's level was pulled forward. */
  order?: string[];
}

/**
 * Pull a stalled area's level forward: if its level is still locked and not started, it
 * moves to right after the level the learner is on now, so it unlocks next.
 */
function pullForward(state: AppState, target: string, order: string[]): { order: string[]; after: string } | null {
  const level = LEVEL_BY_ID[target];
  const now = currentLevel(state);
  if (!level || !now || now.id === target || !order.includes(target)) return null;
  if (levelStatus(state, level) !== "locked" || state.levels[target]?.sessions.length) return null;
  const without = order.filter((id) => id !== target);
  const at = without.indexOf(now.id);
  if (at < 0 || order.indexOf(target) === at + 1) return null;
  return { order: [...without.slice(0, at + 1), target, ...without.slice(at + 1)], after: now.title };
}

/**
 * Apply the rules to the learner's current state. Only a check-up the rules haven't seen
 * yet can change a method or dose, so saving ordinary lessons never thrashes the plan.
 */
export function applyRules(state: AppState, now: Date, nextId: () => string): RulesOutcome {
  const at = now.toISOString();
  const focus: Record<string, FocusState> = { ...state.focus };
  const events: PlanEvent[] = [];
  const removed: string[] = [];
  const event = (target: string | null, kind: PlanEvent["kind"], reason: string) =>
    events.push({ id: nextId(), at, target, kind, reason });

  // Both courses: each area is judged on its own course's check-ups.
  const active = [...focusTargets(state), ...confidentFocusTargets(state)];
  let order: string[] | undefined;
  for (const t of active) {
    const track = trackOfTarget(t.id);
    const seq = methodSequence(state, t.id);
    let fs = focus[t.id];
    if (!fs) {
      // Only check-ups after this point count as evidence about the new method.
      fs = { ...newFocusState(seq[0], at), checkedAt: lastCheckAt(state, track) };
      if (seq[0] === "ear") {
        event(t.id, "method", `${t.name}: in your check-up the two sounds were hard to tell apart, so practice starts with listening.`);
      }
      focus[t.id] = fs;
      continue;
    }
    const series = checkSeries(state.checks, t.id);
    const latest = series.at(-1);
    if (!latest || (fs.checkedAt && latest.at <= fs.checkedAt)) continue;
    fs = { ...fs, checkedAt: latest.at };

    // A full check-up's hearing test can show the starting method was wrong: fix it now.
    const newest = state.checks.at(-1);
    if (newest?.kind === "full" && newest.at === latest.at && fs.methodChanges === 0 && fs.method !== seq[0]) {
      fs = { ...fs, method: seq[0], methodSince: at };
      if (seq[0] === "ear") {
        event(t.id, "method", `${t.name}: your hearing test showed the two sounds are hard to tell apart, so practice now starts with listening.`);
      }
    }

    // Regression: well below its best check-up.
    const prior = series.slice(0, -1).map((c) => c.score);
    const best = prior.length ? Math.max(...prior) : null;
    if (best !== null && latest.score <= best - RULES.REGRESSION) {
      if (fs.dose < 2) {
        fs = { ...fs, dose: 2, boosterDue: true };
        event(t.id, "dose", `${t.name} dropped from ${best} to ${latest.score} in your check-up, so it gets extra practice in every lesson and a short booster.`);
      }
    } else if (fs.dose > 1 && best !== null && latest.score >= best - RULES.RECOVERED_WITHIN) {
      fs = { ...fs, dose: 1 };
      event(t.id, "dose", `${t.name} is back up to ${latest.score}. Back to the usual amount of practice.`);
    }

    // Plateau: no real improvement over 2+ weeks on the current method.
    const since = fs.methodSince ? Date.parse(fs.methodSince) : null;
    const daysOnMethod = since === null ? 0 : (now.getTime() - since) / DAY;
    const window = series.filter((c) => since === null || Date.parse(c.at) >= since - 3 * DAY);
    const trend = trendPerWeek(window, now);
    const m = state.sounds[t.id];
    const plateau =
      daysOnMethod >= RULES.PLATEAU_DAYS &&
      trend !== null &&
      trend < RULES.IMPROVING_PER_WEEK &&
      (m?.observations ?? 0) >= RULES.PLATEAU_MIN_OBSERVATIONS;
    if (plateau) {
      const next = seq[seq.indexOf(fs.method) + 1];
      if (next) {
        const tips = ALT_TIPS[t.id] ?? CONFIDENT_ALT_TIPS[t.id] ?? [];
        fs = {
          ...fs,
          method: next,
          methodSince: at,
          methodChanges: fs.methodChanges + 1,
          boosterDue: true,
          tip: next === "new-angle" && tips.length ? tips[fs.methodChanges % tips.length] : fs.tip,
        };
        event(t.id, "method", `${methodReason(t.id, next)} Your next lesson starts with a 3-minute booster.`);
        // Its own level teaches it best: bring that level forward if it's still far off.
        // (Accent only: the Clear & Confident course keeps its order, each level builds on the last.)
        const plan = track === "accent" ? state.speech?.plan : undefined;
        const moved = plan ? pullForward({ ...state, focus }, t.id, order ?? plan.order) : null;
        if (moved) {
          order = moved.order;
          event(t.id, "reorder", `${t.name} keeps stalling, so its level moves up: it now comes right after “${moved.after}”.`);
        }
      }
      if (!fs.flagged && fs.methodChanges >= RULES.STUCK_AFTER_CHANGES) {
        fs = { ...fs, flagged: true };
        event(
          t.id,
          "flag",
          track === "confident"
            ? `${t.name} has been stuck for weeks even after changing how we practise it. Try a role-play on a real situation you have coming up, and a human speaking coach could help too.`
            : `${t.name} has been stuck for weeks even after changing how we teach it. A full check-up will help us look closer, and a human coach could help too.`,
        );
      }
    } else if (fs.flagged && trend !== null && trend >= RULES.IMPROVING_PER_WEEK) {
      fs = { ...fs, flagged: false };
    }
    focus[t.id] = fs;
  }

  // Strong again: leaves the focus list.
  const activeIds = new Set(active.map((t) => t.id));
  for (const id of Object.keys(focus)) {
    if (activeIds.has(id)) continue;
    const m = state.sounds[id];
    if (!m || m.estimate >= RULES.TARGET) {
      if (m) event(id, "maintenance", `${name(id)} is at ${Math.round(m.estimate)} now. It leaves your focus list and moves to regular review.`);
      removed.push(id);
      delete focus[id];
    }
  }
  return { focus, removed, events, order };
}

/* ---------------- spaced review ---------------- */

/** Days until the next review, by box: a quick check after 3 days, then 7, 14 and 30. */
export const REVIEW_DAYS = [3, 7, 14, 30, 30] as const;

export interface ReviewChange {
  target: string;
  reviewBox: number | null;
  reviewDue: string | null;
}

/**
 * Areas that are Stable or better get spaced reviews. A review happens when the area is
 * practised while it's due: 80+ moves it to the next box (longer gap), below 70 sends it
 * back to the first box. If it drops out of Stable, it returns to the focus list instead.
 */
export function scheduleReviews(
  state: AppState,
  practised: Record<string, number>,
  now: Date,
  event: (target: string, kind: PlanEvent["kind"], reason: string) => void,
): ReviewChange[] {
  const changes: ReviewChange[] = [];
  const due = (box: number) => new Date(now.getTime() + REVIEW_DAYS[Math.min(box, REVIEW_DAYS.length - 1)] * DAY).toISOString();
  for (const [target, m] of Object.entries(state.sounds)) {
    const t = TARGET_BY_ID[target];
    if (!t) continue;
    const stable = stageRank(m.stage as Stage | null) >= stageRank("stable");
    if (!stable) {
      if (m.reviewDue) changes.push({ target, reviewBox: null, reviewDue: null });
      continue;
    }
    if (!m.reviewDue) {
      changes.push({ target, reviewBox: 0, reviewDue: due(0) });
      event(target, "review", `${t.name} is stable now, so it moves to spaced review: a quick check in 3 days, then 7, 14 and 30.`);
      continue;
    }
    const score = practised[target];
    if (score === undefined || now.getTime() < Date.parse(m.reviewDue) - DAY / 2) continue;
    const box = m.reviewBox ?? 0;
    if (score >= RULES.TARGET) changes.push({ target, reviewBox: Math.min(box + 1, REVIEW_DAYS.length - 1), reviewDue: due(box + 1) });
    else if (score < 70) {
      changes.push({ target, reviewBox: 0, reviewDue: due(0) });
      event(target, "review", `${t.name} slipped in its review (${Math.round(score)}), so it comes back more often for a while.`);
    } else changes.push({ target, reviewBox: box, reviewDue: due(box) });
  }
  return changes;
}

/** Areas of one course whose spaced review is due, most overdue first. */
export function reviewsDue(state: AppState, now = Date.now(), track: Track = "accent"): string[] {
  return Object.entries(state.sounds)
    .filter(([id, m]) => TARGET_BY_ID[id] && trackOfTarget(id) === track && m.reviewDue && Date.parse(m.reviewDue) <= now)
    .sort((a, b) => Date.parse(a[1].reviewDue!) - Date.parse(b[1].reviewDue!))
    .map(([id]) => id);
}

/** The newest check-up of a course, so a brand-new focus area only reacts to later ones. */
function lastCheckAt(state: AppState, track: Track = "accent"): string | null {
  return (track === "confident" ? speakingChecks(state) : accentChecks(state)).at(-1)?.at ?? null;
}

/** Accent check-ups only (the speaking check belongs to the Clear & Confident course). */
export const accentChecks = (state: AppState) => state.checks.filter((c) => c.kind !== "speaking");
export const speakingChecks = (state: AppState) => state.checks.filter((c) => c.kind === "speaking");

/** Areas with a booster waiting, most urgent first (optionally one course's only). */
export function boostersDue(state: AppState, track?: Track): string[] {
  return Object.entries(state.focus)
    .filter(([id, fs]) => fs.boosterDue && (!track || trackOfTarget(id) === track))
    .sort((a, b) => (state.sounds[a[0]]?.estimate ?? 0) - (state.sounds[b[0]]?.estimate ?? 0))
    .map(([id]) => id);
}
