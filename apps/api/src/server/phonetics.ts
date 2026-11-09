import { dictionary } from "cmu-pronouncing-dictionary";
import type { Target } from "@accent-quest/core/targets";

/*
 * The CMU Pronouncing Dictionary (134k words, General American), mapped to the same IPA
 * symbols Azure reports. Used to verify generated practice material before a learner
 * sees it: a sentence written to practise TH must really contain TH sounds, a stress drill
 * must mark the syllable a dictionary says is stressed, and every word must be a real word.
 *
 * Server and scripts only: the dictionary is ~4.7 MB.
 */

const ARPABET: Record<string, string> = {
  AA: "ɑ", AE: "æ", AO: "ɔ", AW: "aʊ", AY: "aɪ", EH: "ɛ", EY: "eɪ", IH: "ɪ", IY: "i", OW: "oʊ", OY: "ɔɪ",
  UH: "ʊ", UW: "u", B: "b", CH: "tʃ", D: "d", DH: "ð", F: "f", G: "g", HH: "h", JH: "dʒ", K: "k", L: "l",
  M: "m", N: "n", NG: "ŋ", P: "p", R: "ɹ", S: "s", SH: "ʃ", T: "t", TH: "θ", V: "v", W: "w", Y: "j", Z: "z", ZH: "ʒ",
};

export interface Phone {
  ipa: string;
  vowel: boolean;
  /** 1 primary, 2 secondary, 0 unstressed; null for consonants. */
  stress: number | null;
}

function toPhone(arpa: string): Phone {
  const m = /^([A-Z]+)([012])?$/.exec(arpa);
  const base = m?.[1] ?? arpa;
  const stress = m?.[2] !== undefined ? Number(m[2]) : null;
  // Unstressed AH is schwa, stressed is the "cup" vowel; same for ER.
  if (base === "AH") return { ipa: stress === 0 ? "ə" : "ʌ", vowel: true, stress };
  if (base === "ER") return { ipa: stress === 0 ? "ɚ" : "ɝ", vowel: true, stress };
  return { ipa: ARPABET[base] ?? base.toLowerCase(), vowel: stress !== null, stress };
}

const dict = dictionary as Record<string, string>;

/** A word's sounds, or null if the dictionary doesn't know it. */
export function pronounce(word: string): Phone[] | null {
  const entry = dict[word.toLowerCase().replace(/[’]/g, "'")];
  return entry ? entry.split(" ").map(toPhone) : null;
}

/** Words in a sentence, as the dictionary spells them. */
export function wordsOf(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[’]/g, "'")
    .split(/[^a-z']+/)
    .map((w) => w.replace(/^'+|'+$/g, ""))
    .filter(Boolean);
}

export const unknownWords = (text: string) => wordsOf(text).filter((w) => !pronounce(w));

/** How many times a sentence contains a target's sounds (endings: last sound of 3+ sound words). */
export function targetHits(text: string, target: Target): number {
  const m = target.measure;
  if (!("phonemes" in m)) return 0;
  let hits = 0;
  for (const w of wordsOf(text)) {
    const phones = pronounce(w);
    if (!phones) continue;
    phones.forEach((p, i) => {
      if (!m.phonemes.includes(p.ipa)) return;
      if (m.endsOnly && !(i === phones.length - 1 && phones.length >= 3)) return;
      hits++;
    });
  }
  return hits;
}

export type Position = "start" | "mid" | "end";

/** Where a target sound sits in a word, or null if it isn't there. */
export function positionsOf(word: string, target: Target): Position[] {
  const m = target.measure;
  const phones = pronounce(word);
  if (!phones || !("phonemes" in m)) return [];
  const out = new Set<Position>();
  phones.forEach((p, i) => {
    if (!m.phonemes.includes(p.ipa)) return;
    const pos: Position = i === 0 ? "start" : i === phones.length - 1 && phones.length >= 3 ? "end" : "mid";
    if (m.endsOnly && pos !== "end") return;
    out.add(pos);
  });
  return [...out];
}

/**
 * A real minimal pair for this area: same sounds except one, and the differing sound in
 * the word belongs to the area (ship/sheep, vest/west). For endings, the contrast is the
 * word without its -s/-ed ending (walked/walk).
 */
export function isMinimalPair(word: string, contrast: string, target: Target): boolean {
  const a = pronounce(word);
  const b = pronounce(contrast);
  const m = target.measure;
  if (!a || !b || !("phonemes" in m) || word.toLowerCase() === contrast.toLowerCase()) return false;
  if (target.id === "endings") {
    if (a.length <= b.length || !b.every((p, i) => p.ipa === a[i].ipa)) return false;
    const suffix = a.slice(b.length).map((p) => p.ipa).join("");
    return ["t", "d", "s", "z", "ɪd", "ɪz", "əd", "əz"].includes(suffix);
  }
  if (a.length !== b.length) return false;
  const diffs = a.map((p, i) => i).filter((i) => a[i].ipa !== b[i].ipa);
  return diffs.length === 1 && (m.phonemes.includes(a[diffs[0]].ipa) || m.phonemes.includes(b[diffs[0]].ipa));
}

/** Syllable count and which one carries primary stress (0-based), from the dictionary. */
export function stressPattern(word: string): { syllables: number; stressed: number } | null {
  const phones = pronounce(word);
  if (!phones) return null;
  const vowels = phones.filter((p) => p.vowel);
  const stressed = vowels.findIndex((p) => p.stress === 1);
  return stressed < 0 ? null : { syllables: vowels.length, stressed };
}

const YES_NO = /^(are|is|am|was|were|do|does|did|can|could|will|would|should|have|has|had|may|might|shall|isn't|aren't|don't|doesn't|didn't|can't|won't|wouldn't|couldn't)\b/i;
const WH = /^(what|where|when|why|who|whom|whose|which|how)\b/i;

/** General American default melody: yes/no questions rise; WH-questions and statements fall. */
export function expectedPattern(text: string): "rise" | "fall" | null {
  const t = text.trim();
  if (t.endsWith("?")) return YES_NO.test(t) ? "rise" : WH.test(t) ? "fall" : null;
  return /[.!]$/.test(t) ? "fall" : null;
}

