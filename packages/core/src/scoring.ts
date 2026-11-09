import type { ContourAnalysis } from "./pitch";
import type { SpeechMetrics } from "./types";

export interface Alternative {
  transcript: string;
  /** 0..1, or 0 when the engine doesn't report confidence. */
  confidence: number;
}

export type WordStatus = "ok" | "missed" | "wrong";

export interface WordMark {
  word: string;
  status: WordStatus;
  heard?: string;
  /** Sound-level detail, e.g. "/θ/ sounded like /s/" (Azure scoring only). */
  note?: string;
}

export interface SpeechScore {
  score: number;
  heard: string;
  words?: WordMark[];
  /** Short, specific feedback line shown under the score. */
  message: string;
  intonation?: ContourAnalysis & { expected: "rise" | "fall" };
  /** Which engine produced the score. */
  engine?: "azure" | "browser";
  /** Azure's breakdown (0-100). Prosody is rhythm/stress/intonation; null when unavailable. */
  subscores?: { accuracy: number; fluency: number; completeness: number; prosody: number | null };
  /** Sound-level problems as short text, worst first (sent to the AI coach). */
  issues?: string[];
  /** The same problems explained for the learner: what happened and how to fix it. */
  details?: IssueDetail[];
  /** The same problems as structured data, for progress tracking. */
  found?: SoundIssue[];
  /** Score of every sound Azure measured, grouped by sound and place in the word. */
  phonemes?: PhonemeStat[];
  /** Rhythm from vowel lengths (sentences and free speech with 10+ vowels). */
  rhythm?: { score: number; npvi: number; vowels: number };
  /** Free speech only: pace, pauses, clarity, melody range. */
  speech?: SpeechMetrics;
  /** "low": too noisy or unclear to use for planning (still shown to the learner). */
  quality?: "low";
}

/**
 * One sound's average score within an attempt. `pos` is where it sat in its word; "end"
 * is only used for words of three or more sounds, so it means "the ending of a word".
 */
export interface PhonemeStat {
  p: string;
  pos: "start" | "mid" | "end";
  /** Average score, 0-100. */
  s: number;
  /** How many times it occurred. */
  n: number;
}

/** A sound-level problem found by Azure scoring. */
export interface SoundIssue {
  word: string;
  kind: "sound" | "skipped" | "unclear";
  /** IPA of the target sound. */
  expected?: string;
  /** IPA of what was heard instead. */
  heard?: string;
}

export interface IssueDetail {
  word: string;
  /** Plain-language description, e.g. "In “seat”, your long EE sounded like the short I in “sit”." */
  what: string;
  /** One concrete mouth instruction. */
  fix?: string;
  /** IPA for advanced learners, e.g. "/i/ → /ɪ/". */
  ipa?: string;
}

/*
 * Text normalisation. The recogniser picks spellings from its language model, so we
 * compare meaning-equivalent forms: contractions and reductions are expanded, digits
 * become words, and common homophones collapse to one spelling.
 */

const EXPANSIONS: Record<string, string> = {
  "i'm": "i am",
  "you're": "you are",
  "we're": "we are",
  "they're": "they are",
  "he's": "he is",
  "she's": "she is",
  "it's": "it is",
  "that's": "that is",
  "what's": "what is",
  "there's": "there is",
  "let's": "let us",
  "don't": "do not",
  "doesn't": "does not",
  "didn't": "did not",
  "can't": "can not",
  cannot: "can not",
  "won't": "will not",
  "isn't": "is not",
  "aren't": "are not",
  "wasn't": "was not",
  "i'll": "i will",
  "you'll": "you will",
  "we'll": "we will",
  "i've": "i have",
  "you've": "you have",
  "we've": "we have",
  "i'd": "i would",
  "you'd": "you would",
  "couldn't": "could not",
  "shouldn't": "should not",
  "wouldn't": "would not",
  gonna: "going to",
  wanna: "want to",
  gotta: "got to",
  gimme: "give me",
  lemme: "let me",
  kinda: "kind of",
  sorta: "sort of",
  dunno: "do not know",
  "'cause": "because",
  ok: "okay",
};

const ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = ",,twenty,thirty,forty,fifty,sixty,seventy,eighty,ninety".split(",");

/** 0-9999 in words, as people say them ("four hundred", "twenty five"). */
export function numberWords(n: number): string {
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? ` ${ONES[n % 10]}` : "");
  if (n < 1000) return `${ONES[Math.floor(n / 100)]} hundred` + (n % 100 ? ` ${numberWords(n % 100)}` : "");
  return `${numberWords(Math.floor(n / 1000))} thousand` + (n % 1000 ? ` ${numberWords(n % 1000)}` : "");
}

const ORDINAL: Record<string, string> = { one: "first", two: "second", three: "third", five: "fifth", eight: "eighth", nine: "ninth", twelve: "twelfth" };

/** "20th" → "twentieth", "15th" → "fifteenth", "1st" → "first". */
function ordinalWords(n: number): string {
  const words = numberWords(n).split(" ");
  const last = words.pop()!;
  const ord = ORDINAL[last] ?? (last.endsWith("y") ? `${last.slice(0, -1)}ieth` : `${last}th`);
  return [...words, ord].join(" ");
}

/** Speech recognisers write numbers as digits ("20%", "the 15th"); scripts spell them out. */
function spellNumbers(text: string): string {
  return text
    .replace(/(\d+)\s?%/g, "$1 percent")
    .replace(/\b(\d{1,4})(st|nd|rd|th)\b/gi, (_, d: string) => ordinalWords(Number(d)))
    .replace(/\b\d{1,4}\b/g, (d) => numberWords(Number(d)));
}

const HOMOPHONES: string[][] = [
  ["seem", "seam"],
  ["veil", "vale"],
  ["whale", "wail"],
  ["dock", "doc"],
  ["two", "to", "too"],
  ["for", "four"],
  ["one", "won"],
  ["eight", "ate"],
  ["right", "write", "rite"],
  ["there", "their"],
  ["here", "hear"],
  ["see", "sea"],
  ["no", "know"],
  ["by", "buy", "bye"],
  ["i", "eye"],
  ["meet", "meat"],
  ["week", "weak"],
  ["whole", "hole"],
  ["new", "knew"],
  ["night", "knight"],
  ["wait", "weight"],
  ["way", "weigh"],
  ["would", "wood"],
  ["where", "wear"],
  ["which", "witch"],
  ["piece", "peace"],
  ["sun", "son"],
  ["road", "rode", "rowed"],
  ["heard", "herd"],
  ["whether", "weather"],
  ["break", "brake"],
  ["flour", "flower"],
  ["tail", "tale"],
  ["sail", "sale"],
  ["bored", "board"],
  ["led", "lead"],
  ["berry", "bury"],
  ["dear", "deer"],
  ["higher", "hire"],
  ["morning", "mourning"],
  ["sense", "cents"],
  ["thyme", "time"],
  ["wine", "whine"],
];

const CANON = new Map<string, string>();
for (const group of HOMOPHONES) for (const w of group) CANON.set(w, group[0]);

export function normalize(text: string): string[] {
  const cleaned = spellNumbers(text)
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/[-–—/]/g, " ")
    .replace(/[^a-z0-9' ]/g, " ");
  const out: string[] = [];
  for (const raw of cleaned.split(/\s+/)) {
    const token = raw in EXPANSIONS ? raw : raw.replace(/^'+|'+$/g, "");
    if (!token) continue;
    const expanded = EXPANSIONS[token] ?? token;
    for (const part of expanded.split(" ")) {
      // Possessives and leftovers: "Bob's" and "Bobs" should compare equal.
      const bare = part.replace(/'/g, "");
      if (bare) out.push(CANON.get(bare) ?? bare);
    }
  }
  return out;
}

type Op = { type: "match" | "sub" | "del" | "ins"; target?: string; heard?: string };

/** Levenshtein alignment on word tokens, with a backtrace of operations. */
export function alignWords(target: string[], heard: string[]): Op[] {
  const n = target.length;
  const m = heard.length;
  const d: number[][] = Array.from({ length: n + 1 }, (_, i) =>
    Array.from({ length: m + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const cost = target[i - 1] === heard[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
    }
  }
  const ops: Op[] = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && d[i][j] === d[i - 1][j - 1] + (target[i - 1] === heard[j - 1] ? 0 : 1)) {
      ops.push({
        type: target[i - 1] === heard[j - 1] ? "match" : "sub",
        target: target[i - 1],
        heard: heard[j - 1],
      });
      i--;
      j--;
    } else if (i > 0 && d[i][j] === d[i - 1][j] + 1) {
      ops.push({ type: "del", target: target[i - 1] });
      i--;
    } else {
      ops.push({ type: "ins", heard: heard[j - 1] });
      j--;
    }
  }
  return ops.reverse();
}

const clamp = (v: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));

/** Low recogniser confidence trims the score a little — it signals unclear speech. */
function confidenceFactor(confidence: number): number {
  if (!confidence || confidence <= 0) return 1;
  return 0.85 + 0.15 * Math.min(1, confidence);
}

function phraseAccuracy(targetTokens: string[], heard: string) {
  const heardTokens = normalize(heard);
  const ops = alignWords(targetTokens, heardTokens);
  const matches = ops.filter((o) => o.type === "match").length;
  const insertions = ops.filter((o) => o.type === "ins").length;
  const accuracy = targetTokens.length
    ? Math.max(0, (matches - 0.5 * insertions) / targetTokens.length)
    : 0;
  return { ops, accuracy };
}

/**
 * Map the alignment back onto the words as displayed (with punctuation and casing),
 * so feedback can highlight exactly which written words were missed.
 */
function markDisplayWords(text: string, ops: Op[]): WordMark[] {
  const displayWords = text.split(/\s+/).filter(Boolean);
  const targetOps = ops.filter((o) => o.type !== "ins");
  const marks: WordMark[] = [];
  let k = 0;
  for (const dw of displayWords) {
    const tokenCount = normalize(dw).length;
    if (tokenCount === 0) {
      marks.push({ word: dw, status: "ok" });
      continue;
    }
    const slice = targetOps.slice(k, k + tokenCount);
    k += tokenCount;
    const allOk = slice.every((o) => o.type === "match");
    const sub = slice.find((o) => o.type === "sub");
    marks.push({
      word: dw,
      status: allOk ? "ok" : sub ? "wrong" : "missed",
      heard: sub?.heard,
    });
  }
  return marks;
}

export function scorePhrase(text: string, alternatives: Alternative[]): SpeechScore {
  const target = normalize(text);
  const top = alternatives[0];
  if (!top || !top.transcript.trim()) {
    return { score: 0, heard: "", message: "We didn't catch anything. Try again a bit louder." };
  }
  const primary = phraseAccuracy(target, top.transcript);
  let best = { ...primary, alt: 0 };
  alternatives.slice(1).forEach((alt, idx) => {
    const r = phraseAccuracy(target, alt.transcript);
    // A match only in a lower-ranked guess means the speech was ambiguous: partial credit.
    if (r.accuracy * 0.85 > best.accuracy) best = { ...r, accuracy: r.accuracy * 0.85, alt: idx + 1 };
  });

  const score = Math.round(clamp(best.accuracy * 100 * confidenceFactor(top.confidence)));
  const words = markDisplayWords(text, primary.ops);
  const missed = words.filter((w) => w.status !== "ok");

  let message: string;
  if (score >= 90) message = "Clear and natural. Excellent!";
  else if (score >= 75) message = missed.length ? `Watch: ${missed.map((w) => w.word.replace(/[^\w']/g, "")).join(", ")}` : "Good — a little more clarity next time.";
  else if (missed.length) message = `Focus on: ${missed.slice(0, 4).map((w) => w.word.replace(/[^\w']/g, "")).join(", ")}`;
  else message = "Speak a bit more clearly and steadily.";

  return { score, heard: top.transcript, words, message };
}

export function scoreWord(
  word: string,
  contrast: string | undefined,
  alternatives: Alternative[],
): SpeechScore {
  const target = normalize(word).join(" ");
  const pair = contrast ? normalize(contrast).join(" ") : null;
  const top = alternatives[0];
  if (!top || !top.transcript.trim()) {
    return { score: 0, heard: "", message: "We didn't catch anything. Try again a bit louder." };
  }
  const contains = (t: string, w: string) => ` ${normalize(t).join(" ")} `.includes(` ${w} `);

  if (contains(top.transcript, target)) {
    const score = Math.round(100 * confidenceFactor(top.confidence));
    return { score, heard: top.transcript, message: score >= 90 ? "Perfect!" : "Got it — keep it crisp." };
  }
  if (pair && contains(top.transcript, pair)) {
    return {
      score: 10,
      heard: top.transcript,
      message: `That sounded like "${contrast}". Exaggerate the difference.`,
    };
  }
  if (alternatives.slice(1).some((a) => contains(a.transcript, target))) {
    return { score: 65, heard: top.transcript, message: "Close — but it was ambiguous. Make it clearer." };
  }
  return { score: 30, heard: top.transcript, message: `We heard "${top.transcript.trim()}". Try again.` };
}

export function scoreIntonation(
  text: string,
  expected: "rise" | "fall",
  alternatives: Alternative[],
  contour: ContourAnalysis,
): SpeechScore {
  const words = scorePhrase(text, alternatives);
  if (contour.pattern === "unknown") {
    return {
      ...words,
      score: Math.round(words.score * 0.6),
      message: "We couldn't track your pitch — speak a little louder and longer.",
      intonation: { ...contour, expected },
    };
  }
  const melody = contour.pattern === expected ? 100 : contour.pattern === "flat" ? 45 : 10;
  const score = Math.round(words.score * 0.4 + melody * 0.6);
  const arrow = expected === "rise" ? "rise ↗" : "fall ↘";
  const message =
    melody === 100
      ? `Great melody — your voice ${expected === "rise" ? "rose" : "fell"} at the end.`
      : melody === 45
        ? `Too flat. Make your voice ${arrow} on the last word.`
        : `Opposite direction — this one should ${arrow}.`;
  return { ...words, score, message, intonation: { ...contour, expected } };
}

export function scoreLabel(score: number): { label: string; tone: "great" | "good" | "ok" | "bad" } {
  if (score >= 90) return { label: "Excellent", tone: "great" };
  if (score >= 75) return { label: "Good", tone: "good" };
  if (score >= 50) return { label: "Almost", tone: "ok" };
  return { label: "Try again", tone: "bad" };
}
