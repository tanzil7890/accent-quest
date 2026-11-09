import type { AppState, Exercise, ExerciseKind, SoundContext, SoundMastery } from "./types";
import type { ItemResult } from "./progress";
import { SPEAKING_GOALS } from "./bank";
import { CONFIDENT_AREA_IDS, CONFIDENT_AREAS } from "./confident";

/*
 * Sound areas ("targets") we track per learner. Each one is what a level teaches, measured
 * on every scored attempt anywhere in the app — not just in that level — so a sound that
 * is still weak keeps showing up after its level is done.
 *
 * Most targets are measured from Azure's per-sound scores. Word stress and melody are
 * measured from their own exercise types, and rhythm from vowel lengths (long stressed vs.
 * short reduced vowels). Flap T and linking aren't tracked: a pronunciation score can't
 * tell a flap from a clear T, so a number there would mislead.
 */

export interface Target {
  /** Same as the level that teaches it. */
  id: string;
  name: string;
  example: string;
  /** One concrete thing to do, in plain words. */
  tip: string;
  /** How much getting it wrong hurts being understood (0-1). Used to rank priorities. */
  weight: number;
  measure:
    | { phonemes: readonly string[]; endsOnly?: boolean }
    | { kinds: readonly ExerciseKind[] }
    | { metric: "rhythm" }
    /** Clear & Confident areas: scored per answer (see speaking.ts). */
    | { speaking: true };
}

const R_SOUNDS = ["ɹ", "r", "ɝ", "ɚ", "ɪɹ", "ɛɹ", "ʊɹ", "aɪɹ", "aʊɹ", "ɔɹ", "ɑɹ"] as const;

export const TARGETS: Target[] = [
  {
    id: "tense-lax",
    name: "Long vs. short vowels",
    example: "sheep · ship · pool · pull",
    tip: "Long EE and OO are tight and held a little longer; short I and OO are relaxed and quick.",
    weight: 1,
    measure: { phonemes: ["i", "ɪ", "u", "ʊ"] },
  },
  {
    id: "open-vowels",
    name: "Open vowels",
    example: "cat · cut · hot · bed",
    tip: "Short A (cat) needs a wide-open jaw; short U (cup) is a tiny relaxed “uh”.",
    weight: 0.9,
    measure: { phonemes: ["æ", "ʌ", "ɑ", "ɛ"] },
  },
  {
    id: "american-r",
    name: "The American R",
    example: "right · her · car",
    tip: "Pull your tongue back and never let the tip touch the roof of your mouth. Say every R.",
    weight: 0.85,
    measure: { phonemes: R_SOUNDS },
  },
  {
    id: "th-sounds",
    name: "TH sounds",
    example: "think · this",
    tip: "Let your tongue tip peek out between your teeth and blow air past it.",
    weight: 0.7,
    measure: { phonemes: ["θ", "ð"] },
  },
  {
    id: "endings",
    name: "Word endings",
    example: "walked · dogs · asked",
    tip: "Finish every word: hold the final T, D, S or Z until it's clearly heard.",
    weight: 0.9,
    measure: { phonemes: ["t", "d", "s", "z"], endsOnly: true },
  },
  {
    id: "v-w-b",
    name: "V, W and B",
    example: "very · west · berry",
    tip: "V: top teeth on your bottom lip. W: round your lips with no teeth. B: lips pop open.",
    weight: 0.8,
    measure: { phonemes: ["v", "w", "b"] },
  },
  {
    id: "word-stress",
    name: "Word stress",
    example: "PHO-to-graph · pho-TOG-ra-phy",
    tip: "Make the stressed syllable longer, louder and higher; squash the others.",
    weight: 1,
    measure: { kinds: ["stress"] },
  },
  {
    id: "reductions",
    name: "Rhythm",
    example: "I'm GON-na GRAB some COF-fee",
    tip: "Hit the important words long and strong; say the small words (to, a, of, and) short and quick.",
    weight: 0.9,
    measure: { metric: "rhythm" },
  },
  {
    id: "intonation",
    name: "Melody",
    example: "Are you coming? ↗ · Where are you from? ↘",
    tip: "Yes/no questions go up at the end; statements and WH-questions go down.",
    weight: 0.75,
    measure: { kinds: ["intonation"] },
  },
];

/** Accent areas and Clear & Confident areas. `TARGETS` alone is the accent course. */
export const TARGET_BY_ID: Record<string, Target> = Object.fromEntries([...TARGETS, ...CONFIDENT_AREAS].map((t) => [t.id, t]));

export const trackOfTarget = (id: string): "accent" | "confident" => (CONFIDENT_AREA_IDS.has(id) ? "confident" : "accent");

/* ---------------- measuring ---------------- */

export interface Observation {
  target: string;
  score: number;
  /** 0-1: how much this attempt says about the target (one sound in a long sentence says less). */
  weight: number;
  /** Evidence count: sounds measured, or 1 for a whole item. */
  n: number;
  /** Where it was said. */
  context: SoundContext;
}

const SPEAKING: ReadonlySet<ExerciseKind> = new Set(["word", "phrase", "intonation", "talk"]);

/** Single words, sentences, or free speech. */
export function contextOf(ex: Exercise): SoundContext {
  return ex.kind === "talk" || ex.kind === "answer"
    ? "free"
    : ex.kind === "word" || ex.kind === "stress" || ex.kind === "listen"
      ? "word"
      : "sentence";
}

/** Clear & Confident material: its lessons (ids start "cc-") or anything scored per area. */
export const isConfidentItem = (result: ItemResult, ex: Exercise) => ex.id.startsWith("cc-") || !!result.areas;

/**
 * Clear & Confident attempts: one observation per measured area. The area the item was
 * written for counts fully; areas it measured on the side count a little less. Melody items
 * in this course practise strong endings.
 */
function observeConfident(result: ItemResult, ex: Exercise, owner: string | null): Observation[] {
  const context = contextOf(ex);
  if (result.areas) {
    return Object.entries(result.areas)
      .filter(([id]) => CONFIDENT_AREA_IDS.has(id))
      .map(([target, score]) => ({ target, score, weight: target === owner ? 1 : 0.7, n: 1, context }));
  }
  if (ex.kind === "intonation") return [{ target: "cc-endings", score: result.score, weight: 1, n: 1, context }];
  return [];
}

/**
 * What one scored attempt tells us about each sound area.
 * `owner` is the target the exercise was written for (its level or check-up bank), if any.
 * Skipped items and noisy recordings say nothing.
 */
export function observe(result: ItemResult, ex: Exercise, owner: string | null): Observation[] {
  if (result.tries === 0 || result.quality === "low" || ex.kind === "listen" || ex.kind === "choice") return [];
  if (isConfidentItem(result, ex)) return observeConfident(result, ex, owner);
  const context = contextOf(ex);
  const out: Observation[] = [];
  const phonemes = result.phonemes ?? [];
  for (const t of TARGETS) {
    const m = t.measure;
    if ("speaking" in m) continue;
    if ("kinds" in m) {
      if (m.kinds.includes(ex.kind)) out.push({ target: t.id, score: result.score, weight: 1, n: 1, context });
      continue;
    }
    if ("metric" in m) {
      const r = result.rhythm;
      if (r) out.push({ target: t.id, score: r.score, weight: Math.min(1, r.vowels / 20), n: 1, context });
      continue;
    }
    if (phonemes.length) {
      let sum = 0;
      let n = 0;
      for (const ph of phonemes) {
        if (!m.phonemes.includes(ph.p) || (m.endsOnly && ph.pos !== "end")) continue;
        sum += ph.s * ph.n;
        n += ph.n;
      }
      if (n > 0) out.push({ target: t.id, score: sum / n, weight: Math.min(1, n / 2), n, context });
    } else if (owner === t.id && SPEAKING.has(ex.kind)) {
      // No per-sound data (browser fallback): the item's own score, counted at half weight.
      out.push({ target: t.id, score: result.score, weight: 0.5, n: 1, context });
    }
  }
  return out;
}

/* ---------------- updating ---------------- */

/** Learning rates: check-up items are new material, so they say more than practice. */
export const RATE = { check: 0.3, practice: 0.15 } as const;

export interface Step {
  score: number;
  /** Effective learning rate for this step (rate × observation weight). */
  alpha: number;
  check: boolean;
  context: SoundContext;
}

/**
 * Applying steps e ← e + α(s − e) in order is linear in the starting value:
 * e_k = A·e_0 + C. The database applies the same A and C to the stored row, so two
 * sessions saved at once can't overwrite each other's update.
 */
export function linearUpdate(steps: Step[]): { A: number; C: number } {
  let A = 1;
  let C = 0;
  for (const { score, alpha } of steps) {
    A *= 1 - alpha;
    C = C * (1 - alpha) + alpha * score;
  }
  return { A, C };
}

/** The first step sets the estimate; later steps move it. Per-context estimates move the same way. */
export function nextMastery(prev: SoundMastery | undefined, steps: Step[], at: string): SoundMastery | undefined {
  if (!steps.length) return prev;
  const checks = steps.filter((s) => s.check).length;
  const contexts = { ...(prev?.contexts ?? {}) };
  for (const ctx of ["word", "sentence", "free"] as const) {
    const st = steps.filter((s) => s.context === ctx);
    if (!st.length) continue;
    const before = contexts[ctx];
    const [first, ...rest] = st;
    const start = before ? before.estimate : first.score;
    const { A, C } = linearUpdate(before ? st : rest);
    contexts[ctx] = { estimate: A * start + C, observations: (before?.observations ?? 0) + st.length };
  }
  if (!prev) {
    const [first, ...rest] = steps;
    const { A, C } = linearUpdate(rest);
    const estimate = A * first.score + C;
    return { estimate, baseline: estimate, observations: steps.length, checks, lastSeen: at, contexts };
  }
  const { A, C } = linearUpdate(steps);
  // Keep everything else about the area (stage, stable-since date, review schedule).
  return {
    ...prev,
    estimate: A * prev.estimate + C,
    baseline: prev.baseline,
    observations: prev.observations + steps.length,
    checks: prev.checks + checks,
    lastSeen: at,
    contexts,
  };
}

/* ---------------- reading ---------------- */

/** Below this a measured area becomes a focus; at or above it, it's handled by normal review. */
export const FOCUS = { BELOW: 80, MAX: 3, MIN_OBSERVATIONS: 4 } as const;

/** Enough evidence to act on: any check-up item, or a handful of practice attempts. */
export const isMeasured = (m: SoundMastery | undefined): m is SoundMastery =>
  !!m && (m.checks >= 1 || m.observations >= FOCUS.MIN_OBSERVATIONS);

/**
 * Need × impact. For learners who need English for work, interviews or presentations,
 * stress and melody count 20% more: being easy to follow matters most there.
 */
export const priority = (t: Target, score: number, goal?: string | null) =>
  (100 - score) * t.weight * (goal && SPEAKING_GOALS.has(goal) && (t.id === "word-stress" || t.id === "intonation") ? 1.2 : 1);

/**
 * The learner's current focus areas: measured, still below the bar, biggest wins first.
 * Recomputed from live estimates, so an area leaves the list once it's fixed and comes
 * back if it slips.
 */
export function focusTargets(state: AppState): Target[] {
  return TARGETS.filter((t) => {
    const m = state.sounds[t.id];
    return isMeasured(m) && m.estimate < FOCUS.BELOW;
  })
    .sort(
      (a, b) =>
        priority(b, state.sounds[b.id].estimate, state.profile?.englishGoal) -
        priority(a, state.sounds[a.id].estimate, state.profile?.englishGoal),
    )
    .slice(0, FOCUS.MAX);
}

/**
 * Clear & Confident focus areas: measured, below the bar, biggest wins first (same rule as
 * the accent course, from that course's areas).
 */
export function confidentFocusTargets(state: AppState): Target[] {
  return CONFIDENT_AREAS.filter((t) => {
    const m = state.sounds[t.id];
    return isMeasured(m) && m.estimate < FOCUS.BELOW;
  })
    .sort((a, b) => priority(b, state.sounds[b.id].estimate) - priority(a, state.sounds[a.id].estimate))
    .slice(0, FOCUS.MAX);
}

export type StageTone = "bad" | "ok" | "good" | "none";

export function soundStage(m: SoundMastery | undefined): { label: string; tone: StageTone } {
  if (!isMeasured(m)) return { label: "Not measured yet", tone: "none" };
  if (m.estimate >= 85) return { label: "Strong", tone: "good" };
  if (m.estimate >= 70) return { label: "Getting there", tone: "ok" };
  return { label: "Needs work", tone: "bad" };
}
