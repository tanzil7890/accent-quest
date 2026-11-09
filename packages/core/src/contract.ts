import { z } from "zod";
import { ENGLISH_GOALS, FIELDS, NATIVE_LANGUAGES } from "./bank";
import { CONFIDENT_AREA_IDS, ROLES } from "./confident";
import { ROLEPLAY_TURNS } from "./roleplay";

/*
 * The API contract: every request body the backend accepts, and the shapes it returns.
 * The backend validates with these schemas, the website sends data in these shapes, and
 * the OpenAPI description (GET /v1/openapi.json) is generated from them for other clients
 * such as the iPhone app. Sizes are capped well above real use.
 */

/** The API's version prefix. Breaking changes get a new prefix; old clients keep working. */
export const API_VERSION = "v1";

export type { AppState, SessionRecord } from "./types";
export type { SessionOutcome } from "./progress";
export type { CoachNotes, CoachRequest } from "./coach-types";
export type { TeamSummary } from "./team";
export { CoachRequestSchema } from "./coach-types";

/** Which AI features the server has keys for (never the keys themselves). */
export interface Features {
  /** Natural OpenAI voice for model audio. Falls back to the device's voice. */
  voice: boolean;
  /** Azure pronunciation assessment. Falls back to the browser's speech recognition. */
  scoring: boolean;
  /** Claude: coach notes, interviewer, role-play partner, structure labels. */
  coach: boolean;
}

/** Errors always look like this, with a matching HTTP status. */
export interface ApiError {
  error: string;
}

/* ---------------- progress ---------------- */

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

/* ---------------- AI conversation ---------------- */

/** The check-up's AI interviewer: the conversation so far (text only), for one follow-up question. */
export const InterviewRequestSchema = z.object({
  turns: z
    .array(z.object({ question: z.string().max(300), answer: z.string().max(1200) }))
    .min(1)
    .max(3),
});

/** A role-play's next line: the scenario and the conversation so far (text only). */
export const RoleplayRequestSchema = z.object({
  scenario: z.string().max(40),
  turns: z
    .array(z.object({ ai: z.string().max(400), learner: z.string().max(1200) }))
    .min(1)
    .max(ROLEPLAY_TURNS),
});

/** Interviewer and role-play answers: the next thing the AI says. */
export interface NextLine {
  question: string;
}

/* ---------------- Clear & Confident ---------------- */

/** Form fields sent with a spoken answer (multipart/form-data; the recording is the `audio` file). */
export const SpeakingFieldsSchema = z.object({
  kind: z.enum(["answer", "deliver", "reframe"]),
  prompt: z.string().max(400).optional(),
  /** The scorer's own transcript, used if word-for-word transcription fails. */
  fallback: z.string().max(2000).optional(),
  seconds: z.coerce.number().min(0).max(120),
  limit: z.coerce.number().min(5).max(120).optional(),
});

/** The word-for-word transcript (null if unavailable) and Claude's structure labels (answers only). */
export interface SpeakingResponse {
  transcript: string | null;
  judge: import("./speaking").Judge | null;
}

/* ---------------- speech ---------------- */

/** A short-lived Azure Speech token for scoring on the device (the key never leaves the server). */
export interface SpeechToken {
  token: string;
  region: string;
  expiresAt: number;
}

/** Longest text the voice endpoint will read aloud. */
export const MAX_TTS_CHARS = 300;
