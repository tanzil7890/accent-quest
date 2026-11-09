import type { Exercise, GeneratedItem } from "./types";
import { levelForExerciseId } from "./curriculum";
import { BANK_BY_ID, bankTarget, type BankUse } from "./bank";
import { TARGET_BY_ID } from "./targets";
import { WORD_BANK_BY_ID } from "./wordbank";
import { PACK_DRILLS_BY_ID } from "./packs";

/**
 * Any exercise the app can serve: a lesson exercise, a check-up item, a word-bank item,
 * or a practice sentence generated for the learner's field.
 */
export interface Resolved {
  ex: Exercise;
  source: "level" | "bank" | "wordbank" | "generated" | "pack";
  /** The level a lesson exercise belongs to. */
  levelId: string | null;
  /** The sound area it was written for, if that area is tracked. */
  target: string | null;
  use?: BankUse;
}

/** A generated sentence (practice or story line) as an exercise. */
export function generatedExercise(g: GeneratedItem): Exercise {
  return g.kind === "intonation" && g.pattern
    ? { id: g.id, kind: "intonation", text: g.text, pattern: g.pattern }
    : { id: g.id, kind: "phrase", text: g.text };
}

export function resolveExercise(id: string, generated: GeneratedItem[] = []): Resolved | undefined {
  const bank = BANK_BY_ID[id];
  if (bank) return { ex: bank.ex, source: "bank", levelId: null, target: bankTarget(bank), use: bank.use };
  const wb = WORD_BANK_BY_ID[id];
  if (wb) return { ex: wb.ex, source: "wordbank", levelId: null, target: wb.target };
  const pk = PACK_DRILLS_BY_ID[id];
  if (pk) return { ex: pk.ex, source: "pack", levelId: null, target: pk.area };
  if (id.startsWith("gx-")) {
    const g = generated.find((x) => x.id === id);
    return g ? { ex: generatedExercise(g), source: "generated", levelId: null, target: g.target } : undefined;
  }
  const level = levelForExerciseId(id);
  const ex = level?.pool.find((e) => e.id === id);
  if (!level || !ex) return undefined;
  return { ex, source: "level", levelId: level.id, target: TARGET_BY_ID[level.id] ? level.id : null };
}

/** The text a learner sees or says for an exercise. */
export function exerciseText(ex: Exercise): string {
  switch (ex.kind) {
    case "listen":
      return ex.pair.join(" / ");
    case "word":
    case "stress":
      return ex.word;
    case "phrase":
    case "intonation":
      return ex.text;
    case "choice":
      return ex.question;
    case "talk":
      return ex.prompt;
    case "odd":
      return ex.words.join(" / ");
    case "answer":
      return ex.prompt;
    case "deliver":
      return ex.text;
    case "reframe":
      return ex.weak;
  }
}
