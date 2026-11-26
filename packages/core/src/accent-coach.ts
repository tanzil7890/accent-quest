import type { Assessment, PhonemeResult, WordResult } from "./assessment";
import { likelyTargets } from "./bank";
import { fixFor, soundName, SOUNDS } from "./phonemes";
import { alignWords, normalize } from "./scoring";
import { FOCUS, isMeasured, priority, TARGETS, type Target } from "./targets";
import type { AppState } from "./types";

/*
 * Accent coaching in tutor calls: fixed rules for which sounds a call works on, how each
 * answer's sounds are checked, when the tutor stops for a quick drill, and how a drill is
 * scored. Claude only says the words; these rules decide.
 *
 * Only sounds Azure scores one by one can be coached live (vowels, R, TH, endings, V/W/B).
 * Word stress, rhythm and melody stay with the accent course.
 */

export const COACH = {
  /** Sounds a call works on at once. */
  MAX_TARGETS: 2,
  /** A sound scoring under this in a word counts as missed. */
  MISS_BELOW: 60,
  /** A miss this clear is worth stopping the conversation for. */
  DRILL_BELOW: 45,
  /** Drills the tutor starts on its own, per call. */
  MAX_DRILLS: 4,
  /** Answers between drills the tutor starts on its own (the learner can ask any time). */
  DRILL_GAP: 2,
  /** Words in a drill. */
  DRILL_WORDS: 3,
  /** In-call evidence before switching sounds: this many times said... */
  SWITCH_MIN: 6,
  /** ...and scoring this well means the sound is fine today. */
  GOOD: 85,
  /** Another sound said at least `SWITCH_MIN` times and scoring under this takes its place. */
  WEAK: 70,
} as const;

/** Sounds Azure scores one by one, so they can be checked in every answer. */
export const LIVE_TARGETS: Target[] = TARGETS.filter((t) => "phonemes" in t.measure);
const LIVE_IDS = new Set(LIVE_TARGETS.map((t) => t.id));

/**
 * Everyday words where the sound is clear, for the tutor to draw out and for drills, and topics
 * that make people say them.
 */
export const SOUND_WORDS: Record<string, { words: string[]; topics: string }> = {
  "th-sounds": {
    words: ["three", "think", "thanks", "Thursday", "month", "birthday", "this", "that", "weather", "together"],
    topics: "numbers like three and thirty, dates like Thursday, birthdays, the weather, what they think about something",
  },
  endings: {
    words: ["worked", "asked", "talked", "helped", "finished", "started", "last", "next", "needs", "tests"],
    topics: "what they did yesterday or last week (past tense: worked, asked, finished), plans for next week, and things in plural",
  },
  "american-r": {
    words: ["really", "right", "work", "first", "year", "car", "story", "around", "free", "remember"],
    topics: "their work, their first job, this year and last year, how they get around, a story they remember",
  },
  "v-w-b": {
    words: ["very", "voice", "video", "travel", "every", "week", "work", "weather", "busy", "better"],
    topics: "travel, videos they watch, what they do every week, and what would make their week better",
  },
  "tense-lax": {
    words: ["feel", "fill", "leave", "live", "sleep", "ship", "need", "fit", "food", "good"],
    topics: "where they live, food, sleep, how they feel, and what they need",
  },
  "open-vowels": {
    words: ["bad", "plan", "cat", "but", "cup", "lunch", "money", "hot", "not", "bed"],
    topics: "plans, money, lunch, what went well or badly, and hot or cold places",
  },
};

export interface CoachTarget {
  id: string;
  name: string;
  example: string;
  /** How to make the sound, in plain words. */
  tip: string;
  /** The learner's level on this sound from all their practice (null: not measured yet). */
  course: number | null;
  /** Why this sound: measured as weak, or common for speakers of their language. */
  reason: "measured" | "likely" | "heard";
}

function toCoach(t: Target, course: number | null, reason: CoachTarget["reason"]): CoachTarget {
  return { id: t.id, name: t.name, example: t.example, tip: t.tip, course, reason };
}

/** The learner's level on each live sound from all their practice (null: not measured yet). */
export function soundLevels(state: AppState): Record<string, number | null> {
  return Object.fromEntries(
    LIVE_TARGETS.map((t) => {
      const m = state.sounds[t.id];
      return [t.id, isMeasured(m) ? Math.round(m.estimate) : null];
    }),
  );
}

/**
 * The sounds a call works on: the learner's weakest measured sounds first (biggest wins, as in
 * the accent course), then sounds speakers of their language usually find hard and that aren't
 * measured as fine. Empty when nothing is known yet: the call picks from what it hears.
 */
export function coachTargets(state: AppState): CoachTarget[] {
  const measured = LIVE_TARGETS.filter((t) => {
    const m = state.sounds[t.id];
    return isMeasured(m) && m.estimate < FOCUS.BELOW;
  }).sort((a, b) => priority(b, state.sounds[b.id].estimate) - priority(a, state.sounds[a.id].estimate));
  const likely = likelyTargets(state.profile?.nativeLanguage)
    .filter((id) => LIVE_IDS.has(id) && !measured.some((t) => t.id === id))
    .filter((id) => {
      const m = state.sounds[id];
      return !isMeasured(m) || m.estimate < FOCUS.BELOW;
    })
    .map((id) => LIVE_TARGETS.find((t) => t.id === id)!);
  const levels = soundLevels(state);
  return [...measured.map((t) => toCoach(t, levels[t.id], "measured")), ...likely.map((t) => toCoach(t, levels[t.id], "likely"))].slice(0, COACH.MAX_TARGETS);
}

/* ---------------- hearing the sounds in an answer ---------------- */

/** The target's sounds in one word (endings: only the last sound of a word of 3+ sounds). */
function soundsIn(w: WordResult, t: Target): PhonemeResult[] {
  if (!("phonemes" in t.measure)) return [];
  const { phonemes, endsOnly } = t.measure;
  if (endsOnly) {
    const last = w.phonemes[w.phonemes.length - 1];
    return w.phonemes.length >= 3 && last && phonemes.includes(last.phoneme) ? [last] : [];
  }
  return w.phonemes.filter((p) => phonemes.includes(p.phoneme));
}

const plainWord = (w: string) => w.replace(/^[^A-Za-z']+|[^A-Za-z']+$/g, "");

/**
 * What a sound came out as, when that's a real swap (TH → T, V → B). A vowel standing in for a
 * consonant (or the reverse) is Azure's guess when the sound was simply missing: not reported.
 */
function swappedFor(p: PhonemeResult): string | null {
  if (!p.heard || p.heard === p.phoneme) return null;
  const want = SOUNDS[p.phoneme];
  const got = SOUNDS[p.heard];
  if (want && got && want.vowel !== got.vowel) return null;
  return soundName(p.heard);
}

export interface SoundHit {
  word: string;
  score: number;
  /** What it sounded like instead (e.g. "T"), when Azure could tell. */
  heard: string | null;
}

/** One sound area in one answer. */
export interface SoundCheck {
  target: string;
  name: string;
  /** Average score of the sound in this answer (null: not said). */
  score: number | null;
  /** Times said, and how many came out clearly. */
  count: number;
  clear: number;
  /** Words where it was missed, worst first (at most 3). */
  missed: SoundHit[];
  /** Words where it came out clearly (at most 3). */
  good: string[];
  /** How to fix the worst miss, in plain words. */
  tip: string | null;
}

/** How each of these sound areas came out in an answer. */
export function checkSounds(a: Assessment | null, ids: string[]): SoundCheck[] {
  return ids
    .map((id) => LIVE_TARGETS.find((t) => t.id === id))
    .filter((t): t is Target => !!t)
    .map((t) => {
      let sum = 0;
      let count = 0;
      let clear = 0;
      const missed: (SoundHit & { phoneme: string; rawHeard?: string })[] = [];
      const good: string[] = [];
      for (const w of a?.words ?? []) {
        if (w.errorType === "Insertion" || w.errorType === "Omission") continue;
        const ps = soundsIn(w, t);
        const word = plainWord(w.word);
        if (ps.length && ps.every((p) => p.score >= COACH.MISS_BELOW) && word.length >= 3 && !good.some((g) => g.toLowerCase() === word.toLowerCase())) good.push(word);
        for (const p of ps) {
          sum += p.score;
          count++;
          if (p.score >= COACH.MISS_BELOW) clear++;
          else
            missed.push({
              word,
              score: Math.round(p.score),
              heard: swappedFor(p),
              phoneme: p.phoneme,
              rawHeard: p.heard,
            });
        }
      }
      missed.sort((x, y) => x.score - y.score);
      const worst = missed[0];
      return {
        target: t.id,
        name: t.name,
        score: count ? Math.round(sum / count) : null,
        count,
        clear,
        missed: missed.slice(0, 3).map(({ word, score, heard }) => ({ word, score, heard })),
        good: good.slice(0, 3),
        // Endings: the advice is to finish the word, not how to make that consonant.
        tip: worst ? ("phonemes" in t.measure && t.measure.endsOnly ? t.tip : (fixFor(worst.phoneme, worst.heard ? worst.rawHeard : undefined) ?? t.tip)) : null,
      };
    });
}

/* ---------------- the call's running picture ---------------- */

export interface SoundTally {
  sum: number;
  n: number;
  clear: number;
  drills: number;
  /** The sound's score in the first and the latest answer that had it (how it moved during the call). */
  first: number | null;
  last: number | null;
  /** Words said clearly with the sound, and words still missed (latest kept). */
  good: string[];
  tricky: string[];
}

export type CoachTally = Record<string, SoundTally>;

/** Add an answer's checks (all live sounds, so the call can notice a sound that needs work). */
export function addToTally(tally: CoachTally, checks: SoundCheck[]): void {
  for (const c of checks) {
    if (!c.count) continue;
    const s = (tally[c.target] ??= { sum: 0, n: 0, clear: 0, drills: 0, first: null, last: null, good: [], tricky: [] });
    s.first ??= c.score;
    s.last = c.score;
    s.sum += (c.score ?? 0) * c.count;
    s.n += c.count;
    s.clear += c.clear;
    for (const m of c.missed) s.tricky = [m.word.toLowerCase(), ...s.tricky.filter((w) => w !== m.word.toLowerCase())].slice(0, 5);
    // A word said well comes off the tricky list.
    for (const g of c.good.map((w) => w.toLowerCase())) {
      s.good = [g, ...s.good.filter((x) => x !== g)].slice(0, 5);
      s.tricky = s.tricky.filter((x) => x !== g);
    }
  }
}

export const tallyScore = (s: SoundTally | undefined): number | null => (s && s.n ? Math.round(s.sum / s.n) : null);

/**
 * Today's sounds, adjusted to what the call hears: a sound that's clearly fine today makes room
 * for one that isn't, and with nothing planned the weakest sound heard so far is picked.
 * Returns null when nothing changes.
 */
export function retarget(current: CoachTarget[], tally: CoachTally, levels: Record<string, number | null>): CoachTarget[] | null {
  const score = (id: string) => (tally[id]?.n ?? 0) >= COACH.SWITCH_MIN ? tallyScore(tally[id]) : null;
  const weakest = LIVE_TARGETS.filter((t) => !current.some((c) => c.id === t.id))
    .map((t) => ({ t, s: score(t.id) }))
    .filter((x): x is { t: Target; s: number } => x.s !== null && x.s < COACH.WEAK)
    .sort((a, b) => priority(b.t, b.s) - priority(a.t, a.s))[0];
  if (!weakest) return null;
  if (current.length < COACH.MAX_TARGETS) return [...current, toCoach(weakest.t, levels[weakest.t.id] ?? null, "heard")];
  const fine = current.find((c) => {
    const s = score(c.id);
    return s !== null && s >= COACH.GOOD;
  });
  return fine ? current.map((c) => (c === fine ? toCoach(weakest.t, levels[weakest.t.id] ?? null, "heard") : c)) : null;
}

/* ---------------- drills ---------------- */

export interface DrillPlan {
  target: string;
  name: string;
  tip: string;
  words: string[];
  /** The word from their answer that started it, if any. */
  from: string | null;
}

/**
 * Words for a drill: the word they just missed (if any), then everyday words with the sound,
 * different each drill.
 */
export function drillFor(targetId: string, missed: string | null, round: number, tip?: string | null): DrillPlan | null {
  const t = LIVE_TARGETS.find((x) => x.id === targetId);
  const bank = SOUND_WORDS[targetId];
  if (!t || !bank) return null;
  const own = missed ? plainWord(missed) : "";
  const pool = bank.words.filter((w) => w.toLowerCase() !== own.toLowerCase());
  const start = (round * (COACH.DRILL_WORDS - 1)) % pool.length;
  const picks = [...pool.slice(start), ...pool.slice(0, start)];
  const words = (own ? [own, ...picks] : picks).slice(0, COACH.DRILL_WORDS);
  return { target: t.id, name: t.name, tip: tip || t.tip, words, from: own || null };
}

/**
 * Should the tutor stop for a drill after this answer? Only for a clear miss of one of today's
 * sounds, at most every `DRILL_GAP` answers and `MAX_DRILLS` times a call, and not in the last
 * minute. Returns the sound and the word.
 */
export function drillWorthy(
  checks: SoundCheck[],
  targets: CoachTarget[],
  state: { answersSinceDrill: number; drills: number; secondsLeft: number },
): { target: string; word: string; tip: string | null } | null {
  if (state.drills >= COACH.MAX_DRILLS || state.answersSinceDrill < COACH.DRILL_GAP || state.secondsLeft < 75) return null;
  const miss = checks
    .filter((c) => targets.some((t) => t.id === c.target))
    .flatMap((c) => c.missed.filter((m) => m.score < COACH.DRILL_BELOW && m.word.length >= 3).map((m) => ({ c, m })))
    .sort((x, y) => x.m.score - y.m.score)[0];
  return miss ? { target: miss.c.target, word: miss.m.word, tip: miss.c.tip } : null;
}

export interface DrillWord {
  word: string;
  /** The sound's score in this word (null: the word wasn't said). */
  score: number | null;
  ok: boolean;
  /** What it sounded like instead (e.g. "T"), or the word heard instead ("tree"). */
  heard: string | null;
}

export interface DrillResult {
  target: string;
  name: string;
  tip: string;
  words: DrillWord[];
  /** 0–100: the sound's average over the drill words (an unsaid word counts as 0). */
  score: number;
  /** Scored against the words (Azure scripted) or from free recognition. */
  scripted: boolean;
}

/**
 * Scoring a drill attempt. With a scripted assessment (scored against the drill words) each word
 * is found in order; skipped words count as missed. Without one, the words heard are lined up
 * with the drill words, and a different word heard ("tree" for "three") is a miss.
 */
export function scoreDrill(plan: DrillPlan, a: Assessment | null, scripted: boolean): DrillResult {
  const t = LIVE_TARGETS.find((x) => x.id === plan.target);
  const want = plan.words.map((w) => normalize(w)[0] ?? w.toLowerCase());
  const heardWords = (a?.words ?? []).filter((w) => w.errorType !== "Insertion");
  const byWord = new Map<number, WordResult | string | null>();
  if (scripted) {
    let j = 0;
    want.forEach((w, i) => {
      while (j < heardWords.length && (normalize(heardWords[j].word)[0] ?? "") !== w) j++;
      byWord.set(i, j < heardWords.length ? heardWords[j++] : null);
    });
    // A word marked skipped while another word was heard instead ("tanks" for "thanks") was said
    // differently: pair them up in order.
    const extras = (a?.words ?? []).filter((w) => w.errorType === "Insertion").map((w) => plainWord(w.word).toLowerCase());
    want.forEach((_, i) => {
      const w = byWord.get(i);
      if ((!w || (typeof w !== "string" && w.errorType === "Omission")) && extras.length) byWord.set(i, extras.shift()!);
    });
  } else {
    const got = heardWords.map((w) => normalize(w.word)[0] ?? "");
    let i = 0;
    let j = 0;
    for (const op of alignWords(want, got)) {
      if (op.type === "match") byWord.set(i++, heardWords[j++]);
      else if (op.type === "sub") byWord.set(i++, heardWords[j++].word);
      else if (op.type === "del") byWord.set(i++, null);
      else j++;
    }
  }
  const words: DrillWord[] = plan.words.map((word, i) => {
    const w = byWord.get(i);
    if (!w || typeof w === "string") return { word, score: w ? 0 : null, ok: false, heard: typeof w === "string" ? plainWord(w).toLowerCase() : null };
    if (w.errorType === "Omission") return { word, score: null, ok: false, heard: null };
    const ps = t ? soundsIn(w, t) : [];
    if (!ps.length) return { word, score: Math.round(w.score), ok: w.score >= COACH.MISS_BELOW, heard: null };
    const worst = ps.reduce((x, y) => (y.score < x.score ? y : x));
    const ok = worst.score >= COACH.MISS_BELOW;
    return { word, score: Math.round(worst.score), ok, heard: ok ? null : swappedFor(worst) };
  });
  const score = Math.round(words.reduce((s, w) => s + (w.score ?? 0), 0) / Math.max(1, words.length));
  return { target: plan.target, name: plan.name, tip: plan.tip, words, score, scripted };
}

/* ---------------- what the app shows ---------------- */

/** One of today's sounds, live during the call. */
export interface CoachSound extends CoachTarget {
  /** This call so far: average score, times said, and drills done. */
  call: number | null;
  count: number;
  drills: number;
  /** Score in the first and the latest answer with the sound. */
  first: number | null;
  last: number | null;
}

/** Accent coaching during a call: on or off, and today's sounds. */
export interface CoachView {
  on: boolean;
  sounds: CoachSound[];
}

export function coachView(on: boolean, targets: CoachTarget[], tally: CoachTally): CoachView {
  return {
    on,
    sounds: targets.map((t) => {
      const s = tally[t.id];
      return { ...t, call: tallyScore(s), count: s?.n ?? 0, drills: s?.drills ?? 0, first: s?.first ?? null, last: s?.last ?? null };
    }),
  };
}
