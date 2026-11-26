import type {
  AnswerExercise,
  AppState,
  DeliverExercise,
  Exercise,
  ExerciseKind,
  GeneratedItem,
  Level,
  SessionMode,
  TeachingMethod,
} from "./types";
import { LEVEL_BY_ID, LEVELS } from "./curriculum";
import { bankItems } from "./bank";
import { exerciseText, generatedExercise } from "./catalog";
import { confidentFocusTargets, focusTargets, FOCUS, TARGET_BY_ID, trackOfTarget, type Target } from "./targets";
import { FRAMES, SHORT_FORM_SECONDS } from "./confident";
import { AREA } from "./speaking";
import { wordBankFor } from "./wordbank";
import { packFor } from "./packs";
import { reviewsDue } from "./rules";
import { ROLEPLAY_TURNS, SCENARIO_BY_ID } from "./roleplay";

export interface SessionItem {
  key: string;
  ex: Exercise;
  /** For listening drills: which word of the pair we play. */
  target?: 0 | 1;
  /**
   * Why the item is here. "focus": practice for one of the learner's weak areas, carried
   * into this lesson. "check": a quick check of a weak area on new material.
   */
  role?: "focus" | "check" | "review";
  /** The sound area a focus or check item is for. */
  area?: string;
  /** Check-up section label ("Read aloud", "Say the word", …). */
  section?: string;
  /** Check-up only: after this item, the remaining items are chosen from the answers so far. */
  adaptAfter?: boolean;
  /** Copy straight after the model: the model plays first (slow-motion copying, repeat-after-me). */
  shadow?: boolean;
  /** Talk items: the AI interviewer may ask a follow-up instead of the written prompt. */
  interview?: boolean;
  /** A word you missed recently, back in a new sentence. */
  returning?: string;
  /** A fresh explanation for this focus area (shown with the item). */
  tip?: string;
  /** Overrides the talk prompt (role-play lines). */
  prompt?: string;
  /** Role-play: the scenario id (the AI character writes the next line). */
  roleplay?: string;
  /** "For Hindi & Urdu speakers: …" — why this area is hard coming from their language. */
  packNote?: string;
  /** Clear & Confident: an answer template shown on screen ("Answer → Reason → Example"). */
  frame?: string[];
  /** Clear & Confident: a tighter time limit than the question's own (seconds). */
  limit?: number;
  /** The teaching method this item was chosen for (shown with focus items). */
  method?: TeachingMethod;
}

export const SPEAKING_KINDS: ReadonlySet<ExerciseKind> = new Set(["word", "phrase", "intonation", "talk", "answer", "deliver", "reframe"]);
export const isSpeaking = (ex: Exercise) => SPEAKING_KINDS.has(ex.kind);

// Ears first, then mouth: listening/quiz items warm up before speaking.
const ORDER: Record<ExerciseKind, number> = {
  listen: 0,
  choice: 1,
  stress: 1,
  word: 2,
  phrase: 3,
  intonation: 3,
  talk: 4,
  odd: 0,
  reframe: 2,
  deliver: 3,
  answer: 4,
};

export const SESSION_SIZE: Record<SessionMode, number> = {
  practice: 8,
  exam: 10,
  review: 8,
  checkup: 16,
  booster: 6,
  story: 3,
  roleplay: ROLEPLAY_TURNS,
  call: 5,
};

/** Most items carried in for weak areas, across all of them (a regressing area gets 2). */
export const MAX_CARRIED = 3;
/** A lesson never has fewer of its own level's items than this. */
export const MIN_OWN_ITEMS = 5;

function shuffle<T>(xs: T[]): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function pick(candidates: Exercise[], size: number, maxNonSpeaking: number): Exercise[] {
  const speaking = candidates.filter(isSpeaking);
  const other = candidates.filter((e) => !isSpeaking(e));
  let otherCount = Math.min(maxNonSpeaking, other.length);
  const speakCount = Math.min(size - otherCount, speaking.length);
  otherCount = Math.min(other.length, size - speakCount);
  return [...other.slice(0, otherCount), ...speaking.slice(0, speakCount)];
}

export const listenTarget = (ex: Exercise) => (ex.kind === "listen" ? ((Math.random() < 0.5 ? 0 : 1) as 0 | 1) : undefined);

function toItems(exercises: Exercise[]): SessionItem[] {
  return exercises
    .map((ex, i) => ({ ex, i }))
    .sort((a, b) => ORDER[a.ex.kind] - ORDER[b.ex.kind] || a.i - b.i)
    .map(({ ex }) => ({ key: "", ex, target: listenTarget(ex) }));
}

export const keyed = (items: SessionItem[]): SessionItem[] => items.map((it, i) => ({ ...it, key: `${it.ex.id}-${i}` }));

/* ---------------- freshness ---------------- */

const DAY = 24 * 60 * 60 * 1000;
/** Don't repeat a word within 5 days or a sentence within 14, unless nothing fresher is left. */
export const NOVELTY_DAYS = { word: 5, sentence: 14 } as const;

/**
 * Never-seen items first, then ones outside their repeat window, then the least recently
 * seen. Within a tier, `prefer` (the learner's language-pack drills) goes first.
 */
export function pickFresh(
  candidates: Exercise[],
  seen: Record<string, string>,
  now: number,
  count: number,
  prefer: ReadonlySet<string> = new Set(),
): Exercise[] {
  const unique = [...new Map(candidates.map((c) => [c.id, c])).values()];
  return unique
    .map((ex) => {
      const last = seen[ex.id] ? Date.parse(seen[ex.id]) : null;
      const age = last === null ? Infinity : now - last;
      const window = (ex.kind === "word" || ex.kind === "listen" ? NOVELTY_DAYS.word : NOVELTY_DAYS.sentence) * DAY;
      const tier = last === null ? 0 : age >= window ? 1 : 2;
      return { ex, tier, age, r: Math.random(), p: prefer.has(ex.id) ? 0 : 1 };
    })
    .sort((a, b) => a.tier - b.tier || a.p - b.p || (a.tier === 2 ? b.age - a.age : a.r - b.r))
    .slice(0, count)
    .map((c) => c.ex);
}

/* ---------------- material per area ---------------- */

const poolOf = (t: Target) => LEVEL_BY_ID[t.id]?.pool ?? [];

/** Sentences written for the learner's field, for this area (not story lines). */
const generatedFor = (state: AppState, t: Target) =>
  state.content.filter((g) => g.target === t.id && g.kind !== "story").map(generatedExercise);

/** Drills from the learner's language pack for this area. */
const packDrills = (state: AppState, t: Target) => packFor(state.profile?.nativeLanguage)?.drills[t.id] ?? [];

const packIds = (state: AppState, t: Target) => new Set(packDrills(state, t).map((e) => e.id));

/** Extra formats for an area: graded twisters, odd-one-out, spot-the-mistake. */
const formats = (t: Target) => bankItems("format", t.id).map((b) => b.ex);

/** What practising an area looks like for each teaching method. */
export function materialFor(state: AppState, t: Target, method: TeachingMethod): { ex: Exercise; shadow?: boolean }[] {
  const pool = poolOf(t);
  const m = t.measure;
  const pack = packDrills(state, t);
  if ("kinds" in m) {
    // Word stress and melody practise with their own exercise types.
    const own = [...pack, ...pool.filter((e) => m.kinds.includes(e.kind)), ...wordBankFor(t.id), ...generatedFor(state, t)];
    return own.filter((e) => m.kinds.includes(e.kind)).map((ex) => ({ ex, shadow: method === "shadow" && ex.kind === "intonation" }));
  }
  if ("metric" in m) {
    // Rhythm: sentences, copied straight after the model when that's the method.
    return [...pack, ...pool.filter((e) => e.kind === "phrase")].map((ex) => ({ ex, shadow: method === "shadow" || method === "step-down" }));
  }
  const extra = formats(t);
  const twisters = extra.filter((e) => e.kind === "phrase");
  const ears = extra.filter((e) => e.kind === "odd" || e.kind === "choice");
  const words = [...pack.filter((e) => e.kind === "word"), ...pool.filter((e) => e.kind === "word"), ...wordBankFor(t.id, "word")];
  const chains = wordBankFor(t.id, "chain");
  const listens = [...pool.filter((e) => e.kind === "listen"), ...wordBankFor(t.id, "listen"), ...ears];
  const sentences = [...pack.filter((e) => e.kind === "phrase"), ...generatedFor(state, t), ...pool.filter((e) => e.kind === "phrase"), ...twisters];
  switch (method) {
    case "ear":
      return listens.map((ex) => ({ ex }));
    case "step-down":
      return [...words, ...chains].map((ex) => ({ ex }));
    case "shadow":
      return sentences.map((ex) => ({ ex, shadow: true }));
    default:
      return sentences.length ? [...sentences, ...chains].map((ex) => ({ ex })) : words.map((ex) => ({ ex }));
  }
}

/** Fresh, never-drilled material for a quick check on an area. */
function checkMaterial(state: AppState, t: Target): Exercise[] {
  const m = t.measure;
  const fresh = [...bankItems("pulse", t.id).map((b) => b.ex), ...generatedFor(state, t)];
  if ("phonemes" in m) fresh.push(...wordBankFor(t.id, "word"));
  else if ("kinds" in m) fresh.push(...wordBankFor(t.id));
  return fresh;
}

/** One item from an area, following its teaching method. */
function areaItems(state: AppState, t: Target, now: number, count: number, exclude: Set<string>): SessionItem[] {
  const fs = state.focus[t.id];
  const method = fs?.method ?? "standard";
  const material = materialFor(state, t, method).filter((x) => !exclude.has(x.ex.id));
  const chosen = pickFresh(
    material.map((x) => x.ex),
    state.seen,
    now,
    count,
    packIds(state, t),
  );
  // Listening first still needs speaking: the second item of a double dose is a word.
  if (method === "ear" && count > 1 && chosen.length > 1) {
    const word = pickFresh(materialFor(state, t, "step-down").map((x) => x.ex), state.seen, now, 1)[0];
    if (word) chosen[1] = word;
  }
  return chosen.map((ex) => ({
    key: "",
    ex,
    target: listenTarget(ex),
    role: "focus" as const,
    area: t.id,
    shadow: material.find((x) => x.ex.id === ex.id)?.shadow || undefined,
    tip: method === "new-angle" ? (fs?.tip ?? undefined) : undefined,
    packNote: packNote(state, t.id),
  }));
}

/** "For Spanish speakers: …" note for an area, if the learner has a language pack. */
export function packNote(state: AppState, area: string): string | undefined {
  const pack = packFor(state.profile?.nativeLanguage);
  const note = pack?.notes[area];
  return pack && note ? `For ${pack.name}: ${note}` : undefined;
}

/* ---------------- missed words come back ---------------- */

const wordsIn = (text: string) =>
  text
    .toLowerCase()
    .replace(/[’]/g, "'")
    .split(/[^a-z']+/)
    .filter(Boolean);

/** Every exercise a missed word could come back in. */
function allMaterial(state: AppState): Exercise[] {
  return [
    ...LEVELS.flatMap((l) => l.pool.filter((e) => e.kind === "phrase" || e.kind === "word")),
    ...bankItems("pulse").map((b) => b.ex),
    ...state.content.map(generatedExercise),
    ...Object.keys(TARGET_BY_ID).flatMap((id) => wordBankFor(id, "word")),
  ];
}

/**
 * A word missed in an earlier lesson comes back once, in a different sentence, within the
 * next two lessons — but not the same day it was missed.
 */
export function returningWord(state: AppState, now: number, exclude: Set<string>): SessionItem | null {
  const material = allMaterial(state);
  for (const t of state.trouble) {
    const missedAt = Date.parse(t.at);
    if (now - missedAt < 6 * 60 * 60 * 1000 || now - missedAt > 10 * DAY) continue;
    const containing = material.filter((ex) => wordsIn(exerciseText(ex)).includes(t.word.toLowerCase()));
    // Already came back: some item with this word was practised after the miss.
    if (containing.some((ex) => state.seen[ex.id] && Date.parse(state.seen[ex.id]) > missedAt)) continue;
    const fresh = containing.filter((ex) => !exclude.has(ex.id) && !state.seen[ex.id]);
    const ex = fresh.find((e) => e.kind === "phrase") ?? fresh[0];
    if (ex) return { key: "", ex, role: "focus", area: t.target ?? undefined, returning: t.word };
  }
  return null;
}

/* ---------------- lessons ---------------- */

/** The weak area whose quick check is most overdue. */
function nextCheckArea(areas: Target[], state: AppState): Target {
  const lastChecked = (t: Target) =>
    Math.max(0, ...checkMaterial(state, t).map((ex) => (state.seen[ex.id] ? Date.parse(state.seen[ex.id]) : 0)));
  return [...areas].sort((a, b) => lastChecked(a) - lastChecked(b))[0];
}

/**
 * A practice lesson is the level's own items plus, for the learner's weak areas from
 * other levels, items that follow each area's current teaching method (1 each, 2 for an
 * area that slipped), a recently missed word in a new sentence, and a closing quick check
 * on new material. Exams stay pure: only the level's own items.
 */
export function buildLevelSession(level: Level, mode: "practice" | "exam", state?: AppState, now = Date.now()): SessionItem[] {
  if (level.track === "confident") return buildConfidentSession(level, mode, state, now);
  const maxNon = mode === "exam" ? Math.max(2, (level.maxNonSpeaking ?? 3) - 1) : (level.maxNonSpeaking ?? 3);
  const areas = mode === "practice" && state ? focusTargets(state).filter((t) => t.id !== level.id) : [];
  const anyReview = mode === "practice" && state ? reviewsDue(state, now).length > 0 : false;
  if ((!areas.length && !anyReview) || !state) return keyed(toItems(pick(shuffle(level.pool), SESSION_SIZE[mode], maxNon)));

  const used = new Set<string>();
  const carried: SessionItem[] = [];
  for (const t of areas) {
    const room = MAX_CARRIED - carried.length;
    if (room <= 0) break;
    const items = areaItems(state, t, now, Math.min(room, state.focus[t.id]?.dose ?? 1), used);
    items.forEach((i) => used.add(i.ex.id));
    carried.push(...items);
  }
  const back = returningWord(state, now, used);
  if (back) {
    used.add(back.ex.id);
    carried.push(back);
  }
  const review = reviewItems(state, now, 1, used)[0];
  if (review) {
    used.add(review.ex.id);
    carried.push(review);
  }

  const ownCount = Math.max(MIN_OWN_ITEMS, SESSION_SIZE.practice - carried.length);
  const own = toItems(pick(shuffle(level.pool), ownCount, maxNon));
  // Spread focus items through the lesson rather than bunching them at the end.
  const items = [...own];
  carried.forEach((c, i) => items.splice(Math.min(items.length, 2 + i * 3), 0, c));

  if (!areas.length) return keyed(items);
  const checkArea = nextCheckArea(areas, state);
  const check = pickFresh(
    checkMaterial(state, checkArea).filter((ex) => !used.has(ex.id)),
    state.seen,
    now,
    1,
  ).map((ex): SessionItem => ({ key: "", ex, target: listenTarget(ex), role: "check", area: checkArea.id }));
  return keyed([...items, ...check]);
}

/* ---------------- Clear & Confident lessons ---------------- */

/** Spoken answers take longer than drills, so these sessions are shorter. */
export const CONFIDENT_SIZE = { practice: 6, exam: 7, booster: 5 } as const;
/** Most items carried into a Clear & Confident lesson for weak areas or reviews. */
export const CONFIDENT_MAX_CARRIED = 2;
/** A Clear & Confident area below this is a focus area (same bar as the accent course). */
export const CONFIDENT_FOCUS_BELOW = FOCUS.BELOW;

/** The learner's Clear & Confident focus areas, biggest wins first. */
export const confidentFocus = confidentFocusTargets;

/** An exercise as a teaching method presents it. */
export interface Shaped {
  ex: Exercise;
  shadow?: boolean;
  frame?: string[];
  limit?: number;
}

const isAnswer = (e: Exercise): e is AnswerExercise => e.kind === "answer";
const isDeliver = (e: Exercise): e is DeliverExercise => e.kind === "deliver";
const hasPauseMarks = (e: Exercise) => isDeliver(e) && e.text.includes(" / ");

/**
 * Material for one Clear & Confident area under one teaching method: its level's spoken
 * items plus its drills, shaped by the method (a template on screen, a tighter time
 * limit, the model first). Everything comes from that area's own level or drill set.
 */
export function confidentMaterialFor(area: string, method: TeachingMethod): Shaped[] {
  const all = [...(LEVEL_BY_ID[area]?.pool ?? []).filter(isSpeaking), ...bankItems("drill", area).map((b) => b.ex)];
  switch (method) {
    case "template":
      return all.filter(isAnswer).map((ex) => ({ ex, frame: FRAMES[area] ?? FRAMES[AREA.point] }));
    case "short-form":
      return all.filter(isAnswer).map((ex) => ({ ex, limit: Math.min(ex.seconds, SHORT_FORM_SECONDS) }));
    case "pause-drill":
      return all.filter(hasPauseMarks).map((ex) => ({ ex }));
    case "slow-down":
      return all.filter((e) => isDeliver(e) && !hasPauseMarks(e)).map((ex) => ({ ex }));
    case "copy-model":
      return all.filter((e) => e.kind === "deliver" || e.kind === "reframe" || e.kind === "intonation").map((ex) => ({ ex, shadow: true }));
    case "reframe-drill":
      return all.filter((e) => e.kind === "reframe").map((ex) => ({ ex }));
    default:
      return all.map((ex) => ({ ex }));
  }
}

/** Items for one Clear & Confident area, following its current teaching method. */
export function confidentAreaItems(
  state: AppState,
  area: string,
  now: number,
  count: number,
  exclude: Set<string>,
  role: "focus" | "review" = "focus",
  methodOverride?: TeachingMethod,
): SessionItem[] {
  const fs = state.focus[area];
  const method = methodOverride ?? (role === "focus" ? (fs?.method ?? "standard") : "standard");
  let material = confidentMaterialFor(area, method).filter((x) => !exclude.has(x.ex.id));
  if (!material.length) material = confidentMaterialFor(area, "standard").filter((x) => !exclude.has(x.ex.id));
  return pickFresh(material.map((x) => x.ex), state.seen, now, count).map((ex) => {
    const shaped = material.find((x) => x.ex.id === ex.id)!;
    return {
      key: "",
      ex,
      target: listenTarget(ex),
      role,
      area,
      shadow: shaped.shadow,
      frame: shaped.frame,
      limit: shaped.limit,
      method: method !== "standard" ? method : undefined,
      tip: method === "new-angle" ? (fs?.tip ?? undefined) : undefined,
    };
  });
}

/**
 * A Clear & Confident lesson: the level's own items, plus up to two items for the learner's
 * weakest other areas of this course (two for an area that slipped), following each area's
 * teaching method — or a spaced-review item when there's room. If this level's own area is
 * a focus area, its items follow that method too. Accent material never mixes in. Exams
 * stay pure.
 */
export function buildConfidentSession(level: Level, mode: "practice" | "exam", state?: AppState, now = Date.now()): SessionItem[] {
  const size = CONFIDENT_SIZE[mode];
  const maxNon = mode === "exam" ? 1 : (level.maxNonSpeaking ?? 2);
  const pool = state ? pickFresh(level.pool, state.seen, now, level.pool.length) : shuffle(level.pool);
  if (mode === "exam" || !state) return keyed(toItems(pick(pool, size, maxNon)));

  const used = new Set<string>();
  const carried: SessionItem[] = [];
  for (const a of confidentFocus(state)) {
    if (a.id === level.id) continue;
    const room = CONFIDENT_MAX_CARRIED - carried.length;
    if (room <= 0) break;
    const items = confidentAreaItems(state, a.id, now, Math.min(room, state.focus[a.id]?.dose ?? 1), used);
    items.forEach((i) => used.add(i.ex.id));
    carried.push(...items);
  }
  if (carried.length < CONFIDENT_MAX_CARRIED) {
    const due = reviewsDue(state, now, "confident").find((id) => id !== level.id && !carried.some((c) => c.area === id));
    if (due) carried.push(...confidentAreaItems(state, due, now, 1, used, "review"));
  }

  // This level's own area may be a focus with a method of its own: shape its items too.
  const ownMethod = state.focus[level.id]?.method;
  const shapedOwn = ownMethod && ownMethod !== "standard" ? confidentMaterialFor(level.id, ownMethod) : [];
  const own = toItems(pick(pool.filter((e) => !used.has(e.id)), Math.max(4, size - carried.length), maxNon)).map((it) => {
    const shaped = shapedOwn.find((x) => x.ex.id === it.ex.id);
    return shaped ? { ...it, shadow: shaped.shadow, frame: shaped.frame, limit: shaped.limit, method: ownMethod } : it;
  });
  const items = [...own];
  carried.forEach((c, i) => items.splice(Math.min(items.length, 2 + i * 2), 0, c));
  return keyed(items);
}

/**
 * A booster: 6 quick items for one area that has stopped improving, built around the new
 * teaching method (listening, slow-motion copying, single words, or the new explanation).
 */
export function buildBoosterSession(state: AppState, target: string, now = Date.now()): SessionItem[] {
  const t = TARGET_BY_ID[target];
  if (!t) return [];
  if (trackOfTarget(target) === "confident") {
    // Five items in the area's current method, topped up with regular material.
    const used = new Set<string>();
    const items = confidentAreaItems(state, target, now, CONFIDENT_SIZE.booster, used);
    items.forEach((i) => used.add(i.ex.id));
    if (items.length < CONFIDENT_SIZE.booster) {
      items.push(...confidentAreaItems(state, target, now, CONFIDENT_SIZE.booster - items.length, used, "focus", "standard"));
    }
    return keyed(items.slice(0, CONFIDENT_SIZE.booster));
  }
  const fs = state.focus[target];
  const method = fs?.method ?? "standard";
  const take = (m: TeachingMethod, n: number, used: Set<string>) => {
    const material = materialFor(state, t, m).filter((x) => !used.has(x.ex.id));
    return pickFresh(material.map((x) => x.ex), state.seen, now, n, packIds(state, t)).map((ex): SessionItem => {
      used.add(ex.id);
      return {
        key: "",
        ex,
        target: listenTarget(ex),
        role: "focus",
        area: target,
        shadow: material.find((x) => x.ex.id === ex.id)?.shadow || undefined,
        tip: method === "new-angle" ? (fs?.tip ?? undefined) : undefined,
      };
    });
  };
  const used = new Set<string>();
  const plan: [TeachingMethod, number][] =
    "phonemes" in t.measure
      ? method === "ear"
        ? [["ear", 3], ["step-down", 2], ["standard", 1]]
        : method === "shadow"
          ? [["step-down", 2], ["shadow", 4]]
          : method === "step-down"
            ? [["step-down", 5], ["standard", 1]]
            : [["ear", 1], ["step-down", 2], ["standard", 3]]
      : [[method, 6]];
  const items = plan.flatMap(([m, n]) => take(m, n, used));
  // Fill up if a method ran short of material.
  if (items.length < SESSION_SIZE.booster) items.push(...take("standard", SESSION_SIZE.booster - items.length, used));
  return keyed(items.slice(0, SESSION_SIZE.booster));
}

/** Most spoken answers in one daily review: they take a minute each. */
export const REVIEW_MAX_ANSWERS = 2;

/**
 * Daily review mixes exercises from graduated levels of every course the learner takes,
 * weighted toward the skills they've been scoring lowest on recently, plus spaced-review
 * checks for areas that are due.
 */
export function buildReviewSession(state: AppState, graduated: Level[], now = Date.now()): SessionItem[] {
  const tracks = state.profile?.tracks ?? ["accent"];
  const used = new Set<string>();
  const due = [
    ...(tracks.includes("accent") ? reviewItems(state, now, 2, used) : []),
    ...(tracks.includes("confident")
      ? reviewsDue(state, now, "confident")
          .slice(0, 1)
          .flatMap((id) => confidentAreaItems(state, id, now, 1, used, "review"))
      : []),
  ];
  due.forEach((d) => used.add(d.ex.id));
  const weighted = graduated.flatMap((level) => {
    const hist = state.skills[level.id] ?? [];
    const avg = hist.length ? hist.reduce((a, b) => a + b, 0) / hist.length : 70;
    const weight = 20 + (100 - avg);
    // Efraimidis–Spirakis weighted sampling key.
    return level.pool.filter((ex) => !used.has(ex.id)).map((ex) => ({ ex, key: Math.pow(Math.random(), 1 / weight) }));
  });
  let answers = due.filter((d) => d.ex.kind === "answer").length;
  const ordered = weighted
    .sort((a, b) => b.key - a.key)
    .map((w) => w.ex)
    .filter((ex) => ex.kind !== "answer" || answers++ < REVIEW_MAX_ANSWERS);
  return keyed([...due, ...toItems(pick(ordered, SESSION_SIZE.review - due.length, 3))]);
}

/* ---------------- spaced review ---------------- */

/** A quick check on new material for each area whose spaced review is due. */
export function reviewItems(state: AppState, now: number, max: number, exclude: Set<string>): SessionItem[] {
  return reviewsDue(state, now)
    .slice(0, max)
    .flatMap((id) => {
      const t = TARGET_BY_ID[id];
      return pickFresh(checkMaterial(state, t).filter((ex) => !exclude.has(ex.id)), state.seen, now, 1).map(
        (ex): SessionItem => ({ key: "", ex, target: listenTarget(ex), role: "review", area: id }),
      );
    });
}

/* ---------------- stories ---------------- */

export interface StoryChapter {
  id: string;
  title: string;
  target: string;
  chapter: number;
  chapters: number;
  lines: GeneratedItem[];
  /** False until tomorrow: one chapter a day. */
  available: boolean;
}

const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();

/**
 * The story to continue: one chapter a day, for the learner's focus areas, in their
 * field. Returns the next unread chapter (or null when there's no story yet).
 */
export function nextStoryChapter(state: AppState, now = Date.now()): StoryChapter | null {
  const focusIds = new Set(focusTargets(state).map((t) => t.id));
  const stories = new Map<string, GeneratedItem[]>();
  for (const g of state.content) if (g.kind === "story" && g.story) (stories.get(g.story.id) ?? stories.set(g.story.id, []).get(g.story.id)!).push(g);
  const read = (lines: GeneratedItem[]) => lines.every((l) => state.seen[l.id]);
  const candidates = [...stories.entries()]
    .map(([id, lines]) => ({ id, lines: lines.sort((a, b) => a.story!.chapter - b.story!.chapter || a.story!.line - b.story!.line) }))
    .filter(({ lines }) => !read(lines))
    // Stories already started first, then ones for current focus areas.
    .sort(
      (a, b) =>
        Number(b.lines.some((l) => state.seen[l.id])) - Number(a.lines.some((l) => state.seen[l.id])) ||
        Number(focusIds.has(b.lines[0].target)) - Number(focusIds.has(a.lines[0].target)),
    );
  const pick = candidates[0];
  if (!pick) return null;
  const chapters = Math.max(...pick.lines.map((l) => l.story!.chapter));
  const byChapter = (c: number) => pick.lines.filter((l) => l.story!.chapter === c);
  let chapter = 1;
  while (chapter < chapters && read(byChapter(chapter))) chapter++;
  const prev = chapter > 1 ? byChapter(chapter - 1) : [];
  const lastRead = Math.max(0, ...prev.map((l) => (state.seen[l.id] ? Date.parse(state.seen[l.id]) : 0)));
  return {
    id: pick.id,
    title: pick.lines[0].story!.title,
    target: pick.lines[0].target,
    chapter,
    chapters,
    lines: byChapter(chapter),
    available: chapter === 1 || !sameDay(lastRead, now),
  };
}

export function buildStorySession(state: AppState, story: StoryChapter): SessionItem[] {
  return keyed(
    story.lines.map((g): SessionItem => ({ key: "", ex: generatedExercise(g), role: "focus", area: g.target, section: `${story.title} · Chapter ${story.chapter}` })),
  );
}

/* ---------------- role-play ---------------- */

/** A role-play: the character's lines come from the scenario (first) and the AI (the rest). */
export function buildRoleplaySession(scenarioId: string): SessionItem[] {
  const scenario = SCENARIO_BY_ID[scenarioId];
  if (!scenario) return [];
  return keyed(
    bankItems("talk", "roleplay")
      .slice(0, ROLEPLAY_TURNS)
      .map((b, i): SessionItem => ({
        key: "",
        ex: b.ex,
        section: scenario.title,
        prompt: i === 0 ? scenario.opener : scenario.fallbacks[(i - 1) % scenario.fallbacks.length],
        roleplay: i === 0 ? undefined : scenario.id,
      })),
  );
}
