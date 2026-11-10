import { z } from "zod";
import { ENGLISH_GOALS, FIELDS, NATIVE_LANGUAGES } from "./bank";
import { CONFIDENT_AREA_IDS, ROLES } from "./confident";
import { ROLEPLAY_TURNS } from "./roleplay";
import type { SpeechScore } from "./scoring";
import type { Judge, SpeakingResult } from "./speaking";
import type { SpeechMetrics } from "./types";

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
  /** Speech scoring on the server (/v1/speech/stream). Without it the website falls back to the browser's speech recognition. */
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
// "Nullable" request fields also accept the key being left out (Swift and other generated
// clients omit nil values): missing means null.
const subscore = score.nullable().default(null);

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
      prosody: score.nullable().default(null),
      rhythm: score.nullable().default(null),
      pitchRange: z.number().min(0).max(60).nullable().default(null),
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
  levelId: z.string().max(40).nullable().default(null),
  results: z.array(ItemResultSchema).min(1).max(40),
  kind: z.enum(["quick", "full", "weekly", "speaking"]).optional(),
  target: z.string().max(60).optional(),
});

/** Room for a full check-up (up to 40 results) with per-sound scores. */
export const RECORD_SESSION_MAX_BYTES = 300_000;

const dailyGoal = z.number().int().min(10).max(1000);
/**
 * One of a list's ids. null clears it, and so does "" (clients that leave nil values out of
 * a request, like the iPhone app, can't send null).
 */
const oneOf = (ids: readonly { id: string }[]) =>
  z
    .string()
    .refine((v) => v === "" || ids.some((x) => x.id === v))
    .transform((v) => (v === "" ? null : v))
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

/* ---------------- lessons (built on the server) ---------------- */

const id = z.string().min(1).max(60);

/** Which lesson to build (POST /v1/lessons). */
export const LessonRequestSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("practice"), levelId: id }),
  z.object({ mode: z.literal("exam"), levelId: id }),
  /** Daily review across graduated levels. */
  z.object({ mode: z.literal("review") }),
  /** A 3-minute booster for one focus area. */
  z.object({ mode: z.literal("booster"), target: id }),
  /** Today's story chapter. */
  z.object({ mode: z.literal("story") }),
  z.object({ mode: z.literal("roleplay"), scenario: id }),
  /** "auto": the full check-up if the learner has a plan, else the quick one. */
  z.object({ mode: z.literal("checkup"), kind: z.enum(["auto", "quick", "full", "weekly", "speaking"]) }),
]);
export type LessonRequest = z.infer<typeof LessonRequestSchema>;

/** A check-up's answers so far (POST /v1/lessons/adapt): the next items are chosen from them. */
export const LessonAdaptSchema = z.object({ results: z.array(ItemResultSchema).min(1).max(40) });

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

/* ---------------- live speech scoring ---------------- */

/*
 * Every recording is scored on the server, over one WebSocket per attempt at
 * /v1/speech/stream (the full protocol is in docs/SPEECH_STREAM.md):
 *
 *   client → server   1. `start` (JSON text): the learner's session token and what they're saying
 *                     2. the microphone audio as binary messages while they speak:
 *                        16 kHz, 16-bit signed little-endian, mono PCM, any chunk size
 *                     3. `stop` (JSON text) when they tap Stop
 *   server → client   `ready`, live `interim` text, `processing` once it stops listening
 *                     (scripted items stop by themselves at the end of the sentence),
 *                     then exactly one `result` or `error`, and the server closes the socket.
 *
 * Audio and transcripts are used for this one result and never stored.
 */

export const SPEECH_STREAM_PATH = `/${API_VERSION}/speech/stream`;
export const SPEECH_SAMPLE_RATE = 16_000;
/** Longest the server listens, in seconds: a scripted item, and free speech. */
export const SPEECH_MAX_SECONDS = { scripted: 15, free: 90 } as const;

const said = (max: number) => z.string().trim().min(1).max(max);

export const SpeechTaskSchema = z.discriminatedUnion("kind", [
  /** Say one word. Minimal-pair drills pass the word it must not sound like. */
  z.object({ kind: z.literal("word"), text: said(60), contrast: said(60).optional() }),
  /** Read or repeat a sentence. */
  z.object({ kind: z.literal("phrase"), text: said(400) }),
  /** Say a sentence with a rising or falling ending. */
  z.object({ kind: z.literal("intonation"), text: said(400), pattern: z.enum(["rise", "fall"]) }),
  /** Speak freely (accent check-up): pronunciation plus pace, pauses, rhythm and pitch range. */
  z.object({ kind: z.literal("talk") }),
  /** Clear & Confident: one spoken answer, a scripted delivery, or a reframed sentence. */
  z.object({
    kind: z.literal("speaking"),
    exercise: z.enum(["answer", "deliver", "reframe"]),
    /** The area this item was written for (it counts double). */
    focus: z
      .string()
      .refine((id) => CONFIDENT_AREA_IDS.has(id))
      .nullable()
      .default(null),
    /** Answers: the question, and the time limit in seconds. */
    prompt: said(400).optional(),
    limit: z.number().int().min(5).max(120).optional(),
    /** Deliveries: the script (" / " marks a pause). */
    script: said(1000).optional(),
    /** Reframes: the weak sentence and one strong version. */
    weak: said(400).optional(),
    model: said(400).optional(),
  }),
]);
// Written out rather than z.infer so the API description can be generated from it; the
// check below keeps it identical to the schema.
/** What one recording is: a word, a sentence, a melody item, free talk, or a Clear & Confident item. */
export type SpeechTask =
  | { kind: "word"; text: string; contrast?: string }
  | { kind: "phrase"; text: string }
  | { kind: "intonation"; text: string; pattern: "rise" | "fall" }
  | { kind: "talk" }
  | {
      kind: "speaking";
      exercise: "answer" | "deliver" | "reframe";
      focus: string | null;
      prompt?: string;
      limit?: number;
      script?: string;
      weak?: string;
      model?: string;
    };
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const speechTaskMatches: Same<SpeechTask, z.infer<typeof SpeechTaskSchema>> = true;
void speechTaskMatches;
export type SpeechTaskKind = SpeechTask["kind"];

export const SpeechStartSchema = z.object({
  type: z.literal("start"),
  /** The learner's Clerk session token (browsers can't set headers on a WebSocket). */
  token: z.string().min(1).max(8000),
  task: SpeechTaskSchema,
});

export const SpeechClientMessageSchema = z.discriminatedUnion("type", [SpeechStartSchema, z.object({ type: z.literal("stop") })]);

export type SpeechErrorCode =
  | "bad-request"
  | "unauthorized"
  | "too-many"
  | "not-configured"
  | "no-speech"
  | "timeout"
  | "unavailable";

/** Clear & Confident: everything the result screen shows for one attempt. */
export interface SpokenAnswer {
  result: SpeakingResult;
  /** Word for word when `verbatim` (fillers kept), otherwise the scorer's own transcript. */
  transcript: string;
  verbatim: boolean;
  /** Claude's structure labels (answers only; null if unavailable). */
  judge: Judge | null;
  speech: SpeechMetrics | null;
}

export type SpeechServerMessage =
  | { type: "ready" }
  | { type: "interim"; text: string }
  | { type: "processing" }
  | { type: "result"; kind: "word" | "phrase" | "intonation" | "talk"; score: SpeechScore; transcript: string }
  | { type: "result"; kind: "speaking"; answer: SpokenAnswer }
  | { type: "error"; error: SpeechErrorCode; message: string };

/* ---------------- voice ---------------- */

/** Longest text the voice endpoint will read aloud. */
export const MAX_TTS_CHARS = 300;
