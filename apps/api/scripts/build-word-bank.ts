/*
 * Builds packages/core/src/word-bank.json: fresh everyday words per sound area, stress words and
 * melody sentences, so check-ups, quick checks and boosters always have material the
 * learner hasn't drilled.
 *
 *   npm run wordbank:build
 *
 * Claude suggests candidates; the CMU Pronouncing Dictionary decides. A word is kept only
 * if the dictionary confirms the target sound (in the stated place), a contrast word only
 * if it's a true minimal pair, a stress word only if the dictionary puts the stress on the
 * stated syllable, and a melody sentence only if its pattern follows the rule.
 * Reads ANTHROPIC_API_KEY from .env.local.
 */
import { writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { LEVELS } from "@accent-quest/core/curriculum";
import { BANK } from "@accent-quest/core/bank";
import { exerciseText } from "@accent-quest/core/catalog";
import { TARGET_BY_ID } from "@accent-quest/core/targets";
import { structured } from "../src/server/claude";
import {
  expectedPattern,
  isMinimalPair,
  positionsOf,
  pronounce,
  stressPattern,
  unknownWords,
  wordsOf,
  type Position,
} from "../src/server/phonetics";

try {
  process.loadEnvFile(".env.local");
} catch {
  // Rely on the shell environment.
}

const SOUND_AREAS: Record<string, string> = {
  "tense-lax": "the vowels /i/ as in 'see', /ɪ/ as in 'sit', /u/ as in 'food' and /ʊ/ as in 'book'. Contrasts swap long and short: sheep/ship, pool/pull.",
  "open-vowels": "the vowels /æ/ as in 'cat', /ʌ/ as in 'cup', /ɑ/ as in 'hot' and /ɛ/ as in 'bed'. Contrasts swap one of these vowels: cat/cut, hot/hat, bad/bed.",
  "american-r": "the American R /ɹ/, including R after a vowel (car, her, work, door). Contrasts swap R and L: right/light, pray/play.",
  "th-sounds": "TH: /θ/ as in 'think' and /ð/ as in 'this'. Contrasts replace TH with S, T, F or D: think/sink, three/tree, thin/fin, they/day.",
  endings: "a pronounced -ed or -s/-es ending: walked, played, wanted, cats, dogs, boxes. The contrast is the same word without the ending: walked/walk, cats/cat.",
  "v-w-b": "/v/ as in 'very', /w/ as in 'west' and /b/ as in 'berry'. Contrasts swap V with W or B: vest/west, very/berry, vote/boat.",
};

// Real but rare words: fine in a dictionary, confusing in a lesson.
const RARE = new Set(["cooed", "wooed", "vicar", "soot", "closs", "bayed", "rove", "sued"]);
const BLOCK = new Set([...RARE, "bitch", "shit", "fuck", "piss", "dick", "cock", "crap", "damn", "hell", "sex", "sexy", "kill", "porn", "nazi", "slut", "whore", "rape", "bastard", "ass", "butt", "fart", "boob", "nude"]);

// Fresh means not already in a lesson or the check-up bank.
const used = new Set(
  [...LEVELS.flatMap((l) => l.pool), ...BANK.map((b) => b.ex)].flatMap((ex) => [
    ...wordsOf(exerciseText(ex)),
    ...(ex.kind === "word" && ex.contrast ? [ex.contrast.toLowerCase()] : []),
    ...(ex.kind === "listen" ? ex.pair.map((w) => w.toLowerCase()) : []),
  ]),
);

const SYSTEM =
  "You write practice material for an American English pronunciation app for adult learners (intermediate level). " +
  "Use common, everyday, neutral words a learner will actually need. No names, brands, slang, offensive or sad/violent words.";

async function soundWords(target: string, describe: string) {
  const out = await structured(
    z.object({ words: z.array(z.object({ word: z.string(), contrast: z.string() })) }),
    {
      system: SYSTEM,
      user:
        `List 70 different common English words that contain ${describe}\n` +
        "Mix words where the sound is at the start, in the middle and at the end. " +
        "For each, give a contrast word that makes a real minimal pair if a common one exists; otherwise give an empty string. " +
        "Single lowercase words only.",
      maxTokens: 6000,
    },
  );
  const t = TARGET_BY_ID[target];
  const seen = new Set<string>();
  const byPos: Record<Position, { w: string; c?: string; pos: Position }[]> = { start: [], mid: [], end: [] };
  for (const { word, contrast } of out.words) {
    const w = word.trim().toLowerCase();
    if (!/^[a-z]+$/.test(w) || seen.has(w) || used.has(w) || BLOCK.has(w) || !pronounce(w)) continue;
    const positions = positionsOf(w, t);
    if (!positions.length) continue;
    seen.add(w);
    const c = contrast.trim().toLowerCase();
    const pair = /^[a-z]+$/.test(c) && !BLOCK.has(c) && isMinimalPair(w, c, t) ? c : undefined;
    const pos = positions[0];
    byPos[pos].push({ w, c: pair, pos });
  }
  // Prefer words with a real contrast, then balance start / middle / end.
  for (const list of Object.values(byPos)) list.sort((a, b) => Number(!!b.c) - Number(!!a.c));
  const kept: { w: string; c?: string; pos: Position }[] = [];
  for (let i = 0; kept.length < 30 && i < 70; i++) {
    for (const pos of ["start", "mid", "end"] as const) if (byPos[pos][i] && kept.length < 30) kept.push(byPos[pos][i]);
  }
  return { kept, candidates: out.words.length };
}

async function stressWords() {
  const out = await structured(
    z.object({ words: z.array(z.object({ word: z.string(), syllables: z.array(z.string()), stressed: z.number() })) }),
    {
      system: SYSTEM,
      user:
        "List 50 common English words of 2 to 4 syllables whose stress learners often get wrong (for example: hotel, photography, comfortable is not allowed because it drops a syllable). " +
        "Split each word's spelling into syllables (the pieces joined must spell the word exactly) and give the 0-based index of the syllable with primary stress in General American.",
      maxTokens: 6000,
    },
  );
  const kept: { w: string; syl: string[]; s: number }[] = [];
  for (const { word, syllables, stressed } of out.words) {
    const w = word.trim().toLowerCase();
    const p = stressPattern(w);
    if (!p || used.has(w) || BLOCK.has(w) || syllables.join("").toLowerCase() !== w) continue;
    if (p.syllables !== syllables.length || p.stressed !== stressed || syllables.length < 2) continue;
    if (kept.some((k) => k.w === w)) continue;
    kept.push({ w, syl: syllables.map((x) => x.toLowerCase()), s: stressed });
  }
  return { kept: kept.slice(0, 24), candidates: out.words.length };
}

async function melodySentences() {
  const out = await structured(
    z.object({ sentences: z.array(z.object({ text: z.string(), pattern: z.enum(["rise", "fall"]) })) }),
    {
      system: SYSTEM,
      user:
        "Write 50 short everyday sentences (4 to 9 words) for melody practice: about a third yes/no questions (voice rises), a third WH-questions (voice falls) and a third statements (voice falls). " +
        "Give the General American end pattern for each. Use only common words, no names, no numbers as digits.",
      maxTokens: 6000,
    },
  );
  const rise: { t: string; p: "rise" | "fall" }[] = [];
  const fall: { t: string; p: "rise" | "fall" }[] = [];
  const seen = new Set<string>();
  for (const { text, pattern } of out.sentences) {
    const t = text.trim();
    const words = wordsOf(t);
    if (words.length < 3 || words.length > 10 || seen.has(t.toLowerCase())) continue;
    if (unknownWords(t).length || words.some((w) => BLOCK.has(w)) || expectedPattern(t) !== pattern) continue;
    seen.add(t.toLowerCase());
    (pattern === "rise" ? rise : fall).push({ t, p: pattern });
  }
  return { kept: [...rise.slice(0, 12), ...fall.slice(0, 12)], candidates: out.sentences.length };
}

async function main() {
  const sounds: Record<string, { w: string; c?: string; pos: Position }[]> = {};
  for (const [target, describe] of Object.entries(SOUND_AREAS)) {
    const { kept, candidates } = await soundWords(target, describe);
    sounds[target] = kept;
    console.log(`${target}: kept ${kept.length} of ${candidates} (${kept.filter((k) => k.c).length} with a minimal pair)`);
  }
  const stress = await stressWords();
  console.log(`word stress: kept ${stress.kept.length} of ${stress.candidates}`);
  const melody = await melodySentences();
  console.log(`melody: kept ${melody.kept.length} of ${melody.candidates}`);
  const file = path.join(process.cwd(), "..", "..", "packages", "core", "src", "word-bank.json");
  writeFileSync(file, JSON.stringify({ version: 1, sounds, stress: stress.kept, melody: melody.kept }, null, 1) + "\n");
  console.log(`Wrote ${file}`);
}

main().catch((err) => {
  console.error("Word bank build failed:", err.message);
  process.exit(1);
});
