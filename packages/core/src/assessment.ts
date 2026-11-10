import type { ContourAnalysis, PitchPoint } from "./pitch";
import type { SpeechMetrics } from "./types";
import { normalize, type IssueDetail, type PhonemeStat, type SoundIssue, type SpeechScore, type WordMark } from "./scoring";
import { fixFor, soundInfo, soundName, SOUNDS } from "./phonemes";

/*
 * Azure pronunciation assessment → Accent Quest scores and feedback.
 *
 * Azure scores every phoneme against the reference text and, with NBest phonemes, tells us
 * what the learner most likely said instead ("expected /θ/, heard /s/"). That's what turns
 * a score into advice. Parsing is defensive: missing fields just mean less detail.
 */

export interface PhonemeResult {
  phoneme: string;
  score: number;
  /** Most likely phoneme actually spoken, when it differs from the expected one. */
  heard?: string;
  /** Seconds (null when Azure didn't time it). */
  duration?: number | null;
}

export interface WordResult {
  word: string;
  score: number;
  errorType: string;
  phonemes: PhonemeResult[];
  monotone: boolean;
  /** Start and length in seconds, from the start of the recording. */
  offset?: number | null;
  duration?: number | null;
}

export interface Assessment {
  text: string;
  accuracy: number;
  fluency: number;
  completeness: number;
  prosody: number | null;
  pron: number;
  words: WordResult[];
  /** Signal-to-noise ratio in dB (low = noisy room or bad mic). */
  snr?: number | null;
  /** Recognition confidence 0-1. */
  confidence?: number | null;
}

export interface Issue extends SoundIssue {
  /** Where the sound sits in the word, for "the T at the end of “seat”". */
  position?: "start" | "middle" | "end";
}

type Json = Record<string, unknown>;
const num = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const obj = (v: unknown): Json => (v && typeof v === "object" ? (v as Json) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** Parse Azure's detailed JSON result (SpeechServiceResponse_JsonResult). */
export function parseAzureResult(raw: string | Json): Assessment | null {
  let root: Json;
  try {
    root = typeof raw === "string" ? (JSON.parse(raw) as Json) : raw;
  } catch {
    return null;
  }
  const best = obj(arr(root.NBest)[0]);
  const pa = obj(best.PronunciationAssessment);
  if (!Object.keys(pa).length) return null;

  const secs = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v / 1e7 : null); // 100 ns ticks
  const words: WordResult[] = arr(best.Words).map((w) => {
    const word = obj(w);
    const wpa = obj(word.PronunciationAssessment);
    const intonation = obj(obj(obj(wpa.Feedback).Prosody).Intonation);
    return {
      word: String(word.Word ?? ""),
      score: num(wpa.AccuracyScore),
      errorType: String(wpa.ErrorType ?? "None"),
      monotone: arr(intonation.ErrorTypes).includes("Monotone"),
      offset: secs(word.Offset),
      duration: secs(word.Duration),
      phonemes: arr(word.Phonemes).map((p) => {
        const ph = obj(p);
        const ppa = obj(ph.PronunciationAssessment);
        const expected = String(ph.Phoneme ?? "");
        const top = obj(arr(ppa.NBestPhonemes)[0]);
        const topPhoneme = typeof top.Phoneme === "string" ? top.Phoneme : undefined;
        const score = num(ppa.AccuracyScore);
        return {
          phoneme: expected,
          score,
          heard: topPhoneme && topPhoneme !== expected && score < 60 ? topPhoneme : undefined,
          duration: secs(ph.Duration),
        };
      }),
    };
  });

  return {
    text: String(best.Display ?? root.DisplayText ?? best.Lexical ?? ""),
    accuracy: num(pa.AccuracyScore),
    fluency: num(pa.FluencyScore),
    completeness: num(pa.CompletenessScore, 100),
    prosody: typeof pa.ProsodyScore === "number" ? pa.ProsodyScore : null,
    pron: num(pa.PronScore, num(pa.AccuracyScore)),
    words,
    snr: typeof root.SNR === "number" ? root.SNR : null,
    confidence: typeof best.Confidence === "number" ? best.Confidence : null,
  };
}

/** One assessment for a long answer that Azure returned in several segments. */
export function mergeAssessments(parts: Assessment[]): Assessment | null {
  const list = parts.filter((p) => p.words.length);
  if (!list.length) return null;
  const n = list.reduce((a, p) => a + p.words.length, 0);
  const avg = (f: (p: Assessment) => number) => list.reduce((a, p) => a + f(p) * p.words.length, 0) / n;
  const prosodies = list.filter((p) => p.prosody !== null);
  const snrs = list.map((p) => p.snr).filter((v): v is number => typeof v === "number");
  const confs = list.map((p) => p.confidence).filter((v): v is number => typeof v === "number");
  return {
    text: list.map((p) => p.text).join(" "),
    accuracy: avg((p) => p.accuracy),
    fluency: avg((p) => p.fluency),
    completeness: avg((p) => p.completeness),
    prosody: prosodies.length
      ? prosodies.reduce((a, p) => a + p.prosody! * p.words.length, 0) / prosodies.reduce((a, p) => a + p.words.length, 0)
      : null,
    pron: avg((p) => p.pron),
    words: list.flatMap((p) => p.words),
    snr: snrs.length ? Math.min(...snrs) : null,
    confidence: confs.length ? confs.reduce((a, b) => a + b, 0) / confs.length : null,
  };
}

/* ---------------- quality, rhythm and free-speech measures ---------------- */

/** Too noisy or too unclear to trust: still shown to the learner, but not used to plan. */
export const QUALITY = { MIN_SNR: 10, MIN_CONFIDENCE: 0.35 } as const;

export function isLowQuality(a: Assessment): boolean {
  return (typeof a.snr === "number" && a.snr < QUALITY.MIN_SNR) ||
    (typeof a.confidence === "number" && a.confidence < QUALITY.MIN_CONFIDENCE);
}

/** Pause between words that breaks a rhythm run or counts as a hesitation. */
const PAUSE_S = 0.4;

/**
 * Rhythm from vowel lengths (normalised Pairwise Variability Index). English alternates
 * long stressed vowels with short reduced ones (nPVI ≈ 55-70); syllable-timed speech gives
 * every vowel the same length (≈ 30-45). Needs 10+ timed vowels.
 */
export function rhythmOf(a: Assessment): { score: number; npvi: number; vowels: number } | null {
  let sum = 0;
  let pairs = 0;
  let vowels = 0;
  let prev: number | null = null;
  let lastEnd: number | null = null;
  for (const w of a.words) {
    if (w.errorType === "Insertion" || w.errorType === "Omission") continue;
    if (lastEnd !== null && typeof w.offset === "number" && w.offset - lastEnd > PAUSE_S) prev = null; // new run
    for (const p of w.phonemes) {
      if (!SOUNDS[p.phoneme]?.vowel || !p.duration) continue;
      vowels++;
      if (prev !== null) {
        sum += Math.abs(prev - p.duration) / ((prev + p.duration) / 2);
        pairs++;
      }
      prev = p.duration;
    }
    if (typeof w.offset === "number" && typeof w.duration === "number") lastEnd = w.offset + w.duration;
  }
  if (vowels < 10 || pairs < 8) return null;
  const npvi = (100 * sum) / pairs;
  const score = Math.round(Math.max(20, Math.min(100, 40 + (npvi - 35) * 3)));
  return { score, npvi: Math.round(npvi), vowels };
}

/** Pitch range in semitones between the 10th and 90th percentile of voiced frames. */
export function pitchRange(pitch: PitchPoint[]): number | null {
  const f = pitch.map((p) => p.f).filter((x) => x > 50 && x < 500).sort((x, y) => x - y);
  if (f.length < 20) return null;
  const q = (k: number) => f[Math.min(f.length - 1, Math.floor(k * f.length))];
  return Math.round(12 * Math.log2(q(0.9) / q(0.1)) * 10) / 10;
}

export function speechMetrics(a: Assessment, pitch: PitchPoint[]): SpeechMetrics | null {
  const timed = a.words.filter((w) => w.errorType !== "Insertion" && typeof w.offset === "number" && typeof w.duration === "number");
  if (timed.length < 5) return null;
  const start = timed[0].offset!;
  const end = timed[timed.length - 1].offset! + timed[timed.length - 1].duration!;
  const seconds = Math.max(1, end - start);
  let pauses = 0;
  for (let i = 1; i < timed.length; i++) {
    if (timed[i].offset! - (timed[i - 1].offset! + timed[i - 1].duration!) > PAUSE_S) pauses++;
  }
  return {
    wpm: Math.round((timed.length / seconds) * 60),
    pausesPerMin: Math.round((pauses / seconds) * 60 * 10) / 10,
    clarity: Math.round((timed.filter((w) => w.score >= 60).length / timed.length) * 100),
    fluency: Math.round(a.fluency),
    prosody: a.prosody === null ? null : Math.round(a.prosody),
    rhythm: rhythmOf(a)?.score ?? null,
    pitchRange: pitchRange(pitch),
    seconds: Math.round(seconds),
  };
}

/**
 * Every measured sound, averaged per sound and position. Skipped and inserted words are
 * left out: they say nothing about how a sound is made.
 */
export function phonemeStats(a: Assessment): PhonemeStat[] {
  const acc = new Map<string, { p: string; pos: PhonemeStat["pos"]; sum: number; n: number }>();
  for (const w of a.words) {
    if (w.errorType === "Insertion" || w.errorType === "Omission") continue;
    const last = w.phonemes.length - 1;
    w.phonemes.forEach((ph, i) => {
      if (!ph.phoneme) return;
      const pos: PhonemeStat["pos"] = i === 0 ? "start" : i === last && w.phonemes.length >= 3 ? "end" : "mid";
      const key = `${ph.phoneme}|${pos}`;
      const e = acc.get(key) ?? { p: ph.phoneme, pos, sum: 0, n: 0 };
      e.sum += ph.score;
      e.n += 1;
      acc.set(key, e);
    });
  }
  return [...acc.values()].slice(0, 80).map((e) => ({ p: e.p, pos: e.pos, s: Math.round(e.sum / e.n), n: e.n }));
}

/** The concrete problems worth telling the learner about, worst first. */
export function findIssues(a: Assessment): Issue[] {
  const issues: (Issue & { weight: number })[] = [];
  for (const w of a.words) {
    if (w.errorType === "Insertion") continue;
    if (w.errorType === "Omission") {
      // Ranked below clear sound substitutions: this is an accent course first.
      issues.push({ word: w.word, kind: "skipped", weight: 75 });
      continue;
    }
    const last = w.phonemes.length - 1;
    const bad = w.phonemes
      .map((p, idx) => ({ ...p, position: idx === 0 ? "start" : idx === last ? "end" : "middle" }) as const)
      .filter((p) => p.score < 60)
      .sort((x, y) => x.score - y.score);
    for (const p of bad.slice(0, 2)) {
      issues.push({
        word: w.word,
        kind: "sound",
        expected: p.phoneme,
        heard: p.heard,
        position: p.position,
        weight: 100 - p.score,
      });
    }
    if (!bad.length && w.score < 60) issues.push({ word: w.word, kind: "unclear", weight: 100 - w.score });
  }
  return issues
    .sort((x, y) => y.weight - x.weight)
    .map((i) => ({ word: i.word, kind: i.kind, expected: i.expected, heard: i.heard, position: i.position }));
}

/** One plain-language sentence a learner can understand without knowing IPA. */
export function plainIssue(i: Issue): string {
  if (i.kind === "skipped") return `You skipped “${i.word}”. Say every word.`;
  if (i.kind === "unclear") return `“${i.word}” wasn't clear. Say it slowly and clearly.`;
  const exp = soundName(i.expected!);
  if (i.heard) {
    const heard = soundInfo(i.heard);
    return heard
      ? `In “${i.word}”, your ${exp} sounded like the ${heard.name} in “${heard.example}”.`
      : `In “${i.word}”, your ${exp} came out as a different sound.`;
  }
  const where =
    soundInfo(i.expected!)?.vowel || i.position === "middle" || !i.position
      ? `the ${exp} sound in “${i.word}”`
      : `the ${exp} at the ${i.position} of “${i.word}”`;
  return `Make ${where} clearer.`;
}

/** What happened, how to fix it, and the IPA for anyone who wants it. */
export function explainIssue(i: Issue): IssueDetail {
  if (i.kind === "skipped") return { word: i.word, what: plainIssue(i), fix: "Read the whole sentence once before you speak, then say it in one breath." };
  if (i.kind === "unclear") return { word: i.word, what: plainIssue(i), fix: "Listen to the model again, then say the word slowly before saying the sentence." };
  return {
    word: i.word,
    what: plainIssue(i),
    fix: fixFor(i.expected!, i.heard),
    ipa: i.heard ? `/${i.expected}/ → /${i.heard}/` : `/${i.expected}/`,
  };
}

/** Compact form for the AI coach: plain names plus IPA so it can be precise. */
export function describeIssue(i: Issue): string {
  if (i.kind === "skipped") return `“${i.word}” was skipped`;
  if (i.kind === "unclear") return `“${i.word}” was unclear`;
  const exp = `${soundName(i.expected!)} (/${i.expected}/)`;
  return i.heard
    ? `“${i.word}”: ${exp} sounded like ${soundName(i.heard)} (/${i.heard}/)`
    : `“${i.word}”: ${exp} unclear${i.position && i.position !== "middle" ? ` at the ${i.position}` : ""}`;
}

/** Map Azure's per-word results onto the words exactly as displayed (with punctuation). */
function markWords(text: string, a: Assessment): WordMark[] {
  const spoken = a.words.filter((w) => w.errorType !== "Insertion");
  let j = 0;
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((display) => {
      const want = normalize(display).join("");
      if (!want) return { word: display, status: "ok" as const };
      // Find this word in Azure's list (usually the next one); fall back to position.
      let k = spoken.findIndex((w, idx) => idx >= j && normalize(w.word).join("") === want);
      if (k === -1) k = Math.min(j, spoken.length - 1);
      const w = spoken[k];
      j = k + 1;
      if (!w) return { word: display, status: "ok" as const };
      const worst = [...w.phonemes].sort((x, y) => x.score - y.score)[0];
      const note =
        w.errorType === "Omission"
          ? "Skipped"
          : worst && worst.score < 60
            ? worst.heard
              ? `${soundName(worst.phoneme)} sounded like ${soundName(worst.heard)}`
              : `Make the ${soundName(worst.phoneme)} clearer`
            : undefined;
      const status: WordMark["status"] =
        w.errorType === "Omission" ? "missed" : w.errorType === "Mispronunciation" || w.score < 60 ? "wrong" : "ok";
      return { word: display, status, note };
    });
}

function messageFor(score: number, issues: Issue[]): string {
  if (score >= 90 && !issues.length) return "Clear and natural. Excellent!";
  const top = issues[0];
  if (!top) return score >= 75 ? "Good — keep it smooth and steady." : "Speak a bit more clearly and steadily.";
  return plainIssue(top);
}

const subscoresOf = (a: Assessment) => ({
  accuracy: Math.round(a.accuracy),
  fluency: Math.round(a.fluency),
  completeness: Math.round(a.completeness),
  prosody: a.prosody === null ? null : Math.round(a.prosody),
});

/** Issues saved with a result: the worst first, as many as a saved result may carry (ItemResultSchema). */
export const MAX_FOUND = 12;
const foundOf = (issues: Issue[]) => issues.slice(0, MAX_FOUND).map(({ word, kind, expected, heard }) => ({ word, kind, expected, heard }));

/** Highest score a single word can get when one of its sounds was replaced by another. */
export const SUBSTITUTION_CAP = 55;

export function assessWord(word: string, contrast: string | undefined, a: Assessment): SpeechScore {
  const issues = findIssues(a);
  let score = Math.round(a.accuracy);
  // In a single-word drill the target sound is the whole point: if Azure heard it as a
  // different sound, the learner said a different word, however clear the rest was.
  if (issues.some((i) => i.kind === "sound" && i.heard)) score = Math.min(score, SUBSTITUTION_CAP);
  let message = messageFor(score, issues);
  // Recognised as the minimal-pair word itself: the contrast clearly didn't land.
  if (contrast && ` ${normalize(a.text).join(" ")} `.includes(` ${normalize(contrast).join(" ")} `)) {
    score = Math.min(score, 35);
    message = `That sounded like “${contrast}”. Exaggerate the difference.`;
  }
  return {
    score,
    heard: a.text,
    message,
    engine: "azure",
    // No breakdown for a single word: fluency, completeness and rhythm/melody aren't
    // meaningful on one word (Azure reports fluency 0 when the word is mispronounced).
    issues: issues.slice(0, 3).map(describeIssue),
    details: issues.slice(0, 3).map(explainIssue),
    found: foundOf(issues),
    phonemes: phonemeStats(a),
    quality: isLowQuality(a) ? "low" : undefined,
  };
}

export function assessPhrase(text: string, a: Assessment): SpeechScore {
  const issues = findIssues(a);
  const score = Math.round(a.pron);
  return {
    score,
    heard: a.text,
    words: markWords(text, a),
    message: messageFor(score, issues),
    engine: "azure",
    subscores: subscoresOf(a),
    issues: issues.slice(0, 3).map(describeIssue),
    details: issues.slice(0, 3).map(explainIssue),
    found: foundOf(issues),
    phonemes: phonemeStats(a),
    rhythm: rhythmOf(a) ?? undefined,
    quality: isLowQuality(a) ? "low" : undefined,
  };
}

/**
 * Free speech (no script): the score is Azure's overall pronunciation score, and we add
 * how they speak — pace, pauses, clarity, rhythm and pitch range.
 */
export function assessTalk(a: Assessment, pitch: PitchPoint[]): SpeechScore {
  const issues = findIssues(a);
  const metrics = speechMetrics(a, pitch);
  const score = Math.round(a.pron);
  const tooShort = !metrics || metrics.seconds < 8;
  return {
    score,
    heard: a.text,
    message: tooShort
      ? "Thanks! Try to keep talking a little longer next time — 20 seconds or more."
      : score >= 85
        ? "Clear and natural. Great answer!"
        : issues[0]
          ? plainIssue(issues[0])
          : "Good. Keep your speech smooth and steady.",
    engine: "azure",
    subscores: subscoresOf(a),
    issues: issues.slice(0, 3).map(describeIssue),
    details: issues.slice(0, 3).map(explainIssue),
    found: foundOf(issues),
    phonemes: phonemeStats(a),
    rhythm: rhythmOf(a) ?? undefined,
    speech: metrics ?? undefined,
    quality: isLowQuality(a) || tooShort ? "low" : undefined,
  };
}

export function assessIntonation(
  text: string,
  expected: "rise" | "fall",
  a: Assessment,
  contour: ContourAnalysis,
): SpeechScore {
  const base = assessPhrase(text, a);
  const monotone = a.words.some((w) => w.monotone);
  const pattern = contour.pattern === "unknown" && monotone ? "flat" : contour.pattern;
  if (pattern === "unknown") {
    return {
      ...base,
      score: Math.round(base.score * 0.6),
      message: "We couldn't track your pitch — speak a little louder and longer.",
      intonation: { ...contour, expected },
    };
  }
  const melody = pattern === expected ? 100 : pattern === "flat" ? 45 : 10;
  const arrow = expected === "rise" ? "rise ↗" : "fall ↘";
  return {
    ...base,
    score: Math.round(base.score * 0.4 + melody * 0.6),
    message:
      melody === 100
        ? `Great melody — your voice ${expected === "rise" ? "rose" : "fell"} at the end.`
        : melody === 45
          ? `Too flat. Make your voice ${arrow} on the last word.`
          : `Opposite direction — this one should ${arrow}.`,
    intonation: { ...contour, pattern, expected },
  };
}
