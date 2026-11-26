import type { SpeechMetrics } from "./types";
import { analyzeContour, type PitchPoint } from "./pitch";
import type { WordResult } from "./assessment";
import { alignWords } from "./scoring";

/*
 * Clear & Confident scoring. Pure functions, so the same answer always gets the same
 * numbers and the logic can be tested without a microphone.
 *
 * Each spoken answer is measured in up to seven areas (ids match the track's levels):
 *   cc-point     the answer comes first        (Claude's label → fixed score)
 *   cc-concise   no padding, inside the time   (Claude's label + timer)
 *   cc-hedges    confident words               (word list)
 *   cc-fillers   um, uh, like, you know        (word list over a verbatim transcript)
 *   cc-pace      words per minute and pauses   (Azure word timings)
 *   cc-endings   statements end going down     (pitch at the end of each phrase)
 *   cc-variety   not monotone                  (pitch range + Azure prosody)
 */

export const AREA = {
  point: "cc-point",
  concise: "cc-concise",
  hedges: "cc-hedges",
  fillers: "cc-fillers",
  pace: "cc-pace",
  endings: "cc-endings",
  variety: "cc-variety",
} as const;

export type SpeakingKind = "answer" | "deliver" | "reframe";

/* ---------------- words: fillers and hedges ---------------- */

/** Hesitation sounds: always fillers. */
const SOUNDS = new Set(["um", "umm", "uh", "uhh", "uhm", "er", "erm", "ah", "hmm", "mm", "mhm"]);
/** Filler words: always fillers. */
const FILLER_WORDS = new Set(["basically", "literally"]);

/**
 * Hedges: words that make a statement sound unsure. Longest first, so "I'm not sure"
 * counts once, not as "not sure" too.
 */
const HEDGES = [
  "if that makes sense",
  "does that make sense",
  "i'm not an expert",
  "i'm no expert",
  "i'm not sure",
  "i am not sure",
  "i feel like",
  "feel like",
  "i was wondering",
  "i'm just",
  "i just",
  "just wanted",
  "just want",
  "a little bit",
  "pretty much",
  "or something",
  "or whatever",
  "kind of",
  "sort of",
  "i think",
  "i guess",
  "i suppose",
  "i hope",
  "i'll try",
  "try to",
  "not sure",
  "i'm sorry",
  "sorry",
  "maybe",
  "perhaps",
  "probably",
  "possibly",
  "hopefully",
  "somewhat",
  "might",
] as const;

const HEDGE_WORDS = HEDGES.map((h) => h.split(" "));

export interface Token {
  /** As written, with punctuation. */
  raw: string;
  /** Lowercase letters and apostrophes only. */
  w: string;
}

export function tokenize(text: string): Token[] {
  return text
    .replace(/[’‘]/g, "'")
    .split(/\s+/)
    .filter(Boolean)
    .map((raw) => ({ raw, w: raw.toLowerCase().replace(/[^a-z']/g, "") }))
    .filter((t) => t.w);
}

const commaAfter = (t: Token | undefined) => !!t && /[,;:—–-]$/.test(t.raw);
const endsClause = (t: Token | undefined) => !t || /[,.?!;:—–-]$/.test(t.raw);

export interface Found {
  /** Token index where it starts, and how many tokens it covers. */
  at: number;
  len: number;
  text: string;
  tag: "filler" | "hedge";
}

/**
 * One transcript from two recognizers that are each wrong in their own way. `exact` gets the words
 * right but leaves out hesitations; `verbatim` keeps every "um" but quietly fixes grammar ("we launch"
 * comes out "we launched"). The result is exact's words, with verbatim's punctuation where they agree
 * and its hesitation sounds (and comma-marked "like") added where exact left them out.
 */
export function mergeTranscripts(exact: string, verbatim: string): string {
  const key = (t: string) => t.toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9']/g, "");
  const ex = exact.split(/\s+/).filter((t) => key(t));
  const vb = verbatim.split(/\s+/).filter((t) => key(t));
  const ops = alignWords(ex.map(key), vb.map(key));
  const out: string[] = [];
  let i = 0;
  let j = 0;
  for (const op of ops) {
    if (op.type === "match") out.push(vb[j++]), i++;
    else if (op.type === "sub") {
      // Exact's word, in the place (and with the punctuation) verbatim gave it.
      const word = ex[i++].replace(/^[^A-Za-z0-9']+|[^A-Za-z0-9']+$/g, "");
      const v = vb[j++];
      out.push((v.match(/^[^A-Za-z0-9']*/)?.[0] ?? "") + word + (v.match(/[^A-Za-z0-9']*$/)?.[0] ?? ""));
    } else if (op.type === "del") out.push(ex[i++]);
    else {
      const v = vb[j++];
      if (SOUNDS.has(key(v)) || (key(v) === "like" && /,$/.test(v))) out.push(v);
    }
  }
  return out.join(" ");
}

/** Every filler and hedge in a transcript, in order. */
export function findWords(text: string): Found[] {
  const toks = tokenize(text);
  const out: Found[] = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    const prev = toks[i - 1];
    const next = toks[i + 1];
    // Fillers.
    if (SOUNDS.has(t.w) || FILLER_WORDS.has(t.w)) {
      out.push({ at: i, len: 1, text: t.w, tag: "filler" });
      continue;
    }
    // "like" as a filler: set off by commas ("we could, like, grow") or before a hesitation.
    if (t.w === "like" && (commaAfter(prev) || commaAfter(t) || (next && SOUNDS.has(next.w)))) {
      out.push({ at: i, len: 1, text: "like", tag: "filler" });
      continue;
    }
    // "you know" / "I mean" as tags, not as real verbs ("do you know the answer").
    if (t.w === "you" && next?.w === "know" && endsClause(next) && !["do", "did", "does", "if", "would", "will"].includes(prev?.w ?? "")) {
      out.push({ at: i, len: 2, text: "you know", tag: "filler" });
      i++;
      continue;
    }
    if (t.w === "i" && next?.w === "mean" && commaAfter(next)) {
      out.push({ at: i, len: 2, text: "I mean", tag: "filler" });
      i++;
      continue;
    }
    // Hedges (longest match first). "just" alone only counts in "I just" / "just want(ed)".
    const hit = HEDGE_WORDS.find((h) => h.every((w, k) => toks[i + k]?.w === w));
    if (hit) {
      out.push({ at: i, len: hit.length, text: hit.join(" "), tag: "hedge" });
      i += hit.length - 1;
    }
  }
  return out;
}

/** Transcript split into plain text and highlighted fillers/hedges, for display. */
export function markTranscript(text: string): { text: string; tag?: "filler" | "hedge" }[] {
  const toks = tokenize(text);
  const raw = text.replace(/[’‘]/g, "'").split(/\s+/).filter(Boolean).filter((r) => r.toLowerCase().replace(/[^a-z']/g, ""));
  if (raw.length !== toks.length) return [{ text }];
  const found = findWords(text);
  const out: { text: string; tag?: "filler" | "hedge" }[] = [];
  let i = 0;
  for (const f of found) {
    if (f.at > i) out.push({ text: raw.slice(i, f.at).join(" ") });
    out.push({ text: raw.slice(f.at, f.at + f.len).join(" "), tag: f.tag });
    i = f.at + f.len;
  }
  if (i < raw.length) out.push({ text: raw.slice(i).join(" ") });
  return out;
}

/* ---------------- delivery: endings ---------------- */

/** A pause this long (seconds) ends a phrase. */
const PHRASE_GAP = 0.35;

export interface Endings {
  /** Phrase endings we could measure. */
  measured: number;
  falls: number;
  rises: number;
}

/**
 * How each phrase ended: split the speech at pauses, then read the pitch movement at the
 * end of each phrase (the same analysis as the melody exercises).
 */
export function endingsOf(words: WordResult[], pitch: PitchPoint[]): Endings {
  const timed = words.filter((w) => w.errorType !== "Insertion" && typeof w.offset === "number" && typeof w.duration === "number");
  const phrases: { start: number; end: number; n: number }[] = [];
  for (const w of timed) {
    const start = w.offset!;
    const end = start + w.duration!;
    const last = phrases[phrases.length - 1];
    if (last && start - last.end < PHRASE_GAP) {
      last.end = end;
      last.n++;
    } else phrases.push({ start, end, n: 1 });
  }
  let measured = 0;
  let falls = 0;
  let rises = 0;
  for (const p of phrases) {
    if (p.n < 3) continue;
    const pts = pitch.filter((x) => x.t >= p.start * 1000 && x.t <= p.end * 1000 + 120);
    const c = analyzeContour(pts);
    if (c.pattern === "unknown") continue;
    measured++;
    if (c.pattern === "fall") falls++;
    else if (c.pattern === "rise") rises++;
  }
  return { measured, falls, rises };
}

/* ---------------- pause drills ---------------- */

/** A gap this long (seconds) counts as a real pause at a pause mark. */
export const MARK_PAUSE = 0.25;

/**
 * Pause drills: did the learner pause silently where the script has " / "? Words are matched
 * by position (the recogniser's word count must be within 20% of the script's), then the gap
 * after the word before each mark is measured. Null when the words can't be lined up.
 */
export function pausesAtMarks(script: string, words: WordResult[]): { hits: number; total: number } | null {
  const segments = script.split(/\s+\/\s+/).map((seg) => tokenize(seg).length);
  if (segments.length < 2) return null;
  const timed = words.filter((w) => w.errorType !== "Insertion" && typeof w.offset === "number" && typeof w.duration === "number");
  const expected = segments.reduce((a, b) => a + b, 0);
  if (!timed.length || Math.abs(timed.length - expected) > Math.max(2, expected * 0.2)) return null;
  const ratio = timed.length / expected;
  let hits = 0;
  let before = 0;
  for (const n of segments.slice(0, -1)) {
    before += n;
    const i = Math.min(timed.length - 1, Math.max(1, Math.round(before * ratio))); // first word after the mark
    // Allow one word of drift either way: the biggest gap around the mark counts.
    const gaps = [i - 1, i, i + 1]
      .filter((k) => k >= 1 && k < timed.length)
      .map((k) => timed[k].offset! - (timed[k - 1].offset! + timed[k - 1].duration!));
    if (Math.max(...gaps) >= MARK_PAUSE) hits++;
  }
  return { hits, total: segments.length - 1 };
}

/* ---------------- scores per area ---------------- */

const clamp = (v: number, lo = 0, hi = 100) => Math.round(Math.max(lo, Math.min(hi, v)));

/** Target pace band (words per minute) for clear, confident speech. */
export const PACE = { MIN: 130, MAX: 165 } as const;

export function paceScore(wpm: number, pausesPerMin: number | null): number {
  const dist = wpm < PACE.MIN ? PACE.MIN - wpm : wpm > PACE.MAX ? wpm - PACE.MAX : 0;
  const speed = clamp(100 - 1.6 * dist, 20);
  if (pausesPerMin === null) return speed;
  // Pausing between ideas is good; never pausing (a run-on) or stopping every few words isn't.
  const pauses =
    pausesPerMin < 4 ? clamp(100 - 12 * (4 - pausesPerMin), 50) : pausesPerMin > 22 ? clamp(100 - 3 * (pausesPerMin - 22), 40) : 100;
  return clamp(0.75 * speed + 0.25 * pauses);
}

/** Fillers per minute → score (0 → 100, 2 → 89, 5 → 73, 10 → 45). Short items count per item. */
export function fillerScore(count: number, seconds: number): number {
  return clamp(100 - (5.5 * count * 60) / Math.max(seconds, 20), 10);
}

/** Hedges per 100 words → score. Short answers count as at least 25 words. */
export function hedgeScore(count: number, words: number): number {
  return clamp(100 - (9 * count * 100) / Math.max(words, 25), 10);
}

export function endingScore(e: Endings): number | null {
  if (!e.measured) return null;
  const flat = e.measured - e.falls - e.rises;
  return clamp((100 * e.falls + 60 * flat + 20 * e.rises) / e.measured);
}

/** Pitch range in semitones (2 = monotone, 7+ = lively) blended with Azure's prosody score. */
export function varietyScore(range: number | null, prosody: number | null): number | null {
  if (range === null) return prosody === null ? null : clamp(prosody);
  const r = clamp(30 + 14 * (range - 2), 25);
  return prosody === null ? r : clamp(0.65 * r + 0.35 * prosody);
}

export type PointLabel = "yes" | "partly" | "no";
export type ConciseLabel = "tight" | "mostly-tight" | "some-padding" | "rambling" | "off-topic";

export const POINT_SCORE: Record<PointLabel, number> = { yes: 100, partly: 65, no: 25 };
export const CONCISE_SCORE: Record<ConciseLabel, number> = {
  tight: 100,
  "mostly-tight": 85,
  "some-padding": 65,
  rambling: 45,
  "off-topic": 25,
};

/** Concise: Claude's label, minus a penalty for running past the time limit. */
export function conciseScore(label: ConciseLabel, seconds: number, limit: number): number {
  const over = seconds > limit * 1.1 ? Math.min(30, (seconds / limit - 1.1) * 100) : 0;
  return clamp(CONCISE_SCORE[label] - over);
}

/** What Claude says about an answer's structure. */
export interface Judge {
  point: PointLabel;
  concise: ConciseLabel;
  /** The learner's own answer, said in about half the words. */
  tighter: string;
  /** One concrete thing to do next time. */
  tip: string;
}

/* ---------------- one answer ---------------- */

export interface SpeakingInput {
  kind: SpeakingKind;
  /** The area this item was written for: it counts double in the item's score. */
  focus: string | null;
  /** The transcript to read words from. */
  transcript: string;
  /** True when it came from the verbatim transcriber (so "um" and "uh" are in it). */
  verbatim: boolean;
  metrics: SpeechMetrics | null;
  endings: Endings;
  /** Answers only. */
  judge?: Judge | null;
  /** Answers: the time limit in seconds. */
  limit?: number;
  /** Reframes: the weak sentence and one strong version, to check the meaning was kept. */
  weak?: string;
  model?: string;
  /** Pause drills: pauses found at the script's " / " marks. */
  marks?: { hits: number; total: number } | null;
}

export interface SpeakingResult {
  score: number;
  /** Score per measured area. */
  areas: Record<string, number>;
  fillers: string[];
  hedges: string[];
  message: string;
  /** "low": too short or unclear to count toward progress. */
  quality?: "low";
}

const STOP = new Set(
  "a an the to of and or but in on at for with is are was were be been it this that we i you our your my they their will can".split(" "),
);

/** Share of the weak sentence's content words that the learner kept (meaning check for reframes). */
export function keptMeaning(weak: string, said: string): number {
  // Content words, leaving out fillers and softeners — those are meant to go.
  const content = (s: string) => {
    const skip = new Set(findWords(s).flatMap((f) => Array.from({ length: f.len }, (_, k) => f.at + k)));
    return new Set(
      tokenize(s)
        .filter((_, i) => !skip.has(i))
        .map((t) => t.w)
        .filter((w) => w.length > 2 && !STOP.has(w)),
    );
  };
  const want = content(weak);
  if (!want.size) return 1;
  const got = content(said);
  let hit = 0;
  for (const w of want) if (got.has(w) || [...got].some((g) => g.startsWith(w.slice(0, 4)))) hit++;
  return hit / want.size;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const tally = (xs: string[]) => {
  const m = new Map<string, number>();
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m.entries()].map(([w, n]) => (n > 1 ? `“${w}” ×${n}` : `“${w}”`)).join(", ");
};

/** Score one spoken answer, script or reframe. */
export function scoreSpeaking(input: SpeakingInput): SpeakingResult {
  const { metrics, kind } = input;
  const found = findWords(input.transcript);
  const fillers = found.filter((f) => f.tag === "filler").map((f) => f.text.toLowerCase());
  const hedges = found.filter((f) => f.tag === "hedge").map((f) => f.text);
  const words = tokenize(input.transcript).length;
  const seconds = metrics?.seconds ?? Math.max(1, words / 2.5);
  const minSeconds = kind === "answer" ? 6 : 2;

  if (!words || (metrics && metrics.seconds < minSeconds) || words < 3) {
    return {
      score: 0,
      areas: {},
      fillers,
      hedges,
      message: "We didn't catch enough to measure. Try again and speak a little longer.",
      quality: "low",
    };
  }

  const areas: Record<string, number> = {};
  areas[AREA.fillers] = fillerScore(fillers.length, seconds);
  areas[AREA.hedges] = hedgeScore(hedges.length, words);
  if (metrics && metrics.seconds >= 4) areas[AREA.pace] = paceScore(metrics.wpm, kind === "answer" ? metrics.pausesPerMin : null);
  // Pause drills: half of pace is pausing where the marks are.
  if (input.marks && input.marks.total) {
    const placed = (100 * input.marks.hits) / input.marks.total;
    areas[AREA.pace] = clamp(areas[AREA.pace] === undefined ? placed : 0.5 * areas[AREA.pace] + 0.5 * placed);
  }
  const ending = endingScore(input.endings);
  if (ending !== null) areas[AREA.endings] = ending;
  if (metrics && kind !== "reframe") {
    const v = varietyScore(metrics.pitchRange, metrics.prosody);
    if (v !== null) areas[AREA.variety] = v;
  }
  if (kind === "answer" && input.judge) {
    areas[AREA.point] = POINT_SCORE[input.judge.point];
    areas[AREA.concise] = conciseScore(input.judge.concise, seconds, input.limit ?? 60);
  }

  // The item's score: every measured area, with the area it practises counting double.
  let sum = 0;
  let weight = 0;
  for (const [id, s] of Object.entries(areas)) {
    const w = id === input.focus ? 2 : 1;
    sum += s * w;
    weight += w;
  }
  let score = Math.round(sum / weight);

  // A reframe has to keep the meaning: saying something unrelated isn't a strong version.
  // Compared with both: cutting a long preamble is the point, so matching the strong version counts.
  const kept =
    kind === "reframe" && input.weak
      ? Math.max(keptMeaning(input.weak, input.transcript), input.model ? keptMeaning(input.model, input.transcript) : 0)
      : 1;
  if (kept < 0.4) score = Math.min(score, 50);

  return { score, areas, fillers, hedges, message: messageFor(input, areas, fillers, hedges, kept) };
}

/** The single most useful thing to say about this attempt. */
function messageFor(input: SpeakingInput, areas: Record<string, number>, fillers: string[], hedges: string[], kept: number): string {
  if (kept < 0.4) return "Keep the same message — just say it without the softeners.";
  const problems: { area: string; text: string }[] = [];
  const marks = input.marks;
  // Missed marks lower the pace score, so they count as a pace problem.
  if (marks && marks.total && marks.hits < marks.total)
    problems.push({ area: AREA.pace, text: `You paused at ${marks.hits} of ${marks.total} marks. Stop completely at each ⏸ — silence, not “um”.` });
  if (input.judge && input.judge.point !== "yes")
    problems.push({ area: AREA.point, text: "Lead with your answer: make the first sentence the bottom line." });
  if (fillers.length) problems.push({ area: AREA.fillers, text: `${plural(fillers.length, "filler")}: ${tally(fillers)}. Pause silently instead.` });
  if (hedges.length) problems.push({ area: AREA.hedges, text: `${plural(hedges.length, "softener")}: ${tally(hedges)}. Say it as a fact.` });
  if (input.endings.rises) problems.push({ area: AREA.endings, text: `Your voice went up at the end ${plural(input.endings.rises, "time")}. Let statements fall.` });
  if (input.judge && (input.judge.concise === "rambling" || input.judge.concise === "off-topic" || input.judge.concise === "some-padding"))
    problems.push({ area: AREA.concise, text: "Cut the extra words: say it once, then stop." });
  // Pace can also be low from missed pause marks (above): only name the speed when it's off.
  const m = input.metrics;
  if (m && areas[AREA.pace] !== undefined && areas[AREA.pace] < 80 && (m.wpm > PACE.MAX || m.wpm < PACE.MIN))
    problems.push({
      area: AREA.pace,
      text: m.wpm > PACE.MAX ? `${m.wpm} words a minute is rushed. Slow down and pause between ideas.` : `${m.wpm} words a minute is slow. Keep a steadier pace.`,
    });
  if (areas[AREA.variety] !== undefined && areas[AREA.variety] < 65)
    problems.push({ area: AREA.variety, text: "Quite flat. Lift your voice on the one word that matters most." });
  if (!problems.length) return "Clear, confident and to the point.";
  // The area this item practises comes first, then everything else in the order above.
  problems.sort((a, b) => Number(b.area === input.focus) - Number(a.area === input.focus));
  return problems[0].text;
}

/** Plain names for each area (also used in results and reports). */
export const AREA_LABEL: Record<string, string> = {
  [AREA.point]: "Point first",
  [AREA.concise]: "Concise",
  [AREA.hedges]: "Confident words",
  [AREA.fillers]: "Filler words",
  [AREA.pace]: "Pace & pauses",
  [AREA.endings]: "Strong endings",
  [AREA.variety]: "Vocal variety",
};
