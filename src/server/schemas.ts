import { z } from "zod";
import { ENGLISH_GOALS, FIELDS, NATIVE_LANGUAGES } from "@/lib/bank";
import { CONFIDENT_AREA_IDS, ROLES } from "@/lib/confident";

/** Request bodies for the progress API. Sizes are capped well above real use. */

const score = z.number().min(0).max(100);
const subscore = score.nullable();

export const ItemResultSchema = z.object({
  exerciseId: z.string().min(1).max(80),
  score,
  notes: z.array(z.string().max(200)).max(8).optional(),
  tries: z.number().int().min(0).max(10).optional(),
  engine: z.enum(["azure", "browser", "none"]).optional(),
  subscores: z
    .object({ accuracy: subscore, fluency: subscore, completeness: subscore, prosody: subscore })
    .optional(),
  issues: z
    .array(
      z.object({
        word: z.string().max(80),
        kind: z.enum(["sound", "skipped", "unclear"]),
        expected: z.string().max(8).optional(),
        heard: z.string().max(8).optional(),
      }),
    )
    .max(12)
    .optional(),
  phonemes: z
    .array(
      z.object({
        p: z.string().min(1).max(6),
        pos: z.enum(["start", "mid", "end"]),
        s: score,
        n: z.number().int().min(1).max(100),
      }),
    )
    .max(80)
    .optional(),
  rhythm: z.object({ score, npvi: z.number().min(0).max(300), vowels: z.number().int().min(0).max(2000) }).optional(),
  speech: z
    .object({
      wpm: z.number().min(0).max(600),
      pausesPerMin: z.number().min(0).max(200),
      clarity: score,
      fluency: score,
      prosody: score.nullable(),
      rhythm: score.nullable(),
      pitchRange: z.number().min(0).max(60).nullable(),
      seconds: z.number().min(0).max(600),
    })
    .optional(),
  quality: z.literal("low").optional(),
  check: z.boolean().optional(),
  areas: z
    .record(z.string().refine((id) => CONFIDENT_AREA_IDS.has(id)), score)
    .refine((r) => Object.keys(r).length <= 7)
    .optional(),
});

export const RecordSessionSchema = z.object({
  mode: z.enum(["practice", "exam", "review", "checkup", "booster", "story", "roleplay"]),
  levelId: z.string().max(40).nullable(),
  results: z.array(ItemResultSchema).min(1).max(40),
  kind: z.enum(["quick", "full", "weekly", "speaking"]).optional(),
  target: z.string().max(60).optional(),
});

/** Room for a full check-up (up to 40 results) with per-sound scores. */
export const RECORD_SESSION_MAX_BYTES = 300_000;

const dailyGoal = z.number().int().min(10).max(1000);
const oneOf = (ids: readonly { id: string }[]) =>
  z
    .string()
    .refine((v) => ids.some((x) => x.id === v))
    .nullable()
    .optional();

const track = z.enum(["accent", "confident"]);

const learner = {
  nativeLanguage: oneOf(NATIVE_LANGUAGES),
  englishGoal: oneOf(ENGLISH_GOALS),
  field: oneOf(FIELDS),
  role: oneOf(ROLES),
  /** Courses: at least one, no repeats; the main one must be among them. */
  tracks: z
    .array(track)
    .min(1)
    .max(2)
    .refine((t) => new Set(t).size === t.length)
    .optional(),
  mainTrack: track.optional(),
};

const mainInTracks = (v: { tracks?: string[]; mainTrack?: string }) => !v.tracks || !v.mainTrack || v.tracks.includes(v.mainTrack);

export const OnboardingSchema = z
  .object({
    name: z.string().max(40),
    dailyGoal,
    ...learner,
  })
  .refine(mainInTracks);

export const ProfilePatchSchema = z
  .object({
    name: z.string().max(40).optional(),
    dailyGoal: dailyGoal.optional(),
    ...learner,
    orgSharing: z.enum(["shared", "private"]).optional(),
  })
  .refine(mainInTracks);
