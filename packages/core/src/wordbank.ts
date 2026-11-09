import type { Exercise } from "./types";
import data from "./word-bank.json";

/*
 * Fresh words for each sound area, plus stress words and melody sentences: built by
 * scripts/build-word-bank.ts (Claude suggests, the CMU Pronouncing Dictionary verifies) and
 * never used in lessons, so they show whether a sound carries over to new words.
 *
 * Words with a verified minimal pair also become listening drills (ear training).
 */

export interface WordBankItem {
  ex: Exercise;
  target: string;
  /**
   * "listen": ear training built from minimal pairs. "chain": say a pair back and forth
   * (ship, sheep, ship, sheep) — the fastest way to feel the difference in your mouth.
   */
  use: "word" | "listen" | "chain" | "stress" | "melody";
}

type SoundEntry = { w: string; c?: string; pos: string };
type StressEntry = { w: string; syl: string[]; s: number };
type MelodyEntry = { t: string; p: "rise" | "fall" };

const bank = data as { sounds: Record<string, SoundEntry[]>; stress: StressEntry[]; melody: MelodyEntry[] };
const slug = (s: string) => s.toLowerCase().replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "");

export const WORD_BANK: WordBankItem[] = [
  ...Object.entries(bank.sounds).flatMap(([target, words]) =>
    words.flatMap((e): WordBankItem[] => [
      { target, use: "word", ex: { id: `wb-${target}-${e.w}`, kind: "word", word: e.w, contrast: e.c } },
      ...(e.c
        ? [
            { target, use: "listen" as const, ex: { id: `wb-${target}-hear-${e.w}`, kind: "listen" as const, pair: [e.w, e.c] as [string, string] } },
            {
              target,
              use: "chain" as const,
              ex: {
                id: `wb-${target}-chain-${e.w}`,
                kind: "phrase" as const,
                text: `${e.w}, ${e.c}, ${e.w}, ${e.c}.`,
                hint: "Back and forth — make each one clearly different",
              },
            },
          ]
        : []),
    ]),
  ),
  ...bank.stress.map(
    (e): WordBankItem => ({
      target: "word-stress",
      use: "stress",
      ex: { id: `wb-word-stress-${e.w}`, kind: "stress", word: e.w, syllables: e.syl, stressed: e.s },
    }),
  ),
  ...bank.melody.map(
    (e): WordBankItem => ({
      target: "intonation",
      use: "melody",
      ex: { id: `wb-intonation-${slug(e.t)}`, kind: "intonation", text: e.t, pattern: e.p },
    }),
  ),
];

export const WORD_BANK_BY_ID: Record<string, WordBankItem> = Object.fromEntries(WORD_BANK.map((w) => [w.ex.id, w]));

export const wordBankFor = (target: string, use?: WordBankItem["use"]) =>
  WORD_BANK.filter((w) => w.target === target && (!use || w.use === use)).map((w) => w.ex);
