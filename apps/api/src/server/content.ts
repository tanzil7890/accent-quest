import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { FIELDS } from "@accent-quest/core/bank";
import { TARGET_BY_ID } from "@accent-quest/core/targets";
import { CONTENT_MODEL, structured } from "./claude";
import { getDb, schema } from "./db";
import { expectedPattern, targetHits, unknownWords, wordsOf } from "./phonetics";

/*
 * Practice sentences in the learner's own world (a nurse practises TH in hospital
 * sentences, an engineer in meeting sentences). Shared by everyone in the same field, so
 * each sentence is written once. Claude writes them; the CMU Pronouncing Dictionary has to
 * confirm every word is real and the sentence really contains the target sounds.
 */

export const SOUND_DESCRIPTIONS: Record<string, string> = {
  "tense-lax": "long and short vowels: /i/ as in 'see', /ɪ/ as in 'sit', /u/ as in 'food', /ʊ/ as in 'book'",
  "open-vowels": "the vowels /æ/ as in 'cat', /ʌ/ as in 'cup', /ɑ/ as in 'hot' and /ɛ/ as in 'bed'",
  "american-r": "the American R, including R after a vowel (car, her, work)",
  "th-sounds": "TH: /θ/ as in 'think' and /ð/ as in 'this'",
  endings: "pronounced -ed and -s endings (walked, played, needed, cats, dogs, boxes)",
  "v-w-b": "V as in 'very', W as in 'west' and B as in 'berry'",
};

/** Sentences per field and area: generate more when fewer than this are new to the learner. */
const MIN_UNSEEN = 4;
const MAX_PER_POOL = 60;
const BATCH = 10;
const lastRun = new Map<string, number>();

const fieldLabel = (field: string) =>
  field === "general" ? "people in everyday life" : (FIELDS.find((f) => f.id === field)?.label ?? "people in everyday life");

/** Keep only sentences the dictionary agrees with. */
export function verifySentence(target: string, text: string, pattern?: "rise" | "fall"): boolean {
  const t = TARGET_BY_ID[target];
  const words = wordsOf(text);
  if (!t || words.length < 4 || words.length > 14 || text.length > 120 || /\d/.test(text)) return false;
  if (unknownWords(text).length) return false;
  if (target === "intonation") return !!pattern && expectedPattern(text) === pattern;
  return targetHits(text, t) >= (target === "endings" ? 2 : 3);
}

/** The request for a pool of practice sentences (shared by live top-ups and the batch builder). */
export function poolPrompt(field: string, target: string, count = BATCH): { system: string; user: string } {
  const who = fieldLabel(field);
  const system = "You write natural spoken English practice sentences for an American accent app. Common words only.";
  if (target === "intonation") {
    return {
      system,
      user:
        `Write ${count} short things ${who} might say at work or in daily life (5 to 10 words): a mix of yes/no questions (voice rises), ` +
        "WH-questions and statements (voice falls). Give the General American end pattern for each. No names, brands, abbreviations or digits.",
    };
  }
  return {
    system,
    user:
      `Write ${count} short, natural sentences (6 to 12 words) that ${who} might really say. ` +
      `Each sentence must contain at least three words with ${SOUND_DESCRIPTIONS[target]}. ` +
      "No names, brands, abbreviations or digits. One sentence per item.",
  };
}

const PhrasePool = z.object({ sentences: z.array(z.string()) });
const MelodyPool = z.object({ sentences: z.array(z.object({ text: z.string(), pattern: z.enum(["rise", "fall"]) })) });

/** The same shapes as plain JSON Schema, for the Message Batches API. */
export const POOL_JSON_SCHEMA = {
  phrase: {
    type: "object",
    properties: { sentences: { type: "array", items: { type: "string" } } },
    required: ["sentences"],
    additionalProperties: false,
  },
  intonation: {
    type: "object",
    properties: {
      sentences: {
        type: "array",
        items: {
          type: "object",
          properties: { text: { type: "string" }, pattern: { type: "string", enum: ["rise", "fall"] } },
          required: ["text", "pattern"],
          additionalProperties: false,
        },
      },
    },
    required: ["sentences"],
    additionalProperties: false,
  },
} as const;

/** Keep the sentences the dictionary agrees with, as rows for content_items. */
export function poolRows(field: string, target: string, raw: unknown) {
  const parsed = target === "intonation" ? MelodyPool.safeParse(raw) : PhrasePool.safeParse(raw);
  if (!parsed.success) return [];
  const drafts: { text: string; pattern?: "rise" | "fall" }[] =
    target === "intonation"
      ? (parsed.data as z.infer<typeof MelodyPool>).sentences
      : (parsed.data as z.infer<typeof PhrasePool>).sentences.map((text) => ({ text }));
  return drafts
    .map((d) => ({ ...d, text: d.text.trim() }))
    .filter((d) => verifySentence(target, d.text, d.pattern))
    .map((d) => ({
      id: `gx-${randomUUID()}`,
      field,
      targetId: target,
      kind: target === "intonation" ? "intonation" : "phrase",
      text: d.text,
      pattern: d.pattern ?? null,
      model: CONTENT_MODEL,
    }));
}

/** One pool's sentences from a live call (unverified: pass them through poolRows). */
export async function generatePool(field: string, target: string, count = BATCH): Promise<unknown> {
  const prompt = poolPrompt(field, target, count);
  return target === "intonation" ? structured(MelodyPool, prompt) : structured(PhrasePool, prompt);
}

const generate = (field: string, target: string) => generatePool(field, target);

/**
 * Make sure each focus area has fresh sentences for this learner's field. Runs after a
 * session is saved (never while the learner waits), at most every 10 minutes per pool.
 */
export async function ensureContent(field: string | null, targets: string[], seen: Record<string, string>): Promise<number> {
  const f = field ?? "general";
  const db = getDb();
  let added = 0;
  for (const target of targets) {
    if (!SOUND_DESCRIPTIONS[target] && target !== "intonation") continue;
    const key = `${f}:${target}`;
    if (Date.now() - (lastRun.get(key) ?? 0) < 10 * 60_000) continue;
    const existing = await db
      .select({ id: schema.contentItems.id })
      .from(schema.contentItems)
      .where(and(eq(schema.contentItems.field, f), eq(schema.contentItems.targetId, target)));
    if (existing.length >= MAX_PER_POOL || existing.filter((e) => !seen[e.id]).length >= MIN_UNSEEN) continue;
    lastRun.set(key, Date.now());
    const rows = poolRows(f, target, await generate(f, target));
    if (!rows.length) continue;
    await db.insert(schema.contentItems).values(rows).onConflictDoNothing({ target: schema.contentItems.text });
    added += rows.length;
  }
  return added;
}

/* ---------------- stories ---------------- */

const STORY_CHAPTERS = 5;
const storyRuns = new Map<string, number>();

/** A chapter is kept if 2+ of its sentences pass and together they practise the sound enough. */
function verifyChapter(target: string, sentences: string[]): string[] {
  const t = TARGET_BY_ID[target];
  const ok = sentences
    .map((x) => x.trim())
    .filter((x) => {
      const words = wordsOf(x);
      return words.length >= 4 && words.length <= 18 && x.length <= 140 && !/\d/.test(x) && !unknownWords(x).length;
    })
    .slice(0, 3);
  const hits = ok.reduce((a, x) => a + targetHits(x, t), 0);
  return ok.length >= 2 && hits >= (target === "endings" ? 2 : 3) ? ok : [];
}

/**
 * A short story in five chapters (one a day), set in the learner's world and packed with
 * one focus sound. Shared by everyone in the same field with the same focus.
 */
export async function ensureStory(field: string | null, target: string, seen: Record<string, string>): Promise<boolean> {
  if (!SOUND_DESCRIPTIONS[target]) return false;
  const f = field ?? "general";
  const db = getDb();
  const lines = await db
    .select({ id: schema.contentItems.id, storyId: schema.contentItems.storyId })
    .from(schema.contentItems)
    .where(and(eq(schema.contentItems.field, f), eq(schema.contentItems.targetId, target), eq(schema.contentItems.kind, "story")));
  // A story they haven't finished is waiting already.
  const byStory = new Map<string, string[]>();
  for (const l of lines) if (l.storyId) (byStory.get(l.storyId) ?? byStory.set(l.storyId, []).get(l.storyId)!).push(l.id);
  if ([...byStory.values()].some((ids) => ids.some((id) => !seen[id]))) return false;
  const key = `story:${f}:${target}`;
  if (Date.now() - (storyRuns.get(key) ?? 0) < 30 * 60_000) return false;
  storyRuns.set(key, Date.now());

  const out = await structured(
    z.object({ title: z.string(), chapters: z.array(z.object({ sentences: z.array(z.string()) })) }),
    {
      system:
        "You write short, warm, everyday stories for adult learners practising American English pronunciation. Plain, common words. " +
        "Refer to people by role (my manager, the nurse, a neighbor) — never by name. No brands, abbreviations or digits.",
      user:
        `Write a story with a short title (at most 5 words) and exactly ${STORY_CHAPTERS} chapters of exactly 3 sentences each (8 to 14 words per sentence). ` +
        `It follows ${fieldLabel(f)} through one week, with a small problem that gets solved by the end, so readers want the next chapter. ` +
        `Use many words with ${SOUND_DESCRIPTIONS[target]} — at least four in every chapter.`,
      maxTokens: 3000,
    },
  );
  const chapters = out.chapters.slice(0, STORY_CHAPTERS).map((c) => verifyChapter(target, c.sentences));
  if (chapters.length < STORY_CHAPTERS || chapters.some((c) => !c.length)) return false;
  const storyId = randomUUID();
  const title = out.title.trim().replace(/["“”]/g, "").slice(0, 60) || "A short story";
  const rows = chapters.flatMap((sentences, ci) =>
    sentences.map((text, li) => ({
      id: `gx-${randomUUID()}`,
      field: f,
      targetId: target,
      kind: "story",
      text,
      pattern: null,
      model: CONTENT_MODEL,
      storyId,
      title,
      chapter: ci + 1,
      line: li + 1,
    })),
  );
  await db.insert(schema.contentItems).values(rows).onConflictDoNothing({ target: schema.contentItems.text });
  return true;
}
