import type { CheckupKind, LearningPlan, SpeechMetrics, SpeechProfile } from "./types";
import type { ItemResult } from "./progress";
import type { Resolved } from "./catalog";
import { LEVELS, PHASES } from "./curriculum";
import { likelyTargets, NATIVE_LANGUAGE_BY_ID } from "./bank";
import { FOCUS, observe, priority, TARGET_BY_ID, TARGETS, type Target } from "./targets";

/*
 * Check-up → speech profile → personal plan. Pure functions: the server runs them when a
 * check-up is saved; the same code shows the learner their results.
 *
 * The plan keeps the four phases in order (sounds before rhythm before conversation, since
 * later levels build on earlier ones) and personalises inside them:
 *   - weakest, highest-impact areas first within each phase
 *   - areas already strong can be skipped by passing the level's exam ("test out"); they
 *     never block the next level
 *   - the weakest areas become focus areas that travel into every later lesson
 */

export interface Evidence {
  result: ItemResult;
  resolved: Resolved;
}

/** Thresholds for skipping a level on check-up evidence alone. */
export const TEST_OUT = { SCORE: 90, MIN_SOUNDS: 4, MIN_ITEMS: 2 } as const;

/** Per-area check-up score: weighted average of what every item said about that area. */
export function areaScores(evidence: Evidence[]): Record<string, { score: number; n: number }> {
  const acc: Record<string, { sum: number; w: number; n: number }> = {};
  for (const { result, resolved } of evidence) {
    for (const o of observe(result, resolved.ex, resolved.target)) {
      const a = (acc[o.target] ??= { sum: 0, w: 0, n: 0 });
      a.sum += o.score * o.weight;
      a.w += o.weight;
      a.n += o.n;
    }
  }
  return Object.fromEntries(
    Object.entries(acc)
      .filter(([, a]) => a.w > 0)
      .map(([id, a]) => [id, { score: Math.round(a.sum / a.w), n: a.n }]),
  );
}

/** Individual sounds that came out weakest across the check-up (needs 2+ occurrences). */
export function hardestSounds(results: ItemResult[]): SpeechProfile["sounds"] {
  const acc = new Map<string, { sum: number; n: number }>();
  for (const r of results) {
    if (r.quality === "low") continue;
    for (const ph of r.phonemes ?? []) {
      const e = acc.get(ph.p) ?? { sum: 0, n: 0 };
      e.sum += ph.s * ph.n;
      e.n += ph.n;
      acc.set(ph.p, e);
    }
  }
  return [...acc.entries()]
    .map(([phoneme, e]) => ({ phoneme, score: Math.round(e.sum / e.n), n: e.n }))
    .filter((s) => s.n >= 2 && s.score < 80)
    .sort((a, b) => a.score - b.score)
    .slice(0, 5);
}

const SPEAKING = new Set(["word", "phrase", "intonation", "talk", "answer", "deliver", "reframe"]);
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** Hearing test: share of minimal pairs heard correctly, per area. */
function hearingScores(evidence: Evidence[]): SpeechProfile["hearing"] {
  const acc: Record<string, number[]> = {};
  for (const { result, resolved } of evidence) {
    if (resolved.ex.kind !== "listen" || !resolved.target || result.tries === 0) continue;
    (acc[resolved.target] ??= []).push(result.score);
  }
  const out = Object.fromEntries(Object.entries(acc).map(([id, xs]) => [id, { score: Math.round(mean(xs)!), n: xs.length }]));
  return Object.keys(out).length ? out : undefined;
}

/** Free-speech measures across talk answers, weighted by how long each answer was. */
export function mergeSpeech(results: ItemResult[]): SpeechMetrics | null {
  const talks = results
    .filter((r) => r.quality !== "low")
    .map((r) => r.speech)
    .filter((m): m is SpeechMetrics => !!m && m.seconds >= 8);
  if (!talks.length) return null;
  const total = talks.reduce((a, m) => a + m.seconds, 0);
  const w = (f: (m: SpeechMetrics) => number) => talks.reduce((a, m) => a + f(m) * m.seconds, 0) / total;
  const opt = (f: (m: SpeechMetrics) => number | null) => {
    const xs = talks.filter((m) => f(m) !== null);
    return xs.length ? xs.reduce((a, m) => a + f(m)! * m.seconds, 0) / xs.reduce((a, m) => a + m.seconds, 0) : null;
  };
  const r = (v: number | null, d = 0) => (v === null ? null : Math.round(v * 10 ** d) / 10 ** d);
  return {
    wpm: Math.round(w((m) => m.wpm)),
    pausesPerMin: r(w((m) => m.pausesPerMin), 1)!,
    clarity: Math.round(w((m) => m.clarity)),
    fluency: Math.round(w((m) => m.fluency)),
    prosody: r(opt((m) => m.prosody)),
    rhythm: r(opt((m) => m.rhythm)),
    pitchRange: r(opt((m) => m.pitchRange), 1),
    seconds: total,
  };
}

/** How much better they do when copying a model straight away than when reading on their own. */
function imitationGain(evidence: Evidence[]): number | null {
  const shadow = mean(evidence.filter((e) => e.resolved.use === "shadow" && e.result.tries !== 0).map((e) => e.result.score));
  const own = mean(
    evidence
      .filter((e) => (e.resolved.use === "passage" || e.resolved.use === "weekly") && e.result.tries !== 0)
      .map((e) => e.result.score),
  );
  return shadow === null || own === null ? null : Math.round(shadow - own);
}

export function buildProfile(id: string, at: string, evidence: Evidence[], kind: CheckupKind = "quick"): SpeechProfile {
  const answered = evidence.filter((e) => e.result.tries !== 0);
  const usable = answered.filter((e) => e.result.quality !== "low");
  const speaking = usable.filter((e) => SPEAKING.has(e.resolved.ex.kind));
  const base = speaking.length ? speaking : usable;
  const overall = base.length ? Math.round(mean(base.map((e) => e.result.score))!) : 0;
  return {
    id,
    at,
    kind,
    overall,
    targets: areaScores(evidence),
    sounds: hardestSounds(usable.map((e) => e.result)),
    hearing: hearingScores(evidence),
    speech: mergeSpeech(usable.map((e) => e.result)),
    imitation: imitationGain(usable),
    dropped: answered.length - usable.length,
  };
}

function canTestOut(t: Target, m: { score: number; n: number } | undefined): boolean {
  if (!m || m.score < TEST_OUT.SCORE) return false;
  return "phonemes" in t.measure ? m.n >= TEST_OUT.MIN_SOUNDS : m.n >= TEST_OUT.MIN_ITEMS;
}

/** Need × impact (see priority). Unmeasured areas get a middling need, raised if common for their language. */
function areaPriority(t: Target, m: { score: number } | undefined, likely: boolean, goal: string | null): number {
  return priority(t, m ? m.score : likely ? 65 : 78, goal);
}

const UNTRACKED_PRIORITY = 22 * 0.8;

export function buildPlan(
  id: string,
  at: string,
  profile: SpeechProfile,
  learner: { nativeLanguage: string | null; englishGoal: string | null },
): LearningPlan {
  const likely = likelyTargets(learner.nativeLanguage);
  const language = learner.nativeLanguage ? NATIVE_LANGUAGE_BY_ID[learner.nativeLanguage]?.name : null;
  const order: string[] = [];
  const testOut: string[] = [];
  const reasons: Record<string, string> = {};

  for (const phase of PHASES) {
    const levels = LEVELS.filter((l) => l.phaseId === phase.id);
    if (phase.id === "conversation") {
      // Connected speech and real conversation build on everything before them.
      for (const l of levels) {
        order.push(l.id);
        reasons[l.id] = "Puts everything together, so it stays near the end.";
      }
      continue;
    }
    const ranked = levels.map((l) => {
      const t = TARGET_BY_ID[l.id];
      const m = profile.targets[l.id];
      const skip = !!t && canTestOut(t, m);
      const priority = t ? areaPriority(t, m, likely.includes(t.id), learner.englishGoal) : UNTRACKED_PRIORITY;
      if (skip) reasons[l.id] = `You scored ${m!.score} in your check-up. Pass the exam to test out, or practise it anyway.`;
      else if (t && m)
        reasons[l.id] =
          m.score < 65
            ? `Check-up score ${m.score}: one of your biggest opportunities.`
            : m.score < FOCUS.BELOW
              ? `Check-up score ${m.score}: a priority for you.`
              : `Check-up score ${m.score}: already good, just needs polish.`;
      else if (t && likely.includes(t.id) && language)
        reasons[l.id] = `Not measured yet. Often tricky for ${language} speakers, so it comes early.`;
      else if (t) reasons[l.id] = "Not measured in your check-up, so it stays in its usual place.";
      else reasons[l.id] = "The check-up can't measure this one, so it stays in its usual place.";
      return { id: l.id, number: l.number, skip, priority };
    });
    const keep = ranked.filter((r) => !r.skip).sort((a, b) => b.priority - a.priority || a.number - b.number);
    const skip = ranked.filter((r) => r.skip).sort((a, b) => a.number - b.number);
    for (const r of [...keep, ...skip]) order.push(r.id);
    testOut.push(...skip.map((r) => r.id));
  }

  const focus = TARGETS.filter((t) => {
    const m = profile.targets[t.id];
    return m && m.score < FOCUS.BELOW;
  })
    .sort(
      (a, b) =>
        areaPriority(b, profile.targets[b.id], false, learner.englishGoal) -
        areaPriority(a, profile.targets[a.id], false, learner.englishGoal),
    )
    .slice(0, FOCUS.MAX)
    .map((t) => t.id);

  return { id, at, order, testOut, focus, reasons };
}
