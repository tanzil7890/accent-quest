import type { AppState, CheckupKind, Exercise } from "./types";
import type { ItemResult } from "./progress";
import { bankItems, likelyTargets } from "./bank";
import { resolveExercise } from "./catalog";
import { areaScores, type Evidence } from "./plan";
import { focusTargets, isMeasured, TARGETS } from "./targets";
import { wordBankFor } from "./wordbank";
import { keyed, listenTarget, pickFresh, type SessionItem } from "./session";

/*
 * The three check-ups.
 *
 *   quick  (~6 min, at onboarding)  read a story, test words, stress, melody
 *   full   (~12 min, then every 3-4 weeks)  + a short AI-led conversation, a hearing test,
 *          and repeat-after-me; builds a new plan
 *   weekly (~3 min, optional)  same format every week with one of four equivalent passages,
 *          fresh words for each focus area, one stress and one melody item, one question
 *
 * Check-ups always use material that isn't in the lessons, so they measure whether a
 * sound carries over to new words, not memory.
 */

const SOUND_AREAS = TARGETS.filter((t) => "phonemes" in t.measure);

export const CHECKUP_MINUTES: Record<CheckupKind, number> = { quick: 6, full: 12, weekly: 3, speaking: 4 };

/** Days between check-ups we nudge for. Weekly is optional; the full one rebuilds the plan. */
export const CHECKUP_EVERY_DAYS = { weekly: 7, full: 28 } as const;

const section = (ex: Exercise, label: string): SessionItem => ({ key: "", ex, section: label, role: "check", target: listenTarget(ex) });

function quickParts(nativeLanguage: string | null) {
  const likely = likelyTargets(nativeLanguage);
  const passage = bankItems("passage").map((b) => section(b.ex, "Read aloud"));
  const words = SOUND_AREAS.map((t) => section(bankItems("probe", t.id)[0].ex, "Say the word"));
  words[words.length - 1].adaptAfter = true;
  const stress = bankItems("probe", "word-stress")
    .slice(0, likely.includes("word-stress") ? 3 : 2)
    .map((b) => section(b.ex, "Find the stress"));
  const melody = bankItems("probe", "intonation")
    .slice(0, 2)
    .map((b) => section(b.ex, "Melody"));
  return { passage, words, stress, melody };
}

/**
 * The quick check-up (about 6 minutes): read a short story aloud, say one test word per
 * sound area, find the stress in a few words, and say two questions with the right melody.
 * After the test words, up to two more are added where the answers weren't clean.
 */
export function buildCheckupSession(nativeLanguage: string | null): SessionItem[] {
  const { passage, words, stress, melody } = quickParts(nativeLanguage);
  return keyed([...passage, ...words, ...stress, ...melody]);
}

/** Which weekly passage comes next: the four versions rotate. */
export const weeklyVersion = (state: AppState) =>
  (["A", "B", "C", "D"] as const)[state.checks.filter((c) => c.kind === "weekly").length % 4];

/** Areas a weekly check-up measures: the focus areas, topped up with the weakest measured ones. */
export function weeklyAreas(state: AppState) {
  const focus = focusTargets(state);
  const others = SOUND_AREAS.filter((t) => !focus.includes(t) && isMeasured(state.sounds[t.id])).sort(
    (a, b) => state.sounds[a.id].estimate - state.sounds[b.id].estimate,
  );
  return [...focus, ...others].filter((t) => "phonemes" in t.measure).slice(0, 3);
}

export function buildCheckup(
  kind: CheckupKind,
  state: AppState,
  opts: { canTalk: boolean; now?: number },
): SessionItem[] {
  const now = opts.now ?? Date.now();
  const nativeLanguage = state.profile?.nativeLanguage ?? null;
  if (kind === "speaking") return buildSpeakingCheck(state, now);
  if (kind === "quick") return buildCheckupSession(nativeLanguage);

  if (kind === "full") {
    const { passage, words, stress, melody } = quickParts(nativeLanguage);
    const talk = opts.canTalk
      ? bankItems("talk", "full").map((b, i) => ({ ...section(b.ex, "Let's talk"), interview: i > 0 }))
      : [];
    const hearing = SOUND_AREAS.flatMap((t) => bankItems("hear", t.id)).map((b) => section(b.ex, "Hear the difference"));
    const shadow = bankItems("shadow").map((b) => ({ ...section(b.ex, "Copy it"), shadow: true }));
    return keyed([...talk, ...passage, ...words, ...hearing, ...stress, ...melody, ...shadow]);
  }

  // Weekly
  const version = weeklyVersion(state);
  const passage = bankItems("weekly", version).map((b) => section(b.ex, "Read aloud"));
  const words = weeklyAreas(state).flatMap((t) =>
    pickFresh(wordBankFor(t.id, "word"), state.seen, now, 2).map((ex) => section(ex, "Say the word")),
  );
  const stress = pickFresh(wordBankFor("word-stress"), state.seen, now, 1).map((ex) => section(ex, "Find the stress"));
  const melody = pickFresh(wordBankFor("intonation"), state.seen, now, 1).map((ex) => section(ex, "Melody"));
  const questions = bankItems("talk", "weekly");
  const weeklyDone = state.checks.filter((c) => c.kind === "weekly").length;
  const talk = opts.canTalk ? [section(questions[weeklyDone % questions.length].ex, "One question")] : [];
  return keyed([...passage, ...words, ...stress, ...melody, ...talk]);
}

/** Second test words for the (up to two) sound areas that look weakest so far. */
export function adaptCheckup(results: ItemResult[], nativeLanguage: string | null): SessionItem[] {
  const likely = likelyTargets(nativeLanguage);
  const evidence = results
    .map((result) => ({ result, resolved: resolveExercise(result.exerciseId) }))
    .filter((e): e is Evidence => !!e.resolved);
  const scores = areaScores(evidence);
  return SOUND_AREAS.map((t) => {
    const score = scores[t.id]?.score;
    const suspicion = (score === undefined ? 30 : 100 - score) + (likely.includes(t.id) ? 10 : 0);
    const worthIt = score === undefined || score < 88 || (likely.includes(t.id) && score < 92);
    return { t, suspicion, worthIt };
  })
    .filter((c) => c.worthIt)
    .sort((a, b) => b.suspicion - a.suspicion)
    .slice(0, 2)
    .map(({ t }) => ({ ...section(bankItems("probe", t.id)[1].ex, "Say the word"), key: `adapt-${t.id}` }));
}

/* ---------------- Clear & Confident speaking check ---------------- */

/**
 * The speaking check (~4 min): two questions, one short script and one reframe, fresh each
 * time where possible. The first one sets the starting point for each area; later ones
 * (weekly, optional) measure progress on material that isn't in the lessons.
 */
export function buildSpeakingCheck(state: AppState, now = Date.now()): SessionItem[] {
  const of = (kind: string) => bankItems("speaking").filter((b) => b.ex.kind === kind).map((b) => b.ex);
  const questions = pickFresh(of("answer"), state.seen, now, 2).map((ex) => section(ex, "Answer the question"));
  const script = pickFresh(of("deliver"), state.seen, now, 1).map((ex) => section(ex, "Read it with authority"));
  const reframe = pickFresh(of("reframe"), state.seen, now, 1).map((ex) => section(ex, "Say it with confidence"));
  return keyed([...reframe, ...script, ...questions]);
}

/** Days between speaking checks we nudge for (optional). */
export const SPEAKING_CHECK_EVERY_DAYS = 7;

/** When the next speaking check is due: never taken, or a week since the last one. */
export function speakingCheckDue(state: AppState, now = Date.now()): "first" | "weekly" | null {
  const last = [...state.checks].reverse().find((c) => c.kind === "speaking");
  if (!last) return "first";
  return now - Date.parse(last.at) >= SPEAKING_CHECK_EVERY_DAYS * 24 * 60 * 60 * 1000 ? "weekly" : null;
}
